import crypto from 'node:crypto';
import type {
  MediaStorageAdminConfig,
  MediaStoragePreset,
  MediaStoragePresetId,
  MediaStorageTestResult,
} from '../../shared/types.js';
import type { FetchLike } from './llmClient.js';

export interface RuntimeMediaStorageConfig {
  enabled: boolean;
  isConfigured: boolean;
  presetId: MediaStoragePresetId;
  providerName: string;
  endpoint: string;
  region: string;
  bucket: string;
  publicBaseUrl: string;
  keyPrefix: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  credentialsSource: 'vault' | 'env' | 'none';
  blockLocalVideoStreaming: boolean;
  updatedAt: string;
}

export interface S3UploadParams {
  objectKey: string;
  body: Buffer;
  contentType: string;
  cacheControl?: string;
  timeoutMs?: number;
}

export interface S3UploadResult {
  key: string;
  publicUrl: string;
  etag?: string;
}

export const MEDIA_STORAGE_PRESETS: MediaStoragePreset[] = [
  {
    id: 'aliyun_oss',
    name: '阿里云 OSS',
    defaultRegion: 'cn-shanghai',
    endpointPlaceholder: 'https://oss-cn-shanghai.aliyuncs.com',
    cdnPlaceholder: 'https://cdn.example.edu.cn',
    forcePathStyle: false,
    hint: '填写 OSS 外网 Endpoint（如 oss-cn-shanghai.aliyuncs.com）与绑定的 CDN 加速域名',
  },
  {
    id: 'tencent_cos',
    name: '腾讯云 COS',
    defaultRegion: 'ap-shanghai',
    endpointPlaceholder: 'https://cos.ap-shanghai.myqcloud.com',
    cdnPlaceholder: 'https://cdn.example.edu.cn',
    forcePathStyle: false,
    hint: 'Bucket 名称需含 APPID 后缀（如 campus-1250000000），配合 CDN 加速域名分发',
  },
  {
    id: 'qiniu_kodo',
    name: '七牛云 Kodo (S3)',
    defaultRegion: 'cn-east-1',
    endpointPlaceholder: 'https://s3.cn-east-1.qiniucs.com',
    cdnPlaceholder: 'https://cdn.example.edu.cn',
    forcePathStyle: false,
    hint: '使用七牛 S3 兼容域名上传，外链填写空间绑定的自定义 HTTPS 融合 CDN 域名',
  },
  {
    id: 'volc_tos',
    name: '火山引擎 TOS',
    defaultRegion: 'cn-shanghai',
    endpointPlaceholder: 'https://tos-s3-cn-shanghai.volces.com',
    cdnPlaceholder: 'https://cdn.example.edu.cn',
    forcePathStyle: false,
    hint: '使用 TOS 的 S3 兼容 Endpoint 上传并绑定 CDN 加速域名',
  },
  {
    id: 'cloudflare_r2',
    name: 'Cloudflare R2',
    defaultRegion: 'auto',
    endpointPlaceholder: 'https://<account-id>.r2.cloudflarestorage.com',
    cdnPlaceholder: 'https://media.example.edu.cn',
    forcePathStyle: true,
    hint: '免流出流量费，建议绑定自定义域名以获得稳定 HTTPS 访问',
  },
  {
    id: 'custom_s3',
    name: '自定义 S3 / MinIO',
    defaultRegion: 'us-east-1',
    endpointPlaceholder: 'https://s3.example.edu.cn',
    cdnPlaceholder: 'https://cdn.example.edu.cn',
    forcePathStyle: true,
    hint: '支持校内自建 MinIO / Ceph RGW 或任意 S3 兼容对象存储',
  },
];

export const VALID_MEDIA_STORAGE_PRESET_IDS = new Set<MediaStoragePresetId>(
  MEDIA_STORAGE_PRESETS.map((p) => p.id)
);

export function findMediaStoragePreset(presetId?: MediaStoragePresetId): MediaStoragePreset {
  return MEDIA_STORAGE_PRESETS.find((p) => p.id === presetId) ?? MEDIA_STORAGE_PRESETS[0];
}

export function maskSecretValue(value: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}****`;
  }
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

export function isValidHttpOrHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3KeyPath(key: string): string {
  return key
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map(encodeRfc3986)
    .join('/');
}

export function sanitizeKeyPrefix(prefix?: string): string {
  return (prefix || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9/_-]/g, '');
}

export function buildObjectKey(prefix: string, filename: string): string {
  const cleanPrefix = sanitizeKeyPrefix(prefix);
  const cleanFile = filename.replace(/^\/+/, '');
  return cleanPrefix ? `${cleanPrefix}/${cleanFile}` : cleanFile;
}

export function buildS3RequestTarget(
  endpoint: string,
  bucket: string,
  objectKey: string,
  forcePathStyle: boolean
): { url: URL; canonicalUri: string; hostHeader: string } {
  const parsed = new URL(endpoint.trim());
  const cleanBucket = bucket.trim();
  const encodedKey = encodeS3KeyPath(objectKey);
  const basePath = parsed.pathname.replace(/\/+$/, '');

  if (forcePathStyle) {
    const bucketSeg = encodeRfc3986(cleanBucket);
    const canonicalUri = encodedKey
      ? `${basePath}/${bucketSeg}/${encodedKey}`
      : `${basePath}/${bucketSeg}`;
    const target = new URL(parsed.origin + canonicalUri);
    return {
      url: target,
      canonicalUri: canonicalUri.startsWith('/') ? canonicalUri : `/${canonicalUri}`,
      hostHeader: parsed.host,
    };
  }

  // Virtual-hosted style: avoid double-prepending bucket if user pasted bucket-prefixed endpoint
  const bucketPrefix = `${cleanBucket.toLowerCase()}.`;
  const alreadyPrefixed = parsed.hostname.toLowerCase().startsWith(bucketPrefix);
  const targetHost = alreadyPrefixed
    ? parsed.host
    : parsed.port
      ? `${cleanBucket}.${parsed.hostname}:${parsed.port}`
      : `${cleanBucket}.${parsed.hostname}`;

  const canonicalUri = encodedKey ? `${basePath}/${encodedKey}` : basePath || '/';
  const target = new URL(`${parsed.protocol}//${targetHost}${canonicalUri}`);
  return {
    url: target,
    canonicalUri: canonicalUri.startsWith('/') ? canonicalUri : `/${canonicalUri}`,
    hostHeader: targetHost,
  };
}

export function buildPublicMediaUrl(
  config: Pick<RuntimeMediaStorageConfig, 'endpoint' | 'bucket' | 'publicBaseUrl' | 'forcePathStyle'>,
  objectKey: string
): string {
  const encodedKey = encodeS3KeyPath(objectKey);
  const cleanPublic = (config.publicBaseUrl || '').trim().replace(/\/+$/, '');
  if (cleanPublic && isValidHttpOrHttpsUrl(cleanPublic)) {
    return `${cleanPublic}/${encodedKey}`;
  }
  const target = buildS3RequestTarget(
    config.endpoint,
    config.bucket,
    objectKey,
    config.forcePathStyle
  );
  return target.url.toString();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function formatAmzDates(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export interface SignedS3Request {
  url: string;
  headers: Record<string, string>;
}

/**
 * 纯 Node 原生 crypto 实现 AWS Signature Version 4 签名（兼容 OSS / COS / 七牛 / TOS / R2 / MinIO）
 */
export function signS3Request(params: {
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE';
  endpoint: string;
  region: string;
  bucket: string;
  objectKey?: string;
  query?: Record<string, string>;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  body?: Buffer;
  contentType?: string;
  cacheControl?: string;
  now?: Date;
}): SignedS3Request {
  const target = buildS3RequestTarget(
    params.endpoint,
    params.bucket,
    params.objectKey ?? '',
    params.forcePathStyle
  );

  const queryEntries = Object.entries(params.query ?? {}).sort(([aKey, aVal], [bKey, bVal]) =>
    aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey)
  );
  const canonicalQueryString = queryEntries
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  if (canonicalQueryString) {
    target.url.search = `?${canonicalQueryString}`;
  }

  const { amzDate, dateStamp } = formatAmzDates(params.now ?? new Date());
  const payloadHash = sha256Hex(params.body ?? Buffer.alloc(0));
  const region = (params.region || 'auto').trim() || 'auto';

  const headersToSign: Record<string, string> = {
    host: target.hostHeader,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    headersToSign['content-type'] = params.contentType;
  }
  if (params.cacheControl) {
    headersToSign['cache-control'] = params.cacheControl;
  }

  const sortedHeaderKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${headersToSign[k].trim().replace(/\s+/g, ' ')}\n`)
    .join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    params.method,
    target.canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const finalHeaders: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    finalHeaders['Content-Type'] = params.contentType;
  }
  if (params.cacheControl) {
    finalHeaders['Cache-Control'] = params.cacheControl;
  }

  return {
    url: target.url.toString(),
    headers: finalHeaders,
  };
}

function sanitizeStorageError(
  err: unknown,
  accessKeyId: string,
  secretAccessKey: string
): string {
  let msg = err instanceof Error ? err.message : String(err);
  if (secretAccessKey && secretAccessKey.length >= 6) {
    msg = msg.split(secretAccessKey).join(maskSecretValue(secretAccessKey));
  }
  if (accessKeyId && accessKeyId.length >= 6) {
    msg = msg.split(accessKeyId).join(maskSecretValue(accessKeyId));
  }
  msg = msg.replace(/Credential=[^,\s]+/gi, 'Credential=***');
  msg = msg.replace(/Signature=[a-f0-9]+/gi, 'Signature=***');
  return msg.slice(0, 260) || '对象存储请求失败，请检查 Endpoint、Bucket 与访问密钥';
}

export function isMediaStorageReady(cfg: RuntimeMediaStorageConfig): boolean {
  return Boolean(
    cfg.enabled &&
      cfg.endpoint &&
      isValidHttpOrHttpsUrl(cfg.endpoint) &&
      cfg.bucket &&
      cfg.accessKeyId &&
      cfg.secretAccessKey
  );
}

export function toMediaStorageAdminConfig(
  cfg: RuntimeMediaStorageConfig
): MediaStorageAdminConfig {
  return {
    enabled: cfg.enabled,
    presetId: cfg.presetId,
    providerName: cfg.providerName,
    endpoint: cfg.endpoint,
    region: cfg.region,
    bucket: cfg.bucket,
    publicBaseUrl: cfg.publicBaseUrl,
    keyPrefix: cfg.keyPrefix,
    forcePathStyle: cfg.forcePathStyle,
    hasCredentials: Boolean(cfg.accessKeyId && cfg.secretAccessKey),
    accessKeyIdMasked: maskSecretValue(cfg.accessKeyId),
    secretAccessKeyMasked: maskSecretValue(cfg.secretAccessKey),
    credentialsSource: cfg.credentialsSource,
    blockLocalVideoStreaming: cfg.blockLocalVideoStreaming,
    updatedAt: cfg.updatedAt,
  };
}

export async function uploadObjectToS3(
  config: RuntimeMediaStorageConfig,
  params: S3UploadParams,
  fetcher: FetchLike = globalThis.fetch
): Promise<S3UploadResult> {
  if (!isMediaStorageReady(config)) {
    throw new Error('云存储/CDN 尚未完成配置或未启用');
  }

  const cacheControl = params.cacheControl ?? 'public, max-age=31536000, immutable';
  const signed = signS3Request({
    method: 'PUT',
    endpoint: config.endpoint,
    region: config.region,
    bucket: config.bucket,
    objectKey: params.objectKey,
    forcePathStyle: config.forcePathStyle,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    body: params.body,
    contentType: params.contentType,
    cacheControl,
  });

  const controller = new AbortController();
  const timeoutMs = params.timeoutMs ?? 60_000;
  const timer = setTimeout(() => controller.abort(new Error('对象存储上传超时')), timeoutMs);

  try {
    const res = await fetcher(signed.url, {
      method: 'PUT',
      headers: {
        ...signed.headers,
        'Content-Length': String(params.body.length),
      },
      body: new Uint8Array(params.body),
      signal: controller.signal,
    });

    if (!res.ok) {
      let bodyText = '';
      try {
        bodyText = (await res.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      } catch {
        // ignore body read error
      }
      throw new Error(
        `对象存储上传失败 (HTTP ${res.status})${bodyText ? `: ${bodyText.slice(0, 140)}` : ''}`
      );
    }

    const etag = res.headers.get('etag')?.replace(/"/g, '') || undefined;
    const publicUrl = buildPublicMediaUrl(config, params.objectKey);
    return {
      key: params.objectKey,
      publicUrl,
      etag,
    };
  } catch (err) {
    throw new Error(sanitizeStorageError(err, config.accessKeyId, config.secretAccessKey));
  } finally {
    clearTimeout(timer);
  }
}

export async function testS3Connection(
  config: RuntimeMediaStorageConfig,
  fetcher: FetchLike = globalThis.fetch
): Promise<MediaStorageTestResult> {
  const testedAt = new Date().toISOString();
  const startedAt = Date.now();

  if (!config.endpoint || !isValidHttpOrHttpsUrl(config.endpoint)) {
    return {
      ok: false,
      providerName: config.providerName,
      endpoint: config.endpoint,
      bucket: config.bucket,
      latencyMs: 0,
      error: 'S3 Endpoint 格式无效，必须以 https:// 或 http:// 开头',
      testedAt,
    };
  }
  if (!config.bucket) {
    return {
      ok: false,
      providerName: config.providerName,
      endpoint: config.endpoint,
      bucket: '',
      latencyMs: 0,
      error: '请填写存储桶（Bucket）名称',
      testedAt,
    };
  }
  if (!config.accessKeyId || !config.secretAccessKey) {
    return {
      ok: false,
      providerName: config.providerName,
      endpoint: config.endpoint,
      bucket: config.bucket,
      latencyMs: 0,
      error: '未配置 AccessKey ID / SecretAccessKey，请填写后再测试连通性',
      testedAt,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('云存储连通性测试超时')), 12_000);

  try {
    // ListObjectsV2 (max-keys=1) works universally across OSS, COS, R2, TOS, Kodo, and MinIO
    const signed = signS3Request({
      method: 'GET',
      endpoint: config.endpoint,
      region: config.region,
      bucket: config.bucket,
      objectKey: '',
      query: { 'list-type': '2', 'max-keys': '1' },
      forcePathStyle: config.forcePathStyle,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    });

    const res = await fetcher(signed.url, {
      method: 'GET',
      headers: signed.headers,
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    if (!res.ok) {
      let bodyText = '';
      try {
        bodyText = (await res.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      } catch {
        // ignore
      }
      return {
        ok: false,
        providerName: config.providerName,
        endpoint: config.endpoint,
        bucket: config.bucket,
        latencyMs,
        error: sanitizeStorageError(
          new Error(
            `存储桶鉴权失败 (HTTP ${res.status})${bodyText ? `: ${bodyText.slice(0, 140)}` : ''}`
          ),
          config.accessKeyId,
          config.secretAccessKey
        ),
        testedAt,
      };
    }

    const sampleKey = buildObjectKey(config.keyPrefix, 'demo-guide.mp4');
    return {
      ok: true,
      providerName: config.providerName,
      endpoint: config.endpoint,
      bucket: config.bucket,
      latencyMs,
      samplePublicUrl: buildPublicMediaUrl(config, sampleKey),
      testedAt,
    };
  } catch (err) {
    return {
      ok: false,
      providerName: config.providerName,
      endpoint: config.endpoint,
      bucket: config.bucket,
      latencyMs: Date.now() - startedAt,
      error: sanitizeStorageError(err, config.accessKeyId, config.secretAccessKey),
      testedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}
