import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatResponse, ChatStreamEvent } from '../shared/types.js';
import { createApp } from '../server/app.js';
import { createLLMClient, type FetchLike } from '../server/core/llmClient.js';
import { createStore, type CampusStore } from '../server/core/storage.js';
import {
  evaluateCriticalGuardrails,
  evaluateGuardrails,
  evaluateOffTopicGuardrail,
  evaluateOutputGuardrails,
  maskPIIInText,
} from '../server/modules/guardrails/index.js';
import { matchGuidesForQuery, matchGuidesWithStats } from '../server/modules/mediaGuides/index.js';
import { handleChatQuery } from '../server/modules/rag/index.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const tempDirs: string[] = [];
const activeServers: Array<ReturnType<ReturnType<typeof express>['listen']>> = [];

function createTempDir(prefix = 'suet-matter-scoping-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createIsolatedStore(): CampusStore {
  const dir = createTempDir();
  return createStore({
    rootDir: REPO_ROOT,
    dataDir: path.join(REPO_ROOT, 'data'),
    runtimeDir: path.join(dir, 'runtime'),
    vaultDir: path.join(dir, 'vault'),
    isSmokeTest: true,
  });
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

const guardrailsAdapter = {
  evaluateGuardrails,
  evaluateCriticalGuardrails,
  evaluateOffTopicGuardrail,
  evaluateOutputGuardrails,
  maskPIIInText,
};

function createDeps(store: CampusStore, llmClient = createLLMClient({ env: {} })) {
  return {
    store,
    guardrails: guardrailsAdapter,
    llmClient,
    matchGuides: matchGuidesForQuery,
    matchGuidesWithStats,
  };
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

describe('Single-Matter Scoping, Sibling Pruning & Precise Highlight Binding', () => {
  it('focuses strictly on printing transcript (no ranking/Zhiyuan 908 bleed, video 9–33s, sibling pills)', async () => {
    const store = createIsolatedStore();
    const res = await handleChatQuery(
      { message: '成绩单去哪里打印？', cohort: '2023级大四' },
      createDeps(store)
    );

    expect(res.mode).toBe('rag_grounded');
    expect(res.focusTopic?.matterId).toBe('senior-transcript');
    expect(res.focusTopic?.intentType).toBe('single_matter');
    expect(res.citations.map((c) => c.chunkId)).toEqual(['chunk-suet-senior-1']);

    // Highlights trimmed strictly to transcript
    expect(res.highlights?.quickFacts.length).toBeGreaterThanOrEqual(2);
    expect(res.highlights?.video?.guideId).toBe('guide-suet-transcript-ranking');
    expect(res.highlights?.video?.focusStartSec).toBe(9);
    expect(res.highlights?.video?.focusEndSec).toBe(33);
    expect(res.highlights?.map?.nodes.map((n) => n.id)).toEqual([
      'node-jwxt-online',
      'node-yp-library-8f',
    ]);
    expect(res.highlights?.map?.nodes.some((n) => n.id === 'node-zhiyuan-908')).toBe(false);

    // Structured answer excludes ranking certificate
    expect(res.structuredAnswer?.summary).toContain('杨浦图书馆');
    expect(res.structuredAnswer?.steps?.length).toBe(2);
    expect(
      res.structuredAnswer?.materials?.some((m) => m.name.includes('成绩排名个人证明'))
    ).toBe(false);

    // Sibling matters pruned to relatedMatters pills
    expect(res.relatedMatters && res.relatedMatters.length).toBeGreaterThan(0);
    expect(res.relatedMatters?.some((m) => m.matterId === 'senior-transcript')).toBe(false);
    expect(res.scopingTrace?.prunedSiblingMatters.length).toBeGreaterThan(0);
    expect(res.scopingTrace?.highlightFiltering?.originalMapNodeCount).toBe(3);
    expect(res.scopingTrace?.highlightFiltering?.keptMapNodeCount).toBe(2);
  });

  it('focuses strictly on enrollment certificate (在校证明 -> senior-enrollment-cert, no Lingang/photo/ID steps, video 64–81s)', async () => {
    const store = createIsolatedStore();
    const res = await handleChatQuery(
      { message: '开具在校证明怎么办理？', cohort: '2023级大四' },
      createDeps(store)
    );

    expect(res.mode).toBe('rag_grounded');
    expect(res.focusTopic?.matterId).toBe('senior-enrollment-cert');
    expect(res.focusTopic?.intentType).toBe('single_matter');
    expect(res.citations.map((c) => c.chunkId)).toEqual(['chunk-suet-senior-6']);

    expect(res.highlights?.video?.guideId).toBe('guide-suet-student-id-cert');
    expect(res.highlights?.video?.focusStartSec).toBe(64);
    expect(res.highlights?.video?.focusEndSec).toBe(81);
    expect(res.highlights?.map?.nodes.map((n) => n.id)).toEqual([
      'node-ehall-cert',
      'node-admin-802-cert',
    ]);
    expect(res.highlights?.map?.nodes.some((n) => n.campus.includes('临港'))).toBe(false);
    expect(res.highlights?.map?.nodes.some((n) => n.id === 'node-zhiyuan-908-id')).toBe(false);

    // No student-ID replacement materials or 5-step process bleed
    expect(res.structuredAnswer?.materials?.some((m) => m.name.includes('照片'))).toBe(false);
    expect(res.structuredAnswer?.materials?.some((m) => m.name.includes('火车票'))).toBe(false);
    // Avoid duplicating online entry when Quick Facts already includes an online item
    expect(res.highlights?.quickFacts.some((f) => f.kind === 'online')).toBe(true);
    expect(res.structuredAnswer?.onlineEntry).toBeUndefined();
    expect(res.answer).not.toContain('30 个工作日');
    expect(res.answer).toContain('一网通办');
    expect(res.relatedMatters?.length).toBeGreaterThan(0);
  });

  it('isolates student ID registration stamp from 5-step replacement and puts replacement in relatedMatters', async () => {
    const store = createIsolatedStore();
    const res = await handleChatQuery(
      { message: '学生证注册章去哪盖？', cohort: '2023级大四' },
      createDeps(store)
    );

    expect(res.mode).toBe('rag_grounded');
    expect(res.focusTopic?.matterId).toBe('senior-student-id-stamp');
    expect(res.citations.map((c) => c.chunkId)).toEqual(['chunk-suet-senior-7b']);
    expect(res.answer).toContain('桌台自助盖章');
    expect(res.answer).not.toContain('30 个工作日');
    expect(res.answer).not.toContain('补办登记表');

    expect(res.highlights?.video?.focusStartSec).toBe(53);
    expect(res.highlights?.video?.focusEndSec).toBe(64);
    expect(res.highlights?.map?.nodes.map((n) => n.id)).toEqual(['node-zhiyuan-908-stamp']);
    expect(res.relatedMatters?.some((m) => m.matterId === 'senior-student-id-replace')).toBe(true);
  });

  it('focuses on tripartite agreement without attaching unrelated video or admission roster hotline', async () => {
    const store = createIsolatedStore();
    const res = await handleChatQuery(
      { message: '就业三方协议怎么领？', cohort: '2023级大四' },
      createDeps(store)
    );

    expect(res.mode).toBe('rag_grounded');
    expect(res.focusTopic?.matterId).toBe('senior-tripartite');
    expect(res.citations.some((c) => c.chunkId === 'chunk-suet-senior-5')).toBe(true);
    expect(res.citations.some((c) => c.chunkId === 'chunk-suet-senior-4')).toBe(false);
    expect(res.citations.some((c) => c.chunkId === 'chunk-suet-senior-8')).toBe(false);
    expect(res.answer).toContain('二选一');
    expect(res.answer).not.toContain('021-35303781');

    // No unrelated video attached
    expect(res.highlights?.video).toBeUndefined();
    expect(res.highlights?.map?.nodes.map((n) => n.id)).toEqual(['node-zhiyuan-908-tri']);
    expect(res.scopingTrace?.highlightFiltering?.videoAttached).toBe(false);
    expect(res.relatedMatters?.length).toBeGreaterThan(0);
  });

  it('focuses on political review form without falsely binding transcript video guide', async () => {
    const store = createIsolatedStore();
    const res = await handleChatQuery(
      { message: '政审表怎么盖章？', cohort: '2023级大四' },
      createDeps(store)
    );

    expect(res.mode).toBe('rag_grounded');
    expect(res.focusTopic?.matterId).toBe('senior-political-review');
    expect(res.citations.map((c) => c.chunkId)).toEqual(['chunk-suet-senior-3']);
    expect(res.matchedGuides?.map((g) => g.id)).toEqual(['guide-suet-employment-docs']);
    expect(res.matchedGuides?.some((g) => g.id === 'guide-suet-transcript-ranking')).toBe(false);
    expect(res.highlights?.video).toBeUndefined();
  });

  it('separates dorm curfew from appliances on single query while preserving both on explicit dual query', async () => {
    const store = createIsolatedStore();

    const curfewRes = await handleChatQuery(
      { message: '宿舍几点关门熄灯？', cohort: '2026级新生' },
      createDeps(store)
    );
    expect(curfewRes.focusTopic?.matterId).toBe('dorm-curfew');
    expect(curfewRes.focusTopic?.intentType).toBe('single_matter');
    expect(curfewRes.citations.map((c) => c.chunkId)).toEqual(['chunk-dorm-2']);
    expect(curfewRes.answer).toContain('23:30');
    expect(curfewRes.answer).not.toContain('800W');
    expect(curfewRes.relatedMatters?.some((m) => m.matterId === 'dorm-appliances')).toBe(true);
    expect(curfewRes.relatedMatters?.some((m) => m.matterId === 'dorm-insurance')).toBe(true);

    const dualRes = await handleChatQuery(
      { message: '宿舍门禁和违章电器有什么规定？', cohort: '2026级新生' },
      createDeps(store)
    );
    expect(dualRes.focusTopic?.intentType).toBe('multi_matter_explicit');
    expect(dualRes.citations.map((c) => c.chunkId)).toEqual(
      expect.arrayContaining(['chunk-dorm-2', 'chunk-dorm-3'])
    );
    expect(dualRes.answer).toContain('23:30');
    expect(dualRes.answer).toContain('800W');
  });

  it('preserves explicit dual-matter senior query (transcript + ranking) with merged video chapter range', async () => {
    const store = createIsolatedStore();
    const res = await handleChatQuery(
      { message: '大四打印成绩单和办理成绩排名盖章要去哪里？', cohort: '2023级大四' },
      createDeps(store)
    );

    expect(res.focusTopic?.intentType).toBe('multi_matter_explicit');
    expect(res.citations.map((c) => c.chunkId)).toEqual(
      expect.arrayContaining(['chunk-suet-senior-1', 'chunk-suet-senior-2'])
    );
    expect(res.highlights?.video?.guideId).toBe('guide-suet-transcript-ranking');
    expect(res.highlights?.video?.focusStartSec).toBe(9);
    expect(res.highlights?.video?.focusEndSec).toBe(74);
  });

  it('splits semicolon-separated numbered clauses cleanly without duplicate step numbers (doc-leave-2026)', async () => {
    const store = createIsolatedStore();
    store.setVerifiedQAStatus('qa-leave-days', 'archived');

    const res = await handleChatQuery(
      { message: '生病请假4天需要谁审批？', cohort: '2026级新生' },
      createDeps(store)
    );

    expect(res.mode).toBe('rag_grounded');
    expect(res.citations.map((c) => c.chunkId)).toEqual(['chunk-leave-2026-2']);
    expect(res.structuredAnswer?.steps).toHaveLength(3);
    for (const [idx, step] of (res.structuredAnswer?.steps ?? []).entries()) {
      expect(step.stepNo).toBe(idx + 1);
      expect(step.title).not.toMatch(/^(?:[①②③④⑤⑥⑦⑧⑨⑩]|\d+[.、）)])/);
      expect(step.detail ?? '').not.toMatch(/^(?:[①②③④⑤⑥⑦⑧⑨⑩]|\d+[.、）)])/);
    }
    expect(res.structuredAnswer?.steps?.[0].title).toBe('请假1至3天（含3天）');
    expect(res.structuredAnswer?.steps?.[1].title).toBe('请假4至7天（含7天）');
    expect(res.structuredAnswer?.steps?.[2].title).toContain('请假8天及以上');
  });
});

describe('Live LLM Semantic Scoping, SSE Ordering & Verified QA Protection', () => {
  const liveConfig = {
    isLive: true,
    apiKey: 'sk-matter-scoping-test',
    baseUrl: 'https://llm.scoping.test/v1',
    model: 'deepseek-chat',
    rawProviderName: 'MockLLM',
    providerName: 'MockLLM (deepseek-chat)',
  };

  it('uses Live LLM Semantic Router focusMatterIds, enforces no-bleed boundary in generation prompt, and extracts StructuredAnswer', async () => {
    const store = createIsolatedStore();
    const capturedBodies: string[] = [];
    let callCount = 0;

    const fetcher = vi.fn<FetchLike>(async (_url, init) => {
      capturedBodies.push(String(init?.body ?? ''));
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'campus_query',
                    searchQuery: '办理在读证明流程',
                    relevantDocIds: ['doc-suet-senior-materials-2026'],
                    focusMatterIds: ['senior-enrollment-cert'],
                    intentSummary: '咨询在读证明线上与纸质办理',
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 180, completion_tokens: 40, total_tokens: 220 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: [
                  '开具在读证明请先在一网通办提交申请，电子版发至个人邮箱，纸质版前往行政楼 802 领取[引用1]。',
                  '',
                  '1. **线上发起**：登录一网通办平台选择【在读证明通用模板】提交申请。',
                  '2. **辅导员审核**：提交后告知辅导员完成线上审核，备注栏填写个人邮箱收电子版。',
                  '3. **纸质领取**：如需纸质版，前往学生事务中心（行政楼 802）领取。',
                  '',
                  '注意：务必在备注栏准确填写个人邮箱，以免收不到电子版。',
                ].join('\n'),
              },
            },
          ],
          usage: { prompt_tokens: 320, completion_tokens: 95, total_tokens: 415 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const llmClient = createLLMClient({ config: liveConfig, fetcher });
    // Colloquial query with low lexical overlap triggers Semantic Router
    const res = await handleChatQuery(
      { message: '出国办签证要开一个证明我在上学的材料怎么弄', cohort: '2023级大四' },
      createDeps(store, llmClient)
    );

    expect(callCount).toBe(2);
    expect(res.mode).toBe('rag_llm');
    expect(res.focusTopic?.matterId).toBe('senior-enrollment-cert');
    expect(res.focusTopic?.scopingSource).toBe('llm_semantic');
    expect(res.scopingTrace?.scopingMode).toBe('llm_semantic');
    expect(res.scopingTrace?.intentSummary).toBe('咨询在读证明线上与纸质办理');
    expect(res.citations.map((c) => c.chunkId)).toEqual(['chunk-suet-senior-6']);

    // Router prompt includes atomic matter catalog; generation prompt enforces single-matter boundary
    expect(capturedBodies[0]).toContain('senior-enrollment-cert');
    expect(capturedBodies[1]).toContain('当前聚焦事项');
    expect(capturedBodies[1]).toContain('同文档已剥离的兄弟事项（严禁在本次正文中展开介绍）');
    expect(capturedBodies[1]).not.toContain('补办登记表');

    // StructuredAnswer cleanly parsed from Markdown without raw JSON streaming
    expect(res.structuredAnswer?.summary).toContain('一网通办');
    expect(res.structuredAnswer?.steps?.length).toBe(3);
    expect(res.structuredAnswer?.notes?.some((n) => n.includes('个人邮箱'))).toBe(true);
    expect(res.highlights?.video?.focusStartSec).toBe(64);
    expect(res.highlights?.map?.nodes.map((n) => n.id)).toEqual([
      'node-ehall-cert',
      'node-admin-802-cert',
    ]);
  });

  it('gracefully falls back to heuristic single-matter scoping when legacy Semantic Router omits focusMatterIds', async () => {
    const store = createIsolatedStore();
    let callCount = 0;

    const fetcher = vi.fn<FetchLike>(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'campus_query',
                    searchQuery: '就业三方协议电子版怎么申请',
                    relevantDocIds: ['doc-suet-senior-materials-2026'],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '就业三方协议纸质版至致远楼 908 领取，电子版另行通知，二者仅可二选一[引用1]。',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const llmClient = createLLMClient({ config: liveConfig, fetcher });
    const res = await handleChatQuery(
      {
        message: '那电子版呢？',
        cohort: '2023级大四',
        history: [
          { role: 'user', content: '就业三方协议怎么领？' },
          { role: 'assistant', content: '纸质版前往致远楼 908 辅导员办公室领取。' },
        ],
      },
      createDeps(store, llmClient)
    );

    expect(res.mode).toBe('rag_llm');
    expect(res.focusTopic?.matterId).toBe('senior-tripartite');
    expect(res.highlights?.video).toBeUndefined();
    expect(res.relatedMatters?.length).toBeGreaterThan(0);
  });

  it('preserves 1-call efficiency on high-confidence unambiguous Live LLM single-matter query', async () => {
    const store = createIsolatedStore();
    const fetcher = vi.fn<FetchLike>(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '开具在校证明请登录一网通办选择【在读证明通用模板】提交，备注个人邮箱收电子版[引用1]。',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const llmClient = createLLMClient({ config: liveConfig, fetcher });
    const res = await handleChatQuery(
      { message: '开具在校证明怎么办理？', cohort: '2023级大四' },
      createDeps(store, llmClient)
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(res.mode).toBe('rag_llm');
    expect(res.focusTopic?.matterId).toBe('senior-enrollment-cert');
    expect(res.highlights?.video?.focusStartSec).toBe(64);
    expect(res.highlights?.map?.nodes).toHaveLength(2);
    expect(res.relatedMatters?.length).toBeGreaterThan(0);
  });

  it('streams intent_scoping -> meta(highlights/focusTopic/relatedMatters/scopingTrace) -> reasoning_delta -> answer_delta -> answer_organize -> done(structuredAnswer) over /api/chat/stream', async () => {
    const dir = createTempDir();
    const fetcher = vi.fn<FetchLike>(async () =>
      createOpenAISseResponse([
        {
          id: 'chatcmpl-scope-sse',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                reasoning_content: '聚焦单一事项「开具在读证明」，忽略同文档补办学生证与成绩单事项。',
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-scope-sse',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              delta: {
                content:
                  '在读证明可在一网通办申请电子版，纸质版到行政楼 802 领取[引用1]。\n1. 登录一网通办选择【在读证明通用模板】提交。\n2. 通知辅导员审核并在备注栏填写个人邮箱。',
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-scope-sse',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 240, completion_tokens: 75, total_tokens: 315 },
        },
      ])
    );

    const { app, store } = createApp({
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
    store.saveLlmConfig({
      enabled: true,
      presetId: 'deepseek',
      providerName: 'DeepSeek 官方',
      baseUrl: 'https://llm.sse-scope.test/v1',
      model: 'deepseek-reasoner',
      apiKey: 'sk-sse-scope-1234',
      enableStreaming: true,
      enableReasoning: true,
    });

    const baseUrl = await startServer(app);
    const res = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '开具在校证明怎么办理？',
        cohort: '2023级大四',
        enableReasoning: true,
      }),
    });

    expect(res.status).toBe(200);
    const events = await readChatSseEvents(res);

    const scopingTraceIdx = events.findIndex(
      (e) => e.type === 'trace' && e.step.stage === 'intent_scoping'
    );
    const metaIdx = events.findIndex((e) => e.type === 'meta');
    const firstReasoningIdx = events.findIndex((e) => e.type === 'reasoning_delta');
    const firstAnswerIdx = events.findIndex((e) => e.type === 'answer_delta');
    const organizeTraceIdx = events.findIndex(
      (e) => e.type === 'trace' && e.step.stage === 'answer_organize'
    );
    const doneIdx = events.length - 1;

    expect(scopingTraceIdx).toBeGreaterThanOrEqual(0);
    expect(metaIdx).toBeGreaterThan(scopingTraceIdx);
    expect(firstReasoningIdx).toBeGreaterThan(metaIdx);
    expect(firstAnswerIdx).toBeGreaterThan(firstReasoningIdx);
    expect(organizeTraceIdx).toBeGreaterThan(firstAnswerIdx);
    expect(events[doneIdx].type).toBe('done');

    const metaEv = events[metaIdx] as Extract<ChatStreamEvent, { type: 'meta' }>;
    expect(metaEv.focusTopic?.matterId).toBe('senior-enrollment-cert');
    expect(metaEv.highlights?.video?.focusStartSec).toBe(64);
    expect(metaEv.highlights?.map?.nodes).toHaveLength(2);
    expect(metaEv.relatedMatters?.length).toBeGreaterThan(0);
    expect(metaEv.scopingTrace?.highlightFiltering?.keptMapNodeCount).toBe(2);

    const streamedText = events
      .filter((e): e is Extract<ChatStreamEvent, { type: 'answer_delta' }> => e.type === 'answer_delta')
      .map((e) => e.delta)
      .join('');
    expect(streamedText).not.toMatch(/^\s*\{/);

    const doneEv = events[doneIdx] as Extract<ChatStreamEvent, { type: 'done' }>;
    const finalResp: ChatResponse = doneEv.response;
    expect(finalResp.structuredAnswer?.summary).toContain('一网通办');
    expect(finalResp.structuredAnswer?.steps?.length).toBe(2);
    for (const step of finalResp.structuredAnswer?.steps ?? []) {
      expect(step.title).not.toMatch(/^(?:步骤|要点)\s*\d+/);
    }
    expect(finalResp.focusTopic?.matterId).toBe('senior-enrollment-cert');
  });

  it('preserves verified_qa highest priority verbatim answer and zero fake reasoning while attaching light scoping metadata', async () => {
    const store = createIsolatedStore();
    const res = await handleChatQuery(
      { message: '我想请假', cohort: '2026级新生' },
      createDeps(store)
    );

    const expectedQa = store.verifiedQAs.find((q) => q.id === 'qa-leave-days')!;
    expect(res.mode).toBe('verified_qa');
    expect(res.answer).toBe(expectedQa.answer);
    expect(res.reasoning).toBeUndefined();
    expect(res.focusTopic?.scopingSource).toBe('verified_qa');
    expect(res.scopingTrace?.scopingMode).toBe('verified_qa');
  });
});
