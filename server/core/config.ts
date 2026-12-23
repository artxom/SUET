import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_PLACEHOLDER_PRIVACY_SECRET = 'demo-campus-privacy-key-please-change-in-prod';

export interface AppConfig {
  nodeEnv: string;
  isProduction: boolean;
  isSmokeTest: boolean;
  host: string;
  port: number;
  corsAllowedOrigins: string[];
  rootDir: string;
  dataDir: string;
  runtimeDir: string;
  vaultDir: string;
  privacyEncryptionSecret: string;
  adminPassword: string;
  llmApiKey: string;
  llmBaseUrl: string;
  llmModel: string;
  llmProviderName: string;
  mediaS3Endpoint: string;
  mediaS3Region: string;
  mediaS3Bucket: string;
  mediaS3AccessKeyId: string;
  mediaS3SecretAccessKey: string;
  mediaCdnBaseUrl: string;
  mediaS3KeyPrefix: string;
  mediaS3ForcePathStyle: boolean;
  mediaBlockLocalVideoStreaming: boolean;
  externalPlatformWebhookUrl: string;
  externalPlatformName: string;
  rateLimitWindowMs: number;
  rateLimitChatMax: number;
  rateLimitFormMax: number;
}

export interface LoadConfigOptions {
  env?: NodeJS.ProcessEnv;
  rootDir?: string;
  dataDir?: string;
  runtimeDir?: string;
  vaultDir?: string;
  isSmokeTest?: boolean;
}

export function isRunningFromDist(currentDir: string = __dirname): boolean {
  return currentDir.split(path.sep).includes('dist');
}

export function resolveRootDir(): string {
  // Works both in tsx (server/core) and compiled dist (dist/server/server/core)
  return isRunningFromDist(__dirname)
    ? path.resolve(__dirname, '../../../..')
    : path.resolve(__dirname, '../..');
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 65535 ? parsed : fallback;
}

function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function loadConfig(options: LoadConfigOptions = {}): AppConfig {
  const env = options.env ?? process.env;
  const rootDir = path.resolve(options.rootDir ?? resolveRootDir());
  const dataDir = path.resolve(
    options.dataDir ?? (env.CAMPUS_DATA_DIR?.trim() || path.join(rootDir, 'data'))
  );
  const runtimeDir = path.resolve(
    options.runtimeDir ?? (env.CAMPUS_RUNTIME_DIR?.trim() || path.join(dataDir, 'runtime'))
  );
  const vaultDir = path.resolve(
    options.vaultDir ?? (env.CAMPUS_VAULT_DIR?.trim() || path.join(dataDir, 'vault'))
  );
  const nodeEnv = (env.NODE_ENV || 'development').trim();
  const host = (env.HOST || '127.0.0.1').trim() || '127.0.0.1';
  const port = parsePort(env.PORT, 3001);

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    isSmokeTest: Boolean(options.isSmokeTest),
    host,
    port,
    corsAllowedOrigins: parseAllowedOrigins(env.CORS_ALLOWED_ORIGINS),
    rootDir,
    dataDir,
    runtimeDir,
    vaultDir,
    privacyEncryptionSecret: (env.PRIVACY_ENCRYPTION_SECRET || '').trim(),
    adminPassword: (env.ADMIN_PASSWORD || '').trim(),
    llmApiKey: (env.LLM_API_KEY || '').trim(),
    llmBaseUrl: (env.LLM_BASE_URL || 'https://api.deepseek.com/v1').trim().replace(/\/+$/, ''),
    llmModel: (env.LLM_MODEL || 'deepseek-chat').trim() || 'deepseek-chat',
    llmProviderName: (env.LLM_PROVIDER_NAME || 'OpenAI 兼容大模型').trim() || 'OpenAI 兼容大模型',
    mediaS3Endpoint: (env.MEDIA_S3_ENDPOINT || '').trim().replace(/\/+$/, ''),
    mediaS3Region: (env.MEDIA_S3_REGION || '').trim(),
    mediaS3Bucket: (env.MEDIA_S3_BUCKET || '').trim(),
    mediaS3AccessKeyId: (env.MEDIA_S3_ACCESS_KEY_ID || '').trim(),
    mediaS3SecretAccessKey: (env.MEDIA_S3_SECRET_ACCESS_KEY || '').trim(),
    mediaCdnBaseUrl: (env.MEDIA_CDN_BASE_URL || '').trim().replace(/\/+$/, ''),
    mediaS3KeyPrefix: (env.MEDIA_S3_KEY_PREFIX || 'campus-guides').trim(),
    mediaS3ForcePathStyle: /^(1|true|yes)$/i.test((env.MEDIA_S3_FORCE_PATH_STYLE || '').trim()),
    mediaBlockLocalVideoStreaming: /^(1|true|yes)$/i.test(
      (env.MEDIA_BLOCK_LOCAL_VIDEO_STREAMING || '').trim()
    ),
    externalPlatformWebhookUrl: (env.EXTERNAL_PLATFORM_WEBHOOK_URL || '').trim(),
    externalPlatformName:
      (env.EXTERNAL_PLATFORM_NAME || '').trim() || '暂未对接（本地 AES-256-GCM 加密归档）',
    rateLimitWindowMs: parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 60_000),
    rateLimitChatMax: parsePositiveInt(env.RATE_LIMIT_CHAT_MAX, 60),
    rateLimitFormMax: parsePositiveInt(env.RATE_LIMIT_FORM_MAX, 20),
  };
}
