import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AuditLogEntry,
  ChatResponse,
  ChatStreamEvent,
  LlmAdminConfig,
  LlmTestResult,
  LlmUsageStats,
} from '../shared/types.js';
import { createApp } from '../server/app.js';
import { VAULT_KEY_FILENAME } from '../server/core/crypto.js';
import {
  calculateEstimatedCost,
  maskApiKey,
  type FetchLike,
} from '../server/core/llmClient.js';
import { createStore } from '../server/core/storage.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const tempDirs: string[] = [];
const activeServers: Array<ReturnType<ReturnType<typeof express>['listen']>> = [];

function createTempDir(prefix = 'suet-llm-billing-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startServer(app: ReturnType<typeof express>): Promise<string> {
  const server = await new Promise<ReturnType<ReturnType<typeof express>['listen']>>(
    (resolve, reject) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
      srv.on('error', reject);
    }
  );
  activeServers.push(server);
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

function createOpenAISseResponse(chunks: Array<Record<string, unknown>>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

async function readChatSseEvents(res: Response): Promise<ChatStreamEvent[]> {
  const raw = await res.text();
  const events: ChatStreamEvent[] = [];
  for (const frame of raw.split('\n\n')) {
    const trimmed = frame.trim();
    if (!trimmed.startsWith('data:')) continue;
    const jsonStr = trimmed.replace(/^data:\s*/, '');
    if (!jsonStr || jsonStr === '[DONE]') continue;
    events.push(JSON.parse(jsonStr) as ChatStreamEvent);
  }
  return events;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('LLM Pricing & Key Masking Utilities', () => {
  it('masks API keys safely across sk- keys, custom keys, short keys, and empty values', () => {
    expect(maskApiKey('')).toBe('');
    expect(maskApiKey('   ')).toBe('');
    expect(maskApiKey('sk-1234567890abcdef5842')).toBe('sk-****5842');
    expect(maskApiKey('key_abcdefghijklmnop9988')).toBe('key****9988');
    expect(maskApiKey('short123')).toBe('sh****');
    expect(maskApiKey('ab')).toBe('ab****');
  });

  it('calculates CNY and USD costs accurately with and without prompt cache hit pricing', () => {
    // DeepSeek Reasoner CNY pricing: 4 / 16 / cache 1 per 1M tokens
    const deepseekPricing = {
      currency: 'CNY' as const,
      inputPricePer1M: 4,
      outputPricePer1M: 16,
      cacheHitInputPricePer1M: 1,
    };

    // Pure non-cached: 1,000,000 input * 4 + 500,000 output * 16 = 4 + 8 = 12 CNY
    expect(
      calculateEstimatedCost({ inputTokens: 1_000_000, outputTokens: 500_000 }, deepseekPricing)
    ).toBe(12);

    // With cache hit: 600,000 non-cached * 4 + 400,000 cached * 1 + 250,000 output * 16 = 2.4 + 0.4 + 4.0 = 6.8 CNY
    expect(
      calculateEstimatedCost(
        { inputTokens: 1_000_000, outputTokens: 250_000, cachedInputTokens: 400_000 },
        deepseekPricing
      )
    ).toBe(6.8);

    // Cache tokens exceeding input tokens are safely clamped to inputTokens
    expect(
      calculateEstimatedCost(
        { inputTokens: 1_000_000, outputTokens: 0, cachedInputTokens: 2_000_000 },
        deepseekPricing
      )
    ).toBe(1);

    // OpenAI USD pricing: 0.15 / 0.6 / cache 0.075 per 1M tokens
    const usdPricing = {
      currency: 'USD' as const,
      inputPricePer1M: 0.15,
      outputPricePer1M: 0.6,
      cacheHitInputPricePer1M: 0.075,
    };
    // 500k non-cached * 0.15 + 500k cached * 0.075 + 1,000k output * 0.6 = 0.075 + 0.0375 + 0.6 = 0.7125 USD
    expect(
      calculateEstimatedCost(
        { inputTokens: 1_000_000, outputTokens: 1_000_000, cachedInputTokens: 500_000 },
        usdPricing
      )
    ).toBe(0.7125);

    // Negative / zero edge cases never go negative
    expect(
      calculateEstimatedCost({ inputTokens: -100, outputTokens: -50 }, usdPricing)
    ).toBe(0);
  });
});

describe('Layer 2 Vault LLM Config Encryption & Isolation', () => {
  it('encrypts API key in vault/llm-config.json with 0600 mode, preserves key on partial updates, supports clearApiKey, and survives resetRuntime()', () => {
    const dir = createTempDir();
    const runtimeDir = path.join(dir, 'runtime');
    const vaultDir = path.join(dir, 'vault');
    const rawApiKey = 'sk-deepseek-secret-test-key-5842';

    const store = createStore({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir,
      vaultDir,
      isSmokeTest: true,
      env: { ...process.env, LLM_API_KEY: 'sk-env-fallback-9999' },
    });

    // Initially picks up env key without touching disk
    expect(store.getLlmAdminConfig().apiKeySource).toBe('env');
    expect(fs.existsSync(path.join(vaultDir, 'llm-config.json'))).toBe(false);

    // Save vault config with API key
    const saved = store.saveLlmConfig({
      enabled: true,
      presetId: 'deepseek',
      providerName: 'DeepSeek 官方',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-reasoner',
      apiKey: rawApiKey,
      enableReasoning: true,
      enableStreaming: true,
      pricing: {
        currency: 'CNY',
        inputPricePer1M: 4,
        outputPricePer1M: 16,
        cacheHitInputPricePer1M: 1,
        monthlyBudgetLimit: 50,
        fallbackOfflineOnBudgetExceeded: true,
      },
    });

    expect(saved.hasApiKey).toBe(true);
    expect(saved.apiKeyMasked).toBe('sk-****5842');
    expect(saved.apiKeySource).toBe('vault');

    // Verify file exists in Layer 2 vault only, 0600 permissions, zero plaintext API key on disk
    const llmVaultPath = path.join(vaultDir, 'llm-config.json');
    const vaultKeyPath = path.join(vaultDir, VAULT_KEY_FILENAME);
    expect(fs.existsSync(llmVaultPath)).toBe(true);
    expect(fs.existsSync(vaultKeyPath)).toBe(true);
    expect(fs.existsSync(path.join(runtimeDir, 'llm-config.json'))).toBe(false);

    if (process.platform !== 'win32') {
      expect(fs.statSync(llmVaultPath).mode & 0o777).toBe(0o600);
      expect(fs.statSync(vaultKeyPath).mode & 0o777).toBe(0o600);
    }

    const diskContent = fs.readFileSync(llmVaultPath, 'utf8');
    expect(diskContent).not.toContain(rawApiKey);
    expect(diskContent).toContain('encryptedApiKey');
    expect(diskContent).toContain('aes-256-gcm');
    expect(diskContent).toContain('llm-config:primary');

    // Update config without providing apiKey -> preserves existing encrypted API key
    const updated = store.saveLlmConfig({
      model: 'deepseek-chat',
      temperature: 0.2,
    });
    expect(updated.model).toBe('deepseek-chat');
    expect(updated.hasApiKey).toBe(true);
    expect(updated.apiKeyMasked).toBe('sk-****5842');
    expect(store.getLlmRuntimeConfig().apiKey).toBe(rawApiKey);

    // resetRuntime() MUST NOT delete vault/llm-config.json or vault/.vault.key
    store.updateCollegeConfig({ collegeName: '临时演示学院' });
    store.resetRuntime();
    expect(store.collegeConfig.collegeName).toBe('电子与信息工程学院');
    expect(fs.existsSync(llmVaultPath)).toBe(true);
    expect(fs.existsSync(vaultKeyPath)).toBe(true);
    expect(store.getLlmRuntimeConfig().apiKey).toBe(rawApiKey);

    // Reload from disk into a fresh store instance -> decrypts cleanly
    const reloaded = createStore({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir,
      vaultDir,
      isSmokeTest: true,
      env: { ...process.env, LLM_API_KEY: 'sk-env-fallback-9999' },
    });
    expect(reloaded.getLlmRuntimeConfig().apiKey).toBe(rawApiKey);
    expect(reloaded.getLlmAdminConfig().apiKeyMasked).toBe('sk-****5842');

    // clearApiKey: true clears vault key and suppresses env fallback
    const cleared = reloaded.saveLlmConfig({ clearApiKey: true });
    expect(cleared.hasApiKey).toBe(false);
    expect(cleared.apiKeyMasked).toBe('');
    expect(cleared.apiKeySource).toBe('none');
    expect(reloaded.getLlmRuntimeConfig().isLive).toBe(false);
    expect(reloaded.getLlmRuntimeConfig().apiKey).toBe('');
  });
});

describe('Usage & Billing Aggregation & Budget Tracking', () => {
  it('aggregates live usage, verified QA 450-token savings, 14-day dailyTrend, byModel, budget status, and supports /api/llm/usage/reset', async () => {
    const dir = createTempDir();
    const { app, store } = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir: path.join(dir, 'runtime'),
      vaultDir: path.join(dir, 'vault'),
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: { ...process.env, LLM_API_KEY: '' },
    });

    store.saveLlmConfig({
      presetId: 'deepseek',
      model: 'deepseek-reasoner',
      pricing: {
        currency: 'CNY',
        inputPricePer1M: 4,
        outputPricePer1M: 16,
        monthlyBudgetLimit: 0.5,
        fallbackOfflineOnBudgetExceeded: true,
      },
    });

    const todayIso = new Date().toISOString();
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // Record 2 live calls (different models & days) + 2 verified QA hits
    store.recordLlmUsage({
      id: 'u-1',
      timestamp: todayIso,
      scene: 'student_chat',
      cohort: '2023级大四',
      providerName: 'DeepSeek 官方',
      model: 'deepseek-reasoner',
      mode: 'live_llm',
      inputTokens: 1000,
      outputTokens: 500,
      reasoningTokens: 200,
      totalTokens: 1500,
      estimatedCost: 0.25,
      currency: 'CNY',
      latencyMs: 1200,
      success: true,
    });

    store.recordLlmUsage({
      id: 'u-2',
      timestamp: yesterday,
      scene: 'guide_generation',
      providerName: 'DeepSeek 官方',
      model: 'deepseek-chat',
      mode: 'live_llm',
      inputTokens: 800,
      outputTokens: 200,
      reasoningTokens: 0,
      totalTokens: 1000,
      estimatedCost: 0.1,
      currency: 'CNY',
      latencyMs: 600,
      success: true,
    });

    store.recordVerifiedQaHit('2026级新生', 6);
    store.recordVerifiedQaHit('2026级新生', 10);

    const baseUrl = await startServer(app);
    const usageRes = await fetch(`${baseUrl}/api/llm/usage`);
    expect(usageRes.status).toBe(200);
    const { stats } = (await usageRes.json()) as { stats: LlmUsageStats };

    expect(stats.currency).toBe('CNY');
    expect(stats.totalRequests).toBe(4);
    expect(stats.liveRequests).toBe(2);
    expect(stats.verifiedQAHits).toBe(2);
    expect(stats.estimatedSavedTokens).toBe(900); // 2 * 450
    expect(stats.estimatedSavedCost).toBeGreaterThan(0);
    expect(stats.totalInputTokens).toBe(1800);
    expect(stats.totalOutputTokens).toBe(700);
    expect(stats.totalReasoningTokens).toBe(200);
    expect(stats.totalTokens).toBe(2500);
    expect(stats.totalEstimatedCost).toBeCloseTo(0.35, 6);
    expect(stats.dailyTrend).toHaveLength(14);
    expect(stats.todayRequests).toBe(3); // u-1 + 2 QA hits
    expect(stats.todayLiveRequests).toBe(1);
    expect(stats.todayTokens).toBe(1500);
    expect(stats.byModel).toHaveLength(2);
    expect(stats.byModel[0].model).toBe('deepseek-reasoner');
    expect(stats.byModel[0].totalTokens).toBe(1500);
    expect(stats.byModel[1].model).toBe('deepseek-chat');
    expect(stats.monthlyBudgetLimit).toBe(0.5);
    expect(stats.budgetExceeded).toBe(false);
    expect(stats.budgetUsageRatio).toBeGreaterThan(0.4);
    expect(stats.budgetUsageRatio).toBeLessThan(1);

    // Push month cost over 0.5 CNY limit
    store.recordLlmUsage({
      id: 'u-3',
      timestamp: todayIso,
      scene: 'student_chat',
      providerName: 'DeepSeek 官方',
      model: 'deepseek-reasoner',
      mode: 'live_llm',
      inputTokens: 1000,
      outputTokens: 500,
      reasoningTokens: 100,
      totalTokens: 1500,
      estimatedCost: 0.3,
      currency: 'CNY',
      latencyMs: 900,
      success: true,
    });

    const overRes = await fetch(`${baseUrl}/api/llm/usage`);
    const { stats: overStats } = (await overRes.json()) as { stats: LlmUsageStats };
    expect(overStats.budgetExceeded).toBe(true);
    expect(overStats.budgetUsageRatio).toBeGreaterThanOrEqual(1);

    // Reset via POST /api/llm/usage/reset
    const resetRes = await fetch(`${baseUrl}/api/llm/usage/reset`, { method: 'POST' });
    expect(resetRes.status).toBe(200);
    const { stats: resetStats } = (await resetRes.json()) as { stats: LlmUsageStats };
    expect(resetStats.totalRequests).toBe(0);
    expect(resetStats.totalTokens).toBe(0);
    expect(resetStats.verifiedQAHits).toBe(0);
    expect(resetStats.estimatedSavedTokens).toBe(0);
    expect(resetStats.budgetExceeded).toBe(false);
    expect(resetStats.recentRecords).toEqual([]);
  });
});

describe('POST /api/chat/stream SSE, Official Phone Whitelist, Budget Fallback & polishVerifiedQAWithLlm', () => {
  function bootStreamTestApp(fetcher: FetchLike) {
    const dir = createTempDir();
    const created = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir: path.join(dir, 'runtime'),
      vaultDir: path.join(dir, 'vault'),
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: { ...process.env, LLM_API_KEY: '' },
      fetcher,
    });
    created.store.saveLlmConfig({
      enabled: true,
      presetId: 'deepseek',
      providerName: 'DeepSeek 官方',
      baseUrl: 'https://llm.mock.local/v1',
      model: 'deepseek-reasoner',
      apiKey: 'sk-mock-deepseek-5842',
      enableStreaming: true,
      enableReasoning: true,
      polishVerifiedQAWithLlm: false,
      pricing: {
        currency: 'CNY',
        inputPricePer1M: 4,
        outputPricePer1M: 16,
        cacheHitInputPricePer1M: 1,
        monthlyBudgetLimit: 100,
        fallbackOfflineOnBudgetExceeded: true,
      },
    });
    return created;
  }

  it('streams trace -> meta -> reasoning_delta -> answer_delta -> done for native reasoning_content and whitelists official office phone 15821102966', async () => {
    const fetcher = vi.fn<FetchLike>(async () =>
      createOpenAISseResponse([
        {
          id: 'chatcmpl-r1',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                reasoning_content: '核对《大四学年材料办理须知》条款：杨浦图书馆8楼打印成绩单，致远楼908文文老师盖章。',
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-r1',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: {
                content: '1. 纸质成绩单请前往杨浦图书馆 8 楼自助打印（无需找辅导员）[引用1]。\n',
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-r1',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: {
                content: '2. 成绩排名盖章请于每周二、周四下午到致远楼 908 找文文老师（15821102966）办理[引用2]。',
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-r1',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: {
            prompt_tokens: 400,
            completion_tokens: 120,
            total_tokens: 520,
            completion_tokens_details: { reasoning_tokens: 45 },
          },
        },
      ])
    );

    const { app } = bootStreamTestApp(fetcher);
    const baseUrl = await startServer(app);

    const res = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '大四打印成绩单和办理成绩排名盖章要去哪里？需要带什么材料？',
        cohort: '2023级大四',
        enableReasoning: true,
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const events = await readChatSseEvents(res);
    const types = events.map((e) => e.type);

    const firstTraceIdx = types.indexOf('trace');
    const metaIdx = types.indexOf('meta');
    const firstReasoningIdx = types.indexOf('reasoning_delta');
    const firstAnswerIdx = types.indexOf('answer_delta');
    const doneIdx = types.lastIndexOf('done');

    expect(firstTraceIdx).toBeGreaterThanOrEqual(0);
    expect(metaIdx).toBeGreaterThan(firstTraceIdx);
    expect(firstReasoningIdx).toBeGreaterThan(metaIdx);
    expect(firstAnswerIdx).toBeGreaterThan(firstReasoningIdx);
    expect(doneIdx).toBe(events.length - 1);

    const reasoningText = events
      .filter((e): e is Extract<ChatStreamEvent, { type: 'reasoning_delta' }> => e.type === 'reasoning_delta')
      .map((e) => e.delta)
      .join('');
    expect(reasoningText).toContain('杨浦图书馆8楼');

    const streamedAnswer = events
      .filter((e): e is Extract<ChatStreamEvent, { type: 'answer_delta' }> => e.type === 'answer_delta')
      .map((e) => e.delta)
      .join('');
    expect(streamedAnswer).toContain('15821102966');

    const doneEvent = events[doneIdx] as Extract<ChatStreamEvent, { type: 'done' }>;
    const finalResp: ChatResponse = doneEvent.response;
    expect(finalResp.mode).toBe('rag_llm');
    expect(finalResp.answer).toContain('15821102966');
    expect(finalResp.reasoning).toContain('杨浦图书馆8楼');
    expect(finalResp.matchedGuides?.some((g) => g.id === 'guide-suet-transcript-ranking')).toBe(true);
    expect(finalResp.usage?.totalTokens).toBe(520);
    expect(finalResp.usage?.estimatedCost).toBeGreaterThan(0);

    // Usage ledger recorded this live request
    const usageRes = await fetch(`${baseUrl}/api/llm/usage`);
    const { stats } = (await usageRes.json()) as { stats: LlmUsageStats };
    expect(stats.liveRequests).toBe(1);
    expect(stats.totalTokens).toBe(520);
  });

  it('extracts <think>...</think> reasoning tags into reasoning_delta separately from answer_delta', async () => {
    const fetcher = vi.fn<FetchLike>(async () =>
      createOpenAISseResponse([
        {
          id: 'chatcmpl-think',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: { role: 'assistant', content: '<think>分析学生证补办 5 步流程与 30 个工作日周期。</think>' },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-think',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: { content: '学生证补办请携带一卡通与一寸照片前往行政中心 802 室[引用1]。' },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-think',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 200, completion_tokens: 80, total_tokens: 280 },
        },
      ])
    );

    const { app } = bootStreamTestApp(fetcher);
    const baseUrl = await startServer(app);

    const res = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '学生证丢了怎么补办？需要带什么？',
        cohort: '2023级大四',
      }),
    });

    const events = await readChatSseEvents(res);
    const reasoningDeltas = events
      .filter((e): e is Extract<ChatStreamEvent, { type: 'reasoning_delta' }> => e.type === 'reasoning_delta')
      .map((e) => e.delta)
      .join('');
    const answerDeltas = events
      .filter((e): e is Extract<ChatStreamEvent, { type: 'answer_delta' }> => e.type === 'answer_delta')
      .map((e) => e.delta)
      .join('');

    expect(reasoningDeltas).toContain('30 个工作日');
    expect(answerDeltas).toContain('行政中心 802');
    expect(answerDeltas).not.toContain('<think>');
    const doneEvent = events[events.length - 1] as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(doneEvent.response.mode).toBe('rag_llm');
    expect(doneEvent.response.matchedGuides?.some((g) => g.id === 'guide-suet-student-id-cert')).toBe(true);
  });

  it('strictly blocks non-whitelisted personal phone numbers and ID cards in LLM output and falls back safely', async () => {
    const privatePhone = '13899998888';
    const privateId = '32010620080101481X';
    const fetcher = vi.fn<FetchLike>(async () =>
      createOpenAISseResponse([
        {
          id: 'chatcmpl-leak',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                content: `请直接联系某同学私人手机 ${privatePhone}，身份证 ${privateId} 代办成绩单。`,
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-leak',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 150, completion_tokens: 60, total_tokens: 210 },
        },
      ])
    );

    const { app } = bootStreamTestApp(fetcher);
    const baseUrl = await startServer(app);

    const res = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '成绩单去哪里打印？',
        cohort: '2023级大四',
      }),
    });

    const events = await readChatSseEvents(res);
    const doneEvent = events[events.length - 1] as Extract<ChatStreamEvent, { type: 'done' }>;

    expect(doneEvent.response.mode).toBe('rag_grounded');
    expect(doneEvent.response.llmProvider).toContain('输出安全校验回退');
    expect(doneEvent.response.answer).not.toContain(privatePhone);
    expect(doneEvent.response.answer).not.toContain(privateId);
    expect(doneEvent.response.answer).toContain('杨浦图书馆');

    const auditRes = await fetch(`${baseUrl}/api/audit-logs`);
    const { logs } = (await auditRes.json()) as { logs: AuditLogEntry[] };
    expect(logs[0].actionTaken).toContain('自动回退');
  });

  it('auto-falls back to offline grounded mode without calling LLM when monthly budget is exceeded', async () => {
    const fetcher = vi.fn<FetchLike>();
    const { app, store } = bootStreamTestApp(fetcher);

    // Lower monthly budget to 0.01 CNY and record 0.05 CNY spend
    store.saveLlmConfig({
      pricing: {
        monthlyBudgetLimit: 0.01,
        fallbackOfflineOnBudgetExceeded: true,
      },
    });
    store.recordLlmUsage({
      id: 'u-budget-over',
      timestamp: new Date().toISOString(),
      scene: 'student_chat',
      providerName: 'DeepSeek 官方',
      model: 'deepseek-reasoner',
      mode: 'live_llm',
      inputTokens: 1000,
      outputTokens: 1000,
      reasoningTokens: 0,
      totalTokens: 2000,
      estimatedCost: 0.05,
      currency: 'CNY',
      latencyMs: 500,
      success: true,
    });

    const baseUrl = await startServer(app);
    const res = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '成绩单去哪里打印？',
        cohort: '2023级大四',
      }),
    });

    const events = await readChatSseEvents(res);
    const doneEvent = events[events.length - 1] as Extract<ChatStreamEvent, { type: 'done' }>;

    expect(fetcher).not.toHaveBeenCalled();
    expect(doneEvent.response.mode).toBe('rag_grounded');
    expect(doneEvent.response.llmProvider).toContain('月度预算保护降级');
    expect(doneEvent.response.answer).toContain('杨浦图书馆');
  });

  it('respects polishVerifiedQAWithLlm toggle (0-token fastpath when false, Live LLM polish when true)', async () => {
    const fetcher = vi.fn<FetchLike>(async () =>
      createOpenAISseResponse([
        {
          id: 'chatcmpl-polish',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                reasoning_content: '结合学院人工核准口径润色请假审批说明。',
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-polish',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: {
                content: '【润色版】1至3天请假由辅导员审批，4至7天由副书记审批，返校24小时内须销假[引用1]。',
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-polish',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 180, completion_tokens: 70, total_tokens: 250 },
        },
      ])
    );

    const { app } = bootStreamTestApp(fetcher);
    const baseUrl = await startServer(app);

    // 1. Default polishVerifiedQAWithLlm = false -> bypasses LLM, 0 tokens, records verifiedQAHits
    const fastRes = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想请假', cohort: '2026级新生' }),
    });
    const fastEvents = await readChatSseEvents(fastRes);
    const fastDone = fastEvents[fastEvents.length - 1] as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(fetcher).not.toHaveBeenCalled();
    expect(fastDone.response.mode).toBe('verified_qa');
    expect(fastDone.response.usage?.savedByVerifiedQA).toBe(true);
    expect(fastDone.response.usage?.totalTokens).toBe(0);

    // 2. Enable polishVerifiedQAWithLlm via PUT /api/llm/config
    const putRes = await fetch(`${baseUrl}/api/llm/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ polishVerifiedQAWithLlm: true }),
    });
    expect(putRes.status).toBe(200);
    const putBody = (await putRes.json()) as { config: LlmAdminConfig };
    expect(putBody.config.polishVerifiedQAWithLlm).toBe(true);

    const polishRes = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想请假', cohort: '2026级新生' }),
    });
    const polishEvents = await readChatSseEvents(polishRes);
    const polishDone = polishEvents[polishEvents.length - 1] as Extract<ChatStreamEvent, { type: 'done' }>;

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(polishDone.response.mode).toBe('rag_llm');
    expect(polishDone.response.answer).toContain('【润色版】');
    expect(polishDone.response.usage?.totalTokens).toBe(250);
  });

  it('tests LLM connectivity via POST /api/llm/test, logs usage, and sanitizes key on errors', async () => {
    const secretKey = 'sk-secret-never-leak-7788';
    const fetcher = vi.fn<FetchLike>(async (_url, init) => {
      const auth = new Headers(init?.headers).get('authorization') || '';
      if (auth.includes('bad-key')) {
        return new Response(`Invalid API key: Bearer ${secretKey}`, { status: 401 });
      }
      return new Response(
        JSON.stringify({
          id: 'chatcmpl-test',
          object: 'chat.completion',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: '连接正常，已就绪。',
                reasoning_content: '检测连通性正常。',
              },
              finish_reason: 'stop',
            },
          ],
          usage: {
            prompt_tokens: 20,
            completion_tokens: 15,
            total_tokens: 35,
            completion_tokens_details: { reasoning_tokens: 6 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const { app } = bootStreamTestApp(fetcher);
    const baseUrl = await startServer(app);

    const okRes = await fetch(`${baseUrl}/api/llm/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as LlmTestResult;
    expect(okBody.ok).toBe(true);
    expect(okBody.sampleAnswer).toContain('连接正常');
    expect(okBody.supportsReasoning).toBe(true);
    expect(okBody.usage?.totalTokens).toBe(35);

    // Error case never leaks raw secret key
    const failRes = await fetch(`${baseUrl}/api/llm/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: `bad-key-${secretKey}` }),
    });
    expect(failRes.status).toBe(200);
    const failBody = (await failRes.json()) as LlmTestResult;
    expect(failBody.ok).toBe(false);
    expect(failBody.error).toBeTruthy();
    expect(failBody.error).not.toContain(secretKey);

    const usageRes = await fetch(`${baseUrl}/api/llm/usage`);
    const { stats } = (await usageRes.json()) as { stats: LlmUsageStats };
    expect(stats.recentRecords.some((r) => r.scene === 'connectivity_test' && r.success)).toBe(true);
    expect(stats.recentRecords.some((r) => r.scene === 'connectivity_test' && !r.success)).toBe(true);
  });

  it('forwards sanitized multi-turn history through POST /api/chat/stream and streams zero reasoning_delta for direct Verified QA', async () => {
    const capturedBodies: string[] = [];
    const fetcher = vi.fn<FetchLike>(async (_url, init) => {
      const rawBody = String(init?.body ?? '');
      capturedBodies.push(rawBody);
      const parsed = JSON.parse(rawBody) as { stream?: boolean };
      if (!parsed.stream) {
        return new Response(
          JSON.stringify({
            id: 'chatcmpl-router',
            object: 'chat.completion',
            created: 1700000000,
            model: 'deepseek-reasoner',
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: JSON.stringify({
                    intent: 'campus_query',
                    searchQuery: '就业三方协议纸质版在哪里领取',
                    relevantDocIds: ['doc-suet-senior-materials-2026'],
                  }),
                },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 25, total_tokens: 125 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return createOpenAISseResponse([
        {
          id: 'chatcmpl-followup',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                content: '纸质版三方协议请到致远楼 908 辅导员办公室领取，不可与电子版同时持有[引用1]。',
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-followup',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 220, completion_tokens: 55, total_tokens: 275 },
        },
      ]);
    });

    const { app, store } = bootStreamTestApp(fetcher);
    store.addVerifiedQA({
      id: 'qa-stream-test',
      question: ' 没有就业证明如何处理',
      variants: [],
      answer: '那就去创业咯，此回答用作qa功能测试',
      docId: 'custom-verified',
      docTitle: '人工核准',
      docCode: '人工核准',
      clauseNumber: '核准条文',
      academicYear: '2026-2027',
      targetCohorts: ['全年级'],
      status: 'active',
      updatedAt: new Date().toISOString(),
    });
    const baseUrl = await startServer(app);

    // 1. Direct Verified QA hit streams verbatim answer with zero reasoning_delta and zero LLM calls
    const qaRes = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '没有就业证明怎么办？',
        cohort: '2023级大四',
        enableReasoning: true,
      }),
    });
    expect(qaRes.status).toBe(200);
    const qaEvents = await readChatSseEvents(qaRes);
    expect(fetcher).not.toHaveBeenCalled();
    expect(qaEvents.some((e) => e.type === 'reasoning_delta')).toBe(false);
    const qaDone = qaEvents[qaEvents.length - 1] as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(qaDone.response.mode).toBe('verified_qa');
    expect(qaDone.response.answer).toBe('那就去创业咯，此回答用作qa功能测试');
    expect(qaDone.response.reasoning).toBeUndefined();

    // 2. Multi-turn follow-up forwards sanitized history through /api/chat/stream
    const followRes = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '那纸质版呢？',
        cohort: '2023级大四',
        history: [
          { role: 'user', content: '三方协议怎么办理？联系我13812345678' },
          { role: 'assistant', content: '就业三方协议分为纸质版和电子版，二选一。' },
        ],
      }),
    });
    expect(followRes.status).toBe(200);
    const followEvents = await readChatSseEvents(followRes);
    const followDone = followEvents[followEvents.length - 1] as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(followDone.response.mode).toBe('rag_llm');
    expect(followDone.response.answer).toContain('致远楼 908');
    expect(followDone.response.usage?.totalTokens).toBe(400);
    expect(capturedBodies).toHaveLength(2);
    expect(capturedBodies[0]).not.toContain('13812345678');
    expect(capturedBodies[1]).toContain('三方协议怎么办理');
    expect(capturedBodies[1]).toContain('138****5678');
    expect(capturedBodies[1]).not.toContain('13812345678');
  });
});
