import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type {
  CampusMapNode,
  CampusProcessGuide,
  ChatUsageSummary,
  CollegeConfig,
  GuideMediaAsset,
  GuideStep,
  LlmUsageRecord,
  MaterialCheckItem,
  PolicyDocument,
  VideoStoryboardScene,
} from '../../../shared/types.js';
import { calculateEstimatedCost, type FetchLike, type LLMClient } from '../../core/llmClient.js';
import { AppError } from '../../core/security.js';

export const MAX_MEDIA_UPLOAD_BYTES = 60 * 1024 * 1024; // 60 MB
const SAFE_MEDIA_FILENAME_REGEX = /^[a-zA-Z0-9._-]+$/;
const VIDEO_FILE_EXTS = new Set(['.mp4', '.webm', '.mov']);

export function isVideoFilename(filename: string): boolean {
  const ext = path.extname((filename || '').trim()).toLowerCase();
  return VIDEO_FILE_EXTS.has(ext);
}

const SERVABLE_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export interface UploadMediaMeta {
  filename?: string;
  title?: string;
  mimeType?: string;
}

export interface ResolvedMediaFile {
  filePath: string;
  mimeType: string;
  sizeBytes: number;
}

export interface GenerateGuideInput {
  docId?: string;
  topic?: string;
  rawText?: string;
  targetCohorts?: string[];
  sourceDoc?: PolicyDocument;
  college: CollegeConfig;
}

export interface GenerateGuideDeps {
  llmClient: LLMClient;
  onUsageRecorded?: (record: LlmUsageRecord) => void;
}

export interface GenerateGuideResult {
  guideDraft: Omit<CampusProcessGuide, 'id' | 'updatedAt'>;
  usage?: ChatUsageSummary;
  mode: 'live_llm' | 'offline_demo';
}

const STOP_WORDS = new Set([
  '请问', '一下', '怎么', '如何', '什么', '需要', '可以', '哪里', '在哪',
  '办理', '流程', '指南', '导览', '我们', '学校', '学院', '大四',
]);

function extractNgrams(text: string): Set<string> {
  const cleaned = text.replace(/[^\u4e00-\u9fa5a-z0-9]/gi, ' ').toLowerCase();
  const tokens = new Set<string>();
  for (const m of cleaned.matchAll(/[a-z0-9]{2,}/g)) {
    tokens.add(m[0]);
  }
  for (const seg of cleaned.matchAll(/[\u4e00-\u9fa5]{2,}/g)) {
    const s = seg[0];
    if (s.length <= 4 && !STOP_WORDS.has(s)) {
      tokens.add(s);
    }
    for (let i = 0; i < s.length - 1; i++) {
      const bi = s.slice(i, i + 2);
      if (!STOP_WORDS.has(bi)) tokens.add(bi);
      if (i < s.length - 2) {
        const tri = s.slice(i, i + 3);
        if (!STOP_WORDS.has(tri)) tokens.add(tri);
      }
    }
  }
  return tokens;
}

function matchesGuideCohort(targetCohorts: string[], cohort: string): boolean {
  if (!cohort) return true;
  if (targetCohorts.includes('全年级')) return true;
  return targetCohorts.includes(cohort);
}

/**
 * 根据学生提问、年级与命中制度 docId 精准匹配 1-2 套结构化办事导览卡（含地图节点、步骤、材料清单与视频）
 */
export function matchGuidesForQuery(
  guides: CampusProcessGuide[],
  query: string,
  cohort: string,
  matchedDocIds?: string[]
): CampusProcessGuide[] {
  const activeGuides = guides.filter(
    (g) => g.status === 'active' && matchesGuideCohort(g.targetCohorts, cohort)
  );
  if (activeGuides.length === 0) return [];

  const queryLower = (query || '').toLowerCase().trim();
  const queryCompact = queryLower.replace(/\s+/g, '');
  const queryTokens = extractNgrams(queryLower);
  const docIdSet = new Set((matchedDocIds ?? []).filter(Boolean));

  const scored: Array<{ guide: CampusProcessGuide; score: number }> = [];

  for (const guide of activeGuides) {
    let keywordScore = 0;
    let kwHits = 0;
    for (const kw of guide.triggerKeywords) {
      const k = kw.toLowerCase().trim();
      const kCompact = k.replace(/\s+/g, '');
      if (kCompact.length >= 2 && (queryLower.includes(k) || queryCompact.includes(kCompact))) {
        kwHits += 1;
        keywordScore += kCompact.length >= 3 ? 4.2 : 2.6;
      }
    }

    const corpus = [
      guide.title,
      guide.subtitle,
      guide.category,
      guide.contactInfo ?? '',
      guide.serviceHours ?? '',
      ...guide.steps.map((s) => `${s.title} ${s.location ?? ''}`),
      ...guide.materials.map((m) => m.name),
    ]
      .join(' ')
      .toLowerCase();

    let tokenHits = 0;
    let tokenScore = 0;
    for (const tok of queryTokens) {
      if (corpus.includes(tok)) {
        tokenHits += 1;
        tokenScore += tok.length >= 3 ? 1.5 : 0.8;
      }
    }

    const docMatched = Boolean(guide.docId && docIdSet.has(guide.docId));
    if (kwHits === 0 && tokenHits < 2) {
      continue;
    }

    let totalScore = keywordScore + tokenScore;
    if (docMatched) {
      totalScore += 1.6;
    }
    if (guide.video) {
      totalScore += 0.25;
    }

    if (totalScore >= 2.8) {
      scored.push({ guide, score: totalScore });
    }
  }

  if (scored.length === 0) return [];

  scored.sort((a, b) => b.score - a.score);
  const top1 = scored[0];
  const top2 = scored[1];

  if (top2 && top2.score >= Math.max(3.5, top1.score * 0.45)) {
    return [top1.guide, top2.guide];
  }
  return [top1.guide];
}

interface DetectedMediaType {
  ext: '.mp4' | '.webm' | '.mov' | '.gif';
  mimeType: string;
  type: 'video' | 'image';
}

function detectMediaMagic(buffer: Buffer): DetectedMediaType | null {
  if (buffer.length < 12) return null;

  // GIF: GIF87a / GIF89a
  const header6 = buffer.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return { ext: '.gif', mimeType: 'image/gif', type: 'image' };
  }

  // WebM / MKV EBML header: 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { ext: '.webm', mimeType: 'video/webm', type: 'video' };
  }

  // ISO BMFF (MP4 / QuickTime MOV): box type at offset 4..8
  const boxType = buffer.subarray(4, 8).toString('ascii');
  if (boxType === 'ftyp') {
    const majorBrand = buffer.subarray(8, 12).toString('ascii');
    if (majorBrand === 'qt  ') {
      return { ext: '.mov', mimeType: 'video/quicktime', type: 'video' };
    }
    return { ext: '.mp4', mimeType: 'video/mp4', type: 'video' };
  }

  if (boxType === 'moov' || boxType === 'mdat' || boxType === 'wide' || boxType === 'free') {
    return { ext: '.mov', mimeType: 'video/quicktime', type: 'video' };
  }

  return null;
}

/**
 * 校验并原子保存辅导员上传的本地视频/动图（严格体积上限、魔数校验、安全文件名）
 */
export function saveUploadedMedia(
  buffer: Buffer,
  meta: UploadMediaMeta,
  runtimeMediaDir: string
): GuideMediaAsset {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('上传的媒体文件不能为空', 400);
  }
  if (buffer.length > MAX_MEDIA_UPLOAD_BYTES) {
    throw new AppError('媒体文件大小超出 60MB 上限，请压缩后再上传', 413);
  }

  const detected = detectMediaMagic(buffer);
  if (!detected) {
    throw new AppError(
      '文件头校验未通过：仅支持标准 MP4、WebM、MOV 视频或 GIF 动图文件',
      400
    );
  }

  if (!fs.existsSync(runtimeMediaDir)) {
    fs.mkdirSync(runtimeMediaDir, { recursive: true });
  }

  const safeFilename = `upload-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${detected.ext}`;
  const targetPath = path.join(runtimeMediaDir, safeFilename);
  const tmpPath = path.join(
    runtimeMediaDir,
    `.${safeFilename}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  );

  try {
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  const fallbackName = (meta.filename || '')
    .replace(/[/\\]/g, '')
    .replace(/\.[^.]+$/, '')
    .trim();
  const title = (meta.title || '').trim() || fallbackName || '辅导员上传导览视频';

  return {
    id: `media-${crypto.randomUUID().slice(0, 8)}`,
    type: detected.type,
    title: title.slice(0, 120),
    filename: safeFilename,
    url: `/api/media/${safeFilename}`,
    mimeType: detected.mimeType,
    sizeBytes: buffer.length,
    source: 'uploaded',
    playbackKind: 'direct',
    archiveFilename: safeFilename,
    archiveSha256: sha256,
    archiveSizeBytes: buffer.length,
    deliveryStatus: 'archived_pending',
    caption: '已落盘服务器留档（待推送至云存储 CDN）',
    uploadedAt: new Date().toISOString(),
  };
}

export interface ExternalVideoBindInput {
  url: string;
  title?: string;
  posterUrl?: string;
  durationSec?: number;
  caption?: string;
}

const BILIBILI_BVID_REGEX = /\b(BV[0-9A-Za-z]{10})\b/;

function extractBilibiliInfoFromString(raw: string): { bvid: string; page: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Bare BV ID (e.g. BV1xx411c7mD)
  if (/^BV[0-9A-Za-z]{10}$/.test(trimmed)) {
    return { bvid: trimmed, page: 1 };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const isBilibiliHost =
    host === 'bilibili.com' ||
    host.endsWith('.bilibili.com');
  if (!isBilibiliHost) return null;

  const bvidFromQuery = parsed.searchParams.get('bvid')?.trim() || '';
  const bvidMatch =
    (BILIBILI_BVID_REGEX.test(bvidFromQuery) ? bvidFromQuery.match(BILIBILI_BVID_REGEX) : null) ??
    parsed.pathname.match(BILIBILI_BVID_REGEX);

  if (!bvidMatch?.[1]) return null;

  const rawPage = parsed.searchParams.get('p') ?? parsed.searchParams.get('page');
  const parsedPage = rawPage ? Number.parseInt(rawPage, 10) : 1;
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 && parsedPage <= 999 ? parsedPage : 1;

  return { bvid: bvidMatch[1], page };
}

async function resolveB23ShortLink(
  rawUrl: string,
  fetcher: FetchLike = globalThis.fetch
): Promise<string> {
  const parsed = new URL(rawUrl);
  if (parsed.hostname.toLowerCase() !== 'b23.tv') {
    return rawUrl;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('b23.tv 短链解析超时')), 6_000);
  try {
    const res = await fetcher(rawUrl, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
    });
    const location = res.headers.get('location')?.trim();
    if (location) {
      return location;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 解析并安全校验外部视频源：
 * - B 站视频链接 / BV 号 / b23.tv 短链 → 转为白名单官方嵌入地址 https://player.bilibili.com/player.html
 * - 外部 HTTPS 视频直链（MP4 / WebM / MOV，如自建 CDN / OSS / COS） → 保留原生横屏剧场播放
 * - 拒绝非 HTTPS 链接与任意非白名单网页 iframe 注入
 */
export async function buildExternalMediaAsset(
  input: ExternalVideoBindInput,
  options?: { fallbackTitle?: string; fetcher?: FetchLike }
): Promise<GuideMediaAsset> {
  const rawInput = (input.url || '').trim();
  if (!rawInput) {
    throw new AppError('请输入外部 HTTPS 视频链接或 B 站视频链接 / BV 号', 400);
  }

  let candidate = rawInput;
  if (/^https?:\/\/b23\.tv\//i.test(candidate)) {
    candidate = await resolveB23ShortLink(candidate, options?.fetcher);
  }

  let safePosterUrl: string | undefined;
  if (input.posterUrl?.trim()) {
    const rawPoster = input.posterUrl.trim();
    if (rawPoster.startsWith('/api/media/')) {
      safePosterUrl = rawPoster;
    } else {
      try {
        const parsedPoster = new URL(rawPoster);
        if (parsedPoster.protocol !== 'https:') {
          throw new AppError('封面图链接必须使用 https:// 协议', 400);
        }
        safePosterUrl = parsedPoster.toString();
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError('封面图 URL 格式无效', 400);
      }
    }
  }

  const title = (input.title || '').trim() || options?.fallbackTitle || '外部导览视频';
  const durationSec =
    typeof input.durationSec === 'number' && Number.isFinite(input.durationSec) && input.durationSec > 0
      ? Math.round(input.durationSec)
      : undefined;

  // 1. Check Bilibili link / BV ID
  const bili = extractBilibiliInfoFromString(candidate);
  if (bili) {
    const embedUrl = `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bili.bvid)}&page=${bili.page}&high_quality=1&danmaku=0`;
    const externalPageUrl =
      bili.page > 1
        ? `https://www.bilibili.com/video/${encodeURIComponent(bili.bvid)}?p=${bili.page}`
        : `https://www.bilibili.com/video/${encodeURIComponent(bili.bvid)}`;

    return {
      id: `media-${crypto.randomUUID().slice(0, 8)}`,
      type: 'video',
      title: title.slice(0, 120),
      filename: `${bili.bvid}${bili.page > 1 ? `-p${bili.page}` : ''}.bilibili`,
      url: embedUrl,
      embedUrl,
      externalPageUrl,
      bvid: bili.bvid,
      page: bili.page,
      posterUrl: safePosterUrl,
      mimeType: 'text/html',
      durationSec,
      source: 'external',
      playbackKind: 'bilibili',
      deliveryStatus: 'external_linked',
      caption: (input.caption || '').trim() || `B 站外链内嵌播放（${bili.bvid}）`,
      uploadedAt: new Date().toISOString(),
    };
  }

  // 2. Otherwise must be a direct HTTPS video URL (reject non-HTTPS and unsupported HTML pages)
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidate);
  } catch {
    throw new AppError('视频链接格式无效，请输入有效的 https:// 直链或 B 站链接 / BV 号', 400);
  }

  if (parsedUrl.protocol !== 'https:') {
    throw new AppError('外部视频直链必须使用 https:// 协议（确保微信 H5 与手机浏览器可正常播放）', 400);
  }

  const hostLower = parsedUrl.hostname.toLowerCase();
  if (hostLower === 'b23.tv' || hostLower.endsWith('.bilibili.com') || hostLower === 'bilibili.com') {
    throw new AppError('未能从该 B 站链接中识别出有效 BV 号，请直接粘贴含 BV... 的视频链接或 BV 号', 400);
  }

  const pathLower = parsedUrl.pathname.toLowerCase();
  let mimeType = 'video/mp4';
  if (pathLower.endsWith('.webm')) mimeType = 'video/webm';
  else if (pathLower.endsWith('.mov')) mimeType = 'video/quicktime';
  else if (pathLower.endsWith('.gif')) mimeType = 'image/gif';

  const baseName = path.posix.basename(parsedUrl.pathname) || 'external-video.mp4';

  return {
    id: `media-${crypto.randomUUID().slice(0, 8)}`,
    type: mimeType === 'image/gif' ? 'image' : 'video',
    title: title.slice(0, 120),
    filename: baseName.slice(0, 120),
    url: parsedUrl.toString(),
    posterUrl: safePosterUrl,
    mimeType,
    durationSec,
    source: 'external',
    playbackKind: 'direct',
    deliveryStatus: 'external_linked',
    caption: (input.caption || '').trim() || '外部 HTTPS 视频源直链播放',
    uploadedAt: new Date().toISOString(),
  };
}

/**
 * 安全解析媒体文件路径（单段文件名正则 + path.resolve + realpath 边界断言，先查 runtime 再查 seed）
 */
export function resolveMediaFilePath(
  filename: string,
  runtimeMediaDir: string,
  seedMediaDir: string
): ResolvedMediaFile | null {
  const trimmed = (filename || '').trim();
  if (
    !trimmed ||
    trimmed.startsWith('.') ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    !SAFE_MEDIA_FILENAME_REGEX.test(trimmed)
  ) {
    return null;
  }

  const ext = path.extname(trimmed).toLowerCase();
  const mimeType = SERVABLE_MIME_BY_EXT[ext];
  if (!mimeType) {
    return null;
  }

  for (const baseDir of [runtimeMediaDir, seedMediaDir]) {
    if (!fs.existsSync(baseDir)) continue;
    const resolvedBase = path.resolve(baseDir);
    const candidate = path.resolve(resolvedBase, trimmed);
    if (!candidate.startsWith(`${resolvedBase}${path.sep}`)) {
      continue;
    }
    if (!fs.existsSync(candidate)) continue;

    try {
      const realBase = fs.realpathSync(resolvedBase);
      const realCandidate = fs.realpathSync(candidate);
      if (!realCandidate.startsWith(`${realBase}${path.sep}`)) {
        continue;
      }
      const stat = fs.statSync(realCandidate);
      if (!stat.isFile()) continue;
      return {
        filePath: realCandidate,
        mimeType,
        sizeBytes: stat.size,
      };
    } catch {
      continue;
    }
  }

  return null;
}

// =============================
// AI 结构化导览与视频分镜生成器
// =============================

const aiMapNodeSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  campus: z.string().default('杨浦校区'),
  building: z.string().default('致远楼'),
  room: z.string().optional(),
  floor: z.string().optional(),
  role: z.enum(['start', 'waypoint', 'destination', 'online']).default('waypoint'),
  actionSummary: z.string().default('按流程办理对应事项'),
  hours: z.string().optional(),
  contact: z.string().optional(),
  x: z.coerce.number().min(5).max(95).default(50),
  y: z.coerce.number().min(5).max(95).default(50),
});

const aiGuideStepSchema = z.object({
  stepNo: z.coerce.number().int().positive().optional(),
  title: z.string().min(1),
  description: z.string().min(1),
  location: z.string().optional(),
  channel: z.enum(['online', 'offline', 'hybrid']).optional(),
  durationHint: z.string().optional(),
  note: z.string().optional(),
});

const aiMaterialSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  required: z.boolean().default(true),
  sourceHint: z.string().default('请按学院通知提前准备'),
  note: z.string().optional(),
});

const aiStoryboardSchema = z.object({
  sceneNo: z.coerce.number().int().positive().optional(),
  durationSec: z.coerce.number().int().min(2).max(30).default(4),
  title: z.string().min(1),
  visualPrompt: z.string().min(1),
  overlayText: z.string().min(1),
  narration: z.string().optional(),
});

const aiGeneratedGuideSchema = z.object({
  title: z.string().min(2),
  subtitle: z.string().default('校园办事流程图与材料核对导览'),
  category: z.string().default('校园事务'),
  campus: z.string().default('杨浦校区'),
  targetCohorts: z.array(z.string()).optional(),
  triggerKeywords: z.array(z.string()).default([]),
  officeSummary: z.string().optional(),
  serviceHours: z.string().optional(),
  contactInfo: z.string().optional(),
  importantWarnings: z.array(z.string()).default([]),
  mapNodes: z.array(aiMapNodeSchema).default([]),
  materials: z.array(aiMaterialSchema).default([]),
  steps: z.array(aiGuideStepSchema).default([]),
  storyboard: z.array(aiStoryboardSchema).default([]),
  externalVideoPrompt: z.string().default(''),
});

function extractJsonObjectText(raw: string): string | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return null;
}

function buildOfflineGuideDraft(
  input: GenerateGuideInput
): Omit<CampusProcessGuide, 'id' | 'updatedAt'> {
  const sourceDoc = input.sourceDoc;
  const rawText = (input.rawText || sourceDoc?.rawContent || '').trim();
  const topic = (input.topic || sourceDoc?.title || '校园事务办理导览').trim();
  const cohorts =
    input.targetCohorts && input.targetCohorts.length > 0
      ? input.targetCohorts
      : sourceDoc?.targetCohorts && sourceDoc.targetCohorts.length > 0
        ? sourceDoc.targetCohorts
        : [input.college.defaultCohort || '全年级'];

  const fullText = `${topic}\n${rawText}`;
  const mapNodes: CampusMapNode[] = [];

  if (/一网通办|教务系统|就业信息网|线上|官网/.test(fullText)) {
    mapNodes.push({
      id: 'node-online-portal',
      name: /一网通办/.test(fullText)
        ? '一网通办平台（线上发起）'
        : /就业信息网/.test(fullText)
          ? '上电就业信息网（线上填报）'
          : '校内线上办事平台',
      campus: '线上平台',
      building: `${input.college.universityName}线上服务门户`,
      role: 'online',
      actionSummary: '在线填报申请、上传或核对电子材料',
      x: 18,
      y: 26,
    });
  }
  if (/图书馆|8楼|自助打印/.test(fullText)) {
    mapNodes.push({
      id: 'node-library-8f',
      name: '杨浦图书馆 8 楼',
      campus: '杨浦校区',
      building: '杨浦图书馆',
      room: '8 楼自助打印区',
      floor: '8F',
      role: mapNodes.length === 0 ? 'start' : 'waypoint',
      actionSummary: '携带一卡通自助打印官方纸质材料',
      x: 38,
      y: 66,
    });
  }
  if (/行政楼|行政中心|802|学生事务中心/.test(fullText)) {
    mapNodes.push({
      id: 'node-admin-802',
      name: '行政中心 802（学生事务中心）',
      campus: '杨浦校区',
      building: '长阳校区行政中心',
      room: '802 室',
      floor: '8F',
      role: mapNodes.length === 0 ? 'start' : 'waypoint',
      actionSummary: '窗口提交登记表或领取纸质证明材料',
      x: 46,
      y: 64,
    });
  }
  if (/临港|学术楼/.test(fullText)) {
    mapNodes.push({
      id: 'node-lingang-1f',
      name: '学术楼一楼大厅（临港校区）',
      campus: '临港校区',
      building: '临港校区学术楼',
      room: '一楼大厅“本科生事务”窗口',
      floor: '1F',
      role: 'waypoint',
      actionSummary: '临港校区本科生事务受理窗口',
      x: 52,
      y: 26,
    });
  }
  // Always ensure college office destination node exists
  mapNodes.push({
    id: 'node-college-office',
    name: input.college.counselorContact.office || '致远楼 908（学院学工办）',
    campus: '杨浦校区',
    building: '致远楼',
    room: '908 室',
    floor: '9F',
    role: 'destination',
    actionSummary: '学院辅导员审核签字、盖章与材料领取',
    hours: input.college.counselorContact.workingHours,
    contact: input.college.counselorContact.phone,
    x: 80,
    y: 44,
  });

  // Extract steps from numbered lines or paragraphs
  const steps: GuideStep[] = [];
  const candidateLines = rawText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6);

  if (sourceDoc && sourceDoc.chunks.length > 0 && !input.rawText?.trim()) {
    sourceDoc.chunks.slice(0, 5).forEach((chunk, i) => {
      steps.push({
        stepNo: i + 1,
        title: `${chunk.clauseNumber} ${chunk.heading}`.trim(),
        description: chunk.content.slice(0, 180),
        location: /致远楼|908/.test(chunk.content)
          ? '杨浦校区 · 致远楼 908'
          : /行政楼|802/.test(chunk.content)
            ? '学生事务中心（行政中心 802）'
            : /图书馆/.test(chunk.content)
              ? '杨浦图书馆 8 楼'
              : /一网通办|教务系统|就业信息网/.test(chunk.content)
                ? '线上平台'
                : input.college.counselorContact.office,
        channel: /一网通办|线上|电子版|教务系统|就业信息网/.test(chunk.content)
          ? /致远楼|802|纸质|窗口|打印/.test(chunk.content)
            ? 'hybrid'
            : 'online'
          : 'offline',
      });
    });
  } else {
    candidateLines.slice(0, 5).forEach((line, i) => {
      const cleanLine = line.replace(/^[0-9一二三四五六七八九十①②③④⑤]+[、.．)\s]+/, '').trim();
      const splitIdx = cleanLine.search(/[：:。]/);
      const stepTitle =
        splitIdx > 2 && splitIdx <= 24 ? cleanLine.slice(0, splitIdx) : `步骤 ${i + 1}：${cleanLine.slice(0, 18)}`;
      steps.push({
        stepNo: i + 1,
        title: stepTitle,
        description: cleanLine.slice(0, 200),
        location: /致远楼|908/.test(cleanLine)
          ? '杨浦校区 · 致远楼 908'
          : /802|事务中心/.test(cleanLine)
            ? '行政中心 802 室'
            : /图书馆/.test(cleanLine)
              ? '杨浦图书馆 8 楼'
              : input.college.counselorContact.office,
        channel: /线上|一网通办|电子版|网申/.test(cleanLine) ? 'hybrid' : 'offline',
      });
    });
  }

  if (steps.length === 0) {
    steps.push(
      {
        stepNo: 1,
        title: '线上核对政策要求并准备材料',
        description: `确认「${topic}」所需表格、电子版材料与填报规范。`,
        location: '线上自查',
        channel: 'online',
      },
      {
        stepNo: 2,
        title: '前往学院学工办审核盖章',
        description: `携带齐全材料前往 ${input.college.counselorContact.office} 办理审核与盖章。`,
        location: input.college.counselorContact.office,
        channel: 'offline',
        durationHint: input.college.counselorContact.workingHours,
      }
    );
  }

  const materials: MaterialCheckItem[] = [];
  const materialPatterns: Array<[RegExp, MaterialCheckItem]> = [
    [
      /一卡通|校园卡/,
      {
        id: 'mat-card',
        name: '校园一卡通',
        required: true,
        sourceHint: '本人随身携带用于窗口或终端身份核验',
      },
    ],
    [
      /成绩单/,
      {
        id: 'mat-transcript',
        name: '官方纸质成绩单',
        required: true,
        sourceHint: '杨浦图书馆 8 楼自助打印（无需找辅导员）',
      },
    ],
    [
      /排名/,
      {
        id: 'mat-ranking',
        name: '成绩排名个人证明',
        required: true,
        sourceHint: '按学院参考模板填写打印后至致远楼 908 盖章',
      },
    ],
    [
      /政审/,
      {
        id: 'mat-zhengshen',
        name: '政审表（电子版预审 + 纸质版）',
        required: true,
        sourceHint: '由对方单位提供模板，先发电子版给辅导员审核',
      },
    ],
    [
      /推荐表/,
      {
        id: 'mat-rec',
        name: '就业推荐表',
        required: true,
        sourceHint: '就业信息网线上填报审核后至办公室打印纸质版',
      },
    ],
    [
      /三方/,
      {
        id: 'mat-tripartite',
        name: '就业三方协议',
        required: true,
        sourceHint: '纸质版办公室领取，与电子版二选一不可同时持有',
      },
    ],
    [
      /照片/,
      {
        id: 'mat-photo',
        name: '一寸彩色免冠照片',
        required: true,
        sourceHint: '提前备好纸质照片用于证件粘贴',
      },
    ],
    [
      /邮箱|在读证明/,
      {
        id: 'mat-email',
        name: '一网通办申请及个人邮箱',
        required: true,
        sourceHint: '在读证明通用模板备注栏填个人邮箱收电子版',
      },
    ],
  ];

  for (const [re, item] of materialPatterns) {
    if (re.test(fullText)) {
      materials.push(item);
    }
  }
  if (materials.length === 0) {
    materials.push(
      {
        id: 'mat-default-1',
        name: '校园一卡通 / 学生证',
        required: true,
        sourceHint: '本人随身携带核验学籍身份',
      },
      {
        id: 'mat-default-2',
        name: `${topic}相关申请表或纸质证明`,
        required: true,
        sourceHint: '按学院最新通知模板填写并核对个人信息',
      }
    );
  }

  const warnings: string[] = [];
  const noteMatches = rawText.matchAll(/【注】([^。\n]+。?)/g);
  for (const m of noteMatches) {
    if (m[1]?.trim()) warnings.push(m[1].trim());
  }
  if (warnings.length === 0) {
    warnings.push(
      `请留意集中办理时间：${input.college.counselorContact.workingHours}，提前备齐全部必带材料避免多跑。`
    );
  }

  const keywordCandidates = new Set<string>([topic.slice(0, 14)]);
  for (const kw of [
    '成绩单',
    '成绩排名',
    '政审表',
    '就业推荐表',
    '三方协议',
    '在读证明',
    '学生证',
    '补办',
    '注册章',
    '录取名册',
    '请假',
    '奖学金',
    '转专业',
    '助学金',
    '致远楼908',
    '行政楼802',
    '图书馆8楼',
  ]) {
    if (fullText.includes(kw)) keywordCandidates.add(kw);
  }

  const storyboard: VideoStoryboardScene[] = [
    {
      sceneNo: 1,
      durationSec: 3,
      title: '片头标题与制度来源',
      visualPrompt: `深蓝科技感背景与玻璃态卡片淡入，展示「${input.college.universityName} · ${topic}」主标题与生效依据标签。`,
      overlayText: `${input.college.universityName}｜${topic}`,
      narration: `同学你好，一分钟带你看懂${topic}的办理地点、流程步骤与必带材料。`,
    },
    {
      sceneNo: 2,
      durationSec: 6,
      title: '校区路线与楼层定位动效',
      visualPrompt: `科技感校园平面图高亮连线 ${mapNodes.map((n) => n.name).join(' → ')}，配合流光路径与脉冲定位圈。`,
      overlayText: `办理动线：${mapNodes.map((n) => n.name).join(' → ')}`,
      narration: `先确认办理地点与楼层位置，按路线依次完成线上填报与线下盖章。`,
    },
    {
      sceneNo: 3,
      durationSec: 6,
      title: '关键办理步骤可视化流程',
      visualPrompt: `横向节点流程图依次点亮，清晰呈现 ${steps.length} 个核心办理环节及审核时长提示。`,
      overlayText: steps
        .slice(0, 4)
        .map((s) => `${s.stepNo}. ${s.title}`)
        .join(' → '),
      narration: steps
        .slice(0, 3)
        .map((s) => s.title)
        .join('，接着'),
    },
    {
      sceneNo: 4,
      durationSec: 4,
      title: '必带材料打勾清单与注意事项',
      visualPrompt: '清透材料核对清单卡片逐项弹出翡翠绿打勾动效，底部高亮琥珀色提醒条。',
      overlayText: `${materials.slice(0, 3).map((m) => `☑ ${m.name}`).join('  ')}  ⚠ ${warnings[0]}`,
      narration: `出门前对照清单检查必备材料，${warnings[0]}`,
    },
  ];

  const externalVideoPrompt = [
    `Modern sleek tech-blue 16:9 (1280x720) campus motion graphics explainer video for ${input.college.universityName} (${input.college.collegeName}): "${topic}".`,
    `Scene 1 (0-3s): Glassmorphism title card with glowing cyan accent ring on deep navy grid background.`,
    `Scene 2 (3-9s): Animated minimalist campus map tracing glowing route across ${mapNodes.map((n) => n.name).join(' -> ')} with pulsing location beacons and floor badges.`,
    `Scene 3 (9-15s): Clean step-by-step animated timeline highlighting ${steps.slice(0, 4).map((s) => s.title).join(', ')}.`,
    `Scene 4 (15-19s): Animated emerald checklist for ${materials.slice(0, 3).map((m) => m.name).join(', ')} with an amber warning banner at the bottom. Crisp typography, smooth ease-out transitions, Apple-style minimal aesthetic.`,
  ].join(' ');

  return {
    title: topic.endsWith('导览') ? topic : `${topic}办理导览`,
    subtitle: `${mapNodes.map((n) => n.name).slice(0, 2).join(' → ')} · 共 ${steps.length} 步流程与 ${materials.length} 项材料`,
    category: sourceDoc?.department || '校园办事导览',
    docId: sourceDoc?.id,
    docTitle: sourceDoc?.title,
    docCode: sourceDoc?.docCode,
    targetCohorts: cohorts,
    status: 'active',
    triggerKeywords: Array.from(keywordCandidates),
    campus: mapNodes.some((n) => n.campus.includes('临港')) ? '杨浦校区 / 临港校区' : '杨浦校区',
    serviceHours: input.college.counselorContact.workingHours,
    contactInfo: `${input.college.counselorContact.office} · ${input.college.counselorContact.phone}`,
    importantWarnings: warnings,
    mapNodes,
    materials,
    steps,
    storyboard,
    externalVideoPrompt,
    aiGenerated: true,
  };
}

/**
 * AI 结构化导览与视频分镜 Prompt 生成器（优先调用 Live LLM + Zod 校验，异常或离线自动走结构化提取兜底）
 */
export async function generateGuideWithAI(
  input: GenerateGuideInput,
  deps: GenerateGuideDeps
): Promise<GenerateGuideResult> {
  const cfg = deps.llmClient.getConfig();
  const fallbackDraft = buildOfflineGuideDraft(input);

  if (!cfg.isLive) {
    return {
      guideDraft: fallbackDraft,
      mode: 'offline_demo',
    };
  }

  const sourceText = (input.rawText || input.sourceDoc?.rawContent || '').trim().slice(0, 6000);
  const topic = (input.topic || input.sourceDoc?.title || '校园办事导览').trim();
  const cohorts =
    input.targetCohorts && input.targetCohorts.length > 0
      ? input.targetCohorts
      : input.sourceDoc?.targetCohorts ?? [input.college.defaultCohort || '全年级'];

  const systemPrompt = [
    `你是${input.college.universityName}${input.college.collegeName}的校园办事导览架构师与短视频分镜导演。`,
    '请严格依据提供的校园规章原文，生成一份可直接用于前端渲染的 JSON 结构化办事导览草稿。',
    '严禁编造原文中不存在的房间号、电话、时间或材料；仅输出合法 JSON 对象，不要附加解释性文字。',
    'JSON 必须包含字段：',
    '{',
    '  "title": "导览标题（简明）",',
    '  "subtitle": "一句话副标题（含关键地点动线）",',
    '  "category": "分类标签",',
    '  "campus": "杨浦校区 / 临港校区 / 线上平台",',
    '  "targetCohorts": ["适用年级"],',
    '  "triggerKeywords": ["学生高频检索词（6-12个）"],',
    '  "officeSummary": "办理地点、联系人与固定时间摘要",',
    '  "serviceHours": "固定办理时间",',
    '  "contactInfo": "联系人与官方电话",',
    '  "importantWarnings": ["1-3条关键注意红线"],',
    '  "mapNodes": [{ "id": "node-1", "name": "地点名", "campus": "杨浦校区|临港校区|线上平台", "building": "楼栋", "room": "房间号", "floor": "如 9F", "role": "start|waypoint|destination|online", "actionSummary": "办理动作", "hours": "可选时间", "contact": "可选联系", "x": 15-85数字, "y": 20-75数字 }],',
    '  "materials": [{ "id": "mat-1", "name": "材料名", "required": true, "sourceHint": "获取途径", "note": "可选备注" }],',
    '  "steps": [{ "stepNo": 1, "title": "步骤标题", "description": "详细说明", "location": "地点", "channel": "online|offline|hybrid", "durationHint": "可选耗时", "note": "可选提醒" }],',
    '  "storyboard": [{ "sceneNo": 1, "durationSec": 4, "title": "分镜标题", "visualPrompt": "科技感画面描述", "overlayText": "屏幕大字字幕", "narration": "口播旁白" }],',
    '  "externalVideoPrompt": "适合直接复制到可灵/即梦/Veo/Sora的完整英文视频生成提示词"',
    '}',
  ].join('\n');

  const userPrompt = [
    `【导览主题】${topic}`,
    `【适用年级】${cohorts.join('、')}`,
    `【学院默认学工办】${input.college.counselorContact.office}｜${input.college.counselorContact.phone}｜${input.college.counselorContact.workingHours}`,
    input.sourceDoc
      ? `【来源制度】《${input.sourceDoc.title}》（${input.sourceDoc.docCode}）`
      : '',
    `【制度与办事原文】\n${sourceText || topic}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const llmResult = await deps.llmClient.completeWithMeta({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
    maxTokens: Math.max(2400, cfg.maxTokens),
  });

  if (!llmResult) {
    return {
      guideDraft: fallbackDraft,
      mode: 'offline_demo',
    };
  }

  const estimatedCost = calculateEstimatedCost(llmResult.usage, cfg.pricing);
  const usageSummary: ChatUsageSummary = {
    provider: llmResult.rawProviderName,
    model: llmResult.model,
    inputTokens: llmResult.usage.inputTokens,
    outputTokens: llmResult.usage.outputTokens,
    reasoningTokens: llmResult.usage.reasoningTokens || undefined,
    cachedInputTokens: llmResult.usage.cachedInputTokens || undefined,
    totalTokens: llmResult.usage.totalTokens,
    estimatedCost,
    currency: cfg.pricing.currency,
  };

  deps.onUsageRecorded?.({
    id: `usage-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    scene: 'guide_generation',
    providerName: llmResult.rawProviderName,
    model: llmResult.model,
    mode: 'live_llm',
    inputTokens: llmResult.usage.inputTokens,
    outputTokens: llmResult.usage.outputTokens,
    reasoningTokens: llmResult.usage.reasoningTokens,
    cachedInputTokens: llmResult.usage.cachedInputTokens || undefined,
    totalTokens: llmResult.usage.totalTokens,
    estimatedCost,
    currency: cfg.pricing.currency,
    latencyMs: llmResult.latencyMs,
    success: true,
  });

  const jsonText = extractJsonObjectText(llmResult.text);
  if (!jsonText) {
    return {
      guideDraft: fallbackDraft,
      usage: usageSummary,
      mode: 'live_llm',
    };
  }

  try {
    const parsedJson = JSON.parse(jsonText) as unknown;
    const validated = aiGeneratedGuideSchema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        guideDraft: fallbackDraft,
        usage: usageSummary,
        mode: 'live_llm',
      };
    }

    const data = validated.data;
    const guideDraft: Omit<CampusProcessGuide, 'id' | 'updatedAt'> = {
      title: data.title.trim(),
      subtitle: data.subtitle.trim() || fallbackDraft.subtitle,
      category: data.category.trim() || fallbackDraft.category,
      docId: input.sourceDoc?.id,
      docTitle: input.sourceDoc?.title,
      docCode: input.sourceDoc?.docCode,
      targetCohorts:
        data.targetCohorts && data.targetCohorts.length > 0 ? data.targetCohorts : cohorts,
      status: 'active',
      triggerKeywords:
        data.triggerKeywords.length > 0 ? data.triggerKeywords : fallbackDraft.triggerKeywords,
      campus: data.campus.trim() || fallbackDraft.campus,
      serviceHours: data.serviceHours?.trim() || data.officeSummary?.trim() || fallbackDraft.serviceHours,
      contactInfo: data.contactInfo?.trim() || fallbackDraft.contactInfo,
      importantWarnings:
        data.importantWarnings.length > 0
          ? data.importantWarnings
          : fallbackDraft.importantWarnings,
      mapNodes:
        data.mapNodes.length > 0
          ? data.mapNodes.map((n, idx) => ({
              ...n,
              id: n.id?.trim() || `node-ai-${idx + 1}`,
            }))
          : fallbackDraft.mapNodes,
      materials:
        data.materials.length > 0
          ? data.materials.map((m, idx) => ({
              ...m,
              id: m.id?.trim() || `mat-ai-${idx + 1}`,
            }))
          : fallbackDraft.materials,
      steps:
        data.steps.length > 0
          ? data.steps.map((s, idx) => ({
              ...s,
              stepNo: s.stepNo ?? idx + 1,
            }))
          : fallbackDraft.steps,
      storyboard:
        data.storyboard.length > 0
          ? data.storyboard.map((sc, idx) => ({
              ...sc,
              sceneNo: sc.sceneNo ?? idx + 1,
            }))
          : fallbackDraft.storyboard,
      externalVideoPrompt: data.externalVideoPrompt.trim() || fallbackDraft.externalVideoPrompt,
      aiGenerated: true,
    };

    return {
      guideDraft,
      usage: usageSummary,
      mode: 'live_llm',
    };
  } catch {
    return {
      guideDraft: fallbackDraft,
      usage: usageSummary,
      mode: 'live_llm',
    };
  }
}
