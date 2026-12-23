import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  Compass,
  Filter,
  Layers,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Target,
} from 'lucide-react';
import type { TraceStep, TraceStepStage } from '@shared/types';

interface ThinkingTraceProps {
  steps?: TraceStep[];
  reasoning?: string;
  isStreaming?: boolean;
  isAnswering?: boolean;
  totalMs?: number;
  llmMode?: 'live_llm' | 'offline_demo';
}

function getStageIcon(stage: TraceStepStage, status: TraceStep['status']) {
  if (status === 'blocked') return ShieldAlert;
  switch (stage) {
    case 'guardrail':
      return ShieldCheck;
    case 'version_filter':
      return Filter;
    case 'intent_scoping':
      return Target;
    case 'retrieval':
      return BookOpen;
    case 'media_match':
      return Compass;
    case 'thinking':
      return Brain;
    case 'answer_organize':
      return Layers;
    case 'output_check':
    default:
      return CheckCircle2;
  }
}

function getStageMeta(stage: TraceStepStage): { tag: string; emphasized?: boolean } {
  switch (stage) {
    case 'guardrail':
      return { tag: '安全围栏' };
    case 'version_filter':
      return { tag: '版本治理' };
    case 'intent_scoping':
      return { tag: '意图聚焦', emphasized: true };
    case 'retrieval':
      return { tag: '条款检索' };
    case 'media_match':
      return { tag: '导览匹配' };
    case 'thinking':
      return { tag: '深度思考' };
    case 'answer_organize':
      return { tag: '结构编排', emphasized: true };
    case 'output_check':
    default:
      return { tag: '输出复检' };
  }
}

function formatDuration(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) return '';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.max(1, Math.round(ms))}ms`;
}

export const ThinkingTrace: React.FC<ThinkingTraceProps> = ({
  steps = [],
  reasoning = '',
  isStreaming = false,
  isAnswering = false,
  totalMs,
  llmMode,
}) => {
  const hasSteps = steps.length > 0;
  const hasReasoning = reasoning.trim().length > 0;

  const [expanded, setExpanded] = useState<boolean>(isStreaming);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const userToggledRef = useRef(false);
  const startTimeRef = useRef<number>(Date.now());
  const reasoningBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isStreaming) return;
    startTimeRef.current = Date.now();
    setElapsedSec(0);
    const timer = window.setInterval(() => {
      setElapsedSec((Date.now() - startTimeRef.current) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [isStreaming]);

  useEffect(() => {
    if (userToggledRef.current) return;
    if (isStreaming) {
      setExpanded(true);
    } else if (hasSteps || hasReasoning) {
      setExpanded(false);
    }
  }, [isStreaming, hasSteps, hasReasoning]);

  useEffect(() => {
    if (isStreaming && expanded && reasoningBoxRef.current) {
      reasoningBoxRef.current.scrollTop = reasoningBoxRef.current.scrollHeight;
    }
  }, [reasoning, isStreaming, expanded]);

  if (!hasSteps && !hasReasoning && !isStreaming) {
    return null;
  }

  const runningStep = steps.find((s) => s.status === 'running');
  const hasBlocked = steps.some((s) => s.status === 'blocked');
  const hasWarning = steps.some((s) => s.status === 'warning');
  const isActivelyReasoning =
    isStreaming && (runningStep?.stage === 'thinking' || (hasReasoning && !isAnswering));

  const headerTitle = isStreaming
    ? isActivelyReasoning
      ? `深度思考中 · ${elapsedSec.toFixed(1)}s`
      : runningStep?.label || `正在检索与校验 · ${elapsedSec.toFixed(1)}s`
    : hasBlocked
      ? '安全围栏已触发拦截'
      : hasReasoning
        ? '深度思考与合规溯源'
        : '合规检索轨迹';

  const summaryTime =
    !isStreaming && totalMs !== undefined
      ? formatDuration(totalMs)
      : !isStreaming && steps.length > 0
        ? formatDuration(steps.reduce((acc, s) => acc + (s.durationMs ?? 0), 0))
        : '';

  const toggleExpand = () => {
    userToggledRef.current = true;
    setExpanded((prev) => !prev);
  };

  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={toggleExpand}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-[var(--bg-hover)]/60"
      >
        <div className="flex min-w-0 items-center gap-2">
          {isStreaming ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
          ) : hasBlocked ? (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--status-danger-text)]" />
          ) : hasWarning ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--status-warning-text)]" />
          ) : (
            <Brain className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
          )}

          <span className="tnum truncate text-xs font-medium text-[var(--text-primary)]">
            {headerTitle}
          </span>

          {!isStreaming && hasSteps && (
            <span className="tnum hidden rounded-md bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] sm:inline-flex">
              {steps.length} 步
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {summaryTime && (
            <span className="tnum text-[11px] text-[var(--text-muted)]">{summaryTime}</span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-200 ${
              expanded ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {expanded && (
        <div className="border-t border-[var(--border-subtle)] px-3 py-2.5">
          {hasSteps && (
            <ol className="space-y-1.5">
              {steps.map((step, index) => {
                const Icon = getStageIcon(step.stage, step.status);
                const stageMeta = getStageMeta(step.stage);
                const isLast = index === steps.length - 1;
                const statusColor =
                  step.status === 'running'
                    ? 'text-[var(--accent)]'
                    : step.status === 'done'
                      ? stageMeta.emphasized
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--status-success-text)]'
                      : step.status === 'warning'
                        ? 'text-[var(--status-warning-text)]'
                        : 'text-[var(--status-danger-text)]';

                const dotColor =
                  step.status === 'running'
                    ? 'bg-[var(--accent)]'
                    : step.status === 'done'
                      ? stageMeta.emphasized
                        ? 'bg-[var(--accent)]'
                        : 'bg-[var(--status-success-text)]'
                      : step.status === 'warning'
                        ? 'bg-[var(--status-warning-text)]'
                        : 'bg-[var(--status-danger-text)]';

                const displayLabel = step.label || stageMeta.tag;
                const showStagePill =
                  stageMeta.emphasized || !displayLabel.includes(stageMeta.tag);

                return (
                  <li key={step.id} className="relative flex items-start gap-2.5 text-xs">
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className="absolute top-4 bottom-[-6px] left-[7px] w-px bg-[var(--border-subtle)]"
                      />
                    )}

                    <span className="relative z-10 mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      {step.status === 'running' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                      ) : (
                        <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md ${
                              stageMeta.emphasized && step.status !== 'blocked'
                                ? 'bg-[var(--accent-soft)]'
                                : 'bg-transparent'
                            }`}
                          >
                            <Icon className={`h-3 w-3 shrink-0 ${statusColor}`} />
                          </span>
                          <span className="truncate font-medium text-[var(--text-primary)]">
                            {displayLabel}
                          </span>
                          {showStagePill && (
                            <span
                              className={`hidden shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium sm:inline-flex ${
                                stageMeta.emphasized
                                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                              }`}
                            >
                              {stageMeta.tag}
                            </span>
                          )}
                        </div>
                        {step.durationMs !== undefined && (
                          <span className="tnum shrink-0 text-[10.5px] text-[var(--text-muted)]">
                            {formatDuration(step.durationMs)}
                          </span>
                        )}
                      </div>
                      {step.detail && (
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                          {step.detail}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {hasReasoning && (
            <div
              className={
                hasSteps ? 'mt-2.5 border-t border-[var(--border-subtle)] pt-2.5' : ''
              }
            >
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                  <span>{llmMode === 'offline_demo' ? '条款推理依据' : '模型思考链'}</span>
                </span>
                <span className="tnum text-[10.5px]">{reasoning.length} 字</span>
              </div>
              <div
                ref={reasoningBoxRef}
                className="subtle-scroll max-h-52 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[12px] leading-relaxed text-[var(--text-muted)]"
              >
                {reasoning}
                {isActivelyReasoning && <span className="streaming-cursor" aria-hidden="true" />}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
