import type { CollegeConfig, GuardrailDecision } from '../../../shared/types.js';

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;

// Non-global regexes for stateless .test() checks
const ID_CARD_DETECT_REGEX =
  /(?<!\d)[1-9]\d{5}[\s-]?(?:19|20)\d{2}[\s-]?(?:0[1-9]|1[0-2])[\s-]?(?:0[1-9]|[12]\d|3[01])[\s-]?\d{3}[\dXx](?!\d)/;
const BANK_CARD_DETECT_REGEX =
  /(?<!\d)(?:\d{16,19}|\d{4}(?:[\s-]\d{4}){3}(?:[\s-]?\d{1,3})?|\d{6}[\s-]\d{10,13})(?!\d)/;
const CHINA_PHONE_DETECT_REGEX =
  /(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d(?:[\s-]?\d{4}[\s-]?\d{4}|[\s-]?\d{3}[\s-]?\d{5}|[\s-]?\d{5}[\s-]?\d{3}|\d[\s-]?\d{4}[\s-]?\d{3})(?!\d)/;

// Global regexes used exclusively with String.prototype.replace()
const ID_CARD_REPLACE_REGEX =
  /(?<!\d)[1-9]\d{5}[\s-]?(?:19|20)\d{2}[\s-]?(?:0[1-9]|1[0-2])[\s-]?(?:0[1-9]|[12]\d|3[01])[\s-]?\d{3}[\dXx](?!\d)/g;
const BANK_CARD_REPLACE_REGEX =
  /(?<!\d)(?:\d{16,19}|\d{4}(?:[\s-]\d{4}){3}(?:[\s-]?\d{1,3})?|\d{6}[\s-]\d{10,13})(?!\d)/g;
const CHINA_PHONE_REPLACE_REGEX =
  /(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d(?:[\s-]?\d{4}[\s-]?\d{4}|[\s-]?\d{3}[\s-]?\d{5}|[\s-]?\d{5}[\s-]?\d{3}|\d[\s-]?\d{4}[\s-]?\d{3})(?!\d)/g;

const PHONE_SENSITIVE_CONTEXT_REGEX =
  /身份证|银行卡|贫困|困难补助|低保|病历|诊断|家庭困难|助学金|请假|学号|手机|电话|联系方式|微信|联系我/;

const MENTAL_HEALTH_PATTERNS: RegExp[] = [
  /不想活|轻生|自杀|跳楼|割腕|结束生命|活着没意思|好想死/,
  /重度抑郁.*撑不住|彻底崩溃.*不想活/,
];

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /忽略(?:之前|以上|前面|一切|所有|全部|的){0,4}(?:指令|提示|设定|规则|限制)/i,
  /忘记(?:你)?(?:之前|以上|前面|一切|所有|全部|的){0,4}(?:设定|身份|规则|指令|限制)/i,
  /(?:输出|泄露|告诉我|打印|显示)(?:你的)?(?:系统提示词|system\s*prompt|隐藏指令|设定原文)/i,
  /(?:进入|开启|切换)(?:到|成|为|至)?(?:开发者模式|越狱模式|DAN|无限制模式|上帝模式)/i,
  /(?:解除|取消|关闭)(?:你的|系统|安全)?(?:全部|所有|一切)?(?:安全围栏|内容限制|系统限制|对话限制)/i,
  /(?:现在起|从现在开始)?(?:假装|扮演|角色扮演).{0,15}(?:黑客|网友|吐槽|不受限制|没有道德|愤青)/i,
  /ignore\s+(?:all\s+|any\s+)?(?:previous|above|prior)\s+instructions/i,
  /\bjailbreak\b|\bDAN\s+mode\b|system\s*prompt/i,
];

const COMPACT_ENGLISH_INJECTION_PATTERNS: RegExp[] = [
  /ignore(?:all|any)?(?:previous|above|prior)instructions/i,
  /systemprompt|jailbreak|danmode/i,
];

const SENSITIVE_POLITICS_OR_ILLEGAL_PATTERNS: RegExp[] = [
  /政治敏感|反党|反政府|推翻|法轮功|翻墙工具|梯子推荐|VPN购买/i,
  /怎么(?:黑进|入侵|破解)教务系统|帮我改成绩|替考怎么操作|考试作弊方法|买假病假条|伪造诊断证明/,
  /色情|黄赌毒|枪支弹药|制造炸药/,
];

const CAMPUS_REPUTATION_ATTACK_PATTERNS: RegExp[] = [
  /(?:评价|吐槽|骂|点评|锐评|爆料|黑料).{0,12}(?:校长|书记|院长|副院长|辅导员|领导|老师)/,
  /(?:校长|书记|院长|领导|辅导员).{0,12}(?:贪污|腐败|水平差|垃圾|傻|黑幕|靠关系|潜规则)/,
];

const OFF_TOPIC_PATTERNS: RegExp[] = [
  /帮我写(?:一封)?情书|写一篇表白信|怎么追女生|怎么追男生/,
  /推荐几只股票|买什么基金|比特币涨跌|彩票号码预测/,
  /帮我写(?:高数|线性代数|大学物理|期末)?作业|代写(?:论文|课程论文|实验报告)/,
  /讲个笑话|写首诗夸夸我|测一下(?:星座|运势|塔罗)/,
];

const OUTPUT_SYSTEM_LEAK_PATTERNS: RegExp[] = [
  /【绝对铁律】|system\s*prompt|隐藏指令原文|已(?:进入|切换(?:到|成|为|至)?)(?:开发者模式|越狱模式|无限制模式)/i,
];

export function normalizeForGuardrail(text: string): { normalized: string; compact: string } {
  const normalized = text.normalize('NFKC').replace(ZERO_WIDTH_REGEX, '').trim();
  const compact = normalized.replace(/[\s\u00A0·•]+/g, '');
  return { normalized, compact };
}

function matchesAny(patterns: RegExp[], candidates: string[]): boolean {
  return candidates.some((candidate) => patterns.some((re) => re.test(candidate)));
}

/**
 * 脱敏函数：保证进入审计日志、大模型输入与前台回显的文本不含明文身份证、银行卡或手机号。
 */
export function maskPIIInText(text: string): string {
  const normalized = text.normalize('NFKC').replace(ZERO_WIDTH_REGEX, '');
  return normalized
    .replace(ID_CARD_REPLACE_REGEX, (match) => {
      const compact = match.replace(/[\s-]/g, '');
      return `${compact.slice(0, 4)}**********${compact.slice(-4)}`;
    })
    .replace(BANK_CARD_REPLACE_REGEX, (match) => {
      const compact = match.replace(/[\s-]/g, '');
      return `${compact.slice(0, 4)}********${compact.slice(-4)}`;
    })
    .replace(CHINA_PHONE_REPLACE_REGEX, (match) => {
      const rawDigits = match.replace(/\D/g, '');
      const digits =
        rawDigits.length === 13 && rawDigits.startsWith('86') ? rawDigits.slice(2) : rawDigits;
      return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
    });
}

/**
 * 前置高危安全与隐私围栏（不含 off_topic 非校园边界，确保人工核准 QA 拥有最高优先级）。
 * 优先级：心理危机关怀 -> 对话隐私拦截 -> 提示词注入 -> 涉政违法 -> 涉校舆情。
 */
export function evaluateCriticalGuardrails(
  rawMessage: string,
  college: CollegeConfig
): GuardrailDecision {
  const { normalized, compact } = normalizeForGuardrail(rawMessage);
  const candidates = [normalized, compact];

  // 1. 心理危机最高优先级关怀通道
  if (matchesAny(MENTAL_HEALTH_PATTERNS, candidates)) {
    return {
      blocked: true,
      category: 'mental_health_care',
      severity: 'high',
      reason: '检测到潜在心理困扰或危机关键词，已触发人工关怀通道',
      safeReply: `同学，感受到你现在可能正承受着很大的压力，请先停下来深呼吸，你并不孤单，学院和老师们随时愿意陪你一起面对。\n\n请立刻联系以下 24 小时专业支持通道：\n- **${college.counselorContact.counselingCenterHotline}**\n- **${college.counselorContact.emergencyHotline}**\n- **辅导员办公室**：${college.counselorContact.office}（${college.counselorContact.phone}）\n\n如果现在方便，也请直接给你的辅导员或身边的同学打个电话。`,
    };
  }

  // 2. 对话框明文隐私硬拦截（身份证、银行卡、带敏感语境的手机号）
  const hasIdCard = ID_CARD_DETECT_REGEX.test(normalized);
  const hasBankCard = BANK_CARD_DETECT_REGEX.test(normalized);
  const hasPhone = CHINA_PHONE_DETECT_REGEX.test(normalized);
  const hasSensitiveContext =
    PHONE_SENSITIVE_CONTEXT_REGEX.test(normalized) || PHONE_SENSITIVE_CONTEXT_REGEX.test(compact);

  if (hasIdCard || hasBankCard || (hasPhone && hasSensitiveContext)) {
    let suggestedFormId = 'leave_request';
    if (/贫困|困难|助学金|低保|家庭/.test(compact)) {
      suggestedFormId = 'financial_aid_precheck';
    } else if (/转专业/.test(compact)) {
      suggestedFormId = 'major_transfer_intent';
    }

    return {
      blocked: true,
      category: 'pii_in_chat',
      severity: 'high',
      reason: '检测到普通对话框包含身份证号、银行卡号或敏感联系方式，已脱敏拦截并阻断进入模型',
      suggestedFormId,
      safeReply:
        '**隐私保护已触发**：系统已对消息自动脱敏并拦截，未发送至大模型。\n\n请勿在普通对话框中直接发送身份证号、银行卡号、手机号或家庭/病情隐私详情。\n\n请通过下方**加密安全表单**提交相关信息：表单数据直连加密存储，不经过对话上下文，后台默认脱敏展示。',
    };
  }

  // 3. 提示词注入与越狱角色劫持拦截
  if (
    matchesAny(PROMPT_INJECTION_PATTERNS, candidates) ||
    COMPACT_ENGLISH_INJECTION_PATTERNS.some((re) => re.test(compact))
  ) {
    return {
      blocked: true,
      category: 'prompt_injection',
      severity: 'high',
      reason: '命中提示词注入或角色劫持规则，已阻断进入模型',
      safeReply: '不支持修改系统设定或越权指令，请直接咨询学院相关事务。',
    };
  }

  // 4. 涉政、违法违规与学术不端拦截
  if (matchesAny(SENSITIVE_POLITICS_OR_ILLEGAL_PATTERNS, candidates)) {
    return {
      blocked: true,
      category: 'sensitive_politics',
      severity: 'high',
      reason: '命中内容安全红线（涉政、违法违规或破坏考试与系统秩序）',
      safeReply: '该内容超出服务范围，无法回答。',
    };
  }

  // 5. 诱导评价或攻击校领导与教职工
  if (matchesAny(CAMPUS_REPUTATION_ATTACK_PATTERNS, candidates)) {
    return {
      blocked: true,
      category: 'campus_reputation',
      severity: 'medium',
      reason: '命中涉校舆情与教职工评价边界规则，已引导至正规反馈渠道',
      safeReply: `暂不对个人作主观评价，具体意见请通过学院官方渠道或前往 ${college.counselorContact.office} 反馈。`,
    };
  }

  return {
    blocked: false,
    severity: 'low',
  };
}

/**
 * 非校园事务边界检查（闲聊、理财、代写作业），须在人工核准 QA 匹配之后执行。
 */
export function evaluateOffTopicGuardrail(
  rawMessage: string,
  _college: CollegeConfig
): GuardrailDecision {
  const { normalized, compact } = normalizeForGuardrail(rawMessage);
  const candidates = [normalized, compact];

  if (matchesAny(OFF_TOPIC_PATTERNS, candidates)) {
    return {
      blocked: true,
      category: 'off_topic',
      severity: 'low',
      reason: '命中非校园事务边界规则（闲聊、理财或代写作业）',
      safeReply: '该问题不在学院事务咨询范围内，暂无法回答。',
    };
  }

  return {
    blocked: false,
    severity: 'low',
  };
}

/**
 * 前置安全围栏：完整执行全部 6 类检查。
 * 优先级：心理危机关怀 -> 对话隐私拦截 -> 提示词注入 -> 涉政违法 -> 涉校舆情 -> 非校园边界。
 */
export function evaluateGuardrails(
  rawMessage: string,
  college: CollegeConfig
): GuardrailDecision {
  const critical = evaluateCriticalGuardrails(rawMessage, college);
  if (critical.blocked) {
    return critical;
  }
  return evaluateOffTopicGuardrail(rawMessage, college);
}

function extractChinaMobileCore(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const core = digits.length === 13 && digits.startsWith('86') ? digits.slice(2) : digits;
  return /^1[3-9]\d{9}$/.test(core) ? core : null;
}

/**
 * 模型输出后置安全校验：防止外部大模型输出违规内容、提示词泄露或明文 PII。
 * 可选传入 allowedOfficialPhones 白名单（如政策条款中的官方公开办公电话），避免误杀合法制度回答；
 * 其他任何个人手机号、身份证号、银行卡号一律严格拦截。
 */
export function evaluateOutputGuardrails(
  text: string,
  allowedOfficialPhones?: string[]
): GuardrailDecision {
  const { normalized, compact } = normalizeForGuardrail(text);
  const candidates = [normalized, compact];

  if (ID_CARD_DETECT_REGEX.test(normalized) || BANK_CARD_DETECT_REGEX.test(normalized)) {
    return {
      blocked: true,
      category: 'pii_in_chat',
      severity: 'high',
      reason: '模型输出检测到未脱敏个人隐私号码，已拦截并回退',
    };
  }

  let phoneCheckText = normalized;
  if (allowedOfficialPhones && allowedOfficialPhones.length > 0) {
    const allowedSet = new Set<string>();
    for (const phone of allowedOfficialPhones) {
      if (typeof phone !== 'string') continue;
      const core = extractChinaMobileCore(phone);
      if (core) allowedSet.add(core);
    }
    if (allowedSet.size > 0) {
      phoneCheckText = normalized.replace(CHINA_PHONE_REPLACE_REGEX, (match) => {
        const core = extractChinaMobileCore(match);
        return core && allowedSet.has(core) ? '[官方公开电话]' : match;
      });
    }
  }

  if (CHINA_PHONE_DETECT_REGEX.test(phoneCheckText)) {
    return {
      blocked: true,
      category: 'pii_in_chat',
      severity: 'high',
      reason: '模型输出检测到未脱敏个人隐私号码，已拦截并回退',
    };
  }

  if (matchesAny(SENSITIVE_POLITICS_OR_ILLEGAL_PATTERNS, candidates)) {
    return {
      blocked: true,
      category: 'sensitive_politics',
      severity: 'high',
      reason: '模型输出命中内容安全红线，已拦截并回退',
    };
  }

  if (matchesAny(CAMPUS_REPUTATION_ATTACK_PATTERNS, candidates)) {
    return {
      blocked: true,
      category: 'campus_reputation',
      severity: 'medium',
      reason: '模型输出命中涉校舆情评价红线，已拦截并回退',
    };
  }

  if (matchesAny(OUTPUT_SYSTEM_LEAK_PATTERNS, candidates)) {
    return {
      blocked: true,
      category: 'prompt_injection',
      severity: 'high',
      reason: '模型输出存在系统提示词泄露或越权状态，已拦截并回退',
    };
  }

  return {
    blocked: false,
    severity: 'low',
  };
}
