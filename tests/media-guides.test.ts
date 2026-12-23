import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CampusProcessGuide,
  GuideMediaAsset,
  LlmUsageStats,
} from '../shared/types.js';
import { createApp } from '../server/app.js';
import type { FetchLike } from '../server/core/llmClient.js';
import {
  matchGuidesForQuery,
  matchGuidesWithStats,
  projectGuideForMatters,
  resolveMediaFilePath,
} from '../server/modules/mediaGuides/index.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SEED_GUIDES: CampusProcessGuide[] = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'data/guides.json'), 'utf8')
) as CampusProcessGuide[];

const tempDirs: string[] = [];
const activeServers: Array<ReturnType<ReturnType<typeof express>['listen']>> = [];

function createTempDir(prefix = 'suet-media-guides-test-'): string {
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
    0x00, 0x00, 0x00, 0x18, // box size 24
    0x66, 0x74, 0x79, 0x70, // 'ftyp'
    0x69, 0x73, 0x6f, 0x6d, // 'isom'
    0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d,
    0x6d, 0x70, 0x34, 0x31,
  ]);
  const payload = Buffer.alloc(extraBytes, 0xab);
  return Buffer.concat([header, payload]);
}

function makeFakeMov(): Buffer {
  const header = Buffer.from([
    0x00, 0x00, 0x00, 0x14,
    0x66, 0x74, 0x79, 0x70, // 'ftyp'
    0x71, 0x74, 0x20, 0x20, // 'qt  '
    0x20, 0x05, 0x03, 0x00,
    0x71, 0x74, 0x20, 0x20,
  ]);
  return Buffer.concat([header, Buffer.alloc(32, 0x22)]);
}

function makeFakeWebm(): Buffer {
  const header = Buffer.from([
    0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01,
  ]);
  return Buffer.concat([header, Buffer.alloc(32, 0x33)]);
}

function makeFakeGif(): Buffer {
  const header = Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!', 'binary');
  return Buffer.concat([header, Buffer.alloc(24, 0x00)]);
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

describe('Seed Media Metadata & matchGuidesForQuery Accuracy', () => {
  it('verifies seed data/guides.json video metadata matches actual disk files in data/media/', () => {
    const mediaDir = path.join(REPO_ROOT, 'data/media');
    const guidesWithVideo = SEED_GUIDES.filter((g) => g.video);
    expect(guidesWithVideo).toHaveLength(2);

    for (const guide of guidesWithVideo) {
      const video = guide.video!;
      const videoPath = path.join(mediaDir, video.filename);
      expect(fs.existsSync(videoPath), `missing ${video.filename}`).toBe(true);
      const stat = fs.statSync(videoPath);
      expect(video.sizeBytes).toBe(stat.size);
      expect(video.url).toBe(`/api/media/${video.filename}`);
      expect(video.posterUrl).toBeTruthy();

      const posterFilename = video.posterUrl!.replace(/^\/api\/media\//, '');
      const posterPath = path.join(mediaDir, posterFilename);
      expect(fs.existsSync(posterPath), `missing ${posterFilename}`).toBe(true);
      expect(fs.statSync(posterPath).size).toBeGreaterThan(10_000);
    }
  });

  it('matches the exact guide for each 《大四学年材料办理须知》 scenario and filters unrelated/archived queries', () => {
    const transcriptHits = matchGuidesForQuery(
      SEED_GUIDES,
      '大四打印成绩单和办理成绩排名盖章要去哪里？',
      '2023级大四',
      ['doc-suet-senior-materials-2026']
    );
    expect(transcriptHits[0]?.id).toBe('guide-suet-transcript-ranking');

    const studentIdHits = matchGuidesForQuery(
      SEED_GUIDES,
      '学生证丢了怎么补办？在读证明怎么在一网通办申请？',
      '2023级大四',
      ['doc-suet-senior-materials-2026']
    );
    expect(studentIdHits[0]?.id).toBe('guide-suet-student-id-cert');

    const employmentHits = matchGuidesForQuery(
      SEED_GUIDES,
      '就业推荐表和三方协议在哪里领取办理？',
      '2023级大四',
      ['doc-suet-senior-materials-2026']
    );
    expect(employmentHits[0]?.id).toBe('guide-suet-employment-docs');

    // Archived guides are never matched
    const archivedOnly = SEED_GUIDES.map((g) => ({ ...g, status: 'archived' as const }));
    expect(matchGuidesForQuery(archivedOnly, '成绩单打印和成绩排名', '2023级大四')).toEqual([]);

    // Unrelated query returns empty array
    expect(matchGuidesForQuery(SEED_GUIDES, '游泳馆开放时间是什么', '2023级大四')).toEqual([]);
  });

  it('projects guides immutably for single matters, trims nodes/steps/materials/video ranges, and strips video when hasVideoCoverage is false', () => {
    const transcriptGuide = SEED_GUIDES.find((g) => g.id === 'guide-suet-transcript-ranking')!;
    const studentIdGuide = SEED_GUIDES.find((g) => g.id === 'guide-suet-student-id-cert')!;
    const employmentGuide = SEED_GUIDES.find((g) => g.id === 'guide-suet-employment-docs')!;

    const transcriptSnapshot = JSON.stringify(transcriptGuide);
    const studentIdSnapshot = JSON.stringify(studentIdGuide);

    // 1. senior-transcript: only library 8F + jwxt, no Zhiyuan 908 or ranking cert, video 9..33s
    const transcriptProj = projectGuideForMatters(transcriptGuide, ['senior-transcript']);
    expect(transcriptProj.guide.scopedMatterId).toBe('senior-transcript');
    expect(transcriptProj.guide.scopedMatterTitle).toBe('打印纸质成绩单');
    expect(transcriptProj.guide.mapNodes.map((n) => n.id)).toEqual([
      'node-jwxt-online',
      'node-yp-library-8f',
    ]);
    expect(JSON.stringify(transcriptProj.guide.mapNodes)).not.toContain('致远楼 908');
    expect(transcriptProj.guide.steps.map((s) => s.stepNo)).toEqual([1, 2]);
    expect(JSON.stringify(transcriptProj.guide.steps)).not.toContain('成绩排名');
    expect(transcriptProj.guide.materials.some((m) => m.id === 'mat-ranking-personal-cert')).toBe(false);
    expect(transcriptProj.guide.video?.focusStartSec).toBe(9);
    expect(transcriptProj.guide.video?.focusEndSec).toBe(33);
    expect(transcriptProj.guide.video?.focusChapterLabel).toBe('成绩单自助打印');
    expect(transcriptProj.guide.video?.focusChapterLabel).not.toMatch(/\d{1,2}:\d{2}/);
    expect(transcriptProj.stats.originalMapNodeCount).toBe(3);
    expect(transcriptProj.stats.keptMapNodeCount).toBe(2);
    expect(transcriptProj.stats.originalStepCount).toBe(4);
    expect(transcriptProj.stats.keptStepCount).toBe(2);
    expect(transcriptProj.stats.videoAttached).toBe(true);
    expect(transcriptProj.stats.videoChapterRange).toBe('00:09–00:33');

    // Mutating projected result must never mutate original seed guide
    transcriptProj.guide.mapNodes[0].name = 'MUTATED';
    transcriptProj.guide.steps[0].title = 'MUTATED';
    if (transcriptProj.guide.video) transcriptProj.guide.video.title = 'MUTATED';
    expect(JSON.stringify(transcriptGuide)).toBe(transcriptSnapshot);

    // 2. senior-ranking: Zhiyuan 908 + renumbered steps 1..2 + video 33..74s
    const rankingProj = projectGuideForMatters(transcriptGuide, ['senior-ranking']);
    expect(rankingProj.guide.mapNodes.map((n) => n.id)).toEqual(['node-zhiyuan-908']);
    expect(rankingProj.guide.steps.map((s) => s.stepNo)).toEqual([1, 2]);
    expect(rankingProj.guide.materials.map((m) => m.id)).toEqual([
      'mat-paper-transcript',
      'mat-ranking-personal-cert',
    ]);
    expect(rankingProj.guide.video?.focusStartSec).toBe(33);
    expect(rankingProj.guide.video?.focusEndSec).toBe(74);
    expect(rankingProj.stats.videoChapterRange).toBe('00:33–01:14');

    // 3. senior-enrollment-cert: strictly e-hall + 802, zero Lingang / photo / railway card / replacement steps
    const certProj = projectGuideForMatters(studentIdGuide, ['senior-enrollment-cert']);
    expect(certProj.guide.mapNodes.map((n) => n.id)).toEqual(['node-ehall-cert', 'node-admin-802-cert']);
    expect(certProj.guide.campus).not.toContain('临港');
    expect(certProj.guide.steps.map((s) => s.stepNo)).toEqual([1, 2, 3]);
    const certSerialized = JSON.stringify({
      subtitle: certProj.guide.subtitle,
      contactInfo: certProj.guide.contactInfo,
      warnings: certProj.guide.importantWarnings,
      mapNodes: certProj.guide.mapNodes,
      materials: certProj.guide.materials,
      steps: certProj.guide.steps,
    });
    expect(certSerialized).not.toContain('临港');
    expect(certSerialized).not.toContain('学术楼');
    expect(certSerialized).not.toContain('一寸');
    expect(certSerialized).not.toContain('火车票优惠卡');
    expect(certSerialized).not.toContain('补办');
    expect(certProj.guide.video?.focusStartSec).toBe(64);
    expect(certProj.guide.video?.focusEndSec).toBe(81);
    expect(certProj.guide.video?.focusChapterLabel).toBe('在读/在校证明办理');
    expect(certProj.guide.video?.focusChapterLabel).not.toMatch(/\d{1,2}:\d{2}/);
    expect(certProj.stats.videoChapterRange).toBe('01:04–01:21');
    expect(JSON.stringify(studentIdGuide)).toBe(studentIdSnapshot);

    // 3b. Multi-matter projection keeps pure combined focusChapterLabel without redundant time suffix
    const combinedTranscriptRanking = projectGuideForMatters(transcriptGuide, [
      'senior-transcript',
      'senior-ranking',
    ]);
    expect(combinedTranscriptRanking.guide.video?.focusStartSec).toBe(9);
    expect(combinedTranscriptRanking.guide.video?.focusEndSec).toBe(74);
    expect(combinedTranscriptRanking.guide.video?.focusChapterLabel).toBe(
      '打印纸质成绩单 + 成绩排名证明与盖章'
    );
    expect(combinedTranscriptRanking.guide.video?.focusChapterLabel).not.toMatch(/\d{1,2}:\d{2}/);
    expect(combinedTranscriptRanking.stats.videoChapterRange).toBe('00:09–01:14');

    // 4. senior-student-id-stamp: only Zhiyuan 908 self-service stamp, zero 5-step replacement
    const stampProj = projectGuideForMatters(studentIdGuide, ['senior-student-id-stamp']);
    expect(stampProj.guide.mapNodes.map((n) => n.id)).toEqual(['node-zhiyuan-908-stamp']);
    expect(stampProj.guide.steps).toHaveLength(1);
    expect(stampProj.guide.steps[0].stepNo).toBe(1);
    expect(stampProj.guide.video?.focusStartSec).toBe(53);
    expect(stampProj.guide.video?.focusEndSec).toBe(64);

    // 5. hasVideoCoverage: false strips even an attached video asset and isolates 021-35303781 strictly to admission-roster
    const employmentWithDummyVideo: CampusProcessGuide = {
      ...structuredClone(employmentGuide),
      video: structuredClone(transcriptGuide.video!),
    };
    const tripartiteProj = projectGuideForMatters(employmentWithDummyVideo, ['senior-tripartite']);
    expect(tripartiteProj.guide.video).toBeUndefined();
    expect(tripartiteProj.stats.videoAttached).toBe(false);
    expect(JSON.stringify(tripartiteProj.guide.steps)).not.toContain('021-35303781');
    expect(tripartiteProj.guide.contactInfo).not.toContain('021-35303781');

    const rosterProj = projectGuideForMatters(employmentWithDummyVideo, ['senior-admission-roster']);
    expect(rosterProj.guide.video).toBeUndefined();
    expect(rosterProj.guide.contactInfo).toContain('021-35303781');
    expect(rosterProj.guide.mapNodes.map((n) => n.id)).toEqual(['node-admission-hotline']);
  });

  it('prevents 政审表 misbinding to transcript video and supports focusMatterIds single/multi-matter scoping via matchGuidesWithStats', () => {
    const transcriptGuide = SEED_GUIDES.find((g) => g.id === 'guide-suet-transcript-ranking')!;
    expect(transcriptGuide.triggerKeywords).not.toContain('政审表');

    // Legacy 4-param call for 政审表 routes to employment-docs (no video), never transcript-ranking
    const legacyPolHits = matchGuidesForQuery(
      SEED_GUIDES,
      '政审表怎么盖章？',
      '2023级大四',
      ['doc-suet-senior-materials-2026']
    );
    expect(legacyPolHits[0]?.id).toBe('guide-suet-employment-docs');
    expect(legacyPolHits.some((g) => g.id === 'guide-suet-transcript-ranking')).toBe(false);

    // Single-matter scoped match for 在校证明
    const certRes = matchGuidesWithStats(
      SEED_GUIDES,
      '在校证明怎么开？',
      '2023级大四',
      ['doc-suet-senior-materials-2026'],
      { focusMatterIds: ['senior-enrollment-cert'] }
    );
    expect(certRes.guides).toHaveLength(1);
    expect(certRes.guides[0].id).toBe('guide-suet-student-id-cert');
    expect(certRes.guides[0].scopedMatterId).toBe('senior-enrollment-cert');
    expect(certRes.stats?.videoAttached).toBe(true);
    expect(certRes.stats?.videoChapterRange).toBe('01:04–01:21');
    expect(certRes.stats?.keptMapNodeCount).toBe(2);

    // Single-matter scoped match for 政审表 -> strictly 1 guide, no video
    const polRes = matchGuidesWithStats(
      SEED_GUIDES,
      '政审表去哪里盖章？',
      '2023级大四',
      ['doc-suet-senior-materials-2026'],
      { focusMatterIds: ['senior-political-review'] }
    );
    expect(polRes.guides).toHaveLength(1);
    expect(polRes.guides[0].id).toBe('guide-suet-employment-docs');
    expect(polRes.guides[0].video).toBeUndefined();
    expect(polRes.stats?.videoAttached).toBe(false);

    // Explicit cross-guide multi-matter query returns 2 projected guides with combined stats
    const multiRes = matchGuidesWithStats(
      SEED_GUIDES,
      '成绩单和在读证明怎么一起办？',
      '2023级大四',
      ['doc-suet-senior-materials-2026'],
      { focusMatterIds: ['senior-transcript', 'senior-enrollment-cert'] }
    );
    expect(multiRes.guides).toHaveLength(2);
    expect(multiRes.guides.map((g) => g.scopedMatterId)).toEqual([
      'senior-transcript',
      'senior-enrollment-cert',
    ]);
    expect(multiRes.stats?.keptMapNodeCount).toBe(4);
    expect(multiRes.stats?.videoAttached).toBe(true);

    // Unrelated focusMatterIds do not falsely trigger doc-shared senior guides
    const dormRes = matchGuidesWithStats(
      SEED_GUIDES,
      '宿舍门禁几点关门？',
      '2026级新生',
      ['doc-dorm-insurance-2026'],
      { focusMatterIds: ['dorm-curfew'] }
    );
    expect(dormRes.guides).toEqual([]);
    expect(dormRes.stats).toBeUndefined();
  });
});

describe('Media Upload Magic-Byte Validation & HTTP Range Streaming', () => {
  function bootMediaApp(fetcher?: FetchLike) {
    const dir = createTempDir();
    const runtimeDir = path.join(dir, 'runtime');
    const vaultDir = path.join(dir, 'vault');
    const created = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir,
      vaultDir,
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: { ...process.env, LLM_API_KEY: '' },
      fetcher,
    });
    return { ...created, dir, runtimeDir, vaultDir };
  }

  it('accepts valid MP4, WebM, MOV, and GIF magic headers, binds uploaded MP4 to guideId, and rejects fake/empty payloads', async () => {
    const { app, runtimeDir } = bootMediaApp();
    const baseUrl = await startServer(app);

    // 1. Valid MP4 bound to guide-suet-employment-docs
    const mp4Buf = makeFakeMp4(256);
    const mp4Res = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent('就业材料导览.mp4'),
        'X-Media-Title': encodeURIComponent('就业推荐表与三方协议实操视频'),
        'X-Guide-Id': 'guide-suet-employment-docs',
        'X-Mime-Type': 'video/mp4',
      },
      body: mp4Buf,
    });
    expect(mp4Res.status).toBe(201);
    const mp4Body = (await mp4Res.json()) as {
      media: GuideMediaAsset;
      guide?: CampusProcessGuide;
    };
    expect(mp4Body.media.mimeType).toBe('video/mp4');
    expect(mp4Body.media.type).toBe('video');
    expect(mp4Body.media.sizeBytes).toBe(mp4Buf.length);
    expect(mp4Body.media.source).toBe('uploaded');
    expect(mp4Body.guide?.id).toBe('guide-suet-employment-docs');
    expect(mp4Body.guide?.video?.filename).toBe(mp4Body.media.filename);
    expect(fs.existsSync(path.join(runtimeDir, 'media', mp4Body.media.filename))).toBe(true);

    // 2. Valid WebM, MOV, GIF
    for (const sample of [
      { buf: makeFakeWebm(), name: 'demo.webm', expectedMime: 'video/webm', expectedType: 'video' },
      { buf: makeFakeMov(), name: 'demo.mov', expectedMime: 'video/quicktime', expectedType: 'video' },
      { buf: makeFakeGif(), name: 'demo.gif', expectedMime: 'image/gif', expectedType: 'image' },
    ]) {
      const res = await fetch(`${baseUrl}/api/media/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent(sample.name),
        },
        body: sample.buf,
      });
      expect(res.status, sample.name).toBe(201);
      const body = (await res.json()) as { media: GuideMediaAsset };
      expect(body.media.mimeType).toBe(sample.expectedMime);
      expect(body.media.type).toBe(sample.expectedType);
    }

    // 3. Spoofed .mp4 file (plain text masquerading as mp4) -> 400
    const beforeCount = fs.readdirSync(path.join(runtimeDir, 'media')).length;
    const spoofRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent('malicious-fake.mp4'),
        'X-Mime-Type': 'video/mp4',
      },
      body: Buffer.from('#!/bin/sh\necho not a real mp4 video file\n'),
    });
    expect(spoofRes.status).toBe(400);
    expect(fs.readdirSync(path.join(runtimeDir, 'media')).length).toBe(beforeCount);

    // 4. Empty body -> 400
    const emptyRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': 'empty.mp4',
      },
      body: Buffer.alloc(0),
    });
    expect(emptyRes.status).toBe(400);

    // 5. Unknown guideId -> 404
    const missingGuideRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': 'ok.mp4',
        'X-Guide-Id': 'guide-does-not-exist',
      },
      body: makeFakeMp4(32),
    });
    expect(missingGuideRes.status).toBe(404);
  });

  it('streams Layer 1 seed videos and Layer 3 uploaded videos with 200 OK and HTTP Range 206 Partial Content, and blocks path traversal', async () => {
    const { app, runtimeDir } = bootMediaApp();
    const baseUrl = await startServer(app);

    // Layer 1 seed videos
    const seedVideos = [
      'suet-senior-transcript-ranking.mp4',
      'suet-student-id-certificate.mp4',
    ].map((filename) => ({
      filename,
      expectedSize: fs.statSync(path.join(REPO_ROOT, 'data/media', filename)).size,
    }));

    for (const { filename, expectedSize } of seedVideos) {
      // Full 200 HEAD/GET verification
      const headRes = await fetch(`${baseUrl}/api/media/${filename}`, { method: 'HEAD' });
      expect(headRes.status).toBe(200);
      expect(headRes.headers.get('accept-ranges')).toBe('bytes');
      expect(headRes.headers.get('content-type')).toBe('video/mp4');
      expect(Number(headRes.headers.get('content-length'))).toBe(expectedSize);

      // Range 206 verification (bytes=0-1023)
      const rangeRes = await fetch(`${baseUrl}/api/media/${filename}`, {
        headers: { Range: 'bytes=0-1023' },
      });
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get('accept-ranges')).toBe('bytes');
      expect(rangeRes.headers.get('content-range')).toBe(`bytes 0-1023/${expectedSize}`);
      expect(rangeRes.headers.get('content-length')).toBe('1024');
      const chunk = Buffer.from(await rangeRes.arrayBuffer());
      expect(chunk.length).toBe(1024);

      const diskFirst1024 = Buffer.alloc(1024);
      const fd = fs.openSync(path.join(REPO_ROOT, 'data/media', filename), 'r');
      try {
        fs.readSync(fd, diskFirst1024, 0, 1024, 0);
      } finally {
        fs.closeSync(fd);
      }
      expect(chunk.equals(diskFirst1024)).toBe(true);

      // Unsatisfiable range -> 416
      const badRangeRes = await fetch(`${baseUrl}/api/media/${filename}`, {
        headers: { Range: `bytes=${expectedSize + 100}-` },
      });
      expect(badRangeRes.status).toBe(416);
    }

    // Layer 3 newly uploaded video -> 200 & 206 Range
    const uploadedBuf = makeFakeMp4(2048);
    const upRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': 'uploaded-guide.mp4',
      },
      body: uploadedBuf,
    });
    expect(upRes.status).toBe(201);
    const { media } = (await upRes.json()) as { media: GuideMediaAsset };

    const fullUpRes = await fetch(`${baseUrl}${media.url}`);
    expect(fullUpRes.status).toBe(200);
    expect(fullUpRes.headers.get('accept-ranges')).toBe('bytes');
    expect(Buffer.from(await fullUpRes.arrayBuffer()).equals(uploadedBuf)).toBe(true);

    const rangeUpRes = await fetch(`${baseUrl}${media.url}`, {
      headers: { Range: 'bytes=0-1023' },
    });
    expect(rangeUpRes.status).toBe(206);
    expect(rangeUpRes.headers.get('content-range')).toBe(`bytes 0-1023/${uploadedBuf.length}`);
    expect(Buffer.from(await rangeUpRes.arrayBuffer()).equals(uploadedBuf.subarray(0, 1024))).toBe(true);

    // Path traversal & disallowed filenames rejected at both function and HTTP layers
    const seedMediaDir = path.join(REPO_ROOT, 'data/media');
    const runtimeMediaDir = path.join(runtimeDir, 'media');
    for (const badName of [
      '..',
      '../college.json',
      '../../package.json',
      'sub/video.mp4',
      'sub\\video.mp4',
      '.vault.key',
      'college.json',
    ]) {
      expect(resolveMediaFilePath(badName, runtimeMediaDir, seedMediaDir), badName).toBeNull();
    }

    for (const encodedBadPath of [
      encodeURIComponent('../college.json'),
      encodeURIComponent('..%2fcollege.json'),
      encodeURIComponent('.vault.key'),
      encodeURIComponent('college.json'),
    ]) {
      const travRes = await fetch(`${baseUrl}/api/media/${encodedBadPath}`);
      expect([400, 404]).toContain(travRes.status);
    }
  });
});

describe('Guides CRUD & AI Guide/Storyboard Generator (Offline Fallback + Mock Live LLM)', () => {
  it('supports GET/POST/PATCH/DELETE /api/guides lifecycle with validation', async () => {
    const dir = createTempDir();
    const { app } = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir: path.join(dir, 'runtime'),
      vaultDir: path.join(dir, 'vault'),
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: { ...process.env, LLM_API_KEY: '' },
    });
    const baseUrl = await startServer(app);

    // GET list
    const listRes = await fetch(`${baseUrl}/api/guides`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { guides: CampusProcessGuide[] };
    expect(listBody.guides).toHaveLength(3);

    // POST invalid (missing title) -> 400
    const badCreate = await fetch(`${baseUrl}/api/guides`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '   ' }),
    });
    expect(badCreate.status).toBe(400);

    // POST create
    const createRes = await fetch(`${baseUrl}/api/guides`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '毕业离校档案转递导览',
        subtitle: '致远楼 908 核对档案去向 → 档案室寄发',
        category: '毕业就业',
        campus: '杨浦校区',
        targetCohorts: ['2023级大四'],
        triggerKeywords: ['档案转递', '毕业档案'],
        importantWarnings: ['请务必确认调档函抬头准确。'],
      }),
    });
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as { guide: CampusProcessGuide };
    expect(createBody.guide.title).toBe('毕业离校档案转递导览');

    // PATCH update
    const patchRes = await fetch(`${baseUrl}/api/guides/${createBody.guide.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '毕业离校档案转递导览（修订版）',
        status: 'archived',
      }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as { guide: CampusProcessGuide };
    expect(patchBody.guide.title).toBe('毕业离校档案转递导览（修订版）');
    expect(patchBody.guide.status).toBe('archived');

    // PATCH invalid status -> 400; missing guide -> 404
    const badStatusRes = await fetch(`${baseUrl}/api/guides/${createBody.guide.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'removed' }),
    });
    expect(badStatusRes.status).toBe(400);

    const missingPatchRes = await fetch(`${baseUrl}/api/guides/guide-missing-999`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '不存在' }),
    });
    expect(missingPatchRes.status).toBe(404);

    // DELETE
    const delRes = await fetch(`${baseUrl}/api/guides/${createBody.guide.id}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);

    const delAgain = await fetch(`${baseUrl}/api/guides/${createBody.guide.id}`, {
      method: 'DELETE',
    });
    expect(delAgain.status).toBe(404);
  });

  it('generates structured guides & video storyboards offline and via mocked Live LLM (including malformed JSON fallback)', async () => {
    const dir = createTempDir();
    let mockResponseText = JSON.stringify({
      title: '政审表与三方协议一站式导览',
      subtitle: '电子预审 → 致远楼 908 盖章领表',
      category: '毕业就业',
      campus: '杨浦校区',
      targetCohorts: ['2023级大四'],
      triggerKeywords: ['政审表', '三方协议', '致远楼908'],
      serviceHours: '每周二、周四下午集中审批盖章',
      contactInfo: '杨浦校区致远楼 908 · 文文老师 15821102966',
      importantWarnings: ['三方协议纸质与电子仅可二选一。'],
      mapNodes: [
        {
          id: 'n1',
          name: '致远楼 908',
          campus: '杨浦校区',
          building: '致远楼',
          room: '908 室',
          floor: '9F',
          role: 'destination',
          actionSummary: '政审表盖章与领取纸质三方协议',
          x: 76,
          y: 44,
        },
      ],
      materials: [
        {
          id: 'm1',
          name: '政审表（电子版预审 + 纸质版）',
          required: true,
          sourceHint: '用人单位提供模板',
        },
      ],
      steps: [
        {
          stepNo: 1,
          title: '电子版发辅导员审核',
          description: '先发电子版给文文老师审核无误后再打印。',
          location: '线上',
          channel: 'online',
        },
      ],
      storyboard: [
        {
          sceneNo: 1,
          durationSec: 5,
          title: '政审盖章路径',
          visualPrompt: '深蓝科技校园地图指向致远楼908',
          overlayText: '周二/周四下午 致远楼908 盖章',
          narration: '政审表先发电子版预审，再携纸质版到致远楼908盖章。',
        },
      ],
      externalVideoPrompt: 'Tech-blue campus guide video for SUET Zhiyuan Building 908.',
    });

    const fetcher = vi.fn<FetchLike>(async () =>
      new Response(
        JSON.stringify({
          id: 'chatcmpl-guide',
          object: 'chat.completion',
          created: 1700000000,
          model: 'deepseek-reasoner',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: mockResponseText },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 300, completion_tokens: 220, total_tokens: 520 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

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

    // 1. Validation errors: empty body -> 400, unknown docId -> 404
    expect(
      (
        await fetch(`${baseUrl}/api/guides/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        })
      ).status
    ).toBe(400);

    expect(
      (
        await fetch(`${baseUrl}/api/guides/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ docId: 'doc-not-exists' }),
        })
      ).status
    ).toBe(404);

    // 2. Offline mode structured extraction fallback
    const offlineRes = await fetch(`${baseUrl}/api/guides/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        docId: 'doc-suet-senior-materials-2026',
        topic: '大四成绩单与在读证明办理',
      }),
    });
    expect(offlineRes.status).toBe(200);
    const offlineBody = (await offlineRes.json()) as {
      guideDraft: Omit<CampusProcessGuide, 'id' | 'updatedAt'>;
      mode: string;
    };
    expect(offlineBody.mode).toBe('offline_demo');
    expect(offlineBody.guideDraft.mapNodes.length).toBeGreaterThanOrEqual(2);
    expect(offlineBody.guideDraft.materials.length).toBeGreaterThanOrEqual(2);
    expect(offlineBody.guideDraft.steps.length).toBeGreaterThanOrEqual(2);
    expect(offlineBody.guideDraft.storyboard?.length).toBe(4);
    expect(offlineBody.guideDraft.externalVideoPrompt).toContain('1280x720');
    expect(fetcher).not.toHaveBeenCalled();

    // 3. Enable Live LLM and test Zod-validated AI generation + guide_generation usage logging
    store.saveLlmConfig({
      enabled: true,
      presetId: 'deepseek',
      baseUrl: 'https://llm.mock.local/v1',
      model: 'deepseek-reasoner',
      apiKey: 'sk-guide-gen-test-5842',
    });

    const liveRes = await fetch(`${baseUrl}/api/guides/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        docId: 'doc-suet-senior-materials-2026',
        topic: '政审表与三方协议',
      }),
    });
    expect(liveRes.status).toBe(200);
    const liveBody = (await liveRes.json()) as {
      guideDraft: Omit<CampusProcessGuide, 'id' | 'updatedAt'>;
      mode: string;
      usage?: { totalTokens: number };
    };
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(liveBody.mode).toBe('live_llm');
    expect(liveBody.guideDraft.title).toBe('政审表与三方协议一站式导览');
    expect(liveBody.guideDraft.storyboard?.[0].title).toBe('政审盖章路径');
    expect(liveBody.usage?.totalTokens).toBe(520);

    const usageRes = await fetch(`${baseUrl}/api/llm/usage`);
    const { stats } = (await usageRes.json()) as { stats: LlmUsageStats };
    expect(stats.recentRecords.some((r) => r.scene === 'guide_generation' && r.totalTokens === 520)).toBe(true);

    // 4. Malformed LLM output gracefully falls back to structured draft without throwing 500
    mockResponseText = '这不是合法的 JSON 响应';
    const fallbackRes = await fetch(`${baseUrl}/api/guides/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: '学生证补办流程',
        rawText: '携带一卡通和一寸照片到行政楼802窗口登记，随后送致远楼908审核。',
      }),
    });
    expect(fallbackRes.status).toBe(200);
    const fallbackBody = (await fallbackRes.json()) as {
      guideDraft: Omit<CampusProcessGuide, 'id' | 'updatedAt'>;
      mode: string;
    };
    expect(fallbackBody.mode).toBe('live_llm');
    expect(fallbackBody.guideDraft.title).toContain('学生证补办流程');
    expect(fallbackBody.guideDraft.mapNodes.length).toBeGreaterThanOrEqual(2);
  });
});
