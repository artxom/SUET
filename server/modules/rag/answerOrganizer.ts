import type {
  AnswerHighlights,
  AnswerMapHighlight,
  AnswerVideoHighlight,
  CampusMapNode,
  CampusProcessGuide,
  Citation,
  CollegeConfig,
  ExpiredDocNotice,
  FocusTopic,
  FormSchema,
  MaterialCheckItem,
  MatterQuickFact,
  PolicyChunk,
  ScopingTrace,
  StructuredAnswer,
  StructuredAnswerStep,
} from '../../../shared/types.js';
import { getChunkMatterTitle } from './matterScoper.js';

const PHONE_REGEX = /(?:0\d{2,3}-\d{7,8}|1[3-9]\d{9})/;
const URL_REGEX = /https?:\/\/[^\s)）]+/i;

function enrichQuickFactAction(fact: MatterQuickFact, idx: number): MatterQuickFact {
  const id = fact.id?.trim() || `qf-${idx + 1}`;
  if (fact.actionType && fact.actionValue) {
    return { ...fact, id };
  }

  const phoneMatch = fact.value.match(PHONE_REGEX);
  if (phoneMatch && (fact.kind === 'contact' || /电话|热线|联系/.test(fact.label))) {
    return {
      ...fact,
      id,
      actionType: 'tel',
      actionValue: phoneMatch[0],
    };
  }

  const urlMatch = fact.value.match(URL_REGEX);
  if (urlMatch) {
    return {
      ...fact,
      id,
      actionType: 'link',
      actionValue: urlMatch[0],
    };
  }

  if (fact.kind === 'location' || fact.kind === 'online' || fact.kind === 'contact') {
    return {
      ...fact,
      id,
      actionType: 'copy',
      actionValue: fact.value,
    };
  }

  return { ...fact, id };
}

function extractFallbackQuickFactsFromChunks(
  chunks: PolicyChunk[],
  primaryGuide?: CampusProcessGuide
): MatterQuickFact[] {
  const facts: MatterQuickFact[] = [];
  const combinedText = chunks.map((c) => c.content).join('\n');

  if (primaryGuide?.mapNodes && primaryGuide.mapNodes.length > 0) {
    const offlineNodes = primaryGuide.mapNodes.filter((n) => n.role !== 'online');
    const onlineNodes = primaryGuide.mapNodes.filter((n) => n.role === 'online');
    if (onlineNodes.length > 0) {
      facts.push({
        label: '线上入口',
        value: onlineNodes.map((n) => n.name).join(' / '),
        kind: 'online',
      });
    }
    if (offlineNodes.length > 0) {
      facts.push({
        label: '办理地点',
        value: offlineNodes.map((n) => n.name).join(' → '),
        kind: 'location',
        emphasis: true,
      });
    }
  } else {
    const locMatch = combinedText.match(
      /(杨浦图书馆\s*8\s*楼|长阳校区行政中心\s*802\s*室|行政楼\s*802|致远楼\s*908|学术楼一楼大厅[^，。；]*|学院学工办)/
    );
    if (locMatch?.[1]) {
      facts.push({
        label: '办理地点',
        value: locMatch[1].trim(),
        kind: 'location',
        emphasis: true,
      });
    }
    const onlineMatch = combinedText.match(/(一网通办[^\s，。；]*|教务系统|就业信息网)/);
    if (onlineMatch?.[1]) {
      facts.push({
        label: '线上入口',
        value: onlineMatch[1].trim(),
        kind: 'online',
      });
    }
  }

  if (primaryGuide?.serviceHours) {
    facts.push({
      label: '办理时段',
      value: primaryGuide.serviceHours,
      kind: 'hours',
    });
  } else {
    const deadlineMatch = combinedText.match(
      /(每周二[、,]周四下午[^。；]*|9月\d+日至\d+月\d+日|返校后\s*24\s*小时内|30\s*个工作日|23:30[^，。；]*)/
    );
    if (deadlineMatch?.[1]) {
      facts.push({
        label: '时间节点',
        value: deadlineMatch[1].trim(),
        kind: 'deadline',
        emphasis: true,
      });
    }
  }

  if (primaryGuide?.contactInfo) {
    facts.push({
      label: '经办联系',
      value: primaryGuide.contactInfo,
      kind: 'contact',
    });
  } else {
    const phoneMatch = combinedText.match(PHONE_REGEX);
    if (phoneMatch?.[0]) {
      facts.push({
        label: '咨询电话',
        value: phoneMatch[0],
        kind: 'contact',
      });
    }
  }

  return facts;
}

function buildCampusLabel(nodes: CampusMapNode[], fallbackCampus?: string): string {
  const campuses = Array.from(
    new Set(nodes.map((n) => (n.campus || '').trim()).filter(Boolean))
  );
  if (campuses.length === 0) return fallbackCampus || '校园办事路线';
  if (campuses.length === 1) return campuses[0];
  if (campuses.includes('杨浦校区') && campuses.includes('临港校区')) {
    return '杨浦 / 临港双校区';
  }
  return campuses.join(' · ');
}

function buildRouteSummary(nodes: CampusMapNode[]): string {
  return nodes
    .map((n) => n.name.replace(/（[^）]{8,}）/g, '').trim())
    .filter(Boolean)
    .join(' → ');
}

/**
 * 组装「亮点在上」区块：精准单事项视频（含片段起止秒数）+ 裁剪后校园地图 + 2-4 条速览事实。
 */
export function buildAnswerHighlights(params: {
  focusTopic: FocusTopic;
  keptChunks: PolicyChunk[];
  scopedGuides: CampusProcessGuide[];
  college?: CollegeConfig;
}): AnswerHighlights | undefined {
  const { focusTopic, keptChunks, scopedGuides } = params;
  const primaryGuide = scopedGuides[0];
  const nonGeneralChunks = keptChunks.filter((c) => !c.isGeneralContext);
  const factSourceChunks = nonGeneralChunks.length > 0 ? nonGeneralChunks : keptChunks;

  // 1. 收集并去重 QuickFacts（优先使用原子事项显式配置，不足时从裁剪导览/原文补充，上限 4 条）
  const rawFacts: MatterQuickFact[] = [];
  for (const chunk of factSourceChunks) {
    if (Array.isArray(chunk.quickFacts) && chunk.quickFacts.length > 0) {
      rawFacts.push(...chunk.quickFacts);
    }
  }

  if (rawFacts.length < 2) {
    rawFacts.push(...extractFallbackQuickFactsFromChunks(factSourceChunks, primaryGuide));
  }

  const dedupedFacts: MatterQuickFact[] = [];
  const seenLabels = new Set<string>();
  const seenValues = new Set<string>();
  for (const fact of rawFacts) {
    const labelKey = fact.label.trim();
    const valKey = fact.value.trim();
    if (!labelKey || !valKey) continue;
    if (seenLabels.has(labelKey) || seenValues.has(valKey)) continue;
    seenLabels.add(labelKey);
    seenValues.add(valKey);
    dedupedFacts.push(enrichQuickFactAction(fact, dedupedFacts.length));
    if (dedupedFacts.length >= 4) break;
  }

  // 2. 精准视频亮点（仅使用未被裁剪剥离且非待推送留档态的视频）
  let videoHighlight: AnswerVideoHighlight | undefined;
  const videoGuide = scopedGuides.find(
    (g) => g.video && g.video.deliveryStatus !== 'archived_pending'
  );
  if (videoGuide?.video) {
    const v = videoGuide.video;
    videoHighlight = {
      guideId: videoGuide.id,
      guideTitle: videoGuide.scopedMatterTitle || videoGuide.title,
      subtitle: v.focusChapterLabel || videoGuide.subtitle,
      asset: v,
      focusStartSec: v.focusStartSec,
      focusEndSec: v.focusEndSec,
      focusChapterLabel: v.focusChapterLabel,
    };
  }

  // 3. 精准地图亮点（仅含单事项裁剪后的节点，且排除空节点）
  let mapHighlight: AnswerMapHighlight | undefined;
  const mapGuide = scopedGuides.find((g) => Array.isArray(g.mapNodes) && g.mapNodes.length > 0);
  if (mapGuide && mapGuide.mapNodes.length > 0) {
    mapHighlight = {
      guideId: mapGuide.id,
      guideTitle: mapGuide.scopedMatterTitle || mapGuide.title,
      campusLabel: buildCampusLabel(mapGuide.mapNodes, mapGuide.campus),
      routeSummary: buildRouteSummary(mapGuide.mapNodes),
      nodes: mapGuide.mapNodes,
    };
  }

  if (!videoHighlight && !mapHighlight && dedupedFacts.length === 0) {
    return undefined;
  }

  return {
    focusTopic: focusTopic.title,
    video: videoHighlight,
    map: mapHighlight,
    quickFacts: dedupedFacts,
    serviceHours: primaryGuide?.serviceHours,
    contactInfo: primaryGuide?.contactInfo,
  };
}

function extractInlineNotes(chunks: PolicyChunk[], scopedGuides: CampusProcessGuide[]): string[] {
  const notes: string[] = [];
  const seen = new Set<string>();

  const pushNote = (raw: string) => {
    const cleaned = raw.replace(/^【注】\s*/, '').trim();
    if (!cleaned || cleaned.length < 4) return;
    const key = cleaned.replace(/[。！!.，,\s]+/g, '');
    if (seen.has(key)) return;
    seen.add(key);
    notes.push(cleaned);
  };

  for (const chunk of chunks) {
    const matches = chunk.content.matchAll(/【注】([^。\n]+。?)/g);
    for (const m of matches) {
      if (m[1]) pushNote(m[1]);
    }
  }

  for (const g of scopedGuides) {
    for (const w of g.importantWarnings || []) {
      pushNote(w);
    }
  }

  return notes.slice(0, 4);
}

const LEADING_STEP_INDEX_REGEX = /^(?:[①②③④⑤⑥⑦⑧⑨⑩]|\d+[.、）)])\s*/;

const GENERIC_STEP_TITLE_REGEX =
  /^(?:(?:步骤|要点|建议|事项|条目|第)\s*[\d一二三四五六七八九十百]+(?:\s*[步条项点])?|step\s*\d+)$/i;

const LEADING_GENERIC_STEP_PREFIX_REGEX =
  /^(?:(?:步骤|要点)\s*\d+|第\s*[\d一二三四五六七八九十]+\s*步|step\s*\d+)\s*[：:、—–-]\s*/i;

const STANDARD_STRUCTURED_HEADING_REGEX =
  /^(?:办理步骤|操作步骤|办理流程|流程|核心结论|结论|所需材料|必备材料|办理要点|要点|建议要点)[：:]?$/;

const NOTES_SECTION_HEADING_REGEX = /^(?:注意事项|重要提醒|温馨提示|提醒|备注)[：:]?$/;

const PROCEDURAL_CLAUSE_HINT_REGEX = /流程|步骤|登录|提交|领取|盖章|审核|打印|申请|办理/;

export function isGenericStepTitle(title: string): boolean {
  return GENERIC_STEP_TITLE_REGEX.test(title.trim());
}

/**
 * 查找用于切分“短标题：详情”的安全冒号位置：
 * 忽略 URL（https://）、时刻/比例（23:30、1:2）、未闭合括号内冒号及跨句文本。
 */
function findSafeColonIndex(text: string, maxIndex = 28): number {
  const limit = Math.min(text.length, maxIndex + 1);
  for (let i = 0; i < limit; i += 1) {
    const ch = text[i];
    if (ch !== '：' && ch !== ':') continue;
    if (i <= 1) continue;
    if (ch === ':' && text.slice(i, i + 3) === '://') continue;
    if (ch === ':' && /\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? '')) continue;
    const prefix = text.slice(0, i);
    if (/[。！？!?；;]/.test(prefix)) return -1;
    const openParens = (prefix.match(/[（(【「《]/g) || []).length;
    const closeParens = (prefix.match(/[）)】」》]/g) || []).length;
    if (openParens > closeParens) continue;
    if (!text.slice(i + 1).trim()) return -1;
    return i;
  }
  return -1;
}

/**
 * 将单条列表文本解析为结构化步骤：
 * 仅在存在明确加粗小标题或安全冒号前缀时提取 title；无独立小标题时置 title=""，绝不合成“步骤 5”或“要点 1”。
 */
function parseListItemToStep(body: string, stepNo: number): StructuredAnswerStep {
  const trimmed = body.trim();

  // 1. 识别行首加粗小标题（要求与正文之间有冒号、破折号、空白分隔，或整行即加粗小标题，防止误拆行首加粗日期/名词）
  const boldMatch = trimmed.match(/^\*\*([^*\n]{2,38})\*\*(.*)$/);
  if (boldMatch) {
    const rawTitle = boldMatch[1].trim();
    const afterBold = boldMatch[2];
    const titleEndsWithSep = /[：:—–-]$/.test(rawTitle);
    const afterStartsWithSep = /^[：:\s—–-]/.test(afterBold);
    const isStandaloneBold = afterBold.trim().length === 0;

    if (titleEndsWithSep || afterStartsWithSep || isStandaloneBold) {
      const cleanedTitle = rawTitle
        .replace(LEADING_STEP_INDEX_REGEX, '')
        .replace(LEADING_GENERIC_STEP_PREFIX_REGEX, '')
        .replace(/[：:、—–-]+$/, '')
        .trim();
      const cleanedDetail = afterBold.replace(/^[：:\s—–-]+/, '').trim();

      if (cleanedTitle && !GENERIC_STEP_TITLE_REGEX.test(cleanedTitle)) {
        return {
          stepNo,
          title: cleanedTitle,
          detail: cleanedDetail || undefined,
        };
      }
      if (cleanedDetail) {
        return {
          stepNo,
          title: '',
          detail: cleanedDetail,
        };
      }
    }
  }

  // 2. 识别安全冒号分隔的短标题（过滤 23:30、https:// 与括号内冒号）
  const colonIdx = findSafeColonIndex(trimmed, 28);
  if (colonIdx > 1) {
    const candidateTitle = trimmed
      .slice(0, colonIdx)
      .replace(/\*\*/g, '')
      .replace(LEADING_STEP_INDEX_REGEX, '')
      .trim();
    const detail = trimmed.slice(colonIdx + 1).trim();
    if (candidateTitle && !GENERIC_STEP_TITLE_REGEX.test(candidateTitle)) {
      return {
        stepNo,
        title: candidateTitle,
        detail,
      };
    }
    if (detail) {
      return {
        stepNo,
        title: '',
        detail,
      };
    }
  }

  // 3. 纯正文条目：不合成“步骤 N”占位标题，由前端直接对齐序号渲染正文
  return {
    stepNo,
    title: '',
    detail: trimmed,
  };
}

function parseStepsFromClauseText(content: string): {
  steps: StructuredAnswerStep[];
  isNumbered: boolean;
} {
  const cleaned = content.replace(/【注】[^。\n]+。?/g, '').trim();
  const steps: StructuredAnswerStep[] = [];

  // 1. 尝试识别 ①②③ 或 1. 2. 3. 序号步骤（消费前导分号/句号/冒号/换行，避免残留标点影响分段）
  const numberedParts = cleaned
    .split(/(?:^|[；;。：\n]\s*)(?=(?:[①②③④⑤⑥⑦⑧⑨⑩]|\d+[.、）)]\s*))/)
    .map((s) => s.trim())
    .filter((s) => LEADING_STEP_INDEX_REGEX.test(s));

  if (numberedParts.length >= 2) {
    numberedParts.forEach((part, idx) => {
      const stripped = part
        .replace(LEADING_STEP_INDEX_REGEX, '')
        .replace(/[；;]+$/, '')
        .trim();
      if (!stripped) return;
      steps.push(parseListItemToStep(stripped, idx + 1));
    });
    return { steps, isNumbered: true };
  }

  // 2. 按句号/分号拆分为紧凑要点（<= 4 条），同时剥离句首可能残留的序号前缀（不合成“要点 N”占位标题）
  const sentences = cleaned
    .split(/[。；;\n]+/)
    .map((s) => s.replace(LEADING_STEP_INDEX_REGEX, '').trim())
    .filter((s) => s.length >= 6);

  if (sentences.length >= 2) {
    sentences.slice(0, 4).forEach((sent, idx) => {
      steps.push(parseListItemToStep(sent, idx + 1));
    });
  }

  return { steps, isNumbered: false };
}

function buildOnlineEntry(chunks: PolicyChunk[], quickFacts?: MatterQuickFact[]): string | undefined {
  // 顶部 Quick Facts 已包含线上入口时不再重复输出 onlineEntry，避免移动端重复占位
  if (quickFacts?.some((f) => f.kind === 'online' && f.value.trim())) {
    return undefined;
  }
  const text = chunks.map((c) => c.content).join('\n');
  const pathMatch = text.match(/(?:线上路径|办理入口)[：:]\s*([^。\n]+)/);
  if (pathMatch?.[1]) return pathMatch[1].trim();
  return undefined;
}

/**
 * 离线 Fallback 模式下生成干净的 StructuredAnswer 与紧凑 Markdown 正文（零文字墙，保留全部关键数字/地点）。
 */
export function synthesizeOfflineStructuredAndMarkdown(params: {
  cohort: string;
  focusTopic: FocusTopic;
  keptChunks: PolicyChunk[];
  citations: Citation[];
  scopedGuides: CampusProcessGuide[];
  highlights?: AnswerHighlights;
  suggestedForm?: FormSchema;
}): { structuredAnswer: StructuredAnswer; markdownAnswer: string } {
  const { focusTopic, keptChunks, citations, scopedGuides, highlights, suggestedForm } = params;
  const nonGeneralChunks = keptChunks.filter((c) => !c.isGeneralContext);
  const primaryChunks = nonGeneralChunks.length > 0 ? nonGeneralChunks : keptChunks;
  const primaryGuide = scopedGuides[0];

  // 1. 一句话核心结论
  const conclusionParts = primaryChunks.map((chunk, idx) => {
    const refTag = `[引用${idx + 1}]`;
    if (chunk.directConclusion?.trim()) {
      const c = chunk.directConclusion.trim();
      return c.includes('[引用') ? c : `${c}${refTag}`;
    }
    const firstSent =
      chunk.content
        .replace(/【注】[^。\n]+。?/g, '')
        .split(/[。\n]/)[0]
        ?.trim() || chunk.content.slice(0, 90);
    return `${firstSent}。${refTag}`;
  });
  const summary =
    conclusionParts.length > 1
      ? conclusionParts.join(' ')
      : conclusionParts[0] || `关于「${focusTopic.title}」的现行规定如下。`;

  // 2. 紧凑步骤（优先使用已按单事项裁剪好的导览步骤；无导览步骤则从命中条款解析）
  let steps: StructuredAnswerStep[] = [];
  let stepsLabel: string | undefined;
  let stepsUnit: string | undefined;
  if (primaryGuide && primaryGuide.steps.length > 0 && focusTopic.intentType !== 'multi_matter_explicit') {
    steps = primaryGuide.steps.map((s, idx) => ({
      stepNo: s.stepNo || idx + 1,
      title: s.title,
      detail: s.description,
      location: s.location,
      channel: s.channel,
      durationHint: s.durationHint,
    }));
    stepsLabel = '办理步骤';
    stepsUnit = '步';
  } else if (primaryGuide && primaryGuide.steps.length > 0 && primaryChunks.length <= 2) {
    steps = primaryGuide.steps.map((s, idx) => ({
      stepNo: s.stepNo || idx + 1,
      title: s.title,
      detail: s.description,
      location: s.location,
      channel: s.channel,
      durationHint: s.durationHint,
    }));
    stepsLabel = '办理步骤';
    stepsUnit = '步';
  } else {
    let anyNumberedProcedural = false;
    for (const chunk of primaryChunks) {
      const parsed = parseStepsFromClauseText(chunk.content);
      if (parsed.steps.length > 0) {
        if (parsed.isNumbered && PROCEDURAL_CLAUSE_HINT_REGEX.test(chunk.content)) {
          anyNumberedProcedural = true;
        }
        steps.push(...parsed.steps);
      } else {
        steps.push({
          stepNo: steps.length + 1,
          title: getChunkMatterTitle(chunk),
          detail: chunk.content,
        });
      }
    }
    steps = steps.map((s, idx) => ({ ...s, stepNo: idx + 1 }));
    if (steps.length > 0) {
      stepsLabel = anyNumberedProcedural ? '办理步骤' : '核心要点';
      stepsUnit = anyNumberedProcedural ? '步' : '条';
    }
  }

  // 3. 精简材料清单（来自已裁剪的导览）
  const materials: MaterialCheckItem[] | undefined =
    primaryGuide && primaryGuide.materials.length > 0 ? primaryGuide.materials : undefined;

  // 4. 注意事项（前端默认折叠）
  const notes = extractInlineNotes(keptChunks, scopedGuides);
  const onlineEntry = buildOnlineEntry(primaryChunks, highlights?.quickFacts);

  const structuredAnswer: StructuredAnswer = {
    summary,
    steps: steps.length > 0 ? steps : undefined,
    stepsLabel: steps.length > 0 ? stepsLabel : undefined,
    stepsUnit: steps.length > 0 ? stepsUnit : undefined,
    materials,
    notes: notes.length > 0 ? notes : undefined,
    onlineEntry,
  };

  // 5. 紧凑 Markdown 文本（向后兼容旧断言与纯文本复制，严禁写入过期文档号或“已自动屏蔽”）
  const mdLines: string[] = [];
  mdLines.push(`**${focusTopic.title}**：${summary}`);
  mdLines.push('');

  primaryChunks.forEach((chunk, idx) => {
    const citIndex = citations.findIndex((c) => c.chunkId === chunk.id);
    const refLabel = citIndex >= 0 ? `[引用${citIndex + 1}]` : '';
    if (primaryChunks.length > 1) {
      mdLines.push(`**${idx + 1}. ${getChunkMatterTitle(chunk)}** ${refLabel}`.trim());
    }
    mdLines.push(chunk.content);
    mdLines.push('');
  });

  if (keptChunks.length > primaryChunks.length) {
    const generalChunk = keptChunks.find((c) => c.isGeneralContext);
    if (generalChunk) {
      mdLines.push(`**办理地点与时段**：${generalChunk.content}`);
      mdLines.push('');
    }
  }

  if (suggestedForm) {
    mdLines.push(
      `如需办理**「${suggestedForm.title}」**，可点击下方**加密安全表单**提交（敏感信息直连本地加密存储，不进入对话模型）。`
    );
  }

  return {
    structuredAnswer,
    markdownAnswer: mdLines.join('\n').trim(),
  };
}

/**
 * 从在线 Live LLM 的自然语言 Markdown 回复中提炼 StructuredAnswer（流式零 JSON 闪烁，完成后结构化呈现）。
 * 严禁合成“步骤 5”“要点 1”等机械占位标题，亦严禁静默丢弃多节小标题、续行说明或收尾段落。
 */
export function extractStructuredAnswerFromLiveLlm(params: {
  llmText: string;
  focusTopic: FocusTopic;
  keptChunks: PolicyChunk[];
  scopedGuides: CampusProcessGuide[];
  highlights?: AnswerHighlights;
}): StructuredAnswer {
  const { llmText, focusTopic, keptChunks, scopedGuides, highlights } = params;
  const primaryGuide = scopedGuides[0];
  const nonGeneralChunks = keptChunks.filter((c) => !c.isGeneralContext);
  const primaryChunks = nonGeneralChunks.length > 0 ? nonGeneralChunks : keptChunks;

  const normalizedText = (llmText || '').replace(/\r\n/g, '\n').trim();
  const rawLines = normalizedText.split('\n');
  const materials: MaterialCheckItem[] | undefined =
    primaryGuide && primaryGuide.materials.length > 0 ? primaryGuide.materials : undefined;
  const inlineNotes = extractInlineNotes(keptChunks, scopedGuides);
  const onlineEntry = buildOnlineEntry(primaryChunks, highlights?.quickFacts);

  // 0. 若包含代码块、表格或 2 个以上自定义章节小标题，直接完整保留原生 Markdown 结构，避免拍平多章节并丢失层级
  const hasCodeFenceOrTable = rawLines.some((raw) => {
    const t = raw.trim();
    return t.startsWith('```') || /^\|.+\|$/.test(t);
  });
  let customHeadingCount = 0;
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!/^#{1,4}\s+/.test(trimmed)) continue;
    const cleanHeading = trimmed.replace(/^#{1,4}\s*/, '').replace(/\*\*/g, '').trim();
    if (
      !STANDARD_STRUCTURED_HEADING_REGEX.test(cleanHeading) &&
      !NOTES_SECTION_HEADING_REGEX.test(cleanHeading)
    ) {
      customHeadingCount += 1;
    }
  }
  if (hasCodeFenceOrTable || customHeadingCount >= 2) {
    const extraGuideNotes = inlineNotes.filter((note) => {
      const key = note.replace(/[。！!.，,\s]+/g, '').slice(0, 16);
      return key.length > 0 && !normalizedText.replace(/[。！!.，,\s]+/g, '').includes(key);
    });
    return {
      summary: normalizedText || `关于「${focusTopic.title}」的说明如下。`,
      materials,
      notes: extraGuideNotes.length > 0 ? extraGuideNotes.slice(0, 4) : undefined,
      onlineEntry,
    };
  }

  const summaryLines: string[] = [];
  const extraLines: string[] = [];
  const extractedSteps: StructuredAnswerStep[] = [];
  const extractedNotes: string[] = [];
  let inNotesSection = false;
  let seenAnyStep = false;
  let numberedStepCount = 0;
  let lastLineWasBlank = false;
  let hasInterleavedSections = false;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) {
      lastLineWasBlank = true;
      continue;
    }
    const leadingSpaces = rawLine.length - rawLine.trimStart().length;
    const cleanHeading = line.replace(/^#{1,4}\s*/, '').replace(/\*\*/g, '').trim();

    if (NOTES_SECTION_HEADING_REGEX.test(cleanHeading)) {
      inNotesSection = true;
      lastLineWasBlank = false;
      continue;
    }
    if (STANDARD_STRUCTURED_HEADING_REGEX.test(cleanHeading)) {
      inNotesSection = false;
      lastLineWasBlank = false;
      continue;
    }

    const notePrefixMatch = line.match(
      /^(?:[-*•]\s*)?(?:\*\*)?(?:注意|提醒|温馨提示|【注】)[：:]?(?:\*\*)?\s*(.+)$/
    );
    if (inNotesSection || notePrefixMatch) {
      const content = (notePrefixMatch ? notePrefixMatch[1] : line.replace(/^[-*•\d.、）)]+\s*/, '')).trim();
      if (content) extractedNotes.push(content);
      lastLineWasBlank = false;
      continue;
    }

    // 缩进子条目：归并至上一条步骤的 detail 中，绝不提升为顶层“步骤 5 / 步骤 6”
    const subItemMatch =
      leadingSpaces >= 2 && extractedSteps.length > 0
        ? line.match(/^(?:[-*•]|(?:\d+[.、）)]))\s+(.+)$/)
        : null;
    if (subItemMatch) {
      const prevStep = extractedSteps[extractedSteps.length - 1];
      const subText = `- ${subItemMatch[1].trim()}`;
      prevStep.detail = prevStep.detail ? `${prevStep.detail}\n${subText}` : subText;
      lastLineWasBlank = false;
      continue;
    }

    const stepMatch = line.match(/^(?:(\d+)[.、）)]|([①②③④⑤⑥⑦⑧⑨⑩])|[-*•])\s+(.+)$/);
    if (stepMatch) {
      // 若列表中间已被自定义小标题或正文段落打断，后面又出现新列表，则放弃拍平以免错序
      if (extraLines.length > 0) {
        hasInterleavedSections = true;
        break;
      }
      const isNumberedItem = Boolean(stepMatch[1] || stepMatch[2]);
      if (isNumberedItem) numberedStepCount += 1;
      const body = stepMatch[3].trim();
      extractedSteps.push(parseListItemToStep(body, extractedSteps.length + 1));
      seenAnyStep = true;
      lastLineWasBlank = false;
      continue;
    }

    // 紧跟在“仅有小标题”的步骤之后的续行说明，或明确缩进的续行，归并入该步骤的 detail
    if (
      seenAnyStep &&
      extractedSteps.length > 0 &&
      !/^#{1,4}\s+/.test(line) &&
      (leadingSpaces >= 2 ||
        (!lastLineWasBlank &&
          extractedSteps[extractedSteps.length - 1].title.length > 0 &&
          !extractedSteps[extractedSteps.length - 1].detail))
    ) {
      const prevStep = extractedSteps[extractedSteps.length - 1];
      prevStep.detail = prevStep.detail ? `${prevStep.detail}\n${line}` : line;
      lastLineWasBlank = false;
      continue;
    }

    if (!seenAnyStep) {
      const cleanedLead =
        summaryLines.length === 0
          ? line
              .replace(/^#{1,4}\s*/, '')
              .replace(/^(?:\*\*)?(?:核心结论|结论|直接结论)[：:]\s*(?:\*\*)?/, '')
              .trim()
          : line;
      if (cleanedLead) summaryLines.push(cleanedLead);
    } else {
      extraLines.push(line);
    }
    lastLineWasBlank = false;
  }

  if (hasInterleavedSections) {
    const extraGuideNotes = inlineNotes.filter((note) => {
      const key = note.replace(/[。！!.，,\s]+/g, '').slice(0, 16);
      return key.length > 0 && !normalizedText.replace(/[。！!.，,\s]+/g, '').includes(key);
    });
    return {
      summary: normalizedText || `关于「${focusTopic.title}」的说明如下。`,
      materials,
      notes: extraGuideNotes.length > 0 ? extraGuideNotes.slice(0, 4) : undefined,
      onlineEntry,
    };
  }

  let summary = summaryLines.join('\n\n').trim();
  if (!summary) {
    const firstNonEmpty = rawLines.map((l) => l.trim()).find(Boolean) ?? '';
    summary =
      primaryChunks[0]?.directConclusion?.trim() ||
      firstNonEmpty.replace(/^#{1,4}\s*/, '').trim() ||
      `关于「${focusTopic.title}」的办理说明如下。`;
  }

  // 若模型输出为极简段落而裁剪导览含明确步骤，则保留模型结论并补充单事项导览步骤
  let finalSteps: StructuredAnswerStep[] | undefined =
    extractedSteps.length > 0 ? extractedSteps : undefined;
  let stepsFromGuide = false;
  if (!finalSteps && primaryGuide && primaryGuide.steps.length > 0) {
    stepsFromGuide = true;
    finalSteps = primaryGuide.steps.map((s, idx) => ({
      stepNo: s.stepNo || idx + 1,
      title: s.title,
      detail: s.description,
      location: s.location,
      channel: s.channel,
      durationHint: s.durationHint,
    }));
  }

  let stepsLabel: string | undefined;
  let stepsUnit: string | undefined;
  if (finalSteps && finalSteps.length > 0) {
    if (focusTopic.intentType === 'campus_guidance') {
      stepsLabel = '建议要点';
      stepsUnit = '条';
    } else if (stepsFromGuide || numberedStepCount > 0) {
      stepsLabel = '办理步骤';
      stepsUnit = '步';
    } else {
      stepsLabel = '核心要点';
      stepsUnit = '条';
    }
  }

  const mergedNotes = Array.from(new Set([...extractedNotes, ...inlineNotes])).slice(0, 4);
  const extraMarkdown = extraLines.join('\n\n').trim() || undefined;

  return {
    summary,
    steps: finalSteps,
    stepsLabel,
    stepsUnit,
    materials,
    notes: mergedNotes.length > 0 ? mergedNotes : undefined,
    onlineEntry,
    extraMarkdown,
  };
}

/**
 * 构建离线/兜底模式下的 5 步智能理解轨迹摘要（供 #/debug 演示端直观呈现）。
 */
export function buildOfflineReasoningSummary(params: {
  cohort: string;
  focusTopic: FocusTopic;
  citations: Citation[];
  expiredNotices: ExpiredDocNotice[];
  scopingTrace: ScopingTrace;
  matchedGuides: CampusProcessGuide[];
  note?: string;
}): string {
  const { cohort, focusTopic, citations, expiredNotices, scopingTrace, matchedGuides, note } = params;
  const intentLabel =
    focusTopic.intentType === 'multi_matter_explicit' ? '显式多事项并列' : '单事项精准聚焦';
  const prunedCount = scopingTrace.prunedSiblingMatters.length;
  const prunedPreview = scopingTrace.prunedSiblingMatters
    .slice(0, 3)
    .map((m) => m.title)
    .join('、');

  const lines: string[] = [
    `1. 安全与版本过滤：前置 6 类安全与隐私围栏通过；限定「${cohort}」现行有效制度${
      expiredNotices.length > 0 ? `，屏蔽 ${expiredNotices.length} 份已归档旧规` : ''
    }。`,
    `2. 意图理解与事项聚焦：识别为「${focusTopic.title}」（${intentLabel}），锁定 ${citations.length} 条直接依据（${citations
      .map((c) => `《${c.docTitle}》${c.clauseNumber}`)
      .join('、')}）${
      prunedCount > 0
        ? `；已剥离 ${prunedCount} 项兄弟/干扰事项（${prunedPreview}${prunedCount > 3 ? '等' : ''}）至底部相关事项胶囊。`
        : '。'
    }`,
  ];

  const hf = scopingTrace.highlightFiltering;
  if (hf && hf.matchedGuideId) {
    lines.push(
      `3. 亮点精准裁剪：命中导览《${hf.matchedGuideTitle || hf.matchedGuideId}》，裁剪地图节点 ${hf.originalMapNodeCount}→${hf.keptMapNodeCount}、步骤 ${hf.originalStepCount}→${hf.keptStepCount}、材料 ${hf.originalMaterialCount}→${hf.keptMaterialCount}${
        hf.videoAttached
          ? hf.videoChapterRange
            ? `，精准绑定视频片段 ${hf.videoChapterRange}`
            : '，绑定专属导览视频'
          : '，当前事项无对应视频（不误挂）'
      }。`
    );
  } else if (matchedGuides.length > 0) {
    lines.push(
      `3. 导览联动：已关联 ${matchedGuides.length} 套精准办事导览（${matchedGuides
        .map((g) => g.scopedMatterTitle || g.title)
        .join('、')}）。`
    );
  } else {
    lines.push('3. 亮点组织：已提取关键速览要点置顶，当前事项无额外校园地图或视频导览。');
  }

  lines.push('4. 结构化回答组织：按「亮点速览在上 → 一句话结论与步骤在下 → 底部相关事项」完成排版。');

  if (note) {
    lines.push(`5. 执行模式：${note}`);
  }
  return lines.join('\n');
}
