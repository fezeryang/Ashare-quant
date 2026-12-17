import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InvestmentStore } from './storage.ts';
import {
  enqueueAiDeliberationJob,
  enrichMarketSectorSnapshotWithAiDeliberation,
  enrichShortTermRadarSnapshotWithAiDeliberation,
  ensureSnapshotAndEnqueueDeliberationJob,
  waitForActiveDeliberationJob,
} from './aiDeliberationService.ts';
import type {
  MarketSectorStructureSnapshot,
  SectorConstituentMove,
  SectorStructureItem,
  ShortTermCandidateStock,
  ShortTermRadarSnapshot,
} from '../domain/types.ts';

function makeMove(overrides: Partial<SectorConstituentMove>): SectorConstituentMove {
  return {
    symbol: '600519.SH',
    name: '贵州茅台',
    industry: '白酒',
    board: 'SH_MAIN',
    stStatus: 'NORMAL',
    direction: 'GAINER',
    close: 1500,
    pctChg: 4.1,
    threeDayPctChg: 6.2,
    fiveDayPctChg: 7.9,
    turnoverCny: 6.2e9,
    turnoverRatePct: 1.7,
    volExpansionRatio: 1.5,
    closePositionInRange: 0.9,
    consecutiveLimitUps: 0,
    consecutiveLimitDowns: 0,
    isLimitUp: false,
    isLimitDown: false,
    isBrokenLimitUp: false,
    isOneWordLimitUp: false,
    stateTag: '趋势放量主升',
    stateReason: '放量趋势走强',
    strategyRoleTag: '低位套利潜伏',
    ...overrides,
  };
}

function seedMarketSnapshot(store: InvestmentStore): MarketSectorStructureSnapshot {
  const s1: SectorStructureItem = {
    industry: '白酒',
    rankByReturn: 1,
    stockCount: 20,
    advancingCount: 15,
    decliningCount: 5,
    flatCount: 0,
    advancingPct: 75,
    limitUpCount: 1,
    limitDownCount: 0,
    brokenLimitUpCount: 0,
    bigRiseCount: 3,
    bigDropCount: 0,
    avgPctChg: 1.8,
    medianPctChg: 1.2,
    weightedPctChg: 2.3,
    weightVsEqualSpreadPct: 0.5,
    threeDayAvgPctChg: 5.1,
    fiveDayAvgPctChg: 7.8,
    totalTurnoverCny: 48e9,
    turnoverSharePct: 3.8,
    turnoverDeltaPct: -11,
    dispersionPct: 8.4,
    regimeCategory: 'LEADING_RISE',
    regimeState: '缩量弱修复',
    regimeRationale: '初筛缩量上涨',
    tierLevel: '次主流',
    tierRationale: '初筛次主流',
    arbitrageChain: null,
    topGainers: [makeMove({})],
    topLosers: [
      makeMove({
        symbol: '000858.SZ',
        name: '五粮液',
        direction: 'LOSER',
        pctChg: -1.2,
        strategyRoleTag: '普通成分',
      }),
    ],
  };

  const snap: MarketSectorStructureSnapshot = {
    snapshotId: 'snap-test-ms',
    tradeDate: '2026-04-16',
    recentTradeDates: ['2026-04-16', '2026-04-15'],
    dataScope: 'FULL_MARKET_TUSHARE',
    indices: [],
    styleDivergence: {
      largeVsSmallSpreadPct: 0.5,
      growthVsMainSpreadPct: -0.3,
      indexVsBreadthStatus: '结构分化震荡',
      headlineVerdict: '结构分化',
      detailNote: '测试',
    },
    marketBreadth: {
      universeCount: 5100,
      advancingCount: 2800,
      decliningCount: 2100,
      flatCount: 200,
      advanceRatioPct: 54.9,
      limitUpCount: 50,
      limitDownCount: 6,
      brokenLimitUpCount: 12,
      bigRiseCount: 160,
      bigDropCount: 50,
      medianPctChg: 0.3,
      avgPctChg: 0.45,
      totalTurnoverCny: 1.28e12,
      turnoverDeltaPct: -5,
    },
    returnDistribution: [],
    sectorCount: 1,
    risingSectorCount: 1,
    fallingSectorCount: 0,
    allSectors: [s1],
    leadingSectors: [s1],
    laggingSectors: [],
    regimeStateSummary: [],
    marketTopGainers: [s1.topGainers[0]],
    marketTopLosers: [s1.topLosers[0]],
    coverageNote: 'test',
    syncedAt: '2026-04-16T08:00:00.000Z',
  };
  store.saveMarketSectorSnapshot(snap);
  return snap;
}

function seedRadarSnapshot(store: InvestmentStore): ShortTermRadarSnapshot {
  const cand: ShortTermCandidateStock = {
    symbol: '300750.SZ',
    name: '宁德时代',
    industry: '电气设备',
    board: 'CHINEXT',
    stStatus: 'NORMAL',
    role: 'PRE_BREAKOUT',
    roleLabel: '先手潜伏候选',
    tradeDate: '2026-04-16',
    close: 245,
    pctChg: 4.5,
    threeDayPctChg: 7.2,
    fiveDayPctChg: 9.8,
    turnoverCny: 8.5e9,
    turnoverRatePct: 3.1,
    volumeRatio: 1.8,
    volExpansionRatio: 1.8,
    circMvCny: 9.2e11,
    peTtm: 18.5,
    consecutiveLimitUps: 0,
    fiveDayLimitUps: 0,
    isLimitUp: false,
    isOneWordLimitUp: false,
    isBrokenLimitUp: false,
    closePositionInRange: 0.89,
    distanceToFiveDayHighPct: -1.2,
    sectorLimitUpCount: 4,
    sectorRank: 2,
    compositeScore: 84,
    anticipationSignals: ['放量阳线'],
    nextDayWatchTrigger: '高开确认',
    invalidationPriceCny: 232,
    riskWarning: null,
    topListNetCny: null,
  };
  const snap: ShortTermRadarSnapshot = {
    snapshotId: 'snap-test-st',
    tradeDate: '2026-04-16',
    recentTradeDates: ['2026-04-16'],
    dataScope: 'FULL_MARKET_TUSHARE',
    topListAvailable: false,
    sentiment: {
      tradeDate: '2026-04-16',
      dataScope: 'FULL_MARKET_TUSHARE',
      universeCount: 5100,
      advancingCount: 2700,
      decliningCount: 2200,
      flatCount: 200,
      advanceRatioPct: 52.9,
      limitUpCount: 54,
      limitDownCount: 7,
      brokenLimitUpCount: 14,
      sealRatePct: 79.4,
      maxConsecutiveBoards: 4,
      consecutiveBoardLadder: [],
      prevLimitUpCount: 30,
      prevLimitUpAvgNextDayPct: 1.5,
      promotionRatePct: 28,
      chinextStarLimitUpCount: 6,
      totalTurnoverCny: 1.3e12,
      turnoverDeltaPct: 3,
      sentimentScore: 68,
      cyclePhase: '启动发酵期',
      cycleRationale: '启动',
      positionPosture: '半仓参与',
    },
    mainlineSectors: [],
    leaders: [],
    capacityCores: [],
    preBreakoutCandidates: [cand],
    newsFlashes: [],
    hotThemes: [],
    focusStockDiagnosis: null,
    coverageNote: 'test',
    syncedAt: '2026-04-16T08:00:00.000Z',
  };
  store.saveShortTermRadarSnapshot(snap);
  return snap;
}

describe('Background AI Deliberation Service (SQLite + Async Worker)', () => {
  it('enqueues non-blocking deepseek-v4-pro job, deduplicates concurrent calls, persists verdicts, and overlays onto snapshots', async () => {
    const store = new InvestmentStore(':memory:');
    const marketSnap = seedMarketSnapshot(store);

    let capturedModel = '';
    const mockFetch: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      capturedModel = body.model;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  sectorVerdicts: [
                    {
                      industry: '白酒',
                      aiRegimeState: '高位分歧震荡',
                      aiTierLevel: '主流',
                      overrideReason: '5日累涨+7.8%后缩量属于强势锁筹分歧，非弱修复',
                      confidence: 87,
                      deliberationSummary: '权重强于等权且5日趋势领涨，缩量属健康换手洗盘。',
                      evidencePoints: ['5日均涨+7.8%', '上涨率75%', '成交占比3.8%'],
                      falsificationCondition: '次日跌破5日均线或上涨率跌破40%',
                      keyRiskFlag: null,
                    },
                  ],
                  stockVerdicts: [
                    {
                      symbol: '600519.SH',
                      aiTacticalRole: '趋势中军',
                      overrideReason: '成交62亿大权重，属趋势中军',
                      confidence: 85,
                      deliberationSummary: '放量收高位，承担白酒板块容量中军锚点。',
                      keyCatalystOrChip: '成交62亿 · 收盘强度90%',
                      invalidationSignal: '跌破1470元',
                      trapWarning: null,
                    },
                  ],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 900, completion_tokens: 320, total_tokens: 1220 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const first = enqueueAiDeliberationJob(
      store,
      { scope: 'MARKET_SECTOR_TAXONOMY' },
      { fetchImpl: mockFetch, apiKeyOverride: 'test-key', baseUrlOverride: 'https://mock.deepseek.local' },
    );
    assert.equal(first.alreadyRunning, false);
    assert.equal(first.job.status, 'QUEUED');
    assert.equal(first.job.modelUsed, 'deepseek-v4-pro');

    // Second concurrent call for same scope+tradeDate must deduplicate
    const second = enqueueAiDeliberationJob(
      store,
      { scope: 'MARKET_SECTOR_TAXONOMY' },
      { fetchImpl: mockFetch, apiKeyOverride: 'test-key', baseUrlOverride: 'https://mock.deepseek.local' },
    );
    assert.equal(second.alreadyRunning, true);
    assert.equal(second.job.jobId, first.job.jobId);

    const finished = await waitForActiveDeliberationJob(first.job.jobId);
    assert.equal(capturedModel, 'deepseek-v4-pro');
    assert.equal(finished?.status, 'COMPLETED');
    assert.equal(finished?.sectorVerdictsCount, 1);
    assert.equal(finished?.stockVerdictsCount, 1);
    assert.equal(finished?.overrideCount, 2);

    // Reload from SQLite and verify overlay
    const enriched = enrichMarketSectorSnapshotWithAiDeliberation(store, marketSnap);
    assert.equal(enriched.allSectors[0].aiDeliberation?.aiRegimeState, '高位分歧震荡');
    assert.equal(enriched.allSectors[0].aiDeliberation?.aiTierLevel, '主流');
    assert.equal(enriched.allSectors[0].aiDeliberation?.overrodeQuantPreScreen, true);
    assert.equal(enriched.allSectors[0].topGainers[0].aiRoleVerdict?.aiTacticalRole, '趋势中军');
    assert.equal(enriched.aiDeliberationJob?.status, 'COMPLETED');
    assert.equal(enriched.aiDeliberatedCoverage?.overrideCount, 2);
  });

  it('records honest FAILED job without fabricating verdicts when upstream fails', async () => {
    const { resetLlmResilienceForTests } = await import('./aiHarnessService.ts');
    resetLlmResilienceForTests();
    const store = new InvestmentStore(':memory:');
    const radarSnap = seedRadarSnapshot(store);

    const failingFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'upstream unavailable' } }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });

    const { job } = enqueueAiDeliberationJob(
      store,
      { scope: 'SHORT_TERM_ROLES' },
      {
        fetchImpl: failingFetch,
        apiKeyOverride: 'test-key',
        baseUrlOverride: 'https://mock.deepseek.local',
        resilience: { retryBaseDelayMs: 12, maxRetries: 1 },
      },
    );
    const finished = await waitForActiveDeliberationJob(job.jobId);
    assert.equal(finished?.status, 'FAILED');
    assert.ok(finished?.errorMessage?.includes('500'));
    assert.equal(finished?.retryCount, 1);

    // Zero fake verdicts written
    const enriched = enrichShortTermRadarSnapshotWithAiDeliberation(store, radarSnap);
    assert.equal(enriched.preBreakoutCandidates[0].aiRoleVerdict, null);
    assert.equal(enriched.aiDeliberationJob?.status, 'FAILED');
    assert.equal(enriched.aiDeliberatedCoverage?.deliberatedStocks, 0);
    resetLlmResilienceForTests();
  });

  it('auto-syncs missing SHORT_TERM_ROLES snapshot via ensureSnapshotAndEnqueueDeliberationJob before enqueueing AI job', async () => {
    const store = new InvestmentStore(':memory:');
    assert.equal(store.getLatestShortTermRadarSnapshot(), null);

    let syncInvoked = 0;
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  stockVerdicts: [
                    {
                      symbol: '300750.SZ',
                      aiTacticalRole: '趋势中军',
                      overrideReason: '85亿成交容量锚定电气设备主线',
                      confidence: 86,
                      deliberationSummary: '放量上行贴近5日高点，属板块核心趋势中军。',
                      keyCatalystOrChip: '成交85亿 · 换手3.1%',
                      invalidationSignal: '跌破232元',
                      trapWarning: null,
                    },
                  ],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 400, completion_tokens: 160, total_tokens: 560 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const { job, alreadyRunning, autoSyncedSnapshot } = await ensureSnapshotAndEnqueueDeliberationJob(
      store,
      { scope: 'SHORT_TERM_ROLES' },
      {
        syncShortTermRadar: async () => {
          syncInvoked += 1;
          seedRadarSnapshot(store);
        },
      },
      {
        fetchImpl: mockFetch,
        apiKeyOverride: 'test-key',
        baseUrlOverride: 'https://mock.deepseek.local',
      },
    );

    assert.equal(syncInvoked, 1, 'Should auto-sync missing short-term radar snapshot once');
    assert.equal(autoSyncedSnapshot, true);
    assert.equal(alreadyRunning, false);
    assert.equal(job.scope, 'SHORT_TERM_ROLES');

    const finished = await waitForActiveDeliberationJob(job.jobId);
    assert.equal(finished?.status, 'COMPLETED');
    assert.equal(finished?.stockVerdictsCount, 1);
  });
});
