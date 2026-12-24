import React from 'react';
import {
  CheckCircle2,
  ClipboardEdit,
  HeartHandshake,
  Lock,
  Phone,
} from 'lucide-react';
import type { CollegeConfig } from '@shared/types';
import { extractOfficialPhones, type ChatMessage } from '../../utils/chatHelpers';

export interface AnswerAuxiliaryBlocksProps {
  message: ChatMessage;
  college: CollegeConfig;
  isStudentMode: boolean;
  onOpenForm: (formId: string, messageId?: string) => void;
}

export const AnswerAuxiliaryBlocks: React.FC<AnswerAuxiliaryBlocksProps> = ({
  message,
  college,
  isStudentMode,
  onOpenForm,
}) => {
  const response = message.response;
  const mentalHealthAlert = response?.mentalHealthAlert ?? message.liveMentalHealthAlert;
  const isCrisis =
    response?.guardrail?.category === 'mental_health_care' ||
    mentalHealthAlert?.level === 'crisis';
  const isMentalConcern = !isCrisis && mentalHealthAlert?.level === 'concern';
  const activeSuggestedForm = response?.suggestedForm ?? message.liveSuggestedForm;
  const counselorFallback = response?.counselorFallback?.show
    ? response.counselorFallback
    : undefined;
  const receipt = message.submittedFormReceipt;

  if (!isCrisis && !isMentalConcern && !activeSuggestedForm && !receipt && !counselorFallback) {
    return null;
  }

  const counselingPhone = extractOfficialPhones(
    college.counselorContact.counselingCenterHotline,
  )[0];
  const emergencyPhone = extractOfficialPhones(college.counselorContact.emergencyHotline)[0];
  const fallbackPhone = counselorFallback
    ? extractOfficialPhones(counselorFallback.phone)[0]
    : undefined;
  const maskedEntries = receipt ? Object.entries(receipt.maskedSummary ?? {}) : [];

  return (
    <div className="mt-3.5 space-y-3">
      {/* 1. 24-Hour Campus Crisis & Care Hotline Card */}
      {isCrisis && (
        <div
          data-mental-health-alert="crisis"
          className="rounded-2xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3.5 sm:p-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--status-danger-text)]">
            <HeartHandshake className="h-4.5 w-4.5 shrink-0" />
            <span>24 小时校园支持与应急热线</span>
          </div>

          <div className="mt-2.5 space-y-2 text-[13px] text-[var(--text-primary)]">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] px-3 py-2.5">
              <span className="tnum min-w-0 flex-1 text-xs leading-relaxed">
                {college.counselorContact.counselingCenterHotline}
              </span>
              {counselingPhone && (
                <a
                  href={`tel:${counselingPhone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg bg-[var(--status-danger-text)] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>拨打</span>
                </a>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] px-3 py-2.5">
              <span className="tnum min-w-0 flex-1 text-xs leading-relaxed">
                {college.counselorContact.emergencyHotline}
              </span>
              {emergencyPhone && (
                <a
                  href={`tel:${emergencyPhone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>拨打</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 1b. Calm Non-Alarmist Psychological Support Card (Latent Concern) */}
      {isMentalConcern && mentalHealthAlert && (
        <div
          data-mental-health-alert="concern"
          className="rounded-2xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] p-3.5 sm:p-4"
        >
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--status-info-text)]">
            <HeartHandshake className="h-4 w-4 shrink-0" />
            <span>{mentalHealthAlert.title || '校园心理支持随时在你身边'}</span>
          </div>

          {mentalHealthAlert.message && (
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              {mentalHealthAlert.message}
            </p>
          )}

          {college.counselorContact.counselingCenterHotline && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
              <span className="tnum min-w-0 flex-1 text-xs leading-relaxed text-[var(--text-primary)]">
                {college.counselorContact.counselingCenterHotline}
              </span>
              {counselingPhone && (
                <a
                  href={`tel:${counselingPhone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-[var(--status-info-text)] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>联系咨询</span>
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. Encrypted Privacy Form Redirect Card */}
      {activeSuggestedForm && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)] p-3.5 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--text-primary)]">
              <Lock className="h-4 w-4 shrink-0 text-[var(--status-privacy-text)]" />
              <span className="truncate">{activeSuggestedForm.title}</span>
            </div>
            {activeSuggestedForm.subtitle && (
              <div className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                {activeSuggestedForm.subtitle}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenForm(activeSuggestedForm.id, message.id)}
            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold transition ${
              receipt
                ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                : 'bg-[var(--accent)] text-[var(--accent-text)] hover:bg-[var(--accent-hover)]'
            }`}
          >
            <ClipboardEdit className="h-4 w-4" />
            <span>{receipt ? '再次填写' : '填写加密表单'}</span>
          </button>
        </div>
      )}

      {/* 3. Submitted Encrypted Form Receipt Card (Apple Pay Style) */}
      {receipt && (
        <div className="rounded-2xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-[var(--status-success-text)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="truncate">{receipt.formName} · 已提交</span>
            </div>
            <span className="tnum shrink-0 rounded-full bg-[var(--bg-surface)]/85 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
              回执 {receipt.receiptNo || receipt.submissionId}
            </span>
          </div>

          {receipt.approvalHint && (
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {receipt.approvalHint}
            </p>
          )}

          {maskedEntries.length > 0 && (
            <dl className="mt-2.5 divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 text-xs">
              {maskedEntries.slice(0, isStudentMode ? 4 : 6).map(([label, val]) => (
                <div
                  key={label}
                  className="flex items-baseline justify-between gap-3 px-3 py-1.5"
                >
                  <dt className="shrink-0 text-[var(--text-muted)]">{label}</dt>
                  <dd className="tnum truncate text-right font-medium text-[var(--text-primary)]">
                    {val}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {/* 4. No-Evidence Counselor Verification Card */}
      {counselorFallback && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 p-3.5 text-[13px]">
          <div className="font-semibold text-[var(--text-primary)]">学院学工办人工核实</div>
          <div className="mt-1.5 space-y-1 text-[var(--text-secondary)]">
            <div>地点：{counselorFallback.office}</div>
            <div className="tnum">
              电话：
              {fallbackPhone ? (
                <a
                  href={`tel:${fallbackPhone.replace(/[^\d+]/g, '')}`}
                  className="font-medium text-[var(--accent)] underline decoration-[var(--accent)]/30 underline-offset-2"
                >
                  {counselorFallback.phone}
                </a>
              ) : (
                counselorFallback.phone
              )}
            </div>
            <div className="tnum text-xs text-[var(--text-muted)]">
              {counselorFallback.workingHours}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
