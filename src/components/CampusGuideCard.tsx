import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Film,
  MapPin,
  Phone,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { CampusProcessGuide } from '@shared/types';
import { CampusMapVisualizer } from './CampusMapVisualizer';

export interface CampusGuideCardProps {
  guide: CampusProcessGuide;
  onOpenVideo: (guide: CampusProcessGuide) => void;
  defaultTab?: 'steps' | 'map' | 'materials';
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '导览视频';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function channelLabel(channel?: 'online' | 'offline' | 'hybrid'): string {
  if (channel === 'online') return '线上';
  if (channel === 'hybrid') return '线上+现场';
  return '现场';
}

function extractFirstPhone(text?: string): string | null {
  if (!text) return null;
  const m = text.match(/(?:0\d{2,3}-\d{7,8}|1[3-9]\d{9})/);
  return m ? m[0] : null;
}

export const CampusGuideCard: React.FC<CampusGuideCardProps> = ({
  guide,
  onOpenVideo,
  defaultTab = 'steps',
}) => {
  const [activeTab, setActiveTab] = useState<'steps' | 'map' | 'materials'>(() => {
    if (defaultTab === 'map' && guide.mapNodes.length === 0) return 'steps';
    return defaultTab;
  });
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [posterFailed, setPosterFailed] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [showAllWarnings, setShowAllWarnings] = useState(false);

  const totalMaterials = guide.materials.length;
  const checkedCount = useMemo(
    () => guide.materials.filter((m) => checkedIds[m.id]).length,
    [guide.materials, checkedIds],
  );
  const requiredMaterials = useMemo(
    () => guide.materials.filter((m) => m.required),
    [guide.materials],
  );
  const allRequiredChecked =
    requiredMaterials.length > 0 && requiredMaterials.every((m) => checkedIds[m.id]);

  const progressPct = totalMaterials > 0 ? Math.round((checkedCount / totalMaterials) * 100) : 0;
  const contactPhone = extractFirstPhone(guide.contactInfo);

  const toggleMaterial = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopyContact = async () => {
    const value = contactPhone || guide.contactInfo;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedPhone(true);
      window.setTimeout(() => setCopiedPhone(false), 1800);
    } catch {
      // Ignore restricted clipboard environments
    }
  };

  const visibleWarnings = showAllWarnings
    ? guide.importantWarnings
    : guide.importantWarnings.slice(0, 1);

  return (
    <div className="mt-3.5 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]">
      {/* Clean Header & Key Facts */}
      <div className="border-b border-[var(--border-subtle)] p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">{guide.category}</div>
            <h4 className="mt-0.5 text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
              {guide.title}
            </h4>
            {guide.subtitle && (
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
                {guide.subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Apple Inset Grouped Facts */}
        <div className="mt-3 divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 text-xs">
          <div className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[var(--text-muted)]">
              <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
              校区
            </span>
            <span className="truncate font-medium text-[var(--text-primary)]">{guide.campus}</span>
          </div>

          {guide.serviceHours && (
            <div className="flex items-start justify-between gap-3 px-3 py-2">
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[var(--text-muted)]">
                <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
                时段
              </span>
              <span className="tnum text-right font-medium text-[var(--text-primary)]">
                {guide.serviceHours}
              </span>
            </div>
          )}

          {guide.contactInfo && (
            <div className="flex items-start justify-between gap-3 px-3 py-2">
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[var(--text-muted)]">
                <Phone className="h-3.5 w-3.5 text-[var(--accent)]" />
                联系
              </span>
              <div className="flex min-w-0 items-center justify-end gap-1.5 text-right">
                <span className="tnum truncate font-medium text-[var(--text-primary)]">
                  {guide.contactInfo}
                </span>
                <button
                  type="button"
                  onClick={handleCopyContact}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] transition hover:bg-[var(--accent-soft)]"
                >
                  {copiedPhone ? (
                    <>
                      <Check className="h-3 w-3 text-[var(--status-success-text)]" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>复制</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Concise Warning Notice */}
        {visibleWarnings.length > 0 && (
          <div className="mt-2.5 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-text)]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1">
                {visibleWarnings.map((w, i) => (
                  <p key={i} className="leading-relaxed">
                    {w}
                  </p>
                ))}
              </div>
              {guide.importantWarnings.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowAllWarnings((v) => !v)}
                  className="tnum shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold underline decoration-current/40 underline-offset-2"
                >
                  {showAllWarnings ? '收起' : `+${guide.importantWarnings.length - 1}`}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Prominent Clean 16:9 Video Preview Card (hides archived_pending server-only videos from students) */}
      {guide.video && guide.video.deliveryStatus !== 'archived_pending' && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 p-3.5 sm:p-4">
          <button
            type="button"
            onClick={() => onOpenVideo(guide)}
            aria-label={`播放导览视频：${guide.video.title}`}
            className="group relative block aspect-video w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[#111318] text-left shadow-[var(--shadow-card)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          >
            {guide.video.posterUrl && !posterFailed ? (
              <img
                src={guide.video.posterUrl}
                alt={guide.video.title}
                loading="lazy"
                onError={() => setPosterFailed(true)}
                className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#1c1c1e] text-white/75">
                <Film className="h-8 w-8" />
                <span className="px-4 text-center text-xs font-medium">{guide.video.title}</span>
              </div>
            )}

            {/* Subtle dark bottom gradient for crisp text contrast */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-black/15 to-transparent transition group-hover:from-black/50" />

            {/* Centered Apple-style Translucent Play Button */}
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/92 text-[#111318] shadow-lg backdrop-blur-md transition duration-200 group-hover:scale-105 group-active:scale-95">
                <Play className="ml-0.5 h-6 w-6 fill-current" />
              </span>
            </div>

            {/* Bottom bar inside preview */}
            <div className="absolute inset-x-3 bottom-2.5 flex items-center justify-between gap-2">
              <span className="truncate text-xs font-medium text-white drop-shadow-xs">
                {guide.video.title}
              </span>
              <span className="tnum shrink-0 rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
                {guide.video.playbackKind === 'bilibili' || guide.video.embedUrl
                  ? 'B 站视频'
                  : formatDuration(guide.video.durationSec)}
              </span>
            </div>
          </button>
        </div>
      )}

      {/* Segmented Switcher: 步骤 / 地图 / 清单 */}
      <div className="p-3.5 sm:p-4">
        <div
          role="tablist"
          aria-label="导览视图"
          className="mb-3.5 flex rounded-xl bg-[var(--bg-subtle)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'steps'}
            onClick={() => setActiveTab('steps')}
            className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-[13px] font-semibold transition ${
              activeTab === 'steps'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>步骤</span>
            <span className="tnum text-[11px] font-medium opacity-70">{guide.steps.length}</span>
          </button>

          {guide.mapNodes.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'map'}
              onClick={() => setActiveTab('map')}
              className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-[13px] font-semibold transition ${
                activeTab === 'map'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>地图</span>
            </button>
          )}

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'materials'}
            onClick={() => setActiveTab('materials')}
            className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-[13px] font-semibold transition ${
              activeTab === 'materials'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>清单</span>
            <span
              className={`tnum rounded-full px-1.5 py-0.5 text-[10.5px] leading-none ${
                allRequiredChecked
                  ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)]'
              }`}
            >
              {checkedCount}/{totalMaterials}
            </span>
          </button>
        </div>

        {/* Tab 1: Scannable Steps List */}
        {activeTab === 'steps' && (
          <ol className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {guide.steps.map((step) => (
              <li key={step.stepNo} className="flex items-start gap-3 p-3.5">
                <span className="tnum mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-semibold text-[var(--accent-text)]">
                  {step.stepNo}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {step.title}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {step.channel && (
                        <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                          {channelLabel(step.channel)}
                        </span>
                      )}
                      {step.durationHint && (
                        <span className="tnum rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                          {step.durationHint}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    {step.description}
                  </p>

                  {(step.location || step.note) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
                      {step.location && (
                        <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span>{step.location}</span>
                        </span>
                      )}
                      {step.note && <span>{step.note}</span>}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}

        {/* Tab 2: Interactive Campus Map */}
        {activeTab === 'map' && guide.mapNodes.length > 0 && (
          <CampusMapVisualizer nodes={guide.mapNodes} campusLabel={guide.campus} />
        )}

        {/* Tab 3: Checkable Materials Checklist */}
        {activeTab === 'materials' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  {allRequiredChecked && (
                    <CheckCircle2 className="h-4 w-4 text-[var(--status-success-text)]" />
                  )}
                  <span className="tnum">
                    已备齐 {checkedCount} / {totalMaterials} 项
                  </span>
                  {allRequiredChecked && (
                    <span className="rounded-full bg-[var(--status-success-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--status-success-text)]">
                      必带已齐
                    </span>
                  )}
                </span>
                {checkedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setCheckedIds({})}
                    className="inline-flex min-h-[28px] items-center gap-1 text-[11.5px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>重置</span>
                  </button>
                )}
              </div>

              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    allRequiredChecked ? 'bg-[var(--status-success-text)]' : 'bg-[var(--accent)]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {guide.materials.map((item) => {
                const checked = Boolean(checkedIds[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleMaterial(item.id)}
                    className={`flex min-h-[52px] w-full items-start gap-3 px-3.5 py-3 text-left transition ${
                      checked ? 'bg-[var(--status-success-bg)]/40' : 'hover:bg-[var(--bg-subtle)]/50'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                        checked
                          ? 'border-[var(--status-success-text)] bg-[var(--status-success-text)] text-white'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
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
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                            item.required
                              ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {item.required ? '必带' : '按需'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {item.sourceHint}
                      </div>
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
      </div>
    </div>
  );
};
