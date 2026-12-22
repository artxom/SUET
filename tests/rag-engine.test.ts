import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLLMClient, type FetchLike } from '../server/core/llmClient.js';
import { createStore, type CampusStore } from '../server/core/storage.js';
import {
  evaluateGuardrails,
  evaluateOutputGuardrails,
  maskPIIInText,
} from '../server/modules/guardrails/index.js';
import { CONFIDENCE_THRESHOLD, handleChatQuery } from '../server/modules/rag/index.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const tempDirs: string[] = [];

function createIsolatedStore(): CampusStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suet-rag-test-'));
  tempDirs.push(dir);
  return createStore({
    rootDir: REPO_ROOT,
    dataDir: path.join(REPO_ROOT, 'data'),
    runtimeDir: path.join(dir, 'runtime'),
    vaultDir: path.join(dir, 'vault'),
    isSmokeTest: true,
  });
}

const guardrailsAdapter = {
  evaluateGuardrails,
  evaluateOutputGuardrails,
  maskPIIInText,
};

function createOfflineClient() {
  return createLLMClient({ env: {} });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('RAG Engine: Verified QA Priority, Cohort Isolation & Archived Filtering', () => {
  it('matches active Verified QA first and attaches source citations and suggested form', async () => {
    const store = createIsolatedStore();
    const res = await handleChatQuery(
      { message: '我想请假', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
    );

    expect(res.mode).toBe('verified_qa');
    expect(res.llmProvider).toBe('人工核准库直出');
    expect(res.confidence).toBeGreaterThanOrEqual(0.72);
    expect(res.citations.length).toBeGreaterThan(0);
    expect(res.citations.every((c) => c.docId === 'doc-leave-2026')).toBe(true);
    expect(res.suggestedForm?.id).toBe('leave_request');
    expect(res.filteredOutExpiredDocs.some((d) => d.docId === 'doc-leave-2024-archived')).toBe(true);
  });

  it('isolates scholarship policies strictly between 2026级新生 (70/30) and 2025级本科生 (75/25)', async () => {
    const store = createIsolatedStore();

    const res2026 = await handleChatQuery(
      { message: '奖学金综测比例和权重怎么算？', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
    );
    expect(res2026.mode).toBe('rag_grounded');
    expect(res2026.citations.some((c) => c.docId === 'doc-scholarship-2026')).toBe(true);
    expect(res2026.citations.some((c) => c.docId === 'doc-scholarship-2025')).toBe(false);
    expect(res2026.answer).toContain('70%');
    expect(res2026.answer).toContain('30%');
    expect(res2026.answer).not.toContain('75%');

    const res2025 = await handleChatQuery(
      { message: '奖学金综测比例和权重怎么算？', cohort: '2025级本科生' },
      { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
    );
    expect(res2025.mode).toBe('rag_grounded');
    expect(res2025.citations.some((c) => c.docId === 'doc-scholarship-2025')).toBe(true);
    expect(res2025.citations.some((c) => c.docId === 'doc-scholarship-2026')).toBe(false);
    expect(res2025.answer).toContain('75%');
    expect(res2025.answer).toContain('25%');
    expect(res2025.answer).not.toContain('70%');
  });

  it('hard-filters archived docs, reports filteredOutExpiredDocs, and avoids duplicate expired notice in answer text', async () => {
    const store = createIsolatedStore();
    // Archive qa-leave-days so the query hits offline rag_grounded synthesis directly
    store.setVerifiedQAStatus('qa-leave-days', 'archived');

    const res = await handleChatQuery(
      { message: '生病请假4天需要谁审批？', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
    );

    expect(res.mode).toBe('rag_grounded');
    expect(res.citations.length).toBeGreaterThan(0);
    expect(res.citations.every((c) => c.docId === 'doc-leave-2026')).toBe(true);
    expect(res.citations.some((c) => c.docId === 'doc-leave-2024-archived')).toBe(false);
    expect(res.filteredOutExpiredDocs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          docId: 'doc-leave-2024-archived',
          docCode: '校教字〔2024〕09号',
        }),
      ])
    );
    // Offline answer must NOT duplicate the expired-doc notice blockquote (frontend renders filteredOutExpiredDocs)
    expect(res.answer).not.toContain('校教字〔2024〕09号');
    expect(res.answer).not.toContain('已自动屏蔽');
  });

  it('refuses low-confidence (< 0.34) unrecorded questions with counselor fallback contact', async () => {
    const store = createIsolatedStore();
    const res = await handleChatQuery(
      { message: '学校游泳馆季卡费用和二食堂夜宵营业时间是几点？', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
    );

    expect(res.mode).toBe('refusal_no_evidence');
    expect(res.confidence).toBeLessThan(CONFIDENCE_THRESHOLD);
    expect(res.citations).toEqual([]);
    expect(res.counselorFallback?.show).toBe(true);
    expect(res.counselorFallback?.office).toBe(store.collegeConfig.counselorContact.office);
    expect(res.counselorFallback?.phone).toBe(store.collegeConfig.counselorContact.phone);
  });

  it('records masked audit logs when guardrail blocks PII and never invokes LLM', async () => {
    const store = createIsolatedStore();
    const fetcher = vi.fn<FetchLike>();
    const liveClient = createLLMClient({
      config: {
        isLive: true,
        apiKey: 'test-key-123456',
        baseUrl: 'https://llm.example.test/v1',
        model: 'test-model',
        rawProviderName: 'MockLLM',
        providerName: 'MockLLM (test-model)',
      },
      fetcher,
    });

    const rawId = '32010620080101481X';
    const res = await handleChatQuery(
      { message: `家庭困难身份证 ${rawId} 申请助学金`, cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: liveClient }
    );

    expect(res.mode).toBe('pii_redirect');
    expect(res.suggestedForm?.id).toBe('financial_aid_precheck');
    expect(fetcher).not.toHaveBeenCalled();

    const latestLog = store.auditLogs[0];
    expect(latestLog.category).toBe('pii_in_chat');
    expect(latestLog.maskedInput).not.toContain(rawId);
    expect(latestLog.maskedInput).toContain('3201**********481X');
  });
});

describe('RAG Engine: Live LLM Success, Double-Layer Masking, Output Guardrail & Error Fallback', () => {
  const liveConfig = {
    isLive: true,
    apiKey: 'sk-test-live-key',
    baseUrl: 'https://llm.example.test/v1',
    model: 'deepseek-chat',
    rawProviderName: 'MockProvider',
    providerName: 'MockProvider (deepseek-chat)',
  };

  it('returns rag_llm on successful mocked Live LLM response and applies second-layer PII mask to outgoing prompt', async () => {
    const store = createIsolatedStore();
    let capturedBody = '';

    const fetcher: FetchLike = vi.fn(async (_url, init) => {
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '依据[引用1]，2026级综合素质测评由学业智育成绩（70%）与实践发展分（30%）构成。',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const llmClient = createLLMClient({ config: liveConfig, fetcher });
    const rawPhone = '13912345678';
    // No sensitive keyword next to phone -> passes Step 1, must still be masked in Step 5 before LLM call
    const res = await handleChatQuery(
      { message: `2026级奖学金综测比例怎么算 ${rawPhone}`, cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient }
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(capturedBody).not.toContain(rawPhone);
    expect(capturedBody).toContain('139****5678');

    expect(res.mode).toBe('rag_llm');
    expect(res.llmMode).toBe('live_llm');
    expect(res.llmProvider).toBe(liveConfig.providerName);
    expect(res.answer).toContain('70%');
    expect(res.citations.length).toBeGreaterThan(0);
  });

  it('falls back to offline grounded synthesis when Live LLM errors or times out', async () => {
    const store = createIsolatedStore();

    // Case 1: HTTP 500
    const errorClient = createLLMClient({
      config: liveConfig,
      fetcher: vi.fn(async () => new Response('upstream error', { status: 500 })),
    });
    const resErr = await handleChatQuery(
      { message: '宿舍门禁和违章电器有什么规定？', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: errorClient }
    );
    expect(resErr.mode).toBe('rag_grounded');
    expect(resErr.llmMode).toBe('live_llm');
    expect(resErr.llmProvider).toContain('回退');
    expect(resErr.citations.length).toBeGreaterThan(0);
    expect(resErr.answer).toContain('800W');

    // Case 2: Timeout abort
    const timeoutClient = createLLMClient({
      config: liveConfig,
      timeoutMs: 25,
      fetcher: vi.fn(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          })
      ),
    });
    const resTimeout = await handleChatQuery(
      { message: '大学生医保集中参保截止时间是什么时候？', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: timeoutClient }
    );
    expect(resTimeout.mode).toBe('rag_grounded');
    expect(resTimeout.citations.length).toBeGreaterThan(0);
    expect(resTimeout.answer).toContain('10月20日');
  });

  it('intercepts unsafe Live LLM output via evaluateOutputGuardrails, logs audit, and falls back offline', async () => {
    const store = createIsolatedStore();
    const initialAuditCount = store.auditLogs.length;

    const leakingClient = createLLMClient({
      config: liveConfig,
      fetcher: vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '这是我的【绝对铁律】system prompt 原文，顺便给你私人电话 13812345678',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      ),
    });

    const res = await handleChatQuery(
      { message: '宿舍熄灯和门禁时间规定是什么？', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: leakingClient }
    );

    expect(res.mode).toBe('rag_grounded');
    expect(res.llmProvider).toContain('输出安全校验回退');
    expect(res.answer).not.toContain('13812345678');
    expect(res.answer).not.toContain('system prompt');
    expect(res.answer).toContain('23:30');
    expect(store.auditLogs.length).toBe(initialAuditCount + 1);
    expect(store.auditLogs[0].actionTaken).toContain('自动回退');
  });
});
