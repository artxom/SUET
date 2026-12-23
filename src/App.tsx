import React, { useCallback, useEffect, useState } from 'react';
import {
  GraduationCap,
  MessageSquareText,
  Moon,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import type {
  CampusProcessGuide,
  CollegeConfig,
  FormSchema,
  SystemStatus,
} from '@shared/types';
import { fetchBootstrap } from './api/client';
import { StudentChatView } from './components/StudentChatView';
import { AdminWorkbench } from './components/AdminWorkbench';
import {
  applyTheme,
  getInitialTheme,
  hasStoredThemePreference,
  type ThemeMode,
} from './utils/theme';

export const App: React.FC = () => {
  const [view, setView] = useState<'student' | 'admin'>('student');
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());
  const [demoMode, setDemoMode] = useState(false);
  const [college, setCollege] = useState<CollegeConfig | null>(null);
  const [forms, setForms] = useState<FormSchema[]>([]);
  const [guides, setGuides] = useState<CampusProcessGuide[]>([]);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const toggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next, true);
  };

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await fetchBootstrap();
      setCollege(data.college);
      setForms(data.forms);
      setGuides(data.guides ?? []);
      setStatus(data.status);
      document.title = `${data.college.universityName} · ${data.college.assistantName}`;
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法连接后端服务');
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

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
          <span className="thinking-pulse-dot h-2 w-2 rounded-full bg-[var(--ai-accent-start)]" />
          <span>正在连接校园服务...</span>
        </div>
      </div>
    );
  }

  const isLiveLlm = status.llmMode === 'live_llm';
  const modelTooltip = isLiveLlm
    ? `在线模型：${status.llmProvider} · ${status.llmModel}${status.enableReasoning ? '（深度思考已开启）' : ''}`
    : `当前运行模式：${status.llmProvider}（离线条款引擎）`;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Calm, frosted glass top bar (PC + 375px WeChat H5) */}
      <header className="no-print pt-safe z-30 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-glass)] backdrop-blur-xl">
        <div className="flex h-13 items-center justify-between gap-2 px-3 sm:px-5 md:grid md:grid-cols-[1fr_auto_1fr]">
          {/* Left: SUET Brand & restrained live model indicator */}
          <div className="flex min-w-0 items-center gap-2">
            <div className="ai-brand-mark relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--accent-text)]">
              <GraduationCap className="h-4 w-4" />
              <span
                title={modelTooltip}
                aria-hidden="true"
                className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-surface)] ${
                  isLiveLlm ? 'bg-emerald-500' : 'bg-sky-400'
                }`}
              />
            </div>

            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)] sm:text-sm">
                <span className="sm:hidden">{college.universityName}</span>
                <span className="hidden sm:inline">
                  {college.universityName} · {college.assistantName}
                </span>
              </h1>

              {/* Quiet model status capsule (desktop) */}
              <span
                title={modelTooltip}
                className={`hidden shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium xl:inline-flex ${
                  isLiveLlm
                    ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isLiveLlm
                      ? 'thinking-pulse-dot bg-[var(--status-success-text)]'
                      : 'bg-[var(--ai-accent-start)]'
                  }`}
                />
                <span className="max-w-[126px] truncate">
                  {isLiveLlm ? status.llmModel : '本地条款引擎'}
                </span>
                {isLiveLlm && status.enableReasoning && (
                  <Sparkles className="h-2.5 w-2.5 shrink-0 opacity-85" />
                )}
              </span>
            </div>
          </div>

          {/* Center: Single Segmented Control */}
          <nav
            aria-label="主视图切换"
            className="flex shrink-0 rounded-xl bg-[var(--bg-subtle)] p-0.5"
          >
            <button
              type="button"
              onClick={() => setView('student')}
              className={`inline-flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-xs font-semibold transition sm:px-3.5 ${
                view === 'student'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <MessageSquareText className="hidden h-3.5 w-3.5 sm:inline" />
              <span>学生端</span>
            </button>
            <button
              type="button"
              onClick={() => setView('admin')}
              className={`inline-flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-xs font-semibold transition sm:px-3.5 ${
                view === 'admin'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Settings2 className="hidden h-3.5 w-3.5 sm:inline" />
              <span>辅导员后台</span>
            </button>
          </nav>

          {/* Right: Quiet Demo Mode & Theme controls */}
          <div className="flex shrink-0 items-center justify-end gap-1.5">
            <button
              type="button"
              aria-pressed={demoMode}
              onClick={() => setDemoMode((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                demoMode
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="sm:hidden">演示</span>
              <span className="hidden sm:inline">演示模式</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {view === 'student' ? (
          <StudentChatView
            college={college}
            forms={forms}
            guides={guides}
            status={status}
            demoMode={demoMode}
            onExitDemoMode={() => setDemoMode(false)}
            onRefreshStatus={loadBootstrap}
          />
        ) : (
          <AdminWorkbench
            college={college}
            status={status}
            demoMode={demoMode}
            onDataUpdated={loadBootstrap}
            onCollegeUpdated={(next) => setCollege(next)}
          />
        )}
      </main>
    </div>
  );
};

export default App;
