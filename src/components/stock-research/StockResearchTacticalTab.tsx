import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Compass,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type {
  DailyBar,
  StockFullDiagnosisSnapshot,
  StockMidShortTacticalProfile,
  StockPortfolioHoldingContext,
  StockTechnicalIndicators,
  TradingHorizon,
} from '../../domain/types';
import {
  CumulativeCapitalScissorsChart,
  CyclePhaseStepper,
  MultiHorizonReturnBars,
  OscillatorGaugeTracks,
  PriceAxisLadderChart,
} from './StockResearchCharts';

function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(2);
}

function fmtSignedPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtCnyYiWan(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = signed ? (v > 0 ? '+' : v < 0 ? '-' : '') : v < 0 ? '-' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(abs >= 1e6 ? 0 : 1)}万`;
  return `${sign}${abs.toFixed(0)}元`;
}

function pctTone(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'text-slate-600 dark:text-slate-300';
  if (v > 0) return 'text-rose-600 dark:text-rose-400';
  if (v < 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-600 dark:text-slate-300';
}

const DailySwingMaChart: React.FC<{
  bars: DailyBar[];
  primeCost20d: number | null;
}> = ({ bars, primeCost20d }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chart = useMemo(() => {
    const valid = [...bars]
      .filter((b) => Number.isFinite(b.close) && b.close > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (valid.length < 5) return null;

    const ma5All = valid.map((_, i) => {
      if (i < 4) return null;
      let s = 0;
      for (let j = i - 4; j <= i; j += 1) s += valid[j].close;
      return s / 5;
    });
    const ma20All = valid.map((_, i) => {
      if (i < 19) return null;
      let s = 0;
      for (let j = i - 19; j <= i; j += 1) s += valid[j].close;
      return s / 20;
    });

    const displayCount = Math.min(35, valid.length);
    const offset = valid.length - displayCount;
    const slice = valid.slice(offset);
    const ma5 = ma5All.slice(offset);
    const ma20 = ma20All.slice(offset);

    const allPrices = slice.flatMap((b, i) => {
      const vals = [b.high, b.low];
      if (ma5[i] !== null) vals.push(ma5[i]!);
      if (ma20[i] !== null) vals.push(ma20[i]!);
      return vals;
    });
    if (primeCost20d !== null && primeCost20d > 0) allPrices.push(primeCost20d);

    const rawMin = Math.min(...allPrices);
    const rawMax = Math.max(...allPrices);
    const pad = Math.max(0.05, (rawMax - rawMin) * 0.08);
    const minP = rawMin - pad;
    const maxP = rawMax + pad;
    const spanP = Math.max(0.01, maxP - minP);

    const W = 640;
    const H = 200;
    const padL = 48;
    const padR = 14;
    const padT = 12;
    const priceH = 126;
    const volTop = 148;
    const volH = 34;
    const plotW = W - padL - padR;

    const xAt = (i: number) =>
      padL + ((i + 0.5) / Math.max(1, slice.length)) * plotW;
    const yAt = (p: number) => padT + ((maxP - p) / spanP) * priceH;
    const maxVol = Math.max(1, ...slice.map((b) => b.volumeLots));
    const candleW = Math.max(3, Math.min(10, (plotW / slice.length) * 0.62));

    const buildLinePath = (series: Array<number | null>) => {
      const pts: string[] = [];
      series.forEach((v, i) => {
        if (v === null) return;
        pts.push(`${pts.length === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
      });
      return pts.join(' ');
    };

    return {
      W,
      H,
      padL,
      padR,
      padT,
      priceH,
      volTop,
      volH,
      plotW,
      minP,
      maxP,
      slice,
      ma5,
      ma20,
      ma5Path: buildLinePath(ma5),
      ma20Path: buildLinePath(ma20),
      xAt,
      yAt,
      maxVol,
      candleW,
    };
  }, [bars, primeCost20d]);

  if (!chart) {
    return (
      <div className="flex h-48 items-center justify-center rounded-md border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
        近 30 日前复权 K 线暂缺，点击「一键同步全维数据」拉取真实日线计算均线与波段位置。
      </div>
    );
  }

  const activeIdx = hoverIdx !== null && chart.slice[hoverIdx] ? hoverIdx : chart.slice.length - 1;
  const activeBar = chart.slice[activeIdx];
  const prevBar = activeIdx > 0 ? chart.slice[activeIdx - 1] : null;
  const dayChg = prevBar && prevBar.close > 0 ? ((activeBar.close - prevBar.close) / prevBar.close) * 100 : null;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <span className="text-slate-500 dark:text-slate-400">{activeBar.date}</span>
          <span className={`font-semibold ${pctTone(dayChg)}`}>
            收 {fmtPrice(activeBar.close)} ({fmtSignedPct(dayChg)})
          </span>
          <span className="text-amber-600 dark:text-amber-400">
            MA5 {fmtPrice(chart.ma5[activeIdx])}
          </span>
          <span className="text-sky-600 dark:text-sky-400">
            MA20 {fmtPrice(chart.ma20[activeIdx])}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-amber-500" />
            MA5
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-sky-500" />
            MA20
          </span>
          {primeCost20d !== null && (
            <span className="inline-flex items-center gap-1">
              <span className="h-0.5 w-3 border-t border-dashed border-violet-500" />
              主力成本
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${chart.W} ${chart.H}`}
        className="h-48 w-full select-none rounded-md border border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/60 sm:h-52"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * chart.W;
          const norm = Math.max(0, Math.min(1, (relX - chart.padL) / chart.plotW));
          const idx = Math.min(chart.slice.length - 1, Math.max(0, Math.floor(norm * chart.slice.length)));
          setHoverIdx(idx);
        }}
      >
        {/* Horizontal grid */}
        <line
          x1={chart.padL}
          x2={chart.W - chart.padR}
          y1={chart.padT}
          y2={chart.padT}
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
          strokeWidth="0.7"
        />
        <line
          x1={chart.padL}
          x2={chart.W - chart.padR}
          y1={chart.padT + chart.priceH}
          y2={chart.padT + chart.priceH}
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
          strokeWidth="0.7"
        />
        <text x={chart.padL - 4} y={chart.padT + 9} textAnchor="end" className="fill-slate-400 font-mono text-[9.5px]">
          {chart.maxP.toFixed(2)}
        </text>
        <text
          x={chart.padL - 4}
          y={chart.padT + chart.priceH}
          textAnchor="end"
          className="fill-slate-400 font-mono text-[9.5px]"
        >
          {chart.minP.toFixed(2)}
        </text>

        {/* 20D Main Force Cost dashed line */}
        {primeCost20d !== null && primeCost20d >= chart.minP && primeCost20d <= chart.maxP && (
          <line
            x1={chart.padL}
            x2={chart.W - chart.padR}
            y1={chart.yAt(primeCost20d)}
            y2={chart.yAt(primeCost20d)}
            stroke="#8b5cf6"
            strokeDasharray="4 3"
            strokeWidth="1.1"
          />
        )}

        {/* Candles + Volume */}
        {chart.slice.map((b, i) => {
          const x = chart.xAt(i);
          const up = b.close >= b.open;
          const color = up ? '#e11d48' : '#059669';
          const bodyTop = chart.yAt(Math.max(b.open, b.close));
          const bodyBot = chart.yAt(Math.min(b.open, b.close));
          const bodyH = Math.max(1.5, bodyBot - bodyTop);
          const volH = Math.max(1.5, (b.volumeLots / chart.maxVol) * chart.volH);
          return (
            <g key={b.date}>
              <line
                x1={x}
                x2={x}
                y1={chart.yAt(b.high)}
                y2={chart.yAt(b.low)}
                stroke={color}
                strokeWidth="1"
              />
              <rect
                x={x - chart.candleW / 2}
                y={bodyTop}
                width={chart.candleW}
                height={bodyH}
                fill={color}
                opacity={i === activeIdx ? 1 : 0.85}
              />
              <rect
                x={x - chart.candleW / 2}
                y={chart.volTop + chart.volH - volH}
                width={chart.candleW}
                height={volH}
                fill={color}
                opacity={i === activeIdx ? 0.9 : 0.55}
              />
            </g>
          );
        })}

        {/* MA lines */}
        {chart.ma20Path && (
          <path d={chart.ma20Path} fill="none" stroke="#0284c7" strokeWidth="1.3" />
        )}
        {chart.ma5Path && (
          <path d={chart.ma5Path} fill="none" stroke="#d97706" strokeWidth="1.3" />
        )}

        {/* Crosshair */}
        <line
          x1={chart.xAt(activeIdx)}
          x2={chart.xAt(activeIdx)}
          y1={chart.padT}
          y2={chart.volTop + chart.volH}
          stroke="#64748b"
          strokeDasharray="2 2"
          strokeWidth="0.8"
        />

        <text x={chart.padL} y={chart.H - 3} className="fill-slate-400 font-mono text-[9.5px]">
          {chart.slice[0].date}
        </text>
        <text
          x={chart.W - chart.padR}
          y={chart.H - 3}
          textAnchor="end"
          className="fill-slate-400 font-mono text-[9.5px]"
        >
          {chart.slice[chart.slice.length - 1].date}
        </text>
      </svg>
    </div>
  );
};

const InsideOutsideCapitalChart: React.FC<{
  series: StockMidShortTacticalProfile['insideOutside']['dailySeries'];
}> = ({ series }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-md border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
        暂无近 10 日分档主力与散户资金流水，点击「一键同步全维数据」拉取实盘每日资金拆解。
      </div>
    );
  }

  const maxAbs = Math.max(
    1e5,
    ...series.flatMap((d) => [Math.abs(d.mainNetCny), Math.abs(d.retailNetCny)]),
  );
  const W = 560;
  const H = 190;
  const padL = 48;
  const padR = 14;
  const padT = 14;
  const padB = 22;
  const midY = padT + (H - padT - padB) / 2;
  const halfH = (H - padT - padB) / 2 - 4;
  const plotW = W - padL - padR;
  const groupW = plotW / series.length;
  const barW = Math.max(6, Math.min(14, groupW * 0.32));

  const active = series[hoverIdx !== null && series[hoverIdx] ? hoverIdx : series.length - 1];

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <span className="text-slate-500">{active.date}</span>
          <span className={`font-semibold ${pctTone(active.mainNetCny)}`}>
            主力 {fmtCnyYiWan(active.mainNetCny, true)}
          </span>
          <span className={`font-semibold ${pctTone(active.retailNetCny)}`}>
            中小单 {fmtCnyYiWan(active.retailNetCny, true)}
          </span>
          {active.marginNetBuyCny !== null && (
            <span className={pctTone(active.marginNetBuyCny)}>
              两融净买 {fmtCnyYiWan(active.marginNetBuyCny, true)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-rose-500" />
            主力净流
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-sky-500" />
            中小单净流
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-44 w-full select-none rounded-md border border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/60 sm:h-48"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line x1={padL} x2={W - padR} y1={midY} y2={midY} stroke="#94a3b8" strokeWidth="0.9" />
        <text x={padL - 4} y={padT + 8} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">
          +{fmtCnyYiWan(maxAbs)}
        </text>
        <text x={padL - 4} y={H - padB} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">
          -{fmtCnyYiWan(maxAbs)}
        </text>

        {series.map((d, idx) => {
          const cx = padL + (idx + 0.5) * groupW;
          const mainH = Math.max(2, (Math.abs(d.mainNetCny) / maxAbs) * halfH);
          const retailH = Math.max(2, (Math.abs(d.retailNetCny) / maxAbs) * halfH);
          const mainY = d.mainNetCny >= 0 ? midY - mainH : midY;
          const retailY = d.retailNetCny >= 0 ? midY - retailH : midY;

          return (
            <g
              key={d.date}
              onMouseEnter={() => setHoverIdx(idx)}
              className="cursor-pointer"
            >
              <rect
                x={cx - barW - 1}
                y={mainY}
                width={barW}
                height={mainH}
                fill={d.mainNetCny >= 0 ? '#e11d48' : '#059669'}
                opacity={hoverIdx === idx ? 1 : 0.85}
                rx="1"
              />
              <rect
                x={cx + 1}
                y={retailY}
                width={barW}
                height={retailH}
                fill="#0284c7"
                opacity={hoverIdx === idx ? 0.95 : 0.6}
                rx="1"
              />
              {(idx === 0 || idx === series.length - 1 || series.length <= 6 || idx % 2 === 0) && (
                <text
                  x={cx}
                  y={H - 6}
                  textAnchor="middle"
                  className="fill-slate-400 font-mono text-[8.5px]"
                >
                  {d.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export interface StockResearchTacticalTabProps {
  symbol: string;
  tactical: StockMidShortTacticalProfile;
  technicals: StockTechnicalIndicators | null;
  diagnosis: StockFullDiagnosisSnapshot;
  dailyBars: DailyBar[];
  portfolioHolding: StockPortfolioHoldingContext | null;
  tradingHorizon?: TradingHorizon;
  syncing: boolean;
  onSync: () => void;
}

export const StockResearchTacticalTab: React.FC<StockResearchTacticalTabProps> = ({
  tactical,
  technicals,
  dailyBars,
  portfolioHolding,
  tradingHorizon,
  syncing,
  onSync,
}) => {
  const triggeredTraps = tactical.traps.filter((t) => t.triggered);
  const io = tactical.insideOutside;

  const phaseStyle = useMemo(() => {
    switch (tactical.cyclePhase) {
      case 'BREAKOUT_START':
      case 'UPTREND_HOLD':
        return 'border-rose-300 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200';
      case 'HIGH_DIVERGENCE':
        return 'border-amber-300 bg-amber-50/75 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200';
      case 'DOWNTREND_WEAK':
      case 'OVERSOLD_REBOUND':
        return 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200';
      default:
        return 'border-slate-200 bg-slate-50/70 text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100';
    }
  }, [tactical.cyclePhase]);

  return (
    <div className="space-y-4">
      {/* Row 1: Mid-Short Cycle State + Multi-Horizon Returns + Sync CTA */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Compass className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>中短期交易周期定性与实战纪律中枢</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              基于前复权日线 ({dailyBars.length} 日)、多日分档主力资金、两融杠杆与实盘 T+1 约束计算 · 截至 {tactical.asOfDate ?? '待同步'}
            </p>
          </div>
          <button
            type="button"
            onClick={onSync}
            disabled={syncing}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>补齐 K 线与场内外资金</span>
          </button>
        </div>

        <div className="mb-3">
          <CyclePhaseStepper activePhase={tactical.cyclePhase} />
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className={`rounded-md border p-3.5 lg:col-span-6 ${phaseStyle}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium opacity-80">当前中短期周期状态</span>
              <span className="font-mono text-xs font-semibold">
                避坑预警 {triggeredTraps.length} 项触发
              </span>
            </div>
            <div className="mt-1 text-base font-bold">{tactical.cycleLabel}</div>
            <p className="mt-1.5 text-xs leading-relaxed opacity-90">{tactical.cycleSummary}</p>
            <div className="mt-2.5 border-t border-current/15 pt-2 text-xs font-medium">
              实盘应对姿态：{tactical.executionStance}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:col-span-6">
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">5日 / 10日累计</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                <span className={pctTone(tactical.ret5dPct)}>{fmtSignedPct(tactical.ret5dPct)}</span>
                <span className="mx-1 text-slate-400">/</span>
                <span className={pctTone(tactical.ret10dPct)}>{fmtSignedPct(tactical.ret10dPct)}</span>
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">20日 / 60日累计</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                <span className={pctTone(tactical.ret20dPct)}>{fmtSignedPct(tactical.ret20dPct)}</span>
                <span className="mx-1 text-slate-400">/</span>
                <span className={pctTone(tactical.ret60dPct)}>{fmtSignedPct(tactical.ret60dPct)}</span>
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">20日区间分位 / 回撤</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {technicals?.posIn20dRangePct !== null && technicals?.posIn20dRangePct !== undefined
                  ? `${technicals.posIn20dRangePct.toFixed(0)}%`
                  : '—'}
                <span className="mx-1 text-slate-400">/</span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {fmtSignedPct(tactical.maxDrawdown20dPct)}
                </span>
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">MA5 / MA20 乖离率</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                <span className={pctTone(tactical.biasMa5Pct)}>{fmtSignedPct(tactical.biasMa5Pct)}</span>
                <span className="mx-1 text-slate-400">/</span>
                <span className={pctTone(tactical.biasMa20Pct)}>{fmtSignedPct(tactical.biasMa20Pct)}</span>
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">ATR(14) 波动 / 参考止损</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {technicals?.atrPct !== null && technicals?.atrPct !== undefined
                  ? `${technicals.atrPct.toFixed(2)}%`
                  : '—'}
                <span className="mx-1 text-slate-400">/</span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {fmtPrice(tactical.suggestedStopLossPrice)}
                </span>
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">盘口现价 vs 20日主力成本</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                <span className="text-slate-900 dark:text-slate-100">{fmtPrice(io.primeCost20d)}</span>
                <span className="mx-1 text-slate-400">·</span>
                <span className={pctTone(io.priceVsPrimeCostPct)}>
                  {fmtSignedPct(io.priceVsPrimeCostPct)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-3 rounded-md border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
          <MultiHorizonReturnBars tactical={tactical} tradingHorizon={tradingHorizon} />
        </div>
      </section>

      {/* Row 2: Real-World Trading Traps Checklist */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <span>真实交易高频踩坑硬核检表（6 项实盘纪律检查）</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              覆盖日内追高偏离、均线过热乖离、主力派发散户接盘、放量滞涨破位、左侧接飞刀及 T+1 仓位约束
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
            触发 {triggeredTraps.length} / {tactical.traps.length}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {tactical.traps.map((trap) => (
            <div
              key={trap.id}
              className={`rounded-md border p-3 text-xs ${
                trap.triggered && trap.severity === 'HIGH'
                  ? 'border-rose-300 bg-rose-50/75 dark:border-rose-900/60 dark:bg-rose-950/30'
                  : trap.triggered
                    ? 'border-amber-300 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/25'
                    : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  {trap.triggered ? (
                    <AlertTriangle
                      className={`h-3.5 w-3.5 shrink-0 ${
                        trap.severity === 'HIGH' ? 'text-rose-600' : 'text-amber-600'
                      }`}
                    />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <span>{trap.title}</span>
                </div>
                <span
                  className={`shrink-0 font-mono text-[11px] font-semibold ${
                    trap.triggered && trap.severity === 'HIGH'
                      ? 'text-rose-700 dark:text-rose-400'
                      : trap.triggered
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {trap.triggered ? '触发警惕' : '正常通过'}
                </span>
              </div>
              <div className="mt-1.5 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                {trap.metricLabel}
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {trap.detail}
              </p>
              <div className="mt-1.5 border-t border-slate-200/70 pt-1.5 font-medium text-slate-800 dark:border-slate-800 dark:text-slate-200">
                应对：{trap.actionAdvice}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Row 3: Multi-Indicator Resonance & 30D Chart (7) + Tactical Price Ladder (5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <TrendingUp className="h-4 w-4 text-slate-500" />
              <span>中短期多指标共振与近 35 日波段均线走势</span>
            </h3>
            <span className="font-mono text-xs text-slate-500">{tactical.maAlignmentLabel}</span>
          </div>

          <DailySwingMaChart bars={dailyBars} primeCost20d={io.primeCost20d} />

          <div className="mt-3">
            <OscillatorGaugeTracks technicals={technicals} tactical={tactical} />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">均线束 (MA5 / 10 / 20 / 60)</div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-800 dark:text-slate-200">
                {fmtPrice(technicals?.ma5)} / {fmtPrice(technicals?.ma10)} / {fmtPrice(technicals?.ma20)} /{' '}
                {fmtPrice(technicals?.ma60)}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">MACD (12,26,9)</div>
              <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {technicals?.macdSignal ?? '样本不足'}
              </div>
              <div className="font-mono text-[10.5px] tabular-nums text-slate-500">
                DIF {technicals?.macdDif?.toFixed(2) ?? '—'} · DEA {technicals?.macdDea?.toFixed(2) ?? '—'}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">KDJ (9,3,3)</div>
              <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {tactical.kdjSignal}
              </div>
              <div className="font-mono text-[10.5px] tabular-nums text-slate-500">
                K {technicals?.kdjK?.toFixed(1) ?? '—'} · D {technicals?.kdjD?.toFixed(1) ?? '—'} · J{' '}
                {technicals?.kdjJ?.toFixed(1) ?? '—'}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">RSI(14) 强弱动能</div>
              <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {tactical.rsiSignal}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">BOLL(20,2) 带宽与位置</div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-800 dark:text-slate-200">
                上 {fmtPrice(tactical.bollUpper)} / 下 {fmtPrice(tactical.bollLower)}
              </div>
              <div className="font-mono text-[10.5px] tabular-nums text-slate-500">
                带宽 {tactical.bollWidthPct !== null ? `${tactical.bollWidthPct.toFixed(1)}%` : '—'} · 轨位{' '}
                {tactical.bollPositionPct !== null ? `${tactical.bollPositionPct.toFixed(0)}%` : '—'}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">20日筹码 VWAP / 60日</div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-800 dark:text-slate-200">
                {fmtPrice(technicals?.vwap20)} ({fmtSignedPct(technicals?.priceVsVwap20Pct)})
              </div>
              <div className="font-mono text-[10.5px] tabular-nums text-slate-500">
                60日成本 {fmtPrice(technicals?.vwap60)}
              </div>
            </div>
          </div>
        </section>

        {/* Tactical Price Ladder */}
        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Activity className="h-4 w-4 text-slate-500" />
              <span>实盘支撑压力与止损价位梯子</span>
            </h3>
            <span className="text-[11px] text-slate-400">距现价%</span>
          </div>

          {tactical.tacticalLevels.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              暂无足够日线计算支撑压力价位，请先同步 K 线。
            </div>
          ) : (
            <div>
              <PriceAxisLadderChart levels={tactical.tacticalLevels} />
              <div className="space-y-1.5 font-mono text-xs tabular-nums">
              {tactical.tacticalLevels.map((lv) => {
                const isCurrent = lv.kind === 'CURRENT';
                const rowTone =
                  lv.kind === 'CURRENT'
                    ? 'border-sky-300 bg-sky-50 font-semibold text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200'
                    : lv.kind === 'STOP'
                      ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : lv.kind === 'RESISTANCE'
                        ? 'border-rose-200/70 bg-rose-50/40 text-slate-800 dark:border-rose-900/40 dark:bg-rose-950/15 dark:text-slate-200'
                        : 'border-slate-200 bg-slate-50/60 text-slate-800 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200';
                return (
                  <div
                    key={`${lv.kind}-${lv.label}-${lv.price}`}
                    className={`flex items-center justify-between rounded border px-3 py-1.5 ${rowTone}`}
                  >
                    <span className="font-sans text-xs">{lv.label}</span>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold">{lv.price.toFixed(2)}</span>
                      <span className={`min-w-[60px] text-right ${isCurrent ? 'text-sky-700 dark:text-sky-300' : pctTone(lv.distancePct)}`}>
                        {isCurrent ? '现价锚' : fmtSignedPct(lv.distancePct)}
                      </span>
                    </div>
                  </div>
                );
              })}
              </div>
            </div>
          )}

          {portfolioHolding && (
            <div className="mt-3 rounded-md border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                当前账户持仓成本对比
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                成本 {fmtPrice(portfolioHolding.avgCostCny)} · 持仓{' '}
                {portfolioHolding.heldShares.toLocaleString('zh-CN')} 股（可卖{' '}
                {portfolioHolding.sellableShares.toLocaleString('zh-CN')}）· 浮盈{' '}
                <strong className={pctTone(portfolioHolding.unrealizedPnlPct)}>
                  {fmtSignedPct(portfolioHolding.unrealizedPnlPct)}
                </strong>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Row 4: Inside vs Outside Capital Judgment */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ArrowDownUp className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>场内主力机构 vs 场外散户与两融增量深度观测</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              结合多日超大/大单 vs 中小单剪刀差、20日主力成本盈亏垫、两融净买斜率、外盘主动买比与全市场增量水位
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
            博弈判定：{io.regimeLabel}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-slate-100">
                <span>筹码流向结构定性</span>
                <span className="font-mono tabular-nums">
                  {io.consecutiveMainInflowDays > 0
                    ? `主力连买 ${io.consecutiveMainInflowDays} 天`
                    : io.consecutiveMainInflowDays < 0
                      ? `主力连卖 ${Math.abs(io.consecutiveMainInflowDays)} 天`
                      : '连买/卖持平'}
                </span>
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {io.regimeSummary}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums">
              <div className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
                <div className="font-sans text-[11px] text-slate-500">5日主力 vs 5日中小单</div>
                <div className="mt-1 font-semibold">
                  <span className={pctTone(io.main5dCny)}>{fmtCnyYiWan(io.main5dCny, true)}</span>
                  <span className="mx-1 text-slate-400">/</span>
                  <span className={pctTone(io.retail5dCny)}>{fmtCnyYiWan(io.retail5dCny, true)}</span>
                </div>
                <div className="mt-0.5 text-[10.5px] text-slate-500">
                  剪刀差 {fmtCnyYiWan(io.scissors5dCny, true)}
                </div>
              </div>
              <div className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
                <div className="font-sans text-[11px] text-slate-500">10日主力 vs 10日中小单</div>
                <div className="mt-1 font-semibold">
                  <span className={pctTone(io.main10dCny)}>{fmtCnyYiWan(io.main10dCny, true)}</span>
                  <span className="mx-1 text-slate-400">/</span>
                  <span className={pctTone(io.retail10dCny)}>{fmtCnyYiWan(io.retail10dCny, true)}</span>
                </div>
                <div className="mt-0.5 text-[10.5px] text-slate-500">
                  剪刀差 {fmtCnyYiWan(io.scissors10dCny, true)}
                </div>
              </div>
              <div className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
                <div className="font-sans text-[11px] text-slate-500">场外两融杠杆 ({io.marginTrendLabel})</div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  5日净买 <span className={pctTone(io.marginNetBuy5dCny)}>{fmtCnyYiWan(io.marginNetBuy5dCny, true)}</span>
                </div>
                <div className="mt-0.5 text-[10.5px] text-slate-500">
                  余额 {fmtCnyYiWan(io.marginBalanceCny)}
                </div>
              </div>
              <div className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
                <div className="font-sans text-[11px] text-slate-500">盘口外盘主动比 / 机构度</div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  外盘 {io.outerBuyRatioPct !== null ? `${io.outerBuyRatioPct.toFixed(1)}%` : '—'}
                </div>
                <div className="mt-0.5 text-[10.5px] text-slate-500">
                  机构参与 {io.orgParticipatePct !== null ? `${io.orgParticipatePct.toFixed(1)}%` : '大盘待同步'}
                </div>
              </div>
            </div>

            <div className="rounded border border-slate-200 bg-slate-50/50 px-3 py-2 text-[11.5px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
              大盘场外增量水位：5日相对量比{' '}
              <strong className="font-mono">
                {io.marketVolumeRatio5d !== null ? `${io.marketVolumeRatio5d.toFixed(2)}x` : '待同步大盘与板块'}
              </strong>
              {' · '}全市场主力今日{' '}
              <strong className={`font-mono ${pctTone(io.marketMainNetCny)}`}>
                {fmtCnyYiWan(io.marketMainNetCny, true)}
              </strong>
            </div>
          </div>

          <div className="lg:col-span-7">
            <InsideOutsideCapitalChart series={io.dailySeries} />
            <CumulativeCapitalScissorsChart series={io.dailySeries} />
          </div>
        </div>
      </section>
    </div>
  );
};
