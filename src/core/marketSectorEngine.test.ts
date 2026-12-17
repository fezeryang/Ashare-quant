import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeMarketIndexUrl,
  BROAD_INDEX_CATALOG,
  buildSectorConstituentChartPoints,
  classifySectorRegimeState,
  classifySectorTier,
  classifyStockFallingState,
  classifyStockRisingState,
  computeAdaptiveMarketStrategy,
  computeDualFeedbackMetrics,
  computeMarketSectorStructure,
  computeMarketStyleDivergence,
  evaluateBroadIndexSnapshot,
  evaluateOversoldBounceCandidate,
} from './marketSectorEngine.ts';
import type { DailyBar, MarketSnapshot } from '../domain/types.ts';
import type { InstrumentShortTermMeta, MarketDailyBasicRow, MarketDailyRow } from './shortTermLeaderEngine.ts';

test('assertSafeMarketIndexUrl allows Tencent HTTPS endpoints and blocks SSRF/HTTP', () => {
  const ok = assertSafeMarketIndexUrl('https://qt.gtimg.cn/q=sh000001');
  assert.equal(ok.hostname, 'qt.gtimg.cn');
  const ok2 = assertSafeMarketIndexUrl('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000001,day,,,25,qfq');
  assert.equal(ok2.hostname, 'web.ifzq.gtimg.cn');

  assert.throws(() => assertSafeMarketIndexUrl('http://qt.gtimg.cn/q=sh000001'));
  assert.throws(() => assertSafeMarketIndexUrl('https://127.0.0.1/admin'));
  assert.throws(() => assertSafeMarketIndexUrl('https://evil.example.com/api'));
});

test('evaluateBroadIndexSnapshot computes MA5/MA20, volume expansion, and bullish vs bearish regimes', () => {
  const bars: DailyBar[] = Array.from({ length: 22 }, (_, i) => {
    const base = 3500 + i * 5;
    return {
      date: `2026-11-${String(i + 1).padStart(2, '0')}`,
      open: base - 4,
      high: base + 10,
      low: base - 8,
      close: base,
      volumeLots: 100000,
      adjustment: 'NONE',
      source: '腾讯日线',
      origin: 'REAL_PUBLIC_PROBE',
    };
  });
  // Last bar surges +1.6% with 1.5x volume
  bars[bars.length - 1] = {
    ...bars[bars.length - 1],
    open: 3610,
    high: 3670,
    low: 3605,
    close: 3665,
    volumeLots: 150000,
  };

  const quote: MarketSnapshot = {
    symbol: '000001.SH',
    name: '上证指数',
    lastPrice: 3665,
    prevClose: 3600,
    openPrice: 3610,
    highPrice: 3670,
    lowPrice: 3605,
    changePct: 1.81,
    volumeLots: 150000,
    turnoverCny: 6.2e11,
    eventTime: '2026-12-11T15:00:00+08:00',
    receivedTime: '2026-12-11T15:00:01+08:00',
    latencyMs: 65,
    source: '腾讯实时行情',
    origin: 'REAL_PUBLIC_PROBE',
  };

  const snap = evaluateBroadIndexSnapshot(BROAD_INDEX_CATALOG[0], quote, bars);
  assert.equal(snap.regimeTag, '放量主升');
  assert.equal(snap.aboveMa5, true);
  assert.equal(snap.aboveMa20, true);
  assert.equal(snap.volExpansionRatio, 1.5);
  assert.equal(snap.sparklineCloses.length, 20);
});

test('computeMarketStyleDivergence detects heavyweight-propped vs broad-market resonance', () => {
  const indices = [
    { ...evaluateBroadIndexSnapshot(BROAD_INDEX_CATALOG[0], null, []), changePct: 0.45 }, // 上证
    { ...evaluateBroadIndexSnapshot(BROAD_INDEX_CATALOG[3], null, []), changePct: 1.15 }, // 沪深300
    { ...evaluateBroadIndexSnapshot(BROAD_INDEX_CATALOG[2], null, []), changePct: -0.6 }, // 创业板
    { ...evaluateBroadIndexSnapshot(BROAD_INDEX_CATALOG[6], null, []), changePct: -1.2 }, // 中证1000
  ];
  const div = computeMarketStyleDivergence(indices, 32, -0.85);
  assert.equal(div.indexVsBreadthStatus, '权重护盘·小票失血');
  assert.equal(div.largeVsSmallSpreadPct, 2.35);
  assert.equal(div.growthVsMainSpreadPct, -1.05);
});

test('stock rising/falling classifiers and 12-state sector regime classifier distinguish A-share regimes', () => {
  const oneWord = classifyStockRisingState({
    pctChg: 10.0,
    threeDayPctChg: 21,
    volExpansionRatio: 0.4,
    closePositionInRange: 1,
    consecutiveLimitUps: 3,
    isLimitUp: true,
    isOneWordLimitUp: true,
    isBrokenLimitUp: false,
  });
  assert.equal(oneWord.stateTag, '一字缩量顶板');

  const nukeFall = classifyStockFallingState({
    pctChg: -10.0,
    highPctFromPrevClose: -10.0,
    fiveDayPctChg: -18,
    volExpansionRatio: 0.5,
    closePositionInRange: 0,
    consecutiveLimitDowns: 2,
    isLimitDown: true,
    isOneWordLimitDown: true,
    isBrokenLimitUp: false,
  });
  assert.equal(nukeFall.stateTag, '一字跌停核按钮');

  const blownUp = classifyStockFallingState({
    pctChg: -4.2,
    highPctFromPrevClose: 9.8,
    fiveDayPctChg: 12,
    volExpansionRatio: 2.3,
    closePositionInRange: 0.08,
    consecutiveLimitDowns: 0,
    isLimitDown: false,
    isOneWordLimitDown: false,
    isBrokenLimitUp: true,
  });
  assert.equal(blownUp.stateTag, '炸板大面回落');

  const surgeSector = classifySectorRegimeState({
    stockCount: 20,
    avgPctChg: 3.4,
    medianPctChg: 3.1,
    weightVsEqualSpreadPct: 0.2,
    advancingPct: 90,
    limitUpCount: 4,
    limitDownCount: 0,
    brokenLimitUpCount: 0,
    bigDropCount: 0,
    threeDayAvgPctChg: 6.2,
    fiveDayAvgPctChg: 8.5,
    turnoverDeltaPct: 35,
    dispersionPct: 11,
    topGainerPct: 10.0,
    worstLoserPct: -1.0,
  });
  assert.equal(surgeSector.regimeCategory, 'LEADING_RISE');
  assert.equal(surgeSector.regimeState, '主升普涨加速');

  const unwindSector = classifySectorRegimeState({
    stockCount: 15,
    avgPctChg: -2.9,
    medianPctChg: -2.4,
    weightVsEqualSpreadPct: -0.3,
    advancingPct: 13,
    limitUpCount: 0,
    limitDownCount: 2,
    brokenLimitUpCount: 1,
    bigDropCount: 6,
    threeDayAvgPctChg: 2.5,
    fiveDayAvgPctChg: 9.8,
    turnoverDeltaPct: 24,
    dispersionPct: 12,
    topGainerPct: 2.0,
    worstLoserPct: -10.0,
  });
  assert.equal(unwindSector.regimeCategory, 'LEADING_FALL');
  assert.equal(unwindSector.regimeState, '高位退潮核按钮');
});

test('computeMarketSectorStructure produces leading & lagging sectors with per-sector top gainers and losers', () => {
  const dates = ['2026-12-09', '2026-12-10', '2026-12-11'];
  const metaMap: Record<string, InstrumentShortTermMeta> = {
    '600101.SH': { symbol: '600101.SH', name: '算力龙头A', industry: '半导体', board: 'SH_MAIN', stStatus: 'NORMAL' },
    '600102.SH': { symbol: '600102.SH', name: '芯片中军B', industry: '半导体', board: 'SH_MAIN', stStatus: 'NORMAL' },
    '600103.SH': { symbol: '600103.SH', name: '封测小票C', industry: '半导体', board: 'SH_MAIN', stStatus: 'NORMAL' },
    '600104.SH': { symbol: '600104.SH', name: '掉队芯片D', industry: '半导体', board: 'SH_MAIN', stStatus: 'NORMAL' },
    '000201.SZ': { symbol: '000201.SZ', name: '核电高标E', industry: '煤炭开采', board: 'SZ_MAIN', stStatus: 'NORMAL' },
    '000202.SZ': { symbol: '000202.SZ', name: '焦煤核心F', industry: '煤炭开采', board: 'SZ_MAIN', stStatus: 'NORMAL' },
    '000203.SZ': { symbol: '000203.SZ', name: '动力煤G', industry: '煤炭开采', board: 'SZ_MAIN', stStatus: 'NORMAL' },
    '000204.SZ': { symbol: '000204.SZ', name: '煤炭逆势H', industry: '煤炭开采', board: 'SZ_MAIN', stStatus: 'NORMAL' },
  };

  const makeRow = (
    symbol: string,
    tradeDate: string,
    preClose: number,
    close: number,
    vol: number,
    high?: number,
    low?: number,
    open?: number,
  ): MarketDailyRow => ({
    symbol,
    tradeDate,
    open: open ?? preClose,
    high: high ?? Math.max(preClose, close),
    low: low ?? Math.min(preClose, close),
    close,
    preClose,
    pctChg: Number((((close - preClose) / preClose) * 100).toFixed(2)),
    volumeLots: vol,
    amountCny: close * vol * 100,
  });

  const marketDailyByDate: Record<string, MarketDailyRow[]> = {
    '2026-12-09': [
      makeRow('600101.SH', '2026-12-09', 10.0, 10.2, 50000),
      makeRow('600102.SH', '2026-12-09', 20.0, 20.2, 80000),
      makeRow('600103.SH', '2026-12-09', 15.0, 15.1, 30000),
      makeRow('600104.SH', '2026-12-09', 12.0, 11.9, 25000),
      makeRow('000201.SZ', '2026-12-09', 10.0, 11.0, 60000),
      makeRow('000202.SZ', '2026-12-09', 10.0, 10.8, 50000),
      makeRow('000203.SZ', '2026-12-09', 10.0, 10.5, 45000),
      makeRow('000204.SZ', '2026-12-09', 10.0, 10.2, 30000),
    ],
    '2026-12-10': [
      makeRow('600101.SH', '2026-12-10', 10.2, 11.22, 90000),
      makeRow('600102.SH', '2026-12-10', 20.2, 20.8, 100000),
      makeRow('600103.SH', '2026-12-10', 15.1, 15.5, 40000),
      makeRow('600104.SH', '2026-12-10', 11.9, 11.8, 26000),
      makeRow('000201.SZ', '2026-12-10', 11.0, 11.6, 80000),
      makeRow('000202.SZ', '2026-12-10', 10.8, 11.1, 60000),
      makeRow('000203.SZ', '2026-12-10', 10.5, 10.7, 50000),
      makeRow('000204.SZ', '2026-12-10', 10.2, 10.3, 35000),
    ],
    '2026-12-11': [
      // 半导体领涨: 2 limit-ups + 1 strong rise + 1 minor drop
      makeRow('600101.SH', '2026-12-11', 11.22, 12.34, 140000, 12.34, 11.3, 11.4), // 2连板
      makeRow('600102.SH', '2026-12-11', 20.8, 22.88, 180000, 22.88, 21.0, 21.1), // 首板
      makeRow('600103.SH', '2026-12-11', 15.5, 16.4, 75000, 16.5, 15.6, 15.65), // +5.8%
      makeRow('600104.SH', '2026-12-11', 11.8, 11.55, 22000, 11.85, 11.5, 11.8), // -2.1%
      // 煤炭开采领跌: limit-down + sharp falls + 1 slight rise
      makeRow('000201.SZ', '2026-12-11', 11.6, 10.44, 150000, 11.4, 10.44, 11.2), // 跌停
      makeRow('000202.SZ', '2026-12-11', 11.1, 10.35, 120000, 11.0, 10.3, 10.95), // -6.76%
      makeRow('000203.SZ', '2026-12-11', 10.7, 10.1, 90000, 10.65, 10.05, 10.6), // -5.61%
      makeRow('000204.SZ', '2026-12-11', 10.3, 10.42, 32000, 10.48, 10.25, 10.3), // +1.17%
    ],
  };

  const dailyBasicMap: Record<string, MarketDailyBasicRow> = {
    '600101.SH': { symbol: '600101.SH', tradeDate: '2026-12-11', turnoverRatePct: 12.5, volumeRatio: 1.9, peTtm: 35, circMvCny: 1e10, totalMvCny: 1.2e10 },
    '000201.SZ': { symbol: '000201.SZ', tradeDate: '2026-12-11', turnoverRatePct: 14.2, volumeRatio: 2.1, peTtm: 11, circMvCny: 2e10, totalMvCny: 2.2e10 },
  };

  const snap = computeMarketSectorStructure({
    snapshotId: 'ms-test-1',
    tradeDate: '2026-12-11',
    recentTradeDates: dates,
    dataScope: 'FULL_MARKET_TUSHARE',
    indices: [],
    marketDailyByDate,
    dailyBasicMap,
    instrumentMetaMap: metaMap,
  });

  assert.equal(snap.sectorCount, 2);
  assert.equal(snap.leadingSectors[0].industry, '半导体');
  assert.equal(snap.leadingSectors[0].regimeCategory, 'LEADING_RISE');
  assert.equal(snap.leadingSectors[0].regimeState, '主升普涨加速');
  assert.equal(snap.leadingSectors[0].topGainers[0].symbol, '600101.SH');
  assert.equal(snap.leadingSectors[0].topGainers[0].stateTag, '换手连板真龙');
  assert.equal(snap.leadingSectors[0].topLosers[0].symbol, '600104.SH');

  assert.equal(snap.laggingSectors[0].industry, '煤炭开采');
  assert.equal(snap.laggingSectors[0].regimeCategory, 'LEADING_FALL');
  assert.equal(snap.laggingSectors[0].regimeState, '高位退潮核按钮');
  assert.equal(snap.laggingSectors[0].topLosers[0].symbol, '000201.SZ');
  assert.equal(snap.laggingSectors[0].topLosers[0].stateTag, '放量恐慌跌停');
  assert.equal(snap.laggingSectors[0].topGainers[0].symbol, '000204.SZ');

  assert.equal(snap.returnDistribution.length, 11);
  assert.ok(snap.marketTopGainers.length > 0);
  assert.ok(snap.marketTopLosers.length > 0);

  const chartModel = buildSectorConstituentChartPoints(snap.leadingSectors[0]);
  assert.equal(chartModel.xAxisMode, 'VOL_RATIO');
  assert.equal(chartModel.yAxisMode, 'PCT_1D');
  assert.equal(chartModel.points.length, 4);
  const leaderPt = chartModel.points.find((p) => p.stock.symbol === '600101.SH');
  const loserPt = chartModel.points.find((p) => p.stock.symbol === '600104.SH');
  assert.ok(leaderPt && leaderPt.yValue > 0 && leaderPt.quadrant === 'VOL_SURGE_UP');
  assert.ok(loserPt && loserPt.yValue < 0);
  assert.ok(leaderPt.radius >= 5.5 && leaderPt.radius <= 18);
  assert.equal(
    chartModel.quadrantCounts.volSurgeUp +
      chartModel.quadrantCounts.lowVolUp +
      chartModel.quadrantCounts.volSurgeDown +
      chartModel.quadrantCounts.lowVolDown,
    4,
  );

  // Dual-axis toggle: TURNOVER_RATE x PCT_3D
  const chart3d = buildSectorConstituentChartPoints(snap.leadingSectors[0], {
    preferredXMode: 'TURNOVER_RATE',
    preferredYMode: 'PCT_3D',
  });
  assert.equal(chart3d.xAxisMode, 'TURNOVER_RATE');
  assert.equal(chart3d.yAxisMode, 'PCT_3D');

  // Verify integrated dualFeedback, adaptiveStrategy, tierLevel, and arbitrageChain on snapshot
  assert.ok(snap.dualFeedback);
  assert.ok(snap.adaptiveStrategy);
  assert.ok((snap.adaptiveStrategy?.modernAdaptations.length ?? 0) >= 4);
  assert.equal(snap.leadingSectors[0].tierLevel, '主流');
  assert.equal(snap.laggingSectors[0].tierLevel, '退潮观察');
  assert.equal(snap.leadingSectors[0].arbitrageChain?.anchorLeader?.symbol, '600101.SH');
});

test('classifySectorTier maps sectors across 4-tier hierarchy and retreating state', () => {
  const mainstream = classifySectorTier({
    regimeCategory: 'LEADING_RISE',
    regimeState: '主升普涨加速',
    avgPctChg: 2.8,
    threeDayAvgPctChg: 4.5,
    fiveDayAvgPctChg: 6.2,
    advancingPct: 82,
    limitUpCount: 5,
    turnoverSharePct: 5.1,
    turnoverDeltaPct: 25,
    maxConsecutiveBoards: 3,
  });
  assert.equal(mainstream.tierLevel, '主流');

  const subMain = classifySectorTier({
    regimeCategory: 'LEADING_RISE',
    regimeState: '龙头领涨分化',
    avgPctChg: 0.9,
    threeDayAvgPctChg: 2.1,
    fiveDayAvgPctChg: 1.5,
    advancingPct: 52,
    limitUpCount: 2,
    turnoverSharePct: 1.1,
    turnoverDeltaPct: 12,
    maxConsecutiveBoards: 2,
  });
  assert.equal(subMain.tierLevel, '次主流');

  const branch = classifySectorTier({
    regimeCategory: 'LEADING_RISE',
    regimeState: '缩量弱修复',
    avgPctChg: 0.8,
    threeDayAvgPctChg: 0.5,
    fiveDayAvgPctChg: -0.4,
    advancingPct: 62,
    limitUpCount: 0,
    turnoverSharePct: 0.8,
    turnoverDeltaPct: 15,
    maxConsecutiveBoards: 0,
  });
  assert.equal(branch.tierLevel, '支流');

  const nonMain = classifySectorTier({
    regimeCategory: 'NEUTRAL_ROTATION',
    regimeState: '缩量横盘轮动',
    avgPctChg: 0.1,
    threeDayAvgPctChg: -0.2,
    fiveDayAvgPctChg: -0.5,
    advancingPct: 48,
    limitUpCount: 0,
    turnoverSharePct: 0.4,
    turnoverDeltaPct: -12,
    maxConsecutiveBoards: 0,
  });
  assert.equal(nonMain.tierLevel, '非主流');

  const retreat = classifySectorTier({
    regimeCategory: 'LEADING_FALL',
    regimeState: '恐慌放量杀跌',
    avgPctChg: -2.4,
    threeDayAvgPctChg: -3.1,
    fiveDayAvgPctChg: -1.2,
    advancingPct: 15,
    limitUpCount: 0,
    turnoverSharePct: 2.5,
    turnoverDeltaPct: 22,
    maxConsecutiveBoards: 0,
  });
  assert.equal(retreat.tierLevel, '退潮观察');
});

test('computeDualFeedbackMetrics and computeAdaptiveMarketStrategy adapt Yangjia rules to 2026 reality', () => {
  const metaMap: Record<string, InstrumentShortTermMeta> = {
    '600001.SH': { symbol: '600001.SH', name: '昨日强势A', industry: '算力', board: 'SH_MAIN', stStatus: 'NORMAL' },
    '600002.SH': { symbol: '600002.SH', name: '昨日大跌B', industry: '消费', board: 'SH_MAIN', stStatus: 'NORMAL' },
  };
  const prevRows: MarketDailyRow[] = [
    { symbol: '600001.SH', tradeDate: '2026-12-10', open: 10, high: 11, low: 10, close: 11, preClose: 10, pctChg: 10.0, volumeLots: 50000, amountCny: 5.5e7 },
    { symbol: '600002.SH', tradeDate: '2026-12-10', open: 10, high: 10, low: 9.2, close: 9.2, preClose: 10, pctChg: -8.0, volumeLots: 50000, amountCny: 4.6e7 },
  ];
  const latestMap = new Map<string, MarketDailyRow>([
    ['600001.SH', { symbol: '600001.SH', tradeDate: '2026-12-11', open: 11.2, high: 11.6, low: 11.1, close: 11.44, preClose: 11, pctChg: 4.0, volumeLots: 60000, amountCny: 6.8e7 }],
    ['600002.SH', { symbol: '600002.SH', tradeDate: '2026-12-11', open: 9.1, high: 9.15, low: 8.6, close: 8.65, preClose: 9.2, pctChg: -5.98, volumeLots: 70000, amountCny: 6.1e7 }],
  ]);

  const df = computeDualFeedbackMetrics({
    indices: [],
    prevDateRows: prevRows,
    latestBySymbol: latestMap,
    instrumentMetaMap: metaMap,
    allPcts: [-8.5, -6.2, -5.8, -3.2, -1.5, 0.2, 1.1, 2.5, 4.0, 9.9],
    limitDownCount: 22,
    bigDropCount: 3,
    universeCount: 10,
    dailyTurnoversChrono: [1.5e12, 1.6e12, 1.4e12, 1.8e12],
    panicFallingSectorCount: 4,
  });

  assert.equal(df.chasingLoopState, '赚钱效应扩散');
  assert.equal(df.dipBuyingLoopState, '无抵抗崩溃');
  assert.equal(df.strongStockCatchDownRisk, true);
  assert.ok((df.marketVolumeRatioVs5d ?? 0) > 1.1);
  assert.ok((df.tailDropP05Pct ?? 0) < -6);

  const strat = computeAdaptiveMarketStrategy({
    dualFeedback: df,
    advanceRatioPct: 28,
    limitUpCount: 25,
    limitDownCount: 22,
    totalTurnoverCny: 1.8e12,
    mainstreamSectorCount: 0,
  });
  assert.equal(strat.stage, '弱势中段·恐慌崩溃');
  assert.ok(strat.suggestedPositionBandPct[1] <= 30);
  assert.ok(strat.singleStockCapPct <= 15);
  assert.ok(strat.modernAdaptations.some((a) => a.topic.includes('量能基准')));
  assert.ok(strat.modernAdaptations.some((a) => a.topic.includes('越跌越买')));
});

test('evaluateOversoldBounceCandidate enforces ST/one-word veto and penalizes A-B8 heavy-volume limit-down traps', () => {
  // ST veto -> null
  assert.equal(
    evaluateOversoldBounceCandidate({
      symbol: '000004.SZ',
      name: '*ST示例',
      industry: '软件',
      board: 'SZ_MAIN',
      stStatus: 'ST',
      close: 8.2,
      pctChg: -4.8,
      fiveDayPctChg: -15,
      fiveDayHigh: 10.0,
      turnoverCny: 3e8,
      turnoverRatePct: 9.5,
      volExpansionRatio: 1.1,
      closePositionInRange: 0.4,
      isLimitDown: false,
      isOneWordLimitDown: false,
      hadPriorActiveDay: true,
      sectorTurnoverRankPct: 0.9,
    }),
    null,
  );

  // Healthy oversold popular bounce candidate (clean pullback, intraday stabilization, high liquidity)
  const healthy = evaluateOversoldBounceCandidate({
    symbol: '300750.SZ',
    name: '高人气电池',
    industry: '锂电池',
    board: 'CHINEXT',
    stStatus: 'NORMAL',
    close: 16.5,
    pctChg: -3.2,
    fiveDayPctChg: -14.5,
    fiveDayHigh: 20.5,
    turnoverCny: 12e8,
    turnoverRatePct: 11.2,
    volExpansionRatio: 0.95,
    closePositionInRange: 0.62,
    isLimitDown: false,
    isOneWordLimitDown: false,
    hadPriorActiveDay: true,
    sectorTurnoverRankPct: 0.95,
  });
  assert.ok(healthy !== null);
  assert.equal(healthy.rejectedByHeavyLimitDown, false);
  assert.ok(healthy.bounceScore >= 75);

  // Sealed limit-down hard veto -> MUST return null (never recommend sealed limit-down as oversold bounce!)
  assert.equal(
    evaluateOversoldBounceCandidate({
      symbol: '603629.SH',
      name: '利通电子',
      industry: '电子元件',
      board: 'SH_MAIN',
      stStatus: 'NORMAL',
      close: 9.0,
      pctChg: -10.0,
      fiveDayPctChg: -14.0,
      fiveDayHigh: 10.6,
      turnoverCny: 9e8,
      turnoverRatePct: 12.5,
      volExpansionRatio: 2.4,
      closePositionInRange: 0.0,
      isLimitDown: true,
      isOneWordLimitDown: false,
      hadPriorActiveDay: true,
      sectorTurnoverRankPct: 0.9,
    }),
    null,
  );

  // Missing multi-day history (fiveDayPctChg === null) -> MUST return null
  assert.equal(
    evaluateOversoldBounceCandidate({
      symbol: '002685.SZ',
      name: '华东重机',
      industry: '专用设备',
      board: 'SZ_MAIN',
      stStatus: 'NORMAL',
      close: 9.2,
      pctChg: -8.2,
      fiveDayPctChg: null,
      fiveDayHigh: 10.2,
      turnoverCny: 5e8,
      turnoverRatePct: 8.5,
      volExpansionRatio: null,
      closePositionInRange: 0.2,
      isLimitDown: false,
      isOneWordLimitDown: false,
      hadPriorActiveDay: false,
      sectorTurnoverRankPct: 0.8,
    }),
    null,
  );

  // A-B8 heavy-volume near-limit-down trap (not sealed, -9.1% on 2.4x vol) -> flagged & capped <= 38
  const trap = evaluateOversoldBounceCandidate({
    symbol: '600888.SH',
    name: '巨量重挫陷阱',
    industry: '锂电池',
    board: 'SH_MAIN',
    stStatus: 'NORMAL',
    close: 9.09,
    pctChg: -9.1,
    fiveDayPctChg: -14.0,
    fiveDayHigh: 10.6,
    turnoverCny: 9e8,
    turnoverRatePct: 18.5,
    volExpansionRatio: 2.4,
    closePositionInRange: 0.1,
    isLimitDown: false,
    isOneWordLimitDown: false,
    hadPriorActiveDay: true,
    sectorTurnoverRankPct: 0.9,
  });
  assert.ok(trap !== null);
  assert.equal(trap.rejectedByHeavyLimitDown, true);
  assert.ok(trap.bounceScore <= 38);
  assert.ok(trap.chipStructureNote.includes('A-B8'));
});


