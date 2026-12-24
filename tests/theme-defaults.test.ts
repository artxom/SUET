import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BRAND_THEME_STORAGE_KEY,
  THEME_COLOR_BLUE,
  THEME_COLOR_RED,
  applyTheme,
  clearStoredThemeForView,
  getDefaultThemeForView,
  getInitialThemeForView,
  getStoredThemeForView,
  getThemeStorageKey,
  parseHashToView,
  persistThemeForView,
  toggleThemeForView,
  viewToHash,
  type AppView,
  type StorageLike,
  type ThemeMode,
} from '@/utils/theme';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

const originalWindow = (globalThis as Record<string, unknown>).window;
const originalDocument = (globalThis as Record<string, unknown>).document;

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as Record<string, unknown>).window;
  } else {
    (globalThis as Record<string, unknown>).window = originalWindow;
  }

  if (originalDocument === undefined) {
    delete (globalThis as Record<string, unknown>).document;
  } else {
    (globalThis as Record<string, unknown>).document = originalDocument;
  }
});

describe('Portal Hash Parsing & Routing Helpers', () => {
  it('parses standard, trailing-slash, uppercase, query-string, and empty hashes accurately', () => {
    expect(parseHashToView('#/student')).toBe('student');
    expect(parseHashToView('#/student/')).toBe('student');
    expect(parseHashToView('#student')).toBe('student');
    expect(parseHashToView('#/student?cohort=2026&from=wechat')).toBe('student');
    expect(parseHashToView('#/STUDENT/?x=1')).toBe('student');

    expect(parseHashToView('#/debug')).toBe('debug');
    expect(parseHashToView('#/debug/')).toBe('debug');
    expect(parseHashToView('#debug')).toBe('debug');
    expect(parseHashToView('#/debug?demo=1')).toBe('debug');

    expect(parseHashToView('#/admin')).toBe('admin');
    expect(parseHashToView('#/admin/')).toBe('admin');
    expect(parseHashToView('#admin')).toBe('admin');
    expect(parseHashToView('#/admin?tab=qas')).toBe('admin');
    expect(parseHashToView('#/ADMIN/?tab=llm')).toBe('admin');

    expect(parseHashToView('#/')).toBe('home');
    expect(parseHashToView('#')).toBe('home');
    expect(parseHashToView('')).toBe('home');
    expect(parseHashToView('   ')).toBe('home');
    expect(parseHashToView('#/?ref=home')).toBe('home');
    expect(parseHashToView('#/unknown-route')).toBe('home');
  });

  it('round-trips every AppView through viewToHash and parseHashToView', () => {
    const views: AppView[] = ['home', 'student', 'debug', 'admin'];
    for (const view of views) {
      expect(parseHashToView(viewToHash(view))).toBe(view);
    }
  });
});

describe('Unified Dual Brand Color Defaults (All 4 Portals Default to Red, OS-Independent)', () => {
  it('defaults home, student, debug, and admin all to official SUEP red', () => {
    expect(getDefaultThemeForView('home')).toBe('red');
    expect(getDefaultThemeForView('student')).toBe('red');
    expect(getDefaultThemeForView('debug')).toBe('red');
    expect(getDefaultThemeForView('admin')).toBe('red');

    const storage = createMemoryStorage();
    expect(getInitialThemeForView('home', storage)).toBe('red');
    expect(getInitialThemeForView('student', storage)).toBe('red');
    expect(getInitialThemeForView('debug', storage)).toBe('red');
    expect(getInitialThemeForView('admin', storage)).toBe('red');
  });

  it('never lets OS prefers-color-scheme: dark override red default on any portal', () => {
    const storage = createMemoryStorage();
    (globalThis as Record<string, unknown>).window = {
      localStorage: storage,
      location: { hash: '#/student' },
      matchMedia: (query: string) => ({
        matches: query.includes('dark'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    };

    expect(getInitialThemeForView('home')).toBe('red');
    expect(getInitialThemeForView('student')).toBe('red');
    expect(getInitialThemeForView('debug')).toBe('red');
    expect(getInitialThemeForView('admin')).toBe('red');
  });

  it('never lets OS prefers-color-scheme: light alter red default on any portal', () => {
    const storage = createMemoryStorage();
    (globalThis as Record<string, unknown>).window = {
      localStorage: storage,
      location: { hash: '#/admin' },
      matchMedia: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    };

    expect(getInitialThemeForView('admin')).toBe('red');
    expect(getInitialThemeForView('student')).toBe('red');
    expect(getInitialThemeForView('debug')).toBe('red');
    expect(getInitialThemeForView('home')).toBe('red');
  });

  it('ignores legacy storage keys and legacy light/dark values so upgraded users land on red', () => {
    const legacyKeysStorage = createMemoryStorage({
      'suet-theme-mode': 'dark',
      'suet-theme-mode:portal': 'dark',
      'suet-theme-mode:admin': 'dark',
    });
    expect(getInitialThemeForView('home', legacyKeysStorage)).toBe('red');
    expect(getInitialThemeForView('student', legacyKeysStorage)).toBe('red');
    expect(getInitialThemeForView('debug', legacyKeysStorage)).toBe('red');
    expect(getInitialThemeForView('admin', legacyKeysStorage)).toBe('red');

    const legacyLightValue = createMemoryStorage({
      [BRAND_THEME_STORAGE_KEY]: 'light',
    });
    expect(getStoredThemeForView('student', legacyLightValue)).toBeNull();
    expect(getInitialThemeForView('student', legacyLightValue)).toBe('red');

    const legacyDarkValue = createMemoryStorage({
      [BRAND_THEME_STORAGE_KEY]: 'dark',
    });
    expect(getStoredThemeForView('admin', legacyDarkValue)).toBeNull();
    expect(getInitialThemeForView('admin', legacyDarkValue)).toBe('red');
  });
});

describe('Unified Brand Theme Persistence, Switching & Light-Only Meta Tags', () => {
  it('maps all 4 views to the unified BRAND_THEME_STORAGE_KEY', () => {
    expect(BRAND_THEME_STORAGE_KEY).toBe('suet-brand-theme');
    expect(getThemeStorageKey('home')).toBe(BRAND_THEME_STORAGE_KEY);
    expect(getThemeStorageKey('student')).toBe(BRAND_THEME_STORAGE_KEY);
    expect(getThemeStorageKey('debug')).toBe(BRAND_THEME_STORAGE_KEY);
    expect(getThemeStorageKey('admin')).toBe(BRAND_THEME_STORAGE_KEY);
  });

  it('resolves red default across cross-portal navigation without writing to storage', () => {
    const storage = createMemoryStorage();
    const navigationPath: Array<{ hash: string; expectedView: AppView; expectedTheme: ThemeMode }> =
      [
        { hash: '#/', expectedView: 'home', expectedTheme: 'red' },
        { hash: '#/student', expectedView: 'student', expectedTheme: 'red' },
        { hash: '#/admin', expectedView: 'admin', expectedTheme: 'red' },
        { hash: '#/debug', expectedView: 'debug', expectedTheme: 'red' },
        { hash: '#/admin?tab=qas', expectedView: 'admin', expectedTheme: 'red' },
        { hash: '#/student?cohort=2026', expectedView: 'student', expectedTheme: 'red' },
      ];

    for (const step of navigationPath) {
      const view = parseHashToView(step.hash);
      expect(view).toBe(step.expectedView);
      expect(getInitialThemeForView(view, storage)).toBe(step.expectedTheme);
    }
    expect(storage.dump()).toEqual({});
  });

  it('toggles red <-> blue consistently across all views and clears back to red', () => {
    const storage = createMemoryStorage();

    // 1. Toggle from default red -> blue on student: applies uniformly across all 4 portals
    const afterFirstToggle = toggleThemeForView(
      'student',
      getInitialThemeForView('student', storage),
      storage,
    );
    expect(afterFirstToggle).toBe('blue');
    expect(storage.getItem(BRAND_THEME_STORAGE_KEY)).toBe('blue');
    expect(getInitialThemeForView('home', storage)).toBe('blue');
    expect(getInitialThemeForView('student', storage)).toBe('blue');
    expect(getInitialThemeForView('debug', storage)).toBe('blue');
    expect(getInitialThemeForView('admin', storage)).toBe('blue');

    // 2. Toggle back from blue -> red on admin
    const afterSecondToggle = toggleThemeForView(
      'admin',
      getInitialThemeForView('admin', storage),
      storage,
    );
    expect(afterSecondToggle).toBe('red');
    expect(storage.getItem(BRAND_THEME_STORAGE_KEY)).toBe('red');
    expect(getInitialThemeForView('home', storage)).toBe('red');
    expect(getInitialThemeForView('admin', storage)).toBe('red');

    // 3. Clearing preference restores clean red default
    persistThemeForView('debug', 'blue', storage);
    expect(getStoredThemeForView('home', storage)).toBe('blue');
    clearStoredThemeForView('home', storage);
    expect(getStoredThemeForView('home', storage)).toBeNull();
    expect(getInitialThemeForView('student', storage)).toBe('red');
    expect(getInitialThemeForView('admin', storage)).toBe('red');
  });

  it('gracefully ignores corrupted stored values and restricted storage errors', () => {
    const badStorage = createMemoryStorage({
      [BRAND_THEME_STORAGE_KEY]: 'sepia',
    });
    expect(getInitialThemeForView('student', badStorage)).toBe('red');
    expect(getInitialThemeForView('admin', badStorage)).toBe('red');

    const throwingStorage: StorageLike = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => persistThemeForView('admin', 'blue', throwingStorage)).not.toThrow();
    expect(getInitialThemeForView('admin', throwingStorage)).toBe('red');
    expect(getInitialThemeForView('student', throwingStorage)).toBe('red');
  });

  it('applies dataset.theme and theme-color cleanly while ALWAYS keeping color-scheme light', () => {
    expect(THEME_COLOR_RED).toBe('#FAF7F6');
    expect(THEME_COLOR_BLUE).toBe('#F4F6FA');

    const storage = createMemoryStorage();
    const attrs: Record<string, string> = {};
    const themeColorMeta = {
      setAttribute(name: string, value: string) {
        attrs[`theme-color:${name}`] = value;
      },
    };
    const colorSchemeMeta = {
      setAttribute(name: string, value: string) {
        attrs[`color-scheme:${name}`] = value;
      },
    };
    const dataset: Record<string, string> = {};

    (globalThis as Record<string, unknown>).document = {
      documentElement: { dataset },
      querySelector(selector: string) {
        if (selector === 'meta[name="theme-color"]') return themeColorMeta;
        if (selector === 'meta[name="color-scheme"]') return colorSchemeMeta;
        return null;
      },
    };

    applyTheme('blue', true, 'admin', storage);
    expect(dataset.theme).toBe('blue');
    expect(attrs['theme-color:content']).toBe(THEME_COLOR_BLUE);
    expect(attrs['color-scheme:content']).toBe('light');
    expect(storage.getItem(BRAND_THEME_STORAGE_KEY)).toBe('blue');

    applyTheme('red', false, 'student', storage);
    expect(dataset.theme).toBe('red');
    expect(attrs['theme-color:content']).toBe(THEME_COLOR_RED);
    expect(attrs['color-scheme:content']).toBe('light');
    expect(storage.getItem(BRAND_THEME_STORAGE_KEY)).toBe('blue');
  });
});

describe('FOUC Prevention, OS Listener Removal & Zero Dark-Mode Guardrails', () => {
  it('src/main.tsx resolves initial hash view theme synchronously before ReactDOM.createRoot', () => {
    const mainSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/main.tsx'), 'utf8');
    const parseIdx = mainSrc.indexOf('parseHashToView');
    const initialIdx = mainSrc.indexOf('getInitialThemeForView');
    const applyIdx = mainSrc.indexOf('applyTheme(');
    const rootIdx = mainSrc.indexOf('createRoot');

    expect(parseIdx).toBeGreaterThan(-1);
    expect(initialIdx).toBeGreaterThan(-1);
    expect(applyIdx).toBeGreaterThan(-1);
    expect(rootIdx).toBeGreaterThan(applyIdx);
  });

  it('src/App.tsx does not attach an OS prefers-color-scheme listener', () => {
    const appSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/App.tsx'), 'utf8');
    expect(appSrc).not.toContain('prefers-color-scheme');
    expect(appSrc).not.toContain('matchMedia');
  });

  it('src/index.css removes dark mode completely (zero [data-theme="dark"] or color-scheme: dark)', () => {
    const css = fs.readFileSync(path.join(REPO_ROOT, 'src/index.css'), 'utf8');
    expect(css).not.toContain('[data-theme="dark"]');
    expect(css).not.toMatch(/color-scheme\s*:\s*dark\b/i);
  });

  it('all 4 portal views remove Sun/Moon icons and dark/night copy in favor of brand color-theme switchers', () => {
    const portalFiles = [
      'src/components/PortalHomeView.tsx',
      'src/components/student/StudentPortalView.tsx',
      'src/components/debug/DebugWorkbenchView.tsx',
      'src/components/AdminWorkbench.tsx',
    ];
    const forbiddenDarkCopy = ['夜间', '深色', '浅色', '暗色', '护眼'];

    for (const relPath of portalFiles) {
      const src = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
      expect(src, `${relPath} must not import Sun icon`).not.toMatch(/\bSun\b/);
      expect(src, `${relPath} must not import Moon icon`).not.toMatch(/\bMoon\b/);
      for (const word of forbiddenDarkCopy) {
        expect(src, `${relPath} must not contain dark-mode copy "${word}"`).not.toContain(word);
      }
      expect(src, `${relPath} must expose SUEP Blue switch label`).toContain('切换上电蓝配色');
      expect(src, `${relPath} must expose SUEP Red switch label`).toContain('切换上电红配色');
    }
  });
});
