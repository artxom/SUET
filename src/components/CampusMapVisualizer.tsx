import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Clock,
  Compass,
  Copy,
  Globe,
  Info,
  MapPin,
  Navigation,
  Phone,
} from 'lucide-react';
import type { CampusMapNode } from '@shared/types';

interface CampusMapVisualizerProps {
  nodes: CampusMapNode[];
  campusLabel?: string;
}

const SVG_W = 600;
const SVG_H = 320;

function toSvgPoint(x: number, y: number): { px: number; py: number } {
  const clampedX = Math.max(4, Math.min(96, x));
  const clampedY = Math.max(8, Math.min(92, y));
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
  // Subtle organic curve offset perpendicular to segment
  const curveOffset = Math.min(28, dist * 0.14);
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
        const labelWidth = Math.min(132, Math.max(66, label.length * 10 + 18));
        const labelY = py > 215 ? py - 30 : py + 24;
        const clampedLabelX = Math.max(
          labelWidth / 2 + 8,
          Math.min(SVG_W - labelWidth / 2 - 8, px),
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

  // Prevent ambient landmark captions from ever colliding with interactive node pins or pills
  const isClearOfNodes = (cx: number, cy: number, halfW: number, halfH = 8): boolean =>
    !plotted.some(({ px, py, clampedLabelX, labelY, labelWidth }) => {
      const hitsPin = Math.abs(cx - px) < halfW + 17 && Math.abs(cy - py) < halfH + 17;
      const hitsPill =
        Math.abs(cx - clampedLabelX) < halfW + labelWidth / 2 + 6 &&
        Math.abs(cy - labelY) < halfH + 13;
      return hitsPin || hitsPill;
    });

  if (plotted.length === 0) {
    return null;
  }

  const activeEntry = plotted.find((p) => p.node.id === activeId) ?? plotted[0];
  const activeNode = activeEntry.node;

  const hasLingangNode = nodes.some((n) => n.campus.includes('临港'));
  const hasOnlineNode = nodes.some((n) => n.campus.includes('线上') || n.role === 'online');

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

  // Determine which campus silhouette is highlighted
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
    <div className="space-y-3">
      {/* Interactive SVG Campus Blueprint */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--map-bg-start)]">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          role="img"
          aria-label={`上海电力大学${campusLabel ? ` · ${campusLabel}` : ''}办事动线导览图`}
          className="block h-auto w-full select-none"
        >
          <defs>
            <linearGradient id={`mapBg-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--map-bg-start)" />
              <stop offset="100%" stopColor="var(--map-bg-end)" />
            </linearGradient>

            <pattern
              id={`mapGrid-${uid}`}
              width="24"
              height="24"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="var(--map-grid)"
                strokeWidth="1"
              />
            </pattern>

            <linearGradient id={`routeGrad-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--ai-accent-start)" />
              <stop offset="100%" stopColor="var(--ai-accent-end)" />
            </linearGradient>

            <marker
              id={`routeArrow-${uid}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--ai-accent-start)" />
            </marker>
          </defs>

          {/* Base + Blueprint Grid */}
          <rect x="0" y="0" width={SVG_W} height={SVG_H} fill={`url(#mapBg-${uid})`} />
          <rect x="0" y="0" width={SVG_W} height={SVG_H} fill={`url(#mapGrid-${uid})`} />

          {/* Ambient top-left campus title & top-right compass */}
          <g opacity="0.9">
            <rect
              x="14"
              y="12"
              width="148"
              height="22"
              rx="11"
              fill="var(--bg-surface)"
              fillOpacity="0.72"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <text
              x="26"
              y="26.5"
              fontSize="10.5"
              fontWeight="600"
              fill="var(--map-label)"
            >
              上海电力大学 · 杨浦校区
            </text>
          </g>

          <g transform="translate(566, 26)" opacity="0.8">
            <circle
              cx="0"
              cy="0"
              r="12"
              fill="var(--bg-surface)"
              fillOpacity="0.7"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
            <path d="M 0 -7 L 3 2 L 0 0 L -3 2 Z" fill="var(--ai-accent-start)" />
            <text
              x="0"
              y="9.5"
              textAnchor="middle"
              fontSize="7"
              fontWeight="700"
              fill="var(--map-label-muted)"
            >
              N
            </text>
          </g>

          {/* Campus Park / Green Zones */}
          <rect
            x="296"
            y="104"
            width="102"
            height="58"
            rx="16"
            fill="var(--map-park)"
            stroke="var(--map-park-stroke)"
            strokeWidth="1"
          />
          {isClearOfNodes(347, 134, 24, 8) && (
            <text
              x="347"
              y="136"
              textAnchor="middle"
              fontSize="9.5"
              fill="var(--map-label-muted)"
            >
              中心绿地
            </text>
          )}

          <rect
            x="84"
            y="174"
            width="52"
            height="64"
            rx="14"
            fill="var(--map-park)"
            stroke="var(--map-park-stroke)"
            strokeWidth="1"
          />

          {/* Campus Main Road Network */}
          {/* Horizontal Changyang Road (bottom edge) */}
          <rect
            x="0"
            y="274"
            width={SVG_W}
            height="24"
            fill="var(--map-road)"
            stroke="var(--map-road-stroke)"
            strokeWidth="1"
          />
          <line
            x1="0"
            y1="286"
            x2={SVG_W}
            y2="286"
            stroke="var(--map-road-stroke)"
            strokeWidth="1"
            strokeDasharray="8 6"
          />

          {/* Central North-South Campus Avenue */}
          <path
            d="M 278 274 L 278 72 M 136 168 L 538 168"
            fill="none"
            stroke="var(--map-road)"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <path
            d="M 278 274 L 278 72 M 136 168 L 538 168"
            fill="none"
            stroke="var(--map-road-stroke)"
            strokeWidth="1"
            strokeDasharray="5 5"
          />

          {/* Changyang Road Gate Marker */}
          <g transform="translate(278, 286)">
            <rect
              x="-44"
              y="-10"
              width="88"
              height="20"
              rx="10"
              fill="var(--bg-surface)"
              stroke="var(--border-strong)"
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
          <text x="20" y="290" fontSize="9.5" fill="var(--map-label-muted)">
            长阳路
          </text>
          <text x="536" y="290" fontSize="9.5" fill="var(--map-label-muted)">
            长阳路 →
          </text>

          {/* Optional Online / Lingang Zone Halos */}
          {hasOnlineNode && (
            <g>
              <rect
                x="32"
                y="46"
                width="146"
                height="86"
                rx="14"
                fill="var(--accent-soft)"
                fillOpacity="0.45"
                stroke="var(--ai-border)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text x="44" y="61" fontSize="9" fontWeight="600" fill="var(--ai-accent-start)">
                线上数字通道
              </text>
            </g>
          )}

          {hasLingangNode && (
            <g>
              <rect
                x="222"
                y="46"
                width="148"
                height="88"
                rx="14"
                fill="var(--status-info-bg)"
                fillOpacity="0.6"
                stroke="var(--status-info-border)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text x="234" y="61" fontSize="9" fontWeight="600" fill="var(--status-info-text)">
                临港校区受理窗口
              </text>
            </g>
          )}

          {/* Core Architectural Building Footprints */}
          {/* 1. Yangpu Library */}
          <g>
            <rect
              x="162"
              y="184"
              width="98"
              height="52"
              rx="10"
              fill={isLibraryActive ? 'var(--map-building-active)' : 'var(--map-building)'}
              stroke={isLibraryActive ? 'var(--ai-accent-start)' : 'var(--map-building-stroke)'}
              strokeWidth={isLibraryActive ? '1.8' : '1'}
            />
            {isClearOfNodes(211, 249, 28, 7) && (
              <text
                x="211"
                y="251"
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
              y="186"
              width="92"
              height="50"
              rx="10"
              fill={isAdminActive ? 'var(--map-building-active)' : 'var(--map-building)'}
              stroke={isAdminActive ? 'var(--ai-accent-start)' : 'var(--map-building-stroke)'}
              strokeWidth={isAdminActive ? '1.8' : '1'}
            />
            {isClearOfNodes(340, 249, 44, 7) && (
              <text
                x="340"
                y="251"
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
              y="112"
              width="106"
              height="68"
              rx="12"
              fill={isZhiyuanActive ? 'var(--map-building-active)' : 'var(--map-building)'}
              stroke={isZhiyuanActive ? 'var(--ai-accent-start)' : 'var(--map-building-stroke)'}
              strokeWidth={isZhiyuanActive ? '1.8' : '1'}
            />
            {isClearOfNodes(473, 193, 20, 7) && (
              <text
                x="473"
                y="195"
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="var(--map-label-muted)"
              >
                致远楼
              </text>
            )}
          </g>

          {/* Animated Glowing Route Connectors */}
          {plotted.slice(0, -1).map((from, i) => {
            const to = plotted[i + 1];
            const pathD = buildCurvedPath(from, to);
            const isOnlineLink =
              from.node.role === 'online' ||
              to.node.role === 'online' ||
              from.node.campus !== to.node.campus;
            return (
              <g key={`${from.node.id}-${to.node.id}`}>
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--ai-accent-start)"
                  strokeOpacity={isOnlineLink ? '0.14' : '0.24'}
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke={`url(#routeGrad-${uid})`}
                  strokeWidth={isOnlineLink ? '2' : '2.6'}
                  strokeDasharray={isOnlineLink ? '4 6' : '8 6'}
                  strokeLinecap="round"
                  markerEnd={`url(#routeArrow-${uid})`}
                  className="map-route-flow"
                />
              </g>
            );
          })}

          {/* Interactive Map Nodes */}
          {plotted.map(({ node, index, px, py, label, labelWidth, labelY, clampedLabelX }) => {
            const isSelected = node.id === activeNode.id;
            const isOnline = node.role === 'online' || node.campus === '线上平台';

            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={`查看定位节点 ${index + 1}：${node.name}`}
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
                {/* Radar pulse ring for active node */}
                {isSelected && (
                  <>
                    <circle
                      cx={px}
                      cy={py}
                      r="17"
                      fill="none"
                      stroke="var(--ai-accent-start)"
                      strokeWidth="2"
                      className="map-radar-ring"
                    />
                    <circle
                      cx={px}
                      cy={py}
                      r="20"
                      fill="var(--ai-accent-start)"
                      fillOpacity="0.16"
                    />
                  </>
                )}

                {/* Node Pin */}
                <circle
                  cx={px}
                  cy={py}
                  r={isSelected ? 13 : 10.5}
                  fill={
                    isSelected
                      ? 'var(--ai-accent-start)'
                      : isOnline
                        ? 'var(--bg-surface)'
                        : 'var(--accent)'
                  }
                  stroke={
                    isSelected
                      ? 'var(--accent-text)'
                      : isOnline
                        ? 'var(--ai-accent-start)'
                        : 'var(--bg-surface)'
                  }
                  strokeWidth={isSelected ? '2.5' : '2'}
                />

                <text
                  x={px}
                  y={py + 3.5}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="700"
                  fill={isSelected || !isOnline ? '#ffffff' : 'var(--ai-accent-start)'}
                >
                  {index + 1}
                </text>

                {/* Floating Pill Label */}
                <g>
                  <rect
                    x={clampedLabelX - labelWidth / 2}
                    y={labelY - 10}
                    width={labelWidth}
                    height="20"
                    rx="10"
                    fill={isSelected ? 'var(--accent)' : 'var(--bg-surface)'}
                    fillOpacity={isSelected ? '0.96' : '0.92'}
                    stroke={isSelected ? 'var(--ai-accent-start)' : 'var(--border-strong)'}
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

      {/* Interactive Step Node Switcher Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {plotted.map(({ node, index }) => {
          const isSelected = node.id === activeNode.id;
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => setActiveId(node.id)}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                isSelected
                  ? 'border-[var(--ai-accent-start)] bg-[var(--accent-soft)] text-[var(--accent)] shadow-[var(--shadow-card)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span
                className={`tnum flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                  isSelected
                    ? 'bg-[var(--ai-accent-start)] text-white'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {index + 1}
              </span>
              <span className="truncate">{shortNodeName(node)}</span>
            </button>
          );
        })}
      </div>

      {/* Visual Floor Pointer & Location Action Card */}
      <div className="ai-card-surface flex flex-col gap-3 rounded-2xl border bg-[var(--bg-surface)] p-3.5 sm:flex-row sm:items-center">
        {/* Visual Floor Elevation Pointer OR Online Portal Emblem */}
        <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-center sm:justify-center sm:border-r sm:border-[var(--border-subtle)] sm:pr-4">
          {floorNum ? (
            <div className="flex items-center gap-2.5">
              {/* Mini elevator floor bar visual */}
              <div
                aria-hidden="true"
                className="flex flex-col gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1.5"
              >
                {floorScale.map((f) => {
                  const activeFloor = f === floorNum;
                  return (
                    <div key={f} className="flex items-center gap-1">
                      <span
                        className={`h-1.5 rounded-full transition-all ${
                          activeFloor
                            ? 'w-5 bg-[var(--ai-accent-start)] shadow-[0_0_8px_var(--ai-glow-strong)]'
                            : 'w-3 bg-[var(--border-strong)]/60'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="text-left sm:text-center">
                <div className="tnum text-xl font-bold leading-none tracking-tight text-[var(--ai-accent-start)]">
                  {activeNode.floor}
                </div>
                <div className="mt-1 text-[10.5px] font-medium text-[var(--text-muted)]">
                  楼层定位
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 sm:flex-col sm:gap-1.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--ai-accent-start)]">
                {activeNode.role === 'online' || activeNode.campus === '线上平台' ? (
                  <Globe className="h-5 w-5" />
                ) : (
                  <Building2 className="h-5 w-5" />
                )}
              </div>
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">
                {activeNode.campus}
              </span>
            </div>
          )}
        </div>

        {/* Focused Location Detail */}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
              <Navigation className="h-3 w-3" />
              {activeNode.campus}
            </span>
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {activeNode.building}
            </span>
            {activeNode.room && (
              <span className="tnum rounded-md border border-[var(--ai-border)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-semibold text-[var(--text-primary)]">
                {activeNode.room}
              </span>
            )}
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {activeNode.actionSummary}
          </p>

          {(activeNode.hours || activeNode.contact) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {activeNode.hours && (
                <span className="tnum inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--ai-accent-start)]" />
                  <span>{activeNode.hours}</span>
                </span>
              )}
              {activeNode.contact && (
                <span className="tnum inline-flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span>{activeNode.contact}</span>
                  {phone && (
                    <button
                      type="button"
                      onClick={() => handleCopyPhone(phone)}
                      className="ml-0.5 inline-flex items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {copiedPhone ? (
                        <>
                          <Check className="h-2.5 w-2.5 text-[var(--status-success-text)]" />
                          <span>已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-2.5 w-2.5" />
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

      {/* Lingang / Online Supplemental Tip */}
      {supplementalNodes.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-3 py-2 text-[11.5px] text-[var(--status-info-text)]">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div className="min-w-0 flex-1 space-y-0.5">
            {supplementalNodes.map((sn) => (
              <div key={sn.id} className="flex flex-wrap items-center gap-x-1.5">
                <span className="font-semibold">{sn.campus}：</span>
                <span>
                  {sn.building}
                  {sn.room ? ` ${sn.room}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveId(sn.id)}
                  className="inline-flex items-center gap-0.5 font-semibold underline decoration-current/40 underline-offset-2 hover:opacity-80"
                >
                  <Compass className="h-3 w-3" />
                  切换查看
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quiet legend hint */}
      <div className="flex items-center justify-between px-0.5 text-[10.5px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-3 w-3" />
          点击地图节点或步骤标签切换楼层定位
        </span>
        <span className="tnum">{plotted.length} 个办理点位</span>
      </div>
    </div>
  );
};
