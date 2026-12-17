import crypto from 'node:crypto';
import { parseAShareSymbol } from '../core/ashareRules.ts';
import { getShanghaiParts } from '../core/calendar.ts';
import {
  assertSafeLeaderCycleUrl,
  buildLeaderCycleAiPrompts,
  computeLeaderCycleSnapshot,
  parseEastmoneyBoardFlows,
  parseEastmoneyDtPool,
  parseEastmoneyQsPool,
  parseEastmoneyZbPool,
  parseEastmoneyZtPool,
  parseLeaderCycleAiOutput,
  parseMarketCapitalFlowDays,
  parseMarketMarginDays,
  type EastmoneyBoardFlowRow,
  type EastmoneyZtPoolRow,
  type PerStockEnrichmentInput,
} from '../core/leaderCycleEngine.ts';
import {
  parseEastmoneyMarginDays,
} from '../core/stockIntelDossier.ts';
import type {
  DailyBar,
  DragonTigerStockSummary,
  ForecastPipelineStep,
  LeaderCycleAiAnalysisRecord,
  LeaderCycleSnapshot,
  LlmResilienceTelemetry,
  LlmStreamingProgressPayload,
  ResearchTokenUsage,
  StockCapitalFlowDay,
  ThinkingEffort,
} from '../domain/types.ts';
import {
  accumulateUsage,
  callLlmChatCompletions,
  type LlmResilienceOptions,
  resolveServerLlmExecution,
} from './aiHarnessService.ts';
import { parseSinaDailyKline, parseTencentDailyKline } from '../core/parsers.ts';
import {
  fetchBatchLiveLeaderQuotes,
  fetchFullMarketPublicBundle,
  fetchMultiDayStockMainFlows,
} from './eastmoneyFullMarketService.ts';
import { fetchBroadIndicesWithRegime } from './marketSectorService.ts';
import { fetchPublic7x24NewsFlashes } from './shortTermRadarService.ts';
import type { InvestmentStore } from './storage.ts';

const EM_UT = '7eea3edcaed734bea9cbfc24409ed989';

function getRecentWeekdayStrings(baseDateIso: string, count = 22): string[] {
  const parts = baseDateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
  const out: string[] = [];
  let guard = 0;
  while (out.length < count && guard < 45) {
    const dow = dt.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      out.push(`${y}-${m}-${d}`);
    }
    dt.setUTCDate(dt.getUTCDate() - 1);
    guard += 1;
  }
  return out;
}

async function fetchAllowlistedJson(
  rawUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs = 7000,
  retries = 1,
): Promise<{ ok: boolean; json: unknown | null }> {
  const safeUrl = assertSafeLeaderCycleUrl(rawUrl).toString();
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(safeUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvestmentOS/0.98',
          Accept: 'application/json, text/plain, */*',
        },
      });
      if (res.ok) {
        const text = await res.text();
        const cleaned = text.trim().replace(/^\(/, '').replace(/\);?$/, '');
        if (cleaned && (cleaned.startsWith('{') || cleaned.startsWith('['))) {
          return { ok: true, json: JSON.parse(cleaned) as unknown };
        }
      }
    } catch {
      // retry below if attempts remain
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return { ok: false, json: null };
}

function toPrefixedExchangeSymbol(symbol: string): string {
  const p = parseAShareSymbol(symbol);
  if (p.exchange === 'SH') return `sh${p.code}`;
  if (p.exchange === 'BJ') return `bj${p.code}`;
  return `sz${p.code}`;
}

async function fetchFastPublicKlineForLeader(
  store: InvestmentStore,
  symbol: string,
  fetchImpl: typeof fetch,
): Promise<DailyBar[]> {
  const parsed = parseAShareSymbol(symbol);
  const prefixed = toPrefixedExchangeSymbol(parsed.symbol);
  // 1. Primary: Tencent QFQ 60-day K-lines (~150ms)
  const tencentUrl = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${prefixed},day,,,60,qfq`;
  const tcRes = await fetchAllowlistedJson(tencentUrl, fetchImpl, 3800, 0);
  if (tcRes.ok && tcRes.json) {
    const bars = parseTencentDailyKline(tcRes.json, prefixed, 'day', 'QFQ');
    if (bars.length >= 10) {
      store.saveDailyBars(parsed.symbol, 'day', bars);
      return store.getDailyBars(parsed.symbol, 'day', 'QFQ');
    }
  }
  // 2. Instant fallback: Sina daily K-lines (~200ms, covers BJ & any Tencent-throttled symbol)
  const sinaUrl = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${prefixed}&scale=240&ma=no&datalen=45`;
  const sinaRes = await fetchAllowlistedJson(sinaUrl, fetchImpl, 4000, 0);
  if (sinaRes.ok && sinaRes.json) {
    const bars = parseSinaDailyKline(sinaRes.json);
    if (bars.length >= 10) {
      store.saveDailyBars(parsed.symbol, 'day', bars);
      return bars;
    }
  }
  return store.getDailyBars(parsed.symbol, 'day', 'QFQ');
}

async function fetchStockDeepBarsAndMargin(
  store: InvestmentStore,
  symbol: string,
  fetchImpl: typeof fetch,
): Promise<Pick<PerStockEnrichmentInput, 'bars' | 'marginDays'>> {
  const parsed = parseAShareSymbol(symbol);
  const code = parsed.code;
  const marginUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=DATE&sortTypes=-1&pageSize=8&pageNumber=1&reportName=RPTA_WEB_RZRQ_GGMX&columns=SCODE,SECNAME,DATE,RZYE,RZMRE,RZCHE,RZJME,RQYL,RQMCL,RZRQYE&filter=${encodeURIComponent(`(SCODE="${code}")`)}`;

  // Check if local daily_bars already has fresh bars; if fewer than 22 bars, fetch fast public K-lines (never stalling on Tushare retries)
  let bars: DailyBar[] = store.getDailyBars(parsed.symbol, 'day', 'QFQ');
  const needsKline = bars.length < 22;

  const [marginRes] = await Promise.all([
    fetchAllowlistedJson(marginUrl, fetchImpl, 3500, 0),
    needsKline
      ? fetchFastPublicKlineForLeader(store, parsed.symbol, fetchImpl)
          .then((syncedBars) => {
            if (syncedBars.length > 0) bars = syncedBars;
          })
          .catch(() => {
            // Keep existing bars honestly without fabricating
          })
      : Promise.resolve(),
  ]);

  return {
    bars,
    marginDays: marginRes.ok ? parseEastmoneyMarginDays(marginRes.json) : [],
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Synchronize live 15-trading-day A-share Leader Cycle Snapshot from real public Eastmoney Datacenter & Tencent endpoints:
 * - Multi-day ZT pools (last 15 trading days) -> full cycle wave trajectory, promotion rate & multi-day theme persistence
 * - Historical ZB (broken) & DT (limit-down) pools (last 12 trading days) -> daily seal rate & multi-day decay/ice-point detection
 * - Full-market ~5,200 A-share cross-section (`RPT_DMSK_TS_STOCKNEW`) -> full-market breadth, 100% real industry main flows, non-ZT trend capacity leaders & per-stock main/super-large flow
 * - 8 broad indices (`qt.gtimg.cn` + 25D K-lines) -> macro regime & MA5/MA20 position
 * - Today's full Dragon-Tiger List (`RPT_BILLBOARD_DAILYDETAILSBUY/SELL`) -> institutional / northbound / hot-money seats
 * - Live 7x24 financial flash news (`np-listapi.eastmoney.com` + Sina) -> real catalysts for deepseek-v4-pro
 * - SQLite-accumulated market on-exchange main/retail flows & 20D off-exchange margin balance/net-buy
 * - Batch Tencent OHLC + 30D QFQ K-lines + Eastmoney flow enrichment for ALL old-cycle leaders, new-leader candidates & non-ZT trend capacity leaders
 */
export async function syncLeaderCycleSnapshot(
  store: InvestmentStore,
  options?: { fetchImpl?: typeof fetch },
): Promise<LeaderCycleSnapshot> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const nowParts = getShanghaiParts(new Date());
  const candidateDates = getRecentWeekdayStrings(nowParts.dateStr, 22);

  // 1. Fetch 15-day ZT pools (batched cleanly) + full-market bundle + broad indices + live 7x24 news + market flow/margin in parallel
  const fetchZtBatch = async (): Promise<
    Array<{ requestedDate: string; ok: boolean; json: unknown | null }>
  > => {
    const results: Array<{ requestedDate: string; ok: boolean; json: unknown | null }> = [];
    for (let i = 0; i < candidateDates.length; i += 6) {
      const slice = candidateDates.slice(i, i + 6);
      const batchRes = await Promise.all(
        slice.map(async (iso) => {
          const url = `https://push2ex.eastmoney.com/getTopicZTPool?ut=${EM_UT}&dpt=wz.ztzt&Pageindex=0&pagesize=80&sort=lbc%3Adesc&date=${iso.replace(/-/g, '')}`;
          const res = await fetchAllowlistedJson(url, fetchImpl, 6500, 1);
          return { requestedDate: iso, ...res };
        }),
      );
      results.push(...batchRes);
    }
    return results;
  };

  const [
    ztResults,
    fullMarketBundle,
    broadIndexSnapshots,
    liveNewsFlashes,
    industryRes,
    conceptRes,
    marketFlowRes,
    marketMarginRes,
  ] = await Promise.all([
    fetchZtBatch(),
    fetchFullMarketPublicBundle(store, { fetchImpl }).catch(() => null),
    fetchBroadIndicesWithRegime(fetchImpl).catch(() => []),
    fetchPublic7x24NewsFlashes(fetchImpl).catch(() => []),
    fetchAllowlistedJson(
      'https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=90&po=1&np=1&fltt=2&invt=2&fid=f62&fs=m:90+t:2&fields=f12,f14,f2,f3,f6,f8,f62,f104,f105,f128,f140,f136',
      fetchImpl,
      2500,
      0,
    ),
    fetchAllowlistedJson(
      'https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=60&po=1&np=1&fltt=2&invt=2&fid=f62&fs=m:90+t:3&fields=f12,f14,f2,f3,f6,f8,f62,f104,f105,f128,f140,f136',
      fetchImpl,
      2500,
      0,
    ),
    (async () => {
      const his = await fetchAllowlistedJson(
        'https://push2his.eastmoney.com/api/qt/stock/fflow/daykline/get?lmt=10&klt=101&secid=1.000001&secid2=0.399001&fields1=f1,f2,f3,f7&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61,f62,f63,f64,f65',
        fetchImpl,
        2500,
        0,
      );
      if (his.ok && parseMarketCapitalFlowDays(his.json).length >= 2) return his;
      return fetchAllowlistedJson(
        'https://push2.eastmoney.com/api/qt/stock/fflow/daykline/get?lmt=10&klt=101&secid=1.000001&secid2=0.399001&fields1=f1,f2,f3,f7&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61,f62,f63,f64,f65',
        fetchImpl,
        3000,
        0,
      );
    })(),
    fetchAllowlistedJson(
      'https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=DIM_DATE&sortTypes=-1&pageSize=20&pageNumber=1&reportName=RPTA_RZRQ_LSHJ&columns=ALL',
      fetchImpl,
      7000,
    ),
  ]);

  // Merge rock-solid full-market aggregated industry flows (100% immune to clist/get 502) + optional clist industry/concept boards
  const boardFlowByName = new Map<string, EastmoneyBoardFlowRow>();
  if (fullMarketBundle) {
    for (const bf of fullMarketBundle.aggregatedBoardFlows) {
      boardFlowByName.set(bf.name, bf);
    }
  }
  const clistFlows = [
    ...(industryRes.ok ? parseEastmoneyBoardFlows(industryRes.json) : []),
    ...(conceptRes.ok ? parseEastmoneyBoardFlows(conceptRes.json) : []),
  ];
  for (const bf of clistFlows) {
    if (!boardFlowByName.has(bf.name)) {
      boardFlowByName.set(bf.name, bf);
    }
  }
  const boardFlows = Array.from(boardFlowByName.values());

  // Persist live market capital flow days in SQLite so multi-day history accumulates honestly over sessions
  const liveMarketCapitalDays = marketFlowRes.ok ? parseMarketCapitalFlowDays(marketFlowRes.json) : [];
  if (liveMarketCapitalDays.length > 0) {
    store.upsertMarketCapitalFlowDays(liveMarketCapitalDays);
  }
  const persistedMarketCapitalDays = store.listRecentMarketCapitalFlowDays(15);
  const marketCapitalDays =
    persistedMarketCapitalDays.length >= liveMarketCapitalDays.length
      ? persistedMarketCapitalDays
      : liveMarketCapitalDays;

  const marketMarginDays = marketMarginRes.ok ? parseMarketMarginDays(marketMarginRes.json) : [];
  const knownTradingDates = new Set<string>([
    ...marketCapitalDays.map((d) => d.tradeDate),
    ...marketMarginDays.map((d) => d.tradeDate),
    ...(fullMarketBundle?.tradeDate ? [fullMarketBundle.tradeDate] : []),
    nowParts.dateStr,
  ]);

  // Deduplicate returned ZT pools by real tradeDate & content signature (handles holidays / non-trading days cleanly)
  const ztByDate = new Map<string, { tradeDate: string; totalCount: number; rows: EastmoneyZtPoolRow[] }>();
  const seenSignatures = new Set<string>();
  for (const r of ztResults) {
    if (!r.ok || !r.json) continue;
    if (knownTradingDates.size >= 12 && !knownTradingDates.has(r.requestedDate)) continue;
    const parsed = parseEastmoneyZtPool(r.json, r.requestedDate);
    if (parsed.rows.length === 0) continue;
    const sig = `${parsed.totalCount}:${parsed.rows.slice(0, 3).map((x) => `${x.symbol}@${x.boards}`).join(',')}`;
    if (!ztByDate.has(parsed.tradeDate) && !seenSignatures.has(sig)) {
      seenSignatures.add(sig);
      ztByDate.set(parsed.tradeDate, parsed);
    }
  }

  const dailyZtPools = Array.from(ztByDate.values())
    .sort((a, b) => a.tradeDate.localeCompare(b.tradeDate))
    .slice(-15);

  const latestTradeDate =
    dailyZtPools[dailyZtPools.length - 1]?.tradeDate ??
    fullMarketBundle?.tradeDate ??
    nowParts.dateStr;
  const compactDate = latestTradeDate.replace(/-/g, '');

  // 2. Fetch historical ZB (broken) & DT (limit-down) pools across the latest 12 trading days + today's QS pool!
  const zbDtDates = dailyZtPools.slice(-12).map((d) => d.tradeDate);
  if (!zbDtDates.includes(latestTradeDate)) zbDtDates.push(latestTradeDate);

  const dailyZbPools: Array<{ tradeDate: string; totalCount: number; rows: ReturnType<typeof parseEastmoneyZbPool>['rows'] }> = [];
  const dailyDtPools: Array<{ tradeDate: string; totalCount: number; rows: ReturnType<typeof parseEastmoneyDtPool>['rows'] }> = [];

  const qsResPromise = fetchAllowlistedJson(
    `https://push2ex.eastmoney.com/getTopicQSPool?ut=${EM_UT}&dpt=wz.ztzt&Pageindex=0&pagesize=50&sort=zdp%3Adesc&date=${compactDate}`,
    fetchImpl,
    7000,
  );

  for (let i = 0; i < zbDtDates.length; i += 6) {
    const slice = zbDtDates.slice(i, i + 6);
    const batch = await Promise.all(
      slice.map(async (iso) => {
        const cDate = iso.replace(/-/g, '');
        const isLatest = iso === latestTradeDate;
        const pz = isLatest ? 60 : 40;
        const [zbRes, dtRes] = await Promise.all([
          fetchAllowlistedJson(
            `https://push2ex.eastmoney.com/getTopicZBPool?ut=${EM_UT}&dpt=wz.ztzt&Pageindex=0&pagesize=${pz}&sort=fbt%3Aasc&date=${cDate}`,
            fetchImpl,
            5500,
            1,
          ),
          fetchAllowlistedJson(
            `https://push2ex.eastmoney.com/getTopicDTPool?ut=${EM_UT}&dpt=wz.ztzt&Pageindex=0&pagesize=${pz}&sort=fund%3Aasc&date=${cDate}`,
            fetchImpl,
            5500,
            1,
          ),
        ]);
        return { iso, zbRes, dtRes };
      }),
    );
    for (const item of batch) {
      if (item.zbRes.ok && item.zbRes.json) {
        dailyZbPools.push(parseEastmoneyZbPool(item.zbRes.json, item.iso));
      }
      if (item.dtRes.ok && item.dtRes.json) {
        dailyDtPools.push(parseEastmoneyDtPool(item.dtRes.json, item.iso));
      }
    }
  }

  const qsRes = await qsResPromise;

  const todayZbPool =
    dailyZbPools.find((p) => p.tradeDate === latestTradeDate) ?? {
      tradeDate: latestTradeDate,
      totalCount: 0,
      rows: [],
    };
  const todayDtPool =
    dailyDtPools.find((p) => p.tradeDate === latestTradeDate) ?? {
      tradeDate: latestTradeDate,
      totalCount: 0,
      rows: [],
    };
  const todayQsPool = qsRes.ok
    ? parseEastmoneyQsPool(qsRes.json, latestTradeDate)
    : { tradeDate: latestTradeDate, totalCount: 0, rows: [] };

  // 3. Collect ALL previous-cycle multi-board leaders (across 15D!) + today's ZT/DT/QS + Non-Limit-Up Trend Capacity Leaders
  const prevPools = dailyZtPools.slice(0, -1);
  const todayPool = dailyZtPools[dailyZtPools.length - 1] ?? {
    tradeDate: latestTradeDate,
    totalCount: 0,
    rows: [],
  };

  const prevBoardRank = new Map<string, { peak: number; days: number; recentDays: number }>();
  const recent5DateSet = new Set(prevPools.slice(-5).map((d) => d.tradeDate));
  for (const day of prevPools) {
    const isRecent5 = recent5DateSet.has(day.tradeDate);
    for (const row of day.rows) {
      const cur = prevBoardRank.get(row.symbol) ?? { peak: 0, days: 0, recentDays: 0 };
      cur.peak = Math.max(cur.peak, row.boards);
      cur.days += 1;
      if (isRecent5) cur.recentDays += 1;
      prevBoardRank.set(row.symbol, cur);
    }
  }
  const prevOldTargetSyms = Array.from(prevBoardRank.entries())
    .filter(([, st]) => st.peak >= 3 || (st.peak >= 2 && st.recentDays >= 1) || st.days >= 3)
    .sort(
      (a, b) =>
        b[1].peak * 10 +
        b[1].days * 4 +
        b[1].recentDays * 6 -
        (a[1].peak * 10 + a[1].days * 4 + a[1].recentDays * 6),
    )
    .slice(0, 28)
    .map(([sym]) => sym);

  const todayZtSymSet = new Set(todayPool.rows.map((r) => r.symbol));
  const todayDtSymSet = new Set(todayDtPool.rows.map((r) => r.symbol));
  const oldTargetSymSet = new Set(prevOldTargetSyms);

  // Discover real Non-Limit-Up Institutional Trend Capacity Leaders (趋势主升中军) from ~5,200 full-market cross-section
  const trendLeaderCandidates = (fullMarketBundle?.stocks ?? [])
    .filter((s) => {
      if (todayZtSymSet.has(s.symbol) || todayDtSymSet.has(s.symbol) || oldTargetSymSet.has(s.symbol)) {
        return false;
      }
      if (s.symbol.endsWith('.BJ') || /ST|退/i.test(s.name)) return false;
      const is20cm = s.symbol.startsWith('30') || s.symbol.startsWith('688');
      const upperPct = is20cm ? 18.8 : 9.6;
      if (s.pctChg < 3.2 || s.pctChg >= upperPct) return false;
      if (s.turnoverCny < 2e9) return false; // >= 20亿 real capacity
      if (s.mainNetCny === null || s.mainNetCny < 8e7) return false; // >= 8000万 real main inflow
      if (s.primeCost20d !== null && s.primeCost20d > 0 && s.close < s.primeCost20d * 1.04) {
        return false; // must already be trending above 20-day institutional cost
      }
      return true;
    })
    .sort(
      (a, b) =>
        (b.mainNetCny ?? 0) + b.turnoverCny * 0.08 - ((a.mainNetCny ?? 0) + a.turnoverCny * 0.08),
    )
    .slice(0, 5);

  const todayNewTargetSyms = [
    ...todayPool.rows.slice(0, 24).map((r) => r.symbol),
    ...todayDtPool.rows.slice(0, 10).map((r) => r.symbol),
    ...todayQsPool.rows.slice(0, 14).map((r) => r.symbol),
    ...trendLeaderCandidates.map((s) => s.symbol),
  ];

  const allBatchQuoteSyms = Array.from(new Set<string>([...prevOldTargetSyms, ...todayNewTargetSyms]));
  const stockNewMap = fullMarketBundle?.stockBySymbol ?? {};
  const lhbBySymbol = fullMarketBundle?.dragonTigerBySymbol ?? {};
  const industryBySymbol = fullMarketBundle?.industryBySymbol ?? {};

  const liveQuotesBySym = await fetchBatchLiveLeaderQuotes(allBatchQuoteSyms, stockNewMap, fetchImpl);

  // Build baseline enrichments for ALL target symbols (every candidate gets real liveQuote + stockFlowRow + dragonTiger + industry!)
  const stockEnrichments: Record<string, PerStockEnrichmentInput> = {};
  for (const sym of allBatchQuoteSyms) {
    stockEnrichments[sym] = {
      bars: store.getDailyBars(sym, 'day', 'QFQ'),
      capitalFlowDays: [],
      marginDays: [],
      liveQuote: liveQuotesBySym[sym] ?? null,
      stockFlowRow: stockNewMap[sym] ?? null,
      dragonTiger: lhbBySymbol[sym] ?? null,
      industry: industryBySymbol[sym] ?? null,
    };
  }
  // Also attach stockFlowRow + dragonTiger for any other symbol present in today's ZT/DT pools
  for (const row of [...todayPool.rows, ...todayDtPool.rows]) {
    if (!stockEnrichments[row.symbol] && (stockNewMap[row.symbol] || lhbBySymbol[row.symbol])) {
      stockEnrichments[row.symbol] = {
        bars: store.getDailyBars(row.symbol, 'day', 'QFQ'),
        capitalFlowDays: [],
        marginDays: [],
        liveQuote: liveQuotesBySym[row.symbol] ?? null,
        stockFlowRow: stockNewMap[row.symbol] ?? null,
        dragonTiger: lhbBySymbol[row.symbol] ?? null,
        industry: industryBySymbol[row.symbol] ?? null,
      };
    }
  }

  // Compute full-market breadth from the 5,200+ stock cross-section
  let fullMarketBreadth: LeaderCycleSnapshot['fullMarketBreadth'] = null;
  if (fullMarketBundle && fullMarketBundle.stocks.length > 0) {
    const all = fullMarketBundle.stocks;
    let advancingCount = 0;
    let decliningCount = 0;
    let flatCount = 0;
    let totalTurnoverCny = 0;
    let netMainFlowCny = 0;
    const pcts: number[] = [];
    for (const s of all) {
      if (s.pctChg > 0.01) advancingCount += 1;
      else if (s.pctChg < -0.01) decliningCount += 1;
      else flatCount += 1;
      totalTurnoverCny += s.turnoverCny;
      if (s.mainNetCny !== null) netMainFlowCny += s.mainNetCny;
      pcts.push(s.pctChg);
    }
    pcts.sort((a, b) => a - b);
    const mid = Math.floor(pcts.length / 2);
    const medianPctChg =
      pcts.length > 0
        ? round2(pcts.length % 2 === 1 ? pcts[mid] : (pcts[mid - 1] + pcts[mid]) / 2)
        : null;
    fullMarketBreadth = {
      universeCount: all.length,
      advancingCount,
      decliningCount,
      flatCount,
      medianPctChg,
      totalTurnoverYi: totalTurnoverCny > 0 ? round2(totalTurnoverCny / 1e8) : null,
      netMainFlowYi: round2(netMainFlowCny / 1e8),
    };
  }

  const broadIndices: NonNullable<LeaderCycleSnapshot['broadIndices']> = broadIndexSnapshots.map((idx) => ({
    symbol: idx.symbol,
    name: idx.name,
    lastPrice: idx.lastPrice,
    changePct: idx.changePct,
    turnoverYi: idx.turnoverCny !== null ? round2(idx.turnoverCny / 1e8) : null,
    aboveMa5: idx.aboveMa5,
    aboveMa20: idx.aboveMa20,
  }));

  const dragonTigerTotalCount = Object.keys(lhbBySymbol).length;
  const cachedNewsCount = store.getLatestShortTermRadarSnapshot()?.newsFlashes?.length ?? 0;
  const effectiveLiveNewsCount = liveNewsFlashes.length > 0 ? liveNewsFlashes.length : cachedNewsCount;

  const channelHealth: LeaderCycleSnapshot['channelHealth'] = [
    {
      channel: '15日涨跌停与炸板历史池',
      status: dailyZtPools.length > 0 ? 'LIVE' : 'UNAVAILABLE',
      detail:
        dailyZtPools.length > 0
          ? `已回溯 ${dailyZtPools.length} 日涨停 / ${dailyDtPools.length} 日炸跌停，今日 ${todayPool.totalCount} 涨停`
          : '东财涨跌停历史池暂不可达',
    },
    {
      channel: '全A横截面与趋势中军',
      status: fullMarketBundle && fullMarketBundle.stocks.length > 0 ? 'LIVE' : 'UNAVAILABLE',
      detail:
        fullMarketBundle && fullMarketBundle.stocks.length > 0
          ? `${fullMarketBundle.stocks.length} 只全A · ${boardFlows.length} 板块 · ${trendLeaderCandidates.length} 非涨停趋势中军`
          : '全市场横截面暂不可达',
    },
    {
      channel: '宽基指数与龙虎榜',
      status: broadIndices.some((i) => i.lastPrice !== null) || dragonTigerTotalCount > 0 ? 'LIVE' : 'UNAVAILABLE',
      detail: `${broadIndices.filter((i) => i.lastPrice !== null).length} 宽基 · ${dragonTigerTotalCount} 只龙虎榜`,
    },
    {
      channel: '两市主力/20日两融资金',
      status: marketCapitalDays.length > 0 || marketMarginDays.length > 0 ? 'LIVE' : 'UNAVAILABLE',
      detail: `主力归档 ${marketCapitalDays.length} 日 · 两融 ${marketMarginDays.length} 日`,
    },
    {
      channel: '实时7×24快讯',
      status: effectiveLiveNewsCount > 0 ? 'LIVE' : 'UNAVAILABLE',
      detail: effectiveLiveNewsCount > 0 ? `已接入 ${effectiveLiveNewsCount} 条实盘快讯` : '快讯暂不可达',
    },
  ];

  // 4. First pass (already includes 15D history + liveQuote + stockFlowRow + dragonTiger + non-ZT trend leaders!)
  const preliminary = computeLeaderCycleSnapshot({
    tradeDate: latestTradeDate,
    dailyZtPools,
    dailyZbPools,
    dailyDtPools,
    todayZbPool,
    todayDtPool,
    todayQsPool,
    trendLeaderCandidates,
    boardFlows,
    marketCapitalDays,
    marketMarginDays,
    stockEnrichments,
    channelHealth,
    broadIndices,
    fullMarketBreadth,
    dragonTigerTotalCount,
    liveNewsCount: effectiveLiveNewsCount,
  });

  // 5. Fetch 10D real stock main flows (batch RPT_DMSK_TS_STOCKEVALUATE) + 30D K-lines & 5D margin for ALL old-cycle & new-leader candidates
  const symbolsToDeepEnrich = Array.from(
    new Set<string>([
      ...preliminary.oldCycleStocks.map((s) => s.symbol),
      ...preliminary.newLeaderCandidates.map((s) => s.symbol),
    ]),
  );

  const [multiDayFlowsBySym] = await Promise.all([
    fetchMultiDayStockMainFlows(symbolsToDeepEnrich, 10, fetchImpl).catch(
      (): Record<string, StockCapitalFlowDay[]> => ({}),
    ),
    (async () => {
      for (let i = 0; i < symbolsToDeepEnrich.length; i += 5) {
        const batch = symbolsToDeepEnrich.slice(i, i + 5);
        const results = await Promise.all(
          batch.map(async (sym) => [sym, await fetchStockDeepBarsAndMargin(store, sym, fetchImpl)] as const),
        );
        for (const [sym, deep] of results) {
          const prev = stockEnrichments[sym] ?? { bars: [], capitalFlowDays: [], marginDays: [] };
          stockEnrichments[sym] = {
            ...prev,
            bars: deep.bars.length > 0 ? deep.bars : prev.bars,
            marginDays: deep.marginDays.length > 0 ? deep.marginDays : prev.marginDays,
          };
        }
        if (i + 5 < symbolsToDeepEnrich.length) {
          await new Promise((r) => setTimeout(r, 80));
        }
      }
    })(),
  ]);

  for (const sym of symbolsToDeepEnrich) {
    const flowDays = multiDayFlowsBySym[sym];
    if (flowDays && flowDays.length > 0) {
      const prev = stockEnrichments[sym] ?? { bars: [], capitalFlowDays: [], marginDays: [] };
      stockEnrichments[sym] = {
        ...prev,
        capitalFlowDays: flowDays,
      };
    }
  }

  // Prioritize Dragon-Tiger highlights: matched leaders first, then highest institutional/net-buy activity
  const coreLeaderSymSet = new Set<string>([
    ...preliminary.oldCycleStocks.map((s) => s.symbol),
    ...preliminary.newLeaderCandidates.map((s) => s.symbol),
  ]);
  const dragonTigerHighlights: DragonTigerStockSummary[] = Object.values(lhbBySymbol)
    .sort((a, b) => {
      const ma = coreLeaderSymSet.has(a.symbol) ? 1 : 0;
      const mb = coreLeaderSymSet.has(b.symbol) ? 1 : 0;
      if (ma !== mb) return mb - ma;
      return Math.abs(b.institutionNetCny ?? 0) + Math.abs(b.netAmountCny) - (Math.abs(a.institutionNetCny ?? 0) + Math.abs(a.netAmountCny));
    })
    .slice(0, 16);

  // 6. Final compute with complete 6-dimension per-stock K-lines, live OHLC, capital flows, margin & Dragon-Tiger data
  const finalSnapshot = computeLeaderCycleSnapshot({
    tradeDate: latestTradeDate,
    dailyZtPools,
    dailyZbPools,
    dailyDtPools,
    todayZbPool,
    todayDtPool,
    todayQsPool,
    trendLeaderCandidates,
    boardFlows,
    marketCapitalDays,
    marketMarginDays,
    stockEnrichments,
    channelHealth,
    broadIndices,
    fullMarketBreadth,
    dragonTigerHighlights,
    dragonTigerTotalCount,
    liveNewsCount: effectiveLiveNewsCount,
  });

  store.saveLeaderCycleSnapshot(finalSnapshot);
  return finalSnapshot;
}

export async function getLeaderCycleView(
  store: InvestmentStore,
  options?: { autoSyncIfEmpty?: boolean; fetchImpl?: typeof fetch },
): Promise<{
  snapshot: LeaderCycleSnapshot | null;
  latestAnalysis: LeaderCycleAiAnalysisRecord | null;
  analyses: LeaderCycleAiAnalysisRecord[];
}> {
  let snapshot = store.getLatestLeaderCycleSnapshot();
  if (!snapshot && options?.autoSyncIfEmpty) {
    snapshot = await syncLeaderCycleSnapshot(store, { fetchImpl: options.fetchImpl });
  }
  const analyses = store.listLeaderCycleAiAnalyses(8);
  return {
    snapshot,
    latestAnalysis: analyses[0] ?? null,
    analyses,
  };
}

/**
 * Run DeepSeek / MiniMax deep deliberation on Leader Cycle state, previous-cycle decay/wave-2 audit,
 * emerging new-leader 6-dimension validation, Dragon-Tiger seat audit, and on/off-exchange capital scissors.
 */
export async function runLeaderCycleAiAnalysis(
  store: InvestmentStore,
  options?: {
    requestedModel?: string | null;
    thinkingEffort?: ThinkingEffort | null;
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
    resilience?: LlmResilienceOptions;
    onProgress?: (event: LlmStreamingProgressPayload) => void;
  },
): Promise<LeaderCycleAiAnalysisRecord> {
  const snapshot = store.getLatestLeaderCycleSnapshot();
  if (!snapshot) {
    throw new Error('请先点击「同步实盘龙头周期数据」拉取多日涨跌停与资金数据后再发起 AI 深度研判。');
  }

  const startMs = Date.now();
  const exec = resolveServerLlmExecution({
    requestedModel: options?.requestedModel ?? null,
    complexity: 'COMPLEX_MULTI_SOURCE',
    thinkingEffort: options?.thinkingEffort,
  });

  const steps: ForecastPipelineStep[] = [
    {
      stepId: 'prepare',
      title: '多日梯队与资金证据聚合',
      status: 'RUNNING',
      summary: `聚合同步周期日历（${snapshot.trackedDates.length}日）、龙虎榜席位与 7×24 快讯`,
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
    {
      stepId: 'think',
      title: `${exec.model} 流式深度推演`,
      status: 'PENDING',
      summary: '交叉审计老龙头衰减/二波与潜在新龙头六维筹码结构',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
    {
      stepId: 'persist',
      title: '白名单核验与落盘归档',
      status: 'PENDING',
      summary: '校验周期阶段枚举、个股定性与反方证伪线并写入 SQLite',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
  ];

  let latestResilience: LlmResilienceTelemetry | undefined;
  const emit = (
    type: LlmStreamingProgressPayload['type'],
    detail: string,
    extra?: Omit<Partial<LlmStreamingProgressPayload>, 'type' | 'elapsedMs' | 'detail'>,
  ) => {
    options?.onProgress?.({
      type,
      elapsedMs: Date.now() - startMs,
      detail,
      steps: steps.map((s) => ({ ...s, metrics: [...s.metrics] })),
      resilience: extra?.resilience ?? latestResilience,
      ...extra,
    });
  };

  emit('step', `正在聚合同步 ${snapshot.trackedDates.length} 日连板梯队与 7×24 快讯...`);

  const fetchImpl = options?.fetchImpl ?? fetch;

  // Always guarantee real live 7x24 news is fed to the AI strategist even if radar cache is empty
  let recentNews = store.getLatestShortTermRadarSnapshot()?.newsFlashes ?? [];
  if (recentNews.length === 0) {
    recentNews = await fetchPublic7x24NewsFlashes(fetchImpl).catch(() => []);
  }

  const { systemPrompt, userPayload } = buildLeaderCycleAiPrompts(snapshot, recentNews);

  steps[0] = {
    ...steps[0],
    status: 'DONE',
    summary: `已聚合 ${snapshot.trackedDates.length} 日情绪波段、${snapshot.oldCycleStocks.length} 只老周期标、${snapshot.newLeaderCandidates.length} 只新候选及 ${recentNews.length} 条快讯`,
    metrics: [`模型: ${exec.model}`, `思考度: ${exec.thinkingEffort}`, `快讯: ${recentNews.length}条`],
    durationMs: Math.max(1, Date.now() - startMs),
    completedAt: new Date().toISOString(),
  };
  steps[1] = {
    ...steps[1],
    status: 'RUNNING',
    summary: `正在排队调度并调用 ${exec.model} 流式推演龙头周期切换...`,
  };
  emit('step', `已送入 ${exec.model} 推演龙头周期与新旧切换...`);

  const reqBody: Record<string, unknown> = {
    model: exec.model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPayload },
    ],
  };
  if (exec.model !== 'deepseek-reasoner') {
    reqBody.temperature = 0.2;
    if (exec.provider === 'DEEPSEEK') {
      reqBody.response_format = { type: 'json_object' };
    }
  }

  const thinkStart = Date.now();
  let streamProgress = { thinkingChars: 0, contentChars: 0, thinkingText: '' };
  let lastDeltaEmitMs = 0;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  if (options?.onProgress) {
    heartbeatTimer = setInterval(() => {
      const sec = ((Date.now() - thinkStart) / 1000).toFixed(1);
      const streamNote =
        streamProgress.thinkingChars > 0 || streamProgress.contentChars > 0
          ? `已生成思考 ${streamProgress.thinkingChars} 字 · 结论 ${streamProgress.contentChars} 字`
          : latestResilience?.message || '等待首包流式返回';
      steps[1] = {
        ...steps[1],
        status: 'RUNNING',
        summary: `${exec.model}（思考度 ${exec.thinkingEffort}）推演中（${sec}s · ${streamNote}）`,
        metrics: [
          `模型: ${exec.model}`,
          `思考字数: ${streamProgress.thinkingChars}`,
          `正文: ${streamProgress.contentChars}`,
          ...(latestResilience?.circuitState ? [`熔断: ${latestResilience.circuitState}`] : []),
        ],
      };
      emit('heartbeat', `${exec.model} 周期推演中（${sec}s · ${streamNote}）`, {
        thinkingChars: streamProgress.thinkingChars,
        contentChars: streamProgress.contentChars,
        thinkingText: streamProgress.thinkingText || undefined,
      });
    }, 1500);
  }

  let resp;
  try {
    resp = await callLlmChatCompletions(
      exec.apiKey,
      exec.baseUrl,
      reqBody,
      fetchImpl,
      320_000,
      {
        provider: exec.provider,
        protocol: exec.protocol,
        thinkingEffort: exec.thinkingEffort,
        idleTimeoutMs: 150_000,
        resilience: {
          priority: 'INTERACTIVE',
          signal: options?.signal,
          ...options?.resilience,
          onResilience: (tel) => {
            latestResilience = tel;
            options?.resilience?.onResilience?.(tel);
            if (tel.phase === 'QUEUED') {
              steps[1] = {
                ...steps[1],
                status: 'RUNNING',
                summary: tel.message || `队列等待中（第 ${tel.queuePosition ?? 1} 位）`,
              };
            } else if (tel.phase === 'RETRY_WAIT') {
              steps[1] = {
                ...steps[1],
                status: 'RUNNING',
                summary: tel.message || '上游波动，自动退避重试中...',
              };
            } else if (tel.phase === 'CIRCUIT_OPEN') {
              steps[1] = {
                ...steps[1],
                status: 'BLOCKED',
                summary: tel.message || '熔断保护已开启',
              };
            }
            emit('resilience', tel.message || `${exec.model} 状态更新`, {
              resilience: tel,
              thinkingChars: streamProgress.thinkingChars,
              contentChars: streamProgress.contentChars,
              thinkingText: streamProgress.thinkingText || undefined,
            });
          },
        },
        onDelta: (info) => {
          streamProgress = {
            thinkingChars: info.thinkingChars,
            contentChars: info.contentChars,
            thinkingText: info.thinkingText,
          };
          if (options?.onProgress && (info.thinkingDelta || info.contentDelta)) {
            const now = Date.now();
            if (info.thinkingDelta || now - lastDeltaEmitMs >= 160) {
              lastDeltaEmitMs = now;
              const sec = ((now - thinkStart) / 1000).toFixed(1);
              emit(
                'delta',
                `${exec.model} 实时思维链推演中（${sec}s · 思考 ${info.thinkingChars} 字 · 结论 ${info.contentChars} 字）`,
                {
                  phase: info.phase,
                  thinkingDelta: info.thinkingDelta,
                  thinkingText: info.thinkingText,
                  thinkingChars: info.thinkingChars,
                  contentChars: info.contentChars,
                },
              );
            }
          }
        },
      },
    );
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  }

  const rawText = resp.choices?.[0]?.message?.content?.trim() ?? '';
  if (!rawText) {
    throw new Error(`${exec.model} 未返回有效的龙头周期研判 JSON 内容`);
  }

  steps[1] = {
    ...steps[1],
    status: 'DONE',
    summary: `完成龙头周期切换深度推理（耗时 ${((Date.now() - thinkStart) / 1000).toFixed(1)}s）`,
    durationMs: Math.max(1, Date.now() - thinkStart),
    completedAt: new Date().toISOString(),
  };
  steps[2] = { ...steps[2], status: 'RUNNING' };
  emit('step', '正在核验龙头周期定性与反方证伪红线并落盘...');

  const usage: ResearchTokenUsage = accumulateUsage(
    { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    resp.usage,
  );

  const record = parseLeaderCycleAiOutput(rawText, snapshot, {
    analysisId: `lca-${crypto.randomUUID().slice(0, 8)}`,
    modelUsed: exec.model,
    providerUsed: exec.provider,
    thinkingEffort: exec.thinkingEffort,
    reasoningSummary: resp.reasoningSummary ?? null,
    tokenUsage: usage,
    createdAt: new Date().toISOString(),
    liveNewsUsedCount: recentNews.length,
  });

  store.saveLeaderCycleAiAnalysis(record);
  steps[2] = {
    ...steps[2],
    status: 'DONE',
    summary: `已核验阶段「${record.aiCycleStage}」并持久化归档`,
    durationMs: 1,
    completedAt: new Date().toISOString(),
  };
  emit('step', '龙头周期研判与落盘完成');
  return record;
}
