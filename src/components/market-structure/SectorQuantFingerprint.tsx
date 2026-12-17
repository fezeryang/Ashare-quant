import React, { useMemo, useState } from 'react';
import { Activity, BarChart2, TrendingUp } from 'lucide-react';
import type { SectorStructureItem } from '../../domain/types';
import {
  computeSectorPeerFingerprint,
  type SectorPeerMetricTrack,
} from '../../core/marketSectorVisuals';

export interface SectorQuantFingerprintProps {
  sector: SectorStructureItem;
  allSectors: readonly SectorStructureItem[];
}

function trackTone(track: SectorPeerMetricTrack): {
  bar: string;
  dot: string;
  text: string;
} {
  if (track.percentile === null) {
    return {
      bar: 'bg-slate-300/70 dark:bg-slate-700/70',
      dot: 'bg-slate-400 dark:bg-slate-600',
      text: 'text-slate-400 dark:text-slate-500',
    };
  }
  if (!track.higherIsStronger) {
    // Dispersion: high dispersion = elevated divergence warning
    if (track.percentile >= 75) {
      return {
        bar: 'bg-amber-500/80 dark:bg-amber-500/70',
        dot: 'bg-amber-600 dark:bg-amber-400',
        text: 'text-amber-700 dark:text-amber-400',
      };
    }
    return {
      bar: 'bg-sky-500/75 dark:bg-sky-500/70',
      dot: 'bg-sky-600 dark:bg-sky-400',
      text: 'text-sky-700 dark:text-sky-400',
    };
  }
  if (track.percentile >= 70) {
    return {
      bar: 'bg-rose-500/80 dark:bg-rose-500/75',
      dot: 'bg-rose-600 dark:bg-rose-400',
      text: 'text-rose-700 dark:text-rose-400',
    };
  }
  if (track.percentile <= 30) {
    return {
      bar: 'bg-emerald-500/80 dark:bg-emerald-500/75',
      dot: 'bg-emerald-600 dark:bg-emerald-400',
      text: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  return {
    bar: 'bg-sky-500/80 dark:bg-sky-500/75',
    dot: 'bg-sky-600 dark:bg-sky-400',
    text: 'text-slate-700 dark:text-slate-300',
  };
}

function formatSigned(val: number, digits = 2): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

export const SectorQuantFingerprint: React.FC<SectorQuantFingerprintProps> = ({
  sector,
  allSectors,
}) => {
  const fp = useMemo(
    () => computeSectorPeerFingerprint(sector, allSectors),
    [sector, allSectors],
  );
  const [activeTrackId, setActiveTrackId] = useState<SectorPeerMetricTrack['id']>('RETURN');
  const [hoveredTrajIdx, setHoveredTrajIdx] = useState<number | null>(null);

  const activeTrack =
    fp.tracks.find((t) => t.id === activeTrackId) ?? fp.tracks[0];

  // Diverging weight skew gauge geometry (-3% .. +3% mapped to 0%..100%, center=50%)
  const clampedSkew = Math.max(-3, Math.min(3, fp.weightVsEqualSpreadPct));
  const skewCenter = 50;
  const skewPos = ((clampedSkew + 3) / 6) * 100;
  const skewBarLeft = Math.min(skewCenter, skewPos);
  const skewBarWidth = Math.max(1.5, Math.abs(skewPos - skewCenter));

  // 3-point trajectory SVG geometry (5日均 -> 3日均 -> 当日), strictly omitting null history points
  const trajW = 240;
  const trajH = 84;
  const padX = 28;
  const padY = 16;
  const validTrajValues = fp.trajectory
    .map((pt) => pt.value)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const hasHistoryTrajectory = validTrajValues.length >= 2;
  const maxAbs = Math.max(1.5, ...validTrajValues.map((v) => Math.abs(v)));
  const zeroY = padY + ((trajH - padY * 2) * maxAbs) / (2 * maxAbs);

  const trajPoints = fp.trajectory.map((pt, idx) => {
    const x =
      padX + (idx * (trajW - padX * 2)) / Math.max(1, fp.trajectory.length - 1);
    const y =
      pt.value !== null
        ? padY + ((maxAbs - pt.value) / (2 * maxAbs)) * (trajH - padY * 2)
        : zeroY;
    return { ...pt, x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const trajPolyline = trajPoints
    .filter((p) => p.value !== null)
    .map((p) => `${p.x},${p.y}`)
    .join(' ');
  const activeTraj =
    hoveredTrajIdx !== null && trajPoints[hoveredTrajIdx]?.value !== null
      ? trajPoints[hoveredTrajIdx]
      : trajPoints[trajPoints.length - 1];

  const slopeTone =
    fp.trajectorySlopeLabel === '历史数据不足'
      ? 'text-slate-500 dark:text-slate-400'
      : fp.trajectorySlopeLabel === '加速走强' || fp.trajectorySlopeLabel === '止跌拐头'
        ? 'text-rose-700 dark:text-rose-400'
        : fp.trajectorySlopeLabel === '加速走弱'
          ? 'text-emerald-700 dark:text-emerald-400'
          : 'text-amber-700 dark:text-amber-400';

  return (
    <div
      data-testid="sector-quant-fingerprint"
      className="rounded-lg border border-slate-200 bg-slate-50/35 p-3 dark:border-slate-800 dark:bg-slate-950/35"
    >
      {/* Header explicitly separating objective statistics from AI judgment */}
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
          <BarChart2 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span>客观量价多维分位指纹</span>
          <span className="font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
            (全市场 {fp.totalSectors} 行业横截面实测 · 非 AI 主观结论)
          </span>
        </div>
        <span className="text-[10px] text-slate-400">悬停或点击任意分位条查看全行业对比依据</span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Left 7 cols: 5 Interactive Peer Percentile Tracks */}
        <div className="flex flex-col justify-between space-y-2 lg:col-span-7">
          <div className="space-y-1.5">
            {fp.tracks.map((track) => {
              const isSelected = activeTrack.id === track.id;
              const tone = trackTone(track);
              return (
                <button
                  key={track.id}
                  type="button"
                  data-testid={`fingerprint-track-${track.id}`}
                  onMouseEnter={() => setActiveTrackId(track.id)}
                  onFocus={() => setActiveTrackId(track.id)}
                  onClick={() => setActiveTrackId(track.id)}
                  className={`block w-full rounded-md border px-2.5 py-1.5 text-left transition-colors ${
                    isSelected
                      ? 'border-sky-400 bg-white dark:border-sky-500/80 dark:bg-slate-900'
                      : 'border-transparent bg-transparent hover:border-slate-200 hover:bg-white/70 dark:hover:border-slate-800 dark:hover:bg-slate-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {track.label}
                    </span>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span className="text-[10px] text-slate-400">
                        {track.marketMedianDisplay}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {track.rawValueDisplay}
                      </span>
                      <span className={`w-10 text-right text-[10px] font-bold ${tone.text}`}>
                        {track.percentile !== null ? `P${Math.round(track.percentile)}` : '—'}
                      </span>
                    </div>
                  </div>
                  {/* Percentile Track Bar with 50% Market Median Reference Tick */}
                  <div className="relative mt-1.5 h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800">
                    {track.percentile !== null && (
                      <div
                        className={`h-full rounded-full transition-all ${tone.bar}`}
                        style={{ width: `${Math.max(4, Math.min(100, track.percentile))}%` }}
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className="absolute top-1/2 h-2.5 w-px -translate-y-1/2 bg-slate-400 dark:bg-slate-500"
                      style={{ left: '50%' }}
                    />
                    {track.percentile !== null && (
                      <span
                        aria-hidden="true"
                        className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white dark:border-slate-950 ${tone.dot}`}
                        style={{ left: `${Math.max(2, Math.min(98, track.percentile))}%` }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Interactive Selected Track Peer Explanation */}
          <div
            data-testid="fingerprint-active-summary"
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {activeTrack.label}：
            </span>
            <span>{activeTrack.peerSummary}</span>
          </div>
        </div>

        {/* Right 5 cols: Diverging Weight vs Theme Skew Gauge + 5D->3D->1D Momentum Slope Sparkline */}
        <div className="flex flex-col justify-between gap-2.5 lg:col-span-5">
          {/* 1. Centered Diverging Weight vs Theme Skew Gauge */}
          <div className="rounded-md border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-1 text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                <Activity className="h-3 w-3 text-slate-500" aria-hidden="true" />
                <span>权重 vs 题材偏度</span>
              </span>
              <span
                className={`font-mono text-[11px] font-semibold tabular-nums ${
                  fp.weightVsEqualSpreadPct >= 0.45
                    ? 'text-rose-600 dark:text-rose-400'
                    : fp.weightVsEqualSpreadPct <= -0.45
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {formatSigned(fp.weightVsEqualSpreadPct)} · {fp.weightSkewLabel}
              </span>
            </div>

            <div className="relative mt-2 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800">
              <span
                aria-hidden="true"
                className="absolute top-0 bottom-0 w-px bg-slate-400 dark:bg-slate-500"
                style={{ left: '50%' }}
              />
              <div
                className={`absolute top-0 h-full rounded-full ${
                  fp.weightVsEqualSpreadPct >= 0
                    ? 'bg-rose-500/85 dark:bg-rose-500'
                    : 'bg-sky-500/85 dark:bg-sky-500'
                }`}
                style={{ left: `${skewBarLeft}%`, width: `${skewBarWidth}%` }}
              />
            </div>

            <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
              <span>← 中小题材弹性强</span>
              <span>均衡 0%</span>
              <span>大权重领拉 →</span>
            </div>
          </div>

          {/* 2. Interactive 5D -> 3D -> 1D Momentum Trajectory SVG */}
          <div className="rounded-md border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-1 text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                <TrendingUp className="h-3 w-3 text-slate-500" aria-hidden="true" />
                <span>5日 → 3日 → 当日 斜率</span>
              </span>
              <span className={`text-[11px] font-semibold ${slopeTone}`}>
                {fp.trajectorySlopeLabel}
              </span>
            </div>

            <div className="mt-1.5">
              {!hasHistoryTrajectory ? (
                <div className="flex h-20 items-center justify-center rounded border border-dashed border-slate-200 px-3 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  缺少 3日/5日 历史截面，仅实测当日 {formatSigned(sector.avgPctChg, 2)}（暂不绘制斜率）
                </div>
              ) : (
                <svg
                  viewBox={`0 0 ${trajW} ${trajH}`}
                  className="h-20 w-full overflow-visible"
                  role="img"
                  aria-label={`${sector.industry} 5日均、3日均与当日收益加速度轨迹`}
                >
                  {/* Zero reference line */}
                  <line
                    x1={padX - 10}
                    y1={zeroY}
                    x2={trajW - padX + 10}
                    y2={zeroY}
                    stroke="currentColor"
                    strokeDasharray="3 3"
                    className="text-slate-300 dark:text-slate-700"
                  />
                  {/* Connecting polyline */}
                  <polyline
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={trajPolyline}
                    className={
                      (activeTraj?.value ?? 0) >= 0
                        ? 'text-rose-500 dark:text-rose-400'
                        : 'text-emerald-500 dark:text-emerald-400'
                    }
                  />
                  {/* Interactive vertices */}
                  {trajPoints.map((pt, idx) => {
                    if (pt.value === null) {
                      return (
                        <g key={pt.horizon}>
                          <text
                            x={pt.x}
                            y={zeroY - 6}
                            textAnchor="middle"
                            className="fill-slate-400 font-mono text-[9px]"
                          >
                            —
                          </text>
                          <text
                            x={pt.x}
                            y={trajH - 2}
                            textAnchor="middle"
                            className="fill-slate-400 text-[9px]"
                          >
                            {pt.horizon}
                          </text>
                        </g>
                      );
                    }
                    const isActive =
                      hoveredTrajIdx === idx ||
                      (hoveredTrajIdx === null && idx === trajPoints.length - 1);
                    const fillClass =
                      pt.value >= 0
                        ? 'fill-rose-600 dark:fill-rose-400'
                        : 'fill-emerald-600 dark:fill-emerald-400';
                    return (
                      <g
                        key={pt.horizon}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredTrajIdx(idx)}
                        onMouseLeave={() => setHoveredTrajIdx(null)}
                        onClick={() => setHoveredTrajIdx(idx)}
                      >
                        <circle cx={pt.x} cy={pt.y} r={12} fill="transparent" />
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isActive ? 5 : 3.5}
                          className={`${fillClass} stroke-white dark:stroke-slate-900`}
                          strokeWidth={1.5}
                        />
                        <text
                          x={pt.x}
                          y={pt.y - 8}
                          textAnchor="middle"
                          className="fill-slate-700 font-mono text-[9px] font-semibold dark:fill-slate-200"
                        >
                          {formatSigned(pt.value, 1)}
                        </text>
                        <text
                          x={pt.x}
                          y={trajH - 2}
                          textAnchor="middle"
                          className="fill-slate-400 text-[9px]"
                        >
                          {pt.horizon}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>

            {/* Microstructure Guardrail Telemetry */}
            <div className="mt-1 flex items-center justify-between border-t border-slate-100 pt-1.5 font-mono text-[10px] text-slate-500 tabular-nums dark:border-slate-800 dark:text-slate-400">
              <span>
                炸板率：
                <strong className="text-slate-800 dark:text-slate-200">
                  {fp.brokenBoardRatePct !== null ? `${fp.brokenBoardRatePct.toFixed(0)}%` : '无封板'}
                </strong>
              </span>
              <span>
                一字通道慎追：
                <strong
                  className={
                    fp.oneWordTrapCount > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-800 dark:text-slate-200'
                  }
                >
                  {fp.oneWordTrapCount} 只
                </strong>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
