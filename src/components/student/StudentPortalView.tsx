import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Moon,
  Play,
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
import { formatCompactDuration } from '../../utils/chatHelpers';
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

const STUDENT_SINGLE_MATTER_TOPICS = [
  {
    label: '打印纸质成绩单',
    hint: '杨浦图书馆 8F · 自助打印',
    prompt: '大四纸质成绩单在哪里自助打印？',
  },
  {
    label: '开具在校证明',
    hint: '一网通办 · 电子 / 纸质版',
    prompt: '在校证明怎么办理？电子版和纸质版分别去哪拿？',
  },
  {
    label: '补办学生证',
    hint: '行政楼 802 · 5 步流程',
    prompt: '学生证丢了怎么补办？',
  },
  {
    label: '办理学生证注册章',
    hint: '致远楼 908 · 桌台自助盖章',
    prompt: '平时盖学生证注册章去哪里办？',
  },
];

export const StudentPortalView: React.FC<StudentPortalViewProps> = ({
  college,
  forms,
  guides,
  status,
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

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const latestTurnRef = useRef<HTMLDivElement | null>(null);
  const shouldAnchorLatestTurnRef = useRef<boolean>(false);

  const videoGuides = useMemo(
    () =>
      guides.filter(
        (g) => g.status === 'active' && g.video && g.video.deliveryStatus !== 'archived_pending',
      ),
    [guides],
  );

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
    shouldAnchorLatestTurnRef.current = true;
    void sendQuestion(overrideText);
  };

  const handleReset = () => {
    resetConversation();
    setSelectedCitation(null);
    setExpandedCitationMsgIds({});
    setActiveMap(null);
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

            {messages.length > 0 && (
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
            <div className="mx-auto max-w-2xl space-y-5">
              {messages.length === 0 ? (
                /* Minimal Single-Matter Welcome Canvas */
                <div className="flex flex-col pt-5 pb-6 sm:pt-12">
                  <div className="flex flex-col items-center text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--accent-text)] shadow-[var(--shadow-card)]">
                      <GraduationCap className="h-6 w-6" />
                    </div>
                    <h2 className="mt-4 text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                      你好，有什么需要办理？
                    </h2>
                    <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">
                      {college.universityName} · {college.collegeName}
                    </p>
                  </div>

                  {/* 2x2 Single-Matter Direct Cards */}
                  <div className="mt-8 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {STUDENT_SINGLE_MATTER_TOPICS.map((topic) => (
                      <button
                        key={topic.label}
                        type="button"
                        onClick={() => handleSend(topic.prompt)}
                        className="group flex min-h-[62px] items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 text-left shadow-[var(--shadow-card)] transition hover:border-[var(--border-strong)] active:scale-[0.99]"
                      >
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-medium text-[var(--text-primary)]">
                            {topic.label}
                          </div>
                          <div className="tnum mt-0.5 truncate text-xs text-[var(--text-muted)]">
                            {topic.hint}
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
                      </button>
                    ))}
                  </div>

                  {/* Quiet Apple Inset Grouped Video Guides (max 2) */}
                  {videoGuides.length > 0 && (
                    <div className="mt-7">
                      <div className="mb-2 px-1 text-xs font-medium text-[var(--text-muted)]">
                        办事视频导览
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]">
                        {videoGuides.slice(0, 2).map((guide) => (
                          <button
                            key={guide.id}
                            type="button"
                            onClick={() => handleOpenVideo(guide)}
                            className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[var(--bg-subtle)]/60 active:bg-[var(--bg-subtle)]"
                          >
                            <span className="flex min-w-0 items-center gap-3">
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                                <Play className="ml-0.5 h-4 w-4 fill-current" />
                              </span>
                              <span className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                                {guide.title}
                              </span>
                            </span>
                            <span className="tnum shrink-0 text-xs text-[var(--text-muted)]">
                              {formatCompactDuration(guide.video?.durationSec) || '视频'}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Clean Student Messages Stream: Highlights First -> Structured Text -> Related Matters */
                messages.map((msg) => {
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
                })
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
