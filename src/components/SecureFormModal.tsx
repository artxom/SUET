import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Lock,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { FormSchema, FormSubmissionRecord } from '@shared/types';
import { submitPrivateForm } from '../api/client';
import { formatFullDateTime } from '../utils/theme';

interface SecureFormModalProps {
  form: FormSchema | null;
  cohort: string;
  demoMode: boolean;
  onClose: () => void;
  onSubmitted: (record: FormSubmissionRecord, approvalHint?: string) => void;
}

export const SecureFormModal: React.FC<SecureFormModalProps> = ({
  form,
  cohort,
  demoMode,
  onClose,
  onSubmitted,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSecurityInfo, setShowSecurityInfo] = useState(false);
  const [receipt, setReceipt] = useState<{
    record: FormSubmissionRecord;
    approvalHint?: string;
  } | null>(null);

  useEffect(() => {
    if (!form) return;
    const initial: Record<string, string> = {};
    for (const f of form.fields) {
      if (f.type === 'radio' && f.options?.[0]) {
        initial[f.key] = f.options[0];
      } else {
        initial[f.key] = '';
      }
    }
    setValues(initial);
    setError(null);
    setReceipt(null);
    setShowSecurityInfo(false);
  }, [form?.id]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (form && !dialog.open) {
      dialog.showModal();
    } else if (!form && dialog.open) {
      dialog.close();
    }
  }, [form]);

  if (!form) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await submitPrivateForm({
        formId: form.id,
        cohort,
        values,
      });
      setReceipt({ record: res.record, approvalHint: res.approvalHint });
      onSubmitted(res.record, res.approvalHint);
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败，请检查填写内容');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFillSample = () => {
    if (form.id === 'leave_request') {
      const today = new Date().toISOString().slice(0, 10);
      const end = new Date(Date.now() + 1000 * 60 * 60 * 24 * 3).toISOString().slice(0, 10);
      setValues({
        studentName: '林思远',
        studentId: '2026040118',
        phone: '13812345678',
        leaveType: '病假',
        startDate: today,
        endDate: end,
        emergencyPhone: '13987654321',
        reason: '急性肠胃炎高烧，校医院转诊至市第一医院门诊，医嘱建议休息4天。',
      });
    } else if (form.id === 'financial_aid_precheck') {
      setValues({
        studentName: '陈明哲',
        studentId: '2026040209',
        idCard: '32010620080514481X',
        phone: '13766668888',
        difficultyCategory: '家庭成员重大疾病或突发意外变故',
        familyDetail:
          '家中4口人，父亲今年突发重病住院治疗，家庭主要收入中断，希望申请本学年困难认定。',
      });
    } else {
      setValues({
        studentName: '周予安',
        studentId: '2026040315',
        phone: '13655557777',
        currentMajor: '信息管理与信息系统',
        targetMajor: '计算机科学与技术',
        gpaRankBand: '前10%-30%（符合门槛）',
        hasFailedCourse: '无挂科、无违纪',
      });
    }
    setError(null);
  };

  return (
    <dialog
      ref={dialogRef}
      data-sheet="mobile"
      className="hig-dialog print-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div className="print-only-area flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
        {/* Calm Header */}
        <div className="no-print flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--status-privacy-bg)] text-[var(--status-privacy-text)]">
              <Lock className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                {receipt ? '提交回执' : form.title}
              </h3>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!receipt && demoMode && (
              <button
                type="button"
                onClick={handleFillSample}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--bg-hover)]"
              >
                填入示例
              </button>
            )}
            {!receipt && (
              <button
                type="button"
                aria-expanded={showSecurityInfo}
                onClick={() => setShowSecurityInfo((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">安全说明</span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform ${showSecurityInfo ? 'rotate-180' : ''}`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              aria-label="关闭表单"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Receipt View (Apple Pay style) */}
        {receipt ? (
          <>
            <div className="subtle-scroll flex-1 space-y-5 overflow-y-auto px-5 py-6 sm:px-7">
              {/* Centered Status Header */}
              <div className="text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h4 className="mt-3 text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                  预登记已提交
                </h4>
                <p className="tnum mt-1 text-xs text-[var(--text-muted)]">
                  {receipt.record.receiptNo} · {receipt.record.cohort} ·{' '}
                  {formatFullDateTime(receipt.record.submittedAt)}
                </p>
              </div>

              {/* Approval Hint Card */}
              {receipt.approvalHint && (
                <div className="rounded-2xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-4 py-3 text-xs leading-6 text-[var(--status-info-text)]">
                  <span className="font-semibold">审批提示：</span>
                  {receipt.approvalHint}
                </div>
              )}

              {/* Inset Grouped Masked Fields */}
              <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-4 py-2.5">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {receipt.record.formTitle}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--status-privacy-text)]">
                    <Lock className="h-2.5 w-2.5" />
                    已脱敏
                  </span>
                </div>
                <dl className="divide-y divide-[var(--border-subtle)] text-xs">
                  {Object.entries(receipt.record.maskedFields).map(([label, val]) => (
                    <div
                      key={label}
                      className="flex flex-col justify-between gap-1 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-4"
                    >
                      <dt className="shrink-0 text-[var(--text-muted)]">{label}</dt>
                      <dd className="tnum break-all font-medium text-[var(--text-primary)] sm:text-right">
                        {val}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              {/* Required Materials */}
              {receipt.record.requiredMaterials.length > 0 && (
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-4">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <ClipboardCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>需备材料</span>
                  </div>
                  <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {receipt.record.requiredMaterials.map((item, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent)]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Cryptographic Integrity Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3.5 py-2.5 text-[11px] text-[var(--text-muted)]">
                <span className="tnum font-mono">{receipt.record.encryptedDigest}</span>
                <span>{receipt.record.syncTarget}</span>
              </div>
            </div>

            <div className="no-print pb-safe flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <Printer className="h-3.5 w-3.5" />
                打印回执
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-[var(--accent)] px-6 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
              >
                完成
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* Collapsible Security Disclosure */}
              {showSecurityInfo && (
                <div className="space-y-1.5 rounded-xl border border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)] p-3.5 text-xs leading-relaxed text-[var(--status-privacy-text)]">
                  <p>{form.privacyNotice}</p>
                  <p className="opacity-85">{form.targetPlatformHint}</p>
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger-text)]">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {form.fields.map((field) => {
                  const fullWidth =
                    field.type === 'textarea' || field.type === 'radio' || field.type === 'select';
                  return (
                    <div key={field.key} className={fullWidth ? 'md:col-span-2' : ''}>
                      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                        <span>
                          {field.label}
                          {field.required && (
                            <span className="ml-0.5 text-[var(--status-danger-text)]">*</span>
                          )}
                        </span>
                        {field.isSensitive && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-[var(--status-privacy-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--status-privacy-text)]">
                            <Lock className="h-2.5 w-2.5" />
                            脱敏
                          </span>
                        )}
                      </label>

                      {field.type === 'textarea' ? (
                        <textarea
                          rows={3}
                          value={values[field.key] || ''}
                          onChange={(e) =>
                            setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          placeholder={field.placeholder}
                          required={field.required}
                          className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft-strong)]"
                        />
                      ) : field.type === 'select' ? (
                        <select
                          value={values[field.key] || ''}
                          onChange={(e) =>
                            setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          required={field.required}
                          className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2.5 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft-strong)]"
                        >
                          <option value="">请选择</option>
                          {field.options?.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.type === 'radio' ? (
                        <div className="flex flex-wrap gap-2">
                          {field.options?.map((opt) => {
                            const active = values[field.key] === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() =>
                                  setValues((prev) => ({ ...prev, [field.key]: opt }))
                                }
                                className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                                  active
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-text)]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <input
                          type={field.type}
                          value={values[field.key] || ''}
                          onChange={(e) =>
                            setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          placeholder={field.placeholder}
                          required={field.required}
                          className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft-strong)]"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="no-print pb-safe flex items-center justify-end gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-55"
              >
                <Lock className="h-3.5 w-3.5" />
                {submitting ? '提交中...' : '加密提交'}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
};
