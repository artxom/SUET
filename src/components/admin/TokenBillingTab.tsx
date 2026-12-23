import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Coins,
  Cpu,
  RefreshCw,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import type { LlmUsageRecord, LlmUsageScene, LlmUsageStats } from '@shared/types';
import { fetchLlmUsage, resetLlmUsage } from '../../api/client';
import { formatDateTime, formatFullDateTime } from '../../utils/theme';
import { ConfirmDialog } from './ConfirmDialog';

interface TokenBillingTabProps {
  initialStats: LlmUsageStats | null;
  onStatsChange?: (stats: LlmUsageStats, syncBootstrap?: boolean) => void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

const SCENE_LABELS: Record<LlmUsageScene, string> = {
  student_chat: '学生问答',
  guide_generation: 'AI 导览生成',
  connectivity_test: '连通测试',
};

const MODE_META: Record<
  LlmUsageRecord['mode'],
  { label: string; cls: string }
> = {
  live_llm: {
    label: '在线模型',
    cls: 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]',
  },
  verified_qa_bypass: {
    label: '核准直出',
    cls: 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]',
  },
  offline_fallback: {
    label: '离线降级',
    cls: 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]',
  },
  guardrail_blocked: {
    label: '安全拦截',
    cls: 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]',
  },
};

function currencySymbol(currency: 'CNY' | 'USD'): string {
  return currency === 'USD' ? '$' : '¥';
}

function formatCompactTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  return value.toLocaleString();
}

function formatCost(value: number, currency: 'CNY' | 'USD'): string {
  const sym = currencySymbol(currency);
  if (!Number.isFinite(value) || value <= 0) return `${sym}0.00`;
  if (value < 0.01) return `${sym}${value.toFixed(4)}`;
  if (value < 10) return `${sym}${value.toFixed(3)}`;
  return `${sym}${value.toFixed(2)}`;
}

function shortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length >= 3) return `${parts[1]}-${parts[2]}`;
  return dateStr;
}

const BAR_COLORS = [
  'bg-[var(--accent)]',
  'bg-[var(--status-privacy-text)]',
  'bg-[var(--status-info-text)]',
  'bg-[var(--status-success-text)]',
];

export const TokenBillingTab: React.FC<TokenBillingTabProps> = ({
  initialStats,
  onStatsChange,
  onToast,
}) => {
  const [stats, setStats] = useState<LlmUsageStats | null>(initialStats);
  const [loading, setLoading] = useState(false);
  const [chartMetric, setChartMetric] = useState<'tokens' | 'cost'>('tokens');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [sceneFilter, setSceneFilter] = useState<'all' | LlmUsageScene>('all');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (initialStats) {
      setStats(initialStats);
    }
  }, [initialStats]);

  const loadUsage = useCallback(
    async (silent = false) => {
      setLoading(true);
      try {
        const res = await fetchLlmUsage();
        setStats(res.stats);
        onStatsChange?.(res.stats, !silent);
      } catch (err) {
        if (!silent) {
          onToast(err instanceof Error ? err.message : '用量数据加载失败', 'error');
        }
      } finally {
        setLoading(false);
      }
    },
    [onStatsChange, onToast]
  );

  useEffect(() => {
    loadUsage(true);
  }, [loadUsage]);

  const handleConfirmReset = async () => {
    setResetting(true);
    try {
      const res = await resetLlmUsage();
      setStats(res.stats);
      onStatsChange?.(res.stats, true);
      setConfirmResetOpen(false);
      onToast('Token 用量与计费统计已清空');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '清空统计失败', 'error');
    } finally {
      setResetting(false);
    }
  };

  const dailyPoints = useMemo(() => (stats?.dailyTrend ?? []).slice(-14), [stats]);

  const chartMax = useMemo(() => {
    const maxVal = dailyPoints.reduce(
      (acc, p) => Math.max(acc, chartMetric === 'tokens' ? p.totalTokens : p.estimatedCost),
      0
    );
    return maxVal > 0 ? maxVal : 1;
  }, [dailyPoints, chartMetric]);

  const sortedModels = useMemo(
    () => [...(stats?.byModel ?? [])].sort((a, b) => b.totalTokens - a.totalTokens),
    [stats]
  );

  const filteredRecords = useMemo(() => {
    const records = stats?.recentRecords ?? [];
    if (sceneFilter === 'all') return records;
    return records.filter((r) => r.scene === sceneFilter);
  }, [stats, sceneFilter]);

  if (!stats) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-xs text-[var(--text-muted)]">
        正在加载 Token 用量与计费数据...
      </div>
    );
  }

  const currency = stats.currency;
  const sym = currencySymbol(currency);
  const budgetLimit = stats.monthlyBudgetLimit ?? 0;
  const budgetPct =
    budgetLimit > 0 ? Math.max(0, (stats.monthEstimatedCost / budgetLimit) * 100) : 0;
  const budgetWarn = budgetLimit > 0 && budgetPct >= 80 && budgetPct < 100 && !stats.budgetExceeded;
  const budgetAlert = budgetLimit > 0 && (budgetPct >= 100 || stats.budgetExceeded);

  const hoveredPoint =
    hoveredIdx !== null && dailyPoints[hoveredIdx] ? dailyPoints[hoveredIdx] : null;
  const hasAnyDailyValue = dailyPoints.some((p) =>
    chartMetric === 'tokens' ? p.totalTokens > 0 : p.estimatedCost > 0
  );

  const totalModelTokens = sortedModels.reduce((sum, item) => sum + item.totalTokens, 0);

  return (
    <>
      <div className="space-y-4">
        {/* Core 4-Card KPI Strip */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
              <span>累计消耗 Token</span>
              <Cpu className="h-3.5 w-3.5 text-[var(--accent)]" />
            </div>
            <div className="tnum mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {stats.totalTokens.toLocaleString()}
            </div>
            <div className="tnum mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-muted)]">
              <span>输入 {formatCompactTokens(stats.totalInputTokens)}</span>
              <span>输出 {formatCompactTokens(stats.totalOutputTokens)}</span>
              <span>思考 {formatCompactTokens(stats.totalReasoningTokens)}</span>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
              <span>累计预估费用</span>
              <Coins className="h-3.5 w-3.5 text-[var(--accent)]" />
            </div>
            <div className="tnum mt-1.5 text-2xl font-semibold tracking-tight text-[var(--accent)]">
              {formatCost(stats.totalEstimatedCost, currency)}
            </div>
            <div className="tnum mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>本月 {formatCost(stats.monthEstimatedCost, currency)}</span>
              <span>均耗 {Math.round(stats.avgLatencyMs)}ms</span>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
              <span>今日消耗</span>
              <Zap className="h-3.5 w-3.5 text-[var(--status-info-text)]" />
            </div>
            <div className="tnum mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {stats.todayTokens.toLocaleString()}
            </div>
            <div className="tnum mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>
                {stats.todayRequests} 次（在线 {stats.todayLiveRequests}）
              </span>
              <span className="font-medium text-[var(--text-secondary)]">
                {formatCost(stats.todayEstimatedCost, currency)}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
              <span>核准直出省流</span>
              <Sparkles className="h-3.5 w-3.5 text-[var(--status-success-text)]" />
            </div>
            <div className="tnum mt-1.5 text-2xl font-semibold tracking-tight text-[var(--status-success-text)]">
              {stats.verifiedQAHits.toLocaleString()}
              <span className="ml-1 text-xs font-medium text-[var(--text-muted)]">次命中</span>
            </div>
            <div className="tnum mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>省 {formatCompactTokens(stats.estimatedSavedTokens)} Token</span>
              <span className="font-medium text-[var(--status-success-text)]">
                ≈ {formatCost(stats.estimatedSavedCost, currency)}
              </span>
            </div>
          </div>
        </div>

        {/* Monthly Budget Progress Card */}
        {budgetLimit > 0 && (
          <section
            className={`rounded-2xl border p-4 shadow-[var(--shadow-card)] ${
              budgetAlert
                ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/50'
                : budgetWarn
                  ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/50'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {(budgetAlert || budgetWarn) && (
                  <AlertTriangle
                    className={`h-4 w-4 ${
                      budgetAlert
                        ? 'text-[var(--status-danger-text)]'
                        : 'text-[var(--status-warning-text)]'
                    }`}
                  />
                )}
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  月度预算使用进度
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                    budgetAlert
                      ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]'
                      : budgetWarn
                        ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
                        : 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                  }`}
                >
                  {budgetAlert ? '已超预算' : budgetWarn ? '接近上限' : '预算正常'}
                </span>
              </div>

              <div className="tnum text-xs font-semibold text-[var(--text-primary)]">
                {formatCost(stats.monthEstimatedCost, currency)}{' '}
                <span className="font-normal text-[var(--text-muted)]">
                  / {sym}
                  {budgetLimit.toFixed(2)} ({budgetPct.toFixed(1)}%)
                </span>
              </div>
            </div>

            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  budgetAlert
                    ? 'bg-[var(--status-danger-text)]'
                    : budgetWarn
                      ? 'bg-[var(--status-warning-text)]'
                      : 'bg-[var(--accent)]'
                }`}
                style={{ width: `${Math.min(100, budgetPct)}%` }}
              />
            </div>

            {(budgetAlert || budgetWarn) && (
              <p
                className={`mt-2 text-[11px] font-medium ${
                  budgetAlert
                    ? 'text-[var(--status-danger-text)]'
                    : 'text-[var(--status-warning-text)]'
                }`}
              >
                {budgetAlert
                  ? '本月费用已触达预算上限；若在「模型接入」开启了预算保护，新对话将自动降级为离线条款检索。'
                  : '本月费用已超过预算 80%，建议关注高单价推理模型调用频次。'}
              </p>
            )}
          </section>
        )}

        {/* Charts Row: 14-Day Trend + Model Distribution */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          {/* 14-Day SVG Bar Chart */}
          <section className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)] lg:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[var(--accent)]" />
                <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                  近 14 天用量趋势
                </h4>
              </div>

              <div className="flex rounded-xl bg-[var(--bg-subtle)] p-0.5">
                <button
                  type="button"
                  onClick={() => setChartMetric('tokens')}
                  className={`rounded-[9px] px-2.5 py-1 text-[11px] font-semibold transition ${
                    chartMetric === 'tokens'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  按 Token
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('cost')}
                  className={`rounded-[9px] px-2.5 py-1 text-[11px] font-semibold transition ${
                    chartMetric === 'cost'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  按费用
                </button>
              </div>
            </div>

            {/* Interactive Hover / Active Tooltip Bar */}
            <div className="tnum mt-3 flex min-h-7 items-center justify-between rounded-xl bg-[var(--bg-subtle)]/50 px-3 py-1.5 text-[11px]">
              {hoveredPoint ? (
                <>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {hoveredPoint.date}
                  </span>
                  <div className="flex flex-wrap items-center gap-3 text-[var(--text-secondary)]">
                    <span>
                      请求 {hoveredPoint.requests}（在线 {hoveredPoint.liveRequests} / 核准{' '}
                      {hoveredPoint.verifiedQAHits}）
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {hoveredPoint.totalTokens.toLocaleString()} Token
                    </span>
                    <span className="font-semibold text-[var(--accent)]">
                      {formatCost(hoveredPoint.estimatedCost, currency)}
                    </span>
                  </div>
                </>
              ) : (
                <span className="text-[var(--text-muted)]">
                  {hasAnyDailyValue
                    ? '悬停或点选柱状条查看当日明细'
                    : '近 14 天暂无在线模型 Token 消耗'}
                </span>
              )}
            </div>

            {/* Pure SVG Responsive Chart */}
            <div className="mt-3 flex-1">
              <svg
                viewBox="0 0 560 205"
                className="h-auto w-full select-none"
                role="img"
                aria-label="近 14 天 Token 与费用趋势柱状图"
              >
                {/* Horizontal gridlines & Y ticks */}
                {[0, 0.5, 1].map((ratio) => {
                  const y = 165 - ratio * 135;
                  const val = chartMax * ratio;
                  const label =
                    !hasAnyDailyValue && ratio > 0
                      ? ''
                      : chartMetric === 'tokens'
                        ? formatCompactTokens(Math.round(val))
                        : `${sym}${val < 0.1 ? val.toFixed(3) : val.toFixed(2)}`;
                  return (
                    <g key={ratio}>
                      <line
                        x1="48"
                        y1={y}
                        x2="548"
                        y2={y}
                        stroke="var(--border-subtle)"
                        strokeDasharray={ratio === 0 ? undefined : '3 3'}
                        strokeWidth="1"
                      />
                      <text
                        x="42"
                        y={y + 3.5}
                        textAnchor="end"
                        fill="var(--text-muted)"
                        fontSize="10"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {label}
                      </text>
                    </g>
                  );
                })}

                {/* Bars */}
                {dailyPoints.map((point, idx) => {
                  const count = Math.max(dailyPoints.length, 1);
                  const plotWidth = 500;
                  const slotW = plotWidth / count;
                  const barW = Math.min(22, Math.max(10, slotW - 10));
                  const x = 48 + idx * slotW + (slotW - barW) / 2;
                  const rawValue =
                    chartMetric === 'tokens' ? point.totalTokens : point.estimatedCost;
                  const barH =
                    rawValue > 0 && hasAnyDailyValue
                      ? Math.max(4, (rawValue / chartMax) * 135)
                      : 2;
                  const y = 165 - barH;
                  const isActive = hoveredIdx === idx;
                  const showTick = idx % 2 === 0 || idx === dailyPoints.length - 1;

                  return (
                    <g
                      key={point.date}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => setHoveredIdx(isActive ? null : idx)}
                      className="cursor-pointer"
                    >
                      {/* Invisible full-height hit area */}
                      <rect
                        x={48 + idx * slotW}
                        y={20}
                        width={slotW}
                        height={165}
                        fill="transparent"
                      />
                      {isActive && (
                        <rect
                          x={x - 3}
                          y={24}
                          width={barW + 6}
                          height={141}
                          rx="6"
                          fill="var(--accent-soft)"
                        />
                      )}
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={barH}
                        rx={rawValue > 0 ? 4 : 1}
                        fill={
                          rawValue > 0
                            ? isActive
                              ? 'var(--accent-hover)'
                              : 'var(--accent)'
                            : 'var(--border-strong)'
                        }
                        opacity={rawValue > 0 ? (isActive ? 1 : 0.88) : 0.45}
                      />
                      {showTick && (
                        <text
                          x={x + barW / 2}
                          y={185}
                          textAnchor="middle"
                          fill={isActive ? 'var(--text-primary)' : 'var(--text-muted)'}
                          fontSize="10"
                          fontWeight={isActive ? 600 : 400}
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                          {shortDate(point.date)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </section>

          {/* Model Breakdown Card */}
          <section className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)] lg:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[var(--text-primary)]">按模型用量分布</h4>
              <span className="tnum text-[11px] text-[var(--text-muted)]">
                {sortedModels.length} 个模型
              </span>
            </div>

            {sortedModels.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-xs text-[var(--text-muted)]">
                <Cpu className="mb-2 h-7 w-7 opacity-35" />
                暂无在线模型调用分布
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {sortedModels.map((item, idx) => {
                  const share =
                    totalModelTokens > 0 ? (item.totalTokens / totalModelTokens) * 100 : 0;
                  const colorCls = BAR_COLORS[idx % BAR_COLORS.length];
                  return (
                    <div key={`${item.providerName}-${item.model}`} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-mono text-xs font-semibold text-[var(--text-primary)]">
                            {item.model}
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)]">
                            {item.providerName} · {item.requests} 次 · 均耗{' '}
                            {Math.round(item.avgLatencyMs)}ms
                          </div>
                        </div>
                        <div className="tnum shrink-0 text-right">
                          <div className="text-xs font-semibold text-[var(--accent)]">
                            {formatCost(item.estimatedCost, currency)}
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)]">
                            {share.toFixed(1)}%
                          </div>
                        </div>
                      </div>

                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <div
                          className={`h-full rounded-full ${colorCls}`}
                          style={{ width: `${Math.max(4, share)}%` }}
                        />
                      </div>

                      <div className="tnum flex flex-wrap gap-x-2.5 text-[10.5px] text-[var(--text-muted)]">
                        <span>总计 {item.totalTokens.toLocaleString()}</span>
                        <span>输入 {formatCompactTokens(item.inputTokens)}</span>
                        <span>输出 {formatCompactTokens(item.outputTokens)}</span>
                        {item.reasoningTokens > 0 && (
                          <span className="text-[var(--status-privacy-text)]">
                            思考 {formatCompactTokens(item.reasoningTokens)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Recent Call Ledger Table */}
        <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-semibold text-[var(--text-primary)]">最近调用明细</h4>
              <span className="tnum rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                {filteredRecords.length}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-xl bg-[var(--bg-subtle)] p-0.5">
                {(
                  [
                    ['all', '全部'],
                    ['student_chat', '学生问答'],
                    ['guide_generation', 'AI 导览'],
                    ['connectivity_test', '连通测试'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSceneFilter(id)}
                    className={`rounded-[9px] px-2.5 py-1 text-[11px] font-medium transition ${
                      sceneFilter === id
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => loadUsage(false)}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                刷新
              </button>
            </div>
          </div>

          {filteredRecords.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--text-muted)]">
              当前筛选条件下暂无调用明细
            </div>
          ) : (
            <div className="subtle-scroll overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 text-[11px] font-medium text-[var(--text-muted)]">
                    <th className="px-4 py-2.5">时间</th>
                    <th className="px-3 py-2.5">场景</th>
                    <th className="px-3 py-2.5">模型 / 模式</th>
                    <th className="px-3 py-2.5 text-right">输入 / 输出 / 思考</th>
                    <th className="px-3 py-2.5 text-right">预估费用</th>
                    <th className="px-3 py-2.5 text-right">耗时</th>
                    <th className="px-4 py-2.5 text-right">状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredRecords.map((rec) => {
                    const modeMeta = MODE_META[rec.mode];
                    return (
                      <tr
                        key={rec.id}
                        className="transition hover:bg-[var(--bg-subtle)]/40"
                      >
                        <td className="tnum whitespace-nowrap px-4 py-2.5 text-[var(--text-secondary)]">
                          {formatDateTime(rec.timestamp)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <span className="font-medium text-[var(--text-primary)]">
                            {SCENE_LABELS[rec.scene]}
                          </span>
                          {rec.cohort && (
                            <span className="ml-1.5 text-[10.5px] text-[var(--text-muted)]">
                              {rec.cohort}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${modeMeta.cls}`}
                            >
                              {modeMeta.label}
                            </span>
                            <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                              {rec.model}
                            </span>
                          </div>
                        </td>
                        <td className="tnum whitespace-nowrap px-3 py-2.5 text-right text-[var(--text-secondary)]">
                          <span>{rec.inputTokens.toLocaleString()}</span>
                          <span className="mx-1 text-[var(--text-muted)]">/</span>
                          <span>{rec.outputTokens.toLocaleString()}</span>
                          {rec.reasoningTokens > 0 && (
                            <>
                              <span className="mx-1 text-[var(--text-muted)]">/</span>
                              <span className="text-[var(--status-privacy-text)]">
                                {rec.reasoningTokens.toLocaleString()}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="tnum whitespace-nowrap px-3 py-2.5 text-right font-medium text-[var(--text-primary)]">
                          {formatCost(rec.estimatedCost, rec.currency)}
                        </td>
                        <td className="tnum whitespace-nowrap px-3 py-2.5 text-right text-[var(--text-muted)]">
                          {rec.latencyMs}ms
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          {rec.success ? (
                            <span className="text-[11px] font-semibold text-[var(--status-success-text)]">
                              成功
                            </span>
                          ) : (
                            <span
                              title={rec.errorMessage}
                              className="text-[11px] font-semibold text-[var(--status-danger-text)]"
                            >
                              失败
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 px-5 py-3">
            <span className="tnum text-[11px] text-[var(--text-muted)]">
              统计更新于 {formatFullDateTime(stats.updatedAt)}
            </span>

            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--status-danger-text)] transition hover:opacity-90"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空统计记录
            </button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmResetOpen}
        title="清空 Token 用量统计"
        description="将清空累计 Token、近 14 天趋势与最近调用流水台账，不影响模型接入配置与制度库。该操作不可撤销。"
        confirmLabel="确认清空"
        cancelLabel="取消"
        destructive
        busy={resetting}
        onConfirm={handleConfirmReset}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </>
  );
};
