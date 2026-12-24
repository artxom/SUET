import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CollegeConfig, FocusTopic, PolicyDocument, StructuredAnswer } from '../shared/types.js';
import { createLLMClient, type FetchLike } from '../server/core/llmClient.js';
import { createStore, type CampusStore } from '../server/core/storage.js';
import {
  evaluateCriticalGuardrails,
  evaluateGuardrails,
  evaluateOffTopicGuardrail,
  evaluateOutputGuardrails,
  maskPIIInText,
} from '../server/modules/guardrails/index.js';
import { generateGuideWithAI } from '../server/modules/mediaGuides/index.js';
import {
  extractStructuredAnswerFromLiveLlm,
  isGenericStepTitle,
  synthesizeOfflineStructuredAndMarkdown,
} from '../server/modules/rag/answerOrganizer.js';
import {
  synthesizeOfflineCampusGuidance,
  type CampusGuidanceCategory,
} from '../server/modules/rag/campusGuidance.js';
import { handleChatQuery } from '../server/modules/rag/index.js';
import { StructuredAnswerBody } from '../src/components/chat/StructuredAnswerBody.js';
import { RichText } from '../src/components/RichText.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const tempDirs: string[] = [];

function createTempDir(prefix = 'suet-answer-fmt-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createIsolatedStore(): CampusStore {
  const dir = createTempDir();
  return createStore({
    rootDir: REPO_ROOT,
    dataDir: path.join(REPO_ROOT, 'data'),
    runtimeDir: path.join(dir, 'runtime'),
    vaultDir: path.join(dir, 'vault'),
    isSmokeTest: true,
  });
}

const guardrailsAdapter = {
  evaluateGuardrails,
  evaluateCriticalGuardrails,
  evaluateOffTopicGuardrail,
  evaluateOutputGuardrails,
  maskPIIInText,
};

const POLICY_FOCUS_TOPIC: FocusTopic = {
  matterId: 'senior-enrollment-cert',
  title: '开具在读证明 / 在校证明',
  docId: 'doc-suet-senior-materials-2026',
  docTitle: '大四学年材料办理须知',
  intentType: 'single_matter',
  scopingSource: 'llm_semantic',
};

const liveConfig = {
  isLive: true,
  apiKey: 'sk-answer-fmt-test',
  baseUrl: 'https://llm.answer-fmt.test/v1',
  model: 'deepseek-chat',
  rawProviderName: 'MockLLM',
  providerName: 'MockLLM (deepseek-chat)',
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Answer Formatting: Zero Placeholder Step Titles & Preserved Natural Structure', () => {
  it('never generates "步骤 5 / 步骤 6" or "办理步骤" for Live LLM emotional/career campus_guidance replies', async () => {
    const store = createIsolatedStore();
    let callCount = 0;

    const llmReply = [
      '听到你说"找不到像样的工作"，我先不急着给你支招——这句话背后其实是挺沉的。现在这个阶段卡住，是很常见的事，不代表你不行。',
      '',
      '### 先稳住当下',
      '- **给"找工作"设个时间盒**：比如每天只固定 90 分钟来刷岗位、投简历、改材料，时间到了就合上电脑。',
      '- **今晚把一件小事做完就收工**：把简历里某一句话改得更清楚，做完就算今天赢了一次。',
      '- **给身体一点出口**：出门走 20 分钟、跑两圈、洗个热水澡，随便选一个。',
      '',
      '### 换个角度看节奏',
      '- **"像样"这个词值得拆开看**：是薪资、地点还是单位性质？把标准写下来，有些其实可以松动。',
      '- 现在是春招和补录期，节奏性的机会还在，但不要用"一天没消息"来判断全局。你试过的每个岗位，都不算白费。',
      '- 如果最近持续睡不好，也可以随时拨打校心理健康教育中心热线 021-8888-5250 聊聊。',
      '',
      '如果你愿意，现在可以告诉我你的专业方向和卡住的环节，我们一起一步步拆解。',
    ].join('\n');

    const fetcher = vi.fn<FetchLike>(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'campus_guidance',
                    topicCategory: 'mental_support',
                    intentSummary: '求职受挫情绪倾诉与减压支持',
                    safetyRisk: 'mental_health_concern',
                    safetyReason: '求职受挫引发明显苦恼情绪',
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 160, completion_tokens: 45, total_tokens: 205 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: llmReply } }],
          usage: { prompt_tokens: 280, completion_tokens: 220, total_tokens: 500 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const llmClient = createLLMClient({ config: liveConfig, fetcher });
    const res = await handleChatQuery(
      { message: '我找不到像样的工作，这让我非常苦恼', cohort: '2023级大四' },
      { store, guardrails: guardrailsAdapter, llmClient }
    );

    expect(res.mode).toBe('campus_guidance');
    // Conversational Live LLM campus_guidance keeps natural Markdown instead of forced procedural steps
    expect(res.structuredAnswer).toBeUndefined();
    expect(res.answer).toBe(llmReply);

    const html = renderToStaticMarkup(
      React.createElement(StructuredAnswerBody, {
        structuredAnswer: res.structuredAnswer,
        fallbackMarkdown: res.answer,
      })
    );

    expect(html).not.toContain('办理步骤');
    expect(html).not.toMatch(/步骤\s*\d+/);
    expect(html).not.toMatch(/要点\s*\d+/);
    expect(html).toContain('先稳住当下');
    expect(html).toContain('换个角度看节奏');
    expect(html).toContain('现在是春招和补录期');
    expect(html).toContain('我们一起一步步拆解');
    expect(html).toContain('tel:02188885250');
  });

  it('extractStructuredAnswerFromLiveLlm never synthesizes "步骤 N", strips generic prefixes, protects colons in times/URLs, preserves nested bullets and trailing prose', () => {
    const markdown = [
      '开具在读证明可在线申请电子版，纸质版到行政楼 802 领取[引用1]。',
      '',
      '1. **线上发起：**登录 https://ehall.shiep.edu.cn 选择【在读证明通用模板】提交申请。',
      '   - 电子版需在备注栏填写个人邮箱',
      '   - 每日 08:30 至 23:30 均可在线提交',
      '2. 通知辅导员审核并在备注栏填写个人邮箱。',
      '3. **步骤 3**：如需纸质版，请于工作日至行政楼 802 领取。',
      '4. **2026年9月15日至9月25日**期间集中办理的证明次日领取。',
      '5. **核对无误后签收**',
      '   现场领取时请携校园一卡通核验身份。',
      '',
      '如有特殊加急需求，可直接联系辅导员办公室确认。',
      '注意：务必准确填写个人邮箱，避免收不到电子版。',
    ].join('\n');

    const structured = extractStructuredAnswerFromLiveLlm({
      llmText: markdown,
      focusTopic: POLICY_FOCUS_TOPIC,
      keptChunks: [],
      scopedGuides: [],
    });

    expect(structured.summary).toContain('行政楼 802');
    expect(structured.steps).toHaveLength(5);

    for (const step of structured.steps ?? []) {
      expect(isGenericStepTitle(step.title)).toBe(false);
      expect(step.title).not.toMatch(/^(?:步骤|要点)\s*\d+/);
    }

    // Step 1: colon inside bold cleaned; nested sub-bullets merged into detail (not promoted!)
    expect(structured.steps?.[0].title).toBe('线上发起');
    expect(structured.steps?.[0].detail).toContain('https://ehall.shiep.edu.cn');
    expect(structured.steps?.[0].detail).toContain('备注栏填写个人邮箱');
    expect(structured.steps?.[0].detail).toContain('08:30 至 23:30');

    // Step 2: plain numbered sentence -> empty title, full sentence in detail (zero "步骤 2")
    expect(structured.steps?.[1].title).toBe('');
    expect(structured.steps?.[1].detail).toBe('通知辅导员审核并在备注栏填写个人邮箱。');

    // Step 3: LLM-emitted "**步骤 3**：" stripped so no redundant "步骤 3" heading appears
    expect(structured.steps?.[2].title).toBe('');
    expect(structured.steps?.[2].detail).toBe('如需纸质版，请于工作日至行政楼 802 领取。');

    // Step 4: leading bold date without separator kept intact in detail (not split mid-sentence)
    expect(structured.steps?.[3].title).toBe('');
    expect(structured.steps?.[3].detail).toBe('**2026年9月15日至9月25日**期间集中办理的证明次日领取。');

    // Step 5: title-only bold line merges immediately following continuation line into detail
    expect(structured.steps?.[4].title).toBe('核对无误后签收');
    expect(structured.steps?.[4].detail).toBe('现场领取时请携校园一卡通核验身份。');

    // Trailing closing paragraph preserved in extraMarkdown (zero silent drop!)
    expect(structured.extraMarkdown).toContain('如有特殊加急需求，可直接联系辅导员办公室确认。');
    expect(structured.notes).toContain('务必准确填写个人邮箱，避免收不到电子版。');
  });

  it('preserves multi-section or interleaved Live LLM Markdown intact without flattening or reordering headings', () => {
    const multiSection = [
      '以下是两种办理方式，请按需要选择：',
      '',
      '### 方式一：线上电子版',
      '- 登录一网通办选择【在读证明通用模板】提交',
      '- 备注栏填写个人邮箱等待自动发送',
      '',
      '### 方式二：现场纸质版',
      '- 携带校园一卡通前往行政楼 802 领取',
      '- 如需中英文对照版，请提前致电确认',
    ].join('\n');

    const structured = extractStructuredAnswerFromLiveLlm({
      llmText: multiSection,
      focusTopic: POLICY_FOCUS_TOPIC,
      keptChunks: [],
      scopedGuides: [],
    });

    expect(structured.steps).toBeUndefined();
    expect(structured.summary).toContain('### 方式一：线上电子版');
    expect(structured.summary).toContain('### 方式二：现场纸质版');
    expect(structured.summary.indexOf('方式一')).toBeLessThan(structured.summary.indexOf('方式二'));

    // Single heading in the middle splitting two lists must also NOT reorder headings
    const singleMidHeading = [
      '先稳住眼前的节奏：',
      '- 每天固定 90 分钟投递简历',
      '### 再拆解接下来的节奏',
      '- 现在是春招补录期，持续跟进面试反馈',
    ].join('\n');

    const interleaved = extractStructuredAnswerFromLiveLlm({
      llmText: singleMidHeading,
      focusTopic: POLICY_FOCUS_TOPIC,
      keptChunks: [],
      scopedGuides: [],
    });

    expect(interleaved.steps).toBeUndefined();
    expect(interleaved.summary).toBe(singleMidHeading);
  });

  it('produces zero "步骤 N" / "要点 N" titles and zero broken clock splits across every active seed policy chunk', () => {
    const policies = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'data/policies.json'), 'utf8')
    ) as PolicyDocument[];
    const activeChunks = policies
      .filter((doc) => doc.status === 'active')
      .flatMap((doc) => doc.chunks);
    expect(activeChunks.length).toBeGreaterThan(10);

    for (const chunk of activeChunks) {
      const { structuredAnswer } = synthesizeOfflineStructuredAndMarkdown({
        cohort: chunk.targetCohorts[0] || '2026级新生',
        focusTopic: {
          matterId: chunk.matterId || chunk.id,
          title: chunk.matterTitle || chunk.heading,
          docId: chunk.docId,
          docTitle: chunk.docTitle,
          intentType: 'single_matter',
          scopingSource: 'offline_heuristic',
        },
        keptChunks: [chunk],
        citations: [],
        scopedGuides: [],
      });

      for (const step of structuredAnswer.steps ?? []) {
        expect(step.title, `chunk ${chunk.id} produced generic title "${step.title}"`).not.toMatch(
          /^(?:步骤|要点)\s*\d+/
        );
        // Never split clock timestamps like "23:30" into title ending with "23" and detail starting with "30"
        expect(step.title, `chunk ${chunk.id} split clock timestamp`).not.toMatch(/\d{1,2}$/);
        if (step.title && step.detail) {
          expect(step.title, `chunk ${chunk.id} duplicated title and detail`).not.toBe(step.detail);
        }
      }
    }
  });

  it('uses contextual non-bureaucratic step labels across all 7 offline campus_guidance categories', () => {
    const college = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'data/college.json'), 'utf8')
    ) as CollegeConfig;
    const categories: CampusGuidanceCategory[] = [
      'career_resume',
      'mock_interview',
      'interview_tips',
      'freshman_orientation',
      'university_intro',
      'campus_study_life',
      'mental_support',
    ];

    for (const category of categories) {
      const res = synthesizeOfflineCampusGuidance({
        match: {
          category,
          topicTitle: category,
          intentSummary: category,
          confidence: 0.85,
        },
        college,
        cohort: '2023级大四',
        rawQuery: '请给我一点建议',
        history: [],
      });

      expect(res.structuredAnswer.stepsLabel, category).toBeTruthy();
      expect(res.structuredAnswer.stepsLabel, category).not.toBe('办理步骤');
      expect(res.structuredAnswer.stepsUnit, category).not.toBe('步');
      for (const step of res.structuredAnswer.steps ?? []) {
        expect(step.title, category).not.toMatch(/^(?:步骤|要点)\s*\d+/);
      }
    }
  });

  it('StructuredAnswerBody SSR defensively hides generic placeholder titles, renders untitled steps cleanly, and supports custom labels & RichText nested lists', () => {
    const legacyPayload: StructuredAnswer = {
      summary: '下面给你整理了几条当下可以试的小动作：',
      stepsLabel: '当下建议',
      stepsUnit: '条',
      steps: [
        {
          stepNo: 1,
          title: '给"找工作"设个时间盒',
          detail: '每天固定 90 分钟刷岗位和投简历，到点就合上电脑。',
        },
        {
          stepNo: 2,
          title: '步骤 2',
          detail: '现在是春招和补录期，不要用"一天没消息"来判断全局。',
        },
        {
          stepNo: 3,
          title: '',
          detail: '如需进一步聊一聊，随时拨打 021-8888-5250。',
        },
        {
          stepNo: 4,
          title: '要点 4',
          detail: '今晚先完成一件 15 分钟的小事就收工。',
        },
      ],
    };

    const html = renderToStaticMarkup(
      React.createElement(StructuredAnswerBody, {
        structuredAnswer: legacyPayload,
        fallbackMarkdown: '',
      })
    );

    expect(html).toContain('当下建议');
    expect(html).toContain('4 条');
    expect(html).not.toContain('办理步骤');
    expect(html).not.toContain('步骤 2');
    expect(html).not.toContain('要点 4');
    expect(html).toContain('给&quot;找工作&quot;设个时间盒');
    expect(html).toContain('现在是春招和补录期');
    expect(html).toContain('tel:02188885250');
    expect(html).toContain('今晚先完成一件 15 分钟的小事就收工');

    const richHtml = renderToStaticMarkup(
      React.createElement(RichText, {
        content: [
          '#### 四级小标题',
          '1）全角括号编号项',
          '- 一级列表项',
          '  - 二级缩进子项',
        ].join('\n'),
      })
    );
    expect(richHtml).toContain('四级小标题');
    expect(richHtml).toContain('全角括号编号项');
    expect(richHtml).toContain('pl-5');
    expect(richHtml).toContain('二级缩进子项');
  });

  it('mediaGuides offline draft builder does not prefix redundant "步骤 N：" onto step titles', async () => {
    const college = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'data/college.json'), 'utf8')
    ) as CollegeConfig;
    const offlineLlm = createLLMClient({ env: {} });

    const { guideDraft } = await generateGuideWithAI(
      {
        title: '毕业离校退宿办理',
        rawText: [
          '请先整理个人物品并清扫宿舍卫生后通知宿管查验',
          '携带校园一卡通前往致远楼 908 办理退宿确认签字盖章',
        ].join('\n'),
        college,
      },
      { llmClient: offlineLlm }
    );

    expect(guideDraft.steps.length).toBeGreaterThanOrEqual(2);
    for (const step of guideDraft.steps) {
      expect(step.title).not.toMatch(/^步骤\s*\d+[：:]/);
    }
  });
});
