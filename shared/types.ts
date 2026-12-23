export type DocumentStatus = 'active' | 'archived';

export interface CollegeConfig {
  universityName: string;
  collegeName: string;
  assistantName: string;
  assistantTagline: string;
  isDemoPlaceholder: boolean;
  cohorts: string[];
  defaultCohort: string;
  counselorContact: {
    office: string;
    phone: string;
    workingHours: string;
    emergencyHotline: string;
    counselingCenterHotline: string;
  };
  noticeBoardName: string;
  noticeBoardUrl: string;
  disclaimerText: string;
}

export interface PolicyChunk {
  id: string;
  docId: string;
  docTitle: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  clauseNumber: string;
  heading: string;
  content: string;
  keywords: string[];
}

export interface PolicyDocument {
  id: string;
  title: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  status: DocumentStatus;
  effectiveDate: string;
  supersededByDocId?: string;
  summary: string;
  rawContent: string;
  chunks: PolicyChunk[];
  updatedAt: string;
}

export interface VerifiedQA {
  id: string;
  question: string;
  variants: string[];
  answer: string;
  docId: string;
  docTitle: string;
  docCode: string;
  clauseNumber: string;
  academicYear: string;
  targetCohorts: string[];
  status: DocumentStatus;
  suggestedFormId?: string;
  updatedAt: string;
}

export type MaskType = 'none' | 'idCard' | 'phone' | 'studentId' | 'sensitiveText';

export interface FormField {
  key: string;
  label: string;
  type: 'text' | 'tel' | 'date' | 'select' | 'textarea' | 'radio';
  required: boolean;
  placeholder?: string;
  options?: string[];
  isSensitive: boolean;
  maskType: MaskType;
  helperText?: string;
}

export interface FormSchema {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  privacyNotice: string;
  requiredMaterials: string[];
  triggerKeywords: string[];
  targetPlatformHint: string;
  fields: FormField[];
}

export interface Citation {
  chunkId: string;
  docId: string;
  docTitle: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  clauseNumber: string;
  heading: string;
  excerpt: string;
  score: number;
}

export type GuardrailCategory =
  | 'prompt_injection'
  | 'sensitive_politics'
  | 'campus_reputation'
  | 'mental_health_care'
  | 'off_topic'
  | 'pii_in_chat';

export interface GuardrailDecision {
  blocked: boolean;
  category?: GuardrailCategory;
  severity: 'low' | 'medium' | 'high';
  reason?: string;
  safeReply?: string;
  suggestedFormId?: string;
}

export type ChatResponseMode =
  | 'verified_qa'
  | 'rag_grounded'
  | 'rag_llm'
  | 'refusal_no_evidence'
  | 'guardrail_blocked'
  | 'pii_redirect';

export interface ExpiredDocNotice {
  docId: string;
  docTitle: string;
  docCode: string;
  academicYear: string;
}

// =============================
// 结构化办事导览与视频资产契约
// =============================

export interface CampusMapNode {
  id: string;
  name: string;
  campus: '杨浦校区' | '临港校区' | '线上平台' | string;
  building: string;
  room?: string;
  floor?: string;
  role: 'start' | 'waypoint' | 'destination' | 'online';
  actionSummary: string;
  hours?: string;
  contact?: string;
  /** 归一化校园平面图坐标 (0-100) */
  x: number;
  y: number;
}

export interface GuideStep {
  stepNo: number;
  title: string;
  description: string;
  location?: string;
  channel?: 'online' | 'offline' | 'hybrid';
  durationHint?: string;
  note?: string;
}

export interface MaterialCheckItem {
  id: string;
  name: string;
  required: boolean;
  sourceHint: string;
  note?: string;
}

export type GuideVideoPlaybackKind = 'direct' | 'bilibili';

export type GuideMediaDeliveryStatus =
  | 'cdn_published'
  | 'external_linked'
  | 'archived_pending'
  | 'seed_local';

export interface GuideMediaAsset {
  id: string;
  type: 'video' | 'image';
  title: string;
  filename: string;
  url: string;
  posterUrl?: string;
  mimeType: string;
  durationSec?: number;
  width?: number;
  height?: number;
  sizeBytes?: number;
  source: 'seed' | 'uploaded' | 'external';
  caption?: string;
  uploadedAt?: string;
  /** 播放方式：direct 原生视频流（保留手机自动横屏剧场） / bilibili 官方安全 iframe 嵌入 */
  playbackKind?: GuideVideoPlaybackKind;
  /** 第三方安全内嵌地址（如 B 站 player.bilibili.com） */
  embedUrl?: string;
  /** 外部原视频页地址（供移动端外链打开高清版） */
  externalPageUrl?: string;
  bvid?: string;
  page?: number;
  /** 本机服务器留档文件名（仅归档备份，不对外传输视频） */
  archiveFilename?: string;
  archiveSha256?: string;
  archiveSizeBytes?: number;
  /** 分发状态：cdn_published 已推送 CDN / external_linked 外部引用 / archived_pending 仅留档待发 / seed_local 内置演示 */
  deliveryStatus?: GuideMediaDeliveryStatus;
  cdnKey?: string;
  cdnProvider?: string;
  publishedAt?: string;
}

export type MediaStoragePresetId =
  | 'aliyun_oss'
  | 'tencent_cos'
  | 'qiniu_kodo'
  | 'volc_tos'
  | 'cloudflare_r2'
  | 'custom_s3';

export interface MediaStoragePreset {
  id: MediaStoragePresetId;
  name: string;
  defaultRegion: string;
  endpointPlaceholder: string;
  cdnPlaceholder: string;
  forcePathStyle: boolean;
  hint: string;
}

export interface MediaStorageAdminConfig {
  enabled: boolean;
  presetId: MediaStoragePresetId;
  providerName: string;
  endpoint: string;
  region: string;
  bucket: string;
  publicBaseUrl: string;
  keyPrefix: string;
  forcePathStyle: boolean;
  hasCredentials: boolean;
  accessKeyIdMasked: string;
  secretAccessKeyMasked: string;
  credentialsSource: 'vault' | 'env' | 'none';
  blockLocalVideoStreaming: boolean;
  updatedAt: string;
}

export interface MediaStorageConfigUpdateRequest {
  enabled?: boolean;
  presetId?: MediaStoragePresetId;
  providerName?: string;
  endpoint?: string;
  region?: string;
  bucket?: string;
  publicBaseUrl?: string;
  keyPrefix?: string;
  forcePathStyle?: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
  clearCredentials?: boolean;
  blockLocalVideoStreaming?: boolean;
}

export interface MediaStorageTestResult {
  ok: boolean;
  providerName: string;
  endpoint: string;
  bucket: string;
  latencyMs: number;
  samplePublicUrl?: string;
  error?: string;
  testedAt: string;
}

export interface AdminAuthStatus {
  enabled: boolean;
  authenticated: boolean;
}

export interface VideoStoryboardScene {
  sceneNo: number;
  durationSec: number;
  title: string;
  visualPrompt: string;
  overlayText: string;
  narration?: string;
}

export interface CampusProcessGuide {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  docId?: string;
  docTitle?: string;
  docCode?: string;
  targetCohorts: string[];
  status: DocumentStatus;
  triggerKeywords: string[];
  campus: string;
  serviceHours?: string;
  contactInfo?: string;
  importantWarnings: string[];
  mapNodes: CampusMapNode[];
  materials: MaterialCheckItem[];
  steps: GuideStep[];
  video?: GuideMediaAsset;
  mediaAssets?: GuideMediaAsset[];
  storyboard?: VideoStoryboardScene[];
  externalVideoPrompt?: string;
  aiGenerated?: boolean;
  updatedAt: string;
}

// =============================
// 实时思考轨迹与 SSE 流式协议
// =============================

export type TraceStepStage =
  | 'guardrail'
  | 'version_filter'
  | 'retrieval'
  | 'thinking'
  | 'media_match'
  | 'output_check';

export interface TraceStep {
  id: string;
  stage: TraceStepStage;
  label: string;
  detail?: string;
  status: 'running' | 'done' | 'warning' | 'blocked';
  durationMs?: number;
  timestamp?: string;
}

export interface ChatUsageSummary {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
  cachedInputTokens?: number;
  totalTokens: number;
  estimatedCost: number;
  currency: 'CNY' | 'USD';
  savedByVerifiedQA?: boolean;
}

export type ChatStreamEvent =
  | {
      type: 'trace';
      step: TraceStep;
    }
  | {
      type: 'meta';
      citations?: Citation[];
      filteredOutExpiredDocs?: ExpiredDocNotice[];
      matchedGuides?: CampusProcessGuide[];
      suggestedForm?: FormSchema;
      llmMode?: 'live_llm' | 'offline_demo';
      llmProvider?: string;
    }
  | {
      type: 'reasoning_delta';
      delta: string;
    }
  | {
      type: 'answer_delta';
      delta: string;
    }
  | {
      type: 'done';
      response: ChatResponse;
    }
  | {
      type: 'error';
      error: string;
      code?: string;
    };

export interface ChatRequest {
  message: string;
  cohort: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
  enableReasoning?: boolean;
}

export interface ChatResponse {
  id: string;
  answer: string;
  mode: ChatResponseMode;
  confidence: number;
  citations: Citation[];
  filteredOutExpiredDocs: ExpiredDocNotice[];
  guardrail?: GuardrailDecision;
  suggestedForm?: FormSchema;
  counselorFallback?: {
    show: boolean;
    office: string;
    phone: string;
    workingHours: string;
    noticeBoardName: string;
  };
  disclaimer: string;
  llmMode: 'live_llm' | 'offline_demo';
  llmProvider: string;
  processingMs: number;
  reasoning?: string;
  traceSteps?: TraceStep[];
  matchedGuides?: CampusProcessGuide[];
  usage?: ChatUsageSummary;
}

// =============================
// 辅导员端大模型接入与计费统计
// =============================

export type LlmProviderPresetId =
  | 'deepseek'
  | 'dashscope'
  | 'volcengine'
  | 'siliconflow'
  | 'moonshot'
  | 'openai'
  | 'gemini'
  | 'openrouter'
  | 'custom';

export type LlmPricingSource =
  | 'provider_api'
  | 'online_catalog'
  | 'builtin_catalog'
  | 'manual'
  | 'unknown';

export interface LlmPricingMatch {
  currency: 'CNY' | 'USD';
  inputPricePer1M: number;
  outputPricePer1M: number;
  cacheHitInputPricePer1M?: number;
  source: LlmPricingSource;
  updatedAt?: string;
  note?: string;
}

export type LlmModelCategory =
  | 'chat'
  | 'embedding'
  | 'audio'
  | 'image'
  | 'moderation'
  | 'other';

export interface LlmDiscoveredModel {
  id: string;
  label: string;
  ownedBy?: string;
  category: LlmModelCategory;
  supportsReasoning: boolean;
  contextWindow?: number;
  pricing?: LlmPricingMatch;
}

export interface LlmModelListResponse {
  ok: boolean;
  providerName: string;
  baseUrl: string;
  models: LlmDiscoveredModel[];
  fetchedAt: string;
  catalogUpdatedAt?: string;
  catalogSource: 'online' | 'builtin';
  warning?: string;
  error?: string;
}

export interface LlmPricingCatalogStatus {
  source: 'online' | 'builtin';
  entryCount: number;
  updatedAt: string;
  onlineSyncedAt?: string;
}

export interface LlmPresetModelOption {
  id: string;
  label: string;
  supportsReasoning?: boolean;
  inputPricePer1M: number;
  outputPricePer1M: number;
  cacheHitInputPricePer1M?: number;
  currency: 'CNY' | 'USD';
}

export interface LlmProviderPreset {
  id: LlmProviderPresetId;
  name: string;
  baseUrl: string;
  defaultModel: string;
  models: LlmPresetModelOption[];
}

export interface LlmPricingConfig {
  currency: 'CNY' | 'USD';
  inputPricePer1M: number;
  outputPricePer1M: number;
  cacheHitInputPricePer1M?: number;
  monthlyBudgetLimit?: number;
  fallbackOfflineOnBudgetExceeded?: boolean;
  pricingSource?: LlmPricingSource;
  pricingUpdatedAt?: string;
}

export interface LlmAdminConfig {
  enabled: boolean;
  presetId: LlmProviderPresetId;
  providerName: string;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  apiKeySource: 'vault' | 'env' | 'none';
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  enableStreaming: boolean;
  enableReasoning: boolean;
  polishVerifiedQAWithLlm: boolean;
  pricing: LlmPricingConfig;
  updatedAt: string;
}

export interface LlmConfigUpdateRequest {
  enabled?: boolean;
  presetId?: LlmProviderPresetId;
  providerName?: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  enableStreaming?: boolean;
  enableReasoning?: boolean;
  polishVerifiedQAWithLlm?: boolean;
  pricing?: Partial<LlmPricingConfig>;
}

export interface LlmTestResult {
  ok: boolean;
  providerName: string;
  model: string;
  latencyMs: number;
  supportsReasoning?: boolean;
  sampleAnswer?: string;
  sampleReasoning?: string;
  usage?: ChatUsageSummary;
  error?: string;
  testedAt: string;
}

export type LlmUsageScene = 'student_chat' | 'guide_generation' | 'connectivity_test';

export interface LlmUsageRecord {
  id: string;
  timestamp: string;
  scene: LlmUsageScene;
  cohort?: string;
  providerName: string;
  model: string;
  mode: 'live_llm' | 'verified_qa_bypass' | 'offline_fallback' | 'guardrail_blocked';
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedInputTokens?: number;
  totalTokens: number;
  estimatedCost: number;
  currency: 'CNY' | 'USD';
  latencyMs: number;
  success: boolean;
  errorMessage?: string;
}

export interface LlmUsageDailyPoint {
  date: string;
  requests: number;
  liveRequests: number;
  verifiedQAHits: number;
  totalTokens: number;
  estimatedCost: number;
}

export interface LlmUsageModelBreakdown {
  providerName: string;
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  estimatedCost: number;
  avgLatencyMs: number;
}

export interface LlmUsageStats {
  currency: 'CNY' | 'USD';
  totalRequests: number;
  liveRequests: number;
  verifiedQAHits: number;
  offlineFallbackCount: number;
  estimatedSavedTokens: number;
  estimatedSavedCost: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalReasoningTokens: number;
  totalTokens: number;
  totalEstimatedCost: number;
  todayRequests: number;
  todayLiveRequests: number;
  todayTokens: number;
  todayEstimatedCost: number;
  monthEstimatedCost: number;
  monthlyBudgetLimit?: number;
  budgetUsageRatio: number;
  budgetExceeded: boolean;
  avgLatencyMs: number;
  dailyTrend: LlmUsageDailyPoint[];
  byModel: LlmUsageModelBreakdown[];
  recentRecords: LlmUsageRecord[];
  updatedAt: string;
}

// =============================
// 审计日志、隐私台账与系统状态
// =============================

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  cohort: string;
  maskedInput: string;
  category: GuardrailCategory;
  severity: 'low' | 'medium' | 'high';
  reason: string;
  actionTaken: string;
}

export interface FormSubmissionRecord {
  id: string;
  receiptNo: string;
  formId: string;
  formTitle: string;
  cohort: string;
  submittedAt: string;
  maskedFields: Record<string, string>;
  encryptedDigest: string;
  llmExposed: false;
  syncStatus: 'local_encrypted' | 'webhook_synced';
  syncTarget: string;
  requiredMaterials: string[];
}

export interface SystemStatus {
  appVersion?: string;
  schemaVersion?: string;
  llmMode: 'live_llm' | 'offline_demo';
  llmProvider: string;
  llmModel: string;
  enableReasoning?: boolean;
  enableStreaming?: boolean;
  externalPlatformName: string;
  externalWebhookConfigured: boolean;
  adminAuthEnabled?: boolean;
  mediaCdnConfigured?: boolean;
  mediaCdnProvider?: string;
  blockLocalVideoStreaming?: boolean;
  stats: {
    activeDocs: number;
    archivedDocs: number;
    totalChunks: number;
    activeVerifiedQAs: number;
    auditBlockedCount: number;
    formSubmissionCount: number;
    guideCount?: number;
    videoGuideCount?: number;
    totalTokensUsed?: number;
    totalEstimatedCost?: number;
    billingCurrency?: 'CNY' | 'USD';
  };
}

export interface BootstrapResponse {
  college: CollegeConfig;
  forms: FormSchema[];
  guides?: CampusProcessGuide[];
  status: SystemStatus;
}
