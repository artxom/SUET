import type { PolicyChunk } from '../../../shared/types.js';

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

const DOMAIN_KEY_TERMS = [
  '请假', '病假', '事假', '公假', '销假', '旷课', '考勤', '处分', '警告', '退学',
  '奖学金', '助学金', '综测', '综合素质测评', '智育', '挂科', '不及格', '补考', '重修',
  '转专业', '绩点', 'GPA', '排名', '笔试', '面试', '学分', '培养方案',
  '困难认定', '贫困生', '低保', '资助', '隐私', '公示',
  '医保', '医疗保险', '参保', '报销', '缴费', '校医院', '诊断证明',
  '宿舍', '门禁', '熄灯', '违章电器', '大功率', '安全用电', '晚归',
  '军训', '免训', '体测', '免测', '缓考', '休学', '复学', '团组织', '党组织', '入党',
  '学籍', '档案', '户口', '一卡通', '校园卡', '图书馆', '选课', '退课', '截止', '审批',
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
  return Array.from(found).slice(0, 12);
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
    /^(第[一二三四五六七八九十百零\d]+[章节条]|[一二三四五六七八九十]+、|（[一二三四五六七八九十\d]+）|\(\d+\)|\d+[.、）)]|\|)/;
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

  // 4. 按规章制度条款结构切片（优先匹配「第X条」，其次「一、/1.」，最后按双换行分段）
  const lines = cleanedText.split('\n');
  const articleRegex = /^(第[一二三四五六七八九十百零\d]+条)\s*(.*)$/;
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
  const chunks: PolicyChunk[] = finalSections
    .map((sec, index) => {
      const content = sec.bodyLines.join('\n').trim() || sec.heading;
      return {
        id: `${docId}-c${index + 1}`,
        docId,
        docTitle: input.title,
        docCode: input.docCode || '院内现行文件',
        department: input.department || '学院学工办',
        academicYear: input.academicYear || '2026-2027',
        targetCohorts: input.targetCohorts.length > 0 ? input.targetCohorts : ['全年级'],
        clauseNumber: sec.clauseNumber,
        heading: sec.heading || `${sec.clauseNumber}内容`,
        content,
        keywords: extractKeywords(content, sec.heading),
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
