import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CampusProcessGuide,
  GuideMediaAsset,
  LlmModelListResponse,
  MediaStorageAdminConfig,
  MediaStorageTestResult,
} from '../shared/types.js';
import { createApp } from '../server/app.js';
import type { FetchLike } from '../server/core/llmClient.js';
import { buildPublicMediaUrl, signS3Request } from '../server/core/mediaStorage.js';
import { classifyModelCategory, resolveModelPricing } from '../server/core/modelCatalog.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const tempDirs: string[] = [];
const activeServers: Array<ReturnType<ReturnType<typeof express>['listen']>> = [];

function createTempDir(prefix = 'suet-v13-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startServer(app: ReturnType<typeof express>): Promise<string> {
  const server = await new Promise<ReturnType<ReturnType<typeof express>['listen']>>(
    (resolve, reject) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
      srv.on('error', reject);
    }
  );
  activeServers.push(server);
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

function makeFakeMp4(extraBytes = 128): Buffer {
  const header = Buffer.from([
    0x00, 0x00, 0x00, 0x18,
    0x66, 0x74, 0x79, 0x70, // ftyp
    0x69, 0x73, 0x6f, 0x6d, // isom
    0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d,
    0x6d, 0x70, 0x34, 0x31,
  ]);
  return Buffer.concat([header, Buffer.alloc(extraBytes, 0xcd)]);
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Dynamic Official Model Discovery & Multi-Tier Auto Pricing', () => {
  it('classifies chat vs non-chat models accurately and prioritizes domestic CNY vs online USD pricing', () => {
    expect(classifyModelCategory('deepseek-reasoner')).toBe('chat');
    expect(classifyModelCategory('gpt-4o-mini')).toBe('chat');
    expect(classifyModelCategory('text-embedding-3-large')).toBe('embedding');
    expect(classifyModelCategory('BAAI/bge-m3')).toBe('embedding');
    expect(classifyModelCategory('whisper-1')).toBe('audio');
    expect(classifyModelCategory('dall-e-3')).toBe('image');
    expect(classifyModelCategory('gemini-2.5-flash-image')).toBe('image');
    expect(classifyModelCategory('gemini-2.5-flash')).toBe('chat');
    expect(classifyModelCategory('omni-moderation-latest')).toBe('moderation');

    const onlineCatalog = {
      sourceUrl: 'https://openrouter.ai/api/v1/models',
      fetchedAt: '2026-12-23T00:00:00.000Z',
      entries: [
        {
          id: 'deepseek/deepseek-r1',
          currency: 'USD' as const,
          inputPricePer1M: 0.55,
          outputPricePer1M: 2.19,
        },
        {
          id: 'openai/gpt-4.1-mini',
          currency: 'USD' as const,
          inputPricePer1M: 0.4,
          outputPricePer1M: 1.6,
        },
      ],
    };

    // Domestic DeepSeek preset keeps CNY pricing from built-in domestic table
    const cnPrice = resolveModelPricing({
      presetId: 'deepseek',
      modelId: 'deepseek-reasoner',
      onlineCatalog,
    });
    expect(cnPrice?.currency).toBe('CNY');
    expect(cnPrice?.inputPricePer1M).toBe(4);
    expect(cnPrice?.source).toBe('builtin_catalog');

    // OpenAI preset resolves online catalog price cleanly
    const usPrice = resolveModelPricing({
      presetId: 'openai',
      modelId: 'gpt-4.1-mini',
      onlineCatalog,
    });
    expect(usPrice?.currency).toBe('USD');
    expect(usPrice?.inputPricePer1M).toBe(0.4);
    expect(usPrice?.source).toBe('online_catalog');

    // Provider API native price always wins Tier 1
    const nativePrice = resolveModelPricing({
      presetId: 'openrouter',
      modelId: 'deepseek/deepseek-r1',
      providerApiPricing: {
        currency: 'USD',
        inputPricePer1M: 0.45,
        outputPricePer1M: 1.99,
      },
      onlineCatalog,
    });
    expect(nativePrice?.source).toBe('provider_api');
    expect(nativePrice?.inputPricePer1M).toBe(0.45);
  });

  it('fetches official /models list, parses native OpenRouter pricing, refreshes online catalog, and redacts API key on errors', async () => {
    const dir = createTempDir();
    const secretKey = 'sk-super-secret-discovery-9876';

    const fetcher = vi.fn<FetchLike>(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (url === 'https://openrouter.ai/api/v1/models') {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'deepseek/deepseek-r1',
                name: 'DeepSeek R1',
                context_length: 131072,
                pricing: { prompt: '0.00000055', completion: '0.00000219' },
              },
              {
                id: 'openai/text-embedding-3-small',
                name: 'Embedding 3 Small',
                pricing: { prompt: '0.00000002', completion: '0' },
              },
              {
                id: 'anthropic/claude-sonnet-4',
                name: 'Claude Sonnet 4',
                context_length: 200000,
                pricing: { prompt: '0.000003', completion: '0.000015' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === 'https://generativelanguage.googleapis.com/v1beta/openai/models') {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'models/gemini-2.5-flash', owned_by: 'google' },
              { id: 'models/text-embedding-004', owned_by: 'google' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === 'https://fail.mock.local/v1/models') {
        return new Response(
          JSON.stringify({ error: { message: `Invalid key ${secretKey}` } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response('Not found', { status: 404 });
    });

    const { app } = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir: path.join(dir, 'runtime'),
      vaultDir: path.join(dir, 'vault'),
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: { ...process.env, LLM_API_KEY: '' },
      fetcher,
    });
    const baseUrl = await startServer(app);

    // 1. OpenRouter /models fetches live models with native pricing parsed to per-1M USD
    const orRes = await fetch(`${baseUrl}/api/llm/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        presetId: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
      }),
    });
    expect(orRes.status).toBe(200);
    const orBody = (await orRes.json()) as LlmModelListResponse;
    expect(orBody.ok).toBe(true);
    expect(orBody.models).toHaveLength(3);
    const r1 = orBody.models.find((m) => m.id === 'deepseek/deepseek-r1');
    expect(r1?.category).toBe('chat');
    expect(r1?.supportsReasoning).toBe(true);
    expect(r1?.pricing?.source).toBe('provider_api');
    expect(r1?.pricing?.inputPricePer1M).toBe(0.55);
    expect(r1?.pricing?.outputPricePer1M).toBe(2.19);
    const emb = orBody.models.find((m) => m.id === 'openai/text-embedding-3-small');
    expect(emb?.category).toBe('embedding');

    // 2. Gemini strips leading "models/" prefix
    const gemRes = await fetch(`${baseUrl}/api/llm/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        presetId: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: secretKey,
      }),
    });
    const gemBody = (await gemRes.json()) as LlmModelListResponse;
    expect(gemBody.ok).toBe(true);
    expect(gemBody.models.some((m) => m.id === 'gemini-2.5-flash')).toBe(true);
    expect(gemBody.models.some((m) => m.id.startsWith('models/'))).toBe(false);

    // 3. Error response redacts API key completely
    const failRes = await fetch(`${baseUrl}/api/llm/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        presetId: 'custom',
        baseUrl: 'https://fail.mock.local/v1',
        apiKey: secretKey,
      }),
    });
    const failBody = (await failRes.json()) as LlmModelListResponse;
    expect(failBody.ok).toBe(false);
    expect(failBody.error).not.toContain(secretKey);

    // 4. Online pricing catalog refresh persists to runtime cache & powers lookup
    const refreshRes = await fetch(`${baseUrl}/api/llm/pricing/refresh`, { method: 'POST' });
    expect(refreshRes.status).toBe(200);
    expect(fs.existsSync(path.join(dir, 'runtime', 'model-pricing-cache.json'))).toBe(true);

    const lookupRes = await fetch(`${baseUrl}/api/llm/pricing/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetId: 'openrouter', model: 'anthropic/claude-sonnet-4' }),
    });
    expect(lookupRes.status).toBe(200);
    const lookupBody = (await lookupRes.json()) as {
      matched: boolean;
      pricing: { inputPricePer1M: number; outputPricePer1M: number; source: string };
    };
    expect(lookupBody.matched).toBe(true);
    expect(lookupBody.pricing.source).toBe('online_catalog');
    expect(lookupBody.pricing.inputPricePer1M).toBe(3);
    expect(lookupBody.pricing.outputPricePer1M).toBe(15);
  });
});

describe('S3/CDN Auto-Publish, Vault Credentials, Local Archival & Bilibili Safe Embeds', () => {
  it('signs AWS SigV4 requests cleanly for virtual-hosted and path-style buckets without double-prefixing bucket host', () => {
    const virtual = signS3Request({
      method: 'PUT',
      endpoint: 'https://oss-cn-shanghai.aliyuncs.com',
      region: 'cn-shanghai',
      bucket: 'suet-media',
      objectKey: 'campus-guides/demo.mp4',
      forcePathStyle: false,
      accessKeyId: 'AKIAEXAMPLE1234',
      secretAccessKey: 'SecretKeyExample567890',
      body: Buffer.from('hello'),
      contentType: 'video/mp4',
      now: new Date('2026-12-23T04:00:00.000Z'),
    });
    expect(virtual.url).toBe('https://suet-media.oss-cn-shanghai.aliyuncs.com/campus-guides/demo.mp4');
    expect(virtual.headers.Authorization).toContain('AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE1234/20261223/cn-shanghai/s3/aws4_request');

    // Already bucket-prefixed endpoint should NOT double-prepend bucket
    const alreadyPrefixed = signS3Request({
      method: 'PUT',
      endpoint: 'https://suet-media.oss-cn-shanghai.aliyuncs.com',
      region: 'cn-shanghai',
      bucket: 'suet-media',
      objectKey: 'campus-guides/demo.mp4',
      forcePathStyle: false,
      accessKeyId: 'AKIAEXAMPLE1234',
      secretAccessKey: 'SecretKeyExample567890',
      body: Buffer.from('hello'),
      contentType: 'video/mp4',
    });
    expect(alreadyPrefixed.url).toBe('https://suet-media.oss-cn-shanghai.aliyuncs.com/campus-guides/demo.mp4');

    // Path-style (R2 / MinIO)
    const pathStyle = signS3Request({
      method: 'PUT',
      endpoint: 'https://acct.r2.cloudflarestorage.com',
      region: 'auto',
      bucket: 'suet-media',
      objectKey: 'campus-guides/demo.mp4',
      forcePathStyle: true,
      accessKeyId: 'AKIAEXAMPLE1234',
      secretAccessKey: 'SecretKeyExample567890',
      body: Buffer.from('hello'),
    });
    expect(pathStyle.url).toBe('https://acct.r2.cloudflarestorage.com/suet-media/campus-guides/demo.mp4');

    expect(
      buildPublicMediaUrl(
        {
          endpoint: 'https://oss-cn-shanghai.aliyuncs.com',
          bucket: 'suet-media',
          publicBaseUrl: 'https://cdn.suet.edu.cn/',
          forcePathStyle: false,
        },
        'campus-guides/demo.mp4'
      )
    ).toBe('https://cdn.suet.edu.cn/campus-guides/demo.mp4');
  });

  it('encrypts S3 credentials in Layer 2 vault, auto-publishes uploads to CDN with local archive, supports batch migration & local stream blocking', async () => {
    const dir = createTempDir();
    const uploadedKeys: string[] = [];
    const ak = 'LTAI5tTestAccessKey1234';
    const sk = 'SuperSecretOssKey9876543210';

    const fetcher = vi.fn<FetchLike>(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'GET' && url.includes('list-type=2')) {
        return new Response('<ListBucketResult></ListBucketResult>', { status: 200 });
      }
      if (method === 'PUT' && url.includes('suet-bucket.oss-cn-shanghai.aliyuncs.com')) {
        const parsed = new URL(url);
        uploadedKeys.push(parsed.pathname.replace(/^\/+/, ''));
        return new Response('', { status: 200, headers: { etag: '"etag-mock-1"' } });
      }
      return new Response('Unexpected mock request', { status: 404 });
    });

    const { app, store } = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir: path.join(dir, 'runtime'),
      vaultDir: path.join(dir, 'vault'),
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: { ...process.env, LLM_API_KEY: '' },
      fetcher,
    });
    const baseUrl = await startServer(app);

    // 1. Save S3/CDN config in Layer 2 vault (encrypted, 0600, zero plaintext)
    const saveRes = await fetch(`${baseUrl}/api/media/storage/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: true,
        presetId: 'aliyun_oss',
        providerName: '阿里云 OSS',
        endpoint: 'https://oss-cn-shanghai.aliyuncs.com',
        region: 'cn-shanghai',
        bucket: 'suet-bucket',
        publicBaseUrl: 'https://cdn.suet.edu.cn',
        keyPrefix: 'campus-guides',
        forcePathStyle: false,
        accessKeyId: ak,
        secretAccessKey: sk,
        blockLocalVideoStreaming: true,
      }),
    });
    expect(saveRes.status).toBe(200);
    const saveBody = (await saveRes.json()) as { config: MediaStorageAdminConfig };
    expect(saveBody.config.hasCredentials).toBe(true);
    expect(saveBody.config.credentialsSource).toBe('vault');
    expect(saveBody.config.accessKeyIdMasked).not.toContain(ak);
    expect(saveBody.config.secretAccessKeyMasked).not.toContain(sk);

    const vaultFile = path.join(dir, 'vault', 'media-storage-config.json');
    expect(fs.existsSync(vaultFile)).toBe(true);
    const rawVaultText = fs.readFileSync(vaultFile, 'utf8');
    expect(rawVaultText).not.toContain(ak);
    expect(rawVaultText).not.toContain(sk);
    expect(rawVaultText).toContain('media-storage:primary');
    if (process.platform !== 'win32') {
      expect(fs.statSync(vaultFile).mode & 0o777).toBe(0o600);
    }

    // 2. Connectivity test succeeds
    const testRes = await fetch(`${baseUrl}/api/media/storage/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const testBody = (await testRes.json()) as MediaStorageTestResult;
    expect(testBody.ok).toBe(true);
    expect(testBody.samplePublicUrl).toBe('https://cdn.suet.edu.cn/campus-guides/demo-guide.mp4');

    // 3. Upload video -> archived on server + automatically pushed to CDN!
    const mp4Buf = makeFakeMp4(512);
    const upRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent('就业导览.mp4'),
        'X-Media-Title': encodeURIComponent('就业推荐表实操'),
        'X-Guide-Id': 'guide-suet-employment-docs',
      },
      body: mp4Buf,
    });
    expect(upRes.status).toBe(201);
    const upBody = (await upRes.json()) as { media: GuideMediaAsset; guide?: CampusProcessGuide };
    expect(upBody.media.deliveryStatus).toBe('cdn_published');
    expect(upBody.media.source).toBe('external');
    expect(upBody.media.url).toMatch(/^https:\/\/cdn\.suet\.edu\.cn\/campus-guides\/upload-.*\.mp4$/);
    expect(upBody.media.archiveFilename).toBeTruthy();
    expect(upBody.media.archiveSha256).toHaveLength(64);
    expect(fs.existsSync(path.join(dir, 'runtime', 'media', upBody.media.archiveFilename!))).toBe(true);
    expect(uploadedKeys.some((k) => k.endsWith(upBody.media.archiveFilename!))).toBe(true);

    // 4. Bandwidth protection: blockLocalVideoStreaming blocks /api/media/*.mp4 (403) while keeping .png poster (200) and /api/media/archive/* download (200)
    const blockedMp4 = await fetch(`${baseUrl}/api/media/suet-senior-transcript-ranking.mp4`);
    expect(blockedMp4.status).toBe(403);

    const allowedPoster = await fetch(`${baseUrl}/api/media/suet-senior-transcript-ranking.png`);
    expect(allowedPoster.status).toBe(200);

    const archiveDl = await fetch(`${baseUrl}/api/media/archive/${upBody.media.archiveFilename}`);
    expect(archiveDl.status).toBe(200);
    expect(archiveDl.headers.get('content-disposition')).toContain('attachment');
    expect(Buffer.from(await archiveDl.arrayBuffer()).equals(mp4Buf)).toBe(true);

    // 5. Batch migrate existing 2 seed videos + posters to CDN
    const batchRes = await fetch(`${baseUrl}/api/media/guides/publish-all-cdn`, { method: 'POST' });
    expect(batchRes.status).toBe(200);
    const batchBody = (await batchRes.json()) as {
      publishedCount: number;
      failed: unknown[];
      guides: CampusProcessGuide[];
    };
    expect(batchBody.publishedCount).toBe(2);
    expect(batchBody.failed).toEqual([]);
    const migratedSeed = batchBody.guides.find((g) => g.id === 'guide-suet-transcript-ranking');
    expect(migratedSeed?.video?.deliveryStatus).toBe('cdn_published');
    expect(migratedSeed?.video?.url).toBe('https://cdn.suet.edu.cn/campus-guides/suet-senior-transcript-ranking.mp4');
    expect(migratedSeed?.video?.posterUrl).toBe('https://cdn.suet.edu.cn/campus-guides/suet-senior-transcript-ranking.png');

    // Vault media storage config survives resetRuntime()
    store.resetRuntime();
    expect(store.getMediaStorageRuntimeConfig().isConfigured).toBe(true);
  });

  it('binds Bilibili URL/BV/b23.tv short links and HTTPS direct video URLs while rejecting insecure links and setting strict CSP', async () => {
    const dir = createTempDir();
    const fetcher = vi.fn<FetchLike>(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://b23.tv/MockShort1') {
        return new Response('', {
          status: 302,
          headers: { location: 'https://www.bilibili.com/video/BV1Ab411c7mD?p=2&vd_source=test' },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const { app } = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir: path.join(dir, 'runtime'),
      vaultDir: path.join(dir, 'vault'),
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: { ...process.env, LLM_API_KEY: '' },
      fetcher,
    });
    const baseUrl = await startServer(app);

    // 1. Verify CSP allows external HTTPS video/img and strictly whitelists player.bilibili.com for frame-src
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const csp = healthRes.headers.get('content-security-policy') || '';
    expect(csp).toContain("media-src 'self' https: blob: data:");
    expect(csp).toContain("frame-src 'self' https://player.bilibili.com");

    // 2. Bind Bilibili b23.tv short link
    const biliRes = await fetch(`${baseUrl}/api/media/guides/guide-suet-employment-docs/external`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://b23.tv/MockShort1',
        title: 'B 站大四就业导览',
      }),
    });
    expect(biliRes.status).toBe(200);
    const biliBody = (await biliRes.json()) as { media: GuideMediaAsset };
    expect(biliBody.media.playbackKind).toBe('bilibili');
    expect(biliBody.media.bvid).toBe('BV1Ab411c7mD');
    expect(biliBody.media.page).toBe(2);
    expect(biliBody.media.embedUrl).toBe(
      'https://player.bilibili.com/player.html?bvid=BV1Ab411c7mD&page=2&high_quality=1&danmaku=0'
    );
    expect(biliBody.media.externalPageUrl).toBe('https://www.bilibili.com/video/BV1Ab411c7mD?p=2');

    // 3. Bind bare BV ID
    const bvRes = await fetch(`${baseUrl}/api/media/guides/guide-suet-employment-docs/external`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'BV1xx411c7mD' }),
    });
    expect(bvRes.status).toBe(200);
    const bvBody = (await bvRes.json()) as { media: GuideMediaAsset };
    expect(bvBody.media.bvid).toBe('BV1xx411c7mD');

    // 4. Bind direct HTTPS CDN MP4
    const directRes = await fetch(`${baseUrl}/api/media/guides/guide-suet-employment-docs/external`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://cdn.suet.edu.cn/videos/employment.mp4',
        posterUrl: 'https://cdn.suet.edu.cn/videos/employment.png',
      }),
    });
    expect(directRes.status).toBe(200);
    const directBody = (await directRes.json()) as { media: GuideMediaAsset };
    expect(directBody.media.playbackKind).toBe('direct');
    expect(directBody.media.url).toBe('https://cdn.suet.edu.cn/videos/employment.mp4');
    expect(directBody.media.posterUrl).toBe('https://cdn.suet.edu.cn/videos/employment.png');

    // 5. Reject insecure HTTP video URL & javascript: URI
    for (const badUrl of ['http://insecure.example.com/a.mp4', 'javascript:alert(1)', 'not-a-url']) {
      const badRes = await fetch(`${baseUrl}/api/media/guides/guide-suet-employment-docs/external`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: badUrl }),
      });
      expect(badRes.status, badUrl).toBe(400);
    }
  });
});

describe('Optional Public Admin Auth Gate & Docker Deployment Files', () => {
  it('protects admin routes with signed HttpOnly cookie when ADMIN_PASSWORD is set while keeping student routes open', async () => {
    const dir = createTempDir();
    const { app } = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir: path.join(dir, 'runtime'),
      vaultDir: path.join(dir, 'vault'),
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: {
        ...process.env,
        LLM_API_KEY: '',
        ADMIN_PASSWORD: 'Suet-Admin-Strong-Pass-2026!',
      },
    });
    const baseUrl = await startServer(app);

    // 1. Student endpoints stay 100% accessible without auth
    expect((await fetch(`${baseUrl}/api/health`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/bootstrap`)).status).toBe(200);
    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想请假', cohort: '2026级新生' }),
    });
    expect(chatRes.status).toBe(200);

    // 2. Auth status reports enabled=true, authenticated=false
    const statusBefore = (await (await fetch(`${baseUrl}/api/admin/auth/status`)).json()) as {
      enabled: boolean;
      authenticated: boolean;
    };
    expect(statusBefore).toEqual({ enabled: true, authenticated: false });

    // 3. Admin endpoints reject unauthenticated requests with 401
    for (const url of ['/api/llm/config', '/api/media/storage/config', '/api/audit-logs', '/api/forms/submissions']) {
      const unauth = await fetch(`${baseUrl}${url}`);
      expect(unauth.status, url).toBe(401);
    }

    // 4. Wrong password fails with 401
    const badLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong-password' }),
    });
    expect(badLogin.status).toBe(401);

    // 5. Correct password over plain HTTP sets HttpOnly cookie WITHOUT Secure (works on public IP),
    //    and over X-Forwarded-Proto: https sets Secure flag!
    const okLoginHttp = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'Suet-Admin-Strong-Pass-2026!' }),
    });
    expect(okLoginHttp.status).toBe(200);
    const httpCookie = okLoginHttp.headers.get('set-cookie') || '';
    expect(httpCookie).toContain('campus_admin_session=');
    expect(httpCookie).toContain('HttpOnly');
    expect(httpCookie).not.toContain('Secure');

    const okLoginHttps = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({ password: 'Suet-Admin-Strong-Pass-2026!' }),
    });
    expect(okLoginHttps.headers.get('set-cookie') || '').toContain('Secure');

    const cookiePair = httpCookie.split(';')[0];

    // 6. Authenticated admin requests succeed
    const authedConfig = await fetch(`${baseUrl}/api/llm/config`, {
      headers: { Cookie: cookiePair },
    });
    expect(authedConfig.status).toBe(200);

    // 7. Logout clears cookie
    const logoutRes = await fetch(`${baseUrl}/api/admin/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookiePair },
    });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('set-cookie') || '').toContain('Max-Age=0');
  });

  it('includes Docker Compose one-click deployment files with baked-in demo videos and keeps release packager excluding Dockerfile', () => {
    const dockerfile = fs.readFileSync(path.join(REPO_ROOT, 'Dockerfile'), 'utf8');
    const compose = fs.readFileSync(path.join(REPO_ROOT, 'docker-compose.yml'), 'utf8');
    const entrypoint = fs.readFileSync(path.join(REPO_ROOT, 'docker/docker-entrypoint.sh'), 'utf8');
    const packager = fs.readFileSync(path.join(REPO_ROOT, 'tools/package-release.mjs'), 'utf8');

    expect(dockerfile).toContain('COPY data/media ./data/media');
    expect(dockerfile).toContain('HEALTHCHECK');
    expect(compose).toContain('campus_runtime:/app/data/runtime');
    expect(compose).toContain('campus_vault:/app/data/vault');
    expect(compose).toContain('caddy');
    expect(entrypoint).toContain('PRIVACY_ENCRYPTION_SECRET');
    expect(entrypoint).toContain('ADMIN_PASSWORD');
    expect(packager).toContain('Dockerfile');
  });
});
