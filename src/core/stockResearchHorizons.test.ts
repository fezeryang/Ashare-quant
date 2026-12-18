import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  StockFullDiagnosisSnapshot,
  StockMidShortTacticalProfile,
  StockOrderBookSnapshot,
  StockResearchMicroSnapshot,
  StockSectorRelationshipDiagnostic,
} from '../domain/types.ts';
import {
  TRADING_HORIZON_DEFS,
  buildCumulativeCapitalFlowSeries,
  buildHorizonExpectationProfile,
  buildOrderbookDepthSeries,
  buildPeerPercentileMetrics,
  computeAllHorizonExpectations,
} from './stockResearchHorizons.ts';

function makeMockDiagnosis(overrides?: Partial<StockFullDiagnosisSnapshot>): StockFullDiagnosisSnapshot {
  return {
    symbol: '600519.SH',
    secName: '贵州茅台',
    board: 'SH_MAIN',
    stStatus: 'NORMAL',
    asOfDate: '2026-12-18',
    currentPrice: 100,
    compositeScore: 62,
    overallRegimeLabel: '趋势蓄势',
    actionablePosture: '观察放量突破',
    dimensions: [],
    technicals: {
      asOfDate: '2026-12-18',
      barCount: 120,
      lastClose: 100,
      prevClose: 99,
      changePct: 1.01,
      ma5: 99,
      ma10: 97.5,
      ma20: 96,
      ma60: 93,
      macdDif: 0.8,
      macdDea: 0.5,
      macdHist: 0.6,
      macdSignal: '多头扩张',
      rsi14: 58,
      kdjK: 65,
      kdjD: 58,
      kdjJ: 79,
      atr14: 3.0,
      atrPct: 3.0,
      volRatio20d: 1.2,
      vwap20: 96.5,
      vwap60: 94.0,
      priceVsVwap20Pct: 3.63,
      priceVsVwap60Pct: 6.38,
      posIn20dRangePct: 72,
      posIn60dRangePct: 68,
      supportLevels: [{ label: 'MA20', price: 96 }],
      resistanceLevels: [{ label: '前高', price: 105 }],
      volumePriceSignals: [],
      trendRegime: '多头主升趋势',
    },
    sectorStanding: {
      industry: '白酒',
      sectorTier: 'CORE_MAINLINE' as never,
      sectorRegimeState: '震荡轮动',
      sectorAvgPctChg: 0.4,
      sectorThreeDayPctChg: 1.1,
      relativeAlphaVsSectorPct: 0.61,
      stockStateTag: null,
      strategyRoleTag: null,
      sectorAnchorLeader: null,
      marketStage: '主升轮动' as never,
      marketPositionBandPct: [50, 70],
      singleStockCapPct: 15,
      strongStockCatchDownRisk: false,
      oversoldBounceScore: null,
      oversoldRejectedByHeavyLimitDown: false,
    },
    valuationAnchor: {
      peTtm: 21.5,
      pb: 7.2,
      totalMvCny: 1.2e12,
      circMvCny: 1.2e12,
      turnoverRatePct: 0.35,
      dcfIntrinsicPriceCny: 118,
      dcfMarginOfSafetyPct: 15.25,
      impliedFcfGrowthPct: 6.5,
      valuationSummary: '估值合理偏低',
    },
    predictiveScenarios: [],
    nextDayWatchChecklist: [],
    riskRedlines: [],
    dataCoverageNotes: [],
    generatedAt: '2026-12-18T00:00:00Z',
    ...overrides,
  };
}

function makeMockOrderBook(): StockOrderBookSnapshot {
  return {
    symbol: '600519.SH',
    name: '贵州茅台',
    source: 'TENCENT_PROBE',
    origin: 'REAL_PUBLIC_PROBE',
    tradingStatusLabel: '已收盘',
    eventTime: '2026-12-18 15:00:00',
    lastPrice: 100,
    prevClose: 99,
    openPrice: 99.2,
    highPrice: 101,
    lowPrice: 98.5,
    avgPrice: 99.8,
    changeAmt: 1.0,
    changePct: 1.01,
    limitUpPrice: 108.9,
    limitDownPrice: 89.1,
    volumeLots: 12000,
    turnoverCny: 1.2e8,
    turnoverRatePct: 0.85,
    volumeRatio: 1.2,
    outerVolumeLots: 7000,
    innerVolumeLots: 5000,
    afterHoursVolumeLots: null,
    afterHoursTurnoverCny: null,
    entrustRatioPct: 22.5,
    entrustDiffLots: 120,
    bids: [
      { level: 1, price: 99.99, volumeLots: 100 },
      { level: 2, price: 99.98, volumeLots: 150 },
      { level: 3, price: 99.97, volumeLots: 200 },
    ],
    asks: [
      { level: 1, price: 100.01, volumeLots: 80 },
      { level: 2, price: 100.02, volumeLots: 120 },
      { level: 3, price: 100.03, volumeLots: 160 },
    ],
    peDynamic: 21,
    peTtm: 21.5,
    pb: 7.2,
    dividendYieldTtmPct: 3.1,
    epsCny: 4.5,
    bvpsCny: 14,
    roePct: 30,
    totalShares: 1e9,
    floatShares: 1e9,
    totalMvCny: 1e11,
    circMvCny: 1e11,
  };
}

test('computeAllHorizonExpectations scales corridor width monotonically across 4 trading horizons', () => {
  const diagnosis = makeMockDiagnosis();
  const micro = { orderBook: makeMockOrderBook() } as StockResearchMicroSnapshot;
  const profiles = computeAllHorizonExpectations(diagnosis, null, micro);

  assert.equal(profiles.length, TRADING_HORIZON_DEFS.length);
  const widths = profiles.map((p) => {
    const bull = p.scenarios.find((s) => s.id === 'BULL_BREAKOUT')!;
    const bear = p.scenarios.find((s) => s.id === 'BEAR_INVALIDATION')!;
    assert.equal(
      p.scenarios.reduce((acc, s) => acc + s.probabilityPct, 0),
      100,
    );
    assert.equal(p.valuationWeightPct + p.technicalWeightPct + p.capitalWeightPct, 100);
    return bull.targetPriceHigh - bear.targetPriceLow;
  });

  assert.ok(widths[0] < widths[1], 'ULTRA_SHORT < SHORT');
  assert.ok(widths[1] < widths[2], 'SHORT < MID_SHORT');
  assert.ok(widths[2] < widths[3], 'MID_SHORT < MEDIUM');

  // Anchor checks
  assert.equal(profiles[0].pricingAnchorLabel, '日内均价 (VWAP)');
  assert.equal(profiles[0].pricingAnchorPrice, 99.8);
  assert.equal(profiles[3].pricingAnchorLabel, 'Reverse DCF 内在价');
  assert.equal(profiles[3].pricingAnchorPrice, 118);
  assert.ok(profiles[3].valuationWeightPct > profiles[0].valuationWeightPct);
  assert.ok(profiles[0].capitalWeightPct > profiles[3].capitalWeightPct);
});

test('buildHorizonExpectationProfile handles null currentPrice gracefully without fabricating prices', () => {
  const diagnosis = makeMockDiagnosis({ currentPrice: null, technicals: null });
  const profile = buildHorizonExpectationProfile('MID_SHORT', diagnosis, null, null);
  assert.equal(profile.scenarios.length, 0);
  assert.equal(profile.expectedValuePct, null);
  assert.equal(profile.riskRewardRatio, null);
});

test('buildOrderbookDepthSeries computes cumulative bid/ask ladders sorted ascending by price', () => {
  const series = buildOrderbookDepthSeries(makeMockOrderBook());
  assert.equal(series.bids.length, 3);
  assert.equal(series.asks.length, 3);
  assert.deepEqual(
    series.bids.map((b) => b.price),
    [99.97, 99.98, 99.99],
  );
  // Highest bid (99.99) accumulates 100, lower bids accumulate outward (100+150=250, +200=450)
  assert.deepEqual(
    series.bids.map((b) => b.cumLots),
    [450, 250, 100],
  );
  assert.deepEqual(
    series.asks.map((a) => a.cumLots),
    [80, 200, 360],
  );
  assert.equal(series.totalBidLots, 450);
  assert.equal(series.totalAskLots, 360);
  assert.equal(series.midPrice, 100);
});

test('buildCumulativeCapitalFlowSeries accumulates main, retail and scissors chronologically', () => {
  const input: StockMidShortTacticalProfile['insideOutside']['dailySeries'] = [
    { date: '2026-12-17', mainNetCny: 200, superLargeNetCny: 120, largeNetCny: 80, retailNetCny: -100, marginNetBuyCny: 10 },
    { date: '2026-12-16', mainNetCny: -50, superLargeNetCny: -30, largeNetCny: -20, retailNetCny: 40, marginNetBuyCny: -5 },
    { date: '2026-12-18', mainNetCny: 100, superLargeNetCny: 60, largeNetCny: 40, retailNetCny: -50, marginNetBuyCny: 20 },
  ];
  const out = buildCumulativeCapitalFlowSeries(input);
  assert.deepEqual(
    out.map((p) => p.date),
    ['2026-12-16', '2026-12-17', '2026-12-18'],
  );
  assert.equal(out[2].cumMainCny, 250);
  assert.equal(out[2].cumRetailCny, -110);
  assert.equal(out[2].cumScissorsCny, 360);
});

test('buildPeerPercentileMetrics maps rank #1 to 100% and last rank to 0%', () => {
  const rel = {
    peerSampleCount: 11,
    targetRankByPct: 1,
    targetRankByMainNet: 6,
    targetRankByTurnoverRate: 11,
    targetRankByCircMv: null,
  } as StockSectorRelationshipDiagnostic;
  const metrics = buildPeerPercentileMetrics(rel);
  assert.equal(metrics.find((m) => m.id === 'pct')?.percentile, 100);
  assert.equal(metrics.find((m) => m.id === 'main')?.percentile, 50);
  assert.equal(metrics.find((m) => m.id === 'turnover')?.percentile, 0);
  assert.equal(metrics.find((m) => m.id === 'mv')?.percentile, null);
});
