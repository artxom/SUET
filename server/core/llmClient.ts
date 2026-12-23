import {
  extractReasoningMiddleware,
  generateText,
  streamText,
  wrapLanguageModel,
  type LanguageModelUsage,
} from 'ai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type {
  ChatUsageSummary,
  LlmDiscoveredModel,
  LlmModelListResponse,
  LlmPricingConfig,
  LlmProviderPreset,
  LlmProviderPresetId,
  LlmTestResult,
} from '../../shared/types.js';
import {
  BUILTIN_CATALOG_UPDATED_AT,
  classifyModelCategory,
  extractPricingFromProviderModel,
  inferReasoningModel,
  resolveModelPricing,
  type StoredPricingCatalogCache,
} from './modelCatalog.js';

export interface LLMConfig {
  isLive: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
  providerName: string;
  rawProviderName: string;
}

export interface RuntimeLlmConfig extends LLMConfig {
  enabled: boolean;
  presetId: LlmProviderPresetId;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  enableStreaming: boolean;
  enableReasoning: boolean;
  polishVerifiedQAWithLlm: boolean;
  pricing: LlmPricingConfig;
  apiKeySource: 'vault' | 'env' | 'none';
  updatedAt: string;
}

export interface LLMChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMTokenUsage {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
}

export interface LLMCompleteParams {
  messages: LLMChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  enableReasoning?: boolean;
}

export interface LLMStreamCallbacks {
  onReasoningDelta?: (delta: string) => void;
  onTextDelta?: (delta: string) => void;
}

export interface LLMCompletionResult {
  text: string;
  reasoning: string;
  usage: LLMTokenUsage;
  latencyMs: number;
  model: string;
  providerName: string;
  rawProviderName: string;
}

export interface ListModelsOptions {
  onlineCatalog?: StoredPricingCatalogCache | null;
  timeoutMs?: number;
}

export interface LLMClient {
  getConfig(): RuntimeLlmConfig;
  complete(params: LLMCompleteParams): Promise<string | null>;
  completeWithMeta(params: LLMCompleteParams): Promise<LLMCompletionResult | null>;
  streamComplete(
    params: LLMCompleteParams,
    callbacks?: LLMStreamCallbacks
  ): Promise<LLMCompletionResult | null>;
  testConnection(overrideConfig?: Partial<RuntimeLlmConfig>): Promise<LlmTestResult>;
  listModels(
    overrideConfig?: Partial<RuntimeLlmConfig>,
    options?: ListModelsOptions
  ): Promise<LlmModelListResponse>;
}

export type FetchLike = typeof fetch;

export interface CreateLLMClientOptions {
  config?: LLMConfig | RuntimeLlmConfig;
  getConfig?: () => RuntimeLlmConfig;
  env?: NodeJS.ProcessEnv;
  fetcher?: FetchLike;
  timeoutMs?: number;
}

export const DEFAULT_LLM_TIMEOUT_MS = 45_000;

export const LLM_PROVIDER_PRESETS: LlmProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-reasoner',
    models: [
      {
        id: 'deepseek-reasoner',
        label: 'DeepSeek-R1 深度思考 (deepseek-reasoner)',
        supportsReasoning: true,
        inputPricePer1M: 4,
        outputPricePer1M: 16,
        cacheHitInputPricePer1M: 1,
        currency: 'CNY',
      },
      {
        id: 'deepseek-chat',
        label: 'DeepSeek-V3 对话 (deepseek-chat)',
        supportsReasoning: false,
        inputPricePer1M: 2,
        outputPricePer1M: 8,
        cacheHitInputPricePer1M: 0.5,
        currency: 'CNY',
      },
    ],
  },
  {
    id: 'dashscope',
    name: '阿里云百炼 · 通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    models: [
      {
        id: 'qwen-plus',
        label: '通义千问 Plus (qwen-plus)',
        supportsReasoning: false,
        inputPricePer1M: 0.8,
        outputPricePer1M: 2,
        currency: 'CNY',
      },
      {
        id: 'qwq-plus',
        label: '通义千问 QwQ 深度思考 (qwq-plus)',
        supportsReasoning: true,
        inputPricePer1M: 1.6,
        outputPricePer1M: 4,
        currency: 'CNY',
      },
    ],
  },
  {
    id: 'volcengine',
    name: '火山方舟 · 豆包',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-1-5-pro-32k',
    models: [
      {
        id: 'doubao-1-5-pro-32k',
        label: '豆包 1.5 Pro 32K (doubao-1-5-pro-32k)',
        supportsReasoning: false,
        inputPricePer1M: 0.8,
        outputPricePer1M: 2,
        currency: 'CNY',
      },
      {
        id: 'deepseek-r1',
        label: '火山方舟 DeepSeek-R1 (deepseek-r1)',
        supportsReasoning: true,
        inputPricePer1M: 4,
        outputPricePer1M: 16,
        currency: 'CNY',
      },
    ],
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-R1',
    models: [
      {
        id: 'deepseek-ai/DeepSeek-R1',
        label: 'DeepSeek-R1 深度思考',
        supportsReasoning: true,
        inputPricePer1M: 4,
        outputPricePer1M: 16,
        currency: 'CNY',
      },
      {
        id: 'deepseek-ai/DeepSeek-V3',
        label: 'DeepSeek-V3 对话',
        supportsReasoning: false,
        inputPricePer1M: 2,
        outputPricePer1M: 8,
        currency: 'CNY',
      },
    ],
  },
  {
    id: 'moonshot',
    name: 'Moonshot Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    models: [
      {
        id: 'moonshot-v1-8k',
        label: 'Kimi 8K (moonshot-v1-8k)',
        supportsReasoning: false,
        inputPricePer1M: 12,
        outputPricePer1M: 12,
        currency: 'CNY',
      },
      {
        id: 'kimi-k2-0711-preview',
        label: 'Kimi K2 (kimi-k2-0711-preview)',
        supportsReasoning: false,
        inputPricePer1M: 4,
        outputPricePer1M: 16,
        currency: 'CNY',
      },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: [
      {
        id: 'gpt-4o-mini',
        label: 'GPT-4o mini',
        supportsReasoning: false,
        inputPricePer1M: 0.15,
        outputPricePer1M: 0.6,
        cacheHitInputPricePer1M: 0.075,
        currency: 'USD',
      },
      {
        id: 'o3-mini',
        label: 'o3-mini 深度推理',
        supportsReasoning: true,
        inputPricePer1M: 1.1,
        outputPricePer1M: 4.4,
        cacheHitInputPricePer1M: 0.55,
        currency: 'USD',
      },
    ],
  },
  {
    id: 'gemini',
    name: 'Google Gemini (OpenAI 兼容)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    models: [
      {
        id: 'gemini-2.5-flash',
        label: 'Gemini 2.5 Flash',
        supportsReasoning: true,
        inputPricePer1M: 0.15,
        outputPricePer1M: 0.6,
        currency: 'USD',
      },
      {
        id: 'gemini-2.5-pro',
        label: 'Gemini 2.5 Pro',
        supportsReasoning: true,
        inputPricePer1M: 1.25,
        outputPricePer1M: 10,
        currency: 'USD',
      },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter 聚合',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-r1',
    models: [
      {
        id: 'deepseek/deepseek-r1',
        label: 'DeepSeek-R1 (OpenRouter)',
        supportsReasoning: true,
        inputPricePer1M: 0.55,
        outputPricePer1M: 2.19,
        currency: 'USD',
      },
      {
        id: 'openai/gpt-4o-mini',
        label: 'GPT-4o mini (OpenRouter)',
        supportsReasoning: false,
        inputPricePer1M: 0.15,
        outputPricePer1M: 0.6,
        currency: 'USD',
      },
    ],
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 兼容接口',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: [
      {
        id: 'deepseek-chat',
        label: '自定义兼容模型',
        supportsReasoning: false,
        inputPricePer1M: 2,
        outputPricePer1M: 8,
        currency: 'CNY',
      },
    ],
  },
];

export function findProviderPreset(presetId?: LlmProviderPresetId): LlmProviderPreset {
  return LLM_PROVIDER_PRESETS.find((p) => p.id === presetId) ?? LLM_PROVIDER_PRESETS[0];
}

export function inferPresetIdFromBaseUrl(baseUrl: string): LlmProviderPresetId {
  const lower = (baseUrl || '').toLowerCase();
  if (lower.includes('deepseek.com')) return 'deepseek';
  if (lower.includes('dashscope.aliyuncs.com')) return 'dashscope';
  if (lower.includes('volces.com')) return 'volcengine';
  if (lower.includes('siliconflow.cn')) return 'siliconflow';
  if (lower.includes('moonshot.cn')) return 'moonshot';
  if (lower.includes('api.openai.com')) return 'openai';
  if (lower.includes('generativelanguage.googleapis.com')) return 'gemini';
  if (lower.includes('openrouter.ai')) return 'openrouter';
  return 'custom';
}

export function getDefaultPricingForModel(
  presetId: LlmProviderPresetId,
  modelId: string,
  onlineCatalog?: StoredPricingCatalogCache | null
): LlmPricingConfig {
  const matched = resolveModelPricing({ presetId, modelId, onlineCatalog });
  if (matched) {
    return {
      currency: matched.currency,
      inputPricePer1M: matched.inputPricePer1M,
      outputPricePer1M: matched.outputPricePer1M,
      cacheHitInputPricePer1M: matched.cacheHitInputPricePer1M,
      monthlyBudgetLimit: 0,
      fallbackOfflineOnBudgetExceeded: false,
      pricingSource: matched.source,
      pricingUpdatedAt: matched.updatedAt,
    };
  }
  const preset = findProviderPreset(presetId);
  const exact = preset.models.find((m) => m.id === modelId);
  const fallbackModel = exact ?? preset.models[0];
  return {
    currency: fallbackModel?.currency ?? 'CNY',
    inputPricePer1M: fallbackModel?.inputPricePer1M ?? 2,
    outputPricePer1M: fallbackModel?.outputPricePer1M ?? 8,
    cacheHitInputPricePer1M: fallbackModel?.cacheHitInputPricePer1M,
    monthlyBudgetLimit: 0,
    fallbackOfflineOnBudgetExceeded: false,
    pricingSource: exact ? 'builtin_catalog' : 'unknown',
    pricingUpdatedAt: BUILTIN_CATALOG_UPDATED_AT,
  };
}

export function isReasoningModelId(modelId: string): boolean {
  const trimmed = (modelId || '').trim();
  if (!trimmed) return false;
  for (const preset of LLM_PROVIDER_PRESETS) {
    const found = preset.models.find((m) => m.id.toLowerCase() === trimmed.toLowerCase());
    if (found) return Boolean(found.supportsReasoning);
  }
  return inferReasoningModel(trimmed);
}

function shouldOmitTemperature(modelId: string): boolean {
  return /deepseek-reasoner|deepseek-r1|^o[134](?:-|$)/i.test((modelId || '').trim());
}

export function maskApiKey(key: string): string {
  const trimmed = (key || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}****`;
  }
  const prefix = trimmed.startsWith('sk-') ? 'sk-' : trimmed.slice(0, 3);
  return `${prefix}****${trimmed.slice(-4)}`;
}

export function calculateEstimatedCost(
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens?: number },
  pricing: LlmPricingConfig
): number {
  const inputTokens = Math.max(0, Number(usage.inputTokens) || 0);
  const outputTokens = Math.max(0, Number(usage.outputTokens) || 0);
  const cachedInputTokens = Math.min(
    inputTokens,
    Math.max(0, Number(usage.cachedInputTokens) || 0)
  );
  const inputPrice = Math.max(0, Number(pricing.inputPricePer1M) || 0);
  const outputPrice = Math.max(0, Number(pricing.outputPricePer1M) || 0);

  let inputCost: number;
  if (cachedInputTokens > 0 && pricing.cacheHitInputPricePer1M !== undefined) {
    const cachePrice = Math.max(0, Number(pricing.cacheHitInputPricePer1M) || 0);
    const nonCachedTokens = Math.max(0, inputTokens - cachedInputTokens);
    inputCost = (nonCachedTokens * inputPrice + cachedInputTokens * cachePrice) / 1_000_000;
  } else {
    inputCost = (inputTokens * inputPrice) / 1_000_000;
  }

  const outputCost = (outputTokens * outputPrice) / 1_000_000;
  return Number((inputCost + outputCost).toFixed(6));
}

export function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * 容错提取模型响应中的首个合法 JSON 对象（自动剥离 Markdown 代码围栏与前后说明文字）。
 */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = (raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (!trimmed) return null;

  const candidates = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    const inside = fenced[1].trim();
    if (inside && inside !== trimmed) candidates.unshift(inside);
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const sliced = trimmed.slice(firstBrace, lastBrace + 1);
    if (sliced !== trimmed) candidates.push(sliced);
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function getLLMConfig(env: NodeJS.ProcessEnv = process.env): RuntimeLlmConfig {
  const apiKey = (env.LLM_API_KEY || '').trim();
  const defaultPreset = findProviderPreset('deepseek');
  const rawBaseUrl = (env.LLM_BASE_URL || defaultPreset.baseUrl).trim().replace(/\/+$/, '');
  const presetId = inferPresetIdFromBaseUrl(rawBaseUrl);
  const preset = findProviderPreset(presetId);
  const model = (env.LLM_MODEL || preset.defaultModel).trim() || preset.defaultModel;
  const rawProviderName = (env.LLM_PROVIDER_NAME || preset.name).trim() || preset.name;
  const isLive = Boolean(apiKey && isValidHttpUrl(rawBaseUrl));

  return {
    enabled: true,
    isLive,
    apiKey,
    baseUrl: rawBaseUrl,
    model,
    presetId,
    rawProviderName,
    providerName: isLive ? `${rawProviderName} (${model})` : '离线条款检索',
    temperature: 0.15,
    maxTokens: 2048,
    timeoutMs: DEFAULT_LLM_TIMEOUT_MS,
    enableStreaming: true,
    enableReasoning: true,
    polishVerifiedQAWithLlm: false,
    pricing: getDefaultPricingForModel(presetId, model),
    apiKeySource: apiKey ? 'env' : 'none',
    updatedAt: new Date(0).toISOString(),
  };
}

function normalizeRuntimeConfig(
  cfg: LLMConfig | RuntimeLlmConfig,
  fallbackTimeoutMs: number
): RuntimeLlmConfig {
  const baseUrl = (cfg.baseUrl || 'https://api.deepseek.com/v1').trim().replace(/\/+$/, '');
  const presetId =
    'presetId' in cfg && cfg.presetId ? cfg.presetId : inferPresetIdFromBaseUrl(baseUrl);
  const model = (cfg.model || 'deepseek-reasoner').trim() || 'deepseek-reasoner';
  const enabled = 'enabled' in cfg ? Boolean(cfg.enabled) : true;
  const apiKey = (cfg.apiKey || '').trim();
  const isLive = Boolean(cfg.isLive && enabled && apiKey && isValidHttpUrl(baseUrl));
  const rawProviderName = (cfg.rawProviderName || findProviderPreset(presetId).name).trim();

  return {
    enabled,
    isLive,
    apiKey,
    baseUrl,
    model,
    presetId,
    rawProviderName,
    providerName: cfg.providerName || (isLive ? `${rawProviderName} (${model})` : '离线条款检索'),
    temperature: 'temperature' in cfg && Number.isFinite(cfg.temperature) ? cfg.temperature : 0.15,
    maxTokens: 'maxTokens' in cfg && Number.isFinite(cfg.maxTokens) ? cfg.maxTokens : 2048,
    timeoutMs:
      'timeoutMs' in cfg && Number.isFinite(cfg.timeoutMs) ? cfg.timeoutMs : fallbackTimeoutMs,
    enableStreaming: 'enableStreaming' in cfg ? Boolean(cfg.enableStreaming) : true,
    enableReasoning: 'enableReasoning' in cfg ? Boolean(cfg.enableReasoning) : true,
    polishVerifiedQAWithLlm:
      'polishVerifiedQAWithLlm' in cfg ? Boolean(cfg.polishVerifiedQAWithLlm) : false,
    pricing:
      'pricing' in cfg && cfg.pricing
        ? cfg.pricing
        : getDefaultPricingForModel(presetId, model),
    apiKeySource:
      'apiKeySource' in cfg && cfg.apiKeySource ? cfg.apiKeySource : apiKey ? 'env' : 'none',
    updatedAt: 'updatedAt' in cfg && cfg.updatedAt ? cfg.updatedAt : new Date().toISOString(),
  };
}

function extractTokenUsage(usage?: LanguageModelUsage): LLMTokenUsage {
  const raw = (usage?.raw ?? {}) as Record<string, unknown>;
  const inputTokens =
    typeof usage?.inputTokens === 'number' && Number.isFinite(usage.inputTokens)
      ? Math.max(0, usage.inputTokens)
      : typeof raw.prompt_tokens === 'number'
        ? Math.max(0, raw.prompt_tokens)
        : 0;
  const outputTokens =
    typeof usage?.outputTokens === 'number' && Number.isFinite(usage.outputTokens)
      ? Math.max(0, usage.outputTokens)
      : typeof raw.completion_tokens === 'number'
        ? Math.max(0, raw.completion_tokens)
        : 0;
  const reasoningTokens =
    typeof usage?.outputTokenDetails?.reasoningTokens === 'number' &&
    Number.isFinite(usage.outputTokenDetails.reasoningTokens)
      ? Math.max(0, usage.outputTokenDetails.reasoningTokens)
      : 0;
  const rawCacheHit =
    typeof raw.prompt_cache_hit_tokens === 'number' ? Math.max(0, raw.prompt_cache_hit_tokens) : 0;
  const cachedInputTokens =
    typeof usage?.inputTokenDetails?.cacheReadTokens === 'number' &&
    Number.isFinite(usage.inputTokenDetails.cacheReadTokens) &&
    usage.inputTokenDetails.cacheReadTokens > 0
      ? Math.max(0, usage.inputTokenDetails.cacheReadTokens)
      : rawCacheHit;
  const totalTokens =
    typeof usage?.totalTokens === 'number' && Number.isFinite(usage.totalTokens)
      ? Math.max(0, usage.totalTokens)
      : inputTokens + outputTokens;

  return {
    inputTokens,
    outputTokens,
    reasoningTokens,
    cachedInputTokens,
    totalTokens,
  };
}

function createCombinedAbortSignal(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`LLM request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason ?? new Error('Client aborted request'));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

function sanitizeConnectionError(err: unknown, apiKey: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  let safe = raw;
  if (apiKey && apiKey.length >= 6) {
    safe = safe.split(apiKey).join(maskApiKey(apiKey));
  }
  safe = safe.replace(/Bearer\s+\S+/gi, 'Bearer ***');
  safe = safe.replace(
    /(?:\/(?:Users|home|var|tmp|etc|opt|srv|root|private)\/\S+|[A-Za-z]:\\\S+)/g,
    '[redacted-path]'
  );
  return safe.slice(0, 260) || '模型接口连接失败，请检查 Base URL、模型名与 API Key';
}

function splitSystemAndMessages(messages: LLMChatMessage[]): {
  instructions?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
} {
  const systemParts: string[] = [];
  const chatMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const m of messages) {
    if (m.role === 'system') {
      if (m.content.trim()) systemParts.push(m.content);
    } else {
      chatMessages.push({ role: m.role, content: m.content });
    }
  }
  return {
    instructions: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
    messages: chatMessages.length > 0 ? chatMessages : [{ role: 'user', content: '请回复' }],
  };
}

function buildLanguageModel(cfg: RuntimeLlmConfig, fetcher: FetchLike) {
  const provider = createOpenAICompatible({
    name: cfg.presetId || 'openai-compatible',
    baseURL: cfg.baseUrl,
    apiKey: cfg.apiKey,
    fetch: fetcher,
    includeUsage: true,
  });

  const baseModel = provider.chatModel(cfg.model);
  return wrapLanguageModel({
    model: baseModel,
    middleware: extractReasoningMiddleware({ tagName: 'think' }),
  });
}

export function createLLMClient(options: CreateLLMClientOptions = {}): LLMClient {
  const fetcher = options.fetcher ?? globalThis.fetch;
  const defaultTimeoutMs = options.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;

  const resolveConfig = (): RuntimeLlmConfig => {
    if (options.getConfig) {
      return normalizeRuntimeConfig(options.getConfig(), defaultTimeoutMs);
    }
    if (options.config) {
      return normalizeRuntimeConfig(options.config, defaultTimeoutMs);
    }
    return normalizeRuntimeConfig(getLLMConfig(options.env ?? process.env), defaultTimeoutMs);
  };

  const completeWithMeta = async (
    params: LLMCompleteParams
  ): Promise<LLMCompletionResult | null> => {
    const cfg = resolveConfig();
    if (!cfg.isLive || !isValidHttpUrl(cfg.baseUrl)) {
      return null;
    }

    const startedAt = Date.now();
    const timeoutMs = params.timeoutMs ?? options.timeoutMs ?? cfg.timeoutMs ?? defaultTimeoutMs;
    const { signal, cleanup } = createCombinedAbortSignal(timeoutMs, params.signal);

    try {
      const model = buildLanguageModel(cfg, fetcher);
      const omitTemp = shouldOmitTemperature(cfg.model);
      const { instructions, messages: chatMessages } = splitSystemAndMessages(params.messages);
      const result = await generateText({
        model,
        instructions,
        messages: chatMessages,
        temperature: omitTemp ? undefined : (params.temperature ?? cfg.temperature ?? 0.15),
        maxOutputTokens: params.maxTokens ?? cfg.maxTokens ?? 2048,
        maxRetries: 0,
        abortSignal: signal,
      });

      const text = result.text?.trim() || '';
      if (!text) return null;

      return {
        text,
        reasoning: result.reasoningText?.trim() || '',
        usage: extractTokenUsage(result.totalUsage ?? result.usage),
        latencyMs: Date.now() - startedAt,
        model: cfg.model,
        providerName: cfg.providerName,
        rawProviderName: cfg.rawProviderName,
      };
    } catch {
      return null;
    } finally {
      cleanup();
    }
  };

  const streamComplete = async (
    params: LLMCompleteParams,
    callbacks?: LLMStreamCallbacks
  ): Promise<LLMCompletionResult | null> => {
    const cfg = resolveConfig();
    if (!cfg.isLive || !isValidHttpUrl(cfg.baseUrl)) {
      return null;
    }

    const startedAt = Date.now();
    const timeoutMs = params.timeoutMs ?? options.timeoutMs ?? cfg.timeoutMs ?? defaultTimeoutMs;
    const { signal, cleanup } = createCombinedAbortSignal(timeoutMs, params.signal);
    const emitReasoning = params.enableReasoning ?? cfg.enableReasoning;

    try {
      const model = buildLanguageModel(cfg, fetcher);
      const omitTemp = shouldOmitTemperature(cfg.model);
      const { instructions, messages: chatMessages } = splitSystemAndMessages(params.messages);
      const streamResult = streamText({
        model,
        instructions,
        messages: chatMessages,
        temperature: omitTemp ? undefined : (params.temperature ?? cfg.temperature ?? 0.15),
        maxOutputTokens: params.maxTokens ?? cfg.maxTokens ?? 2048,
        maxRetries: 0,
        abortSignal: signal,
      });

      let text = '';
      let reasoning = '';
      let finalUsage: LanguageModelUsage | undefined;

      for await (const part of streamResult.fullStream) {
        if (signal.aborted) {
          return null;
        }
        if (part.type === 'reasoning-delta' && part.text) {
          reasoning += part.text;
          if (emitReasoning) {
            callbacks?.onReasoningDelta?.(part.text);
          }
        } else if (part.type === 'text-delta' && part.text) {
          text += part.text;
          callbacks?.onTextDelta?.(part.text);
        } else if (part.type === 'finish') {
          finalUsage = part.totalUsage;
        } else if (part.type === 'error') {
          throw part.error instanceof Error ? part.error : new Error(String(part.error));
        }
      }

      if (!finalUsage) {
        try {
          finalUsage = await streamResult.totalUsage;
        } catch {
          // ignore if stream did not supply usage
        }
      }

      const trimmedText = text.trim();
      if (!trimmedText) {
        return null;
      }

      return {
        text: trimmedText,
        reasoning: reasoning.trim(),
        usage: extractTokenUsage(finalUsage),
        latencyMs: Date.now() - startedAt,
        model: cfg.model,
        providerName: cfg.providerName,
        rawProviderName: cfg.rawProviderName,
      };
    } catch {
      return null;
    } finally {
      cleanup();
    }
  };

  const testConnection = async (
    overrideConfig?: Partial<RuntimeLlmConfig>
  ): Promise<LlmTestResult> => {
    const baseCfg = resolveConfig();
    const mergedBaseUrl = (overrideConfig?.baseUrl ?? baseCfg.baseUrl)
      .trim()
      .replace(/\/+$/, '');
    const mergedPresetId =
      overrideConfig?.presetId ?? inferPresetIdFromBaseUrl(mergedBaseUrl) ?? baseCfg.presetId;
    const mergedModel = (overrideConfig?.model ?? baseCfg.model).trim() || baseCfg.model;
    const mergedRawProvider =
      (overrideConfig?.rawProviderName ?? baseCfg.rawProviderName).trim() ||
      findProviderPreset(mergedPresetId).name;
    const mergedApiKey =
      overrideConfig?.apiKey !== undefined ? overrideConfig.apiKey.trim() : baseCfg.apiKey;
    const mergedPricing: LlmPricingConfig = {
      ...baseCfg.pricing,
      ...(overrideConfig?.pricing || {}),
    };
    const mergedTimeoutMs = overrideConfig?.timeoutMs ?? Math.min(baseCfg.timeoutMs, 35_000);
    const testedAt = new Date().toISOString();

    if (!mergedApiKey) {
      return {
        ok: false,
        providerName: mergedRawProvider,
        model: mergedModel,
        latencyMs: 0,
        supportsReasoning: isReasoningModelId(mergedModel),
        error: '未配置 API Key，请先输入或保存有效密钥后再测试连通性',
        testedAt,
      };
    }

    if (!isValidHttpUrl(mergedBaseUrl)) {
      return {
        ok: false,
        providerName: mergedRawProvider,
        model: mergedModel,
        latencyMs: 0,
        supportsReasoning: isReasoningModelId(mergedModel),
        error: 'API Base URL 格式无效，必须以 https:// 或 http:// 开头',
        testedAt,
      };
    }

    const testCfg: RuntimeLlmConfig = {
      ...baseCfg,
      ...overrideConfig,
      enabled: true,
      isLive: true,
      apiKey: mergedApiKey,
      baseUrl: mergedBaseUrl,
      model: mergedModel,
      presetId: mergedPresetId,
      rawProviderName: mergedRawProvider,
      providerName: `${mergedRawProvider} (${mergedModel})`,
      pricing: mergedPricing,
      timeoutMs: mergedTimeoutMs,
    };

    const startedAt = Date.now();
    const { signal, cleanup } = createCombinedAbortSignal(mergedTimeoutMs);
    const reasoningCapable = isReasoningModelId(mergedModel);

    try {
      const model = buildLanguageModel(testCfg, fetcher);
      const omitTemp = shouldOmitTemperature(mergedModel);
      const result = await generateText({
        model,
        instructions: '你是大模型连通性检测助手，请用简短中文回复。',
        messages: [{ role: 'user', content: '请回复：连接正常，已就绪。' }],
        temperature: omitTemp ? undefined : (testCfg.temperature ?? 0.1),
        maxOutputTokens: reasoningCapable ? 512 : 128,
        maxRetries: 0,
        abortSignal: signal,
      });

      const latencyMs = Date.now() - startedAt;
      const tokenUsage = extractTokenUsage(result.totalUsage ?? result.usage);
      const estimatedCost = calculateEstimatedCost(tokenUsage, mergedPricing);
      const usageSummary: ChatUsageSummary = {
        provider: mergedRawProvider,
        model: mergedModel,
        inputTokens: tokenUsage.inputTokens,
        outputTokens: tokenUsage.outputTokens,
        reasoningTokens: tokenUsage.reasoningTokens || undefined,
        cachedInputTokens: tokenUsage.cachedInputTokens || undefined,
        totalTokens: tokenUsage.totalTokens,
        estimatedCost,
        currency: mergedPricing.currency,
      };
      const sampleReasoning = result.reasoningText?.trim() || undefined;
      const sampleAnswer = result.text?.trim() || '连接成功（模型已响应）';

      return {
        ok: true,
        providerName: mergedRawProvider,
        model: mergedModel,
        latencyMs,
        supportsReasoning: reasoningCapable || Boolean(sampleReasoning) || tokenUsage.reasoningTokens > 0,
        sampleAnswer: sampleAnswer.slice(0, 240),
        sampleReasoning: sampleReasoning ? sampleReasoning.slice(0, 300) : undefined,
        usage: usageSummary,
        testedAt,
      };
    } catch (err) {
      return {
        ok: false,
        providerName: mergedRawProvider,
        model: mergedModel,
        latencyMs: Date.now() - startedAt,
        supportsReasoning: reasoningCapable,
        error: sanitizeConnectionError(err, mergedApiKey),
        testedAt,
      };
    } finally {
      cleanup();
    }
  };

  const listModels = async (
    overrideConfig?: Partial<RuntimeLlmConfig>,
    listOptions?: ListModelsOptions
  ): Promise<LlmModelListResponse> => {
    const baseCfg = resolveConfig();
    const mergedBaseUrl = (overrideConfig?.baseUrl ?? baseCfg.baseUrl)
      .trim()
      .replace(/\/+$/, '');
    const mergedPresetId =
      overrideConfig?.presetId ?? inferPresetIdFromBaseUrl(mergedBaseUrl) ?? baseCfg.presetId;
    const mergedRawProvider =
      (overrideConfig?.rawProviderName ?? baseCfg.rawProviderName).trim() ||
      findProviderPreset(mergedPresetId).name;
    const mergedApiKey =
      overrideConfig?.apiKey !== undefined ? overrideConfig.apiKey.trim() : baseCfg.apiKey;
    const fetchedAt = new Date().toISOString();
    const onlineCatalog = listOptions?.onlineCatalog ?? null;
    const catalogSource: 'online' | 'builtin' = onlineCatalog ? 'online' : 'builtin';
    const catalogUpdatedAt = onlineCatalog?.fetchedAt ?? BUILTIN_CATALOG_UPDATED_AT;

    if (!isValidHttpUrl(mergedBaseUrl)) {
      return {
        ok: false,
        providerName: mergedRawProvider,
        baseUrl: mergedBaseUrl,
        models: [],
        fetchedAt,
        catalogUpdatedAt,
        catalogSource,
        error: 'API Base URL 格式无效，必须以 https:// 或 http:// 开头',
      };
    }

    // OpenRouter public /models works without key; most official providers require Bearer token
    if (!mergedApiKey && mergedPresetId !== 'openrouter') {
      return {
        ok: false,
        providerName: mergedRawProvider,
        baseUrl: mergedBaseUrl,
        models: [],
        fetchedAt,
        catalogUpdatedAt,
        catalogSource,
        error: '未配置 API Key，请先输入或保存有效密钥后再拉取模型清单',
      };
    }

    const modelsUrl = `${mergedBaseUrl}/models`;
    const timeoutMs = listOptions?.timeoutMs ?? 12_000;
    const { signal, cleanup } = createCombinedAbortSignal(timeoutMs);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (mergedApiKey) {
        headers.Authorization = `Bearer ${mergedApiKey}`;
      }

      const res = await fetcher(modelsUrl, {
        method: 'GET',
        headers,
        signal,
      });

      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const errJson = (await res.json()) as { error?: { message?: string } | string; message?: string };
          const msg =
            typeof errJson?.error === 'string'
              ? errJson.error
              : errJson?.error?.message || errJson?.message;
          if (msg) detail = `${detail}: ${msg}`;
        } catch {
          // Ignore non-JSON error body
        }
        return {
          ok: false,
          providerName: mergedRawProvider,
          baseUrl: mergedBaseUrl,
          models: [],
          fetchedAt,
          catalogUpdatedAt,
          catalogSource,
          error: sanitizeConnectionError(
            new Error(`模型列表拉取失败（${detail}），该接口可能不支持 /models，可直接手动输入模型 ID`),
            mergedApiKey
          ),
        };
      }

      const payload = (await res.json()) as {
        data?: unknown[];
        models?: unknown[];
      };
      const rawList = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.models)
          ? payload.models
          : [];

      const seen = new Set<string>();
      const models: LlmDiscoveredModel[] = [];
      const defaultCurrency: 'CNY' | 'USD' =
        mergedPresetId === 'openai' || mergedPresetId === 'gemini' || mergedPresetId === 'openrouter'
          ? 'USD'
          : 'CNY';

      for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const rawId =
          typeof rec.id === 'string'
            ? rec.id.trim()
            : typeof rec.name === 'string'
              ? rec.name.trim()
              : '';
        if (!rawId) continue;

        // Google Gemini OpenAI-compat /models sometimes prefixes IDs with "models/"
        const normalizedId =
          mergedPresetId === 'gemini' && rawId.startsWith('models/')
            ? rawId.slice('models/'.length)
            : rawId;
        if (!normalizedId || seen.has(normalizedId)) continue;
        seen.add(normalizedId);

        const displayName =
          typeof rec.display_name === 'string' && rec.display_name.trim()
            ? rec.display_name.trim()
            : typeof rec.name === 'string' && rec.name.trim() && rec.name.trim() !== rawId
              ? rec.name.trim()
              : normalizedId;

        const category = classifyModelCategory(normalizedId);
        const supportsReasoning = isReasoningModelId(normalizedId);
        const providerApiPricing = extractPricingFromProviderModel(rec, defaultCurrency);
        const pricing = resolveModelPricing({
          presetId: mergedPresetId,
          modelId: normalizedId,
          providerApiPricing,
          onlineCatalog,
        });
        const ctxVal = Number(rec.context_length ?? rec.context_window ?? rec.max_context_length);

        models.push({
          id: normalizedId,
          label: displayName,
          ownedBy: typeof rec.owned_by === 'string' ? rec.owned_by : undefined,
          category,
          supportsReasoning,
          contextWindow: Number.isFinite(ctxVal) && ctxVal > 0 ? ctxVal : undefined,
          pricing,
        });
      }

      // Sort: chat models first, reasoning & priced models near top, then alphabetical
      models.sort((a, b) => {
        const aChat = a.category === 'chat' ? 0 : 1;
        const bChat = b.category === 'chat' ? 0 : 1;
        if (aChat !== bChat) return aChat - bChat;
        const aPriced = a.pricing ? 0 : 1;
        const bPriced = b.pricing ? 0 : 1;
        if (aPriced !== bPriced) return aPriced - bPriced;
        return a.id.localeCompare(b.id);
      });

      return {
        ok: true,
        providerName: mergedRawProvider,
        baseUrl: mergedBaseUrl,
        models,
        fetchedAt,
        catalogUpdatedAt,
        catalogSource,
        warning:
          models.length === 0
            ? '服务商返回了空模型列表（例如火山方舟常使用自定义接入点 ep-xxx），请手动输入模型 ID'
            : undefined,
      };
    } catch (err) {
      return {
        ok: false,
        providerName: mergedRawProvider,
        baseUrl: mergedBaseUrl,
        models: [],
        fetchedAt,
        catalogUpdatedAt,
        catalogSource,
        error: sanitizeConnectionError(err, mergedApiKey),
      };
    } finally {
      cleanup();
    }
  };

  return {
    getConfig: resolveConfig,
    async complete(params: LLMCompleteParams): Promise<string | null> {
      const res = await completeWithMeta(params);
      return res?.text ?? null;
    },
    completeWithMeta,
    streamComplete,
    testConnection,
    listModels,
  };
}
