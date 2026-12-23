import type {
  LlmModelCategory,
  LlmPricingMatch,
  LlmProviderPresetId,
} from '../../shared/types.js';

export interface BuiltinPricingEntry {
  /** 精确或前缀匹配模式（小写） */
  pattern: string;
  /** 可选：限定服务商预设；不填则全局匹配 */
  presets?: LlmProviderPresetId[];
  currency: 'CNY' | 'USD';
  inputPricePer1M: number;
  outputPricePer1M: number;
  cacheHitInputPricePer1M?: number;
  supportsReasoning?: boolean;
  contextWindow?: number;
  note?: string;
}

export interface OnlinePricingEntry {
  id: string;
  name?: string;
  currency: 'CNY' | 'USD';
  inputPricePer1M: number;
  outputPricePer1M: number;
  cacheHitInputPricePer1M?: number;
  contextWindow?: number;
}

export interface StoredPricingCatalogCache {
  sourceUrl: string;
  fetchedAt: string;
  entries: OnlinePricingEntry[];
}

export const BUILTIN_CATALOG_UPDATED_AT = '2026-12-01T00:00:00.000Z';
export const ONLINE_PRICING_CATALOG_URL = 'https://openrouter.ai/api/v1/models';
export const ONLINE_CATALOG_TTL_MS = 24 * 60 * 60 * 1000;

const DOMESTIC_CNY_PRESETS = new Set<LlmProviderPresetId>([
  'deepseek',
  'dashscope',
  'volcengine',
  'siliconflow',
  'moonshot',
]);

/**
 * 覆盖国内主流（CNY）与海外主流（USD）模型的内置参考价目表。
 * 规则越靠前优先级越高（精确/长前缀优先）。
 */
export const BUILTIN_MODEL_PRICING: BuiltinPricingEntry[] = [
  // DeepSeek 官方 (CNY)
  {
    pattern: 'deepseek-reasoner',
    presets: ['deepseek', 'custom'],
    currency: 'CNY',
    inputPricePer1M: 4,
    outputPricePer1M: 16,
    cacheHitInputPricePer1M: 1,
    supportsReasoning: true,
    contextWindow: 128_000,
    note: 'DeepSeek 官方标准价',
  },
  {
    pattern: 'deepseek-chat',
    presets: ['deepseek', 'custom'],
    currency: 'CNY',
    inputPricePer1M: 2,
    outputPricePer1M: 8,
    cacheHitInputPricePer1M: 0.5,
    supportsReasoning: false,
    contextWindow: 128_000,
    note: 'DeepSeek 官方标准价',
  },
  // 硅基流动 SiliconFlow (CNY)
  {
    pattern: 'deepseek-ai/deepseek-r1-distill',
    presets: ['siliconflow'],
    currency: 'CNY',
    inputPricePer1M: 0.5,
    outputPricePer1M: 2,
    supportsReasoning: true,
    note: 'SiliconFlow 参考价',
  },
  {
    pattern: 'deepseek-ai/deepseek-r1',
    presets: ['siliconflow'],
    currency: 'CNY',
    inputPricePer1M: 4,
    outputPricePer1M: 16,
    supportsReasoning: true,
    note: 'SiliconFlow 参考价',
  },
  {
    pattern: 'deepseek-ai/deepseek-v3',
    presets: ['siliconflow'],
    currency: 'CNY',
    inputPricePer1M: 2,
    outputPricePer1M: 8,
    supportsReasoning: false,
    note: 'SiliconFlow 参考价',
  },
  {
    pattern: 'qwen/qwq',
    presets: ['siliconflow'],
    currency: 'CNY',
    inputPricePer1M: 1,
    outputPricePer1M: 4,
    supportsReasoning: true,
    note: 'SiliconFlow 参考价',
  },
  {
    pattern: 'qwen/qwen2.5-72b',
    presets: ['siliconflow'],
    currency: 'CNY',
    inputPricePer1M: 4.13,
    outputPricePer1M: 4.13,
    note: 'SiliconFlow 参考价',
  },
  {
    pattern: 'qwen/qwen3',
    presets: ['siliconflow'],
    currency: 'CNY',
    inputPricePer1M: 1.5,
    outputPricePer1M: 6,
    supportsReasoning: true,
    note: 'SiliconFlow 参考价',
  },
  // 阿里云百炼 DashScope (CNY)
  {
    pattern: 'qwq-plus',
    presets: ['dashscope'],
    currency: 'CNY',
    inputPricePer1M: 1.6,
    outputPricePer1M: 4,
    supportsReasoning: true,
    contextWindow: 131_072,
    note: '阿里云百炼参考价',
  },
  {
    pattern: 'qwq-32b',
    presets: ['dashscope'],
    currency: 'CNY',
    inputPricePer1M: 2,
    outputPricePer1M: 6,
    supportsReasoning: true,
    note: '阿里云百炼参考价',
  },
  {
    pattern: 'qwen-max',
    presets: ['dashscope'],
    currency: 'CNY',
    inputPricePer1M: 2.4,
    outputPricePer1M: 9.6,
    note: '阿里云百炼参考价',
  },
  {
    pattern: 'qwen-plus',
    presets: ['dashscope'],
    currency: 'CNY',
    inputPricePer1M: 0.8,
    outputPricePer1M: 2,
    note: '阿里云百炼参考价',
  },
  {
    pattern: 'qwen-turbo',
    presets: ['dashscope'],
    currency: 'CNY',
    inputPricePer1M: 0.3,
    outputPricePer1M: 0.6,
    note: '阿里云百炼参考价',
  },
  {
    pattern: 'qwen-long',
    presets: ['dashscope'],
    currency: 'CNY',
    inputPricePer1M: 0.5,
    outputPricePer1M: 2,
    note: '阿里云百炼参考价',
  },
  {
    pattern: 'qwen3-max',
    presets: ['dashscope'],
    currency: 'CNY',
    inputPricePer1M: 4,
    outputPricePer1M: 16,
    supportsReasoning: true,
    note: '阿里云百炼参考价',
  },
  {
    pattern: 'qwen3',
    presets: ['dashscope'],
    currency: 'CNY',
    inputPricePer1M: 1.2,
    outputPricePer1M: 4,
    supportsReasoning: true,
    note: '阿里云百炼参考价',
  },
  {
    pattern: 'deepseek-r1',
    presets: ['dashscope', 'volcengine'],
    currency: 'CNY',
    inputPricePer1M: 4,
    outputPricePer1M: 16,
    supportsReasoning: true,
    note: '国内托管 DeepSeek-R1 参考价',
  },
  {
    pattern: 'deepseek-v3',
    presets: ['dashscope', 'volcengine'],
    currency: 'CNY',
    inputPricePer1M: 2,
    outputPricePer1M: 8,
    note: '国内托管 DeepSeek-V3 参考价',
  },
  // 火山方舟 Doubao (CNY)
  {
    pattern: 'doubao-1-5-thinking',
    presets: ['volcengine'],
    currency: 'CNY',
    inputPricePer1M: 4,
    outputPricePer1M: 16,
    supportsReasoning: true,
    note: '火山方舟参考价',
  },
  {
    pattern: 'doubao-seed',
    presets: ['volcengine'],
    currency: 'CNY',
    inputPricePer1M: 0.8,
    outputPricePer1M: 2,
    supportsReasoning: true,
    note: '火山方舟参考价',
  },
  {
    pattern: 'doubao-1-5-pro',
    presets: ['volcengine'],
    currency: 'CNY',
    inputPricePer1M: 0.8,
    outputPricePer1M: 2,
    note: '火山方舟参考价',
  },
  {
    pattern: 'doubao-1-5-lite',
    presets: ['volcengine'],
    currency: 'CNY',
    inputPricePer1M: 0.3,
    outputPricePer1M: 0.6,
    note: '火山方舟参考价',
  },
  // Moonshot Kimi (CNY)
  {
    pattern: 'kimi-k2-thinking',
    presets: ['moonshot'],
    currency: 'CNY',
    inputPricePer1M: 4,
    outputPricePer1M: 16,
    cacheHitInputPricePer1M: 1,
    supportsReasoning: true,
    note: 'Moonshot 官方参考价',
  },
  {
    pattern: 'kimi-k2',
    presets: ['moonshot'],
    currency: 'CNY',
    inputPricePer1M: 4,
    outputPricePer1M: 16,
    cacheHitInputPricePer1M: 1,
    note: 'Moonshot 官方参考价',
  },
  {
    pattern: 'moonshot-v1-8k',
    presets: ['moonshot'],
    currency: 'CNY',
    inputPricePer1M: 2,
    outputPricePer1M: 10,
    contextWindow: 8192,
    note: 'Moonshot 官方参考价',
  },
  {
    pattern: 'moonshot-v1-32k',
    presets: ['moonshot'],
    currency: 'CNY',
    inputPricePer1M: 5,
    outputPricePer1M: 20,
    contextWindow: 32_768,
    note: 'Moonshot 官方参考价',
  },
  {
    pattern: 'moonshot-v1-128k',
    presets: ['moonshot'],
    currency: 'CNY',
    inputPricePer1M: 10,
    outputPricePer1M: 30,
    contextWindow: 128_000,
    note: 'Moonshot 官方参考价',
  },
  // OpenAI (USD)
  {
    pattern: 'gpt-4o-mini',
    currency: 'USD',
    inputPricePer1M: 0.15,
    outputPricePer1M: 0.6,
    cacheHitInputPricePer1M: 0.075,
    contextWindow: 128_000,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'gpt-4o',
    currency: 'USD',
    inputPricePer1M: 2.5,
    outputPricePer1M: 10,
    cacheHitInputPricePer1M: 1.25,
    contextWindow: 128_000,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'gpt-4.1-nano',
    currency: 'USD',
    inputPricePer1M: 0.1,
    outputPricePer1M: 0.4,
    cacheHitInputPricePer1M: 0.025,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'gpt-4.1-mini',
    currency: 'USD',
    inputPricePer1M: 0.4,
    outputPricePer1M: 1.6,
    cacheHitInputPricePer1M: 0.1,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'gpt-4.1',
    currency: 'USD',
    inputPricePer1M: 2,
    outputPricePer1M: 8,
    cacheHitInputPricePer1M: 0.5,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'gpt-5-nano',
    currency: 'USD',
    inputPricePer1M: 0.05,
    outputPricePer1M: 0.4,
    supportsReasoning: true,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'gpt-5-mini',
    currency: 'USD',
    inputPricePer1M: 0.25,
    outputPricePer1M: 2,
    supportsReasoning: true,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'gpt-5',
    currency: 'USD',
    inputPricePer1M: 1.25,
    outputPricePer1M: 10,
    supportsReasoning: true,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'o4-mini',
    currency: 'USD',
    inputPricePer1M: 1.1,
    outputPricePer1M: 4.4,
    cacheHitInputPricePer1M: 0.275,
    supportsReasoning: true,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'o3-mini',
    currency: 'USD',
    inputPricePer1M: 1.1,
    outputPricePer1M: 4.4,
    cacheHitInputPricePer1M: 0.55,
    supportsReasoning: true,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'o3',
    currency: 'USD',
    inputPricePer1M: 2,
    outputPricePer1M: 8,
    supportsReasoning: true,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'o1-mini',
    currency: 'USD',
    inputPricePer1M: 1.1,
    outputPricePer1M: 4.4,
    supportsReasoning: true,
    note: 'OpenAI 官方参考价',
  },
  {
    pattern: 'o1',
    currency: 'USD',
    inputPricePer1M: 15,
    outputPricePer1M: 60,
    supportsReasoning: true,
    note: 'OpenAI 官方参考价',
  },
  // Google Gemini (USD)
  {
    pattern: 'gemini-2.5-flash-lite',
    currency: 'USD',
    inputPricePer1M: 0.1,
    outputPricePer1M: 0.4,
    supportsReasoning: true,
    note: 'Google Gemini 官方参考价',
  },
  {
    pattern: 'gemini-2.5-flash',
    currency: 'USD',
    inputPricePer1M: 0.3,
    outputPricePer1M: 2.5,
    supportsReasoning: true,
    note: 'Google Gemini 官方参考价',
  },
  {
    pattern: 'gemini-2.5-pro',
    currency: 'USD',
    inputPricePer1M: 1.25,
    outputPricePer1M: 10,
    supportsReasoning: true,
    note: 'Google Gemini 官方参考价',
  },
  {
    pattern: 'gemini-2.0-flash-lite',
    currency: 'USD',
    inputPricePer1M: 0.075,
    outputPricePer1M: 0.3,
    note: 'Google Gemini 官方参考价',
  },
  {
    pattern: 'gemini-2.0-flash',
    currency: 'USD',
    inputPricePer1M: 0.1,
    outputPricePer1M: 0.4,
    note: 'Google Gemini 官方参考价',
  },
  // Anthropic Claude (USD via OpenRouter / proxies)
  {
    pattern: 'claude-3.5-haiku',
    currency: 'USD',
    inputPricePer1M: 0.8,
    outputPricePer1M: 4,
    note: 'Anthropic 官方参考价',
  },
  {
    pattern: 'claude-3.5-sonnet',
    currency: 'USD',
    inputPricePer1M: 3,
    outputPricePer1M: 15,
    note: 'Anthropic 官方参考价',
  },
  {
    pattern: 'claude-3.7-sonnet',
    currency: 'USD',
    inputPricePer1M: 3,
    outputPricePer1M: 15,
    supportsReasoning: true,
    note: 'Anthropic 官方参考价',
  },
  {
    pattern: 'claude-sonnet-4',
    currency: 'USD',
    inputPricePer1M: 3,
    outputPricePer1M: 15,
    supportsReasoning: true,
    note: 'Anthropic 官方参考价',
  },
  {
    pattern: 'claude-opus-4',
    currency: 'USD',
    inputPricePer1M: 15,
    outputPricePer1M: 75,
    supportsReasoning: true,
    note: 'Anthropic 官方参考价',
  },
  // Global DeepSeek fallback (USD for OpenRouter/global)
  {
    pattern: 'deepseek-r1',
    currency: 'USD',
    inputPricePer1M: 0.55,
    outputPricePer1M: 2.19,
    supportsReasoning: true,
    note: 'DeepSeek 国际参考价',
  },
  {
    pattern: 'deepseek-v3',
    currency: 'USD',
    inputPricePer1M: 0.27,
    outputPricePer1M: 1.1,
    note: 'DeepSeek 国际参考价',
  },
];

export function normalizeModelLookupId(modelId: string): string {
  return (modelId || '')
    .trim()
    .toLowerCase()
    .replace(/^models\//, '');
}

function stripProviderNamespace(normalized: string): string {
  const slashIdx = normalized.lastIndexOf('/');
  return slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
}

function stripVersionSuffix(id: string): string {
  return id
    .replace(/:free$|:beta$|:extended$/i, '')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
    .replace(/-\d{4}$/, '');
}

/**
 * 判断模型分类：用于在前端默认过滤非对话类模型（向量、语音、生图、审核等）
 */
export function classifyModelCategory(modelId: string): LlmModelCategory {
  const id = normalizeModelLookupId(modelId);
  if (!id) return 'other';

  if (/(?:^|[/-])(text-embedding|embedding|embed|bge-|gte-|rerank|reranker|jina-embeddings|m3e-)/i.test(id)) {
    return 'embedding';
  }
  if (/(?:^|[/-])(moderation|omni-moderation|guard|shield)/i.test(id)) {
    return 'moderation';
  }
  if (/(?:^|[/-])(whisper|tts|audio|transcribe|realtime|cosyvoice|paraformer|sensevoice|fish-speech|bark)/i.test(id)) {
    return 'audio';
  }
  if (
    /(?:^|[/-])(dall-e|gpt-image|flux|sdxl|stable-diffusion|imagen|wanx|kolors|cogview|sora|veo|kling|seedance|midjourney)/i.test(
      id
    ) ||
    /-image(?:-|$)/i.test(id)
  ) {
    return 'image';
  }
  if (/(?:^|[/-])(davinci|babbage|curie|ada|codex-edit)/i.test(id)) {
    return 'other';
  }
  return 'chat';
}

export function inferReasoningModel(modelId: string): boolean {
  const id = normalizeModelLookupId(modelId);
  if (!id) return false;
  if (
    /reasoner|deepseek-r1|qwq|thinking|(?:\b|\/)o[134](?:-|$)|gemini-2\.5|claude-3\.7|claude-(?:sonnet|opus)-4|qwen3/i.test(
      id
    )
  ) {
    return true;
  }
  const bare = stripProviderNamespace(id);
  const found = BUILTIN_MODEL_PRICING.find(
    (item) => item.pattern === id || item.pattern === bare
  );
  return Boolean(found?.supportsReasoning);
}

function roundPrice(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Number(value.toFixed(6));
}

function matchBuiltinPricing(
  presetId: LlmProviderPresetId,
  modelId: string,
  preferDomesticOnly: boolean
): LlmPricingMatch | undefined {
  const normalized = normalizeModelLookupId(modelId);
  const bare = stripProviderNamespace(normalized);
  const bareNoDate = stripVersionSuffix(bare);
  const candidates = Array.from(new Set([normalized, stripVersionSuffix(normalized), bare, bareNoDate])).filter(
    Boolean
  );

  const pool = preferDomesticOnly
    ? BUILTIN_MODEL_PRICING.filter((entry) => entry.presets?.includes(presetId))
    : BUILTIN_MODEL_PRICING.filter((entry) => !entry.presets || entry.presets.includes(presetId));

  // Pass 1: exact match
  for (const cand of candidates) {
    const exact = pool.find((entry) => entry.pattern === cand);
    if (exact) {
      return {
        currency: exact.currency,
        inputPricePer1M: exact.inputPricePer1M,
        outputPricePer1M: exact.outputPricePer1M,
        cacheHitInputPricePer1M: exact.cacheHitInputPricePer1M,
        source: 'builtin_catalog',
        updatedAt: BUILTIN_CATALOG_UPDATED_AT,
        note: exact.note,
      };
    }
  }

  // Pass 2: longest prefix match
  const sortedByLength = [...pool].sort((a, b) => b.pattern.length - a.pattern.length);
  for (const cand of candidates) {
    const prefixHit = sortedByLength.find(
      (entry) =>
        cand.startsWith(`${entry.pattern}-`) ||
        cand.startsWith(`${entry.pattern}/`) ||
        cand.startsWith(`${entry.pattern}:`) ||
        cand.startsWith(`${entry.pattern}.`)
    );
    if (prefixHit) {
      return {
        currency: prefixHit.currency,
        inputPricePer1M: prefixHit.inputPricePer1M,
        outputPricePer1M: prefixHit.outputPricePer1M,
        cacheHitInputPricePer1M: prefixHit.cacheHitInputPricePer1M,
        source: 'builtin_catalog',
        updatedAt: BUILTIN_CATALOG_UPDATED_AT,
        note: prefixHit.note,
      };
    }
  }

  return undefined;
}

function matchOnlineCatalogPricing(
  modelId: string,
  onlineCatalog?: StoredPricingCatalogCache | null
): LlmPricingMatch | undefined {
  if (!onlineCatalog || !Array.isArray(onlineCatalog.entries) || onlineCatalog.entries.length === 0) {
    return undefined;
  }
  const normalized = normalizeModelLookupId(modelId);
  const bare = stripProviderNamespace(normalized);
  const bareNoDate = stripVersionSuffix(bare);

  const exact = onlineCatalog.entries.find((e) => normalizeModelLookupId(e.id) === normalized);
  const hit =
    exact ??
    onlineCatalog.entries.find((e) => {
      const entryBare = stripProviderNamespace(normalizeModelLookupId(e.id));
      return entryBare === bare || stripVersionSuffix(entryBare) === bareNoDate;
    });

  if (!hit) return undefined;
  return {
    currency: hit.currency,
    inputPricePer1M: hit.inputPricePer1M,
    outputPricePer1M: hit.outputPricePer1M,
    cacheHitInputPricePer1M: hit.cacheHitInputPricePer1M,
    source: 'online_catalog',
    updatedAt: onlineCatalog.fetchedAt,
    note: '公开价目表同步',
  };
}

/**
 * 多级自动解析模型单价：
 * 1. 服务商 API 原生返回单价（如 OpenRouter / 聚合网关）
 * 2. 国内服务商优先匹配内置 CNY 价目表（避免用 USD 覆盖人民币报价）
 * 3. 在线公开价目表缓存
 * 4. 全局内置参考价目表
 */
export function resolveModelPricing(params: {
  presetId: LlmProviderPresetId;
  modelId: string;
  providerApiPricing?: Omit<LlmPricingMatch, 'source'> | null;
  onlineCatalog?: StoredPricingCatalogCache | null;
}): LlmPricingMatch | undefined {
  if (params.providerApiPricing) {
    return {
      ...params.providerApiPricing,
      inputPricePer1M: roundPrice(params.providerApiPricing.inputPricePer1M),
      outputPricePer1M: roundPrice(params.providerApiPricing.outputPricePer1M),
      cacheHitInputPricePer1M:
        params.providerApiPricing.cacheHitInputPricePer1M !== undefined
          ? roundPrice(params.providerApiPricing.cacheHitInputPricePer1M)
          : undefined,
      source: 'provider_api',
      updatedAt: params.providerApiPricing.updatedAt ?? new Date().toISOString(),
      note: params.providerApiPricing.note ?? '服务商接口实时返回',
    };
  }

  if (DOMESTIC_CNY_PRESETS.has(params.presetId)) {
    const domesticHit = matchBuiltinPricing(params.presetId, params.modelId, true);
    if (domesticHit) return domesticHit;
  }

  const onlineHit = matchOnlineCatalogPricing(params.modelId, params.onlineCatalog);
  if (onlineHit) return onlineHit;

  return matchBuiltinPricing(params.presetId, params.modelId, false);
}

/**
 * 解析服务商单条模型记录中自带的价格（如 OpenRouter pricing.prompt / pricing.completion 每 token 美元价，
 * 或部分网关返回的 input_price_per_1m / output_price_per_1m）。
 */
export function extractPricingFromProviderModel(
  raw: Record<string, unknown>,
  defaultCurrency: 'CNY' | 'USD' = 'USD'
): Omit<LlmPricingMatch, 'source'> | null {
  const pricing = raw.pricing as Record<string, unknown> | undefined;
  if (!pricing || typeof pricing !== 'object') return null;

  // Format A: OpenRouter per-token USD strings ("0.00000055")
  const rawPrompt = pricing.prompt ?? pricing.input;
  const rawCompletion = pricing.completion ?? pricing.output;
  if (rawPrompt !== undefined && rawCompletion !== undefined) {
    const promptVal = Number(rawPrompt);
    const completionVal = Number(rawCompletion);
    if (Number.isFinite(promptVal) && Number.isFinite(completionVal) && promptVal >= 0 && completionVal >= 0) {
      // Heuristic: OpenRouter returns per-token prices (< 0.01); gateways may already return per-1M (> 0.01)
      const isPerToken = promptVal < 0.01 && completionVal < 0.05;
      const multiplier = isPerToken ? 1_000_000 : 1;
      const rawCache = pricing.input_cache_read ?? pricing.cache_read ?? pricing.cached_input;
      const cacheVal = rawCache !== undefined ? Number(rawCache) : undefined;
      const currency =
        pricing.currency === 'CNY' || pricing.currency === 'USD'
          ? pricing.currency
          : defaultCurrency;
      return {
        currency,
        inputPricePer1M: roundPrice(promptVal * multiplier),
        outputPricePer1M: roundPrice(completionVal * multiplier),
        cacheHitInputPricePer1M:
          cacheVal !== undefined && Number.isFinite(cacheVal) && cacheVal >= 0
            ? roundPrice(cacheVal * multiplier)
            : undefined,
        updatedAt: new Date().toISOString(),
        note: '服务商 /models 实时返回',
      };
    }
  }

  // Format B: Explicit per-1M fields
  const in1M = Number(pricing.inputPricePer1M ?? pricing.input_price_per_1m);
  const out1M = Number(pricing.outputPricePer1M ?? pricing.output_price_per_1m);
  if (Number.isFinite(in1M) && Number.isFinite(out1M) && in1M >= 0 && out1M >= 0) {
    const cache1M = Number(pricing.cacheHitInputPricePer1M ?? pricing.cache_hit_input_price_per_1m);
    const currency =
      pricing.currency === 'CNY' || pricing.currency === 'USD'
        ? pricing.currency
        : defaultCurrency;
    return {
      currency,
      inputPricePer1M: roundPrice(in1M),
      outputPricePer1M: roundPrice(out1M),
      cacheHitInputPricePer1M:
        Number.isFinite(cache1M) && cache1M >= 0 ? roundPrice(cache1M) : undefined,
      updatedAt: new Date().toISOString(),
      note: '服务商 /models 实时返回',
    };
  }

  return null;
}

/**
 * 从公开开源模型目录（默认 OpenRouter 公开 /api/v1/models，无需 API Key）同步最新参考价目表。
 */
export async function fetchOnlinePricingCatalog(
  fetcher: typeof fetch = globalThis.fetch,
  options?: { catalogUrl?: string; timeoutMs?: number }
): Promise<StoredPricingCatalogCache> {
  const url = options?.catalogUrl ?? ONLINE_PRICING_CATALOG_URL;
  const timeoutMs = options?.timeoutMs ?? 12_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Online pricing catalog timeout')), timeoutMs);

  try {
    const res = await fetcher(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`公开价目表请求失败 (HTTP ${res.status})`);
    }
    const payload = (await res.json()) as { data?: unknown[] };
    const list = Array.isArray(payload?.data) ? payload.data : [];

    const entries: OnlinePricingEntry[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      if (!id) continue;
      const extracted = extractPricingFromProviderModel(obj, 'USD');
      if (!extracted) continue;
      const ctx = Number(obj.context_length ?? obj.contextWindow);
      entries.push({
        id,
        name: typeof obj.name === 'string' ? obj.name.trim() : undefined,
        currency: extracted.currency,
        inputPricePer1M: extracted.inputPricePer1M,
        outputPricePer1M: extracted.outputPricePer1M,
        cacheHitInputPricePer1M: extracted.cacheHitInputPricePer1M,
        contextWindow: Number.isFinite(ctx) && ctx > 0 ? ctx : undefined,
      });
    }

    if (entries.length === 0) {
      throw new Error('公开价目表未返回有效模型价格条目');
    }

    return {
      sourceUrl: url,
      fetchedAt: new Date().toISOString(),
      entries,
    };
  } finally {
    clearTimeout(timer);
  }
}
