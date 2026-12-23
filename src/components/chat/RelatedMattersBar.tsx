import React from 'react';
import { ArrowUpRight, Play } from 'lucide-react';
import type { RelatedMatterSuggestion } from '@shared/types';

export interface RelatedMattersBarProps {
  items?: RelatedMatterSuggestion[];
  onSelectPrompt: (prompt: string) => void;
  disabled?: boolean;
}

export const RelatedMattersBar: React.FC<RelatedMattersBarProps> = ({
  items,
  onSelectPrompt,
  disabled = false,
}) => {
  const visibleItems = (items ?? []).filter((item) => item.label && item.prompt).slice(0, 4);
  if (visibleItems.length === 0) {
    return null;
  }

  return (
    <div className="mt-3.5 border-t border-[var(--border-subtle)] pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="shrink-0 text-[11.5px] font-medium text-[var(--text-muted)]">
          相关事项
        </span>
        {visibleItems.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={disabled}
            title={item.prompt}
            onClick={() => onSelectPrompt(item.prompt)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-3 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/60 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45"
          >
            {item.hasVideo && (
              <Play className="h-2.5 w-2.5 shrink-0 fill-current text-[var(--accent)]" />
            )}
            <span>{item.label}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0 opacity-60" />
          </button>
        ))}
      </div>
    </div>
  );
};
