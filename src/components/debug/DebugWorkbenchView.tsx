import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Brain,
  ChevronLeft,
  Cpu,
  ListChecks,
  Monitor,
  Moon,
  PanelRight,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Target,
  X,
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
  formatUsageSummary,
  getModeBadge,
  type ChatMessage,
  type ModeBadgeTone,
} from '../../utils/chatHelpers';
import type { AppView, ThemeMode } from '../../utils/theme';
import { AnswerAuxiliaryBlocks } from '../chat/AnswerAuxiliaryBlocks';
import { AnswerHighlightStrip } from '../chat/AnswerHighlightStrip';
import { ChatComposer } from '../chat/ChatComposer';
import { MapPreviewModal } from '../chat/MapPreviewModal';
import { RelatedMattersBar } from '../chat/RelatedMattersBar';
import { StructuredAnswerBody } from '../chat/StructuredAnswerBody';
import { CitationPanel } from '../CitationPanel';
import { SuepCrest, SuepMonogram } from '../brand/SuepBrandGraphics';
import { SecureFormModal } from '../SecureFormModal';
import { VideoGuideModal } from '../VideoGuideModal';
import { DebugInspectorPanel } from './DebugInspectorPanel';
import { DebugScenarioRail } from './DebugScenarioRail';

export interface DebugWorkbenchViewProps {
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

function getTonePillClass(tone: ModeBadgeTone): string {
  switch (tone) {
    case 'green':
      return 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]';
    case 'accent':
      return 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]';
    case 'amber':
      return 'border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)] text-[var(--status-privacy-text)]';
    case 'red':
      return 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]';
    default:
      return 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
  }
}

export const DebugWorkbenchView: React.FC<DebugWorkbenchViewProps> = ({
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
    deepThinking,
    setDeepThinking,
    demoMode,
    setDemoMode,
    sendQuestion,
    stopStreaming,
    resetConversation,
    attachFormReceipt,
  } = useChatSession({
    college,
    status,
    isStudentMode: false,
    onRefreshStatus,
  });

  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [mobileScenarioOpen, setMobileScenarioOpen] = useState<boolean>(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState<boolean>(false);

  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);
  const [activeForm, setActiveForm] = useState<{ form: FormSchema; messageId?: string } | null>(
    null,
  );
  const [activeVideo, setActiveVideo] = useState<ActiveVideoState | null>(null);
  const [activeMap, setActiveMap] = useState<AnswerMapHighlight | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const latestTurnRef = useRef<HTMLDivElement | null>(null);
  const shouldAnchorLatestTurnRef = useRef<boolean>(false);

  const assistantMessages = useMemo(
    () => messages.filter((m) => m.role === 'assistant'),
    [messages],
  );

  const latestUserMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i].id;
    }
    return null;
  }, [messages]);

  const inspectedMessage: ChatMessage | null = useMemo(() => {
    if (assistantMessages.length === 0) return null;
    if (selectedMessageId) {
      const found = assistantMessages.find((m) => m.id === selectedMessageId);
      if (found) return found;
    }
    return assistantMessages[assistantMessages.length - 1];
  }, [assistantMessages, selectedMessageId]);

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

  useEffect(() => {
    if (!mobileScenarioOpen && !mobileInspectorOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileScenarioOpen(false);
        setMobileInspectorOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [mobileScenarioOpen, mobileInspectorOpen]);

  const handleSend = (overrideText?: string, overrideCohort?: string, scenarioId?: string) => {
    shouldAnchorLatestTurnRef.current = true;
    setActiveScenarioId(scenarioId ?? null);
    setSelectedMessageId(null); // Always track the newly generated turn
    setSelectedCitation(null);
    setMobileScenarioOpen(false);
    void sendQuestion(overrideText, overrideCohort);
  };

  const handleReset = () => {
    resetConversation();
    setActiveScenarioId(null);
    setSelectedMessageId(null);
    setSelectedCitation(null);
    setActiveMap(null);
    setMobileScenarioOpen(false);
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

  const handleInspectMessage = (msgId: string) => {
    setSelectedMessageId(msgId);
    setSelectedCitation(null);
    setInspectorOpen(true);
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      setMobileInspectorOpen(true);
    }
  };

  const handleDesktopInspectorToggle = () => {
    if (selectedCitation) {
      setSelectedCitation(null);
      setInspectorOpen(true);
      return;
    }
    setInspectorOpen((v) => !v);
  };

  const isLiveLlm = status.llmMode === 'live_llm';
  const modelTooltip = isLiveLlm
    ? `在线模型：${status.llmProvider} · ${status.llmModel}`
    : `本地规则引擎：${status.llmProvider}`;

  const inspectedResponse = inspectedMessage?.response;
  const inspectedCitations =
    inspectedResponse?.citations ?? inspectedMessage?.liveCitations ?? [];
  const inspectedExpiredDocs =
    inspectedResponse?.filteredOutExpiredDocs ??
    inspectedMessage?.liveExpiredDocs ??
    inspectedMessage?.liveFilteredPolicies ??
    [];
  const inspectedTraces = inspectedResponse?.traceSteps ?? inspectedMessage?.liveTraces ?? [];
  const inspectedReasoning = inspectedResponse?.reasoning ?? inspectedMessage?.liveReasoning ?? '';

  const inspectorProps = {
    hasSelection: Boolean(inspectedMessage),
    isStreaming: Boolean(inspectedMessage?.isStreaming),
    isAnswering: Boolean(inspectedMessage && inspectedMessage.content.length > 0),
    mode: inspectedResponse?.mode ?? inspectedMessage?.liveMode,
    confidence: inspectedResponse?.confidence,
    processingMs: inspectedResponse?.processingMs,
    llmMode: inspectedResponse?.llmMode ?? inspectedMessage?.liveLlmMode ?? status.llmMode,
    llmProvider:
      inspectedResponse?.llmProvider ?? inspectedMessage?.liveLlmProvider ?? status.llmProvider,
    usage: inspectedResponse?.usage,
    guardrail: inspectedResponse?.guardrail,
    focusTopic: inspectedResponse?.focusTopic ?? inspectedMessage?.liveFocusTopic,
    scopingTrace: inspectedResponse?.scopingTrace ?? inspectedMessage?.liveScopingTrace,
    citations: inspectedCitations,
    expiredDocs: inspectedExpiredDocs,
    traceSteps: inspectedTraces,
    reasoning: inspectedReasoning,
    selectedCitationId: selectedCitation?.chunkId ?? null,
    onSelectCitation: (cit: Citation) => {
      setSelectedCitation(cit);
      setMobileInspectorOpen(false);
    },
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Self-Contained Single-Layer SUEP Plan B Deep-Blue Debug Toolbar */}
      <header className="no-print pt-safe suep-header-b z-30 shrink-0">
        <div className="flex h-13 items-center justify-between gap-2 px-3 sm:px-4">
          {/* Left: Mobile Scenario Trigger + Home + SUEP Monogram + Title + Live Engine Pill */}
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setMobileScenarioOpen(true)}
              aria-label="打开场景剧本"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-white/22 bg-white/10 px-2 text-xs font-medium text-white transition hover:bg-white/18 lg:hidden"
            >
              <ListChecks className="h-3.5 w-3.5 text-[#7dd3fc]" />
              <span>剧本</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label="返回入口首页"
              className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-lg px-2 text-xs font-medium text-white/85 transition hover:bg-white/12 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">首页</span>
            </button>

            <span
              className="hidden h-4 w-px shrink-0 bg-white/20 sm:inline-block"
              aria-hidden="true"
            />

            <div className="flex min-w-0 items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#e4be74]/45 bg-white/10">
                <SuepMonogram
                  size={28}
                  variant="reversed"
                  universityName={college.universityName}
                />
              </span>

              <h1 className="truncate text-[13.5px] font-semibold tracking-tight text-white sm:text-sm">
                <span className="font-suep-serif hidden tracking-[0.04em] xl:inline">
                  {college.universityName}
                </span>
                <span className="hidden opacity-45 xl:inline"> · </span>
                <span>演示与调试台</span>
              </h1>

              <span
                title={modelTooltip}
                className={`hidden shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium md:inline-flex ${
                  isLiveLlm
                    ? 'border-emerald-300/35 bg-emerald-400/15 text-emerald-100'
                    : 'border-white/20 bg-white/10 text-white/85'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isLiveLlm ? 'bg-emerald-300' : 'bg-[#7dd3fc]'
                  }`}
                />
                <span className="max-w-[140px] truncate">
                  {isLiveLlm ? status.llmModel : '本地条款引擎'}
                </span>
              </span>
            </div>
          </div>

          {/* Right: Cohort + Deep Thinking + Demo Mode + Quick Portals + Inspector + Theme */}
          <div className="flex shrink-0 items-center gap-1.5">
            <select
              value={cohort}
              onChange={(e) => setCohort(e.target.value)}
              aria-label="适用年级"
              className="h-8 max-w-[104px] truncate rounded-lg border border-white/24 bg-white/12 px-2 text-xs font-medium text-white transition focus:border-[#e4be74] focus:ring-2 focus:ring-[#e4be74]/25 focus:outline-none sm:max-w-[132px]"
            >
              {college.cohorts.map((c) => (
                <option
                  key={c}
                  value={c}
                  className={
                    theme === 'dark' ? 'bg-[#101b2d] text-[#f2f6fc]' : 'bg-white text-[#0d1b2e]'
                  }
                >
                  {c}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-pressed={deepThinking}
              onClick={() => setDeepThinking((v) => !v)}
              title="切换模型深度思考链"
              className={`hidden h-8 items-center gap-1 rounded-lg border px-2.5 text-xs transition sm:inline-flex ${
                deepThinking
                  ? theme === 'dark'
                    ? 'border-[#4da3ff]/75 bg-[#4da3ff]/25 font-semibold text-white'
                    : 'border-white/90 bg-white font-semibold text-[#003a75] shadow-xs'
                  : 'border-white/20 bg-white/10 font-medium text-white/88 hover:bg-white/18 hover:text-white'
              }`}
            >
              <Brain className="h-3.5 w-3.5" />
              <span className="hidden md:inline">深度思考</span>
            </button>

            <button
              type="button"
              aria-pressed={demoMode}
              onClick={() => setDemoMode((v) => !v)}
              title="开启后允许在隐私表单中一键填入示例数据"
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs transition sm:px-2.5 ${
                demoMode
                  ? theme === 'dark'
                    ? 'border-[#4da3ff]/75 bg-[#4da3ff]/25 font-semibold text-white'
                    : 'border-white/90 bg-white font-semibold text-[#003a75] shadow-xs'
                  : 'border-white/20 bg-white/10 font-medium text-white/88 hover:bg-white/18 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">演示模式</span>
            </button>

            <div className="hidden items-center rounded-lg border border-white/20 bg-white/10 p-0.5 2xl:flex">
              <button
                type="button"
                onClick={() => onNavigate('student')}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-white/85 transition hover:bg-white/18 hover:text-white"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>学生端</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-white/85 transition hover:bg-white/18 hover:text-white"
              >
                <Monitor className="h-3.5 w-3.5" />
                <span>后台</span>
              </button>
            </div>

            {/* Desktop Inspector Rail Toggle */}
            <button
              type="button"
              aria-pressed={inspectorOpen && !selectedCitation}
              onClick={handleDesktopInspectorToggle}
              title={
                selectedCitation
                  ? '返回理解链路面板'
                  : inspectorOpen
                    ? '收起理解链路面板'
                    : '展开理解链路面板'
              }
              className={`hidden h-8 items-center gap-1 rounded-lg border px-2.5 text-xs transition xl:inline-flex ${
                inspectorOpen && !selectedCitation
                  ? theme === 'dark'
                    ? 'border-[#4da3ff]/75 bg-[#4da3ff]/25 font-semibold text-white'
                    : 'border-white/90 bg-white font-semibold text-[#003a75] shadow-xs'
                  : 'border-white/20 bg-white/10 font-medium text-white/88 hover:bg-white/18 hover:text-white'
              }`}
            >
              <PanelRight className="h-3.5 w-3.5" />
              <span>链路</span>
            </button>

            {/* Mobile/Tablet Inspector Sheet Trigger */}
            <button
              type="button"
              onClick={() => {
                setSelectedCitation(null);
                setMobileInspectorOpen(true);
              }}
              aria-label="打开理解链路面板"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2 text-xs font-medium text-white/90 transition hover:bg-white/18 hover:text-white xl:hidden"
            >
              <Cpu className="h-3.5 w-3.5 text-[#7dd3fc]" />
              <span className="hidden sm:inline">链路</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white/90 transition hover:bg-white/18 hover:text-white"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* 3-Column Desktop Workbench Body */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left Rail: Scenario Demo Library (Desktop) */}
        <aside className="hidden h-full w-[264px] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:block">
          <DebugScenarioRail
            college={college}
            forms={forms}
            cohort={cohort}
            loading={loading}
            activeScenarioId={activeScenarioId}
            hasMessages={messages.length > 0}
            onRunScenario={(id, prompt, overrideCohort) => handleSend(prompt, overrideCohort, id)}
            onOpenForm={(form) => setActiveForm({ form })}
            onResetConversation={handleReset}
          />
        </aside>

        {/* Center Pane: Live WYSIWYG Chat Stream (reuses Student answer presentation 1:1) */}
        <section className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
          <div
            ref={scrollContainerRef}
            onWheel={stopTurnAnchoring}
            onTouchStart={stopTurnAnchoring}
            className="subtle-scroll flex-1 overflow-y-auto px-3.5 py-5 sm:px-6"
          >
            <div className="mx-auto max-w-2xl space-y-5">
              {messages.length === 0 ? (
                /* Calm Zero-Duplication SUEP-Branded Debug Empty State */
                <div className="flex flex-col items-center justify-center pt-12 pb-8 text-center sm:pt-20">
                  <div
                    className={`flex h-[76px] w-[76px] items-center justify-center rounded-full ${
                      theme === 'dark'
                        ? 'suep-medallion-ring'
                        : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]'
                    }`}
                  >
                    <SuepCrest
                      size={60}
                      variant={theme === 'dark' ? 'reversed' : 'standard'}
                      universityName={college.universityName}
                    />
                  </div>
                  <p className="font-suep-serif mt-4 text-[13px] font-semibold tracking-[0.12em] text-[var(--text-secondary)]">
                    {college.universityName} · {college.collegeName}
                  </p>
                  <div
                    className="mt-2.5 h-[1.5px] w-12 rounded-full bg-gradient-to-r from-transparent via-[#b4843e] to-transparent opacity-80"
                    aria-hidden="true"
                  />
                  <h2 className="mt-3 text-lg font-semibold tracking-tight text-[var(--text-primary)] sm:text-xl">
                    {college.assistantName} · 场景验证与链路调试
                  </h2>
                  <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    从左侧剧本发起场景验证或直接提问，右栏同步呈现意图聚焦、事项剥离、亮点裁剪与用量指标。
                  </p>
                  <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)] shadow-[var(--shadow-card)]">
                    <span>年级：{cohort}</span>
                    <span className="text-[var(--border-strong)]">·</span>
                    <span className="tnum">
                      {isLiveLlm ? status.llmModel : '本地条款引擎'}
                    </span>
                    <span className="text-[var(--border-strong)]">·</span>
                    <span>{deepThinking ? '思考链已开' : '思考链关闭'}</span>
                  </div>

                  {/* Mobile-only quick trigger to open scenario drawer */}
                  <button
                    type="button"
                    onClick={() => setMobileScenarioOpen(true)}
                    className="mt-5 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] lg:hidden"
                  >
                    <ListChecks className="h-4 w-4 text-[var(--accent)]" />
                    <span>打开场景剧本库</span>
                  </button>
                </div>
              ) : (
                messages.map((msg) => {
                  if (msg.role === 'user') {
                    const isLatestUserTurn = msg.id === latestUserMessageId;
                    return (
                      <div
                        key={msg.id}
                        ref={isLatestUserTurn ? latestTurnRef : undefined}
                        className="flex justify-end"
                      >
                        <div className="max-w-[88%] sm:max-w-[80%]">
                          <div className="rounded-[20px] rounded-br-[6px] bg-[var(--accent)] px-4 py-2.5 text-[15px] leading-relaxed text-[var(--accent-text)] shadow-[var(--shadow-card)]">
                            {msg.content}
                          </div>
                          <div className="tnum mt-1 flex justify-end gap-2 px-1 text-[10.5px] text-[var(--text-muted)]">
                            <span>{msg.cohort || cohort}</span>
                            <span>{msg.createdAt}</span>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const response = msg.response;
                  const activeHighlights = response?.highlights ?? msg.liveHighlights;
                  const activeGuides = response?.matchedGuides ?? msg.liveMatchedGuides ?? [];
                  const activeCitations = response?.citations ?? msg.liveCitations ?? [];
                  const activeRelatedMatters = response?.relatedMatters ?? msg.liveRelatedMatters;
                  const activeFocusTopic = response?.focusTopic ?? msg.liveFocusTopic;
                  const badge = getModeBadge(
                    response?.mode ?? msg.liveMode,
                    response?.guardrail?.category,
                  );
                  const isInspected = inspectedMessage?.id === msg.id;
                  const usageText = response?.usage
                    ? formatUsageSummary(response.usage)
                    : response?.mode === 'verified_qa'
                      ? '核准 QA 直出 · 0 Token'
                      : response?.llmMode === 'offline_demo'
                        ? `${response.llmProvider} · 0 Token`
                        : '';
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
                      <article
                        onClick={() => setSelectedMessageId(msg.id)}
                        className={`cursor-pointer rounded-[20px] rounded-bl-[6px] border bg-[var(--bg-surface)] px-4 py-3.5 shadow-[var(--shadow-card)] transition sm:px-5 sm:py-4 ${
                          isInspected
                            ? 'border-[var(--accent)]/60 ring-2 ring-[var(--accent-soft)]'
                            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {/* 1-Line Compact Telemetry Brow (all deep details stay cleanly in Right Inspector) */}
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${getTonePillClass(
                                badge.tone,
                              )}`}
                            >
                              {msg.isStreaming && (
                                <span className="thinking-pulse-dot h-1.5 w-1.5 rounded-full bg-current" />
                              )}
                              <span>{msg.isStreaming ? '响应中' : badge.label}</span>
                            </span>

                            {activeFocusTopic?.title && (
                              <span className="inline-flex max-w-[200px] items-center gap-1 truncate rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                                <Target className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">{activeFocusTopic.title}</span>
                              </span>
                            )}

                            {response && response.confidence > 0 && (
                              <span className="tnum text-[11px] font-medium text-[var(--text-muted)]">
                                {Math.round(response.confidence * 100)}%
                              </span>
                            )}

                            {response && (
                              <span className="tnum text-[11px] text-[var(--text-muted)]">
                                {response.processingMs}ms
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleInspectMessage(msg.id);
                            }}
                            className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                              isInspected
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <Activity className="h-3 w-3" />
                            <span>检视链路</span>
                          </button>
                        </div>

                        {waitingEmpty ? (
                          <div className="flex items-center gap-2.5 py-1 text-[14px] text-[var(--text-muted)]">
                            <span className="thinking-pulse-dot h-2 w-2 rounded-full bg-[var(--accent)]" />
                            <span>{msg.streamStatus || '正在分析意图与检索条款…'}</span>
                          </div>
                        ) : (
                          <>
                            {/* 1. Highlights on TOP */}
                            <AnswerHighlightStrip
                              highlights={activeHighlights}
                              fallbackGuides={activeGuides}
                              onOpenVideo={handleOpenVideo}
                              onOpenMap={(mapHighlight) => setActiveMap(mapHighlight)}
                            />

                            {/* 2. Structured Text BELOW */}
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

                            {/* 3. Conditional Auxiliary Cards */}
                            <AnswerAuxiliaryBlocks
                              message={msg}
                              college={college}
                              isStudentMode={false}
                              onOpenForm={handleOpenForm}
                            />

                            {/* 4. Related Matters Capsules at BOTTOM */}
                            {!msg.isStreaming && (
                              <RelatedMattersBar
                                items={activeRelatedMatters}
                                disabled={loading}
                                onSelectPrompt={(prompt) => handleSend(prompt)}
                              />
                            )}
                          </>
                        )}
                      </article>

                      {/* Quiet 1-line Footer Timestamp + Token Telemetry */}
                      <div className="tnum flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px] text-[var(--text-muted)]">
                        <span>{msg.createdAt}</span>
                        {usageText && !msg.isStreaming && (
                          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5">
                            {usageText}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Bottom Debug Composer */}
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
                variant="debug"
              />

              {messages.length > 0 && (
                <div className="flex items-center justify-between px-1 text-[11px] text-[var(--text-muted)]">
                  <span>点选答复可切换右栏链路</span>
                  <span className="hidden sm:inline">Enter 发送 · Shift+Enter 换行</span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right Rail: AI Understanding & Scoping Inspector (yields slot cleanly to CitationPanel on desktop) */}
        {inspectorOpen && !selectedCitation && (
          <aside className="hidden h-full w-[340px] shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] xl:block">
            <DebugInspectorPanel {...inspectorProps} />
          </aside>
        )}

        {/* Mobile / Tablet Left Drawer: Scenario Rail */}
        {mobileScenarioOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="场景演示剧本"
            className="fixed inset-0 z-50 flex lg:hidden"
          >
            <div
              className="absolute inset-0 bg-[var(--backdrop-scrim)] backdrop-blur-[2px]"
              onClick={() => setMobileScenarioOpen(false)}
            />
            <div className="relative z-10 flex h-full w-[84%] max-w-[300px] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)]">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
                <span className="text-sm font-semibold text-[var(--text-primary)]">场景剧本库</span>
                <button
                  type="button"
                  onClick={() => setMobileScenarioOpen(false)}
                  aria-label="关闭剧本库"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <DebugScenarioRail
                  college={college}
                  forms={forms}
                  cohort={cohort}
                  loading={loading}
                  activeScenarioId={activeScenarioId}
                  hasMessages={messages.length > 0}
                  onRunScenario={(id, prompt, overrideCohort) =>
                    handleSend(prompt, overrideCohort, id)
                  }
                  onOpenForm={(form) => {
                    setMobileScenarioOpen(false);
                    setActiveForm({ form });
                  }}
                  onResetConversation={handleReset}
                />
              </div>
            </div>
          </div>
        )}

        {/* Mobile / Tablet Right/Bottom Sheet: AI Understanding Inspector */}
        {mobileInspectorOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="AI 理解链路检视器"
            className="fixed inset-0 z-50 flex items-end justify-end bg-[var(--backdrop-scrim)] backdrop-blur-[2px] xl:hidden"
          >
            <div className="absolute inset-0" onClick={() => setMobileInspectorOpen(false)} />
            <div className="relative z-10 flex h-[86dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)] md:h-full md:max-w-[380px] md:rounded-none md:border-t-0 md:border-l">
              <DebugInspectorPanel
                {...inspectorProps}
                onClose={() => setMobileInspectorOpen(false)}
              />
            </div>
          </div>
        )}

        {/* Policy Citation Sheet (shows match score in Debug Mode) */}
        <CitationPanel
          citation={selectedCitation}
          showScore={true}
          onClose={() => setSelectedCitation(null)}
        />

        {/* Encrypted Privacy Form (sample fill enabled when demoMode is active) */}
        <SecureFormModal
          form={activeForm?.form ?? null}
          cohort={cohort}
          demoMode={demoMode}
          onClose={() => setActiveForm(null)}
          onSubmitted={handleFormSubmitted}
        />

        {/* Video Guide Modal */}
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

        {/* Interactive Campus Map Modal */}
        <MapPreviewModal mapHighlight={activeMap} onClose={() => setActiveMap(null)} />
      </main>
    </div>
  );
};
