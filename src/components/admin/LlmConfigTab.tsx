import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  LlmAdminConfig,
  LlmConfigUpdateRequest,
  LlmDiscoveredModel,
  LlmPresetModelOption,
  LlmPricingCatalogStatus,
  LlmPricingMatch,
  LlmPricingSource,
  LlmProviderPreset,
  LlmProviderPresetId,
  LlmTestResult,
} from '@shared/types';
import {
  fetchLlmModels,
  lookupLlmModelPricing,
  refreshLlmPricingCatalog,
  testLlmConnection,
  updateLlmConfig,
} from '../../api/client';
import { formatFullDateTime } from '../../utils/theme';
import { ConfirmDialog } from './ConfirmDialog';

interface LlmConfigTabProps {
  config: LlmAdminConfig | null;
  presets: LlmProviderPreset[];
  pricingCatalog?: LlmPricingCatalogStatus | null;
  onUpdated: (config: LlmAdminConfig) => Promise<void> | void;
  onPricingCatalogChange?: (catalog: LlmPricingCatalogStatus) => void;
  onUsageRefresh?: () => Promise<void> | void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

const PRICING_SOURCE_LABELS: Record<LlmPricingSource, string> = {
  provider_api: 'API 实时返回',
  online_catalog: '在线价目表',
  builtin_catalog: '内置参考价',
  manual: '手动设置',
  unknown: '未匹配参考价',
};

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts < 86_400_000) return '';
  return iso.slice(0, 10);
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
  pricingCatalog,
  onUpdated,
  onPricingCatalogChange,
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
  const [pricingSource, setPricingSource] = useState<LlmPricingSource>('builtin_catalog');
  const [pricingUpdatedAt, setPricingUpdatedAt] = useState<string | undefined>(undefined);

  // Dynamic official model list state
  const [discoveredModels, setDiscoveredModels] = useState<LlmDiscoveredModel[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelsWarning, setModelsWarning] = useState<string | null>(null);
  const [modelsFetchedAt, setModelsFetchedAt] = useState<string | null>(null);
  const [modelDropdownOpen, setModelDropdownOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [showAllModelCategories, setShowAllModelCategories] = useState(false);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [matchingPricing, setMatchingPricing] = useState(false);
  const modelPickerRef = useRef<HTMLDivElement | null>(null);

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
    setPricingSource(config.pricing.pricingSource ?? 'builtin_catalog');
    setPricingUpdatedAt(config.pricing.pricingUpdatedAt);
  }, [config]);

  useEffect(() => {
    if (!modelDropdownOpen) return;
    const onDocMouseDown = (ev: MouseEvent) => {
      if (modelPickerRef.current && !modelPickerRef.current.contains(ev.target as Node)) {
        setModelDropdownOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setModelDropdownOpen(false);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modelDropdownOpen]);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === presetId) ?? null,
    [presets, presetId]
  );

  const applyPricingMatch = useCallback((match: LlmPricingMatch) => {
    setCurrency(match.currency);
    setInputPricePer1M(match.inputPricePer1M);
    setOutputPricePer1M(match.outputPricePer1M);
    setCacheHitInputPricePer1M(
      typeof match.cacheHitInputPricePer1M === 'number' ? match.cacheHitInputPricePer1M : 0
    );
    setPricingSource(match.source);
    setPricingUpdatedAt(match.updatedAt);
  }, []);

  const applyModelPricing = (opt: LlmPresetModelOption) => {
    setModel(opt.id);
    setCurrency(opt.currency);
    setInputPricePer1M(opt.inputPricePer1M);
    setOutputPricePer1M(opt.outputPricePer1M);
    setCacheHitInputPricePer1M(
      typeof opt.cacheHitInputPricePer1M === 'number' ? opt.cacheHitInputPricePer1M : 0
    );
    setPricingSource('builtin_catalog');
    setPricingUpdatedAt(pricingCatalog?.updatedAt);
  };

  const handleSelectDiscoveredModel = (opt: LlmDiscoveredModel) => {
    setModel(opt.id);
    setModelDropdownOpen(false);
    setModelSearch('');
    if (opt.pricing) {
      applyPricingMatch(opt.pricing);
    } else {
      setPricingSource('unknown');
      setPricingUpdatedAt(undefined);
    }
  };

  const handleFetchModels = useCallback(
    async (opts?: { silent?: boolean; openMenu?: boolean; targetBaseUrl?: string; targetPresetId?: LlmProviderPresetId }) => {
      const effectiveBaseUrl = (opts?.targetBaseUrl ?? baseUrl).trim();
      const effectivePreset = opts?.targetPresetId ?? presetId;
      if (!effectiveBaseUrl) {
        if (!opts?.silent) onToast('请先填写 API Base URL', 'error');
        return;
      }

      setLoadingModels(true);
      setModelsError(null);
      setModelsWarning(null);
      try {
        const res = await fetchLlmModels({
          presetId: effectivePreset,
          providerName: providerName.trim() || undefined,
          baseUrl: effectiveBaseUrl,
          ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        });
        if (!res.ok) {
          setModelsError(res.error || '拉取模型清单失败');
          if (!opts?.silent) onToast(res.error || '拉取模型清单失败', 'error');
          return;
        }
        setDiscoveredModels(res.models);
        setModelsFetchedAt(res.fetchedAt);
        setModelsWarning(res.warning ?? null);
        if (opts?.openMenu && res.models.length > 0) {
          setModelDropdownOpen(true);
        }
        // Auto-refresh pricing for current model if found in newly fetched official list
        const currentHit = res.models.find((m) => m.id === model.trim());
        if (currentHit?.pricing && pricingSource !== 'manual') {
          applyPricingMatch(currentHit.pricing);
        }
        if (!opts?.silent) {
          const chatCount = res.models.filter((m) => m.category === 'chat').length;
          onToast(
            res.models.length > 0
              ? `已获取 ${res.models.length} 个模型（对话模型 ${chatCount} 个）`
              : '接口返回空列表，请手动输入模型 ID'
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '拉取模型清单失败';
        setModelsError(msg);
        if (!opts?.silent) onToast(msg, 'error');
      } finally {
        setLoadingModels(false);
      }
    },
    [apiKeyInput, applyPricingMatch, baseUrl, model, onToast, presetId, pricingSource, providerName]
  );

  const handleRefreshCatalog = async () => {
    setRefreshingCatalog(true);
    try {
      const res = await refreshLlmPricingCatalog();
      onPricingCatalogChange?.({
        source: res.source,
        entryCount: res.entryCount,
        updatedAt: res.updatedAt,
        onlineSyncedAt: res.onlineSyncedAt,
      });
      // Immediately re-lookup current model pricing against refreshed catalog
      if (model.trim()) {
        const lookup = await lookupLlmModelPricing(presetId, model.trim());
        if (lookup.matched && lookup.pricing) {
          applyPricingMatch(lookup.pricing);
        }
      }
      onToast(`在线价目表已更新（${res.entryCount} 条记录）`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '在线价目表刷新失败', 'error');
    } finally {
      setRefreshingCatalog(false);
    }
  };

  const handleAutoMatchPricing = async () => {
    const trimmedModel = model.trim();
    if (!trimmedModel) {
      onToast('请先选择或输入模型 ID', 'error');
      return;
    }
    const fromDiscovered = discoveredModels.find((m) => m.id === trimmedModel);
    if (fromDiscovered?.pricing) {
      applyPricingMatch(fromDiscovered.pricing);
      onToast(`已自动匹配 ${PRICING_SOURCE_LABELS[fromDiscovered.pricing.source]}`);
      return;
    }
    setMatchingPricing(true);
    try {
      const res = await lookupLlmModelPricing(presetId, trimmedModel);
      if (res.matched && res.pricing) {
        applyPricingMatch(res.pricing);
        onToast(`已自动匹配 ${PRICING_SOURCE_LABELS[res.pricing.source]}`);
      } else {
        setPricingSource('unknown');
        setPricingUpdatedAt(undefined);
        onToast('价目表暂未收录该模型，请手动填入参考单价', 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '自动匹配单价失败', 'error');
    } finally {
      setMatchingPricing(false);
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
    setDiscoveredModels([]);
    setModelsError(null);
    setModelsWarning(null);
    setModelsFetchedAt(null);
    setModelDropdownOpen(false);
    setTestResult(null);
  };

  const filteredDiscoveredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return discoveredModels.filter((m) => {
      if (!showAllModelCategories && m.category !== 'chat') return false;
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q) ||
        (m.ownedBy || '').toLowerCase().includes(q)
      );
    });
  }, [discoveredModels, modelSearch, showAllModelCategories]);

  const chatModelCount = useMemo(
    () => discoveredModels.filter((m) => m.category === 'chat').length,
    [discoveredModels]
  );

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
        pricingSource,
        pricingUpdatedAt,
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
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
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

              {/* Model ID + Official API Live Combobox + Manual Fallback */}
              <div ref={modelPickerRef} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[var(--text-secondary)]">
                    模型 ID
                  </label>
                  <div className="flex items-center gap-2">
                    {discoveredModels.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAllModelCategories((v) => !v)}
                        className="text-[11px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                      >
                        {showAllModelCategories
                          ? `全部 (${discoveredModels.length})`
                          : `对话模型 (${chatModelCount}/${discoveredModels.length})`}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={loadingModels}
                      onClick={() => void handleFetchModels({ openMenu: true })}
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`}
                      />
                      {loadingModels ? '拉取中...' : '拉取官方模型列表'}
                    </button>
                  </div>
                </div>

                {/* Unified Input + Searchable Dropdown Trigger */}
                <div className="relative">
                  <input
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    onFocus={() => {
                      if (discoveredModels.length > 0) setModelDropdownOpen(true);
                    }}
                    placeholder="从官方列表选择，或手动输入模型 ID / 接入点（如 ep-xxx）"
                    className={`pr-10 font-mono ${inputClass}`}
                  />
                  {discoveredModels.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setModelDropdownOpen((v) => !v)}
                      aria-label="展开官方模型列表"
                      className="absolute top-1/2 right-1.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${
                          modelDropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}

                  {modelDropdownOpen && discoveredModels.length > 0 && (
                    <div className="absolute right-0 left-0 z-30 mt-1.5 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)]">
                      <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
                        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        <input
                          value={modelSearch}
                          onChange={(e) => setModelSearch(e.target.value)}
                          placeholder="搜索模型 ID 或厂商..."
                          className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAllModelCategories((v) => !v)}
                          className="shrink-0 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          {showAllModelCategories ? '仅对话' : '显示全部'}
                        </button>
                      </div>

                      <div className="subtle-scroll max-h-60 divide-y divide-[var(--border-subtle)]/60 overflow-y-auto">
                        {filteredDiscoveredModels.length === 0 ? (
                          <div className="px-4 py-5 text-center text-xs text-[var(--text-muted)]">
                            未匹配到模型，可直接在上方手动输入或切换「显示全部」
                          </div>
                        ) : (
                          filteredDiscoveredModels.map((opt) => {
                            const selected = model === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleSelectDiscoveredModel(opt)}
                                className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-xs transition ${
                                  selected
                                    ? 'bg-[var(--accent-soft)]'
                                    : 'hover:bg-[var(--bg-subtle)]/70'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    {selected && (
                                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                                    )}
                                    <span
                                      className={`truncate font-mono font-medium ${
                                        selected
                                          ? 'text-[var(--accent)]'
                                          : 'text-[var(--text-primary)]'
                                      }`}
                                    >
                                      {opt.id}
                                    </span>
                                    {opt.supportsReasoning && (
                                      <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                                        推理
                                      </span>
                                    )}
                                    {opt.category !== 'chat' && (
                                      <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                                        {opt.category}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="tnum shrink-0 text-right text-[11px]">
                                  {opt.pricing ? (
                                    <span className="font-medium text-[var(--text-secondary)]">
                                      {currencySymbol(opt.pricing.currency)}
                                      {opt.pricing.inputPricePer1M}/{opt.pricing.outputPricePer1M}
                                    </span>
                                  ) : (
                                    <span className="text-[var(--text-muted)]">未标价</span>
                                  )}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Fallback quick presets when official list hasn't been fetched yet */}
                {discoveredModels.length === 0 && activePreset && activePreset.models.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[var(--text-muted)]">常用参考：</span>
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
                          <span className="font-mono text-[11.5px]">{opt.id}</span>
                          {opt.supportsReasoning && (
                            <span className="text-[10px] opacity-75">· 推理</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {modelsFetchedAt && discoveredModels.length > 0 && (
                  <div className="tnum text-[11px] text-[var(--text-muted)]">
                    已从官方接口同步 {discoveredModels.length} 个模型 · 点选模型自动回填单价
                  </div>
                )}

                {modelsWarning && (
                  <div className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-1.5 text-[11.5px] text-[var(--status-warning-text)]">
                    {modelsWarning}
                  </div>
                )}

                {modelsError && (
                  <div className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-1.5 text-[11.5px] text-[var(--status-danger-text)]">
                    {modelsError}
                  </div>
                )}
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
                    onClick={() => {
                      setCurrency(cur);
                      setPricingSource('manual');
                    }}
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

            {/* Automatic Pricing Provenance & Sync Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-5 py-2.5 text-[11px]">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                    pricingSource === 'unknown'
                      ? 'bg-[var(--status-warning-text)]'
                      : 'bg-[var(--status-success-text)]'
                  }`}
                />
                <span className="font-medium text-[var(--text-secondary)]">
                  {PRICING_SOURCE_LABELS[pricingSource]}
                </span>
                {formatShortDate(pricingUpdatedAt || pricingCatalog?.updatedAt) && (
                  <span className="tnum text-[var(--text-muted)]">
                    · {formatShortDate(pricingUpdatedAt || pricingCatalog?.updatedAt)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={matchingPricing}
                  onClick={handleAutoMatchPricing}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-secondary)] transition hover:text-[var(--accent)] disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3" />
                  自动匹配
                </button>
                <button
                  type="button"
                  disabled={refreshingCatalog}
                  onClick={handleRefreshCatalog}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-secondary)] transition hover:text-[var(--accent)] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${refreshingCatalog ? 'animate-spin' : ''}`} />
                  刷新价目表
                </button>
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
                  onChange={(e) => {
                    setInputPricePer1M(parseFloat(e.target.value) || 0);
                    setPricingSource('manual');
                  }}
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
                  onChange={(e) => {
                    setOutputPricePer1M(parseFloat(e.target.value) || 0);
                    setPricingSource('manual');
                  }}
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
                  onChange={(e) => {
                    setCacheHitInputPricePer1M(parseFloat(e.target.value) || 0);
                    setPricingSource('manual');
                  }}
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
