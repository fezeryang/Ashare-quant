import type {
  DailyBar,
  FinancialStatementRecord,
  SectorStructureItem,
} from '../domain/types.ts';

export type ChartZoomPreset = '1M' | '3M' | '6M' | '1Y' | 'ALL';

export interface MacdPoint {
  time: string;
  dif: number;
  dea: number;
  hist: number;
}

export interface RsiPoint {
  time: string;
  value: number;
}

export interface KdjPoint {
  time: string;
  k: number;
  d: number;
  j: number;
}

export interface LogicalRangeBounds {
  from: number;
  to: number;
}

export interface DcfCorridorRef {
  lowPrice: number | null;
  basePrice: number | null;
  highPrice: number | null;
}

export interface PitValuationBandPoint {
  date: string;
  close: number;
  reportDate: string | null;
  reportName: string | null;
  disclosedDate: string | null;
  impliedPe: number | null;
  impliedPb: number | null;
  peLowBandPrice: number | null;
  peMidBandPrice: number | null;
  peHighBandPrice: number | null;
  pbMidBandPrice: number | null;
  dcfLowPrice: number | null;
  dcfBasePrice: number | null;
  dcfHighPrice: number | null;
}

export interface PitValuationBandResult {
  points: PitValuationBandPoint[];
  hasPeBand: boolean;
  hasPbBand: boolean;
  hasDcfBand: boolean;
  peStats: {
    mean: number;
    std: number;
    min: number;
    max: number;
    latest: number;
    percentile: number;
  } | null;
  pbStats: {
    mean: number;
    std: number;
    min: number;
    max: number;
    latest: number;
    percentile: number;
  } | null;
  pitStatementCount: number;
  methodologyNote: string;
}

export interface BacktestAlignedPoint {
  date: string;
  strategyNetNav: number;
  strategyGrossNav: number;
  benchmarkNav: number;
  drawdownPct: number;
  benchmarkDrawdownPct: number;
  excessReturnPct: number;
  turnoverPct: number;
}

export type SectorHeatmapMetric = 'DAILY_CHG' | 'THREE_DAY' | 'ADVANCE_RATIO';
export type SectorHeatmapFilter = 'ALL' | 'TOP20_TURNOVER' | 'LEADING_RISE' | 'LEADING_FALL';

export interface SectorHeatmapTile {
  industry: string;
  regimeState: SectorStructureItem['regimeState'];
  regimeCategory: SectorStructureItem['regimeCategory'];
  avgPctChg: number;
  threeDayAvgPctChg: number | null;
  advancingPct: number;
  totalTurnoverCny: number;
  stockCount: number;
  limitUpCount: number;
  limitDownCount: number;
  metricValue: number;
  /** Normalized intensity in [-1, 1] where >0 is bullish/hot and <0 is bearish/cold */
  intensity: number;
  /** Relative column span weight (1 or 2) based on turnover share */
  colSpan: 1 | 2;
  topGainerName: string | null;
  topGainerPct: number | null;
  topLoserName: string | null;
  topLoserPct: number | null;
}

function sortBarsAsc(bars: readonly DailyBar[]): DailyBar[] {
  return [...bars]
    .filter((b) => Number.isFinite(b.close) && b.close > 0 && Boolean(b.date))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function round3(n: number): number {
  return Number(n.toFixed(3));
}

/**
 * Deterministic MACD (12, 26, 9) using standard exponential smoothing.
 * Histogram follows A-share convention: 2 * (DIF - DEA).
 */
export function computeMacdSeries(
  bars: readonly DailyBar[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MacdPoint[] {
  const sorted = sortBarsAsc(bars);
  if (sorted.length < 2) return [];

  const kFast = 2 / (fastPeriod + 1);
  const kSlow = 2 / (slowPeriod + 1);
  const kSig = 2 / (signalPeriod + 1);

  let emaFast = sorted[0].close;
  let emaSlow = sorted[0].close;
  let dea = 0;

  const out: MacdPoint[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const close = sorted[i].close;
    if (i > 0) {
      emaFast = close * kFast + emaFast * (1 - kFast);
      emaSlow = close * kSlow + emaSlow * (1 - kSlow);
    }
    const dif = emaFast - emaSlow;
    dea = i === 0 ? dif : dif * kSig + dea * (1 - kSig);
    const hist = 2 * (dif - dea);
    out.push({
      time: sorted[i].date,
      dif: round3(dif),
      dea: round3(dea),
      hist: round3(hist),
    });
  }
  return out;
}

/**
 * Wilder-smoothed RSI series (default period = 14).
 */
export function computeRsiSeries(bars: readonly DailyBar[], period = 14): RsiPoint[] {
  const sorted = sortBarsAsc(bars);
  if (period < 2 || sorted.length <= period) return [];

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = sorted[i].close - sorted[i - 1].close;
    if (delta > 0) gainSum += delta;
    else lossSum += Math.abs(delta);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const out: RsiPoint[] = [];
  const toRsi = (g: number, l: number) => {
    if (l === 0) return g === 0 ? 50 : 100;
    const rs = g / l;
    return 100 - 100 / (1 + rs);
  };

  out.push({
    time: sorted[period].date,
    value: round2(toRsi(avgGain, avgLoss)),
  });

  for (let i = period + 1; i < sorted.length; i++) {
    const delta = sorted[i].close - sorted[i - 1].close;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out.push({
      time: sorted[i].date,
      value: round2(toRsi(avgGain, avgLoss)),
    });
  }
  return out;
}

/**
 * Standard A-share KDJ (9, 3, 3) indicator series.
 */
export function computeKdjSeries(bars: readonly DailyBar[], period = 9): KdjPoint[] {
  const sorted = sortBarsAsc(bars);
  if (period < 2 || sorted.length < period) return [];

  let prevK = 50;
  let prevD = 50;
  const out: KdjPoint[] = [];

  for (let i = period - 1; i < sorted.length; i++) {
    let lowN = Infinity;
    let highN = -Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      if (sorted[j].low < lowN) lowN = sorted[j].low;
      if (sorted[j].high > highN) highN = sorted[j].high;
    }
    const span = highN - lowN;
    const rsv = span > 1e-9 ? ((sorted[i].close - lowN) / span) * 100 : 50;
    const k = (2 / 3) * prevK + (1 / 3) * rsv;
    const d = (2 / 3) * prevD + (1 / 3) * k;
    const jVal = 3 * k - 2 * d;
    prevK = k;
    prevD = d;
    out.push({
      time: sorted[i].date,
      k: round2(k),
      d: round2(d),
      j: round2(jVal),
    });
  }
  return out;
}

/**
 * Compute Lightweight Charts logical index range for standard time-range zoom presets.
 * Assumes ~22 trading bars per month in daily mode; falls back safely when bar count is smaller.
 */
export function computeZoomLogicalRange(
  totalBars: number,
  preset: ChartZoomPreset,
  barsPerMonth = 22,
): LogicalRangeBounds {
  if (totalBars <= 1) return { from: 0, to: Math.max(0, totalBars - 1) };
  const lastIdx = totalBars - 1;
  if (preset === 'ALL') {
    return { from: 0, to: lastIdx + 1 };
  }
  const monthsMap: Record<Exclude<ChartZoomPreset, 'ALL'>, number> = {
    '1M': 1,
    '3M': 3,
    '6M': 6,
    '1Y': 12,
  };
  const windowBars = Math.max(5, Math.round(monthsMap[preset] * barsPerMonth));
  const from = Math.max(0, totalBars - windowBars);
  return { from, to: lastIdx + 1 };
}

/**
 * Slice any chronological series by time-range zoom preset using the item's date string (YYYY-MM-DD).
 */
export function sliceSeriesByZoom<T extends { date: string }>(
  items: readonly T[],
  preset: ChartZoomPreset,
): T[] {
  if (items.length <= 2 || preset === 'ALL') return [...items];
  const lastDateStr = items[items.length - 1]?.date;
  const lastTs = Date.parse(`${lastDateStr}T00:00:00Z`);
  if (!Number.isFinite(lastTs)) return [...items];

  const daysMap: Record<Exclude<ChartZoomPreset, 'ALL'>, number> = {
    '1M': 31,
    '3M': 93,
    '6M': 186,
    '1Y': 366,
  };
  const cutoffTs = lastTs - daysMap[preset] * 86_400_000;
  const sliced = items.filter((item) => {
    const ts = Date.parse(`${item.date}T00:00:00Z`);
    return Number.isFinite(ts) && ts >= cutoffTs;
  });
  return sliced.length >= 2 ? sliced : items.slice(-Math.min(items.length, 6));
}

function getAnnualizationMultiplier(reportDate: string): number {
  const mmdd = reportDate.slice(5, 10);
  if (mmdd === '03-31') return 4;
  if (mmdd === '06-30') return 2;
  if (mmdd === '09-30') return 4 / 3;
  return 1;
}

/**
 * Compute strictly Point-In-Time (PIT) historical valuation band series from REAL cached
 * DailyBars + FinancialStatementRecords + optional DCF sensitivity corridor.
 *
 * Anti-lookahead rule: on any trading date `bar.date`, ONLY financial statements whose
 * `disclosedDate <= bar.date` are eligible. If no disclosed statement exists before an early bar,
 * implied multiples stay `null` rather than backfilling future statements.
 */
export function computePitValuationBandSeries(
  bars: readonly DailyBar[],
  statements: readonly FinancialStatementRecord[],
  sharesOutstanding: number | null,
  dcfCorridor?: DcfCorridorRef | null,
): PitValuationBandResult {
  const sortedBars = sortBarsAsc(bars);
  const validStmts = [...statements]
    .filter((s) => Boolean(s.disclosedDate) && Boolean(s.reportDate))
    .sort((a, b) => {
      const cmp = a.disclosedDate.localeCompare(b.disclosedDate);
      if (cmp !== 0) return cmp;
      return a.reportDate.localeCompare(b.reportDate);
    });

  const validShares =
    sharesOutstanding !== null && Number.isFinite(sharesOutstanding) && sharesOutstanding > 0
      ? sharesOutstanding
      : null;

  const dcfLow =
    dcfCorridor?.lowPrice !== null && dcfCorridor?.lowPrice !== undefined && Number.isFinite(dcfCorridor.lowPrice)
      ? round2(dcfCorridor.lowPrice)
      : null;
  const dcfBase =
    dcfCorridor?.basePrice !== null && dcfCorridor?.basePrice !== undefined && Number.isFinite(dcfCorridor.basePrice)
      ? round2(dcfCorridor.basePrice)
      : null;
  const dcfHigh =
    dcfCorridor?.highPrice !== null && dcfCorridor?.highPrice !== undefined && Number.isFinite(dcfCorridor.highPrice)
      ? round2(dcfCorridor.highPrice)
      : null;

  interface RawPoint {
    date: string;
    close: number;
    stmt: FinancialStatementRecord | null;
    annualizedEps: number | null;
    bvps: number | null;
    impliedPe: number | null;
    impliedPb: number | null;
  }

  const rawPoints: RawPoint[] = sortedBars.map((bar) => {
    // Strictly PIT lookup: latest statement disclosed on or before bar.date
    let pitStmt: FinancialStatementRecord | null = null;
    for (let i = validStmts.length - 1; i >= 0; i--) {
      if (validStmts[i].disclosedDate <= bar.date) {
        pitStmt = validStmts[i];
        break;
      }
    }

    let annualizedEps: number | null = null;
    let bvps: number | null = null;
    let impliedPe: number | null = null;
    let impliedPb: number | null = null;

    if (pitStmt) {
      const effShares = validShares ?? pitStmt.estimatedShares;
      const mult = getAnnualizationMultiplier(pitStmt.reportDate);
      if (pitStmt.epsCny !== null && pitStmt.epsCny > 0) {
        annualizedEps = pitStmt.epsCny * mult;
      } else if (pitStmt.parentNetProfitCny !== null && pitStmt.parentNetProfitCny > 0 && effShares && effShares > 0) {
        annualizedEps = (pitStmt.parentNetProfitCny * mult) / effShares;
      }
      if (annualizedEps !== null && annualizedEps > 0) {
        const pe = bar.close / annualizedEps;
        if (Number.isFinite(pe) && pe > 0 && pe < 500) {
          impliedPe = round2(pe);
        }
      }

      if (pitStmt.bpsCny !== null && pitStmt.bpsCny > 0) {
        bvps = pitStmt.bpsCny;
      } else if (pitStmt.totalEquityCny !== null && pitStmt.totalEquityCny > 0 && effShares && effShares > 0) {
        bvps = pitStmt.totalEquityCny / effShares;
      }
      if (bvps !== null && bvps > 0) {
        const pb = bar.close / bvps;
        if (Number.isFinite(pb) && pb > 0 && pb < 100) {
          impliedPb = round2(pb);
        }
      }
    }

    return {
      date: bar.date,
      close: round2(bar.close),
      stmt: pitStmt,
      annualizedEps,
      bvps,
      impliedPe,
      impliedPb,
    };
  });

  const peVals = rawPoints.map((p) => p.impliedPe).filter((v): v is number => v !== null);
  const pbVals = rawPoints.map((p) => p.impliedPb).filter((v): v is number => v !== null);

  const computeDist = (vals: number[]) => {
    if (vals.length < 2) return null;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / vals.length;
    const std = Math.sqrt(variance);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const latest = vals[vals.length - 1];
    const rankCount = vals.filter((v) => v <= latest).length;
    const percentile = round2((rankCount / vals.length) * 100);
    return {
      mean: round2(mean),
      std: round2(std),
      min: round2(min),
      max: round2(max),
      latest: round2(latest),
      percentile,
    };
  };

  const peStats = computeDist(peVals);
  const pbStats = computeDist(pbVals);

  const points: PitValuationBandPoint[] = rawPoints.map((p) => {
    const peLowBandPrice =
      peStats && p.annualizedEps !== null
        ? round2(Math.max(0.01, (peStats.mean - peStats.std) * p.annualizedEps))
        : null;
    const peMidBandPrice =
      peStats && p.annualizedEps !== null
        ? round2(Math.max(0.01, peStats.mean * p.annualizedEps))
        : null;
    const peHighBandPrice =
      peStats && p.annualizedEps !== null
        ? round2(Math.max(0.01, (peStats.mean + peStats.std) * p.annualizedEps))
        : null;
    const pbMidBandPrice =
      pbStats && p.bvps !== null ? round2(Math.max(0.01, pbStats.mean * p.bvps)) : null;

    return {
      date: p.date,
      close: p.close,
      reportDate: p.stmt?.reportDate ?? null,
      reportName: p.stmt?.reportName ?? null,
      disclosedDate: p.stmt?.disclosedDate ?? null,
      impliedPe: p.impliedPe,
      impliedPb: p.impliedPb,
      peLowBandPrice,
      peMidBandPrice,
      peHighBandPrice,
      pbMidBandPrice,
      dcfLowPrice: dcfLow,
      dcfBasePrice: dcfBase,
      dcfHighPrice: dcfHigh,
    };
  });

  const hasPeBand = peStats !== null;
  const hasPbBand = pbStats !== null;
  const hasDcfBand = dcfBase !== null;

  const methodologyNote = hasPeBand
    ? `严格按 PIT 披露日（disclosedDate ≤ 交易日）对齐 ${validStmts.length} 期真实财报，以同期年化 EPS × 区间 PE 均值 ±1σ 构建动态估值带，并叠加 DCF 敏感性锚定区间。`
    : '当前日线窗口内缺少更早披露的 PIT 盈利样本，已如实展示真实复权股价与 DCF 内在价值区间（拒绝回填未来财报）。';

  return {
    points,
    hasPeBand,
    hasPbBand,
    hasDcfBand,
    peStats,
    pbStats,
    pitStatementCount: validStmts.length,
    methodologyNote,
  };
}

/**
 * Augment factor backtest NAV series with point-by-point running drawdown and excess return
 * for synchronized dual-pane charts (equity curve + drawdown/turnover bar).
 */
export function computeBacktestAlignedSeries(
  navSeries: ReadonlyArray<{
    date: string;
    strategyNetNav: number;
    strategyGrossNav: number;
    benchmarkNav: number;
    turnoverPct: number;
  }>,
): BacktestAlignedPoint[] {
  if (navSeries.length === 0) return [];
  let peakStrat = navSeries[0].strategyNetNav;
  let peakBench = navSeries[0].benchmarkNav;

  return navSeries.map((pt) => {
    if (pt.strategyNetNav > peakStrat) peakStrat = pt.strategyNetNav;
    if (pt.benchmarkNav > peakBench) peakBench = pt.benchmarkNav;

    const ddStrat = peakStrat > 0 ? ((pt.strategyNetNav - peakStrat) / peakStrat) * 100 : 0;
    const ddBench = peakBench > 0 ? ((pt.benchmarkNav - peakBench) / peakBench) * 100 : 0;
    const excess = (pt.strategyNetNav - pt.benchmarkNav) * 100;

    return {
      date: pt.date,
      strategyNetNav: round3(pt.strategyNetNav),
      strategyGrossNav: round3(pt.strategyGrossNav),
      benchmarkNav: round3(pt.benchmarkNav),
      drawdownPct: round2(ddStrat),
      benchmarkDrawdownPct: round2(ddBench),
      excessReturnPct: round2(excess),
      turnoverPct: round2(pt.turnoverPct),
    };
  });
}

/**
 * Build deterministic heatmap tiles for A-share sector rotation grids.
 */
export function computeSectorHeatmapTiles(
  sectors: readonly SectorStructureItem[],
  metric: SectorHeatmapMetric,
  filter: SectorHeatmapFilter,
): SectorHeatmapTile[] {
  let pool = [...sectors];
  if (filter === 'LEADING_RISE') {
    pool = pool.filter((s) => s.regimeCategory === 'LEADING_RISE' || s.avgPctChg > 0);
  } else if (filter === 'LEADING_FALL') {
    pool = pool.filter((s) => s.regimeCategory === 'LEADING_FALL' || s.avgPctChg < 0);
  } else if (filter === 'TOP20_TURNOVER') {
    pool = [...pool].sort((a, b) => b.totalTurnoverCny - a.totalTurnoverCny).slice(0, 20);
  }

  // Sort by turnover descending for natural heatmap visual weight
  pool.sort((a, b) => {
    if (filter === 'LEADING_RISE') return b.avgPctChg - a.avgPctChg;
    if (filter === 'LEADING_FALL') return a.avgPctChg - b.avgPctChg;
    return b.totalTurnoverCny - a.totalTurnoverCny;
  });

  const capped = filter === 'ALL' ? pool.slice(0, 36) : pool.slice(0, 24);
  if (capped.length === 0) return [];

  const maxTurn = Math.max(1, ...capped.map((s) => s.totalTurnoverCny));
  const metricValues = capped.map((s) => {
    if (metric === 'THREE_DAY') return s.threeDayAvgPctChg ?? s.avgPctChg;
    if (metric === 'ADVANCE_RATIO') return s.advancingPct - 50;
    return s.avgPctChg;
  });
  const maxAbsMetric = Math.max(
    metric === 'ADVANCE_RATIO' ? 35 : 2.5,
    ...metricValues.map((v) => Math.abs(v)),
  );

  return capped.map((s, idx) => {
    const rawVal = metricValues[idx];
    const intensity = Math.max(-1, Math.min(1, rawVal / maxAbsMetric));
    const turnRatio = s.totalTurnoverCny / maxTurn;
    const colSpan: 1 | 2 = idx < 4 && turnRatio >= 0.45 ? 2 : 1;
    const topGainer = s.topGainers[0] ?? null;
    const topLoser = s.topLosers[0] ?? null;
    return {
      industry: s.industry,
      regimeState: s.regimeState,
      regimeCategory: s.regimeCategory,
      avgPctChg: s.avgPctChg,
      threeDayAvgPctChg: s.threeDayAvgPctChg,
      advancingPct: s.advancingPct,
      totalTurnoverCny: s.totalTurnoverCny,
      stockCount: s.stockCount,
      limitUpCount: s.limitUpCount,
      limitDownCount: s.limitDownCount,
      metricValue: metric === 'ADVANCE_RATIO' ? round2(s.advancingPct) : round2(rawVal),
      intensity: round3(intensity),
      colSpan,
      topGainerName: topGainer?.name ?? null,
      topGainerPct: topGainer?.pctChg ?? null,
      topLoserName: topLoser?.name ?? null,
      topLoserPct: topLoser?.pctChg ?? null,
    };
  });
}
