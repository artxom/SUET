import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  FileText,
  Lock,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type {
  AuditLogEntry,
  CollegeConfig,
  FormSubmissionRecord,
  PolicyDocument,
  SystemStatus,
  VerifiedQA,
} from '@shared/types';
import {
  fetchAuditLogs,
  fetchFormSubmissions,
  fetchPolicies,
  fetchVerifiedQAs,
} from '../api/client';
import { PolicyGovernanceTab } from './admin/PolicyGovernanceTab';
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

type AdminTab = 'policies' | 'qas' | 'audit' | 'forms' | 'settings';

export const AdminWorkbench: React.FC<AdminWorkbenchProps> = ({
  college,
  status,
  demoMode,
  onDataUpdated,
  onCollegeUpdated,
}) => {
  const [tab, setTab] = useState<AdminTab>('policies');
  const [policies, setPolicies] = useState<PolicyDocument[]>([]);
  const [qas, setQas] = useState<VerifiedQA[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [submissions, setSubmissions] = useState<FormSubmissionRecord[]>([]);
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
      const [pRes, qRes, aRes, sRes] = await Promise.all([
        fetchPolicies(),
        fetchVerifiedQAs(),
        fetchAuditLogs(),
        fetchFormSubmissions(),
      ]);
      setPolicies(pRes.policies);
      setQas(qRes.verifiedQAs);
      setAuditLogs(aRes.logs);
      setSubmissions(sRes.submissions);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '数据加载失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const handleRefreshAll = useCallback(async () => {
    await loadAll();
    onDataUpdated();
  }, [loadAll, onDataUpdated]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const kpiItems = [
    { label: '现行制度', value: status.stats.activeDocs, tone: 'text-[var(--accent)]' },
    { label: '已归档', value: status.stats.archivedDocs, tone: 'text-[var(--text-secondary)]' },
    {
      label: '校准 QA',
      value: status.stats.activeVerifiedQAs,
      tone: 'text-[var(--status-success-text)]',
    },
    {
      label: '安全拦截',
      value: status.stats.auditBlockedCount,
      tone: 'text-[var(--status-danger-text)]',
    },
    {
      label: '表单回执',
      value: status.stats.formSubmissionCount,
      tone: 'text-[var(--status-privacy-text)]',
    },
  ];

  const tabs: Array<{ id: AdminTab; label: string; count?: number; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'policies', label: '制度版本', icon: FileText },
    { id: 'qas', label: '校准 QA', icon: CheckCircle2 },
    { id: 'audit', label: '安全审计', count: auditLogs.length, icon: ShieldAlert },
    { id: 'forms', label: '隐私台账', count: submissions.length, icon: Lock },
    { id: 'settings', label: '学院设置', icon: Cpu },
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
            <div
              key={item.label}
              className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-[var(--shadow-card)] ${
                idx === kpiItems.length - 1 ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              <div className="text-[11px] font-medium text-[var(--text-muted)]">{item.label}</div>
              <div className={`tnum mt-1 text-2xl font-semibold tracking-tight ${item.tone}`}>
                {item.value}
              </div>
            </div>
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
          />
        )}
      </div>
    </div>
  );
};
