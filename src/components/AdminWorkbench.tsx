import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Clapperboard,
  Cpu,
  FileText,
  Home,
  Lock,
  LogOut,
  Monitor,
  PanelLeft,
  RefreshCw,
  Settings,
  ShieldAlert,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import type {
  AuditLogEntry,
  CampusProcessGuide,
  CollegeConfig,
  FormSubmissionRecord,
  LlmAdminConfig,
  LlmPricingCatalogStatus,
  LlmProviderPreset,
  LlmUsageStats,
  MediaStorageAdminConfig,
  MediaStoragePreset,
  PolicyDocument,
  SystemStatus,
  VerifiedQA,
} from '@shared/types';
import {
  ApiError,
  fetchAdminAuthStatus,
  fetchAuditLogs,
  fetchFormSubmissions,
  fetchGuides,
  fetchLlmConfig,
  fetchLlmUsage,
  fetchMediaStorageConfig,
  fetchPolicies,
  fetchVerifiedQAs,
  loginAdmin,
  logoutAdmin,
} from '../api/client';
import type { ThemeMode } from '../utils/theme';
import { PolicyGovernanceTab } from './admin/PolicyGovernanceTab';
import { MediaGuidesTab } from './admin/MediaGuidesTab';
import { LlmConfigTab } from './admin/LlmConfigTab';
import { TokenBillingTab } from './admin/TokenBillingTab';
import { VerifiedQATab } from './admin/VerifiedQATab';
import { AuditLogsTab } from './admin/AuditLogsTab';
import { FormLedgerTab } from './admin/FormLedgerTab';
import { CollegeSettingsTab } from './admin/CollegeSettingsTab';
import { isSuepUniversity, SuepCrest, SuepMonogram } from './brand/SuepBrandGraphics';

export interface AdminWorkbenchProps {
  college: CollegeConfig;
  status: SystemStatus;
  demoMode: boolean;
  onDataUpdated: () => void;
  onCollegeUpdated: (college: CollegeConfig) => void;
  onNavigate?: (view: 'home' | 'student' | 'debug' | 'admin') => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

type AdminTab =
  | 'policies'
  | 'guides'
  | 'qas'
  | 'llm'
  | 'billing'
  | 'audit'
  | 'forms'
  | 'settings';

interface NavItemConfig {
  id: AdminTab;
  label: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
  statusDot?: 'online' | 'offline';
}

interface NavGroupConfig {
  heading: string;
  items: NavItemConfig[];
}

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
  onNavigate,
  theme = 'red',
  onToggleTheme,
}) => {
  const [tab, setTab] = useState<AdminTab>('policies');
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Optional Admin Access Gate (active when ADMIN_PASSWORD is configured)
  const [authChecked, setAuthChecked] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const [policies, setPolicies] = useState<PolicyDocument[]>([]);
  const [guides, setGuides] = useState<CampusProcessGuide[]>([]);
  const [qas, setQas] = useState<VerifiedQA[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [submissions, setSubmissions] = useState<FormSubmissionRecord[]>([]);
  const [llmConfig, setLlmConfig] = useState<LlmAdminConfig | null>(null);
  const [llmPresets, setLlmPresets] = useState<LlmProviderPreset[]>([]);
  const [pricingCatalog, setPricingCatalog] = useState<LlmPricingCatalogStatus | null>(null);
  const [llmUsage, setLlmUsage] = useState<LlmUsageStats | null>(null);
  const [mediaStorageConfig, setMediaStorageConfig] = useState<MediaStorageAdminConfig | null>(
    null
  );
  const [mediaStoragePresets, setMediaStoragePresets] = useState<MediaStoragePreset[]>([]);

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

  useEffect(() => {
    if (!drawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drawerOpen]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, gRes, llmRes, usageRes, mediaStorageRes, qRes, aRes, sRes] =
        await Promise.allSettled([
          fetchPolicies(),
          fetchGuides(),
          fetchLlmConfig(),
          fetchLlmUsage(),
          fetchMediaStorageConfig(),
          fetchVerifiedQAs(),
          fetchAuditLogs(),
          fetchFormSubmissions(),
        ]);

      const authRequired = [pRes, gRes, llmRes, usageRes, mediaStorageRes, qRes, aRes, sRes].some(
        (r) =>
          r.status === 'rejected' &&
          r.reason instanceof ApiError &&
          r.reason.status === 401
      );
      if (authRequired) {
        setAuthEnabled(true);
        setAuthenticated(false);
        return;
      }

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
        if (llmRes.value.pricingCatalog) {
          setPricingCatalog(llmRes.value.pricingCatalog);
        }
      } else {
        captureErr(llmRes);
      }

      if (usageRes.status === 'fulfilled') setLlmUsage(usageRes.value.stats);
      else captureErr(usageRes);

      if (mediaStorageRes.status === 'fulfilled') {
        setMediaStorageConfig(mediaStorageRes.value.config);
        setMediaStoragePresets(mediaStorageRes.value.presets);
      } else {
        captureErr(mediaStorageRes);
      }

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

  const handleMediaStorageUpdated = useCallback(
    async (nextConfig: MediaStorageAdminConfig) => {
      setMediaStorageConfig(nextConfig);
      onDataUpdated();
    },
    [onDataUpdated]
  );

  useEffect(() => {
    let active = true;
    fetchAdminAuthStatus()
      .then((res) => {
        if (!active) return;
        setAuthEnabled(res.enabled);
        setAuthenticated(res.authenticated);
        setAuthChecked(true);
      })
      .catch(() => {
        if (!active) return;
        setAuthEnabled(false);
        setAuthenticated(true);
        setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordInput.trim()) {
      setAuthError('请输入辅导员后台访问口令');
      return;
    }
    setUnlocking(true);
    setAuthError(null);
    try {
      await loginAdmin(passwordInput.trim());
      setPasswordInput('');
      setAuthenticated(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : '口令验证失败');
    } finally {
      setUnlocking(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutAdmin();
    } catch {
      // Ignore logout error
    }
    setAuthenticated(false);
    showToast('已锁定辅导员后台');
  };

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
    if (authChecked && (!authEnabled || authenticated)) {
      loadAll();
    }
  }, [authChecked, authEnabled, authenticated, loadAll]);

  const activePolicyCount =
    policies.length > 0
      ? policies.filter((p) => p.status === 'active').length
      : status.stats.activeDocs;
  const archivedPolicyCount =
    policies.length > 0
      ? policies.filter((p) => p.status === 'archived').length
      : status.stats.archivedDocs;
  const guideCount = guides.length > 0 ? guides.length : (status.stats.guideCount ?? 0);
  const videoGuideCount =
    guides.length > 0
      ? guides.filter((g) => Boolean(g.video)).length
      : (status.stats.videoGuideCount ?? 0);
  const qaCount = qas.length > 0 ? qas.length : status.stats.activeVerifiedQAs;
  const auditCount = auditLogs.length > 0 ? auditLogs.length : status.stats.auditBlockedCount;
  const formCount =
    submissions.length > 0 ? submissions.length : status.stats.formSubmissionCount;
  const totalTokens = llmUsage?.totalTokens ?? status.stats.totalTokensUsed ?? 0;
  const totalCost = llmUsage?.totalEstimatedCost ?? status.stats.totalEstimatedCost ?? 0;
  const billingCurrency = llmUsage?.currency ?? status.stats.billingCurrency ?? 'CNY';
  const llmOnline = llmConfig
    ? llmConfig.enabled && llmConfig.hasApiKey
    : status.llmMode === 'live_llm';
  const engineLabel = llmOnline ? llmConfig?.model || status.llmModel : '本地条款引擎';

  const navGroups: NavGroupConfig[] = [
    {
      heading: '知识与导览',
      items: [
        {
          id: 'policies',
          label: '制度版本',
          title: '制度版本治理',
          subtitle: '年级与现行条款隔离',
          icon: FileText,
          count: activePolicyCount,
        },
        {
          id: 'guides',
          label: '视频导览',
          title: '办事导览与视频',
          subtitle: '校园地图、清单与本地视频',
          icon: Clapperboard,
          count: guideCount,
        },
        {
          id: 'qas',
          label: '校准 QA',
          title: '人工校准 QA',
          subtitle: '高频问题标准答复优先命中',
          icon: CheckCircle2,
          count: qaCount,
        },
      ],
    },
    {
      heading: '模型与成本',
      items: [
        {
          id: 'llm',
          label: '模型接入',
          title: '大模型接入配置',
          subtitle: 'OpenAI 兼容服务商与本机加密密钥',
          icon: Cpu,
          statusDot: llmOnline ? 'online' : 'offline',
        },
        {
          id: 'billing',
          label: '用量计费',
          title: 'Token 用量与计费',
          subtitle: '调用趋势、模型分布与月度预算',
          icon: BarChart3,
        },
      ],
    },
    {
      heading: '安全与隐私',
      items: [
        {
          id: 'audit',
          label: '安全审计',
          title: '安全围栏审计',
          subtitle: '脱敏拦截日志与风险复核',
          icon: ShieldAlert,
          count: auditCount,
        },
        {
          id: 'forms',
          label: '隐私台账',
          title: '隐私表单台账',
          subtitle: '加密归档回执与脱敏核验',
          icon: Lock,
          count: formCount,
        },
      ],
    },
    {
      heading: '系统配置',
      items: [
        {
          id: 'settings',
          label: '学院设置',
          title: '学院与系统设置',
          subtitle: '办公联系方式与运行状态',
          icon: Settings,
        },
      ],
    },
  ];

  const allNavItems = navGroups.flatMap((g) => g.items);
  const currentNav = allNavItems.find((item) => item.id === tab) ?? allNavItems[0];

  const kpiItems: Array<{
    label: string;
    value: string | number;
    sub: string;
    tone: string;
    targetTab: AdminTab;
  }> = [
    {
      label: '现行制度',
      value: activePolicyCount,
      sub: `已归档 ${archivedPolicyCount} 份`,
      tone: 'text-[var(--accent)]',
      targetTab: 'policies',
    },
    {
      label: '导览 / 视频',
      value: `${guideCount} / ${videoGuideCount}`,
      sub: '实景与地图导览',
      tone: 'text-[var(--text-primary)]',
      targetTab: 'guides',
    },
    {
      label: '安全拦截',
      value: auditCount,
      sub: `隐私台账 ${formCount} 份`,
      tone: 'text-[var(--status-danger-text)]',
      targetTab: 'audit',
    },
    {
      label: '累计 Token',
      value: formatCompactTokens(totalTokens),
      sub: `核准直出 ${llmUsage?.verifiedQAHits ?? 0} 次`,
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

  const handleSelectTab = (next: AdminTab) => {
    setTab(next);
    setDrawerOpen(false);
  };

  const renderSidebarContent = (showCloseButton: boolean) => (
    <div className="flex h-full flex-col">
      {/* Sidebar Top Brand Block */}
      <div className="flex min-h-[60px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-gradient-to-r from-[var(--accent-soft)] via-transparent to-transparent px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--canopy-brass)]/45 bg-gradient-to-br from-[var(--medallion-bg-start)] to-[var(--medallion-bg-end)] shadow-xs">
            <SuepMonogram
              size={32}
              variant="reversed"
              universityName={college.universityName}
            />
          </div>
          <div className="min-w-0">
            <div
              title={college.universityName}
              className="font-suep-serif truncate text-[13.5px] font-semibold leading-tight tracking-[0.04em] text-[var(--text-primary)]"
            >
              {college.universityName}
            </div>
            <div
              title={
                college.collegeName
                  ? `${college.collegeName} · 辅导员工作台`
                  : '辅导员工作台'
              }
              className="mt-0.5 truncate text-[10.5px] leading-tight text-[var(--text-muted)]"
            >
              {college.collegeName ? `${college.collegeName} · 辅导员工作台` : '辅导员工作台'}
            </div>
          </div>
        </div>
        {showCloseButton && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="关闭侧边栏"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* macOS Source List Navigation */}
      <nav
        aria-label="后台功能导航"
        className="subtle-scroll flex-1 space-y-5 overflow-y-auto px-3 py-4"
      >
        {navGroups.map((group) => (
          <div key={group.heading} className="space-y-1">
            <div className="px-2.5 pb-0.5 text-[11px] font-semibold tracking-wide text-[var(--text-muted)]">
              {group.heading}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => handleSelectTab(item.id)}
                    className={`flex h-[34px] w-full items-center justify-between gap-2 rounded-lg px-2.5 text-[13px] transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 focus-visible:outline-none ${
                      active
                        ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                        : 'font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/75 hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>

                    <span className="flex shrink-0 items-center gap-1.5">
                      {item.statusDot && (
                        <span
                          aria-label={item.statusDot === 'online' ? '在线' : '离线'}
                          className={`h-2 w-2 rounded-full ${
                            item.statusDot === 'online'
                              ? 'bg-[var(--status-success-text)]'
                              : 'bg-[var(--border-strong)]'
                          }`}
                        />
                      )}
                      {typeof item.count === 'number' && (
                        <span
                          className={`tnum text-[11px] font-medium ${
                            active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Utility Footer */}
      <div className="shrink-0 space-y-2.5 border-t border-[var(--border-subtle)] p-3">
        {/* 1-Line Engine Status + Theme Toggle */}
        <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => handleSelectTab('llm')}
            title={`当前引擎：${engineLabel}`}
            className="flex min-w-0 flex-1 items-center gap-2 text-left transition hover:opacity-80"
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                llmOnline ? 'bg-[var(--status-success-text)]' : 'bg-[var(--text-muted)]'
              }`}
            />
            <span className="truncate font-mono text-[11px] font-medium text-[var(--text-secondary)]">
              {engineLabel}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {authEnabled && (
              <button
                type="button"
                onClick={handleLogout}
                title="锁定辅导员后台"
                aria-label="锁定辅导员后台"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--status-danger-text)]"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                title={theme === 'red' ? '切换上电蓝配色' : '切换上电红配色'}
                aria-label={theme === 'red' ? '切换上电蓝配色' : '切换上电红配色'}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 rounded-full ring-1 ring-black/15"
                  style={{ backgroundColor: theme === 'red' ? '#004C97' : '#B01C1E' }}
                />
              </button>
            )}
          </div>
        </div>

        {/* Quick Portal Switcher */}
        {onNavigate && (
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Home className="h-3 w-3 shrink-0" />
              <span>首页</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('student')}
              className="flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Smartphone className="h-3 w-3 shrink-0" />
              <span>学生端</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('debug')}
              className="flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Terminal className="h-3 w-3 shrink-0" />
              <span>调试端</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (!authChecked) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--text-muted)]">
        正在核验后台访问状态...
      </div>
    );
  }

  if (authEnabled && !authenticated) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--bg-canvas)] px-4">
        <form
          onSubmit={handleUnlockSubmit}
          className="w-full max-w-sm overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)]"
        >
          {/* SUEP Brand Top Accent Bar */}
          <div
            className="h-1.5 w-full"
            style={{ background: 'var(--featured-cap-gradient)' }}
            aria-hidden="true"
          />

          <div className="space-y-5 p-6">
            <div className="flex flex-col items-center text-center">
              <div className="suep-medallion-ring flex h-[80px] w-[80px] items-center justify-center rounded-full">
                <SuepCrest
                  size={64}
                  variant="reversed"
                  universityName={college.universityName}
                />
              </div>
              <div className="font-suep-serif mt-4 text-[17px] font-bold tracking-[0.12em] text-[var(--text-primary)]">
                {college.universityName}
              </div>
              {isSuepUniversity(college.universityName) && (
                <div
                  className="mt-2 h-[1.5px] w-11 rounded-full bg-gradient-to-r from-transparent via-[var(--brass)] to-transparent opacity-80"
                  aria-hidden="true"
                />
              )}
              <h1 className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                {college.collegeName ? `${college.collegeName} · 辅导员工作台` : '辅导员管理后台'}
              </h1>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                请输入访问口令解锁管理工作台
              </p>
            </div>

            {authError && (
              <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2 text-xs text-[var(--status-danger-text)]">
                {authError}
              </div>
            )}

            <div>
              <label htmlFor="admin-password-input" className="sr-only">
                后台访问口令
              </label>
              <input
                id="admin-password-input"
                type="password"
                autoFocus
                autoComplete="current-password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="输入管理员口令"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={unlocking}
              className="flex h-10 w-full items-center justify-center rounded-xl bg-[var(--accent-solid,var(--accent))] text-sm font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {unlocking ? '验证中...' : '解锁后台'}
            </button>

            {onNavigate && (
              <div className="flex items-center justify-center gap-4 pt-1 text-xs text-[var(--text-muted)]">
                <button
                  type="button"
                  onClick={() => onNavigate('home')}
                  className="transition hover:text-[var(--text-primary)]"
                >
                  返回入口首页
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('student')}
                  className="transition hover:text-[var(--text-primary)]"
                >
                  前往学生端
                </button>
              </div>
            )}
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden w-[248px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 lg:flex">
        {renderSidebarContent(false)}
      </aside>

      {/* Narrow Screen Slide-Over Sidebar Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[var(--backdrop-scrim)] backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[264px] max-w-[82vw] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)]">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Right Main Desktop Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Desktop Toolbar / Title Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-glass)] px-4 backdrop-blur-xl lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="打开导航菜单"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] lg:hidden"
            >
              <PanelLeft className="h-4 w-4" />
            </button>

            <div className="flex min-w-0 items-baseline gap-2.5">
              <h1 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                {currentNav.title}
              </h1>
              <span className="hidden truncate text-xs text-[var(--text-muted)] sm:inline">
                {currentNav.subtitle}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] sm:inline-flex lg:hidden">
              <Monitor className="h-3 w-3" />
              建议桌面端浏览
            </span>

            <button
              type="button"
              disabled={loading}
              onClick={handleRefreshAll}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Canvas */}
        <main className="subtle-scroll pb-safe flex-1 overflow-y-auto px-4 py-5 lg:px-6 lg:py-6 xl:px-8">
          <div className="mx-auto max-w-[1280px] space-y-6">
            {/* Calm Narrow-Viewport Notice */}
            <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-secondary)] sm:hidden">
              <Monitor className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span>辅导员管理后台按桌面宽屏设计，建议在电脑端操作。</span>
            </div>

            {/* Desktop Overview KPI Strip */}
            <section
              aria-label="系统概览指标"
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
            >
              {kpiItems.map((item, idx) => {
                const active = tab === item.targetTab;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => handleSelectTab(item.targetTab)}
                    className={`group rounded-2xl border bg-[var(--bg-surface)] px-4 py-3.5 text-left transition focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 focus-visible:outline-none ${
                      active
                        ? 'border-[var(--accent)]/50 shadow-[var(--shadow-card)]'
                        : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    } ${idx === kpiItems.length - 1 ? 'col-span-2 sm:col-span-1' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11.5px] font-medium text-[var(--text-muted)]">
                      <span>{item.label}</span>
                      {active && <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />}
                    </div>
                    <div
                      className={`tnum mt-1.5 text-[22px] font-semibold leading-none tracking-tight ${item.tone}`}
                    >
                      {item.value}
                    </div>
                    <div className="tnum mt-1.5 truncate text-[11px] text-[var(--text-muted)]">
                      {item.sub}
                    </div>
                  </button>
                );
              })}
            </section>

            {/* Active Workspace View */}
            <div>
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
                  mediaStorageConfig={mediaStorageConfig}
                  mediaStoragePresets={mediaStoragePresets}
                  onMediaStorageUpdated={handleMediaStorageUpdated}
                  onRefresh={handleRefreshAll}
                  onToast={showToast}
                />
              )}

              {tab === 'qas' && (
                <VerifiedQATab qas={qas} onRefresh={handleRefreshAll} onToast={showToast} />
              )}

              {tab === 'llm' && (
                <LlmConfigTab
                  config={llmConfig}
                  presets={llmPresets}
                  pricingCatalog={pricingCatalog}
                  onUpdated={handleLlmConfigUpdated}
                  onPricingCatalogChange={setPricingCatalog}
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

              {tab === 'audit' && <AuditLogsTab logs={auditLogs} />}

              {tab === 'forms' && <FormLedgerTab submissions={submissions} />}

              {tab === 'settings' && (
                <CollegeSettingsTab
                  college={college}
                  status={status}
                  onCollegeUpdated={onCollegeUpdated}
                  onRefresh={handleRefreshAll}
                  onToast={showToast}
                  onOpenLlmConfig={() => handleSelectTab('llm')}
                />
              )}
            </div>
          </div>
        </main>
      </div>

      {/* Non-blocking Apple HUD Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-5 bottom-5 z-50 max-w-sm rounded-xl border px-4 py-2.5 text-xs font-medium shadow-[var(--shadow-elevated)] backdrop-blur-md ${
            toast.tone === 'error'
              ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
};
