import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Clock,
  Copy,
  Globe,
  MapPin,
  Navigation,
  Phone,
} from 'lucide-react';
import type { CampusMapNode } from '@shared/types';

export interface CampusMapVisualizerProps {
  nodes: CampusMapNode[];
  campusLabel?: string;
  compact?: boolean;
}

const SVG_W = 600;
const SVG_H = 310;

function toSvgPoint(x: number, y: number): { px: number; py: number } {
  const clampedX = Math.max(6, Math.min(94, x));
  const clampedY = Math.max(10, Math.min(90, y));
  return {
    px: 44 + (clampedX / 100) * (SVG_W - 88),
    py: 42 + (clampedY / 100) * (SVG_H - 96),
  };
}

function buildCurvedPath(
  from: { px: number; py: number },
  to: { px: number; py: number },
): string {
  const mx = (from.px + to.px) / 2;
  const my = (from.py + to.py) / 2;
  const dx = to.px - from.px;
  const dy = to.py - from.py;
  const dist = Math.hypot(dx, dy) || 1;
  const curveOffset = Math.min(22, dist * 0.11);
  const cx = mx - (dy / dist) * curveOffset;
  const cy = my + (dx / dist) * curveOffset;
  return `M ${from.px.toFixed(1)} ${from.py.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${to.px.toFixed(1)} ${to.py.toFixed(1)}`;
}

function parseFloorNumber(floor?: string): number | null {
  if (!floor) return null;
  const m = floor.match(/(\d+)/);
  if (!m) return null;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractPhone(contact?: string): string | null {
  if (!contact) return null;
  const match = contact.match(/(?:0\d{2,3}-\d{7,8}|1[3-9]\d{9})/);
  return match ? match[0] : null;
}

function shortNodeName(node: CampusMapNode): string {
  if (node.floor && node.building) {
    const cleanBuilding = node.building
      .replace(/^上海电力大学/, '')
      .replace(/^长阳校区/, '')
      .replace(/^临港校区/, '临港');
    return `${cleanBuilding} ${node.floor}`;
  }
  return node.name.replace(/（[^）]*）/g, '').trim() || node.name;
}

export const CampusMapVisualizer: React.FC<CampusMapVisualizerProps> = ({
  nodes,
  campusLabel,
  compact = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const [activeId, setActiveId] = useState<string>(() => {
    const preferred = nodes.find((n) => n.role === 'start') ?? nodes[0];
    return preferred?.id ?? '';
  });
  const [copiedPhone, setCopiedPhone] = useState(false);

  useEffect(() => {
    if (!nodes.some((n) => n.id === activeId)) {
      const preferred = nodes.find((n) => n.role === 'start') ?? nodes[0];
      setActiveId(preferred?.id ?? '');
    }
  }, [nodes, activeId]);

  const plotted = useMemo(
    () =>
      nodes.map((node, index) => {
        const { px, py } = toSvgPoint(node.x, node.y);
        const label = shortNodeName(node);
        const labelWidth = Math.min(134, Math.max(66, label.length * 10 + 20));
        const labelY = py > 205 ? py - 30 : py + 26;
        const clampedLabelX = Math.max(
          labelWidth / 2 + 10,
          Math.min(SVG_W - labelWidth / 2 - 10, px),
        );
        return {
          node,
          index,
          px,
          py,
          label,
          labelWidth,
          labelY,
          clampedLabelX,
        };
      }),
    [nodes],
  );

  // Prevent ambient landmark captions from colliding with interactive node pins or pills
  const isClearOfNodes = (cx: number, cy: number, halfW: number, halfH = 8): boolean =>
    !plotted.some(({ px, py, clampedLabelX, labelY, labelWidth }) => {
      const hitsPin = Math.abs(cx - px) < halfW + 18 && Math.abs(cy - py) < halfH + 18;
      const hitsPill =
        Math.abs(cx - clampedLabelX) < halfW + labelWidth / 2 + 6 &&
        Math.abs(cy - labelY) < halfH + 14;
      return hitsPin || hitsPill;
    });

  if (plotted.length === 0) {
    return null;
  }

  const activeEntry = plotted.find((p) => p.node.id === activeId) ?? plotted[0];
  const activeNode = activeEntry.node;

  const hasLingangNode = nodes.some((n) => n.campus.includes('临港'));
  const hasOnlineNode = nodes.some((n) => n.campus.includes('线上') || n.role === 'online');

  const resolvedCampusCaption = useMemo(() => {
    const trimmed = campusLabel?.trim();
    if (trimmed) {
      return trimmed.startsWith('上海电力大学') ? trimmed : `上海电力大学 · ${trimmed}`;
    }
    const physicalCampuses = Array.from(
      new Set(
        nodes
          .filter((n) => n.role !== 'online' && !n.campus.includes('线上') && n.campus.trim())
          .map((n) => n.campus.trim()),
      ),
    );
    if (physicalCampuses.length > 1) {
      return `上海电力大学 · ${physicalCampuses.slice(0, 2).join(' / ')}`;
    }
    if (physicalCampuses.length === 1) {
      return `上海电力大学 · ${physicalCampuses[0]}`;
    }
    if (hasOnlineNode) {
      return '上海电力大学 · 线上平台';
    }
    return '上海电力大学 · 杨浦校区';
  }, [campusLabel, nodes, hasOnlineNode]);

  const captionDisplayText =
    resolvedCampusCaption.length > 22
      ? `${resolvedCampusCaption.slice(0, 21)}…`
      : resolvedCampusCaption;
  const captionBoxWidth = Math.min(272, Math.max(132, captionDisplayText.length * 10.6 + 24));

  const supplementalNodes = nodes.filter(
    (n) =>
      n.id !== activeNode.id &&
      (n.campus.includes('临港') || (n.campus.includes('线上') && !activeNode.campus.includes('线上'))),
  );

  const floorNum = parseFloorNumber(activeNode.floor);
  const phone = extractPhone(activeNode.contact);

  const handleCopyPhone = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedPhone(true);
      window.setTimeout(() => setCopiedPhone(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const activeBuildingText = `${activeNode.building} ${activeNode.name}`;
  const isLibraryActive = activeBuildingText.includes('图书馆');
  const isAdminActive = activeBuildingText.includes('行政');
  const isZhiyuanActive = activeBuildingText.includes('致远');

  const floorScale = useMemo(() => {
    if (!floorNum) return [];
    const maxF = Math.max(floorNum + 1, 9);
    const minF = Math.max(1, maxF - 4);
    const list: number[] = [];
    for (let f = maxF; f >= minF; f--) {
      list.push(f);
    }
    if (!list.includes(floorNum)) {
      list[list.length - 1] = floorNum;
    }
    return list;
  }, [floorNum]);

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {/* Calm Apple Maps-Style Campus Vector Map */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--map-bg-start)]">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          role="img"
          aria-label={`${resolvedCampusCaption}办事路线图`}
          className="block h-auto w-full select-none"
        >
          <defs>
            <marker
              id={`routeArrow-${uid}`}
              viewBox="0 0 10 10"
              refX="7.5"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 1.5 1.8 L 8.2 5 L 1.5 8.2 z" fill="var(--accent)" />
            </marker>
          </defs>

          {/* Clean soft ground canvas (no blueprint grid) */}
          <rect x="0" y="0" width={SVG_W} height={SVG_H} fill="var(--map-bg-start)" />

          {/* Soft green park zones */}
          <rect
            x="296"
            y="100"
            width="104"
            height="58"
            rx="18"
            fill="var(--map-park)"
          />
          {isClearOfNodes(348, 130, 24, 8) && (
            <text
              x="348"
              y="133"
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="500"
              fill="var(--map-label-muted)"
            >
              中心绿地
            </text>
          )}
          <rect
            x="80"
            y="170"
            width="54"
            height="64"
            rx="16"
            fill="var(--map-park)"
          />

          {/* Main Campus Roads (clean Apple Maps road strips) */}
          <path
            d="M 278 266 L 278 68 M 134 166 L 540 166"
            fill="none"
            stroke="var(--map-road-stroke)"
            strokeWidth="14"
            strokeLinecap="round"
          />
          <path
            d="M 278 266 L 278 68 M 134 166 L 540 166"
            fill="none"
            stroke="var(--map-road)"
            strokeWidth="12"
            strokeLinecap="round"
          />

          {/* Changyang Road (bottom edge) */}
          <rect
            x="0"
            y="264"
            width={SVG_W}
            height="24"
            fill="var(--map-road)"
            stroke="var(--map-road-stroke)"
            strokeWidth="1"
          />
          <g transform="translate(278, 276)">
            <rect
              x="-42"
              y="-10"
              width="84"
              height="20"
              rx="10"
              fill="var(--bg-surface)"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <text
              x="0"
              y="3.5"
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="600"
              fill="var(--map-label)"
            >
              长阳路校门
            </text>
          </g>
          <text x="20" y="280" fontSize="9.5" fill="var(--map-label-muted)">
            长阳路
          </text>

          {/* Subtle Online / Lingang inset regions */}
          {hasOnlineNode && (
            <g>
              <rect
                x="28"
                y="44"
                width="148"
                height="82"
                rx="14"
                fill="var(--bg-surface)"
                fillOpacity="0.65"
                stroke="var(--border-subtle)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text x="40" y="59" fontSize="9" fontWeight="600" fill="var(--map-label-muted)">
                线上平台
              </text>
            </g>
          )}

          {hasLingangNode && (
            <g>
              <rect
                x="220"
                y="44"
                width="150"
                height="84"
                rx="14"
                fill="var(--bg-surface)"
                fillOpacity="0.65"
                stroke="var(--border-subtle)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text x="232" y="59" fontSize="9" fontWeight="600" fill="var(--map-label-muted)">
                临港校区窗口
              </text>
            </g>
          )}

          {/* Crisp Architectural Building Footprints */}
          {/* 1. Yangpu Library */}
          <g>
            <rect
              x="162"
              y="180"
              width="98"
              height="52"
              rx="10"
              fill={isLibraryActive ? 'var(--map-building-active)' : 'var(--map-building)'}
              stroke={isLibraryActive ? 'var(--accent)' : 'var(--map-building-stroke)'}
              strokeWidth={isLibraryActive ? '1.6' : '1'}
            />
            {isClearOfNodes(211, 245, 28, 7) && (
              <text
                x="211"
                y="247"
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="var(--map-label-muted)"
              >
                杨浦图书馆
              </text>
            )}
          </g>

          {/* 2. Admin Building (802) */}
          <g>
            <rect
              x="294"
              y="182"
              width="92"
              height="50"
              rx="10"
              fill={isAdminActive ? 'var(--map-building-active)' : 'var(--map-building)'}
              stroke={isAdminActive ? 'var(--accent)' : 'var(--map-building-stroke)'}
              strokeWidth={isAdminActive ? '1.6' : '1'}
            />
            {isClearOfNodes(340, 245, 42, 7) && (
              <text
                x="340"
                y="247"
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="var(--map-label-muted)"
              >
                行政楼 · 事务中心
              </text>
            )}
          </g>

          {/* 3. Zhiyuan Building (908) */}
          <g>
            <rect
              x="420"
              y="108"
              width="106"
              height="68"
              rx="12"
              fill={isZhiyuanActive ? 'var(--map-building-active)' : 'var(--map-building)'}
              stroke={isZhiyuanActive ? 'var(--accent)' : 'var(--map-building-stroke)'}
              strokeWidth={isZhiyuanActive ? '1.6' : '1'}
            />
            {isClearOfNodes(473, 189, 20, 7) && (
              <text
                x="473"
                y="191"
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="var(--map-label-muted)"
              >
                致远楼
              </text>
            )}
          </g>

          {/* Quiet top-left campus caption & minimalist north indicator */}
          <g>
            <rect
              x="14"
              y="12"
              width={captionBoxWidth}
              height="22"
              rx="11"
              fill="var(--bg-surface)"
              fillOpacity="0.88"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <text x="25" y="26.5" fontSize="10.5" fontWeight="600" fill="var(--map-label)">
              {captionDisplayText}
            </text>
          </g>

          <g transform="translate(568, 24)">
            <circle
              cx="0"
              cy="0"
              r="11"
              fill="var(--bg-surface)"
              fillOpacity="0.88"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <text
              x="0"
              y="3.5"
              textAnchor="middle"
              fontSize="8.5"
              fontWeight="700"
              fill="var(--map-label-muted)"
            >
              N
            </text>
          </g>

          {/* Clean High-Contrast Apple Maps Route Path */}
          {plotted.slice(0, -1).map((from, i) => {
            const to = plotted[i + 1];
            const pathD = buildCurvedPath(from, to);
            const isOnlineLink =
              from.node.role === 'online' ||
              to.node.role === 'online' ||
              from.node.campus !== to.node.campus;
            return (
              <g key={`${from.node.id}-${to.node.id}`}>
                {/* Crisp casing for contrast on both light & dark maps */}
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--bg-surface)"
                  strokeOpacity="0.85"
                  strokeWidth={isOnlineLink ? '4.5' : '6'}
                  strokeLinecap="round"
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth={isOnlineLink ? '2.2' : '3'}
                  strokeDasharray={isOnlineLink ? '5 5' : undefined}
                  strokeLinecap="round"
                  markerEnd={`url(#routeArrow-${uid})`}
                />
              </g>
            );
          })}

          {/* Numbered Stop Pins */}
          {plotted.map(({ node, index, px, py, label, labelWidth, labelY, clampedLabelX }) => {
            const isSelected = node.id === activeNode.id;
            const isOnline = node.role === 'online' || node.campus === '线上平台';

            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={`查看点位 ${index + 1}：${node.name}`}
                aria-pressed={isSelected}
                onClick={() => setActiveId(node.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveId(node.id);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                {/* Calm Apple Maps selection halo (zero pulsing radar) */}
                {isSelected && (
                  <circle
                    cx={px}
                    cy={py}
                    r="19"
                    fill="var(--accent)"
                    fillOpacity="0.16"
                  />
                )}

                {/* Pin body */}
                <circle
                  cx={px}
                  cy={py}
                  r={isSelected ? 13 : 11}
                  fill={
                    isSelected
                      ? 'var(--accent)'
                      : isOnline
                        ? 'var(--bg-surface)'
                        : 'var(--bg-elevated)'
                  }
                  stroke={isSelected ? 'var(--bg-surface)' : 'var(--accent)'}
                  strokeWidth={isSelected ? '2.5' : '2'}
                />

                <text
                  x={px}
                  y={py + 3.5}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="700"
                  fill={isSelected ? 'var(--accent-text)' : 'var(--accent)'}
                >
                  {index + 1}
                </text>

                {/* Crisp Pill Caption */}
                <g>
                  <rect
                    x={clampedLabelX - labelWidth / 2}
                    y={labelY - 10}
                    width={labelWidth}
                    height="20"
                    rx="10"
                    fill={isSelected ? 'var(--accent)' : 'var(--bg-surface)'}
                    stroke={isSelected ? 'var(--accent)' : 'var(--border-strong)'}
                    strokeWidth="1"
                  />
                  <text
                    x={clampedLabelX}
                    y={labelY + 3.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="600"
                    fill={isSelected ? 'var(--accent-text)' : 'var(--map-label)'}
                  >
                    {label.length > 11 ? `${label.slice(0, 10)}…` : label}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Touch-Friendly Stop Selector */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5 sm:flex-wrap">
        {plotted.map(({ node, index }) => {
          const isSelected = node.id === activeNode.id;
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => setActiveId(node.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl border text-xs font-medium transition ${
                compact ? 'min-h-[34px] px-2.5 py-1' : 'min-h-[40px] px-3 py-1.5'
              } ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span
                className={`tnum flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                  isSelected
                    ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {index + 1}
              </span>
              <span>{shortNodeName(node)}</span>
            </button>
          );
        })}
      </div>

      {/* Clean Selected Stop Card */}
      <div
        className={`flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:flex-row sm:items-center ${
          compact ? 'gap-2.5 p-2.5' : 'gap-3 p-3.5'
        }`}
      >
        {/* Floor Elevation Indicator or Online/Building Emblem */}
        <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-center sm:justify-center sm:border-r sm:border-[var(--border-subtle)] sm:pr-4">
          {floorNum ? (
            <div className="flex items-center gap-2.5">
              <div
                aria-hidden="true"
                className="flex flex-col gap-1 rounded-lg bg-[var(--bg-subtle)] p-1.5"
              >
                {floorScale.map((f) => {
                  const activeFloor = f === floorNum;
                  return (
                    <span
                      key={f}
                      className={`h-1.5 rounded-full transition-all ${
                        activeFloor ? 'w-5 bg-[var(--accent)]' : 'w-3 bg-[var(--border-strong)]'
                      }`}
                    />
                  );
                })}
              </div>
              <div className="text-left sm:text-center">
                <div className="tnum text-xl font-semibold leading-none tracking-tight text-[var(--accent)]">
                  {activeNode.floor}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-muted)]">楼层</div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 sm:flex-col sm:gap-1.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--accent)]">
                {activeNode.role === 'online' || activeNode.campus === '线上平台' ? (
                  <Globe className="h-5 w-5" />
                ) : (
                  <Building2 className="h-5 w-5" />
                )}
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">{activeNode.campus}</span>
            </div>
          )}
        </div>

        {/* Location Details */}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
              <Navigation className="h-3 w-3 text-[var(--accent)]" />
              {activeNode.campus}
            </span>
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {activeNode.building}
            </span>
            {activeNode.room && (
              <span className="tnum rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)]">
                {activeNode.room}
              </span>
            )}
          </div>

          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {activeNode.actionSummary}
          </p>

          {(activeNode.hours || activeNode.contact) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 text-xs text-[var(--text-muted)]">
              {activeNode.hours && (
                <span className="tnum inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>{activeNode.hours}</span>
                </span>
              )}
              {activeNode.contact && (
                <span className="tnum inline-flex flex-wrap items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  {phone ? (
                    <a
                      href={`tel:${phone.replace(/[^\d+]/g, '')}`}
                      className="font-medium text-[var(--accent)] underline decoration-[var(--accent)]/30 underline-offset-2"
                    >
                      {activeNode.contact}
                    </a>
                  ) : (
                    <span>{activeNode.contact}</span>
                  )}
                  {phone && (
                    <button
                      type="button"
                      onClick={() => handleCopyPhone(phone)}
                      className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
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
                  )}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Supplemental Campus / Online Quick Switch */}
      {supplementalNodes.length > 0 && (
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          {supplementalNodes.map((sn) => (
            <button
              key={sn.id}
              type="button"
              onClick={() => setActiveId(sn.id)}
              className="inline-flex min-h-[32px] min-w-0 items-start gap-1 py-0.5 text-left transition hover:text-[var(--accent)]"
            >
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span className="shrink-0 whitespace-nowrap font-medium text-[var(--text-primary)]">
                {sn.campus}：
              </span>
              <span className="min-w-0 break-words">
                {sn.building}
                {sn.room ? ` ${sn.room}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
