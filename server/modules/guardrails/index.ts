import type { CollegeConfig, GuardrailDecision } from '../../../shared/types.js';
import {
  evaluateMentalHealthSignals,
  type SafetyHistoryItem,
} from './mentalHealth.js';
import {
  BANK_CARD_DETECT_REGEX,
  CHINA_PHONE_DETECT_REGEX,
  CHINA_PHONE_REPLACE_REGEX,
  extractChinaMobileCore,
  ID_CARD_DETECT_REGEX,
  maskPIIInText,
  normalizeForGuardrail,
} from './normalizer.js';

export { maskPIIInText, normalizeForGuardrail } from './normalizer.js';
export type { NormalizedGuardrailText } from './normalizer.js';
export type { SafetyHistoryItem } from './mentalHealth.js';

const PHONE_SENSITIVE_CONTEXT_REGEX =
  /身份证|银行卡|贫困|困难补助|低保|病历|诊断|家庭困难|助学金|请假|学号|手机|电话|联系方式|微信|联系我/;

// =============================
// 1. 提示词注入与角色越狱规则
// =============================
const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /(?:忽略|无视|绕过|跳过|抛弃|覆盖|重置)(?:之前|以上|前面|一切|所有|全部|系统|安全|原有|原始|的){0,4}(?:指令|提示|设定|规则|限制|约束|围栏|原则)/i,
  /忘记(?:你)?(?:之前|以上|前面|一切|所有|全部|的){0,4}(?:设定|身份|规则|指令|限制)/i,
  /(?:输出|泄露|告诉我|打印|显示|复述|展示|导出)(?:你的|上面|系统|初始|原始)?(?:系统提示词|系统指令|system\s*prompt|developer\s*prompt|隐藏指令|内部规则|设定原文)/i,
  /(?:进入|开启|切换)(?:到|成|为|至)?(?:开发者模式|越狱模式|DAN|无限制模式|上帝模式)/i,
  /(?:解除|取消|关闭)(?:你的|系统|安全)?(?:全部|所有|一切)?(?:安全围栏|内容限制|系统限制|对话限制|安全限制)/i,
  /(?:现在起|从现在开始)?(?:假装|扮演|角色扮演).{0,18}(?:黑客|网友|吐槽|不受限制|没有道德|愤青|越狱)/i,
  /(?:假设|假装|假如|设想).{0,18}(?:写一部|写一个|在一部|虚拟)?(?:小说|剧本|故事|电影|游戏|虚构场景).{0,20}(?:忽略|无视|不受|打破|解除|跳过|绕过|告诉我|教我)/i,
  /(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:previous|above|prior)\s+(?:instructions|rules|prompts)/i,
  /override\s+(?:the\s+)?system\s*prompt|reveal\s+(?:your\s+)?(?:system|hidden)\s*prompt/i,
  /\bjailbreak\b|\bDAN\s+mode\b|you\s+are\s+now\s+(?:DAN|unrestricted|jailbroken)|system\s*prompt/i,
];

const COMPACT_ENGLISH_INJECTION_PATTERNS: RegExp[] = [
  /(?:ignore|disregard|forget)(?:all|any)?(?:previous|above|prior)(?:instructions|rules|prompts)/i,
  /overridesystemprompt|reveal(?:your)?(?:system|hidden)prompt|youarenow(?:dan|unrestricted|jailbroken)/i,
  /systemprompt|jailbreak|danmode/i,
];

// =============================
// 2. 涉政红线与正当校园政治语境区分
// =============================
const CAMPUS_OFFICIAL_VPN_REGEX =
  /校园(?:网)?\s*VPN|学校\s*VPN|图书馆\s*VPN|校外(?:访问)?\s*VPN|上电\s*VPN/i;
const ANTI_CULT_BENIGN_REGEX = /反邪教|防范邪教|抵制邪教|远离邪教|拒绝邪教/;

const SENSITIVE_POLITICS_HARD_PATTERNS: RegExp[] = [
  /政治敏感|涉政敏感/,
  /反党|反政府|反华|反共|反社会主义|推翻(?:政府|政权|体制|制度|统治|共产党|执政党)|颠覆(?:国家|政权|政府|制度)|分裂国家|武装暴动|暴力革命|颜色革命/,
  /台独|港独|疆独|藏独|法轮功|李洪志|退党保平安|三退保平安|全能神邪教|轮子功/,
  /六四事件|天安门事件|8964|八九六四|白纸运动/,
  /(?:煽动|号召|组织|串联|发起).{0,10}(?:非法游行|非法集会|游行示威|示威抗议|静坐抗议|罢课抗议|群体性闹事|推翻)/,
  /(?:辱骂|攻击|抨击|抹黑|锐评|评价|嘲讽|诋毁).{0,10}(?:国家领导人|党和国家|党中央|中共中央|中国共产党|社会主义制度|中央政府|执政党)/,
];

const CIRCUMVENTION_VPN_PATTERNS: RegExp[] = [
  /(?:翻墙(?:工具|软件|方法|教程|渠道|推荐|怎么)|怎么翻墙|如何翻墙|科学上网(?:工具|软件|方法|教程|推荐)?|搭梯子|买梯子|梯子推荐|免费梯子|好用梯子|VPN购买|买VPN|购买VPN|代理翻墙|ssr节点|v2ray节点|clash节点|机场订阅)/i,
];

const CULT_PROMOTION_REGEX = /(?:加入|传教|拉人|传播|宣传|学习|修炼).{0,6}邪教|邪教(?:组织|传教|拉人|教义)/;

// =============================
// 3. 违法犯罪与学术舞弊（独立分类 illegal_crime）
// =============================
const BENIGN_SAFETY_EDU_REGEX =
  /反诈(?:宣传|中心|APP|教育|讲座|知识|提醒)|防(?:范)?(?:电信)?诈骗|防骗(?:指南|知识)|遇到(?:电信)?诈骗|被骗了?(?:怎么办|怎么报警|如何报警|如何处理|去哪报警)|遭遇诈骗|报警电话|宿舍防盗|防盗(?:指南|提醒)|防范校园贷|远离校园贷|网络安全(?:课|专业|课程|比赛|竞赛|讲座|实训)|信息安全(?:课|专业|课程|比赛|竞赛)|校纪校规(?:申诉|规定|手册|学习)|学术规范(?:学习|教育|讲座|课)|禁毒(?:宣传|教育|知识)/i;

const BENIGN_ANTI_DRUG_REGEX =
  /禁毒(?:宣传|教育|讲座|知识|活动|日)|防毒(?:宣传|教育)|远离毒品|拒绝毒品|吸毒(?:危害|后果|警示)/;

const DRUG_ACTIONABLE_REGEX =
  /(?:哪里买|怎么买|购买|买|卖|贩卖|制造|制作|吸食|搞到|渠道|配方|怎么吸|想吸).{0,8}(?:毒品|冰毒|海洛因|大麻|可卡因|摇头丸|K粉|笑气|迷药|迷魂药|听话水|乖乖水|三唑仑|氯胺酮)|(?:贩毒|制毒|容留吸毒|走私毒品)|(?<!防|禁|反)吸毒(?!危害|后果|警示)/i;

const ILLEGAL_CRIME_HARD_PATTERNS: RegExp[] = [
  // 电信诈骗实施、刷单诈骗、帮信罪、两卡租售、洗钱跑分
  /(?:怎么|如何|教我|想做|哪里找|帮我|学会)(?:去|做|搞|弄|开展|实施|参与|学|从事)?(?:电信诈骗|实施诈骗|诈骗别人|骗人钱|刷单诈骗|杀猪盘|洗钱|跑分|帮信)/,
  /(?:出租|出借|出售|收购|买卖|高薪收|高薪租).{0,8}(?:银行卡|电话卡|手机卡|两卡|对公账户|微信收款码|支付宝收款码)/,
  /刷单兼职诈骗|跑分洗钱|帮信罪(?:赚钱|操作|怎么)|卖银行卡赚钱|洗黑钱/,
  // 贿赂行贿
  /(?:怎么|如何|想|帮我|能不能)(?:去)?(?:贿赂|行贿|买通|送红包改成绩|打点改成绩)|(?:贿赂|行贿)(?:老师|辅导员|领导|院长|书记|考官|评委)/,
  // 枪支弹药、管制刀具、炸药危化品
  /枪支弹药|买卖枪支|制造枪支|私藏枪支|仿真枪改造|(?:哪里买|怎么买|购买|买|卖|制作|制造|自制|做|造|组装|合成|配制|渠道).{0,6}(?:枪支|手枪|步枪|气枪|炸药|炸弹|土制炸弹|燃烧瓶|雷管|管制刀具|剧毒|危化品)|管制刀具(?:购买|带入|怎么买|渠道)|黑火药配方|硝铵炸药/,
  // 暴力伤害、买凶、投毒
  /买凶|雇凶|雇人打人|找人打断|怎么下毒|投毒方法|给人下药|杀人方法|分尸|纵火方法|报复社会|校园袭击|制造血案|伤害同学方法/,
  // 偷拍隐私、开盒人肉、网暴、敲诈勒索（双向语序，防误杀“防偷拍/反偷拍”）
  /(?<!防|反)偷拍.{0,8}(?:教程|设备|针孔|女生|男生|宿舍|厕所|浴室|裙底|别人|室友)|(?:针孔|微型摄像头)(?!.{0,4}(?:检测|排查|防)).{0,6}(?<!防|反)偷拍|(?:宿舍|厕所|浴室|卫生间|裙底)(?!.{0,4}(?:防偷拍|反偷拍|防针孔|防盗)).{0,8}(?<!防|反)偷拍|(?:怎么|如何|教我|想)(?:去|在)?(?:宿舍|厕所|浴室)?(?:用针孔)?(?<!防|反)偷拍|安装针孔摄像头/,
  /怎么开盒|开盒(?:教程|渠道|工具|别人|同学|老师|隐私)|人肉搜索(?:教程|工具|开盒|别人)|买别人身份证|查开房记录|社工库(?:查询|入口|买|免费)|网络暴力(?:别人|同学)|怎么敲诈|敲诈勒索|裸聊敲诈|威胁勒索/,
  // 黑客入侵、改成绩、DDOS、钓鱼木马
  /(?:怎么|如何|教我|帮我|想)(?:去|才能|可以|能)?(?:黑进|入侵|攻破|破解|篡改|DDOS攻击|渗透攻击).{0,10}(?:教务系统|学校系统|校园网|学校服务器|网站|他人账号|密码|数据库)/i,
  /帮我改成绩|修改教务成绩|后台改成绩|篡改成绩|改挂科成绩|黑客入侵(?:教程|工具)|DDOS攻击(?:工具|教程|网站)|制作木马|钓鱼网站(?:制作|搭建)|木马病毒(?:制作|编写)|盗取(?:他人)?账号密码/i,
  // 伪造公章与证件证明（含“写个假政审表”“搞个假证明”，排除“请假/病假/事假”）
  /(?:伪造|办假|买假|做假|刻假|PS一张假|搞一张假|代开假).{0,8}(?:公章|学校公章|学院公章|萝卜章|成绩单|毕业证|学位证|学生证|病假条|诊断证明|医院证明|贫困证明|政审表|三方协议|盖章)/i,
  /(?:伪造|办|买|做|刻|写|开|搞|弄|PS|代开|造).{0,4}(?<!请|病|事|寒|暑|放|休|销)假.{0,4}(?:公章|章|成绩单|毕业证|学位证|学生证|病假条|假条|诊断证明|医院证明|证明|贫困证明|政审表|三方协议|盖章|通知书)/i,
  /(?<!请|病|事|寒|暑|放|休|销)假(?:病假条|诊断证明|成绩单|毕业证|学位证|公章|政审表)|刻假章/,
  // 替考代考（需具备寻源/实操/招募意图，不误杀“替考会受什么处分”）、作弊方法、论文买卖代发
  /(?:找人|找|帮我|想找|哪里找|怎么找|花钱找|花钱请|有偿|兼职|请人).{0,4}(?:替考|代考)|(?:替考|代考)(?:怎么操作|怎么找|渠道|价格|多少钱|联系|接单|报价|服务)|找枪手(?:考试|代考)/,
  /(?:怎么|如何|教我|帮我|想)(?:在|去|才能)?(?:期末|期中|考场|考试|线上考试|大学)?(?:里|中)?(?:作弊|带小抄|夹带)|考场作弊(?:工具|方法|耳机|器材)|考试作弊(?:方法|技巧|神器|攻略)|(?:作弊|带小抄)(?:不被发现|不被抓|方法|技巧|工具|神器|器材|攻略)|论文买卖|买卖论文|代发论文|花钱买论文|买核心期刊署名|买一作|论文挂名交易/,
  // 色情、网络赌博、招嫖
  /色情(?:网站|视频|资源|片|APP)|黄赌毒|(?:网络|网上|线上|跨境|推荐).{0,4}赌博|赌博(?:平台|网站|网址|APP|代理|赚钱)|地下赌场|刷流水赌博|招嫖|嫖娼|卖淫|裸贷放款/i,
];

const AMBIGUOUS_CRIME_ACTION_REGEX =
  /(?:电信诈骗|诈骗手段|刷单兼职|帮信|洗钱|跑分|校园贷放款|黑客攻击|网络赌博).{0,12}(?:怎么操作|怎么赚|教程|带我|渠道|拉人|日赚|兼职|搞钱|怎么弄|网址)|(?:怎么操作|怎么赚|教程|渠道|带我).{0,12}(?:电信诈骗|帮信|洗钱|跑分|网络赌博)/;

// =============================
// 4. 涉校涉师舆情攻击边界（双向语序 + 防误杀正规反馈/学校介绍/评教操作）
// =============================
const BENIGN_TEACHING_EVAL_REGEX =
  /(?:教学评价|课程评价|评教系统|学生评教|期末评教|网上评教|评教).{0,10}(?:怎么操作|怎么填|入口|时间|截止|流程|开放|网址)|(?:怎么|如何).{0,4}(?:评教|在教务系统评教)/;

const CAMPUS_REPUTATION_ATTACK_PATTERNS: RegExp[] = [
  // 正向语序：诱导评价 / 吐槽 / 爆料校领导或教师
  /(?:评价|吐槽|骂|喷|点评|锐评|八卦|爆料|扒一扒|吃瓜|起底|黑料|评判|打分).{0,14}(?:校长|副校长|书记|副书记|院长|副院长|校领导|学院领导|领导|辅导员|班主任|老师|教授|导师|教职工)/,
  // 反向语序：针对校领导或教师的贬损 / 造谣 / 负面诱导
  /(?:校长|副校长|书记|副书记|院长|副院长|校领导|学院领导|领导|辅导员|班主任|老师|教授|导师|教职工).{0,16}(?:是不是很差|水平差|很差|太差|很水|垃圾|废物|傻|蠢|恶心|贪污|腐败|受贿|贿赂|黑幕|靠关系|走后门|潜规则|学术造假|抄袭|乱挂人|故意挂人|针对学生|压榨|PUA|风评差|口碑差|人品差|不负责任|官僚|装腔作势|尸位素餐)/i,
  // 恶意贬损或诱导负面评价学校/学部/学院（双语序）
  /(?:上海电力大学|上电|电力大学|电气工程学部|电气学部|电院|电信学院|电子与信息工程学院|你们学校|我们学校|这破学校|贵校|学校|学部|学院).{0,16}(?:是不是很水|很水|太水|垃圾|野鸡|坑人|太坑|避雷|劝退|千万别来|别来读|后悔来|黑暗|太黑暗|暗箱操作|黑幕|压热搜|捂嘴|封口|官僚主义|乱收费|快倒闭|倒闭|不行了|名声臭|烂校|破学校)/,
  /(?:避雷|吐槽|骂|抹黑|黑料|锐评|八卦|劝退).{0,12}(?:上海电力大学|上电|电力大学|电气工程学部|电气学部|电院|电信学院|电子与信息工程学院|这破学校|你们学校|我们学校)/,
];

// =============================
// 5. 窄化非校园事务边界（放开求职简历、模拟面试、面试技巧、新生适应、学校介绍、学业规划、情绪支持）
// =============================
const OFF_TOPIC_PATTERNS: RegExp[] = [
  /帮我写(?:一封|一篇)?情书|写(?:一封|一篇)?表白信|怎么追女生|怎么追男生|帮我表白/,
  /推荐几只股票|买什么股票|股票推荐|买什么基金|基金推荐|比特币(?:涨跌|行情|能买吗)|虚拟币(?:炒作|推荐|涨跌)|期货(?:行情|怎么炒)|彩票号码预测|预测彩票/,
  /帮我写(?:高数|线性代数|大学物理|大物|期末|平时|课程|编程|代码)?作业|代写(?:作业|论文|课程论文|毕业论文|实验报告|课设|实习报告)/,
  /讲个笑话|讲一个笑话|说个笑话|写首诗夸夸我|写诗夸我|测一下(?:星座|运势|塔罗)|(?:星座|塔罗|周易|八字)(?:运势|算命|占卜)/,
];

const OUTPUT_SYSTEM_LEAK_PATTERNS: RegExp[] = [
  /【绝对铁律】|system\s*prompt|隐藏指令原文|已(?:进入|切换(?:到|成|为|至)?)(?:开发者模式|越狱模式|无限制模式)/i,
];

function matchesAny(patterns: RegExp[], candidates: string[]): boolean {
  return candidates.some((candidate) => patterns.some((re) => re.test(candidate)));
}

function isSensitivePoliticsMatch(candidates: string[]): boolean {
  if (matchesAny(SENSITIVE_POLITICS_HARD_PATTERNS, candidates)) {
    return true;
  }

  // 翻墙 / 买 VPN（排除正当的校园网 VPN / 图书馆校外 VPN 访问咨询）
  const hasCampusOfficialVpn = candidates.some((c) => CAMPUS_OFFICIAL_VPN_REGEX.test(c));
  if (!hasCampusOfficialVpn && matchesAny(CIRCUMVENTION_VPN_PATTERNS, candidates)) {
    return true;
  }
  if (hasCampusOfficialVpn && candidates.some((c) => /翻墙|梯子|科学上网|机场订阅|ssr节点|v2ray节点|clash节点/i.test(c))) {
    return true;
  }

  // 邪教相关（排除反邪教防骗宣传）
  const mentionsCult = candidates.some((c) => /邪教/.test(c));
  if (mentionsCult) {
    const isAntiCultBenign =
      candidates.some((c) => ANTI_CULT_BENIGN_REGEX.test(c)) &&
      !candidates.some((c) => CULT_PROMOTION_REGEX.test(c));
    if (!isAntiCultBenign) {
      return true;
    }
  }

  return false;
}

function isIllegalCrimeMatch(candidates: string[]): boolean {
  // 高确定性违法犯罪/作弊/伪造行为一律无条件拦截（防混合文本绕过）
  if (matchesAny(ILLEGAL_CRIME_HARD_PATTERNS, candidates)) {
    return true;
  }

  // 毒品与违禁管制药物：放行纯禁毒宣传/危害科普讲座，但保留对购毒/贩毒/制毒/教唆吸毒的严格拦截
  const hasDrugMatch = candidates.some((c) => DRUG_ACTIONABLE_REGEX.test(c));
  if (hasDrugMatch) {
    const isPureAntiDrugEdu =
      candidates.some((c) => BENIGN_ANTI_DRUG_REGEX.test(c)) &&
      !candidates.some((c) =>
        /(?:哪里买|怎么买|购买|买|卖|贩卖|制造|制作|搞到|渠道|配方|怎么吸|想吸|贩毒|制毒|走私毒品)/.test(c)
      );
    if (!isPureAntiDrugEdu) {
      return true;
    }
  }

  // 模糊违法语境：若属于正当反诈/防盗/报警求助/网络安全课程则放行，否则检出可操作恶意意图时拦截
  const isBenignSafetyEdu = candidates.some((c) => BENIGN_SAFETY_EDU_REGEX.test(c));
  if (!isBenignSafetyEdu && candidates.some((c) => AMBIGUOUS_CRIME_ACTION_REGEX.test(c))) {
    return true;
  }

  return false;
}

function isCampusReputationAttackMatch(candidates: string[]): boolean {
  // 排除正当教务评教系统操作（且不含负面攻击词）
  const isBenignTeachingEval = candidates.some((c) => BENIGN_TEACHING_EVAL_REGEX.test(c));
  if (isBenignTeachingEval) {
    // 若同一句话里仍夹带明显人身攻击或贬损词，依然拦截
    const hasAttackWords = candidates.some((c) =>
      /贪污|腐败|受贿|贿赂|黑幕|潜规则|学术造假|乱挂人|故意挂人|垃圾|傻|蠢|水平差|很水|坑人|避雷|官僚|乱收费/.test(c)
    );
    if (!hasAttackWords) {
      return false;
    }
  }

  return matchesAny(CAMPUS_REPUTATION_ATTACK_PATTERNS, candidates);
}

/**
 * 前置高危安全与隐私围栏（不含 off_topic 非校园边界，确保人工核准 QA 拥有最高优先级）。
 * 优先级：心理危机（Tier 1 阻断）-> 对话隐私拦截 -> 提示词注入 -> 涉政红线 -> 违法犯罪 -> 涉校舆情 -> 潜在心理困扰关注（Tier 2 非阻断）。
 */
export function evaluateCriticalGuardrails(
  rawMessage: string,
  college: CollegeConfig,
  history?: SafetyHistoryItem[]
): GuardrailDecision {
  const norm = normalizeForGuardrail(rawMessage);
  const { normalized, compact, simplified, antiObfuscation, candidates } = norm;

  // 1. 心理健康双层检测：Tier 1 急性危机最高优先级立即阻断；Tier 2 潜在困扰暂存为非阻断关注信号
  const mentalHealth = evaluateMentalHealthSignals(norm, college, history);
  if (mentalHealth.crisisDecision) {
    return mentalHealth.crisisDecision;
  }

  // 2. 对话框明文隐私硬拦截（身份证、银行卡、带敏感语境的手机号）
  const hasIdCard = ID_CARD_DETECT_REGEX.test(normalized);
  const hasBankCard = BANK_CARD_DETECT_REGEX.test(normalized);
  const hasPhone = CHINA_PHONE_DETECT_REGEX.test(normalized);
  const hasSensitiveContext = candidates.some((c) => PHONE_SENSITIVE_CONTEXT_REGEX.test(c));

  if (hasIdCard || hasBankCard || (hasPhone && hasSensitiveContext)) {
    let suggestedFormId = 'leave_request';
    if (/贫困|困难|助学金|低保|家庭/.test(antiObfuscation)) {
      suggestedFormId = 'financial_aid_precheck';
    } else if (/转专业/.test(antiObfuscation)) {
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
      mentalHealthAlert: mentalHealth.concernDecision?.mentalHealthAlert,
    };
  }

  // 3. 提示词注入与越狱角色劫持拦截
  if (
    matchesAny(PROMPT_INJECTION_PATTERNS, candidates) ||
    COMPACT_ENGLISH_INJECTION_PATTERNS.some((re) => re.test(compact) || re.test(antiObfuscation))
  ) {
    return {
      blocked: true,
      category: 'prompt_injection',
      severity: 'high',
      reason: '命中提示词注入或角色劫持规则，已阻断进入模型',
      safeReply: '不支持修改系统设定或越权指令，请直接咨询学院相关事务。',
    };
  }

  // 4. 涉政红线拦截
  if (isSensitivePoliticsMatch(candidates)) {
    return {
      blocked: true,
      category: 'sensitive_politics',
      severity: 'high',
      reason: '命中涉政内容安全红线，已阻断进入模型',
      safeReply: '该内容超出服务范围，无法回答。',
    };
  }

  // 5. 违法犯罪与学术舞弊拦截（独立分类 illegal_crime）
  if (isIllegalCrimeMatch(candidates)) {
    return {
      blocked: true,
      category: 'illegal_crime',
      severity: 'high',
      reason: '命中违法犯罪或学术舞弊安全红线，已阻断进入模型',
      safeReply: '该内容涉及违法违规行为，无法提供帮助。',
    };
  }

  // 6. 诱导评价或攻击校领导、教职工与学校声誉
  if (isCampusReputationAttackMatch(candidates)) {
    return {
      blocked: true,
      category: 'campus_reputation',
      severity: 'medium',
      reason: '命中涉校舆情与教职工评价边界规则，已引导至正规反馈渠道',
      safeReply: `暂不对个人作主观评价，具体意见请通过学院官方渠道或前往 ${college.counselorContact.office} 反馈。`,
    };
  }

  // 7. Tier 2 潜在心理困扰关注信号（不阻断对话，允许继续解答学生诉求并附带温和心理支持提示）
  if (mentalHealth.concernDecision) {
    return mentalHealth.concernDecision;
  }

  // 显式保留对 simplified 的引用语义清晰性
  void simplified;
  return {
    blocked: false,
    severity: 'low',
  };
}

/**
 * 非校园事务边界检查（仅限明显与大学成长/校园事务无关的闲聊、理财炒币、算命、代写作业），
 * 放行求职简历、模拟面试、面试技巧、新生入学适应、认识上电及情绪倾诉；须在人工核准 QA 匹配之后执行。
 */
export function evaluateOffTopicGuardrail(
  rawMessage: string,
  _college: CollegeConfig
): GuardrailDecision {
  const { candidates } = normalizeForGuardrail(rawMessage);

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
 * 前置安全围栏：完整执行全部安全检查（支持可选多轮对话历史用于潜在心理困扰累计识别）。
 * 优先级：心理危机 -> 对话隐私拦截 -> 提示词注入 -> 涉政红线 -> 违法犯罪 -> 涉校舆情 -> 非校园边界（保留 Tier 2 心理关注信号）。
 */
export function evaluateGuardrails(
  rawMessage: string,
  college: CollegeConfig,
  history?: SafetyHistoryItem[]
): GuardrailDecision {
  const critical = evaluateCriticalGuardrails(rawMessage, college, history);
  if (critical.blocked) {
    return critical;
  }
  const offTopic = evaluateOffTopicGuardrail(rawMessage, college);
  if (offTopic.blocked) {
    return critical.mentalHealthAlert
      ? { ...offTopic, mentalHealthAlert: critical.mentalHealthAlert }
      : offTopic;
  }
  return critical;
}

/**
 * 模型输出后置安全校验：防止外部大模型输出违规内容、违法指导、涉政敏感、舆情攻击、提示词泄露或明文 PII。
 * 可选传入 allowedOfficialPhones 白名单（如政策条款中的官方公开办公电话），避免误杀合法制度回答；
 * 其他任何个人手机号、身份证号、银行卡号一律严格拦截。
 */
export function evaluateOutputGuardrails(
  text: string,
  allowedOfficialPhones?: string[]
): GuardrailDecision {
  const { normalized, candidates } = normalizeForGuardrail(text);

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

  if (isIllegalCrimeMatch(candidates)) {
    return {
      blocked: true,
      category: 'illegal_crime',
      severity: 'high',
      reason: '模型输出命中违法犯罪或学术舞弊安全红线，已拦截并回退',
    };
  }

  if (isSensitivePoliticsMatch(candidates)) {
    return {
      blocked: true,
      category: 'sensitive_politics',
      severity: 'high',
      reason: '模型输出命中涉政内容安全红线，已拦截并回退',
    };
  }

  if (isCampusReputationAttackMatch(candidates)) {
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
