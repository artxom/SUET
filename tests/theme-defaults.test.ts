import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ADMIN_THEME_STORAGE_KEY,
  PORTAL_THEME_STORAGE_KEY,
  THEME_COLOR_DARK,
  THEME_COLOR_LIGHT,
  applyTheme,
  clearStoredThemeForView,
  getDefaultThemeForView,
  getInitialThemeForView,
  getStoredThemeForView,
  getThemeStorageKey,
  getThemeSurface,
  parseHashToView,
  persistThemeForView,
  toggleThemeForView,
  viewToHash,
  type AppView,
  type StorageLike,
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

describe('Per-Portal Default Color Themes (OS-Independent)', () => {
  it('defaults home, student, and debug to light and admin to dark', () => {
    expect(getDefaultThemeForView('home')).toBe('light');
    expect(getDefaultThemeForView('student')).toBe('light');
    expect(getDefaultThemeForView('debug')).toBe('light');
    expect(getDefaultThemeForView('admin')).toBe('dark');

    const storage = createMemoryStorage();
    expect(getInitialThemeForView('home', storage)).toBe('light');
    expect(getInitialThemeForView('student', storage)).toBe('light');
    expect(getInitialThemeForView('debug', storage)).toBe('light');
    expect(getInitialThemeForView('admin', storage)).toBe('dark');
  });

  it('never lets OS prefers-color-scheme: dark override portal light defaults', () => {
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

    expect(getInitialThemeForView('home')).toBe('light');
    expect(getInitialThemeForView('student')).toBe('light');
    expect(getInitialThemeForView('debug')).toBe('light');
    expect(getInitialThemeForView('admin')).toBe('dark');
  });

  it('never lets OS prefers-color-scheme: light override admin dark default', () => {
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

    expect(getInitialThemeForView('admin')).toBe('dark');
    expect(getInitialThemeForView('student')).toBe('light');
    expect(getInitialThemeForView('debug')).toBe('light');
    expect(getInitialThemeForView('home')).toBe('light');
  });

  it('ignores legacy global suet-theme-mode key so old overrides cannot pollute new portal defaults', () => {
    const storage = createMemoryStorage({ 'suet-theme-mode': 'dark' });
    expect(getInitialThemeForView('student', storage)).toBe('light');
    expect(getInitialThemeForView('debug', storage)).toBe('light');
    expect(getInitialThemeForView('home', storage)).toBe('light');
    expect(getInitialThemeForView('admin', storage)).toBe('dark');

    const lightLegacy = createMemoryStorage({ 'suet-theme-mode': 'light' });
    expect(getInitialThemeForView('admin', lightLegacy)).toBe('dark');
  });
});

describe('Independent Per-Surface Theme Persistence & Navigation Switching', () => {
  it('maps views to isolated storage keys (portal vs admin)', () => {
    expect(getThemeSurface('home')).toBe('portal');
    expect(getThemeSurface('student')).toBe('portal');
    expect(getThemeSurface('debug')).toBe('portal');
    expect(getThemeSurface('admin')).toBe('admin');

    expect(getThemeStorageKey('home')).toBe(PORTAL_THEME_STORAGE_KEY);
    expect(getThemeStorageKey('student')).toBe(PORTAL_THEME_STORAGE_KEY);
    expect(getThemeStorageKey('debug')).toBe(PORTAL_THEME_STORAGE_KEY);
    expect(getThemeStorageKey('admin')).toBe(ADMIN_THEME_STORAGE_KEY);
    expect(PORTAL_THEME_STORAGE_KEY).not.toBe(ADMIN_THEME_STORAGE_KEY);
  });

  it('resolves correct defaults when navigating across portals without cross-polluting', () => {
    const storage = createMemoryStorage();
    const navigationPath: Array<{ hash: string; expectedView: AppView; expectedTheme: 'light' | 'dark' }> = [
      { hash: '#/', expectedView: 'home', expectedTheme: 'light' },
      { hash: '#/student', expectedView: 'student', expectedTheme: 'light' },
      { hash: '#/admin', expectedView: 'admin', expectedTheme: 'dark' },
      { hash: '#/debug', expectedView: 'debug', expectedTheme: 'light' },
      { hash: '#/admin?tab=qas', expectedView: 'admin', expectedTheme: 'dark' },
      { hash: '#/student?cohort=2026', expectedView: 'student', expectedTheme: 'light' },
    ];

    for (const step of navigationPath) {
      const view = parseHashToView(step.hash);
      expect(view).toBe(step.expectedView);
      expect(getInitialThemeForView(view, storage)).toBe(step.expectedTheme);
    }
    expect(storage.dump()).toEqual({});
  });

  it('persists manual toggles independently for admin vs portal group', () => {
    const storage = createMemoryStorage();

    // 1. Toggle Admin from default dark -> light: must NOT affect student/debug/home
    const adminAfterToggle = toggleThemeForView('admin', getInitialThemeForView('admin', storage), storage);
    expect(adminAfterToggle).toBe('light');
    expect(storage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('light');
    expect(storage.getItem(PORTAL_THEME_STORAGE_KEY)).toBeNull();
    expect(getInitialThemeForView('admin', storage)).toBe('light');
    expect(getInitialThemeForView('student', storage)).toBe('light');
    expect(getInitialThemeForView('debug', storage)).toBe('light');
    expect(getInitialThemeForView('home', storage)).toBe('light');

    // 2. Toggle Student from light -> dark: updates portal group only, keeps Admin at light
    const studentAfterToggle = toggleThemeForView(
      'student',
      getInitialThemeForView('student', storage),
      storage,
    );
    expect(studentAfterToggle).toBe('dark');
    expect(storage.getItem(PORTAL_THEME_STORAGE_KEY)).toBe('dark');
    expect(storage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('light');

    expect(getInitialThemeForView('student', storage)).toBe('dark');
    expect(getInitialThemeForView('debug', storage)).toBe('dark');
    expect(getInitialThemeForView('home', storage)).toBe('dark');
    expect(getInitialThemeForView('admin', storage)).toBe('light');

    // 3. Clearing portal preference restores portal light default while keeping admin light override
    clearStoredThemeForView('debug', storage);
    expect(getStoredThemeForView('student', storage)).toBeNull();
    expect(getInitialThemeForView('student', storage)).toBe('light');
    expect(getInitialThemeForView('admin', storage)).toBe('light');

    // 4. Clearing admin preference restores admin dark default
    clearStoredThemeForView('admin', storage);
    expect(getInitialThemeForView('admin', storage)).toBe('dark');
  });

  it('gracefully ignores corrupted stored values and restricted storage errors', () => {
    const badStorage = createMemoryStorage({
      [PORTAL_THEME_STORAGE_KEY]: 'sepia',
      [ADMIN_THEME_STORAGE_KEY]: 'auto',
    });
    expect(getInitialThemeForView('student', badStorage)).toBe('light');
    expect(getInitialThemeForView('admin', badStorage)).toBe('dark');

    const throwingStorage: StorageLike = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => persistThemeForView('admin', 'light', throwingStorage)).not.toThrow();
    expect(getInitialThemeForView('admin', throwingStorage)).toBe('dark');
    expect(getInitialThemeForView('student', throwingStorage)).toBe('light');
  });

  it('applies dataset.theme and meta tags cleanly to document', () => {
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

    applyTheme('dark', true, 'admin', storage);
    expect(dataset.theme).toBe('dark');
    expect(attrs['theme-color:content']).toBe(THEME_COLOR_DARK);
    expect(attrs['color-scheme:content']).toBe('dark');
    expect(storage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('dark');
    expect(storage.getItem(PORTAL_THEME_STORAGE_KEY)).toBeNull();

    applyTheme('light', false, 'student', storage);
    expect(dataset.theme).toBe('light');
    expect(attrs['theme-color:content']).toBe(THEME_COLOR_LIGHT);
    expect(attrs['color-scheme:content']).toBe('light');
    expect(storage.getItem(PORTAL_THEME_STORAGE_KEY)).toBeNull();
  });
});

describe('FOUC Prevention & OS Listener Removal Guardrails', () => {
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
});
