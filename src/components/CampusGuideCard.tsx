import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Copy,
  Film,
  ListOrdered,
  MapPin,
  Maximize2,
  Phone,
  Play,
  RotateCcw,
  Square,
  Video,
} from 'lucide-react';
import type { CampusProcessGuide } from '@shared/types';
import { CampusMapVisualizer } from './CampusMapVisualizer';

interface CampusGuideCardProps {
  guide: CampusProcessGuide;
  onOpenVideo: (guide: CampusProcessGuide) => void;
  defaultTab?: 'map' | 'steps' | 'materials';
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '高清导览';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function channelLabel(channel?: 'online' | 'offline' | 'hybrid'): string {
  if (channel === 'online') return '线上办理';
  if (channel === 'hybrid') return '线上+现场';
  return '现场办理';
}

function extractFirstPhone(text?: string): string | null {
  if (!text) return null;
  const m = text.match(/(?:0\d{2,3}-\d{7,8}|1[3-9]\d{9})/);
  return m ? m[0] : null;
}

export const CampusGuideCard: React.FC<CampusGuideCardProps> = ({
  guide,
  onOpenVideo,
  defaultTab = 'map',
}) => {
  const [activeTab, setActiveTab] = useState<'map' | 'steps' | 'materials'>(() => {
    if (defaultTab === 'map' && guide.mapNodes.length === 0) return 'steps';
    return defaultTab;
  });
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [inlineVideoOpen, setInlineVideoOpen] = useState(false);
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
    <div className="ai-card-surface mt-3.5 overflow-hidden rounded-2xl border bg-[var(--bg-surface)]">
      {/* Header & Top Summary Strip */}
      <div className="border-b border-[var(--border-subtle)] p-3.5 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-1.5">
              <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                {guide.category}
              </span>
              {guide.docCode && (
                <span className="tnum text-[10.5px] text-[var(--text-muted)]">
                  {guide.docCode}
                </span>
              )}
            </div>
            <h4 className="text-[14.5px] font-semibold leading-snug text-[var(--text-primary)]">
              {guide.title}
            </h4>
            {guide.subtitle && (
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">{guide.subtitle}</p>
            )}
          </div>
        </div>

        {/* Crisp Summary Metadata Strip */}
        <div className="mt-3 grid grid-cols-1 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 p-2.5 text-xs sm:grid-cols-3">
          <div className="flex items-start gap-1.5 min-w-0">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ai-accent-start)]" />
            <div className="min-w-0">
              <div className="text-[10.5px] text-[var(--text-muted)]">办理校区</div>
              <div className="truncate font-medium text-[var(--text-primary)]">{guide.campus}</div>
            </div>
          </div>

          {guide.serviceHours && (
            <div className="flex items-start gap-1.5 min-w-0">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ai-accent-start)]" />
              <div className="min-w-0">
                <div className="text-[10.5px] text-[var(--text-muted)]">办理时段</div>
                <div className="tnum line-clamp-2 font-medium text-[var(--text-primary)]">
                  {guide.serviceHours}
                </div>
              </div>
            </div>
          )}

          {guide.contactInfo && (
            <div className="flex items-start gap-1.5 min-w-0">
              <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] text-[var(--text-muted)]">联系对接</span>
                  <button
                    type="button"
                    onClick={handleCopyContact}
                    className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-[var(--accent)] transition hover:bg-[var(--accent-soft)]"
                  >
                    {copiedPhone ? (
                      <>
                        <Check className="h-2.5 w-2.5 text-[var(--status-success-text)]" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-2.5 w-2.5" />
                        <span>复制电话</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="tnum line-clamp-2 font-medium text-[var(--text-primary)]">
                  {guide.contactInfo}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Highlighted Notice Red-Line */}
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
                  className="tnum shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold underline decoration-current/40 underline-offset-2 hover:opacity-80"
                >
                  {showAllWarnings ? '收起' : `+${guide.importantWarnings.length - 1} 条`}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* HD Video Explainer Entry Bar */}
      {guide.video && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-3.5 py-3 sm:px-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {/* Video Poster Thumbnail */}
            <button
              type="button"
              onClick={() => onOpenVideo(guide)}
              aria-label={`播放视频导览：${guide.video.title}`}
              className="group relative aspect-video w-full shrink-0 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[#0b1324] sm:w-36"
            >
              {guide.video.posterUrl && !posterFailed ? (
                <img
                  src={guide.video.posterUrl}
                  alt={guide.video.title}
                  loading="lazy"
                  onError={() => setPosterFailed(true)}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950">
                  <Film className="h-6 w-6 text-sky-400/80" />
                </div>
              )}
              <div className="absolute inset-0 flex items-center justify-center bg-slate-950/25 transition group-hover:bg-slate-950/15">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-md backdrop-blur-sm transition group-hover:scale-105">
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                </span>
              </div>
              <span className="tnum absolute right-1.5 bottom-1.5 rounded-md bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
                {formatDuration(guide.video.durationSec)}
              </span>
            </button>

            {/* Video Title & Actions */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                  <Video className="h-3 w-3" />
                  {guide.video.source === 'uploaded' ? '辅导员上传视频' : '高清导览视频'}
                </span>
              </div>
              <div className="mt-1 truncate text-xs font-semibold text-[var(--text-primary)] sm:text-[13px]">
                {guide.video.title}
              </div>
              {guide.video.caption && (
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                  {guide.video.caption}
                </p>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenVideo(guide)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>大图观看</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInlineVideoOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
                >
                  <Play className="h-3 w-3" />
                  <span>{inlineVideoOpen ? '收起内联播放' : '页内直接播'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Optional Inline Video Player */}
          {inlineVideoOpen && (
            <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[#070d1a]">
              <video
                src={guide.video.url}
                poster={guide.video.posterUrl}
                controls
                playsInline
                preload="metadata"
                className="aspect-video w-full object-contain"
              >
                当前浏览器不支持内联播放视频。
              </video>
            </div>
          )}
        </div>
      )}

      {/* Segmented View Switcher (Progressive Disclosure) */}
      <div className="p-3.5 sm:p-4">
        <div
          role="tablist"
          aria-label="办事导览视图切换"
          className="mb-3.5 flex rounded-xl bg-[var(--bg-subtle)] p-1"
        >
          {guide.mapNodes.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'map'}
              onClick={() => setActiveTab('map')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                activeTab === 'map'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span>路线与楼层</span>
            </button>
          )}

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'steps'}
            onClick={() => setActiveTab('steps')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
              activeTab === 'steps'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ListOrdered className="h-3.5 w-3.5 shrink-0" />
            <span>办事流程</span>
            <span className="tnum hidden text-[10.5px] opacity-70 sm:inline">
              {guide.steps.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'materials'}
            onClick={() => setActiveTab('materials')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
              activeTab === 'materials'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <CheckSquare className="h-3.5 w-3.5 shrink-0" />
            <span>材料盘点</span>
            <span
              className={`tnum rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                allRequiredChecked
                  ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)]'
              }`}
            >
              {checkedCount}/{totalMaterials}
            </span>
          </button>
        </div>

        {/* Tab 1: Interactive Campus Map + Floor Pointer */}
        {activeTab === 'map' && guide.mapNodes.length > 0 && (
          <CampusMapVisualizer nodes={guide.mapNodes} campusLabel={guide.campus} />
        )}

        {/* Tab 2: Visual Process Timeline */}
        {activeTab === 'steps' && (
          <ol className="space-y-2.5">
            {guide.steps.map((step, idx) => {
              const isLast = idx === guide.steps.length - 1;
              return (
                <li key={step.stepNo} className="relative flex items-start gap-3">
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className="absolute top-6 bottom-[-10px] left-[11px] w-0.5 rounded-full bg-gradient-to-b from-[var(--ai-accent-start)]/60 to-[var(--border-subtle)]"
                    />
                  )}
                  <span className="tnum relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[11px] font-bold text-[var(--accent-text)] shadow-[var(--shadow-card)]">
                    {step.stepNo}
                  </span>

                  <div className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                        {step.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {step.channel && (
                          <span className="rounded-md bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                            {channelLabel(step.channel)}
                          </span>
                        )}
                        {step.durationHint && (
                          <span className="tnum rounded-md border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--status-info-text)]">
                            {step.durationHint}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {step.description}
                    </p>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                      {step.location && (
                        <span className="inline-flex items-center gap-1 text-[var(--ai-accent-start)]">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span>{step.location}</span>
                        </span>
                      )}
                      {step.note && <span>注：{step.note}</span>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {/* Tab 3: Interactive Checkable Materials Checklist */}
        {activeTab === 'materials' && (
          <div className="space-y-3">
            {/* Live Progress Bar */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  {allRequiredChecked ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--status-success-text)]" />
                  ) : (
                    <CheckSquare className="h-4 w-4 text-[var(--ai-accent-start)]" />
                  )}
                  <span className="tnum">
                    已备齐 {checkedCount} / {totalMaterials} 项
                  </span>
                  {allRequiredChecked && (
                    <span className="rounded-full bg-[var(--status-success-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--status-success-text)]">
                      必带项已齐
                    </span>
                  )}
                </span>
                {checkedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setCheckedIds({})}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>重置</span>
                  </button>
                )}
              </div>

              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    allRequiredChecked
                      ? 'bg-[var(--status-success-text)]'
                      : 'bg-gradient-to-r from-[var(--ai-accent-start)] to-[var(--ai-accent-end)]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Checkable Items */}
            <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {guide.materials.map((item) => {
                const checked = Boolean(checkedIds[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleMaterial(item.id)}
                    className={`flex w-full items-start gap-3 px-3.5 py-3 text-left transition ${
                      checked ? 'bg-[var(--status-success-bg)]/45' : 'hover:bg-[var(--bg-subtle)]/60'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition ${
                        checked
                          ? 'border-[var(--status-success-text)] bg-[var(--status-success-text)] text-white'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-transparent'
                      }`}
                    >
                      {checked ? <Check className="h-3 w-3" /> : <Square className="h-3 w-3" />}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold transition ${
                            checked
                              ? 'text-[var(--text-muted)] line-through'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {item.name}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            item.required
                              ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {item.required ? '必带' : '按需'}
                        </span>
                      </div>
                      <div className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                        获取途径：{item.sourceHint}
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
