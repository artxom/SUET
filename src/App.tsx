import React, { useCallback, useEffect, useState } from 'react';
import type {
  CampusProcessGuide,
  CollegeConfig,
  FormSchema,
  SystemStatus,
} from '@shared/types';
import { fetchBootstrap } from './api/client';
import { AdminWorkbench } from './components/AdminWorkbench';
import { DebugWorkbenchView } from './components/debug/DebugWorkbenchView';
import { PortalHomeView } from './components/PortalHomeView';
import { StudentPortalView } from './components/student/StudentPortalView';
import {
  applyTheme,
  getInitialThemeForView,
  getStoredThemeForView,
  parseHashToView,
  viewToHash,
  type AppView,
  type ThemeMode,
} from './utils/theme';

export type { AppView };

export const App: React.FC = () => {
  const [view, setView] = useState<AppView>(() => parseHashToView(window.location.hash));
  const [theme, setTheme] = useState<ThemeMode>(() =>
    getInitialThemeForView(parseHashToView(window.location.hash)),
  );
  const [college, setCollege] = useState<CollegeConfig | null>(null);
  const [forms, setForms] = useState<FormSchema[]>([]);
  const [guides, setGuides] = useState<CampusProcessGuide[]>([]);
  const [cohortSuggestedPrompts, setCohortSuggestedPrompts] = useState<Record<string, string[]>>(
    {},
  );
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleHashChange = () => {
      const nextView = parseHashToView(window.location.hash);
      const storedTheme = getStoredThemeForView(nextView);
      if (storedTheme) {
        applyTheme(storedTheme, false);
        setTheme(storedTheme);
      }
      setView(nextView);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigateTo = useCallback((nextView: AppView) => {
    const storedTheme = getStoredThemeForView(nextView);
    if (storedTheme) {
      applyTheme(storedTheme, false);
      setTheme(storedTheme);
    }
    setView(nextView);
    const targetHash = viewToHash(nextView);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  useEffect(() => {
    applyTheme(theme, false);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    const next: ThemeMode = theme === 'blue' ? 'red' : 'blue';
    applyTheme(next, true, view);
    setTheme(next);
  }, [theme, view]);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await fetchBootstrap();
      setCollege(data.college);
      setForms(data.forms);
      setGuides(data.guides ?? []);
      setCohortSuggestedPrompts(data.cohortSuggestedPrompts ?? {});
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
      document.title = `演示与调试台 · ${college.assistantName}`;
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

  if (view === 'admin') {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <AdminWorkbench
          college={college}
          status={status}
          demoMode={false}
          onDataUpdated={loadBootstrap}
          onCollegeUpdated={(next) => setCollege(next)}
          onNavigate={navigateTo}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      </div>
    );
  }

  if (view === 'student') {
    return (
      <StudentPortalView
        key="student"
        college={college}
        forms={forms}
        guides={guides}
        status={status}
        cohortSuggestedPrompts={cohortSuggestedPrompts}
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigate={navigateTo}
        onRefreshStatus={loadBootstrap}
      />
    );
  }

  return (
    <DebugWorkbenchView
      key="debug"
      college={college}
      forms={forms}
      guides={guides}
      status={status}
      theme={theme}
      onToggleTheme={toggleTheme}
      onNavigate={navigateTo}
      onRefreshStatus={loadBootstrap}
    />
  );
};

export default App;
