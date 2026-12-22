import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, ClipboardCheck, ClipboardList, Lock, Printer, X } from 'lucide-react';
import type { FormSubmissionRecord } from '@shared/types';
import { formatDateTime, formatFullDateTime } from '../../utils/theme';

interface FormLedgerTabProps {
  submissions: FormSubmissionRecord[];
}

export const FormLedgerTab: React.FC<FormLedgerTabProps> = ({ submissions }) => {
  const [selected, setSelected] = useState<FormSubmissionRecord | null>(null);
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

  if (submissions.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-10 text-center text-xs text-[var(--text-muted)]">
        <ClipboardList className="mx-auto mb-2 h-7 w-7 opacity-40" />
        暂无加密表单提交记录
      </div>
    );
  }

  return (
    <>
      {/* Apple Wallet transaction-style Inset Grouped List */}
      <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] divide-y divide-[var(--border-subtle)]">
        {submissions.map((sub) => (
          <button
            key={sub.id}
            type="button"
            onClick={() => setSelected(sub)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[var(--bg-subtle)]/60"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--status-privacy-bg)] text-[var(--status-privacy-text)]">
                <Lock className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {sub.formTitle}
                </div>
                <div className="tnum mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                  <span className="font-mono text-[var(--accent)]">{sub.receiptNo}</span>
                  <span>{sub.cohort}</span>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <span className="tnum">{formatDateTime(sub.submittedAt)}</span>
              <ChevronRight className="h-4 w-4 opacity-60" />
            </div>
          </button>
        ))}
      </div>

      {/* Masked Receipt Detail Dialog */}
      {selected && (
        <dialog
          ref={dialogRef}
          data-sheet="mobile"
          className="hig-dialog print-dialog"
          onCancel={(e) => {
            e.preventDefault();
            setSelected(null);
          }}
          onClick={(e) => {
            if (e.target === dialogRef.current) setSelected(null);
          }}
        >
          <div className="print-only-area flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
            <div className="no-print flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">脱敏台账回执</h3>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                aria-label="关闭回执"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-5 py-5">
              <div className="text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)] text-[var(--status-privacy-text)]">
                  <Lock className="h-4 w-4" />
                </div>
                <h4 className="mt-2.5 text-base font-semibold text-[var(--text-primary)]">
                  {selected.formTitle}
                </h4>
                <p className="tnum mt-1 text-xs text-[var(--text-muted)]">
                  {selected.receiptNo} · {selected.cohort} ·{' '}
                  {formatFullDateTime(selected.submittedAt)}
                </p>
              </div>

              <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)] text-xs">
                {Object.entries(selected.maskedFields).map(([k, v]) => (
                  <div
                    key={k}
                    className="flex flex-col justify-between gap-1 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-4"
                  >
                    <span className="shrink-0 text-[var(--text-muted)]">{k}</span>
                    <span className="tnum break-all font-medium text-[var(--text-primary)] sm:text-right">
                      {v}
                    </span>
                  </div>
                ))}
              </div>

              {selected.requiredMaterials.length > 0 && (
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3.5 text-xs">
                  <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <ClipboardCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>需备材料</span>
                  </div>
                  <ul className="space-y-1 text-[var(--text-secondary)]">
                    {selected.requiredMaterials.map((item, i) => (
                      <li key={i}>• {item}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3.5 py-2.5 text-[11px] text-[var(--text-muted)]">
                <span className="tnum font-mono">{selected.encryptedDigest}</span>
                <span>{selected.syncTarget}</span>
              </div>
            </div>

            <div className="no-print pb-safe flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)]"
              >
                <Printer className="h-3.5 w-3.5" />
                打印回执
              </button>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
              >
                完成
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
};
