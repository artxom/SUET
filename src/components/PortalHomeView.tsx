import React from 'react';
import {
  ArrowRight,
  Check,
  GraduationCap,
  Monitor,
  Moon,
  SlidersHorizontal,
  Smartphone,
  Sun,
} from 'lucide-react';
import type { CollegeConfig, SystemStatus } from '@shared/types';
import type { ThemeMode } from '../utils/theme';

export interface PortalHomeViewProps {
  college: CollegeConfig;
  status: SystemStatus;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSelectView: (view: 'student' | 'debug' | 'admin') => void;
}

interface PortalMetaRow {
  id: 'student' | 'debug' | 'admin';
  name: string;
  tag: string;
  featured?: boolean;
  audience: string;
  terminal: string;
  scope: string;
}

const PORTAL_COMPARISON_ROWS: PortalMetaRow[] = [
  {
    id: 'student',
    name: '学生端',
    tag: '最终上线正式版',
    featured: true,
    audience: '在校学生日常使用',
    terminal: '优先手机 / 微信 H5',
    scope: '答复与原文核验 · 地图与横屏视频 · 隐私表单（隐藏思考/模型/费用）',
  },
  {
    id: 'debug',
    name: '导员 / 开发者调试端',
    tag: '校对与联调',
    audience: '辅导员与开发者',
    terminal: '桌面 / 移动通用',
    scope: '思考轨迹 · 模型状态 · Token 与费用 · 置信度 · 旧规过滤 · 年级对比 · 演示场景',
  },
  {
    id: 'admin',
    name: '辅导员管理后台',
    tag: '电脑端工作台',
    audience: '学院辅导员',
    terminal: '优先 PC 桌面宽屏',
    scope: '制度清洗 · 视频地图导览 · 模型配置 · 用量计费 · 校准 QA · 安全审计 · 隐私台账',
  },
];

export const PortalHomeView: React.FC<PortalHomeViewProps> = ({
  college,
  status,
  theme,
  onToggleTheme,
  onSelectView,
}) => {
  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Minimal frosted Apple navigation bar */}
      <header className="pt-safe z-20 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-glass)] backdrop-blur-xl">
        <div className="mx-auto flex h-13 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-text)]">
              <GraduationCap className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                {college.universityName} · {college.assistantName}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
            title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{theme === 'dark' ? '浅色' : '深色'}</span>
          </button>
        </div>
      </header>

      {/* Main scrollable landing canvas */}
      <main className="subtle-scroll flex-1 overflow-y-auto">
        <div className="pb-safe mx-auto max-w-5xl px-4 py-7 sm:px-6 sm:py-11">
          {/* Calm header */}
          <section className="max-w-2xl">
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {college.universityName} · {college.collegeName}
            </p>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[30px]">
              选择访问入口
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
              按使用角色与终端区分三个入口；其中
              <span className="font-medium text-[var(--text-primary)]">学生端</span>
              即面向学生正式上线的服务界面。
            </p>
          </section>

          {/* 3 Portal Cards */}
          <section
            aria-label="系统入口"
            className="mt-6 grid grid-cols-1 gap-4 sm:mt-8 lg:grid-cols-3 lg:gap-5"
          >
            {/* Card 1: Student Portal (Highlighted Production Version) */}
            <article className="flex flex-col rounded-2xl border-[1.5px] border-[var(--accent)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)] transition hover:shadow-[var(--shadow-elevated)] sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-text)]">
                  <Smartphone className="h-5 w-5" />
                </div>
                <span className="inline-flex items-center rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)]">
                  最终上线正式版
                </span>
              </div>

              <div className="mt-4">
                <h2 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
                  学生端
                </h2>
                <p className="mt-1 text-xs font-medium text-[var(--accent)]">
                  面向学生 · 优先手机 / 微信 H5
                </p>
              </div>

              <p className="mt-3 flex-1 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                面向学生日常办事咨询，界面精简受限，隐藏内部思考与开销信息。
              </p>

              <ul className="mt-4 space-y-2 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-secondary)]">
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span>准确答复与政策原文核验</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span>校园地图与手机横屏视频导览</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span>隐私加密表单，不暴露模型与费用</span>
                </li>
              </ul>

              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => onSelectView('student')}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
                >
                  <span>进入学生端</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </article>

            {/* Card 2: Counselor / Developer Debug Portal */}
            <article className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)] transition hover:border-[var(--border-strong)] sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                  <SlidersHorizontal className="h-5 w-5" />
                </div>
                <span className="inline-flex items-center rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
                  校对与联调
                </span>
              </div>

              <div className="mt-4">
                <h2 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
                  导员 / 开发者调试端
                </h2>
                <p className="mt-1 text-xs font-medium text-[var(--text-muted)]">
                  面向辅导员与开发者 · 桌面 / 移动通用
                </p>
              </div>

              <p className="mt-3 flex-1 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                供辅导员校对知识库与开发者联调，完整展示链路与开销明细。
              </p>

              <ul className="mt-4 space-y-2 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-secondary)]">
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span>深度思考轨迹与当前模型状态</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span>单次 Token、预估费用与命中置信度</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span>被过滤旧规明细、年级对比与演示入口</span>
                </li>
              </ul>

              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => onSelectView('debug')}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)]"
                >
                  <span>进入调试端</span>
                  <ArrowRight className="h-4 w-4 text-[var(--text-muted)]" />
                </button>
              </div>
            </article>

            {/* Card 3: Counselor Desktop Admin Workbench */}
            <article className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)] transition hover:border-[var(--border-strong)] sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                  <Monitor className="h-5 w-5" />
                </div>
                <span className="inline-flex items-center rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
                  电脑端工作台
                </span>
              </div>

              <div className="mt-4">
                <h2 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
                  辅导员管理后台
                </h2>
                <p className="mt-1 text-xs font-medium text-[var(--text-muted)]">
                  面向学院辅导员 · 优先 PC 桌面端
                </p>
              </div>

              <p className="mt-3 flex-1 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                面向 PC 桌面端的学院运营工作台，采用左侧栏与宽屏分区布局。
              </p>

              <ul className="mt-4 space-y-2 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-secondary)]">
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span>制度版本清洗归档与视频地图导览</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span>大模型接入配置与月度用量计费</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span>校准 QA、安全审计与加密隐私台账</span>
                </li>
              </ul>

              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => onSelectView('admin')}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)]"
                >
                  <span>进入管理后台</span>
                  <ArrowRight className="h-4 w-4 text-[var(--text-muted)]" />
                </button>
              </div>
            </article>
          </section>

          {/* Compact Apple Inset Grouped Comparison Block */}
          <section aria-label="三个入口差异对照" className="mt-7 sm:mt-9">
            <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2 px-1">
              <h2 className="text-xs font-semibold tracking-wide text-[var(--text-muted)]">
                入口定位对照
              </h2>
              <span className="text-xs text-[var(--text-secondary)]">
                正式上线后，学生仅直接访问
                <span className="mx-1 font-semibold text-[var(--accent)]">学生端</span>
              </span>
            </div>

            <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]">
              {/* Desktop Inset Grouped Rows */}
              <div className="hidden md:block">
                <div className="grid grid-cols-[180px_170px_170px_1fr] gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-5 py-2.5 text-[11px] font-semibold text-[var(--text-muted)]">
                  <div>入口</div>
                  <div>适用人群</div>
                  <div>优先终端</div>
                  <div>界面范围</div>
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {PORTAL_COMPARISON_ROWS.map((row) => (
                    <div
                      key={row.id}
                      className={`grid grid-cols-[180px_170px_170px_1fr] items-start gap-4 px-5 py-3.5 text-[13px] ${
                        row.featured ? 'bg-[var(--accent-soft)]/45' : ''
                      }`}
                    >
                      <div className="flex flex-col items-start gap-1">
                        <span className="font-semibold text-[var(--text-primary)]">{row.name}</span>
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                            row.featured
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {row.tag}
                        </span>
                      </div>
                      <div className="text-[var(--text-secondary)]">{row.audience}</div>
                      <div className="text-[var(--text-secondary)]">{row.terminal}</div>
                      <div className="leading-relaxed text-[var(--text-secondary)]">
                        {row.scope}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Mobile Stacked Inset Grouped Rows */}
              <div className="divide-y divide-[var(--border-subtle)] md:hidden">
                {PORTAL_COMPARISON_ROWS.map((row) => (
                  <div
                    key={row.id}
                    className={`px-4 py-3.5 ${row.featured ? 'bg-[var(--accent-soft)]/45' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {row.name}
                      </span>
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          row.featured
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {row.tag}
                      </span>
                    </div>
                    <dl className="mt-2.5 space-y-1.5 text-xs">
                      <div className="flex gap-2">
                        <dt className="w-16 shrink-0 text-[var(--text-muted)]">适用人群</dt>
                        <dd className="text-[var(--text-secondary)]">{row.audience}</dd>
                      </div>
                      <div className="flex gap-2">
                        <dt className="w-16 shrink-0 text-[var(--text-muted)]">优先终端</dt>
                        <dd className="text-[var(--text-secondary)]">{row.terminal}</dd>
                      </div>
                      <div className="flex gap-2">
                        <dt className="w-16 shrink-0 text-[var(--text-muted)]">界面范围</dt>
                        <dd className="leading-relaxed text-[var(--text-secondary)]">
                          {row.scope}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Quiet footer */}
          <footer className="mt-7 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--text-muted)]">
            <span>
              {college.counselorContact.office} · {college.counselorContact.workingHours}
            </span>
            {status.appVersion && <span className="tnum">v{status.appVersion}</span>}
          </footer>
        </div>
      </main>
    </div>
  );
};
