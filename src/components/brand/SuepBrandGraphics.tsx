import React, { useId } from 'react';
import suepCrestBlueSmUrl from '../../assets/brand/suep-crest-blue-sm.png';
import suepCrestBlueUrl from '../../assets/brand/suep-crest-blue.png';
import suepCrestRedSmUrl from '../../assets/brand/suep-crest-red-sm.png';
import suepCrestRedUrl from '../../assets/brand/suep-crest-red.png';
import suepCrestWhiteSmUrl from '../../assets/brand/suep-crest-white-sm.png';
import suepCrestWhiteUrl from '../../assets/brand/suep-crest-white.png';

/**
 * 判断当前配置的院校名称是否为上海电力大学（SUEP）。
 * 未传入（undefined / null）时默认视为 SUEP；显式传入空字符串或其他院校名称时返回 false，以切换至通用学术校徽。
 */
export function isSuepUniversity(universityName?: string | null): boolean {
  if (universityName === undefined || universityName === null) {
    return true;
  }
  const normalized = universityName.trim();
  if (!normalized) {
    return false;
  }
  return normalized.includes('上海电力大学') || normalized.toUpperCase().includes('SUEP');
}

function useSafeSvgId(prefix: string): string {
  const raw = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return `${prefix}-${raw}`;
}

function rangeSteps(start: number, end: number, step: number): number[] {
  const values: number[] = [];
  for (let v = start; v <= end + 1e-6; v += step) {
    values.push(Math.round(v * 100) / 100);
  }
  return values;
}

const YANGPU_HALL_MULLIONS = rangeSteps(62, 146, 14);
const ZHIYUAN_CENTER_MULLIONS = rangeSteps(224, 308, 10.5);
const ZHIYUAN_LEFT_MULLIONS = rangeSteps(186, 206, 10);
const ZHIYUAN_RIGHT_MULLIONS = rangeSteps(326, 346, 10);
const ZHIYUAN_FLOOR_BANDS = rangeSteps(148, 196, 16);
const YANGPU_WING_LINES = rangeSteps(158, 202, 11);

const LINGANG_ACAD_LINES = rangeSteps(160, 204, 11);
const LINGANG_TOWER_LOUVERS = rangeSteps(78, 206, 8);
const LINGANG_SCITECH_MULLIONS = rangeSteps(1008, 1086, 13);

const MOBILE_PINGLIANG_MULLIONS = rangeSteps(14, 38, 10);
const MOBILE_ZHIYUAN_MULLIONS = rangeSteps(76, 132, 9.3);
const MOBILE_ZHIYUAN_FLOORS = rangeSteps(124, 164, 14);
const MOBILE_LINGANG_LOUVERS = rangeSteps(66, 174, 7.5);
const MOBILE_ACAD_LINES = rangeSteps(128, 170, 11);

export interface SuepCrestProps {
  size?: number;
  variant?: 'standard' | 'reversed';
  universityName?: string;
  className?: string;
}

/**
 * 完整院校徽章：
 * - 上海电力大学默认配置：采用官方原版校徽精细抠图与红/蓝双品牌主题适配透明 PNG（纯白反色 / 上电红默认 / 上电蓝备选）。
 * - 其他院校自定义配置：端庄双环学术盾牌与书卷纯矢量几何徽标，无硬编码校名文本。
 */
export const SuepCrest: React.FC<SuepCrestProps> = ({
  size = 76,
  variant = 'reversed',
  universityName,
  className,
}) => {
  const isRev = variant === 'reversed';

  if (!isSuepUniversity(universityName)) {
    const primary = isRev ? '#FFFFFF' : 'var(--crest-primary, #B01C1E)';
    const brass = isRev ? 'var(--canopy-brass, #EED08B)' : 'var(--crest-brass, #B4843E)';
    const subtleRing = isRev
      ? 'rgba(255,255,255,0.28)'
      : 'var(--crest-subtle, rgba(176,28,30,0.16))';
    const coreFill = isRev
      ? 'rgba(255,255,255,0.06)'
      : 'var(--crest-core-bg, rgba(176,28,30,0.035))';
    const cls = className ? `suep-crest-svg ${className}` : 'suep-crest-svg';
    const label = universityName?.trim() ? `${universityName.trim()}校徽` : '院校学术徽标';

    return (
      <svg
        viewBox="0 0 120 120"
        width={size}
        height={size}
        role="img"
        aria-label={label}
        className={cls}
      >
        <circle cx={60} cy={60} r={39} fill={coreFill} />
        <circle cx={60} cy={60} r={57} fill="none" stroke={primary} strokeWidth={1.75} />
        <circle
          cx={60}
          cy={60}
          r={53.6}
          fill="none"
          stroke={brass}
          strokeWidth={0.8}
          opacity={0.92}
        />
        <circle cx={60} cy={60} r={39} fill="none" stroke={primary} strokeWidth={1.25} />
        <circle cx={60} cy={60} r={36.4} fill="none" stroke={subtleRing} strokeWidth={0.6} />

        {/* Subtle cardinal brass compass ticks in outer annulus */}
        <g stroke={brass} strokeWidth={1.35} strokeLinecap="round" opacity={0.9}>
          <line x1={60} y1={10.5} x2={60} y2={15.5} />
          <line x1={60} y1={104.5} x2={60} y2={109.5} />
          <line x1={10.5} y1={60} x2={15.5} y2={60} />
          <line x1={104.5} y1={60} x2={109.5} y2={60} />
        </g>
        <g fill={brass} opacity={0.85}>
          <circle cx={27.5} cy={27.5} r={1.25} />
          <circle cx={92.5} cy={27.5} r={1.25} />
          <circle cx={27.5} cy={92.5} r={1.25} />
          <circle cx={92.5} cy={92.5} r={1.25} />
        </g>

        {/* Classical academic shield & open book centerpiece */}
        <g fill="none" stroke={primary} strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M 41 39.5 H 79 V 60.5 C 79 73.5 70.5 81.8 60 86.5 C 49.5 81.8 41 73.5 41 60.5 Z"
            strokeWidth={1.8}
          />
          <path d="M 60 46.5 V 74.5" strokeWidth={1.45} />
          <path
            d="M 47.5 51.5 Q 53.8 49 60 52.8 Q 66.2 49 72.5 51.5 V 69.5 Q 66.2 66.2 60 70 Q 53.8 66.2 47.5 69.5 Z"
            strokeWidth={1.55}
          />
          <path
            d="M 51.5 57 H 56.5 M 51.5 62 H 56.5 M 63.5 57 H 68.5 M 63.5 62 H 68.5"
            strokeWidth={1.15}
            opacity={0.82}
          />
        </g>
        <circle cx={60} cy={33.5} r={2} fill={brass} />
      </svg>
    );
  }

  if (isRev) {
    const imgCls = className
      ? `suep-crest-img shrink-0 select-none object-contain ${className}`
      : 'suep-crest-img shrink-0 select-none object-contain';

    return (
      <img
        src={suepCrestWhiteUrl}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        alt="上海电力大学校徽"
        draggable={false}
        decoding="async"
        data-suep-crest="official-png"
        className={imgCls}
      />
    );
  }

  const wrapCls = className
    ? `suep-crest-dual inline-flex shrink-0 items-center justify-center ${className}`
    : 'suep-crest-dual inline-flex shrink-0 items-center justify-center';

  return (
    <span
      style={{ width: size, height: size }}
      data-suep-crest="official-png"
      className={wrapCls}
    >
      <img
        src={suepCrestRedUrl}
        width={size}
        height={size}
        alt="上海电力大学校徽"
        draggable={false}
        decoding="async"
        className="suep-crest-img suep-crest-red-only h-full w-full shrink-0 select-none object-contain"
      />
      <img
        src={suepCrestBlueUrl}
        width={size}
        height={size}
        alt=""
        aria-hidden="true"
        draggable={false}
        decoding="async"
        className="suep-crest-img suep-crest-blue-only h-full w-full shrink-0 select-none object-contain"
      />
    </span>
  );
};

export interface SuepMonogramProps {
  size?: number;
  variant?: 'standard' | 'reversed';
  universityName?: string;
  className?: string;
}

/**
 * 紧凑徽标（适用于顶栏、侧栏与电子辅导员头像）：
 * - 上海电力大学默认配置：采用针对小尺寸光学加粗优化的官方校徽透明 PNG（128×128）。
 * - 其他院校自定义配置：端庄双环盾牌书卷矢量微标，无硬编码文本。
 */
export const SuepMonogram: React.FC<SuepMonogramProps> = ({
  size = 30,
  variant = 'reversed',
  universityName,
  className,
}) => {
  const isRev = variant === 'reversed';

  if (!isSuepUniversity(universityName)) {
    const primary = isRev ? '#FFFFFF' : 'var(--crest-primary, #B01C1E)';
    const brass = isRev ? 'var(--canopy-brass, #EED08B)' : 'var(--crest-brass, #B4843E)';
    const cls = className ? `suep-monogram-svg ${className}` : 'suep-monogram-svg';
    const label = universityName?.trim() ? `${universityName.trim()}徽标` : '院校徽标';

    return (
      <svg
        viewBox="0 0 40 40"
        width={size}
        height={size}
        role="img"
        aria-label={label}
        className={cls}
      >
        <circle cx={20} cy={20} r={18.2} fill="none" stroke={primary} strokeWidth={1.55} />
        <circle
          cx={20}
          cy={20}
          r={15.2}
          fill="none"
          stroke={brass}
          strokeWidth={0.72}
          opacity={0.9}
        />
        <g fill="none" stroke={primary} strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M 12.2 12.2 H 27.8 V 20.6 C 27.8 25.5 24.4 28.6 20 30.5 C 15.6 28.6 12.2 25.5 12.2 20.6 Z"
            strokeWidth={1.55}
          />
          <path d="M 20 15.2 V 26.2" strokeWidth={1.3} />
          <path d="M 15 17.5 Q 17.5 16.5 20 18.2 Q 22.5 16.5 25 17.5" strokeWidth={1.3} />
          <path
            d="M 15.2 22.4 Q 17.6 21.4 20 23 Q 22.4 21.4 24.8 22.4"
            strokeWidth={1.2}
            opacity={0.88}
          />
        </g>
      </svg>
    );
  }

  if (isRev) {
    const imgCls = className
      ? `suep-monogram-img shrink-0 select-none object-contain ${className}`
      : 'suep-monogram-img shrink-0 select-none object-contain';

    return (
      <img
        src={suepCrestWhiteSmUrl}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        alt="上海电力大学徽标"
        draggable={false}
        decoding="async"
        data-suep-monogram="official-png"
        className={imgCls}
      />
    );
  }

  const wrapCls = className
    ? `suep-crest-dual inline-flex shrink-0 items-center justify-center ${className}`
    : 'suep-crest-dual inline-flex shrink-0 items-center justify-center';

  return (
    <span
      style={{ width: size, height: size }}
      data-suep-monogram="official-png"
      className={wrapCls}
    >
      <img
        src={suepCrestRedSmUrl}
        width={size}
        height={size}
        alt="上海电力大学徽标"
        draggable={false}
        decoding="async"
        className="suep-monogram-img suep-crest-red-only h-full w-full shrink-0 select-none object-contain"
      />
      <img
        src={suepCrestBlueSmUrl}
        width={size}
        height={size}
        alt=""
        aria-hidden="true"
        draggable={false}
        decoding="async"
        className="suep-monogram-img suep-crest-blue-only h-full w-full shrink-0 select-none object-contain"
      />
    </span>
  );
};

interface InternalSkylineSvgProps {
  className?: string;
}

/**
 * 宽屏双校区建筑天际线（viewBox="0 0 1200 220"）：
 * 左侧为杨浦校区（第一教学楼、致远楼、行政翼），右侧为临港校区（学术楼 BIPV、图文信息中心、电力科技大楼、微电网塔），
 * 中央留白供悬浮校徽卡片呼吸。
 */
const WideCampusSkylineSvg: React.FC<InternalSkylineSvgProps> = ({ className }) => {
  const beamId = useSafeSvgId('suep-beam');
  const beamSubId = useSafeSvgId('suep-beam-sub');
  const fillGradId = useSafeSvgId('suep-bldg-fill');

  const strokeMain = 'var(--skyline-stroke)';
  const strokeFine = 'var(--skyline-stroke-fine)';
  const brassGlow = 'var(--skyline-brass)';

  return (
    <svg
      viewBox="0 0 1200 220"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={beamId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" style={{ stopColor: 'var(--skyline-energy)' }} stopOpacity={0} />
          <stop offset="24%" style={{ stopColor: 'var(--skyline-energy)' }} stopOpacity={0.42} />
          <stop offset="50%" style={{ stopColor: 'var(--skyline-arc-mid)' }} stopOpacity={0.46} />
          <stop offset="76%" style={{ stopColor: 'var(--skyline-energy)' }} stopOpacity={0.42} />
          <stop offset="100%" style={{ stopColor: 'var(--skyline-energy)' }} stopOpacity={0} />
        </linearGradient>
        <linearGradient id={beamSubId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0} />
          <stop offset="35%" style={{ stopColor: 'var(--skyline-sub-arc)' }} stopOpacity={0.26} />
          <stop offset="65%" style={{ stopColor: 'var(--skyline-arc-mid)' }} stopOpacity={0.22} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
        </linearGradient>
        <linearGradient id={fillGradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.11} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.02} />
        </linearGradient>
      </defs>

      {/* Atmospheric connecting energy arcs */}
      <path
        d="M 140 164 Q 600 32 1060 156"
        fill="none"
        stroke={`url(#${beamId})`}
        strokeWidth={1.25}
      />
      <path
        d="M 210 182 Q 600 72 990 176"
        fill="none"
        stroke={`url(#${beamSubId})`}
        strokeWidth={0.9}
        strokeDasharray="3 5"
      />

      {/* LEFT CAMPUS: 杨浦校区（平凉路第一教学楼 + 致远楼 + 行政中心翼） */}
      <g stroke={strokeMain} strokeWidth={1} fill={`url(#${fillGradId})`}>
        <path d="M 42 216 V 150 L 66 138 H 142 L 166 150 V 216 Z" />
        <path d="M 54 150 H 154" stroke={brassGlow} strokeWidth={0.9} fill="none" />
        {YANGPU_HALL_MULLIONS.map((x) => (
          <line
            key={`yp-hall-${x}`}
            x1={x}
            y1={158}
            x2={x}
            y2={206}
            stroke={strokeFine}
            strokeWidth={0.75}
          />
        ))}

        {/* 致远楼 */}
        <path d="M 176 216 V 134 H 214 V 104 H 238 V 88 L 266 78 L 294 88 V 104 H 318 V 134 H 356 V 216 Z" />
        <path
          d="M 232 104 H 300 M 208 134 H 324"
          stroke={brassGlow}
          strokeWidth={1}
          fill="none"
        />
        <path d="M 266 70 V 78" stroke={brassGlow} strokeWidth={1.1} />
        {ZHIYUAN_CENTER_MULLIONS.map((x) => (
          <line
            key={`zy-c-${x}`}
            x1={x}
            y1={112}
            x2={x}
            y2={208}
            stroke={strokeFine}
            strokeWidth={0.75}
          />
        ))}
        {ZHIYUAN_LEFT_MULLIONS.map((x) => (
          <line
            key={`zy-l-${x}`}
            x1={x}
            y1={144}
            x2={x}
            y2={208}
            stroke={strokeFine}
            strokeWidth={0.75}
          />
        ))}
        {ZHIYUAN_RIGHT_MULLIONS.map((x) => (
          <line
            key={`zy-r-${x}`}
            x1={x}
            y1={144}
            x2={x}
            y2={208}
            stroke={strokeFine}
            strokeWidth={0.75}
          />
        ))}
        {ZHIYUAN_FLOOR_BANDS.map((y) => (
          <line
            key={`zy-f-${y}`}
            x1={176}
            y1={y}
            x2={356}
            y2={y}
            stroke={strokeFine}
            strokeWidth={0.65}
          />
        ))}

        {/* 杨浦行政翼 / 图书馆 */}
        <path d="M 366 216 V 144 H 458 V 158 H 484 V 216 Z" />
        {YANGPU_WING_LINES.map((y) => (
          <line
            key={`yp-w-${y}`}
            x1={374}
            y1={y}
            x2={450}
            y2={y}
            stroke={strokeFine}
            strokeWidth={0.7}
          />
        ))}
      </g>

      {/* RIGHT CAMPUS: 临港校区（学术楼 BIPV + 图文信息中心 + 电力科技大楼） */}
      <g stroke={strokeMain} strokeWidth={1} fill={`url(#${fillGradId})`}>
        <path d="M 718 216 V 162 H 746 V 148 H 844 V 216 Z" />
        {LINGANG_ACAD_LINES.map((y) => (
          <line
            key={`lg-a-${y}`}
            x1={754}
            y1={y}
            x2={836}
            y2={y}
            stroke={strokeFine}
            strokeWidth={0.7}
          />
        ))}
        <path
          d="M 754 148 L 764 139 H 788 L 778 148 M 794 148 L 804 139 H 828 L 818 148"
          stroke="var(--skyline-energy)"
          strokeWidth={0.85}
          opacity={0.42}
          fill="none"
        />

        {/* 临港图文信息中心 */}
        <path d="M 856 216 V 92 H 872 V 66 H 964 V 92 H 980 V 216 Z" />
        {LINGANG_TOWER_LOUVERS.map((y) => (
          <line
            key={`lg-t-${y}`}
            x1={y < 92 ? 876 : 862}
            y1={y}
            x2={y < 92 ? 960 : 974}
            y2={y}
            stroke={strokeFine}
            strokeWidth={0.72}
          />
        ))}
        <circle cx={918} cy={79} r={5.5} fill="none" stroke={brassGlow} strokeWidth={1.1} />
        <circle cx={918} cy={79} r={2} fill={brassGlow} stroke="none" />

        {/* 电力科技大楼 */}
        <path d="M 992 216 V 136 H 1096 V 154 H 1124 V 216 Z" />
        <path
          d="M 1002 136 L 1014 126 H 1084 L 1094 136"
          stroke="var(--skyline-energy)"
          strokeWidth={0.85}
          opacity={0.36}
          fill="none"
        />
        {LINGANG_SCITECH_MULLIONS.map((x) => (
          <line
            key={`lg-s-${x}`}
            x1={x}
            y1={146}
            x2={x}
            y2={206}
            stroke={strokeFine}
            strokeWidth={0.7}
          />
        ))}
      </g>

      {/* Clean-energy microgrid tower silhouette on east horizon */}
      <g stroke="var(--skyline-sub-arc-stroke)" strokeWidth={0.85} fill="none">
        <path d="M 1146 216 L 1154 146 L 1162 216 M 1140 162 H 1168 M 1144 178 H 1164 M 1148 194 H 1160" />
      </g>

      {/* Luminous campus beacon dots */}
      <circle cx={266} cy={70} r={2} fill="var(--skyline-beacon-yangpu)" opacity={0.68} />
      <circle cx={918} cy={66} r={2} fill="var(--skyline-beacon-lingang)" opacity={0.68} />

      {/* Ground datum rule */}
      <line
        x1={0}
        y1={216.5}
        x2={1200}
        y2={216.5}
        stroke="var(--skyline-datum)"
        strokeWidth={1}
      />
    </svg>
  );
};

/**
 * 移动端双校区紧凑天际线（viewBox="0 0 420 185"）：
 * 专配 390px 竖屏构图，左右同时框入杨浦致远楼与临港图文信息中心 + BIPV 光伏阵列。
 */
const MobileCampusSkylineSvg: React.FC<InternalSkylineSvgProps> = ({ className }) => {
  const beamId = useSafeSvgId('suep-mob-beam');
  const fillId = useSafeSvgId('suep-mob-fill');

  const strokeMain = 'var(--skyline-stroke-mobile)';
  const strokeFine = 'var(--skyline-stroke-fine-mobile)';
  const brassGlow = 'var(--skyline-brass-mobile)';

  return (
    <svg
      viewBox="0 0 420 185"
      preserveAspectRatio="xMidYMax meet"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={beamId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" style={{ stopColor: 'var(--skyline-energy)' }} stopOpacity={0.08} />
          <stop offset="26%" style={{ stopColor: 'var(--skyline-energy)' }} stopOpacity={0.52} />
          <stop offset="50%" style={{ stopColor: 'var(--skyline-arc-mid)' }} stopOpacity={0.56} />
          <stop offset="74%" style={{ stopColor: 'var(--skyline-energy)' }} stopOpacity={0.52} />
          <stop offset="100%" style={{ stopColor: 'var(--skyline-energy)' }} stopOpacity={0.08} />
        </linearGradient>
        <linearGradient id={fillId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.13} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.02} />
        </linearGradient>
      </defs>

      {/* Twin-campus connecting clean-energy parabolic arcs */}
      <path
        d="M 28 118 Q 210 12 392 108"
        fill="none"
        stroke={`url(#${beamId})`}
        strokeWidth={1.25}
      />
      <path
        d="M 58 134 Q 210 44 362 126"
        fill="none"
        stroke="var(--skyline-sub-arc-stroke)"
        strokeWidth={0.85}
        strokeDasharray="3 4"
      />

      {/* LEFT: 杨浦校区 · 致远楼 + 平凉路教学楼翼 */}
      <g stroke={strokeMain} strokeWidth={0.95} fill={`url(#${fillId})`}>
        <path d="M 4 182 V 126 L 18 116 H 44 V 182 Z" />
        {MOBILE_PINGLIANG_MULLIONS.map((x) => (
          <line
            key={`mp-h-${x}`}
            x1={x}
            y1={128}
            x2={x}
            y2={174}
            stroke={strokeFine}
            strokeWidth={0.7}
          />
        ))}
        <path d="M 48 182 V 110 H 68 V 86 H 82 V 72 L 104 63 L 126 72 V 86 H 140 V 110 H 160 V 182 Z" />
        <path
          d="M 78 86 H 130 M 64 110 H 144"
          stroke={brassGlow}
          strokeWidth={0.95}
          fill="none"
        />
        <path d="M 104 55 V 63" stroke={brassGlow} strokeWidth={1.1} />
        {MOBILE_ZHIYUAN_MULLIONS.map((x) => (
          <line
            key={`mz-m-${x}`}
            x1={x}
            y1={93}
            x2={x}
            y2={174}
            stroke={strokeFine}
            strokeWidth={0.7}
          />
        ))}
        {MOBILE_ZHIYUAN_FLOORS.map((y) => (
          <line
            key={`mz-f-${y}`}
            x1={48}
            y1={y}
            x2={160}
            y2={y}
            stroke={strokeFine}
            strokeWidth={0.65}
          />
        ))}
      </g>

      {/* RIGHT: 临港校区 · 图文信息中心 + 学术楼 BIPV */}
      <g stroke={strokeMain} strokeWidth={0.95} fill={`url(#${fillId})`}>
        <path d="M 262 182 V 78 H 274 V 54 H 342 V 78 H 354 V 182 Z" />
        {MOBILE_LINGANG_LOUVERS.map((y) => (
          <line
            key={`ml-l-${y}`}
            x1={y < 78 ? 277 : 266}
            y1={y}
            x2={y < 78 ? 339 : 350}
            y2={y}
            stroke={strokeFine}
            strokeWidth={0.72}
          />
        ))}
        <circle cx={308} cy={65.5} r={4.5} fill="none" stroke={brassGlow} strokeWidth={1.05} />
        <circle cx={308} cy={65.5} r={1.6} fill={brassGlow} stroke="none" />

        <path d="M 362 182 V 116 H 416 V 182 Z" />
        <path
          d="M 368 116 L 376 108 H 394 L 386 116 M 394 116 L 402 108 H 415 L 407 116"
          stroke="var(--skyline-energy)"
          strokeWidth={0.85}
          opacity={0.55}
          fill="none"
        />
        {MOBILE_ACAD_LINES.map((y) => (
          <line
            key={`ma-l-${y}`}
            x1={368}
            y1={y}
            x2={410}
            y2={y}
            stroke={strokeFine}
            strokeWidth={0.68}
          />
        ))}
      </g>

      {/* Landmark beacon dots */}
      <circle cx={104} cy={55} r={2} fill="var(--skyline-beacon-yangpu)" opacity={0.78} />
      <circle cx={308} cy={54} r={2} fill="var(--skyline-beacon-lingang)" opacity={0.78} />

      {/* Baseline horizon datum */}
      <line
        x1={0}
        y1={182.5}
        x2={420}
        y2={182.5}
        stroke="var(--skyline-datum)"
        strokeWidth={1}
      />
    </svg>
  );
};

export interface SuepCampusSkylineProps {
  layout?: 'desktop' | 'mobile' | 'banner';
  className?: string;
}

/**
 * 上电双校区纯矢量建筑天际线（杨浦致远楼 + 临港图文信息中心 + BIPV 光伏阵列与光弧）：
 * - `desktop`：桌面宽屏学生端画卷天幕构图
 * - `mobile`：390px 手机端紧凑双地标构图
 * - `banner`：门户首页宽幅品牌横幅（桌面/移动响应式双构图自动切换）
 */
export const SuepCampusSkyline: React.FC<SuepCampusSkylineProps> = ({
  layout = 'desktop',
  className,
}) => {
  if (layout === 'mobile') {
    const cls = className ? `suep-skyline-mobile ${className}` : 'suep-skyline-mobile';
    return <MobileCampusSkylineSvg className={cls} />;
  }

  if (layout === 'banner') {
    const cls = className ? `suep-skyline-banner ${className}` : 'suep-skyline-banner';
    return (
      <div aria-hidden="true" className={cls}>
        <WideCampusSkylineSvg className="hidden h-full w-full sm:block" />
        <MobileCampusSkylineSvg className="block h-full w-full sm:hidden" />
      </div>
    );
  }

  const cls = className ? `suep-skyline-desktop ${className}` : 'suep-skyline-desktop';
  return <WideCampusSkylineSvg className={cls} />;
};
