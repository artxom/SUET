import type {
  CampusMapNode,
  CampusProcessGuide,
  GuideMediaAsset,
  GuideStep,
  MaterialCheckItem,
  ScopingTraceHighlightFiltering,
  VideoStoryboardScene,
} from '../../../shared/types.js';

export interface MatchGuidesOptions {
  focusMatterIds?: string[];
  maxGuides?: number;
}

export interface MatchGuidesWithStatsResult {
  guides: CampusProcessGuide[];
  stats?: ScopingTraceHighlightFiltering;
}

export interface ProjectedGuideResult {
  guide: CampusProcessGuide;
  stats: ScopingTraceHighlightFiltering;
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

function formatSecClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function dedupeStrings(values: Array<string | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const v = raw?.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function filterByMatterIds<T extends { matterIds?: string[] }>(
  items: T[],
  matchedMatterSet: Set<string>
): T[] {
  const hasAnyTag = items.some((item) => Array.isArray(item.matterIds) && item.matterIds.length > 0);
  if (!hasAnyTag) {
    return items.map((item) => structuredClone(item));
  }
  return items
    .filter((item) => Array.isArray(item.matterIds) && item.matterIds.some((id) => matchedMatterSet.has(id)))
    .map((item) => structuredClone(item));
}

function deriveCampusLabel(mapNodes: CampusMapNode[], fallback: string): string {
  const campuses = dedupeStrings(mapNodes.map((n) => n.campus));
  return campuses.length > 0 ? campuses.join(' / ') : fallback;
}

/**
 * 纯函数：按聚焦原子事项列表对结构化办事导览执行无副作用精准裁剪投影。
 * - 绝不修改入参 guide 或 store 内原始对象；
 * - 仅保留命中 focusMatterIds 的 mapNodes / steps（重排 1..N）/ materials / storyboard；
 * - 按 matterProfiles 覆写 subtitle / serviceHours / contactInfo / importantWarnings 及 scopedMatterId / scopedMatterTitle；
 * - 当命中事项均无视频覆盖 (hasVideoCoverage === false) 时剥离 video；有覆盖时写入 focusStartSec / focusEndSec / focusChapterLabel。
 */
export function projectGuideForMatters(
  guide: CampusProcessGuide,
  focusMatterIds: string[]
): ProjectedGuideResult {
  const cloned = structuredClone(guide);
  const originalMapNodeCount = guide.mapNodes.length;
  const originalStepCount = guide.steps.length;
  const originalMaterialCount = guide.materials.length;

  const uniqueFocus = dedupeStrings(focusMatterIds);
  if (uniqueFocus.length === 0 || !guide.matterProfiles || guide.matterProfiles.length === 0) {
    return {
      guide: cloned,
      stats: {
        matchedGuideId: guide.id,
        matchedGuideTitle: guide.title,
        originalMapNodeCount,
        keptMapNodeCount: originalMapNodeCount,
        originalStepCount,
        keptStepCount: originalStepCount,
        originalMaterialCount,
        keptMaterialCount: originalMaterialCount,
        videoAttached: Boolean(cloned.video),
        reason:
          uniqueFocus.length === 0
            ? '未指定聚焦事项，保留完整导览'
            : '该导览未配置子事项映射，保留完整导览',
      },
    };
  }

  const focusSet = new Set(uniqueFocus);
  const matchedProfiles = guide.matterProfiles.filter((p) => focusSet.has(p.matterId));
  if (matchedProfiles.length === 0) {
    return {
      guide: cloned,
      stats: {
        matchedGuideId: guide.id,
        matchedGuideTitle: guide.title,
        originalMapNodeCount,
        keptMapNodeCount: originalMapNodeCount,
        originalStepCount,
        keptStepCount: originalStepCount,
        originalMaterialCount,
        keptMaterialCount: originalMaterialCount,
        videoAttached: Boolean(cloned.video),
        reason: '聚焦事项未命中该导览子事项配置，保留完整导览',
      },
    };
  }

  const matchedMatterSet = new Set(matchedProfiles.map((p) => p.matterId));

  const keptMapNodes: CampusMapNode[] = filterByMatterIds(guide.mapNodes, matchedMatterSet);
  const keptSteps: GuideStep[] = filterByMatterIds(guide.steps, matchedMatterSet).map(
    (step, idx) => ({
      ...step,
      stepNo: idx + 1,
    })
  );
  const keptMaterials: MaterialCheckItem[] = filterByMatterIds(guide.materials, matchedMatterSet);
  const keptStoryboard: VideoStoryboardScene[] | undefined = guide.storyboard
    ? filterByMatterIds(guide.storyboard, matchedMatterSet).map((scene, idx) => ({
        ...scene,
        sceneNo: idx + 1,
      }))
    : undefined;

  const isFullGuideSubset = matchedProfiles.length === guide.matterProfiles.length;

  let subtitle = cloned.subtitle;
  let serviceHours = cloned.serviceHours;
  let contactInfo = cloned.contactInfo;
  let importantWarnings = cloned.importantWarnings;
  let scopedMatterId: string;
  let scopedMatterTitle: string;

  if (matchedProfiles.length === 1) {
    const profile = matchedProfiles[0];
    scopedMatterId = profile.matterId;
    scopedMatterTitle = profile.matterTitle;
    if (profile.subtitle) subtitle = profile.subtitle;
    if (profile.serviceHours) serviceHours = profile.serviceHours;
    if (profile.contactInfo) contactInfo = profile.contactInfo;
    if (profile.importantWarnings && profile.importantWarnings.length > 0) {
      importantWarnings = [...profile.importantWarnings];
    }
  } else {
    scopedMatterId = matchedProfiles.map((p) => p.matterId).join(',');
    scopedMatterTitle = matchedProfiles.map((p) => p.matterTitle).join(' · ');
    if (!isFullGuideSubset) {
      const mergedSubtitles = dedupeStrings(matchedProfiles.map((p) => p.subtitle));
      if (mergedSubtitles.length > 0) subtitle = mergedSubtitles.join('；');
      const mergedHours = dedupeStrings(matchedProfiles.map((p) => p.serviceHours));
      if (mergedHours.length > 0) serviceHours = mergedHours.join('；');
      const mergedContacts = dedupeStrings(matchedProfiles.map((p) => p.contactInfo));
      if (mergedContacts.length > 0) contactInfo = mergedContacts.join('｜');
      const mergedWarnings = dedupeStrings(
        matchedProfiles.flatMap((p) => p.importantWarnings ?? [])
      );
      if (mergedWarnings.length > 0) importantWarnings = mergedWarnings;
    }
  }

  let projectedVideo: GuideMediaAsset | undefined;
  let videoChapterRange: string | undefined;
  const allNoVideoCoverage = matchedProfiles.every((p) => p.hasVideoCoverage === false);

  if (cloned.video && !allNoVideoCoverage) {
    projectedVideo = structuredClone(cloned.video);
    if (matchedProfiles.length === 1) {
      const profile = matchedProfiles[0];
      if (typeof profile.videoStartSec === 'number') {
        projectedVideo.focusStartSec = profile.videoStartSec;
      }
      if (typeof profile.videoEndSec === 'number') {
        projectedVideo.focusEndSec = profile.videoEndSec;
      }
      if (profile.videoChapterLabel) {
        projectedVideo.focusChapterLabel = profile.videoChapterLabel;
      }
    } else {
      const covered = matchedProfiles.filter((p) => p.hasVideoCoverage !== false);
      const starts = covered
        .map((p) => p.videoStartSec)
        .filter((v): v is number => typeof v === 'number');
      const ends = covered
        .map((p) => p.videoEndSec)
        .filter((v): v is number => typeof v === 'number');
      if (starts.length > 0 && ends.length > 0) {
        const minStart = Math.min(...starts);
        const maxEnd = Math.max(...ends);
        projectedVideo.focusStartSec = minStart;
        projectedVideo.focusEndSec = maxEnd;
        projectedVideo.focusChapterLabel = covered.map((p) => p.matterTitle).join(' + ');
      }
    }

    if (
      typeof projectedVideo.focusStartSec === 'number' &&
      typeof projectedVideo.focusEndSec === 'number'
    ) {
      videoChapterRange = `${formatSecClock(projectedVideo.focusStartSec)}–${formatSecClock(
        projectedVideo.focusEndSec
      )}`;
    } else if (projectedVideo.focusChapterLabel) {
      videoChapterRange = projectedVideo.focusChapterLabel;
    }
  } else {
    projectedVideo = undefined;
  }

  const projectedGuide: CampusProcessGuide = {
    ...cloned,
    subtitle,
    campus: deriveCampusLabel(keptMapNodes, cloned.campus),
    serviceHours,
    contactInfo,
    importantWarnings,
    mapNodes: keptMapNodes,
    materials: keptMaterials,
    steps: keptSteps,
    video: projectedVideo,
    storyboard: keptStoryboard,
    scopedMatterId,
    scopedMatterTitle,
  };

  const summaryCounts = `地点 ${originalMapNodeCount}→${keptMapNodes.length}、步骤 ${originalStepCount}→${keptSteps.length}、材料 ${originalMaterialCount}→${keptMaterials.length}`;
  const reason = allNoVideoCoverage
    ? `按「${scopedMatterTitle}」裁剪（${summaryCounts}），该事项无配套导览视频已剥离挂载`
    : videoChapterRange
      ? `按「${scopedMatterTitle}」裁剪（${summaryCounts}），已定位视频片段 ${videoChapterRange}`
      : `按「${scopedMatterTitle}」裁剪（${summaryCounts}）`;

  return {
    guide: projectedGuide,
    stats: {
      matchedGuideId: guide.id,
      matchedGuideTitle: guide.title,
      originalMapNodeCount,
      keptMapNodeCount: keptMapNodes.length,
      originalStepCount,
      keptStepCount: keptSteps.length,
      originalMaterialCount,
      keptMaterialCount: keptMaterials.length,
      videoAttached: Boolean(projectedVideo),
      videoChapterRange,
      reason,
    },
  };
}

function combineScopingStats(
  results: ProjectedGuideResult[]
): ScopingTraceHighlightFiltering | undefined {
  if (results.length === 0) return undefined;
  if (results.length === 1) return results[0].stats;

  const chapterRanges = dedupeStrings(results.map((r) => r.stats.videoChapterRange));
  const reasons = dedupeStrings(results.map((r) => r.stats.reason));
  return {
    matchedGuideId: results.map((r) => r.guide.id).join(', '),
    matchedGuideTitle: results.map((r) => r.guide.title).join(' + '),
    originalMapNodeCount: results.reduce((sum, r) => sum + r.stats.originalMapNodeCount, 0),
    keptMapNodeCount: results.reduce((sum, r) => sum + r.stats.keptMapNodeCount, 0),
    originalStepCount: results.reduce((sum, r) => sum + r.stats.originalStepCount, 0),
    keptStepCount: results.reduce((sum, r) => sum + r.stats.keptStepCount, 0),
    originalMaterialCount: results.reduce((sum, r) => sum + r.stats.originalMaterialCount, 0),
    keptMaterialCount: results.reduce((sum, r) => sum + r.stats.keptMaterialCount, 0),
    videoAttached: results.some((r) => r.stats.videoAttached),
    videoChapterRange: chapterRanges.length > 0 ? chapterRanges.join(' / ') : undefined,
    reason: reasons.join('；'),
  };
}

function matchGuidesLegacy(
  activeGuides: CampusProcessGuide[],
  query: string,
  matchedDocIds?: string[],
  maxGuides = 2
): CampusProcessGuide[] {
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
  if (maxGuides <= 1) {
    return [top1.guide];
  }
  const top2 = scored[1];
  if (top2 && top2.score >= Math.max(3.5, top1.score * 0.45)) {
    return [top1.guide, top2.guide];
  }
  return [top1.guide];
}

/**
 * 增强版导览匹配（返回精准裁剪后的导览列表 + 裁剪统计，供 RAG 引擎与调试面板展示）。
 * - 1–4 参调用保持与旧版完全一致；
 * - 传入非空 options.focusMatterIds 时，优先按 matterProfiles 精准匹配（取消同 docId 普惠加分），并对命中导览应用 projectGuideForMatters。
 */
export function matchGuidesWithStats(
  guides: CampusProcessGuide[],
  query: string,
  cohort: string,
  matchedDocIds?: string[],
  options?: MatchGuidesOptions
): MatchGuidesWithStatsResult {
  const activeGuides = guides.filter(
    (g) => g.status === 'active' && matchesGuideCohort(g.targetCohorts, cohort)
  );
  if (activeGuides.length === 0) {
    return { guides: [] };
  }

  const focusMatterIds = dedupeStrings(options?.focusMatterIds ?? []);
  if (focusMatterIds.length > 0) {
    const focusSet = new Set(focusMatterIds);
    const primaryMatterId = focusMatterIds[0];
    const maxGuides = Math.max(1, options?.maxGuides ?? (focusMatterIds.length === 1 ? 1 : 2));
    const queryLower = (query || '').toLowerCase().trim();
    const queryCompact = queryLower.replace(/\s+/g, '');

    const profileScored: Array<{ guide: CampusProcessGuide; score: number }> = [];

    for (const guide of activeGuides) {
      if (!guide.matterProfiles || guide.matterProfiles.length === 0) {
        continue;
      }
      const hitProfiles = guide.matterProfiles.filter((p) => focusSet.has(p.matterId));
      if (hitProfiles.length === 0) {
        continue;
      }

      let score = hitProfiles.length * 6;
      if (hitProfiles.some((p) => p.matterId === primaryMatterId)) {
        score += 10;
      }
      for (const profile of hitProfiles) {
        for (const kw of profile.triggerKeywords) {
          const k = kw.toLowerCase().trim();
          const kCompact = k.replace(/\s+/g, '');
          if (kCompact.length >= 2 && (queryLower.includes(k) || queryCompact.includes(kCompact))) {
            score += kCompact.length >= 3 ? 1.5 : 0.8;
          }
        }
        if (profile.hasVideoCoverage && guide.video) {
          score += 0.25;
        }
      }
      profileScored.push({ guide, score });
    }

    if (profileScored.length > 0) {
      profileScored.sort((a, b) => b.score - a.score);
      const selected = profileScored.slice(0, maxGuides);
      const projectedResults = selected.map((entry) =>
        projectGuideForMatters(entry.guide, focusMatterIds)
      );
      return {
        guides: projectedResults.map((r) => r.guide),
        stats: combineScopingStats(projectedResults),
      };
    }

    // Fallback: only allow untagged custom guides (without matterProfiles) to match by query/docId
    const untaggedGuides = activeGuides.filter(
      (g) => !g.matterProfiles || g.matterProfiles.length === 0
    );
    if (untaggedGuides.length === 0) {
      return { guides: [] };
    }
    const legacyHits = matchGuidesLegacy(untaggedGuides, query, matchedDocIds, maxGuides);
    if (legacyHits.length === 0) {
      return { guides: [] };
    }
    const projectedResults = legacyHits.map((g) => projectGuideForMatters(g, []));
    return {
      guides: projectedResults.map((r) => r.guide),
      stats: combineScopingStats(projectedResults),
    };
  }

  const maxGuides = Math.max(1, options?.maxGuides ?? 2);
  const matched = matchGuidesLegacy(activeGuides, query, matchedDocIds, maxGuides);
  if (matched.length === 0) {
    return { guides: [] };
  }
  const results = matched.map((g) => projectGuideForMatters(g, []));
  return {
    guides: results.map((r) => r.guide),
    stats: combineScopingStats(results),
  };
}

/**
 * 根据学生提问、年级与命中制度 docId（以及可选聚焦事项 options）匹配并精准裁剪结构化办事导览卡。
 */
export function matchGuidesForQuery(
  guides: CampusProcessGuide[],
  query: string,
  cohort: string,
  matchedDocIds?: string[],
  options?: MatchGuidesOptions
): CampusProcessGuide[] {
  return matchGuidesWithStats(guides, query, cohort, matchedDocIds, options).guides;
}
