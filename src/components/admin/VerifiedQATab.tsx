import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import type { VerifiedQA } from '@shared/types';
import {
  createVerifiedQA,
  deleteVerifiedQA,
  updateVerifiedQA,
  updateVerifiedQAStatus,
} from '../../api/client';
import { formatDateTime } from '../../utils/theme';
import { ConfirmDialog } from './ConfirmDialog';

interface VerifiedQATabProps {
  qas: VerifiedQA[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

const DEFAULT_COHORT_PRESETS = [
  '全年级',
  '2023级大四',
  '2026级新生',
  '2025级本科生',
  '2024级及以上',
];

function parseCohortList(raw: string): string[] {
  const list = Array.from(
    new Set(
      raw
        .split(/[\n，,、；;/]/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  return list.length > 0 ? list : ['全年级'];
}

export const VerifiedQATab: React.FC<VerifiedQATabProps> = ({ qas, onRefresh, onToast }) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingQA, setEditingQA] = useState<VerifiedQA | null>(null);
  const [question, setQuestion] = useState('');
  const [variants, setVariants] = useState('');
  const [answer, setAnswer] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [docCode, setDocCode] = useState('');
  const [clauseNumber, setClauseNumber] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [targetCohortsInput, setTargetCohortsInput] = useState('全年级');
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VerifiedQA | null>(null);
  const [deleting, setDeleting] = useState(false);

  const activeCount = useMemo(() => qas.filter((q) => q.status === 'active').length, [qas]);

  const cohortPresetOptions = useMemo(() => {
    const set = new Set<string>(DEFAULT_COHORT_PRESETS);
    for (const item of qas) {
      for (const c of item.targetCohorts) {
        if (c.trim()) set.add(c.trim());
      }
    }
    return Array.from(set);
  }, [qas]);

  const activeCohortSelection = useMemo(
    () => parseCohortList(targetCohortsInput),
    [targetCohortsInput]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return qas.filter((item) => {
      if (filter !== 'all' && item.status !== filter) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.docTitle.toLowerCase().includes(q) ||
        item.docCode.toLowerCase().includes(q) ||
        item.clauseNumber.toLowerCase().includes(q) ||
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

  const closeEditorModal = () => {
    if (saving) return;
    setModalOpen(false);
    setEditingQA(null);
  };

  const openCreateModal = () => {
    setEditingQA(null);
    setQuestion('');
    setVariants('');
    setAnswer('');
    setDocTitle('');
    setDocCode('');
    setClauseNumber('');
    setAcademicYear('2026-2027');
    setTargetCohortsInput('全年级');
    setModalOpen(true);
  };

  const openEditModal = (qa: VerifiedQA) => {
    setEditingQA(qa);
    setQuestion(qa.question);
    setVariants(qa.variants.join('，'));
    setAnswer(qa.answer);
    setDocTitle(qa.docTitle);
    setDocCode(qa.docCode);
    setClauseNumber(qa.clauseNumber);
    setAcademicYear(qa.academicYear || '2026-2027');
    setTargetCohortsInput((qa.targetCohorts.length > 0 ? qa.targetCohorts : ['全年级']).join('，'));
    setModalOpen(true);
  };

  const handleToggleCohortTag = (cohort: string) => {
    if (cohort === '全年级') {
      setTargetCohortsInput('全年级');
      return;
    }
    const current = parseCohortList(targetCohortsInput).filter((c) => c !== '全年级');
    const exists = current.includes(cohort);
    const next = exists ? current.filter((c) => c !== cohort) : [...current, cohort];
    setTargetCohortsInput(next.length > 0 ? next.join('，') : '全年级');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedQuestion = question.trim();
    const trimmedAnswer = answer.trim();
    if (!trimmedQuestion || !trimmedAnswer) return;

    const parsedVariants = Array.from(
      new Set(
        variants
          .split(/[\n，,；;]/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && s !== trimmedQuestion)
      )
    );
    const parsedCohorts = parseCohortList(targetCohortsInput);

    const payload = {
      question: trimmedQuestion,
      variants: parsedVariants,
      answer: trimmedAnswer,
      docTitle: docTitle.trim() || '学院学工办人工核准细则',
      docCode: docCode.trim() || '人工核准',
      clauseNumber: clauseNumber.trim() || '高频核准条款',
      academicYear: academicYear.trim() || '2026-2027',
      targetCohorts: parsedCohorts,
    };

    setSaving(true);
    try {
      if (editingQA) {
        const res = await updateVerifiedQA(editingQA.id, payload);
        setModalOpen(false);
        setEditingQA(null);
        setSelectedId(res.qa.id);
        await onRefresh();
        onToast('校准 QA 已更新并立即生效');
      } else {
        const res = await createVerifiedQA(payload);
        setModalOpen(false);
        setEditingQA(null);
        if (filter === 'archived') {
          setFilter('active');
        }
        if (query) {
          setQuery('');
        }
        setSelectedId(res.qa.id);
        await onRefresh();
        onToast('校准 QA 已生效（最高优先级直出）');
      }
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

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    const currentIndex = filtered.findIndex((item) => item.id === targetId);
    const remaining = filtered.filter((item) => item.id !== targetId);
    const fallbackId =
      remaining.length === 0
        ? null
        : remaining[Math.min(currentIndex >= 0 ? currentIndex : 0, remaining.length - 1)].id;

    setDeleting(true);
    try {
      await deleteVerifiedQA(targetId);
      setDeleteTarget(null);
      setSelectedId(fallbackId);
      await onRefresh();
      onToast('已删除该校准 QA');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setDeleting(false);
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
          onClick={openCreateModal}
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
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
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
                      className={`text-[13px] leading-snug font-semibold ${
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
                  <h3 className="mt-1.5 text-[15px] leading-snug font-semibold text-[var(--text-primary)]">
                    {selectedQA.question}
                  </h3>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedQA)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    编辑
                  </button>

                  <button
                    type="button"
                    disabled={togglingId === selectedQA.id}
                    onClick={() => handleToggle(selectedQA)}
                    className={`h-8 shrink-0 rounded-lg border px-2.5 text-xs font-medium transition disabled:opacity-50 ${
                      selectedQA.status === 'active'
                        ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                        : 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                    }`}
                  >
                    {selectedQA.status === 'active' ? '停用条目' : '重新启用'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(selectedQA)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--status-danger-text)] transition hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </button>
                </div>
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
                    <dt className="text-[var(--text-muted)]">适用年级</dt>
                    <dd className="text-right text-[var(--text-secondary)]">
                      {selectedQA.targetCohorts.join(' / ')}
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

      {/* Create / Edit QA Native Dialog */}
      {modalOpen && (
        <dialog
          ref={dialogRef}
          data-sheet="mobile"
          className="hig-dialog"
          onCancel={(e) => {
            e.preventDefault();
            closeEditorModal();
          }}
          onClick={(e) => {
            if (e.target === dialogRef.current) closeEditorModal();
          }}
        >
          <form
            onSubmit={handleSubmit}
            className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {editingQA ? '编辑校准 QA' : '新增校准 QA'}
                </h3>
                {(!editingQA || editingQA.status === 'active') && (
                  <span className="inline-flex items-center rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--status-success-text)]">
                    最高优先级 · 零思考直出
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={closeEditorModal}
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
                  相似问法（逗号或换行分隔）
                </label>
                <textarea
                  rows={2}
                  value={variants}
                  onChange={(e) => setVariants(e.target.value)}
                  placeholder="智慧团建转接，团员档案怎么交"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    依据文件
                  </label>
                  <input
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="学院学工办人工核准细则"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    发文字号
                  </label>
                  <input
                    value={docCode}
                    onChange={(e) => setDocCode(e.target.value)}
                    placeholder="人工核准"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    条款号
                  </label>
                  <input
                    value={clauseNumber}
                    onChange={(e) => setClauseNumber(e.target.value)}
                    placeholder="高频核准条款"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    适用学年
                  </label>
                  <input
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    placeholder="2026-2027"
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  适用年级（逗号分隔或点选标签）
                </label>
                <input
                  value={targetCohortsInput}
                  onChange={(e) => setTargetCohortsInput(e.target.value)}
                  placeholder="全年级"
                  className={inputClass}
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {cohortPresetOptions.map((cohort) => {
                    const selected = activeCohortSelection.includes(cohort);
                    return (
                      <button
                        key={cohort}
                        type="button"
                        onClick={() => handleToggleCohortTag(cohort)}
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {cohort}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pb-safe flex justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3.5">
              <button
                type="button"
                disabled={saving}
                onClick={closeEditorModal}
                className="h-8 rounded-lg border border-[var(--border-subtle)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving || !question.trim() || !answer.trim()}
                className="h-8 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {saving ? '保存中...' : editingQA ? '保存修改' : '保存生效'}
              </button>
            </div>
          </form>
        </dialog>
      )}

      {/* Delete QA Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除校准 QA"
        description={
          deleteTarget
            ? `确定删除「${deleteTarget.question}」吗？删除后该核准答复将立即下线且不可恢复。`
            : ''
        }
        confirmLabel="确认删除"
        cancelLabel="取消"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
