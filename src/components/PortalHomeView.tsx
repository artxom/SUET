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

interface PortalCardSpec {
  id: 'student' | 'debug' | 'admin';
  name: string;
  tag: string;
  subtitle: string;
  description: string;
  bullets: string[];
  cta: string;
  featured?: boolean;
  icon: React.ComponentType<{ className?: string }>;
}

const PORTAL_CARDS: PortalCardSpec[] = [
  {
    id: 'student',
    name: '学生端',
    tag: '正式服务版',
    subtitle: '在校学生 · 优先手机 / 微信 H5',
    description: '纯净对话界面，按年级直答高频校园事务与步骤。',
    bullets: [
      '视频、地图与关键信息置顶',
      '结构化步骤与政策原文核验',
      '加密隐私表单与标准回执',
    ],
    cta: '进入学生端',
    featured: true,
    icon: Smartphone,
  },
  {
    id: 'debug',
    name: '演示与调试台',
    tag: '演示与验真',
    subtitle: '辅导员与开发者 · 桌面宽屏',
    description: '内置场景剧本与理解链路面板，用于演示与联调验证。',
    bullets: [
      '单事项聚焦与边界场景剧本',
      '事项剥离、旧规过滤与亮点裁剪',
      '思考轨迹、置信度与用量遥测',
    ],
    cta: '进入调试台',
    icon: SlidersHorizontal,
  },
  {
    id: 'admin',
    name: '辅导员管理后台',
    tag: 'PC 工作台',
    subtitle: '学院辅导员 · 优先桌面端',
    description: '制度维护、导览发布、模型配置与安全审计工作台。',
    bullets: [
      '制度清洗归档与年级隔离',
      '视频地图导览与 CDN 发布',
      '模型计费、核准 QA 与隐私台账',
    ],
    cta: '进入管理后台',
    icon: Monitor,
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
            <div className="truncate text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
              {college.universityName} · {college.assistantName}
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

      {/* Single-screen calm landing canvas */}
      <main className="subtle-scroll flex flex-1 flex-col overflow-y-auto">
        <div className="pb-safe mx-auto flex w-full max-w-5xl flex-1 flex-col justify-between px-4 py-8 sm:px-6 sm:py-12">
          <div>
            <section className="max-w-xl">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {college.universityName} · {college.collegeName}
              </p>
              <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[30px]">
                选择访问入口
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                学生端为面向学生的正式服务界面，演示与调试台及管理后台供学院校对与运营维护。
              </p>
            </section>

            {/* 3 Clear Role Cards (zero redundant comparison table) */}
            <section
              aria-label="系统入口"
              className="mt-7 grid grid-cols-1 gap-4 sm:mt-9 lg:grid-cols-3 lg:gap-5"
            >
              {PORTAL_CARDS.map((card) => {
                const Icon = card.icon;
                return (
                  <article
                    key={card.id}
                    className={`flex flex-col rounded-2xl bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)] transition sm:p-6 ${
                      card.featured
                        ? 'border-[1.5px] border-[var(--accent)] hover:shadow-[var(--shadow-elevated)]'
                        : 'border border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                          card.featured
                            ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          card.featured
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {card.tag}
                      </span>
                    </div>

                    <div className="mt-4">
                      <h2 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
                        {card.name}
                      </h2>
                      <p
                        className={`mt-1 text-xs font-medium ${
                          card.featured ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {card.subtitle}
                      </p>
                    </div>

                    <p className="mt-3 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                      {card.description}
                    </p>

                    <ul className="mt-4 flex-1 space-y-2 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-secondary)]">
                      {card.bullets.map((item) => (
                        <li key={item} className="flex items-center gap-2">
                          <Check
                            className={`h-3.5 w-3.5 shrink-0 ${
                              card.featured ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                            }`}
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="mt-5">
                      <button
                        type="button"
                        onClick={() => onSelectView(card.id)}
                        className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm transition ${
                          card.featured
                            ? 'bg-[var(--accent)] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]'
                            : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <span>{card.cta}</span>
                        <ArrowRight
                          className={`h-4 w-4 ${card.featured ? '' : 'text-[var(--text-muted)]'}`}
                        />
                      </button>
                    </div>
                  </article>
                );
              })}
            </section>
          </div>

          {/* Quiet 1-line footer */}
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-muted)]">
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
