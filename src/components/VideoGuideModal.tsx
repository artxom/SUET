import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  Film,
  ListOrdered,
  MapPin,
  MessageSquareText,
  RotateCcw,
  X,
} from 'lucide-react';
import type { CampusProcessGuide } from '@shared/types';

interface VideoGuideModalProps {
  guide: CampusProcessGuide | null;
  onClose: () => void;
  onAskGuide?: (guide: CampusProcessGuide) => void;
}

function formatVideoDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '导览视频';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatSourceLabel(source?: 'seed' | 'uploaded' | 'external'): string {
  if (source === 'uploaded') return '辅导员上传';
  if (source === 'external') return '外部链接';
  return '官方预置导览';
}

export const VideoGuideModal: React.FC<VideoGuideModalProps> = ({
  guide,
  onClose,
  onAskGuide,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [sideTab, setSideTab] = useState<'steps' | 'materials'>('steps');
  const [videoError, setVideoError] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    setSideTab('steps');
    setVideoError(false);
    setReloadNonce(0);
  }, [guide?.id]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (guide && !dialog.open) {
      dialog.showModal();
    } else if (!guide && dialog.open) {
      videoRef.current?.pause();
      dialog.close();
    }
  }, [guide]);

  const handleClose = () => {
    videoRef.current?.pause();
    onClose();
  };

  if (!guide || !guide.video) return null;

  const video = guide.video;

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
      <div className="flex max-h-[90dvh] flex-col overflow-hidden rounded-t-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)] md:rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="ai-brand-mark flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--accent-text)]">
              <Film className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="video-guide-modal-title"
                className="truncate text-sm font-semibold text-[var(--text-primary)] sm:text-[15px]"
              >
                {video.title || guide.title}
              </h3>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-medium text-[var(--accent)]">
                  {formatSourceLabel(video.source)}
                </span>
                <span className="tnum inline-flex items-center gap-0.5">
                  <Clock className="h-3 w-3" />
                  {formatVideoDuration(video.durationSec)}
                </span>
                <span className="hidden items-center gap-0.5 sm:inline-flex">
                  <MapPin className="h-3 w-3" />
                  {guide.campus}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭视频导览"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: Video player + side quick reference */}
        <div className="subtle-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
            {/* Left: HD Video Player */}
            <div className="space-y-3">
              <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[#070d1a] shadow-[var(--shadow-card)]">
                {!videoError ? (
                  <video
                    key={`${video.url}-${reloadNonce}`}
                    ref={videoRef}
                    src={video.url}
                    poster={video.posterUrl}
                    controls
                    playsInline
                    preload="metadata"
                    onError={() => setVideoError(true)}
                    className="h-full w-full object-contain"
                  >
                    当前浏览器暂不支持播放 MP4 视频。
                  </video>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-5 text-center text-slate-200">
                    <AlertCircle className="h-8 w-8 text-sky-400" />
                    <div className="space-y-1">
                      <div className="text-sm font-medium">视频资源暂未就绪或加载失败</div>
                      <p className="text-xs text-slate-400">
                        可稍后重试，或直接查看右侧办理步骤与材料清单
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setVideoError(false);
                        setReloadNonce((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500/20 px-3.5 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-500/30"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      重新加载
                    </button>
                  </div>
                )}
              </div>

              {video.caption && (
                <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {video.caption}
                </p>
              )}

              {guide.docTitle && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>
                      制度依据：《{guide.docTitle}》
                      {guide.docCode ? ` (${guide.docCode})` : ''}
                    </span>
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
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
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
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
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
                      <div className="flex items-start gap-2">
                        <span className="tnum mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[11px] font-semibold text-[var(--accent)]">
                          {step.stepNo}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[var(--text-primary)]">
                            {step.title}
                          </div>
                          {step.location && (
                            <div className="mt-1 flex items-center gap-1 text-[11px] text-[var(--ai-accent-start)]">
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
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            item.required
                              ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {item.required ? '必带' : '按需'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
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
        <div className="pb-safe flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-4 py-3 sm:px-5">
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
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                <span>追问细节</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
