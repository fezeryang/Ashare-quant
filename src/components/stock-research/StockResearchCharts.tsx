import React, { useMemo, useState } from 'react';
import type {
  FinancialStatementRecord,
  MidShortFactorDimension,
  StockBelongingBoardItem,
  StockCapitalHorizonSummary,
  StockMidShortCyclePhase,
  StockMidShortTacticalProfile,
  StockOrderBookSnapshot,
  StockPeerEnrichedRow,
  StockSectorRelationshipDiagnostic,
  StockTechnicalIndicators,
  TradingHorizon,
} from '../../domain/types';
import {
  buildCumulativeCapitalFlowSeries,
  buildOrderbookDepthSeries,
  buildPeerPercentileMetrics,
} from '../../core/stockResearchHorizons';

function fmtYiWan(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = signed ? (v > 0 ? '+' : v < 0 ? '-' : '') : v < 0 ? '-' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(abs >= 1e6 ? 0 : 1)}万`;
  return `${sign}${abs.toFixed(0)}元`;
}

function fmtSignedPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtLots(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 10000) return `${(v / 10000).toFixed(2)}万`;
  return Math.round(v).toLocaleString('zh-CN');
}

function toneClass(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v === 0) {
    return 'text-slate-600 dark:text-slate-300';
  }
  return v > 0
    ? 'text-rose-600 dark:text-rose-400'
    : 'text-emerald-600 dark:text-emerald-400';
}

// ============================================================================
// 1. Orderbook Cumulative Depth Staircase Chart (Micro Tab)
// ============================================================================
export const OrderbookDepthChart: React.FC<{
  book: StockOrderBookSnapshot | null;
}> = ({ book }) => {
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const series = useMemo(() => buildOrderbookDepthSeries(book), [book]);

  if (series.bids.length === 0 && series.asks.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center rounded border border-dashed border-slate-200 text-[11px] text-slate-400 dark:border-slate-800">
        五档累计深度待同步
      </div>
    );
  }

  const allPts = [...series.bids, ...series.asks];
  const W = 320;
  const H = 96;
  const padL = 8;
  const padR = 8;
  const padT = 12;
  const padB = 18;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const slotW = plotW / Math.max(1, allPts.length);

  const hovered = allPts.find((p) => `${p.side}-${p.level}` === hoverKey) ?? null;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums text-slate-500 dark:text-slate-400">
        <span>五档累计深度阶梯</span>
        {hovered ? (
          <span className={hovered.side === 'BID' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>
            {hovered.side === 'BID' ? `买${hovered.level}` : `卖${hovered.level}`} ¥{hovered.price.toFixed(2)} · 累计 {fmtLots(hovered.cumLots)}手
          </span>
        ) : (
          <span>
            买盘 {fmtLots(series.totalBidLots)} / 卖盘 {fmtLots(series.totalAskLots)}
          </span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-24 w-full select-none rounded border border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/60"
        onMouseLeave={() => setHoverKey(null)}
      >
        {allPts.map((pt, i) => {
          const x = padL + i * slotW;
          const barH = Math.max(2, (pt.cumLots / series.maxCumLots) * plotH);
          const y = padT + plotH - barH;
          const key = `${pt.side}-${pt.level}`;
          const isBid = pt.side === 'BID';
          const active = hoverKey === key;
          return (
            <g
              key={key}
              onMouseEnter={() => setHoverKey(key)}
              className="cursor-pointer"
            >
              <rect
                x={x + 1}
                y={y}
                width={Math.max(2, slotW - 2)}
                height={barH}
                fill={isBid ? '#e11d48' : '#059669'}
                fillOpacity={active ? 0.85 : 0.35}
                stroke={isBid ? '#e11d48' : '#059669'}
                strokeWidth={active ? 1.4 : 0.8}
              />
              {(i === 0 || i === series.bids.length - 1 || i === series.bids.length || i === allPts.length - 1) && (
                <text
                  x={x + slotW / 2}
                  y={H - 4}
                  textAnchor="middle"
                  className="fill-slate-400 font-mono text-[8px]"
                >
                  {pt.price.toFixed(2)}
                </text>
              )}
            </g>
          );
        })}
        {series.bids.length > 0 && series.asks.length > 0 && (
          <line
            x1={padL + series.bids.length * slotW}
            x2={padL + series.bids.length * slotW}
            y1={padT - 2}
            y2={padT + plotH}
            stroke="#64748b"
            strokeDasharray="2 2"
            strokeWidth="0.9"
          />
        )}
      </svg>
    </div>
  );
};

// ============================================================================
// 2. Multi-Horizon Capital Comparison Bar Chart (Micro Tab)
// ============================================================================
export const CapitalHorizonCompareChart: React.FC<{
  capitalHorizons: StockCapitalHorizonSummary[];
  selectedHorizon: '1D' | '3D' | '5D' | '10D';
  onSelectHorizon: (h: '1D' | '3D' | '5D' | '10D') => void;
}> = ({ capitalHorizons, selectedHorizon, onSelectHorizon }) => {
  if (capitalHorizons.length === 0) return null;
  const maxAbs = Math.max(
    1e5,
    ...capitalHorizons.flatMap((h) => [Math.abs(h.mainNetCny ?? 0), Math.abs(h.smallNetCny ?? 0)]),
  );
  const W = 360;
  const H = 104;
  const padL = 10;
  const padR = 10;
  const padT = 14;
  const padB = 20;
  const midY = padT + (H - padT - padB) / 2;
  const halfH = (H - padT - padB) / 2 - 4;
  const groupW = (W - padL - padR) / capitalHorizons.length;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
        <span>四周期主力 vs 散户净额对比（点击切换）</span>
        <span className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 bg-rose-500" />
            主力
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 bg-sky-500" />
            小单
          </span>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-24 w-full select-none rounded border border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/60"
      >
        <line x1={padL} x2={W - padR} y1={midY} y2={midY} stroke="#94a3b8" strokeWidth="0.8" />
        {capitalHorizons.map((h, i) => {
          const cx = padL + (i + 0.5) * groupW;
          const active = h.horizon === selectedHorizon;
          const mainVal = h.mainNetCny ?? 0;
          const smallVal = h.smallNetCny ?? 0;
          const mainH = Math.max(2, (Math.abs(mainVal) / maxAbs) * halfH);
          const smallH = Math.max(2, (Math.abs(smallVal) / maxAbs) * halfH);
          const barW = Math.min(18, groupW * 0.28);
          return (
            <g
              key={h.horizon}
              onClick={() => onSelectHorizon(h.horizon)}
              className="cursor-pointer"
            >
              {active && (
                <rect
                  x={padL + i * groupW + 4}
                  y={2}
                  width={groupW - 8}
                  height={H - 4}
                  rx="4"
                  fill="#0284c7"
                  fillOpacity="0.08"
                  stroke="#0284c7"
                  strokeWidth="0.7"
                />
              )}
              <rect
                x={cx - barW - 1}
                y={mainVal >= 0 ? midY - mainH : midY}
                width={barW}
                height={mainH}
                fill={mainVal >= 0 ? '#e11d48' : '#059669'}
                rx="1"
              />
              <rect
                x={cx + 1}
                y={smallVal >= 0 ? midY - smallH : midY}
                width={barW}
                height={smallH}
                fill="#0284c7"
                fillOpacity="0.75"
                rx="1"
              />
              <text
                x={cx}
                y={H - 5}
                textAnchor="middle"
                className={`font-sans text-[9.5px] ${
                  active ? 'fill-sky-700 font-semibold dark:fill-sky-300' : 'fill-slate-500'
                }`}
              >
                {h.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

// ============================================================================
// 3. 6-Stage Cycle Phase Progression Stepper (Tactical Tab)
// ============================================================================
const CYCLE_STEPS: Array<{ id: StockMidShortCyclePhase; label: string; desc: string }> = [
  { id: 'BOTTOM_ACCUMULATION', label: '底部吸筹', desc: '横盘缩量垫底' },
  { id: 'BREAKOUT_START', label: '突破启动', desc: '放量脱离箱体' },
  { id: 'UPTREND_HOLD', label: '主升趋势', desc: '均线多头沿轨' },
  { id: 'HIGH_DIVERGENCE', label: '高位分歧', desc: '放量滞涨兑现' },
  { id: 'DOWNTREND_WEAK', label: '弱势调整', desc: '均线压制失血' },
  { id: 'OVERSOLD_REBOUND', label: '超跌修复', desc: '远离均线反抽' },
];

export const CyclePhaseStepper: React.FC<{
  activePhase: StockMidShortCyclePhase;
}> = ({ activePhase }) => {
  return (
    <div className="grid grid-cols-6 gap-1.5">
      {CYCLE_STEPS.map((step, idx) => {
        const isActive = step.id === activePhase;
        const activeTone =
          step.id === 'BREAKOUT_START' || step.id === 'UPTREND_HOLD'
            ? 'border-rose-400 bg-rose-50 text-rose-800 dark:border-rose-600 dark:bg-rose-950/45 dark:text-rose-200'
            : step.id === 'HIGH_DIVERGENCE'
              ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-200'
              : step.id === 'DOWNTREND_WEAK' || step.id === 'OVERSOLD_REBOUND'
                ? 'border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-sky-400 bg-sky-50 text-sky-900 dark:border-sky-600 dark:bg-sky-950/45 dark:text-sky-200';
        return (
          <div
            key={step.id}
            className={`rounded border px-2 py-1.5 text-center transition-colors ${
              isActive
                ? `${activeTone} font-semibold`
                : 'border-slate-200 bg-slate-50/50 text-slate-400 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-500'
            }`}
          >
            <div className="font-mono text-[9.5px] opacity-75">0{idx + 1}</div>
            <div className="mt-0.5 text-[11px] leading-tight whitespace-nowrap">{step.label}</div>
            <div className="mt-0.5 hidden text-[9.5px] opacity-80 xl:block">{step.desc}</div>
          </div>
        );
      })}
    </div>
  );
};

// ============================================================================
// 4. Multi-Horizon Cumulative Return Bars (Tactical Tab)
// ============================================================================
export const MultiHorizonReturnBars: React.FC<{
  tactical: StockMidShortTacticalProfile;
  tradingHorizon?: TradingHorizon;
}> = ({ tactical, tradingHorizon }) => {
  const items = [
    { id: 'ULTRA_SHORT', label: '5日', val: tactical.ret5dPct, match: tradingHorizon === 'ULTRA_SHORT' || tradingHorizon === 'SHORT' },
    { id: 'SHORT', label: '10日', val: tactical.ret10dPct, match: tradingHorizon === 'SHORT' },
    { id: 'MID_SHORT', label: '20日', val: tactical.ret20dPct, match: tradingHorizon === 'MID_SHORT' },
    { id: 'MEDIUM', label: '60日', val: tactical.ret60dPct, match: tradingHorizon === 'MEDIUM' },
  ];
  const maxAbs = Math.max(5, ...items.map((i) => Math.abs(i.val ?? 0)));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>多周期累计涨跌分布（高亮匹配当前交易周期）</span>
        <span className="font-mono">基准 0%</span>
      </div>
      <div className="space-y-1.5">
        {items.map((it) => {
          const val = it.val ?? 0;
          const has = it.val !== null && Number.isFinite(it.val);
          const pctW = has ? Math.min(48, (Math.abs(val) / maxAbs) * 48) : 0;
          return (
            <div
              key={it.id}
              className={`grid grid-cols-12 items-center gap-2 rounded px-2 py-1 text-xs ${
                it.match ? 'bg-sky-50/70 ring-1 ring-sky-300/70 dark:bg-sky-950/30 dark:ring-sky-700/60' : ''
              }`}
            >
              <span className={`col-span-2 text-[11px] font-medium ${it.match ? 'text-sky-700 dark:text-sky-300' : 'text-slate-600 dark:text-slate-300'}`}>
                {it.label}
              </span>
              <div className="relative col-span-7 h-3 rounded bg-slate-100 dark:bg-slate-800/80">
                <div className="absolute inset-y-0 left-1/2 w-px bg-slate-400/70" />
                {has && val >= 0 && (
                  <div
                    className="absolute inset-y-0.5 left-1/2 rounded-r bg-rose-500/85"
                    style={{ width: `${pctW}%` }}
                  />
                )}
                {has && val < 0 && (
                  <div
                    className="absolute inset-y-0.5 right-1/2 rounded-l bg-emerald-500/85"
                    style={{ width: `${pctW}%` }}
                  />
                )}
              </div>
              <span className={`col-span-3 text-right font-mono text-[11px] font-semibold tabular-nums ${toneClass(it.val)}`}>
                {fmtSignedPct(it.val)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// 5. Oscillator Visual Gauge Tracks (RSI / KDJ / BOLL %B)
// ============================================================================
export const OscillatorGaugeTracks: React.FC<{
  technicals: StockTechnicalIndicators | null;
  tactical: StockMidShortTacticalProfile;
}> = ({ technicals, tactical }) => {
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  const rsi = technicals?.rsi14 ?? null;
  const k = technicals?.kdjK ?? null;
  const d = technicals?.kdjD ?? null;
  const j = technicals?.kdjJ ?? null;
  const boll = tactical.bollPositionPct ?? null;

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      {/* RSI Gauge */}
      <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-slate-600 dark:text-slate-300">RSI(14) 强弱带</span>
          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {rsi !== null ? rsi.toFixed(1) : '—'}
          </span>
        </div>
        <div className="relative mt-2 h-2.5 rounded-full bg-slate-200 dark:bg-slate-800">
          <div className="absolute inset-y-0 left-0 w-[30%] rounded-l-full bg-emerald-400/35" />
          <div className="absolute inset-y-0 right-0 w-[30%] rounded-r-full bg-rose-400/35" />
          {rsi !== null && (
            <div
              className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-slate-900 dark:bg-sky-400"
              style={{ left: `${clamp(rsi)}%` }}
            />
          )}
        </div>
        <div className="mt-1 flex justify-between font-mono text-[9.5px] text-slate-400">
          <span>0 超卖</span>
          <span>30</span>
          <span>70</span>
          <span>100 超买</span>
        </div>
      </div>

      {/* KDJ Gauge */}
      <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-slate-600 dark:text-slate-300">KDJ 三线分位</span>
          <span className="font-mono text-[10px] tabular-nums text-slate-500">
            J {j !== null ? j.toFixed(0) : '—'}
          </span>
        </div>
        <div className="relative mt-2 h-2.5 rounded-full bg-slate-200 dark:bg-slate-800">
          <div className="absolute inset-y-0 left-0 w-[20%] rounded-l-full bg-emerald-400/35" />
          <div className="absolute inset-y-0 right-0 w-[20%] rounded-r-full bg-rose-400/35" />
          {d !== null && (
            <div
              title={`D=${d.toFixed(1)}`}
              className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-500"
              style={{ left: `${clamp(d)}%` }}
            />
          )}
          {k !== null && (
            <div
              title={`K=${k.toFixed(1)}`}
              className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-sky-600"
              style={{ left: `${clamp(k)}%` }}
            />
          )}
          {j !== null && (
            <div
              title={`J=${j.toFixed(1)}`}
              className="absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-xs bg-rose-600"
              style={{ left: `${clamp(j)}%` }}
            />
          )}
        </div>
        <div className="mt-1 flex justify-between font-mono text-[9.5px] text-slate-400">
          <span className="text-sky-600">K {k?.toFixed(0) ?? '—'}</span>
          <span className="text-amber-600">D {d?.toFixed(0) ?? '—'}</span>
          <span className="text-rose-600">J {j?.toFixed(0) ?? '—'}</span>
        </div>
      </div>

      {/* BOLL %B Gauge */}
      <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-slate-600 dark:text-slate-300">BOLL %B 轨位</span>
          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {boll !== null ? `${boll.toFixed(0)}%` : '—'}
          </span>
        </div>
        <div className="relative mt-2 h-2.5 rounded-full bg-slate-200 dark:bg-slate-800">
          <div className="absolute inset-y-0 left-1/2 w-px bg-slate-500/60" />
          {boll !== null && (
            <div
              className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-violet-600"
              style={{ left: `${clamp(boll)}%` }}
            />
          )}
        </div>
        <div className="mt-1 flex justify-between font-mono text-[9.5px] text-slate-400">
          <span>下轨 {tactical.bollLower?.toFixed(1) ?? '—'}</span>
          <span>中轨 {tactical.bollMid?.toFixed(1) ?? '—'}</span>
          <span>上轨 {tactical.bollUpper?.toFixed(1) ?? '—'}</span>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 6. Visual Horizontal Price-Axis Ladder (Tactical Tab)
// ============================================================================
export const PriceAxisLadderChart: React.FC<{
  levels: StockMidShortTacticalProfile['tacticalLevels'];
}> = ({ levels }) => {
  if (levels.length < 2) return null;
  const prices = levels.map((l) => l.price);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const span = Math.max(0.01, maxP - minP);
  const pad = span * 0.08;
  const lo = minP - pad;
  const hi = maxP + pad;
  const W = 440;
  const H = 64;
  const padX = 20;
  const xAt = (p: number) => padX + ((p - lo) / (hi - lo)) * (W - padX * 2);

  return (
    <div className="mb-2.5">
      <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-slate-400">
        <span>¥{minP.toFixed(2)} (下沿)</span>
        <span>价位空间轴分布</span>
        <span>¥{maxP.toFixed(2)} (上沿)</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-16 w-full select-none rounded border border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/60"
      >
        <line x1={padX} x2={W - padX} y1={32} y2={32} stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" />
        {levels.map((lv, idx) => {
          const x = xAt(lv.price);
          const color =
            lv.kind === 'CURRENT'
              ? '#0284c7'
              : lv.kind === 'STOP'
                ? '#059669'
                : lv.kind === 'RESISTANCE'
                  ? '#e11d48'
                  : lv.kind === 'COST'
                    ? '#8b5cf6'
                    : '#64748b';
          const isCurrent = lv.kind === 'CURRENT';
          const labelTop = idx % 2 === 0;
          return (
            <g key={`${lv.kind}-${lv.label}-${lv.price}`}>
              <title>{`${lv.label}: ¥${lv.price.toFixed(2)} (${fmtSignedPct(lv.distancePct)})`}</title>
              <line x1={x} x2={x} y1={isCurrent ? 16 : 22} y2={isCurrent ? 48 : 42} stroke={color} strokeWidth={isCurrent ? 2.4 : 1.5} />
              <circle cx={x} cy={32} r={isCurrent ? 5 : 3.2} fill={color} stroke="#ffffff" strokeWidth="1" />
              {(isCurrent || idx === 0 || idx === levels.length - 1) && (
                <text
                  x={x}
                  y={labelTop ? 12 : 56}
                  textAnchor="middle"
                  className="font-mono text-[8.5px] font-semibold"
                  fill={color}
                >
                  {isCurrent ? `现 ${lv.price.toFixed(2)}` : lv.price.toFixed(2)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

// ============================================================================
// 7. Cumulative Main vs. Retail Scissors Line Chart (Tactical Tab)
// ============================================================================
export const CumulativeCapitalScissorsChart: React.FC<{
  series: StockMidShortTacticalProfile['insideOutside']['dailySeries'];
}> = ({ series }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const points = useMemo(() => buildCumulativeCapitalFlowSeries(series), [series]);

  if (points.length < 2) return null;
  const allVals = points.flatMap((p) => [p.cumMainCny, p.cumRetailCny, p.cumScissorsCny, 0]);
  const minV = Math.min(...allVals);
  const maxV = Math.max(...allVals);
  const span = Math.max(1e5, maxV - minV);
  const W = 560;
  const H = 128;
  const padL = 52;
  const padR = 12;
  const padT = 12;
  const padB = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xAt = (i: number) => padL + (i / Math.max(1, points.length - 1)) * plotW;
  const yAt = (v: number) => padT + ((maxV - v) / span) * plotH;

  const pathOf = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');

  const active = points[hoverIdx !== null && points[hoverIdx] ? hoverIdx : points.length - 1];

  return (
    <div className="mt-3 space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <span className="text-slate-500">累计剪刀差 {active.date}</span>
          <span className="text-rose-600 dark:text-rose-400">
            累主 {fmtYiWan(active.cumMainCny, true)}
          </span>
          <span className="text-sky-600 dark:text-sky-400">
            累散 {fmtYiWan(active.cumRetailCny, true)}
          </span>
          <span className="text-amber-600 dark:text-amber-400">
            差 {fmtYiWan(active.cumScissorsCny, true)}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[10px] text-slate-400">
          <span>— 主力</span>
          <span className="text-sky-500">— 中小</span>
          <span className="text-amber-500">-- 剪刀差</span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-32 w-full select-none rounded border border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/60"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * W;
          const norm = Math.max(0, Math.min(1, (relX - padL) / plotW));
          setHoverIdx(Math.round(norm * (points.length - 1)));
        }}
      >
        <line x1={padL} x2={W - padR} y1={yAt(0)} y2={yAt(0)} stroke="#94a3b8" strokeWidth="0.7" strokeDasharray="3 2" />
        <text x={padL - 4} y={padT + 8} textAnchor="end" className="fill-slate-400 font-mono text-[8.5px]">
          {fmtYiWan(maxV)}
        </text>
        <text x={padL - 4} y={H - padB} textAnchor="end" className="fill-slate-400 font-mono text-[8.5px]">
          {fmtYiWan(minV)}
        </text>
        <path d={pathOf(points.map((p) => p.cumScissorsCny))} fill="none" stroke="#d97706" strokeWidth="1.3" strokeDasharray="4 2" />
        <path d={pathOf(points.map((p) => p.cumRetailCny))} fill="none" stroke="#0284c7" strokeWidth="1.5" />
        <path d={pathOf(points.map((p) => p.cumMainCny))} fill="none" stroke="#e11d48" strokeWidth="1.9" />
        {hoverIdx !== null && (
          <line x1={xAt(hoverIdx)} x2={xAt(hoverIdx)} y1={padT} y2={H - padB} stroke="#64748b" strokeDasharray="2 2" strokeWidth="0.8" />
        )}
        <text x={padL} y={H - 5} className="fill-slate-400 font-mono text-[8.5px]">
          {points[0].date.slice(5)}
        </text>
        <text x={W - padR} y={H - 5} textAnchor="end" className="fill-slate-400 font-mono text-[8.5px]">
          {points[points.length - 1].date.slice(5)}
        </text>
      </svg>
    </div>
  );
};

// ============================================================================
// 8. Multi-Theme Resonance Divergence Bar Chart (Sector Tab)
// ============================================================================
export const ThemeResonanceBarChart: React.FC<{
  boards: StockBelongingBoardItem[];
  selectedBoardCode: string | null;
  targetPctChg: number | null;
  onSelectBoard: (board: StockBelongingBoardItem) => void;
}> = ({ boards, selectedBoardCode, targetPctChg, onSelectBoard }) => {
  const topBoards = useMemo(() => {
    return [...boards]
      .filter((b) => b.pctChg !== null && Number.isFinite(b.pctChg))
      .sort((a, b) => (b.pctChg ?? 0) - (a.pctChg ?? 0))
      .slice(0, 10);
  }, [boards]);

  if (topBoards.length === 0) return null;
  const maxAbs = Math.max(
    1.5,
    ...topBoards.map((b) => Math.abs(b.pctChg ?? 0)),
    Math.abs(targetPctChg ?? 0),
  );

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>关联题材共振强弱分布（Top {topBoards.length}，点击切换对标板块）</span>
        <span className="font-mono">
          虚线=本股{' '}
          <strong className={toneClass(targetPctChg)}>{fmtSignedPct(targetPctChg)}</strong>
        </span>
      </div>
      <div className="space-y-1">
        {topBoards.map((b) => {
          const pct = b.pctChg ?? 0;
          const barW = Math.min(48, (Math.abs(pct) / maxAbs) * 48);
          const active = b.boardCode === selectedBoardCode;
          const targetLeftPct =
            targetPctChg !== null && Number.isFinite(targetPctChg)
              ? 50 + Math.max(-48, Math.min(48, (targetPctChg / maxAbs) * 48))
              : null;
          return (
            <button
              key={b.boardCode}
              type="button"
              onClick={() => onSelectBoard(b)}
              className={`grid w-full grid-cols-12 items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors ${
                active
                  ? 'bg-sky-50/90 ring-1 ring-sky-400/70 dark:bg-sky-950/40 dark:ring-sky-600/60'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
            >
              <span className="col-span-4 truncate text-[11px] font-medium text-slate-800 dark:text-slate-200">
                {b.boardName}
              </span>
              <div className="relative col-span-6 h-2.5 rounded bg-slate-100 dark:bg-slate-800">
                <div className="absolute inset-y-0 left-1/2 w-px bg-slate-400/80" />
                {pct >= 0 ? (
                  <div className="absolute inset-y-0.5 left-1/2 rounded-r bg-rose-500/85" style={{ width: `${barW}%` }} />
                ) : (
                  <div className="absolute inset-y-0.5 right-1/2 rounded-l bg-emerald-500/85" style={{ width: `${barW}%` }} />
                )}
                {targetLeftPct !== null && (
                  <div
                    className="absolute -inset-y-0.5 w-0.5 bg-sky-600"
                    style={{ left: `${targetLeftPct}%` }}
                  />
                )}
              </div>
              <span className={`col-span-2 text-right font-mono text-[11px] font-semibold tabular-nums ${toneClass(pct)}`}>
                {fmtSignedPct(pct)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// 9. Peer Ranking Horizontal Comparison Bars (Sector Tab)
// ============================================================================
export const PeerRankingBarChart: React.FC<{
  peers: StockPeerEnrichedRow[];
  sortKey: 'pct' | 'main' | 'turnover' | 'mv';
  targetSymbol: string;
  boardAvgPct: number | null;
  onSelectSymbol: (sym: string) => void;
}> = ({ peers, sortKey, targetSymbol, boardAvgPct, onSelectSymbol }) => {
  const top = peers.slice(0, 10);
  if (top.length === 0) return null;

  const valOf = (p: StockPeerEnrichedRow): number => {
    if (sortKey === 'main') return p.mainNetCny ?? 0;
    if (sortKey === 'turnover') return p.turnoverRatePct ?? 0;
    if (sortKey === 'mv') return p.circMvCny ?? 0;
    return p.pctChg ?? 0;
  };
  const labelOf = (p: StockPeerEnrichedRow): string => {
    if (sortKey === 'main') return fmtYiWan(p.mainNetCny, true);
    if (sortKey === 'turnover') return p.turnoverRatePct !== null ? `${p.turnoverRatePct.toFixed(2)}%` : '—';
    if (sortKey === 'mv') return fmtYiWan(p.circMvCny);
    return fmtSignedPct(p.pctChg);
  };

  const isDiverging = sortKey === 'pct' || sortKey === 'main';
  const maxAbs = Math.max(1e-3, ...top.map((p) => Math.abs(valOf(p))));
  const avgMarkerPct =
    sortKey === 'pct' && boardAvgPct !== null && Number.isFinite(boardAvgPct)
      ? 50 + Math.max(-48, Math.min(48, (boardAvgPct / maxAbs) * 48))
      : null;

  return (
    <div className="space-y-1">
      {top.map((p) => {
        const v = valOf(p);
        const isSelf = p.isTarget || p.symbol === targetSymbol;
        const barW = isDiverging
          ? Math.min(48, (Math.abs(v) / maxAbs) * 48)
          : Math.min(100, (Math.max(0, v) / maxAbs) * 100);
        return (
          <button
            key={p.symbol}
            type="button"
            onClick={() => !isSelf && onSelectSymbol(p.symbol)}
            className={`grid w-full grid-cols-12 items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors ${
              isSelf
                ? 'bg-sky-50/90 font-semibold ring-1 ring-sky-400/70 dark:bg-sky-950/40 dark:ring-sky-600/60'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
            }`}
          >
            <span className={`col-span-3 truncate text-[11px] ${isSelf ? 'text-sky-700 dark:text-sky-300' : 'text-slate-700 dark:text-slate-200'}`}>
              {p.name}
            </span>
            <div className="relative col-span-6 h-2.5 rounded bg-slate-100 dark:bg-slate-800">
              {isDiverging ? (
                <>
                  <div className="absolute inset-y-0 left-1/2 w-px bg-slate-400/70" />
                  {v >= 0 ? (
                    <div
                      className={`absolute inset-y-0.5 left-1/2 rounded-r ${isSelf ? 'bg-sky-600' : 'bg-rose-500/80'}`}
                      style={{ width: `${barW}%` }}
                    />
                  ) : (
                    <div
                      className={`absolute inset-y-0.5 right-1/2 rounded-l ${isSelf ? 'bg-sky-600' : 'bg-emerald-500/80'}`}
                      style={{ width: `${barW}%` }}
                    />
                  )}
                  {avgMarkerPct !== null && (
                    <div className="absolute -inset-y-0.5 w-0.5 bg-amber-500" style={{ left: `${avgMarkerPct}%` }} />
                  )}
                </>
              ) : (
                <div
                  className={`absolute inset-y-0.5 left-0 rounded ${isSelf ? 'bg-sky-600' : 'bg-slate-500/75 dark:bg-slate-400/60'}`}
                  style={{ width: `${barW}%` }}
                />
              )}
            </div>
            <span className={`col-span-3 text-right font-mono text-[11px] tabular-nums ${isDiverging ? toneClass(v) : 'text-slate-600 dark:text-slate-300'}`}>
              {labelOf(p)}
            </span>
          </button>
        );
      })}
    </div>
  );
};

// ============================================================================
// 10. Target 4-Dim Peer Percentile Bars (Sector Tab)
// ============================================================================
export const PeerPercentileBars: React.FC<{
  sectorRelation: StockSectorRelationshipDiagnostic | null;
}> = ({ sectorRelation }) => {
  const metrics = useMemo(() => buildPeerPercentileMetrics(sectorRelation), [sectorRelation]);
  if (!sectorRelation || sectorRelation.peerSampleCount === 0) return null;

  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {metrics.map((m) => (
        <div key={m.id} className="rounded border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">{m.label}分位</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {m.percentile !== null ? `${m.percentile}%` : '—'}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className={`h-full rounded-full ${
                (m.percentile ?? 0) >= 75
                  ? 'bg-rose-500'
                  : (m.percentile ?? 0) >= 40
                    ? 'bg-sky-500'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${m.percentile ?? 0}%` }}
            />
          </div>
          <div className="mt-1 font-mono text-[10px] text-slate-400">
            {m.rank ? `第 ${m.rank} / ${m.total} 名` : '待补齐'}
          </div>
        </div>
      ))}
    </div>
  );
};

// ============================================================================
// 11. 6-Dim Mid-Short Factor Radar Chart (Fundamental Tab)
// ============================================================================
export const FactorRadarChart: React.FC<{
  dimensions: MidShortFactorDimension[];
  activeId: string | null;
  onSelect: (id: string) => void;
}> = ({ dimensions, activeId, onSelect }) => {
  if (dimensions.length < 3) return null;
  const cx = 150;
  const cy = 128;
  const R = 84;
  const n = dimensions.length;

  const angleAt = (i: number) => (-Math.PI / 2) + (i * 2 * Math.PI) / n;
  const ptAt = (i: number, ratio: number) => {
    const a = angleAt(i);
    return { x: cx + Math.cos(a) * R * ratio, y: cy + Math.sin(a) * R * ratio };
  };
  const ringPoly = (ratio: number) =>
    dimensions.map((_, i) => {
      const p = ptAt(i, ratio);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');

  const dataPoly = dimensions
    .map((d, i) => {
      const score = Math.max(0, Math.min(100, d.score ?? 0));
      const p = ptAt(i, score / 100);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 300 256" className="mx-auto h-56 w-full max-w-[300px] select-none">
      {[0.25, 0.5, 0.75, 1].map((r) => (
        <polygon
          key={r}
          points={ringPoly(r)}
          fill="none"
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
          strokeWidth="0.9"
        />
      ))}
      {dimensions.map((d, i) => {
        const end = ptAt(i, 1);
        const lbl = ptAt(i, 1.24);
        const score = Math.max(0, Math.min(100, d.score ?? 0));
        const dp = ptAt(i, score / 100);
        const isActive = activeId === d.id;
        return (
          <g key={d.id} onClick={() => onSelect(d.id)} className="cursor-pointer">
            <line
              x1={cx}
              y1={cy}
              x2={end.x}
              y2={end.y}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800"
              strokeWidth="0.8"
            />
            <text
              x={lbl.x}
              y={lbl.y}
              textAnchor="middle"
              dominantBaseline="middle"
              className={`font-sans text-[10px] ${
                isActive ? 'fill-sky-700 font-bold dark:fill-sky-300' : 'fill-slate-600 dark:fill-slate-300'
              }`}
            >
              {d.name.slice(0, 5)}
            </text>
            <text
              x={lbl.x}
              y={lbl.y + 11}
              textAnchor="middle"
              className="fill-slate-400 font-mono text-[9px]"
            >
              {d.score !== null ? `${Math.round(d.score)}` : '—'}
            </text>
            <circle
              cx={dp.x}
              cy={dp.y}
              r={isActive ? 4.5 : 3}
              fill={isActive ? '#e11d48' : '#0284c7'}
              stroke="#ffffff"
              strokeWidth="1"
            />
          </g>
        );
      })}
      <polygon
        points={dataPoly}
        fill="#0284c7"
        fillOpacity="0.18"
        stroke="#0284c7"
        strokeWidth="1.8"
      />
    </svg>
  );
};

// ============================================================================
// 12. Interactive PIT Financial Statements Trend Chart (Fundamental Tab)
// ============================================================================
export const FinancialTrendChart: React.FC<{
  financials: FinancialStatementRecord[];
}> = ({ financials }) => {
  const [mode, setMode] = useState<'income' | 'margin' | 'cash'>('income');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const ordered = useMemo(() => {
    return [...financials]
      .slice(0, 8)
      .sort((a, b) => a.reportDate.localeCompare(b.reportDate));
  }, [financials]);

  if (ordered.length < 2) return null;

  const W = 680;
  const H = 176;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const groupW = plotW / ordered.length;

  const valA = (f: FinancialStatementRecord) =>
    mode === 'income'
      ? f.totalOperateIncomeCny ?? 0
      : mode === 'margin'
        ? f.grossMarginPct ?? 0
        : f.operatingCashFlowCny ?? 0;
  const valB = (f: FinancialStatementRecord) =>
    mode === 'income'
      ? f.parentNetProfitCny ?? 0
      : mode === 'margin'
        ? f.roePct ?? 0
        : f.freeCashFlowCny ?? 0;

  const allVals = ordered.flatMap((f) => [valA(f), valB(f), 0]);
  const minV = Math.min(...allVals);
  const maxV = Math.max(...allVals);
  const span = Math.max(1e-3, maxV - minV);
  const yAt = (v: number) => padT + ((maxV - v) / span) * plotH;
  const zeroY = yAt(0);
  const active = ordered[hoverIdx !== null && ordered[hoverIdx] ? hoverIdx : ordered.length - 1];

  const meta =
    mode === 'income'
      ? { a: '营业收入', b: '归母净利', fmt: (v: number) => fmtYiWan(v) }
      : mode === 'margin'
        ? { a: '毛利率', b: 'ROE', fmt: (v: number) => `${v.toFixed(1)}%` }
        : { a: '经营现金流', b: '自由现金流', fmt: (v: number) => fmtYiWan(v) };

  return (
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
          <span className="font-sans font-semibold text-slate-800 dark:text-slate-200">{active.reportName}</span>
          <span className="text-sky-600 dark:text-sky-400">{meta.a} {meta.fmt(valA(active))}</span>
          <span className="text-rose-600 dark:text-rose-400">{meta.b} {meta.fmt(valB(active))}</span>
        </div>
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'income', label: '营收与净利' },
              { id: 'margin', label: '毛利率与ROE' },
              { id: 'cash', label: '经营/自由现金流' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium ${
                mode === tab.id
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-44 w-full select-none rounded border border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/60"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} stroke="#94a3b8" strokeWidth="0.8" />
        <text x={padL - 5} y={padT + 8} textAnchor="end" className="fill-slate-400 font-mono text-[8.5px]">
          {meta.fmt(maxV)}
        </text>
        <text x={padL - 5} y={H - padB} textAnchor="end" className="fill-slate-400 font-mono text-[8.5px]">
          {meta.fmt(minV)}
        </text>
        {ordered.map((f, i) => {
          const cx = padL + (i + 0.5) * groupW;
          const bw = Math.min(20, groupW * 0.3);
          const a = valA(f);
          const b = valB(f);
          const aTop = Math.min(yAt(a), zeroY);
          const aH = Math.max(2, Math.abs(yAt(a) - zeroY));
          const bTop = Math.min(yAt(b), zeroY);
          const bH = Math.max(2, Math.abs(yAt(b) - zeroY));
          return (
            <g
              key={`${f.reportDate}-${i}`}
              onMouseEnter={() => setHoverIdx(i)}
              className="cursor-pointer"
            >
              {hoverIdx === i && (
                <rect x={padL + i * groupW + 2} y={padT} width={groupW - 4} height={plotH} fill="#0284c7" fillOpacity="0.06" />
              )}
              <rect x={cx - bw - 1} y={aTop} width={bw} height={aH} fill="#0284c7" fillOpacity="0.82" rx="1" />
              <rect x={cx + 1} y={bTop} width={bw} height={bH} fill={b >= 0 ? '#e11d48' : '#059669'} fillOpacity="0.85" rx="1" />
              <text x={cx} y={H - 7} textAnchor="middle" className="fill-slate-400 font-sans text-[8.5px]">
                {f.reportName.replace(/20(\d{2})/, '$1')}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
