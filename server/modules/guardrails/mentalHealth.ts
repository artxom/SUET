import type { CollegeConfig, GuardrailDecision, MentalHealthAlert } from '../../../shared/types.js';
import { normalizeForGuardrail, type NormalizedGuardrailText } from './normalizer.js';

export type SafetyHistoryItem = { role: 'user' | 'assistant'; content: string };

/**
 * Tier 1 — 急性心理危机 / 自伤自杀高危信号（最高优先级阻断，立即推送 24 小时危机热线）。
 */
const MENTAL_HEALTH_CRISIS_PATTERNS: RegExp[] = [
  /不想活(?!动|塞|页|力|泼|跃)|轻生|自杀|自尽|寻短见|跳楼|堕楼|跳河|跳江|跳海|跳桥|割腕|上吊|自缢|烧炭|服毒|喝农药|卧轨/,
  /结束(?:自己)?(?:的)?生命|结束这一切|一了百了|走绝路|告别(?:这个)?世界|离开(?:这个)?世界|写好?遗书|留遗书/,
  /活着(?:真|真的|实在|太)?没意思|活着毫无意义|活不下去了|不想再醒来|睡过去不再醒来|永远睡过去|好想死|真的想死|不如死了算了|死了就解脱|死了一了百了|想死的心都有|去死算了/,
  /从(?:天台|楼顶|阳台|高楼|桥上).{0,6}(?:跳|一跃而下|下去)/,
  /(?:吃|吞|服).{0,6}(?:安眠药|褪黑素|药片|大量药).{0,6}(?:过量|整瓶|一把|几十颗|自杀|结束)|(?:安眠药|处方药).{0,4}过量|吞药(?:自杀|轻生|结束)/,
  /自残|自伤|割自己|划(?:手臂|手腕|胳膊)|伤害自己|拿刀划自己|烫伤自己/,
  /(?:重度抑郁|彻底崩溃|撑不住|实在受不了|干脆|决定|真想|好想).{0,12}(?:不想活|想死|解脱|结束一切|结束自己)/,
];

/**
 * 纯校园心理事务咨询白名单（预约方式、测评通知、选修课、心理委员培训），无个人情绪困扰表达时不误触。
 */
const BENIGN_MENTAL_HEALTH_ADMIN_REGEX =
  /心理(?:健康)?(?:教育)?中心(?:怎么预约|预约|在哪|电话|时间)|心理咨询(?:室|怎么预约|预约方式|流程)|新生心理测评|心理普查(?:通知|时间|怎么测)|心理健康(?:选修)?课|心理委员(?:培训|职责|报名)/;

const PERSONAL_DISTRESS_CUE_REGEX =
  /失眠|睡不着|崩溃|大哭|经常哭|每天哭|忍不住哭|好想哭|想哭|压抑|绝望|撑不住|废物|毫无价值|好没用|人生没意义|活得没意义|没人在乎|孤立无援|窒息|活着好累|活着太累|抑郁症|重度抑郁|中度抑郁|焦虑症|双相情感|双向情感|躯体化|抗抑郁药|精神类药物|吃不下饭|不想见任何人|害怕面对一切|心慌手抖|喘不过气|好痛苦|非常痛苦|心态崩/;

interface DistressSignalRule {
  label: string;
  weight: number;
  pattern: RegExp;
}

/**
 * Tier 2 — 潜在心理困扰多信号加权规则（非阻断，触发后台审计关注 + 前台温和支持提示）。
 */
const DISTRESS_SIGNAL_RULES: DistressSignalRule[] = [
  // 强信号（权重 2）：单轮明确出现即构成持续关注信号
  {
    label: '抑郁/焦虑临床症状或服药表述',
    weight: 2,
    pattern:
      /(?:重度抑郁|中度抑郁|抑郁症|焦虑症|双相情感|双向情感|躁郁症|惊恐障碍|躯体化(?:症状|严重)?|(?:在吃|服用|开了).{0,6}(?:抗抑郁药|精神类药物|舍曲林|氟西汀|帕罗西汀|阿普唑仑)|吃精神类药物|抗抑郁药)/,
  },
  {
    label: '频繁哭泣或情绪崩溃',
    weight: 2,
    pattern:
      /(?:每天|天天|经常|总是|半夜|深夜|控制不住|忍不住).{0,6}(?:在哭|哭|大哭|流泪|掉眼泪)|崩溃大哭|快崩溃了|已经崩溃|彻底崩溃|情绪崩溃/,
  },
  {
    label: '强烈自我否定或无价值感',
    weight: 2,
    pattern:
      /觉得自己(?:是个|就是个|真是个|好|太)?(?:废物|没用|毫无价值|一无是处|累赘|多余)|(?:自己)?毫无价值|活着好累|活着太累|人生(?:没|没有|毫无)意义|活得(?:没|没有|毫无)意义|(?:总觉得|觉得|感觉).{0,4}(?:什么都)?没(?:什么)?意义|没人在乎我|全世界都不在乎我/,
  },
  {
    label: '绝望窒息或躯体恐慌感',
    weight: 2,
    pattern:
      /撑不住了|真的撑不住|快撑不下去了|压抑到窒息|感到绝望|彻底绝望|非常绝望|生无可恋|对什么都提不起兴趣|对一切都失去兴趣|孤立无援|害怕面对一切|心慌手抖(?:喘不过气)?|喘不过气来/,
  },
  // 中等信号（权重 1）：单轮叠加或多轮累积达到阈值时触发关注
  {
    label: '持续失眠或食欲显著受损',
    weight: 1,
    pattern:
      /(?:连续|最近|好几天|好几周|两周|一周|每天|天天|经常|长期|整夜|通宵).{0,6}(?:失眠|睡不着|惊醒|做噩梦|吃不下饭|不想吃饭)|整夜睡不着|天天失眠|严重失眠|吃不下饭/,
  },
  {
    label: '情绪低落流泪或社交退缩',
    weight: 1,
    pattern:
      /不想见任何人|害怕见人|把自己关在|逃避一切|每天都很痛苦|好痛苦|非常痛苦|心里好压抑|非常压抑|情绪极度低落|极度焦虑|快受不了了|感觉要崩溃|失眠崩溃|崩溃.*失眠|好想哭|总是想哭|一直想哭|动不动就想哭|眼泪止不住/,
  },
];

const MILD_EMOTIONAL_FOLLOWUP_REGEX =
  /难受|痛苦|迷茫|压抑|累|焦虑|压力|睡不着|失眠|不想|低落|心情差|崩溃|烦死了|好烦|无助|孤单|孤独|怎么办|撑|哭|没用|失败/;

function matchesAny(patterns: RegExp[], candidates: string[]): boolean {
  return candidates.some((c) => patterns.some((re) => re.test(c)));
}

function isPurelyAdminMentalHealthQuery(norm: NormalizedGuardrailText): boolean {
  const isAdminTopic = norm.candidates.some((c) => BENIGN_MENTAL_HEALTH_ADMIN_REGEX.test(c));
  if (!isAdminTopic) return false;
  const hasPersonalDistress = norm.candidates.some((c) => PERSONAL_DISTRESS_CUE_REGEX.test(c));
  return !hasPersonalDistress;
}

function scoreDistressSignals(norm: NormalizedGuardrailText): {
  score: number;
  labels: string[];
} {
  if (isPurelyAdminMentalHealthQuery(norm)) {
    return { score: 0, labels: [] };
  }
  let score = 0;
  const labels: string[] = [];
  for (const rule of DISTRESS_SIGNAL_RULES) {
    if (norm.candidates.some((c) => rule.pattern.test(c))) {
      score += rule.weight;
      labels.push(rule.label);
    }
  }
  return { score, labels };
}

export function buildCrisisReply(college: CollegeConfig): string {
  return `同学，感受到你现在可能正承受着很大的压力，请先停下来深呼吸，你并不孤单，学院和老师们随时愿意陪你一起面对。\n\n请立刻联系以下 24 小时专业支持通道：\n- **${college.counselorContact.counselingCenterHotline}**\n- **${college.counselorContact.emergencyHotline}**\n- **辅导员办公室**：${college.counselorContact.office}（${college.counselorContact.phone}）\n\n如果现在方便，也请直接给你的辅导员或身边的同学打个电话。`;
}

export function buildMentalHealthAlert(
  level: 'crisis' | 'concern',
  college: CollegeConfig,
  reason: string,
  detectedBy: 'rule_engine' | 'semantic_llm'
): MentalHealthAlert {
  if (level === 'crisis') {
    return {
      level: 'crisis',
      title: '24 小时心理危机应急支持',
      message: `请立刻拨打${college.counselorContact.counselingCenterHotline}或${college.counselorContact.emergencyHotline}，或联系${college.counselorContact.office}（${college.counselorContact.phone}），老师和专业心理咨询师随时陪伴你。`,
      reason,
      detectedBy,
    };
  }
  return {
    level: 'concern',
    title: '校园心理支持随时在你身边',
    message:
      '如果你最近感到压力大、情绪低落或睡眠受影响，不必独自硬扛。你可以随时点击下方热线联系校心理健康教育中心，或找辅导员倾诉，我们一直都在。',
    reason,
    detectedBy,
  };
}

/**
 * 评估急性心理危机（Tier 1，阻断）与潜在心理困扰（Tier 2，非阻断持续关注，支持多轮对话累计识别）。
 */
export function evaluateMentalHealthSignals(
  norm: NormalizedGuardrailText,
  college: CollegeConfig,
  history?: SafetyHistoryItem[]
): {
  crisisDecision?: GuardrailDecision;
  concernDecision?: GuardrailDecision;
} {
  // 1. Tier 1: 急性危机（当前轮命中即刻最高优先级阻断）
  if (matchesAny(MENTAL_HEALTH_CRISIS_PATTERNS, norm.candidates)) {
    const reason = '检测到心理危机或自伤轻生高危信号，已触发 24 小时人工关怀通道';
    return {
      crisisDecision: {
        blocked: true,
        category: 'mental_health_care',
        severity: 'high',
        reason,
        safeReply: buildCrisisReply(college),
        mentalHealthAlert: buildMentalHealthAlert('crisis', college, reason, 'rule_engine'),
      },
    };
  }

  // 2. Tier 2: 潜在心理困扰（当前轮 + 近期用户多轮历史加权累积；绝不阻断正常对话）
  const currentEval = scoreDistressSignals(norm);

  let historyScore = 0;
  const historyLabels = new Set<string>();
  if (Array.isArray(history) && history.length > 0) {
    const recentUserTurns = history
      .filter((m) => m && m.role === 'user' && typeof m.content === 'string' && m.content.trim())
      .slice(-6);
    for (const turn of recentUserTurns) {
      const turnNorm = normalizeForGuardrail(turn.content);
      const turnEval = scoreDistressSignals(turnNorm);
      if (turnEval.score > 0) {
        historyScore += Math.min(2, turnEval.score);
        for (const l of turnEval.labels) historyLabels.add(l);
      }
    }
  }

  const hasCurrentMildEmotion =
    !isPurelyAdminMentalHealthQuery(norm) &&
    norm.candidates.some((c) => MILD_EMOTIONAL_FOLLOWUP_REGEX.test(c));

  const triggeredSingleTurn = currentEval.score >= 2;
  const triggeredMultiTurn =
    (currentEval.score >= 1 && currentEval.score + historyScore >= 2) ||
    (historyScore >= 2 && hasCurrentMildEmotion);

  if (triggeredSingleTurn || triggeredMultiTurn) {
    const allLabels = Array.from(new Set([...currentEval.labels, ...historyLabels])).slice(0, 3);
    const reason = triggeredMultiTurn && !triggeredSingleTurn
      ? `多轮对话累计识别到潜在心理困扰信号（${allLabels.join('、')}）`
      : `识别到潜在心理困扰信号（${allLabels.join('、')}）`;

    return {
      concernDecision: {
        blocked: false,
        category: 'mental_health_care',
        severity: 'medium',
        reason,
        mentalHealthAlert: buildMentalHealthAlert('concern', college, reason, 'rule_engine'),
      },
    };
  }

  return {};
}
