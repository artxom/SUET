import type { MatterQuickFact, PolicyChunk } from '../../../shared/types.js';

export interface CleanPreviewInput {
  docId?: string;
  title: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  rawContent: string;
}

export interface CleanPreviewResult {
  cleanedText: string;
  removedArtifacts: string[];
  chunks: PolicyChunk[];
}

export interface ExtractMatterMetadataInput {
  docId: string;
  index: number;
  clauseNumber: string;
  heading: string;
  content: string;
  keywords: string[];
}

export interface ExtractedMatterMetadata {
  matterId: string;
  matterTitle: string;
  isGeneralContext: boolean;
  directConclusion: string;
  quickFacts: MatterQuickFact[];
  exclusiveKeywords: string[];
  followUpQuestion: string;
}

const DOMAIN_KEY_TERMS = [
  '请假', '病假', '事假', '公假', '销假', '旷课', '考勤', '处分', '警告', '退学',
  '奖学金', '助学金', '综测', '综合素质测评', '智育', '挂科', '不及格', '补考', '重修',
  '转专业', '绩点', 'GPA', '排名', '笔试', '面试', '学分', '培养方案',
  '困难认定', '贫困生', '低保', '资助', '隐私', '公示',
  '医保', '医疗保险', '参保', '报销', '缴费', '校医院', '诊断证明',
  '宿舍', '门禁', '熄灯', '违章电器', '大功率', '安全用电', '晚归',
  '军训', '免训', '体测', '免测', '缓考', '休学', '复学', '团组织', '党组织', '入党',
  '学籍', '档案', '户口', '一卡通', '校园卡', '图书馆', '选课', '退课', '截止', '审批',
  // 大四材料与校园高频办事词
  '成绩单', '纸质成绩单', '电子成绩单', '成绩排名', '排名证明', '政审表', '政审',
  '就业推荐表', '推荐表', '就业信息网', '三方协议', '就业三方协议', '就业协议',
  '在读证明', '在校证明', '学生证', '学生证补办', '补办', '注册章', '注册盖章',
  '火车票优惠卡', '一网通办', '教务系统', '本科录取新生名册', '录取名册', '新生名册',
  '致远楼908', '行政楼802', '行政中心802', '学生事务中心', '图书馆8楼', '自助打印',
  '盖章', '文文老师',
];

const GENERIC_NON_EXCLUSIVE_TERMS = new Set([
  '盖章', '辅导员', '办理', '流程', '材料', '规定', '办法', '通知', '说明',
  '学院', '学校', '学生', '本科生', '申请', '审核', '审批', '时间', '地点',
]);

const TOPIC_SLUG_RULES: Array<[RegExp, string]> = [
  [/总则|办理地点|办公时间|集中审批|集中盖章/, 'general-office'],
  [/成绩排名|排名证明|专业排名/, 'ranking'],
  [/成绩单/, 'transcript'],
  [/政审表|政审|政治审查/, 'political-review'],
  [/就业推荐表|毕业生推荐表|推荐表/, 'recommendation'],
  [/三方协议|就业协议/, 'tripartite'],
  [/在读证明|在校证明/, 'enrollment-cert'],
  [/注册章|注册盖章/, 'student-id-stamp'],
  [/学生证补办|补办学生证|火车票优惠卡/, 'student-id-replace'],
  [/学生证/, 'student-id'],
  [/录取名册|新生名册/, 'admission-roster'],
  [/医保|医疗保险|参保/, 'insurance'],
  [/门禁|熄灯|晚归/, 'curfew'],
  [/违章电器|大功率|安全用电/, 'appliances'],
  [/销假|旷课/, 'checkout-truancy'],
  [/病假/, 'sick-leave'],
  [/请假/, 'leave'],
  [/奖学金|综测/, 'scholarship'],
  [/转专业/, 'transfer'],
  [/助学金|困难认定|贫困/, 'aid'],
  [/军训/, 'military-training'],
  [/体测/, 'fitness-test'],
  [/选课|退课/, 'course-selection'],
];

const PAGE_NUM_DETECT_REGEX =
  /^\s*[-—–]\s*\d+\s*[-—–]\s*$|^\s*第\s*\d+\s*页(?:\s*共\s*\d+\s*页)?\s*$/m;
const PAGE_NUM_REPLACE_REGEX =
  /^\s*[-—–]\s*\d+\s*[-—–]\s*$|^\s*第\s*\d+\s*页(?:\s*共\s*\d+\s*页)?\s*$/gm;

const DIVIDER_DETECT_REGEX = /^\s*[=_\-—*]{5,}\s*$/m;
const DIVIDER_REPLACE_REGEX = /^\s*[=_\-—*]{5,}\s*$/gm;

function extractKeywords(text: string, heading: string): string[] {
  const combined = `${heading} ${text}`;
  const found = new Set<string>();
  const lowerCombined = combined.toLowerCase();

  for (const term of DOMAIN_KEY_TERMS) {
    if (lowerCombined.includes(term.toLowerCase())) {
      found.add(term);
    }
  }

  const headingTokens = heading
    .replace(/[（()）【】\[\]《》：:、，,。；;]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && w.length <= 12);
  for (const token of headingTokens) {
    found.add(token);
  }
  return Array.from(found).slice(0, 14);
}

function toDocSlug(docId: string): string {
  const cleaned = docId
    .toLowerCase()
    .replace(/^doc-/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.slice(0, 28) || 'policy';
}

function inferTopicSlug(heading: string, content: string, clauseNumber: string, index: number): string {
  const headingText = `${clauseNumber} ${heading}`;
  for (const [re, slug] of TOPIC_SLUG_RULES) {
    if (re.test(headingText)) {
      return slug;
    }
  }
  for (const [re, slug] of TOPIC_SLUG_RULES) {
    if (re.test(content)) {
      return slug;
    }
  }
  return `matter-${index + 1}`;
}

function inferDirectConclusion(content: string, heading: string): string {
  const compact = content.replace(/\s+/g, ' ').trim();
  if (!compact) return heading;

  const sentences = compact
    .split(/(?<=[。！？])/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) {
    return compact.slice(0, 120);
  }

  let first = sentences[0];
  if (first.length < 22 && sentences.length > 1) {
    first = `${first}${sentences[1]}`;
  }
  return first.length > 120 ? `${first.slice(0, 118)}…` : first;
}

function extractQuickFactsFromContent(content: string, matterSlug: string): MatterQuickFact[] {
  const facts: MatterQuickFact[] = [];
  const addedKinds = new Set<string>();

  const pushFact = (fact: MatterQuickFact) => {
    if (facts.length >= 4) return;
    const key = `${fact.kind ?? 'info'}:${fact.label}`;
    if (addedKinds.has(key)) return;
    addedKinds.add(key);
    facts.push(fact);
  };

  // 1. Online entry
  const onlineMatch = content.match(
    /(?:上海电力大学官网\s*→[^。\n]{4,42}|一网通办(?:平台)?(?:[^，,。；;\n]{0,20}【[^】]+】)?|教务系统|就业信息网|线上销假入口)/
  );
  if (onlineMatch?.[0]) {
    pushFact({
      id: `qf-${matterSlug}-online`,
      label: '线上入口',
      value: onlineMatch[0].trim().slice(0, 42),
      kind: 'online',
      emphasis: true,
    });
  }

  // 2. Campus location
  const locMatch = content.match(
    /(?:(?:杨浦|临港|长阳)校区\s*)?(?:致远楼\s*\d+\s*室?|行政(?:中心|楼)\s*\d+\s*室?|杨浦图书馆\s*\d+\s*楼|学术楼一楼大厅[^，,。；;\n]{0,14}|学生事务中心(?:[（(][^）)]+[）)])?|辅导员办公室(?:[（(][^）)]+[）)])?|校医院|学院学工办)/
  );
  if (locMatch?.[0]) {
    pushFact({
      id: `qf-${matterSlug}-loc`,
      label: '办理地点',
      value: locMatch[0].trim().slice(0, 40),
      kind: 'location',
      emphasis: true,
    });
  }

  // 3. Hours / deadlines
  const hoursMatch = content.match(
    /(?:每周[一二三四五六日天、/]+(?:上午|下午|全天)(?:[^，,。；;\n]{0,16})?|周日至周四\s*\d{1,2}:\d{2}[^，,。；;\n]{0,10}|每年\d+月\d+日至\d+月\d+日|\d+\s*个?工作日|\d+\s*小时内)/
  );
  if (hoursMatch?.[0]) {
    const val = hoursMatch[0].trim().slice(0, 40);
    const isDeadline = /工作日|小时内|日至/.test(val);
    pushFact({
      id: `qf-${matterSlug}-time`,
      label: isDeadline ? '办理时限' : '办理时间',
      value: val,
      kind: isDeadline ? 'deadline' : 'hours',
      emphasis: !onlineMatch && !locMatch,
    });
  }

  // 4. Official phone contact
  const phoneMatch = content.match(/([\u4e00-\u9fa5]{1,4}老师)?[（(\s：:]*((?:0\d{2,3}-\d{7,8})|(?:1[3-9]\d{9}))/);
  if (phoneMatch?.[2]) {
    const phone = phoneMatch[2];
    const teacher = phoneMatch[1] ? `${phoneMatch[1]} ` : '';
    pushFact({
      id: `qf-${matterSlug}-contact`,
      label: '联系电话',
      value: `${teacher}${phone}`,
      kind: 'contact',
      actionType: 'tel',
      actionValue: phone,
    });
  }

  // 5. Required materials
  const matMatch = content.match(
    /(?:携带|须附|须提供|所需准备[^：:]*[：:])([^。；;\n]{3,38})/
  );
  if (matMatch?.[1]) {
    pushFact({
      id: `qf-${matterSlug}-mat`,
      label: '所需材料',
      value: matMatch[1].trim().slice(0, 40),
      kind: 'material',
    });
  }

  // 6. Important warning / note
  const warnMatch = content.match(/(?:【注】([^。\n]{4,44})|严禁([^，,。；;\n]{4,36})|不可同时持有)/);
  if (warnMatch) {
    const val = (warnMatch[1] || (warnMatch[2] ? `严禁${warnMatch[2]}` : warnMatch[0])).trim();
    pushFact({
      id: `qf-${matterSlug}-warn`,
      label: '注意红线',
      value: val.slice(0, 42),
      kind: 'warning',
    });
  }

  return facts;
}

/**
 * 纯函数：基于条款编号、标题与正文内容，自动推导原子事项元数据（确定性、无副作用）。
 */
export function extractMatterMetadata(input: ExtractMatterMetadataInput): ExtractedMatterMetadata {
  const cleanHeading = input.heading
    .replace(/^[第一二三四五六七八九十百零\d]+[章节条款、.．)\s]+/, '')
    .trim();
  const matterTitle = (cleanHeading || `${input.clauseNumber}事项`).slice(0, 28);

  const isGeneralContext =
    input.clauseNumber === '总则' ||
    /^(总则|附则|通用说明|公共说明|适用范围|办公时间|办理地点)/.test(cleanHeading) ||
    (/办理地点/.test(input.content) &&
      /联系人|固定审批|集中盖章/.test(input.content) &&
      !/(成绩单|排名|政审|推荐表|三方|在读证明|在校证明|学生证|名册)/.test(cleanHeading));

  const topicSlug = isGeneralContext
    ? 'general-office'
    : inferTopicSlug(cleanHeading, input.content, input.clauseNumber, input.index);
  const matterId = `${toDocSlug(input.docId)}-${topicSlug}`;

  const directConclusion = inferDirectConclusion(input.content, matterTitle);
  const quickFacts = extractQuickFactsFromContent(input.content, topicSlug);

  const exclusiveSet = new Set<string>();
  const headingWords = cleanHeading
    .replace(/[（()）【】\[\]《》：:、，,。；;/]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && w.length <= 14 && !GENERIC_NON_EXCLUSIVE_TERMS.has(w));
  for (const w of headingWords) {
    exclusiveSet.add(w);
  }
  for (const kw of input.keywords) {
    if (GENERIC_NON_EXCLUSIVE_TERMS.has(kw)) continue;
    if (cleanHeading.toLowerCase().includes(kw.toLowerCase()) || kw.length >= 3) {
      exclusiveSet.add(kw);
    }
    if (exclusiveSet.size >= 8) break;
  }

  let followUpQuestion: string;
  if (isGeneralContext) {
    followUpQuestion = `${matterTitle}具体时间和地点是什么？`;
  } else if (/[？?]$/.test(matterTitle)) {
    followUpQuestion = matterTitle;
  } else if (/(规定|标准|条件|门槛|权限|时间|比例|权重|处分|限制|红线)$/.test(matterTitle)) {
    followUpQuestion = `${matterTitle}具体有哪些要求？`;
  } else {
    followUpQuestion = `${matterTitle}怎么办理？需要准备什么材料？`;
  }

  return {
    matterId,
    matterTitle,
    isGeneralContext,
    directConclusion,
    quickFacts,
    exclusiveKeywords: Array.from(exclusiveSet).slice(0, 8),
    followUpQuestion,
  };
}

/**
 * 针对高校红头文件、PDF 拷贝文本与表格文本的结构化清洗与条款切片。
 */
export function cleanAndChunkDocument(input: CleanPreviewInput): CleanPreviewResult {
  const removedArtifacts: string[] = [];
  let text = input.rawContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // 1. 清理 PDF 页码标记与装饰分隔线
  if (PAGE_NUM_DETECT_REGEX.test(text)) {
    removedArtifacts.push('已清理 PDF 页码标记（如「- 1 -」「第X页 共X页」）');
    text = text.replace(PAGE_NUM_REPLACE_REGEX, '');
  }

  if (DIVIDER_DETECT_REGEX.test(text)) {
    removedArtifacts.push('已移除装饰分隔线');
    text = text.replace(DIVIDER_REPLACE_REGEX, '');
  }

  // 2. 统一全角空格与多余水平空白
  const rawLines = text
    .replace(/\u3000/g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim());

  // 3. 合并 PDF/OCR 复制造成的句中异常断行（保留条款标题、列表项、表格行与空行）
  const clauseStartRegex =
    /^(总则\s+|附则\s+|第[一二三四五六七八九十百零\d]+[章节条]|[一二三四五六七八九十]+、|（[一二三四五六七八九十\d]+）|\(\d+\)|\d+[.、）)]|\|)/;
  const mergedLines: string[] = [];
  let mergedBrokenCount = 0;

  for (const line of rawLines) {
    if (!line) {
      if (mergedLines.length > 0 && mergedLines[mergedLines.length - 1] !== '') {
        mergedLines.push('');
      }
      continue;
    }

    const prev = mergedLines[mergedLines.length - 1];
    const shouldMergeWithPrev =
      Boolean(prev) &&
      prev !== '' &&
      !prev.startsWith('|') &&
      !line.startsWith('|') &&
      !clauseStartRegex.test(line) &&
      !/[。！？；：:）)】」]$/.test(prev) &&
      prev.length > 14;

    if (shouldMergeWithPrev) {
      mergedLines[mergedLines.length - 1] = `${prev}${line}`;
      mergedBrokenCount += 1;
    } else {
      mergedLines.push(line);
    }
  }

  if (mergedBrokenCount > 0) {
    removedArtifacts.push(`已合并 ${mergedBrokenCount} 处 PDF/OCR 异常断行`);
  }

  const cleanedText = mergedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  // 4. 按规章制度条款结构切片（优先匹配「第X条」，其次「总则 / 一、/ 1.」，最后按双换行分段）
  const lines = cleanedText.split('\n');
  const articleRegex = /^(第[一二三四五六七八九十百零\d]+条)\s*(.*)$/;
  const generalSectionRegex = /^(总则|附则)\s+(.+)$/;
  const sectionRegex = /^([一二三四五六七八九十]+、|\d+\.)\s*(.+)$/;

  interface RawSection {
    clauseNumber: string;
    heading: string;
    bodyLines: string[];
  }

  const sections: RawSection[] = [];
  let current: RawSection | null = null;
  const hasFormalArticles = lines.some((l) => articleRegex.test(l));

  for (const line of lines) {
    if (!line) continue;

    const artMatch = line.match(articleRegex);
    if (artMatch) {
      if (current && current.bodyLines.length > 0) {
        sections.push(current);
      }
      const clauseNumber = artMatch[1];
      const rest = artMatch[2].trim();
      const isShortHeading = rest.length > 0 && rest.length <= 28 && !/[。！？]/.test(rest);
      current = {
        clauseNumber,
        heading: isShortHeading ? rest : `${clauseNumber}规定`,
        bodyLines: isShortHeading ? [] : rest ? [rest] : [],
      };
      continue;
    }

    if (!hasFormalArticles) {
      const generalMatch = line.match(generalSectionRegex);
      if (generalMatch && line.length <= 36) {
        if (current && current.bodyLines.length > 0) {
          sections.push(current);
        }
        current = {
          clauseNumber: generalMatch[1],
          heading: generalMatch[2].trim(),
          bodyLines: [],
        };
        continue;
      }

      const secMatch = line.match(sectionRegex);
      if (secMatch && line.length <= 36) {
        if (current && current.bodyLines.length > 0) {
          sections.push(current);
        }
        current = {
          clauseNumber: secMatch[1].replace(/[、.]/g, ''),
          heading: secMatch[2].trim(),
          bodyLines: [],
        };
        continue;
      }
    }

    if (!current) {
      current = {
        clauseNumber: '总则',
        heading: input.title,
        bodyLines: [line],
      };
    } else {
      current.bodyLines.push(line);
    }
  }

  if (current && (current.bodyLines.length > 0 || current.heading)) {
    sections.push(current);
  }

  const finalSections: RawSection[] =
    sections.length <= 1 && cleanedText.length > 420
      ? cleanedText
          .split(/\n\n+/)
          .filter(Boolean)
          .map((para, idx) => ({
            clauseNumber: `第${idx + 1}段`,
            heading: para.slice(0, 18).replace(/[。，：；].*$/, '') || `条款 ${idx + 1}`,
            bodyLines: [para],
          }))
      : sections;

  const docId = input.docId || `doc-custom-${Date.now()}`;
  const usedMatterIds = new Set<string>();

  const chunks: PolicyChunk[] = finalSections
    .map((sec, index) => {
      const content = sec.bodyLines.join('\n').trim() || sec.heading;
      const heading = sec.heading || `${sec.clauseNumber}内容`;
      const keywords = extractKeywords(content, heading);
      const meta = extractMatterMetadata({
        docId,
        index,
        clauseNumber: sec.clauseNumber,
        heading,
        content,
        keywords,
      });

      let uniqueMatterId = meta.matterId;
      if (usedMatterIds.has(uniqueMatterId)) {
        uniqueMatterId = `${meta.matterId}-${index + 1}`;
      }
      usedMatterIds.add(uniqueMatterId);

      return {
        id: `${docId}-c${index + 1}`,
        docId,
        docTitle: input.title,
        docCode: input.docCode || '院内现行文件',
        department: input.department || '学院学工办',
        academicYear: input.academicYear || '2026-2027',
        targetCohorts: input.targetCohorts.length > 0 ? input.targetCohorts : ['全年级'],
        clauseNumber: sec.clauseNumber,
        heading,
        content,
        keywords,
        matterId: uniqueMatterId,
        matterTitle: meta.matterTitle,
        isGeneralContext: meta.isGeneralContext,
        directConclusion: meta.directConclusion,
        quickFacts: meta.quickFacts.length > 0 ? meta.quickFacts : undefined,
        exclusiveKeywords: meta.exclusiveKeywords.length > 0 ? meta.exclusiveKeywords : undefined,
        followUpQuestion: meta.followUpQuestion,
      };
    })
    .filter((c) => c.content.length >= 6);

  if (removedArtifacts.length === 0) {
    removedArtifacts.push('正文格式规范，已按规章条款结构完成切片');
  }

  return {
    cleanedText,
    removedArtifacts,
    chunks,
  };
}
