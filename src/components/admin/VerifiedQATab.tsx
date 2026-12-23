import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Plus, Search, X } from 'lucide-react';
import type { VerifiedQA } from '@shared/types';
import { createVerifiedQA, updateVerifiedQAStatus } from '../../api/client';
import { formatDateTime } from '../../utils/theme';

interface VerifiedQATabProps {
  qas: VerifiedQA[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export const VerifiedQATab: React.FC<VerifiedQATabProps> = ({ qas, onRefresh, onToast }) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [variants, setVariants] = useState('');
  const [answer, setAnswer] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const activeCount = useMemo(() => qas.filter((q) => q.status === 'active').length, [qas]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return qas.filter((item) => {
      if (filter !== 'all' && item.status !== filter) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.docTitle.toLowerCase().includes(q) ||
        item.variants.some((v) => v.toLowerCase().includes(q))
      );
    });
  }, [qas, filter, query]);

  const selectedQA = useMemo(() => {
    if (filtered.length === 0) return null;
    if (selectedId) {
      const hit = filtered.find((item) => item.id === selectedId);
      if (hit) return hit;
    }
    return filtered[0];
  }, [filtered, selectedId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (modalOpen && !dialog.open) {
      dialog.showModal();
    } else if (!modalOpen && dialog.open) {
      dialog.close();
    }
  }, [modalOpen]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedQuestion = question.trim();
    const trimmedAnswer = answer.trim();
    if (!trimmedQuestion || !trimmedAnswer) return;
    setSaving(true);
    try {
      const parsedVariants = Array.from(
        new Set(
          variants
            .split(/[\n，,；;]/)
            .map((s) => s.trim())
            .filter((s) => s.length > 0 && s !== trimmedQuestion),
        ),
      );
      const res = await createVerifiedQA({
        question: trimmedQuestion,
        variants: parsedVariants,
        answer: trimmedAnswer,
        docTitle: docTitle.trim() || '学院学工办核准细则',
        docCode: '人工校准',
        clauseNumber: '核准条文',
        academicYear: '2026-2027',
        targetCohorts: ['全年级'],
      });
      setModalOpen(false);
      setQuestion('');
      setVariants('');
      setAnswer('');
      setDocTitle('');
      if (filter === 'archived') {
        setFilter('active');
      }
      if (query) {
        setQuery('');
      }
      setSelectedId(res.qa.id);
      await onRefresh();
      onToast('校准 QA 已生效（最高优先级直出）');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (qa: VerifiedQA) => {
    const next = qa.status === 'active' ? 'archived' : 'active';
    setTogglingId(qa.id);
    try {
      await updateVerifiedQAStatus(qa.id, next);
      await onRefresh();
      onToast(next === 'active' ? '已启用该校准条目' : '已停用该校准条目');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '操作失败', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none';

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg bg-[var(--bg-subtle)] p-0.5">
            {(
              [
                ['all', `全部 ${qas.length}`],
                ['active', `生效中 ${activeCount}`],
                ['archived', `已停用 ${qas.length - activeCount}`],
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
              placeholder="搜索问题、依据或答复"
              className="h-8 w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none sm:w-64"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
        >
          <Plus className="h-3.5 w-3.5" />
          新增 QA
        </button>
      </div>

      {/* Desktop Master-Detail Split */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-12 text-center text-xs text-[var(--text-muted)]">
          <CheckCircle2 className="mx-auto mb-2 h-7 w-7 opacity-35" />
          暂无匹配的校准问答条目
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          {/* Left QA Master List */}
          <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-5">
            {filtered.map((qa) => {
              const active = qa.status === 'active';
              const isSelected = selectedQA?.id === qa.id;
              return (
                <button
                  key={qa.id}
                  type="button"
                  onClick={() => setSelectedId(qa.id)}
                  className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-soft)]/70'
                      : 'hover:bg-[var(--bg-subtle)]/50'
                  }`}
                >
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      active ? 'bg-[var(--status-success-text)]' : 'bg-[var(--border-strong)]'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[13px] font-semibold leading-snug ${
                        active ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {qa.question}
                    </div>
                    <div className="mt-1 truncate text-[11.5px] text-[var(--text-muted)]">
                      《{qa.docTitle}》 · {qa.clauseNumber}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right QA Detail Reader */}
          {selectedQA && (
            <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:sticky lg:top-0 lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          selectedQA.status === 'active'
                            ? 'bg-[var(--status-success-text)]'
                            : 'bg-[var(--border-strong)]'
                        }`}
                      />
                      {selectedQA.status === 'active' ? '生效中' : '已停用'}
                    </span>
                    {selectedQA.status === 'active' && (
                      <span className="inline-flex items-center rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--status-success-text)]">
                        最高优先级 · 零思考直出
                      </span>
                    )}
                    <span>·</span>
                    <span className="tnum">{selectedQA.academicYear}</span>
                    <span>·</span>
                    <span>{selectedQA.targetCohorts.join(' / ')}</span>
                  </div>
                  <h3 className="mt-1.5 text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
                    {selectedQA.question}
                  </h3>
                </div>

                <button
                  type="button"
                  disabled={togglingId === selectedQA.id}
                  onClick={() => handleToggle(selectedQA)}
                  className={`h-8 shrink-0 rounded-lg border px-3 text-xs font-medium transition disabled:opacity-50 ${
                    selectedQA.status === 'active'
                      ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                      : 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                  }`}
                >
                  {selectedQA.status === 'active' ? '停用条目' : '重新启用'}
                </button>
              </div>

              <div className="space-y-4 p-5">
                <div>
                  <div className="mb-2 text-[11px] font-semibold text-[var(--text-muted)]">
                    核准标准答复（命中后原样直出）
                  </div>
                  <p className="whitespace-pre-wrap rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-4 text-[13px] leading-6 text-[var(--text-primary)]">
                    {selectedQA.answer}
                  </p>
                </div>

                {selectedQA.variants.length > 0 && (
                  <div>
                    <div className="mb-2 text-[11px] font-semibold text-[var(--text-muted)]">
                      触发相似问法（{selectedQA.variants.length}）
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedQA.variants.map((v, i) => (
                        <span
                          key={i}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)]"
                        >
                          {v}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <dl className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] text-xs">
                  <div className="flex justify-between gap-4 px-4 py-2.5">
                    <dt className="text-[var(--text-muted)]">依据制度</dt>
                    <dd className="text-right font-medium text-[var(--text-primary)]">
                      《{selectedQA.docTitle}》
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 px-4 py-2.5">
                    <dt className="text-[var(--text-muted)]">文号与条款</dt>
                    <dd className="tnum text-right text-[var(--text-secondary)]">
                      {selectedQA.docCode} · {selectedQA.clauseNumber}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 px-4 py-2.5">
                    <dt className="text-[var(--text-muted)]">更新时间</dt>
                    <dd className="tnum text-right text-[var(--text-muted)]">
                      {formatDateTime(selectedQA.updatedAt)}
                    </dd>
                  </div>
                </dl>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Add QA Native Dialog */}
      {modalOpen && (
        <dialog
          ref={dialogRef}
          data-sheet="mobile"
          className="hig-dialog"
          onCancel={(e) => {
            e.preventDefault();
            if (!saving) setModalOpen(false);
          }}
          onClick={(e) => {
            if (e.target === dialogRef.current && !saving) setModalOpen(false);
          }}
        >
          <form
            onSubmit={handleCreate}
            className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  新增校准 QA
                </h3>
                <span className="inline-flex items-center rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--status-success-text)]">
                  最高优先级 · 零思考直出
                </span>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                aria-label="关闭窗口"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 space-y-3.5 overflow-y-auto px-6 py-5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  标准问法 <span className="text-[var(--status-danger-text)]">*</span>
                </label>
                <input
                  required
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="例如：新生团组织关系智慧团建怎么转接？"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  依据文件
                </label>
                <input
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="例如：2026级新生团组织关系转接通知"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  相似问法（逗号或换行分隔）
                </label>
                <input
                  value={variants}
                  onChange={(e) => setVariants(e.target.value)}
                  placeholder="智慧团建转接, 团员档案怎么交"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  核准标准答复 <span className="text-[var(--status-danger-text)]">*</span>
                </label>
                <textarea
                  required
                  rows={5}
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="输入核准后的标准回复..."
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="pb-safe flex justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="h-8 rounded-lg border border-[var(--border-subtle)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving || !question.trim() || !answer.trim()}
                className="h-8 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {saving ? '保存中...' : '保存生效'}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
};
