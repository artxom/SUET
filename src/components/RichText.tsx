import React from 'react';

interface RichTextProps {
  content: string;
  className?: string;
  isStreaming?: boolean;
  onCitationClick?: (citationIndex: number) => void;
}

const INLINE_TOKEN_SOURCE =
  '(\\*\\*[^*\\n]+\\*\\*|`[^`\\n]+`|\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)|(?:\\[引用\\s*(\\d+)\\]|【引用\\s*(\\d+)】)|https?:\\/\\/[^\\s)）\\]】>，。；、]+|(?<!\\d)(?:0\\d{2,3}-\\d{4}-\\d{4}|0\\d{2,3}-\\d{7,8}|1[3-9]\\d{9})(?!\\d))';

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

function renderInlineTokens(
  text: string,
  onCitationClick?: (citationIndex: number) => void,
  depth = 0,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let keyCounter = 0;

  const regex = new RegExp(INLINE_TOKEN_SOURCE, 'g');
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <React.Fragment key={`t-${keyCounter++}`}>
          {text.slice(lastIndex, match.index)}
        </React.Fragment>,
      );
    }

    const token = match[0];
    const mdLabel = match[2];
    const mdUrl = match[3];
    const citeNum = match[4] ?? match[5];

    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      nodes.push(
        <strong key={`b-${keyCounter++}`} className="font-semibold text-[var(--text-primary)]">
          {depth < 2
            ? renderInlineTokens(token.slice(2, -2), onCitationClick, depth + 1)
            : token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      nodes.push(
        <code
          key={`c-${keyCounter++}`}
          className="tnum rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[13px] text-[var(--text-primary)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (mdLabel && mdUrl && isSafeHttpUrl(mdUrl)) {
      nodes.push(
        <a
          key={`ml-${keyCounter++}`}
          href={mdUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[var(--accent)] underline decoration-[var(--accent)]/35 underline-offset-3 transition hover:opacity-80"
        >
          {mdLabel}
        </a>,
      );
    } else if (citeNum) {
      const idx = Number.parseInt(citeNum, 10);
      if (onCitationClick && Number.isFinite(idx) && idx > 0) {
        nodes.push(
          <button
            key={`cit-${keyCounter++}`}
            type="button"
            onClick={() => onCitationClick(idx - 1)}
            className="tnum mx-0.5 inline-flex items-center rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 align-baseline text-[11.5px] font-semibold leading-none text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-[var(--accent-text)]"
          >
            依据 {idx}
          </button>,
        );
      } else {
        nodes.push(
          <span
            key={`cit-${keyCounter++}`}
            className="tnum mx-0.5 inline-flex items-center rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 align-baseline text-[11.5px] font-semibold leading-none text-[var(--accent)]"
          >
            依据 {citeNum}
          </span>,
        );
      }
    } else if (isSafeHttpUrl(token)) {
      nodes.push(
        <a
          key={`u-${keyCounter++}`}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all font-medium text-[var(--accent)] underline decoration-[var(--accent)]/35 underline-offset-3 transition hover:opacity-80"
        >
          {token}
        </a>,
      );
    } else {
      const telHref = `tel:${token.replace(/[^\d+]/g, '')}`;
      nodes.push(
        <a
          key={`p-${keyCounter++}`}
          href={telHref}
          className="tnum inline-flex items-center rounded px-0.5 font-medium text-[var(--accent)] underline decoration-[var(--accent)]/30 underline-offset-2 transition hover:bg-[var(--accent-soft)]"
        >
          {token}
        </a>,
      );
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(<React.Fragment key={`e-${keyCounter++}`}>{text.slice(lastIndex)}</React.Fragment>);
  }

  return nodes;
}

const WARNING_CALLOUT_HINT = /(注意|重要|提醒|须知|严禁|不可|务必|⚠|【注】)/;

export const RichText: React.FC<RichTextProps> = ({
  content,
  className = '',
  isStreaming = false,
  onCitationClick,
}) => {
  const lines = content.split('\n');

  let lastNonEmptyIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trim().length > 0) {
      lastNonEmptyIdx = i;
      break;
    }
  }

  const cursor = isStreaming ? <span className="streaming-cursor" aria-hidden="true" /> : null;

  if (lastNonEmptyIdx === -1) {
    return isStreaming ? (
      <div className={`text-[15px] leading-[1.7] text-[var(--text-primary)] ${className}`}>
        {cursor}
      </div>
    ) : null;
  }

  return (
    <div
      className={`space-y-2.5 text-[15px] leading-[1.72] text-[var(--text-primary)] ${className}`}
    >
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        const leadingSpaces = rawLine.length - rawLine.trimStart().length;
        const isLast = idx === lastNonEmptyIdx;

        if (!line) {
          return <div key={idx} className="h-1" />;
        }

        if (/^(-{3,}|\*{3,})$/.test(line)) {
          return <hr key={idx} className="my-2.5 border-[var(--border-subtle)]" />;
        }

        const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
        if (headingMatch) {
          const level = headingMatch[1].length;
          const headingSize =
            level === 1
              ? 'text-[16.5px] font-semibold'
              : level === 2
                ? 'text-[15.5px] font-semibold'
                : level === 3
                  ? 'text-[15px] font-semibold'
                  : 'text-[14.5px] font-semibold';
          return (
            <div
              key={idx}
              className={`pt-1 tracking-tight text-[var(--text-primary)] ${headingSize}`}
            >
              {renderInlineTokens(headingMatch[2], onCitationClick)}
              {isLast && cursor}
            </div>
          );
        }

        if (line.startsWith('>')) {
          const body = line.replace(/^>\s*/, '');
          const isWarning = WARNING_CALLOUT_HINT.test(body);
          return (
            <div
              key={idx}
              className={`rounded-xl border px-3.5 py-2.5 text-[13.5px] leading-relaxed ${
                isWarning
                  ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {renderInlineTokens(body, onCitationClick)}
              {isLast && cursor}
            </div>
          );
        }

        if (/^[-*•▪]\s+/.test(line)) {
          const body = line.replace(/^[-*•▪]\s+/, '');
          const isNested = leadingSpaces >= 2;
          return (
            <div key={idx} className={`flex items-start gap-2.5 ${isNested ? 'pl-5' : 'pl-0.5'}`}>
              <span
                className={
                  isNested
                    ? 'mt-[10px] h-1.5 w-1.5 shrink-0 rounded-full border border-[var(--text-muted)]'
                    : 'mt-[10px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]'
                }
              />
              <span className="min-w-0 flex-1">
                {renderInlineTokens(body, onCitationClick)}
                {isLast && cursor}
              </span>
            </div>
          );
        }

        const circledMatch = line.match(/^([①②③④⑤⑥⑦⑧⑨⑩])\s*(.*)$/);
        if (circledMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="tnum shrink-0 font-semibold text-[var(--accent)]">
                {circledMatch[1]}
              </span>
              <span className="min-w-0 flex-1">
                {renderInlineTokens(circledMatch[2], onCitationClick)}
                {isLast && cursor}
              </span>
            </div>
          );
        }

        const numMatch = line.match(/^(\d+[.)）、])\s*(.*)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-0.5">
              <span className="tnum mt-0.5 inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft)] px-1 text-[11.5px] font-semibold text-[var(--accent)]">
                {numMatch[1].replace(/[.)）、]$/, '')}
              </span>
              <span className="min-w-0 flex-1">
                {renderInlineTokens(numMatch[2], onCitationClick)}
                {isLast && cursor}
              </span>
            </div>
          );
        }

        return (
          <p key={idx} className="break-words">
            {renderInlineTokens(line, onCitationClick)}
            {isLast && cursor}
          </p>
        );
      })}
    </div>
  );
};
