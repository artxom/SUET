export type ThemeMode = 'red' | 'blue';
export type AppView = 'home' | 'student' | 'debug' | 'admin';

export const BRAND_THEME_STORAGE_KEY = 'suet-brand-theme';

export const THEME_COLOR_RED = '#FAF7F6';
export const THEME_COLOR_BLUE = '#F4F6FA';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function parseHashToView(hash: string): AppView {
  const cleaned = (hash || '').trim().replace(/^#/, '');
  const pathPart = cleaned.split(/[?#]/)[0] ?? '';
  const normalized = pathPart.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (normalized === 'student') return 'student';
  if (normalized === 'debug') return 'debug';
  if (normalized === 'admin') return 'admin';
  return 'home';
}

export function viewToHash(view: AppView): string {
  if (view === 'student') return '#/student';
  if (view === 'debug') return '#/debug';
  if (view === 'admin') return '#/admin';
  return '#/';
}

export function getThemeStorageKey(_view?: AppView): string {
  return BRAND_THEME_STORAGE_KEY;
}

/**
 * Explicit default brand color theme across all 4 portals (never overridden by OS prefers-color-scheme):
 * - Home (`#/`), Student (`#/student`), Debug (`#/debug`), and Admin (`#/admin`) all default to official SUEP Red (`red`).
 * - Clicking the theme switcher toggles to SUEP Blue (`blue`). Both themes use light surfaces (`color-scheme: light`).
 */
export function getDefaultThemeForView(_view?: AppView): ThemeMode {
  return 'red';
}

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage environments (e.g. private browsing)
  }
  return null;
}

export function getStoredThemeForView(
  view?: AppView,
  storage?: StorageLike | null,
): ThemeMode | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const saved = store.getItem(getThemeStorageKey(view));
    if (saved === 'red' || saved === 'blue') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function getInitialThemeForView(
  view?: AppView,
  storage?: StorageLike | null,
): ThemeMode {
  return getStoredThemeForView(view, storage) ?? getDefaultThemeForView(view);
}

export function persistThemeForView(
  view: AppView,
  theme: ThemeMode,
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(getThemeStorageKey(view), theme);
  } catch {
    // Ignore storage write errors
  }
}

export function clearStoredThemeForView(
  view?: AppView,
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store?.removeItem) return;
  try {
    store.removeItem(getThemeStorageKey(view));
  } catch {
    // Ignore storage write errors
  }
}

export function applyTheme(
  theme: ThemeMode,
  persist = false,
  view?: AppView,
  storage?: StorageLike | null,
): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute(
        'content',
        theme === 'blue' ? THEME_COLOR_BLUE : THEME_COLOR_RED,
      );
    }
    const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (colorSchemeMeta) {
      colorSchemeMeta.setAttribute('content', 'light');
    }
  }
  if (persist) {
    const targetView =
      view ?? parseHashToView(typeof window !== 'undefined' ? window.location.hash : '');
    persistThemeForView(targetView, theme, storage);
  }
}

export function toggleThemeForView(
  view: AppView,
  currentTheme: ThemeMode,
  storage?: StorageLike | null,
): ThemeMode {
  const next: ThemeMode = currentTheme === 'blue' ? 'red' : 'blue';
  applyTheme(next, true, view, storage);
  return next;
}

export function getInitialTheme(
  view?: AppView,
  storage?: StorageLike | null,
): ThemeMode {
  const targetView =
    view ?? parseHashToView(typeof window !== 'undefined' ? window.location.hash : '');
  return getInitialThemeForView(targetView, storage);
}

export function hasStoredThemePreference(
  view?: AppView,
  storage?: StorageLike | null,
): boolean {
  const targetView =
    view ?? parseHashToView(typeof window !== 'undefined' ? window.location.hash : '');
  return getStoredThemeForView(targetView, storage) !== null;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatFullDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
