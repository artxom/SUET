import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Clapperboard,
  Cpu,
  FileText,
  Lock,
  RefreshCw,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import type {
  AuditLogEntry,
  CampusProcessGuide,
  CollegeConfig,
  FormSubmissionRecord,
  LlmAdminConfig,
  LlmProviderPreset,
  LlmUsageStats,
  PolicyDocument,
  SystemStatus,
  VerifiedQA,
} from '@shared/types';
import {
  fetchAuditLogs,
  fetchFormSubmissions,
  fetchGuides,
  fetchLlmConfig,
  fetchLlmUsage,
  fetchPolicies,
  fetchVerifiedQAs,
} from '../api/client';
import { PolicyGovernanceTab } from './admin/PolicyGovernanceTab';
import { MediaGuidesTab } from './admin/MediaGuidesTab';
import { LlmConfigTab } from './admin/LlmConfigTab';
import { TokenBillingTab } from './admin/TokenBillingTab';
import { VerifiedQATab } from './admin/VerifiedQATab';
import { AuditLogsTab } from './admin/AuditLogsTab';
import { FormLedgerTab } from './admin/FormLedgerTab';
import { CollegeSettingsTab } from './admin/CollegeSettingsTab';

interface AdminWorkbenchProps {
  college: CollegeConfig;
  status: SystemStatus;
  demoMode: boolean;
  onDataUpdated: () => void;
  onCollegeUpdated: (college: CollegeConfig) => void;
}

type AdminTab =
  | 'policies'
  | 'guides'
  | 'llm'
  | 'billing'
  | 'qas'
  | 'audit'
  | 'forms'
  | 'settings';

function formatCompactTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 10_000) return `${(tokens / 1_000).toFixed(1)}K`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(2)}K`;
  return tokens.toLocaleString();
}

function formatKpiCost(cost: number, currency: 'CNY' | 'USD'): string {
  const sym = currency === 'USD' ? '$' : '¥';
  if (!Number.isFinite(cost) || cost <= 0) return `${sym}0.00`;
  if (cost < 0.01) return `${sym}${cost.toFixed(4)}`;
  return `${sym}${cost.toFixed(2)}`;
}

export const AdminWorkbench: React.FC<AdminWorkbenchProps> = ({
  college,
  status,
  demoMode,
  onDataUpdated,
  onCollegeUpdated,
}) => {
  const [tab, setTab] = useState<AdminTab>('policies');
  const [policies, setPolicies] = useState<PolicyDocument[]>([]);
  const [guides, setGuides] = useState<CampusProcessGuide[]>([]);
  const [qas, setQas] = useState<VerifiedQA[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [submissions, setSubmissions] = useState<FormSubmissionRecord[]>([]);
  const [llmConfig, setLlmConfig] = useState<LlmAdminConfig | null>(null);
  const [llmPresets, setLlmPresets] = useState<LlmProviderPreset[]>([]);
  const [llmUsage, setLlmUsage] = useState<LlmUsageStats | null>(null);

  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, gRes, llmRes, usageRes, qRes, aRes, sRes] = await Promise.allSettled([
        fetchPolicies(),
        fetchGuides(),
        fetchLlmConfig(),
        fetchLlmUsage(),
        fetchVerifiedQAs(),
        fetchAuditLogs(),
        fetchFormSubmissions(),
      ]);

      let firstErr: string | null = null;
      const captureErr = (r: PromiseSettledResult<unknown>) => {
        if (r.status === 'rejected' && !firstErr) {
          firstErr = r.reason instanceof Error ? r.reason.message : '部分后台数据加载失败';
        }
      };

      if (pRes.status === 'fulfilled') setPolicies(pRes.value.policies);
      else captureErr(pRes);

      if (gRes.status === 'fulfilled') setGuides(gRes.value.guides);
      else captureErr(gRes);

      if (llmRes.status === 'fulfilled') {
        setLlmConfig(llmRes.value.config);
        setLlmPresets(llmRes.value.presets);
      } else {
        captureErr(llmRes);
      }

      if (usageRes.status === 'fulfilled') setLlmUsage(usageRes.value.stats);
      else captureErr(usageRes);

      if (qRes.status === 'fulfilled') setQas(qRes.value.verifiedQAs);
      else captureErr(qRes);

      if (aRes.status === 'fulfilled') setAuditLogs(aRes.value.logs);
      else captureErr(aRes);

      if (sRes.status === 'fulfilled') setSubmissions(sRes.value.submissions);
      else captureErr(sRes);

      if (firstErr) {
        showToast(firstErr, 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const handleRefreshAll = useCallback(async () => {
    await loadAll();
    onDataUpdated();
  }, [loadAll, onDataUpdated]);

  const handleLlmConfigUpdated = useCallback(
    async (nextConfig: LlmAdminConfig) => {
      setLlmConfig(nextConfig);
      onDataUpdated();
      try {
        const usageRes = await fetchLlmUsage();
        setLlmUsage(usageRes.stats);
      } catch {
        // Ignore non-blocking refresh error
      }
    },
    [onDataUpdated]
  );

  const handleUsageChange = useCallback(
    (nextStats: LlmUsageStats, syncBootstrap = false) => {
      setLlmUsage(nextStats);
      if (syncBootstrap) {
        onDataUpdated();
      }
    },
    [onDataUpdated]
  );

  const handleUsageRefresh = useCallback(async () => {
    try {
      const usageRes = await fetchLlmUsage();
      setLlmUsage(usageRes.stats);
      onDataUpdated();
    } catch {
      // Ignore non-blocking refresh error
    }
  }, [onDataUpdated]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const guideCount = guides.length > 0 ? guides.length : (status.stats.guideCount ?? 0);
  const videoGuideCount =
    guides.length > 0
      ? guides.filter((g) => Boolean(g.video)).length
      : (status.stats.videoGuideCount ?? 0);
  const totalTokens = llmUsage?.totalTokens ?? status.stats.totalTokensUsed ?? 0;
  const totalCost = llmUsage?.totalEstimatedCost ?? status.stats.totalEstimatedCost ?? 0;
  const billingCurrency = llmUsage?.currency ?? status.stats.billingCurrency ?? 'CNY';
  const llmOnline = llmConfig
    ? llmConfig.enabled && llmConfig.hasApiKey
    : status.llmMode === 'live_llm';

  const kpiItems: Array<{
    label: string;
    value: string | number;
    sub?: string;
    tone: string;
    targetTab: AdminTab;
  }> = [
    {
      label: '现行制度',
      value: status.stats.activeDocs,
      sub: `归档 ${status.stats.archivedDocs}`,
      tone: 'text-[var(--accent)]',
      targetTab: 'policies',
    },
    {
      label: '导览 / 视频',
      value: `${guideCount} / ${videoGuideCount}`,
      sub: '办事导览资产',
      tone: 'text-[var(--status-info-text)]',
      targetTab: 'guides',
    },
    {
      label: '安全拦截',
      value: status.stats.auditBlockedCount,
      sub: `台账 ${status.stats.formSubmissionCount}`,
      tone: 'text-[var(--status-danger-text)]',
      targetTab: 'audit',
    },
    {
      label: '累计 Token',
      value: formatCompactTokens(totalTokens),
      sub: '点击查看计费',
      tone: 'text-[var(--text-primary)]',
      targetTab: 'billing',
    },
    {
      label: '预估费用',
      value: formatKpiCost(totalCost, billingCurrency),
      sub: billingCurrency === 'USD' ? '美元计价' : '人民币计价',
      tone: 'text-[var(--status-success-text)]',
      targetTab: 'billing',
    },
  ];

  const tabs: Array<{
    id: AdminTab;
    label: string;
    count?: number;
    statusDot?: 'online' | 'offline';
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'policies', label: '制度版本', icon: FileText },
    { id: 'guides', label: '视频导览', count: guideCount, icon: Clapperboard },
    {
      id: 'llm',
      label: '模型接入',
      statusDot: llmOnline ? 'online' : 'offline',
      icon: Cpu,
    },
    { id: 'billing', label: '用量计费', icon: BarChart3 },
    { id: 'qas', label: '校准 QA', icon: CheckCircle2 },
    { id: 'audit', label: '安全审计', count: auditLogs.length, icon: ShieldAlert },
    { id: 'forms', label: '隐私台账', count: submissions.length, icon: Lock },
    { id: 'settings', label: '学院设置', icon: Settings },
  ];

  return (
    <div className="subtle-scroll pb-safe flex-1 overflow-y-auto bg-[var(--bg-canvas)] p-3 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Non-blocking Toast */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed right-4 bottom-6 z-50 max-w-sm rounded-xl border px-4 py-2.5 text-xs font-medium shadow-[var(--shadow-elevated)] ${
              toast.tone === 'error'
                ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
            }`}
          >
            {toast.message}
          </div>
        )}

        {/* Compact tabular-nums KPI Strip */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          {kpiItems.map((item, idx) => (
            <button
              key={item.label}
              type="button"
              onClick={() => setTab(item.targetTab)}
              className={`group rounded-2xl border bg-[var(--bg-surface)] px-4 py-3 text-left shadow-[var(--shadow-card)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] ${
                tab === item.targetTab
                  ? 'border-[var(--accent)]/50'
                  : 'border-[var(--border-subtle)]'
              } ${idx === kpiItems.length - 1 ? 'col-span-2 sm:col-span-1' : ''}`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                <span>{item.label}</span>
              </div>
              <div className={`tnum mt-1 text-2xl font-semibold tracking-tight ${item.tone}`}>
                {item.value}
              </div>
              {item.sub && (
                <div className="tnum mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                  {item.sub}
                </div>
              )}
            </button>
          ))}
        </div>

        {/* Clean 2-4 char Tabs + Refresh */}
        <div className="flex items-center gap-2">
          <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-text)] shadow-[var(--shadow-card)]'
                      : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                  {item.statusDot && (
                    <span
                      aria-label={item.statusDot === 'online' ? '在线' : '离线'}
                      className={`h-2 w-2 rounded-full ${
                        item.statusDot === 'online'
                          ? active
                            ? 'bg-emerald-300'
                            : 'bg-[var(--status-success-text)]'
                          : active
                            ? 'bg-white/45'
                            : 'bg-[var(--border-strong)]'
                      }`}
                    />
                  )}
                  {typeof item.count === 'number' && (
                    <span
                      className={`tnum rounded-full px-1.5 py-0.5 text-[10.5px] leading-none ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleRefreshAll}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </div>

        {/* Tab Views */}
        {tab === 'policies' && (
          <PolicyGovernanceTab
            college={college}
            policies={policies}
            demoMode={demoMode}
            onRefresh={handleRefreshAll}
            onToast={showToast}
          />
        )}

        {tab === 'guides' && (
          <MediaGuidesTab
            college={college}
            guides={guides}
            policies={policies}
            onRefresh={handleRefreshAll}
            onToast={showToast}
          />
        )}

        {tab === 'llm' && (
          <LlmConfigTab
            config={llmConfig}
            presets={llmPresets}
            onUpdated={handleLlmConfigUpdated}
            onUsageRefresh={handleUsageRefresh}
            onToast={showToast}
          />
        )}

        {tab === 'billing' && (
          <TokenBillingTab
            initialStats={llmUsage}
            onStatsChange={handleUsageChange}
            onToast={showToast}
          />
        )}

        {tab === 'qas' && (
          <VerifiedQATab qas={qas} onRefresh={handleRefreshAll} onToast={showToast} />
        )}

        {tab === 'audit' && <AuditLogsTab logs={auditLogs} />}

        {tab === 'forms' && <FormLedgerTab submissions={submissions} />}

        {tab === 'settings' && (
          <CollegeSettingsTab
            college={college}
            status={status}
            onCollegeUpdated={onCollegeUpdated}
            onRefresh={handleRefreshAll}
            onToast={showToast}
            onOpenLlmConfig={() => setTab('llm')}
          />
        )}
      </div>
    </div>
  );
};
