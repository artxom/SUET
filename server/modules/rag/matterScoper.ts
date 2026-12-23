import type {
  CampusProcessGuide,
  FocusTopic,
  PolicyChunk,
  PolicyDocument,
  RelatedMatterSuggestion,
  ScopingTrace,
  ScopingTracePrunedMatter,
  VerifiedQA,
} from '../../../shared/types.js';

export const CONFIDENCE_THRESHOLD = 0.34;

// Non-global regexes for stateless .test() checks.
// Strictly isolated per atomic matter to avoid cross-matter keyword pollution.
const SYNONYM_MAP: Array<[RegExp, string]> = [
  [/挂科|没过|重修/, '不及格 挂科'],
  [/贫困生|贫困补助|困难补助|特困/, '家庭经济困难 助学金 贫困生'],
  [/换专业|改专业/, '转专业'],
  [/生病|发烧|住院|看病|门诊/, '病假'],
  [/电锅|小太阳|热得快|吹风机|卷发棒|违章电器|大功率|电器/, '违章电器 大功率 宿舍 800W'],
  [/晚归|几点关门|断电|宵禁|门禁|熄灯/, '宿舍 门禁 熄灯 23:30'],
  [/医疗保险|看病报销|交医保|参保/, '医保 参保 缴费'],
  [/综测|评优|国奖|励志/, '奖学金 综合素质测评 综测'],
  // 大四材料与校园办事领域：严格按单一事项隔离同义扩写
  [/成绩单/, '成绩单 纸质成绩单 电子成绩单 杨浦图书馆 8楼 自助打印 教务系统'],
  [/绩点|gpa/i, '绩点 GPA'],
  [/成绩排名|专业排名|排名证明/, '成绩排名 排名证明 成绩排名个人证明 致远楼908 文文老师'],
  [/政审|政审表|政治审查/, '政审表 政审 电子版 纸质版 致远楼908 文文老师 盖章'],
  [/就业推荐表|毕业生推荐表|推荐表/, '就业推荐表 毕业生推荐表 招生就业 就业信息网 辅导员办公室'],
  [/三方协议|三方|就业协议/, '就业三方协议 三方协议 纸质版 电子版 二选一'],
  [
    /在读证明|学籍证明|在校证明|一网通办/,
    '在读证明 在校证明 一网通办 在读证明通用模板 个人邮箱 行政楼802 学生事务中心',
  ],
  [
    /学生证补办|补办学生证|学生证丢|学生证遗失|补办登记表|火车票优惠卡|优惠卡/,
    '学生证补办 补办登记表 火车票优惠卡 行政中心802 学术楼 30个工作日',
  ],
  [/注册章|注册盖章|学生证注册|桌台自助盖章/, '学生证注册章 注册章 桌台自助盖章 致远楼908'],
  [/录取名册|新生名册/, '本科录取新生名册 录取名册 学校公章 021-35303781'],
  [/致远楼|908|文文老师/, '致远楼908 文文老师'],
];

const STOP_WORDS = new Set([
  '请问', '一下', '怎么', '如何', '什么', '需要', '可以', '是不是', '有没有',
  '这个', '那个', '我们', '你们', '我的', '学校', '学院', '规定', '办法',
  '吗', '呢', '啊', '呀', '的', '了', '在', '和', '与', '对', '吗？', '？', '。',
]);

const GENERIC_HEADING_TERMS = new Set([
  '规定', '办法', '细则', '须知', '指南', '流程', '条件', '标准', '要求', '办理',
  '管理', '通知', '说明', '总则', '内容', '基本', '相关', '材料', '问题', '方式',
  '时间', '地点', '适用', '新版', '修订版', '大四', '本科生', '学生',
]);

const MULTI_MATTER_CONJUNCTION_REGEX =
  /和|以及|还有|同时|分别|顺便|还有就是|与|及|、|？.+？|\?.+\?/;

export interface ScoredChunk {
  chunk: PolicyChunk;
  score: number;
  exclusiveHits: number;
  directRawHits: number;
}

export function normalizeQuery(raw: string): string {
  let q = raw.toLowerCase().trim();
  for (const [pattern, replacement] of SYNONYM_MAP) {
    if (pattern.test(q)) {
      q = `${q} ${replacement}`;
    }
  }
  return q;
}

export function extractChineseNgrams(text: string): Set<string> {
  const cleaned = text.replace(/[^\u4e00-\u9fa5a-z0-9%]/gi, ' ').toLowerCase();
  const tokens = new Set<string>();

  for (const m of cleaned.matchAll(/[a-z0-9%]{2,}/g)) {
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

export function matchesCohort(targetCohorts: string[], studentCohort: string): boolean {
  if (!studentCohort) return true;
  if (targetCohorts.includes('全年级')) return true;
  return targetCohorts.includes(studentCohort);
}

export function scoreTextMatch(
  queryNorm: string,
  queryTokens: Set<string>,
  targetText: string,
  keywords: string[]
): number {
  const targetLower = targetText.toLowerCase();
  let score = 0;

  let kwHits = 0;
  for (const kw of keywords) {
    const k = kw.toLowerCase();
    if (k.length >= 2 && queryNorm.includes(k)) {
      kwHits += 1;
      score += k.length >= 3 ? 3.2 : 2.2;
    }
  }

  let tokenHits = 0;
  for (const tok of queryTokens) {
    if (targetLower.includes(tok)) {
      tokenHits += 1;
      score += tok.length >= 3 ? 1.4 : 0.75;
    }
  }

  if (kwHits === 0 && tokenHits < 2) {
    return 0;
  }

  const denom = Math.max(5.5, queryTokens.size * 0.65 + 4);
  const normalized = Math.min(0.99, score / denom);
  return Number(normalized.toFixed(3));
}

export function getChunkMatterId(chunk: PolicyChunk): string {
  const explicit = chunk.matterId?.trim();
  return explicit || chunk.id;
}

export function getChunkMatterTitle(chunk: PolicyChunk): string {
  const explicit = chunk.matterTitle?.trim();
  if (explicit) return explicit;
  const heading = (chunk.heading || '').trim();
  if (heading && heading.length <= 16) return heading;
  if (heading) return heading.replace(/[（(][^）)]*[）)]/g, '').trim().slice(0, 16) || heading.slice(0, 16);
  return chunk.clauseNumber || chunk.docTitle;
}

function compactLower(text: string): string {
  return (text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_，,。！？?!：:、；;（）()【】[\]《》“”"''`]+/g, '');
}

function extractCoreHeadingTerms(chunk: PolicyChunk): string[] {
  const raw = `${chunk.matterTitle ?? ''} ${chunk.heading ?? ''}`
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/[、，,。；;：:\-—/]+/g, ' ');
  const terms = new Set<string>();
  for (const part of raw.split(/\s+/)) {
    const cleaned = part.trim().toLowerCase();
    if (cleaned.length >= 2 && !GENERIC_HEADING_TERMS.has(cleaned)) {
      terms.add(cleaned);
    }
  }
  return Array.from(terms);
}

function countExclusiveAndRawHits(
  chunk: PolicyChunk,
  rawCompact: string,
  rewrittenCompact: string
): { exclusiveHits: number; directRawHits: number } {
  let exclusiveHits = 0;
  let directRawHits = 0;

  if (Array.isArray(chunk.exclusiveKeywords) && chunk.exclusiveKeywords.length > 0) {
    for (const kw of chunk.exclusiveKeywords) {
      const k = compactLower(kw);
      if (k.length < 2) continue;
      if (rawCompact.includes(k) || (rewrittenCompact && rewrittenCompact.includes(k))) {
        exclusiveHits += 1;
      }
    }
  }

  const coreTerms = extractCoreHeadingTerms(chunk);
  for (const term of coreTerms) {
    const t = compactLower(term);
    if (t.length < 2) continue;
    if (rawCompact.includes(t) || (rewrittenCompact && rewrittenCompact.includes(t))) {
      directRawHits += 1;
    }
  }

  // Fallback for chunks without explicit exclusiveKeywords: treat exact heading/matterTitle
  // match on raw query as a strong direct signal.
  if ((!chunk.exclusiveKeywords || chunk.exclusiveKeywords.length === 0) && directRawHits > 0) {
    exclusiveHits = directRawHits;
  }

  return { exclusiveHits, directRawHits };
}

export interface ScoreActiveChunksParams {
  activeDocs: PolicyDocument[];
  rawQuery: string;
  primaryNorm: string;
  primaryTokens: Set<string>;
  rewrittenQuery?: string;
  secondaryNorm?: string;
  secondaryTokens?: Set<string>;
  boostDocIds?: Set<string>;
  boostMatterIds?: Set<string>;
}

export function scoreActiveChunks(params: ScoreActiveChunksParams): ScoredChunk[] {
  const {
    activeDocs,
    rawQuery,
    primaryNorm,
    primaryTokens,
    rewrittenQuery,
    secondaryNorm,
    secondaryTokens,
    boostDocIds,
    boostMatterIds,
  } = params;

  const rawCompact = compactLower(rawQuery);
  const rewrittenCompact = rewrittenQuery ? compactLower(rewrittenQuery) : '';
  const scored: ScoredChunk[] = [];

  for (const doc of activeDocs) {
    const hasDocBoost = Boolean(boostDocIds?.has(doc.id));
    for (const chunk of doc.chunks) {
      const targetText = `${chunk.docTitle} ${chunk.matterTitle ?? ''} ${chunk.heading} ${chunk.content}`;
      const combinedKeywords = Array.from(
        new Set([...(chunk.keywords || []), ...(chunk.exclusiveKeywords || [])])
      );
      const origScore = scoreTextMatch(primaryNorm, primaryTokens, targetText, combinedKeywords);
      const altScore =
        secondaryNorm && secondaryTokens
          ? scoreTextMatch(secondaryNorm, secondaryTokens, targetText, combinedKeywords)
          : 0;
      let score = Math.max(origScore, altScore);

      const { exclusiveHits, directRawHits } = countExclusiveAndRawHits(
        chunk,
        rawCompact,
        rewrittenCompact
      );

      if (exclusiveHits > 0) {
        // Exclusive keywords explicitly naming this atomic matter clearly elevate it
        // above sibling chunks in the same document.
        const boost = Math.min(0.36, 0.24 + (exclusiveHits - 1) * 0.08);
        score = Math.min(0.99, Math.max(score + boost, 0.62));
      } else if (directRawHits > 0 && score > 0) {
        score = Math.min(0.99, score + 0.08);
      }

      const matterId = getChunkMatterId(chunk);
      const hasMatterBoost = Boolean(boostMatterIds?.has(matterId));
      if (hasMatterBoost) {
        score = Math.min(0.99, Math.max(score + 0.28, 0.58));
      } else if (hasDocBoost && score > 0) {
        score = Math.min(0.99, score + 0.14);
      }

      if (chunk.isGeneralContext && exclusiveHits === 0 && !hasMatterBoost) {
        // Demote general background context so concrete matters win focus cleanly.
        score = score * 0.65;
      }

      const finalScore = Number(Math.min(0.99, score).toFixed(3));
      if (finalScore > 0.15) {
        scored.push({
          chunk,
          score: finalScore,
          exclusiveHits,
          directRawHits,
        });
      }
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.exclusiveHits !== a.exclusiveHits) return b.exclusiveHits - a.exclusiveHits;
    return b.directRawHits - a.directRawHits;
  });

  return scored;
}

function detectExplicitMultiMatter(
  rawQuery: string,
  candidates: ScoredChunk[]
): ScoredChunk[] | null {
  if (!MULTI_MATTER_CONJUNCTION_REGEX.test(rawQuery)) {
    return null;
  }

  const nonGeneral = candidates.filter((c) => !c.chunk.isGeneralContext && c.score >= CONFIDENCE_THRESHOLD);
  if (nonGeneral.length < 2) return null;

  const topScore = nonGeneral[0].score;
  const selectedByMatter = new Map<string, ScoredChunk>();

  for (const item of nonGeneral) {
    const mid = getChunkMatterId(item.chunk);
    if (selectedByMatter.has(mid)) continue;

    const isDirectNamed = item.exclusiveHits >= 1 || item.directRawHits >= 1;
    const isStrongScore = item.score >= Math.max(0.45, topScore * 0.72);
    if (selectedByMatter.size === 0 || isDirectNamed || isStrongScore) {
      if (selectedByMatter.size === 0 || isDirectNamed) {
        selectedByMatter.set(mid, item);
      }
    }
    if (selectedByMatter.size >= 3) break;
  }

  if (selectedByMatter.size >= 2) {
    return Array.from(selectedByMatter.values());
  }
  return null;
}

/**
 * 真实跨事项歧义检测（用于在线模式下按需唤醒 LLM 语义路由，同时严格保护高置信单事项与显式双事项的 1-call 性能与单测）。
 */
export function isAmbiguousForRouter(rawQuery: string, scoredChunks: ScoredChunk[]): boolean {
  const nonGeneral = scoredChunks.filter(
    (c) => !c.chunk.isGeneralContext && c.score >= CONFIDENCE_THRESHOLD
  );
  if (nonGeneral.length < 2) return false;

  const top1 = nonGeneral[0];
  if (top1.exclusiveHits > 0) return false;
  if (detectExplicitMultiMatter(rawQuery, nonGeneral)) return false;

  const top1Matter = getChunkMatterId(top1.chunk);
  const runnerUp = nonGeneral.find((c) => getChunkMatterId(c.chunk) !== top1Matter);
  if (!runnerUp) return false;

  return Math.abs(top1.score - runnerUp.score) < 0.12;
}

function doesMatterHaveVideo(
  matterId: string,
  docId: string,
  guides: CampusProcessGuide[],
  cohort: string
): boolean {
  for (const guide of guides) {
    if (guide.status !== 'active') continue;
    if (!matchesCohort(guide.targetCohorts, cohort)) continue;
    if (!guide.video || guide.video.deliveryStatus === 'archived_pending') continue;

    if (guide.matterProfiles && guide.matterProfiles.length > 0) {
      const profile = guide.matterProfiles.find((p) => p.matterId === matterId);
      if (profile) {
        return profile.hasVideoCoverage !== false;
      }
    } else if (guide.docId && guide.docId === docId) {
      return true;
    }
  }
  return false;
}

function shouldAttachGeneralContext(
  keptChunks: ScoredChunk[],
  generalChunk: PolicyChunk
): boolean {
  if (keptChunks.some((k) => k.chunk.id === generalChunk.id)) return false;
  for (const item of keptChunks) {
    const text = item.chunk.content;
    const mentionsOffice = /致远楼\s*908|辅导员办公室|文文老师/.test(text);
    const selfService = /无需找辅导员|自助打印|自助盖章|桌台自助/.test(text);
    const alreadyHasHours = /周二|周四/.test(text);
    if (mentionsOffice && !selfService && !alreadyHasHours) {
      return true;
    }
  }
  return false;
}

export interface ScopeRetrievalParams {
  rawQuery: string;
  rewrittenQuery?: string;
  scoredChunks: ScoredChunk[];
  activeDocs: PolicyDocument[];
  guides: CampusProcessGuide[];
  cohort: string;
  routerFocusMatterIds?: string[];
  routerIntentSummary?: string;
  scopingMode: 'llm_semantic' | 'offline_heuristic';
}

export interface ScopeRetrievalResult {
  keptChunks: ScoredChunk[];
  focusMatterIds: string[];
  focusTopic: FocusTopic;
  relatedMatters: RelatedMatterSuggestion[];
  scopingTrace: ScopingTrace;
  bestScore: number;
}

/**
 * 核心单事项聚焦与同文档兄弟事项剥离引擎：
 * - 单事项提问强锁 1 个主事项，严格过滤同文档兄弟事项；
 * - 显式多事项并列提问保留被点名的 2-3 个事项；
 * - 将同文档未展开的兄弟事项整理为轻量 RelatedMatterSuggestion 胶囊，并输出完整 ScopingTrace 诊断。
 */
export function scopeRetrievalResults(params: ScopeRetrievalParams): ScopeRetrievalResult {
  const {
    rawQuery,
    rewrittenQuery,
    scoredChunks,
    activeDocs,
    guides,
    cohort,
    routerFocusMatterIds,
    routerIntentSummary,
    scopingMode,
  } = params;

  const scoreByChunkId = new Map<string, ScoredChunk>();
  for (const sc of scoredChunks) {
    scoreByChunkId.set(sc.chunk.id, sc);
  }

  const allActiveChunks: PolicyChunk[] = activeDocs.flatMap((d) => d.chunks);

  // 1. 决定聚焦事项（优先采纳在线语义路由锁定的合法 matterId，否则走启发式聚焦）
  let keptChunks: ScoredChunk[] = [];
  let intentType: FocusTopic['intentType'] = 'single_matter';
  let effectiveScopingMode: 'llm_semantic' | 'offline_heuristic' = scopingMode;

  const validRouterMatters = (routerFocusMatterIds ?? []).filter((mid) =>
    allActiveChunks.some((c) => getChunkMatterId(c) === mid)
  );

  if (validRouterMatters.length > 0) {
    const selectedMatters = validRouterMatters.slice(0, 2);
    intentType = selectedMatters.length > 1 ? 'multi_matter_explicit' : 'single_matter';
    effectiveScopingMode = 'llm_semantic';
    for (const mid of selectedMatters) {
      const matched = scoredChunks.find((sc) => getChunkMatterId(sc.chunk) === mid);
      if (matched) {
        keptChunks.push(matched);
      } else {
        const rawChunk = allActiveChunks.find((c) => getChunkMatterId(c) === mid);
        if (rawChunk) {
          keptChunks.push({
            chunk: rawChunk,
            score: Math.max(0.55, scoredChunks[0]?.score ?? 0.55),
            exclusiveHits: 0,
            directRawHits: 0,
          });
        }
      }
    }
  } else {
    const nonGeneralQualified = scoredChunks.filter(
      (sc) => !sc.chunk.isGeneralContext && sc.score >= CONFIDENCE_THRESHOLD
    );
    const pool = nonGeneralQualified.length > 0 ? nonGeneralQualified : scoredChunks;
    const explicitMulti = detectExplicitMultiMatter(rawQuery, pool);

    if (explicitMulti && explicitMulti.length >= 2) {
      keptChunks = explicitMulti;
      intentType = 'multi_matter_explicit';
    } else if (pool.length > 0) {
      const primary = pool[0];
      const primaryMatterId = getChunkMatterId(primary.chunk);
      keptChunks = pool.filter((sc) => getChunkMatterId(sc.chunk) === primaryMatterId).slice(0, 2);
      intentType = primary.chunk.isGeneralContext ? 'policy_qa' : 'single_matter';
    }
  }

  // 安全兜底（理论上调用方已过 CONFIDENCE_THRESHOLD 检查）
  if (keptChunks.length === 0 && scoredChunks.length > 0) {
    keptChunks = [scoredChunks[0]];
  }

  const primaryItem = keptChunks[0];
  const primaryChunk = primaryItem.chunk;
  const primaryDoc = activeDocs.find((d) => d.id === primaryChunk.docId);

  // 2. 条件附带同文档通用办公背景条款（仅当主事项依赖辅导员办公室但自身未标明集中时段时）
  let includedGeneralContext = false;
  if (primaryDoc) {
    const generalChunk = primaryDoc.chunks.find((c) => c.isGeneralContext);
    if (generalChunk && shouldAttachGeneralContext(keptChunks, generalChunk)) {
      const existingScored = scoreByChunkId.get(generalChunk.id);
      keptChunks.push(
        existingScored ?? {
          chunk: generalChunk,
          score: Number(Math.max(0.35, primaryItem.score - 0.15).toFixed(3)),
          exclusiveHits: 0,
          directRawHits: 0,
        }
      );
      includedGeneralContext = true;
    }
  }

  const keptChunkIdSet = new Set(keptChunks.map((k) => k.chunk.id));
  const focusMatterIds = Array.from(
    new Set(
      keptChunks
        .filter((k) => !k.chunk.isGeneralContext || keptChunks.length === 1)
        .map((k) => getChunkMatterId(k.chunk))
    )
  );
  const focusMatterIdSet = new Set(focusMatterIds);

  // 3. 构造聚焦主题 FocusTopic
  const nonGeneralKept = keptChunks.filter((k) => !k.chunk.isGeneralContext);
  const titleParts = (nonGeneralKept.length > 0 ? nonGeneralKept : keptChunks).map((k) =>
    getChunkMatterTitle(k.chunk)
  );
  const uniqueTitles = Array.from(new Set(titleParts));
  const focusTitle =
    uniqueTitles.length > 1 ? uniqueTitles.join('与') : uniqueTitles[0] || primaryChunk.heading;

  const focusTopic: FocusTopic = {
    matterId: focusMatterIds[0] || getChunkMatterId(primaryChunk),
    title: focusTitle,
    docId: primaryChunk.docId,
    docTitle: primaryChunk.docTitle,
    clauseNumber:
      keptChunks.length === 1
        ? primaryChunk.clauseNumber
        : keptChunks.map((k) => k.chunk.clauseNumber).join('、'),
    intentType,
    scopingSource: effectiveScopingMode,
    includedGeneralContext: includedGeneralContext || undefined,
  };

  // 4. 识别并剥离同文档兄弟事项（输出 prunedSiblingMatters + relatedMatters 轻胶囊）
  const prunedSiblingMatters: ScopingTracePrunedMatter[] = [];
  const prunedSeen = new Set<string>();
  const sameDocSiblings: Array<{ chunk: PolicyChunk; retrievedScore: number; docOrder: number }> = [];

  if (primaryDoc) {
    primaryDoc.chunks.forEach((chunk, idx) => {
      if (chunk.isGeneralContext) return;
      const mid = getChunkMatterId(chunk);
      if (focusMatterIdSet.has(mid) || keptChunkIdSet.has(chunk.id)) return;
      const scoredHit = scoreByChunkId.get(chunk.id);
      sameDocSiblings.push({
        chunk,
        retrievedScore: scoredHit?.score ?? 0,
        docOrder: idx,
      });
    });
  }

  // 优先按“曾被召回但被聚焦裁剪”排序，再按同文档自然顺序排序
  sameDocSiblings.sort((a, b) => {
    if (b.retrievedScore !== a.retrievedScore) return b.retrievedScore - a.retrievedScore;
    return a.docOrder - b.docOrder;
  });

  const relatedMatters: RelatedMatterSuggestion[] = [];
  const relatedMatterIdSet = new Set<string>();

  for (const sib of sameDocSiblings) {
    const mid = getChunkMatterId(sib.chunk);
    const title = getChunkMatterTitle(sib.chunk);
    if (!prunedSeen.has(mid)) {
      prunedSeen.add(mid);
      prunedSiblingMatters.push({
        matterId: mid,
        title,
        clauseNumber: sib.chunk.clauseNumber,
        reason:
          sib.retrievedScore >= CONFIDENCE_THRESHOLD
            ? `同文档次高分兄弟事项（匹配度 ${Math.round(sib.retrievedScore * 100)}%），已从正文隔离并转入底部相关事项`
            : '同文档其他办理事项，已从正文隔离并按需转为底部相关事项轻胶囊',
      });
    }

    if (!relatedMatterIdSet.has(mid) && relatedMatters.length < 4) {
      relatedMatterIdSet.add(mid);
      relatedMatters.push({
        id: `rel-${mid}`,
        matterId: mid,
        label: title,
        prompt: sib.chunk.followUpQuestion?.trim() || `${title}怎么办理？`,
        docId: sib.chunk.docId,
        docTitle: sib.chunk.docTitle,
        clauseNumber: sib.chunk.clauseNumber,
        relation: 'same_document',
        hasVideo: doesMatterHaveVideo(mid, sib.chunk.docId, guides, cohort),
      });
    }
  }

  // 同时记录被剪枝的跨文档高分候选干扰项（仅写入调试 scopingTrace，不污染相关事项）
  for (const sc of scoredChunks) {
    if (keptChunkIdSet.has(sc.chunk.id) || sc.chunk.docId === primaryChunk.docId) continue;
    if (sc.score < CONFIDENCE_THRESHOLD) continue;
    const mid = getChunkMatterId(sc.chunk);
    if (prunedSeen.has(mid)) continue;
    prunedSeen.add(mid);
    prunedSiblingMatters.push({
      matterId: mid,
      title: getChunkMatterTitle(sc.chunk),
      clauseNumber: sc.chunk.clauseNumber,
      reason: `跨文档低优先级干扰项（《${sc.chunk.docTitle}》${Math.round(sc.score * 100)}%），已聚焦屏蔽`,
    });
  }

  const intentSummary =
    routerIntentSummary?.trim() ||
    (intentType === 'multi_matter_explicit'
      ? `并列咨询：${focusTitle}`
      : `单事项聚焦：${focusTitle}`);

  const scopingTrace: ScopingTrace = {
    rawQuery,
    rewrittenQuery: rewrittenQuery?.trim() || undefined,
    intentSummary,
    focusMatterId: focusTopic.matterId,
    focusMatterTitle: focusTopic.title,
    candidateChunkCount: scoredChunks.length,
    keptChunkIds: keptChunks.map((k) => k.chunk.id),
    prunedSiblingMatters,
    scopingMode: effectiveScopingMode,
  };

  return {
    keptChunks,
    focusMatterIds,
    focusTopic,
    relatedMatters,
    scopingTrace,
    bestScore: primaryItem.score,
  };
}

/**
 * 人工核准 QA 命中时的轻量聚焦与相关事项上下文构建（绝不改写 qa.answer，也不生成伪思考链）。
 */
export function buildVerifiedQAScopingContext(params: {
  rawQuery: string;
  qa: VerifiedQA;
  sourceDoc?: PolicyDocument;
  matchedChunks: PolicyChunk[];
  guides: CampusProcessGuide[];
  cohort: string;
}): {
  focusTopic: FocusTopic;
  relatedMatters: RelatedMatterSuggestion[];
  scopingTrace: ScopingTrace;
  focusMatterIds: string[];
} {
  const { rawQuery, qa, sourceDoc, matchedChunks, guides, cohort } = params;
  const primaryChunk = matchedChunks[0];
  const focusMatterIds = matchedChunks
    .filter((c) => !c.isGeneralContext)
    .map((c) => getChunkMatterId(c));
  const primaryMatterId = focusMatterIds[0] || qa.id;
  const focusTitle = primaryChunk ? getChunkMatterTitle(primaryChunk) : qa.question.slice(0, 18);

  const focusTopic: FocusTopic = {
    matterId: primaryMatterId,
    title: focusTitle,
    docId: qa.docId,
    docTitle: qa.docTitle,
    clauseNumber: primaryChunk?.clauseNumber || qa.clauseNumber,
    intentType: 'verified_qa',
    scopingSource: 'verified_qa',
  };

  const keptIds = new Set(matchedChunks.map((c) => c.id));
  const focusIdSet = new Set(focusMatterIds);
  const relatedMatters: RelatedMatterSuggestion[] = [];
  const prunedSiblingMatters: ScopingTracePrunedMatter[] = [];

  if (sourceDoc) {
    for (const chunk of sourceDoc.chunks) {
      if (chunk.isGeneralContext || keptIds.has(chunk.id)) continue;
      const mid = getChunkMatterId(chunk);
      if (focusIdSet.has(mid)) continue;
      const title = getChunkMatterTitle(chunk);
      prunedSiblingMatters.push({
        matterId: mid,
        title,
        clauseNumber: chunk.clauseNumber,
        reason: '人工核准 QA 命中同文档其他条款，转入底部相关事项按需追问',
      });
      if (relatedMatters.length < 3) {
        relatedMatters.push({
          id: `rel-${mid}`,
          matterId: mid,
          label: title,
          prompt: chunk.followUpQuestion?.trim() || `${title}怎么办理？`,
          docId: chunk.docId,
          docTitle: chunk.docTitle,
          clauseNumber: chunk.clauseNumber,
          relation: 'same_document',
          hasVideo: doesMatterHaveVideo(mid, chunk.docId, guides, cohort),
        });
      }
    }
  }

  const scopingTrace: ScopingTrace = {
    rawQuery,
    intentSummary: `命中人工核准标准答复：${focusTitle}`,
    focusMatterId: primaryMatterId,
    focusMatterTitle: focusTitle,
    candidateChunkCount: sourceDoc?.chunks.length ?? 1,
    keptChunkIds: matchedChunks.map((c) => c.id),
    prunedSiblingMatters,
    scopingMode: 'verified_qa',
  };

  return {
    focusTopic,
    relatedMatters,
    scopingTrace,
    focusMatterIds,
  };
}
