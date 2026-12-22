export interface LLMConfig {
  isLive: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
  providerName: string;
  rawProviderName: string;
}

export interface LLMChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMCompleteParams {
  messages: LLMChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface LLMClient {
  getConfig(): LLMConfig;
  complete(params: LLMCompleteParams): Promise<string | null>;
}

export type FetchLike = typeof fetch;

export interface CreateLLMClientOptions {
  config?: LLMConfig;
  env?: NodeJS.ProcessEnv;
  fetcher?: FetchLike;
  timeoutMs?: number;
}

export const DEFAULT_LLM_TIMEOUT_MS = 18_000;

export function getLLMConfig(env: NodeJS.ProcessEnv = process.env): LLMConfig {
  const apiKey = (env.LLM_API_KEY || '').trim();
  const baseUrl = (env.LLM_BASE_URL || 'https://api.deepseek.com/v1').trim().replace(/\/+$/, '');
  const model = (env.LLM_MODEL || 'deepseek-chat').trim() || 'deepseek-chat';
  const rawProviderName = (env.LLM_PROVIDER_NAME || 'OpenAI 兼容大模型').trim() || 'OpenAI 兼容大模型';

  return {
    isLive: Boolean(apiKey),
    apiKey,
    baseUrl,
    model,
    rawProviderName,
    providerName: apiKey ? `${rawProviderName} (${model})` : '离线条款检索',
  };
}

function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function createLLMClient(options: CreateLLMClientOptions = {}): LLMClient {
  const fetcher = options.fetcher ?? globalThis.fetch;
  const defaultTimeoutMs = options.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;

  const resolveConfig = (): LLMConfig => {
    if (options.config) {
      return options.config;
    }
    return getLLMConfig(options.env ?? process.env);
  };

  return {
    getConfig(): LLMConfig {
      return resolveConfig();
    },

    async complete(params: LLMCompleteParams): Promise<string | null> {
      const cfg = resolveConfig();
      if (!cfg.isLive || !isValidHttpUrl(cfg.baseUrl)) {
        return null;
      }

      const controller = new AbortController();
      const timeoutMs = params.timeoutMs ?? defaultTimeoutMs;
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetcher(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          body: JSON.stringify({
            model: cfg.model,
            temperature: params.temperature ?? 0.1,
            max_tokens: params.maxTokens ?? 900,
            messages: params.messages,
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          return null;
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content?.trim();
        return content || null;
      } catch {
        return null;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
