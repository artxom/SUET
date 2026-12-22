import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, ShieldAlert, X } from 'lucide-react';
import type { AuditLogEntry } from '@shared/types';
import { formatDateTime, formatFullDateTime } from '../../utils/theme';

interface AuditLogsTabProps {
  logs: AuditLogEntry[];
}

const CATEGORY_LABELS: Record<AuditLogEntry['category'], string> = {
  prompt_injection: '越狱注入',
  sensitive_politics: '涉政违规',
  campus_reputation: '涉校舆情',
  mental_health_care: '心理关怀',
  off_topic: '非校园事务',
  pii_in_chat: '隐私拦截',
};

const SEVERITY_LABELS: Record<AuditLogEntry['severity'], string> = {
  high: '高风险',
  medium: '中风险',
  low: '低风险',
};

export const AuditLogsTab: React.FC<AuditLogsTabProps> = ({ logs }) => {
  const [selected, setSelected] = useState<AuditLogEntry | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selected && !dialog.open) {
      dialog.showModal();
    } else if (!selected && dialog.open) {
      dialog.close();
    }
  }, [selected]);

  if (logs.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-10 text-center text-xs text-[var(--text-muted)]">
        <ShieldAlert className="mx-auto mb-2 h-7 w-7 opacity-40" />
        暂无审计拦截记录
      </div>
    );
  }

  return (
    <>
      {/* Apple Wallet transaction-style Inset Grouped List */}
      <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] divide-y divide-[var(--border-subtle)]">
        {logs.map((log) => (
          <button
            key={log.id}
            type="button"
            onClick={() => setSelected(log)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[var(--bg-subtle)]/60"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  log.severity === 'high'
                    ? 'bg-[var(--status-danger-text)]'
                    : log.severity === 'medium'
                      ? 'bg-[var(--status-warning-text)]'
                      : 'bg-[var(--text-muted)]'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {CATEGORY_LABELS[log.category]}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">{log.cohort}</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                  {log.maskedInput}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <span className="tnum">{formatDateTime(log.timestamp)}</span>
              <ChevronRight className="h-4 w-4 opacity-60" />
            </div>
          </button>
        ))}
      </div>

      {/* Audit Detail Native Dialog */}
      {selected && (
        <dialog
          ref={dialogRef}
          data-sheet="mobile"
          className="hig-dialog"
          onCancel={(e) => {
            e.preventDefault();
            setSelected(null);
          }}
          onClick={(e) => {
            if (e.target === dialogRef.current) setSelected(null);
          }}
        >
          <div className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">审计详情</h3>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                aria-label="关闭详情"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-5 py-5">
              <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)] text-xs">
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="text-[var(--text-muted)]">事件分类</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {CATEGORY_LABELS[selected.category]}
                  </span>
                </div>
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="text-[var(--text-muted)]">风险级别</span>
                  <span
                    className={`font-semibold ${
                      selected.severity === 'high'
                        ? 'text-[var(--status-danger-text)]'
                        : selected.severity === 'medium'
                          ? 'text-[var(--status-warning-text)]'
                          : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {SEVERITY_LABELS[selected.severity]}
                  </span>
                </div>
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="text-[var(--text-muted)]">适用年级</span>
                  <span className="font-medium text-[var(--text-primary)]">{selected.cohort}</span>
                </div>
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="text-[var(--text-muted)]">记录时间</span>
                  <span className="tnum font-medium text-[var(--text-primary)]">
                    {formatFullDateTime(selected.timestamp)}
                  </span>
                </div>
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="text-[var(--text-muted)]">判定原因</span>
                  <span className="text-right font-medium text-[var(--text-primary)]">
                    {selected.reason}
                  </span>
                </div>
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="text-[var(--text-muted)]">处置动作</span>
                  <span className="text-right font-medium text-[var(--status-success-text)]">
                    {selected.actionTaken}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-3.5 text-xs">
                <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                  脱敏后触发内容
                </div>
                <p className="break-all leading-relaxed text-[var(--text-primary)]">
                  {selected.maskedInput}
                </p>
              </div>
            </div>

            <div className="pb-safe flex justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
              >
                关闭
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
};
