import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Moon,
  RotateCcw,
  Sun,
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

  const hasMessages = messages.length > 0;
  const hasInput = input.length > 0;
  const openerTriggered = openerStage !== 'idle';

  // 15s silent foreground idle timer (pauses in background tabs, cancels on input, fires at most once per empty session)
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

  // Restrained 380ms 3-dot typing -> smooth greeting stream -> fade-in clickable quote rows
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

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Single-Layer Frosted 52px Apple Header (zero secondary utility strip) */}
      <header className="no-print pt-safe z-30 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-glass)] backdrop-blur-xl">
        <div className="mx-auto flex h-13 max-w-3xl items-center justify-between gap-2 px-3 sm:px-5">
          {/* Left: Home back + concise title */}
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label="返回入口首页"
              className="inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg px-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">首页</span>
            </button>

            <span className="h-4 w-px shrink-0 bg-[var(--border-subtle)]" aria-hidden="true" />

            <h1 className="truncate pl-1 text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)] sm:text-[15px]">
              <span className="md:hidden">{college.assistantName}</span>
              <span className="hidden md:inline">
                {college.universityName} · {college.assistantName}
              </span>
            </h1>
          </div>

          {/* Right: Compact cohort picker + New Chat + Theme toggle */}
          <div className="flex shrink-0 items-center gap-1.5">
            <label className="relative inline-flex items-center">
              <span className="sr-only">选择适用年级</span>
              <select
                value={cohort}
                onChange={(e) => setCohort(e.target.value)}
                aria-label="选择年级"
                className="h-9 max-w-[116px] truncate rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:outline-none sm:max-w-[140px]"
              >
                {college.cohorts.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            {(messages.length > 0 || openerStage !== 'idle') && (
              <button
                type="button"
                onClick={handleReset}
                aria-label="开启新对话"
                title="开启新对话"
                className="inline-flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">新对话</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <section className="flex min-w-0 flex-1 flex-col">
          {/* Scrollable Welcome / Chat Stream */}
          <div
            ref={scrollContainerRef}
            onWheel={stopTurnAnchoring}
            onTouchStart={stopTurnAnchoring}
            className="subtle-scroll flex-1 overflow-y-auto px-4 py-5 sm:px-6"
          >
            <div
              className={`mx-auto w-full max-w-2xl ${
                messages.length === 0 && openerStage === 'idle'
                  ? 'flex min-h-full flex-col items-center justify-center'
                  : 'space-y-5'
              }`}
            >
              {messages.length === 0 && openerStage === 'idle' ? (
                /* Pure Calm 0s Welcome Canvas (Zero Preset Cards, Zero Static Video List) */
                <div className="flex flex-col items-center pb-10 text-center sm:pb-14">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--accent-text)] shadow-[var(--shadow-card)]">
                    <GraduationCap className="h-6 w-6" />
                  </div>
                  <h2 className="mt-4 text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                    你好，有什么可以帮你？
                  </h2>
                  <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">
                    {college.universityName} · {college.collegeName}
                  </p>
                </div>
              ) : (
                <>
                  {/* 15s Silent Electronic Counselor Conversational Opener (never mixed into /api/chat history) */}
                  {openerSnapshot && openerStage !== 'idle' && (
                    <div className="space-y-4">
                      <div className="pt-1 text-center text-xs text-[var(--text-muted)]">
                        {college.universityName} · {college.collegeName}
                      </div>

                      <article
                        data-counselor-opener="true"
                        className="counselor-opener-fade rounded-[20px] rounded-bl-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 shadow-[var(--shadow-card)] sm:px-5 sm:py-4"
                      >
                        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
                          <span
                            className="h-2 w-2 rounded-full bg-[var(--accent)]"
                            aria-hidden="true"
                          />
                          <span>{openerSnapshot.roleLabel}</span>
                        </div>

                        {openerStage === 'typing' ? (
                          <div
                            role="status"
                            aria-label="电子辅导员正在输入"
                            className="flex items-center gap-1.5 py-2"
                          >
                            <span
                              className="counselor-typing-dot h-2 w-2 rounded-full bg-[var(--text-muted)]"
                              style={{ animationDelay: '0ms' }}
                            />
                            <span
                              className="counselor-typing-dot h-2 w-2 rounded-full bg-[var(--text-muted)]"
                              style={{ animationDelay: '150ms' }}
                            />
                            <span
                              className="counselor-typing-dot h-2 w-2 rounded-full bg-[var(--text-muted)]"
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
                                <div className="counselor-opener-fade mt-3 space-y-1">
                                  {openerSnapshot.prompts.map((prompt) => (
                                    <button
                                      key={prompt}
                                      type="button"
                                      disabled={loading}
                                      onClick={() => handleSend(prompt)}
                                      className="group flex min-h-[42px] w-full items-center justify-between gap-3 rounded-r-xl rounded-l-[4px] py-2 pr-2.5 pl-3 text-left transition hover:bg-[var(--accent-soft)] active:scale-[0.995] disabled:pointer-events-none disabled:opacity-50"
                                    >
                                      <span className="flex min-w-0 items-stretch gap-2.5">
                                        <span
                                          className="my-0.5 w-[2.5px] shrink-0 rounded-full bg-[var(--accent)]/40 transition-colors group-hover:bg-[var(--accent)]"
                                          aria-hidden="true"
                                        />
                                        <span className="text-[14.5px] leading-snug text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)]">
                                          “{prompt}”
                                        </span>
                                      </span>
                                      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-50 transition group-hover:translate-x-0.5 group-hover:text-[var(--accent)] group-hover:opacity-100" />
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
                    </div>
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
                          <div className="max-w-[85%] rounded-[20px] rounded-br-[6px] bg-[var(--accent)] px-4 py-2.5 text-[15px] leading-relaxed text-[var(--accent-text)] shadow-[var(--shadow-card)] sm:max-w-[78%]">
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

          {/* Bottom Clean Composer */}
          <div className="pb-safe shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-glass)] px-3.5 pt-2.5 backdrop-blur-xl sm:px-6">
            <div className="mx-auto max-w-2xl space-y-2">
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
