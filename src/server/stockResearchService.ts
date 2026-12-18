import crypto from 'node:crypto';
import {
  normalizeAShareSymbolInput,
  parseAShareSymbol,
  toEastmoneySecId,
  toPrefixedSymbol,
} from '../core/ashareRules.ts';
import { getShanghaiParts } from '../core/calendar.ts';
import { detectPromptInjection } from '../core/harnessGuard.ts';
import { computePortfolioState } from '../core/ledger.ts';
import {
  assertSafeStockResearchUrl,
  attachAiDeliberationToStockRealtimeState,
  buildCapitalHorizonSummaries,
  buildMarketTapeContext,
  buildStockRealTimeStateDiagnosis,
  buildStockRealtimeAiDeliberationPrompts,
  buildStockSectorRelationshipDiagnostic,
  computeStockMidShortTacticalProfile,
  extractEastmoneyTrendsPrevClose,
  parseEastmoneyBelongingBoards,
  parseEastmoneyBoardPeers,
  parseEastmoneyIntradayTrends,
  parseEastmoneyKlineCandles,
  parseEastmoneyTickDetails,
  parseSinaOrderBookFallback,
  parseStockRealtimeAiDeliberationOutput,
  parseTencentMinuteTrends,
  parseTencentMklineCandles,
  parseTencentOrderBookQuote,
} from '../core/stockResearchEngine.ts';
import { BROAD_INDEX_CATALOG } from '../core/marketSectorEngine.ts';
import { parseTencentQuote } from '../core/parsers.ts';
import type {
  DailyBar,
  FinancialStatementRecord,
  LeaderCycleSnapshot,
  LlmResilienceTelemetry,
  MarketSectorStructureSnapshot,
  ResearchTokenUsage,
  StockBelongingBoardItem,
  StockBoardPeerItem,
  StockBroadIndexBenchmark,
  StockCapitalFlowDay,
  StockDailyBasicMetrics,
  StockIntradayTrendBar,
  StockOrderBookSnapshot,
  StockPortfolioHoldingContext,
  StockRealTimeAiDeliberationRecord,
  StockRealTimeStateDiagnosis,
  StockResearchChartAdjustment,
  StockResearchChartBundle,
  StockResearchChartCandle,
  StockResearchChartPeriod,
  StockResearchLeaderLinkContext,
  StockResearchMicroSnapshot,
  StockResearchWorkspaceBundle,
  StockSectorRelationshipDiagnostic,
  StockTickPrintItem,
  ThinkingEffort,
} from '../domain/types.ts';
import {
  accumulateUsage,
  callLlmChatCompletions,
  resolveServerLlmExecution,
} from './aiHarnessService.ts';
import {
  fetchBatchTencentLiveQuotes,
  fetchMultiDayStockMainFlows,
} from './eastmoneyFullMarketService.ts';
import { getStockIntelDossier, syncStockIntelDossier } from './intelCollectorService.ts';
import {
  getMidShortFactorAnalysis,
  PromptInjectionBlockedError,
} from './intelligenceQaService.ts';
import { syncLeaderCycleSnapshot } from './leaderCycleService.ts';
import { syncMarketSectorStructure } from './marketSectorService.ts';
import {
  syncCninfoAnnouncements,
  syncKlineBars,
  syncSnapshotWithFailover,
} from './marketService.ts';
import { syncEastmoneyFinancialStatements } from './quantValuationService.ts';
import { getStockFullDiagnosis } from './stockPredictiveService.ts';
import type { InvestmentStore } from './storage.ts';

let cachedLiveBroadIndices: { fetchedAt: number; items: StockBroadIndexBenchmark[] } | null = null;
let inFlightMarketSectorSync: Promise<unknown> | null = null;
let inFlightLeaderCycleSync: Promise<unknown> | null = null;
const macroHydrateCooldownMs = 120_000;
let lastMarketSectorAttemptAt = 0;
let lastLeaderCycleAttemptAt = 0;

function extractDateOnly(eventTime: string | null | undefined): string | null {
  if (!eventTime) return null;
  const m = String(eventTime).match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function resolveIndustryRankLabel(
  leaderContext: StockResearchLeaderLinkContext | null,
  marketSectorSnap: MarketSectorStructureSnapshot | null,
  industryHint: string | null,
): string | null {
  const hint = industryHint && industryHint !== '未分类' ? industryHint : null;
  const matchedSector =
    (hint
      ? marketSectorSnap?.allSectors.find(
          (s) => s.industry === hint || s.industry.includes(hint) || hint.includes(s.industry),
        )
      : null) ??
    (leaderContext?.industryName
      ? marketSectorSnap?.allSectors.find((s) => s.industry === leaderContext.industryName)
      : null) ??
    null;

  if (matchedSector) {
    const total = marketSectorSnap?.sectorCount ?? marketSectorSnap?.allSectors.length ?? null;
    const rankPart =
      matchedSector.rankByReturn && total
        ? `#${matchedSector.rankByReturn}/${total}`
        : matchedSector.rankByReturn
          ? `#${matchedSector.rankByReturn}`
          : '';
    const tierPart = matchedSector.tierLevel ?? matchedSector.regimeState ?? '';
    const pctPart =
      Number.isFinite(matchedSector.avgPctChg)
        ? `${matchedSector.avgPctChg >= 0 ? '+' : ''}${matchedSector.avgPctChg.toFixed(2)}%`
        : '';
    const meta = [rankPart, tierPart, pctPart].filter(Boolean).join(' · ');
    return meta ? `${matchedSector.industry} (${meta})` : matchedSector.industry;
  }

  if (leaderContext?.industryName && leaderContext.industryRank) {
    const totalPart = leaderContext.industryTotalCount
      ? `#${leaderContext.industryRank}/${leaderContext.industryTotalCount}`
      : `#${leaderContext.industryRank}`;
    return `${leaderContext.industryName} (${totalPart})`;
  }
  return null;
}

function buildFallbackBroadIndicesFromSnapshots(
  marketSectorSnap: MarketSectorStructureSnapshot | null,
  leaderSnap: LeaderCycleSnapshot | null,
): StockBroadIndexBenchmark[] {
  if (marketSectorSnap?.indices && marketSectorSnap.indices.some((i) => i.lastPrice !== null)) {
    return marketSectorSnap.indices.map((i) => ({
      symbol: i.symbol,
      name: i.name,
      lastPrice: i.lastPrice,
      changePct: i.changePct,
      aboveMa5: i.aboveMa5,
      aboveMa20: i.aboveMa20,
      regimeTag: i.regimeTag ?? null,
      tradeDate: i.tradeDate || marketSectorSnap.tradeDate || null,
      origin: i.origin,
    }));
  }
  if (leaderSnap?.broadIndices && leaderSnap.broadIndices.some((i) => i.lastPrice !== null)) {
    return leaderSnap.broadIndices.map((i) => ({
      symbol: i.symbol,
      name: i.name,
      lastPrice: i.lastPrice,
      changePct: i.changePct,
      aboveMa5: i.aboveMa5,
      aboveMa20: i.aboveMa20,
      regimeTag: null,
      tradeDate: leaderSnap.tradeDate || null,
      origin: 'REAL_PUBLIC_PROBE',
    }));
  }
  return [];
}

/**
 * Fetch real A-share broad indices in one lightweight Tencent batch probe (~150ms),
 * enriching with MA5/MA20/regimeTag from persisted MarketSectorStructureSnapshot when available.
 */
async function fetchLiveBroadIndicesForResearch(
  marketSectorSnap: MarketSectorStructureSnapshot | null,
  leaderSnap: LeaderCycleSnapshot | null,
  fetchImpl: typeof fetch,
  useCache: boolean,
): Promise<StockBroadIndexBenchmark[]> {
  const now = Date.now();
  const baseMetaBySym = new Map(
    (marketSectorSnap?.indices ?? []).map((i) => [i.symbol, i]),
  );

  const mergeWithPersisted = (items: StockBroadIndexBenchmark[]): StockBroadIndexBenchmark[] =>
    items.map((item) => {
      const m = baseMetaBySym.get(item.symbol);
      if (!m) return item;
      return {
        ...item,
        aboveMa5: item.aboveMa5 ?? m.aboveMa5 ?? null,
        aboveMa20: item.aboveMa20 ?? m.aboveMa20 ?? null,
        regimeTag: item.regimeTag ?? m.regimeTag ?? null,
      };
    });

  if (useCache && cachedLiveBroadIndices && now - cachedLiveBroadIndices.fetchedAt < 30_000) {
    return mergeWithPersisted(cachedLiveBroadIndices.items);
  }

  try {
    const param = BROAD_INDEX_CATALOG.map((i) => i.prefixed).join(',');
    const url = `https://qt.gtimg.cn/q=${param}`;
    const fetched = await fetchAllowlistedText(url, fetchImpl, {
      encoding: 'gbk',
      timeoutMs: 3500,
    });
    if (!fetched.ok || !fetched.text) {
      return buildFallbackBroadIndicesFromSnapshots(marketSectorSnap, leaderSnap);
    }
    const lines = fetched.text
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    const receivedTime = new Date().toISOString();
    const liveItems: StockBroadIndexBenchmark[] = [];
    for (const meta of BROAD_INDEX_CATALOG) {
      const line = lines.find((l) => l.includes(`v_${meta.prefixed}=`)) ?? '';
      if (!line) continue;
      const snap = parseTencentQuote(line, meta.symbol, receivedTime, 0);
      if (!snap || snap.lastPrice === null) continue;
      const persisted = baseMetaBySym.get(meta.symbol);
      liveItems.push({
        symbol: meta.symbol,
        name: meta.name,
        lastPrice: snap.lastPrice,
        changePct: snap.changePct,
        aboveMa5: persisted?.aboveMa5 ?? null,
        aboveMa20: persisted?.aboveMa20 ?? null,
        regimeTag: persisted?.regimeTag ?? null,
        tradeDate: extractDateOnly(snap.eventTime),
        origin: 'REAL_PUBLIC_PROBE',
      });
    }
    if (liveItems.length > 0) {
      if (useCache) {
        cachedLiveBroadIndices = { fetchedAt: now, items: liveItems };
      }
      return liveItems;
    }
  } catch {
    // Fallback honestly to persisted real index snapshots below
  }

  return buildFallbackBroadIndicesFromSnapshots(marketSectorSnap, leaderSnap);
}

/**
 * Single-flight, cooldown-guarded auto-hydration for missing or stale macro snapshots
 * (MarketSectorStructure + LeaderCycle) so Stock Research always gets real market stage,
 * leader cycle stage, industry rank, and aligned dates without opening other tabs first.
 */
async function ensureMacroSnapshotsForResearch(
  store: InvestmentStore,
  targetTradeDate: string | null,
  options?: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<void> {
  const now = Date.now();
  const sectorSnap = store.getLatestMarketSectorSnapshot();
  const leaderSnap = store.getLatestLeaderCycleSnapshot();

  const needsSector =
    !sectorSnap ||
    !sectorSnap.tradeDate ||
    sectorSnap.allSectors.length === 0 ||
    (targetTradeDate !== null && sectorSnap.tradeDate < targetTradeDate);
  const needsLeader =
    !leaderSnap ||
    !leaderSnap.tradeDate ||
    (targetTradeDate !== null && leaderSnap.tradeDate < targetTradeDate);

  const pending: Promise<unknown>[] = [];
  const fetchImpl = options?.fetchImpl ?? fetch;

  if (needsSector) {
    if (!inFlightMarketSectorSync && now - lastMarketSectorAttemptAt >= macroHydrateCooldownMs) {
      lastMarketSectorAttemptAt = now;
      inFlightMarketSectorSync = syncMarketSectorStructure(store, { fetchImpl })
        .catch(() => null)
        .finally(() => {
          inFlightMarketSectorSync = null;
        });
    }
    if (inFlightMarketSectorSync) pending.push(inFlightMarketSectorSync);
  }

  if (needsLeader) {
    if (!inFlightLeaderCycleSync && now - lastLeaderCycleAttemptAt >= macroHydrateCooldownMs) {
      lastLeaderCycleAttemptAt = now;
      inFlightLeaderCycleSync = syncLeaderCycleSnapshot(store, { fetchImpl })
        .catch(() => null)
        .finally(() => {
          inFlightLeaderCycleSync = null;
        });
    }
    if (inFlightLeaderCycleSync) pending.push(inFlightLeaderCycleSync);
  }

  if (pending.length === 0) return;
  const timeoutMs = options?.timeoutMs ?? 5500;
  if (timeoutMs <= 0) return;

  await Promise.race([
    Promise.allSettled(pending),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

async function fetchAllowlistedText(
  rawUrl: string,
  fetchImpl: typeof fetch,
  options?: {
    headers?: Record<string, string>;
    encoding?: string;
    timeoutMs?: number;
  },
): Promise<{ ok: boolean; text: string }> {
  const safeUrl = assertSafeStockResearchUrl(rawUrl).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 6500);
  try {
    const res = await fetchImpl(safeUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvestmentOS/0.9',
        Accept: '*/*',
        ...(options?.headers ?? {}),
      },
    });
    if (!res.ok) return { ok: false, text: '' };
    const buf = await res.arrayBuffer();
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('gbk') || contentType.includes('gb2312') || contentType.includes('gb18030')) {
      return { ok: true, text: new TextDecoder('gb18030').decode(buf) };
    }
    if (contentType.includes('utf-8') || contentType.includes('utf8') || options?.encoding === 'utf-8') {
      return { ok: true, text: new TextDecoder('utf-8').decode(buf) };
    }
    try {
      return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(buf) };
    } catch {
      return { ok: true, text: new TextDecoder(options?.encoding ?? 'gb18030').decode(buf) };
    }
  } catch {
    return { ok: false, text: '' };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAllowlistedJson(
  rawUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs = 6500,
): Promise<{ ok: boolean; json: unknown | null }> {
  const res = await fetchAllowlistedText(rawUrl, fetchImpl, {
    encoding: 'utf-8',
    timeoutMs,
    headers: { Accept: 'application/json, text/plain, */*' },
  });
  if (!res.ok || !res.text.trim()) return { ok: false, json: null };
  try {
    const cleaned = res.text.trim().replace(/^\(/, '').replace(/\);?$/, '');
    return { ok: true, json: JSON.parse(cleaned) as unknown };
  } catch {
    return { ok: false, json: null };
  }
}

async function fetchLiveOrderBook(
  symbol: string,
  fetchImpl: typeof fetch,
  enrichment?: {
    dailyBasic?: StockDailyBasicMetrics | null;
    latestFinancial?: FinancialStatementRecord | null;
  },
): Promise<StockOrderBookSnapshot | null> {
  const prefixed = toPrefixedSymbol(symbol);
  const nowIso = new Date().toISOString();

  // Primary: Tencent qt.gtimg.cn (88-field 5-level book + VWAP + PE/PB/limits)
  const qtUrl = `https://qt.gtimg.cn/q=${encodeURIComponent(prefixed)}`;
  const qtRes = await fetchAllowlistedText(qtUrl, fetchImpl, { encoding: 'gb18030' });
  if (qtRes.ok && qtRes.text) {
    const parsedQt = parseTencentOrderBookQuote(qtRes.text, symbol, nowIso, enrichment);
    if (parsedQt && parsedQt.lastPrice !== null) {
      return parsedQt;
    }
  }

  // Failover: Sina hq.sinajs.cn 5-level order book
  const sinaUrl = `https://hq.sinajs.cn/list=${encodeURIComponent(prefixed)}`;
  const sinaRes = await fetchAllowlistedText(sinaUrl, fetchImpl, {
    encoding: 'gb18030',
    headers: { Referer: 'https://finance.sina.com.cn' },
  });
  if (sinaRes.ok && sinaRes.text) {
    const parsedSina = parseSinaOrderBookFallback(sinaRes.text, symbol, nowIso, enrichment);
    if (parsedSina && parsedSina.lastPrice !== null) {
      return parsedSina;
    }
  }

  return null;
}

export async function fetchStockBoardPeers(
  rawSymbol: string,
  boardCode: string,
  fetchImpl: typeof fetch = fetch,
  options?: {
    boardName?: string | null;
    leadStockSymbol?: string | null;
  },
): Promise<StockBoardPeerItem[]> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const cleanCode = boardCode.trim().toUpperCase();
  if (!/^BK\d{4,}$/.test(cleanCode)) {
    throw new Error(`无效板块代码: ${boardCode}`);
  }

  // Primary: Eastmoney clist/get (fast real-time full board peers when push2 allows)
  const peerUrl = `https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=35&po=1&np=1&ut=bd1d9ddb04089700cf9c27f6f7426281&fltt=2&invt=2&fid=f3&fs=${encodeURIComponent(`b:${cleanCode}`)}&fields=f12,f14,f2,f3,f62,f8,f10,f20,f21`;
  const res = await fetchAllowlistedJson(peerUrl, fetchImpl, 3500);
  if (res.ok && res.json) {
    const directPeers = parseEastmoneyBoardPeers(res.json, parsed.symbol);
    if (directPeers.length >= 2) {
      return directPeers;
    }
  }

  // Failover: Eastmoney Datacenter board constituent mapping + Tencent batch live quotes + StockNew main flows
  const numericBoardCode = cleanCode.replace(/^BK0*/, '');
  const boardConstituents = new Map<string, string>();
  const boardNameTrim = options?.boardName?.trim() || '';

  const queryBoardType = async (filterExpr: string) => {
    const dcUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_F10_CORETHEME_BOARDTYPE&columns=SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,BOARD_CODE,BOARD_NAME&filter=${encodeURIComponent(filterExpr)}&pageSize=35`;
    const dcRes = await fetchAllowlistedJson(dcUrl, fetchImpl, 5000);
    const rows = (dcRes.json as { result?: { data?: unknown[] } } | null)?.result?.data;
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const secucode = String(r.SECUCODE ?? '').trim().toUpperCase();
      const name = String(r.SECURITY_NAME_ABBR ?? '').trim();
      if (/^\d{6}\.(SH|SZ|BJ)$/.test(secucode) && name) {
        boardConstituents.set(secucode, name);
      }
    }
  };

  if (numericBoardCode) {
    await queryBoardType(`(BOARD_CODE="${numericBoardCode}")`);
  }
  if (boardConstituents.size < 2 && boardNameTrim) {
    await queryBoardType(`(BOARD_NAME="${boardNameTrim}")`);
  }

  if (options?.leadStockSymbol && /^\d{6}\.(SH|SZ|BJ)$/.test(options.leadStockSymbol)) {
    if (!boardConstituents.has(options.leadStockSymbol)) {
      boardConstituents.set(options.leadStockSymbol, options.leadStockSymbol);
    }
  }

  if (boardConstituents.size === 0) {
    return [];
  }

  if (!boardConstituents.has(parsed.symbol)) {
    boardConstituents.set(parsed.symbol, parsed.symbol);
  }

  const peerSymbols = Array.from(boardConstituents.keys()).slice(0, 35);
  const secucodeFilter = `(SECUCODE in (${peerSymbols.map((s) => `"${s}"`).join(',')}))`;
  const stockNewUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_DMSK_TS_STOCKNEW&columns=SECUCODE,SECURITY_NAME_ABBR,CHANGE_RATE,PRIME_INFLOW,CLOSE_PRICE,TURNOVERRATE&filter=${encodeURIComponent(secucodeFilter)}&pageSize=40`;

  const [qtResult, flowResult] = await Promise.allSettled([
    fetchBatchTencentLiveQuotes(peerSymbols, fetchImpl),
    fetchAllowlistedJson(stockNewUrl, fetchImpl, 5000),
  ]);

  const qtMap = qtResult.status === 'fulfilled' ? qtResult.value : new Map();
  const flowMap = new Map<
    string,
    { mainNetCny: number | null; pctChg: number | null; price: number | null; turnoverRatePct: number | null; name: string | null }
  >();
  if (flowResult.status === 'fulfilled' && flowResult.value.ok && flowResult.value.json) {
    const fRows = (flowResult.value.json as { result?: { data?: unknown[] } } | null)?.result?.data;
    if (Array.isArray(fRows)) {
      for (const row of fRows) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const sec = String(r.SECUCODE ?? '').trim().toUpperCase();
        if (!sec) continue;
        const prime = Number(r.PRIME_INFLOW);
        const pct = Number(r.CHANGE_RATE);
        const px = Number(r.CLOSE_PRICE);
        const tr = Number(r.TURNOVERRATE);
        flowMap.set(sec, {
          mainNetCny: Number.isFinite(prime) ? Math.round(prime) : null,
          pctChg: Number.isFinite(pct) ? Number(pct.toFixed(2)) : null,
          price: Number.isFinite(px) && px > 0 ? Number(px.toFixed(2)) : null,
          turnoverRatePct: Number.isFinite(tr) ? Number(tr.toFixed(2)) : null,
          name: typeof r.SECURITY_NAME_ABBR === 'string' ? r.SECURITY_NAME_ABBR : null,
        });
      }
    }
  }

  const out: StockBoardPeerItem[] = [];
  for (const sym of peerSymbols) {
    const tq = qtMap.get(sym);
    const fl = flowMap.get(sym);
    const name = tq?.name || fl?.name || boardConstituents.get(sym) || sym;
    const price = tq?.close ?? fl?.price ?? null;
    const pctChg = tq?.pctChg ?? fl?.pctChg ?? null;
    if (price === null && pctChg === null) continue;
    out.push({
      symbol: sym,
      name,
      price,
      pctChg,
      turnoverRatePct: tq?.turnoverRatePct ?? fl?.turnoverRatePct ?? null,
      volumeRatio: tq?.volumeRatio ?? null,
      mainNetCny: fl?.mainNetCny ?? null,
      totalMvCny: tq?.totalMvCny ?? null,
      circMvCny: tq?.circMvCny ?? null,
      isTarget: sym === parsed.symbol,
    });
  }

  out.sort((a, b) => (b.pctChg ?? -999) - (a.pctChg ?? -999));
  return out;
}

export async function getStockBoardPeersAndRelationship(
  store: InvestmentStore,
  rawSymbol: string,
  boardCode: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  symbol: string;
  boardCode: string;
  peers: StockBoardPeerItem[];
  relationship: StockSectorRelationshipDiagnostic | null;
  realtimeState: StockRealTimeStateDiagnosis;
}> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const micro = store.getStockResearchMicroSnapshot(parsed.symbol);
  const cleanCode = boardCode.trim().toUpperCase();
  const matchedBoard =
    micro?.belongingBoards.find((b) => b.boardCode.toUpperCase() === cleanCode) ?? {
      boardCode: cleanCode,
      boardName: cleanCode,
      boardType: 'CONCEPT' as const,
      pctChg: null,
      mainNetCny: null,
      mainNetRatioPct: null,
      leadStockName: null,
      leadStockSymbol: null,
    };
  const peers = await fetchStockBoardPeers(parsed.symbol, boardCode, fetchImpl, {
    boardName: matchedBoard.boardName !== cleanCode ? matchedBoard.boardName : null,
    leadStockSymbol: matchedBoard.leadStockSymbol,
  });

  const dossier = await getStockIntelDossier(store, parsed.symbol, {
    autoSyncIfMissing: false,
  });
  const latestFlowDay = dossier?.capitalFlowDays[dossier.capitalFlowDays.length - 1] ?? null;
  const book = micro?.orderBook ?? null;
  const secName = book?.name || store.getInstrument(parsed.symbol)?.name || parsed.symbol;
  const relationship = buildStockSectorRelationshipDiagnostic({
    targetSymbol: parsed.symbol,
    board: matchedBoard,
    peers,
    targetSnapshot: book
      ? {
          name: book.name,
          price: book.lastPrice,
          pctChg: book.changePct,
          turnoverRatePct: book.turnoverRatePct,
          volumeRatio: book.volumeRatio,
          mainNetCny: latestFlowDay?.mainNetCny ?? null,
          turnoverCny: book.turnoverCny,
          totalMvCny: book.totalMvCny,
          circMvCny: book.circMvCny,
        }
      : null,
  });

  const dailyBars = store.getDailyBars(parsed.symbol, 'day', 'QFQ');
  const flowDays = dossier?.capitalFlowDays ?? [];
  const marketSectorSnap = store.getLatestMarketSectorSnapshot();
  const leaderSnap = store.getLatestLeaderCycleSnapshot();
  const inst = store.getInstrument(parsed.symbol);
  const industryHint = inst?.industry ?? matchedBoard.boardName ?? null;
  const leaderContext = buildLeaderLinkContext(store, parsed.symbol, industryHint);
  const industryRankLabel = resolveIndustryRankLabel(
    leaderContext,
    marketSectorSnap,
    industryHint,
  );
  const broadIndices = await fetchLiveBroadIndicesForResearch(
    marketSectorSnap,
    leaderSnap,
    fetchImpl,
    fetchImpl === fetch,
  );
  const marketTape = buildMarketTapeContext({
    marketSectorSnap,
    leaderSnap,
    broadIndices,
  });
  const savedAi = store.getStockRealtimeAiDeliberation(parsed.symbol, cleanCode);

  const realtimeState = buildStockRealTimeStateDiagnosis({
    symbol: parsed.symbol,
    secName,
    orderBook: book,
    tickPrints: micro?.tickPrints ?? [],
    belongingBoards: micro?.belongingBoards ?? [],
    sectorRelation: relationship,
    dailyBars,
    flowDays,
    broadIndices,
    marketTape,
    boardDateSource:
      (micro?.belongingBoards.length ?? 0) > 0 && extractDateOnly(book?.eventTime)
        ? 'INHERITED_FROM_REALTIME_PROBE'
        : marketSectorSnap?.tradeDate
          ? 'MARKET_SECTOR_SNAPSHOT'
          : 'UNAVAILABLE',
    marketContext: {
      marketStage: marketSectorSnap?.adaptiveStrategy?.stage ?? null,
      marketSectorTradeDate: marketSectorSnap?.tradeDate ?? null,
      industryRankLabel,
    },
    leaderContext,
    syncedAt: micro?.syncedAt ?? null,
    aiDeliberation: savedAi,
  });

  return {
    symbol: parsed.symbol,
    boardCode: cleanCode,
    peers,
    relationship,
    realtimeState,
  };
}

async function fetchLiveIntradayTrends(
  symbol: string,
  secid: string,
  ndays: 1 | 5,
  fetchImpl: typeof fetch,
): Promise<{
  trends: StockIntradayTrendBar[];
  prevClose: number | null;
  source: string;
}> {
  const preserveDate = ndays === 5;
  const query = `fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ut=fa5fd1943c7b386f172d6893dbfba10b&iscr=0&ndays=${ndays}&secid=${encodeURIComponent(secid)}`;

  const emHosts = [
    {
      host: 'push2his.eastmoney.com',
      label: `东财历史分时 (${ndays === 5 ? '5日' : '当日'})`,
    },
    {
      host: 'push2.eastmoney.com',
      label: `东财实时分时 (${ndays === 5 ? '5日' : '当日'})`,
    },
  ];

  for (const item of emHosts) {
    const res = await fetchAllowlistedJson(
      `https://${item.host}/api/qt/stock/trends2/get?${query}`,
      fetchImpl,
    );
    if (res.ok && res.json) {
      const parsed = parseEastmoneyIntradayTrends(res.json, { preserveDate });
      if (parsed.length > 0) {
        return {
          trends: parsed,
          prevClose: extractEastmoneyTrendsPrevClose(res.json),
          source: item.label,
        };
      }
    }
  }

  if (ndays === 1) {
    const prefixed = toPrefixedSymbol(symbol);
    const qtRes = await fetchAllowlistedJson(
      `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${encodeURIComponent(prefixed)}`,
      fetchImpl,
    );
    if (qtRes.ok && qtRes.json) {
      const parsed = parseTencentMinuteTrends(qtRes.json, symbol);
      if (parsed.trends.length > 0) {
        return {
          trends: parsed.trends,
          prevClose: parsed.prevClose,
          source: '腾讯实时分时备源 (web.ifzq.gtimg.cn)',
        };
      }
    }
  }

  return {
    trends: [],
    prevClose: null,
    source: '分时通道暂不可达',
  };
}

function mapDailyBarsToCandles(bars: readonly DailyBar[]): StockResearchChartCandle[] {
  const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  return sorted.map((b, idx) => {
    const prev = idx > 0 ? sorted[idx - 1].close : null;
    const changeAmt =
      prev !== null && prev > 0 ? Number((b.close - prev).toFixed(2)) : null;
    const changePct =
      prev !== null && prev > 0
        ? Number((((b.close - prev) / prev) * 100).toFixed(2))
        : null;
    const amplitudePct =
      prev !== null && prev > 0
        ? Number((((b.high - b.low) / prev) * 100).toFixed(2))
        : null;
    return {
      time: b.date,
      open: b.open,
      close: b.close,
      high: b.high,
      low: b.low,
      volumeLots: Math.max(0, Math.round(b.volumeLots)),
      turnoverCny: null,
      amplitudePct,
      changePct,
      changeAmt,
      turnoverRatePct: null,
    };
  });
}

const VALID_CHART_PERIODS = new Set<StockResearchChartPeriod>([
  '1d',
  '5d',
  '5m',
  '15m',
  '30m',
  '60m',
  'day',
  'week',
  'month',
]);

/**
 * Fetch real multi-timeframe chart data for Stock Research:
 * 1d / 5d intraday trends + 5m / 15m / 30m / 60m minute K-lines + day / week / month K-lines.
 */
export async function getStockResearchChartSeries(
  store: InvestmentStore,
  rawSymbol: string,
  rawPeriod: string = '1d',
  rawAdjustment: string = 'QFQ',
  options?: { fetchImpl?: typeof fetch },
): Promise<StockResearchChartBundle> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const symbol = parsed.symbol;
  const periodTrimmed = rawPeriod.trim() as StockResearchChartPeriod;
  if (!VALID_CHART_PERIODS.has(periodTrimmed)) {
    throw new Error(
      `不支持的周期参数 "${rawPeriod}"，仅支持 1d / 5d / 5m / 15m / 30m / 60m / day / week / month`,
    );
  }
  const adjUpper = rawAdjustment.trim().toUpperCase();
  const adjustment: StockResearchChartAdjustment =
    adjUpper === 'HFQ' ? 'HFQ' : adjUpper === 'NONE' ? 'NONE' : 'QFQ';
  const fetchImpl = options?.fetchImpl ?? fetch;
  const secid = toEastmoneySecId(symbol);
  const prefixed = toPrefixedSymbol(symbol);
  const micro = store.getStockResearchMicroSnapshot(symbol);
  const fetchedAt = new Date().toISOString();

  if (periodTrimmed === '1d' || periodTrimmed === '5d') {
    const ndays: 1 | 5 = periodTrimmed === '5d' ? 5 : 1;
    const live = await fetchLiveIntradayTrends(symbol, secid, ndays, fetchImpl);
    if (live.trends.length > 0) {
      return {
        symbol,
        period: periodTrimmed,
        adjustment,
        mode: 'INTRADAY',
        prevClose:
          live.prevClose ?? (periodTrimmed === '1d' ? micro?.orderBook?.prevClose ?? null : null),
        source: `${live.source} (${live.trends.length} 分钟点)`,
        dataOrigin: 'REAL_PUBLIC_PROBE',
        intradayTrends: live.trends,
        candles: [],
        fetchedAt,
      };
    }

    if (periodTrimmed === '1d' && micro && micro.intradayTrends.length > 0) {
      return {
        symbol,
        period: '1d',
        adjustment,
        mode: 'INTRADAY',
        prevClose: micro.orderBook?.prevClose ?? null,
        source: `本地缓存实时分时 (${micro.tradeDate})`,
        dataOrigin: 'REAL_PUBLIC_PROBE',
        intradayTrends: micro.intradayTrends,
        candles: [],
        fetchedAt,
        note: '上游分时接口暂未响应，已回显最近一次同步的真实分时曲线。',
      };
    }

    return {
      symbol,
      period: periodTrimmed,
      adjustment,
      mode: 'INTRADAY',
      prevClose: micro?.orderBook?.prevClose ?? null,
      source: live.source,
      dataOrigin: 'UNAVAILABLE',
      intradayTrends: [],
      candles: [],
      fetchedAt,
      note: `暂未拉取到 ${symbol} 的 ${periodTrimmed === '5d' ? '5日分时' : '当日分时'} 数据，请稍后重试。`,
    };
  }

  const kltMap: Record<
    Exclude<StockResearchChartPeriod, '1d' | '5d'>,
    number
  > = {
    '5m': 5,
    '15m': 15,
    '30m': 30,
    '60m': 60,
    day: 101,
    week: 102,
    month: 103,
  };
  const fqtMap: Record<StockResearchChartAdjustment, number> = {
    NONE: 0,
    QFQ: 1,
    HFQ: 2,
  };

  const klt = kltMap[periodTrimmed];
  const fqt = fqtMap[adjustment];
  const limit = periodTrimmed === 'day' || periodTrimmed === 'week' || periodTrimmed === 'month' ? 240 : 180;
  const emUrl = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}&ut=fa5fd1943c7b386f172d6893dbfba10b&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=${klt}&fqt=${fqt}&end=20500101&lmt=${limit}`;

  const emRes = await fetchAllowlistedJson(emUrl, fetchImpl, 7000);
  if (emRes.ok && emRes.json) {
    const parsedEm = parseEastmoneyKlineCandles(emRes.json);
    if (parsedEm.candles.length > 0) {
      if (periodTrimmed === 'day' && adjustment === 'QFQ') {
        const dbBars: DailyBar[] = parsedEm.candles.slice(-120).map((c) => ({
          date: c.time.slice(0, 10),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volumeLots: c.volumeLots,
          adjustment: 'QFQ',
          origin: 'REAL_PUBLIC_PROBE',
          source: 'eastmoney-push2his',
        }));
        store.saveDailyBars(symbol, 'day', dbBars);
      }
      return {
        symbol,
        period: periodTrimmed,
        adjustment,
        mode: 'KLINE',
        prevClose: parsedEm.prevClose,
        source: `东财多周期 K 线 (${parsedEm.candles.length} 根)`,
        dataOrigin: 'REAL_PUBLIC_PROBE',
        intradayTrends: [],
        candles: parsedEm.candles,
        fetchedAt,
      };
    }
  }

  // Failover 1: minute K-line via Tencent mkline
  if (
    periodTrimmed === '5m' ||
    periodTrimmed === '15m' ||
    periodTrimmed === '30m' ||
    periodTrimmed === '60m'
  ) {
    const mKeyMap = {
      '5m': 'm5',
      '15m': 'm15',
      '30m': 'm30',
      '60m': 'm60',
    } as const;
    const mKey = mKeyMap[periodTrimmed];
    const mkUrl = `https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${encodeURIComponent(prefixed)},${mKey},,160`;
    const mkRes = await fetchAllowlistedJson(mkUrl, fetchImpl, 6500);
    if (mkRes.ok && mkRes.json) {
      const candles = parseTencentMklineCandles(mkRes.json, symbol, mKey);
      if (candles.length > 0) {
        return {
          symbol,
          period: periodTrimmed,
          adjustment,
          mode: 'KLINE',
          prevClose: null,
          source: `腾讯分钟 K 线备源 (${candles.length} 根)`,
          dataOrigin: 'REAL_PUBLIC_PROBE',
          intradayTrends: [],
          candles,
          fetchedAt,
          note:
            adjustment === 'HFQ'
              ? '备用分钟 K 线接口仅提供不复权/前复权参考价，已如实展示。'
              : undefined,
        };
      }
    }
  }

  // Failover 2: day / week / month via Tencent fqkline / Tushare / SQLite cache
  if (periodTrimmed === 'day' || periodTrimmed === 'week' || periodTrimmed === 'month') {
    const fallbackAdj = adjustment === 'NONE' ? 'NONE' : 'QFQ';
    let bars: DailyBar[] = [];
    try {
      bars = await syncKlineBars(store, symbol, periodTrimmed, fallbackAdj);
    } catch {
      bars = store.getDailyBars(symbol, periodTrimmed, fallbackAdj);
    }
    if (bars.length > 0) {
      return {
        symbol,
        period: periodTrimmed,
        adjustment: fallbackAdj,
        mode: 'KLINE',
        prevClose: null,
        source: `腾讯/Tushare 历史 K 线备源 (${bars.length} 根)`,
        dataOrigin: 'REAL_PUBLIC_PROBE',
        intradayTrends: [],
        candles: mapDailyBarsToCandles(bars),
        fetchedAt,
        note:
          adjustment === 'HFQ'
            ? '后复权 K 线通道暂不可用，已切换展示前复权真实 K 线。'
            : undefined,
      };
    }
  }

  return {
    symbol,
    period: periodTrimmed,
    adjustment,
    mode: 'KLINE',
    prevClose: null,
    source: '多周期 K 线通道暂不可达',
    dataOrigin: 'UNAVAILABLE',
    intradayTrends: [],
    candles: [],
    fetchedAt,
    note: `暂未获取到 ${symbol} 的 ${periodTrimmed} 周期实盘 K 线，请检查网络或切换周期。`,
  };
}

export async function fetchAndSaveStockMicroSnapshot(
  store: InvestmentStore,
  rawSymbol: string,
  options?: {
    preferredBoardCode?: string | null;
    fetchImpl?: typeof fetch;
  },
): Promise<StockResearchMicroSnapshot> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const fetchImpl = options?.fetchImpl ?? fetch;
  const secid = toEastmoneySecId(parsed.symbol);
  const dailyBasic = store.getDailyBasic(parsed.symbol);
  const latestFinancial = store.getFinancialStatements(parsed.symbol)[0] ?? null;

  const detailsUrl = `https://push2.eastmoney.com/api/qt/stock/details/get?fields1=f1,f2,f3,f4&fields2=f51,f52,f53,f54,f55&ut=fa5fd1943c7b386f172d6893dbfba10b&pos=-45&secid=${encodeURIComponent(secid)}`;
  const slistUrl = `https://push2.eastmoney.com/api/qt/slist/get?spt=3&pi=0&pz=30&po=1&np=1&fields=f12,f14,f3,f62,f184,f128,f140&secid=${encodeURIComponent(secid)}`;

  const [orderBook, trendsLive, detailsRes, boardsRes] = await Promise.all([
    fetchLiveOrderBook(parsed.symbol, fetchImpl, { dailyBasic, latestFinancial }),
    fetchLiveIntradayTrends(parsed.symbol, secid, 1, fetchImpl),
    fetchAllowlistedJson(detailsUrl, fetchImpl),
    fetchAllowlistedJson(slistUrl, fetchImpl),
  ]);

  const intradayTrends: StockIntradayTrendBar[] = trendsLive.trends;
  const tickPrints: StockTickPrintItem[] = detailsRes.ok
    ? parseEastmoneyTickDetails(detailsRes.json)
    : [];
  const belongingBoards: StockBelongingBoardItem[] = boardsRes.ok
    ? parseEastmoneyBelongingBoards(boardsRes.json)
    : [];

  const preferredCode = options?.preferredBoardCode?.trim().toUpperCase() || null;
  const matchedPreferred = preferredCode
    ? belongingBoards.find((b) => b.boardCode.toUpperCase() === preferredCode) ?? null
    : null;
  const primaryBoard =
    matchedPreferred ??
    belongingBoards.find((b) => b.boardType !== 'STYLE_REGION') ??
    belongingBoards[0] ??
    null;

  let primaryBoardPeers: StockBoardPeerItem[] = [];
  if (primaryBoard?.boardCode) {
    try {
      primaryBoardPeers = await fetchStockBoardPeers(
        parsed.symbol,
        primaryBoard.boardCode,
        fetchImpl,
        {
          boardName: primaryBoard.boardName,
          leadStockSymbol: primaryBoard.leadStockSymbol,
        },
      );
    } catch {
      primaryBoardPeers = [];
    }
  }

  if (orderBook?.name) {
    store.upsertInstrument(parsed.symbol, orderBook.name);
  }

  const todayStr = getShanghaiParts(new Date()).dateStr;
  const eventDateMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(orderBook?.eventTime ?? '');
  const tradeDate = eventDateMatch?.[1] ?? todayStr;

  const channelStatus: StockResearchMicroSnapshot['channelStatus'] = [
    {
      channel: '5档盘口与即时估值',
      status: orderBook ? 'LIVE' : 'UNAVAILABLE',
      detail: orderBook
        ? `${orderBook.source} · 委比 ${orderBook.entrustRatioPct ?? '--'}%`
        : '腾讯/新浪盘口探针暂不可达',
    },
    {
      channel: '分时走势与均价线',
      status: intradayTrends.length > 0 ? 'LIVE' : 'UNAVAILABLE',
      detail:
        intradayTrends.length > 0
          ? `${trendsLive.source} (${intradayTrends.length} 分钟点)`
          : '分时曲线通道暂不可用',
    },
    {
      channel: '逐笔成交明细',
      status: tickPrints.length > 0 ? 'LIVE' : 'UNAVAILABLE',
      detail:
        tickPrints.length > 0
          ? `东财 details (${tickPrints.length} 笔最新成交)`
          : '分笔明细暂不可用（休市或探针超时）',
    },
    {
      channel: '所属概念与同业身位',
      status: belongingBoards.length > 0 ? 'LIVE' : 'UNAVAILABLE',
      detail:
        belongingBoards.length > 0
          ? `关联 ${belongingBoards.length} 个板块 · 主比对「${primaryBoard?.boardName ?? '--'}」(${primaryBoardPeers.length} 只)`
          : '所属概念/行业板块列表暂不可达',
    },
  ];

  const snapshot: StockResearchMicroSnapshot = {
    symbol: parsed.symbol,
    tradeDate,
    orderBook,
    intradayTrends,
    tickPrints,
    belongingBoards,
    primaryBoardCode: primaryBoard?.boardCode ?? null,
    primaryBoardName: primaryBoard?.boardName ?? null,
    primaryBoardPeers,
    channelStatus,
    syncedAt: new Date().toISOString(),
  };

  store.saveStockResearchMicroSnapshot(snapshot);
  return snapshot;
}

function buildPortfolioHoldingContext(
  store: InvestmentStore,
  symbol: string,
  asOfDate: string,
): StockPortfolioHoldingContext | null {
  const portfolios = store.listPortfolios();
  if (portfolios.length === 0) return null;
  const ordered = [
    ...portfolios.filter((p) => p.id === 'personal-main'),
    ...portfolios.filter((p) => p.id !== 'personal-main'),
  ];
  const latestPrices = store.getLatestPricesMap();
  for (const pf of ordered) {
    const entries = store.getLedgerEntries(pf.id);
    if (entries.length === 0) continue;
    try {
      const state = computePortfolioState(entries, latestPrices, asOfDate);
      const pos = state.positions.find((p) => p.symbol === symbol);
      if (!pos) continue;
      return {
        portfolioId: pf.id,
        portfolioName: pf.name,
        heldShares: pos.totalShares,
        sellableShares: pos.sellableShares,
        avgCostCny: pos.avgCostCny,
        marketValueCny: pos.marketValueCny,
        weightPct: pos.weightPct,
        unrealizedPnlCny: pos.unrealizedPnlCny,
        unrealizedPnlPct: pos.unrealizedPnlPct,
      };
    } catch {
      // Skip invalid ledger slice
    }
  }
  return null;
}

function buildLeaderLinkContext(
  store: InvestmentStore,
  symbol: string,
  industryHint: string | null,
): StockResearchLeaderLinkContext {
  const sectorSnap = store.getLatestMarketSectorSnapshot();
  const leaderSnap = store.getLatestLeaderCycleSnapshot();
  const radarSnap = store.getLatestShortTermRadarSnapshot();

  const normalizedIndustry =
    industryHint && industryHint !== '未分类' ? industryHint : null;

  let matchedSector =
    sectorSnap?.allSectors.find(
      (s) =>
        (normalizedIndustry && s.industry === normalizedIndustry) ||
        s.topGainers.some((g) => g.symbol === symbol) ||
        s.topLosers.some((l) => l.symbol === symbol),
    ) ?? null;

  if (!matchedSector && normalizedIndustry && sectorSnap) {
    matchedSector =
      sectorSnap.allSectors.find((s) =>
        s.industry.includes(normalizedIndustry) || normalizedIndustry.includes(s.industry),
      ) ?? null;
  }

  const sectorVerdictsBundle = sectorSnap
    ? store.getAiDeliberatedVerdicts('MARKET_SECTOR_TAXONOMY', sectorSnap.tradeDate)
    : { sectorVerdicts: [], stockVerdicts: [] };
  const roleVerdictsBundle = radarSnap
    ? store.getAiDeliberatedVerdicts('SHORT_TERM_ROLES', radarSnap.tradeDate)
    : { sectorVerdicts: [], stockVerdicts: [] };

  const leaderStockNode = leaderSnap
    ? [...leaderSnap.newLeaderCandidates, ...leaderSnap.oldCycleStocks].find(
        (n) => n.symbol === symbol,
      ) ?? null
    : null;

  const dragonTiger =
    leaderSnap?.dragonTigerHighlights?.find((d) => d.symbol === symbol) ?? null;

  const radarCandidate = radarSnap
    ? [
        ...radarSnap.leaders,
        ...radarSnap.capacityCores,
        ...radarSnap.preBreakoutCandidates,
      ].find((c) => c.symbol === symbol) ?? null
    : null;

  const aiDeliberatedRole =
    roleVerdictsBundle.stockVerdicts.find((v) => v.symbol === symbol) ??
    sectorVerdictsBundle.stockVerdicts.find((v) => v.symbol === symbol) ??
    null;

  const resolvedIndustryName = matchedSector?.industry ?? normalizedIndustry;
  const aiDeliberatedSector =
    resolvedIndustryName
      ? sectorVerdictsBundle.sectorVerdicts.find(
          (v) => v.industry === resolvedIndustryName,
        ) ?? null
      : null;

  return {
    sectorSnapshotTradeDate: sectorSnap?.tradeDate ?? null,
    industryName: resolvedIndustryName,
    industryRank: matchedSector?.rankByReturn ?? null,
    industryTotalCount: sectorSnap?.sectorCount ?? null,
    industryTier: matchedSector?.tierLevel ?? '未分级',
    industryRegimeState: matchedSector?.regimeState ?? null,
    industryPctChg: matchedSector?.avgPctChg ?? null,
    industryThreeDayPctChg: matchedSector?.threeDayAvgPctChg ?? null,
    industryTurnoverSharePct: matchedSector?.turnoverSharePct ?? null,
    marketStage: sectorSnap?.adaptiveStrategy?.stage ?? '数据待同步',
    marketRecommendedMode: sectorSnap?.adaptiveStrategy?.recommendedMode ?? null,
    marketSingleStockCapPct: sectorSnap?.adaptiveStrategy?.singleStockCapPct ?? null,
    leaderCycleTradeDate: leaderSnap?.tradeDate ?? null,
    leaderCycleStage: leaderSnap?.cycleStage ?? null,
    leaderStockCohort: leaderStockNode?.cohort ?? null,
    leaderEvolutionState: leaderStockNode?.evolutionState ?? null,
    todayBoards: leaderStockNode?.todayBoards ?? null,
    peakRecentBoards: leaderStockNode?.peakRecentBoards ?? null,
    dragonTiger,
    radarTradeDate: radarSnap?.tradeDate ?? null,
    radarRoleTag: radarCandidate?.roleLabel ?? null,
    aiDeliberatedRole,
    aiDeliberatedSector,
  };
}

/**
 * Assemble complete Stock Research Workspace bundle from SQLite + optional auto-sync of live micro panel.
 */
export async function getStockResearchWorkspace(
  store: InvestmentStore,
  rawSymbol: string,
  options?: {
    autoSyncMicro?: boolean;
    autoHydrateMacro?: boolean;
    macroHydrateTimeoutMs?: number;
    preferredBoardCode?: string | null;
    includeSavedAi?: boolean;
    fetchImpl?: typeof fetch;
  },
): Promise<StockResearchWorkspaceBundle> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const symbol = parsed.symbol;

  let micro = store.getStockResearchMicroSnapshot(symbol);
  let preBars = store.getDailyBars(symbol, 'day', 'QFQ');
  const existingDossier = await getStockIntelDossier(store, symbol, { autoSyncIfMissing: false });

  if (options?.autoSyncMicro) {
    const syncTasks: Array<Promise<unknown>> = [];
    if (!micro || !micro.orderBook || micro.belongingBoards.length === 0) {
      syncTasks.push(
        fetchAndSaveStockMicroSnapshot(store, symbol, {
          preferredBoardCode: options.preferredBoardCode,
          fetchImpl: options.fetchImpl,
        }),
      );
    }
    if (preBars.length < 25) {
      syncTasks.push(syncKlineBars(store, symbol, 'day', 'QFQ'));
    }
    if (!existingDossier || existingDossier.capitalFlowDays.length === 0) {
      syncTasks.push(syncStockIntelDossier(store, symbol, { fetchImpl: options.fetchImpl }));
    }
    if (syncTasks.length > 0) {
      await Promise.allSettled(syncTasks);
      micro = store.getStockResearchMicroSnapshot(symbol);
      preBars = store.getDailyBars(symbol, 'day', 'QFQ');
    }
  }

  const diagnosis = await getStockFullDiagnosis(store, symbol, {
    autoSyncIfMissing: false,
  });
  const dossier = await getStockIntelDossier(store, symbol, {
    diagnosis,
    autoSyncIfMissing: false,
  });

  let midShortFactors = null;
  try {
    midShortFactors = getMidShortFactorAnalysis(store, symbol);
  } catch {
    midShortFactors = null;
  }

  const inst = store.getInstrument(symbol);
  const dailyBars = preBars.length > 0 ? preBars : store.getDailyBars(symbol, 'day', 'QFQ');
  const financials = store.getFinancialStatements(symbol);
  const announcements = store.getAnnouncements(symbol, 15);
  const intelligenceEvents = store.listIntelligenceEvents({ symbol, limit: 15 });
  const stockForecasts = store.listStockAiForecasts(symbol, 8);
  const qaMessages = store.listIntelligenceQaMessages(symbol, 16);

  const latestCross = store.getLatestMarketDailyCrossSection<{
    symbol: string;
    mainNetCny?: number | null;
    turnoverCny?: number | null;
    primeCost20d?: number | null;
    orgParticipatePct?: number | null;
  }>();
  const crossRow = latestCross?.rows.find((r) => r.symbol === symbol) ?? null;

  let flowDays: StockCapitalFlowDay[] = dossier?.capitalFlowDays ?? [];
  if (flowDays.length === 0 && options?.autoSyncMicro) {
    try {
      const fallbackFlows = await fetchMultiDayStockMainFlows(
        [symbol],
        10,
        options.fetchImpl ?? fetch,
      );
      flowDays = fallbackFlows[symbol] ?? [];
    } catch {
      flowDays = [];
    }
  }

  const capitalHorizons = buildCapitalHorizonSummaries({
    symbol,
    flowDays,
    marginDays: dossier?.marginDays ?? [],
    cachedCrossSectionRows: latestCross?.rows ?? undefined,
  });

  const asOfDate =
    micro?.tradeDate ?? diagnosis.asOfDate ?? getShanghaiParts(new Date()).dateStr;
  const secName =
    micro?.orderBook?.name ||
    diagnosis.secName ||
    inst?.name ||
    symbol;

  const industryHint =
    diagnosis.sectorStanding.industry !== '未分类'
      ? diagnosis.sectorStanding.industry
      : inst?.industry ??
        micro?.belongingBoards.find((b) => b.boardType === 'INDUSTRY')?.boardName ??
        null;

  const quoteTradeDate = extractDateOnly(micro?.orderBook?.eventTime) ?? asOfDate;
  const shouldAutoHydrateMacro =
    options?.autoHydrateMacro ?? (options?.autoSyncMicro !== false && !options?.fetchImpl);
  if (shouldAutoHydrateMacro) {
    await ensureMacroSnapshotsForResearch(store, quoteTradeDate, {
      fetchImpl: options?.fetchImpl,
      timeoutMs: options?.macroHydrateTimeoutMs ?? 5500,
    });
  }

  const portfolioHolding = buildPortfolioHoldingContext(store, symbol, asOfDate);
  const leaderContext = buildLeaderLinkContext(store, symbol, industryHint);
  const marketSectorSnap = store.getLatestMarketSectorSnapshot();
  const leaderSnap = store.getLatestLeaderCycleSnapshot();
  const broadIndices = await fetchLiveBroadIndicesForResearch(
    marketSectorSnap,
    leaderSnap,
    options?.fetchImpl ?? fetch,
    !options?.fetchImpl,
  );

  let marketMainNetCny: number | null = null;
  if (latestCross && latestCross.rows.length > 0) {
    let sum = 0;
    let count = 0;
    for (const r of latestCross.rows) {
      if (typeof r.mainNetCny === 'number' && Number.isFinite(r.mainNetCny)) {
        sum += r.mainNetCny;
        count += 1;
      }
    }
    if (count > 0) {
      marketMainNetCny = sum;
    }
  }

  const tacticalProfile = computeStockMidShortTacticalProfile({
    symbol,
    board: parsed.board,
    stStatus: inst?.stStatus ?? diagnosis.stStatus ?? 'NORMAL',
    dailyBars,
    technicals: diagnosis.technicals,
    orderBook: micro?.orderBook ?? null,
    flowDays,
    marginDays: dossier?.marginDays ?? [],
    portfolioHolding,
    crossSectionRow: crossRow
      ? {
          primeCost20d: crossRow.primeCost20d ?? null,
          orgParticipatePct: crossRow.orgParticipatePct ?? null,
        }
      : null,
    marketContext: {
      marketVolumeRatio5d: marketSectorSnap?.dualFeedback?.marketVolumeRatioVs5d ?? null,
      marketMainNetCny,
      marketStage: marketSectorSnap?.adaptiveStrategy?.stage ?? null,
    },
  });

  const preferredCode = options?.preferredBoardCode?.trim().toUpperCase() || null;
  const currentPrimaryCode = micro?.primaryBoardCode ?? null;
  const activeBoard =
    (preferredCode
      ? micro?.belongingBoards.find((b) => b.boardCode.toUpperCase() === preferredCode)
      : null) ??
    (currentPrimaryCode
      ? micro?.belongingBoards.find((b) => b.boardCode === currentPrimaryCode)
      : null) ??
    micro?.belongingBoards[0] ??
    null;

  let activeBoardPeers = micro?.primaryBoardPeers ?? [];
  if (
    activeBoard?.boardCode &&
    ((micro?.primaryBoardCode && activeBoard.boardCode !== micro.primaryBoardCode) ||
      (activeBoardPeers.length === 0 && options?.autoSyncMicro !== false))
  ) {
    try {
      const fetchedPeers = await fetchStockBoardPeers(
        symbol,
        activeBoard.boardCode,
        options?.fetchImpl ?? fetch,
        {
          boardName: activeBoard.boardName,
          leadStockSymbol: activeBoard.leadStockSymbol,
        },
      );
      if (fetchedPeers.length > 0) {
        activeBoardPeers = fetchedPeers;
        if (micro && activeBoard.boardCode === micro.primaryBoardCode) {
          const updatedMicro: StockResearchMicroSnapshot = {
            ...micro,
            primaryBoardPeers: fetchedPeers,
          };
          store.saveStockResearchMicroSnapshot(updatedMicro);
          micro = updatedMicro;
        }
      }
    } catch {
      activeBoardPeers = micro?.primaryBoardPeers ?? [];
    }
  }

  const primarySectorRelation = activeBoard
    ? buildStockSectorRelationshipDiagnostic({
        targetSymbol: symbol,
        board: activeBoard,
        peers: activeBoardPeers,
        targetSnapshot: {
          name: secName,
          price: micro?.orderBook?.lastPrice ?? diagnosis.currentPrice ?? null,
          pctChg: micro?.orderBook?.changePct ?? diagnosis.technicals?.changePct ?? null,
          turnoverRatePct: micro?.orderBook?.turnoverRatePct ?? null,
          volumeRatio: micro?.orderBook?.volumeRatio ?? diagnosis.technicals?.volRatio20d ?? null,
          mainNetCny:
            flowDays[flowDays.length - 1]?.mainNetCny ??
            crossRow?.mainNetCny ??
            capitalHorizons[0]?.mainNetCny ??
            null,
          turnoverCny: micro?.orderBook?.turnoverCny ?? crossRow?.turnoverCny ?? null,
          totalMvCny: micro?.orderBook?.totalMvCny ?? null,
          circMvCny: micro?.orderBook?.circMvCny ?? null,
        },
      })
    : null;

  const industryRankLabel = resolveIndustryRankLabel(
    leaderContext,
    marketSectorSnap,
    industryHint,
  );

  const marketTape = buildMarketTapeContext({
    marketSectorSnap,
    leaderSnap,
    broadIndices,
  });

  const savedAi =
    options?.includeSavedAi !== false
      ? store.getStockRealtimeAiDeliberation(symbol, activeBoard?.boardCode ?? null)
      : null;

  const realtimeState = buildStockRealTimeStateDiagnosis({
    symbol,
    secName,
    orderBook: micro?.orderBook ?? null,
    tickPrints: micro?.tickPrints ?? [],
    belongingBoards: micro?.belongingBoards ?? [],
    sectorRelation: primarySectorRelation,
    tacticalProfile,
    dailyBars,
    flowDays,
    broadIndices,
    marketTape,
    boardDateSource:
      (micro?.belongingBoards.length ?? 0) > 0 && quoteTradeDate
        ? 'INHERITED_FROM_REALTIME_PROBE'
        : marketSectorSnap?.tradeDate
          ? 'MARKET_SECTOR_SNAPSHOT'
          : 'UNAVAILABLE',
    marketContext: {
      marketStage: marketSectorSnap?.adaptiveStrategy?.stage ?? null,
      marketSectorTradeDate: marketSectorSnap?.tradeDate ?? null,
      industryRankLabel,
    },
    leaderContext,
    syncedAt: micro?.syncedAt ?? null,
    aiDeliberation: savedAi,
  });

  return {
    symbol,
    secName,
    board: parsed.board,
    stStatus: inst?.stStatus ?? diagnosis.stStatus ?? 'NORMAL',
    asOfDate,
    micro,
    realtimeState,
    capitalHorizons,
    tacticalProfile,
    primarySectorRelation,
    diagnosis,
    midShortFactors,
    dossier,
    dailyBars: dailyBars.slice(-120),
    financials,
    announcements,
    intelligenceEvents,
    stockForecasts,
    qaMessages,
    portfolioHolding,
    leaderContext,
    loadedAt: new Date().toISOString(),
  };
}

/**
 * Fast live refresh for Individual Stock Real-Time Tri-State Cockpit:
 * Refreshes orderBook + intraday trends + tickPrints + belonging boards + benchmark board peers
 * without running slow multi-year financials or CNINFO historical announcements crawl.
 */
export async function refreshStockRealTimeState(
  store: InvestmentStore,
  rawSymbol: string,
  options?: {
    preferredBoardCode?: string | null;
    fetchImpl?: typeof fetch;
  },
): Promise<StockResearchWorkspaceBundle> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const symbol = parsed.symbol;
  await Promise.allSettled([
    fetchAndSaveStockMicroSnapshot(store, symbol, {
      preferredBoardCode: options?.preferredBoardCode,
      fetchImpl: options?.fetchImpl,
    }),
    syncSnapshotWithFailover(store, symbol),
  ]);
  return getStockResearchWorkspace(store, symbol, {
    autoSyncMicro: false,
    preferredBoardCode: options?.preferredBoardCode,
    fetchImpl: options?.fetchImpl,
  });
}

export const STOCK_REALTIME_AI_DEFAULT_MODEL = 'MiniMax-M4';
export const STOCK_REALTIME_AI_DEFAULT_EFFORT: ThinkingEffort = 'medium';

export interface StockRealTimeAiStreamProgress {
  stage: 'step' | 'delta' | 'resilience' | 'heartbeat';
  message: string;
  phase?: 'thinking' | 'content';
  thinkingDelta?: string;
  thinkingText?: string;
  thinkingChars?: number;
  contentChars?: number;
  resilience?: LlmResilienceTelemetry;
}

/**
 * Execute strict AI deliberation over quantitative metrics, cross-date alignment,
 * intraday micro-structure, and sector/peer competition using MiniMax-M4 (medium effort by default).
 */
export async function deliberateStockRealTimeState(
  store: InvestmentStore,
  input: {
    symbol: string;
    boardCode?: string | null;
    requestedModel?: string | null;
    thinkingEffort?: ThinkingEffort | null;
    customQuestion?: string | null;
    refreshMicroFirst?: boolean;
  },
  options?: {
    fetchImpl?: typeof fetch;
    apiKeyOverride?: string;
    baseUrlOverride?: string;
    signal?: AbortSignal;
    onProgress?: (event: StockRealTimeAiStreamProgress) => void;
  },
): Promise<{
  aiDeliberation: StockRealTimeAiDeliberationRecord;
  realtimeState: StockRealTimeStateDiagnosis;
}> {
  const startMs = Date.now();
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(input.symbol));
  const symbol = parsed.symbol;

  const customQuestion =
    typeof input.customQuestion === 'string' ? input.customQuestion.trim() : '';
  if (customQuestion) {
    const scan = detectPromptInjection(customQuestion);
    if (scan.detected) {
      throw new PromptInjectionBlockedError(
        `检测到疑似提示词注入或越权指令（命中规则：${scan.matchedSignals.join(', ')}），已由只读安全边界拦截。`,
        scan.matchedSignals,
      );
    }
  }

  const emit = (
    stage: StockRealTimeAiStreamProgress['stage'],
    message: string,
    extra?: Partial<StockRealTimeAiStreamProgress>,
  ) => {
    options?.onProgress?.({ stage, message, ...extra });
  };

  if (input.refreshMicroFirst) {
    emit('step', `正在刷新 ${symbol} 实时五档盘口、分时均价与同业对照样本...`);
    await fetchAndSaveStockMicroSnapshot(store, symbol, {
      preferredBoardCode: input.boardCode,
      fetchImpl: options?.fetchImpl,
    }).catch(() => null);
  }

  emit('step', '正在汇总跨日期 K 线、资金剪刀差与 5 维量化质量审计数据包...');
  const workspace = await getStockResearchWorkspace(store, symbol, {
    autoSyncMicro: true,
    autoHydrateMacro: !options?.fetchImpl,
    macroHydrateTimeoutMs: 8000,
    preferredBoardCode: input.boardCode,
    includeSavedAi: false,
    fetchImpl: options?.fetchImpl,
  });
  const baseState = workspace.realtimeState;

  const exec = resolveServerLlmExecution({
    requestedModel: input.requestedModel?.trim() || STOCK_REALTIME_AI_DEFAULT_MODEL,
    thinkingEffort: input.thinkingEffort ?? STOCK_REALTIME_AI_DEFAULT_EFFORT,
    complexity: 'COMPLEX_MULTI_SOURCE',
    apiKeyOverride: options?.apiKeyOverride,
    baseUrlOverride: options?.baseUrlOverride,
  });

  const built = buildStockRealtimeAiDeliberationPrompts({
    realtimeState: baseState,
    tacticalProfile: workspace.tacticalProfile,
    customQuestion,
  });

  emit(
    'step',
    `量化审计基线就绪 (${baseState.quantQuality.overallScorePct}/100 · ${baseState.quantQuality.freshnessLabel})${
      customQuestion ? `，已附带聚焦提问「${customQuestion.slice(0, 42)}${customQuestion.length > 42 ? '…' : ''}」` : ''
    }，正在连接 ${exec.model}（思考度 ${exec.thinkingEffort}）...`,
  );

  const reqBody: Record<string, unknown> = {
    model: exec.model,
    messages: [
      { role: 'system', content: built.systemPrompt },
      { role: 'user', content: built.userPrompt },
    ],
  };
  if (exec.model !== 'deepseek-reasoner') {
    reqBody.temperature = 0.15;
    if (exec.provider === 'DEEPSEEK') {
      reqBody.response_format = { type: 'json_object' };
    }
  }

  const aiStart = Date.now();
  let lastDeltaEmitMs = 0;
  let streamProgress = { thinkingChars: 0, contentChars: 0, thinkingText: '' };
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  if (options?.onProgress) {
    heartbeatTimer = setInterval(() => {
      const sec = ((Date.now() - aiStart) / 1000).toFixed(1);
      emit(
        'heartbeat',
        `${exec.model} 严格审计中 (${sec}s · 思考 ${streamProgress.thinkingChars} 字 · 结论 ${streamProgress.contentChars} 字)`,
        {
          thinkingChars: streamProgress.thinkingChars,
          contentChars: streamProgress.contentChars,
          thinkingText: streamProgress.thinkingText || undefined,
        },
      );
    }, 1500);
  }

  let resp;
  try {
    resp = await callLlmChatCompletions(
      exec.apiKey,
      exec.baseUrl,
      reqBody,
      options?.fetchImpl ?? fetch,
      240_000,
      {
        provider: exec.provider,
        protocol: exec.protocol,
        thinkingEffort: exec.thinkingEffort,
        idleTimeoutMs: 150_000,
        resilience: {
          priority: 'INTERACTIVE',
          maxRetries: 2,
          signal: options?.signal,
          onResilience: (tel) => {
            emit('resilience', tel.message || `${exec.model} 调度状态更新`, {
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
            if (info.thinkingDelta || now - lastDeltaEmitMs >= 140) {
              lastDeltaEmitMs = now;
              const sec = ((now - aiStart) / 1000).toFixed(1);
              emit(
                'delta',
                `${exec.model} 实时思维链推演中 (${sec}s · 思考 ${info.thinkingChars} 字 · 结论 ${info.contentChars} 字)`,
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

  const rawContent = resp.choices?.[0]?.message?.content?.trim() ?? '';
  if (!rawContent) {
    throw new Error(`${exec.model} 未返回有效的实时状态研判正文`);
  }

  const usage: ResearchTokenUsage = accumulateUsage(
    { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    resp.usage,
  );
  const deliberationId = `rtai-${crypto.randomUUID().slice(0, 8)}`;

  emit('step', '正在对 AI 裁决进行枚举合规与量化质量置信上限校验...');
  const aiDeliberation = parseStockRealtimeAiDeliberationOutput({
    deliberationId,
    rawContent,
    baseState,
    providerUsed: exec.provider,
    modelUsed: exec.model,
    thinkingEffort: exec.thinkingEffort,
    reasoningSummary: resp.reasoningSummary ?? null,
    tokenUsage: usage.totalTokens > 0 ? usage : null,
    focusedQuestion: customQuestion || null,
  });

  store.saveStockRealtimeAiDeliberation(aiDeliberation);
  store.recordToolAuditLog({
    runId: deliberationId,
    stepIndex: 1,
    toolName: 'stock_realtime_ai_deliberation',
    allowed: true,
    argsJson: JSON.stringify({
      symbol,
      boardCode: aiDeliberation.boardCode,
      model: exec.model,
      thinkingEffort: exec.thinkingEffort,
      quantQualityScorePct: aiDeliberation.quantQualityScorePct,
      hasFocusedQuestion: Boolean(customQuestion),
    }),
    resultSummary: `完成 ${symbol} 实时状态严格 AI 研判（${aiDeliberation.compositeStateLabel} · 置信 ${aiDeliberation.confidencePct}%${aiDeliberation.overrodeQuantPreScreen ? ' · 已纠偏量化初筛' : ''}${aiDeliberation.focusedAnswer ? ' · 已定向回答聚焦提问' : ''}）`,
    blockedReason: null,
    durationMs: Date.now() - startMs,
  });

  const realtimeState = attachAiDeliberationToStockRealtimeState(baseState, aiDeliberation);
  emit('step', 'AI 严格状态研判已落盘');

  return { aiDeliberation, realtimeState };
}


/**
 * Full real-time multi-source sync for Individual Stock Research:
 * Concurrent micro quote/orderbook/trends/ticks/boards + K-line + 8-source dossier + financials & CNINFO notices.
 */
export async function syncStockResearchWorkspace(
  store: InvestmentStore,
  rawSymbol: string,
  options?: {
    preferredBoardCode?: string | null;
    includeFundamentals?: boolean;
    fetchImpl?: typeof fetch;
  },
): Promise<StockResearchWorkspaceBundle> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const symbol = parsed.symbol;
  const existingFinancials = store.getFinancialStatements(symbol);
  const existingNotices = store.getAnnouncements(symbol, 5);
  const needFin = options?.includeFundamentals || existingFinancials.length === 0;
  const needNotices = options?.includeFundamentals || existingNotices.length === 0;

  await Promise.allSettled([
    syncSnapshotWithFailover(store, symbol),
    syncKlineBars(store, symbol, 'day', 'QFQ'),
    needFin ? syncEastmoneyFinancialStatements(store, symbol) : Promise.resolve(null),
    needNotices ? syncCninfoAnnouncements(store, symbol) : Promise.resolve(null),
    fetchAndSaveStockMicroSnapshot(store, symbol, {
      preferredBoardCode: options?.preferredBoardCode,
      fetchImpl: options?.fetchImpl,
    }),
  ]);

  try {
    const diag = await getStockFullDiagnosis(store, symbol, { autoSyncIfMissing: false });
    await syncStockIntelDossier(store, symbol, {
      diagnosis: diag,
      fetchImpl: options?.fetchImpl,
    });
  } catch {
    // Keep going with partial dossier if one channel fails
  }

  return getStockResearchWorkspace(store, symbol, {
    autoSyncMicro: false,
    preferredBoardCode: options?.preferredBoardCode,
    fetchImpl: options?.fetchImpl,
  });
}
