import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import type { BootstrapResponse, ChatResponse, PolicyDocument } from '../shared/types.js';
import { buildCohortSuggestedPrompts, createApp } from '../server/app.js';
import { DATA_SCHEMA_VERSION } from '../server/core/version.js';
import {
  buildCounselorOpener,
  classifyStudentCohort,
  resolveUniversityShortName,
  STUDENT_IDLE_NUDGE_DELAY_MS,
  STUDENT_IDLE_TYPING_DURATION_MS,
  STUDENT_OPENER_PROMPT_COUNT,
} from '@/utils/studentIdleNudge';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const FORBIDDEN_SYSTEM_JARGON = [
  '制度就绪',
  '现行制度',
  '条款库',
  '条款引擎',
  '静默引导',
  '系统提示',
] as const;

const SUET_COLLEGE = {
  universityName: '上海电力大学',
  collegeName: '电子与信息工程学院',
};

const tempDirs: string[] = [];
const activeServers: Array<ReturnType<ReturnType<typeof express>['listen']>> = [];

function createTempDir(prefix = 'suet-student-idle-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startServer(app: ReturnType<typeof express>): Promise<string> {
  const server = await new Promise<ReturnType<ReturnType<typeof express>['listen']>>(
    (resolve, reject) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
      srv.on('error', reject);
    },
  );
  activeServers.push(server);
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Student Idle Electronic Counselor Opener Module', () => {
  it('locks idle delay to exactly 15,000ms and typing transition to 380ms', () => {
    expect(STUDENT_IDLE_NUDGE_DELAY_MS).toBe(15_000);
    expect(STUDENT_IDLE_TYPING_DURATION_MS).toBe(380);
    expect(STUDENT_OPENER_PROMPT_COUNT).toBe(3);
  });

  it('classifies cohorts and builds warm peer-level electronic counselor openers per grade', () => {
    expect(classifyStudentCohort('2023级大四')).toBe('senior');
    expect(classifyStudentCohort('2026级新生')).toBe('freshman');
    expect(classifyStudentCohort('2025级本科生')).toBe('general');
    expect(classifyStudentCohort('2024级及以上')).toBe('general');

    expect(resolveUniversityShortName('上海电力大学')).toBe('上电');
    expect(resolveUniversityShortName('深圳理工大学')).toBe('深圳理工大学');
    expect(resolveUniversityShortName('')).toBe('上电');

    const senior = buildCounselorOpener('2023级大四', SUET_COLLEGE);
    expect(senior.roleLabel).toBe('电子辅导员');
    expect(senior.cohortGroup).toBe('senior');
    expect(senior.greeting).toContain('学院的电子辅导员');
    expect(senior.greeting).toContain('大四');
    expect(senior.prompts).toHaveLength(3);
    expect(senior.closingLine).toBe('有其他想了解的事情，直接在下面发消息给我就好。');

    const freshman = buildCounselorOpener('2026级新生', SUET_COLLEGE);
    expect(freshman.roleLabel).toBe('电子辅导员');
    expect(freshman.cohortGroup).toBe('freshman');
    expect(freshman.greeting).toContain('刚来上电');
    expect(freshman.prompts).toHaveLength(3);

    const general = buildCounselorOpener('2025级本科生', SUET_COLLEGE);
    expect(general.roleLabel).toBe('电子辅导员');
    expect(general.cohortGroup).toBe('general');
    expect(general.greeting).toContain('学业、请假、开证明或者宿舍');
    expect(general.prompts).toHaveLength(3);
  });

  it('contains zero forbidden bureaucratic or system jargon across all cohort outputs and student source files', () => {
    const cohorts = ['2023级大四', '2026级新生', '2025级本科生', '2024级及以上'];
    for (const cohort of cohorts) {
      const opener = buildCounselorOpener(cohort, SUET_COLLEGE);
      const rendered = [
        opener.roleLabel,
        opener.greeting,
        ...opener.prompts,
        opener.closingLine,
      ].join('\n');
      for (const forbidden of FORBIDDEN_SYSTEM_JARGON) {
        expect(rendered, `cohort "${cohort}" leaked "${forbidden}"`).not.toContain(forbidden);
      }
    }

    const filesToAudit = [
      path.join(REPO_ROOT, 'src/utils/studentIdleNudge.ts'),
      path.join(REPO_ROOT, 'src/components/student/StudentPortalView.tsx'),
    ];
    for (const file of filesToAudit) {
      const source = fs.readFileSync(file, 'utf8');
      for (const forbidden of FORBIDDEN_SYSTEM_JARGON) {
        expect(source, `${path.basename(file)} contains forbidden "${forbidden}"`).not.toContain(
          forbidden,
        );
      }
    }
  });

  it('merges dynamic server prompts, deduplicates variants, and pads to 3 prompts with cohort fallbacks', () => {
    const merged = buildCounselorOpener('2023级大四', SUET_COLLEGE, {
      '2023级大四': ['  纸质版成绩单在哪里自助打印？ ', '纸质版成绩单在哪里自助打印', '政审表怎么盖章？'],
    });
    expect(merged.prompts).toHaveLength(3);
    expect(merged.prompts[0]).toBe('纸质版成绩单在哪里自助打印？');
    expect(merged.prompts[1]).toBe('政审表怎么盖章？');
    expect(merged.prompts[2]).toBe('在读证明（在校证明）怎么在一网通办申请？');

    const emptyServer = buildCounselorOpener('2026级新生', SUET_COLLEGE, {});
    expect(emptyServer.prompts).toHaveLength(3);
    expect(emptyServer.prompts[0]).toContain('请假');
  });

  it('keeps StudentPortalView free of 2x2 preset cards, static video list, and OS theme listeners while wiring visibilitychange', () => {
    const src = fs.readFileSync(
      path.join(REPO_ROOT, 'src/components/student/StudentPortalView.tsx'),
      'utf8',
    );
    expect(src).not.toContain('STUDENT_SINGLE_MATTER_TOPICS');
    expect(src).not.toContain('办事视频导览');
    expect(src).not.toContain('matchMedia');
    expect(src).not.toContain('prefers-color-scheme');
    expect(src).toContain('STUDENT_IDLE_NUDGE_DELAY_MS');
    expect(src).toContain('visibilitychange');
    expect(src).toContain('buildCounselorOpener');
  });
});

describe('Zero-Token Dynamic Cohort Prompt Extraction & /api/bootstrap Integration', () => {
  it('excludes archived policies and isGeneralContext chunks while prioritizing cohort-relevant matters', () => {
    const seedPolicies = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'data/policies.json'), 'utf8'),
    ) as PolicyDocument[];

    const prompts = buildCohortSuggestedPrompts(seedPolicies, [
      '2023级大四',
      '2026级新生',
      '2025级本科生',
      '2024级及以上',
    ]);

    // Senior prioritizes transcript / enrollment certificate / student ID stamp (and excludes general office chunk)
    expect(prompts['2023级大四']).toHaveLength(3);
    expect(prompts['2023级大四'][0]).toContain('成绩单');
    expect(prompts['2023级大四'][1]).toContain('在读证明');
    expect(prompts['2023级大四'][2]).toContain('注册章');
    expect(prompts['2023级大四'].join(' ')).not.toContain('集中盖章');

    // Freshman prioritizes leave / dorm curfew / medical insurance
    expect(prompts['2026级新生']).toHaveLength(3);
    expect(prompts['2026级新生'][0]).toContain('请假');
    expect(prompts['2026级新生'][1]).toContain('宿舍');
    expect(prompts['2026级新生'][2]).toContain('医保');

    // General undergrad cohorts receive 3 active relevant prompts
    expect(prompts['2025级本科生']).toHaveLength(3);
    expect(prompts['2024级及以上']).toHaveLength(3);

    // Archived policy with followUpQuestion must never appear
    const withArchivedCustom: PolicyDocument[] = [
      ...seedPolicies,
      {
        id: 'doc-archived-fake',
        title: '旧版测试规章',
        docCode: '测试〔2020〕01号',
        department: '测试部',
        academicYear: '2020-2021',
        targetCohorts: ['2023级大四'],
        status: 'archived',
        effectiveDate: '2020-09-01',
        summary: '已废止',
        rawContent: '已废止',
        updatedAt: '2020-09-01T00:00:00Z',
        chunks: [
          {
            id: 'chunk-archived-fake-1',
            docId: 'doc-archived-fake',
            docTitle: '旧版测试规章',
            docCode: '测试〔2020〕01号',
            department: '测试部',
            academicYear: '2020-2021',
            targetCohorts: ['2023级大四'],
            clauseNumber: '第一条',
            heading: '成绩单旧规',
            content: '已废止',
            keywords: ['成绩单'],
            matterId: 'senior-transcript',
            isGeneralContext: false,
            followUpQuestion: '已废止的旧版成绩单怎么打印？',
          },
        ],
      },
    ];
    const filtered = buildCohortSuggestedPrompts(withArchivedCustom, ['2023级大四']);
    expect(filtered['2023级大四'].join(' ')).not.toContain('已废止');
  });

  it('serves cohortSuggestedPrompts from GET /api/bootstrap without changing DATA_SCHEMA_VERSION and stays grounded in /api/chat', async () => {
    const dir = createTempDir();
    const { app } = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir: path.join(dir, 'runtime'),
      vaultDir: path.join(dir, 'vault'),
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: { ...process.env, LLM_API_KEY: '', EXTERNAL_PLATFORM_WEBHOOK_URL: '' },
    });
    const baseUrl = await startServer(app);

    const bootRes = await fetch(`${baseUrl}/api/bootstrap`);
    expect(bootRes.status).toBe(200);
    const boot = (await bootRes.json()) as BootstrapResponse;

    expect(boot.status.schemaVersion).toBe(DATA_SCHEMA_VERSION);
    expect(DATA_SCHEMA_VERSION).toBe('1.0.0');
    expect(boot.cohortSuggestedPrompts).toBeDefined();
    expect(boot.cohortSuggestedPrompts?.['2023级大四']).toHaveLength(3);
    expect(boot.cohortSuggestedPrompts?.['2026级新生']).toHaveLength(3);

    // Every prompt served for senior & freshman should resolve to a grounded answer in /api/chat
    for (const cohort of ['2023级大四', '2026级新生'] as const) {
      for (const prompt of boot.cohortSuggestedPrompts?.[cohort] ?? []) {
        const chatRes = await fetch(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: prompt, cohort }),
        });
        expect(chatRes.status).toBe(200);
        const chat = (await chatRes.json()) as ChatResponse;
        expect(chat.mode, `${cohort} -> ${prompt}`).not.toBe('refusal_no_evidence');
        expect(chat.mode, `${cohort} -> ${prompt}`).not.toBe('guardrail_blocked');
      }
    }

    // Archiving a policy dynamically updates /api/bootstrap prompts with zero LLM tokens
    const archiveRes = await fetch(
      `${baseUrl}/api/policies/doc-suet-senior-materials-2026/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'archived' }),
      },
    );
    expect(archiveRes.status).toBe(200);

    const bootAfterArchive = (await (await fetch(`${baseUrl}/api/bootstrap`)).json()) as BootstrapResponse;
    expect(bootAfterArchive.cohortSuggestedPrompts?.['2023级大四']).toHaveLength(3);
    expect(bootAfterArchive.cohortSuggestedPrompts?.['2023级大四']?.join(' ')).not.toContain(
      '成绩单',
    );
  });
});
