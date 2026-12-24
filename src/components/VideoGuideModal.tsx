import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  Clock,
  ExternalLink,
  Film,
  ListOrdered,
  Loader2,
  MapPin,
  Maximize2,
  MessageSquareText,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CampusProcessGuide, GuideMediaAsset } from '@shared/types';
import { formatSecondsRange, stripChapterTimeSuffix } from '../utils/chatHelpers';

export interface VideoGuideModalProps {
  guide: CampusProcessGuide | null;
  autoPlayOnOpen?: boolean;
  focusStartSec?: number;
  focusEndSec?: number;
  focusChapterLabel?: string;
  onClose: () => void;
  onAskGuide?: (guide: CampusProcessGuide) => void;
}

function detectMobileViewport(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return (
    window.matchMedia('(max-width: 767px)').matches ||
    window.matchMedia('(pointer: coarse)').matches ||
    (window.innerHeight <= 500 && window.innerWidth < 1000)
  );
}

function formatTime(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatSourceLabel(video?: GuideMediaAsset): string {
  if (!video) return '学院导览';
  if (video.playbackKind === 'bilibili' || video.embedUrl) return 'B 站视频';
  if (video.deliveryStatus === 'cdn_published') return video.cdnProvider ? `CDN · ${video.cdnProvider}` : 'CDN 加速';
  if (video.source === 'external') return '外部视频源';
  if (video.source === 'uploaded') return '辅导员上传';
  return '学院导览';
}

async function tryNativeLandscapeFullscreen(container: HTMLElement | null): Promise<void> {
  if (container && typeof document !== 'undefined') {
    try {
      const el = container as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (el.requestFullscreen && !document.fullscreenElement) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen && !document.fullscreenElement) {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // iOS Safari / WeChat WKWebView do not allow div fullscreen; rotated theater fallback handles it
    }
  }

  try {
    const orientation =
      typeof screen !== 'undefined'
        ? (screen.orientation as ScreenOrientation & {
            lock?: (lockType: string) => Promise<void>;
          })
        : undefined;
    if (orientation?.lock) {
      await orientation.lock('landscape');
    }
  } catch {
    // Orientation lock unsupported or rejected; CSS 90deg landscape theater remains active while portrait
  }
}

function releaseNativeLandscapeFullscreen(): void {
  try {
    const orientation =
      typeof screen !== 'undefined'
        ? (screen.orientation as ScreenOrientation & { unlock?: () => void })
        : undefined;
    orientation?.unlock?.();
  } catch {
    // Ignore unsupported unlock
  }

  try {
    if (typeof document !== 'undefined' && document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen().catch(() => {});
    }
  } catch {
    // Ignore
  }
}

function buildEmbedUrlWithFocus(rawUrl: string, focusStartSec?: number): string {
  if (focusStartSec === undefined || !Number.isFinite(focusStartSec) || focusStartSec <= 0) {
    return rawUrl;
  }
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('t')) {
      parsed.searchParams.set('t', String(Math.floor(focusStartSec)));
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const MOBILE_INLINE_ATTRS = {
  'webkit-playsinline': 'true',
  'x5-playsinline': 'true',
  'x5-video-player-type': 'h5-page',
  'x5-video-orientation': 'landscape',
} as Record<string, string>;

export const VideoGuideModal: React.FC<VideoGuideModalProps> = ({
  guide,
  autoPlayOnOpen = true,
  focusStartSec,
  focusEndSec,
  focusChapterLabel,
  onClose,
  onAskGuide,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const desktopVideoRef = useRef<HTMLVideoElement | null>(null);
  const mobileVideoRef = useRef<HTMLVideoElement | null>(null);
  const theaterRootRef = useRef<HTMLDivElement | null>(null);
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const prevTheaterActiveRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);

  const [isMobile, setIsMobile] = useState<boolean>(() => detectMobileViewport());
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1280, height: 720 },
  );

  // Mobile landscape theater states
  const [theaterActive, setTheaterActive] = useState(false);
  const [dismissedAutoTheater, setDismissedAutoTheater] = useState(false);
  const [forceLandscape, setForceLandscape] = useState(true);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);

  // Shared modal states
  const [sideTab, setSideTab] = useState<'steps' | 'materials'>('steps');
  const [videoError, setVideoError] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const isBilibiliEmbed = Boolean(
    guide?.video && (guide.video.playbackKind === 'bilibili' || guide.video.embedUrl)
  );
  const resolvedFocusStart =
    focusStartSec !== undefined ? focusStartSec : guide?.video?.focusStartSec;
  const resolvedFocusEnd =
    focusEndSec !== undefined ? focusEndSec : guide?.video?.focusEndSec;
  const focusRangeText = formatSecondsRange(resolvedFocusStart, resolvedFocusEnd);
  const rawFocusChapterLabel =
    focusChapterLabel ?? guide?.video?.focusChapterLabel;
  const resolvedFocusChapterLabel = focusRangeText
    ? stripChapterTimeSuffix(rawFocusChapterLabel)
    : rawFocusChapterLabel;
  const hasFocusStart =
    resolvedFocusStart !== undefined &&
    Number.isFinite(resolvedFocusStart) &&
    resolvedFocusStart > 0;
  const hasFocusChapterBadge = Boolean(resolvedFocusChapterLabel || focusRangeText);
  const isPortrait = viewport.height > viewport.width;
  const effectiveTheaterActive = Boolean(
    guide?.video &&
      guide.video.deliveryStatus !== 'archived_pending' &&
      !isBilibiliEmbed &&
      isMobile &&
      (theaterActive || (autoPlayOnOpen && !dismissedAutoTheater)),
  );
  const shouldCssRotate = effectiveTheaterActive && forceLandscape && isPortrait;

  // Track viewport size & orientation changes live so physical landscape rotation removes CSS rotation immediately
  useEffect(() => {
    const syncViewport = () => {
      setIsMobile(detectMobileViewport());
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
    };
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleControlsAutoHide = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 3000);
  }, [clearHideTimer]);

  const applyPendingInitialSeek = useCallback((videoEl: HTMLVideoElement | null) => {
    const target = pendingSeekRef.current;
    if (!videoEl || target === null || !Number.isFinite(target) || target <= 0) return;
    if (videoEl.readyState < 1) return;
    const dur = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : undefined;
    const clamped = dur ? Math.min(target, Math.max(0, dur - 0.5)) : target;
    try {
      videoEl.currentTime = clamped;
      setCurrentTime(clamped);
      pendingSeekRef.current = null;
    } catch {
      // Retry on next metadata/canplay event
    }
  }, []);

  // Reset states when guide opens or focus chapter changes
  useEffect(() => {
    const initialSeek = hasFocusStart ? resolvedFocusStart! : null;
    pendingSeekRef.current = initialSeek;

    setSideTab('steps');
    setVideoError(false);
    setReloadNonce(0);
    setIsPlaying(false);
    setIsBuffering(false);
    setIsEnded(false);
    setCurrentTime(initialSeek ?? 0);
    setDuration(guide?.video?.durationSec ?? 0);
    setControlsVisible(true);
    setDismissedAutoTheater(false);

    if (guide && guide.video && guide.video.deliveryStatus !== 'archived_pending') {
      const mobileNow = detectMobileViewport();
      const embedMode = Boolean(guide.video.playbackKind === 'bilibili' || guide.video.embedUrl);
      setIsMobile(mobileNow);
      if (mobileNow && autoPlayOnOpen && !embedMode) {
        setForceLandscape(true);
        setTheaterActive(true);
      } else {
        setTheaterActive(false);
      }
    } else {
      setTheaterActive(false);
      releaseNativeLandscapeFullscreen();
    }
  }, [guide?.id, autoPlayOnOpen, hasFocusStart, resolvedFocusStart]);

  // Attempt native fullscreen + orientation lock + smooth playback when mobile theater activates;
  // release fullscreen & orientation if effectiveTheaterActive flips false (e.g. viewport resize)
  useEffect(() => {
    const wasActive = prevTheaterActiveRef.current;
    prevTheaterActiveRef.current = effectiveTheaterActive;

    if (!guide?.video || !effectiveTheaterActive) {
      if (wasActive) {
        releaseNativeLandscapeFullscreen();
      }
      return;
    }

    if (hasFocusStart && pendingSeekRef.current === null && reloadNonce > 0) {
      pendingSeekRef.current = resolvedFocusStart!;
    }

    void tryNativeLandscapeFullscreen(theaterRootRef.current);

    const videoEl = mobileVideoRef.current;
    if (videoEl) {
      applyPendingInitialSeek(videoEl);
      const playPromise = videoEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // If browser blocks unmuted autoplay, keep controls visible with crisp centered Play button
          setIsPlaying(false);
          setControlsVisible(true);
        });
      }
    }
  }, [
    guide?.id,
    effectiveTheaterActive,
    reloadNonce,
    hasFocusStart,
    resolvedFocusStart,
    applyPendingInitialSeek,
  ]);

  // Desktop modal open/close & optional autoplay
  useEffect(() => {
    const dialog = dialogRef.current;
    const shouldShowDialog = Boolean(guide && guide.video && !effectiveTheaterActive);

    if (!dialog) return;
    if (shouldShowDialog && !dialog.open) {
      dialog.showModal();
      if (!isMobile && autoPlayOnOpen) {
        window.requestAnimationFrame(() => {
          applyPendingInitialSeek(desktopVideoRef.current);
          desktopVideoRef.current?.play().catch(() => {});
        });
      }
    } else if (!shouldShowDialog && dialog.open) {
      desktopVideoRef.current?.pause();
      dialog.close();
    }
  }, [guide, isMobile, effectiveTheaterActive, autoPlayOnOpen, applyPendingInitialSeek]);

  // Auto-hide mobile theater controls after 3s of active playback so burned-in bottom subtitles stay 100% clear
  useEffect(() => {
    if (!effectiveTheaterActive) {
      clearHideTimer();
      return;
    }
    if (isPlaying && !isScrubbing && controlsVisible && !videoError && !isEnded) {
      scheduleControlsAutoHide();
    } else {
      clearHideTimer();
    }
    return clearHideTimer;
  }, [
    effectiveTheaterActive,
    isPlaying,
    isScrubbing,
    controlsVisible,
    videoError,
    isEnded,
    scheduleControlsAutoHide,
    clearHideTimer,
  ]);

  const handleClose = useCallback(() => {
    clearHideTimer();
    mobileVideoRef.current?.pause();
    desktopVideoRef.current?.pause();
    setTheaterActive(false);
    setDismissedAutoTheater(true);
    releaseNativeLandscapeFullscreen();
    onClose();
  }, [clearHideTimer, onClose]);

  const handleExitMobileTheater = useCallback(() => {
    clearHideTimer();
    mobileVideoRef.current?.pause();
    releaseNativeLandscapeFullscreen();
    setTheaterActive(false);
    setDismissedAutoTheater(true);
    if (autoPlayOnOpen) {
      onClose();
    }
  }, [autoPlayOnOpen, clearHideTimer, onClose]);

  // Escape key closes mobile theater cleanly
  useEffect(() => {
    if (!effectiveTheaterActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleExitMobileTheater();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveTheaterActive, handleExitMobileTheater]);

  // Release fullscreen & orientation lock on unmount
  useEffect(() => {
    return () => {
      clearHideTimer();
      releaseNativeLandscapeFullscreen();
    };
  }, [clearHideTimer]);

  if (!guide || !guide.video || guide.video.deliveryStatus === 'archived_pending') return null;

  const video = guide.video;
  const effectiveDuration = duration > 0 ? duration : video.durationSec ?? 0;
  const progressRatio =
    effectiveDuration > 0 ? Math.min(1, Math.max(0, currentTime / effectiveDuration)) : 0;

  const togglePlayPause = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const el = mobileVideoRef.current;
    if (!el) return;
    if (el.paused || el.ended) {
      if (el.ended) {
        el.currentTime = 0;
        setIsEnded(false);
      }
      if (forceLandscape && typeof document !== 'undefined' && !document.fullscreenElement) {
        void tryNativeLandscapeFullscreen(theaterRootRef.current);
      }
      el.play().catch(() => {
        setIsPlaying(false);
        setControlsVisible(true);
      });
    } else {
      el.pause();
      setControlsVisible(true);
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = mobileVideoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
    setControlsVisible(true);
    if (isPlaying && !isEnded) {
      scheduleControlsAutoHide();
    }
  };

  const toggleOrientationMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    setForceLandscape((prev) => !prev);
    setControlsVisible(true);
    if (isPlaying && !isEnded) {
      scheduleControlsAutoHide();
    }
  };

  const seekFromClientPoint = (clientX: number, clientY: number) => {
    const track = scrubberRef.current;
    const videoEl = mobileVideoRef.current;
    if (!track || !videoEl || effectiveDuration <= 0) return;
    const rect = track.getBoundingClientRect();
    let ratio: number;
    if (shouldCssRotate) {
      // Rotated 90° clockwise: visual left (0%) is at screen top (rect.top), right (100%) is at screen bottom (rect.bottom)
      ratio = rect.height > 0 ? (clientY - rect.top) / rect.height : 0;
    } else {
      ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
    }
    const clamped = Math.min(1, Math.max(0, ratio));
    const targetTime = clamped * effectiveDuration;
    videoEl.currentTime = targetTime;
    setCurrentTime(targetTime);
    setIsEnded(false);
  };

  const handleScrubberPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    setControlsVisible(true);
    seekFromClientPoint(e.clientX, e.clientY);
  };

  const handleScrubberPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    e.stopPropagation();
    seekFromClientPoint(e.clientX, e.clientY);
  };

  const handleScrubberPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsScrubbing(false);
  };

  const jumpToFocusChapter = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (
      resolvedFocusStart === undefined ||
      !Number.isFinite(resolvedFocusStart) ||
      resolvedFocusStart < 0
    ) {
      return;
    }
    const videoEl = effectiveTheaterActive ? mobileVideoRef.current : desktopVideoRef.current;
    if (!videoEl) return;
    const dur = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : undefined;
    const target = dur ? Math.min(resolvedFocusStart, Math.max(0, dur - 0.5)) : resolvedFocusStart;
    videoEl.currentTime = target;
    setCurrentTime(target);
    setIsEnded(false);
    videoEl.play().catch(() => {});
  };

  const enterMobileTheaterFromSheet = () => {
    desktopVideoRef.current?.pause();
    if (hasFocusStart) {
      pendingSeekRef.current = resolvedFocusStart!;
    }
    setDismissedAutoTheater(false);
    setForceLandscape(true);
    setControlsVisible(true);
    setTheaterActive(true);
  };

  // Mobile Auto-Landscape Fullscreen Theater Overlay (portal to document.body)
  if (effectiveTheaterActive && typeof document !== 'undefined') {
    const stageStyle: React.CSSProperties = shouldCssRotate
      ? {
          position: 'fixed',
          top: '50%',
          left: '50%',
          width: '100dvh',
          height: '100dvw',
          transform: 'translate(-50%, -50%) rotate(90deg)',
          transformOrigin: 'center center',
        }
      : {
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100dvh',
        };

    return createPortal(
      <div
        ref={theaterRootRef}
        role="dialog"
        aria-modal="true"
        aria-label={`全屏横屏播放：${video.title || guide.title}`}
        data-landscape-theater="true"
        data-rotated={shouldCssRotate ? 'true' : 'false'}
        className="fixed inset-0 z-[100] select-none overflow-hidden bg-black text-white"
      >
        <div
          style={stageStyle}
          onClick={() => {
            if (!videoError) {
              setControlsVisible((v) => !v);
            }
          }}
          className="relative flex items-center justify-center overflow-hidden bg-black"
        >
          {!videoError ? (
            <video
              key={`${video.url}-${reloadNonce}`}
              ref={mobileVideoRef}
              src={video.url}
              poster={video.posterUrl}
              playsInline
              preload="auto"
              {...MOBILE_INLINE_ATTRS}
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                applyPendingInitialSeek(e.currentTarget);
              }}
              onCanPlay={(e) => {
                applyPendingInitialSeek(e.currentTarget);
              }}
              onTimeUpdate={(e) => {
                if (!isScrubbing) {
                  setCurrentTime(e.currentTarget.currentTime);
                }
              }}
              onPlay={() => {
                setIsPlaying(true);
                setIsEnded(false);
                setIsBuffering(false);
              }}
              onPause={() => {
                setIsPlaying(false);
                setControlsVisible(true);
              }}
              onWaiting={() => setIsBuffering(true)}
              onPlaying={() => {
                setIsPlaying(true);
                setIsBuffering(false);
              }}
              onEnded={() => {
                setIsPlaying(false);
                setIsEnded(true);
                setControlsVisible(true);
              }}
              onError={() => {
                setVideoError(true);
                setIsPlaying(false);
                setIsBuffering(false);
                setControlsVisible(true);
              }}
              className="h-full w-full object-contain"
            >
              当前浏览器暂不支持播放 MP4 视频。
            </video>
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 px-6 text-center">
              <AlertCircle className="h-9 w-9 text-white/75" />
              <div className="text-sm font-medium text-white">视频加载失败</div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setVideoError(false);
                  setReloadNonce((n) => n + 1);
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/18 px-5 py-2 text-xs font-medium text-white backdrop-blur-md"
              >
                <RotateCcw className="h-4 w-4" />
                重新加载
              </button>
            </div>
          )}

          {/* Buffering Spinner */}
          {isBuffering && !videoError && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 backdrop-blur-md">
                <Loader2 className="h-6 w-6 animate-spin text-white" />
              </div>
            </div>
          )}

          {/* Center Play / Replay Overlay (shown when paused or ended) */}
          {!isPlaying && !isBuffering && !videoError && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isEnded ? '重新播放' : '播放视频'}
                className="pointer-events-auto flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-black/45 text-white shadow-xl backdrop-blur-md transition active:scale-95"
              >
                {isEnded ? (
                  <RotateCcw className="h-7 w-7" />
                ) : (
                  <Play className="ml-1 h-7 w-7 fill-current" />
                )}
              </button>
            </div>
          )}

          {/* Top Bar: Exit + Title + Rotate Toggle (safe-area aware in both rotated & native landscape) */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={
              shouldCssRotate
                ? {
                    paddingLeft: 'max(1.25rem, env(safe-area-inset-top))',
                    paddingRight: 'max(1.25rem, env(safe-area-inset-bottom))',
                  }
                : {
                    paddingLeft: 'max(1.25rem, env(safe-area-inset-left))',
                    paddingRight: 'max(1.25rem, env(safe-area-inset-right))',
                    paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
                  }
            }
            className={`absolute inset-x-0 top-0 flex items-center justify-between gap-3 bg-gradient-to-b from-black/72 via-black/35 to-transparent pt-3 pb-6 transition-opacity duration-200 ${
              controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={handleExitMobileTheater}
                aria-label="退出全屏播放"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-full bg-white/14 px-3 text-xs font-medium text-white backdrop-blur-md transition active:bg-white/25"
              >
                <ChevronLeft className="h-4.5 w-4.5" />
                <span>退出</span>
              </button>
              <span className="truncate text-[13px] font-medium text-white/95">
                {video.title || guide.title}
              </span>
              {hasFocusChapterBadge && (
                <button
                  type="button"
                  onClick={jumpToFocusChapter}
                  className="tnum inline-flex shrink-0 items-center gap-1 rounded-full bg-white/16 px-2.5 py-1 text-[11px] font-medium text-white/95 backdrop-blur-md transition active:bg-white/25"
                  title="跳回当前事项定位片段"
                >
                  <Bookmark className="h-3 w-3 shrink-0" />
                  <span className="max-w-[160px] truncate">
                    {resolvedFocusChapterLabel || '定位片段'}
                  </span>
                  {focusRangeText && <span className="opacity-80">{focusRangeText}</span>}
                </button>
              )}
            </div>

            {isPortrait && (
              <button
                type="button"
                onClick={toggleOrientationMode}
                aria-label={forceLandscape ? '切换竖屏适应' : '切换横屏全屏'}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-white/14 px-3 text-xs font-medium text-white backdrop-blur-md transition active:bg-white/25"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>{forceLandscape ? '竖屏' : '横屏'}</span>
              </button>
            )}
          </div>

          {/* Bottom Bar: Play/Pause, Scrubber, Time, Mute (auto-hides after 3s so subtitles stay unobstructed) */}
          {!videoError && (
            <div
              onClick={(e) => e.stopPropagation()}
              style={
                shouldCssRotate
                  ? {
                      paddingLeft: 'max(1.25rem, env(safe-area-inset-top))',
                      paddingRight: 'max(1.25rem, env(safe-area-inset-bottom))',
                    }
                  : {
                      paddingLeft: 'max(1.25rem, env(safe-area-inset-left))',
                      paddingRight: 'max(1.25rem, env(safe-area-inset-right))',
                      paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
                    }
              }
              className={`absolute inset-x-0 bottom-0 flex items-center gap-2.5 bg-gradient-to-t from-black/75 via-black/35 to-transparent pt-6 pb-3 transition-opacity duration-200 ${
                controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? '暂停' : '播放'}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition active:bg-white/15"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="ml-0.5 h-5 w-5 fill-current" />
                )}
              </button>

              <span className="tnum w-10 shrink-0 text-right text-[11.5px] font-medium text-white/90">
                {formatTime(currentTime)}
              </span>

              {/* Rotation-Aware Touch Scrubber */}
              <div
                ref={scrubberRef}
                role="slider"
                aria-label="播放进度"
                aria-valuemin={0}
                aria-valuemax={Math.round(effectiveDuration)}
                aria-valuenow={Math.round(currentTime)}
                tabIndex={0}
                onPointerDown={handleScrubberPointerDown}
                onPointerMove={handleScrubberPointerMove}
                onPointerUp={handleScrubberPointerUp}
                onPointerCancel={handleScrubberPointerUp}
                className="relative flex h-11 flex-1 touch-none items-center px-1"
              >
                <div className="relative h-1 w-full rounded-full bg-white/28">
                  {hasFocusStart && effectiveDuration > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1/2 h-2.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#E4BE74]/90"
                      style={{
                        left: `${Math.min(100, Math.max(0, (resolvedFocusStart! / effectiveDuration) * 100))}%`,
                      }}
                    />
                  )}
                  <div
                    className="h-full rounded-full bg-white"
                    style={{ width: `${progressRatio * 100}%` }}
                  />
                  <span
                    className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
                    style={{ left: `${progressRatio * 100}%` }}
                  />
                </div>
              </div>

              <span className="tnum w-10 shrink-0 text-[11.5px] font-medium text-white/75">
                {formatTime(effectiveDuration)}
              </span>

              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? '取消静音' : '静音'}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition active:bg-white/15"
              >
                {isMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            </div>
          )}
        </div>
      </div>,
      document.body,
    );
  }

  // Desktop 16:9 Theater Dialog (or Mobile Sheet when autoPlayOnOpen is false)
  return (
    <dialog
      ref={dialogRef}
      data-size="xl"
      data-sheet="mobile"
      aria-labelledby="video-guide-modal-title"
      className="hig-dialog"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          handleClose();
        }
      }}
    >
      <div className="flex max-h-[90dvh] flex-col overflow-hidden rounded-t-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
        {/* Clean Apple HIG Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--accent)]">
              <Film className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="video-guide-modal-title"
                className="truncate text-[15px] font-semibold text-[var(--text-primary)]"
              >
                {video.title || guide.title}
              </h3>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
                <span>{formatSourceLabel(video)}</span>
                {video.durationSec ? (
                  <span className="tnum inline-flex items-center gap-0.5">
                    <Clock className="h-3 w-3" />
                    {formatTime(video.durationSec)}
                  </span>
                ) : null}
                <span className="hidden items-center gap-0.5 sm:inline-flex">
                  <MapPin className="h-3 w-3" />
                  {guide.campus}
                </span>
                {hasFocusChapterBadge && (
                  <button
                    type="button"
                    onClick={jumpToFocusChapter}
                    className="tnum inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] transition hover:bg-[var(--accent-soft-strong)]"
                    title="从该事项章节起点播放"
                  >
                    <Bookmark className="h-3 w-3 shrink-0" />
                    <span className="max-w-[220px] truncate">
                      {resolvedFocusChapterLabel || '定位章节'}
                    </span>
                    {focusRangeText && <span>{focusRangeText}</span>}
                  </button>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭视频导览"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Body: 16:9 Player + Side Quick Reference */}
        <div className="subtle-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="space-y-3">
              <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-black">
                {isBilibiliEmbed ? (
                  <iframe
                    key={`${video.embedUrl || video.url}-${resolvedFocusStart ?? 0}-${reloadNonce}`}
                    src={buildEmbedUrlWithFocus(video.embedUrl || video.url, resolvedFocusStart)}
                    title={video.title || guide.title}
                    allow="autoplay; fullscreen; picture-in-picture"
                    allowFullScreen
                    referrerPolicy="no-referrer"
                    className="h-full w-full border-0"
                  />
                ) : !videoError ? (
                  isMobile ? (
                    <button
                      type="button"
                      onClick={enterMobileTheaterFromSheet}
                      className="group relative flex h-full w-full items-center justify-center"
                    >
                      {video.posterUrl && (
                        <img
                          src={video.posterUrl}
                          alt={video.title}
                          className="h-full w-full object-cover"
                        />
                      )}
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/30">
                        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/92 text-[#111318] shadow-lg">
                          <Play className="ml-0.5 h-6 w-6 fill-current" />
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-black/65 px-3 py-1 text-xs font-medium text-white backdrop-blur-xs">
                          <Maximize2 className="h-3 w-3" />
                          横屏全屏播放
                        </span>
                      </div>
                    </button>
                  ) : (
                    <video
                      key={`${video.url}-${reloadNonce}`}
                      ref={desktopVideoRef}
                      src={video.url}
                      poster={video.posterUrl}
                      controls
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        const dur = e.currentTarget.duration;
                        if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                        applyPendingInitialSeek(e.currentTarget);
                      }}
                      onCanPlay={(e) => {
                        applyPendingInitialSeek(e.currentTarget);
                      }}
                      onError={() => setVideoError(true)}
                      className="h-full w-full object-contain"
                    >
                      当前浏览器暂不支持播放 MP4 视频。
                    </video>
                  )
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-5 text-center text-white/85">
                    <AlertCircle className="h-8 w-8 text-white/70" />
                    <div className="space-y-1">
                      <div className="text-sm font-medium">视频加载失败</div>
                      <p className="text-xs text-white/60">
                        可重新加载，或直接查看右侧办理步骤与材料清单
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setVideoError(false);
                        setReloadNonce((n) => n + 1);
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-white/25"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      重新加载
                    </button>
                  </div>
                )}
              </div>

              {isBilibiliEmbed && video.externalPageUrl && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-3.5 py-2 text-xs">
                  <span className="text-[var(--text-muted)]">
                    若手机端清晰度受限，可跳转原页面观看
                  </span>
                  <a
                    href={video.externalPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    去 B 站打开
                  </a>
                </div>
              )}

              {video.caption && (
                <p className="rounded-xl bg-[var(--bg-subtle)]/65 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {video.caption}
                </p>
              )}

              {guide.docTitle && (
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>
                    依据：《{guide.docTitle}》{guide.docCode ? ` ${guide.docCode}` : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Right: Steps & Checklist Quick Reference */}
            <div className="flex min-h-0 flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40">
              <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] p-1.5">
                <button
                  type="button"
                  onClick={() => setSideTab('steps')}
                  className={`flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition ${
                    sideTab === 'steps'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <ListOrdered className="h-3.5 w-3.5" />
                  <span>办理步骤</span>
                  <span className="tnum text-[10.5px] opacity-75">{guide.steps.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSideTab('materials')}
                  className={`flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition ${
                    sideTab === 'materials'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>材料对照</span>
                  <span className="tnum text-[10.5px] opacity-75">{guide.materials.length}</span>
                </button>
              </div>

              <div className="subtle-scroll max-h-[340px] flex-1 space-y-2 overflow-y-auto p-3">
                {sideTab === 'steps' ? (
                  guide.steps.map((step) => (
                    <div
                      key={step.stepNo}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5"
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="tnum mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-semibold text-[var(--accent)]">
                          {step.stepNo}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[var(--text-primary)]">
                            {step.title}
                          </div>
                          {step.location && (
                            <div className="mt-1 flex items-center gap-1 text-[11px] text-[var(--accent)]">
                              <MapPin className="h-3 w-3 shrink-0" />
                              <span className="truncate">{step.location}</span>
                            </div>
                          )}
                          {step.durationHint && (
                            <div className="tnum mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                              时效：{step.durationHint}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  guide.materials.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {item.name}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            item.required
                              ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {item.required ? '必带' : '按需'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                        {item.sourceHint}
                      </p>
                      {item.note && (
                        <p className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                          {item.note}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="pb-safe flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-4 py-3 sm:px-5">
          <span className="truncate text-xs text-[var(--text-muted)]">
            {guide.contactInfo || guide.serviceHours || guide.campus}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            {onAskGuide && (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onAskGuide(guide);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                <span>追问细节</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
