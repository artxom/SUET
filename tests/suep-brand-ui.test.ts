import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  isSuepUniversity,
  SuepCampusSkyline,
  SuepCrest,
  SuepMonogram,
} from '@/components/brand/SuepBrandGraphics';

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
