import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Globe,
  Info,
  MapPin,
  RotateCcw,
} from 'lucide-react';
import type { Citation, StructuredAnswer } from '@shared/types';
import { RichText } from '../RichText';

export interface StructuredAnswerBodyProps {
  structuredAnswer?: StructuredAnswer;
  fallbackMarkdown: string;
  citations?: Citation[];
  isStreaming?: boolean;
  onCitationClick?: (index: number) => void;
  compact?: boolean;
}

function channelLabel(channel?: 'online' | 'offline' | 'hybrid'): string {
  if (channel === 'online') return '线上';
  if (channel === 'hybrid') return '线上+现场';
  return '现场';
}

function isSafeHttpUrl(url?: string): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

const GENERIC_STEP_TITLE_REGEX =
  /^(?:(?:步骤|要点|建议|事项|条目|第)\s*[\d一二三四五六七八九十百]+(?:\s*[步条项点])?|step\s*\d+)$/i;

function resolveDisplayStepTitle(title?: string, detail?: string): string {
  const trimmedTitle = (title ?? '').trim();
  const trimmedDetail = (detail ?? '').trim();
  if (!trimmedTitle) return '';
  if (trimmedDetail && GENERIC_STEP_TITLE_REGEX.test(trimmedTitle)) {
    return '';
  }
  return trimmedTitle;
}

export const StructuredAnswerBody: React.FC<StructuredAnswerBodyProps> = ({
  structuredAnswer,
  fallbackMarkdown,
  isStreaming = false,
  onCitationClick,
  compact = false,
}) => {
  const [checkedMaterials, setCheckedMaterials] = useState<Record<string, boolean>>({});
  const [notesOpen, setNotesOpen] = useState(false);

  const materials = structuredAnswer?.materials ?? [];
  const checkedCount = useMemo(
    () => materials.filter((item) => checkedMaterials[item.id]).length,
    [materials, checkedMaterials],
  );
  const requiredMaterials = useMemo(
    () => materials.filter((item) => item.required),
    [materials],
  );
  const allRequiredChecked =
    requiredMaterials.length > 0 &&
    requiredMaterials.every((item) => Boolean(checkedMaterials[item.id]));

  // During streaming, always render clean natural language markdown with zero JSON flicker
  if (isStreaming) {
    return (
      <RichText
        content={fallbackMarkdown}
        isStreaming
        onCitationClick={onCitationClick}
      />
    );
  }

  const hasStructuredContent = Boolean(
    structuredAnswer &&
      (structuredAnswer.summary?.trim() ||
        (structuredAnswer.steps && structuredAnswer.steps.length > 0) ||
        (structuredAnswer.materials && structuredAnswer.materials.length > 0) ||
        (structuredAnswer.notes && structuredAnswer.notes.length > 0)),
  );

  if (!structuredAnswer || !hasStructuredContent) {
    return (
      <RichText
        content={fallbackMarkdown}
        isStreaming={false}
        onCitationClick={onCitationClick}
      />
    );
  }

  const steps = structuredAnswer.steps ?? [];
  const stepsLabel = structuredAnswer.stepsLabel?.trim() || '办理步骤';
  const stepsUnit = structuredAnswer.stepsUnit?.trim() || '步';
  const notes = structuredAnswer.notes ?? [];
  const isMultiBlockSummary =
    steps.length === 0 && Boolean(structuredAnswer.summary?.trim().includes('\n'));

  const toggleMaterial = (id: string) => {
    setCheckedMaterials((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className={compact ? 'space-y-3' : 'space-y-3.5'}>
      {/* 1. Direct One-Sentence Core Conclusion (or Full Multi-Section Markdown) */}
      {structuredAnswer.summary?.trim() && (
        <RichText
          content={structuredAnswer.summary}
          onCitationClick={onCitationClick}
          className={
            isMultiBlockSummary
              ? '!text-[15px] !leading-[1.72] text-[var(--text-primary)]'
              : '!text-[15px] !leading-[1.68] font-medium text-[var(--text-primary)]'
          }
        />
      )}

      {/* Optional Online Entry Pill */}
      {structuredAnswer.onlineEntry?.trim() && (
        <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3 py-2 text-xs">
          <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          <span className="shrink-0 text-[var(--text-muted)]">线上入口</span>
          {isSafeHttpUrl(structuredAnswer.onlineEntry) ? (
            <a
              href={structuredAnswer.onlineEntry.trim()}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 truncate font-medium text-[var(--accent)] underline decoration-[var(--accent)]/30 underline-offset-2"
            >
              {structuredAnswer.onlineEntry.trim()}
            </a>
          ) : (
            <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">
              {structuredAnswer.onlineEntry}
            </span>
          )}
        </div>
      )}

      {/* 2. Compact Apple Inset Grouped Steps List */}
      {steps.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-0.5 text-[11.5px] font-medium text-[var(--text-muted)]">
            <span>{stepsLabel}</span>
            <span className="tnum">
              {steps.length} {stepsUnit}
            </span>
          </div>

          <ol className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30">
            {steps.map((step) => {
              const trimmedDetail = (step.detail ?? '').trim();
              const displayTitle = resolveDisplayStepTitle(step.title, trimmedDetail);
              const hasDistinctDetail = Boolean(trimmedDetail && trimmedDetail !== displayTitle);
              const metaBadges =
                step.channel || step.durationHint ? (
                  <div className="flex shrink-0 items-center gap-1">
                    {step.channel && (
                      <span className="rounded-md bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                        {channelLabel(step.channel)}
                      </span>
                    )}
                    {step.durationHint && (
                      <span className="tnum rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                        {step.durationHint}
                      </span>
                    )}
                  </div>
                ) : null;

              return (
                <li
                  key={step.stepNo}
                  className={`flex items-start gap-2.5 ${compact ? 'px-3 py-2.5' : 'px-3.5 py-3'}`}
                >
                  <span className="tnum mt-0.5 flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-semibold text-[var(--accent)]">
                    {step.stepNo}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    {displayTitle ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-[13.5px] font-semibold leading-snug text-[var(--text-primary)]">
                            {displayTitle}
                          </span>
                          {metaBadges}
                        </div>

                        {hasDistinctDetail && (
                          <RichText
                            content={trimmedDetail}
                            onCitationClick={onCitationClick}
                            className="!space-y-1 !text-[13px] !leading-relaxed !text-[var(--text-secondary)]"
                          />
                        )}
                      </>
                    ) : (
                      <div className="space-y-1">
                        {trimmedDetail && (
                          <RichText
                            content={trimmedDetail}
                            onCitationClick={onCitationClick}
                            className="!space-y-1 !text-[13.5px] !leading-relaxed !text-[var(--text-primary)]"
                          />
                        )}
                        {metaBadges && <div className="pt-0.5">{metaBadges}</div>}
                      </div>
                    )}

                    {step.location && (
                      <div className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent)]">
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span>{step.location}</span>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {/* 3. Checkable Materials Checklist */}
      {materials.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-0.5 text-[11.5px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)]">
              <span>准备材料</span>
              <span className="tnum rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                {checkedCount}/{materials.length}
              </span>
              {allRequiredChecked && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--status-success-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--status-success-text)]">
                  <CheckCircle2 className="h-3 w-3" />
                  必带已齐
                </span>
              )}
            </span>

            {checkedCount > 0 && (
              <button
                type="button"
                onClick={() => setCheckedMaterials({})}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>重置</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {materials.map((item) => {
              const checked = Boolean(checkedMaterials[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggleMaterial(item.id)}
                  className={`flex min-h-[46px] w-full items-start gap-2.5 px-3 py-2.5 text-left transition ${
                    checked ? 'bg-[var(--status-success-bg)]/35' : 'hover:bg-[var(--bg-subtle)]/50'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition ${
                      checked
                        ? 'border-[var(--status-success-text)] bg-[var(--status-success-text)] text-white'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[13px] font-semibold transition ${
                          checked
                            ? 'text-[var(--text-muted)] line-through'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {item.name}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          item.required
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {item.required ? '必带' : '可选'}
                      </span>
                    </div>
                    {item.sourceHint && (
                      <div className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {item.sourceHint}
                      </div>
                    )}
                    {item.note && (
                      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {item.note}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Optional Fallback Extra Markdown */}
      {structuredAnswer.extraMarkdown?.trim() && (
        <RichText
          content={structuredAnswer.extraMarkdown}
          onCitationClick={onCitationClick}
          className="!text-[13.5px] !leading-relaxed !text-[var(--text-secondary)]"
        />
      )}

      {/* 4. Quiet Default-Collapsed Notes (Zero Yellow Warning Wall) */}
      {notes.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35">
          <button
            type="button"
            aria-expanded={notesOpen}
            onClick={() => setNotesOpen((v) => !v)}
            className="flex min-h-[40px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span>注意事项</span>
              <span className="tnum text-[var(--text-muted)]">({notes.length})</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 text-[var(--text-muted)] transition-transform duration-200 ${
                notesOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {notesOpen && (
            <ul className="space-y-1.5 border-t border-[var(--border-subtle)] px-3 py-2.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              {notes.map((note, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--text-muted)]" />
                  <div className="min-w-0 flex-1">
                    <RichText
                      content={note}
                      onCitationClick={onCitationClick}
                      className="!space-y-1 !text-[12.5px] !leading-relaxed !text-[var(--text-secondary)]"
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
