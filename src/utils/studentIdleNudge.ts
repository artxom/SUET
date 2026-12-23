import type { CollegeConfig } from '@shared/types';

export const STUDENT_IDLE_NUDGE_DELAY_MS = 15_000;
export const STUDENT_IDLE_TYPING_DURATION_MS = 380;
export const STUDENT_OPENER_PROMPT_COUNT = 3;

export type StudentCohortGroup = 'senior' | 'freshman' | 'general';

export interface CounselorOpenerContent {
  roleLabel: string;
  cohortGroup: StudentCohortGroup;
  greeting: string;
  prompts: string[];
  closingLine: string;
}

const DEFAULT_COHORT_PROMPTS: Record<StudentCohortGroup, readonly string[]> = {
  senior: [
    '纸质版成绩单在哪里自助打印？',
    '在读证明（在校证明）怎么在一网通办申请？',
    '学生证每学期常规注册章在哪里自助盖章？',
  ],
  freshman: [
    '请假4天及以上需要找谁审批？',
    '学生宿舍平时和周末几点门禁熄灯？',
    '大学生医保集中参保截止时间是什么时候？生源地已参保怎么处理？',
  ],
  general: [
    '请假4天及以上需要找谁审批？',
    '在读证明（在校证明）怎么在一网通办申请？',
    '纸质版成绩单在哪里自助打印？',
  ],
};

function normalizePromptKey(prompt: string): string {
  return prompt
    .trim()
    .toLowerCase()
    .replace(/[\s？?。！!，,、]+/g, '');
}

export function classifyStudentCohort(cohort: string): StudentCohortGroup {
  const normalized = cohort.trim();
  if (/大四|毕业|2023/.test(normalized)) {
    return 'senior';
  }
  if (/新生|大一|2026/.test(normalized)) {
    return 'freshman';
  }
  return 'general';
}

export function resolveUniversityShortName(universityName?: string): string {
  const trimmed = (universityName ?? '').trim();
  if (!trimmed || trimmed.includes('上海电力大学')) {
    return '上电';
  }
  return trimmed;
}

export function buildCounselorOpener(
  cohort: string,
  college?: Pick<CollegeConfig, 'universityName' | 'collegeName'> | null,
  cohortSuggestedPrompts?: Record<string, string[]>,
): CounselorOpenerContent {
  const cohortGroup = classifyStudentCohort(cohort);
  const universityShort = resolveUniversityShortName(college?.universityName);

  const greeting =
    cohortGroup === 'senior'
      ? '同学你好，我是学院的电子辅导员。大四这段时间毕业和求职材料办得比较集中，如果一时拿不准怎么问，可以直接问我：'
      : cohortGroup === 'freshman'
        ? `同学你好，我是学院的电子辅导员。刚来${universityShort}，校园里各项手续可能还不算熟，如果暂时不知道从哪问起，可以先问我：`
        : '同学你好，我是学院的电子辅导员。平时学业、请假、开证明或者宿舍相关的事都可以随时找我，如果一时拿不准怎么问，可以直接问我：';

  const dynamicCandidates = cohortSuggestedPrompts?.[cohort] ?? [];
  const fallbackCandidates = DEFAULT_COHORT_PROMPTS[cohortGroup];

  const seen = new Set<string>();
  const prompts: string[] = [];

  for (const raw of [...dynamicCandidates, ...fallbackCandidates]) {
    const cleaned = typeof raw === 'string' ? raw.trim() : '';
    if (!cleaned) continue;
    const key = normalizePromptKey(cleaned);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    prompts.push(cleaned);
    if (prompts.length >= STUDENT_OPENER_PROMPT_COUNT) break;
  }

  return {
    roleLabel: '电子辅导员',
    cohortGroup,
    greeting,
    prompts,
    closingLine: '有其他想了解的事情，直接在下面发消息给我就好。',
  };
}
