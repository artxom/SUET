import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Lock,
  Printer,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { FormSubmissionRecord } from '@shared/types';
import { formatDateTime, formatFullDateTime } from '../../utils/theme';

interface FormLedgerTabProps {
  submissions: FormSubmissionRecord[];
}

function renderReceiptBody(record: FormSubmissionRecord) {
  return (
    <div className="space-y-4">
      <div className="text-center">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)] text-[var(--status-privacy-text)]">
          <Lock className="h-4 w-4" />
        </div>
        <h4 className="mt-2.5 text-[15px] font-semibold text-[var(--text-primary)]">
          {record.formTitle}
        </h4>
        <p className="tnum mt-1 text-xs text-[var(--text-muted)]">
          {record.receiptNo} · {record.cohort} · {formatFullDateTime(record.submittedAt)}
        </p>
      </div>

      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
        {Object.entries(record.maskedFields).map(([k, v]) => (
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

      {record.requiredMaterials.length > 0 && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3.5 text-xs">
          <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
            <ClipboardCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>需备材料</span>
          </div>
          <ul className="space-y-1 text-[var(--text-secondary)]">
            {record.requiredMaterials.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3.5 py-2.5 text-[11px] text-[var(--text-muted)]">
        <span className="tnum font-mono">{record.encryptedDigest}</span>
        <span>{record.syncTarget}</span>
      </div>
    </div>
  );
}

export const FormLedgerTab: React.FC<FormLedgerTabProps> = ({ submissions }) => {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [printDialogRecord, setPrintDialogRecord] = useState<FormSubmissionRecord | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return submissions;
    return submissions.filter(
      (sub) =>
        sub.receiptNo.toLowerCase().includes(q) ||
        sub.formTitle.toLowerCase().includes(q) ||
        sub.cohort.toLowerCase().includes(q)
    );
  }, [submissions, query]);

  const selectedRecord = useMemo(() => {
    if (filtered.length === 0) return null;
    if (selectedId) {
      const hit = filtered.find((s) => s.id === selectedId);
      if (hit) return hit;
    }
    return filtered[0];
  }, [filtered, selectedId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (printDialogRecord && !dialog.open) {
      dialog.showModal();
    } else if (!printDialogRecord && dialog.open) {
      dialog.close();
    }
  }, [printDialogRecord]);

  if (submissions.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-12 text-center text-xs text-[var(--text-muted)]">
        <ClipboardList className="mx-auto mb-2 h-7 w-7 opacity-35" />
        暂无加密表单提交记录
      </div>
    );
  }

  return (
    <>
      <div className="space-y-4">
        {/* Top Filter & Privacy Note Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索回执号、表单或年级"
                className="h-8 w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none sm:w-64"
              />
            </div>
            <span className="tnum text-xs text-[var(--text-muted)]">共 {filtered.length} 份</span>
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>AES-256-GCM 独立加密 · 未经大模型</span>
          </div>
        </div>

        {/* Apple Wallet Desktop Master-Detail */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-10 text-center text-xs text-[var(--text-muted)]">
            未找到匹配的脱敏台账记录
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* Left Ledger List */}
            <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-6">
              {filtered.map((sub) => {
                const isSelected = selectedRecord?.id === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(sub.id);
                      if (window.innerWidth < 1024) {
                        setPrintDialogRecord(sub);
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent-soft)]/70'
                        : 'hover:bg-[var(--bg-subtle)]/50'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--accent)]">
                        <Lock className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                          {sub.formTitle}
                        </div>
                        <div className="tnum mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          <span className="font-mono text-[var(--accent)]">{sub.receiptNo}</span>
                          <span>{sub.cohort}</span>
                          <span>
                            · {sub.syncStatus === 'webhook_synced' ? '已同步' : '本地加密'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <span className="tnum">{formatDateTime(sub.submittedAt)}</span>
                      <ChevronRight className="h-3.5 w-3.5 opacity-60 lg:hidden" />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Desktop Apple Pay Receipt Inspector */}
            {selectedRecord && (
              <aside className="hidden overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:sticky lg:top-0 lg:col-span-6 lg:block">
                <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
                  <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                    脱敏台账回执
                  </span>
                  <button
                    type="button"
                    onClick={() => setPrintDialogRecord(selectedRecord)}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    打印回执
                  </button>
                </div>

                <div className="p-5">{renderReceiptBody(selectedRecord)}</div>
              </aside>
            )}
          </div>
        )}
      </div>

      {/* Printable Masked Receipt Native Dialog (also mobile inspector) */}
      {printDialogRecord && (
        <dialog
          ref={dialogRef}
          data-sheet="mobile"
          className="hig-dialog print-dialog"
          onCancel={(e) => {
            e.preventDefault();
            setPrintDialogRecord(null);
          }}
          onClick={(e) => {
            if (e.target === dialogRef.current) setPrintDialogRecord(null);
          }}
        >
          <div className="print-only-area flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
            <div className="no-print flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">脱敏台账回执</h3>
              <button
                type="button"
                onClick={() => setPrintDialogRecord(null)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                aria-label="关闭回执"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 overflow-y-auto px-5 py-5">
              {renderReceiptBody(printDialogRecord)}
            </div>

            <div className="no-print pb-safe flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)]"
              >
                <Printer className="h-3.5 w-3.5" />
                打印回执
              </button>
              <button
                type="button"
                onClick={() => setPrintDialogRecord(null)}
                className="h-8 rounded-lg bg-[var(--accent)] px-5 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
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
