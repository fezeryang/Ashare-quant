import React, { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowDownUp, Layers } from 'lucide-react';
import type {
  StockCapitalHorizonSummary,
  StockOrderBookLevel,
  StockResearchMicroSnapshot,
  TradingHorizon,
} from '../../domain/types';
import {
  CapitalHorizonCompareChart,
  OrderbookDepthChart,
} from './StockResearchCharts';
import { StockResearchMultiTimeframeChart } from './StockResearchMultiTimeframeChart';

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

function fmtCnyYiWan(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = signed ? (v > 0 ? '+' : v < 0 ? '-' : '') : v < 0 ? '-' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(abs >= 1e6 ? 0 : 1)}万`;
  return `${sign}${abs.toFixed(0)}元`;
}

function fmtShares(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(1)}万`;
  return `${Math.round(v)}`;
}

function priceColor(price: number | null, prevClose: number | null): string {
  if (price === null || prevClose === null) return 'text-slate-700 dark:text-slate-200';
  if (price > prevClose) return 'text-rose-600 dark:text-rose-400';
  if (price < prevClose) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-700 dark:text-slate-200';
}

export interface StockResearchMicroTabProps {
  symbol: string;
  micro: StockResearchMicroSnapshot | null;
  capitalHorizons: StockCapitalHorizonSummary[];
  primeCost20d?: number | null;
  tradingHorizon?: TradingHorizon;
  syncing: boolean;
  onSync: () => void;
}

export const StockResearchMicroTab: React.FC<StockResearchMicroTabProps> = ({
  symbol,
  micro,
  capitalHorizons,
  primeCost20d = null,
  tradingHorizon,
  syncing,
  onSync,
}) => {
  const [selectedHorizon, setSelectedHorizon] = useState<'1D' | '3D' | '5D' | '10D'>('1D');

  useEffect(() => {
    if (!tradingHorizon) return;
    if (tradingHorizon === 'ULTRA_SHORT') setSelectedHorizon('1D');
    else if (tradingHorizon === 'SHORT') setSelectedHorizon('5D');
    else setSelectedHorizon('10D');
  }, [tradingHorizon]);

  const book = micro?.orderBook ?? null;
  const prevClose = book?.prevClose ?? null;

  const activeCapital =
    capitalHorizons.find((h) => h.horizon === selectedHorizon) ?? capitalHorizons[0] ?? null;

  const maxOrderLots = useMemo(() => {
    if (!book) return 1;
    const all = [...book.asks, ...book.bids]
      .map((l) => l.volumeLots ?? 0)
      .filter((v) => Number.isFinite(v));
    return Math.max(1, ...all);
  }, [book]);

  const asksTopDown: StockOrderBookLevel[] = useMemo(() => {
    if (!book) return [];
    return [...book.asks].sort((a, b) => b.level - a.level);
  }, [book]);

  const bidsTopDown: StockOrderBookLevel[] = useMemo(() => {
    if (!book) return [];
    return [...book.bids].sort((a, b) => a.level - b.level);
  }, [book]);

  const outerInnerTotal =
    book && book.outerVolumeLots !== null && book.innerVolumeLots !== null
      ? Math.max(1, book.outerVolumeLots + book.innerVolumeLots)
      : null;
  const outerPct =
    outerInnerTotal && book?.outerVolumeLots !== null && book?.outerVolumeLots !== undefined
      ? Math.round((book.outerVolumeLots / outerInnerTotal) * 100)
      : 50;

  const intradayDiag = useMemo(() => {
    if (!book || book.lastPrice === null) {
      return { vwapDevPct: null, highPullbackPct: null, outerRatioPct: null };
    }
    const vwapDevPct =
      book.avgPrice !== null && book.avgPrice > 0
        ? ((book.lastPrice - book.avgPrice) / book.avgPrice) * 100
        : null;
    const highPullbackPct =
      book.highPrice !== null && book.highPrice > 0
        ? ((book.highPrice - book.lastPrice) / book.highPrice) * 100
        : null;
    const outerRatioPct =
      outerInnerTotal && book.outerVolumeLots !== null && book.outerVolumeLots !== undefined
        ? (book.outerVolumeLots / outerInnerTotal) * 100
        : null;
    return { vwapDevPct, highPullbackPct, outerRatioPct };
  }, [book, outerInnerTotal]);

  const latestTicks = useMemo(() => {
    return [...(micro?.tickPrints ?? [])].reverse();
  }, [micro?.tickPrints]);

  const tickLargeStats = useMemo(() => {
    const ticks = micro?.tickPrints ?? [];
    let buyCount = 0;
    let sellCount = 0;
    let buyLots = 0;
    let sellLots = 0;
    for (const t of ticks) {
      if (t.volumeLots >= 50) {
        if (t.side === 'BUY') {
          buyCount += 1;
          buyLots += t.volumeLots;
        } else if (t.side === 'SELL') {
          sellCount += 1;
          sellLots += t.volumeLots;
        }
      }
    }
    return {
      totalTicks: ticks.length,
      buyCount,
      sellCount,
      buyLots,
      sellLots,
    };
  }, [micro?.tickPrints]);

  const tierFlows = useMemo(() => {
    if (!activeCapital) return [];
    const items = [
      { label: '净超大单', value: activeCapital.superLargeNetCny },
      { label: '净大单', value: activeCapital.largeNetCny },
      { label: '净中单', value: activeCapital.mediumNetCny },
      { label: '净小单', value: activeCapital.smallNetCny },
    ];
    const maxAbs = Math.max(
      1,
      ...items.map((i) => Math.abs(i.value ?? 0)),
    );
    return items.map((i) => ({
      ...i,
      widthPct: i.value !== null ? Math.max(4, Math.round((Math.abs(i.value) / maxAbs) * 100)) : 0,
    }));
  }, [activeCapital]);

  return (
    <div className="space-y-4">
      {/* Row 1: Multi-Timeframe Chart (8 cols) + 5-Level Order Book (4 cols) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-8">
          <StockResearchMultiTimeframeChart
            symbol={symbol}
            tradingStatusLabel={book?.tradingStatusLabel}
            eventTime={book?.eventTime}
            initialTrends={micro?.intradayTrends ?? []}
            prevClose={book?.prevClose ?? null}
            primeCost20d={primeCost20d}
            syncing={syncing}
            onSyncAll={onSync}
          />
          <div className="mt-3 grid grid-cols-3 gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono text-xs tabular-nums dark:border-slate-800 dark:bg-slate-950/60">
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">均价偏离度</div>
              <div
                className={`mt-0.5 font-semibold ${
                  (intradayDiag.vwapDevPct ?? 0) > 2.5
                    ? 'text-amber-600 dark:text-amber-400'
                    : (intradayDiag.vwapDevPct ?? 0) >= 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {fmtSignedPct(intradayDiag.vwapDevPct)}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">距日内高点回落</div>
              <div
                className={`mt-0.5 font-semibold ${
                  (intradayDiag.highPullbackPct ?? 0) >= 3
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {intradayDiag.highPullbackPct !== null
                  ? `-${intradayDiag.highPullbackPct.toFixed(2)}%`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">外盘主动买比</div>
              <div
                className={`mt-0.5 font-semibold ${
                  (intradayDiag.outerRatioPct ?? 50) >= 52
                    ? 'text-rose-600 dark:text-rose-400'
                    : (intradayDiag.outerRatioPct ?? 50) < 46
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {intradayDiag.outerRatioPct !== null
                  ? `${intradayDiag.outerRatioPct.toFixed(1)}%`
                  : '—'}
              </div>
            </div>
          </div>
        </section>

        {/* 5-Level Order Book */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4">
          <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              五档实时盘口与委比
            </h3>
            <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
              {book?.tradingStatusLabel ?? '待同步'}
            </span>
          </div>

          {!book ? (
            <div className="py-12 text-center text-xs text-slate-400">
              暂无实时五档盘口数据，请点击「一键同步全维数据」拉取实盘买卖五档。
            </div>
          ) : (
            <div className="space-y-2.5 text-xs">
              {/* Entrust Ratio & Diff */}
              <div className="grid grid-cols-2 gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono tabular-nums dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">委比</span>
                  <span
                    className={`font-semibold ${
                      (book.entrustRatioPct ?? 0) >= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {fmtSignedPct(book.entrustRatioPct)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">委差</span>
                  <span
                    className={`font-semibold ${
                      (book.entrustDiffLots ?? 0) >= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {book.entrustDiffLots !== null
                      ? `${book.entrustDiffLots > 0 ? '+' : ''}${book.entrustDiffLots}`
                      : '—'}
                  </span>
                </div>
              </div>

              {/* Ask 5 -> Ask 1 */}
              <div className="space-y-1">
                {asksTopDown.map((lvl) => {
                  const pct = lvl.volumeLots ? Math.min(100, Math.round((lvl.volumeLots / maxOrderLots) * 100)) : 0;
                  return (
                    <div
                      key={`ask-${lvl.level}`}
                      className="relative flex items-center justify-between rounded px-2 py-1 font-mono text-xs tabular-nums"
                    >
                      <div
                        className="pointer-events-none absolute inset-y-0 right-0 rounded bg-emerald-500/12 dark:bg-emerald-500/15"
                        style={{ width: `${pct}%` }}
                      />
                      <span className="relative text-slate-500 dark:text-slate-400">卖{lvl.level}</span>
                      <span className={`relative font-semibold ${priceColor(lvl.price, prevClose)}`}>
                        {fmtPrice(lvl.price)}
                      </span>
                      <span className="relative min-w-[68px] text-right text-slate-700 dark:text-slate-200">
                        {lvl.volumeLots !== null ? lvl.volumeLots.toLocaleString('zh-CN') : '—'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Mid-book reference strip */}
              <div className="flex items-center justify-between border-y border-slate-200 py-1.5 font-mono text-[11px] tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <span>
                  涨停 <strong className="text-rose-600 dark:text-rose-400">{fmtPrice(book.limitUpPrice)}</strong>
                </span>
                <span>
                  均价 <strong className="text-amber-600 dark:text-amber-400">{fmtPrice(book.avgPrice)}</strong>
                </span>
                <span>
                  跌停 <strong className="text-emerald-600 dark:text-emerald-400">{fmtPrice(book.limitDownPrice)}</strong>
                </span>
              </div>

              {/* Bid 1 -> Bid 5 */}
              <div className="space-y-1">
                {bidsTopDown.map((lvl) => {
                  const pct = lvl.volumeLots ? Math.min(100, Math.round((lvl.volumeLots / maxOrderLots) * 100)) : 0;
                  return (
                    <div
                      key={`bid-${lvl.level}`}
                      className="relative flex items-center justify-between rounded px-2 py-1 font-mono text-xs tabular-nums"
                    >
                      <div
                        className="pointer-events-none absolute inset-y-0 right-0 rounded bg-rose-500/12 dark:bg-rose-500/15"
                        style={{ width: `${pct}%` }}
                      />
                      <span className="relative text-slate-500 dark:text-slate-400">买{lvl.level}</span>
                      <span className={`relative font-semibold ${priceColor(lvl.price, prevClose)}`}>
                        {fmtPrice(lvl.price)}
                      </span>
                      <span className="relative min-w-[68px] text-right text-slate-700 dark:text-slate-200">
                        {lvl.volumeLots !== null ? lvl.volumeLots.toLocaleString('zh-CN') : '—'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Outer / Inner Vol Contrast */}
              <div className="pt-1">
                <div className="mb-1 flex items-center justify-between font-mono text-[11px] tabular-nums">
                  <span className="text-rose-600 dark:text-rose-400">
                    外盘 {fmtLots(book.outerVolumeLots)}手
                  </span>
                  <span className="text-slate-400">主动买卖比</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    内盘 {fmtLots(book.innerVolumeLots)}手
                  </span>
                </div>
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div className="bg-rose-500" style={{ width: `${outerPct}%` }} />
                  <div className="bg-emerald-500" style={{ width: `${100 - outerPct}%` }} />
                </div>
              </div>

              {/* Cumulative Depth Staircase SVG Chart */}
              <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
                <OrderbookDepthChart book={book} />
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Row 2: Valuation & Share Capital Grid (4) + Tick Prints (4) + Multi-Horizon Tiered Capital Flows (4) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Micro Quote + Valuation Grid */}
        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-4 lg:col-span-4">
          <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Layers className="h-4 w-4 text-slate-500" />
              <span>量价估值与股本明细</span>
            </h3>
            <span className="font-mono text-[11px] text-slate-400">实时快照</span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs font-mono tabular-nums">
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">最新</span>
              <span className={`font-semibold ${priceColor(book?.lastPrice ?? null, prevClose)}`}>
                {fmtPrice(book?.lastPrice)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">均价</span>
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                {fmtPrice(book?.avgPrice)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">涨幅</span>
              <span
                className={`font-semibold ${
                  (book?.changePct ?? 0) > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : (book?.changePct ?? 0) < 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                {fmtSignedPct(book?.changePct)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">涨跌</span>
              <span className={priceColor(book?.lastPrice ?? null, prevClose)}>
                {book?.changeAmt !== null && book?.changeAmt !== undefined
                  ? `${book.changeAmt > 0 ? '+' : ''}${book.changeAmt.toFixed(2)}`
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">总手</span>
              <span className="text-slate-800 dark:text-slate-100">{fmtLots(book?.volumeLots)}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">金额</span>
              <span className="text-slate-800 dark:text-slate-100">{fmtCnyYiWan(book?.turnoverCny)}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">换手</span>
              <span className="text-slate-800 dark:text-slate-100">
                {book?.turnoverRatePct !== null && book?.turnoverRatePct !== undefined
                  ? `${book.turnoverRatePct.toFixed(2)}%`
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">量比</span>
              <span className="text-slate-800 dark:text-slate-100">
                {book?.volumeRatio !== null && book?.volumeRatio !== undefined
                  ? book.volumeRatio.toFixed(2)
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">最高</span>
              <span className={priceColor(book?.highPrice ?? null, prevClose)}>
                {fmtPrice(book?.highPrice)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">最低</span>
              <span className={priceColor(book?.lowPrice ?? null, prevClose)}>
                {fmtPrice(book?.lowPrice)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">今开</span>
              <span className={priceColor(book?.openPrice ?? null, prevClose)}>
                {fmtPrice(book?.openPrice)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">昨收</span>
              <span className="text-slate-700 dark:text-slate-200">{fmtPrice(book?.prevClose)}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">涨停</span>
              <span className="text-rose-600 dark:text-rose-400">{fmtPrice(book?.limitUpPrice)}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">跌停</span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {fmtPrice(book?.limitDownPrice)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">净资产</span>
              <span className="text-slate-800 dark:text-slate-100">{fmtPrice(book?.bvpsCny)}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">ROE</span>
              <span className="text-slate-800 dark:text-slate-100">
                {book?.roePct !== null && book?.roePct !== undefined ? `${book.roePct.toFixed(2)}%` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">收益(EPS)</span>
              <span className="text-slate-800 dark:text-slate-100">
                {book?.epsCny !== null && book?.epsCny !== undefined ? book.epsCny.toFixed(3) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">PE(动)</span>
              <span className="text-slate-800 dark:text-slate-100">
                {book?.peDynamic !== null && book?.peDynamic !== undefined ? book.peDynamic.toFixed(1) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">PE(TTM)</span>
              <span className="text-slate-800 dark:text-slate-100">
                {book?.peTtm !== null && book?.peTtm !== undefined ? book.peTtm.toFixed(1) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">市净率 PB</span>
              <span className="text-slate-800 dark:text-slate-100">
                {book?.pb !== null && book?.pb !== undefined ? book.pb.toFixed(2) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">总股本</span>
              <span className="text-slate-800 dark:text-slate-100">{fmtShares(book?.totalShares)}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">总市值</span>
              <span className="text-slate-800 dark:text-slate-100">{fmtCnyYiWan(book?.totalMvCny)}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">流通股</span>
              <span className="text-slate-800 dark:text-slate-100">{fmtShares(book?.floatShares)}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-sans whitespace-nowrap text-slate-500">流通值</span>
              <span className="text-slate-800 dark:text-slate-100">{fmtCnyYiWan(book?.circMvCny)}</span>
            </div>
          </div>
        </section>

        {/* Tick-by-tick Prints */}
        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-4 lg:col-span-4">
          <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Activity className="h-4 w-4 text-slate-500" />
              <span>逐笔成交明细（分笔）</span>
            </h3>
            <span className="font-mono text-[11px] text-slate-400">
              {latestTicks.length > 0 ? `最新 ${latestTicks.length} 笔` : '待同步'}
            </span>
          </div>
          {latestTicks.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              暂无实时分笔记录
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 font-mono text-[11px] tabular-nums dark:border-slate-800 dark:bg-slate-950/60">
                <span className="font-sans text-slate-500 dark:text-slate-400">
                  ≥50手大单统计 ({tickLargeStats.totalTicks}笔)
                </span>
                <div className="flex items-center gap-3">
                  <span className="text-rose-600 dark:text-rose-400">
                    主买 {tickLargeStats.buyCount}笔/{fmtLots(tickLargeStats.buyLots)}手
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    主卖 {tickLargeStats.sellCount}笔/{fmtLots(tickLargeStats.sellLots)}手
                  </span>
                </div>
              </div>
              <div className="max-h-64 overflow-y-auto">
              <table className="w-full border-collapse text-left font-mono text-xs tabular-nums">
                <thead className="sticky top-0 bg-white text-[11px] text-slate-400 dark:bg-slate-900">
                  <tr>
                    <th className="py-1 font-medium">时间</th>
                    <th className="py-1 font-medium text-right">成交价</th>
                    <th className="py-1 font-medium text-right">现手</th>
                    <th className="py-1 font-medium text-right">笔数</th>
                    <th className="py-1 font-medium text-right">性质</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {latestTicks.map((t, idx) => (
                    <tr key={`${t.time}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-1 text-slate-500 dark:text-slate-400">{t.time}</td>
                      <td className={`py-1 text-right font-semibold ${priceColor(t.price, prevClose)}`}>
                        {fmtPrice(t.price)}
                      </td>
                      <td className="py-1 text-right text-slate-800 dark:text-slate-200">
                        {t.volumeLots}
                      </td>
                      <td className="py-1 text-right text-slate-500">
                        {t.orderCount ?? '—'}
                      </td>
                      <td
                        className={`py-1 text-right font-semibold ${
                          t.side === 'BUY'
                            ? 'text-rose-600 dark:text-rose-400'
                            : t.side === 'SELL'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {t.side === 'BUY' ? 'B 买' : t.side === 'SELL' ? 'S 卖' : '— 平'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </div>
          )}
        </section>

        {/* Multi-Horizon Tiered Capital Flow */}
        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-4 lg:col-span-4">
          <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ArrowDownUp className="h-4 w-4 text-slate-500" />
              <span>分档资金流向</span>
            </h3>
            <div className="flex items-center gap-1">
              {capitalHorizons.map((h) => (
                <button
                  key={h.horizon}
                  type="button"
                  onClick={() => setSelectedHorizon(h.horizon)}
                  className={`min-h-[30px] rounded px-2 py-0.5 text-xs font-medium transition-colors sm:min-h-0 sm:text-[11px] ${
                    selectedHorizon === h.horizon
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>
          </div>

          {!activeCapital || activeCapital.tradingDaysCount === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              暂无近 {selectedHorizon} 主力/分档资金流水，请先同步全维数据。
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <CapitalHorizonCompareChart
                capitalHorizons={capitalHorizons}
                selectedHorizon={selectedHorizon}
                onSelectHorizon={setSelectedHorizon}
              />

              <div className="flex items-baseline justify-between rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono tabular-nums dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <span className="text-slate-500">{activeCapital.label}主力净流入</span>
                  <div
                    className={`mt-0.5 text-base font-bold ${
                      (activeCapital.mainNetCny ?? 0) >= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {fmtCnyYiWan(activeCapital.mainNetCny, true)}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-slate-500">净占比 / 样本排名</span>
                  <div className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                    {fmtSignedPct(activeCapital.mainNetRatioPct)}
                    {activeCapital.rankInSample && activeCapital.sampleTotal
                      ? ` · 第${activeCapital.rankInSample}/${activeCapital.sampleTotal}名`
                      : ''}
                  </div>
                </div>
              </div>

              {/* SuperLarge / Large / Medium / Small Bars */}
              <div className="space-y-1.5 font-mono tabular-nums">
                {tierFlows.map((item) => {
                  const pos = (item.value ?? 0) >= 0;
                  return (
                    <div key={item.label} className="grid grid-cols-12 items-center gap-2">
                      <span className="col-span-3 text-slate-500 dark:text-slate-400">{item.label}</span>
                      <div className="col-span-5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${pos ? 'bg-rose-500' : 'bg-emerald-500'}`}
                          style={{ width: `${item.widthPct}%` }}
                        />
                      </div>
                      <span
                        className={`col-span-4 text-right font-semibold ${
                          pos ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {fmtCnyYiWan(item.value, true)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* 4-Horizon Summary Compact Table */}
              <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
                <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
                  <thead className="text-slate-400">
                    <tr>
                      <th className="py-1 font-medium">周期</th>
                      <th className="py-1 text-right font-medium">主力净额</th>
                      <th className="py-1 text-right font-medium">净占比</th>
                      <th className="py-1 text-right font-medium">两融净买</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {capitalHorizons.map((h) => (
                      <tr key={h.horizon}>
                        <td className="py-1 font-sans text-slate-700 dark:text-slate-300">
                          {h.label} ({h.tradingDaysCount}D)
                        </td>
                        <td
                          className={`py-1 text-right font-semibold ${
                            (h.mainNetCny ?? 0) >= 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {fmtCnyYiWan(h.mainNetCny, true)}
                        </td>
                        <td className="py-1 text-right text-slate-600 dark:text-slate-300">
                          {fmtSignedPct(h.mainNetRatioPct)}
                        </td>
                        <td className="py-1 text-right text-slate-600 dark:text-slate-300">
                          {fmtCnyYiWan(h.marginNetBuyCny, true)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
