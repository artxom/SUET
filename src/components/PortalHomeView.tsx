import React from 'react';
import {
  ArrowRight,
  Check,
  Monitor,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import type { CollegeConfig, SystemStatus } from '@shared/types';
import type { ThemeMode } from '../utils/theme';
import {
  isSuepUniversity,
  SuepCampusSkyline,
  SuepCrest,
  SuepMonogram,
} from './brand/SuepBrandGraphics';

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
  const isSuep = isSuepUniversity(college.universityName);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <main className="subtle-scroll flex flex-1 flex-col overflow-y-auto">
        {/* Full-bleed Plan B SUEP Brand Executive University Masthead */}
        <section className="suep-home-masthead-b pt-safe relative min-h-[268px] shrink-0 overflow-hidden pb-16 text-white sm:min-h-[276px] sm:pb-20">
          {/* Twin-campus vector skyline backdrop */}
          <SuepCampusSkyline layout="banner" />

          {/* Left-side gradient scrim for crisp white typography contrast */}
          <div
            className="suep-home-masthead-scrim pointer-events-none absolute inset-0 z-[2]"
            aria-hidden="true"
          />

          {/* Top frosted nav row inside masthead */}
          <header className="relative z-[4] mx-auto flex h-13 max-w-5xl items-center justify-between gap-3 border-b border-white/10 px-4 sm:h-14 sm:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--canopy-brass)]/45 bg-white/10">
                <SuepMonogram
                  size={24}
                  variant="reversed"
                  universityName={college.universityName}
                />
              </div>
              <div className="truncate text-[14px] font-semibold tracking-tight text-white">
                <span className="sm:hidden">{college.universityName}</span>
                <span className="hidden sm:inline">
                  {college.universityName} · {college.assistantName}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'red' ? '切换上电蓝配色' : '切换上电红配色'}
              title={theme === 'red' ? '切换上电蓝配色' : '切换上电红配色'}
              className="inline-flex h-[34px] shrink-0 items-center gap-2 rounded-[10px] border border-white/22 bg-white/10 px-3 text-xs font-medium text-white/92 transition hover:bg-white/18"
            >
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full ring-[1.5px] ring-white/85 shadow-xs"
                style={{ backgroundColor: theme === 'red' ? '#2578DB' : '#DC2F33' }}
              />
              <span className="hidden sm:inline">{theme === 'red' ? '上电蓝' : '上电红'}</span>
            </button>
          </header>

          {/* Masthead institutional lockup row */}
          <div className="relative z-[4] mx-auto flex max-w-5xl flex-col items-start justify-between gap-5 px-4 pt-6 pb-2 sm:flex-row sm:items-center sm:gap-7 sm:px-6 sm:pt-9 sm:pb-4">
            <div className="flex min-w-0 items-start gap-3.5 sm:items-center sm:gap-5">
              <div className="flex h-[66px] w-[66px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--canopy-brass)]/46 bg-[var(--masthead-badge-bg)] shadow-[0_12px_28px_rgba(0,0,0,0.28)] sm:h-[84px] sm:w-[84px]">
                <SuepCrest
                  size={60}
                  variant="reversed"
                  universityName={college.universityName}
                  className="sm:hidden"
                />
                <SuepCrest
                  size={76}
                  variant="reversed"
                  universityName={college.universityName}
                  className="hidden sm:block"
                />
              </div>

              <div className="min-w-0">
                {isSuep ? (
                  <p className="tnum text-[10px] font-semibold tracking-[0.14em] text-[var(--canopy-brass)] uppercase sm:text-[10.5px] sm:tracking-[0.16em]">
                    SHANGHAI UNIVERSITY OF ELECTRIC POWER · EST. 1951
                  </p>
                ) : (
                  <p className="text-[11px] font-semibold tracking-[0.12em] text-[var(--canopy-brass)]">
                    {college.assistantName}
                  </p>
                )}

                <h1 className="font-suep-serif mt-1.5 text-[20px] leading-snug font-bold tracking-[0.03em] text-white sm:text-[28px] sm:tracking-[0.06em]">
                  {college.universityName} · {college.collegeName}
                </h1>

                <p className="mt-2 max-w-[540px] text-[13px] leading-relaxed text-[var(--masthead-subtext)]/84 sm:text-[13.5px]">
                  校园事务智能服务入口 — 按角色进入正式学生端、调试台或管理后台
                </p>
              </div>
            </div>

            {isSuep && (
              <div className="hidden shrink-0 flex-col items-end gap-1.5 border-l border-white/18 pl-6 text-right lg:flex">
                <span className="font-suep-serif text-[15.5px] font-bold tracking-[0.24em] text-[var(--canopy-brass)]">
                  爱国 · 勤学 · 务实 · 奋进
                </span>
                <span className="text-xs text-[var(--masthead-subtext)]/78">
                  杨浦 · 临港双校区服务
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Overlapping 3-Role Entry Cards + Quiet Footer */}
        <div className="pb-safe relative z-10 mx-auto -mt-10 flex w-full max-w-5xl flex-1 flex-col justify-between px-4 pb-6 sm:-mt-12 sm:px-6 sm:pb-7">
          <section
            aria-label="系统入口"
            className="grid grid-cols-1 gap-3.5 sm:gap-5 lg:grid-cols-3"
          >
            {PORTAL_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <article
                  key={card.id}
                  className={`relative flex flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] p-5 transition sm:p-6 ${
                    card.featured
                      ? 'suep-featured-card-cap border-[1.5px] pt-6 sm:pt-7'
                      : 'border border-[var(--border-subtle)] shadow-[var(--shadow-card)] hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-elevated)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`flex h-[42px] w-[42px] items-center justify-center rounded-xl ${
                        card.featured
                          ? 'bg-[var(--accent-solid,var(--accent))] text-[var(--accent-text)] shadow-[var(--accent-shadow-sm)]'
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
                    <h2 className="text-[17.5px] font-semibold tracking-tight text-[var(--text-primary)]">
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

                  <ul className="mt-4 flex-1 space-y-2 border-t border-[var(--border-subtle)] pt-4 text-[12.5px] text-[var(--text-secondary)]">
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
                      className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm transition active:scale-[0.99] ${
                        card.featured
                          ? 'bg-[var(--accent-solid,var(--accent))] font-semibold text-[var(--accent-text)] shadow-[var(--accent-shadow-cta)] hover:bg-[var(--accent-hover)]'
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

          {/* Quiet 1-line office + university version footer */}
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-muted)]">
            <span>
              {college.counselorContact.office} · {college.counselorContact.workingHours}
            </span>
            <span className="tnum">
              {college.universityName}
              {status.appVersion ? ` · v${status.appVersion}` : ''}
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
};
