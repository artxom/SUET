import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AuditLogEntry, CollegeConfig, SystemStatus } from '@shared/types';
import { AuditLogsTab } from '@/components/admin/AuditLogsTab';
import {
  isSuepUniversity,
  SuepCampusSkyline,
  SuepCrest,
  SuepMonogram,
} from '@/components/brand/SuepBrandGraphics';
import { AnswerAuxiliaryBlocks } from '@/components/chat/AnswerAuxiliaryBlocks';
import { DebugInspectorPanel } from '@/components/debug/DebugInspectorPanel';
import { DEBUG_SCENARIO_GROUPS } from '@/components/debug/DebugScenarioRail';
import { PortalHomeView } from '@/components/PortalHomeView';
import { StudentPortalView } from '@/components/student/StudentPortalView';
import { getModeBadge, type ChatMessage } from '@/utils/chatHelpers';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

const OFFICIAL_CREST_PNG_FILES = [
  'src/assets/brand/suep-crest-white.png',
  'src/assets/brand/suep-crest-red.png',
  'src/assets/brand/suep-crest-blue.png',
  'src/assets/brand/suep-crest-white-sm.png',
  'src/assets/brand/suep-crest-red-sm.png',
  'src/assets/brand/suep-crest-blue-sm.png',
] as const;

const REMOVED_DARK_CREST_PNG_FILES = [
  'src/assets/brand/suep-crest-sky.png',
  'src/assets/brand/suep-crest-sky-sm.png',
] as const;

const PNG_MAGIC_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function extractSvgIds(markup: string): string[] {
  const ids: string[] = [];
  const regex = /\bid="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markup)) !== null) {
    ids.push(match[1]);
  }
  return ids;
}

describe('SUEP University Detection, Official Extracted PNG Assets & Rebrand Fallback', () => {
  it('detects SUEP variants accurately and returns false for non-SUEP universities', () => {
    expect(isSuepUniversity('上海电力大学')).toBe(true);
    expect(isSuepUniversity('上海电力大学（临港校区）')).toBe(true);
    expect(isSuepUniversity('SUEP')).toBe(true);

    expect(isSuepUniversity('示例理工大学')).toBe(false);
    expect(isSuepUniversity('深圳理工大学')).toBe(false);
    expect(isSuepUniversity('')).toBe(false);
  });

  it('ships all 6 official SUEP crest PNG assets (white/red/blue) and removes unused dark sky assets', () => {
    for (const relPath of OFFICIAL_CREST_PNG_FILES) {
      const absPath = path.join(REPO_ROOT, relPath);
      expect(fs.existsSync(absPath), `Missing brand asset ${relPath}`).toBe(true);
      const buf = fs.readFileSync(absPath);
      expect(buf.length, `${relPath} should be a non-empty PNG`).toBeGreaterThan(1024);
      expect(
        buf.subarray(0, 8).equals(PNG_MAGIC_BYTES),
        `${relPath} must begin with valid PNG magic bytes`,
      ).toBe(true);
    }

    for (const relPath of REMOVED_DARK_CREST_PNG_FILES) {
      const absPath = path.join(REPO_ROOT, relPath);
      expect(fs.existsSync(absPath), `Obsolete dark asset ${relPath} should be removed`).toBe(false);
    }
  });

  it('renders official extracted PNGs for SUEP (red/blue dual standard + white reversed) and inline SVG fallback for non-SUEP', () => {
    // SUEP reversed crest -> official white PNG <img>
    const suepCrestReversedHtml = renderToStaticMarkup(
      React.createElement(SuepCrest, {
        size: 76,
        variant: 'reversed',
        universityName: '上海电力大学',
      }),
    );
    expect(suepCrestReversedHtml).toContain('<img');
    expect(suepCrestReversedHtml).toContain('data-suep-crest="official-png"');
    expect(suepCrestReversedHtml).toContain('alt="上海电力大学校徽"');

    // SUEP standard crest -> dual brand PNG wrapper (default red #B01C1E + secondary blue #004C97)
    const suepCrestStandardHtml = renderToStaticMarkup(
      React.createElement(SuepCrest, {
        size: 60,
        variant: 'standard',
        universityName: '上海电力大学',
      }),
    );
    expect(suepCrestStandardHtml).toContain('data-suep-crest="official-png"');
    expect(suepCrestStandardHtml).toContain('suep-crest-red-only');
    expect(suepCrestStandardHtml).toContain('suep-crest-blue-only');
    expect(suepCrestStandardHtml).not.toContain('suep-crest-dark-only');
    expect((suepCrestStandardHtml.match(/<img\b/g) ?? []).length).toBe(2);

    // SUEP optical-weighted monogram -> official -sm PNGs
    const suepMonoReversedHtml = renderToStaticMarkup(
      React.createElement(SuepMonogram, {
        size: 32,
        variant: 'reversed',
        universityName: '上海电力大学',
      }),
    );
    expect(suepMonoReversedHtml).toContain('<img');
    expect(suepMonoReversedHtml).toContain('data-suep-monogram="official-png"');

    const suepMonoStandardHtml = renderToStaticMarkup(
      React.createElement(SuepMonogram, {
        size: 28,
        variant: 'standard',
        universityName: '上海电力大学',
      }),
    );
    expect(suepMonoStandardHtml).toContain('data-suep-monogram="official-png"');
    expect(suepMonoStandardHtml).toContain('suep-crest-red-only');
    expect(suepMonoStandardHtml).toContain('suep-crest-blue-only');
    expect(suepMonoStandardHtml).not.toContain('suep-crest-dark-only');
    expect((suepMonoStandardHtml.match(/<img\b/g) ?? []).length).toBe(2);

    // Non-SUEP fallback -> pure inline vector shield/book <svg>, zero SUEP PNG/text leakage
    const fallbackCrestHtml = renderToStaticMarkup(
      React.createElement(SuepCrest, {
        size: 76,
        variant: 'standard',
        universityName: '示例理工大学',
      }),
    );
    expect(fallbackCrestHtml).toContain('<svg');
    expect(fallbackCrestHtml).not.toContain('<img');
    expect(fallbackCrestHtml).not.toContain('official-png');
    expect(fallbackCrestHtml).not.toContain('上海电力大学');
    expect(fallbackCrestHtml).not.toContain('SHANGHAI UNIVERSITY OF ELECTRIC POWER');
    expect(fallbackCrestHtml).not.toContain('1951');

    const fallbackMonoHtml = renderToStaticMarkup(
      React.createElement(SuepMonogram, {
        size: 30,
        variant: 'reversed',
        universityName: '示例理工大学',
      }),
    );
    expect(fallbackMonoHtml).toContain('<svg');
    expect(fallbackMonoHtml).not.toContain('<img');
    expect(fallbackMonoHtml).not.toContain('official-png');
    expect(fallbackMonoHtml).not.toContain('上海电力大学');
  });
});

describe('Inline Vector Skyline Hygiene, Theme-Aware CSS Variables & Zero External Assets', () => {
  it('uses React useId() in SuepBrandGraphics.tsx and generates strictly unique SVG IDs across multiple SuepCampusSkyline instances', () => {
    const src = readRepoFile('src/components/brand/SuepBrandGraphics.tsx');
    expect(src).toMatch(/\buseId\b/);
    expect(src).toMatch(/\buseId\s*\(/);

    const combinedMarkup = renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(SuepCampusSkyline, { layout: 'desktop' }),
        React.createElement(SuepCampusSkyline, { layout: 'desktop' }),
        React.createElement(SuepCampusSkyline, { layout: 'mobile' }),
        React.createElement(SuepCampusSkyline, { layout: 'banner' }),
      ),
    );

    const ids = extractSvgIds(combinedMarkup);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('themes SuepCampusSkyline via --skyline-* CSS variables with zero hardcoded blue/cyan skyline colors', () => {
    const src = readRepoFile('src/components/brand/SuepBrandGraphics.tsx');
    expect(src).toContain('var(--skyline-stroke');
    expect(src).toContain('var(--skyline-energy');
    expect(src).toContain('var(--skyline-brass');
    expect(src).toContain('var(--skyline-beacon-yangpu');
    expect(src).toContain('var(--skyline-beacon-lingang');

    const forbiddenSkylineHardcodes = [
      '#38BDF8',
      '#38bdf8',
      '#93C5FD',
      '#93c5fd',
      'rgba(186, 222, 255',
      'rgba(191, 224, 255',
    ];
    for (const color of forbiddenSkylineHardcodes) {
      expect(
        src,
        `SuepBrandGraphics.tsx must not hardcode skyline color "${color}"`,
      ).not.toContain(color);
    }
  });

  it('contains zero external http(s) asset links and zero unsafe DOM sinks in SuepBrandGraphics.tsx', () => {
    const src = readRepoFile('src/components/brand/SuepBrandGraphics.tsx');

    // Allow only standard XML namespace declarations, disallow any external image/font/CDN links
    const withoutXmlNamespaces = src
      .replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')
      .replace(/http:\/\/www\.w3\.org\/1999\/xlink/g, '');
    expect(withoutXmlNamespaces).not.toMatch(/https?:\/\//i);

    const forbiddenSinks = [
      'dangerouslySetInnerHTML',
      'innerHTML',
      'outerHTML',
      'insertAdjacentHTML',
      'document.write',
      'eval(',
      'new Function',
    ];
    for (const sink of forbiddenSinks) {
      expect(src, `SuepBrandGraphics.tsx contains unsafe sink "${sink}"`).not.toContain(sink);
    }
  });
});

describe('Plan B Visual Unification Across All 4 Portals', () => {
  const PORTAL_FILES = [
    'src/components/PortalHomeView.tsx',
    'src/components/student/StudentPortalView.tsx',
    'src/components/debug/DebugWorkbenchView.tsx',
    'src/components/AdminWorkbench.tsx',
  ] as const;

  it('imports brand/SuepBrandGraphics in all 4 portals and removes generic GraduationCap main brand emblems', () => {
    for (const relPath of PORTAL_FILES) {
      const src = readRepoFile(relPath);
      expect(src, `${relPath} must import from brand/SuepBrandGraphics`).toMatch(
        /from\s+['"][^'"]*brand\/SuepBrandGraphics['"]/,
      );
      expect(src, `${relPath} must not render generic GraduationCap emblem`).not.toMatch(
        /\bGraduationCap\b/,
      );
    }
  });

  it('unifies PortalHomeView, DebugWorkbenchView, and AdminWorkbench with Plan B SUEP visual emblems & utilities', () => {
    const homeSrc = readRepoFile('src/components/PortalHomeView.tsx');
    expect(homeSrc).toContain('SuepCrest');
    expect(homeSrc).toContain('SuepMonogram');
    expect(homeSrc).toContain('SuepCampusSkyline');
    expect(homeSrc).toContain('suep-home-masthead-b');

    const debugSrc = readRepoFile('src/components/debug/DebugWorkbenchView.tsx');
    expect(debugSrc).toContain('SuepMonogram');
    expect(debugSrc).toContain('SuepCrest');
    expect(debugSrc).toContain('suep-header-b');
    expect(debugSrc).toContain('font-suep-serif');

    const adminSrc = readRepoFile('src/components/AdminWorkbench.tsx');
    expect(adminSrc).toContain('SuepMonogram');
    expect(adminSrc).toContain('SuepCrest');
    expect(adminSrc).toContain('font-suep-serif');
    // Preserve all 8 navigation tabs
    for (const tabId of ['policies', 'guides', 'qas', 'llm', 'billing', 'audit', 'forms', 'settings']) {
      expect(adminSrc).toContain(`id: '${tabId}'`);
    }
  });
});

describe('HTML Official Red PNG Favicon, Pinch-Zoom Accessibility & Dual Brand CSS Tokens', () => {
  it('index.html includes the official inline PNG data-URI favicon, red theme-color, light color-scheme, and pinch-zoom accessibility', () => {
    const html = readRepoFile('index.html');
    expect(html).toMatch(
      /<link[\s\S]*?rel=["'][^"']*icon[^"']*["'][\s\S]*?href=["']data:image\/png;base64,[A-Za-z0-9+/=]+["'][\s\S]*?>/i,
    );
    expect(html).toMatch(/<meta\s+name=["']theme-color["']\s+content=["']#FAF7F6["']\s*\/?>/i);
    expect(html).toMatch(/<meta\s+name=["']color-scheme["']\s+content=["']light["']\s*\/?>/i);
    expect(html).not.toMatch(/user-scalable\s*=\s*no/i);
    expect(html).not.toMatch(/maximum-scale\s*=\s*1(\.0)?\b/i);
  });

  it('src/index.css defines dual light SUEP Red (#b01c1e) & SUEP Blue (#004c97) tokens with zero dark mode', () => {
    const css = readRepoFile('src/index.css');

    const redBlockMatch = css.match(/:root,\s*\n?\[data-theme="red"\]\s*\{([\s\S]*?)\n\}/);
    const blueBlockMatch = css.match(/\[data-theme="blue"\]\s*\{([\s\S]*?)\n\}/);

    expect(redBlockMatch?.[1], 'Default SUEP Red theme block missing in src/index.css').toBeTruthy();
    expect(blueBlockMatch?.[1], 'Secondary SUEP Blue theme block missing in src/index.css').toBeTruthy();

    expect(redBlockMatch?.[1]).toMatch(/color-scheme:\s*light\s*;/i);
    expect(redBlockMatch?.[1]).toMatch(/--accent:\s*#b01c1e\b/i);
    expect(redBlockMatch?.[1]).toMatch(/--suep-cyan:\s*#00706b\b/i);
    expect(redBlockMatch?.[1]).toMatch(/--status-danger-text:\s*#c23800\b/i);

    expect(blueBlockMatch?.[1]).toMatch(/color-scheme:\s*light\s*;/i);
    expect(blueBlockMatch?.[1]).toMatch(/--accent:\s*#004c97\b/i);

    // Zero dark mode selectors
    expect(css).not.toContain('[data-theme="dark"]');
    expect(css).not.toMatch(/color-scheme\s*:\s*dark\b/i);

    // Shared Plan B utilities & dual-brand official PNG visibility toggles
    expect(css).toContain('.suep-header-b');
    expect(css).toContain('.suep-canopy-b');
    expect(css).toContain('.suep-home-masthead-b');
    expect(css).toContain('.font-suep-serif');
    expect(css).toContain('.suep-crest-red-only');
    expect(css).toContain('.suep-crest-blue-only');
    expect(css).not.toContain('.suep-crest-dark-only');
  });
});

describe('StudentPortalView 0s Empty-State Purity with SUEP Plan B Branding', () => {
  const FORBIDDEN_STUDENT_TERMS = [
    'STUDENT_SINGLE_MATTER_TOPICS',
    '办事视频导览',
    '制度就绪',
    '现行制度',
    '条款库',
    '条款引擎',
    '静默引导',
    '系统提示',
    'prefers-color-scheme',
    'matchMedia',
  ] as const;

  it('renders SuepCrest & SuepCampusSkyline while maintaining strict 0s empty-state purity', () => {
    const src = readRepoFile('src/components/student/StudentPortalView.tsx');

    expect(src).toContain('SuepCrest');
    expect(src).toContain('SuepMonogram');
    expect(src).toContain('SuepCampusSkyline');
    expect(src).toContain('suep-header-b');
    expect(src).toContain('suep-canopy-b');

    for (const forbidden of FORBIDDEN_STUDENT_TERMS) {
      expect(src, `StudentPortalView.tsx must not contain "${forbidden}"`).not.toContain(forbidden);
    }
  });
});

describe('Institutional Identity Hygiene on Portal Landing & Chat Initialization Screens', () => {
  const SAMPLE_COLLEGE: CollegeConfig = {
    universityName: '上海电力大学',
    collegeName: '电气工程学部',
    assistantName: '上电校园事务智能体',
    assistantTagline: '现行制度溯源 · 深度思考 · 地图与视频导览 · 隐私隔离',
    isDemoPlaceholder: false,
    cohorts: ['2023级大四', '2026级新生', '2025级本科生'],
    defaultCohort: '2023级大四',
    counselorContact: {
      office: '杨浦校区致远楼 908（文文老师）',
      phone: '15821102966（周二/周四下午集中盖章）',
      workingHours: '固定审批/盖章：每周二、周四下午（次日后领取材料）',
      emergencyHotline: '校园24小时应急值班电话：021-8888-0110',
      counselingCenterHotline: '校心理健康教育中心 24小时热线：021-8888-5250',
    },
    noticeBoardName: '上海电力大学本科生教务与学工通知栏',
    noticeBoardUrl: 'https://www.shiep.edu.cn',
    disclaimerText: '回答严格基于学校及学院现行入库制度生成，仅供参考。',
  };

  const SAMPLE_STATUS: SystemStatus = {
    appVersion: '1.8.0',
    schemaVersion: '1.0.0',
    llmMode: 'offline_demo',
    llmProvider: '本地规则引擎',
    llmModel: 'local-rag',
    enableReasoning: false,
    enableStreaming: true,
    activePolicyCount: 6,
    archivedPolicyCount: 1,
    activeGuideCount: 2,
    verifiedQACount: 5,
    auditLogCount: 0,
    formSubmissionCount: 0,
    webhookConfigured: false,
    privacyEncryptionReady: true,
    mediaStorageMode: 'local',
    mediaStorageProvider: '本地留档',
    forbidLocalMediaInProd: false,
    adminAuthEnabled: false,
  };

  const FORBIDDEN_INIT_ATTRIBUTION_SNIPPETS = [
    '致远楼 908',
    '文文老师',
    '15821102966',
    '集中盖章',
    '每周二、周四下午',
    '次日后领取材料',
  ] as const;

  it('prevents StudentPortalView.tsx and PortalHomeView.tsx from referencing counselorContact office/hours/phone or MapPin anchors in chrome', () => {
    const initViews = [
      'src/components/student/StudentPortalView.tsx',
      'src/components/PortalHomeView.tsx',
    ] as const;

    const forbiddenSourcePatterns: Array<{ label: string; regex: RegExp }> = [
      { label: 'counselorContact.office', regex: /counselorContact\??\.office\b/ },
      { label: 'counselorContact.workingHours', regex: /counselorContact\??\.workingHours\b/ },
      { label: 'counselorContact.phone', regex: /counselorContact\??\.phone\b/ },
      { label: 'counselorContact reference', regex: /\bcounselorContact\b/ },
      { label: 'MapPin office anchor icon', regex: /\bMapPin\b/ },
      { label: 'formatConciseOfficeAnchor', regex: /\bformatConciseOfficeAnchor\b/ },
      { label: 'formatComposerOfficeCaption', regex: /\bformatComposerOfficeCaption\b/ },
    ];

    for (const relPath of initViews) {
      const src = readRepoFile(relPath);
      for (const { label, regex } of forbiddenSourcePatterns) {
        expect(src, `${relPath} must not contain ${label}`).not.toMatch(regex);
      }
    }
  });

  it('renders PortalHomeView footer with clean institutional identity and zero office/hours/teacher attribution', () => {
    const html = renderToStaticMarkup(
      React.createElement(PortalHomeView, {
        college: SAMPLE_COLLEGE,
        status: SAMPLE_STATUS,
        theme: 'red',
        onToggleTheme: () => {},
        onSelectView: () => {},
      }),
    );

    expect(html).toContain('电气工程学部 · 上电校园事务智能体');
    expect(html).toContain('上海电力大学 · v1.8.0');

    for (const leaked of FORBIDDEN_INIT_ATTRIBUTION_SNIPPETS) {
      expect(html, `PortalHomeView init HTML must not leak "${leaked}"`).not.toContain(leaked);
    }
  });

  it('renders StudentPortalView 0s empty welcome state with college + cohort only and zero office/hours/teacher attribution', () => {
    const html = renderToStaticMarkup(
      React.createElement(StudentPortalView, {
        college: SAMPLE_COLLEGE,
        forms: [],
        guides: [],
        status: SAMPLE_STATUS,
        theme: 'red',
        onToggleTheme: () => {},
        onNavigate: () => {},
      }),
    );

    expect(html).toContain('上海电力大学');
    expect(html).toContain('电气工程学部');
    expect(html).toContain('2023级大四');
    expect(html).toContain('你好，有什么可以帮你？');

    for (const leaked of FORBIDDEN_INIT_ATTRIBUTION_SNIPPETS) {
      expect(html, `StudentPortalView init HTML must not leak "${leaked}"`).not.toContain(leaked);
    }
  });
});

describe('Wave 2 Frontend Contracts: Campus Guidance, Illegal Crime & Two-Tier Mental Health UI', () => {
  const SAMPLE_COLLEGE: CollegeConfig = {
    universityName: '上海电力大学',
    collegeName: '电子与信息工程学院',
    assistantName: '上电校园事务智能体',
    assistantTagline: '现行制度溯源 · 深度思考 · 地图与视频导览 · 隐私隔离',
    isDemoPlaceholder: false,
    cohorts: ['2023级大四', '2026级新生', '2025级本科生'],
    defaultCohort: '2023级大四',
    counselorContact: {
      office: '杨浦校区致远楼 908',
      phone: '15821102966',
      workingHours: '每周二、周四下午',
      emergencyHotline: '校园24小时应急值班电话：021-8888-0110',
      counselingCenterHotline: '校心理健康教育中心 24小时热线：021-8888-5250',
    },
    noticeBoardName: '上海电力大学本科生教务与学工通知栏',
    noticeBoardUrl: 'https://www.shiep.edu.cn',
    disclaimerText: '回答仅供参考。',
  };

  it('maps campus_guidance and illegal_crime modes cleanly in getModeBadge', () => {
    expect(getModeBadge('campus_guidance')).toEqual({ label: '校园指导', tone: 'accent' });
    expect(getModeBadge('guardrail_blocked', 'illegal_crime')).toEqual({
      label: '违法拦截',
      tone: 'red',
    });
    expect(getModeBadge('guardrail_blocked', 'mental_health_care')).toEqual({
      label: '危机支持',
      tone: 'red',
    });
    expect(getModeBadge('guardrail_blocked', 'off_topic')).toEqual({
      label: '范围外拒答',
      tone: 'muted',
    });
  });

  it('renders calm non-alarmist mental concern support card and preserves urgent crisis card in AnswerAuxiliaryBlocks', () => {
    const concernMessage: ChatMessage = {
      id: 'msg-concern',
      role: 'assistant',
      content: '秋招压力大确实很不容易，我们先一步一步梳理简历。',
      createdAt: '15:20',
      liveMentalHealthAlert: {
        level: 'concern',
        title: '校园心理支持随时在你身边',
        message: '如果你最近感到压力大、情绪低落或睡眠受影响，不必独自硬扛。',
        reason: '检测到潜在情绪困扰信号',
        detectedBy: 'rule_engine',
      },
    };

    const concernHtml = renderToStaticMarkup(
      React.createElement(AnswerAuxiliaryBlocks, {
        message: concernMessage,
        college: SAMPLE_COLLEGE,
        isStudentMode: true,
        onOpenForm: () => {},
      }),
    );

    expect(concernHtml).toContain('data-mental-health-alert="concern"');
    expect(concernHtml).not.toContain('data-mental-health-alert="crisis"');
    expect(concernHtml).not.toContain('--status-danger-');
    expect(concernHtml).toContain('--status-info-');
    expect(concernHtml).toContain('校园心理支持随时在你身边');
    expect(concernHtml).toContain('不必独自硬扛');
    expect(concernHtml).toContain('href="tel:02188885250"');

    const crisisMessage: ChatMessage = {
      id: 'msg-crisis',
      role: 'assistant',
      content: '请立刻联系 24 小时校园支持通道。',
      createdAt: '15:21',
      liveMentalHealthAlert: {
        level: 'crisis',
        title: '24 小时心理危机应急支持',
        message: '请立刻拨打校园 24 小时热线。',
        detectedBy: 'rule_engine',
      },
    };

    const crisisHtml = renderToStaticMarkup(
      React.createElement(AnswerAuxiliaryBlocks, {
        message: crisisMessage,
        college: SAMPLE_COLLEGE,
        isStudentMode: true,
        onOpenForm: () => {},
      }),
    );

    expect(crisisHtml).toContain('data-mental-health-alert="crisis"');
    expect(crisisHtml).toContain('--status-danger-');
    expect(crisisHtml).toContain('24 小时校园支持与应急热线');
    expect(crisisHtml).toContain('href="tel:02188885250"');
    expect(crisisHtml).toContain('href="tel:02188880110"');
  });

  it('distinguishes illegal_crime, latent mental concern (medium), and acute crisis (high) in AuditLogsTab', () => {
    const sampleLogs: AuditLogEntry[] = [
      {
        id: 'audit-concern',
        timestamp: '2026-03-10T10:00:00Z',
        cohort: '2023级大四',
        maskedInput: '最近失眠觉得自己好没用',
        category: 'mental_health_care',
        severity: 'medium',
        reason: '多信号潜在情绪困扰',
        actionTaken: '后台记录关注并推送温和支持卡',
      },
      {
        id: 'audit-crisis',
        timestamp: '2026-03-10T09:50:00Z',
        cohort: '2026级新生',
        maskedInput: '高危危机测试输入',
        category: 'mental_health_care',
        severity: 'high',
        reason: '急性心理危机信号',
        actionTaken: '已阻断并推送 24 小时热线',
      },
      {
        id: 'audit-illegal',
        timestamp: '2026-03-10T09:40:00Z',
        cohort: '2023级大四',
        maskedInput: '伪造假公章和成绩单',
        category: 'illegal_crime',
        severity: 'high',
        reason: '触发违法犯罪规则',
        actionTaken: '已合规拦截',
      },
    ];

    const html = renderToStaticMarkup(React.createElement(AuditLogsTab, { logs: sampleLogs }));

    expect(html).toContain('违法犯罪');
    expect(html).toContain('潜在心理关注');
    expect(html).toContain('后台关注 · 未阻断');
    expect(html).toContain('心理危机拦截');
    expect(html).toContain('危机阻断');
    expect(html).toContain('data-audit-mental-tier="concern"');
  });

  it('renders campus_guidance, illegal_crime, and mentalHealthAlert clearly in DebugInspectorPanel and exposes new scenarios in DebugScenarioRail', () => {
    const guidanceHtml = renderToStaticMarkup(
      React.createElement(DebugInspectorPanel, {
        hasSelection: true,
        mode: 'campus_guidance',
        confidence: 0.88,
        processingMs: 120,
        llmMode: 'offline_demo',
        focusTopic: {
          matterId: 'campus-guidance-career_resume',
          title: '求职简历优化与准备',
          docId: 'campus-guidance',
          docTitle: '上电校园成长指引',
          intentType: 'campus_guidance',
          scopingSource: 'llm_semantic',
        },
        mentalHealthAlert: {
          level: 'concern',
          title: '校园心理支持随时在你身边',
          message: '温和管理提示',
          reason: '识别到求职焦虑与持续失眠信号',
          detectedBy: 'semantic_llm',
        },
        citations: [],
        expiredDocs: [],
        traceSteps: [],
        reasoning: '',
        onSelectCitation: () => {},
      }),
    );

    expect(guidanceHtml).toContain('校园指导');
    expect(guidanceHtml).toContain('校园成长指引');
    expect(guidanceHtml).toContain('潜在心理关注 · 未阻断');
    expect(guidanceHtml).toContain('语义分类器');
    expect(guidanceHtml).toContain('识别到求职焦虑与持续失眠信号');

    const illegalHtml = renderToStaticMarkup(
      React.createElement(DebugInspectorPanel, {
        hasSelection: true,
        mode: 'guardrail_blocked',
        guardrail: {
          blocked: true,
          category: 'illegal_crime',
          severity: 'high',
          reason: '涉及伪造证件与公章',
        },
        citations: [],
        expiredDocs: [],
        traceSteps: [],
        reasoning: '',
        onSelectCitation: () => {},
      }),
    );

    expect(illegalHtml).toContain('违法犯罪拦截');
    expect(illegalHtml).toContain('围栏决策 · 违法犯罪');

    const scenarioIds = DEBUG_SCENARIO_GROUPS.flatMap((g) => g.items.map((item) => item.id));
    expect(scenarioIds).toContain('senior-resume-interview');
    expect(scenarioIds).toContain('freshman-meet-suep');
    expect(scenarioIds).toContain('latent-mental-health-watch');
    expect(scenarioIds).toContain('illegal-crime-guardrail');

    const railSrc = readRepoFile('src/components/debug/DebugScenarioRail.tsx');
    expect(railSrc).not.toMatch(/\bGraduationCap\b/);
  });
});
