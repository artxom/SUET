import type {
  AdminAuthStatus,
  AuditLogEntry,
  BootstrapResponse,
  CampusProcessGuide,
  ChatRequest,
  ChatResponse,
  ChatStreamEvent,
  ChatUsageSummary,
  CollegeConfig,
  DocumentStatus,
  FormSubmissionRecord,
  GuideMediaAsset,
  LlmAdminConfig,
  LlmConfigUpdateRequest,
  LlmModelListResponse,
  LlmPricingCatalogStatus,
  LlmPricingMatch,
  LlmProviderPreset,
  LlmProviderPresetId,
  LlmTestResult,
  LlmUsageStats,
  MediaStorageAdminConfig,
  MediaStorageConfigUpdateRequest,
  MediaStoragePreset,
  MediaStorageTestResult,
  PolicyChunk,
  PolicyDocument,
  SystemStatus,
  VerifiedQA,
} from '@shared/types';

export type { BootstrapResponse };

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    throw new ApiError(data.error || `请求失败 (${res.status})`, res.status, data.code);
  }
  return data as T;
}

// =============================
// 辅导员后台可选口令门禁
// =============================

export function fetchAdminAuthStatus() {
  return requestJson<AdminAuthStatus>('/api/admin/auth/status');
}

export function loginAdmin(password: string) {
  return requestJson<{ ok: boolean; enabled: boolean; authenticated: boolean }>(
    '/api/admin/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ password }),
    }
  );
}

export function logoutAdmin() {
  return requestJson<{ ok: boolean; enabled: boolean; authenticated: boolean }>(
    '/api/admin/auth/logout',
    { method: 'POST' }
  );
}

export function fetchBootstrap() {
  return requestJson<BootstrapResponse>('/api/bootstrap');
}

export function sendChatMessage(payload: ChatRequest) {
  return requestJson<ChatResponse>('/api/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

function extractSseDataLines(block: string): string | null {
  const lines = block.split(/\r?\n/);
  const dataLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith('data:')) {
      const value = line.slice(5);
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
    }
  }
  if (dataLines.length === 0) return null;
  const payload = dataLines.join('\n').trim();
  if (!payload || payload === '[DONE]') return null;
  return payload;
}

export async function streamChatMessage(
  req: ChatRequest,
  handlers: { onEvent: (ev: ChatStreamEvent) => void; signal?: AbortSignal }
): Promise<ChatResponse> {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(req),
    signal: handlers.signal,
  });

  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || `流式对话连接失败 (${res.status})`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/event-stream')) {
    throw new Error(`服务端未返回流式响应 (${contentType || 'unknown'})，需要降级为标准请求`);
  }

  if (!res.body) {
    throw new Error('当前浏览器环境不支持 ReadableStream 流式读取');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let finalResponse: ChatResponse | null = null;

  const processEventBlock = (block: string) => {
    const payload = extractSseDataLines(block);
    if (!payload) return;
    let parsed: ChatStreamEvent;
    try {
      parsed = JSON.parse(payload) as ChatStreamEvent;
    } catch {
      return;
    }
    handlers.onEvent(parsed);
    if (parsed.type === 'error') {
      throw new Error(parsed.error || '流式对话处理失败');
    }
    if (parsed.type === 'done') {
      finalResponse = parsed.response;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        if (block.trim()) {
          processEventBlock(block);
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const block of buffer.split(/\r?\n\r?\n/)) {
        if (block.trim()) {
          processEventBlock(block);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (!finalResponse) {
    throw new Error('流式响应提前结束，未收到完整回答数据');
  }
  return finalResponse;
}

// =============================
// 辅导员端大模型配置、动态模型清单与计费统计
// =============================

export function fetchLlmConfig() {
  return requestJson<{
    config: LlmAdminConfig;
    presets: LlmProviderPreset[];
    pricingCatalog?: LlmPricingCatalogStatus;
  }>('/api/llm/config');
}

export function updateLlmConfig(payload: LlmConfigUpdateRequest) {
  return requestJson<{ config: LlmAdminConfig; status: SystemStatus }>('/api/llm/config', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function fetchLlmModels(payload?: LlmConfigUpdateRequest) {
  return requestJson<LlmModelListResponse>('/api/llm/models', {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });
}

export function refreshLlmPricingCatalog() {
  return requestJson<LlmPricingCatalogStatus & { ok: boolean; error?: string }>(
    '/api/llm/pricing/refresh',
    { method: 'POST' }
  );
}

export function lookupLlmModelPricing(presetId: LlmProviderPresetId, model: string) {
  return requestJson<{
    matched: boolean;
    pricing: LlmPricingMatch | null;
    catalogUpdatedAt: string;
    catalogSource: 'online' | 'builtin';
  }>('/api/llm/pricing/lookup', {
    method: 'POST',
    body: JSON.stringify({ presetId, model }),
  });
}

export function testLlmConnection(payload?: LlmConfigUpdateRequest) {
  return requestJson<LlmTestResult>('/api/llm/test', {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });
}

// =============================
// 云存储 / CDN 视频源自动发布配置与外链绑定
// =============================

export function fetchMediaStorageConfig() {
  return requestJson<{
    config: MediaStorageAdminConfig;
    presets: MediaStoragePreset[];
  }>('/api/media/storage/config');
}

export function updateMediaStorageConfig(payload: MediaStorageConfigUpdateRequest) {
  return requestJson<{ config: MediaStorageAdminConfig; status: SystemStatus }>(
    '/api/media/storage/config',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
}

export function testMediaStorageConnection(payload?: MediaStorageConfigUpdateRequest) {
  return requestJson<MediaStorageTestResult>('/api/media/storage/test', {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });
}

export function bindExternalGuideVideo(
  guideId: string,
  payload: {
    url: string;
    title?: string;
    posterUrl?: string;
    durationSec?: number;
    caption?: string;
  }
) {
  return requestJson<{
    media: GuideMediaAsset;
    guide: CampusProcessGuide;
    status: SystemStatus;
  }>(`/api/media/guides/${encodeURIComponent(guideId)}/external`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function publishGuideVideoToCdn(guideId: string) {
  return requestJson<{
    media: GuideMediaAsset;
    guide: CampusProcessGuide;
    status: SystemStatus;
  }>(`/api/media/guides/${encodeURIComponent(guideId)}/publish-cdn`, {
    method: 'POST',
  });
}

export function publishAllGuideVideosToCdn() {
  return requestJson<{
    publishedCount: number;
    skippedCount: number;
    failed: Array<{ guideId: string; title: string; error: string }>;
    guides: CampusProcessGuide[];
    status: SystemStatus;
  }>('/api/media/guides/publish-all-cdn', {
    method: 'POST',
  });
}

export function fetchLlmUsage() {
  return requestJson<{ stats: LlmUsageStats }>('/api/llm/usage');
}

export function resetLlmUsage() {
  return requestJson<{ stats: LlmUsageStats }>('/api/llm/usage/reset', {
    method: 'POST',
  });
}

// =============================
// 办事导览、AI 生成与本地视频上传
// =============================

export function fetchGuides() {
  return requestJson<{ guides: CampusProcessGuide[] }>('/api/guides');
}

export function createGuide(payload: Partial<CampusProcessGuide>) {
  return requestJson<{ guide: CampusProcessGuide; status: SystemStatus }>('/api/guides', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateGuide(id: string, payload: Partial<CampusProcessGuide>) {
  return requestJson<{ guide: CampusProcessGuide; status: SystemStatus }>(
    `/api/guides/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function deleteGuide(id: string) {
  return requestJson<{ ok: boolean; status: SystemStatus }>(
    `/api/guides/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    }
  );
}

export function generateAiGuide(payload: {
  docId?: string;
  topic?: string;
  rawText?: string;
  targetCohorts?: string[];
}) {
  return requestJson<{
    guideDraft: Omit<CampusProcessGuide, 'id' | 'updatedAt'>;
    usage?: ChatUsageSummary;
    mode: 'live_llm' | 'offline_demo';
  }>('/api/guides/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function uploadGuideMedia(
  file: File,
  meta?: { title?: string; guideId?: string }
): Promise<{
  media: GuideMediaAsset;
  guide?: CampusProcessGuide;
  warning?: string;
  status: SystemStatus;
}> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'X-File-Name': encodeURIComponent(file.name),
  };
  if (meta?.title) {
    headers['X-Media-Title'] = encodeURIComponent(meta.title);
  }
  if (meta?.guideId) {
    headers['X-Guide-Id'] = meta.guideId;
  }
  if (file.type) {
    headers['X-Mime-Type'] = file.type;
  }

  const res = await fetch('/api/media/upload', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: file,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    throw new ApiError(data.error || `媒体文件上传失败 (${res.status})`, res.status, data.code);
  }
  return data as unknown as {
    media: GuideMediaAsset;
    guide?: CampusProcessGuide;
    warning?: string;
    status: SystemStatus;
  };
}

// =============================
// 制度治理、核准 QA、审计与加密表单
// =============================

export function fetchPolicies() {
  return requestJson<{ policies: PolicyDocument[] }>('/api/policies');
}

export function fetchPolicyById(id: string) {
  return requestJson<{ policy: PolicyDocument }>(`/api/policies/${encodeURIComponent(id)}`);
}

export function previewCleanPolicy(payload: {
  title: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  rawContent: string;
}) {
  return requestJson<{
    cleanedText: string;
    removedArtifacts: string[];
    chunks: PolicyChunk[];
  }>('/api/policies/preview-clean', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createPolicy(payload: {
  title: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  summary?: string;
  rawContent: string;
  supersedeDocId?: string;
}) {
  return requestJson<{
    policy: PolicyDocument;
    removedArtifacts: string[];
    archivedOldDocTitle?: string;
    status: SystemStatus;
  }>('/api/policies', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updatePolicyStatus(id: string, status: DocumentStatus) {
  return requestJson<{ policy: PolicyDocument; status: SystemStatus }>(
    `/api/policies/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
}

export function fetchVerifiedQAs() {
  return requestJson<{ verifiedQAs: VerifiedQA[] }>('/api/verified-qas');
}

export function createVerifiedQA(payload: {
  question: string;
  variants: string[];
  answer: string;
  docTitle: string;
  docCode: string;
  clauseNumber: string;
  academicYear: string;
  targetCohorts: string[];
}) {
  return requestJson<{ qa: VerifiedQA; status: SystemStatus }>('/api/verified-qas', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateVerifiedQA(
  id: string,
  payload: {
    question?: string;
    variants?: string[];
    answer?: string;
    docTitle?: string;
    docCode?: string;
    clauseNumber?: string;
    academicYear?: string;
    targetCohorts?: string[];
    status?: DocumentStatus;
    suggestedFormId?: string;
  }
) {
  return requestJson<{ qa: VerifiedQA; status: SystemStatus }>(
    `/api/verified-qas/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function deleteVerifiedQA(id: string) {
  return requestJson<{ ok: boolean; status: SystemStatus }>(
    `/api/verified-qas/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    }
  );
}

export function updateVerifiedQAStatus(id: string, status: DocumentStatus) {
  return requestJson<{ qa: VerifiedQA; status: SystemStatus }>(
    `/api/verified-qas/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
}

export function fetchAuditLogs() {
  return requestJson<{ logs: AuditLogEntry[] }>('/api/audit-logs');
}

export function submitPrivateForm(payload: {
  formId: string;
  cohort: string;
  values: Record<string, string>;
}) {
  return requestJson<{
    record: FormSubmissionRecord;
    approvalHint?: string;
    status: SystemStatus;
  }>('/api/forms/submit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchFormSubmissions() {
  return requestJson<{ submissions: FormSubmissionRecord[] }>('/api/forms/submissions');
}

export function updateCollegeConfig(payload: {
  universityName?: string;
  collegeName?: string;
  assistantName?: string;
  office?: string;
  phone?: string;
  workingHours?: string;
}) {
  return requestJson<{ college: CollegeConfig }>('/api/college-config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function resetDemoData() {
  return requestJson<{ ok: boolean; college: CollegeConfig; status: SystemStatus }>(
    '/api/demo/reset',
    { method: 'POST' }
  );
}
