import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Film,
  Globe,
  Info,
  MapPin,
  Navigation,
  Phone,
  Play,
} from 'lucide-react';
import type {
  AnswerHighlights,
  AnswerMapHighlight,
  AnswerVideoHighlight,
  CampusProcessGuide,
  MatterQuickFact,
} from '@shared/types';
import {
  deriveHighlightsFromGuides,
  extractOfficialPhones,
  formatCompactDuration,
  formatSecondsRange,
  stripChapterTimeSuffix,
} from '../../utils/chatHelpers';

export interface AnswerHighlightStripProps {
  highlights?: AnswerHighlights;
  fallbackGuides?: CampusProcessGuide[];
  onOpenVideo: (guide: CampusProcessGuide, video?: AnswerVideoHighlight) => void;
  onOpenMap: (mapHighlight: AnswerMapHighlight) => void;
  compact?: boolean;
}

function isSafeHttpUrl(url?: string): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

function getFactIcon(kind?: MatterQuickFact['kind']) {
  switch (kind) {
    case 'location':
      return MapPin;
    case 'hours':
      return Clock;
    case 'online':
      return Globe;
    case 'contact':
      return Phone;
    case 'deadline':
      return Calendar;
    case 'material':
    case 'prerequisite':
      return FileText;
    default:
      return Info;
  }
}

function resolveGuideForVideo(
  video: AnswerVideoHighlight,
  highlights: AnswerHighlights,
  fallbackGuides?: CampusProcessGuide[],
): CampusProcessGuide {
  const matched = fallbackGuides?.find((g) => g.id === video.guideId);
  const enrichedAsset = {
    ...video.asset,
    focusStartSec: video.focusStartSec ?? video.asset.focusStartSec,
    focusEndSec: video.focusEndSec ?? video.asset.focusEndSec,
    focusChapterLabel: video.focusChapterLabel ?? video.asset.focusChapterLabel,
  };

  if (matched) {
    return {
      ...matched,
      video: enrichedAsset,
    };
  }

  return {
    id: video.guideId,
    title: video.guideTitle || video.asset.title,
    subtitle: video.subtitle ?? '',
    category: '办事导览',
    targetCohorts: [],
    status: 'active',
    triggerKeywords: [],
    campus: highlights.map?.campusLabel ?? '校园',
    serviceHours: highlights.serviceHours,
    contactInfo: highlights.contactInfo,
    importantWarnings: [],
    mapNodes: highlights.map?.nodes ?? [],
    materials: [],
    steps: [],
    video: enrichedAsset,
    updatedAt: '',
  };
}

export const AnswerHighlightStrip: React.FC<AnswerHighlightStripProps> = ({
  highlights,
  fallbackGuides,
  onOpenVideo,
  onOpenMap,
  compact = false,
}) => {
  const [posterFailed, setPosterFailed] = useState(false);
  const [copiedFactKey, setCopiedFactKey] = useState<string | null>(null);

  const effective = useMemo<AnswerHighlights | undefined>(() => {
    const hasProvidedContent = Boolean(
      highlights &&
        ((highlights.video && highlights.video.asset.deliveryStatus !== 'archived_pending') ||
          (highlights.map && highlights.map.nodes.length > 0) ||
          (highlights.quickFacts && highlights.quickFacts.length > 0)),
    );
    if (hasProvidedContent) return highlights;
    return deriveHighlightsFromGuides(fallbackGuides);
  }, [highlights, fallbackGuides]);

  const usableVideo =
    effective?.video && effective.video.asset.deliveryStatus !== 'archived_pending'
      ? effective.video
      : undefined;
  const usableMap =
    effective?.map && effective.map.nodes.length > 0 ? effective.map : undefined;
  const quickFacts = useMemo(
    () => (effective?.quickFacts ?? []).filter((f) => f.label && f.value).slice(0, 4),
    [effective],
  );

  if (!effective || (!usableVideo && !usableMap && quickFacts.length === 0)) {
    return null;
  }

  const hasBothVisuals = Boolean(usableVideo && usableMap);

  const videoChapterRange = usableVideo
    ? formatSecondsRange(
        usableVideo.focusStartSec ?? usableVideo.asset.focusStartSec,
        usableVideo.focusEndSec ?? usableVideo.asset.focusEndSec,
      )
    : null;
  const rawChapterLabel =
    usableVideo?.focusChapterLabel ?? usableVideo?.asset.focusChapterLabel;
  const videoChapterLabel = videoChapterRange
    ? stripChapterTimeSuffix(rawChapterLabel)
    : rawChapterLabel;
  const videoDurationText = usableVideo
    ? usableVideo.asset.playbackKind === 'bilibili' || usableVideo.asset.embedUrl
      ? 'B 站'
      : formatCompactDuration(usableVideo.asset.durationSec)
    : '';

  const handleCopyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedFactKey(key);
      window.setTimeout(() => {
        setCopiedFactKey((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      // Ignore restricted clipboard environments without blocking dialogs
    }
  };

  const quickFactGridClass =
    quickFacts.length === 1
      ? 'grid-cols-1'
      : quickFacts.length === 3 && !compact
        ? 'grid-cols-2 sm:grid-cols-3'
        : 'grid-cols-2';

  return (
    <div className={compact ? 'mb-3 space-y-2' : 'mb-3.5 space-y-2.5'}>
      {/* Visual Bento Row: Video Light Card + Interactive Map Light Card */}
      {(usableVideo || usableMap) && (
        <div
          className={`grid gap-2.5 ${
            hasBothVisuals ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {/* Video Light Card */}
          {usableVideo && (
            <button
              type="button"
              onClick={() =>
                onOpenVideo(resolveGuideForVideo(usableVideo, effective, fallbackGuides), usableVideo)
              }
              aria-label={`播放导览视频：${usableVideo.guideTitle || usableVideo.asset.title}`}
              className={`group flex w-full items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 text-left transition hover:border-[var(--accent)]/50 hover:bg-[var(--bg-subtle)]/80 active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft-strong)] ${
                compact ? 'p-2' : 'p-2.5'
              }`}
            >
              {/* Compact 16:9 Cover Thumbnail */}
              <div
                className={`relative aspect-video shrink-0 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-code)] ${
                  hasBothVisuals ? 'w-24 sm:w-[106px]' : 'w-28 sm:w-36'
                }`}
              >
                {usableVideo.asset.posterUrl && !posterFailed ? (
                  <img
                    src={usableVideo.asset.posterUrl}
                    alt={usableVideo.guideTitle || usableVideo.asset.title}
                    loading="lazy"
                    onError={() => setPosterFailed(true)}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[var(--accent)] to-[var(--accent-hover)] text-[var(--accent-text)]/80">
                    <Film className="h-5 w-5 opacity-45" />
                  </div>
                )}

                <div className="pointer-events-none absolute inset-0 bg-black/25 transition group-hover:bg-black/15" />

                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/92 text-[#111318] shadow-sm transition group-hover:scale-105">
                    <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                  </span>
                </span>

                {videoDurationText && (
                  <span className="tnum absolute right-1 bottom-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium leading-none text-white">
                    {videoDurationText}
                  </span>
                )}
              </div>

              {/* Video Meta */}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                  <span>视频导览</span>
                  {videoChapterRange && (
                    <span className="tnum inline-flex items-center gap-0.5 rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                      <Bookmark className="h-2.5 w-2.5 shrink-0" />
                      {videoChapterRange}
                    </span>
                  )}
                </div>

                <div className="line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--text-primary)]">
                  {videoChapterLabel || usableVideo.guideTitle || usableVideo.asset.title}
                </div>

                <div className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--accent)]">
                  <span>点击播放</span>
                  <ChevronRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                </div>
              </div>
            </button>
          )}

          {/* Interactive Map Light Card */}
          {usableMap && (
            <button
              type="button"
              onClick={() => onOpenMap(usableMap)}
              aria-label={`打开交互地图：${usableMap.routeSummary || usableMap.campusLabel}`}
              className={`group flex w-full flex-col justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 text-left transition hover:border-[var(--accent)]/50 hover:bg-[var(--bg-subtle)]/80 active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft-strong)] ${
                compact ? 'p-2.5' : 'p-3'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
                    <Navigation className="h-3 w-3" />
                  </span>
                  <span className="truncate">{usableMap.campusLabel}</span>
                </span>

                <span className="tnum shrink-0 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                  {usableMap.nodes.length} 个点位
                </span>
              </div>

              <div className="min-w-0">
                <div className="line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--text-primary)]">
                  {usableMap.routeSummary || usableMap.nodes[0]?.name}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1" aria-hidden="true">
                  {usableMap.nodes.slice(0, 4).map((node, idx, arr) => (
                    <React.Fragment key={node.id}>
                      <span className="tnum flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[9.5px] font-bold text-[var(--accent)]">
                        {idx + 1}
                      </span>
                      {idx < arr.length - 1 && (
                        <span className="h-px w-2.5 bg-[var(--border-strong)]" />
                      )}
                    </React.Fragment>
                  ))}
                </div>

                <span className="inline-flex shrink-0 items-center gap-0.5 text-[11.5px] font-medium text-[var(--accent)]">
                  <span>打开交互地图</span>
                  <ChevronRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                </span>
              </div>
            </button>
          )}
        </div>
      )}

      {/* Quick Facts 2-4 Minimalist Tiles */}
      {quickFacts.length > 0 && (
        <div className={`grid gap-2 ${quickFactGridClass}`}>
          {quickFacts.map((fact, idx) => {
            const factKey = fact.id ?? `${fact.label}-${idx}`;
            const Icon = getFactIcon(fact.kind);
            const detectedPhones = extractOfficialPhones(fact.actionValue || fact.value);
            const resolvedTel =
              fact.actionType === 'tel'
                ? fact.actionValue || detectedPhones[0]
                : fact.kind === 'contact' && detectedPhones.length > 0
                  ? detectedPhones[0]
                  : undefined;
            const resolvedLink =
              fact.actionType === 'link' && isSafeHttpUrl(fact.actionValue || fact.value)
                ? (fact.actionValue || fact.value).trim()
                : undefined;
            const copyTarget =
              fact.actionType === 'copy'
                ? fact.actionValue || fact.value
                : resolvedTel
                  ? resolvedTel
                  : undefined;
            const isCopied = copiedFactKey === factKey;

            return (
              <div
                key={factKey}
                className={`flex flex-col justify-between gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 ${
                  compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex min-w-0 items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                    <Icon className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                    <span className="truncate">{fact.label}</span>
                  </span>

                  {copyTarget && (
                    <button
                      type="button"
                      onClick={() => handleCopyValue(factKey, copyTarget)}
                      aria-label={`复制${fact.label}`}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--accent)]"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--status-success-text)]" />
                          <span className="text-[var(--status-success-text)]">已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-2.5 w-2.5" />
                          <span>复制</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {resolvedTel ? (
                  <a
                    href={`tel:${resolvedTel.replace(/[^\d+]/g, '')}`}
                    className="tnum break-words text-[12.5px] font-semibold leading-snug text-[var(--accent)] underline decoration-[var(--accent)]/30 underline-offset-2 transition hover:opacity-80"
                  >
                    {fact.value}
                  </a>
                ) : resolvedLink ? (
                  <a
                    href={resolvedLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 break-words text-[12.5px] font-semibold leading-snug text-[var(--accent)] underline decoration-[var(--accent)]/30 underline-offset-2 transition hover:opacity-80"
                  >
                    <span className="min-w-0 truncate">{fact.value}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                ) : (
                  <div
                    className={`tnum break-words text-[12.5px] font-semibold leading-snug ${
                      fact.emphasis ? 'text-[var(--text-primary)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {fact.value}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
