import assert from 'node:assert/strict';
import test from 'node:test';
import { computeDcfAndSensitivityValuation } from './financialModel.ts';
import {
  computeReverseDcfInsight,
  computeStockFullDiagnosis,
  computeStockTechnicalIndicators,
} from './stockPredictiveEngine.ts';
import type {
  DailyBar,
  DcfAssumptionInput,
  FinancialStatementRecord,
  MarketSectorStructureSnapshot,
  SectorStructureItem,
} from '../domain/types.ts';

function buildTrendBars(days = 65, drift = 0.006, startPrice = 50): DailyBar[] {
  const out: DailyBar[] = [];
  let p = startPrice;
  const baseDate = new Date('2026-08-03T00:00:00Z');
  for (let i = 0; i < days; i += 1) {
    const date = new Date(baseDate.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    const open = Number(p.toFixed(2));
    const close = Number((p * (1 + drift + (i % 3 === 0 ? 0.004 : -0.002))).toFixed(2));
    const high = Number((Math.max(open, close) * 1.012).toFixed(2));
    const low = Number((Math.min(open, close) * 0.99).toFixed(2));
    out.push({
      date,
      open,
      close,
      high,
      low,
      volumeLots: i === days - 1 ? 26000 : 12000 + (i % 5) * 400,
      adjustment: 'QFQ',
      origin: 'SIMULATED',
      source: 'unit-test',
    });
    p = close;
  }
  return out;
}

test('computeStockTechnicalIndicators computes MACD, RSI14, KDJ, VWAP20/60, ATR14 and support/resistance', () => {
  const bars = buildTrendBars(65, 0.005, 40);
  const tech = computeStockTechnicalIndicators(bars);
  assert.ok(tech !== null);
  assert.equal(tech.barCount, 65);
  assert.ok(tech.ma5 !== null && tech.ma20 !== null && tech.ma60 !== null);
  assert.ok(tech.macdDif !== null && tech.macdDea !== null && tech.macdHist !== null);
  assert.ok(tech.rsi14 !== null && tech.rsi14 >= 0 && tech.rsi14 <= 100);
  assert.ok(tech.kdjK !== null && tech.kdjD !== null && tech.kdjJ !== null);
  assert.ok(tech.atr14 !== null && tech.atr14 > 0);
  assert.ok(tech.vwap20 !== null && tech.vwap60 !== null);
  assert.ok(tech.priceVsVwap20Pct !== null);
  assert.ok(tech.volRatio20d !== null && tech.volRatio20d > 1.5);
  assert.ok(tech.supportLevels.length > 0);
  assert.ok(tech.volumePriceSignals.length > 0);

  // Fewer than 5 bars returns null honestly (never fabricates)
  assert.equal(computeStockTechnicalIndicators(bars.slice(0, 4)), null);
});

test('computeReverseDcfInsight solves implied 5Y FCF CAGR accurately and flags dual-feedback posture', () => {
  const baseAssump: DcfAssumptionInput = {
    symbol: '600519.SH',
    currentPriceCny: null,
    baseFcfCny: 600e8,
    netCashCny: 1000e8,
    sharesOutstanding: 12.56e8,
    fcfGrowthRatePct: 12.0,
    waccPct: 9.0,
    terminalGrowthPct: 2.5,
    projectionYears: 5,
    latestEpsCny: 60,
    latestBpsCny: 180,
  };
  // Compute exact DCF intrinsic value at 12.0% FCF growth, then feed that price back into Reverse DCF
  const exactVal = computeDcfAndSensitivityValuation(baseAssump);
  const assumpAtFairPrice: DcfAssumptionInput = {
    ...baseAssump,
    currentPriceCny: exactVal.intrinsicValuePerShareCny,
    fcfGrowthRatePct: 8.0,
  };
  const valAtModel = computeDcfAndSensitivityValuation(assumpAtFairPrice);

  const mockSector = {
    industry: '白酒',
    tierLevel: '主流',
    regimeState: '主升普涨加速',
    avgPctChg: 3.1,
  } as unknown as SectorStructureItem;

  const mockMarket = {
    adaptiveStrategy: {
      stage: '主升共振进攻期',
      suggestedPositionBandPct: [55, 75],
      singleStockCapPct: 20,
    },
    dualFeedback: {
      strongStockCatchDownRisk: false,
    },
  } as unknown as MarketSectorStructureSnapshot;

  const rev = computeReverseDcfInsight({
    assumptions: assumpAtFairPrice,
    dcfIntrinsicPriceCny: valAtModel.intrinsicValuePerShareCny,
    marginOfSafetyPct: valAtModel.marginOfSafetyPct,
    sectorItem: mockSector,
    marketSnapshot: mockMarket,
  });

  assert.ok(rev.impliedFcfGrowthPct !== null);
  assert.ok(
    Math.abs(rev.impliedFcfGrowthPct - 12.0) < 0.25,
    `expected implied FCF growth ~12.0%, got ${rev.impliedFcfGrowthPct}`,
  );
  assert.ok(rev.marketRegimeTimingVerdict.includes('主升共振进攻期'));
  assert.ok(rev.combinedActionPosture.length > 10);
});

test('computeStockFullDiagnosis synthesizes 5-dimension scores and 1-5D 3-scenario ATR corridors', () => {
  const bars = buildTrendBars(65, 0.004, 100);
  const latestClose = bars[bars.length - 1].close;
  const fin: FinancialStatementRecord = {
    symbol: '600519.SH',
    secName: '贵州茅台',
    reportDate: '2025-12-31',
    reportName: '2025年报',
    disclosedDate: '2026-04-02',
    revisedDate: null,
    origin: 'SIMULATED',
    source: 'unit-test',
    totalOperateIncomeCny: 1600e8,
    operateCostCny: 130e8,
    parentNetProfitCny: 820e8,
    deductNetProfitCny: 810e8,
    grossMarginPct: 91.5,
    netMarginPct: 51.2,
    totalAssetsCny: 2900e8,
    totalLiabilitiesCny: 550e8,
    totalEquityCny: 2350e8,
    monetaryFundsCny: 1650e8,
    accountsReceivableCny: 1e8,
    inventoryCny: 460e8,
    accountsPayableCny: 30e8,
    debtToAssetPct: 19.0,
    balanceIdentityDiffCny: 0,
    operatingCashFlowCny: 860e8,
    capexCny: 60e8,
    freeCashFlowCny: 800e8,
    investingCashFlowCny: -90e8,
    financingCashFlowCny: -550e8,
    epsCny: 65,
    bpsCny: 187,
    roePct: 34.8,
    assetTurnover: 0.55,
    equityMultiplier: 1.23,
    estimatedShares: 12.56e8,
  };

  const input:Parameters<typeof computeStockFullDiagnosis>[0]={
    symbol: '600519.SH',
    secName: '贵州茅台',
    board: 'SH_MAIN',
    stStatus: 'NORMAL',
    industry: '白酒',
    asOfDate: bars[bars.length - 1].date,
    dailyBars: bars,
    dailyBasic: {
      symbol: '600519.SH',
      tradeDate: bars[bars.length - 1].date,
      close: latestClose,
      turnoverRatePct: 0.45,
      volumeRatio: 1.4,
      peTtm: 21.5,
      pb: 7.2,
      psTtm: 10.5,
      dvTtmPct: 3.4,
      totalMvCny: latestClose * 12.56e8,
      circMvCny: latestClose * 12.56e8,
      origin: 'SIMULATED',
      source: 'unit-test',
    },
    latestPrice: latestClose,
    financials: [fin],
    midShortDecomposition: null,
    marketSnapshot: null,
  };
  const diag=computeStockFullDiagnosis(input);
  const bank=computeStockFullDiagnosis({...input,industry:'银行'});
  assert.equal(bank.valuationAnchor.dcfIntrinsicPriceCny,null);
  assert.match(bank.valuationAnchor.valuationSummary,/金融企业/);
  assert.equal(diag.symbol, '600519.SH');
  assert.ok(diag.compositeScore !== null && diag.compositeScore >= 0 && diag.compositeScore <= 100);
  assert.equal(diag.dimensions.length, 5);
  assert.equal(diag.predictiveScenarios.length, 3);
  const bull = diag.predictiveScenarios.find((s) => s.id === 'BULL_BREAKOUT');
  const bear = diag.predictiveScenarios.find((s) => s.id === 'BEAR_INVALIDATION');
  assert.ok(bull && bear);
  assert.ok(bull.targetPriceHigh > latestClose);
  assert.ok(bear.targetPriceLow < latestClose);
  assert.ok(diag.nextDayWatchChecklist.length > 0);
  assert.ok(diag.riskRedlines.length > 0);
});

test('diagnosis with short history cannot invent volatility, full windows, volume or a composite',()=>{
  const dailyBars=buildTrendBars(10);
  const diagnosis=computeStockFullDiagnosis({dailyBars,symbol:'600519.SH',board:'SH_MAIN',industry:'',stStatus:'NORMAL',
    asOfDate:dailyBars.at(-1)!.date,secName:'测试',latestPrice:dailyBars.at(-1)!.close,dailyBasic:null,
    financials:[],marketSnapshot:null,midShortDecomposition:null});
  assert.equal(diagnosis.compositeScore,null);
  assert.deepEqual(diagnosis.predictiveScenarios,[]);
  assert.equal(diagnosis.technicals?.vwap20,null);
  assert.equal(computeStockTechnicalIndicators(buildTrendBars(20))?.volRatio20d,null);
  assert.equal(computeStockTechnicalIndicators(buildTrendBars(59))?.vwap60,null);
  assert.equal(computeStockTechnicalIndicators(buildTrendBars(60).map(b=>({...b,volumeLots:0})))?.vwap20,null);
  assert.equal(computeStockTechnicalIndicators([...dailyBars,dailyBars[0]]),null);
});
