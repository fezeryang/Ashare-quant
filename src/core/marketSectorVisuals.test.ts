import test from 'node:test';
import assert from 'node:assert/strict';
import type { DualFeedbackMetrics, SectorStructureItem } from '../domain/types.ts';
import {
  computeDualFeedbackCoordinates,
  computeRadarPolygonPoints,
  computeSectorPeerFingerprint,
  normalizeActionScenarios,
  normalizeMarketSectorAiVisualBoard,
} from './marketSectorVisuals.ts';

function makeSector(
  name: string,
  rank: number,
  avg: number,
  adv: number,
  turnShare: number,
  disp: number,
  spread: number,
  threeD: number | null,
  fiveD: number | null,
): SectorStructureItem {
  return {
    industry: name,
    rankByReturn: rank,
    stockCount: 25,
    advancingCount: Math.round((adv / 100) * 25),
    decliningCount: 25 - Math.round((adv / 100) * 25),
    flatCount: 0,
    advancingPct: adv,
    limitUpCount: avg > 2 ? 4 : 0,
    limitDownCount: avg < -2 ? 2 : 0,
    brokenLimitUpCount: 1,
    bigRiseCount: avg > 2 ? 7 : 1,
    bigDropCount: avg < -2 ? 5 : 0,
    avgPctChg: avg,
    medianPctChg: avg - 0.1,
    weightedPctChg: avg + spread,
    weightVsEqualSpreadPct: spread,
    threeDayAvgPctChg: threeD,
    fiveDayAvgPctChg: fiveD,
    totalTurnoverCny: turnShare * 1e10,
    turnoverSharePct: turnShare,
    turnoverDeltaPct: 12.5,
    dispersionPct: disp,
    regimeCategory: avg >= 0.5 ? 'LEADING_RISE' : avg <= -0.5 ? 'LEADING_FALL' : 'NEUTRAL_ROTATION',
    regimeState: avg >= 0.5 ? '主升普涨加速' : avg <= -0.5 ? '恐慌放量杀跌' : '缩量横盘轮动',
    regimeRationale: 'test',
    topGainers: [],
    topLosers: [],
  };
}

test('computeSectorPeerFingerprint calculates accurate percentiles, weight skew, and trajectory slope', () => {
  const s1 = makeSector('火力发电', 1, 3.2, 88, 2.5, 9.5, 0.7, 3.0, 4.0);
  const s2 = makeSector('银行', 2, 0.4, 55, 4.0, 4.2, 0.1, 0.5, 1.0);
  const s3 = makeSector('旅游景点', 3, -2.4, 18, 1.2, 16.4, -0.8, -1.5, -2.0);
  const all = [s1, s2, s3];

  const fpStrong = computeSectorPeerFingerprint(s1, all);
  assert.equal(fpStrong.totalSectors, 3);
  assert.equal(fpStrong.tracks.length, 5);
  const retTrack = fpStrong.tracks.find((t) => t.id === 'RETURN');
  assert.ok(retTrack && retTrack.percentile !== null && retTrack.percentile > 80);
  assert.equal(fpStrong.weightSkewLabel, '大权重显著领拉');
  assert.equal(fpStrong.trajectorySlopeLabel, '加速走强');
  assert.equal(fpStrong.brokenBoardRatePct, 20); // 1 / (4 + 1)

  const fpWeak = computeSectorPeerFingerprint(s3, all);
  assert.equal(fpWeak.weightSkewLabel, '中小题材弹性占优');
  assert.equal(fpWeak.trajectorySlopeLabel, '加速走弱');
});

test('computeDualFeedbackCoordinates maps chasing & dip-buying readings into exact quadrants', () => {
  const baseDf: DualFeedbackMetrics = {
    prevLimitUpCount: 45,
    prevLimitUpNextDayAvgPct: 2.3,
    prevLimitUpPromotionRatePct: 28,
    prevTop20SampleCount: 20,
    prevTop20NextDayAvgPct: 2.1,
    prevTop20PositiveRatePct: 75,
    chasingLoopState: '赚钱效应扩散',
    prevBottom20SampleCount: 20,
    prevBottom20NextDayAvgPct: 0.4,
    prevBottom20StabilizeRatePct: 70,
    prevLaggingSectorsNextDayAvgPct: 0.3,
    dipBuyingLoopState: '超跌止跌企稳',
    strongStockCatchDownRisk: false,
    tailDropP05Pct: -2.8,
    bigDropRatioPct: 2.4,
    marketVolumeRatioVs5d: 1.15,
    indexMa5BiasPct: 0.6,
    oversoldFourConditionsMetCount: 1,
    oversoldConditionDetails: [],
  };

  const attack = computeDualFeedbackCoordinates(baseDf);
  assert.equal(attack.hasLiveCoordinates, true);
  assert.equal(attack.quadrantId, 'RESONANCE_ATTACK');
  assert.ok(attack.xNormalized !== null && attack.xNormalized > 60 && attack.yNormalized === 70);

  const defense = computeDualFeedbackCoordinates({
    ...baseDf,
    prevLimitUpNextDayAvgPct: -1.8,
    prevBottom20StabilizeRatePct: 32,
  });
  assert.equal(defense.hasLiveCoordinates, true);
  assert.equal(defense.quadrantId, 'CATCH_DOWN_RISK');
  assert.ok(defense.xNormalized !== null && defense.xNormalized < 35 && defense.yNormalized === 32);

  // Zero-fabrication guard: missing prior-day history MUST NOT fabricate (0, 50) in CATCH_DOWN_RISK
  const missing = computeDualFeedbackCoordinates({
    ...baseDf,
    prevLimitUpCount: 0,
    prevLimitUpNextDayAvgPct: null,
    prevTop20NextDayAvgPct: null,
    prevBottom20StabilizeRatePct: null,
  });
  assert.equal(missing.hasLiveCoordinates, false);
  assert.equal(missing.quadrantId, 'INSUFFICIENT_DATA');
  assert.equal(missing.xNormalized, null);
  assert.equal(missing.yNormalized, null);
});

test('computeSectorPeerFingerprint strictly refuses to fabricate 3D percentile or slope when history is null', () => {
  const sNoHist = makeSector('旅游酒店', 1, 3.1, 80, 1.8, 9.0, 0.2, null, null);
  const fp = computeSectorPeerFingerprint(sNoHist, [sNoHist]);
  const m3Track = fp.tracks.find((t) => t.id === 'MOMENTUM_3D');
  assert.ok(m3Track);
  assert.equal(m3Track.percentile, null);
  assert.equal(m3Track.marketMedianDisplay, '缺历史');
  assert.equal(fp.trajectorySlopeLabel, '历史数据不足');
  assert.equal(fp.trajectory[0].value, null);
  assert.equal(fp.trajectory[1].value, null);
  assert.equal(fp.trajectory[2].value, 3.1);
});

test('normalizeActionScenarios rescales probabilities strictly to 100 and normalizeMarketSectorAiVisualBoard validates structure', () => {
  const scenarios = normalizeActionScenarios([
    {
      scenarioType: 'CONTINUATION',
      title: '放量主升延续',
      probabilityPct: 50,
      triggerCondition: '板块成交维持≥前日85%',
      actionPlan: '观察低位套利承接',
      invalidationLine: '龙头炸板翻绿',
      suggestedExposurePct: 60,
      watchSymbols: ['600519.SH'],
    },
    {
      scenarioType: 'DIVERGENCE_ROTATION',
      title: '高位分歧换手',
      probabilityPct: 40,
      triggerCondition: '领涨冲高回落',
      actionPlan: '不追高等待分歧回踩',
      invalidationLine: '跌破5日均线',
      suggestedExposurePct: 30,
      watchSymbols: [],
    },
    {
      scenarioType: 'INVALIDATION_RISK',
      title: '破位证伪撤退',
      probabilityPct: 30,
      triggerCondition: '上涨率跌破30%',
      actionPlan: '防守减仓',
      invalidationLine: '跌停家数≥3',
      suggestedExposurePct: 10,
      watchSymbols: [],
    },
  ]);

  assert.equal(scenarios.length, 3);
  assert.equal(
    scenarios.reduce((s, x) => s + x.probabilityPct, 0),
    100,
  );

  // Empty/missing raw visualBoard must return null (never fabricate!)
  assert.equal(normalizeMarketSectorAiVisualBoard(null), null);
  assert.equal(normalizeMarketSectorAiVisualBoard({}), null);

  const valid = normalizeMarketSectorAiVisualBoard({
    marketRegimeLabel: '轮动分化进攻',
    marketExposureCapPct: 55,
    macroDimensions: [
      { dimension: '资金承接度', score: 120, verdict: '量能放大', evidenceMetric: '量比 1.15x' },
    ],
    capitalRotationFlows: [
      {
        fromLabel: '旅游景点',
        toLabel: '火力发电',
        targetSector: '火力发电',
        strength: 5,
        flowNature: '高低切换套利',
        evidence: '成交增+28%',
      },
    ],
    actionScenarios: scenarios,
    riskMatrix: [
      {
        title: '高位半导体退潮',
        category: '高位退潮',
        severity: 'HIGH',
        probabilityPct: 72,
        impactScore: 80,
        triggerSignal: '下跌家数超70%',
        mitigationAction: '严禁左侧接飞刀',
        affectedSectors: ['半导体'],
      },
    ],
  });

  assert.ok(valid);
  assert.equal(valid.macroDimensions[0].score, 100); // clamped from 120
  assert.equal(valid.capitalRotationFlows[0].targetSector, '火力发电');
  assert.equal(valid.riskMatrix[0].severity, 'HIGH');
});

test('computeRadarPolygonPoints produces bounded SVG coordinates for 5 dimensions', () => {
  const pts = computeRadarPolygonPoints(
    [
      { dimension: '资金承接', score: 80 },
      { dimension: '趋势持续', score: 70 },
      { dimension: '宽度健康', score: 90 },
      { dimension: '筹码安全', score: 60 },
      { dimension: '赔率空间', score: 50 },
    ],
    140,
    140,
    100,
  );
  assert.equal(pts.length, 5);
  assert.equal(pts[0].x, 140);
  assert.equal(pts[0].y, 60); // top vertex: cy - 0.8 * 100
});
