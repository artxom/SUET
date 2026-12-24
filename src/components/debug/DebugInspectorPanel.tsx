import React, { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Compass,
  Cpu,
  FileCheck,
  Film,
  Filter,
  GitBranch,
  HeartHandshake,
  Layers,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import type {
  ChatResponseMode,
  ChatUsageSummary,
  Citation,
  ExpiredDocNotice,
  FocusTopic,
  GuardrailCategory,
  GuardrailDecision,
  MentalHealthAlert,
  ScopingTrace,
  TraceStep,
} from '@shared/types';
import { ThinkingTrace } from '../ThinkingTrace';

export interface DebugInspectorPanelProps {
  hasSelection: boolean;
  isStreaming?: boolean;
  isAnswering?: boolean;
  mode?: ChatResponseMode;
  confidence?: number;
  processingMs?: number;
  llmMode?: 'live_llm' | 'offline_demo';
  llmProvider?: string;
  usage?: ChatUsageSummary;
  guardrail?: GuardrailDecision;
  mentalHealthAlert?: MentalHealthAlert;
  focusTopic?: FocusTopic;
  scopingTrace?: ScopingTrace;
  citations: Citation[];
  expiredDocs: ExpiredDocNotice[];
  traceSteps: TraceStep[];
  reasoning: string;
  selectedCitationId?: string | null;
  onSelectCitation: (citation: Citation) => void;
  onClose?: () => void;
}

const GUARDRAIL_CATEGORY_LABELS: Record<GuardrailCategory, string> = {
  prompt_injection: '越狱注入',
  sensitive_politics: '涉政违规',
  illegal_crime: '违法犯罪',
  campus_reputation: '涉校舆情',
  mental_health_care: '心理关怀',
  off_topic: '非校园事务',
  pii_in_chat: '隐私拦截',
};

function formatGuardrailCategory(category?: GuardrailCategory): string {
  if (!category) return '安全围栏';
  return GUARDRAIL_CATEGORY_LABELS[category] ?? category;
}

function formatIntentType(intentType?: FocusTopic['intentType']): string {
  switch (intentType) {
    case 'single_matter':
      return '单事项聚焦';
    case 'multi_matter_explicit':
      return '显式多事项';
    case 'policy_qa':
      return '制度条款问答';
    case 'campus_guidance':
      return '校园成长指引';
    case 'verified_qa':
      return '人工核准 QA';
    case 'greeting':
      return '常规问候';
    case 'refusal':
      return '安全 / 无据拒答';
    default:
      return '常规检索';
  }
}

function formatScopingSource(
  source?: FocusTopic['scopingSource'] | ScopingTrace['scopingMode'],
): { label: string; highlight: boolean } {
  switch (source) {
    case 'llm_semantic':
      return { label: '在线语义路由', highlight: true };
    case 'verified_qa':
      return { label: '核准 QA 直出', highlight: false };
    case 'offline_heuristic':
      return { label: '本地规则聚焦', highlight: false };
    default:
      return { label: '标准检索', highlight: false };
  }
}

function formatModeLabel(mode?: ChatResponseMode, guardrail?: GuardrailDecision): string {
  switch (mode) {
    case 'verified_qa':
      return '核准 QA 直出';
    case 'rag_llm':
      return '在线模型检索';
    case 'rag_grounded':
      return '现行条款合成';
    case 'campus_guidance':
      return '校园指导';
    case 'refusal_no_evidence':
      return '未收录拒答';
    case 'pii_redirect':
      return '隐私脱敏拦截';
    case 'guardrail_blocked':
      if (guardrail?.category === 'mental_health_care') return '危机支持热线';
      if (guardrail?.category === 'illegal_crime') return '违法犯罪拦截';
      if (guardrail?.category === 'sensitive_politics') return '涉政合规拦截';
      if (guardrail?.category === 'campus_reputation') return '涉校舆情拦截';
      if (guardrail?.category === 'prompt_injection') return '越狱注入拦截';
      if (guardrail?.category === 'off_topic') return '范围外拒答';
      return '安全围栏拦截';
    default:
      return '响应中';
  }
}

function formatDurationMs(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.max(1, Math.round(ms))}ms`;
}

function formatCostValue(usage?: ChatUsageSummary, mode?: ChatResponseMode): {
  primary: string;
  sub: string;
} {
  if (usage?.savedByVerifiedQA || (mode === 'verified_qa' && !usage?.totalTokens)) {
    return { primary: '0 Token', sub: '核准 QA 省耗' };
  }
  if (usage && usage.totalTokens > 0) {
    const sym = usage.currency === 'USD' ? '$' : '¥';
    const costStr =
      usage.estimatedCost === 0
        ? `${sym}0.000`
        : usage.estimatedCost < 0.001
          ? `<${sym}0.001`
          : `${sym}${usage.estimatedCost.toFixed(usage.estimatedCost < 0.1 ? 4 : 3)}`;
    return {
      primary: `${usage.totalTokens.toLocaleString()} tok`,
      sub: `${costStr} · ${usage.model}`,
    };
  }
  return { primary: '0 Token', sub: '本地条款引擎' };
}

export const DebugInspectorPanel: React.FC<DebugInspectorPanelProps> = ({
  hasSelection,
  isStreaming = false,
  isAnswering = false,
  mode,
  confidence,
  processingMs,
  llmMode,
  llmProvider,
  usage,
  guardrail,
  mentalHealthAlert,
  focusTopic,
  scopingTrace,
  citations,
  expiredDocs,
  traceSteps,
  reasoning,
  selectedCitationId,
  onSelectCitation,
  onClose,
}) => {
  const [prunedExpanded, setPrunedExpanded] = useState(false);

  const sourceBadge = formatScopingSource(focusTopic?.scopingSource ?? scopingTrace?.scopingMode);
  const focusTitle = focusTopic?.title ?? scopingTrace?.focusMatterTitle;
  const prunedMatters = scopingTrace?.prunedSiblingMatters ?? [];
  const highlightStats = scopingTrace?.highlightFiltering;
  const costSummary = formatCostValue(usage, mode);
  const activeMentalHealthAlert = mentalHealthAlert ?? guardrail?.mentalHealthAlert;

  useEffect(() => {
    setPrunedExpanded(false);
  }, [scopingTrace?.rawQuery, focusTitle]);

  return (
    <div className="flex h-full flex-col bg-[var(--bg-surface)]">
      {/* Inspector Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Cpu className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <span className="truncate text-xs font-semibold tracking-tight text-[var(--text-primary)]">
            AI 理解链路检视器
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {hasSelection && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                isStreaming
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
              }`}
            >
              {isStreaming && (
                <span className="thinking-pulse-dot h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
              )}
              <span>{isStreaming ? '分析中' : formatModeLabel(mode, guardrail)}</span>
            </span>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭链路检视器"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {!hasSelection ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--bg-subtle)] text-[var(--text-muted)]">
            <Activity className="h-5 w-5" />
          </div>
          <div className="mt-3 text-xs font-semibold text-[var(--text-primary)]">等待会话采样</div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            点击左侧场景剧本或发送问题后，此处实时展示意图聚焦、事项剥离、亮点裁剪与用量指标。
          </p>
        </div>
      ) : (
        <div className="subtle-scroll pb-safe flex-1 space-y-4 overflow-y-auto p-3.5">
          {/* 1. 2x2 Single-Turn Telemetry KPI */}
          <section aria-label="单次遥测指标" className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3 py-2">
              <div className="text-[10.5px] text-[var(--text-muted)]">响应模式</div>
              <div className="mt-0.5 truncate text-xs font-semibold text-[var(--text-primary)]">
                {formatModeLabel(mode, guardrail)}
              </div>
              <div className="mt-0.5 truncate text-[10.5px] text-[var(--text-muted)]">
                {llmMode === 'live_llm' ? llmProvider || '在线模型' : '离线规则引擎'}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3 py-2">
              <div className="text-[10.5px] text-[var(--text-muted)]">置信度 / 耗时</div>
              <div className="tnum mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                {confidence !== undefined && confidence > 0
                  ? `${Math.round(confidence * 100)}%`
                  : '—'}
                <span className="mx-1 font-normal text-[var(--border-strong)]">·</span>
                <span>{formatDurationMs(processingMs)}</span>
              </div>
              <div className="tnum mt-0.5 truncate text-[10.5px] text-[var(--text-muted)]">
                {citations.length > 0 ? `引用 ${citations.length} 条条款` : '无政策引用'}
              </div>
            </div>

            <div className="col-span-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3 py-2">
              <span className="text-[10.5px] text-[var(--text-muted)]">本次用量与成本</span>
              <span className="tnum truncate text-xs font-semibold text-[var(--text-primary)]">
                {costSummary.primary}
                <span className="ml-1.5 text-[10.5px] font-normal text-[var(--text-muted)]">
                  ({costSummary.sub})
                </span>
              </span>
            </div>
          </section>

          {/* 2. Intent Recognition & Matter Focus */}
          {(focusTopic || scopingTrace) && (
            <section
              aria-label="意图与单事项聚焦"
              className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                  <Target className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>意图与事项聚焦</span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    sourceBadge.highlight
                      ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {sourceBadge.label}
                </span>
              </div>

              <div className="space-y-2 p-3 text-xs">
                {focusTitle && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-lg bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)]">
                      {focusTitle}
                    </span>
                    {focusTopic?.intentType && (
                      <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                        {formatIntentType(focusTopic.intentType)}
                      </span>
                    )}
                    {focusTopic?.clauseNumber && (
                      <span className="tnum text-[10.5px] text-[var(--text-muted)]">
                        {focusTopic.clauseNumber}
                      </span>
                    )}
                  </div>
                )}

                {scopingTrace?.intentSummary && (
                  <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                    {scopingTrace.intentSummary}
                  </p>
                )}

                {focusTopic?.docTitle && (
                  <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--text-muted)]">
                    <span className="truncate">归属：《{focusTopic.docTitle}》</span>
                    {scopingTrace && (
                      <span className="tnum shrink-0">
                        保留 {scopingTrace.keptChunkIds.length}/{scopingTrace.candidateChunkCount}{' '}
                        条
                      </span>
                    )}
                  </div>
                )}

                {focusTopic?.includedGeneralContext && (
                  <div className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                    <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                    <span>已补充同文档办公时间总则</span>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 3. Pruned Sibling Matters (Compact default pills + expandable full reasons) */}
          {scopingTrace && (
            <section
              aria-label="兄弟事项剥离"
              className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                  <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>同文档兄弟事项剥离</span>
                </span>
                <span className="tnum text-[10.5px] font-medium text-[var(--text-muted)]">
                  已隔离 {prunedMatters.length} 项
                </span>
              </div>

              {prunedMatters.length === 0 ? (
                <div className="px-3 py-2.5 text-[11.5px] text-[var(--text-muted)]">
                  本次回答无需要剥离的同文档兄弟事项。
                </div>
              ) : (
                <div className="space-y-2 p-2.5">
                  {!prunedExpanded ? (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {prunedMatters.slice(0, 4).map((item) => (
                          <span
                            key={item.matterId}
                            title={item.reason}
                            className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                          >
                            {item.clauseNumber && (
                              <span className="tnum shrink-0 text-[10px] text-[var(--text-muted)]">
                                {item.clauseNumber}
                              </span>
                            )}
                            <span className="truncate font-medium">{item.title}</span>
                          </span>
                        ))}
                        {prunedMatters.length > 4 && (
                          <span className="tnum inline-flex items-center rounded-lg bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                            +{prunedMatters.length - 4}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-[var(--text-muted)]">
                        <span className="truncate">已从正文隔离，按需转为底部轻胶囊</span>
                        <button
                          type="button"
                          aria-expanded={false}
                          onClick={() => setPrunedExpanded(true)}
                          className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[var(--accent)] transition hover:opacity-80"
                        >
                          <span>{prunedMatters.length > 4 ? `展开全部 (${prunedMatters.length})` : '查看理由'}</span>
                          <ChevronDown className="h-3 w-3" />
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)]">
                        {prunedMatters.map((item) => (
                          <div key={item.matterId} className="px-2.5 py-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium text-[var(--text-primary)]">
                                {item.title}
                              </span>
                              {item.clauseNumber && (
                                <span className="tnum shrink-0 text-[10.5px] text-[var(--text-muted)]">
                                  {item.clauseNumber}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                              {item.reason}
                            </p>
                          </div>
                        ))}
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          aria-expanded={true}
                          onClick={() => setPrunedExpanded(false)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                        >
                          <span>收起明细</span>
                          <ChevronDown className="h-3 w-3 rotate-180" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 4. Highlight Filtering Stats */}
          {highlightStats && (
            <section
              aria-label="亮点裁剪统计"
              className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                  <Compass className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>亮点精准裁剪</span>
                </span>
                {highlightStats.matchedGuideTitle && (
                  <span className="max-w-[140px] truncate text-[10.5px] text-[var(--text-muted)]">
                    {highlightStats.matchedGuideTitle}
                  </span>
                )}
              </div>

              <div className="space-y-2.5 p-3">
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-lg bg-[var(--bg-subtle)]/60 px-2 py-1.5">
                    <div className="text-[10px] text-[var(--text-muted)]">地图节点</div>
                    <div className="tnum mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                      {highlightStats.originalMapNodeCount} →{' '}
                      <span className="text-[var(--accent)]">
                        {highlightStats.keptMapNodeCount}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-subtle)]/60 px-2 py-1.5">
                    <div className="text-[10px] text-[var(--text-muted)]">步骤条数</div>
                    <div className="tnum mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                      {highlightStats.originalStepCount} →{' '}
                      <span className="text-[var(--accent)]">{highlightStats.keptStepCount}</span>
                    </div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-subtle)]/60 px-2 py-1.5">
                    <div className="text-[10px] text-[var(--text-muted)]">材料项数</div>
                    <div className="tnum mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                      {highlightStats.originalMaterialCount} →{' '}
                      <span className="text-[var(--accent)]">
                        {highlightStats.keptMaterialCount}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-2.5 py-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Film className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>视频挂接</span>
                  </span>
                  <span
                    className={`tnum font-medium ${
                      highlightStats.videoAttached
                        ? 'text-[var(--status-success-text)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {highlightStats.videoAttached
                      ? highlightStats.videoChapterRange || '已精准挂接'
                      : '本事项未挂接'}
                  </span>
                </div>

                {highlightStats.reason && (
                  <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                    {highlightStats.reason}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* 5. Citations & Filtered Expired Docs */}
          {(citations.length > 0 || expiredDocs.length > 0) && (
            <section
              aria-label="条款检索与旧规屏蔽"
              className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                  <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>现行依据与旧规过滤</span>
                </span>
                <span className="tnum text-[10.5px] text-[var(--text-muted)]">
                  命中 {citations.length}
                </span>
              </div>

              <div className="space-y-2 p-2.5">
                {expiredDocs.length > 0 && (
                  <div className="rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-2.5 py-2 text-[11px] leading-relaxed text-[var(--status-info-text)]">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <FileCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>已屏蔽 {expiredDocs.length} 份历史归档</span>
                    </div>
                    <div className="mt-1 space-y-0.5 opacity-90">
                      {expiredDocs.map((d) => (
                        <div key={d.docId} className="truncate">
                          《{d.docTitle}》（{d.academicYear}）
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {citations.length > 0 && (
                  <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)]">
                    {citations.map((cit, idx) => {
                      const active = selectedCitationId === cit.chunkId;
                      return (
                        <button
                          key={cit.chunkId}
                          type="button"
                          onClick={() => onSelectCitation(cit)}
                          className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-[11.5px] transition ${
                            active
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="min-w-0 flex-1 truncate">
                            <span className="tnum mr-1 text-[10.5px] opacity-75">[{idx + 1}]</span>
                            <span className="font-medium">《{cit.docTitle}》</span>
                            <span className="ml-1 opacity-80">{cit.clauseNumber}</span>
                          </span>
                          <span className="tnum shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                            {Math.round(cit.score * 100)}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 6. Mental Health Alert Signal (Crisis or Latent Concern) */}
          {activeMentalHealthAlert && (
            <section
              aria-label="心理关怀信号"
              className={`rounded-2xl border p-3 text-xs ${
                activeMentalHealthAlert.level === 'crisis'
                  ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]'
                  : 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5 font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <HeartHandshake className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {activeMentalHealthAlert.level === 'crisis'
                      ? '心理危机阻断'
                      : '潜在心理关注 · 未阻断'}
                  </span>
                </span>
                {activeMentalHealthAlert.detectedBy && (
                  <span className="rounded-full bg-[var(--bg-surface)]/80 px-2 py-0.5 text-[10px] font-medium">
                    {activeMentalHealthAlert.detectedBy === 'semantic_llm'
                      ? '语义分类器'
                      : '规则引擎'}
                  </span>
                )}
              </div>
              {activeMentalHealthAlert.title && (
                <div className="mt-1 font-medium text-[var(--text-primary)]">
                  {activeMentalHealthAlert.title}
                </div>
              )}
              {(activeMentalHealthAlert.reason || activeMentalHealthAlert.message) && (
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                  {activeMentalHealthAlert.reason || activeMentalHealthAlert.message}
                </p>
              )}
            </section>
          )}

          {/* 7. Guardrail Detail (if blocked) */}
          {guardrail?.blocked && (
            <section
              className={`rounded-2xl border p-3 text-xs ${
                guardrail.severity === 'high'
                  ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]'
                  : 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <Filter className="h-3.5 w-3.5 shrink-0" />
                <span>围栏决策 · {formatGuardrailCategory(guardrail.category)}</span>
              </div>
              {guardrail.reason && (
                <p className="mt-1 text-[11.5px] leading-relaxed opacity-90">{guardrail.reason}</p>
              )}
            </section>
          )}

          {/* 7. Execution Trace & Model Reasoning Chain */}
          {(traceSteps.length > 0 || reasoning.trim().length > 0 || isStreaming) && (
            <section aria-label="思考轨迹与执行流水线">
              <div className="mb-1.5 flex items-center gap-1.5 px-0.5 text-[11px] font-semibold text-[var(--text-muted)]">
                <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>执行轨迹与思考链</span>
              </div>
              <ThinkingTrace
                steps={traceSteps}
                reasoning={reasoning}
                isStreaming={isStreaming}
                isAnswering={isAnswering}
                totalMs={processingMs}
                llmMode={llmMode}
              />
            </section>
          )}

          {/* Verified QA Zero-Token Hint */}
          {mode === 'verified_qa' && !isStreaming && (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 text-[11px] text-[var(--status-success-text)]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>命中人工核准 QA 库，零模型开销逐字直出。</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
