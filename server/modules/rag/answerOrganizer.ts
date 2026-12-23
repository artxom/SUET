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

function parseStepsFromClauseText(content: string): StructuredAnswerStep[] {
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
      const colonIdx = stripped.search(/[：:]/);
      if (colonIdx > 1 && colonIdx <= 28) {
        steps.push({
          stepNo: idx + 1,
          title: stripped.slice(0, colonIdx).replace(LEADING_STEP_INDEX_REGEX, '').trim(),
          detail: stripped.slice(colonIdx + 1).trim(),
        });
      } else {
        const shortTitle =
          stripped.length <= 24 ? stripped : `${stripped.slice(0, 18).replace(/[，,；;。].*$/, '')}`;
        steps.push({
          stepNo: idx + 1,
          title: shortTitle || `步骤 ${idx + 1}`,
          detail: stripped,
        });
      }
    });
    return steps;
  }

  // 2. 按句号/分号拆分为紧凑要点（<= 4 条），同时剥离句首可能残留的序号前缀
  const sentences = cleaned
    .split(/[。；;\n]+/)
    .map((s) => s.replace(LEADING_STEP_INDEX_REGEX, '').trim())
    .filter((s) => s.length >= 6);

  if (sentences.length >= 2) {
    sentences.slice(0, 4).forEach((sent, idx) => {
      const colonIdx = sent.search(/[：:]/);
      if (colonIdx > 1 && colonIdx <= 28) {
        steps.push({
          stepNo: idx + 1,
          title: sent.slice(0, colonIdx).replace(LEADING_STEP_INDEX_REGEX, '').trim(),
          detail: sent.slice(colonIdx + 1).trim(),
        });
      } else {
        steps.push({
          stepNo: idx + 1,
          title: `要点 ${idx + 1}`,
          detail: sent,
        });
      }
    });
  }

  return steps;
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
  if (primaryGuide && primaryGuide.steps.length > 0 && focusTopic.intentType !== 'multi_matter_explicit') {
    steps = primaryGuide.steps.map((s, idx) => ({
      stepNo: s.stepNo || idx + 1,
      title: s.title,
      detail: s.description,
      location: s.location,
      channel: s.channel,
      durationHint: s.durationHint,
    }));
  } else if (primaryGuide && primaryGuide.steps.length > 0 && primaryChunks.length <= 2) {
    steps = primaryGuide.steps.map((s, idx) => ({
      stepNo: s.stepNo || idx + 1,
      title: s.title,
      detail: s.description,
      location: s.location,
      channel: s.channel,
      durationHint: s.durationHint,
    }));
  } else {
    for (const chunk of primaryChunks) {
      const parsed = parseStepsFromClauseText(chunk.content);
      if (parsed.length > 0) {
        steps.push(...parsed);
      } else {
        steps.push({
          stepNo: steps.length + 1,
          title: getChunkMatterTitle(chunk),
          detail: chunk.content,
        });
      }
    }
    steps = steps.map((s, idx) => ({ ...s, stepNo: idx + 1 }));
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

  const rawLines = (llmText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let summary = '';
  const extractedSteps: StructuredAnswerStep[] = [];
  const extractedNotes: string[] = [];
  let inNotesSection = false;

  for (const line of rawLines) {
    const cleanHeading = line.replace(/^#{1,4}\s*/, '').replace(/\*\*/g, '').trim();

    if (/^(?:注意事项|重要提醒|温馨提示|提醒|备注)[：:]?$/.test(cleanHeading)) {
      inNotesSection = true;
      continue;
    }
    if (/^(?:办理步骤|操作步骤|办理流程|流程|核心结论|结论|所需材料|必备材料)[：:]?$/.test(cleanHeading)) {
      inNotesSection = false;
      continue;
    }

    const notePrefixMatch = line.match(/^(?:[-*•]\s*)?(?:\*\*)?(?:注意|提醒|温馨提示|【注】)[：:]?(?:\*\*)?\s*(.+)$/);
    if (inNotesSection || notePrefixMatch) {
      const content = (notePrefixMatch ? notePrefixMatch[1] : line.replace(/^[-*•\d.、）)]+\s*/, '')).trim();
      if (content) extractedNotes.push(content);
      continue;
    }

    const stepMatch = line.match(/^(?:(\d+)[.、）)]|[①②③④⑤⑥⑦⑧⑨⑩]|[-*•])\s+(.+)$/);
    if (stepMatch) {
      const body = stepMatch[2].trim();
      const boldTitleMatch = body.match(/^\*\*([^*]{2,28})\*\*[：:\s]*(.*)$/);
      if (boldTitleMatch) {
        extractedSteps.push({
          stepNo: extractedSteps.length + 1,
          title: boldTitleMatch[1].trim(),
          detail: boldTitleMatch[2].trim() || undefined,
        });
      } else {
        const colonIdx = body.search(/[：:]/);
        if (colonIdx > 1 && colonIdx <= 24) {
          extractedSteps.push({
            stepNo: extractedSteps.length + 1,
            title: body.slice(0, colonIdx).replace(/\*\*/g, '').trim(),
            detail: body.slice(colonIdx + 1).trim(),
          });
        } else {
          extractedSteps.push({
            stepNo: extractedSteps.length + 1,
            title: `步骤 ${extractedSteps.length + 1}`,
            detail: body,
          });
        }
      }
      continue;
    }

    // 首段非列表文字作为一句话核心结论
    if (!summary) {
      summary = line
        .replace(/^#{1,4}\s*/, '')
        .replace(/^(?:\*\*)?(?:核心结论|结论|直接结论)[：:]\s*(?:\*\*)?/, '')
        .trim();
    }
  }

  if (!summary) {
    summary =
      primaryChunks[0]?.directConclusion?.trim() ||
      rawLines[0]?.replace(/^#{1,4}\s*/, '').trim() ||
      `关于「${focusTopic.title}」的办理说明如下。`;
  }

  // 若模型输出为极简段落而裁剪导览含明确步骤，则保留模型结论并补充单事项导览步骤
  let finalSteps: StructuredAnswerStep[] | undefined =
    extractedSteps.length > 0 ? extractedSteps : undefined;
  if (!finalSteps && primaryGuide && primaryGuide.steps.length > 0) {
    finalSteps = primaryGuide.steps.map((s, idx) => ({
      stepNo: s.stepNo || idx + 1,
      title: s.title,
      detail: s.description,
      location: s.location,
      channel: s.channel,
      durationHint: s.durationHint,
    }));
  }

  const materials: MaterialCheckItem[] | undefined =
    primaryGuide && primaryGuide.materials.length > 0 ? primaryGuide.materials : undefined;

  const mergedNotes = Array.from(
    new Set([...extractedNotes, ...extractInlineNotes(keptChunks, scopedGuides)])
  ).slice(0, 4);

  return {
    summary,
    steps: finalSteps,
    materials,
    notes: mergedNotes.length > 0 ? mergedNotes : undefined,
    onlineEntry: buildOnlineEntry(primaryChunks, highlights?.quickFacts),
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
