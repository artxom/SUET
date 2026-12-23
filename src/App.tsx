import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  Monitor,
  Moon,
  SlidersHorizontal,
  Smartphone,
  Sun,
} from 'lucide-react';
import type {
  CampusProcessGuide,
  CollegeConfig,
  FormSchema,
  SystemStatus,
} from '@shared/types';
import { fetchBootstrap } from './api/client';
import { PortalHomeView } from './components/PortalHomeView';
import { StudentChatView } from './components/StudentChatView';
import { AdminWorkbench } from './components/AdminWorkbench';
import {
  applyTheme,
  getInitialTheme,
  hasStoredThemePreference,
  type ThemeMode,
} from './utils/theme';

export type AppView = 'home' | 'student' | 'debug' | 'admin';

function parseHashToView(hash: string): AppView {
  const pathPart = hash.replace(/^#/, '').split('?')[0] ?? '';
  const normalized = pathPart.replace(/\/+$/, '').toLowerCase();
  if (normalized === '/student' || normalized === 'student') return 'student';
  if (normalized === '/debug' || normalized === 'debug') return 'debug';
  if (normalized === '/admin' || normalized === 'admin') return 'admin';
  return 'home';
}

function viewToHash(view: AppView): string {
  if (view === 'student') return '#/student';
  if (view === 'debug') return '#/debug';
  if (view === 'admin') return '#/admin';
  return '#/';
}

export const App: React.FC = () => {
  const [view, setView] = useState<AppView>(() => parseHashToView(window.location.hash));
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());
  const [demoMode, setDemoMode] = useState(false);
  const [college, setCollege] = useState<CollegeConfig | null>(null);
  const [forms, setForms] = useState<FormSchema[]>([]);
  const [guides, setGuides] = useState<CampusProcessGuide[]>([]);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleHashChange = () => {
      setView(parseHashToView(window.location.hash));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigateTo = useCallback((nextView: AppView) => {
    setView(nextView);
    const targetHash = viewToHash(nextView);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  useEffect(() => {
    applyTheme(theme, false);
  }, [theme]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      if (!hasStoredThemePreference()) {
        const next: ThemeMode = e.matches ? 'dark' : 'light';
        setTheme(next);
        applyTheme(next, false);
      }
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      applyTheme(next, true);
      return next;
    });
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await fetchBootstrap();
      setCollege(data.college);
      setForms(data.forms);
      setGuides(data.guides ?? []);
      setStatus(data.status);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法连接后端服务');
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!college) return;
    if (view === 'debug') {
      document.title = `调试端 · ${college.assistantName}`;
    } else if (view === 'admin') {
      document.title = `辅导员管理后台 · ${college.assistantName}`;
    } else {
      document.title = `${college.universityName} · ${college.assistantName}`;
    }
  }, [college, view]);

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[var(--bg-canvas)] p-6 text-center">
        <div className="max-w-sm rounded-2xl border border-[var(--status-danger-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-card)]">
          <div className="text-sm font-semibold text-[var(--status-danger-text)]">服务连接异常</div>
          <p className="mt-2 text-xs text-[var(--text-secondary)]">{error}</p>
          <button
            type="button"
            onClick={loadBootstrap}
            className="mt-4 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
          >
            重新连接
          </button>
        </div>
      </div>
    );
  }

  if (!college || !status) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--text-muted)]">
        <div className="flex items-center gap-2.5">
          <span className="thinking-pulse-dot h-2 w-2 rounded-full bg-[var(--accent)]" />
          <span>正在连接校园服务…</span>
        </div>
      </div>
    );
  }

  // 1. Three-Portal Home Landing View (full-height, no redundant app bar)
  if (view === 'home') {
    return (
      <PortalHomeView
        college={college}
        status={status}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSelectView={navigateTo}
      />
    );
  }

  // 2. Desktop-first Counselor Admin Workbench (owns its own macOS sidebar & toolbar)
  if (view === 'admin') {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <AdminWorkbench
          college={college}
          status={status}
          demoMode={demoMode}
          onDataUpdated={loadBootstrap}
          onCollegeUpdated={(next) => setCollege(next)}
          onNavigate={navigateTo}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      </div>
    );
  }

  // 3. Production Student View (mobile-first, strictly clean navigation bar)
  if (view === 'student') {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <header className="no-print pt-safe z-30 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-glass)] backdrop-blur-xl">
          <div className="mx-auto grid h-12 max-w-3xl grid-cols-[minmax(4.5rem,1fr)_minmax(0,auto)_minmax(4.5rem,1fr)] items-center gap-2 px-3 sm:h-13 sm:px-5">
            <div className="flex items-center justify-start">
              <button
                type="button"
                onClick={() => navigateTo('home')}
                aria-label="返回入口首页"
                className="inline-flex h-10 items-center gap-0.5 rounded-lg px-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:h-9"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>首页</span>
              </button>
            </div>

            <h1 className="truncate text-center text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              <span className="sm:hidden">{college.assistantName}</span>
              <span className="hidden sm:inline">
                {college.universityName} · {college.assistantName}
              </span>
            </h1>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
                title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:h-9 sm:w-9"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </header>

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <StudentChatView
            key="student"
            college={college}
            forms={forms}
            guides={guides}
            status={status}
            mode="student"
            demoMode={false}
            onExitDemoMode={() => setDemoMode(false)}
            onRefreshStatus={loadBootstrap}
          />
        </main>
      </div>
    );
  }

  // 4. Counselor / Developer Debug View (full telemetry & demo controls)
  const isLiveLlm = status.llmMode === 'live_llm';
  const modelTooltip = isLiveLlm
    ? `在线模型：${status.llmProvider} · ${status.llmModel}${status.enableReasoning ? '（深度思考已开启）' : ''}`
    : `当前运行模式：${status.llmProvider}（离线条款引擎）`;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="no-print pt-safe z-30 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-glass)] backdrop-blur-xl">
        <div className="flex h-13 items-center justify-between gap-2 px-3 sm:px-5">
          {/* Left: Home back + Debug view title + status pill */}
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              aria-label="返回入口首页"
              className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-lg px-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">首页</span>
            </button>

            <span className="h-4 w-px shrink-0 bg-[var(--border-subtle)]" aria-hidden="true" />

            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)] sm:text-sm">
                <span className="sm:hidden">{college.assistantName}</span>
                <span className="hidden sm:inline">
                  {college.universityName} · {college.assistantName}
                </span>
              </h1>

              <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                调试端
              </span>

              <span
                title={modelTooltip}
                className={`hidden shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium lg:inline-flex ${
                  isLiveLlm
                    ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isLiveLlm ? 'bg-[var(--status-success-text)]' : 'bg-[var(--accent)]'
                  }`}
                />
                <span className="max-w-[140px] truncate">
                  {isLiveLlm ? status.llmModel : '本地条款引擎'}
                </span>
              </span>
            </div>
          </div>

          {/* Right: Demo toggle + Quick jump (Student / Admin) + Theme */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              aria-pressed={demoMode}
              onClick={() => setDemoMode((v) => !v)}
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
                demoMode
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="sm:hidden">演示</span>
              <span className="hidden sm:inline">演示模式</span>
            </button>

            <div className="hidden items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5 md:flex">
              <button
                type="button"
                onClick={() => navigateTo('student')}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>学生端</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('admin')}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              >
                <Monitor className="h-3.5 w-3.5" />
                <span>管理后台</span>
              </button>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <StudentChatView
          key="debug"
          college={college}
          forms={forms}
          guides={guides}
          status={status}
          mode="debug"
          demoMode={demoMode}
          onExitDemoMode={() => setDemoMode(false)}
          onRefreshStatus={loadBootstrap}
        />
      </main>
    </div>
  );
};

export default App;
