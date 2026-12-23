import React, { useEffect, useState } from 'react';
import { ChevronRight, Cpu, RotateCcw, Save } from 'lucide-react';
import type { CollegeConfig, SystemStatus } from '@shared/types';
import { resetDemoData, updateCollegeConfig } from '../../api/client';
import { ConfirmDialog } from './ConfirmDialog';

interface CollegeSettingsTabProps {
  college: CollegeConfig;
  status: SystemStatus;
  onCollegeUpdated: (college: CollegeConfig) => void;
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
  onOpenLlmConfig?: () => void;
}

export const CollegeSettingsTab: React.FC<CollegeSettingsTabProps> = ({
  college,
  status,
  onCollegeUpdated,
  onRefresh,
  onToast,
  onOpenLlmConfig,
}) => {
  const [uniName, setUniName] = useState(college.universityName);
  const [colName, setColName] = useState(college.collegeName);
  const [astName, setAstName] = useState(college.assistantName);
  const [office, setOffice] = useState(college.counselorContact.office);
  const [phone, setPhone] = useState(college.counselorContact.phone);
  const [hours, setHours] = useState(college.counselorContact.workingHours);
  const [saving, setSaving] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    setUniName(college.universityName);
    setColName(college.collegeName);
    setAstName(college.assistantName);
    setOffice(college.counselorContact.office);
    setPhone(college.counselorContact.phone);
    setHours(college.counselorContact.workingHours);
  }, [college]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await updateCollegeConfig({
        universityName: uniName.trim(),
        collegeName: colName.trim(),
        assistantName: astName.trim(),
        office: office.trim(),
        phone: phone.trim(),
        workingHours: hours.trim(),
      });
      onCollegeUpdated(res.college);
      onToast('学院设置已保存');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    setResetting(true);
    try {
      const res = await resetDemoData();
      onCollegeUpdated(res.college);
      await onRefresh();
      setConfirmResetOpen(false);
      onToast('已恢复默认数据');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '重置失败', 'error');
    } finally {
      setResetting(false);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none';

  return (
    <>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* Left: College Identity & Contact Inset Grouped Form */}
        <form onSubmit={handleSave} className="space-y-5 lg:col-span-7">
          <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">学院基础信息</h3>
            </div>

            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  学校名称
                </label>
                <input
                  value={uniName}
                  onChange={(e) => setUniName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  学院名称
                </label>
                <input
                  value={colName}
                  onChange={(e) => setColName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  助手名称
                </label>
                <input
                  value={astName}
                  onChange={(e) => setAstName(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                学工办对外联络
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  办公地点
                </label>
                <input
                  value={office}
                  onChange={(e) => setOffice(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  咨询电话
                </label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`tnum ${inputClass}`}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  办公时间
                </label>
                <input
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  className={`tnum ${inputClass}`}
                />
              </div>
            </div>

            <div className="flex items-center justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-5 py-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中...' : '保存设置'}
              </button>
            </div>
          </section>
        </form>

        {/* Right: Runtime Status + Maintenance */}
        <div className="space-y-5 lg:col-span-5">
          <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">运行环境</h3>
            </div>

            <dl className="divide-y divide-[var(--border-subtle)] text-xs">
              {status.appVersion && (
                <div className="flex items-center justify-between gap-4 px-5 py-3">
                  <dt className="text-[var(--text-muted)]">应用版本</dt>
                  <dd className="tnum font-mono font-medium text-[var(--text-primary)]">
                    v{status.appVersion}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <dt className="text-[var(--text-muted)]">检索模式</dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {status.llmMode === 'live_llm' ? '在线模型 + 条款检索' : '本地离线条款引擎'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <dt className="text-[var(--text-muted)]">模型提供方</dt>
                <dd className="font-medium text-[var(--text-primary)]">{status.llmProvider}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <dt className="text-[var(--text-muted)]">当前模型</dt>
                <dd className="truncate font-mono text-[var(--text-secondary)]">
                  {status.llmModel}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <dt className="text-[var(--text-muted)]">交互能力</dt>
                <dd className="font-medium text-[var(--text-secondary)]">
                  {[
                    status.enableStreaming !== false ? 'SSE 流式' : '标准响应',
                    status.enableReasoning !== false ? '深度思考' : '常规输出',
                  ].join(' · ')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-5 py-3">
                <dt className="text-[var(--text-muted)]">表单同步目标</dt>
                <dd className="text-right font-medium text-[var(--text-primary)]">
                  {status.externalPlatformName}
                </dd>
              </div>
            </dl>

            {onOpenLlmConfig && (
              <button
                type="button"
                onClick={onOpenLlmConfig}
                className="flex w-full items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-5 py-3 text-left transition hover:bg-[var(--bg-subtle)]/70"
              >
                <span className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">
                  <Cpu className="h-3.5 w-3.5" />
                  管理模型接入与保险箱密钥
                </span>
                <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
              </button>
            )}
          </section>

          <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">数据维护</h3>
            </div>
            <div className="flex items-center justify-between gap-4 p-5">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">恢复默认数据</div>
                <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                  重置运行期业务数据为初始种子，不影响本机保险箱密钥。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 text-xs font-medium text-[var(--status-danger-text)] transition hover:opacity-90"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认
              </button>
            </div>
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmResetOpen}
        title="恢复默认数据"
        description="将清空当前新增的制度版本、校准 QA、审计记录与脱敏台账，并恢复初始种子数据。该操作不可撤销。"
        confirmLabel="确认恢复"
        cancelLabel="取消"
        destructive
        busy={resetting}
        onConfirm={handleConfirmReset}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </>
  );
};
