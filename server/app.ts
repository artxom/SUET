import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import type {
  CampusProcessGuide,
  ChatRequest,
  DocumentStatus,
  GuideMediaAsset,
  LlmConfigUpdateRequest,
  LlmPricingSource,
  LlmProviderPresetId,
  MediaStorageConfigUpdateRequest,
  MediaStoragePresetId,
  PolicyChunk,
  PolicyDocument,
  SystemStatus,
  VerifiedQA,
} from '../shared/types.js';
import { createAdminAuthManager } from './core/adminAuth.js';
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
  buildObjectKey,
  findMediaStoragePreset,
  isValidHttpOrHttpsUrl,
  MEDIA_STORAGE_PRESETS,
  sanitizeKeyPrefix,
  testS3Connection,
  uploadObjectToS3,
  VALID_MEDIA_STORAGE_PRESET_IDS,
  type RuntimeMediaStorageConfig,
} from './core/mediaStorage.js';
import {
  BUILTIN_CATALOG_UPDATED_AT,
  BUILTIN_MODEL_PRICING,
  fetchOnlinePricingCatalog,
  resolveModelPricing,
} from './core/modelCatalog.js';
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
  evaluateCriticalGuardrails,
  evaluateGuardrails,
  evaluateOffTopicGuardrail,
  evaluateOutputGuardrails,
  maskPIIInText,
} from './modules/guardrails/index.js';
import { cleanAndChunkDocument } from './modules/ingestion/index.js';
import {
  buildExternalMediaAsset,
  generateGuideWithAI,
  isVideoFilename,
  matchGuidesForQuery,
  matchGuidesWithStats,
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
const MAX_CHAT_HISTORY_ITEMS = 8;
const MAX_CHAT_HISTORY_CONTENT_LENGTH = 1200;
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
  'openrouter',
  'custom',
]);

const VALID_PRICING_SOURCES = new Set<LlmPricingSource>([
  'provider_api',
  'online_catalog',
  'builtin_catalog',
  'manual',
  'unknown',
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

function paramString(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || '' : value || '';
}

function matchesBootstrapCohort(targetCohorts: string[] | undefined, cohort: string): boolean {
  if (!targetCohorts || targetCohorts.length === 0) return true;
  if (targetCohorts.includes('全年级')) return true;
  return targetCohorts.includes(cohort);
}

function normalizePromptKey(prompt: string): string {
  return prompt
    .trim()
    .toLowerCase()
    .replace(/[\s？?。！!，,、]+/g, '');
}

function scorePolicyChunkForCohort(
  doc: PolicyDocument,
  chunk: PolicyChunk,
  cohort: string
): number {
  const isSenior = /大四|毕业|2023/.test(cohort);
  const isFreshman = /新生|大一|2026/.test(cohort);
  const isExactCohort =
    chunk.targetCohorts.includes(cohort) || doc.targetCohorts.includes(cohort);
  const matterId = chunk.matterId || '';
  const combined = `${matterId} ${chunk.matterTitle || ''} ${chunk.heading} ${chunk.followUpQuestion || ''}`;

  let score = isExactCohort ? 30 : 0;

  if (isSenior) {
    if (matterId === 'senior-transcript' || /成绩单/.test(combined)) {
      score += 100;
    } else if (matterId === 'senior-enrollment-cert' || /在读证明|在校证明/.test(combined)) {
      score += 95;
    } else if (matterId === 'senior-student-id-stamp' || /注册章/.test(combined)) {
      score += 90;
    } else if (matterId === 'senior-student-id-replace' || /学生证补办|补办学生证/.test(combined)) {
      score += 80;
    } else if (matterId === 'senior-recommendation' || /就业推荐表/.test(combined)) {
      score += 75;
    } else if (matterId === 'senior-tripartite' || /三方协议/.test(combined)) {
      score += 70;
    } else if (matterId === 'senior-ranking' || /成绩排名/.test(combined)) {
      score += 65;
    } else if (matterId === 'senior-political-review' || /政审表/.test(combined)) {
      score += 60;
    } else if (matterId === 'leave-approval-tiers') {
      score += 40;
    }
    return score;
  }

  if (isFreshman) {
    if (matterId === 'leave-approval-tiers' || /请假.*审批/.test(combined)) {
      score += 130;
    } else if (matterId === 'dorm-curfew' || /门禁|熄灯/.test(combined)) {
      score += 95;
    } else if (matterId === 'dorm-insurance' || /医保|参保/.test(combined)) {
      score += 90;
    } else if (matterId === 'dorm-appliances' || /违章电器|大功率/.test(combined)) {
      score += 65;
    } else if (matterId.startsWith('scholarship-') || /奖学金|综测/.test(combined)) {
      score += 55;
    } else if (matterId === 'aid-tiers-amount' || /助学金|困难认定/.test(combined)) {
      score += 45;
    } else if (matterId.startsWith('leave-') || /请假/.test(combined)) {
      score += 35;
    } else if (matterId === 'transfer-schedule-limit' || /转专业/.test(combined)) {
      score += 30;
    }

    if (doc.title.includes('大四') && !doc.targetCohorts.includes(cohort)) {
      score -= 40;
    }
    return score;
  }

  if (matterId === 'leave-approval-tiers' || /请假.*审批/.test(combined)) {
    score += 110;
  } else if (matterId === 'senior-enrollment-cert' || /在读证明|在校证明/.test(combined)) {
    score += 95;
  } else if (matterId.startsWith('scholarship-') || /奖学金|综测/.test(combined)) {
    score += 90;
  } else if (matterId === 'senior-transcript' || /成绩单/.test(combined)) {
    score += 80;
  } else if (matterId === 'senior-student-id-stamp' || /注册章/.test(combined)) {
    score += 75;
  } else if (matterId === 'aid-tiers-amount' || /助学金|困难认定/.test(combined)) {
    score += 65;
  } else if (matterId === 'transfer-schedule-limit' || /转专业/.test(combined)) {
    score += 55;
  }

  return score;
}

export function buildCohortSuggestedPrompts(
  policies: PolicyDocument[],
  cohorts: string[],
  maxPerCohort = 3
): Record<string, string[]> {
  const activePolicies = policies.filter((doc) => doc.status === 'active');
  const uniqueCohorts = Array.from(new Set(cohorts.map((c) => c.trim()).filter(Boolean)));
  const result: Record<string, string[]> = {};

  for (const cohort of uniqueCohorts) {
    const candidates: Array<{
      prompt: string;
      matterId?: string;
      score: number;
      order: number;
    }> = [];
    let order = 0;

    for (const doc of activePolicies) {
      if (!matchesBootstrapCohort(doc.targetCohorts, cohort)) continue;
      for (const chunk of doc.chunks) {
        if (chunk.isGeneralContext) continue;
        if (!matchesBootstrapCohort(chunk.targetCohorts, cohort)) continue;
        const prompt = chunk.followUpQuestion?.trim();
        if (!prompt) continue;

        candidates.push({
          prompt,
          matterId: chunk.matterId?.trim() || undefined,
          score: scorePolicyChunkForCohort(doc, chunk, cohort),
          order: order++,
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score || a.order - b.order);

    const seenPrompts = new Set<string>();
    const seenMatters = new Set<string>();
    const selected: string[] = [];

    for (const candidate of candidates) {
      const promptKey = normalizePromptKey(candidate.prompt);
      if (!promptKey || seenPrompts.has(promptKey)) continue;
      if (candidate.matterId && seenMatters.has(candidate.matterId)) continue;

      seenPrompts.add(promptKey);
      if (candidate.matterId) {
        seenMatters.add(candidate.matterId);
      }
      selected.push(candidate.prompt);
      if (selected.length >= maxPerCohort) break;
    }

    result[cohort] = selected;
  }

  return result;
}

function parseChatHistory(raw: unknown): ChatRequest['history'] {
  if (!Array.isArray(raw)) return undefined;
  const cleaned: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') continue;
    const trimmed = content.trim();
    if (!trimmed) continue;
    cleaned.push({
      role,
      content: maskPIIInText(trimmed.slice(0, MAX_CHAT_HISTORY_CONTENT_LENGTH)),
    });
  }
  return cleaned.length > 0 ? cleaned.slice(-MAX_CHAT_HISTORY_ITEMS) : undefined;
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
    if (
      typeof rawPricing.pricingSource === 'string' &&
      VALID_PRICING_SOURCES.has(rawPricing.pricingSource as LlmPricingSource)
    ) {
      pricingPatch.pricingSource = rawPricing.pricingSource as LlmPricingSource;
    }
    const pricingUpdatedAt = assertOptionalString(
      rawPricing.pricingUpdatedAt,
      '价目表更新时间',
      64
    );
    if (pricingUpdatedAt) {
      pricingPatch.pricingUpdatedAt = pricingUpdatedAt;
    }
    patch.pricing = pricingPatch;
  }

  return patch;
}

function parseMediaStorageConfigUpdate(
  body: Record<string, unknown>
): MediaStorageConfigUpdateRequest {
  const patch: MediaStorageConfigUpdateRequest = {};

  if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);
  if (body.presetId !== undefined) {
    if (
      typeof body.presetId !== 'string' ||
      !VALID_MEDIA_STORAGE_PRESET_IDS.has(body.presetId as MediaStoragePresetId)
    ) {
      throw new AppError('不支持的对象存储服务商预设标识', 400);
    }
    patch.presetId = body.presetId as MediaStoragePresetId;
  }

  const providerName = assertOptionalString(body.providerName, '存储服务商名称', 120);
  if (providerName !== undefined) patch.providerName = providerName;

  const endpoint = assertOptionalString(body.endpoint, 'S3 Endpoint', 300);
  if (endpoint !== undefined) {
    if (endpoint.length > 0 && !isValidHttpOrHttpsUrl(endpoint)) {
      throw new AppError('S3 Endpoint 必须为有效的 http:// 或 https:// 地址', 400);
    }
    patch.endpoint = endpoint;
  }

  const region = assertOptionalString(body.region, 'Region 地域', 80);
  if (region !== undefined) patch.region = region;

  const bucket = assertOptionalString(body.bucket, 'Bucket 名称', 120);
  if (bucket !== undefined) patch.bucket = bucket;

  const publicBaseUrl = assertOptionalString(body.publicBaseUrl, 'CDN 加速域名', 300);
  if (publicBaseUrl !== undefined) {
    if (publicBaseUrl.length > 0 && !isValidHttpOrHttpsUrl(publicBaseUrl)) {
      throw new AppError('CDN 加速域名必须以 https:// 或 http:// 开头', 400);
    }
    patch.publicBaseUrl = publicBaseUrl;
  }

  const keyPrefix = assertOptionalString(body.keyPrefix, '对象路径前缀', 120);
  if (keyPrefix !== undefined) patch.keyPrefix = sanitizeKeyPrefix(keyPrefix);

  if (body.forcePathStyle !== undefined) patch.forcePathStyle = Boolean(body.forcePathStyle);

  const accessKeyId = assertOptionalString(body.accessKeyId, 'AccessKey ID', 256);
  if (accessKeyId !== undefined && accessKeyId.length > 0) patch.accessKeyId = accessKeyId;

  const secretAccessKey = assertOptionalString(body.secretAccessKey, 'SecretAccessKey', 512);
  if (secretAccessKey !== undefined && secretAccessKey.length > 0) {
    patch.secretAccessKey = secretAccessKey;
  }

  if (body.clearCredentials === true) patch.clearCredentials = true;
  if (body.blockLocalVideoStreaming !== undefined) {
    patch.blockLocalVideoStreaming = Boolean(body.blockLocalVideoStreaming);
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
  const encryptionSecret = store.getEncryptionSecret();

  const adminAuth = createAdminAuthManager({
    adminPassword: config.adminPassword,
    signingSecret: encryptionSecret,
  });

  const fetcher = options.fetcher ?? globalThis.fetch;

  const llmClient =
    options.llmClient ??
    createLLMClient({
      getConfig: () => store.getLlmRuntimeConfig(),
      fetcher,
    });

  const app = express();
  app.set('trust proxy', 1);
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

  const adminLoginRateLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    max: 12,
    enabled: rateLimitEnabled,
    message: '口令尝试次数过多，请 5 分钟后再试',
  });

  function buildSystemStatus(): SystemStatus {
    const llmCfg = llmClient.getConfig();
    const adminCfg = store.getLlmAdminConfig();
    const mediaStorageCfg = store.getMediaStorageRuntimeConfig();
    const usageStats = store.getLlmUsageStats(adminCfg.pricing);
    const activeDocs = store.policies.filter((d) => d.status === 'active').length;
    const archivedDocs = store.policies.filter((d) => d.status === 'archived').length;
    const totalChunks = store.policies.reduce((sum, d) => sum + d.chunks.length, 0);
    const activeVerifiedQAs = store.verifiedQAs.filter((q) => q.status === 'active').length;
    const activeGuides = store.guides.filter((g) => g.status === 'active');
    const videoGuideCount = activeGuides.filter(
      (g) => Boolean(g.video && g.video.deliveryStatus !== 'archived_pending')
    ).length;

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
      adminAuthEnabled: adminAuth.isEnabled(),
      mediaCdnConfigured: mediaStorageCfg.isConfigured,
      mediaCdnProvider: mediaStorageCfg.isConfigured ? mediaStorageCfg.providerName : undefined,
      blockLocalVideoStreaming: mediaStorageCfg.blockLocalVideoStreaming,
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

  async function publishGuideLocalVideoToCdn(
    guide: CampusProcessGuide,
    storageCfg: RuntimeMediaStorageConfig
  ): Promise<CampusProcessGuide> {
    if (!guide.video) {
      throw new AppError(`导览《${guide.title}》尚未关联任何本地视频`, 400);
    }

    const candidateFilename = (guide.video.archiveFilename || guide.video.filename || '').trim();
    const resolvedVideo = resolveMediaFilePath(
      candidateFilename,
      store.getRuntimeMediaDir(),
      store.getSeedMediaDir()
    );
    if (!resolvedVideo) {
      throw new AppError(
        `未在服务器留档或内置媒体目录中找到视频文件（${candidateFilename || '未知'}）`,
        404
      );
    }

    const videoBuffer = fs.readFileSync(resolvedVideo.filePath);
    const sha256 =
      guide.video.archiveSha256 ||
      crypto.createHash('sha256').update(videoBuffer).digest('hex');
    const videoKey = buildObjectKey(storageCfg.keyPrefix, path.basename(resolvedVideo.filePath));
    const uploadedVideo = await uploadObjectToS3(
      storageCfg,
      {
        objectKey: videoKey,
        body: videoBuffer,
        contentType: resolvedVideo.mimeType,
      },
      fetcher
    );

    // Also sync local poster image to CDN if present so posters never depend on app server bandwidth
    let nextPosterUrl = guide.video.posterUrl;
    if (nextPosterUrl && nextPosterUrl.startsWith('/api/media/')) {
      const posterFile = nextPosterUrl.slice('/api/media/'.length);
      const resolvedPoster = resolveMediaFilePath(
        posterFile,
        store.getRuntimeMediaDir(),
        store.getSeedMediaDir()
      );
      if (resolvedPoster) {
        try {
          const posterBuf = fs.readFileSync(resolvedPoster.filePath);
          const posterKey = buildObjectKey(
            storageCfg.keyPrefix,
            path.basename(resolvedPoster.filePath)
          );
          const uploadedPoster = await uploadObjectToS3(
            storageCfg,
            {
              objectKey: posterKey,
              body: posterBuf,
              contentType: resolvedPoster.mimeType,
            },
            fetcher
          );
          nextPosterUrl = uploadedPoster.publicUrl;
        } catch {
          // Keep existing local poster if poster upload fails
        }
      }
    }

    const updatedVideo: GuideMediaAsset = {
      ...guide.video,
      url: uploadedVideo.publicUrl,
      posterUrl: nextPosterUrl,
      source: 'external',
      playbackKind: 'direct',
      deliveryStatus: 'cdn_published',
      archiveFilename: path.basename(resolvedVideo.filePath),
      archiveSha256: sha256,
      archiveSizeBytes: resolvedVideo.sizeBytes,
      cdnKey: uploadedVideo.key,
      cdnProvider: storageCfg.providerName,
      publishedAt: new Date().toISOString(),
      caption:
        guide.video.caption && !guide.video.caption.includes('待推送')
          ? guide.video.caption
          : `已本地留档并由 ${storageCfg.providerName} CDN 加速分发`,
    };

    const updated = store.updateGuide(guide.id, { video: updatedVideo });
    if (!updated) {
      throw new AppError('更新导览 CDN 视频链接失败', 500);
    }
    return updated;
  }

  function createRagDependencies(abortSignal?: AbortSignal) {
    return {
      store,
      guardrails: {
        evaluateGuardrails,
        evaluateCriticalGuardrails,
        evaluateOffTopicGuardrail,
        evaluateOutputGuardrails,
        maskPIIInText,
      },
      llmClient,
      matchGuides: matchGuidesForQuery,
      matchGuidesWithStats,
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

  // Optional admin access gate (auto-bypassed when ADMIN_PASSWORD is empty)
  app.get('/api/admin/auth/status', (req, res) => {
    res.json({
      enabled: adminAuth.isEnabled(),
      authenticated: adminAuth.isRequestAuthenticated(req),
    });
  });

  app.post('/api/admin/auth/login', adminLoginRateLimiter, (req, res, next) => {
    try {
      if (!adminAuth.isEnabled()) {
        res.json({ ok: true, enabled: false, authenticated: true });
        return;
      }
      const body = (req.body || {}) as { password?: unknown };
      const password = typeof body.password === 'string' ? body.password : '';
      if (!adminAuth.verifyPassword(password)) {
        throw new AppError('后台访问口令不正确', 401);
      }
      const token = adminAuth.createSessionToken();
      adminAuth.setSessionCookie(req, res, token);
      res.json({ ok: true, enabled: true, authenticated: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/auth/logout', (req, res) => {
    adminAuth.clearSessionCookie(req, res);
    res.json({ ok: true, enabled: adminAuth.isEnabled(), authenticated: !adminAuth.isEnabled() });
  });

  // Bootstrap initial state for frontend
  app.get('/api/bootstrap', (_req, res) => {
    const cohorts = Array.from(
      new Set([...store.collegeConfig.cohorts, store.collegeConfig.defaultCohort].filter(Boolean))
    );
    res.json({
      college: store.collegeConfig,
      forms: store.forms,
      guides: store.guides,
      status: buildSystemStatus(),
      cohortSuggestedPrompts: buildCohortSuggestedPrompts(store.policies, cohorts),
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
      const history = parseChatHistory(body.history);
      const enableReasoning =
        body.enableReasoning !== undefined ? Boolean(body.enableReasoning) : undefined;

      const result = await handleChatQuery(
        { message, cohort, history, enableReasoning },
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
    let history: ChatRequest['history'];
    let enableReasoning: boolean | undefined;

    try {
      const body = (req.body || {}) as Partial<ChatRequest>;
      message = assertOptionalString(body.message, '提问内容', MAX_CHAT_MESSAGE_LENGTH);
      if (!message) {
        throw new AppError('请输入需要咨询的问题', 400);
      }
      cohort =
        assertOptionalString(body.cohort, '年级', 64) || store.collegeConfig.defaultCohort;
      history = parseChatHistory(body.history);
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
        { message, cohort, history, enableReasoning },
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
  // 辅导员端大模型配置、动态模型清单与 Token 计费统计
  // =============================

  app.get('/api/llm/config', adminAuth.requireAdmin, (_req, res) => {
    const cache = store.getPricingCatalogCache();
    res.json({
      config: store.getLlmAdminConfig(),
      presets: LLM_PROVIDER_PRESETS,
      pricingCatalog: {
        source: cache ? 'online' : 'builtin',
        entryCount: cache ? cache.entries.length : BUILTIN_MODEL_PRICING.length,
        updatedAt: cache?.fetchedAt ?? BUILTIN_CATALOG_UPDATED_AT,
        onlineSyncedAt: cache?.fetchedAt,
      },
    });
  });

  app.put('/api/llm/config', adminAuth.requireAdmin, (req, res, next) => {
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

  app.post('/api/llm/models', adminAuth.requireAdmin, async (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const patch = parseLlmConfigUpdate(body);
      const current = store.getLlmRuntimeConfig();

      const override: Partial<RuntimeLlmConfig> = {
        presetId: patch.presetId ?? current.presetId,
        rawProviderName: patch.providerName ?? current.rawProviderName,
        baseUrl: patch.baseUrl ?? current.baseUrl,
        apiKey: patch.clearApiKey ? '' : (patch.apiKey ?? current.apiKey),
      };

      const result = await llmClient.listModels(override, {
        onlineCatalog: store.getPricingCatalogCache(),
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/llm/pricing/refresh', adminAuth.requireAdmin, async (_req, res, next) => {
    try {
      const cache = await fetchOnlinePricingCatalog(fetcher);
      store.savePricingCatalogCache(cache);
      res.json({
        ok: true,
        source: 'online',
        entryCount: cache.entries.length,
        updatedAt: cache.fetchedAt,
        onlineSyncedAt: cache.fetchedAt,
      });
    } catch (err) {
      const existing = store.getPricingCatalogCache();
      res.status(502).json({
        ok: false,
        error: sanitizeErrorMessage(
          new AppError(
            err instanceof Error ? err.message : '在线价目表刷新失败，已继续使用本地内置价目表',
            502
          )
        ),
        source: existing ? 'online' : 'builtin',
        entryCount: existing ? existing.entries.length : BUILTIN_MODEL_PRICING.length,
        updatedAt: existing?.fetchedAt ?? BUILTIN_CATALOG_UPDATED_AT,
        onlineSyncedAt: existing?.fetchedAt,
      });
    }
  });

  app.post('/api/llm/pricing/lookup', adminAuth.requireAdmin, (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const model = assertOptionalString(body.model, '模型 ID', 160);
      if (!model) {
        throw new AppError('请提供需要查询单价的模型 ID', 400);
      }
      const rawPreset = typeof body.presetId === 'string' ? body.presetId : 'custom';
      const presetId: LlmProviderPresetId = VALID_PRESET_IDS.has(rawPreset as LlmProviderPresetId)
        ? (rawPreset as LlmProviderPresetId)
        : 'custom';
      const cache = store.getPricingCatalogCache();
      const pricing = resolveModelPricing({
        presetId,
        modelId: model,
        onlineCatalog: cache,
      });
      res.json({
        matched: Boolean(pricing),
        pricing: pricing ?? null,
        catalogUpdatedAt: cache?.fetchedAt ?? BUILTIN_CATALOG_UPDATED_AT,
        catalogSource: cache ? 'online' : 'builtin',
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/llm/test', adminAuth.requireAdmin, async (req, res, next) => {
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

  app.get('/api/llm/usage', adminAuth.requireAdmin, (_req, res) => {
    const adminCfg = store.getLlmAdminConfig();
    res.json({
      stats: store.getLlmUsageStats(adminCfg.pricing),
    });
  });

  app.post('/api/llm/usage/reset', adminAuth.requireAdmin, (_req, res, next) => {
    try {
      const adminCfg = store.getLlmAdminConfig();
      const stats = store.resetLlmUsage(adminCfg.pricing);
      res.json({ stats });
    } catch (err) {
      next(err);
    }
  });

  // =============================
  // 云存储 / CDN 视频源自动发布配置与外链管理
  // =============================

  app.get('/api/media/storage/config', adminAuth.requireAdmin, (_req, res) => {
    res.json({
      config: store.getMediaStorageAdminConfig(),
      presets: MEDIA_STORAGE_PRESETS,
    });
  });

  app.put('/api/media/storage/config', adminAuth.requireAdmin, (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const patch = parseMediaStorageConfigUpdate(body);
      const updated = store.saveMediaStorageConfig(patch);
      res.json({
        config: updated,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/media/storage/test', adminAuth.requireAdmin, async (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const patch = parseMediaStorageConfigUpdate(body);
      const current = store.getMediaStorageRuntimeConfig();
      const presetId = patch.presetId ?? current.presetId;
      const preset = findMediaStoragePreset(presetId);

      const testCfg: RuntimeMediaStorageConfig = {
        ...current,
        enabled: true,
        presetId,
        providerName: patch.providerName || current.providerName || preset.name,
        endpoint: patch.endpoint !== undefined ? patch.endpoint : current.endpoint,
        region: patch.region || current.region || preset.defaultRegion,
        bucket: patch.bucket !== undefined ? patch.bucket : current.bucket,
        publicBaseUrl:
          patch.publicBaseUrl !== undefined ? patch.publicBaseUrl : current.publicBaseUrl,
        keyPrefix: patch.keyPrefix !== undefined ? patch.keyPrefix : current.keyPrefix,
        forcePathStyle:
          patch.forcePathStyle !== undefined ? patch.forcePathStyle : current.forcePathStyle,
        accessKeyId: patch.clearCredentials
          ? ''
          : (patch.accessKeyId ?? current.accessKeyId),
        secretAccessKey: patch.clearCredentials
          ? ''
          : (patch.secretAccessKey ?? current.secretAccessKey),
      };

      const result = await testS3Connection(testCfg, fetcher);
      res.json(result);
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

  app.post('/api/guides/generate', adminAuth.requireAdmin, async (req, res, next) => {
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

  app.post('/api/guides', adminAuth.requireAdmin, (req, res, next) => {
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

  app.patch('/api/guides/:id', adminAuth.requireAdmin, (req, res, next) => {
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

      const updated = store.updateGuide(paramString(req.params.id), patch);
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

  app.delete('/api/guides/:id', adminAuth.requireAdmin, (req, res, next) => {
    try {
      const removed = store.deleteGuide(paramString(req.params.id));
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

  // Local archival upload + automatic S3/CDN publishing when configured
  app.post(
    '/api/media/upload',
    adminAuth.requireAdmin,
    express.raw({ type: 'application/octet-stream', limit: '62mb' }),
    async (req, res, next) => {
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

        // 1. Always archive locally first with magic-byte validation & SHA-256
        let media = saveUploadedMedia(
          buffer,
          { filename, title, mimeType },
          store.getRuntimeMediaDir()
        );

        let cdnWarning: string | undefined;
        const storageCfg = store.getMediaStorageRuntimeConfig();
        if (storageCfg.isConfigured) {
          try {
            const objectKey = buildObjectKey(storageCfg.keyPrefix, media.filename);
            const uploaded = await uploadObjectToS3(
              storageCfg,
              {
                objectKey,
                body: buffer,
                contentType: media.mimeType,
              },
              fetcher
            );
            media = {
              ...media,
              url: uploaded.publicUrl,
              source: 'external',
              playbackKind: 'direct',
              deliveryStatus: 'cdn_published',
              cdnKey: uploaded.key,
              cdnProvider: storageCfg.providerName,
              publishedAt: new Date().toISOString(),
              caption: `已本地留档并自动推送至 ${storageCfg.providerName} CDN`,
            };
          } catch (err) {
            cdnWarning = `视频已落盘服务器留档，但自动推送至 CDN 失败：${
              err instanceof Error ? err.message : '请检查对象存储配置后重试'
            }`;
          }
        }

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
          warning: cdnWarning,
          status: buildSystemStatus(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Bind external HTTPS video URL or Bilibili link / BV ID directly to a guide
  app.post('/api/media/guides/:id/external', adminAuth.requireAdmin, async (req, res, next) => {
    try {
      const guide = store.guides.find((g) => g.id === req.params.id);
      if (!guide) {
        throw new AppError('未找到指定的办事导览', 404);
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const url = assertOptionalString(body.url, '外部视频链接', 1000);
      if (!url) {
        throw new AppError('请填写外部 HTTPS 视频直链或 B 站视频链接 / BV 号', 400);
      }
      const title = assertOptionalString(body.title, '视频标题', 120);
      const posterUrl = assertOptionalString(body.posterUrl, '封面图链接', 1000);
      const caption = assertOptionalString(body.caption, '视频说明', 300);
      const durationSec = assertOptionalNumber(body.durationSec, '视频时长', 1, 7200);

      const externalAsset = await buildExternalMediaAsset(
        { url, title, posterUrl, caption, durationSec },
        { fallbackTitle: guide.title, fetcher }
      );

      // Preserve existing local archive reference if the guide already had one on server
      if (guide.video?.archiveFilename) {
        externalAsset.archiveFilename = guide.video.archiveFilename;
        externalAsset.archiveSha256 = guide.video.archiveSha256;
        externalAsset.archiveSizeBytes = guide.video.archiveSizeBytes;
      }

      const updated = store.updateGuide(guide.id, { video: externalAsset });
      res.json({
        media: externalAsset,
        guide: updated,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  // One-click publish a single guide's archived or seed local video (+ poster) to cloud CDN
  app.post('/api/media/guides/:id/publish-cdn', adminAuth.requireAdmin, async (req, res, next) => {
    try {
      const storageCfg = store.getMediaStorageRuntimeConfig();
      if (!storageCfg.isConfigured) {
        throw new AppError('请先在「视频源 / CDN 设置」中启用并完成云存储配置', 400);
      }
      const guide = store.guides.find((g) => g.id === req.params.id);
      if (!guide) {
        throw new AppError('未找到指定的办事导览', 404);
      }
      const updated = await publishGuideLocalVideoToCdn(guide, storageCfg);
      res.json({
        guide: updated,
        media: updated.video,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  // One-click batch migrate all local/seed videos to cloud CDN
  app.post('/api/media/guides/publish-all-cdn', adminAuth.requireAdmin, async (_req, res, next) => {
    try {
      const storageCfg = store.getMediaStorageRuntimeConfig();
      if (!storageCfg.isConfigured) {
        throw new AppError('请先在「视频源 / CDN 设置」中启用并完成云存储配置', 400);
      }
      let publishedCount = 0;
      let skippedCount = 0;
      const failed: Array<{ guideId: string; title: string; error: string }> = [];

      for (const guide of [...store.guides]) {
        if (!guide.video) {
          skippedCount += 1;
          continue;
        }
        const alreadyRemote =
          guide.video.deliveryStatus === 'cdn_published' ||
          guide.video.deliveryStatus === 'external_linked' ||
          guide.video.source === 'external';
        if (alreadyRemote) {
          skippedCount += 1;
          continue;
        }
        try {
          await publishGuideLocalVideoToCdn(guide, storageCfg);
          publishedCount += 1;
        } catch (err) {
          failed.push({
            guideId: guide.id,
            title: guide.title,
            error: err instanceof Error ? err.message : '推送失败',
          });
        }
      }

      res.json({
        publishedCount,
        skippedCount,
        failed,
        guides: store.guides,
        status: buildSystemStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Admin-only download endpoint for locally archived original media files
  app.get('/api/media/archive/:filename', adminAuth.requireAdmin, (req, res, next) => {
    try {
      const rawName = Array.isArray(req.params.filename)
        ? req.params.filename[0]
        : req.params.filename;
      const resolved = resolveMediaFilePath(
        rawName,
        store.getRuntimeMediaDir(),
        store.getSeedMediaDir()
      );
      if (!resolved) {
        throw new AppError('未找到指定的本地留档文件', 404);
      }
      const safeDownloadName = path.basename(resolved.filePath);
      res.setHeader('Content-Type', resolved.mimeType);
      res.setHeader('Content-Length', String(resolved.sizeBytes));
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
      const stream = fs.createReadStream(resolved.filePath);
      res.on('close', () => stream.destroy());
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.end();
      });
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  });

  // Secure media streaming with full HTTP Range support (206 Partial Content / 200 OK)
  app.get('/api/media/:filename', (req, res, next) => {
    try {
      const storageCfg = store.getMediaStorageRuntimeConfig();
      if (storageCfg.blockLocalVideoStreaming && isVideoFilename(req.params.filename)) {
        throw new AppError(
          '已开启本机视频直传拦截：视频须经云存储 CDN 或外部视频源播放（管理员可在后台下载留档或一键推送至 CDN）',
          403
        );
      }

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

  app.post('/api/policies/preview-clean', adminAuth.requireAdmin, (req, res, next) => {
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

  app.post('/api/policies', adminAuth.requireAdmin, (req, res, next) => {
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

  app.patch('/api/policies/:id/status', adminAuth.requireAdmin, (req, res, next) => {
    try {
      const { status } = (req.body || {}) as { status?: DocumentStatus };
      if (status !== 'active' && status !== 'archived') {
        throw new AppError('状态必须为 active 或 archived', 400);
      }
      const policy = store.setPolicyStatus(paramString(req.params.id), status);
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

  app.post('/api/verified-qas', adminAuth.requireAdmin, (req, res, next) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const question = assertOptionalString(body.question, '标准问题', MAX_QA_QUESTION_LENGTH);
      const answer = assertOptionalString(body.answer, '核准答案', MAX_QA_ANSWER_LENGTH);
      if (!question || !answer) {
        throw new AppError('请填写标准问题和人工校准答案', 400);
      }

      const rawVariants = assertOptionalStringArray(body.variants, '相似问法', 20, 300) ?? [];
      const variants = Array.from(new Set(rawVariants.filter((v) => v !== question)));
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

  app.patch('/api/verified-qas/:id/status', adminAuth.requireAdmin, (req, res, next) => {
    try {
      const { status } = (req.body || {}) as { status?: DocumentStatus };
      if (status !== 'active' && status !== 'archived') {
        throw new AppError('状态无效', 400);
      }
      const qa = store.setVerifiedQAStatus(paramString(req.params.id), status);
      if (!qa) {
        throw new AppError('未找到该校准 QA', 404);
      }
      res.json({ qa, status: buildSystemStatus() });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/verified-qas/:id', adminAuth.requireAdmin, (req, res, next) => {
    try {
      const body = (
        req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
      ) as Record<string, unknown>;
      const patch: Partial<Omit<VerifiedQA, 'id'>> = {};

      if (body.question !== undefined) {
        if (body.question === null) {
          throw new AppError('标准问题不能为空', 400);
        }
        const question = assertOptionalString(body.question, '标准问题', MAX_QA_QUESTION_LENGTH);
        if (!question) {
          throw new AppError('标准问题不能为空', 400);
        }
        patch.question = question;
      }

      if (body.answer !== undefined) {
        if (body.answer === null) {
          throw new AppError('核准答案不能为空', 400);
        }
        const answer = assertOptionalString(body.answer, '核准答案', MAX_QA_ANSWER_LENGTH);
        if (!answer) {
          throw new AppError('核准答案不能为空', 400);
        }
        patch.answer = answer;
      }

      if (body.variants !== undefined) {
        patch.variants = assertOptionalStringArray(body.variants, '相似问法', 20, 300) ?? [];
      }

      if (body.docTitle !== undefined) {
        const docTitle = assertOptionalString(body.docTitle, '依据文档标题', MAX_SHORT_TEXT_LENGTH);
        if (docTitle !== undefined) {
          patch.docTitle = docTitle || '学院学工办人工核准细则';
        }
      }

      if (body.docCode !== undefined) {
        const docCode = assertOptionalString(body.docCode, '发文字号', 100);
        if (docCode !== undefined) {
          patch.docCode = docCode || '人工核准';
        }
      }

      if (body.clauseNumber !== undefined) {
        const clauseNumber = assertOptionalString(body.clauseNumber, '条款号', 100);
        if (clauseNumber !== undefined) {
          patch.clauseNumber = clauseNumber || '高频核准条款';
        }
      }

      if (body.academicYear !== undefined) {
        const academicYear = assertOptionalString(body.academicYear, '适用学年', 40);
        if (academicYear !== undefined) {
          patch.academicYear = academicYear || '2026-2027';
        }
      }

      if (body.targetCohorts !== undefined) {
        const parsedCohorts = assertOptionalStringArray(body.targetCohorts, '适用年级', 20, 64);
        if (parsedCohorts !== undefined) {
          patch.targetCohorts = parsedCohorts.length > 0 ? parsedCohorts : ['全年级'];
        }
      }

      if (body.status !== undefined) {
        if (body.status !== 'active' && body.status !== 'archived') {
          throw new AppError('状态必须为 active 或 archived', 400);
        }
        patch.status = body.status;
      }

      if (body.suggestedFormId !== undefined) {
        if (body.suggestedFormId === null) {
          patch.suggestedFormId = '';
        } else {
          const suggestedFormId = assertOptionalString(body.suggestedFormId, '关联表单标识', 64);
          if (suggestedFormId !== undefined) {
            patch.suggestedFormId = suggestedFormId;
          }
        }
      }

      const qa = store.updateVerifiedQA(paramString(req.params.id), patch);
      if (!qa) {
        throw new AppError('未找到该校准 QA', 404);
      }

      res.json({ qa, status: buildSystemStatus() });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/verified-qas/:id', adminAuth.requireAdmin, (req, res, next) => {
    try {
      const removed = store.deleteVerifiedQA(paramString(req.params.id));
      if (!removed) {
        throw new AppError('未找到该校准 QA', 404);
      }
      res.json({ ok: true, status: buildSystemStatus() });
    } catch (err) {
      next(err);
    }
  });

  // Security guardrail audit logs
  app.get('/api/audit-logs', adminAuth.requireAdmin, (_req, res) => {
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
  app.get('/api/forms/submissions', adminAuth.requireAdmin, (_req, res) => {
    res.json({
      submissions: store.submissions.map((item) => item.record),
    });
  });

  // Update college branding & counselor contact config
  app.patch('/api/college-config', adminAuth.requireAdmin, (req, res, next) => {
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
  app.post('/api/demo/reset', adminAuth.requireAdmin, (_req, res, next) => {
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
