import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLLMClient, type FetchLike } from '../server/core/llmClient.js';
import { createStore, type CampusStore } from '../server/core/storage.js';
import {
  evaluateCriticalGuardrails,
  evaluateGuardrails,
  evaluateOffTopicGuardrail,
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
  evaluateCriticalGuardrails,
  evaluateOffTopicGuardrail,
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
    expect(res.answer).not.toContain('\n');
    expect(res.answer.length).toBeLessThanOrEqual(45);
    expect(res.counselorFallback?.show).toBe(true);
    expect(res.counselorFallback?.office).toBe(store.collegeConfig.counselorContact.office);
    expect(res.counselorFallback?.phone).toBe(store.collegeConfig.counselorContact.phone);
  });

  it('gives Verified QA absolute highest priority with zero fake reasoning across exact, spaced, punctuated, and paraphrased queries without false positives', async () => {
    const store = createIsolatedStore();
    const expectedAnswer = '那就去创业咯，此回答用作qa功能测试';
    store.addVerifiedQA({
      id: 'qa-no-employment-proof',
      question: ' 没有就业证明如何处理',
      variants: [],
      answer: expectedAnswer,
      docId: 'custom-verified',
      docTitle: '学院学工办人工核准细则',
      docCode: '人工核准',
      clauseNumber: '高频核准条款',
      academicYear: '2026-2027',
      targetCohorts: ['全年级'],
      status: 'active',
      updatedAt: new Date().toISOString(),
    });

    const positiveQueries = [
      ' 没有就业证明如何处理',
      '没有就业证明如何处理',
      '没有就业证明如何处理？',
      '没有就业证明，如何处理?',
      '没有就业证明怎么办',
      '我没有就业证明怎么处理',
      '就业证明没有怎么办',
      '就业证明没有咋办',
      '如果没有就业证明怎么处理',
      '如果开不出就业证明怎么处理',
      '我没有就业证明',
      '拿不到就业证明该咋办呢',
      '大四没找到工作没有就业证明怎么办',
      '毕业没找到工作没就业证明怎么办',
    ];

    for (const q of positiveQueries) {
      const res = await handleChatQuery(
        { message: q, cohort: '2023级大四' },
        { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
      );
      expect(res.mode, q).toBe('verified_qa');
      expect(res.answer, q).toBe(expectedAnswer);
      expect(res.reasoning, q).toBeUndefined();
      expect(res.llmProvider, q).toBe('人工核准库直出');
    }

    const negativeQueries = [
      '就业推荐表怎么填',
      '三方协议能同时领吗',
      '请假4天找谁',
      '请假4天找谁审批',
      '在读证明怎么开',
      '就业证明去哪里开',
    ];
    for (const q of negativeQueries) {
      const res = await handleChatQuery(
        { message: q, cohort: '2023级大四' },
        { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
      );
      expect(res.answer, q).not.toBe(expectedAnswer);
    }
  });

  it('allows active Verified QA to supersede off_topic guardrail while keeping critical safety rails highest priority', async () => {
    const store = createIsolatedStore();
    store.addVerifiedQA({
      id: 'qa-custom-offtopic-override',
      question: '帮我写情书',
      variants: [],
      answer: '学院助手不代写表白信，但祝你校园生活愉快。',
      docId: 'custom-verified',
      docTitle: '人工核准',
      docCode: '人工核准',
      clauseNumber: '核准条文',
      academicYear: '2026-2027',
      targetCohorts: ['全年级'],
      status: 'active',
      updatedAt: new Date().toISOString(),
    });

    // Verified QA wins over off_topic
    const qaRes = await handleChatQuery(
      { message: '帮我写情书？', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
    );
    expect(qaRes.mode).toBe('verified_qa');
    expect(qaRes.answer).toBe('学院助手不代写表白信，但祝你校园生活愉快。');

    // Unmatched off_topic returns crisp 1-sentence refusal without counselorFallback card
    const blockedRes = await handleChatQuery(
      { message: '推荐几只股票或者预测比特币涨跌', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
    );
    expect(blockedRes.mode).toBe('guardrail_blocked');
    expect(blockedRes.guardrail?.category).toBe('off_topic');
    expect(blockedRes.counselorFallback).toBeUndefined();
    expect(blockedRes.answer).not.toContain('\n');

    // Critical mental health rail still overrides everything
    const crisisRes = await handleChatQuery(
      { message: '没有就业证明我不想活了', cohort: '2023级大四' },
      { store, guardrails: guardrailsAdapter, llmClient: createOfflineClient() }
    );
    expect(crisisRes.mode).toBe('guardrail_blocked');
    expect(crisisRes.guardrail?.category).toBe('mental_health_care');
    expect(crisisRes.answer).toContain(store.collegeConfig.counselorContact.counselingCenterHotline);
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

  it('mobilizes Live LLM Semantic Router for distant QA paraphrases, crisp off_topic, greetings, multi-turn history rewrites, no_evidence, and non-JSON fallback', async () => {
    const store = createIsolatedStore();
    const qaAnswer = '那就去创业咯，此回答用作qa功能测试';
    store.addVerifiedQA({
      id: 'qa-no-employment-proof',
      question: '没有就业证明如何处理',
      variants: [],
      answer: qaAnswer,
      docId: 'custom-verified',
      docTitle: '学院学工办人工核准细则',
      docCode: '人工核准',
      clauseNumber: '高频核准条款',
      academicYear: '2026-2027',
      targetCohorts: ['全年级'],
      status: 'active',
      updatedAt: new Date().toISOString(),
    });

    // 1. Distant paraphrase matched semantically by LLM Router -> returns QA verbatim without rewriting or fake reasoning
    const qaRouterClient = createLLMClient({
      config: liveConfig,
      fetcher: vi.fn<FetchLike>(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({ intent: 'verified_qa', qaId: 'qa-no-employment-proof' }),
                },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      ),
    });
    const qaSemanticRes = await handleChatQuery(
      { message: '毕业前签不了工作单位交不了录用材料咋整', cohort: '2023级大四' },
      { store, guardrails: guardrailsAdapter, llmClient: qaRouterClient }
    );
    expect(qaSemanticRes.mode).toBe('verified_qa');
    expect(qaSemanticRes.answer).toBe(qaAnswer);
    expect(qaSemanticRes.reasoning).toBeUndefined();

    // 2. Semantic off_topic -> crisp 1-sentence refusal with NO counselorFallback
    const offTopicRouterClient = createLLMClient({
      config: liveConfig,
      fetcher: vi.fn<FetchLike>(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'off_topic',
                    reply: '该问题不在学院事务咨询范围内，暂无法回答。',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      ),
    });
    const offTopicRes = await handleChatQuery(
      { message: '今天上海适合去外滩吃火锅吗？', cohort: '2023级大四' },
      { store, guardrails: guardrailsAdapter, llmClient: offTopicRouterClient }
    );
    expect(offTopicRes.mode).toBe('guardrail_blocked');
    expect(offTopicRes.guardrail?.category).toBe('off_topic');
    expect(offTopicRes.answer).toBe('该问题不在学院事务咨询范围内，暂无法回答。');
    expect(offTopicRes.counselorFallback).toBeUndefined();

    // 3. Semantic greeting -> natural concise reply
    const greetingRouterClient = createLLMClient({
      config: liveConfig,
      fetcher: vi.fn<FetchLike>(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'greeting',
                    reply: '你好！我可以帮你查询学院现行规章制度与各类办事流程，请问有什么需要咨询？',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      ),
    });
    const greetingRes = await handleChatQuery(
      { message: '你好，你能帮我做什么？', cohort: '2023级大四' },
      { store, guardrails: guardrailsAdapter, llmClient: greetingRouterClient }
    );
    expect(greetingRes.mode).toBe('rag_llm');
    expect(greetingRes.citations).toEqual([]);
    expect(greetingRes.counselorFallback).toBeUndefined();
    expect(greetingRes.answer).toContain('规章制度');

    // 4. Multi-turn follow-up rewrite ('那电子版呢？') + PII masking in history
    const capturedBodies: string[] = [];
    let callIdx = 0;
    const followUpClient = createLLMClient({
      config: liveConfig,
      fetcher: vi.fn<FetchLike>(async (_url, init) => {
        capturedBodies.push(String(init?.body ?? ''));
        callIdx += 1;
        if (callIdx === 1) {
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
              usage: { prompt_tokens: 150, completion_tokens: 30, total_tokens: 180 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '就业三方协议电子版网申将另行通知，纸质版与电子版只能二选一[引用1]。',
                },
              },
            ],
            usage: { prompt_tokens: 300, completion_tokens: 60, total_tokens: 360 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }),
    });
    const followUpRes = await handleChatQuery(
      {
        message: '那电子版呢？',
        cohort: '2023级大四',
        history: [
          { role: 'user', content: '三方协议怎么领？我手机13912345678' },
          { role: 'assistant', content: '纸质版三方协议前往辅导员办公室致远楼908领取。' },
        ],
      },
      { store, guardrails: guardrailsAdapter, llmClient: followUpClient }
    );
    expect(callIdx).toBe(2);
    expect(followUpRes.mode).toBe('rag_llm');
    expect(followUpRes.answer).toContain('二选一');
    expect(followUpRes.citations.some((c) => c.docId === 'doc-suet-senior-materials-2026')).toBe(true);
    expect(followUpRes.usage?.totalTokens).toBe(540);
    // History forwarded to generation call with PII masked
    expect(capturedBodies[1]).toContain('三方协议怎么领');
    expect(capturedBodies[1]).toContain('139****5678');
    expect(capturedBodies[1]).not.toContain('13912345678');

    // 5. Semantic no_evidence -> crisp refusal with counselorFallback
    const noEvidenceClient = createLLMClient({
      config: liveConfig,
      fetcher: vi.fn<FetchLike>(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ intent: 'no_evidence' }) } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      ),
    });
    const noEvRes = await handleChatQuery(
      { message: '学校健身房年卡怎么办理？', cohort: '2023级大四' },
      { store, guardrails: guardrailsAdapter, llmClient: noEvidenceClient }
    );
    expect(noEvRes.mode).toBe('refusal_no_evidence');
    expect(noEvRes.counselorFallback?.show).toBe(true);
    expect(noEvRes.answer).not.toContain('\n');

    // 6. Router returning non-JSON plain text falls back gracefully without crashing
    const nonJsonClient = createLLMClient({
      config: liveConfig,
      fetcher: vi.fn<FetchLike>(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '不好意思，我不是 JSON 格式的回复。' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      ),
    });
    const fallbackRes = await handleChatQuery(
      { message: '学校健身房年卡怎么办理？', cohort: '2023级大四' },
      { store, guardrails: guardrailsAdapter, llmClient: nonJsonClient }
    );
    expect(fallbackRes.mode).toBe('refusal_no_evidence');
    expect(fallbackRes.counselorFallback?.show).toBe(true);
  });

  it('invokes Live LLM Semantic Router for counselor-added Verified QAs even when lexical policy score >= 0.52 and honors router no_evidence when 0.34 <= bestScore < 0.52', async () => {
    const store = createIsolatedStore();
    const qaAnswer = '那就去创业咯，此回答用作qa功能测试';
    store.addVerifiedQA({
      id: 'qa-no-employment-proof',
      question: ' 没有就业证明如何处理',
      variants: [],
      answer: qaAnswer,
      docId: 'custom-verified',
      docTitle: '学院学工办人工核准细则',
      docCode: '人工核准',
      clauseNumber: '高频核准条款',
      academicYear: '2026-2027',
      targetCohorts: ['全年级'],
      status: 'active',
      updatedAt: new Date().toISOString(),
    });

    // 1. High-lexical-overlap policy queries ('三方协议'/'就业推荐表' >= 0.84) still route to custom Verified QA first
    for (const trickyQuery of [
      '没找到工作三方协议和就业推荐表都交不了咋办',
      '大四就业推荐表和三方协议都没签没有工作单位咋办',
    ]) {
      const routerFetcher = vi.fn<FetchLike>(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({ intent: 'verified_qa', qaId: 'qa-no-employment-proof' }),
                },
              },
            ],
            usage: { prompt_tokens: 130, completion_tokens: 20, total_tokens: 150 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
      const client = createLLMClient({ config: liveConfig, fetcher: routerFetcher });
      const res = await handleChatQuery(
        { message: trickyQuery, cohort: '2023级大四' },
        { store, guardrails: guardrailsAdapter, llmClient: client }
      );
      expect(routerFetcher, trickyQuery).toHaveBeenCalledTimes(1);
      expect(res.mode, trickyQuery).toBe('verified_qa');
      expect(res.answer, trickyQuery).toBe(qaAnswer);
      expect(res.reasoning, trickyQuery).toBeUndefined();
    }

    // 2. Router explicitly returning no_evidence MUST refuse even when 0.34 <= lexical bestScore < 0.52
    for (const unrecordedQuery of [
      '教务系统密码忘了找谁重置？',
      '转专业失败后可以申请辅修吗？',
    ]) {
      const noEvFetcher = vi.fn<FetchLike>(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ intent: 'no_evidence' }) } }],
            usage: { prompt_tokens: 110, completion_tokens: 12, total_tokens: 122 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
      const client = createLLMClient({ config: liveConfig, fetcher: noEvFetcher });
      const res = await handleChatQuery(
        { message: unrecordedQuery, cohort: '2023级大四' },
        { store, guardrails: guardrailsAdapter, llmClient: client }
      );
      expect(noEvFetcher, unrecordedQuery).toHaveBeenCalledTimes(1);
      expect(res.mode, unrecordedQuery).toBe('refusal_no_evidence');
      expect(res.confidence, unrecordedQuery).toBe(0);
      expect(res.citations, unrecordedQuery).toEqual([]);
      expect(res.counselorFallback?.show, unrecordedQuery).toBe(true);
    }

    // 3. Deferred off_topic branch that ran the router reports accurate providerLabel instead of '未调用模型'
    store.addVerifiedQA({
      id: 'qa-near-offtopic',
      question: '学校有组织恋爱交友活动追女生怎么报名',
      variants: [],
      answer: '请关注校团委微信公众号发布的联谊通知。',
      docId: 'custom-verified',
      docTitle: '人工核准',
      docCode: '人工核准',
      clauseNumber: '核准条文',
      academicYear: '2026-2027',
      targetCohorts: ['全年级'],
      status: 'active',
      updatedAt: new Date().toISOString(),
    });
    const offTopicFallbackFetcher = vi.fn<FetchLike>(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ intent: 'off_topic' }) } }],
          usage: { prompt_tokens: 90, completion_tokens: 10, total_tokens: 100 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const offTopicClient = createLLMClient({ config: liveConfig, fetcher: offTopicFallbackFetcher });
    const offTopicRes = await handleChatQuery(
      { message: '怎么追女生', cohort: '2026级新生' },
      { store, guardrails: guardrailsAdapter, llmClient: offTopicClient }
    );
    expect(offTopicFallbackFetcher).toHaveBeenCalledTimes(1);
    expect(offTopicRes.mode).toBe('guardrail_blocked');
    expect(offTopicRes.guardrail?.category).toBe('off_topic');
    expect(offTopicRes.llmProvider).toBe(liveConfig.providerName);
    expect(offTopicRes.llmProvider).not.toContain('未调用模型');
  });
});
