import type {
  AnswerHighlights,
  AnswerMapHighlight,
  AnswerVideoHighlight,
  CampusMapNode,
  CampusProcessGuide,
  ChatResponse,
  ChatUsageSummary,
  Citation,
  ExpiredDocNotice,
  FocusTopic,
  FormSchema,
  GuardrailCategory,
  LlmUsageStats,
  MatterQuickFact,
  MentalHealthAlert,
  RelatedMatterSuggestion,
  ScopingTrace,
  TraceStep,
} from '@shared/types';

export type FilteredPolicyNotice = ExpiredDocNotice;
export type GradeLevel = string;
export type ModeBadgeTone = 'accent' | 'green' | 'amber' | 'red' | 'muted';

export interface SubmittedFormReceipt {
  submissionId: string;
  formName: string;
  maskedSummary: Record<string, string>;
  receiptNo?: string;
  approvalHint?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  cohort?: string;
  response?: ChatResponse;
  isStreaming?: boolean;
  streamStatus?: string;
  liveTraces?: TraceStep[];
  liveReasoning?: string;
  liveHighlights?: AnswerHighlights;
  liveFocusTopic?: FocusTopic;
  liveRelatedMatters?: RelatedMatterSuggestion[];
  liveScopingTrace?: ScopingTrace;
  liveMatchedGuides?: CampusProcessGuide[];
  liveCitations?: Citation[];
  liveFilteredPolicies?: ExpiredDocNotice[];
  liveExpiredDocs?: ExpiredDocNotice[];
  liveSuggestedForm?: FormSchema;
  liveMentalHealthAlert?: MentalHealthAlert;
  liveMode?: ChatResponse['mode'];
  liveLlmMode?: 'live_llm' | 'offline_demo';
  liveLlmProvider?: string;
  submittedFormReceipt?: SubmittedFormReceipt;
}

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const FULLWIDTH_ALNUM_SIGN_REGEX = /[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A\uFF0B\uFF0D]/g;
const ID_CARD_MASK_REGEX =
  /(?<!\d)[1-9]\d{5}[\s-]?(?:19|20)\d{2}[\s-]?(?:0[1-9]|1[0-2])[\s-]?(?:0[1-9]|[12]\d|3[01])[\s-]?\d{3}[\dXx](?!\d)/g;
const BANK_CARD_MASK_REGEX =
  /(?<!\d)(?:\d{16,19}|\d{4}(?:[\s-]\d{4}){3}(?:[\s-]?\d{1,3})?|\d{6}[\s-]\d{10,13})(?!\d)/g;
const CHINA_PHONE_MASK_REGEX =
  /(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d(?:[\s-]?\d{4}[\s-]?\d{4}|[\s-]?\d{3}[\s-]?\d{5}|[\s-]?\d{5}[\s-]?\d{3}|\d[\s-]?\d{4}[\s-]?\d{3})(?!\d)/g;
const OFFICIAL_PHONE_REGEX =
  /(?<!\d)(?:0\d{2,3}-\d{4}-\d{4}|0\d{2,3}-\d{7,8}|(?:400|800)-?\d{3}-?\d{4}|1[3-9]\d{9})(?!\d)/g;

/**
 * 脱敏用户输入与多轮上下文中的敏感身份/银行卡/个人手机号，防止明文 PII 留在前端气泡或历史上下文中。
 */
export function sanitizeHistoryText(text: string): string {
  if (!text) return '';
  return text
    .replace(ZERO_WIDTH_REGEX, '')
    .replace(FULLWIDTH_ALNUM_SIGN_REGEX, (ch) => ch.normalize('NFKC'))
    .replace(ID_CARD_MASK_REGEX, (match) => {
      const compact = match.replace(/[\s-]/g, '');
      return `${compact.slice(0, 4)}**********${compact.slice(-4)}`;
    })
    .replace(BANK_CARD_MASK_REGEX, (match) => {
      const compact = match.replace(/[\s-]/g, '');
      return `${compact.slice(0, 4)}********${compact.slice(-4)}`;
    })
    .replace(CHINA_PHONE_MASK_REGEX, (match) => {
      const rawDigits = match.replace(/\D/g, '');
      const digits =
        rawDigits.length === 13 && rawDigits.startsWith('86') ? rawDigits.slice(2) : rawDigits;
      return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
    });
}

/**
 * 提取文本中公示的官方座机、400/800 热线或经办手机号（去重保序）。
 */
export function extractOfficialPhones(text: string): string[] {
  if (!text) return [];
  const matches = text.match(OFFICIAL_PHONE_REGEX);
  if (!matches) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of matches) {
    if (!seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

/**
 * 按步骤 ID 幂等合并 SSE 推送的执行轨迹步骤。
 */
export function mergeTraceSteps(prev: TraceStep[], next: TraceStep): TraceStep[] {
  const list = [...prev];
  const idx = list.findIndex((step) => step.id === next.id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...next };
  } else {
    list.push(next);
  }
  return list;
}

function formatCostAmount(amount: number, currency: 'CNY' | 'USD'): string {
  const symbol = currency === 'USD' ? '$' : '¥';
  if (!Number.isFinite(amount) || amount <= 0) {
    return `${symbol}0.000`;
  }
  if (amount < 0.001) {
    return `<${symbol}0.001`;
  }
  return `${symbol}${amount.toFixed(amount < 0.1 ? 4 : 3)}`;
}

/**
 * 格式化单次回复用量（ChatUsageSummary）或累计账单统计（LlmUsageStats）。
 */
export function formatUsageSummary(usage?: ChatUsageSummary | LlmUsageStats | null): string {
  if (!usage) return '';

  if ('estimatedCost' in usage) {
    if (usage.savedByVerifiedQA || (usage.totalTokens === 0 && usage.estimatedCost === 0)) {
      return '核准 QA 直出 · 0 Token';
    }
    const costStr = formatCostAmount(usage.estimatedCost, usage.currency);
    const modelPrefix = usage.model ? `${usage.model} · ` : '';
    return `${modelPrefix}${usage.totalTokens.toLocaleString()} tokens · ${costStr}`;
  }

  const costStr = formatCostAmount(usage.totalEstimatedCost, usage.currency);
  return `${usage.totalTokens.toLocaleString()} tokens · ${costStr}`;
}

/**
 * 映射回答模式为简洁标签与语义色调。
 */
export function getModeBadge(
  mode?: ChatResponse['mode'],
  guardrailCategory?: GuardrailCategory,
): { label: string; tone: ModeBadgeTone } {
  switch (mode) {
    case 'verified_qa':
      return { label: '核准 QA 直出', tone: 'green' };
    case 'rag_llm':
    case 'rag_grounded':
      return { label: '现行条款', tone: 'accent' };
    case 'campus_guidance':
      return { label: '校园指导', tone: 'accent' };
    case 'refusal_no_evidence':
      return { label: '未收录拒答', tone: 'muted' };
    case 'pii_redirect':
      return { label: '隐私隔离', tone: 'amber' };
    case 'guardrail_blocked':
      if (guardrailCategory === 'mental_health_care') {
        return { label: '危机支持', tone: 'red' };
      }
      if (guardrailCategory === 'illegal_crime') {
        return { label: '违法拦截', tone: 'red' };
      }
      if (guardrailCategory === 'off_topic') {
        return { label: '范围外拒答', tone: 'muted' };
      }
      return { label: '合规拦截', tone: 'red' };
    default:
      return { label: '处理中', tone: 'muted' };
  }
}

function formatMmSs(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * 格式化视频总时长为紧凑时钟样式（如 1:14）。
 */
export function formatCompactDuration(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * 格式化精准章节起止时间范围（如 01:04–01:21）。
 */
export function formatSecondsRange(startSec?: number, endSec?: number): string | null {
  if (startSec === undefined || !Number.isFinite(startSec) || startSec < 0) {
    return null;
  }
  if (endSec !== undefined && Number.isFinite(endSec) && endSec > startSec) {
    return `${formatMmSs(startSec)}–${formatMmSs(endSec)}`;
  }
  if (startSec > 0) {
    return formatMmSs(startSec);
  }
  return null;
}

const TRAILING_CHAPTER_TIME_RANGE_REGEX =
  /(?:\s*[（(]\s*\d{1,2}:\d{2}\s*[–—\-~～]\s*\d{1,2}:\d{2}\s*[）)]|\s+\d{1,2}:\d{2}\s*[–—\-~～]\s*\d{1,2}:\d{2})\s*$/;

/**
 * 防御性剔除章节标题末尾自带的 `(mm:ss–mm:ss)` 时间段后缀，避免与独立时间徽章重复渲染。
 */
export function stripChapterTimeSuffix(label?: string): string | undefined {
  if (!label) return undefined;
  const trimmed = label.trim();
  if (!trimmed) return undefined;
  const cleaned = trimmed.replace(TRAILING_CHAPTER_TIME_RANGE_REGEX, '').trim();
  return cleaned || trimmed;
}

function formatNodeStopLabel(node: CampusMapNode): string {
  if (node.building && node.floor) {
    const cleanBuilding = node.building
      .replace(/^上海电力大学/, '')
      .replace(/^长阳校区/, '')
      .trim();
    return `${cleanBuilding} ${node.floor}`;
  }
  if (node.building && node.room) {
    const cleanBuilding = node.building
      .replace(/^上海电力大学/, '')
      .replace(/^长阳校区/, '')
      .trim();
    return `${cleanBuilding} ${node.room}`.trim();
  }
  return node.name.replace(/（[^）]*）/g, '').trim() || node.name;
}

function buildRouteSummary(nodes: CampusMapNode[]): string {
  if (nodes.length === 0) return '';
  const labels: string[] = [];
  for (const node of nodes) {
    const label = formatNodeStopLabel(node);
    if (label && !labels.includes(label)) {
      labels.push(label);
    }
    if (labels.length >= 3) break;
  }
  return labels.join(' → ');
}

function deriveCampusLabel(nodes: CampusMapNode[], fallbackCampus?: string): string {
  const physicalCampuses: string[] = [];
  let hasOnline = false;
  for (const node of nodes) {
    if (node.role === 'online' || node.campus.includes('线上')) {
      hasOnline = true;
    } else if (node.campus && !physicalCampuses.includes(node.campus)) {
      physicalCampuses.push(node.campus);
    }
  }
  if (physicalCampuses.length > 0) {
    return physicalCampuses.join(' / ');
  }
  if (hasOnline) {
    return '线上平台';
  }
  return fallbackCampus || '校园路线';
}

/**
 * 当老版响应尚未返回 `highlights` 时，从 `matchedGuides` 平滑降级提炼顶部亮点数据。
 */
export function deriveHighlightsFromGuides(
  guides?: CampusProcessGuide[],
): AnswerHighlights | undefined {
  if (!guides || guides.length === 0) return undefined;
  const guide = guides.find((g) => g.status === 'active') ?? guides[0];
  if (!guide) return undefined;

  let video: AnswerVideoHighlight | undefined;
  if (guide.video && guide.video.deliveryStatus !== 'archived_pending') {
    video = {
      guideId: guide.id,
      guideTitle: guide.scopedMatterTitle || guide.title,
      subtitle: guide.subtitle,
      asset: guide.video,
      focusStartSec: guide.video.focusStartSec,
      focusEndSec: guide.video.focusEndSec,
      focusChapterLabel: guide.video.focusChapterLabel,
    };
  }

  let map: AnswerMapHighlight | undefined;
  if (guide.mapNodes && guide.mapNodes.length > 0) {
    map = {
      guideId: guide.id,
      guideTitle: guide.scopedMatterTitle || guide.title,
      campusLabel: deriveCampusLabel(guide.mapNodes, guide.campus),
      routeSummary: buildRouteSummary(guide.mapNodes),
      nodes: guide.mapNodes,
    };
  }

  const quickFacts: MatterQuickFact[] = [];
  const primaryPhysicalNode =
    guide.mapNodes?.find((n) => n.role === 'destination') ??
    guide.mapNodes?.find((n) => n.role !== 'online' && !n.campus.includes('线上'));
  const onlineNode = guide.mapNodes?.find(
    (n) => n.role === 'online' || n.campus.includes('线上'),
  );

  if (primaryPhysicalNode) {
    const locValue = [primaryPhysicalNode.building, primaryPhysicalNode.room || primaryPhysicalNode.floor]
      .filter(Boolean)
      .join(' ');
    quickFacts.push({
      id: `fact-loc-${guide.id}`,
      label: '办理地点',
      value: locValue || primaryPhysicalNode.name,
      kind: 'location',
      emphasis: true,
    });
  } else if (guide.campus) {
    quickFacts.push({
      id: `fact-campus-${guide.id}`,
      label: '办理校区',
      value: guide.campus,
      kind: 'location',
    });
  }

  if (guide.serviceHours) {
    quickFacts.push({
      id: `fact-hours-${guide.id}`,
      label: '办理时段',
      value: guide.serviceHours,
      kind: 'hours',
    });
  }

  if (onlineNode) {
    quickFacts.push({
      id: `fact-online-${guide.id}`,
      label: '线上入口',
      value: onlineNode.room ? `${onlineNode.building} · ${onlineNode.room}` : onlineNode.building,
      kind: 'online',
    });
  }

  if (guide.contactInfo) {
    const phones = extractOfficialPhones(guide.contactInfo);
    quickFacts.push({
      id: `fact-contact-${guide.id}`,
      label: '联系咨询',
      value: guide.contactInfo,
      kind: 'contact',
      actionType: phones.length > 0 ? 'tel' : 'copy',
      actionValue: phones[0] ?? guide.contactInfo,
    });
  }

  if (!video && !map && quickFacts.length === 0) {
    return undefined;
  }

  return {
    focusTopic: guide.scopedMatterTitle || guide.title,
    video,
    map,
    quickFacts: quickFacts.slice(0, 4),
    serviceHours: guide.serviceHours,
    contactInfo: guide.contactInfo,
  };
}
