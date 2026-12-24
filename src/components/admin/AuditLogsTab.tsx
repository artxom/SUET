import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, HeartHandshake, ShieldAlert, X } from 'lucide-react';
import type { AuditLogEntry, GuardrailCategory } from '@shared/types';
import { formatDateTime, formatFullDateTime } from '../../utils/theme';

interface AuditLogsTabProps {
  logs: AuditLogEntry[];
}

const CATEGORY_LABELS: Record<GuardrailCategory, string> = {
  prompt_injection: '越狱注入',
  sensitive_politics: '涉政违规',
  illegal_crime: '违法犯罪',
  campus_reputation: '涉校舆情',
  mental_health_care: '心理关怀',
  off_topic: '非校园事务',
  pii_in_chat: '隐私拦截',
};

const SEVERITY_LABELS: Record<AuditLogEntry['severity'], string> = {
  high: '高风险',
  medium: '中风险',
  low: '低风险',
};

function getAuditItemLabel(item: Pick<AuditLogEntry, 'category' | 'severity'>): string {
  if (item.category === 'mental_health_care') {
    if (item.severity === 'high') return '心理危机拦截';
    if (item.severity === 'medium') return '潜在心理关注';
  }
  return CATEGORY_LABELS[item.category];
}

function getMentalHealthStatusBadge(
  item: Pick<AuditLogEntry, 'category' | 'severity'>,
): { label: string; className: string } | null {
  if (item.category !== 'mental_health_care') return null;
  if (item.severity === 'high') {
    return {
      label: '危机阻断',
      className:
        'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]',
    };
  }
  if (item.severity === 'medium') {
    return {
      label: '后台关注 · 未阻断',
      className:
        'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]',
    };
  }
  return null;
}

function renderAuditDetailCard(item: AuditLogEntry) {
  const isMentalConcern = item.category === 'mental_health_care' && item.severity === 'medium';
  const isMentalCrisis = item.category === 'mental_health_care' && item.severity === 'high';
  const mentalBadge = getMentalHealthStatusBadge(item);

  return (
    <div className="space-y-4">
      {isMentalConcern && (
        <div
          data-audit-mental-tier="concern"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-3.5 py-2.5 text-xs text-[var(--status-info-text)]"
        >
          <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="leading-relaxed">
            常规对话中捕获的潜在情绪困扰信号，未中断会话，已向学生推送温和心理支持热线。建议辅导员结合日常情况酌情关心。
          </p>
        </div>
      )}

      {isMentalCrisis && (
        <div
          data-audit-mental-tier="crisis"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger-text)]"
        >
          <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="leading-relaxed">
            高危心理危机信号，已即时阻断常规回复并推送 24 小时校园心理与应急热线。
          </p>
        </div>
      )}

      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
        <div className="flex items-center justify-between gap-4 px-4 py-2.5">
          <span className="text-[var(--text-muted)]">事件分类</span>
          <span className="inline-flex flex-wrap items-center justify-end gap-1.5 font-semibold text-[var(--text-primary)]">
            <span>{getAuditItemLabel(item)}</span>
            {mentalBadge && (
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${mentalBadge.className}`}
              >
                {mentalBadge.label}
              </span>
            )}
          </span>
        </div>
        <div className="flex justify-between gap-4 px-4 py-2.5">
          <span className="text-[var(--text-muted)]">风险级别</span>
          <span
            className={`font-semibold ${
              item.severity === 'high'
                ? 'text-[var(--status-danger-text)]'
                : item.severity === 'medium'
                  ? 'text-[var(--status-warning-text)]'
                  : 'text-[var(--text-secondary)]'
            }`}
          >
            {SEVERITY_LABELS[item.severity]}
          </span>
        </div>
        <div className="flex justify-between gap-4 px-4 py-2.5">
          <span className="text-[var(--text-muted)]">适用年级</span>
          <span className="font-medium text-[var(--text-primary)]">{item.cohort}</span>
        </div>
        <div className="flex justify-between gap-4 px-4 py-2.5">
          <span className="text-[var(--text-muted)]">记录时间</span>
          <span className="tnum font-medium text-[var(--text-primary)]">
            {formatFullDateTime(item.timestamp)}
          </span>
        </div>
        <div className="flex justify-between gap-4 px-4 py-2.5">
          <span className="text-[var(--text-muted)]">判定原因</span>
          <span className="text-right font-medium text-[var(--text-primary)]">{item.reason}</span>
        </div>
        <div className="flex justify-between gap-4 px-4 py-2.5">
          <span className="text-[var(--text-muted)]">处置动作</span>
          <span className="text-right font-medium text-[var(--status-success-text)]">
            {item.actionTaken}
          </span>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3.5 text-xs">
        <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">脱敏后触发内容</div>
        <p className="break-all leading-relaxed text-[var(--text-primary)]">{item.maskedInput}</p>
      </div>
    </div>
  );
}

export const AuditLogsTab: React.FC<AuditLogsTabProps> = ({ logs }) => {
  const [severityFilter, setSeverityFilter] = useState<'all' | AuditLogEntry['severity']>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | GuardrailCategory>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileModalLog, setMobileModalLog] = useState<AuditLogEntry | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const filtered = useMemo(() => {
    return logs.filter((log) => {
      if (severityFilter !== 'all' && log.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && log.category !== categoryFilter) return false;
      return true;
    });
  }, [logs, severityFilter, categoryFilter]);

  const highCount = useMemo(() => logs.filter((l) => l.severity === 'high').length, [logs]);
  const mediumCount = useMemo(() => logs.filter((l) => l.severity === 'medium').length, [logs]);
  const lowCount = useMemo(() => logs.filter((l) => l.severity === 'low').length, [logs]);

  const selectedLog = useMemo(() => {
    if (filtered.length === 0) return null;
    if (selectedId) {
      const hit = filtered.find((l) => l.id === selectedId);
      if (hit) return hit;
    }
    return filtered[0];
  }, [filtered, selectedId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (mobileModalLog && !dialog.open) {
      dialog.showModal();
    } else if (!mobileModalLog && dialog.open) {
      dialog.close();
    }
  }, [mobileModalLog]);

  if (logs.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-12 text-center text-xs text-[var(--text-muted)]">
        <ShieldAlert className="mx-auto mb-2 h-7 w-7 opacity-35" />
        暂无审计拦截记录
      </div>
    );
  }

  return (
    <>
      <div className="space-y-4">
        {/* Desktop Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg bg-[var(--bg-subtle)] p-0.5">
            {(
              [
                ['all', `全部 ${logs.length}`],
                ['high', `高风险 ${highCount}`],
                ['medium', `中风险 ${mediumCount}`],
                ['low', `低风险 ${lowCount}`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSeverityFilter(id)}
                className={`tnum rounded-[6px] px-3 py-1 text-xs font-medium transition ${
                  severityFilter === id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="按围栏分类筛选"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | GuardrailCategory)}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="all">全部分类</option>
            {(Object.keys(CATEGORY_LABELS) as GuardrailCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>

        {/* Apple Wallet Desktop Master-Detail */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-10 text-center text-xs text-[var(--text-muted)]">
            当前筛选条件下暂无审计记录
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* Left Transaction List */}
            <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-7">
              {filtered.map((log) => {
                const isSelected = selectedLog?.id === log.id;
                const mentalBadge = getMentalHealthStatusBadge(log);
                return (
                  <button
                    key={log.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(log.id);
                      if (window.innerWidth < 1024) {
                        setMobileModalLog(log);
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent-soft)]/70'
                        : 'hover:bg-[var(--bg-subtle)]/50'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          log.severity === 'high'
                            ? 'bg-[var(--status-danger-text)]'
                            : log.severity === 'medium'
                              ? 'bg-[var(--status-warning-text)]'
                              : 'bg-[var(--text-muted)]'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                            {getAuditItemLabel(log)}
                          </span>
                          {mentalBadge && (
                            <span
                              className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${mentalBadge.className}`}
                            >
                              {mentalBadge.label}
                            </span>
                          )}
                          <span className="text-[11px] text-[var(--text-muted)]">{log.cohort}</span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                          {log.maskedInput}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <span className="tnum">{formatDateTime(log.timestamp)}</span>
                      <ChevronRight className="h-3.5 w-3.5 opacity-60 lg:hidden" />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Desktop Inspection Receipt */}
            {selectedLog && (
              <aside className="hidden overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:sticky lg:top-0 lg:col-span-5 lg:block">
                <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        selectedLog.severity === 'high'
                          ? 'bg-[var(--status-danger-text)]'
                          : selectedLog.severity === 'medium'
                            ? 'bg-[var(--status-warning-text)]'
                            : 'bg-[var(--text-muted)]'
                      }`}
                    />
                    <div>
                      <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                        {getAuditItemLabel(selectedLog)}
                      </h3>
                      <div className="tnum text-[11px] text-[var(--text-muted)]">
                        {formatFullDateTime(selectedLog.timestamp)}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[var(--text-muted)]">审计详情</span>
                </div>

                <div className="p-5">{renderAuditDetailCard(selectedLog)}</div>
              </aside>
            )}
          </div>
        )}
      </div>

      {/* Mobile / Narrow Screen Detail Sheet */}
      {mobileModalLog && (
        <dialog
          ref={dialogRef}
          data-sheet="mobile"
          className="hig-dialog"
          onCancel={(e) => {
            e.preventDefault();
            setMobileModalLog(null);
          }}
          onClick={(e) => {
            if (e.target === dialogRef.current) setMobileModalLog(null);
          }}
        >
          <div className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">审计详情</h3>
              <button
                type="button"
                onClick={() => setMobileModalLog(null)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                aria-label="关闭详情"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 overflow-y-auto px-5 py-5">
              {renderAuditDetailCard(mobileModalLog)}
            </div>

            <div className="pb-safe flex justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setMobileModalLog(null)}
                className="h-8 rounded-lg bg-[var(--accent)] px-5 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
              >
                关闭
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
};
