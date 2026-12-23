import React, { useEffect, useState } from 'react';
import { ArrowRight, Cpu, RotateCcw, Save } from 'lucide-react';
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

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* College Info Form */}
        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)]"
        >
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">学院信息</h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                学校名称
              </label>
              <input
                value={uniName}
                onChange={(e) => setUniName(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                学院名称
              </label>
              <input
                value={colName}
                onChange={(e) => setColName(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                助手名称
              </label>
              <input
                value={astName}
                onChange={(e) => setAstName(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                办公地点
              </label>
              <input
                value={office}
                onChange={(e) => setOffice(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                咨询电话
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="tnum w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                办公时间
              </label>
              <input
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className="tnum w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? '保存中...' : '保存设置'}
            </button>

            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2 text-xs font-medium text-[var(--status-danger-text)] transition hover:opacity-90"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              恢复默认数据
            </button>
          </div>
        </form>

        {/* Runtime Status & Model Entry */}
        <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)]">
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">运行状态</h3>

            <dl className="overflow-hidden rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-xs">
              <div className="flex justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-[var(--text-muted)]">检索模式</dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {status.llmMode === 'live_llm' ? '在线模型 + 条款检索' : '本地离线条款引擎'}
                </dd>
              </div>
              <div className="flex justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-[var(--text-muted)]">模型提供方</dt>
                <dd className="font-medium text-[var(--text-primary)]">{status.llmProvider}</dd>
              </div>
              <div className="flex justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-[var(--text-muted)]">当前模型</dt>
                <dd className="font-mono text-[var(--text-secondary)]">{status.llmModel}</dd>
              </div>
              <div className="flex justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-[var(--text-muted)]">交互能力</dt>
                <dd className="font-medium text-[var(--text-secondary)]">
                  {[
                    status.enableStreaming !== false ? 'SSE 流式' : '标准响应',
                    status.enableReasoning !== false ? '深度思考' : '常规输出',
                  ].join(' · ')}
                </dd>
              </div>
              <div className="flex justify-between gap-4 px-3.5 py-2.5">
                <dt className="text-[var(--text-muted)]">表单同步目标</dt>
                <dd className="text-right font-medium text-[var(--text-primary)]">
                  {status.externalPlatformName}
                </dd>
              </div>
            </dl>
          </div>

          {onOpenLlmConfig && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Cpu className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    大模型与 API Key 热配置
                  </div>
                  <div className="truncate text-[11px] text-[var(--text-muted)]">
                    密钥经 AES-256-GCM 加密存于本机保险箱，支持在线切换厂商
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenLlmConfig}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] shadow-[var(--shadow-card)] transition hover:bg-[var(--accent-soft)]"
              >
                模型接入
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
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
