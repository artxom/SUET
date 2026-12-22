import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileCheck2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { CollegeConfig, PolicyChunk, PolicyDocument } from '@shared/types';
import { createPolicy, previewCleanPolicy } from '../../api/client';

interface PolicyImportDialogProps {
  open: boolean;
  college: CollegeConfig;
  activePolicies: PolicyDocument[];
  demoMode: boolean;
  onClose: () => void;
  onPublished: (message: string) => Promise<void> | void;
  onError: (message: string) => void;
}

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

const SAMPLE_MESSY_POLICY_TEXT = `==========================================
示范大学示范学院学生工作办公室红头文件
==========================================
第一条   新生军训免训与缓训
申请条件
2026级新生因身体原因无法参加正常军训
的，须在开训前3天提交二级甲等及以上医院
出具的诊断证明书，经校医院复核后报学院
审批。
- 1 -
第二条   军训服装与请假考勤规定
军训期间实行严格考勤，累计缺勤超过总训
练时长三分之一者，本次军训成绩按不合格
计，须随下一届新生重新补训。
第 2 页 共 2 页`;

type WizardStep = 1 | 2 | 3;

export const PolicyImportDialog: React.FC<PolicyImportDialogProps> = ({
  open,
  college,
  activePolicies,
  demoMode,
  onClose,
  onPublished,
  onError,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<WizardStep>(1);
  const [title, setTitle] = useState('');
  const [docCode, setDocCode] = useState('院学字〔2026〕新发');
  const [department, setDepartment] = useState('学院学生工作办公室');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [cohort, setCohort] = useState(college.defaultCohort);
  const [rawContent, setRawContent] = useState('');
  const [supersedeDocId, setSupersedeDocId] = useState('');

  const [preview, setPreview] = useState<{
    cleanedText: string;
    removedArtifacts: string[];
    chunks: PolicyChunk[];
  } | null>(null);

  const [publishedReceipt, setPublishedReceipt] = useState<{
    policy: PolicyDocument;
    archivedOldDocTitle?: string;
    removedArtifacts: string[];
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setStep(1);
      setTitle('');
      setDocCode('院学字〔2026〕新发');
      setDepartment('学院学生工作办公室');
      setAcademicYear('2026-2027');
      setCohort(college.defaultCohort);
      setRawContent('');
      setSupersedeDocId('');
      setPreview(null);
      setPublishedReceipt(null);
      setInlineError(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, college.defaultCohort]);

  if (!open) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (!file) return;

    setInlineError(null);

    if (!/\.(txt|md)$/i.test(file.name)) {
      setInlineError('仅支持上传 .txt 或 .md 纯文本文件');
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setInlineError('文件大小不能超过 2 MB');
      return;
    }

    if (file.size === 0) {
      setInlineError('文件内容为空');
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      setInlineError('读取文件失败，请确认文件为 UTF-8 编码纯文本');
    };
    reader.onload = () => {
      const text = String(reader.result || '');
      if (text.includes('\u0000')) {
        setInlineError('检测到二进制内容，请上传纯文本 .txt 或 .md 文件');
        return;
      }
      if (!text.trim()) {
        setInlineError('文件正文为空');
        return;
      }
      if (!title.trim()) {
        setTitle(file.name.replace(/\.(md|txt)$/i, ''));
      }
      setRawContent(text);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleLoadSample = () => {
    setTitle('2026级新生军训免训与考勤管理办法');
    setDocCode('院学字〔2026〕19号');
    setDepartment('学院学生工作办公室');
    setAcademicYear('2026-2027');
    setCohort(college.defaultCohort);
    setRawContent(SAMPLE_MESSY_POLICY_TEXT);
    setInlineError(null);
  };

  const handlePreviewStep = async () => {
    if (!title.trim() || !rawContent.trim()) {
      setInlineError('请填写制度标题与原文内容');
      return;
    }
    setInlineError(null);
    setBusy(true);
    try {
      const res = await previewCleanPolicy({
        title: title.trim(),
        docCode: docCode.trim() || '院学字〔2026〕新发',
        department: department.trim() || '学院学生工作办公室',
        academicYear: academicYear.trim() || '2026-2027',
        targetCohorts: [cohort],
        rawContent,
      });
      setPreview(res);
      setStep(2);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '文档清洗失败';
      setInlineError(msg);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    setInlineError(null);
    setBusy(true);
    try {
      const res = await createPolicy({
        title: title.trim(),
        docCode: docCode.trim() || '院学字〔2026〕新发',
        department: department.trim() || '学院学生工作办公室',
        academicYear: academicYear.trim() || '2026-2027',
        targetCohorts: [cohort],
        rawContent,
        supersedeDocId: supersedeDocId || undefined,
      });
      setPublishedReceipt({
        policy: res.policy,
        archivedOldDocTitle: res.archivedOldDocTitle,
        removedArtifacts: res.removedArtifacts,
      });
      setStep(3);
      await onPublished(
        res.archivedOldDocTitle
          ? `已发布《${res.policy.title}》，并归档旧版《${res.archivedOldDocTitle}》`
          : `已发布《${res.policy.title}》（${res.policy.chunks.length} 条条款）`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '发布失败';
      setInlineError(msg);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  const steps: Array<{ id: WizardStep; label: string }> = [
    { id: 1, label: '导入原文' },
    { id: 2, label: '核对切片' },
    { id: 3, label: '发布回执' },
  ];

  return (
    <dialog
      ref={dialogRef}
      data-size="lg"
      data-sheet="mobile"
      className="hig-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busy) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
        {/* Header + Stepper */}
        <div className="border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">导入制度文档</h3>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              aria-label="关闭导入窗口"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <ol className="mt-3 flex items-center gap-2 text-xs">
            {steps.map((s, idx) => {
              const active = step === s.id;
              const done = step > s.id;
              return (
                <React.Fragment key={s.id}>
                  <li className="flex items-center gap-1.5">
                    <span
                      className={`tnum flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                        done
                          ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                          : active
                            ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {s.id}
                    </span>
                    <span
                      className={
                        active
                          ? 'font-semibold text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)]'
                      }
                    >
                      {s.label}
                    </span>
                  </li>
                  {idx < steps.length - 1 && (
                    <span className="h-px flex-1 bg-[var(--border-subtle)]" />
                  )}
                </React.Fragment>
              );
            })}
          </ol>
        </div>

        {/* Step 1: Input raw document */}
        {step === 1 && (
          <>
            <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {inlineError && (
                <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger-text)]">
                  {inlineError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    制度标题 <span className="text-[var(--status-danger-text)]">*</span>
                  </label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="例如：2026级新生军训免训与考勤管理办法"
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    文号
                  </label>
                  <input
                    value={docCode}
                    onChange={(e) => setDocCode(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    适用年级
                  </label>
                  <select
                    value={cohort}
                    onChange={(e) => setCohort(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="全年级">全年级</option>
                    {college.cohorts.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    发文部门
                  </label>
                  <input
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    生效学年
                  </label>
                  <input
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="tnum w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[var(--text-secondary)]">
                    制度原文 <span className="text-[var(--status-danger-text)]">*</span>
                  </label>
                  <div className="flex items-center gap-2">
                    {demoMode && (
                      <button
                        type="button"
                        onClick={handleLoadSample}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--bg-hover)]"
                      >
                        载入示例文档
                      </button>
                    )}
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>上传 .txt / .md</span>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".txt,.md,text/plain,text/markdown"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
                <textarea
                  rows={8}
                  value={rawContent}
                  onChange={(e) => setRawContent(e.target.value)}
                  placeholder="粘贴制度原文或上传 .txt / .md（上限 2 MB）"
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="pb-safe flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy || !title.trim() || !rawContent.trim()}
                onClick={handlePreviewStep}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {busy ? '清洗中...' : '下一步：核对切片'}
              </button>
            </div>
          </>
        )}

        {/* Step 2: Review cleaned chunks & supersede */}
        {step === 2 && preview && (
          <>
            <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {inlineError && (
                <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger-text)]">
                  {inlineError}
                </div>
              )}

              {/* Cleaning Diagnostics */}
              <div className="rounded-2xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-3.5 text-xs text-[var(--status-success-text)]">
                <div className="tnum font-semibold">
                  清洗完成 · 提取 {preview.chunks.length} 条条款
                </div>
                {preview.removedArtifacts.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 opacity-90">
                    {preview.removedArtifacts.map((item, idx) => (
                      <li key={idx}>• {item}</li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Optional archive old doc */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  替代旧版制度（可选）
                </label>
                <select
                  value={supersedeDocId}
                  onChange={(e) => setSupersedeDocId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option value="">不替代旧版</option>
                  {activePolicies.map((p) => (
                    <option key={p.id} value={p.id}>
                      发布时归档：《{p.title}》（{p.academicYear}）
                    </option>
                  ))}
                </select>
              </div>

              {/* Clause Preview */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--text-muted)]">条款切片预览</div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {preview.chunks.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs"
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-[var(--accent)]">
                          {c.clauseNumber} · {c.heading}
                        </span>
                        <span className="tnum shrink-0 text-[10.5px] text-[var(--text-muted)]">
                          {c.keywords.length} 词
                        </span>
                      </div>
                      <p className="line-clamp-3 leading-relaxed text-[var(--text-secondary)]">
                        {c.content}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="pb-safe flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setInlineError(null);
                  setStep(1);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                修改原文
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handlePublish}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busy ? '发布中...' : '发布生效'}
              </button>
            </div>
          </>
        )}

        {/* Step 3: Receipt */}
        {step === 3 && publishedReceipt && (
          <>
            <div className="subtle-scroll flex-1 space-y-5 overflow-y-auto px-5 py-7">
              <div className="text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]">
                  <FileCheck2 className="h-6 w-6" />
                </div>
                <h4 className="mt-3 text-lg font-semibold text-[var(--text-primary)]">
                  制度已发布生效
                </h4>
                <p className="tnum mt-1 text-xs text-[var(--text-muted)]">
                  {publishedReceipt.policy.docCode} · {publishedReceipt.policy.academicYear} ·{' '}
                  {publishedReceipt.policy.chunks.length} 条条款
                </p>
              </div>

              <div className="mx-auto max-w-md overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)] text-xs">
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="text-[var(--text-muted)]">制度名称</span>
                  <span className="text-right font-medium text-[var(--text-primary)]">
                    《{publishedReceipt.policy.title}》
                  </span>
                </div>
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="text-[var(--text-muted)]">适用年级</span>
                  <span className="text-right font-medium text-[var(--text-primary)]">
                    {publishedReceipt.policy.targetCohorts.join(' / ')}
                  </span>
                </div>
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="text-[var(--text-muted)]">有效条款</span>
                  <span className="tnum font-medium text-[var(--text-primary)]">
                    {publishedReceipt.policy.chunks.length} 条
                  </span>
                </div>
                {publishedReceipt.archivedOldDocTitle && (
                  <div className="flex justify-between gap-4 px-4 py-2.5">
                    <span className="text-[var(--text-muted)]">已自动归档</span>
                    <span className="text-right font-medium text-[var(--status-warning-text)]">
                      《{publishedReceipt.archivedOldDocTitle}》
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="pb-safe flex justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-[var(--accent)] px-6 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
              >
                完成
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
};
