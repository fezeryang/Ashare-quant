import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  deliberateStockRealTimeState,
  fetchAndSaveStockMicroSnapshot,
  fetchStockBoardPeers,
  getStockBoardPeersAndRelationship,
  getStockResearchChartSeries,
  getStockResearchWorkspace,
  refreshStockRealTimeState,
  STOCK_REALTIME_AI_DEFAULT_EFFORT,
  STOCK_REALTIME_AI_DEFAULT_MODEL,
} from './stockResearchService.ts';
import { resetLlmResilienceForTests } from './aiHarnessService.ts';
import type { StockResearchMicroSnapshot } from '../domain/types.ts';
import { InvestmentStore } from './storage.ts';

function createTempStore(): { store: InvestmentStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-stock-research-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const store = new InvestmentStore(dbPath);
  return {
    store,
    cleanup: () => {
      try {
        store.close();
      } catch {
        // ignore
      }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('stockResearchService integration', () => {
  it('fetches, persists, and serves live 5-level micro + belonging boards + portfolio holding context', async () => {
    const { store, cleanup } = createTempStore();
    try {
      // Seed a portfolio position so portfolioHolding matches 000063.SZ
      store.createPortfolio('personal-main', '个人实盘主账簿', 'REAL_READONLY');
      store.appendLedgerEntry({
        portfolioId: 'personal-main',
        entryType: 'DEPOSIT',
        symbol: null,
        quantity: 0,
        priceCny: 0,
        cashDeltaCny: 200000,
        feeCny: 0,
        taxCny: 0,
        tradeDate: '2026-12-01',
        note: 'test deposit',
      });
      store.appendLedgerEntry({
        portfolioId: 'personal-main',
        entryType: 'BUY',
        symbol: '000063.SZ',
        quantity: 1000,
        priceCny: 31.2,
        cashDeltaCny: -31207.8,
        feeCny: 7.8,
        taxCny: 0,
        tradeDate: '2026-12-10',
        note: 'test buy ZTE',
      });

      const qtParts = new Array(60).fill('');
      qtParts[1] = '中兴通讯';
      qtParts[2] = '000063';
      qtParts[3] = '33.50';
      qtParts[4] = '32.00';
      qtParts[5] = '32.20';
      qtParts[6] = '254000';
      qtParts[7] = '142000';
      qtParts[8] = '112000';
      qtParts[9] = '33.50';
      qtParts[10] = '1200';
      qtParts[19] = '33.51';
      qtParts[20] = '400';
      qtParts[30] = '20261217150000';
      qtParts[31] = '1.50';
      qtParts[32] = '4.69';
      qtParts[33] = '33.90';
      qtParts[34] = '32.10';
      qtParts[38] = '2.84';
      qtParts[39] = '22.1';
      qtParts[44] = '1340.5';
      qtParts[45] = '1602.3';
      qtParts[46] = '2.30';
      qtParts[47] = '35.20';
      qtParts[48] = '28.80';
      qtParts[49] = '1.42';
      qtParts[51] = '33.12';
      qtParts[52] = '21.5';
      qtParts[57] = '84124.8';

      const mockFetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('qt.gtimg.cn')) {
          return new Response(`v_sz000063="${qtParts.join('~')}";`, { status: 200 });
        }
        if (url.includes('trends2/get')) {
          return new Response(
            JSON.stringify({
              data: {
                trends: [
                  '2026-12-17 09:30,32.20,32.40,32.50,32.15,3200,10368000,32.35',
                  '2026-12-17 15:00,33.48,33.50,33.52,33.45,5100,17085000,33.12',
                ],
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes('details/get')) {
          return new Response(
            JSON.stringify({
              data: { details: ['15:00:00,33.50,210,12,2'] },
            }),
            { status: 200 },
          );
        }
        if (url.includes('slist/get')) {
          return new Response(
            JSON.stringify({
              data: {
                diff: [
                  {
                    f12: 'BK0448',
                    f14: '通信设备',
                    f3: 245,
                    f62: 1850000000,
                    f184: 412,
                    f128: '中兴通讯',
                    f140: '000063',
                  },
                  {
                    f12: 'BK1116',
                    f14: '6G概念',
                    f3: 318,
                    f62: 920000000,
                    f184: 506,
                    f128: '三维通信',
                    f140: '002115',
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes('clist/get')) {
          return new Response(
            JSON.stringify({
              data: {
                diff: [
                  {
                    f12: '000063',
                    f14: '中兴通讯',
                    f2: 33.5,
                    f3: 4.69,
                    f8: 2.84,
                    f10: 1.42,
                    f62: 412000000,
                    f20: 160230000000,
                    f21: 134050000000,
                  },
                  {
                    f12: '300502',
                    f14: '新易盛',
                    f2: 112.4,
                    f3: 3.12,
                    f8: 4.15,
                    f10: 1.18,
                    f62: 185000000,
                    f20: 79000000000,
                    f21: 71000000000,
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        return new Response('', { status: 404 });
      }) as typeof fetch;

      const micro = await fetchAndSaveStockMicroSnapshot(store, '000063.SZ', {
        fetchImpl: mockFetch,
      });
      assert.equal(micro.orderBook?.name, '中兴通讯');
      assert.equal(micro.orderBook?.lastPrice, 33.5);
      assert.equal(micro.belongingBoards.length, 2);
      assert.equal(micro.primaryBoardCode, 'BK0448');
      assert.equal(micro.primaryBoardPeers.length, 2);
      assert.equal(micro.primaryBoardPeers[0].isTarget, true);

      // Verify board switcher endpoint + relationship payload
      const altPeers = await fetchStockBoardPeers('000063.SZ', 'BK1116', mockFetch);
      assert.equal(altPeers.length, 2);
      const relRes = await getStockBoardPeersAndRelationship(store, '000063.SZ', 'BK1116', mockFetch);
      assert.equal(relRes.relationship?.boardName, '6G概念');
      assert.equal(relRes.relationship?.targetRankByPct, 1);
      assert.equal(relRes.realtimeState.sectorRelationState.boardName, '6G概念');
      assert.equal(relRes.realtimeState.peerCompetitionState.targetRankByPct, 1);

      // Verify unified workspace bundle loaded from SQLite
      const bundle = await getStockResearchWorkspace(store, '000063.SZ', {
        autoSyncMicro: false,
      });
      assert.equal(bundle.symbol, '000063.SZ');
      assert.equal(bundle.secName, '中兴通讯');
      assert.equal(bundle.micro?.orderBook?.lastPrice, 33.5);
      assert.equal(bundle.capitalHorizons.length, 4);
      assert.ok(bundle.tacticalProfile.traps.length >= 6);
      assert.equal(bundle.primarySectorRelation?.boardName, '通信设备');
      assert.equal(bundle.primarySectorRelation?.excessAlphaPct, 2.24);
      assert.equal(bundle.realtimeState.compositeStateLabel, '板块领涨主升');
      assert.equal(bundle.realtimeState.sectorRelationState.belongingBoardsCount, 2);
      assert.ok(bundle.portfolioHolding !== null);
      assert.equal(bundle.portfolioHolding?.heldShares, 1000);

      // Verify fast realtime state refresh respects preferredBoardCode
      const refreshed = await refreshStockRealTimeState(store, '000063.SZ', {
        preferredBoardCode: 'BK1116',
        fetchImpl: mockFetch,
      });
      assert.equal(refreshed.realtimeState.sectorRelationState.boardCode, 'BK1116');
      assert.equal(refreshed.realtimeState.sectorRelationState.boardName, '6G概念');
    } finally {
      cleanup();
    }
  });

  it('fails closed with UNAVAILABLE channel statuses when upstream probes fail', async () => {
    const { store, cleanup } = createTempStore();
    try {
      const failingFetch = (async () => new Response('down', { status: 503 })) as typeof fetch;
      const micro = await fetchAndSaveStockMicroSnapshot(store, '600519.SH', {
        fetchImpl: failingFetch,
      });
      assert.equal(micro.orderBook, null);
      assert.equal(micro.tickPrints.length, 0);
      assert.equal(micro.belongingBoards.length, 0);
      assert.ok(micro.channelStatus.every((c) => c.status === 'UNAVAILABLE'));
    } finally {
      cleanup();
    }
  });

  it('serves 5d intraday, 15m Tencent mkline failover (STAR share->lot), day K-line, and rejects invalid periods', async () => {
    const { store, cleanup } = createTempStore();
    try {
      const multiMockFetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('trends2/get') && url.includes('ndays=5')) {
          return new Response(
            JSON.stringify({
              data: {
                preClose: 118.4,
                trends: [
                  '2026-12-16 09:30,118.50,119.00,119.10,118.40,1200,14280000,118.85',
                  '2026-12-17 15:00,120.00,120.15,120.20,119.95,1800,21627000,119.90',
                ],
              },
            }),
            { status: 200 },
          );
        }
        // Fail Eastmoney kline on 15m so it exercises Tencent mkline failover
        if (url.includes('kline/get') && url.includes('klt=15')) {
          return new Response('upstream 502', { status: 502 });
        }
        if (url.includes('kline/mkline')) {
          return new Response(
            JSON.stringify({
              data: {
                sh688981: {
                  m15: [
                    ['202612171000', '120.00', '120.60', '120.80', '119.90', '253800'],
                    ['202612171015', '120.60', '121.20', '121.50', '120.40', '180000'],
                  ],
                },
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes('kline/get') && url.includes('klt=101')) {
          return new Response(
            JSON.stringify({
              data: {
                preKPrice: 115.0,
                klines: [
                  '2026-12-16,115.20,118.40,118.90,115.00,25400,300000000,3.39,2.96,3.40,1.28',
                  '2026-12-17,118.50,120.15,120.50,118.10,28100,336000000,2.03,1.48,1.75,1.41',
                ],
              },
            }),
            { status: 200 },
          );
        }
        return new Response('', { status: 404 });
      }) as typeof fetch;

      const chart5d = await getStockResearchChartSeries(store, '688981.SH', '5d', 'QFQ', {
        fetchImpl: multiMockFetch,
      });
      assert.equal(chart5d.mode, 'INTRADAY');
      assert.equal(chart5d.dataOrigin, 'REAL_PUBLIC_PROBE');
      assert.equal(chart5d.intradayTrends.length, 2);
      assert.equal(chart5d.intradayTrends[0]?.date, '2026-12-16');

      const chart15m = await getStockResearchChartSeries(store, '688981.SH', '15m', 'QFQ', {
        fetchImpl: multiMockFetch,
      });
      assert.equal(chart15m.mode, 'KLINE');
      assert.equal(chart15m.dataOrigin, 'REAL_PUBLIC_PROBE');
      assert.match(chart15m.source, /腾讯分钟 K 线备源/);
      assert.equal(chart15m.candles.length, 2);
      assert.equal(chart15m.candles[0]?.volumeLots, 2538);

      const chartDay = await getStockResearchChartSeries(store, '688981.SH', 'day', 'QFQ', {
        fetchImpl: multiMockFetch,
      });
      assert.equal(chartDay.mode, 'KLINE');
      assert.equal(chartDay.dataOrigin, 'REAL_PUBLIC_PROBE');
      assert.equal(chartDay.candles.length, 2);
      assert.equal(store.getDailyBars('688981.SH', 'day', 'QFQ').length, 2);

      await assert.rejects(
        () => getStockResearchChartSeries(store, '688981.SH', '99m', 'QFQ', { fetchImpl: multiMockFetch }),
        /不支持的周期参数/,
      );
    } finally {
      cleanup();
    }
  });

  it('fails over fetchStockBoardPeers from clist/get 502 to RPT_F10_CORETHEME_BOARDTYPE + Tencent + StockNew', async () => {
    const qtRow = (code: string, name: string, price: string, prev: string, pct: string, tr: string, mv: string) => {
      const f = new Array(60).fill('');
      f[1] = name;
      f[2] = code;
      f[3] = price;
      f[4] = prev;
      f[5] = prev;
      f[6] = '10000';
      f[32] = pct;
      f[33] = price;
      f[34] = prev;
      f[37] = '50000';
      f[38] = tr;
      f[44] = mv;
      f[45] = mv;
      f[49] = '1.25';
      const pref = code.startsWith('6') ? `sh${code}` : `sz${code}`;
      return `v_${pref}="${f.join('~')}";`;
    };

    const failoverFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('clist/get')) {
        return new Response('502 Bad Gateway', { status: 502 });
      }
      if (url.includes('RPT_F10_CORETHEME_BOARDTYPE')) {
        return new Response(
          JSON.stringify({
            result: {
              data: [
                { SECUCODE: '600519.SH', SECURITY_NAME_ABBR: '贵州茅台' },
                { SECUCODE: '000858.SZ', SECURITY_NAME_ABBR: '五粮液' },
                { SECUCODE: '000568.SZ', SECURITY_NAME_ABBR: '泸州老窖' },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('qt.gtimg.cn')) {
        const body = [
          qtRow('600519', 'Maotai', '1516.44', '1486.40', '2.02', '0.27', '18956'),
          qtRow('000858', 'Wuliangye', '128.50', '126.00', '1.98', '0.75', '4980'),
          qtRow('000568', 'Luzhou', '87.50', '87.59', '-0.10', '0.62', '1280'),
        ].join('\n');
        return new Response(body, { status: 200 });
      }
      if (url.includes('RPT_DMSK_TS_STOCKNEW')) {
        return new Response(
          JSON.stringify({
            result: {
              data: [
                { SECUCODE: '600519.SH', PRIME_INFLOW: -137000000, CHANGE_RATE: 2.02, CLOSE_PRICE: 1516.44, TURNOVERRATE: 0.27 },
                { SECUCODE: '000858.SZ', PRIME_INFLOW: 85000000, CHANGE_RATE: 1.98, CLOSE_PRICE: 128.5, TURNOVERRATE: 0.75 },
                { SECUCODE: '000568.SZ', PRIME_INFLOW: -110000000, CHANGE_RATE: -0.1, CLOSE_PRICE: 87.5, TURNOVERRATE: 0.62 },
              ],
            },
          }),
          { status: 200 },
        );
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const peers = await fetchStockBoardPeers('600519.SH', 'BK0896', failoverFetch, {
      boardName: '白酒Ⅱ',
    });
    assert.equal(peers.length, 3);
    assert.equal(peers[0]?.symbol, '600519.SH');
    assert.equal(peers[0]?.isTarget, true);
    assert.equal(peers[1]?.symbol, '000858.SZ');
    assert.equal(peers[1]?.mainNetCny, 85000000);
    assert.equal(peers[2]?.symbol, '000568.SZ');
  });

  it('deliberateStockRealTimeState defaults to MiniMax-M4 + medium effort, streams SSE CoT, persists to SQLite, and tracks board drift', async () => {
    resetLlmResilienceForTests();
    const { store, cleanup } = createTempStore();
    try {
      store.saveStockResearchMicroSnapshot({
        symbol: '600519.SH',
        tradeDate: '2026-12-18',
        syncedAt: '2026-12-18T14:30:00.000Z',
        primaryBoardCode: 'BK0896',
        primaryBoardName: '白酒Ⅱ',
        orderBook: {
          symbol: '600519.SH',
          name: '贵州茅台',
          source: 'tencent',
          origin: 'REAL_PUBLIC_PROBE',
          tradingStatusLabel: '盘中交易',
          eventTime: '2026-12-18 14:30:00 Asia/Shanghai',
          lastPrice: 1520,
          prevClose: 1488,
          openPrice: 1492,
          highPrice: 1526,
          lowPrice: 1486,
          avgPrice: 1509,
          changeAmt: 32,
          changePct: 2.15,
          volumeLots: 31000,
          turnoverCny: 4.68e9,
          turnoverRatePct: 0.25,
          volumeRatio: 1.15,
          limitUpPrice: 1636.8,
          limitDownPrice: 1339.2,
          outerVolumeLots: 18000,
          innerVolumeLots: 13000,
          afterHoursVolumeLots: null,
          afterHoursTurnoverCny: null,
          entrustRatioPct: 12.5,
          entrustDiffLots: 120,
          asks: [],
          bids: [],
          bvpsCny: null,
          roePct: null,
          epsCny: null,
          peDynamic: 22.1,
          peTtm: 21.8,
          pb: 7.5,
          dividendYieldTtmPct: 3.1,
          totalShares: null,
          floatShares: null,
          totalMvCny: 1.91e12,
          circMvCny: 1.91e12,
        },
        intradayTrends: [],
        tickPrints: [{ time: '14:29:00', price: 1520, volumeLots: 60, orderCount: 1, side: 'BUY' }],
        belongingBoards: [
          { boardCode: 'BK0896', boardName: '白酒Ⅱ', boardType: 'INDUSTRY', pctChg: 0.9, mainNetCny: 3.2e8, mainNetRatioPct: 2.1, leadStockName: '贵州茅台', leadStockSymbol: '600519.SH' },
          { boardCode: 'BK0800', boardName: '高股息概念', boardType: 'CONCEPT', pctChg: -0.3, mainNetCny: -1.1e8, mainNetRatioPct: -0.8, leadStockName: '长江电力', leadStockSymbol: '600900.SH' },
        ],
        primaryBoardPeers: [
          { symbol: '600519.SH', name: '贵州茅台', price: 1520, pctChg: 2.15, turnoverRatePct: 0.25, volumeRatio: 1.15, mainNetCny: 2.1e8, totalMvCny: 1.91e12, circMvCny: 1.91e12, isTarget: true },
          { symbol: '000858.SZ', name: '五粮液', price: 131, pctChg: 0.7, turnoverRatePct: 0.4, volumeRatio: 0.95, mainNetCny: 5e7, totalMvCny: 5.0e11, circMvCny: 5.0e11, isTarget: false },
        ],
        channelStatus: [],
      });

      assert.equal(STOCK_REALTIME_AI_DEFAULT_MODEL, 'MiniMax-M4');
      assert.equal(STOCK_REALTIME_AI_DEFAULT_EFFORT, 'medium');

      let capturedRequestBody: Record<string, unknown> | null = null;
      const aiPayload = {
        compositeStateLabel: '中军放量稳推',
        compositeTone: 'POSITIVE',
        selfStatusLabel: '均价上方稳买承接',
        selfTone: 'POSITIVE',
        sectorRelationLabel: '板块领涨核心',
        sectorTone: 'STRONG',
        peerCompetitionLabel: '白酒容量中军 (#1/2)',
        competitionTone: 'STRONG',
        quantQualityAssessment: '中等可信·局部有缺口',
        confidencePct: 79,
        overrodeQuantPreScreen: false,
        overrideSummary: null,
        crossDateSynthesis: '贵州茅台盘口站稳分时均价且外盘买比58%，配合白酒板块领涨，呈大市值中军稳推格局。',
        intradayMicroJudgment: '现价高出分时均价0.73%，五档委比+12.5%，机构大单承接稳健。',
        sectorAndPeerJudgment: '白酒Ⅱ当日+0.90%，贵州茅台超额+1.25%居榜首。',
        actionPosture: '只读跟踪1509元日内均价支撑，不追偏离过远脉冲。',
        keyTriggers: ['回踩1509元均价获支撑'],
        riskWarnings: ['跨日K线样本不足20日已限制置信上限'],
        dataQualityCaveats: ['历史前复权日线缺失，仅基于实时盘口与同业对照审计'],
        focusedAnswer: '当前属于放量温和稳推，现价高于分时均价0.73%，超额板块+1.25%，防守先看1509元均价。',
      };

      const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/chat/completions')) {
          capturedRequestBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
          const sse = [
            `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: '正在核验跨日期样本与均价偏离...' } }] })}\n\n`,
            `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(aiPayload) } }] })}\n\n`,
            `data: ${JSON.stringify({ usage: { prompt_tokens: 420, completion_tokens: 180, total_tokens: 600 } })}\n\n`,
            'data: [DONE]\n\n',
          ].join('');
          return new Response(sse, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
          });
        }
        return new Response('', { status: 404 });
      }) as typeof fetch;

      const progressStages: string[] = [];
      const res = await deliberateStockRealTimeState(
        store,
        {
          symbol: '600519.SH',
          boardCode: 'BK0896',
          customQuestion: '当前拉升是真强还是诱多派发？',
        },
        {
          fetchImpl: mockFetch,
          apiKeyOverride: 'test-minimax-key',
          baseUrlOverride: 'https://api.minimaxi.com/v1',
          onProgress: (ev) => progressStages.push(ev.stage),
        },
      );

      assert.ok(capturedRequestBody !== null);
      const reqPayload = capturedRequestBody as unknown as Record<string, unknown>;
      assert.equal(reqPayload.model, 'MiniMax-M4');
      assert.equal(reqPayload.reasoning_effort, 'medium');
      assert.equal(reqPayload.reasoning_split, true);
      assert.ok(progressStages.includes('delta'));
      assert.equal(res.aiDeliberation.modelUsed, 'MiniMax-M4');
      assert.equal(res.aiDeliberation.thinkingEffort, 'medium');
      assert.equal(res.aiDeliberation.focusedQuestion, '当前拉升是真强还是诱多派发？');
      assert.match(res.aiDeliberation.focusedAnswer ?? '', /1509/);
      assert.equal(res.realtimeState.verdictSource, 'AI_DELIBERATED');
      assert.equal(res.realtimeState.compositeStateLabel, '中军放量稳推');
      assert.equal(res.realtimeState.aiFreshness, 'LIVE_ALIGNED');

      // Verify persistence + hydration across getStockResearchWorkspace
      const hydrated = await getStockResearchWorkspace(store, '600519.SH', {
        autoSyncMicro: false,
      });
      assert.equal(hydrated.realtimeState.verdictSource, 'AI_DELIBERATED');
      assert.equal(hydrated.realtimeState.aiDeliberation?.deliberationId, res.aiDeliberation.deliberationId);
      assert.equal(hydrated.realtimeState.aiDeliberation?.focusedQuestion, '当前拉升是真强还是诱多派发？');
      assert.match(hydrated.realtimeState.aiDeliberation?.focusedAnswer ?? '', /1509/);
      assert.equal(hydrated.realtimeState.aiFreshness, 'LIVE_ALIGNED');

      // Switching to another board marks aiFreshness === 'BOARD_CHANGED'
      const switchedBoard = await getStockBoardPeersAndRelationship(store, '600519.SH', 'BK0800', mockFetch);
      assert.equal(switchedBoard.realtimeState.aiFreshness, 'BOARD_CHANGED');
    } finally {
      cleanup();
    }
  });

  it('populates industryRankLabel, leaderCycleStage, broadIndices, and aligned dates across workspace and peer switch', async () => {
    const { store, cleanup } = createTempStore();
    try {
      store.upsertInstrument('600519.SH', '贵州茅台', true);

      const micro: StockResearchMicroSnapshot = {
        symbol: '600519.SH',
        tradeDate: '2026-12-18',
        syncedAt: '2026-12-18T07:30:00.000Z',
        orderBook: {
          symbol: '600519.SH',
          name: '贵州茅台',
          source: 'tencent',
          origin: 'REAL_PUBLIC_PROBE',
          tradingStatusLabel: '已收盘',
          eventTime: '2026-12-18 15:00:00 Asia/Shanghai',
          lastPrice: 1520,
          prevClose: 1500,
          openPrice: 1505,
          highPrice: 1525,
          lowPrice: 1500,
          avgPrice: 1512,
          changeAmt: 20,
          changePct: 1.33,
          volumeLots: 30000,
          turnoverCny: 4_500_000_000,
          turnoverRatePct: 0.24,
          volumeRatio: 1.12,
          limitUpPrice: 1650,
          limitDownPrice: 1350,
          outerVolumeLots: 18000,
          innerVolumeLots: 12000,
          afterHoursVolumeLots: null,
          afterHoursTurnoverCny: null,
          entrustRatioPct: 12,
          entrustDiffLots: 25,
          asks: [],
          bids: [],
          bvpsCny: null,
          roePct: null,
          epsCny: null,
          peDynamic: null,
          peTtm: 22.1,
          pb: 7.5,
          dividendYieldTtmPct: null,
          totalShares: null,
          floatShares: null,
          totalMvCny: 1_900_000_000_000,
          circMvCny: 1_900_000_000_000,
        },
        intradayTrends: [],
        tickPrints: [
          { time: '14:55:00', price: 1520, volumeLots: 60, orderCount: 1, side: 'BUY' },
          { time: '14:56:00', price: 1519.5, volumeLots: 80, orderCount: 2, side: 'SELL' },
        ],
        belongingBoards: [
          {
            boardCode: 'BK0896',
            boardName: '白酒',
            boardType: 'INDUSTRY',
            pctChg: 0.85,
            mainNetCny: 420_000_000,
            mainNetRatioPct: 2.3,
            leadStockName: '五粮液',
            leadStockSymbol: '000858.SZ',
          },
        ],
        primaryBoardCode: 'BK0896',
        primaryBoardName: '白酒',
        primaryBoardPeers: [],
        channelStatus: [],
      };
      store.saveStockResearchMicroSnapshot(micro);

      store.saveMarketSectorSnapshot({
        snapshotId: 'ms-test-1',
        tradeDate: '2026-12-18',
        recentTradeDates: ['2026-12-18'],
        dataScope: 'FULL_MARKET_EASTMONEY_PUBLIC',
        sectorCount: 110,
        indices: [
          {
            symbol: '000001.SH',
            name: '上证指数',
            category: 'BROAD',
            lastPrice: 3360,
            prevClose: 3375,
            open: 3370,
            high: 3378,
            low: 3352,
            changePct: -0.44,
            fiveDayPctChg: -0.8,
            twentyDayPctChg: 1.2,
            ma5: 3368,
            ma20: 3340,
            aboveMa5: false,
            aboveMa20: true,
            turnoverCny: 480_000_000_000,
            volExpansionRatio: 1.05,
            closePositionInRange: 30,
            sparklineCloses: [3360],
            regimeTag: '箱体震荡',
            regimeNote: '震荡',
            tradeDate: '2026-12-18',
            origin: 'REAL_PUBLIC_PROBE',
            source: 'tencent',
          },
        ],
        allSectors: [
          {
            industry: '白酒',
            stockCount: 20,
            advancingCount: 16,
            decliningCount: 4,
            advancingRatioPct: 80,
            avgPctChg: 1.85,
            threeDayAvgPctChg: 3.1,
            turnoverCny: 18_000_000_000,
            turnoverSharePct: 2.4,
            avgTurnoverRatePct: 2.1,
            avgVolumeRatio: 1.3,
            rankByReturn: 4,
            tierLevel: '主线领涨',
            regimeState: '放量主升突破',
            topGainers: [],
            topLosers: [],
          },
        ],
        adaptiveStrategy: {
          stage: '结构主升进攻期',
          recommendedMode: '主线热点进攻',
          singleStockCapPct: 25,
          totalPositionCapPct: 80,
          rationale: '主线清晰',
          updatedAt: '2026-12-18T07:30:00.000Z',
        },
        marketBreadth: {
          universeCount: 5100,
          advancingCount: 2900,
          decliningCount: 2000,
          flatCount: 200,
          limitUpCount: 60,
          limitDownCount: 5,
          advancingRatioPct: 56.9,
          medianPctChg: 0.35,
          totalTurnoverCny: 1_200_000_000_000,
        },
        styleDivergence: {
          largeVsSmallSpreadPct: 0.2,
          growthVsMainSpreadPct: -0.3,
          indexVsBreadthStatus: '结构分化震荡',
          note: '分化',
        },
        dualFeedback: {
          marketVolumeRatioVs5d: 1.08,
          summary: '平稳',
        },
        marketTopGainers: [],
        marketTopLosers: [],
        syncedAt: '2026-12-18T07:30:00.000Z',
        createdAt: '2026-12-18T07:30:00.000Z',
      } as never);

      store.saveLeaderCycleSnapshot({
        snapshotId: 'lc-test-1',
        tradeDate: '2026-12-18',
        dataScope: 'REAL_PUBLIC_PROBE',
        trackedDates: ['2026-12-18'],
        cycleStage: '新周期破局启动期',
        cycleNote: '梯队完整',
        oldCycleStocks: [],
        newLeaderCandidates: [],
        broadIndices: [],
        channelHealth: [],
        syncedAt: '2026-12-18T07:30:00.000Z',
        createdAt: '2026-12-18T07:30:00.000Z',
      } as never);

      const mockFetch = (async () => new Response('', { status: 503 })) as typeof fetch;

      const ws = await getStockResearchWorkspace(store, '600519.SH', {
        autoSyncMicro: false,
        fetchImpl: mockFetch,
      });
      assert.equal(ws.realtimeState.crossDateContext.marketSectorTradeDate, '2026-12-18');
      assert.equal(ws.realtimeState.crossDateContext.leaderCycleTradeDate, '2026-12-18');
      assert.equal(ws.realtimeState.crossDateContext.marketStage, '结构主升进攻期');
      assert.equal(ws.realtimeState.crossDateContext.leaderCycleStage, '新周期破局启动期');
      assert.match(ws.realtimeState.crossDateContext.industryRankLabel ?? '', /白酒.*#4\/110/);
      assert.equal(ws.realtimeState.crossDateContext.matchedIndexBenchmark?.symbol, '000001.SH');
      assert.equal(ws.realtimeState.crossDateContext.counterMarketLabel, '逆大盘走强');
      assert.equal(ws.realtimeState.crossDateContext.alphaVsIndexPct, 1.77);
      assert.ok(ws.realtimeState.crossDateContext.marketTape !== null);
      assert.equal(ws.realtimeState.crossDateContext.marketTape?.marketStage, '结构主升进攻期');
      assert.equal(ws.realtimeState.crossDateContext.marketTape?.leaderCycleStage, '新周期破局启动期');

      const peerRes = await getStockBoardPeersAndRelationship(store, '600519.SH', 'BK0896', mockFetch);
      assert.match(peerRes.realtimeState.crossDateContext.industryRankLabel ?? '', /白酒.*#4\/110/);
      assert.equal(peerRes.realtimeState.crossDateContext.leaderCycleStage, '新周期破局启动期');
      assert.equal(peerRes.realtimeState.crossDateContext.matchedIndexBenchmark?.symbol, '000001.SH');
      assert.ok(peerRes.realtimeState.crossDateContext.marketTape !== null);
    } finally {
      cleanup();
    }
  });
});


