import React, { useMemo, useState } from 'react';
import { Archive, FilePlus2, FileText, RotateCcw, Search, X } from 'lucide-react';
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
  const [query, setQuery] = useState('');
  const [inspectedDocId, setInspectedDocId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const activePolicies = useMemo(
    () => policies.filter((p) => p.status === 'active'),
    [policies]
  );
  const archivedCount = policies.length - activePolicies.length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return policies.filter((p) => {
      if (filter !== 'all' && p.status !== filter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.docCode.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.targetCohorts.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [policies, filter, query]);

  const inspectedDoc = useMemo(
    () => (inspectedDocId ? policies.find((p) => p.id === inspectedDocId) ?? null : null),
    [policies, inspectedDocId]
  );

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
      {/* Desktop Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg bg-[var(--bg-subtle)] p-0.5">
            {(
              [
                ['all', `全部 ${policies.length}`],
                ['active', `现行 ${activePolicies.length}`],
                ['archived', `已归档 ${archivedCount}`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`tnum rounded-[6px] px-3 py-1 text-xs font-medium transition ${
                  filter === id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索制度、文号或部门"
              className="h-8 w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none sm:w-64"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setImportOpen(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
        >
          <FilePlus2 className="h-3.5 w-3.5" />
          导入制度
        </button>
      </div>

      {/* Desktop Table + Optional Right Clause Inspector */}
      <div
        className={`grid grid-cols-1 gap-4 items-start ${
          inspectedDoc ? 'xl:grid-cols-12' : ''
        }`}
      >
        <section
          className={`overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
            inspectedDoc ? 'xl:col-span-7' : ''
          }`}
        >
          {filtered.length === 0 ? (
            <div className="p-12 text-center text-xs text-[var(--text-muted)]">
              <FileText className="mx-auto mb-2 h-7 w-7 opacity-35" />
              暂无匹配的制度文档
            </div>
          ) : (
            <div className="subtle-scroll overflow-x-auto">
              <table className={`w-full text-left ${inspectedDoc ? '' : 'min-w-[660px]'}`}>
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 text-[11px] font-semibold text-[var(--text-muted)]">
                    <th className="w-20 px-4 py-2.5">状态</th>
                    <th className="px-3 py-2.5">制度名称</th>
                    {!inspectedDoc && <th className="w-40 px-3 py-2.5">文号 / 部门</th>}
                    {!inspectedDoc && <th className="w-28 px-3 py-2.5">适用年级</th>}
                    <th className="w-24 px-3 py-2.5 text-right">学年 / 条款</th>
                    <th className="w-32 px-4 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[13px]">
                  {filtered.map((doc) => {
                    const isArchived = doc.status === 'archived';
                    const isBusy = togglingId === doc.id;
                    const isSelected = inspectedDoc?.id === doc.id;

                    return (
                      <tr
                        key={doc.id}
                        onClick={() =>
                          setInspectedDocId((prev) => (prev === doc.id ? null : doc.id))
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[var(--accent-soft)]/60'
                            : 'hover:bg-[var(--bg-subtle)]/45'
                        }`}
                      >
                        <td className="whitespace-nowrap px-4 py-3.5 align-top">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isArchived
                                  ? 'bg-[var(--text-muted)]'
                                  : 'bg-[var(--status-success-text)]'
                              }`}
                            />
                            <span
                              className={
                                isArchived
                                  ? 'text-[var(--text-muted)]'
                                  : 'text-[var(--text-primary)]'
                              }
                            >
                              {isArchived ? '归档' : '现行'}
                            </span>
                          </span>
                        </td>

                        <td className="px-3 py-3.5 align-top">
                          <div
                            className={`font-semibold leading-snug ${
                              isArchived
                                ? 'text-[var(--text-muted)] line-through'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            《{doc.title}》
                          </div>
                          <p className="mt-1 line-clamp-1 text-xs text-[var(--text-muted)]">
                            {doc.summary}
                          </p>
                        </td>

                        {!inspectedDoc && (
                          <td className="px-3 py-3.5 align-top text-xs">
                            <div className="tnum font-medium text-[var(--text-secondary)]">
                              {doc.docCode}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                              {doc.department}
                            </div>
                          </td>
                        )}

                        {!inspectedDoc && (
                          <td className="px-3 py-3.5 align-top">
                            <span className="inline-block rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                              {doc.targetCohorts.join(' / ')}
                            </span>
                          </td>
                        )}

                        <td className="tnum whitespace-nowrap px-3 py-3.5 text-right align-top text-xs">
                          <div className="font-medium text-[var(--text-primary)]">
                            {doc.chunks.length} 条
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            {doc.academicYear}
                          </div>
                        </td>

                        <td
                          className="whitespace-nowrap px-4 py-3.5 text-right align-top"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setInspectedDocId((prev) => (prev === doc.id ? null : doc.id))
                              }
                              className={`h-7 rounded-lg border px-2.5 text-xs font-medium transition ${
                                isSelected
                                  ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              条款
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleStatus(doc)}
                              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition disabled:opacity-50 ${
                                isArchived
                                  ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--status-warning-border)] hover:bg-[var(--status-warning-bg)] hover:text-[var(--status-warning-text)]'
                              }`}
                            >
                              {isArchived ? (
                                <>
                                  <RotateCcw className="h-3 w-3" />
                                  启用
                                </>
                              ) : (
                                <>
                                  <Archive className="h-3 w-3" />
                                  归档
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Sticky Clause Inspector Pane */}
        {inspectedDoc && (
          <aside className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] xl:sticky xl:top-0 xl:col-span-5 xl:max-h-[calc(100vh-14rem)]">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      inspectedDoc.status === 'archived'
                        ? 'bg-[var(--text-muted)]'
                        : 'bg-[var(--status-success-text)]'
                    }`}
                  />
                  <span>{inspectedDoc.status === 'archived' ? '已归档' : '现行有效'}</span>
                  <span>·</span>
                  <span className="tnum">{inspectedDoc.docCode}</span>
                </div>
                <h3 className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                  《{inspectedDoc.title}》
                </h3>
                <p className="tnum mt-1 text-xs text-[var(--text-muted)]">
                  {inspectedDoc.department} · {inspectedDoc.academicYear} ·{' '}
                  {inspectedDoc.targetCohorts.join(' / ')}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setInspectedDocId(null)}
                aria-label="关闭条款检查器"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 space-y-2.5 overflow-y-auto p-4">
              <div className="tnum px-1 text-[11px] font-semibold text-[var(--text-muted)]">
                结构化条款切片（{inspectedDoc.chunks.length} 条）
              </div>
              {inspectedDoc.chunks.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3.5"
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--accent)]">
                      {c.clauseNumber} · {c.heading}
                    </span>
                    <span className="tnum shrink-0 text-[11px] text-[var(--text-muted)]">
                      {c.keywords.length} 词
                    </span>
                  </div>
                  {(c.matterTitle || c.isGeneralContext) && (
                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                      {c.matterTitle && (
                        <span className="inline-flex rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                          事项：{c.matterTitle}
                        </span>
                      )}
                      {c.isGeneralContext && (
                        <span className="inline-flex rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                          通用总则
                        </span>
                      )}
                    </div>
                  )}
                  <p className="text-xs leading-6 text-[var(--text-secondary)]">{c.content}</p>
                </div>
              ))}
            </div>
          </aside>
        )}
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
