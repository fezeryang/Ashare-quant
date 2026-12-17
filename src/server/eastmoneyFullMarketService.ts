import { parseAShareSymbol } from '../core/ashareRules.ts';
import {
  aggregateIndustryBoardFlowsFromFullMarket,
  assertSafePublicMarketUrl,
  parseEastmoneyLhbSummaries,
  parseEastmoneyOrgInfoCatalog,
  parseEastmoneyStockNewRows,
  parseEastmoneyUlistQuotes,
  type FullMarketStockFlowRow,
  type UlistLiveStockQuote,
} from '../core/eastmoneyFullMarket.ts';
import {
  parseEastmoneyDtPool,
  parseEastmoneyZbPool,
  parseEastmoneyZtPool,
  type EastmoneyBoardFlowRow,
} from '../core/leaderCycleEngine.ts';
import { parseTencentQuote } from '../core/parsers.ts';
import type {
  MarketDailyBasicRow,
  MarketDailyRow,
  TopListSummaryRow,
} from '../core/shortTermLeaderEngine.ts';
import type { DragonTigerStockSummary, StockCapitalFlowDay } from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';

const EM_POOL_UT = '7eea3edcaed734bea9cbfc24409ed989';

const STOCKNEW_COLUMNS =
  'SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,TRADE_DATE,CLOSE_PRICE,CHANGE_RATE,TURNOVERRATE,PE_DYNAMIC,PRIME_INFLOW,SUPERDEAL_INFLOW,SUPERDEAL_OUTFLOW,BIGDEAL_INFLOW,BIGDEAL_OUTFLOW,BUY_SUPERDEAL_RATIO,BUY_BIGDEAL_RATIO,PRIME_COST_20DAYS,ORG_PARTICIPATE';

const ORGINFO_COLUMNS =
  'SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,BOARD_NAME_LEVEL,EM2016,SECURITY_TYPE_CODE';

const LHB_COLUMNS =
  'SECUCODE,SECURITY_CODE,TRADE_DATE,OPERATEDEPT_NAME,EXPLANATION,CHANGE_RATE,CLOSE_PRICE,BUY,SELL,NET,TRADE_ID';

export interface FullMarketPublicBundle {
  tradeDate: string;
  stocks: FullMarketStockFlowRow[];
  stockBySymbol: Record<string, FullMarketStockFlowRow>;
  industryBySymbol: Record<string, string>;
  aggregatedBoardFlows: EastmoneyBoardFlowRow[];
  dragonTigerBySymbol: Record<string, DragonTigerStockSummary>;
  topListMap: Record<string, TopListSummaryRow>;
  dailyRowsToday: MarketDailyRow[];
  dailyBasicMapToday: Record<string, MarketDailyBasicRow>;
  fetchedAt: string;
}

let cachedBundle: { bundle: FullMarketPublicBundle; expiresAt: number } | null = null;
let inFlightBundlePromise: Promise<FullMarketPublicBundle> | null = null;

async function fetchJsonAllowlisted(
  rawUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs = 9000,
  retries = 1,
): Promise<{ ok: boolean; json: unknown | null }> {
  const safeUrl = assertSafePublicMarketUrl(rawUrl).toString();
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(safeUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvestmentOS/0.97',
          Accept: 'application/json, text/plain, */*',
          Referer: 'https://data.eastmoney.com/',
        },
      });
      if (res.ok) {
        const text = await res.text();
        if (text.trim().startsWith('{')) {
          return { ok: true, json: JSON.parse(text) as unknown };
        }
      }
    } catch {
      // retry below
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return { ok: false, json: null };
}

/**
 * Populate SQLite `instruments` with all ~5,200 A-share symbols & Shenwan/Eastmoney level-2 industries
 * from Eastmoney Datacenter `RPT_F10_BASIC_ORGINFO` when the local catalog has fewer than 1,000 stocks.
 * Preserves existing `in_watchlist` flags cleanly.
 */
export async function ensureFullMarketInstrumentCatalog(
  store: InvestmentStore,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, string>> {
  const existing = store.listAllInstrumentShortTermMeta();
  const validWithIndustry = existing.filter(
    (m) => m.industry && m.industry !== '待分类' && m.industry !== '未分类' && m.industry !== '市场基准指数',
  );
  if (validWithIndustry.length >= 2000) {
    const map: Record<string, string> = {};
    for (const m of existing) map[m.symbol] = m.industry;
    return map;
  }

  const baseUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?pageSize=500&reportName=RPT_F10_BASIC_ORGINFO&columns=${ORGINFO_COLUMNS}&filter=${encodeURIComponent('(SECURITY_TYPE_CODE="058001001")')}`;
  const first = await fetchJsonAllowlisted(`${baseUrl}&pageNumber=1`, fetchImpl, 10_000, 1);
  if (!first.ok || !first.json) {
    const map: Record<string, string> = {};
    for (const m of existing) map[m.symbol] = m.industry;
    return map;
  }

  const totalPages = Math.min(
    18,
    Math.max(1, Number((first.json as { result?: { pages?: number } })?.result?.pages ?? 1)),
  );
  const allItems = [...parseEastmoneyOrgInfoCatalog(first.json)];

  const pageNums: number[] = [];
  for (let p = 2; p <= totalPages; p += 1) pageNums.push(p);

  for (let i = 0; i < pageNums.length; i += 4) {
    const batch = pageNums.slice(i, i + 4);
    const res = await Promise.all(
      batch.map((pn) => fetchJsonAllowlisted(`${baseUrl}&pageNumber=${pn}`, fetchImpl, 10_000, 1)),
    );
    for (const r of res) {
      if (r.ok && r.json) {
        allItems.push(...parseEastmoneyOrgInfoCatalog(r.json));
      }
    }
  }

  if (allItems.length > 0) {
    store.bulkUpsertInstrumentCatalog(allItems);
  }

  const map: Record<string, string> = {};
  for (const m of store.listAllInstrumentShortTermMeta()) {
    map[m.symbol] = m.industry;
  }
  return map;
}

/**
 * Fetch today's full Dragon-Tiger List (龙虎榜) seat-level buy & sell details from Eastmoney Datacenter.
 */
export async function fetchDragonTigerListForDate(
  tradeDate: string,
  stockNameMap: Record<string, string> = {},
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, DragonTigerStockSummary>> {
  const filter = encodeURIComponent(`(TRADE_DATE='${tradeDate}')`);
  const buyUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=NET&sortTypes=-1&pageSize=500&pageNumber=1&reportName=RPT_BILLBOARD_DAILYDETAILSBUY&columns=${LHB_COLUMNS}&filter=${filter}`;
  const sellUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=NET&sortTypes=1&pageSize=500&pageNumber=1&reportName=RPT_BILLBOARD_DAILYDETAILSSELL&columns=${LHB_COLUMNS}&filter=${filter}`;

  const [buyRes, sellRes] = await Promise.all([
    fetchJsonAllowlisted(buyUrl, fetchImpl, 9000, 1),
    fetchJsonAllowlisted(sellUrl, fetchImpl, 9000, 1),
  ]);

  if (!buyRes.ok && !sellRes.ok) return {};
  return parseEastmoneyLhbSummaries(buyRes.json, sellRes.json, stockNameMap);
}

/**
 * Fetch real-time full-market A-share snapshot (~5,200 stocks) via Eastmoney Datacenter
 * `RPT_DMSK_TS_STOCKNEW` + `RPT_F10_BASIC_ORGINFO` catalog + live Dragon-Tiger List (`RPT_BILLBOARD_DAILYDETAILSBUY/SELL`).
 * Cached in-memory for 4 minutes so MarketSector, ShortTermRadar, and LeaderCycle share one clean fetch.
 */
export async function fetchFullMarketPublicBundle(
  store: InvestmentStore,
  options?: { forceRefresh?: boolean; fetchImpl?: typeof fetch },
): Promise<FullMarketPublicBundle> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  if (!options?.forceRefresh && cachedBundle && Date.now() < cachedBundle.expiresAt) {
    return cachedBundle.bundle;
  }
  if (!options?.forceRefresh && inFlightBundlePromise) {
    return inFlightBundlePromise;
  }

  const promise = (async (): Promise<FullMarketPublicBundle> => {
    const catalogPromise = ensureFullMarketInstrumentCatalog(store, fetchImpl);
    const baseUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=PRIME_INFLOW&sortTypes=-1&pageSize=500&reportName=RPT_DMSK_TS_STOCKNEW&columns=${STOCKNEW_COLUMNS}`;

    const first = await fetchJsonAllowlisted(`${baseUrl}&pageNumber=1`, fetchImpl, 10_000, 1);
    if (!first.ok || !first.json) {
      throw new Error('东财全市场实时截面 (RPT_DMSK_TS_STOCKNEW) 暂不可达');
    }

    const totalPages = Math.min(
      14,
      Math.max(1, Number((first.json as { result?: { pages?: number } })?.result?.pages ?? 1)),
    );
    const stocks: FullMarketStockFlowRow[] = [...parseEastmoneyStockNewRows(first.json)];

    const pageNums: number[] = [];
    for (let p = 2; p <= totalPages; p += 1) pageNums.push(p);

    for (let i = 0; i < pageNums.length; i += 4) {
      const batch = pageNums.slice(i, i + 4);
      const res = await Promise.all(
        batch.map((pn) => fetchJsonAllowlisted(`${baseUrl}&pageNumber=${pn}`, fetchImpl, 10_000, 1)),
      );
      for (const r of res) {
        if (r.ok && r.json) {
          stocks.push(...parseEastmoneyStockNewRows(r.json));
        }
      }
    }

    // Deduplicate by symbol (keep first occurrence)
    const stockBySymbol: Record<string, FullMarketStockFlowRow> = {};
    const stockNameMap: Record<string, string> = {};
    for (const s of stocks) {
      if (!stockBySymbol[s.symbol]) {
        stockBySymbol[s.symbol] = s;
        stockNameMap[s.symbol] = s.name;
      }
    }
    const dedupedStocks = Object.values(stockBySymbol);
    const tradeDate = dedupedStocks[0]?.tradeDate ?? new Date().toISOString().slice(0, 10);

    const [industryBySymbol, dragonTigerBySymbol] = await Promise.all([
      catalogPromise,
      fetchDragonTigerListForDate(tradeDate, stockNameMap, fetchImpl),
    ]);

    const aggregatedBoardFlows = aggregateIndustryBoardFlowsFromFullMarket(
      dedupedStocks,
      industryBySymbol,
    );

    const topListMap: Record<string, TopListSummaryRow> = {};
    for (const [sym, lhb] of Object.entries(dragonTigerBySymbol)) {
      topListMap[sym] = {
        symbol: sym,
        netAmountCny: lhb.netAmountCny,
        reason: `${lhb.seatTags.join('/')} · ${lhb.explanation}`,
      };
    }

    const dailyRowsToday: MarketDailyRow[] = [];
    const dailyBasicMapToday: Record<string, MarketDailyBasicRow> = {};
    for (const s of dedupedStocks) {
      const volLots = s.close > 0 && s.turnoverCny > 0 ? Math.round(s.turnoverCny / (s.close * 100)) : 0;
      const circMvCny =
        s.turnoverRatePct !== null && s.turnoverRatePct > 0.05 && s.turnoverCny > 0
          ? s.turnoverCny / (s.turnoverRatePct / 100)
          : null;
      dailyRowsToday.push({
        symbol: s.symbol,
        tradeDate: s.tradeDate,
        open: s.preClose,
        high: Math.max(s.close, s.preClose),
        low: Math.min(s.close, s.preClose),
        close: s.close,
        preClose: s.preClose,
        pctChg: s.pctChg,
        volumeLots: volLots,
        amountCny: s.turnoverCny,
        hasRealIntradayOhlc: false,
      });
      dailyBasicMapToday[s.symbol] = {
        symbol: s.symbol,
        tradeDate: s.tradeDate,
        turnoverRatePct: s.turnoverRatePct,
        volumeRatio: null,
        peTtm: s.peDynamic,
        circMvCny,
        totalMvCny: circMvCny,
      };
    }

    const bundle: FullMarketPublicBundle = {
      tradeDate,
      stocks: dedupedStocks,
      stockBySymbol,
      industryBySymbol,
      aggregatedBoardFlows,
      dragonTigerBySymbol,
      topListMap,
      dailyRowsToday,
      dailyBasicMapToday,
      fetchedAt: new Date().toISOString(),
    };

    cachedBundle = { bundle, expiresAt: Date.now() + 4 * 60 * 1000 };
    return bundle;
  })();

  inFlightBundlePromise = promise;
  try {
    return await promise;
  } finally {
    inFlightBundlePromise = null;
  }
}

function toTencentPrefixed(symbol: string): string {
  const p = parseAShareSymbol(symbol);
  if (p.exchange === 'SH') return `sh${p.code}`;
  if (p.exchange === 'BJ') return `bj${p.code}`;
  return `sz${p.code}`;
}

function toEastmoneySecId(symbol: string): string {
  const p = parseAShareSymbol(symbol);
  return `${p.exchange === 'SH' ? 1 : 0}.${p.code}`;
}

interface TencentLiveQuoteFields {
  name: string;
  close: number;
  preClose: number;
  open: number;
  high: number;
  low: number;
  pctChg: number;
  volumeLots: number;
  turnoverCny: number;
  turnoverRatePct: number | null;
  volumeRatio: number | null;
  circMvCny: number | null;
  totalMvCny: number | null;
  peTtm: number | null;
}

/**
 * Parallel batch fetch of real Tencent `qt.gtimg.cn` live quotes (50 symbols/request, concurrency 4).
 * Provides real intraday open/high/low/close, volumeRatio (field 49), turnoverRate (field 38),
 * circMv (field 44), and STAR-normalized volumeLots (via parseTencentQuote).
 */
export async function fetchBatchTencentLiveQuotes(
  symbols: readonly string[],
  fetchImpl: typeof fetch = fetch,
): Promise<Map<string, TencentLiveQuoteFields>> {
  const uniqueSyms = Array.from(new Set(symbols)).filter(Boolean);
  const tencentQuotes = new Map<string, TencentLiveQuoteFields>();
  if (uniqueSyms.length === 0) return tencentQuotes;

  const batches: string[][] = [];
  for (let i = 0; i < uniqueSyms.length; i += 50) {
    batches.push(uniqueSyms.slice(i, i + 50));
  }

  for (let i = 0; i < batches.length; i += 4) {
    const group = batches.slice(i, i + 4);
    await Promise.all(
      group.map(async (batch) => {
        const param = batch.map(toTencentPrefixed).join(',');
        const safeUrl = assertSafePublicMarketUrl(`https://qt.gtimg.cn/q=${param}`).toString();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const res = await fetchImpl(safeUrl, {
            signal: controller.signal,
            headers: { 'User-Agent': 'Mozilla/5.0 InvestmentOS/0.99' },
          });
          if (!res.ok) return;
          const buf = Buffer.from(await res.arrayBuffer());
          const text = new TextDecoder('gbk').decode(buf);
          const lines = text
            .split(';')
            .map((s) => s.trim())
            .filter(Boolean);
          const lineMap = new Map<string, string>();
          for (const line of lines) {
            const match = line.match(/^v_([a-z]{2}\d{6})=/);
            if (match) lineMap.set(match[1], line);
          }
          const nowIso = new Date().toISOString();
          for (const sym of batch) {
            const pref = toTencentPrefixed(sym);
            const line = lineMap.get(pref);
            if (!line) continue;
            const snap = parseTencentQuote(line, sym, nowIso, 0);
            if (snap && snap.lastPrice !== null && snap.lastPrice > 0) {
              const eqIdx = line.indexOf('="');
              const fields = eqIdx >= 0 ? line.slice(eqIdx + 2).replace(/"$/, '').split('~') : [];
              const tr = Number(fields[38]);
              const pe = Number(fields[39]);
              const circYi = Number(fields[44]);
              const totalYi = Number(fields[45]);
              const vr = Number(fields[49]);
              tencentQuotes.set(sym, {
                name: snap.name || sym,
                close: snap.lastPrice,
                preClose: snap.prevClose ?? snap.lastPrice,
                open: snap.openPrice ?? snap.lastPrice,
                high: snap.highPrice ?? snap.lastPrice,
                low: snap.lowPrice ?? snap.lastPrice,
                pctChg: snap.changePct ?? 0,
                volumeLots: snap.volumeLots ?? 0,
                turnoverCny: snap.turnoverCny ?? 0,
                turnoverRatePct: Number.isFinite(tr) && tr > 0 ? Number(tr.toFixed(2)) : null,
                volumeRatio: Number.isFinite(vr) && vr > 0 ? Number(vr.toFixed(2)) : null,
                circMvCny: Number.isFinite(circYi) && circYi > 0 ? circYi * 1e8 : null,
                totalMvCny: Number.isFinite(totalYi) && totalYi > 0 ? totalYi * 1e8 : null,
                peTtm: Number.isFinite(pe) && pe !== 0 ? Number(pe.toFixed(2)) : null,
              });
            }
          }
        } catch {
          // keep partial gracefully
        } finally {
          clearTimeout(timer);
        }
      }),
    );
  }

  return tencentQuotes;
}

/**
 * Fetch exact live today OHLC + turnover + turnoverRate + volumeRatio + circMv + intraday main/small flows
 * for a targeted set of symbols (e.g., 30-50 core old/new leader candidates) combining:
 * 1) Tencent `qt.gtimg.cn` (0.3s parallel batch, exact real OHLC/volumeRatio/turnover/circMv/turnoverRate)
 * 2) Eastmoney `RPT_DMSK_TS_STOCKNEW` bundle (already cached, exact real `mainNetCny`/`superLargeNetCny`/`largeNetCny`)
 * 3) Optional Eastmoney `ulist.np/get` (fast 3.5s timeout for exact `smallNetCny`)
 */
export async function fetchBatchLiveLeaderQuotes(
  symbols: readonly string[],
  stockNewMap: Record<string, FullMarketStockFlowRow>,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, UlistLiveStockQuote>> {
  const uniqueSyms = Array.from(new Set(symbols)).filter(Boolean);
  if (uniqueSyms.length === 0) return {};

  const tencentQuotes = await fetchBatchTencentLiveQuotes(uniqueSyms, fetchImpl);

  // Optional Eastmoney ulist.np/get (short timeout so it never stalls when push2 is throttled)
  let ulistMap: Record<string, UlistLiveStockQuote> = {};
  try {
    const secids = uniqueSyms.slice(0, 60).map(toEastmoneySecId).join(',');
    const ulistUrl = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&secids=${secids}&fields=f12,f13,f14,f2,f3,f5,f6,f8,f9,f10,f15,f16,f17,f18,f20,f21,f62,f66,f72,f78,f84,f100,f184`;
    const uRes = await fetchJsonAllowlisted(ulistUrl, fetchImpl, 3500, 0);
    if (uRes.ok && uRes.json) {
      ulistMap = parseEastmoneyUlistQuotes(uRes.json);
    }
  } catch {
    // non-fatal, Tencent + RPT_DMSK_TS_STOCKNEW already have full OHLC, volumeRatio & mainNetCny
  }

  const merged: Record<string, UlistLiveStockQuote> = {};
  for (const sym of uniqueSyms) {
    const u = ulistMap[sym];
    const tq = tencentQuotes.get(sym);
    const sn = stockNewMap[sym];
    const close = u?.close ?? tq?.close ?? sn?.close ?? 0;
    if (close <= 0) continue;

    const turnoverCny = u?.turnoverCny || tq?.turnoverCny || sn?.turnoverCny || 0;
    const mainNetCny = u?.mainNetCny ?? sn?.mainNetCny ?? null;
    const superLargeNetCny = u?.superLargeNetCny ?? sn?.superLargeNetCny ?? null;
    const largeNetCny = u?.largeNetCny ?? sn?.largeNetCny ?? null;
    const mainNetRatioPct =
      u?.mainNetRatioPct ??
      sn?.mainNetRatioPct ??
      (mainNetCny !== null && turnoverCny > 0
        ? Number(((mainNetCny / turnoverCny) * 100).toFixed(2))
        : null);

    merged[sym] = {
      symbol: sym,
      code: sym.slice(0, 6),
      name: u?.name ?? tq?.name ?? sn?.name ?? sym,
      industry: u?.industry ?? null,
      close,
      preClose: u?.preClose ?? tq?.preClose ?? sn?.preClose ?? close,
      open: u?.open ?? tq?.open ?? close,
      high: u?.high ?? tq?.high ?? close,
      low: u?.low ?? tq?.low ?? close,
      pctChg: u?.pctChg ?? tq?.pctChg ?? sn?.pctChg ?? 0,
      volumeLots: u?.volumeLots ?? tq?.volumeLots ?? 0,
      turnoverCny,
      turnoverRatePct: u?.turnoverRatePct ?? tq?.turnoverRatePct ?? sn?.turnoverRatePct ?? null,
      volumeRatio: u?.volumeRatio ?? tq?.volumeRatio ?? null,
      circMvCny: u?.circMvCny ?? tq?.circMvCny ?? null,
      totalMvCny: u?.totalMvCny ?? tq?.totalMvCny ?? null,
      peTtm: u?.peTtm ?? tq?.peTtm ?? sn?.peDynamic ?? null,
      mainNetCny,
      superLargeNetCny,
      largeNetCny,
      mediumNetCny: u?.mediumNetCny ?? null,
      smallNetCny: u?.smallNetCny ?? null,
      mainNetRatioPct,
    };
  }

  return merged;
}

/**
 * Fetch exact recent A-share trading dates from Eastmoney Datacenter `RPT_DMSK_TS_STOCKEVALUATE`
 * using benchmark symbol `600519.SH` (1 fast request, ~150ms).
 */
export async function fetchRecentHistoricalTradeDates(
  latestTradeDate: string,
  count = 5,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  const filter = encodeURIComponent('(SECUCODE="600519.SH")');
  const url = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=TRADE_DATE&sortTypes=-1&pageSize=${Math.max(count + 2, 8)}&pageNumber=1&reportName=RPT_DMSK_TS_STOCKEVALUATE&columns=TRADE_DATE&filter=${filter}`;
  const res = await fetchJsonAllowlisted(url, fetchImpl, 8000, 1);
  const set = new Set<string>([latestTradeDate]);
  if (res.ok && res.json) {
    const items = (res.json as { result?: { data?: Array<{ TRADE_DATE?: string }> } })?.result?.data;
    if (Array.isArray(items)) {
      for (const item of items) {
        const d = String(item.TRADE_DATE ?? '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d <= latestTradeDate) {
          set.add(d);
        }
      }
    }
  }
  return Array.from(set).sort().slice(-count);
}

/**
 * Fetch full-market historical cross-section (~5,200 A-shares) for a past trading date from
 * SQLite cache first, falling back to Eastmoney `RPT_DMSK_TS_STOCKEVALUATE` (`(TRADE_DATE='YYYY-MM-DD')`).
 */
export async function fetchHistoricalCrossSectionForDate(
  store: InvestmentStore,
  tradeDate: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MarketDailyRow[]> {
  const cached = store.getMarketDailyCrossSection<MarketDailyRow>(tradeDate);
  if (cached && cached.length >= 2500) {
    return cached;
  }

  const filter = encodeURIComponent(`(TRADE_DATE='${tradeDate}')`);
  const baseUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=SECURITY_CODE&sortTypes=1&pageSize=500&reportName=RPT_DMSK_TS_STOCKEVALUATE&columns=${STOCKNEW_COLUMNS}&filter=${filter}`;
  const first = await fetchJsonAllowlisted(`${baseUrl}&pageNumber=1`, fetchImpl, 10_000, 1);
  if (!first.ok || !first.json) return [];

  const totalPages = Math.min(
    14,
    Math.max(1, Number((first.json as { result?: { pages?: number } })?.result?.pages ?? 1)),
  );
  const parsedRows: FullMarketStockFlowRow[] = [...parseEastmoneyStockNewRows(first.json)];
  const pageNums: number[] = [];
  for (let p = 2; p <= totalPages; p += 1) pageNums.push(p);

  for (let i = 0; i < pageNums.length; i += 6) {
    const batch = pageNums.slice(i, i + 6);
    const res = await Promise.all(
      batch.map((pn) => fetchJsonAllowlisted(`${baseUrl}&pageNumber=${pn}`, fetchImpl, 10_000, 1)),
    );
    for (const r of res) {
      if (r.ok && r.json) {
        parsedRows.push(...parseEastmoneyStockNewRows(r.json));
      }
    }
  }

  const seen = new Set<string>();
  const rows: MarketDailyRow[] = [];
  for (const s of parsedRows) {
    if (seen.has(s.symbol)) continue;
    seen.add(s.symbol);
    const volLots = s.close > 0 && s.turnoverCny > 0 ? Math.round(s.turnoverCny / (s.close * 100)) : 0;
    rows.push({
      symbol: s.symbol,
      tradeDate: s.tradeDate,
      open: s.preClose,
      high: Math.max(s.close, s.preClose),
      low: Math.min(s.close, s.preClose),
      close: s.close,
      preClose: s.preClose,
      pctChg: s.pctChg,
      volumeLots: volLots,
      amountCny: s.turnoverCny,
      hasRealIntradayOhlc: false,
    });
  }

  if (rows.length >= 2500) {
    store.saveMarketDailyCrossSection(tradeDate, rows);
  }
  return rows;
}

/**
 * Batch fetch multi-day real stock main/super-large/large capital flows for a list of symbols
 * via Eastmoney Datacenter `RPT_DMSK_TS_STOCKEVALUATE` (`SECUCODE in (...)`).
 * Works reliably in server/cloud environments where `push2his.eastmoney.com/fflow` is blocked.
 */
export async function fetchMultiDayStockMainFlows(
  symbols: readonly string[],
  days = 10,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, StockCapitalFlowDay[]>> {
  const uniqueSyms = Array.from(new Set(symbols))
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^\d{6}\.(SH|SZ|BJ)$/.test(s));
  if (uniqueSyms.length === 0) return {};

  const out: Record<string, StockCapitalFlowDay[]> = {};
  const chunkSize = 25;
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueSyms.length; i += chunkSize) {
    chunks.push(uniqueSyms.slice(i, i + chunkSize));
  }

  // Query recent cutoff date (days * 2.2 calendar days back to cover weekends/holidays)
  const cutoffDate = new Date(Date.now() - Math.max(days * 2.5, 22) * 86_400_000)
    .toISOString()
    .slice(0, 10);

  await Promise.all(
    chunks.map(async (chunk) => {
      const inClause = chunk.map((s) => `"${s}"`).join(',');
      const filter = encodeURIComponent(`(SECUCODE in (${inClause}))(TRADE_DATE>='${cutoffDate}')`);
      const url = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=TRADE_DATE&sortTypes=-1&pageSize=500&pageNumber=1&reportName=RPT_DMSK_TS_STOCKEVALUATE&columns=${STOCKNEW_COLUMNS}&filter=${filter}`;
      const res = await fetchJsonAllowlisted(url, fetchImpl, 10_000, 1);
      if (!res.ok || !res.json) return;
      const rows = parseEastmoneyStockNewRows(res.json);
      for (const r of rows) {
        if (r.mainNetCny === null) continue;
        const arr = out[r.symbol] ?? [];
        const smallNet =
          r.superLargeNetCny !== null && r.largeNetCny !== null
            ? -(r.superLargeNetCny + r.largeNetCny)
            : -r.mainNetCny;
        const mainPct = r.mainNetRatioPct ?? (r.turnoverCny > 0 ? Number(((r.mainNetCny / r.turnoverCny) * 100).toFixed(2)) : 0);
        const superLargePct =
          r.superLargeNetCny !== null && r.turnoverCny > 0
            ? Number(((r.superLargeNetCny / r.turnoverCny) * 100).toFixed(2))
            : 0;
        const smallPct =
          r.turnoverCny > 0 ? Number(((smallNet / r.turnoverCny) * 100).toFixed(2)) : -mainPct;
        arr.push({
          date: r.tradeDate,
          mainNetCny: r.mainNetCny,
          smallNetCny: smallNet,
          mediumNetCny: 0,
          largeNetCny: r.largeNetCny ?? 0,
          superLargeNetCny: r.superLargeNetCny ?? 0,
          mainNetPct: mainPct,
          smallNetPct: smallPct,
          superLargeNetPct: superLargePct,
          close: r.close,
          pctChg: r.pctChg,
        });
        out[r.symbol] = arr;
      }
    }),
  );

  // Deduplicate by date and sort chronologically oldest -> newest, capped to last `days`
  for (const sym of Object.keys(out)) {
    const byDate = new Map<string, StockCapitalFlowDay>();
    for (const d of out[sym]) {
      if (!byDate.has(d.date)) byDate.set(d.date, d);
    }
    out[sym] = Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-days);
  }

  return out;
}

/**
 * Assemble a complete 5-trading-day full-market dataset (`marketDailyByDate`, `dailyBasicMap`, `topListMap`)
 * from Eastmoney Datacenter `RPT_DMSK_TS_STOCKNEW` (today) + `RPT_DMSK_TS_STOCKEVALUATE` (past 4 trading days,
 * SQLite-cached) + live ZT/ZB/DT pools + real Tencent `qt.gtimg.cn` OHLC & volumeRatio overlay for key stocks.
 * Enables exact 3D/5D sector momentum, turnoverDeltaPct, Dual Feedback 2-day survival tracking, and real intraday OHLC.
 */
export async function fetchFullMarketPublicSeriesForEngines(
  store: InvestmentStore,
  options?: { forceRefresh?: boolean; fetchImpl?: typeof fetch },
): Promise<{
  tradeDate: string;
  recentTradeDates: string[];
  universeCount: number;
  marketDailyByDate: Record<string, MarketDailyRow[]>;
  dailyBasicMap: Record<string, MarketDailyBasicRow>;
  topListMap: Record<string, TopListSummaryRow>;
  bundle: FullMarketPublicBundle;
}> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const bundle = await fetchFullMarketPublicBundle(store, options);
  const compactDate = bundle.tradeDate.replace(/-/g, '');

  // Overlay exact ZT / ZB / DT pools AND discover exact last 5 real trading dates in parallel
  const [ztRes, zbRes, dtRes, recentDates] = await Promise.all([
    fetchJsonAllowlisted(
      `https://push2ex.eastmoney.com/getTopicZTPool?ut=${EM_POOL_UT}&dpt=wz.ztzt&Pageindex=0&pagesize=120&sort=lbc%3Adesc&date=${compactDate}`,
      fetchImpl,
      7000,
      1,
    ),
    fetchJsonAllowlisted(
      `https://push2ex.eastmoney.com/getTopicZBPool?ut=${EM_POOL_UT}&dpt=wz.ztzt&Pageindex=0&pagesize=100&sort=fbt%3Aasc&date=${compactDate}`,
      fetchImpl,
      7000,
      1,
    ),
    fetchJsonAllowlisted(
      `https://push2ex.eastmoney.com/getTopicDTPool?ut=${EM_POOL_UT}&dpt=wz.ztzt&Pageindex=0&pagesize=100&sort=fund%3Aasc&date=${compactDate}`,
      fetchImpl,
      7000,
      1,
    ),
    fetchRecentHistoricalTradeDates(bundle.tradeDate, 5, fetchImpl),
  ]);

  const ztBySym = new Map(
    (ztRes.ok ? parseEastmoneyZtPool(ztRes.json, bundle.tradeDate).rows : []).map((r) => [r.symbol, r]),
  );
  const zbBySym = new Map(
    (zbRes.ok ? parseEastmoneyZbPool(zbRes.json, bundle.tradeDate).rows : []).map((r) => [r.symbol, r]),
  );
  const dtBySym = new Map(
    (dtRes.ok ? parseEastmoneyDtPool(dtRes.json, bundle.tradeDate).rows : []).map((r) => [r.symbol, r]),
  );

  // Select key active symbols (~220) for exact real intraday OHLC & volumeRatio from Tencent qt.gtimg.cn (~250ms)
  const sortedByPct = [...bundle.dailyRowsToday].sort((a, b) => b.pctChg - a.pctChg);
  const sortedByTurnover = [...bundle.dailyRowsToday].sort((a, b) => b.amountCny - a.amountCny);
  const keyOhlcSymbols = new Set<string>();
  for (const r of sortedByPct.slice(0, 65)) keyOhlcSymbols.add(r.symbol);
  for (const r of sortedByPct.slice(-65)) keyOhlcSymbols.add(r.symbol);
  for (const r of sortedByTurnover.slice(0, 45)) keyOhlcSymbols.add(r.symbol);
  for (const sym of ztBySym.keys()) keyOhlcSymbols.add(sym);
  for (const sym of zbBySym.keys()) keyOhlcSymbols.add(sym);
  for (const sym of dtBySym.keys()) keyOhlcSymbols.add(sym);

  // Fetch past 4 historical cross-sections (cached in SQLite after first fetch) + today's Tencent real OHLC in parallel
  const pastDates = recentDates.filter((d) => d < bundle.tradeDate);
  const marketDailyByDate: Record<string, MarketDailyRow[]> = {};

  const [tencentOhlcMap] = await Promise.all([
    fetchBatchTencentLiveQuotes(Array.from(keyOhlcSymbols), fetchImpl),
    (async () => {
      for (let i = 0; i < pastDates.length; i += 2) {
        const batch = pastDates.slice(i, i + 2);
        const results = await Promise.all(
          batch.map(async (d) => ({
            date: d,
            rows: await fetchHistoricalCrossSectionForDate(store, d, fetchImpl),
          })),
        );
        for (const item of results) {
          if (item.rows.length > 0) {
            marketDailyByDate[item.date] = item.rows;
          }
        }
      }
    })(),
  ]);

  const todayRows: MarketDailyRow[] = bundle.dailyRowsToday.map((row) => {
    const tq = tencentOhlcMap.get(row.symbol);
    const zt = ztBySym.get(row.symbol);
    const zb = zbBySym.get(row.symbol);
    const dt = dtBySym.get(row.symbol);

    // Highest priority: real Tencent live intraday OHLC (exact open/high/low/close/volumeLots/turnoverCny)
    if (tq && tq.close > 0 && tq.high > 0 && tq.low > 0) {
      return {
        ...row,
        open: tq.open,
        high: tq.high,
        low: tq.low,
        close: tq.close,
        preClose: tq.preClose > 0 ? tq.preClose : row.preClose,
        pctChg: tq.pctChg,
        volumeLots: tq.volumeLots > 0 ? tq.volumeLots : row.volumeLots,
        amountCny: tq.turnoverCny > 0 ? tq.turnoverCny : row.amountCny,
        hasRealIntradayOhlc: true,
      };
    }

    if (zt) {
      const isOneWord =
        zt.brokenCount === 0 &&
        zt.firstSealTime !== null &&
        zt.firstSealTime <= '09:26' &&
        (zt.turnoverRatePct === null || zt.turnoverRatePct < 3.5);
      return {
        ...row,
        close: zt.close || row.close,
        high: zt.close || row.close,
        open: isOneWord ? zt.close || row.close : row.preClose,
        low: isOneWord ? zt.close || row.close : Math.min(row.preClose, zt.close || row.close),
        pctChg: zt.pctChg || row.pctChg,
        amountCny: zt.turnoverCny || row.amountCny,
        hasRealIntradayOhlc: isOneWord,
      };
    }
    if (zb) {
      const parsed = parseAShareSymbol(row.symbol);
      const limitMult = parsed.board === 'CHINEXT' || parsed.board === 'STAR' ? 1.2 : parsed.board === 'BSE' ? 1.3 : 1.1;
      const limitUpHigh = Number((row.preClose * limitMult).toFixed(2));
      return {
        ...row,
        close: zb.close || row.close,
        high: Math.max(limitUpHigh, zb.close || row.close),
        low: Math.min(row.preClose, zb.close || row.close),
        pctChg: zb.pctChg || row.pctChg,
        amountCny: zb.turnoverCny || row.amountCny,
        hasRealIntradayOhlc: false,
      };
    }
    if (dt) {
      return {
        ...row,
        close: dt.close || row.close,
        low: dt.close || row.close,
        high: Math.max(row.preClose, dt.close || row.close),
        pctChg: dt.pctChg || row.pctChg,
        amountCny: dt.turnoverCny || row.amountCny,
        hasRealIntradayOhlc: false,
      };
    }
    return { ...row, hasRealIntradayOhlc: false };
  });

  marketDailyByDate[bundle.tradeDate] = todayRows;
  const effectiveDates = Object.keys(marketDailyByDate).sort();

  const dailyBasicMap: Record<string, MarketDailyBasicRow> = { ...bundle.dailyBasicMapToday };
  for (const [sym, tq] of tencentOhlcMap.entries()) {
    if (dailyBasicMap[sym]) {
      dailyBasicMap[sym] = {
        ...dailyBasicMap[sym],
        turnoverRatePct: tq.turnoverRatePct ?? dailyBasicMap[sym].turnoverRatePct,
        volumeRatio: tq.volumeRatio ?? dailyBasicMap[sym].volumeRatio,
        circMvCny: tq.circMvCny ?? dailyBasicMap[sym].circMvCny,
        totalMvCny: tq.totalMvCny ?? dailyBasicMap[sym].totalMvCny,
        peTtm: tq.peTtm ?? dailyBasicMap[sym].peTtm,
      };
    }
  }
  for (const [sym, zt] of ztBySym.entries()) {
    if (dailyBasicMap[sym]) {
      dailyBasicMap[sym] = {
        ...dailyBasicMap[sym],
        turnoverRatePct: zt.turnoverRatePct ?? dailyBasicMap[sym].turnoverRatePct,
        circMvCny: zt.circMvCny ?? dailyBasicMap[sym].circMvCny,
      };
    }
  }
  for (const [sym, zb] of zbBySym.entries()) {
    if (dailyBasicMap[sym]) {
      dailyBasicMap[sym] = {
        ...dailyBasicMap[sym],
        turnoverRatePct: zb.turnoverRatePct ?? dailyBasicMap[sym].turnoverRatePct,
        circMvCny: zb.circMvCny ?? dailyBasicMap[sym].circMvCny,
      };
    }
  }

  return {
    tradeDate: bundle.tradeDate,
    recentTradeDates: effectiveDates,
    universeCount: todayRows.length,
    marketDailyByDate,
    dailyBasicMap,
    topListMap: bundle.topListMap,
    bundle,
  };
}
