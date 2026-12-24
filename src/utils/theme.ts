export type ThemeMode = 'light' | 'dark';
export type AppView = 'home' | 'student' | 'debug' | 'admin';
export type ThemeSurface = 'portal' | 'admin';

export const PORTAL_THEME_STORAGE_KEY = 'suet-theme-mode:portal';
export const ADMIN_THEME_STORAGE_KEY = 'suet-theme-mode:admin';

export const THEME_COLOR_LIGHT = '#F4F6FA';
export const THEME_COLOR_DARK = '#080D16';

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

export function getThemeSurface(view: AppView): ThemeSurface {
  return view === 'admin' ? 'admin' : 'portal';
}

export function getThemeStorageKey(view: AppView): string {
  return getThemeSurface(view) === 'admin'
    ? ADMIN_THEME_STORAGE_KEY
    : PORTAL_THEME_STORAGE_KEY;
}

/**
 * Explicit default theme per portal surface (never overridden by OS prefers-color-scheme):
 * - Student (`#/student`), Debug (`#/debug`), Home (`#/`) default to crisp light mode.
 * - Counselor Admin Workbench (`#/admin`) defaults to sleek dark mode.
 */
export function getDefaultThemeForView(view: AppView): ThemeMode {
  return view === 'admin' ? 'dark' : 'light';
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
  view: AppView,
  storage?: StorageLike | null,
): ThemeMode | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const saved = store.getItem(getThemeStorageKey(view));
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function getInitialThemeForView(
  view: AppView,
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
  view: AppView,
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
        theme === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT,
      );
    }
    const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (colorSchemeMeta) {
      colorSchemeMeta.setAttribute('content', theme);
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
  const next: ThemeMode = currentTheme === 'dark' ? 'light' : 'dark';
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
