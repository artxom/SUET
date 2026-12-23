import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import type {
  CampusProcessGuide,
  ChatRequest,
  DocumentStatus,
  LlmConfigUpdateRequest,
  LlmProviderPresetId,
  PolicyDocument,
  SystemStatus,
  VerifiedQA,
} from '../shared/types.js';
import { loadConfig, type AppConfig } from './core/config.js';
import {
  createLLMClient,
  isValidHttpUrl,
  LLM_PROVIDER_PRESETS,
  type FetchLike,
  type LLMClient,
  type RuntimeLlmConfig,
} from './core/llmClient.js';
import {
  AppError,
  applySecurityMiddleware,
  createErrorHandler,
  createRateLimiter,
  sanitizeErrorMessage,
} from './core/security.js';
import { createStore, type CampusStore } from './core/storage.js';
import { APP_VERSION, DATA_SCHEMA_VERSION } from './core/version.js';
import {
  evaluateGuardrails,
  evaluateOutputGuardrails,
  maskPIIInText,
} from './modules/guardrails/index.js';
import { cleanAndChunkDocument } from './modules/ingestion/index.js';
import {
  generateGuideWithAI,
  matchGuidesForQuery,
  resolveMediaFilePath,
  saveUploadedMedia,
} from './modules/mediaGuides/index.js';
import { submitPrivateForm } from './modules/privacyForms/index.js';
import { handleChatQuery, streamChatQuery } from './modules/rag/index.js';

export interface CreateAppOptions {
  rootDir?: string;
  dataDir?: string;
  runtimeDir?: string;
  vaultDir?: string;
  env?: NodeJS.ProcessEnv;
  isSmokeTest?: boolean;
  store?: CampusStore;
  llmClient?: LLMClient;
  fetcher?: FetchLike;
  disableRateLimit?: boolean;
  rateLimitChatMax?: number;
  rateLimitFormMax?: number;
  rateLimitWindowMs?: number;
  serveStatic?: boolean;
}

export interface CreatedApp {
  app: Express;
  store: CampusStore;
  config: AppConfig;
  llmClient: LLMClient;
}

const MAX_CHAT_MESSAGE_LENGTH = 4000;
const MAX_POLICY_CONTENT_LENGTH = 200_000;
const MAX_SHORT_TEXT_LENGTH = 200;
const MAX_QA_QUESTION_LENGTH = 500;
const MAX_QA_ANSWER_LENGTH = 4000;

const VALID_PRESET_IDS = new Set<LlmProviderPresetId>([
  'deepseek',
  'dashscope',
  'volcengine',
  'siliconflow',
  'moonshot',
  'openai',
  'gemini',
  'custom',
]);

function assertOptionalString(
  value: unknown,
  fieldLabel: string,
  maxLen: number
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new AppError(`${fieldLabel}格式无效`, 400);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new AppError(`${fieldLabel}长度不能超过 ${maxLen} 字符`, 400);
  }
  return trimmed;
}

function assertOptionalStringArray(
  value: unknown,
  fieldLabel: string,
  maxItems: number,
  maxItemLen: number
): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) {
    throw new AppError(`${fieldLabel}必须为数组`, 400);
  }
  if (value.length > maxItems) {
    throw new AppError(`${fieldLabel}数量不能超过 ${maxItems} 项`, 400);
  }
  const cleaned: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new AppError(`${fieldLabel}包含无效项`, 400);
    }
    const trimmed = item.trim();
    if (trimmed.length > maxItemLen) {
      throw new AppError(`${fieldLabel}单项长度不能超过 ${maxItemLen} 字符`, 400);
    }
    if (trimmed) {
      cleaned.push(trimmed);
    }
  }
  return cleaned;
}

function assertOptionalNumber(
  value: unknown,
  fieldLabel: string,
  min: number,
  max: number
): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new AppError(`${fieldLabel}必须在 ${min} 到 ${max} 之间`, 400);
  }
  return num;
}

function safeDecodeHeader(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    return decodeURIComponent(value.trim());
  } catch {
    return value.trim();
  }
}

function parseLlmConfigUpdate(body: Record<string, unknown>): LlmConfigUpdateRequest {
  const patch: LlmConfigUpdateRequest = {};

  if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);
  if (body.presetId !== undefined) {
    if (typeof body.presetId !== 'string' || !VALID_PRESET_IDS.has(body.presetId as LlmProviderPresetId)) {
      throw new AppError('不支持的大模型服务商预设标识', 400);
    }
    patch.presetId = body.presetId as LlmProviderPresetId;
  }
  const providerName = assertOptionalString(body.providerName, '服务商名称', 120);
  if (providerName !== undefined && providerName.length > 0) {
    patch.providerName = providerName;
  }
  const baseUrl = assertOptionalString(body.baseUrl, 'API Base URL', 300);
  if (baseUrl !== undefined && baseUrl.length > 0) {
    if (!isValidHttpUrl(baseUrl)) {
      throw new AppError('API Base URL 必须为有效的 http:// 或 https:// 地址', 400);
    }
    patch.baseUrl = baseUrl;
  }
  const model = assertOptionalString(body.model, '模型名称', 160);
  if (model !== undefined && model.length > 0) {
    patch.model = model;
  }
  const apiKey = assertOptionalString(body.apiKey, 'API Key', 512);
  if (apiKey !== undefined && apiKey.length > 0) {
    patch.apiKey = apiKey;
  }
  if (body.clearApiKey === true) {
    patch.clearApiKey = true;
  }

  const temperature = assertOptionalNumber(body.temperature, '温度参数', 0, 2);
  if (temperature !== undefined) patch.temperature = temperature;

  const maxTokens = assertOptionalNumber(body.maxTokens, '最大输出 Token', 128, 32_768);
  if (maxTokens !== undefined) patch.maxTokens = Math.round(maxTokens);

  const timeoutMs = assertOptionalNumber(body.timeoutMs, '超时时间', 3_000, 180_000);
  if (timeoutMs !== undefined) patch.timeoutMs = Math.round(timeoutMs);

  if (body.enableStreaming !== undefined) patch.enableStreaming = Boolean(body.enableStreaming);
  if (body.enableReasoning !== undefined) patch.enableReasoning = Boolean(body.enableReasoning);
  if (body.polishVerifiedQAWithLlm !== undefined) {
    patch.polishVerifiedQAWithLlm = Boolean(body.polishVerifiedQAWithLlm);
  }

  if (body.pricing !== undefined && body.pricing !== null) {
    if (typeof body.pricing !== 'object' || Array.isArray(body.pricing)) {
      throw new AppError('计费单价配置格式无效', 400);
    }
    const rawPricing = body.pricing as Record<string, unknown>;
    const pricingPatch: LlmConfigUpdateRequest['pricing'] = {};
    if (rawPricing.currency !== undefined) {
      if (rawPricing.currency !== 'CNY' && rawPricing.currency !== 'USD') {
        throw new AppError('计费币种仅支持 CNY 或 USD', 400);
      }
      pricingPatch.currency = rawPricing.currency;
    }
    const inputPrice = assertOptionalNumber(rawPricing.inputPricePer1M, '输入单价', 0, 10_000);
    if (inputPrice !== undefined) pricingPatch.inputPricePer1M = inputPrice;

    const outputPrice = assertOptionalNumber(rawPricing.outputPricePer1M, '输出单价', 0, 10_000);
    if (outputPrice !== undefined) pricingPatch.outputPricePer1M = outputPrice;

    const cachePrice = assertOptionalNumber(
      rawPricing.cacheHitInputPricePer1M,
      '缓存命中单价',
      0,
      10_000
    );
    if (cachePrice !== undefined) pricingPatch.cacheHitInputPricePer1M = cachePrice;

    const budgetLimit = assertOptionalNumber(
      rawPricing.monthlyBudgetLimit,
      '月度预算上限',
      0,
      1_000_000
    );
    if (budgetLimit !== undefined) pricingPatch.monthlyBudgetLimit = budgetLimit;

    if (rawPricing.fallbackOfflineOnBudgetExceeded !== undefined) {
      pricingPatch.fallbackOfflineOnBudgetExceeded = Boolean(
        rawPricing.fallbackOfflineOnBudgetExceeded
      );
    }
    patch.pricing = pricingPatch;
  }

  return patch;
}

function parseByteRange(
  rangeHeader: string,
  fileSize: number
): { start: number; end: number } | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'unsatisfiable';

  let start: number;
  let end: number;

  if (!rawStart) {
    // Suffix byte range: bytes=-500
    const suffixLen = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return 'unsatisfiable';
    start = Math.max(0, fileSize - suffixLen);
    end = fileSize - 1;
  } else {
    start = Number.parseInt(rawStart, 10);
    end = rawEnd ? Number.parseInt(rawEnd, 10) : fileSize - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return 'unsatisfiable';
    end = Math.min(end, fileSize - 1);
  }

  if (start < 0 || start >= fileSize || end < start) {
    return 'unsatisfiable';
  }
  return { start, end };
}

export function createApp(options: CreateAppOptions = {}): CreatedApp {
  const config = loadConfig({
    env: options.env,
    rootDir: options.rootDir,
    dataDir: options.dataDir,
    runtimeDir: options.runtimeDir,
    vaultDir: options.vaultDir,
    isSmokeTest: options.isSmokeTest,
  });

  const store =
    options.store ??
    createStore({
      env: options.env,
      rootDir: config.rootDir,
      dataDir: config.dataDir,
      runtimeDir: config.runtimeDir,
      vaultDir: config.vaultDir,
      secret: config.privacyEncryptionSecret,
      nodeEnv: config.nodeEnv,
      isSmokeTest: config.isSmokeTest,
    });

  // Fail-fast in production if PRIVACY_ENCRYPTION_SECRET is weak/missing,
  // and ensure dev/demo/smoke vault key exists with 0600 permissions.
  store.getEncryptionSecret();

  const llmClient =
    options.llmClient ??
    createLLMClient({
      getConfig: () => store.getLlmRuntimeConfig(),
      fetcher: options.fetcher,
    });

  const app = express();
  applySecurityMiddleware(app, { allowedOrigins: config.corsAllowedOrigins });
  app.use(express.json({ limit: '4mb' }));

  const rateLimitEnabled = options.disableRateLimit
    ? false
    : config.nodeEnv !== 'test' ||
      options.rateLimitChatMax !== undefined ||
      options.rateLimitFormMax !== undefined;

  const chatRateLimiter = createRateLimiter({
    windowMs: options.rateLimitWindowMs ?? config.rateLimitWindowMs,
    max: options.rateLimitChatMax ?? config.rateLimitChatMax,
    enabled: rateLimitEnabled,
    message: '提问频率过高，请稍后再试',
  });

  const formRateLimiter = createRateLimiter({
    windowMs: options.rateLimitWindowMs ?? config.rateLimitWindowMs,
    max: options.rateLimitFormMax ?? config.rateLimitFormMax,
    enabled: rateLimitEnabled,
    message: '表单提交过于频繁，请稍后再试',
  });

  function buildSystemStatus(): SystemStatus {
    const llmCfg = llmClient.getConfig();
    const adminCfg = store.getLlmAdminConfig();
    const usageStats = store.getLlmUsageStats(adminCfg.pricing);
    const activeDocs = store.policies.filter((d) => d.status === 'active').length;
    const archivedDocs = store.policies.filter((d) => d.status === 'archived').length;
    const totalChunks = store.policies.reduce((sum, d) => sum + d.chunks.length, 0);
    const activeVerifiedQAs = store.verifiedQAs.filter((q) => q.status === 'active').length;
    const activeGuides = store.guides.filter((g) => g.status === 'active');
    const videoGuideCount = activeGuides.filter((g) => Boolean(g.video)).length;

    return {
      appVersion: APP_VERSION,
      schemaVersion: DATA_SCHEMA_VERSION,
      llmMode: llmCfg.isLive ? 'live_llm' : 'offline_demo',
      llmProvider: llmCfg.providerName,
      llmModel: llmCfg.isLive ? llmCfg.model : 'grounded-offline-synthesizer',
      enableReasoning: adminCfg.enableReasoning,
      enableStreaming: adminCfg.enableStreaming,
      externalPlatformName: config.externalPlatformName,
      externalWebhookConfigured: Boolean(config.externalPlatformWebhookUrl),
      stats: {
        activeDocs,
        archivedDocs,
        totalChunks,
        activeVerifiedQAs,
        auditBlockedCount: store.auditLogs.length,
        formSubmissionCount: store.submissions.length,
        guideCount: activeGuides.length,
        videoGuideCount,
        totalTokensUsed: usageStats.totalTokens,
        totalEstimatedCost: usageStats.totalEstimatedCost,
        billingCurrency: usageStats.currency,
      },
    };
  }

  function createRagDependencies(abortSignal?: AbortSignal) {
    return {
      store,
      guardrails: {
        evaluateGuardrails,
        evaluateOutputGuardrails,
        maskPIIInText,
      },
      llmClient,
      matchGuides: matchGuidesForQuery,
      getLlmAdminConfig: () => store.getLlmAdminConfig(),
      isBudgetExceeded: () => store.getLlmUsageStats(store.getLlmAdminConfig().pricing).budgetExceeded,
      onUsageRecorded: (record: Parameters<CampusStore['recordLlmUsage']>[0]) =>
        store.recordLlmUsage(record),
      onVerifiedQaHit: (cohort?: string, latencyMs?: number) =>
        store.recordVerifiedQaHit(cohort, latencyMs),
      abortSignal,
    };
  }

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      version: APP_VERSION,
      schemaVersion: DATA_SCHEMA_VERSION,
      timestamp: new Date().toISOString(),
    });
  });

  // Bootstrap initial state for frontend
  app.get('/api/bootstrap', (_req, res) => {
    res.json({
      college: store.collegeConfig,
      forms: store.forms,
      guides: store.guides,
      status: buildSystemStatus(),
    });
  });

  // Student chat endpoint (Guardrails -> Verified QA -> Versioned RAG -> Grounded LLM / Offline)
  app.post('/api/chat', chatRateLimiter, async (req, res, next) => {
    try {
      const body = (req.body || {}) as Partial<ChatRequest>;
      const message = assertOptionalString(body.message, '提问内容', MAX_CHAT_MESSAGE_LENGTH);
      if (!message) {
        throw new AppError('请输入需要咨询的问题', 400);
      }
      const cohort =
        assertOptionalString(body.cohort, '年级', 64) || store.collegeConfig.defaultCohort;
      const enableReasoning =
        body.enableReasoning !== undefined ? Boolean(body.enableReasoning) : undefined;

      const result = await handleChatQuery(
        { message, cohort, enableReasoning },
        createRagDependencies()
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Student streaming chat endpoint (SSE text/event-stream with live trace, reasoning & answer deltas)
  app.post('/api/chat/stream', chatRateLimiter, async (req, res, next) => {
    let message: string | undefined;
    let cohort: string;
    let enableReasoning: boolean | undefined;

    try {
      const body = (req.body || {}) as Partial<ChatRequest>;
      message = assertOptionalString(body.message, '提问内容', MAX_CHAT_MESSAGE_LENGTH);
      if (!message) {
        throw new AppError('请输入需要咨询的问题', 400);
      }
      cohort =
        assertOptionalString(body.cohort, '年级', 64) || store.collegeConfig.defaultCohort;
      enableReasoning =
        body.enableReasoning !== undefined ? Boolean(body.enableReasoning) : undefined;
    } catch (err) {
      next(err);
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.removeHeader('Pragma');
    res.flushHeaders();

    const abortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClientClose);
    req.on('aborted', onClientClose);

    const writeEvent = (payload: unknown) => {
      if (res.writableEnded || abortController.signal.aborted) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      await streamChatQuery(
        { message, cohort, enableReasoning },
        createRagDependencies(abortController.signal),
        (ev) => writeEvent(ev)
      );
    } catch (err) {
      writeEvent({
        type: 'error',
        error: sanitizeErrorMessage(err, '流式对话处理失败，请稍后重试'),
      });
    } finally {
      res.off('close', onClientClose);
      req.off('aborted', onClientClose);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // =============================
  // 辅导员端大模型配置与 Token 计费统计
  // =============================

  app.get('/api/llm/config', (_req, res) => {
    res.json({
      config: store.getLlmAdminConfig(),
      presets: LLM_PROVIDER_PRESETS,
    });
  });

  app.put('/api/llm/config', (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const patch = parseLlmConfigUpdate(body);
      const updated = store.saveLlmConfig(patch);
      res.json({
        config: updated,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/llm/test', async (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const patch = parseLlmConfigUpdate(body);
      const current = store.getLlmRuntimeConfig();

      const override: Partial<RuntimeLlmConfig> = {
        presetId: patch.presetId ?? current.presetId,
        rawProviderName: patch.providerName ?? current.rawProviderName,
        baseUrl: patch.baseUrl ?? current.baseUrl,
        model: patch.model ?? current.model,
        apiKey: patch.clearApiKey ? '' : (patch.apiKey ?? current.apiKey),
        temperature: patch.temperature ?? current.temperature,
        maxTokens: patch.maxTokens ?? current.maxTokens,
        timeoutMs: patch.timeoutMs ?? current.timeoutMs,
        enableReasoning: patch.enableReasoning ?? current.enableReasoning,
        pricing: {
          ...current.pricing,
          ...(patch.pricing || {}),
        },
      };

      const testResult = await llmClient.testConnection(override);

      store.recordLlmUsage({
        id: `usage-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: testResult.testedAt,
        scene: 'connectivity_test',
        providerName: testResult.providerName,
        model: testResult.model,
        mode: 'live_llm',
        inputTokens: testResult.usage?.inputTokens ?? 0,
        outputTokens: testResult.usage?.outputTokens ?? 0,
        reasoningTokens: testResult.usage?.reasoningTokens ?? 0,
        cachedInputTokens: testResult.usage?.cachedInputTokens,
        totalTokens: testResult.usage?.totalTokens ?? 0,
        estimatedCost: testResult.usage?.estimatedCost ?? 0,
        currency: testResult.usage?.currency ?? current.pricing.currency,
        latencyMs: testResult.latencyMs,
        success: testResult.ok,
        errorMessage: testResult.ok ? undefined : testResult.error,
      });

      res.json(testResult);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/llm/usage', (_req, res) => {
    const adminCfg = store.getLlmAdminConfig();
    res.json({
      stats: store.getLlmUsageStats(adminCfg.pricing),
    });
  });

  app.post('/api/llm/usage/reset', (_req, res, next) => {
    try {
      const adminCfg = store.getLlmAdminConfig();
      const stats = store.resetLlmUsage(adminCfg.pricing);
      res.json({ stats });
    } catch (err) {
      next(err);
    }
  });

  // =============================
  // 结构化办事导览、AI 生成与本地视频管理
  // =============================

  app.get('/api/guides', (_req, res) => {
    res.json({ guides: store.guides });
  });

  app.post('/api/guides/generate', async (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const docId = assertOptionalString(body.docId, '关联制度标识', 100);
      const topic = assertOptionalString(body.topic, '导览主题', MAX_SHORT_TEXT_LENGTH);
      const rawText = assertOptionalString(body.rawText, '制度正文', MAX_POLICY_CONTENT_LENGTH);
      const targetCohorts = assertOptionalStringArray(body.targetCohorts, '适用年级', 20, 64);

      if (!docId && !topic && !rawText) {
        throw new AppError('请选择现行制度、填写导览主题或粘贴办事正文后再生成', 400);
      }

      const sourceDoc = docId ? store.policies.find((p) => p.id === docId) : undefined;
      if (docId && !sourceDoc) {
        throw new AppError('未找到指定的关联制度文档', 404);
      }

      const result = await generateGuideWithAI(
        {
          docId,
          topic,
          rawText,
          targetCohorts,
          sourceDoc,
          college: store.collegeConfig,
        },
        {
          llmClient,
          onUsageRecorded: (record) => store.recordLlmUsage(record),
        }
      );

      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/guides', (req, res, next) => {
    try {
      const body = (req.body || {}) as Partial<CampusProcessGuide>;
      const title = assertOptionalString(body.title, '导览标题', MAX_SHORT_TEXT_LENGTH);
      if (!title) {
        throw new AppError('请填写办事导览标题', 400);
      }

      const subtitle =
        assertOptionalString(body.subtitle, '导览副标题', 300) || '校园办事流程图与材料核对导览';
      const category = assertOptionalString(body.category, '导览分类', 80) || '校园办事导览';
      const campus = assertOptionalString(body.campus, '适用校区', 100) || '杨浦校区';
      const serviceHours = assertOptionalString(body.serviceHours, '办理时间', 300);
      const contactInfo = assertOptionalString(body.contactInfo, '联系方式', 300);
      const docId = assertOptionalString(body.docId, '关联制度 ID', 100);
      const docTitle = assertOptionalString(body.docTitle, '关联制度标题', MAX_SHORT_TEXT_LENGTH);
      const docCode = assertOptionalString(body.docCode, '关联制度文号', 100);
      const externalVideoPrompt = assertOptionalString(
        body.externalVideoPrompt,
        '视频生成提示词',
        4000
      );
      const targetCohorts =
        assertOptionalStringArray(body.targetCohorts, '适用年级', 20, 64) ?? ['全年级'];
      const triggerKeywords =
        assertOptionalStringArray(body.triggerKeywords, '触发关键词', 40, 80) ?? [title];
      const importantWarnings =
        assertOptionalStringArray(body.importantWarnings, '重要提醒', 20, 400) ?? [];

      const newGuide: CampusProcessGuide = {
        id: `guide-${crypto.randomUUID().slice(0, 8)}`,
        title,
        subtitle,
        category,
        docId,
        docTitle,
        docCode,
        targetCohorts: targetCohorts.length > 0 ? targetCohorts : ['全年级'],
        status: body.status === 'archived' ? 'archived' : 'active',
        triggerKeywords: triggerKeywords.length > 0 ? triggerKeywords : [title],
        campus,
        serviceHours,
        contactInfo,
        importantWarnings,
        mapNodes: Array.isArray(body.mapNodes) ? body.mapNodes : [],
        materials: Array.isArray(body.materials) ? body.materials : [],
        steps: Array.isArray(body.steps) ? body.steps : [],
        video: body.video,
        mediaAssets: Array.isArray(body.mediaAssets) ? body.mediaAssets : undefined,
        storyboard: Array.isArray(body.storyboard) ? body.storyboard : undefined,
        externalVideoPrompt,
        aiGenerated: Boolean(body.aiGenerated),
        updatedAt: new Date().toISOString(),
      };

      const saved = store.addGuide(newGuide);
      res.status(201).json({
        guide: saved,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/guides/:id', (req, res, next) => {
    try {
      const body = (req.body || {}) as Partial<CampusProcessGuide>;
      const patch: Partial<CampusProcessGuide> = {};

      if (body.title !== undefined) {
        const title = assertOptionalString(body.title, '导览标题', MAX_SHORT_TEXT_LENGTH);
        if (!title) throw new AppError('导览标题不能为空', 400);
        patch.title = title;
      }
      if (body.subtitle !== undefined) {
        patch.subtitle = assertOptionalString(body.subtitle, '导览副标题', 300) ?? '';
      }
      if (body.category !== undefined) {
        patch.category = assertOptionalString(body.category, '导览分类', 80) ?? '校园办事导览';
      }
      if (body.campus !== undefined) {
        patch.campus = assertOptionalString(body.campus, '适用校区', 100) ?? '杨浦校区';
      }
      if (body.serviceHours !== undefined) {
        patch.serviceHours = assertOptionalString(body.serviceHours, '办理时间', 300);
      }
      if (body.contactInfo !== undefined) {
        patch.contactInfo = assertOptionalString(body.contactInfo, '联系方式', 300);
      }
      if (body.docId !== undefined) {
        patch.docId = assertOptionalString(body.docId, '关联制度 ID', 100);
      }
      if (body.docTitle !== undefined) {
        patch.docTitle = assertOptionalString(body.docTitle, '关联制度标题', MAX_SHORT_TEXT_LENGTH);
      }
      if (body.docCode !== undefined) {
        patch.docCode = assertOptionalString(body.docCode, '关联制度文号', 100);
      }
      if (body.externalVideoPrompt !== undefined) {
        patch.externalVideoPrompt = assertOptionalString(
          body.externalVideoPrompt,
          '视频生成提示词',
          4000
        );
      }
      if (body.status !== undefined) {
        if (body.status !== 'active' && body.status !== 'archived') {
          throw new AppError('导览状态必须为 active 或 archived', 400);
        }
        patch.status = body.status;
      }
      if (body.targetCohorts !== undefined) {
        patch.targetCohorts = assertOptionalStringArray(body.targetCohorts, '适用年级', 20, 64);
      }
      if (body.triggerKeywords !== undefined) {
        patch.triggerKeywords = assertOptionalStringArray(
          body.triggerKeywords,
          '触发关键词',
          40,
          80
        );
      }
      if (body.importantWarnings !== undefined) {
        patch.importantWarnings = assertOptionalStringArray(
          body.importantWarnings,
          '重要提醒',
          20,
          400
        );
      }
      if (Array.isArray(body.mapNodes)) patch.mapNodes = body.mapNodes;
      if (Array.isArray(body.materials)) patch.materials = body.materials;
      if (Array.isArray(body.steps)) patch.steps = body.steps;
      if (Array.isArray(body.storyboard)) patch.storyboard = body.storyboard;
      if (body.video !== undefined) patch.video = body.video;
      if (Array.isArray(body.mediaAssets)) patch.mediaAssets = body.mediaAssets;

      const updated = store.updateGuide(req.params.id, patch);
      if (!updated) {
        throw new AppError('未找到指定的办事导览', 404);
      }

      res.json({
        guide: updated,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/guides/:id', (req, res, next) => {
    try {
      const removed = store.deleteGuide(req.params.id);
      if (!removed) {
        throw new AppError('未找到指定的办事导览', 404);
      }
      res.json({
        ok: true,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Local media upload (MP4 / WebM / MOV / GIF up to 60MB with magic-byte validation)
  app.post(
    '/api/media/upload',
    express.raw({ type: 'application/octet-stream', limit: '62mb' }),
    (req, res, next) => {
      try {
        const buffer = req.body;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          throw new AppError('请通过二进制流上传有效的视频或动图文件', 400);
        }

        const filename = safeDecodeHeader(req.headers['x-file-name']);
        const title = safeDecodeHeader(req.headers['x-media-title']);
        const guideId = assertOptionalString(
          typeof req.headers['x-guide-id'] === 'string' ? req.headers['x-guide-id'] : undefined,
          '导览标识',
          100
        );
        const mimeType =
          typeof req.headers['x-mime-type'] === 'string' ? req.headers['x-mime-type'].trim() : undefined;

        if (guideId && !store.guides.some((g) => g.id === guideId)) {
          throw new AppError('未找到要绑定视频的目标导览卡片', 404);
        }

        const media = saveUploadedMedia(
          buffer,
          { filename, title, mimeType },
          store.getRuntimeMediaDir()
        );

        let updatedGuide: CampusProcessGuide | undefined;
        if (guideId) {
          const result = store.updateGuide(guideId, { video: media });
          if (result) {
            updatedGuide = result;
          }
        }

        res.status(201).json({
          media,
          guide: updatedGuide,
          status: buildSystemStatus(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Secure media streaming with full HTTP Range support (206 Partial Content / 200 OK)
  app.get('/api/media/:filename', (req, res, next) => {
    try {
      const resolved = resolveMediaFilePath(
        req.params.filename,
        store.getRuntimeMediaDir(),
        store.getSeedMediaDir()
      );
      if (!resolved) {
        throw new AppError('未找到指定的媒体文件', 404);
      }

      const { filePath, mimeType, sizeBytes } = resolved;
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.removeHeader('Pragma');

      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && rangeHeader.trim()) {
        const parsedRange = parseByteRange(rangeHeader, sizeBytes);
        if (parsedRange === 'unsatisfiable') {
          res.setHeader('Content-Range', `bytes */${sizeBytes}`);
          res.status(416).end();
          return;
        }
        if (parsedRange) {
          const { start, end } = parsedRange;
          const chunkSize = end - start + 1;
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${sizeBytes}`);
          res.setHeader('Content-Length', String(chunkSize));
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          const stream = fs.createReadStream(filePath, { start, end });
          res.on('close', () => stream.destroy());
          stream.on('error', () => {
            if (!res.headersSent) {
              res.status(500).end();
            } else {
              res.end();
            }
          });
          stream.pipe(res);
          return;
        }
      }

      res.status(200);
      res.setHeader('Content-Length', String(sizeBytes));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath);
      res.on('close', () => stream.destroy());
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(500).end();
        } else {
          res.end();
        }
      });
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  });

  // Policy documents governance
  app.get('/api/policies', (_req, res) => {
    res.json({ policies: store.policies });
  });

  app.get('/api/policies/:id', (req, res, next) => {
    try {
      const doc = store.policies.find((d) => d.id === req.params.id);
      if (!doc) {
        throw new AppError('未找到该制度文档', 404);
      }
      res.json({ policy: doc });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/policies/preview-clean', (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawContent = assertOptionalString(
        body.rawContent,
        '制度正文',
        MAX_POLICY_CONTENT_LENGTH
      );
      if (!rawContent) {
        throw new AppError('请先粘贴或上传制度文档正文', 400);
      }
      const title =
        assertOptionalString(body.title, '制度标题', MAX_SHORT_TEXT_LENGTH) || '未命名学院制度';
      const docCode =
        assertOptionalString(body.docCode, '发文字号', 100) || '院发〔2026〕新文件';
      const department =
        assertOptionalString(body.department, '发文部门', 100) || '学院学工办';
      const academicYear = assertOptionalString(body.academicYear, '适用学年', 40) || '2026-2027';
      const cohorts = assertOptionalStringArray(body.targetCohorts, '适用年级', 20, 64);

      const preview = cleanAndChunkDocument({
        title,
        docCode,
        department,
        academicYear,
        targetCohorts: cohorts && cohorts.length > 0 ? cohorts : ['全年级'],
        rawContent,
      });
      res.json(preview);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/policies', (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const title = assertOptionalString(body.title, '制度标题', MAX_SHORT_TEXT_LENGTH);
      const rawContent = assertOptionalString(
        body.rawContent,
        '制度正文',
        MAX_POLICY_CONTENT_LENGTH
      );
      if (!title || !rawContent) {
        throw new AppError('请填写制度标题与正文内容', 400);
      }

      const docCode = assertOptionalString(body.docCode, '发文字号', 100) || '院学字〔2026〕新发';
      const department = assertOptionalString(body.department, '发文部门', 100) || '学院学工办';
      const academicYear = assertOptionalString(body.academicYear, '适用学年', 40) || '2026-2027';
      const summary = assertOptionalString(body.summary, '文档摘要', 500);
      const supersedeDocId = assertOptionalString(body.supersedeDocId, '替代文档标识', 100);
      const parsedCohorts = assertOptionalStringArray(body.targetCohorts, '适用年级', 20, 64);
      const cohorts = parsedCohorts && parsedCohorts.length > 0 ? parsedCohorts : ['全年级'];

      const docId = `doc-${crypto.randomUUID().slice(0, 8)}`;
      const cleaned = cleanAndChunkDocument({
        docId,
        title,
        docCode,
        department,
        academicYear,
        targetCohorts: cohorts,
        rawContent,
      });

      if (cleaned.chunks.length === 0) {
        throw new AppError('清洗后未能提取有效条款，请检查正文内容', 400);
      }

      const now = new Date().toISOString();
      const newDoc: PolicyDocument = {
        id: docId,
        title,
        docCode,
        department,
        academicYear,
        targetCohorts: cohorts,
        status: 'active',
        effectiveDate: now.slice(0, 10),
        summary:
          summary ||
          `共清洗并提取 ${cleaned.chunks.length} 条正式条款（适用：${cohorts.join('/')}）`,
        rawContent: cleaned.cleanedText,
        chunks: cleaned.chunks,
        updatedAt: now,
      };

      const { policy, archivedOldDocTitle } = store.addPolicy(newDoc, { supersedeDocId });

      res.status(201).json({
        policy,
        removedArtifacts: cleaned.removedArtifacts,
        archivedOldDocTitle,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/policies/:id/status', (req, res, next) => {
    try {
      const { status } = (req.body || {}) as { status?: DocumentStatus };
      if (status !== 'active' && status !== 'archived') {
        throw new AppError('状态必须为 active 或 archived', 400);
      }
      const policy = store.setPolicyStatus(req.params.id, status);
      if (!policy) {
        throw new AppError('未找到指定制度文档', 404);
      }
      res.json({ policy, status: buildSystemStatus() });
    } catch (err) {
      next(err);
    }
  });

  // Verified QAs management
  app.get('/api/verified-qas', (_req, res) => {
    res.json({ verifiedQAs: store.verifiedQAs });
  });

  app.post('/api/verified-qas', (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const question = assertOptionalString(body.question, '标准问题', MAX_QA_QUESTION_LENGTH);
      const answer = assertOptionalString(body.answer, '核准答案', MAX_QA_ANSWER_LENGTH);
      if (!question || !answer) {
        throw new AppError('请填写标准问题和人工校准答案', 400);
      }

      const variants = assertOptionalStringArray(body.variants, '相似问法', 20, 300) ?? [];
      const docTitle =
        assertOptionalString(body.docTitle, '依据文档标题', MAX_SHORT_TEXT_LENGTH) ||
        '学院学工办人工核准细则';
      const docCode = assertOptionalString(body.docCode, '发文字号', 100) || '人工核准';
      const clauseNumber =
        assertOptionalString(body.clauseNumber, '条款号', 100) || '高频核准条款';
      const academicYear = assertOptionalString(body.academicYear, '适用学年', 40) || '2026-2027';
      const parsedCohorts = assertOptionalStringArray(body.targetCohorts, '适用年级', 20, 64);

      const newQA: VerifiedQA = {
        id: `qa-${crypto.randomUUID().slice(0, 8)}`,
        question,
        variants,
        answer,
        docId: 'custom-verified',
        docTitle,
        docCode,
        clauseNumber,
        academicYear,
        targetCohorts: parsedCohorts && parsedCohorts.length > 0 ? parsedCohorts : ['全年级'],
        status: 'active',
        updatedAt: new Date().toISOString(),
      };

      const saved = store.addVerifiedQA(newQA);
      res.status(201).json({ qa: saved, status: buildSystemStatus() });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/verified-qas/:id/status', (req, res, next) => {
    try {
      const { status } = (req.body || {}) as { status?: DocumentStatus };
      if (status !== 'active' && status !== 'archived') {
        throw new AppError('状态无效', 400);
      }
      const qa = store.setVerifiedQAStatus(req.params.id, status);
      if (!qa) {
        throw new AppError('未找到该校准 QA', 404);
      }
      res.json({ qa, status: buildSystemStatus() });
    } catch (err) {
      next(err);
    }
  });

  // Security guardrail audit logs
  app.get('/api/audit-logs', (_req, res) => {
    res.json({ logs: store.auditLogs });
  });

  // Privacy-isolated encrypted forms submission
  app.post('/api/forms/submit', formRateLimiter, async (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const formId = assertOptionalString(body.formId, '表单标识', 64);
      const cohort =
        assertOptionalString(body.cohort, '年级', 64) || store.collegeConfig.defaultCohort;
      if (!formId || !body.values || typeof body.values !== 'object') {
        throw new AppError('表单参数不完整', 400);
      }

      const result = await submitPrivateForm(
        {
          formId,
          cohort,
          values: body.values as Record<string, unknown>,
        },
        {
          store,
          webhookUrl: config.externalPlatformWebhookUrl,
          externalPlatformName: config.externalPlatformName,
          fetcher: options.fetcher,
        }
      );

      res.status(201).json({
        ...result,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Masked submission ledger (never exposes encryptedPayload)
  app.get('/api/forms/submissions', (_req, res) => {
    res.json({
      submissions: store.submissions.map((item) => item.record),
    });
  });

  // Update college branding & counselor contact config
  app.patch('/api/college-config', (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const college = store.updateCollegeConfig({
        universityName: assertOptionalString(body.universityName, '学校名称', MAX_SHORT_TEXT_LENGTH),
        collegeName: assertOptionalString(body.collegeName, '学院名称', MAX_SHORT_TEXT_LENGTH),
        assistantName: assertOptionalString(body.assistantName, '助手名称', MAX_SHORT_TEXT_LENGTH),
        office: assertOptionalString(body.office, '办公地点', MAX_SHORT_TEXT_LENGTH),
        phone: assertOptionalString(body.phone, '联系电话', MAX_SHORT_TEXT_LENGTH),
        workingHours: assertOptionalString(body.workingHours, '办公时间', MAX_SHORT_TEXT_LENGTH),
      });
      res.json({ college });
    } catch (err) {
      next(err);
    }
  });

  // Reset demo runtime state cleanly (preserves Layer 2 vault LLM API key!)
  app.post('/api/demo/reset', (_req, res, next) => {
    try {
      store.resetRuntime();
      res.json({
        ok: true,
        college: store.collegeConfig,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Explicit 404 for unknown API endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: '请求的接口不存在' });
  });

  // Serve built H5 client in production
  const clientDistDir = path.join(store.getRootDir(), 'dist', 'client');
  if (options.serveStatic !== false && fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  app.use(createErrorHandler());

  return { app, store, config, llmClient };
}
