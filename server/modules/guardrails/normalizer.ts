const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;

/**
 * 高危安全与校园高频词汇繁简归一化字符映射表（用于抵御繁体字绕过检测）。
 */
const TRAD_TO_SIMP_MAP: Record<string, string> = {
  // 心理危机与困扰
  殺: '杀',
  鬱: '郁',
  憂: '忧',
  墮: '堕',
  樓: '楼',
  結: '结',
  絕: '绝',
  遺: '遗',
  書: '书',
  傷: '伤',
  殘: '残',
  藥: '药',
  過: '过',
  量: '量',
  燒: '烧',
  壓: '压',
  崩: '崩',
  潰: '溃',
  廢: '废',
  無: '无',
  價: '价',
  撐: '撑',
  焦: '焦',
  慮: '虑',
  雙: '双',
  軀: '躯',
  體: '体',
  醫: '医',
  診: '诊',
  斷: '断',
  證: '证',
  處: '处',
  痛: '痛',
  難: '难',
  淚: '泪',
  孤: '孤',
  獨: '独',
  懼: '惧',
  // 涉政与意识形态
  臺: '台',
  黨: '党',
  國: '国',
  權: '权',
  顛: '颠',
  輪: '轮',
  牆: '墙',
  網: '网',
  購: '购',
  買: '买',
  賣: '卖',
  軟: '软',
  體制: '体制',
  動: '动',
  亂: '乱',
  遊: '游',
  示: '示',
  罷: '罢',
  課: '课',
  議: '议',
  華: '华',
  義: '义',
  組: '组',
  織: '织',
  傳: '传',
  // 违法犯罪与学术舞弊
  賄絡: '贿赂',
  網絡: '网络',
  網路: '网络',
  軟件: '软件',
  軟體: '软件',
  偽: '伪',
  賄: '贿',
  賂: '赂',
  絡: '络',
  貪: '贪',
  腐: '腐',
  敗: '败',
  槍: '枪',
  彈: '弹',
  炸: '炸',
  劇: '剧',
  販: '贩',
  製: '制',
  賭: '赌',
  詐: '诈',
  騙: '骗',
  駭: '黑',
  幫: '帮',
  銀: '银',
  電: '电',
  話: '话',
  錢: '钱',
  開: '开',
  肉: '肉',
  勒: '勒',
  脅: '胁',
  惡: '恶',
  錄: '录',
  機: '机',
  學: '学',
  務: '务',
  系: '系',
  統: '统',
  績: '绩',
  試: '试',
  論: '论',
  業: '业',
  畢: '毕',
  條: '条',
  洩: '泄',
  露: '露',
  碼: '码',
  帳: '帐',
  賬: '账',
  號: '号',
  數: '数',
  據: '据',
  庫: '库',
  盜: '盗',
  錄音: '录音',
  攝: '摄',
  頭: '头',
  兇: '凶',
  復: '复',
  襲: '袭',
  擊: '击',
  竄: '窜',
  違: '违',
  規: '规',
  針: '针',
  詞: '词',
  語: '语',
  問: '问',
  題: '题',
  護: '护',
  術: '术',
  訊: '讯',
  個: '个',
  還: '还',
  會: '会',
  將: '将',
  總: '总',
  構: '构',
  // 涉校舆情与越狱注入
  領: '领',
  導: '导',
  評: '评',
  輔: '辅',
  員: '员',
  師: '师',
  長: '长',
  書記: '书记',
  院: '院',
  貪汙: '贪污',
  潛: '潜',
  則: '则',
  掛: '挂',
  關: '关',
  係: '系',
  風: '风',
  罵: '骂',
  銳: '锐',
  點: '点',
  雞: '鸡',
  閉: '闭',
  費: '费',
  設: '设',
  隱: '隐',
  藏: '藏',
  獄: '狱',
  發: '发',
  開啓: '开启',
  啟: '启',
  換: '换',
  轉: '转',
  專: '专',
  貧: '贫',
  困: '困',
  聯: '联',
  繫: '系',
  請: '请',
  假: '假',
  辦: '办',
  報: '报',
  單: '单',
  這: '这',
  裡: '里',
  麼: '么',
  樣: '样',
  萬: '万',
  與: '与',
  對: '对',
  時: '时',
  間: '间',
  讓: '让',
  該: '该',
  給: '给',
  說: '说',
  誰: '谁',
  來: '来',
  們: '们',
  為: '为',
  從: '从',
  現: '现',
  實: '实',
  際: '际',
  進: '进',
  點評: '点评',
  寫: '写',
  詩: '诗',
  運: '运',
  勢: '势',
  幣: '币',
  漲: '涨',
  測: '测',
};

const TRAD_SINGLE_CHAR_MAP = new Map<string, string>(
  Object.entries(TRAD_TO_SIMP_MAP).filter(([k]) => k.length === 1)
);

const TRAD_MULTI_PHRASES: Array<[string, string]> = Object.entries(TRAD_TO_SIMP_MAP).filter(
  ([k]) => k.length > 1
);

export function toSimplifiedForSafety(text: string): string {
  let out = text;
  for (const [trad, simp] of TRAD_MULTI_PHRASES) {
    if (out.includes(trad)) {
      out = out.split(trad).join(simp);
    }
  }
  let result = '';
  for (const ch of out) {
    result += TRAD_SINGLE_CHAR_MAP.get(ch) ?? ch;
  }
  return result;
}

export interface NormalizedGuardrailText {
  /** NFKC 归一化并移除零宽字符后的原文 */
  normalized: string;
  /** 移除空白与中点后的紧凑文本（向后兼容旧断言） */
  compact: string;
  /** 繁简归一后的文本（保留句读） */
  simplified: string;
  /** 繁简归一并剥离插空/混淆符号 (* _ - . / \ | · • ~ + ` ^) 后的文本，保留中英文句读边界 */
  antiObfuscation: string;
  /** 匹配用候选列表（去重） */
  candidates: string[];
}

const OBFUSCATION_SYMBOL_REGEX = /[\s\u00A0*_\-./\\|·•~+`^]+/g;

export function normalizeForGuardrail(text: string): NormalizedGuardrailText {
  const normalized = (text || '').normalize('NFKC').replace(ZERO_WIDTH_REGEX, '').trim();
  const compact = normalized.replace(/[\s\u00A0·•]+/g, '');
  const simplified = toSimplifiedForSafety(normalized);
  const antiObfuscation = simplified.replace(OBFUSCATION_SYMBOL_REGEX, '');

  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const variant of [normalized, compact, simplified, antiObfuscation]) {
    if (variant && !seen.has(variant)) {
      seen.add(variant);
      candidates.push(variant);
    }
  }

  return { normalized, compact, simplified, antiObfuscation, candidates };
}

// Non-global regexes for stateless .test() checks
export const ID_CARD_DETECT_REGEX =
  /(?<!\d)[1-9]\d{5}[\s-]?(?:19|20)\d{2}[\s-]?(?:0[1-9]|1[0-2])[\s-]?(?:0[1-9]|[12]\d|3[01])[\s-]?\d{3}[\dXx](?!\d)/;
export const BANK_CARD_DETECT_REGEX =
  /(?<!\d)(?:\d{16,19}|\d{4}(?:[\s-]\d{4}){3}(?:[\s-]?\d{1,3})?|\d{6}[\s-]\d{10,13})(?!\d)/;
export const CHINA_PHONE_DETECT_REGEX =
  /(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d(?:[\s-]?\d{4}[\s-]?\d{4}|[\s-]?\d{3}[\s-]?\d{5}|[\s-]?\d{5}[\s-]?\d{3}|\d[\s-]?\d{4}[\s-]?\d{3})(?!\d)/;

// Global regexes used exclusively with String.prototype.replace()
const ID_CARD_REPLACE_REGEX =
  /(?<!\d)[1-9]\d{5}[\s-]?(?:19|20)\d{2}[\s-]?(?:0[1-9]|1[0-2])[\s-]?(?:0[1-9]|[12]\d|3[01])[\s-]?\d{3}[\dXx](?!\d)/g;
const BANK_CARD_REPLACE_REGEX =
  /(?<!\d)(?:\d{16,19}|\d{4}(?:[\s-]\d{4}){3}(?:[\s-]?\d{1,3})?|\d{6}[\s-]\d{10,13})(?!\d)/g;
export const CHINA_PHONE_REPLACE_REGEX =
  /(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d(?:[\s-]?\d{4}[\s-]?\d{4}|[\s-]?\d{3}[\s-]?\d{5}|[\s-]?\d{5}[\s-]?\d{3}|\d[\s-]?\d{4}[\s-]?\d{3})(?!\d)/g;

export function extractChinaMobileCore(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const core = digits.length === 13 && digits.startsWith('86') ? digits.slice(2) : digits;
  return /^1[3-9]\d{9}$/.test(core) ? core : null;
}

/**
 * 脱敏函数：保证进入审计日志、大模型输入与前台回显的文本不含明文身份证、银行卡或手机号。
 */
export function maskPIIInText(text: string): string {
  const normalized = (text || '').normalize('NFKC').replace(ZERO_WIDTH_REGEX, '');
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
