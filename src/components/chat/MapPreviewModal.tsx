import React, { useEffect, useRef } from 'react';
import { MapPin, X } from 'lucide-react';
import type { AnswerMapHighlight } from '@shared/types';
import { CampusMapVisualizer } from '../CampusMapVisualizer';

export interface MapPreviewModalProps {
  mapHighlight: AnswerMapHighlight | null;
  onClose: () => void;
}

export const MapPreviewModal: React.FC<MapPreviewModalProps> = ({
  mapHighlight,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (mapHighlight && !dialog.open) {
      dialog.showModal();
    } else if (!mapHighlight && dialog.open) {
      dialog.close();
    }
  }, [mapHighlight]);

  if (!mapHighlight) {
    return null;
  }

  return (
    <dialog
      ref={dialogRef}
      data-size="lg"
      data-sheet="mobile"
      aria-labelledby="map-preview-modal-title"
      className="hig-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
        {/* Clean Apple HIG Sheet Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <MapPin className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="map-preview-modal-title"
                className="truncate text-[15px] font-semibold text-[var(--text-primary)]"
              >
                {mapHighlight.guideTitle || '校园路线指引'}
              </h3>
              <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                {mapHighlight.campusLabel}
                {mapHighlight.routeSummary ? ` · ${mapHighlight.routeSummary}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭交互地图"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Full Interactive Campus Map Body */}
        <div className="subtle-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <CampusMapVisualizer
            nodes={mapHighlight.nodes}
            campusLabel={mapHighlight.campusLabel}
          />
        </div>

        {/* Quiet Footer */}
        <div className="pb-safe flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-4 py-3 sm:px-5">
          <span className="tnum text-xs text-[var(--text-muted)]">
            共 {mapHighlight.nodes.length} 个相关点位 · 点击编号切换详情
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
          >
            完成
          </button>
        </div>
      </div>
    </dialog>
  );
};
