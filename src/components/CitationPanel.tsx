import React, { useEffect, useState } from 'react';
import { BookOpen, Building2, Calendar, CheckCircle2, FileText, Users, X } from 'lucide-react';
import type { Citation, PolicyDocument } from '@shared/types';
import { fetchPolicyById } from '../api/client';

interface CitationPanelProps {
  citation: Citation | null;
  onClose: () => void;
}

export const CitationPanel: React.FC<CitationPanelProps> = ({ citation, onClose }) => {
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
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
            <BookOpen className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">原文条款</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          aria-label="关闭原文抽屉"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="subtle-scroll pb-safe flex-1 space-y-4 overflow-y-auto p-4">
        {/* Metadata Card */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-3.5">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-success-text)]">
              <CheckCircle2 className="h-3 w-3" />
              现行生效
            </span>
            <span className="tnum rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
              {citation.docCode}
            </span>
          </div>
          <h4 className="text-[14.5px] font-semibold leading-snug text-[var(--text-primary)]">
            《{citation.docTitle}》
          </h4>
          <div className="mt-2.5 space-y-1.5 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span>{citation.department}</span>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="tnum">{citation.academicYear} 学年</span>
            </div>
            <div className="flex items-center gap-2">
              <Users className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span>{citation.targetCohorts.join(' / ')}</span>
            </div>
          </div>
        </div>

        {/* Highlighted Clause */}
        <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="rounded-md bg-[var(--accent)] px-2 py-0.5 text-xs font-medium text-[var(--accent-text)]">
              {citation.clauseNumber}
            </span>
            <span className="tnum text-[11px] font-medium text-[var(--text-muted)]">
              相关度 {Math.round(citation.score * 100)}%
            </span>
          </div>
          <div className="mb-2 text-sm font-semibold text-[var(--text-primary)]">
            {citation.heading}
          </div>
          <p className="whitespace-pre-wrap text-[13.5px] leading-7 text-[var(--text-secondary)]">
            {citation.excerpt}
          </p>
        </div>

        {/* Full Document Clauses */}
        {citation.docId !== 'custom-verified' && (
          <div>
            <button
              type="button"
              onClick={handleLoadFullDoc}
              disabled={loadingDoc}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              {loadingDoc ? '加载中...' : showFullDoc ? '收起其余条款' : '查看全部条款'}
            </button>

            {loadError && (
              <p className="mt-2 text-center text-xs text-[var(--status-danger-text)]">
                {loadError}
              </p>
            )}

            {showFullDoc && fullDoc && (
              <div className="mt-3 space-y-2">
                {fullDoc.chunks.map((c) => {
                  const isCurrent = c.id === citation.chunkId;
                  return (
                    <div
                      key={c.id}
                      className={`rounded-xl border p-3 text-xs leading-6 ${
                        isCurrent
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50'
                      }`}
                    >
                      <div className="mb-1 font-semibold text-[var(--text-primary)]">
                        {c.clauseNumber} · {c.heading}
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
        aria-label="原文条款"
        className="fixed inset-0 z-50 flex items-end bg-[var(--backdrop-scrim)] backdrop-blur-[2px] xl:hidden"
      >
        <div className="absolute inset-0" onClick={onClose} />
        <div className="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)]">
          <div className="mx-auto my-2 h-1 w-10 rounded-full bg-[var(--border-strong)]" />
          <div className="min-h-0 flex-1 overflow-hidden">{panelBody}</div>
        </div>
      </div>
    </>
  );
};
