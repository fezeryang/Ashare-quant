import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import type {
  StockIntradayTrendBar,
  StockResearchChartAdjustment,
  StockResearchChartBundle,
  StockResearchChartCandle,
  StockResearchChartPeriod,
} from '../../domain/types';
import { computeStockChartTechnicalSeries } from '../../core/stockResearchEngine';

const PERIOD_OPTIONS: Array<{ id: StockResearchChartPeriod; label: string }> = [
  { id: '1d', label: '分时' },
  { id: '5d', label: '5日' },
  { id: '5m', label: '5分' },
  { id: '15m', label: '15分' },
  { id: '30m', label: '30分' },
  { id: '60m', label: '60分' },
  { id: 'day', label: '日K' },
  { id: 'week', label: '周K' },
  { id: 'month', label: '月K' },
];

const ADJ_OPTIONS: Array<{ id: StockResearchChartAdjustment; label: string }> = [
  { id: 'QFQ', label: '前复权' },
  { id: 'HFQ', label: '后复权' },
  { id: 'NONE', label: '不复权' },
];

type BarWindowPreset = 40 | 80 | 160 | 9999;
type SubIndicatorMode = 'VOL' | 'VOL_MACD' | 'VOL_RSI' | 'VOL_KDJ';

function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(2);
}

function fmtSignedPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtLots(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 10000) return `${(v / 10000).toFixed(2)}万`;
  return Math.round(v).toLocaleString('zh-CN');
}

function fmtCnyShort(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e8) return `${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(abs / 1e4).toFixed(0)}万`;
  return `${abs.toFixed(0)}元`;
}

function priceColor(price: number | null | undefined, ref: number | null | undefined): string {
  if (price === null || price === undefined || ref === null || ref === undefined) {
    return 'text-slate-700 dark:text-slate-200';
  }
  if (price > ref) return 'text-rose-600 dark:text-rose-400';
  if (price < ref) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-700 dark:text-slate-200';
}

function pctTone(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return 'text-slate-700 dark:text-slate-200';
  }
  if (pct > 0) return 'text-rose-600 dark:text-rose-400';
  if (pct < 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-700 dark:text-slate-200';
}

function formatAxisTick(time: string, period: StockResearchChartPeriod): string {
  if (period === '5m' || period === '15m' || period === '30m' || period === '60m') {
    // "2026-12-18 14:30" -> "12-18 14:30"
    return time.length >= 16 ? time.slice(5, 16) : time;
  }
  if (period === 'month') {
    return time.slice(0, 7);
  }
  return time.slice(0, 10);
}

const IntradayMultiDaySvg: React.FC<{
  period: '1d' | '5d';
  trends: StockIntradayTrendBar[];
  prevClose: number | null;
}> = ({ period, trends, prevClose }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
  }, [period, trends.length]);

  const chart = useMemo(() => {
    if (trends.length < 2) return null;
    const base = prevClose && prevClose > 0 ? prevClose : trends[0].price;
    const prices = trends.flatMap((t) =>
      t.vwapPrice !== null ? [t.price, t.vwapPrice] : [t.price],
    );
    const maxDiff = Math.max(0.015 * base, ...prices.map((p) => Math.abs(p - base)));
    const minP = base - maxDiff * 1.08;
    const maxP = base + maxDiff * 1.08;
    const span = Math.max(0.01, maxP - minP);

    const W = 820;
    const H = 292;
    const padL = 54;
    const padR = 52;
    const padT = 16;
    const priceH = 192;
    const volTop = 222;
    const volH = 48;
    const plotW = W - padL - padR;

    const maxSlots = period === '1d' ? Math.max(241, trends.length) : trends.length;
    const xAt = (i: number) => padL + (i / Math.max(1, maxSlots - 1)) * plotW;
    const yAt = (p: number) => padT + ((maxP - p) / span) * priceH;

    // Group day boundaries when in 5d mode
    const dayBlocks: Array<{ label: string; startIdx: number; endIdx: number }> = [];
    if (period === '5d') {
      let currentKey = trends[0].date || trends[0].time.slice(0, 5);
      let startIdx = 0;
      for (let i = 1; i < trends.length; i += 1) {
        const key = trends[i].date || trends[i].time.slice(0, 5);
        if (key !== currentKey) {
          dayBlocks.push({
            label: currentKey.length >= 10 ? currentKey.slice(5, 10) : currentKey,
            startIdx,
            endIdx: i - 1,
          });
          currentKey = key;
          startIdx = i;
        }
      }
      dayBlocks.push({
        label: currentKey.length >= 10 ? currentKey.slice(5, 10) : currentKey,
        startIdx,
        endIdx: trends.length - 1,
      });
    }

    const pricePath = trends
      .map((t, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(t.price).toFixed(1)}`)
      .join(' ');
    const areaPath = `${pricePath} L${xAt(trends.length - 1).toFixed(1)},${(padT + priceH).toFixed(1)} L${xAt(0).toFixed(1)},${(padT + priceH).toFixed(1)} Z`;

    const vwapPts = trends
      .map((t, i) => (t.vwapPrice !== null ? { x: xAt(i), y: yAt(t.vwapPrice) } : null))
      .filter((x): x is { x: number; y: number } => x !== null);
    const vwapPath =
      vwapPts.length >= 2
        ? vwapPts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')
        : '';

    const maxVol = Math.max(1, ...trends.map((t) => t.volumeLots));
    const baseY = yAt(base);
    const last = trends[trends.length - 1];
    const up = last.price >= base;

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
      maxSlots,
      base,
      minP,
      maxP,
      baseY,
      xAt,
      yAt,
      pricePath,
      areaPath,
      vwapPath,
      maxVol,
      up,
      dayBlocks,
    };
  }, [trends, prevClose, period]);

  if (!chart) {
    return (
      <div className="flex h-[292px] items-center justify-center rounded-md border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800 dark:text-slate-500">
        暂无 {period === '5d' ? '5日分时' : '当日分时'} 序列，请点击「刷新」重试
      </div>
    );
  }

  const activeIdx = hoverIdx !== null && trends[hoverIdx] ? hoverIdx : trends.length - 1;
  const activeBar = trends[activeIdx];
  const activeChgPct =
    chart.base > 0 ? ((activeBar.price - chart.base) / chart.base) * 100 : 0;
  const barWidth = Math.max(1, Math.min(2.6, (chart.plotW / chart.maxSlots) * 0.72));

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <span className="text-slate-500 dark:text-slate-400">
            {activeBar.date ? `${activeBar.date} ` : ''}
            {activeBar.time.length > 5 ? activeBar.time.slice(-5) : activeBar.time}
          </span>
          <span className={`font-semibold ${priceColor(activeBar.price, chart.base)}`}>
            价 {fmtPrice(activeBar.price)} ({fmtSignedPct(activeChgPct)})
          </span>
          <span className="text-amber-600 dark:text-amber-400">
            均 {fmtPrice(activeBar.vwapPrice)}
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            量 {fmtLots(activeBar.volumeLots)}手
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-sky-600 dark:bg-sky-400" />
            分时价
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-amber-500" />
            均价 (VWAP)
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${chart.W} ${chart.H}`}
        className="h-[300px] w-full select-none rounded-md border border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/60"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * chart.W;
          const norm = Math.max(0, Math.min(1, (relX - chart.padL) / chart.plotW));
          const approx = Math.round(norm * Math.max(1, chart.maxSlots - 1));
          const clamped = Math.max(0, Math.min(trends.length - 1, approx));
          setHoverIdx(clamped);
        }}
      >
        <defs>
          <linearGradient id={`stock-intraday-fill-${period}`} x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={chart.up ? '#e11d48' : '#059669'}
              stopOpacity="0.18"
            />
            <stop
              offset="100%"
              stopColor={chart.up ? '#e11d48' : '#059669'}
              stopOpacity="0.01"
            />
          </linearGradient>
        </defs>

        {/* Gridlines */}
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
          y1={chart.baseY}
          y2={chart.baseY}
          stroke="currentColor"
          className="text-slate-400 dark:text-slate-600"
          strokeDasharray="3 3"
          strokeWidth="0.9"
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

        {/* 5D Vertical Day Dividers */}
        {period === '5d' &&
          chart.dayBlocks.slice(1).map((blk) => {
            const x = chart.xAt(blk.startIdx);
            return (
              <line
                key={`div-${blk.label}-${blk.startIdx}`}
                x1={x}
                x2={x}
                y1={chart.padT}
                y2={chart.volTop + chart.volH}
                stroke="currentColor"
                className="text-slate-300 dark:text-slate-700"
                strokeDasharray="3 3"
                strokeWidth="0.8"
              />
            );
          })}

        {/* Left Y-axis Price Labels */}
        <text
          x={chart.padL - 5}
          y={chart.padT + 9}
          textAnchor="end"
          className="fill-rose-600 font-mono text-[10px] dark:fill-rose-400"
        >
          {chart.maxP.toFixed(2)}
        </text>
        <text
          x={chart.padL - 5}
          y={chart.baseY + 3}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {chart.base.toFixed(2)}
        </text>
        <text
          x={chart.padL - 5}
          y={chart.padT + chart.priceH}
          textAnchor="end"
          className="fill-emerald-600 font-mono text-[10px] dark:fill-emerald-400"
        >
          {chart.minP.toFixed(2)}
        </text>

        {/* Right Y-axis % Labels */}
        <text
          x={chart.W - chart.padR + 5}
          y={chart.padT + 9}
          className="fill-rose-600 font-mono text-[10px] dark:fill-rose-400"
        >
          +{(((chart.maxP - chart.base) / chart.base) * 100).toFixed(1)}%
        </text>
        <text
          x={chart.W - chart.padR + 5}
          y={chart.baseY + 3}
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          0.0%
        </text>
        <text
          x={chart.W - chart.padR + 5}
          y={chart.padT + chart.priceH}
          className="fill-emerald-600 font-mono text-[10px] dark:fill-emerald-400"
        >
          {(((chart.minP - chart.base) / chart.base) * 100).toFixed(1)}%
        </text>

        {/* Price Fill & Line */}
        <path d={chart.areaPath} fill={`url(#stock-intraday-fill-${period})`} />
        <path d={chart.pricePath} fill="none" stroke="#0284c7" strokeWidth="1.6" />
        {chart.vwapPath && (
          <path d={chart.vwapPath} fill="none" stroke="#d97706" strokeWidth="1.2" />
        )}

        {/* Volume Histogram */}
        {trends.map((bar, i) => {
          const prevP = i > 0 ? trends[i - 1].price : chart.base;
          const isUp = bar.price >= prevP;
          const barH = Math.max(1.5, (bar.volumeLots / chart.maxVol) * chart.volH);
          const x = chart.xAt(i);
          return (
            <rect
              key={`${bar.time}-${i}`}
              x={x - barWidth / 2}
              y={chart.volTop + chart.volH - barH}
              width={barWidth}
              height={barH}
              fill={isUp ? '#e11d48' : '#059669'}
              opacity={0.78}
            />
          );
        })}

        {/* Active Crosshair */}
        <line
          x1={chart.xAt(activeIdx)}
          x2={chart.xAt(activeIdx)}
          y1={chart.padT}
          y2={chart.volTop + chart.volH}
          stroke="#64748b"
          strokeDasharray="2 2"
          strokeWidth="0.9"
        />
        <circle
          cx={chart.xAt(activeIdx)}
          cy={chart.yAt(activeBar.price)}
          r="3.2"
          fill="#0284c7"
          stroke="#ffffff"
          strokeWidth="1"
        />

        {/* Bottom Time Ticks */}
        {period === '1d' ? (
          <>
            <text x={chart.padL} y={chart.H - 4} className="fill-slate-400 font-mono text-[10px]">
              09:30
            </text>
            <text
              x={chart.padL + chart.plotW / 2}
              y={chart.H - 4}
              textAnchor="middle"
              className="fill-slate-400 font-mono text-[10px]"
            >
              11:30 / 13:00
            </text>
            <text
              x={chart.W - chart.padR}
              y={chart.H - 4}
              textAnchor="end"
              className="fill-slate-400 font-mono text-[10px]"
            >
              15:00
            </text>
          </>
        ) : (
          chart.dayBlocks.map((blk) => {
            const centerX = (chart.xAt(blk.startIdx) + chart.xAt(blk.endIdx)) / 2;
            return (
              <text
                key={`lbl-${blk.label}-${blk.startIdx}`}
                x={centerX}
                y={chart.H - 4}
                textAnchor="middle"
                className="fill-slate-400 font-mono text-[10px]"
              >
                {blk.label}
              </text>
            );
          })
        )}
      </svg>
    </div>
  );
};

const KlineCandlesSvg: React.FC<{
  period: StockResearchChartPeriod;
  candles: StockResearchChartCandle[];
  barWindow: BarWindowPreset;
  showMa5: boolean;
  showMa10: boolean;
  showMa20: boolean;
  showMa60: boolean;
  showBoll: boolean;
  showPrimeCost: boolean;
  primeCost20d: number | null;
  subIndicator: SubIndicatorMode;
}> = ({
  period,
  candles,
  barWindow,
  showMa5,
  showMa10,
  showMa20,
  showMa60,
  showBoll,
  showPrimeCost,
  primeCost20d,
  subIndicator,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
  }, [period, candles.length, barWindow]);

  const techFull = useMemo(
    () => computeStockChartTechnicalSeries(candles),
    [candles],
  );

  const chart = useMemo(() => {
    if (candles.length < 2) return null;
    const count = Math.min(candles.length, barWindow);
    const offset = candles.length - count;
    const slice = candles.slice(offset);

    const ma5 = techFull.ma5.slice(offset);
    const ma10 = techFull.ma10.slice(offset);
    const ma20 = techFull.ma20.slice(offset);
    const ma60 = techFull.ma60.slice(offset);
    const bollUpper = techFull.bollUpper.slice(offset);
    const bollMid = techFull.bollMid.slice(offset);
    const bollLower = techFull.bollLower.slice(offset);
    const macdDif = techFull.macdDif.slice(offset);
    const macdDea = techFull.macdDea.slice(offset);
    const macdHist = techFull.macdHist.slice(offset);
    const rsi14 = techFull.rsi14.slice(offset);
    const kdjK = techFull.kdjK.slice(offset);
    const kdjD = techFull.kdjD.slice(offset);
    const kdjJ = techFull.kdjJ.slice(offset);

    const priceValues: number[] = [];
    slice.forEach((c, i) => {
      priceValues.push(c.high, c.low);
      if (showMa5 && ma5[i] !== null) priceValues.push(ma5[i]!);
      if (showMa10 && ma10[i] !== null) priceValues.push(ma10[i]!);
      if (showMa20 && ma20[i] !== null) priceValues.push(ma20[i]!);
      if (showMa60 && ma60[i] !== null) priceValues.push(ma60[i]!);
      if (showBoll) {
        if (bollUpper[i] !== null) priceValues.push(bollUpper[i]!);
        if (bollLower[i] !== null) priceValues.push(bollLower[i]!);
      }
    });
    if (showPrimeCost && period === 'day' && primeCost20d !== null && primeCost20d > 0) {
      priceValues.push(primeCost20d);
    }

    const rawMin = Math.min(...priceValues);
    const rawMax = Math.max(...priceValues);
    const pad = Math.max(0.05, (rawMax - rawMin) * 0.07);
    const minP = rawMin - pad;
    const maxP = rawMax + pad;
    const spanP = Math.max(0.01, maxP - minP);

    const hasSub = subIndicator !== 'VOL';
    const W = 820;
    const H = hasSub ? 348 : 284;
    const padL = 56;
    const padR = 16;
    const padT = 14;
    const priceH = hasSub ? 172 : 188;
    const volTop = padT + priceH + 12;
    const volH = hasSub ? 46 : 54;
    const subTop = volTop + volH + 12;
    const subH = 60;
    const plotW = W - padL - padR;

    const xAt = (i: number) => padL + ((i + 0.5) / slice.length) * plotW;
    const yAt = (p: number) => padT + ((maxP - p) / spanP) * priceH;
    const maxVol = Math.max(1, ...slice.map((c) => c.volumeLots));
    const candleW = Math.max(2, Math.min(11, (plotW / slice.length) * 0.66));

    const buildLinePath = (series: Array<number | null>, yFn: (v: number) => number) => {
      const pts: string[] = [];
      series.forEach((v, i) => {
        if (v === null || !Number.isFinite(v)) return;
        pts.push(`${pts.length === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yFn(v).toFixed(1)}`);
      });
      return pts.join(' ');
    };

    // Sub-pane Y bounds
    let subMin = 0;
    let subMax = 100;
    if (subIndicator === 'VOL_MACD') {
      const macdVals = [...macdDif, ...macdDea, ...macdHist].filter(
        (v): v is number => v !== null && Number.isFinite(v),
      );
      const maxAbs = Math.max(0.05, ...macdVals.map((v) => Math.abs(v)));
      subMin = -maxAbs * 1.1;
      subMax = maxAbs * 1.1;
    } else if (subIndicator === 'VOL_KDJ') {
      const kdjVals = [...kdjK, ...kdjD, ...kdjJ].filter(
        (v): v is number => v !== null && Number.isFinite(v),
      );
      subMin = Math.min(0, ...kdjVals);
      subMax = Math.max(100, ...kdjVals);
    }
    const subSpan = Math.max(0.001, subMax - subMin);
    const subYAt = (v: number) => subTop + ((subMax - v) / subSpan) * subH;

    // 4 clean X-axis tick indices
    const tickIndices = Array.from(
      new Set([
        0,
        Math.floor((slice.length - 1) / 3),
        Math.floor(((slice.length - 1) * 2) / 3),
        slice.length - 1,
      ]),
    ).sort((a, b) => a - b);

    return {
      W,
      H,
      padL,
      padR,
      padT,
      priceH,
      volTop,
      volH,
      subTop,
      subH,
      hasSub,
      plotW,
      minP,
      maxP,
      slice,
      ma5,
      ma10,
      ma20,
      ma60,
      bollUpper,
      bollMid,
      bollLower,
      macdDif,
      macdDea,
      macdHist,
      rsi14,
      kdjK,
      kdjD,
      kdjJ,
      ma5Path: buildLinePath(ma5, yAt),
      ma10Path: buildLinePath(ma10, yAt),
      ma20Path: buildLinePath(ma20, yAt),
      ma60Path: buildLinePath(ma60, yAt),
      bollUpperPath: buildLinePath(bollUpper, yAt),
      bollMidPath: buildLinePath(bollMid, yAt),
      bollLowerPath: buildLinePath(bollLower, yAt),
      macdDifPath: buildLinePath(macdDif, subYAt),
      macdDeaPath: buildLinePath(macdDea, subYAt),
      rsiPath: buildLinePath(rsi14, subYAt),
      kdjKPath: buildLinePath(kdjK, subYAt),
      kdjDPath: buildLinePath(kdjD, subYAt),
      kdjJPath: buildLinePath(kdjJ, subYAt),
      subYAt,
      subMin,
      subMax,
      xAt,
      yAt,
      maxVol,
      candleW,
      tickIndices,
    };
  }, [
    candles,
    techFull,
    barWindow,
    showMa5,
    showMa10,
    showMa20,
    showMa60,
    showBoll,
    showPrimeCost,
    primeCost20d,
    period,
    subIndicator,
  ]);

  if (!chart) {
    return (
      <div className="flex h-[292px] items-center justify-center rounded-md border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800 dark:text-slate-500">
        当前周期暂无可用 K 线数据，请点击「刷新」重试或切换周期
      </div>
    );
  }

  const activeIdx =
    hoverIdx !== null && chart.slice[hoverIdx] ? hoverIdx : chart.slice.length - 1;
  const activeBar = chart.slice[activeIdx];
  const prevBar = activeIdx > 0 ? chart.slice[activeIdx - 1] : null;
  const refClose = prevBar?.close ?? activeBar.open;

  return (
    <div>
      {/* Unified OHLCV + Technical Indicator HUD */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
          <span className="text-slate-500 dark:text-slate-400">{activeBar.time}</span>
          <span className="text-slate-600 dark:text-slate-300">
            开 <strong className={priceColor(activeBar.open, refClose)}>{fmtPrice(activeBar.open)}</strong>
          </span>
          <span className="text-slate-600 dark:text-slate-300">
            高 <strong className={priceColor(activeBar.high, refClose)}>{fmtPrice(activeBar.high)}</strong>
          </span>
          <span className="text-slate-600 dark:text-slate-300">
            低 <strong className={priceColor(activeBar.low, refClose)}>{fmtPrice(activeBar.low)}</strong>
          </span>
          <span className="text-slate-600 dark:text-slate-300">
            收 <strong className={priceColor(activeBar.close, refClose)}>{fmtPrice(activeBar.close)}</strong>{' '}
            <span className={`font-semibold ${pctTone(activeBar.changePct)}`}>
              ({fmtSignedPct(activeBar.changePct)})
            </span>
          </span>
          {activeBar.amplitudePct !== null && (
            <span className="text-slate-500 dark:text-slate-400">
              振幅 {activeBar.amplitudePct.toFixed(2)}%
            </span>
          )}
          <span className="text-slate-500 dark:text-slate-400">
            量 {fmtLots(activeBar.volumeLots)}手
          </span>
          {activeBar.turnoverCny !== null && (
            <span className="text-slate-500 dark:text-slate-400">
              额 {fmtCnyShort(activeBar.turnoverCny)}
            </span>
          )}
          {activeBar.turnoverRatePct !== null && (
            <span className="text-slate-500 dark:text-slate-400">
              换手 {activeBar.turnoverRatePct.toFixed(2)}%
            </span>
          )}
        </div>
      </div>

      {/* Active Overlays & Sub-Pane Readout */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
        <div className="flex flex-wrap items-center gap-3">
          {showMa5 && (
            <span className="text-amber-600 dark:text-amber-400">
              MA5 {fmtPrice(chart.ma5[activeIdx])}
            </span>
          )}
          {showMa10 && (
            <span className="text-purple-600 dark:text-purple-400">
              MA10 {fmtPrice(chart.ma10[activeIdx])}
            </span>
          )}
          {showMa20 && (
            <span className="text-sky-600 dark:text-sky-400">
              MA20 {fmtPrice(chart.ma20[activeIdx])}
            </span>
          )}
          {showMa60 && (
            <span className="text-teal-600 dark:text-teal-400">
              MA60 {fmtPrice(chart.ma60[activeIdx])}
            </span>
          )}
          {showBoll && (
            <span className="text-indigo-600 dark:text-indigo-400">
              BOLL({fmtPrice(chart.bollUpper[activeIdx])}/{fmtPrice(chart.bollMid[activeIdx])}/
              {fmtPrice(chart.bollLower[activeIdx])})
            </span>
          )}
          {showPrimeCost && period === 'day' && primeCost20d !== null && (
            <span className="text-violet-600 dark:text-violet-400">
              20日主力成本 {fmtPrice(primeCost20d)}
            </span>
          )}
        </div>

        {subIndicator === 'VOL_MACD' && (
          <div className="flex items-center gap-2.5">
            <span className="text-amber-600 dark:text-amber-400">
              DIF {chart.macdDif[activeIdx]?.toFixed(2) ?? '—'}
            </span>
            <span className="text-sky-600 dark:text-sky-400">
              DEA {chart.macdDea[activeIdx]?.toFixed(2) ?? '—'}
            </span>
            <span className={pctTone(chart.macdHist[activeIdx])}>
              MACD {chart.macdHist[activeIdx]?.toFixed(2) ?? '—'}
            </span>
          </div>
        )}
        {subIndicator === 'VOL_RSI' && (
          <span className="text-amber-600 dark:text-amber-400">
            RSI(14) {chart.rsi14[activeIdx]?.toFixed(2) ?? '—'}
          </span>
        )}
        {subIndicator === 'VOL_KDJ' && (
          <div className="flex items-center gap-2.5">
            <span className="text-amber-600 dark:text-amber-400">
              K {chart.kdjK[activeIdx]?.toFixed(2) ?? '—'}
            </span>
            <span className="text-sky-600 dark:text-sky-400">
              D {chart.kdjD[activeIdx]?.toFixed(2) ?? '—'}
            </span>
            <span className="text-purple-600 dark:text-purple-400">
              J {chart.kdjJ[activeIdx]?.toFixed(2) ?? '—'}
            </span>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${chart.W} ${chart.H}`}
        className={`${
          chart.hasSub ? 'h-[348px]' : 'h-[288px]'
        } w-full select-none rounded-md border border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/60`}
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * chart.W;
          const norm = Math.max(0, Math.min(1, (relX - chart.padL) / chart.plotW));
          const idx = Math.min(
            chart.slice.length - 1,
            Math.max(0, Math.floor(norm * chart.slice.length)),
          );
          setHoverIdx(idx);
        }}
      >
        {/* Main Price Gridlines */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = chart.padT + ratio * chart.priceH;
          const priceVal = chart.maxP - ratio * (chart.maxP - chart.minP);
          return (
            <g key={`grid-${ratio}`}>
              <line
                x1={chart.padL}
                x2={chart.W - chart.padR}
                y1={y}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="0.6"
                strokeDasharray={ratio === 0 || ratio === 1 ? undefined : '2 3'}
              />
              <text
                x={chart.padL - 5}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 font-mono text-[9.5px]"
              >
                {priceVal.toFixed(2)}
              </text>
            </g>
          );
        })}

        {/* 20D Main Force Cost dashed line */}
        {showPrimeCost &&
          period === 'day' &&
          primeCost20d !== null &&
          primeCost20d >= chart.minP &&
          primeCost20d <= chart.maxP && (
            <line
              x1={chart.padL}
              x2={chart.W - chart.padR}
              y1={chart.yAt(primeCost20d)}
              y2={chart.yAt(primeCost20d)}
              stroke="#8b5cf6"
              strokeDasharray="4 3"
              strokeWidth="1.2"
            />
          )}

        {/* Candles + Volume */}
        {chart.slice.map((b, i) => {
          const x = chart.xAt(i);
          const isUp = b.close >= b.open;
          const color = isUp ? '#e11d48' : '#059669';
          const bodyTop = chart.yAt(Math.max(b.open, b.close));
          const bodyBot = chart.yAt(Math.min(b.open, b.close));
          const bodyH = Math.max(1.5, bodyBot - bodyTop);
          const volH = Math.max(1.5, (b.volumeLots / chart.maxVol) * chart.volH);
          return (
            <g key={`${b.time}-${i}`}>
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
                rx="0.5"
              />
              <rect
                x={x - chart.candleW / 2}
                y={chart.volTop + chart.volH - volH}
                width={chart.candleW}
                height={volH}
                fill={color}
                opacity={0.68}
              />
            </g>
          );
        })}

        {/* Main Overlays */}
        {showBoll && chart.bollUpperPath && (
          <>
            <path
              d={chart.bollUpperPath}
              fill="none"
              stroke="#6366f1"
              strokeWidth="1"
              strokeDasharray="3 2"
            />
            <path d={chart.bollMidPath} fill="none" stroke="#6366f1" strokeWidth="1" />
            <path
              d={chart.bollLowerPath}
              fill="none"
              stroke="#6366f1"
              strokeWidth="1"
              strokeDasharray="3 2"
            />
          </>
        )}
        {showMa60 && chart.ma60Path && (
          <path d={chart.ma60Path} fill="none" stroke="#0d9488" strokeWidth="1.2" />
        )}
        {showMa20 && chart.ma20Path && (
          <path d={chart.ma20Path} fill="none" stroke="#0284c7" strokeWidth="1.3" />
        )}
        {showMa10 && chart.ma10Path && (
          <path d={chart.ma10Path} fill="none" stroke="#9333ea" strokeWidth="1.2" />
        )}
        {showMa5 && chart.ma5Path && (
          <path d={chart.ma5Path} fill="none" stroke="#d97706" strokeWidth="1.3" />
        )}

        {/* Volume label */}
        <text x={chart.padL - 5} y={chart.volTop + 10} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">
          VOL
        </text>

        {/* Sub-pane Indicators */}
        {chart.hasSub && (
          <g>
            <line
              x1={chart.padL}
              x2={chart.W - chart.padR}
              y1={chart.subTop}
              y2={chart.subTop}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800"
              strokeWidth="0.7"
            />
            <line
              x1={chart.padL}
              x2={chart.W - chart.padR}
              y1={chart.subTop + chart.subH}
              y2={chart.subTop + chart.subH}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800"
              strokeWidth="0.7"
            />
            <text
              x={chart.padL - 5}
              y={chart.subTop + 10}
              textAnchor="end"
              className="fill-slate-400 font-mono text-[9px]"
            >
              {subIndicator === 'VOL_MACD'
                ? 'MACD'
                : subIndicator === 'VOL_RSI'
                  ? 'RSI'
                  : 'KDJ'}
            </text>

            {subIndicator === 'VOL_MACD' && (
              <>
                <line
                  x1={chart.padL}
                  x2={chart.W - chart.padR}
                  y1={chart.subYAt(0)}
                  y2={chart.subYAt(0)}
                  stroke="currentColor"
                  className="text-slate-300 dark:text-slate-700"
                  strokeDasharray="2 2"
                  strokeWidth="0.8"
                />
                {chart.macdHist.map((h, i) => {
                  if (h === null) return null;
                  const zeroY = chart.subYAt(0);
                  const valY = chart.subYAt(h);
                  return (
                    <rect
                      key={`macd-${i}`}
                      x={chart.xAt(i) - Math.max(1.2, chart.candleW * 0.4)}
                      y={Math.min(zeroY, valY)}
                      width={Math.max(2, chart.candleW * 0.8)}
                      height={Math.max(1, Math.abs(valY - zeroY))}
                      fill={h >= 0 ? '#e11d48' : '#059669'}
                      opacity={0.75}
                    />
                  );
                })}
                {chart.macdDifPath && (
                  <path d={chart.macdDifPath} fill="none" stroke="#d97706" strokeWidth="1.2" />
                )}
                {chart.macdDeaPath && (
                  <path d={chart.macdDeaPath} fill="none" stroke="#0284c7" strokeWidth="1.2" />
                )}
              </>
            )}

            {subIndicator === 'VOL_RSI' && (
              <>
                {[70, 30].map((lvl) => (
                  <g key={`rsi-${lvl}`}>
                    <line
                      x1={chart.padL}
                      x2={chart.W - chart.padR}
                      y1={chart.subYAt(lvl)}
                      y2={chart.subYAt(lvl)}
                      stroke="currentColor"
                      className="text-slate-300 dark:text-slate-700"
                      strokeDasharray="2 2"
                      strokeWidth="0.7"
                    />
                    <text
                      x={chart.padL - 5}
                      y={chart.subYAt(lvl) + 3}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[8.5px]"
                    >
                      {lvl}
                    </text>
                  </g>
                ))}
                {chart.rsiPath && (
                  <path d={chart.rsiPath} fill="none" stroke="#d97706" strokeWidth="1.4" />
                )}
              </>
            )}

            {subIndicator === 'VOL_KDJ' && (
              <>
                {[80, 20].map((lvl) => (
                  <line
                    key={`kdj-${lvl}`}
                    x1={chart.padL}
                    x2={chart.W - chart.padR}
                    y1={chart.subYAt(lvl)}
                    y2={chart.subYAt(lvl)}
                    stroke="currentColor"
                    className="text-slate-300 dark:text-slate-700"
                    strokeDasharray="2 2"
                    strokeWidth="0.7"
                  />
                ))}
                {chart.kdjKPath && (
                  <path d={chart.kdjKPath} fill="none" stroke="#d97706" strokeWidth="1.2" />
                )}
                {chart.kdjDPath && (
                  <path d={chart.kdjDPath} fill="none" stroke="#0284c7" strokeWidth="1.2" />
                )}
                {chart.kdjJPath && (
                  <path d={chart.kdjJPath} fill="none" stroke="#9333ea" strokeWidth="1.2" />
                )}
              </>
            )}
          </g>
        )}

        {/* Active Crosshair */}
        <line
          x1={chart.xAt(activeIdx)}
          x2={chart.xAt(activeIdx)}
          y1={chart.padT}
          y2={chart.hasSub ? chart.subTop + chart.subH : chart.volTop + chart.volH}
          stroke="#64748b"
          strokeDasharray="2 2"
          strokeWidth="0.9"
        />

        {/* X-Axis Time Ticks */}
        {chart.tickIndices.map((idx, pos) => {
          const x = chart.xAt(idx);
          const anchor =
            pos === 0 ? 'start' : pos === chart.tickIndices.length - 1 ? 'end' : 'middle';
          return (
            <text
              key={`tick-${idx}`}
              x={x}
              y={chart.H - 4}
              textAnchor={anchor}
              className="fill-slate-400 font-mono text-[9.5px]"
            >
              {formatAxisTick(chart.slice[idx].time, period)}
            </text>
          );
        })}
      </svg>
    </div>
  );
};

export interface StockResearchMultiTimeframeChartProps {
  symbol: string;
  tradingStatusLabel?: string;
  eventTime?: string;
  initialTrends: StockIntradayTrendBar[];
  prevClose: number | null;
  primeCost20d?: number | null;
  syncing: boolean;
  onSyncAll: () => void;
}

export const StockResearchMultiTimeframeChart: React.FC<
  StockResearchMultiTimeframeChartProps
> = ({
  symbol,
  tradingStatusLabel,
  eventTime,
  initialTrends,
  prevClose,
  primeCost20d = null,
  syncing,
  onSyncAll,
}) => {
  const [period, setPeriod] = useState<StockResearchChartPeriod>('1d');
  const [adjustment, setAdjustment] = useState<StockResearchChartAdjustment>('QFQ');
  const [barWindow, setBarWindow] = useState<BarWindowPreset>(80);
  const [showMa5, setShowMa5] = useState(true);
  const [showMa10, setShowMa10] = useState(true);
  const [showMa20, setShowMa20] = useState(true);
  const [showMa60, setShowMa60] = useState(false);
  const [showBoll, setShowBoll] = useState(false);
  const [showPrimeCost, setShowPrimeCost] = useState(true);
  const [subIndicator, setSubIndicator] = useState<SubIndicatorMode>('VOL_MACD');

  const cacheRef = useRef<Map<string, StockResearchChartBundle>>(new Map());
  const [chartBundle, setChartBundle] = useState<StockResearchChartBundle | null>(null);
  const [loadingPeriod, setLoadingPeriod] = useState(false);
  const [fetchErr, setFetchErr] = useState<string | null>(null);

  const isIntraday = period === '1d' || period === '5d';

  const loadPeriodChart = useCallback(
    async (
      targetSymbol: string,
      targetPeriod: StockResearchChartPeriod,
      targetAdj: StockResearchChartAdjustment,
      forceRefresh = false,
    ) => {
      const key = `${targetSymbol}:${targetPeriod}:${targetPeriod === '1d' || targetPeriod === '5d' ? 'INTRADAY' : targetAdj}`;
      if (!forceRefresh && cacheRef.current.has(key)) {
        setChartBundle(cacheRef.current.get(key)!);
        setFetchErr(null);
        return;
      }

      setLoadingPeriod(true);
      setFetchErr(null);
      try {
        const res = await fetch(
          `/api/stock-research/chart?symbol=${encodeURIComponent(targetSymbol)}&period=${encodeURIComponent(targetPeriod)}&adj=${encodeURIComponent(targetAdj)}`,
        );
        const json = (await res.json()) as StockResearchChartBundle & { error?: string };
        if (!res.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        cacheRef.current.set(key, json);
        setChartBundle(json);
      } catch (err) {
        setFetchErr(err instanceof Error ? err.message : '加载周期行情失败');
      } finally {
        setLoadingPeriod(false);
      }
    },
    [],
  );

  // Sync / reload when symbol, period, or adjustment changes
  useEffect(() => {
    if (period === '1d') {
      // Populate from workspace micro snapshot first if available, else fetch
      if (initialTrends.length > 0) {
        setChartBundle({
          symbol,
          period: '1d',
          adjustment: 'QFQ',
          mode: 'INTRADAY',
          prevClose,
          source: '工作台实时分时与均价序列',
          dataOrigin: 'REAL_PUBLIC_PROBE',
          intradayTrends: initialTrends,
          candles: [],
          fetchedAt: new Date().toISOString(),
        });
        setFetchErr(null);
        return;
      }
    }
    void loadPeriodChart(symbol, period, adjustment, false);
  }, [symbol, period, adjustment, initialTrends, prevClose, loadPeriodChart]);

  const handleRefreshActive = () => {
    if (period === '1d') {
      onSyncAll();
    }
    void loadPeriodChart(symbol, period, adjustment, true);
  };

  const activeTrends =
    period === '1d'
      ? chartBundle?.symbol === symbol && chartBundle?.period === '1d' && chartBundle.intradayTrends.length > 0
        ? chartBundle.intradayTrends
        : initialTrends
      : chartBundle?.symbol === symbol && chartBundle?.period === '5d'
        ? chartBundle.intradayTrends
        : [];

  const activeCandles =
    !isIntraday && chartBundle?.symbol === symbol && chartBundle?.period === period
      ? chartBundle.candles
      : [];

  const activePrevClose =
    period === '1d'
      ? prevClose ?? (chartBundle?.symbol === symbol ? chartBundle.prevClose : null) ?? null
      : (chartBundle?.symbol === symbol ? chartBundle?.prevClose : null) ?? null;

  return (
    <div>
      {/* Header Row: Title + Source Meta + Refresh */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            多周期实盘行情与量价技术图
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tradingStatusLabel ?? '实盘走势'}
            {eventTime ? ` · ${eventTime}` : ''}
            {chartBundle?.source ? ` · ${chartBundle.source}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefreshActive}
          disabled={loadingPeriod || syncing}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingPeriod || syncing ? 'animate-spin' : ''}`} />
          <span>刷新当前周期</span>
        </button>
      </div>

      {/* Primary Timeframe Segmented Switcher */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-y border-slate-100 py-2 dark:border-slate-800">
        <div
          role="tablist"
          aria-label="K线与分时周期切换"
          className="flex flex-wrap items-center gap-1"
        >
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPeriod(opt.id)}
                className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-sky-600'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {!isIntraday && (
          <div className="flex items-center gap-1">
            {ADJ_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAdjustment(opt.id)}
                className={`whitespace-nowrap shrink-0 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  adjustment === opt.id
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* K-Line Overlays + Window + Sub-Indicator Controls */}
      {!isIntraday && (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-400">主图均线：</span>
            <button
              type="button"
              onClick={() => setShowMa5((v) => !v)}
              className={`rounded border px-1.5 py-0.5 font-mono ${
                showMa5
                  ? 'border-amber-400 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              MA5
            </button>
            <button
              type="button"
              onClick={() => setShowMa10((v) => !v)}
              className={`rounded border px-1.5 py-0.5 font-mono ${
                showMa10
                  ? 'border-purple-400 bg-purple-50 text-purple-700 dark:border-purple-700 dark:bg-purple-950/40 dark:text-purple-300'
                  : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              MA10
            </button>
            <button
              type="button"
              onClick={() => setShowMa20((v) => !v)}
              className={`rounded border px-1.5 py-0.5 font-mono ${
                showMa20
                  ? 'border-sky-400 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                  : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              MA20
            </button>
            <button
              type="button"
              onClick={() => setShowMa60((v) => !v)}
              className={`rounded border px-1.5 py-0.5 font-mono ${
                showMa60
                  ? 'border-teal-400 bg-teal-50 text-teal-700 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-300'
                  : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              MA60
            </button>
            <button
              type="button"
              onClick={() => setShowBoll((v) => !v)}
              className={`rounded border px-1.5 py-0.5 font-mono ${
                showBoll
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              BOLL
            </button>
            {period === 'day' && primeCost20d !== null && (
              <button
                type="button"
                onClick={() => setShowPrimeCost((v) => !v)}
                className={`rounded border px-1.5 py-0.5 ${
                  showPrimeCost
                    ? 'border-violet-400 bg-violet-50 text-violet-700 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-300'
                    : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                }`}
              >
                主力成本
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 40, label: '40根' },
                  { id: 80, label: '80根' },
                  { id: 160, label: '160根' },
                  { id: 9999, label: '全部' },
                ] as const
              ).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setBarWindow(w.id)}
                  className={`rounded px-1.5 py-0.5 font-mono ${
                    barWindow === w.id
                      ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>

            <div className="h-3 w-px bg-slate-200 dark:bg-slate-700" />

            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'VOL', label: '成交量' },
                  { id: 'VOL_MACD', label: 'MACD' },
                  { id: 'VOL_RSI', label: 'RSI' },
                  { id: 'VOL_KDJ', label: 'KDJ' },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSubIndicator(sub.id)}
                  className={`rounded px-1.5 py-0.5 font-mono ${
                    subIndicator === sub.id
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {fetchErr && (
        <div className="mb-2 rounded border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
          {fetchErr}
        </div>
      )}

      {chartBundle?.note && (
        <div className="mb-2 rounded border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
          {chartBundle.note}
        </div>
      )}

      {/* Main Chart Body with Clean Loading State */}
      <div className="relative">
        {loadingPeriod &&
        ((isIntraday && activeTrends.length < 2) ||
          (!isIntraday && activeCandles.length < 2)) ? (
          <div className="flex h-[300px] items-center justify-center rounded-md border border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" />
              <span>正在加载 {PERIOD_OPTIONS.find((p) => p.id === period)?.label} 实盘行情...</span>
            </div>
          </div>
        ) : (
          <>
            {loadingPeriod && (
              <div className="absolute inset-0 z-10 flex items-center justify-center rounded-md bg-white/70 backdrop-blur-[1px] dark:bg-slate-950/70">
                <div className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" />
                  <span>正在刷新 {PERIOD_OPTIONS.find((p) => p.id === period)?.label} 实盘行情...</span>
                </div>
              </div>
            )}

            {isIntraday ? (
              <IntradayMultiDaySvg
                period={period}
                trends={activeTrends}
                prevClose={activePrevClose}
              />
            ) : (
              <KlineCandlesSvg
                period={period}
                candles={activeCandles}
                barWindow={barWindow}
                showMa5={showMa5}
                showMa10={showMa10}
                showMa20={showMa20}
                showMa60={showMa60}
                showBoll={showBoll}
                showPrimeCost={showPrimeCost}
                primeCost20d={primeCost20d}
                subIndicator={subIndicator}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};
