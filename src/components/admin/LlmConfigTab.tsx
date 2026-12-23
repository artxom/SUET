import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Save,
  ShieldCheck,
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
  <div className="flex items-center justify-between gap-4 px-5 py-3.5">
    <div className="min-w-0">
      <div className="text-[13px] font-medium text-[var(--text-primary)]">{label}</div>
      <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 focus-visible:outline-none ${
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-[20px]' : 'translate-x-[2px]'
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
    setCacheHitInputPricePer1M(
      typeof opt.cacheHitInputPricePer1M === 'number' ? opt.cacheHitInputPricePer1M : 0
    );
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
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-xs text-[var(--text-muted)]">
        正在加载模型接入配置...
      </div>
    );
  }

  const isOnline = enabled && (config.hasApiKey || Boolean(apiKeyInput.trim()));
  const sym = currencySymbol(currency);

  const keySourceLabel =
    config.apiKeySource === 'vault'
      ? 'AES-256-GCM 保险箱'
      : config.apiKeySource === 'env'
        ? '环境变量'
        : '未配置';

  const inputClass =
    'w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none';

  return (
    <>
      <form onSubmit={handleSave} className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start">
        {/* Left Primary Settings Column (Apple System Settings Inset Groups) */}
        <div className="space-y-5 xl:col-span-8">
          {/* Group 1: Master Switch */}
          <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isOnline ? 'bg-[var(--status-success-text)]' : 'bg-[var(--text-muted)]'
                    }`}
                  />
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    启用在线大模型
                  </h3>
                  <span className="text-xs text-[var(--text-muted)]">
                    {isOnline ? '在线就绪' : '离线条款模式'}
                  </span>
                </div>
                <p className="tnum mt-1 text-xs text-[var(--text-muted)]">
                  OpenAI 兼容接口 · {providerName || '未指定'} /{' '}
                  <span className="font-mono">{model || '未指定'}</span>
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label="启用在线大模型"
                onClick={() => setEnabled((prev) => !prev)}
                className={`relative inline-flex h-[24px] w-11 shrink-0 items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 focus-visible:outline-none ${
                  enabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    enabled ? 'translate-x-[22px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* Group 2: Provider Preset + Connection + Key Vault */}
          <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h4 className="text-[13px] font-semibold text-[var(--text-primary)]">服务商与凭据</h4>
              <span className="text-[11px] text-[var(--text-muted)]">
                点选模板自动填入地址与参考单价
              </span>
            </div>

            <div className="space-y-5 p-5">
              {/* Presets Grid */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {presets.map((preset) => {
                  const selected = preset.id === presetId;
                  const hasReasoning = preset.models.some((m) => m.supportsReasoning);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset)}
                      className={`flex flex-col items-start justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/50'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1.5">
                        <span
                          className={`truncate text-xs font-semibold ${
                            selected ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {preset.name}
                        </span>
                        {hasReasoning && (
                          <span className="shrink-0 text-[10px] font-medium text-[var(--text-muted)]">
                            推理
                          </span>
                        )}
                      </div>
                      <div className="mt-1 w-full truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                        {preset.defaultModel || '自定义'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Endpoint & Provider Inputs */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    服务商名称
                  </label>
                  <input
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    placeholder="例如：DeepSeek 官方"
                    className={inputClass}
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
                    className={`font-mono ${inputClass}`}
                  />
                </div>
              </div>

              {/* Model ID + Quick Picks */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  模型 ID
                </label>
                {activePreset && activePreset.models.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {activePreset.models.map((opt) => {
                      const active = model === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => applyModelPricing(opt)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {opt.supportsReasoning && (
                            <span className="text-[10px] opacity-75">· 推理</span>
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
                  className={`font-mono ${inputClass}`}
                />
              </div>

              {/* Encrypted API Key Vault */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <KeyRound className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <span className="font-semibold text-[var(--text-primary)]">API Key</span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                      <ShieldCheck className="h-3 w-3 text-[var(--accent)]" />
                      {keySourceLabel}
                    </span>
                    {config.hasApiKey && config.apiKeyMasked && (
                      <span className="tnum font-mono text-[11px] text-[var(--text-muted)]">
                        {config.apiKeyMasked}
                      </span>
                    )}
                  </div>

                  {config.hasApiKey && (
                    <button
                      type="button"
                      onClick={() => setConfirmClearKeyOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--status-danger-text)] transition hover:bg-[var(--status-danger-bg)]"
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
                        ? '留空保留已有密钥，输入新密钥则加密替换'
                        : '输入 API Key（经 AES-256-GCM 加密写入本机保险箱）'
                    }
                    className={`pr-9 font-mono ${inputClass}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Group 3: Generation Parameters & Strategy */}
          <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h4 className="text-[13px] font-semibold text-[var(--text-primary)]">
                生成参数与交互策略
              </h4>
            </div>

            <div className="grid grid-cols-1 gap-4 border-b border-[var(--border-subtle)] p-5 sm:grid-cols-3">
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
                  className="mt-2 h-1.5 w-full cursor-pointer accent-[var(--accent)]"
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
                  className={`tnum ${inputClass}`}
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
                  className={`tnum ${inputClass}`}
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--border-subtle)]">
              <SwitchRow
                label="启用 SSE 流式输出"
                description="实时逐字输出回答与检索进度"
                checked={enableStreaming}
                onChange={setEnableStreaming}
              />
              <SwitchRow
                label="启用深度思考过程"
                description="请求推理模型思考链（调试端可查看完整轨迹）"
                checked={enableReasoning}
                onChange={setEnableReasoning}
              />
              <SwitchRow
                label="人工核准 QA 经模型润色"
                description="关闭时核准库 0 Token 直接答复；开启后经模型润色并计费"
                checked={polishVerifiedQAWithLlm}
                onChange={setPolishVerifiedQAWithLlm}
              />
            </div>
          </section>
        </div>

        {/* Right Sticky Column: Pricing, Save Actions & Test Receipt */}
        <div className="space-y-5 xl:sticky xl:top-0 xl:col-span-4">
          {/* Pricing & Monthly Budget */}
          <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h4 className="text-[13px] font-semibold text-[var(--text-primary)]">单价与预算</h4>
              <div className="inline-flex rounded-lg bg-[var(--bg-subtle)] p-0.5">
                {(['CNY', 'USD'] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setCurrency(cur)}
                    className={`rounded-[6px] px-2.5 py-0.5 text-[11px] font-semibold transition ${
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

            <div className="grid grid-cols-2 gap-3.5 p-5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  输入 ({sym}/1M)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={inputPricePer1M}
                  onChange={(e) => setInputPricePer1M(parseFloat(e.target.value) || 0)}
                  className={`tnum ${inputClass}`}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  输出 ({sym}/1M)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={outputPricePer1M}
                  onChange={(e) => setOutputPricePer1M(parseFloat(e.target.value) || 0)}
                  className={`tnum ${inputClass}`}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  缓存 ({sym}/1M)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={cacheHitInputPricePer1M}
                  onChange={(e) => setCacheHitInputPricePer1M(parseFloat(e.target.value) || 0)}
                  className={`tnum ${inputClass}`}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  月预算 ({sym}，0 不限)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={monthlyBudgetLimit}
                  onChange={(e) => setMonthlyBudgetLimit(parseFloat(e.target.value) || 0)}
                  className={`tnum ${inputClass}`}
                />
              </div>
            </div>

            <div className="border-t border-[var(--border-subtle)]">
              <SwitchRow
                label="超月度预算自动降级"
                description="达到预算上限后切回本地条款检索"
                checked={fallbackOfflineOnBudgetExceeded}
                onChange={setFallbackOfflineOnBudgetExceeded}
              />
            </div>
          </section>

          {/* Action Panel */}
          <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={testing || saving}
                onClick={handleTest}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                <Activity className={`h-3.5 w-3.5 ${testing ? 'animate-pulse' : ''}`} />
                {testing ? '测试中...' : '测试连通'}
              </button>

              <button
                type="submit"
                disabled={saving || testing}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中...' : '保存配置'}
              </button>
            </div>

            <div className="tnum text-center text-[11px] text-[var(--text-muted)]">
              上次保存：
              {config.updatedAt && Date.parse(config.updatedAt) > 86_400_000
                ? formatFullDateTime(config.updatedAt)
                : '尚未修改'}
            </div>
          </section>

          {/* Connectivity Test Crisp Receipt */}
          {testResult && (
            <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {testResult.ok ? (
                    <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-[var(--status-success-text)]" />
                  ) : (
                    <XCircle className="h-4.5 w-4.5 shrink-0 text-[var(--status-danger-text)]" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {testResult.ok ? '连通测试通过' : '连通测试失败'}
                    </div>
                    <div className="tnum truncate text-[11px] text-[var(--text-muted)]">
                      {testResult.model} · {formatFullDateTime(testResult.testedAt)}
                    </div>
                  </div>
                </div>
                {testResult.supportsReasoning && (
                  <span className="shrink-0 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                    含推理链
                  </span>
                )}
              </div>

              <div className="space-y-3 p-4">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-[var(--bg-subtle)]/55 px-3 py-2">
                    <div className="text-[10.5px] text-[var(--text-muted)]">实测耗时</div>
                    <div className="tnum mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                      {testResult.latencyMs} ms
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-subtle)]/55 px-3 py-2">
                    <div className="text-[10.5px] text-[var(--text-muted)]">本次 Token</div>
                    <div className="tnum mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                      {testResult.usage ? testResult.usage.totalTokens.toLocaleString() : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-subtle)]/55 px-3 py-2">
                    <div className="text-[10.5px] text-[var(--text-muted)]">输入 / 输出</div>
                    <div className="tnum mt-0.5 text-xs font-semibold text-[var(--text-secondary)]">
                      {testResult.usage
                        ? `${testResult.usage.inputTokens} / ${testResult.usage.outputTokens}`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-subtle)]/55 px-3 py-2">
                    <div className="text-[10.5px] text-[var(--text-muted)]">预估费用</div>
                    <div className="tnum mt-0.5 text-sm font-semibold text-[var(--accent)]">
                      {testResult.usage
                        ? formatCostValue(testResult.usage.estimatedCost, testResult.usage.currency)
                        : '—'}
                    </div>
                  </div>
                </div>

                {testResult.error && (
                  <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--status-danger-text)]">
                    {testResult.error}
                  </div>
                )}

                {testResult.sampleReasoning && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-xs">
                    <div className="mb-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
                      思考链预览
                    </div>
                    <p className="line-clamp-4 whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
                      {testResult.sampleReasoning}
                    </p>
                  </div>
                )}

                {testResult.sampleAnswer && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-xs">
                    <div className="mb-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
                      回复预览
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-primary)]">
                      {testResult.sampleAnswer}
                    </p>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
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
