import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import type {
  ChatRequest,
  DocumentStatus,
  PolicyDocument,
  SystemStatus,
  VerifiedQA,
} from '../shared/types.js';
import { loadConfig, type AppConfig } from './core/config.js';
import { createLLMClient, type FetchLike, type LLMClient } from './core/llmClient.js';
import {
  AppError,
  applySecurityMiddleware,
  createErrorHandler,
  createRateLimiter,
} from './core/security.js';
import { createStore, type CampusStore } from './core/storage.js';
import { APP_VERSION, DATA_SCHEMA_VERSION } from './core/version.js';
import {
  evaluateGuardrails,
  evaluateOutputGuardrails,
  maskPIIInText,
} from './modules/guardrails/index.js';
import { cleanAndChunkDocument } from './modules/ingestion/index.js';
import { submitPrivateForm } from './modules/privacyForms/index.js';
import { handleChatQuery } from './modules/rag/index.js';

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

function assertOptionalString(value: unknown, fieldLabel: string, maxLen: number): string | undefined {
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
      env: options.env,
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
    const activeDocs = store.policies.filter((d) => d.status === 'active').length;
    const archivedDocs = store.policies.filter((d) => d.status === 'archived').length;
    const totalChunks = store.policies.reduce((sum, d) => sum + d.chunks.length, 0);
    const activeVerifiedQAs = store.verifiedQAs.filter((q) => q.status === 'active').length;

    return {
      appVersion: APP_VERSION,
      schemaVersion: DATA_SCHEMA_VERSION,
      llmMode: llmCfg.isLive ? 'live_llm' : 'offline_demo',
      llmProvider: llmCfg.providerName,
      llmModel: llmCfg.isLive ? llmCfg.model : 'grounded-offline-synthesizer',
      externalPlatformName: config.externalPlatformName,
      externalWebhookConfigured: Boolean(config.externalPlatformWebhookUrl),
      stats: {
        activeDocs,
        archivedDocs,
        totalChunks,
        activeVerifiedQAs,
        auditBlockedCount: store.auditLogs.length,
        formSubmissionCount: store.submissions.length,
      },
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

      const result = await handleChatQuery(
        { message, cohort },
        {
          store,
          guardrails: {
            evaluateGuardrails,
            evaluateOutputGuardrails,
            maskPIIInText,
          },
          llmClient,
        }
      );
      res.json(result);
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

  // Reset demo runtime state cleanly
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
