import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MapPin,
  RotateCcw,
} from 'lucide-react';
import type {
  AnswerMapHighlight,
  AnswerVideoHighlight,
  CampusProcessGuide,
  Citation,
  CollegeConfig,
  FormSchema,
  FormSubmissionRecord,
  SystemStatus,
} from '@shared/types';
import { useChatSession } from '../../hooks/useChatSession';
import {
  buildCounselorOpener,
  STUDENT_IDLE_NUDGE_DELAY_MS,
  STUDENT_IDLE_TYPING_DURATION_MS,
  type CounselorOpenerContent,
} from '../../utils/studentIdleNudge';
import type { AppView, ThemeMode } from '../../utils/theme';
import {
  isSuepUniversity,
  SuepCampusSkyline,
  SuepCrest,
  SuepMonogram,
} from '../brand/SuepBrandGraphics';
import { AnswerAuxiliaryBlocks } from '../chat/AnswerAuxiliaryBlocks';
import { AnswerHighlightStrip } from '../chat/AnswerHighlightStrip';
import { ChatComposer } from '../chat/ChatComposer';
import { MapPreviewModal } from '../chat/MapPreviewModal';
import { RelatedMattersBar } from '../chat/RelatedMattersBar';
import { StructuredAnswerBody } from '../chat/StructuredAnswerBody';
import { CitationPanel } from '../CitationPanel';
import { SecureFormModal } from '../SecureFormModal';
import { VideoGuideModal } from '../VideoGuideModal';

export interface StudentPortalViewProps {
  college: CollegeConfig;
  forms: FormSchema[];
  guides: CampusProcessGuide[];
  status: SystemStatus;
  cohortSuggestedPrompts?: Record<string, string[]>;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigate: (view: AppView) => void;
  onRefreshStatus?: () => void;
}

interface ActiveVideoState {
  guide: CampusProcessGuide;
  focusStartSec?: number;
  focusEndSec?: number;
  focusChapterLabel?: string;
}

type OpenerStage = 'idle' | 'typing' | 'streaming' | 'ready';

function formatConciseOfficeAnchor(office?: string): string {
  const cleaned = (office ?? '').replace(/[（(][^）)]*[）)]/g, '').trim();
  if (!cleaned) return '';
  const campusMatch = cleaned.match(/^([\u4e00-\u9fa5]{2,4})校区\s*(.+)$/);
  if (campusMatch) {
    return `${campusMatch[1]} · ${campusMatch[2].trim()}`;
  }
  return cleaned;
}

function formatComposerOfficeCaption(contact?: CollegeConfig['counselorContact']): string {
  const office = (contact?.office ?? '').replace(/[（(][^）)]*[）)]/g, '').trim();
  const hoursRaw = (contact?.workingHours ?? '').replace(/[（(][^）)]*[）)]/g, '').trim();
  const hoursClean = hoursRaw
    .replace(/^固定/, '')
    .replace(/每周/, '周')
    .replace(/、/, '/')
    .trim();
  if (office && hoursClean) {
    return `${office} · ${hoursClean}`;
  }
  return office || hoursClean;
}

export const StudentPortalView: React.FC<StudentPortalViewProps> = ({
  college,
  forms,
  guides,
  status,
  cohortSuggestedPrompts,
  theme,
  onToggleTheme,
  onNavigate,
  onRefreshStatus,
}) => {
  const {
    grade: cohort,
    setGrade: setCohort,
    messages,
    input,
    setInput,
    loading,
    errorBanner,
    setErrorBanner,
    sendQuestion,
    stopStreaming,
    resetConversation,
    attachFormReceipt,
  } = useChatSession({
    college,
    status,
    isStudentMode: true,
    onRefreshStatus,
  });

  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);
  const [expandedCitationMsgIds, setExpandedCitationMsgIds] = useState<Record<string, boolean>>({});
  const [activeForm, setActiveForm] = useState<{ form: FormSchema; messageId?: string } | null>(
    null,
  );
  const [activeVideo, setActiveVideo] = useState<ActiveVideoState | null>(null);
  const [activeMap, setActiveMap] = useState<AnswerMapHighlight | null>(null);
  const [openerStage, setOpenerStage] = useState<OpenerStage>('idle');
  const [openerSnapshot, setOpenerSnapshot] = useState<CounselorOpenerContent | null>(null);
  const [streamedGreetingLen, setStreamedGreetingLen] = useState<number>(0);
  const [openerRefreshKey, setOpenerRefreshKey] = useState<number>(0);
  const [sessionNonce, setSessionNonce] = useState<number>(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const latestTurnRef = useRef<HTMLDivElement | null>(null);
  const shouldAnchorLatestTurnRef = useRef<boolean>(false);
  const cohortRef = useRef<string>(cohort);
  const collegeRef = useRef<CollegeConfig>(college);
  const cohortPromptsRef = useRef<Record<string, string[]> | undefined>(cohortSuggestedPrompts);
  const openerCohortRef = useRef<string | null>(null);

  cohortRef.current = cohort;
  collegeRef.current = college;
  cohortPromptsRef.current = cohortSuggestedPrompts;

  const isSuep = isSuepUniversity(college.universityName);
  const hasMessages = messages.length > 0;
  const hasInput = input.length > 0;
  const openerTriggered = openerStage !== 'idle';
  const isEmptyWelcome = !hasMessages && !openerTriggered;

  const officeAnchor = useMemo(
    () => formatConciseOfficeAnchor(college.counselorContact?.office),
    [college.counselorContact?.office],
  );
  const composerCaption = useMemo(
    () => formatComposerOfficeCaption(college.counselorContact),
    [college.counselorContact],
  );

  // 15s foreground idle timer (pauses in background tabs, cancels on input, fires at most once per empty session)
  useEffect(() => {
    if (hasMessages || loading || openerTriggered || hasInput) {
      return;
    }

    let remainingMs = STUDENT_IDLE_NUDGE_DELAY_MS;
    let startedAt: number | null = null;
    let timerId: number | null = null;
    let cancelled = false;

    const clearActiveTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const triggerOpener = () => {
      if (cancelled) return;
      clearActiveTimer();
      const nextOpener = buildCounselorOpener(
        cohortRef.current,
        collegeRef.current,
        cohortPromptsRef.current,
      );
      openerCohortRef.current = cohortRef.current;
      setOpenerSnapshot(nextOpener);
      setStreamedGreetingLen(0);
      setOpenerStage('typing');
    };

    const scheduleRemaining = () => {
      if (cancelled || timerId !== null) return;
      if (document.visibilityState === 'hidden') return;
      if (remainingMs <= 0) {
        triggerOpener();
        return;
      }
      startedAt = Date.now();
      timerId = window.setTimeout(() => {
        timerId = null;
        startedAt = null;
        remainingMs = 0;
        triggerOpener();
      }, remainingMs);
    };

    const pauseTimer = () => {
      if (timerId !== null && startedAt !== null) {
        const elapsed = Math.max(0, Date.now() - startedAt);
        remainingMs = Math.max(0, remainingMs - elapsed);
      }
      clearActiveTimer();
      startedAt = null;
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        pauseTimer();
      } else {
        scheduleRemaining();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    scheduleRemaining();

    return () => {
      cancelled = true;
      clearActiveTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [hasMessages, loading, openerTriggered, hasInput, cohort, sessionNonce]);

  // Restrained 380ms 3-dot typing -> smooth greeting stream -> fade-in inset prompt rows
  useEffect(() => {
    if (!openerSnapshot) return;

    if (openerStage === 'typing') {
      const id = window.setTimeout(() => {
        setOpenerStage('streaming');
      }, STUDENT_IDLE_TYPING_DURATION_MS);
      return () => window.clearTimeout(id);
    }

    if (openerStage === 'streaming') {
      const totalChars = Array.from(openerSnapshot.greeting).length;
      if (streamedGreetingLen >= totalChars) {
        setOpenerStage('ready');
        return;
      }
      const id = window.setTimeout(() => {
        setStreamedGreetingLen((prev) => Math.min(totalChars, prev + 2));
      }, 26);
      return () => window.clearTimeout(id);
    }
  }, [openerStage, openerSnapshot, streamedGreetingLen]);

  // Smoothly refresh counselor opener when switching cohort after opener appeared (before student sends a message)
  useEffect(() => {
    if (hasMessages || openerStage === 'idle') return;
    if (openerCohortRef.current === cohort) return;

    const refreshed = buildCounselorOpener(cohort, college, cohortSuggestedPrompts);
    openerCohortRef.current = cohort;
    setOpenerSnapshot(refreshed);
    setStreamedGreetingLen(Array.from(refreshed.greeting).length);
    setOpenerStage('ready');
    setOpenerRefreshKey((k) => k + 1);
  }, [cohort, college, cohortSuggestedPrompts, hasMessages, openerStage]);

  const displayedOpenerGreeting = useMemo(() => {
    if (!openerSnapshot) return '';
    if (openerStage === 'ready') return openerSnapshot.greeting;
    return Array.from(openerSnapshot.greeting).slice(0, streamedGreetingLen).join('');
  }, [openerSnapshot, openerStage, streamedGreetingLen]);

  const latestUserMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i].id;
    }
    return null;
  }, [messages]);

  const stopTurnAnchoring = () => {
    shouldAnchorLatestTurnRef.current = false;
  };

  useEffect(() => {
    if (!shouldAnchorLatestTurnRef.current || !latestUserMessageId) return;
    const rafId = window.requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      const turnEl = latestTurnRef.current;
      if (!container || !turnEl || !shouldAnchorLatestTurnRef.current) return;

      const containerRect = container.getBoundingClientRect();
      const turnRect = turnEl.getBoundingClientRect();
      const relTop = turnRect.top - containerRect.top + container.scrollTop;
      const desiredTop = relTop <= 28 ? 0 : Math.max(0, relTop - 16);
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const targetTop = Math.min(desiredTop, maxScroll);

      if (Math.abs(container.scrollTop - targetTop) > 2) {
        container.scrollTo({
          top: targetTop,
          behavior: loading ? 'auto' : 'smooth',
        });
      }

      if (!loading) {
        shouldAnchorLatestTurnRef.current = false;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [messages, loading, latestUserMessageId]);

  const handleSend = (overrideText?: string) => {
    const candidate = (overrideText ?? input).trim();
    if (!candidate || loading) return;

    if (openerStage === 'typing') {
      openerCohortRef.current = null;
      setOpenerSnapshot(null);
      setStreamedGreetingLen(0);
      setOpenerStage('idle');
    } else if (openerStage === 'streaming' && openerSnapshot) {
      setStreamedGreetingLen(Array.from(openerSnapshot.greeting).length);
      setOpenerStage('ready');
    }

    shouldAnchorLatestTurnRef.current = true;
    void sendQuestion(overrideText);
  };

  const handleReset = () => {
    resetConversation();
    setInput('');
    setSelectedCitation(null);
    setExpandedCitationMsgIds({});
    setActiveMap(null);
    openerCohortRef.current = null;
    setOpenerSnapshot(null);
    setStreamedGreetingLen(0);
    setOpenerStage('idle');
    setSessionNonce((n) => n + 1);
  };

  const handleOpenVideo = (guide: CampusProcessGuide, videoHighlight?: AnswerVideoHighlight) => {
    const catalogMatch = guides.find((g) => g.id === guide.id);
    const mergedGuide: CampusProcessGuide =
      guide.steps.length === 0 && catalogMatch
        ? {
            ...catalogMatch,
            video: guide.video ?? catalogMatch.video,
          }
        : guide;
    setActiveVideo({
      guide: mergedGuide,
      focusStartSec:
        videoHighlight?.focusStartSec ??
        videoHighlight?.asset.focusStartSec ??
        guide.video?.focusStartSec,
      focusEndSec:
        videoHighlight?.focusEndSec ??
        videoHighlight?.asset.focusEndSec ??
        guide.video?.focusEndSec,
      focusChapterLabel:
        videoHighlight?.focusChapterLabel ??
        videoHighlight?.asset.focusChapterLabel ??
        guide.video?.focusChapterLabel,
    });
  };

  const handleOpenForm = (formId: string, messageId?: string) => {
    const matched =
      forms.find((f) => f.id === formId) ??
      messages
        .map((m) => m.response?.suggestedForm ?? m.liveSuggestedForm)
        .find((f) => f?.id === formId);
    if (matched) {
      setActiveForm({ form: matched, messageId });
    }
  };

  const handleFormSubmitted = (record: FormSubmissionRecord, approvalHint?: string) => {
    attachFormReceipt(record, activeForm?.messageId, approvalHint);
  };

  const optionToneClass = 'bg-[var(--bg-surface)] text-[var(--text-primary)]';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Unified Plan B SUEP Brand University Header */}
      <header className="no-print suep-header-b pt-safe z-30 shrink-0 text-white">
        <div className="mx-auto flex h-[52px] max-w-[780px] items-center justify-between gap-1.5 px-2.5 sm:h-14 sm:gap-2.5 sm:px-5">
          {/* Left: Home back + monogram + university lockup (zero mobile truncation) */}
          <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label="返回入口首页"
              className="inline-flex h-9 w-7 shrink-0 items-center justify-center gap-0.5 rounded-[10px] text-xs font-medium text-white/86 transition hover:bg-white/12 hover:text-white sm:w-auto sm:px-2"
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">首页</span>
            </button>

            <span className="hidden h-4 w-px shrink-0 bg-white/20 sm:block" aria-hidden="true" />

            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--canopy-brass)]/42 bg-white/10 sm:h-8 sm:w-8">
                <SuepMonogram
                  size={20}
                  variant="reversed"
                  universityName={college.universityName}
                  className="sm:hidden"
                />
                <SuepMonogram
                  size={22}
                  variant="reversed"
                  universityName={college.universityName}
                  className="hidden sm:block"
                />
              </div>

              <h1 className="min-w-0 whitespace-nowrap text-[13.5px] font-semibold text-white sm:truncate sm:text-[14.5px]">
                <span className="font-suep-serif font-bold tracking-[0.02em] sm:tracking-[0.06em]">
                  {college.universityName}
                </span>
                <span className="mx-1.5 hidden text-white/45 md:inline" aria-hidden="true">
                  ·
                </span>
                <span className="hidden text-[13.5px] font-medium text-white/86 md:inline">
                  {college.assistantName}
                </span>
              </h1>
            </div>
          </div>

          {/* Right: Compact cohort pill + New Chat + Brand Theme Switcher */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <label className="relative inline-flex items-center">
              <span className="sr-only">选择适用年级</span>
              <select
                value={cohort}
                onChange={(e) => setCohort(e.target.value)}
                aria-label="选择年级"
                className="h-8 max-w-[108px] cursor-pointer appearance-none truncate rounded-full border border-white/24 bg-white/13 pr-6 pl-2.5 text-[12px] font-medium text-white transition focus:border-[var(--canopy-brass)] focus:ring-2 focus:ring-[var(--canopy-brass)]/25 focus:outline-none sm:h-[34px] sm:max-w-[144px] sm:pr-7 sm:pl-3 sm:text-[12.5px]"
              >
                {college.cohorts.map((c) => (
                  <option key={c} value={c} className={optionToneClass}>
                    {c}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-white/78 sm:right-2.5"
                aria-hidden="true"
              />
            </label>

            {(messages.length > 0 || openerStage !== 'idle') && (
              <button
                type="button"
                onClick={handleReset}
                aria-label="开启新对话"
                title="开启新对话"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center gap-1 rounded-full text-xs font-medium text-white/86 transition hover:bg-white/12 hover:text-white sm:h-[34px] sm:w-auto sm:px-2.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">新对话</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'red' ? '切换上电蓝配色' : '切换上电红配色'}
              title={theme === 'red' ? '切换上电蓝配色' : '切换上电红配色'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-white/86 transition hover:bg-white/12 hover:text-white sm:h-9 sm:w-9"
            >
              <span
                aria-hidden="true"
                className="h-3.5 w-3.5 rounded-full ring-[1.5px] ring-white/85 shadow-xs"
                style={{ backgroundColor: theme === 'red' ? '#2578DB' : '#DC2F33' }}
              />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <section className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Plan B SUEP Heritage Canopy + Twin-Campus Skyline Backdrop */}
          <div
            className={isEmptyWelcome ? 'suep-canopy-b' : 'suep-canopy-b suep-canopy-b-retracted'}
            aria-hidden="true"
          >
            <SuepCampusSkyline layout="desktop" className="hidden sm:block" />
            <SuepCampusSkyline layout="mobile" className="block sm:hidden" />
          </div>

          {/* Scrollable Welcome / Chat Stream */}
          <div
            ref={scrollContainerRef}
            onWheel={stopTurnAnchoring}
            onTouchStart={stopTurnAnchoring}
            className="subtle-scroll relative z-[2] flex-1 overflow-y-auto px-3.5 py-4 sm:px-6 sm:py-5"
          >
            <div
              className={`mx-auto w-full max-w-[680px] ${
                isEmptyWelcome
                  ? 'flex min-h-full flex-col items-center justify-center'
                  : 'space-y-4.5 pb-3 sm:space-y-5'
              }`}
            >
              {isEmptyWelcome ? (
                /* 0s Pure Floating Crest Welcome Card (Zero Preset Cards, Zero Telemetry) */
                <div className="flex w-full max-w-[460px] flex-col items-center pt-24 pb-3 sm:pt-[58px] sm:pb-4">
                  <div className="relative w-full rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-glass-card)] px-4.5 pt-12 pb-5.5 text-center shadow-[var(--shadow-hero-card)] backdrop-blur-xl sm:rounded-[28px] sm:px-9 sm:pt-[54px] sm:pb-7">
                    {/* Straddling circular brand crest medallion */}
                    <div className="suep-medallion-ring absolute -top-10 left-1/2 flex h-20 w-20 -translate-x-1/2 items-center justify-center rounded-full sm:-top-11 sm:h-[88px] sm:w-[88px]">
                      <SuepCrest
                        size={70}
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

                    <div className="font-suep-serif pl-[0.18em] text-[18px] font-bold tracking-[0.18em] text-[var(--text-primary)] sm:pl-[0.22em] sm:text-[20px] sm:tracking-[0.22em]">
                      {college.universityName}
                    </div>

                    {isSuep && (
                      <div className="tnum mt-1 text-[8.8px] font-semibold tracking-[0.08em] text-[var(--text-muted)] uppercase sm:text-[9.8px] sm:tracking-[0.14em]">
                        SHANGHAI UNIVERSITY OF ELECTRIC POWER · 1951
                      </div>
                    )}

                    {/* Subtle brass hairline divider */}
                    <div
                      className="mx-auto my-4 h-[1.5px] w-14 rounded-full bg-gradient-to-r from-transparent via-[var(--brass)] to-transparent"
                      aria-hidden="true"
                    />

                    <h2 className="text-[21px] leading-snug font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[25px]">
                      你好，有什么可以帮你？
                    </h2>

                    {/* Calm inset orientation capsule */}
                    <div className="mt-4.5 flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80 px-3 py-2.5 text-[11.5px] text-[var(--text-secondary)] sm:flex-row sm:flex-wrap sm:gap-2.5 sm:px-3.5 sm:text-xs">
                      <span className="inline-flex items-center justify-center gap-2">
                        <span>{college.collegeName}</span>
                        <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--accent)]">
                          {cohort}
                        </span>
                      </span>

                      {officeAnchor && (
                        <>
                          <span
                            className="hidden h-[3px] w-[3px] rounded-full bg-[var(--text-muted)]/45 sm:inline-block"
                            aria-hidden="true"
                          />
                          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{officeAnchor}</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {isSuep && (
                    <p className="font-suep-serif mt-4 pl-[0.28em] text-[11.8px] tracking-[0.28em] text-[var(--text-muted)] opacity-82">
                      爱国 · 勤学 · 务实 · 奋进
                    </p>
                  )}
                </div>
              ) : (
                <>
                  {/* Top frosted institutional context pill */}
                  <div className="flex justify-center pt-1">
                    <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-glass-card)] px-3.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-card)] backdrop-blur-md">
                      <SuepMonogram
                        size={18}
                        variant="standard"
                        universityName={college.universityName}
                        className="shrink-0"
                      />
                      <span className="truncate">
                        {college.universityName} · {college.collegeName} · {cohort}
                      </span>
                    </div>
                  </div>

                  {/* 15s Electronic Counselor Conversational Opener (never mixed into /api/chat history) */}
                  {openerSnapshot && openerStage !== 'idle' && (
                    <article
                      data-counselor-opener="true"
                      className="counselor-opener-fade rounded-[20px] rounded-tl-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 shadow-[var(--shadow-card)] sm:rounded-[22px] sm:rounded-tl-[6px] sm:px-5 sm:py-4.5"
                    >
                      <div className="mb-3 flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--canopy-brass)]/45 bg-gradient-to-br from-[var(--medallion-bg-start)] to-[var(--medallion-bg-end)] shadow-[var(--accent-shadow-sm)]">
                          <SuepMonogram
                            size={22}
                            variant="reversed"
                            universityName={college.universityName}
                          />
                        </div>
                        <div className="flex min-w-0 flex-col leading-snug">
                          <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                            {openerSnapshot.roleLabel}
                          </span>
                          <span className="truncate text-[11.5px] text-[var(--text-muted)]">
                            {isSuep
                              ? `杨浦 / 临港校园事务 · ${college.collegeName}`
                              : college.collegeName}
                          </span>
                        </div>
                      </div>

                      {openerStage === 'typing' ? (
                        <div
                          role="status"
                          aria-label="电子辅导员正在输入"
                          className="flex items-center gap-1.5 py-2.5 pl-0.5"
                        >
                          <span
                            className="counselor-typing-dot h-[7px] w-[7px] rounded-full bg-[var(--accent)]"
                            style={{ animationDelay: '0ms' }}
                          />
                          <span
                            className="counselor-typing-dot h-[7px] w-[7px] rounded-full bg-[var(--accent)]"
                            style={{ animationDelay: '150ms' }}
                          />
                          <span
                            className="counselor-typing-dot h-[7px] w-[7px] rounded-full bg-[var(--accent)]"
                            style={{ animationDelay: '300ms' }}
                          />
                        </div>
                      ) : (
                        <div key={openerRefreshKey} className="counselor-opener-fade">
                          <p className="text-[15px] leading-relaxed text-[var(--text-primary)]">
                            {displayedOpenerGreeting}
                            {openerStage === 'streaming' && (
                              <span className="streaming-cursor" aria-hidden="true" />
                            )}
                          </p>

                          {openerStage === 'ready' && (
                            <>
                              {/* 3 Inset Grouped Clickable Prompt Rows */}
                              <div className="counselor-opener-fade mt-3.5 divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75">
                                {openerSnapshot.prompts.map((prompt, index) => (
                                  <button
                                    key={prompt}
                                    type="button"
                                    disabled={loading}
                                    onClick={() => handleSend(prompt)}
                                    className="group flex min-h-[46px] w-full items-center justify-between gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-[var(--accent-soft)] active:scale-[0.995] disabled:pointer-events-none disabled:opacity-50"
                                  >
                                    <span className="flex min-w-0 flex-1 items-center gap-2.5">
                                      <span className="tnum inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[7px] bg-[var(--accent-soft)] text-[11px] font-bold text-[var(--accent)]">
                                        {String(index + 1).padStart(2, '0')}
                                      </span>
                                      <span className="text-[14.5px] leading-snug text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)]">
                                        {prompt}
                                      </span>
                                    </span>
                                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-55 transition group-hover:translate-x-0.5 group-hover:text-[var(--accent)] group-hover:opacity-100" />
                                  </button>
                                ))}
                              </div>

                              <p className="counselor-opener-fade mt-3 text-[13px] leading-relaxed text-[var(--text-muted)]">
                                {openerSnapshot.closingLine}
                              </p>
                            </>
                          )}
                        </div>
                      )}
                    </article>
                  )}

                  {/* Clean Student Messages Stream: Highlights First -> Structured Text -> Related Matters */}
                  {messages.map((msg) => {
                    if (msg.role === 'user') {
                      const isLatestUserTurn = msg.id === latestUserMessageId;
                      return (
                        <div
                          key={msg.id}
                          ref={isLatestUserTurn ? latestTurnRef : undefined}
                          className="flex justify-end"
                        >
                          <div className="max-w-[85%] rounded-[20px] rounded-br-[6px] bg-[var(--accent-solid,var(--accent))] px-4 py-2.5 text-[15px] leading-relaxed text-[var(--accent-text)] shadow-[var(--shadow-card)] sm:max-w-[78%]">
                            {msg.content}
                          </div>
                        </div>
                      );
                    }

                    const response = msg.response;
                    const activeHighlights = response?.highlights ?? msg.liveHighlights;
                    const activeGuides = response?.matchedGuides ?? msg.liveMatchedGuides ?? [];
                    const activeCitations = response?.citations ?? msg.liveCitations ?? [];
                    const activeRelatedMatters = response?.relatedMatters ?? msg.liveRelatedMatters;
                    const isCrisis = response?.guardrail?.category === 'mental_health_care';
                    const isConciseRefusal =
                      !msg.isStreaming &&
                      Boolean(response) &&
                      !isCrisis &&
                      (response?.mode === 'guardrail_blocked' ||
                        (response?.mode === 'refusal_no_evidence' &&
                          !response?.counselorFallback?.show));
                    const showDisclaimer =
                      !msg.isStreaming &&
                      Boolean(response?.disclaimer) &&
                      !isCrisis &&
                      !isConciseRefusal;
                    const citationsOpen = Boolean(expandedCitationMsgIds[msg.id]);
                    const hasHighlightPayload = Boolean(
                      activeHighlights &&
                        ((activeHighlights.video &&
                          activeHighlights.video.asset.deliveryStatus !== 'archived_pending') ||
                          (activeHighlights.map && activeHighlights.map.nodes.length > 0) ||
                          activeHighlights.quickFacts.length > 0),
                    );
                    const waitingEmpty =
                      Boolean(msg.isStreaming) &&
                      msg.content.trim().length === 0 &&
                      !hasHighlightPayload &&
                      activeGuides.length === 0;

                    return (
                      <div key={msg.id} className="space-y-1.5">
                        <article className="rounded-[20px] rounded-bl-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 shadow-[var(--shadow-card)] sm:px-5 sm:py-4">
                          {waitingEmpty ? (
                            <div className="flex items-center gap-2.5 py-1 text-[14.5px] text-[var(--text-muted)]">
                              <span className="thinking-pulse-dot h-2 w-2 rounded-full bg-[var(--accent)]" />
                              <span>{msg.streamStatus || '正在整理答复…'}</span>
                            </div>
                          ) : (
                            <>
                              {/* 1. Highlights on TOP (Video / Campus Map / Key Facts) */}
                              <AnswerHighlightStrip
                                highlights={activeHighlights}
                                fallbackGuides={activeGuides}
                                onOpenVideo={handleOpenVideo}
                                onOpenMap={(mapHighlight) => setActiveMap(mapHighlight)}
                              />

                              {/* 2. Structured Text BELOW (1-Line Conclusion + Steps + Checklist + Collapsible Notes) */}
                              {(msg.content.length > 0 || response?.structuredAnswer) && (
                                <StructuredAnswerBody
                                  structuredAnswer={response?.structuredAnswer}
                                  fallbackMarkdown={msg.content}
                                  citations={activeCitations}
                                  isStreaming={Boolean(msg.isStreaming)}
                                  onCitationClick={(index) => {
                                    const target = activeCitations[index];
                                    if (target) setSelectedCitation(target);
                                  }}
                                />
                              )}

                              {/* 3. Conditional Auxiliary Cards (Crisis / Encrypted Form / Receipt / Counselor Fallback) */}
                              <AnswerAuxiliaryBlocks
                                message={msg}
                                college={college}
                                isStudentMode={true}
                                onOpenForm={handleOpenForm}
                              />

                              {/* 4. Restrained Related Matters Capsules at BOTTOM */}
                              {!msg.isStreaming && (
                                <RelatedMattersBar
                                  items={activeRelatedMatters}
                                  disabled={loading}
                                  onSelectPrompt={(prompt) => handleSend(prompt)}
                                />
                              )}

                              {/* 5. Quiet Collapsible Policy Citations (zero score percentage in Student Mode) */}
                              {!msg.isStreaming && activeCitations.length > 0 && (
                                <div className="mt-3 border-t border-[var(--border-subtle)] pt-1.5">
                                  <button
                                    type="button"
                                    aria-expanded={citationsOpen}
                                    onClick={() =>
                                      setExpandedCitationMsgIds((prev) => ({
                                        ...prev,
                                        [msg.id]: !prev[msg.id],
                                      }))
                                    }
                                    className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-xl px-1 text-left text-xs font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                                  >
                                    <span className="inline-flex items-center gap-1.5">
                                      <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                                      <span>查看政策依据</span>
                                      <span className="tnum">({activeCitations.length})</span>
                                    </span>
                                    <ChevronDown
                                      className={`h-4 w-4 transition-transform duration-200 ${
                                        citationsOpen ? 'rotate-180' : ''
                                      }`}
                                    />
                                  </button>

                                  {citationsOpen && (
                                    <div className="mt-1.5 divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40">
                                      {activeCitations.map((cit) => (
                                        <button
                                          key={cit.chunkId}
                                          type="button"
                                          onClick={() => setSelectedCitation(cit)}
                                          className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition hover:bg-[var(--bg-subtle)]"
                                        >
                                          <span className="min-w-0 flex-1 truncate font-medium text-[var(--text-primary)]">
                                            《{cit.docTitle}》 · {cit.clauseNumber}
                                          </span>
                                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </article>

                        {showDisclaimer && (
                          <p className="px-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                            {response?.disclaimer}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>

          {/* Bottom Floating Capsule Composer + Quiet Office Caption */}
          <div className="pb-safe relative z-10 shrink-0 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/95 to-transparent px-3.5 pt-3 sm:px-6 sm:pt-3.5">
            <div className="mx-auto max-w-[680px] space-y-2">
              {errorBanner && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-text)]">
                  <span className="min-w-0 flex-1 truncate">{errorBanner}</span>
                  <button
                    type="button"
                    onClick={() => setErrorBanner(null)}
                    className="shrink-0 font-medium underline underline-offset-2"
                  >
                    关闭
                  </button>
                </div>
              )}

              <ChatComposer
                value={input}
                onChange={setInput}
                onSubmit={() => handleSend()}
                onStop={stopStreaming}
                loading={loading}
                variant="student"
              />

              {composerCaption && (
                <p className="truncate px-2 text-center text-[11px] text-[var(--text-muted)] sm:text-[11.5px]">
                  {composerCaption}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Policy Citation Sheet (strictly hides match score in Student Mode) */}
        <CitationPanel
          citation={selectedCitation}
          showScore={false}
          onClose={() => setSelectedCitation(null)}
        />

        {/* Encrypted Privacy Form (strictly disables sample fill in Student Mode) */}
        <SecureFormModal
          form={activeForm?.form ?? null}
          cohort={cohort}
          demoMode={false}
          onClose={() => setActiveForm(null)}
          onSubmitted={handleFormSubmitted}
        />

        {/* Video Guide Modal (preserves mobile 90deg auto-landscape theater & chapter seeking) */}
        <VideoGuideModal
          guide={activeVideo?.guide ?? null}
          focusStartSec={activeVideo?.focusStartSec}
          focusEndSec={activeVideo?.focusEndSec}
          focusChapterLabel={activeVideo?.focusChapterLabel}
          autoPlayOnOpen={true}
          onClose={() => setActiveVideo(null)}
          onAskGuide={(guide) =>
            handleSend(`请说明「${guide.scopedMatterTitle || guide.title}」的办理步骤与地点`)
          }
        />

        {/* Interactive Campus Map Modal (native <dialog>) */}
        <MapPreviewModal mapHighlight={activeMap} onClose={() => setActiveMap(null)} />
      </main>
    </div>
  );
};
