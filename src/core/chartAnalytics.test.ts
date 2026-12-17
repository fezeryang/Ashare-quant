import test from 'node:test';
import assert from 'node:assert/strict';
import type { DailyBar, FinancialStatementRecord, SectorStructureItem } from '../domain/types.ts';
import {
  computeBacktestAlignedSeries,
  computeKdjSeries,
  computeMacdSeries,
  computePitValuationBandSeries,
  computeRsiSeries,
  computeSectorHeatmapTiles,
  computeZoomLogicalRange,
  sliceSeriesByZoom,
} from './chartAnalytics.ts';

function makeBars(count: number, startPrice = 100, step = 0.8): DailyBar[] {
  const out: DailyBar[] = [];
  const baseTs = Date.parse('2025-01-02T00:00:00Z');
  for (let i = 0; i < count; i++) {
    const dt = new Date(baseTs + i * 86_400_000).toISOString().slice(0, 10);
    const wave = Math.sin(i * 0.35) * 3;
    const close = Number((startPrice + i * step + wave).toFixed(2));
    out.push({
      date: dt,
      open: Number((close - 0.5).toFixed(2)),
      high: Number((close + 1.5).toFixed(2)),
      low: Number((close - 1.5).toFixed(2)),
      close,
      volumeLots: 10000 + i * 100,
      adjustment: 'QFQ',
      source: 'TENCENT_KLINE',
      origin: 'REAL_PUBLIC_PROBE',
    });
  }
  return out;
}

test('computeMacdSeries returns aligned DIF/DEA/HIST with histogram = 2*(DIF-DEA)', () => {
  const bars = makeBars(40);
  const macd = computeMacdSeries(bars);
  assert.equal(macd.length, 40);
  assert.equal(macd[0].time, bars[0].date);
  for (const pt of macd) {
    assert.ok(Math.abs(pt.hist - 2 * (pt.dif - pt.dea)) < 0.01);
  }
  // Upward trending series should have positive DIF by bar 39
  assert.ok(macd[macd.length - 1].dif > 0);
});

test('computeRsiSeries produces bounded [0, 100] values aligned after warmup', () => {
  const bars = makeBars(30, 100, 1.2);
  const rsi = computeRsiSeries(bars, 14);
  assert.equal(rsi.length, 30 - 14);
  assert.equal(rsi[0].time, bars[14].date);
  for (const pt of rsi) {
    assert.ok(pt.value >= 0 && pt.value <= 100);
  }
  assert.ok(rsi[rsi.length - 1].value > 55);
});

test('computeKdjSeries produces K/D/J values with J = 3K - 2D identity', () => {
  const bars = makeBars(25);
  const kdj = computeKdjSeries(bars, 9);
  assert.equal(kdj.length, 25 - 8);
  assert.equal(kdj[0].time, bars[8].date);
  for (const pt of kdj) {
    assert.ok(Math.abs(pt.j - (3 * pt.k - 2 * pt.d)) < 0.05);
  }
});

test('computeZoomLogicalRange and sliceSeriesByZoom honor preset windows safely', () => {
  const r1m = computeZoomLogicalRange(240, '1M', 22);
  assert.equal(r1m.from, 218);
  assert.equal(r1m.to, 240);

  const rAll = computeZoomLogicalRange(240, 'ALL', 22);
  assert.equal(rAll.from, 0);
  assert.equal(rAll.to, 240);

  const bars = makeBars(200);
  const sliced3m = sliceSeriesByZoom(bars, '3M');
  assert.ok(sliced3m.length < bars.length && sliced3m.length >= 60);
  assert.equal(sliced3m[sliced3m.length - 1].date, bars[bars.length - 1].date);
});

test('computePitValuationBandSeries strictly enforces PIT disclosedDate (no future lookahead)', () => {
  const bars = makeBars(90, 1500, 1.0); // dates 2025-01-02 .. 2025-04-01
  const stmtEarlier: FinancialStatementRecord = {
    symbol: '600519.SH',
    secName: '贵州茅台',
    reportDate: '2024-09-30',
    reportName: '2024三季报',
    disclosedDate: '2024-10-26',
    revisedDate: null,
    origin: 'REAL_PUBLIC_PROBE',
    source: 'EASTMONEY_F10',
    totalOperateIncomeCny: 1200e8,
    operateCostCny: 100e8,
    parentNetProfitCny: 608e8,
    deductNetProfitCny: 605e8,
    grossMarginPct: 91.5,
    netMarginPct: 50.6,
    totalAssetsCny: 2800e8,
    totalLiabilitiesCny: 600e8,
    totalEquityCny: 2200e8,
    monetaryFundsCny: 1500e8,
    accountsReceivableCny: 5e8,
    inventoryCny: 400e8,
    accountsPayableCny: 30e8,
    debtToAssetPct: 21.4,
    balanceIdentityDiffCny: 0,
    operatingCashFlowCny: 550e8,
    capexCny: 30e8,
    freeCashFlowCny: 520e8,
    investingCashFlowCny: -40e8,
    financingCashFlowCny: -300e8,
    epsCny: 48.4,
    bpsCny: 175.1,
    roePct: 28.2,
    assetTurnover: 0.43,
    equityMultiplier: 1.27,
    estimatedShares: 12.56e8,
  };
  const stmtLater: FinancialStatementRecord = {
    ...stmtEarlier,
    reportDate: '2024-12-31',
    reportName: '2024年报',
    disclosedDate: '2025-03-20',
    parentNetProfitCny: 860e8,
    totalEquityCny: 2400e8,
    epsCny: 68.47,
    bpsCny: 191.08,
  };

  const res = computePitValuationBandSeries(
    bars,
    [stmtLater, stmtEarlier], // intentionally unsorted
    12.56e8,
    { lowPrice: 1400, basePrice: 1750, highPrice: 2100 },
  );

  assert.equal(res.points.length, 90);
  assert.equal(res.hasPeBand, true);
  assert.equal(res.hasPbBand, true);
  assert.equal(res.hasDcfBand, true);
  assert.ok(res.peStats && res.peStats.mean > 10);

  // Before 2025-03-20, must NOT use 2024年报!
  const beforeBar = res.points.find((p) => p.date === '2025-03-19');
  assert.ok(beforeBar);
  assert.equal(beforeBar.reportName, '2024三季报');

  // On/after 2025-03-20, switches to 2024年报
  const afterBar = res.points.find((p) => p.date === '2025-03-20');
  assert.ok(afterBar);
  assert.equal(afterBar.reportName, '2024年报');
});

test('computeBacktestAlignedSeries computes accurate running drawdown and excess return', () => {
  const aligned = computeBacktestAlignedSeries([
    { date: '2025-01-01', strategyNetNav: 1.0, strategyGrossNav: 1.0, benchmarkNav: 1.0, turnoverPct: 0 },
    { date: '2025-01-10', strategyNetNav: 1.2, strategyGrossNav: 1.21, benchmarkNav: 1.1, turnoverPct: 40 },
    { date: '2025-01-20', strategyNetNav: 1.08, strategyGrossNav: 1.1, benchmarkNav: 1.05, turnoverPct: 25 },
  ]);
  assert.equal(aligned.length, 3);
  assert.equal(aligned[0].drawdownPct, 0);
  assert.equal(aligned[1].excessReturnPct, 10);
  assert.equal(aligned[2].drawdownPct, -10);
  assert.equal(aligned[2].excessReturnPct, 3);
});

test('computeSectorHeatmapTiles normalizes intensity and supports filters', () => {
  const mkSec = (name: string, avg: number, threeD: number, adv: number, turn: number): SectorStructureItem => ({
    industry: name,
    rankByReturn: 1,
    stockCount: 20,
    advancingCount: Math.round((adv / 100) * 20),
    decliningCount: 20 - Math.round((adv / 100) * 20),
    flatCount: 0,
    advancingPct: adv,
    limitUpCount: avg > 2 ? 3 : 0,
    limitDownCount: avg < -2 ? 2 : 0,
    brokenLimitUpCount: 0,
    bigRiseCount: avg > 2 ? 5 : 1,
    bigDropCount: avg < -2 ? 4 : 0,
    avgPctChg: avg,
    medianPctChg: avg,
    weightedPctChg: avg,
    weightVsEqualSpreadPct: 0,
    threeDayAvgPctChg: threeD,
    fiveDayAvgPctChg: threeD,
    totalTurnoverCny: turn,
    turnoverSharePct: 5,
    turnoverDeltaPct: 2.5,
    dispersionPct: 2,
    regimeCategory: avg >= 0.5 ? 'LEADING_RISE' : avg <= -0.5 ? 'LEADING_FALL' : 'NEUTRAL_ROTATION',
    regimeState: avg >= 0.5 ? '主升普涨加速' : avg <= -0.5 ? '恐慌放量杀跌' : '缩量横盘轮动',
    regimeRationale: 'test',
    topGainers: [],
    topLosers: [],
  });

  const sectors = [
    mkSec('半导体', 3.4, 6.2, 85, 900e8),
    mkSec('银行', -1.8, -2.1, 20, 600e8),
    mkSec('白酒', 0.2, 0.5, 52, 400e8),
  ];

  const allTiles = computeSectorHeatmapTiles(sectors, 'DAILY_CHG', 'ALL');
  assert.equal(allTiles.length, 3);
  assert.equal(allTiles[0].industry, '半导体');
  assert.ok(allTiles[0].intensity > 0.9);
  assert.ok(allTiles[1].intensity < 0);

  const fallOnly = computeSectorHeatmapTiles(sectors, 'DAILY_CHG', 'LEADING_FALL');
  assert.equal(fallOnly.length, 1);
  assert.equal(fallOnly[0].industry, '银行');
});
