import React, { useState } from 'react';
import { Archive, ChevronDown, FilePlus2, RotateCcw } from 'lucide-react';
import type { CollegeConfig, PolicyDocument } from '@shared/types';
import { updatePolicyStatus } from '../../api/client';
import { PolicyImportDialog } from './PolicyImportDialog';

interface PolicyGovernanceTabProps {
  college: CollegeConfig;
  policies: PolicyDocument[];
  demoMode: boolean;
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export const PolicyGovernanceTab: React.FC<PolicyGovernanceTabProps> = ({
  college,
  policies,
  demoMode,
  onRefresh,
  onToast,
}) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const activePolicies = policies.filter((p) => p.status === 'active');
  const filtered = policies.filter((p) => (filter === 'all' ? true : p.status === filter));

  const handleToggleStatus = async (doc: PolicyDocument) => {
    const next = doc.status === 'active' ? 'archived' : 'active';
    setTogglingId(doc.id);
    try {
      await updatePolicyStatus(doc.id, next);
      await onRefresh();
      onToast(next === 'archived' ? `已归档《${doc.title}》` : `已启用《${doc.title}》`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '状态更新失败', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-xl bg-[var(--bg-subtle)] p-0.5">
          {(['all', 'active', 'archived'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded-[10px] px-3 py-1.5 text-xs font-medium transition ${
                filter === f
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {f === 'all' ? '全部' : f === 'active' ? '现行' : '已归档'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setImportOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
        >
          <FilePlus2 className="h-3.5 w-3.5" />
          导入制度
        </button>
      </div>

      {/* Policy List */}
      <div className="space-y-2.5">
        {filtered.map((doc) => {
          const isExpanded = expandedDocId === doc.id;
          const isArchived = doc.status === 'archived';
          const isBusy = togglingId === doc.id;

          return (
            <div
              key={doc.id}
              className={`rounded-2xl border bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)] transition ${
                isArchived ? 'border-[var(--border-subtle)] opacity-80' : 'border-[var(--border-subtle)]'
              }`}
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                        isArchived
                          ? 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          : 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                      }`}
                    >
                      {isArchived ? '已归档' : '现行'}
                    </span>
                    <span className="tnum rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      {doc.docCode}
                    </span>
                    <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                      {doc.targetCohorts.join(' / ')}
                    </span>
                    <span className="tnum text-[11px] text-[var(--text-muted)]">
                      {doc.academicYear} · {doc.chunks.length} 条
                    </span>
                  </div>

                  <h4
                    className={`text-sm font-semibold ${
                      isArchived
                        ? 'text-[var(--text-muted)] line-through'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    《{doc.title}》
                  </h4>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {doc.summary}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedDocId(isExpanded ? null : doc.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <span>条款</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleStatus(doc)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                      isArchived
                        ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                        : 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
                    }`}
                  >
                    {isArchived ? (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" />
                        启用
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5" />
                        归档
                      </>
                    )}
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-[var(--border-subtle)] pt-3.5 md:grid-cols-2">
                  {doc.chunks.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3 text-xs"
                    >
                      <div className="mb-1 font-semibold text-[var(--accent)]">
                        {c.clauseNumber} · {c.heading}
                      </div>
                      <p className="leading-6 text-[var(--text-secondary)]">{c.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 3-Step Policy Import Wizard */}
      <PolicyImportDialog
        open={importOpen}
        college={college}
        activePolicies={activePolicies}
        demoMode={demoMode}
        onClose={() => setImportOpen(false)}
        onPublished={async (msg) => {
          await onRefresh();
          onToast(msg);
        }}
        onError={(msg) => onToast(msg, 'error')}
      />
    </div>
  );
};
