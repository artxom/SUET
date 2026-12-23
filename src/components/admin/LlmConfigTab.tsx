import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  LlmAdminConfig,
  LlmConfigUpdateRequest,
  LlmPresetModelOption,
  LlmProviderPreset,
  LlmProviderPresetId,
  LlmTestResult,
} from '@shared/types';
import { testLlmConnection, updateLlmConfig } from '../../api/client';
import { formatFullDateTime } from '../../utils/theme';
import { ConfirmDialog } from './ConfirmDialog';

interface LlmConfigTabProps {
  config: LlmAdminConfig | null;
  presets: LlmProviderPreset[];
  onUpdated: (config: LlmAdminConfig) => Promise<void> | void;
  onUsageRefresh?: () => Promise<void> | void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

interface SwitchRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

const SwitchRow: React.FC<SwitchRowProps> = ({ label, description, checked, onChange }) => (
  <div className="flex items-center justify-between gap-4 px-4 py-3">
    <div className="min-w-0">
      <div className="text-xs font-semibold text-[var(--text-primary)]">{label}</div>
      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  </div>
);

function currencySymbol(currency: 'CNY' | 'USD'): string {
  return currency === 'USD' ? '$' : '¥';
}

function formatCostValue(cost: number, currency: 'CNY' | 'USD'): string {
  const sym = currencySymbol(currency);
  if (!Number.isFinite(cost) || cost <= 0) return `${sym}0.0000`;
  if (cost < 0.01) return `${sym}${cost.toFixed(4)}`;
  return `${sym}${cost.toFixed(2)}`;
}

export const LlmConfigTab: React.FC<LlmConfigTabProps> = ({
  config,
  presets,
  onUpdated,
  onUsageRefresh,
  onToast,
}) => {
  const [enabled, setEnabled] = useState(false);
  const [presetId, setPresetId] = useState<LlmProviderPresetId>('deepseek');
  const [providerName, setProviderName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);

  const [temperature, setTemperature] = useState(0.2);
  const [maxTokens, setMaxTokens] = useState(2048);
  const [timeoutMs, setTimeoutMs] = useState(30000);
  const [enableStreaming, setEnableStreaming] = useState(true);
  const [enableReasoning, setEnableReasoning] = useState(true);
  const [polishVerifiedQAWithLlm, setPolishVerifiedQAWithLlm] = useState(false);

  const [currency, setCurrency] = useState<'CNY' | 'USD'>('CNY');
  const [inputPricePer1M, setInputPricePer1M] = useState(4);
  const [outputPricePer1M, setOutputPricePer1M] = useState(16);
  const [cacheHitInputPricePer1M, setCacheHitInputPricePer1M] = useState(0.5);
  const [monthlyBudgetLimit, setMonthlyBudgetLimit] = useState(0);
  const [fallbackOfflineOnBudgetExceeded, setFallbackOfflineOnBudgetExceeded] = useState(true);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<LlmTestResult | null>(null);
  const [confirmClearKeyOpen, setConfirmClearKeyOpen] = useState(false);
  const [clearingKey, setClearingKey] = useState(false);

  useEffect(() => {
    if (!config) return;
    setEnabled(config.enabled);
    setPresetId(config.presetId);
    setProviderName(config.providerName);
    setBaseUrl(config.baseUrl);
    setModel(config.model);
    setTemperature(config.temperature);
    setMaxTokens(config.maxTokens);
    setTimeoutMs(config.timeoutMs);
    setEnableStreaming(config.enableStreaming);
    setEnableReasoning(config.enableReasoning);
    setPolishVerifiedQAWithLlm(config.polishVerifiedQAWithLlm);
    setCurrency(config.pricing.currency);
    setInputPricePer1M(config.pricing.inputPricePer1M);
    setOutputPricePer1M(config.pricing.outputPricePer1M);
    setCacheHitInputPricePer1M(config.pricing.cacheHitInputPricePer1M ?? 0);
    setMonthlyBudgetLimit(config.pricing.monthlyBudgetLimit ?? 0);
    setFallbackOfflineOnBudgetExceeded(Boolean(config.pricing.fallbackOfflineOnBudgetExceeded));
  }, [config]);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === presetId) ?? null,
    [presets, presetId]
  );

  const applyModelPricing = (opt: LlmPresetModelOption) => {
    setModel(opt.id);
    setCurrency(opt.currency);
    setInputPricePer1M(opt.inputPricePer1M);
    setOutputPricePer1M(opt.outputPricePer1M);
    if (typeof opt.cacheHitInputPricePer1M === 'number') {
      setCacheHitInputPricePer1M(opt.cacheHitInputPricePer1M);
    } else {
      setCacheHitInputPricePer1M(0);
    }
  };

  const handleSelectPreset = (preset: LlmProviderPreset) => {
    setPresetId(preset.id);
    setProviderName(preset.name);
    if (preset.baseUrl) {
      setBaseUrl(preset.baseUrl);
    }
    const defaultOpt =
      preset.models.find((m) => m.id === preset.defaultModel) ?? preset.models[0];
    if (defaultOpt) {
      applyModelPricing(defaultOpt);
    } else if (preset.defaultModel) {
      setModel(preset.defaultModel);
    }
    setTestResult(null);
  };

  const buildPayload = (): LlmConfigUpdateRequest => {
    const safeTemp = Math.min(1.5, Math.max(0, Number.isFinite(temperature) ? temperature : 0.2));
    const safeMaxTokens = Math.min(
      8192,
      Math.max(256, Math.round(Number.isFinite(maxTokens) ? maxTokens : 2048))
    );
    const safeTimeout = Math.min(
      90000,
      Math.max(5000, Math.round(Number.isFinite(timeoutMs) ? timeoutMs : 30000))
    );

    const payload: LlmConfigUpdateRequest = {
      enabled,
      presetId,
      providerName: providerName.trim() || activePreset?.name || '自定义模型',
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      temperature: Number(safeTemp.toFixed(2)),
      maxTokens: safeMaxTokens,
      timeoutMs: safeTimeout,
      enableStreaming,
      enableReasoning,
      polishVerifiedQAWithLlm,
      pricing: {
        currency,
        inputPricePer1M: Math.max(0, Number.isFinite(inputPricePer1M) ? inputPricePer1M : 0),
        outputPricePer1M: Math.max(0, Number.isFinite(outputPricePer1M) ? outputPricePer1M : 0),
        cacheHitInputPricePer1M: Math.max(
          0,
          Number.isFinite(cacheHitInputPricePer1M) ? cacheHitInputPricePer1M : 0
        ),
        monthlyBudgetLimit: Math.max(
          0,
          Number.isFinite(monthlyBudgetLimit) ? monthlyBudgetLimit : 0
        ),
        fallbackOfflineOnBudgetExceeded,
      },
    };

    if (apiKeyInput.trim()) {
      payload.apiKey = apiKeyInput.trim();
    }
    return payload;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baseUrl.trim() || !model.trim()) {
      onToast('请填写 API Base URL 与模型 ID', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await updateLlmConfig(buildPayload());
      setApiKeyInput('');
      setShowKey(false);
      await onUpdated(res.config);
      onToast('大模型接入配置已保存');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存配置失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!baseUrl.trim() || !model.trim()) {
      onToast('请先填写 API Base URL 与模型 ID', 'error');
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testLlmConnection({
        ...buildPayload(),
        enabled: true,
      });
      setTestResult(result);
      if (result.ok) {
        onToast(`连通正常 · 耗时 ${result.latencyMs}ms`);
        await onUsageRefresh?.();
      } else {
        onToast(result.error || '模型连通性测试失败', 'error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '测试请求失败';
      setTestResult({
        ok: false,
        providerName: providerName.trim() || '当前服务商',
        model: model.trim(),
        latencyMs: 0,
        error: msg,
        testedAt: new Date().toISOString(),
      });
      onToast(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleClearApiKey = async () => {
    setClearingKey(true);
    try {
      const res = await updateLlmConfig({ clearApiKey: true });
      setApiKeyInput('');
      setConfirmClearKeyOpen(false);
      await onUpdated(res.config);
      onToast('已清除保险箱中的 API Key');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '清除密钥失败', 'error');
    } finally {
      setClearingKey(false);
    }
  };

  if (!config) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-xs text-[var(--text-muted)]">
        正在加载模型接入配置...
      </div>
    );
  }

  const isOnline = enabled && (config.hasApiKey || Boolean(apiKeyInput.trim()));
  const sym = currencySymbol(currency);

  const keySourceBadge =
    config.apiKeySource === 'vault'
      ? {
          label: '本机 AES-256-GCM 保险箱',
          cls: 'border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)] text-[var(--status-privacy-text)]',
        }
      : config.apiKeySource === 'env'
        ? {
            label: '环境变量提供',
            cls: 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]',
          }
        : {
            label: '未配置密钥',
            cls: 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]',
          };

  return (
    <>
      <form onSubmit={handleSave} className="space-y-4">
        {/* Top Master Switch & Protocol Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4 shadow-[var(--shadow-card)]">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isOnline
                  ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
              }`}
            >
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">在线大模型接入</h3>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                    isOnline
                      ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isOnline ? 'bg-[var(--status-success-text)]' : 'bg-[var(--text-muted)]'
                    }`}
                  />
                  {isOnline ? '在线就绪' : '离线模式'}
                </span>
                <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                  Vercel AI SDK · OpenAI 兼容
                </span>
              </div>
              <p className="tnum mt-0.5 text-xs text-[var(--text-muted)]">
                {providerName || '未指定'} · <span className="font-mono">{model || '未指定'}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">启用在线大模型</span>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => setEnabled((prev) => !prev)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                enabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                  enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Provider Preset Wall */}
        <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              厂商快捷模板
            </h4>
            <span className="text-[11px] text-[var(--text-muted)]">
              选择后自动填充地址、推荐模型与参考单价
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {presets.map((preset) => {
              const selected = preset.id === presetId;
              const hasReasoning = preset.models.some((m) => m.supportsReasoning);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`flex flex-col items-start justify-between rounded-xl border p-3 text-left transition ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] shadow-[var(--shadow-card)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/50'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {preset.name}
                    </span>
                    {hasReasoning && (
                      <span className="shrink-0 rounded-md bg-[var(--status-privacy-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--status-privacy-text)]">
                        思考
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 w-full truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                    {preset.defaultModel || '自定义模型'}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Core Connection & API Key */}
        <section className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)]">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            连接与凭据
          </h4>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                服务商名称
              </label>
              <input
                value={providerName}
                onChange={(e) => setProviderName(e.target.value)}
                placeholder="例如：DeepSeek 官方"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                API Base URL
              </label>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.deepseek.com/v1"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          {/* Model Quick Select + Custom Input */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              模型 ID（点选推荐或直接输入）
            </label>
            {activePreset && activePreset.models.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {activePreset.models.map((opt) => {
                  const active = model === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => applyModelPricing(opt)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs transition ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {opt.supportsReasoning && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--status-privacy-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-privacy-text)]">
                          <Sparkles className="h-2.5 w-2.5" />
                          支持深度思考
                        </span>
                      )}
                      <span className="tnum text-[10.5px] text-[var(--text-muted)]">
                        {currencySymbol(opt.currency)}
                        {opt.inputPricePer1M}/{opt.outputPricePer1M}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="输入任意 OpenAI 兼容模型 ID，如 deepseek-reasoner"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          {/* API Key Vault Box */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <KeyRound className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span className="text-xs font-semibold text-[var(--text-primary)]">API Key</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${keySourceBadge.cls}`}
                >
                  <ShieldCheck className="h-3 w-3" />
                  {keySourceBadge.label}
                </span>
                {config.hasApiKey && config.apiKeyMasked && (
                  <span className="tnum rounded-md bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                    {config.apiKeyMasked}
                  </span>
                )}
              </div>

              {config.hasApiKey && (
                <button
                  type="button"
                  onClick={() => setConfirmClearKeyOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--status-danger-text)] transition hover:opacity-90"
                >
                  <Trash2 className="h-3 w-3" />
                  清除密钥
                </button>
              )}
            </div>

            <div className="relative mt-2.5">
              <input
                type={showKey ? 'text' : 'password'}
                autoComplete="new-password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  config.hasApiKey
                    ? '留空保存保留已有密钥，输入新密钥则加密替换'
                    : '输入服务商 API Key（将经 AES-256-GCM 加密写入本机保险箱）'
                }
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] py-2 pr-10 pl-3 font-mono text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </section>

        {/* Generation Parameters & Strategy + Pricing & Budget */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Generation & Interaction Strategy */}
          <section className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)]">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              生成与交互策略
            </h4>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">Temperature</span>
                  <span className="tnum font-mono font-semibold text-[var(--accent)]">
                    {temperature.toFixed(1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={temperature}
                  onChange={(e) => setTemperature(parseFloat(e.target.value))}
                  className="mt-1.5 h-2 w-full cursor-pointer accent-[var(--accent)]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Max Tokens
                </label>
                <input
                  type="number"
                  min={256}
                  max={8192}
                  step={128}
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(Number(e.target.value))}
                  className="tnum w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  超时 (ms)
                </label>
                <input
                  type="number"
                  min={5000}
                  max={90000}
                  step={1000}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(Number(e.target.value))}
                  className="tnum w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
              <SwitchRow
                label="启用 SSE 流式输出"
                description="实时逐字输出回答与检索轨迹"
                checked={enableStreaming}
                onChange={setEnableStreaming}
              />
              <SwitchRow
                label="启用深度思考过程展示"
                description="向学生端展示推理模型思考链路"
                checked={enableReasoning}
                onChange={setEnableReasoning}
              />
              <SwitchRow
                label="人工核准 QA 交由大模型口语化润色"
                description="关闭时核准库 0 Token 直出；开启后润色并计费"
                checked={polishVerifiedQAWithLlm}
                onChange={setPolishVerifiedQAWithLlm}
              />
            </div>
          </section>

          {/* Pricing & Monthly Budget */}
          <section className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                单价与月度预算
              </h4>
              <div className="flex rounded-xl bg-[var(--bg-subtle)] p-0.5">
                {(['CNY', 'USD'] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setCurrency(cur)}
                    className={`rounded-[9px] px-2.5 py-1 text-[11px] font-semibold transition ${
                      currency === cur
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {cur === 'CNY' ? 'CNY ¥' : 'USD $'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  输入单价 ({sym} / 百万 Token)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={inputPricePer1M}
                  onChange={(e) => setInputPricePer1M(parseFloat(e.target.value) || 0)}
                  className="tnum w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  输出单价 ({sym} / 百万 Token)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={outputPricePer1M}
                  onChange={(e) => setOutputPricePer1M(parseFloat(e.target.value) || 0)}
                  className="tnum w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  缓存命中 ({sym} / 百万 Token)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={cacheHitInputPricePer1M}
                  onChange={(e) => setCacheHitInputPricePer1M(parseFloat(e.target.value) || 0)}
                  className="tnum w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  月度预算上限 ({sym}，0 不限)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={monthlyBudgetLimit}
                  onChange={(e) => setMonthlyBudgetLimit(parseFloat(e.target.value) || 0)}
                  className="tnum w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <SwitchRow
                label="超月度预算自动降级离线条款检索"
                description="当本月预估费用达到上限时停止调用在线模型"
                checked={fallbackOfflineOnBudgetExceeded}
                onChange={setFallbackOfflineOnBudgetExceeded}
              />
            </div>
          </section>
        </div>

        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5 shadow-[var(--shadow-card)]">
          <div className="tnum text-[11px] text-[var(--text-muted)]">
            上次保存：{config.updatedAt ? formatFullDateTime(config.updatedAt) : '尚未修改'}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={testing || saving}
              onClick={handleTest}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <Activity className={`h-3.5 w-3.5 ${testing ? 'animate-pulse' : ''}`} />
              {testing ? '测试中...' : '测试连通性'}
            </button>

            <button
              type="submit"
              disabled={saving || testing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? '保存中...' : '保存配置'}
            </button>
          </div>
        </div>

        {/* Connectivity Test Crisp Receipt */}
        {testResult && (
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3.5">
              <div className="flex items-center gap-2.5">
                {testResult.ok ? (
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--status-success-bg)] text-[var(--status-success-text)]">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]">
                    <XCircle className="h-5 w-5" />
                  </div>
                )}
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {testResult.ok ? '连通测试通过' : '连通测试失败'}
                  </div>
                  <div className="tnum text-[11px] text-[var(--text-muted)]">
                    {testResult.providerName} · <span className="font-mono">{testResult.model}</span>{' '}
                    · {formatFullDateTime(testResult.testedAt)}
                  </div>
                </div>
              </div>

              {testResult.supportsReasoning && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--status-privacy-text)]">
                  <Sparkles className="h-3 w-3" />
                  已返回深度思考链
                </span>
              )}
            </div>

            {/* KPI Tiles */}
            <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl bg-[var(--bg-subtle)]/60 px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">实测耗时</div>
                <div className="tnum mt-0.5 text-base font-semibold text-[var(--text-primary)]">
                  {testResult.latencyMs} ms
                </div>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)]/60 px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">本次 Token</div>
                <div className="tnum mt-0.5 text-base font-semibold text-[var(--text-primary)]">
                  {testResult.usage ? testResult.usage.totalTokens.toLocaleString() : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)]/60 px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">输入 / 输出</div>
                <div className="tnum mt-0.5 text-sm font-semibold text-[var(--text-secondary)]">
                  {testResult.usage
                    ? `${testResult.usage.inputTokens} / ${testResult.usage.outputTokens}`
                    : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)]/60 px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">本次预估费用</div>
                <div className="tnum mt-0.5 text-base font-semibold text-[var(--accent)]">
                  {testResult.usage
                    ? formatCostValue(testResult.usage.estimatedCost, testResult.usage.currency)
                    : '—'}
                </div>
              </div>
            </div>

            {testResult.error && (
              <div className="mt-3.5 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--status-danger-text)]">
                {testResult.error}
              </div>
            )}

            {testResult.sampleReasoning && (
              <div className="mt-3.5 rounded-xl border border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)]/60 px-3.5 py-2.5 text-xs">
                <div className="mb-1 text-[11px] font-semibold text-[var(--status-privacy-text)]">
                  深度思考预览
                </div>
                <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
                  {testResult.sampleReasoning}
                </p>
              </div>
            )}

            {testResult.sampleAnswer && (
              <div className="mt-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3.5 py-2.5 text-xs">
                <div className="mb-1 text-[11px] font-semibold text-[var(--text-muted)]">
                  模型回复预览
                </div>
                <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-primary)]">
                  {testResult.sampleAnswer}
                </p>
              </div>
            )}
          </section>
        )}
      </form>

      <ConfirmDialog
        open={confirmClearKeyOpen}
        title="清除本机保存的 API Key"
        description="将删除本机保险箱中加密存储的 API Key。若启动环境未配置替代环境变量，在线大模型将自动切换至离线条款检索。"
        confirmLabel="确认清除"
        cancelLabel="取消"
        destructive
        busy={clearingKey}
        onConfirm={handleClearApiKey}
        onCancel={() => setConfirmClearKeyOpen(false)}
      />
    </>
  );
};
