import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, FileText, X } from 'lucide-react';
import type { Citation, PolicyDocument } from '@shared/types';
import { fetchPolicyById } from '../api/client';

export interface CitationPanelProps {
  citation: Citation | null;
  showScore?: boolean;
  onClose: () => void;
}

export const CitationPanel: React.FC<CitationPanelProps> = ({
  citation,
  showScore = false,
  onClose,
}) => {
  const [fullDoc, setFullDoc] = useState<PolicyDocument | null>(null);
  const [showFullDoc, setShowFullDoc] = useState(false);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    setFullDoc(null);
    setShowFullDoc(false);
    setLoadError(null);
  }, [citation?.chunkId]);

  useEffect(() => {
    if (!citation) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [citation, onClose]);

  if (!citation) return null;

  const handleLoadFullDoc = async () => {
    if (fullDoc) {
      setShowFullDoc((v) => !v);
      return;
    }
    setLoadingDoc(true);
    setLoadError(null);
    try {
      const res = await fetchPolicyById(citation.docId);
      setFullDoc(res.policy);
      setShowFullDoc(true);
    } catch (err) {
      setShowFullDoc(false);
      setLoadError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoadingDoc(false);
    }
  };

  const panelBody = (
    <div className="flex h-full flex-col bg-[var(--bg-surface)]">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[var(--accent)]" />
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">政策原文</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          aria-label="关闭政策原文"
        >
          <X className="h-4.5 w-4.5" />
        </button>
      </div>

      <div className="subtle-scroll pb-safe flex-1 space-y-4 overflow-y-auto p-4">
        {/* Highlighted Clause */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="rounded-md bg-[var(--accent)] px-2 py-0.5 text-xs font-medium text-[var(--accent-text)]">
              {citation.clauseNumber}
            </span>
            {showScore && (
              <span className="tnum text-[11px] font-medium text-[var(--text-muted)]">
                匹配度 {Math.round(citation.score * 100)}%
              </span>
            )}
          </div>
          <div className="mb-2 text-[14.5px] font-semibold text-[var(--text-primary)]">
            {citation.heading}
          </div>
          <p className="whitespace-pre-wrap text-[14px] leading-7 text-[var(--text-primary)]">
            {citation.excerpt}
          </p>
        </div>

        {/* Apple Inset Grouped Metadata */}
        <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
            <h4 className="min-w-0 truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
              《{citation.docTitle}》
            </h4>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--status-success-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-success-text)]">
              <CheckCircle2 className="h-3 w-3" />
              现行
            </span>
          </div>
          <dl className="divide-y divide-[var(--border-subtle)] text-xs">
            <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
              <dt className="shrink-0 text-[var(--text-muted)]">文号</dt>
              <dd className="tnum text-right font-medium text-[var(--text-primary)]">
                {citation.docCode}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
              <dt className="shrink-0 text-[var(--text-muted)]">归属部门</dt>
              <dd className="text-right font-medium text-[var(--text-primary)]">
                {citation.department}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
              <dt className="shrink-0 text-[var(--text-muted)]">生效学年</dt>
              <dd className="tnum text-right font-medium text-[var(--text-primary)]">
                {citation.academicYear}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
              <dt className="shrink-0 text-[var(--text-muted)]">适用年级</dt>
              <dd className="text-right font-medium text-[var(--text-primary)]">
                {citation.targetCohorts.join(' / ')}
              </dd>
            </div>
          </dl>
        </div>

        {/* Full Document Clauses */}
        {citation.docId !== 'custom-verified' && (
          <div>
            <button
              type="button"
              onClick={handleLoadFullDoc}
              disabled={loadingDoc}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-[13px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <FileText className="h-4 w-4 text-[var(--text-muted)]" />
              {loadingDoc ? '加载中…' : showFullDoc ? '收起其余条款' : '查看全文条款'}
            </button>

            {loadError && (
              <p className="mt-2 text-center text-xs text-[var(--status-danger-text)]">
                {loadError}
              </p>
            )}

            {showFullDoc && fullDoc && (
              <div className="mt-3 divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                {fullDoc.chunks.map((c) => {
                  const isCurrent = c.id === citation.chunkId;
                  return (
                    <div
                      key={c.id}
                      className={`p-3.5 text-[13px] leading-6 ${
                        isCurrent ? 'bg-[var(--accent-soft)]/70' : ''
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                        <span>{c.clauseNumber}</span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span>{c.heading}</span>
                      </div>
                      <p className="whitespace-pre-wrap text-[var(--text-secondary)]">
                        {c.content}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop right drawer */}
      <aside className="hidden h-full w-[360px] shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] xl:block">
        {panelBody}
      </aside>

      {/* Mobile / tablet bottom sheet */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="政策原文"
        className="fixed inset-0 z-50 flex items-end bg-[var(--backdrop-scrim)] backdrop-blur-[2px] xl:hidden"
      >
        <div className="absolute inset-0" onClick={onClose} />
        <div className="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)]">
          <div className="mx-auto my-2.5 h-1 w-9 rounded-full bg-[var(--border-strong)]" />
          <div className="min-h-0 flex-1 overflow-hidden">{panelBody}</div>
        </div>
      </div>
    </>
  );
};
