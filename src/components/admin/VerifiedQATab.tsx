import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { VerifiedQA } from '@shared/types';
import { createVerifiedQA, updateVerifiedQAStatus } from '../../api/client';

interface VerifiedQATabProps {
  qas: VerifiedQA[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export const VerifiedQATab: React.FC<VerifiedQATabProps> = ({ qas, onRefresh, onToast }) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [variants, setVariants] = useState('');
  const [answer, setAnswer] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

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
    if (!question.trim() || !answer.trim()) return;
    setSaving(true);
    try {
      await createVerifiedQA({
        question: question.trim(),
        variants: variants
          .split(/[\n，,]/)
          .map((s) => s.trim())
          .filter(Boolean),
        answer: answer.trim(),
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
      await onRefresh();
      onToast('校准 QA 已生效');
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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="tnum text-xs font-medium text-[var(--text-muted)]">
          共 {qas.length} 条校准问答
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
        >
          <Plus className="h-3.5 w-3.5" />
          新增 QA
        </button>
      </div>

      <div className="space-y-2.5">
        {qas.map((qa) => {
          const active = qa.status === 'active';
          return (
            <div
              key={qa.id}
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                        active
                          ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {active ? '生效中' : '已停用'}
                    </span>
                    <span className="truncate text-[11px] text-[var(--text-muted)]">
                      《{qa.docTitle}》{qa.clauseNumber}
                    </span>
                  </div>
                  <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                    {qa.question}
                  </h4>
                </div>

                <button
                  type="button"
                  disabled={togglingId === qa.id}
                  onClick={() => handleToggle(qa)}
                  className="shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  {active ? '停用' : '启用'}
                </button>
              </div>
              <p className="mt-2.5 whitespace-pre-wrap rounded-xl bg-[var(--bg-subtle)]/60 p-3 text-xs leading-6 text-[var(--text-secondary)]">
                {qa.answer}
              </p>
            </div>
          );
        })}
      </div>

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
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">新增校准 QA</h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                aria-label="关闭窗口"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  标准问法 <span className="text-[var(--status-danger-text)]">*</span>
                </label>
                <input
                  required
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="例如：新生团组织关系智慧团建怎么转接？"
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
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
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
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
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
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
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="pb-safe flex justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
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
