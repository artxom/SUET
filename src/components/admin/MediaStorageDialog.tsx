import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Save,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  MediaStorageAdminConfig,
  MediaStorageConfigUpdateRequest,
  MediaStoragePreset,
  MediaStoragePresetId,
  MediaStorageTestResult,
} from '@shared/types';
import {
  publishAllGuideVideosToCdn,
  testMediaStorageConnection,
  updateMediaStorageConfig,
} from '../../api/client';
import { formatFullDateTime } from '../../utils/theme';
import { ConfirmDialog } from './ConfirmDialog';

interface MediaStorageDialogProps {
  open: boolean;
  config: MediaStorageAdminConfig | null;
  presets: MediaStoragePreset[];
  pendingLocalVideoCount: number;
  onClose: () => void;
  onUpdated: (config: MediaStorageAdminConfig) => Promise<void> | void;
  onGuidesMigrated: () => Promise<void> | void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export const MediaStorageDialog: React.FC<MediaStorageDialogProps> = ({
  open,
  config,
  presets,
  pendingLocalVideoCount,
  onClose,
  onUpdated,
  onGuidesMigrated,
  onToast,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [presetId, setPresetId] = useState<MediaStoragePresetId>('aliyun_oss');
  const [providerName, setProviderName] = useState('阿里云 OSS');
  const [endpoint, setEndpoint] = useState('');
  const [region, setRegion] = useState('cn-shanghai');
  const [bucket, setBucket] = useState('');
  const [publicBaseUrl, setPublicBaseUrl] = useState('');
  const [keyPrefix, setKeyPrefix] = useState('campus-guides');
  const [forcePathStyle, setForcePathStyle] = useState(false);
  const [blockLocalVideoStreaming, setBlockLocalVideoStreaming] = useState(false);
  const [accessKeyId, setAccessKeyId] = useState('');
  const [secretAccessKey, setSecretAccessKey] = useState('');
  const [showSecret, setShowSecret] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [testResult, setTestResult] = useState<MediaStorageTestResult | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    if (!config || !open) return;
    setEnabled(config.enabled);
    setPresetId(config.presetId);
    setProviderName(config.providerName);
    setEndpoint(config.endpoint);
    setRegion(config.region);
    setBucket(config.bucket);
    setPublicBaseUrl(config.publicBaseUrl);
    setKeyPrefix(config.keyPrefix || 'campus-guides');
    setForcePathStyle(config.forcePathStyle);
    setBlockLocalVideoStreaming(config.blockLocalVideoStreaming);
    setAccessKeyId('');
    setSecretAccessKey('');
    setShowSecret(false);
    setTestResult(null);
  }, [config, open]);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === presetId) ?? presets[0] ?? null,
    [presets, presetId]
  );

  const handleSelectPreset = (preset: MediaStoragePreset) => {
    setPresetId(preset.id);
    setProviderName(preset.name);
    setRegion(preset.defaultRegion);
    setForcePathStyle(preset.forcePathStyle);
    setTestResult(null);
  };

  const buildPayload = (): MediaStorageConfigUpdateRequest => {
    const payload: MediaStorageConfigUpdateRequest = {
      enabled,
      presetId,
      providerName: providerName.trim() || activePreset?.name || '自定义 S3',
      endpoint: endpoint.trim(),
      region: region.trim() || activePreset?.defaultRegion || 'auto',
      bucket: bucket.trim(),
      publicBaseUrl: publicBaseUrl.trim(),
      keyPrefix: keyPrefix.trim(),
      forcePathStyle,
      blockLocalVideoStreaming,
    };
    if (accessKeyId.trim()) payload.accessKeyId = accessKeyId.trim();
    if (secretAccessKey.trim()) payload.secretAccessKey = secretAccessKey.trim();
    return payload;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enabled && (!endpoint.trim() || !bucket.trim())) {
      onToast('启用自动发布前请填写 Endpoint 与 Bucket', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await updateMediaStorageConfig(buildPayload());
      setAccessKeyId('');
      setSecretAccessKey('');
      await onUpdated(res.config);
      onToast('视频云存储与 CDN 配置已保存');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!endpoint.trim() || !bucket.trim()) {
      onToast('请先填写 S3 Endpoint 与 Bucket', 'error');
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testMediaStorageConnection({
        ...buildPayload(),
        enabled: true,
      });
      setTestResult(res);
      if (res.ok) {
        onToast(`云存储连通正常 · ${res.latencyMs}ms`);
      } else {
        onToast(res.error || '云存储连通测试失败', 'error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '测试请求失败';
      setTestResult({
        ok: false,
        providerName: providerName.trim() || '云存储',
        endpoint: endpoint.trim(),
        bucket: bucket.trim(),
        latencyMs: 0,
        error: msg,
        testedAt: new Date().toISOString(),
      });
      onToast(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleClearCredentials = async () => {
    setClearing(true);
    try {
      const res = await updateMediaStorageConfig({ clearCredentials: true, enabled: false });
      setAccessKeyId('');
      setSecretAccessKey('');
      setConfirmClearOpen(false);
      await onUpdated(res.config);
      onToast('已清除保险箱中的对象存储密钥');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '清除失败', 'error');
    } finally {
      setClearing(false);
    }
  };

  const handleBatchMigrate = async () => {
    setMigrating(true);
    try {
      const res = await publishAllGuideVideosToCdn();
      await onGuidesMigrated();
      if (res.failed.length > 0) {
        onToast(
          `已推送 ${res.publishedCount} 个视频，${res.failed.length} 个失败：${res.failed[0].error}`,
          'error'
        );
      } else if (res.publishedCount > 0) {
        onToast(`已将 ${res.publishedCount} 个本地/演示视频推送至 CDN`);
      } else {
        onToast('当前所有视频均已走外部或 CDN 链接');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '批量迁移失败', 'error');
    } finally {
      setMigrating(false);
    }
  };

  if (!open) return null;

  const isReady = Boolean(
    config?.enabled && config?.hasCredentials && config?.endpoint && config?.bucket
  );
  const inputClass =
    'w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none';

  return (
    <>
      <dialog
        ref={dialogRef}
        data-size="lg"
        data-sheet="mobile"
        className="hig-dialog"
        onCancel={(e) => {
          e.preventDefault();
          if (!saving && !migrating) onClose();
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current && !saving && !migrating) onClose();
        }}
      >
        <form
          onSubmit={handleSave}
          className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Cloud className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  视频源与 CDN 自动发布
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  通用 S3 兼容协议 · 上传本地留档并自动推送 CDN
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={saving || migrating}
              onClick={onClose}
              aria-label="关闭视频源配置"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {/* Switches Group */}
            <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    启用对象存储自动发布
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    后台上传视频先本地留档，再自动推送至云存储并绑定 CDN 链接
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => setEnabled((v) => !v)}
                  className={`relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-full transition-colors ${
                    enabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <span
                    className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform ${
                      enabled ? 'translate-x-[20px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    禁止本机直传视频（带宽保护）
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    开启后阻断学生端访问本机 MP4/WebM/MOV 流，仅保留封面图与后台留档下载
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={blockLocalVideoStreaming}
                  onClick={() => setBlockLocalVideoStreaming((v) => !v)}
                  className={`relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-full transition-colors ${
                    blockLocalVideoStreaming ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <span
                    className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform ${
                      blockLocalVideoStreaming ? 'translate-x-[20px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Provider Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">云存储模板</span>
                {activePreset && (
                  <span className="truncate text-[11px] text-[var(--text-muted)]">
                    {activePreset.hint}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {presets.map((preset) => {
                  const selected = preset.id === presetId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset)}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div
                        className={`truncate text-xs font-semibold ${
                          selected ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {preset.name}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                        {preset.defaultRegion}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* S3 Endpoint & CDN Fields */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  S3 Endpoint
                </label>
                <input
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  placeholder={activePreset?.endpointPlaceholder || 'https://oss-cn-shanghai.aliyuncs.com'}
                  className={`font-mono ${inputClass}`}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  CDN 加速域名（选填，留空用存储外链）
                </label>
                <input
                  value={publicBaseUrl}
                  onChange={(e) => setPublicBaseUrl(e.target.value)}
                  placeholder={activePreset?.cdnPlaceholder || 'https://cdn.example.edu.cn'}
                  className={`font-mono ${inputClass}`}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  存储桶 Bucket
                </label>
                <input
                  value={bucket}
                  onChange={(e) => setBucket(e.target.value)}
                  placeholder="suet-campus-media"
                  className={`font-mono ${inputClass}`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Region 地域
                  </label>
                  <input
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="cn-shanghai"
                    className={`font-mono ${inputClass}`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    路径前缀
                  </label>
                  <input
                    value={keyPrefix}
                    onChange={(e) => setKeyPrefix(e.target.value)}
                    placeholder="campus-guides"
                    className={`font-mono ${inputClass}`}
                  />
                </div>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={forcePathStyle}
                onChange={(e) => setForcePathStyle(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
              />
              <span>使用 Path-Style 寻址（Cloudflare R2 / MinIO 建议勾选，OSS / COS 取消勾选）</span>
            </label>

            {/* Encrypted Vault Credentials */}
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <span className="font-semibold text-[var(--text-primary)]">访问密钥（AK / SK）</span>
                  <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                    <ShieldCheck className="h-3 w-3 text-[var(--accent)]" />
                    {config?.credentialsSource === 'vault'
                      ? 'AES-256-GCM 保险箱'
                      : config?.credentialsSource === 'env'
                        ? '环境变量'
                        : '未配置'}
                  </span>
                  {config?.hasCredentials && config.accessKeyIdMasked && (
                    <span className="tnum font-mono text-[11px] text-[var(--text-muted)]">
                      {config.accessKeyIdMasked}
                    </span>
                  )}
                </div>

                {config?.hasCredentials && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)]"
                  >
                    <Trash2 className="h-3 w-3" />
                    清除密钥
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  value={accessKeyId}
                  onChange={(e) => setAccessKeyId(e.target.value)}
                  autoComplete="off"
                  placeholder={config?.hasCredentials ? '留空保留现有 AccessKey ID' : 'AccessKey ID'}
                  className={`font-mono ${inputClass}`}
                />
                <div className="relative">
                  <input
                    type={showSecret ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={secretAccessKey}
                    onChange={(e) => setSecretAccessKey(e.target.value)}
                    placeholder={
                      config?.hasCredentials ? '留空保留现有 SecretAccessKey' : 'SecretAccessKey'
                    }
                    className={`pr-9 font-mono ${inputClass}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((v) => !v)}
                    aria-label={showSecret ? '隐藏密钥' : '显示密钥'}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                  >
                    {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Test Result Receipt */}
            {testResult && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs ${
                  testResult.ok
                    ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                    : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {testResult.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>
                    {testResult.ok
                      ? `连通测试通过 · ${testResult.latencyMs}ms`
                      : '连通测试失败'}
                  </span>
                </div>
                {testResult.ok && testResult.samplePublicUrl && (
                  <div className="mt-1 truncate font-mono text-[11px] opacity-90">
                    示例外链：{testResult.samplePublicUrl}
                  </div>
                )}
                {testResult.error && <div className="mt-1 leading-relaxed">{testResult.error}</div>}
              </div>
            )}

            {/* One-Click Batch Migrate Local / Seed Videos */}
            {isReady && pendingLocalVideoCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    发现 {pendingLocalVideoCount} 个本地/演示视频尚未切换至 CDN
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    一键同步视频与封面图至 {config?.providerName}，原文件继续保留在服务器留档
                  </div>
                </div>
                <button
                  type="button"
                  disabled={migrating || saving}
                  onClick={handleBatchMigrate}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent-soft)] px-3 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft-strong)] disabled:opacity-50"
                >
                  {migrating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="h-3.5 w-3.5" />
                  )}
                  {migrating ? '推送中...' : '一键推送至 CDN'}
                </button>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="pb-safe flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3.5">
            <span className="tnum text-[11px] text-[var(--text-muted)]">
              {config?.updatedAt && Date.parse(config.updatedAt) > 86_400_000
                ? `上次保存：${formatFullDateTime(config.updatedAt)}`
                : '尚未保存云存储配置'}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={testing || saving || migrating}
                onClick={handleTest}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                <Activity className={`h-3.5 w-3.5 ${testing ? 'animate-pulse' : ''}`} />
                {testing ? '测试中...' : '测试连通'}
              </button>

              <button
                type="submit"
                disabled={saving || testing || migrating}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中...' : '保存配置'}
              </button>
            </div>
          </div>
        </form>
      </dialog>

      <ConfirmDialog
        open={confirmClearOpen}
        title="清除对象存储访问密钥"
        description="清除后将停用自动推送至 CDN，不影响已绑定的 CDN 外链与服务器留档文件。"
        confirmLabel="确认清除"
        cancelLabel="取消"
        destructive
        busy={clearing}
        onConfirm={handleClearCredentials}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </>
  );
};
