import { parseAShareSymbol } from '../core/ashareRules.ts';
import { getShanghaiParts } from '../core/calendar.ts';
import {
  assertSafeIntelCollectorUrl,
  buildIntelChannelCoverage,
  computeCrossSignalMatrix,
  parseEastmoneyBlockTrades,
  parseEastmoneyCapitalFlowDays,
  parseEastmoneyIndustryReports,
  parseEastmoneyMarginDays,
  parseEastmoneyOrgSurveys,
  parseEastmoneyStockNews,
  parseEastmoneyStockReports,
} from '../core/stockIntelDossier.ts';
import type {
  StockFullDiagnosisSnapshot,
  StockIntelDossier,
} from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';

function eastmoneySecId(symbol: string): string {
  const parsed = parseAShareSymbol(symbol);
  const marketNum = parsed.exchange === 'SH' ? 1 : 0;
  return `${marketNum}.${parsed.code}`;
}

async function fetchAllowlistedJson(
  rawUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs = 8000,
): Promise<{ ok: boolean; json: unknown | null }> {
  const safeUrl = assertSafeIntelCollectorUrl(rawUrl).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(safeUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvestmentOS/0.9',
        Accept: 'application/json, text/plain, */*',
      },
    });
    if (!res.ok) return { ok: false, json: null };
    const text = await res.text();
    const cleaned = text.trim().replace(/^\(/, '').replace(/\);?$/, '');
    return { ok: true, json: JSON.parse(cleaned) as unknown };
  } catch {
    return { ok: false, json: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Collect real 8-channel institutional A-share intelligence for an individual stock:
 * 1) Main Force / Super-Large / Retail 5-10D capital flow
 * 2) Margin financing & short-selling (两融)
 * 3) Sell-side broker research reports & 3Y EPS consensus
 * 4) Block trades & Institutional seat activity (大宗交易)
 * 5) Stock-specific breaking news catalysts
 * 6) Institutional site-visit surveys (机构调研)
 * 7) Latest industry sell-side research reports
 * 8) Local CNINFO structured disclosure events
 *
 * Strictly zero fabrication: unreachable channels report status='UNAVAILABLE'.
 */
export async function syncStockIntelDossier(
  store: InvestmentStore,
  rawSymbol: string,
  options?: {
    diagnosis?: StockFullDiagnosisSnapshot | null;
    fetchImpl?: typeof fetch;
  },
): Promise<StockIntelDossier> {
  const parsed = parseAShareSymbol(rawSymbol);
  const fetchImpl = options?.fetchImpl ?? fetch;
  const inst = store.getInstrument(parsed.symbol);
  const secName = options?.diagnosis?.secName ?? inst?.name ?? parsed.symbol;
  const industry = options?.diagnosis?.sectorStanding.industry ?? inst?.industry ?? '未分类';
  const code = parsed.code;
  const secid = eastmoneySecId(parsed.symbol);

  const nowParts = getShanghaiParts(new Date());
  const curYear = Number(nowParts.dateStr.slice(0, 4)) || 2026;
  const beginTime = `${curYear - 1}-01-01`;
  const endTime = `${curYear}-12-31`;

  const newsParamObj = {
    uid: '',
    keyword: code,
    type: ['cmsArticleWebOld'],
    client: 'web',
    clientType: 'web',
    clientVersion: 'curr',
    param: {
      cmsArticleWebOld: {
        searchScope: 'default',
        sort: 'default',
        pageIndex: 1,
        pageSize: 10,
        preTag: '',
        postTag: '',
      },
    },
  };

  const flowUrl = `https://push2his.eastmoney.com/api/qt/stock/fflow/daykline/get?lmt=10&klt=101&secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f7&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61,f62,f63,f64,f65`;
  const marginUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=DATE&sortTypes=-1&pageSize=10&pageNumber=1&reportName=RPTA_WEB_RZRQ_GGMX&columns=SCODE,SECNAME,DATE,RZYE,RZMRE,RZCHE,RZJME,RQYL,RQMCL,RZRQYE&filter=${encodeURIComponent(`(SCODE="${code}")`)}`;
  const brokerUrl = `https://reportapi.eastmoney.com/report/list?cb=&industryCode=*&pageSize=12&industry=*&rating=&ratingChange=&beginTime=${beginTime}&endTime=${endTime}&pageNo=1&fields=&qType=0&orgCode=&code=${encodeURIComponent(code)}&rcode=`;
  const blockUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=TRADE_DATE&sortTypes=-1&pageSize=10&pageNumber=1&reportName=RPT_DATA_BLOCKTRADE&columns=ALL&filter=${encodeURIComponent(`(SECURITY_CODE="${code}")`)}`;
  const newsUrl = `https://search-api-web.eastmoney.com/search/jsonp?cb=&param=${encodeURIComponent(JSON.stringify(newsParamObj))}`;
  const surveyUrl = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=NOTICE_DATE&sortTypes=-1&pageSize=8&pageNumber=1&reportName=RPT_ORG_SURVEY&columns=ALL&filter=${encodeURIComponent(`(SECURITY_CODE="${code}")`)}`;
  const indReportUrl = `https://reportapi.eastmoney.com/report/list?cb=&industryCode=*&pageSize=10&industry=*&rating=&ratingChange=&beginTime=${beginTime}&endTime=${endTime}&pageNo=1&fields=&qType=1`;

  const [flowRes, marginRes, brokerRes, blockRes, newsRes, surveyRes, indRes] = await Promise.all([
    fetchAllowlistedJson(flowUrl, fetchImpl),
    fetchAllowlistedJson(marginUrl, fetchImpl),
    fetchAllowlistedJson(brokerUrl, fetchImpl),
    fetchAllowlistedJson(blockUrl, fetchImpl),
    fetchAllowlistedJson(newsUrl, fetchImpl),
    fetchAllowlistedJson(surveyUrl, fetchImpl),
    fetchAllowlistedJson(indReportUrl, fetchImpl),
  ]);

  const capitalFlowDays = flowRes.ok ? parseEastmoneyCapitalFlowDays(flowRes.json) : [];
  const marginDays = marginRes.ok ? parseEastmoneyMarginDays(marginRes.json) : [];
  const { reports: brokerReports, consensus: sellSideConsensus } = brokerRes.ok
    ? parseEastmoneyStockReports(brokerRes.json)
    : { reports: [], consensus: null };
  const blockTrades = blockRes.ok ? parseEastmoneyBlockTrades(blockRes.json) : [];
  const stockNews = newsRes.ok ? parseEastmoneyStockNews(newsRes.json) : [];
  const orgSurveys = surveyRes.ok ? parseEastmoneyOrgSurveys(surveyRes.json) : [];
  const allIndReports = indRes.ok ? parseEastmoneyIndustryReports(indRes.json) : [];

  // Prioritize industry reports matching this stock's industry first
  const industryKey = industry && industry !== '未分类' ? industry.slice(0, 2) : '';
  const matchedIndReports = industryKey
    ? allIndReports.filter(
        (r) => r.industryName.includes(industryKey) || r.title.includes(industryKey),
      )
    : [];
  const industryReports =
    matchedIndReports.length > 0 ? matchedIndReports.slice(0, 6) : allIndReports.slice(0, 6);

  const cninfoEvents = store.listIntelligenceEvents({ symbol: parsed.symbol, limit: 15 });
  const latestCninfoDate = cninfoEvents[0]?.disclosedTime.slice(0, 10) ?? null;

  const recent5Flow = capitalFlowDays.slice(-5);
  const fiveDayMainNetCny =
    recent5Flow.length > 0 ? recent5Flow.reduce((a, d) => a + d.mainNetCny, 0) : null;
  const fiveDaySuperLargeNetCny =
    recent5Flow.length > 0 ? recent5Flow.reduce((a, d) => a + d.superLargeNetCny, 0) : null;
  const fiveDaySmallNetCny =
    recent5Flow.length > 0 ? recent5Flow.reduce((a, d) => a + d.smallNetCny, 0) : null;

  const recent5Margin = marginDays.slice(-5);
  const fiveDayMarginNetBuyCny =
    recent5Margin.length > 0 ? recent5Margin.reduce((a, d) => a + d.marginNetBuyCny, 0) : null;

  const channels = buildIntelChannelCoverage({
    capitalFlowDays,
    capitalFlowOk: flowRes.ok,
    marginDays,
    marginOk: marginRes.ok,
    brokerReports,
    brokerOk: brokerRes.ok,
    blockTrades,
    blockOk: blockRes.ok,
    stockNews,
    newsOk: newsRes.ok,
    orgSurveys,
    surveyOk: surveyRes.ok,
    industryReports,
    indReportOk: indRes.ok,
    cninfoEventCount: cninfoEvents.length,
    latestCninfoDate,
  });

  const liveChannelCount = channels.filter((c) => c.status === 'LIVE').length;

  const { crossSignalMatrix, buySideSummaryVerdict } = computeCrossSignalMatrix({
    diagnosis: options?.diagnosis ?? null,
    capitalFlowDays,
    marginDays,
    sellSideConsensus,
    blockTrades,
    stockNews,
    cninfoEventCount: cninfoEvents.length,
  });

  const asOfDate =
    capitalFlowDays[capitalFlowDays.length - 1]?.date ??
    marginDays[marginDays.length - 1]?.date ??
    options?.diagnosis?.asOfDate ??
    nowParts.dateStr;

  const dossier: StockIntelDossier = {
    symbol: parsed.symbol,
    secName,
    industry,
    asOfDate,
    channels,
    liveChannelCount,
    capitalFlowDays,
    fiveDayMainNetCny,
    fiveDaySuperLargeNetCny,
    fiveDaySmallNetCny,
    marginDays,
    fiveDayMarginNetBuyCny,
    brokerReports,
    sellSideConsensus,
    blockTrades,
    stockNews,
    orgSurveys,
    industryReports,
    crossSignalMatrix,
    buySideSummaryVerdict,
    collectedAt: new Date().toISOString(),
  };

  store.saveStockIntelDossier(dossier);
  return dossier;
}

/**
 * Return persisted dossier from SQLite (re-computing cross-signal matrix against latest diagnosis),
 * or sync live if requested / absent.
 */
export async function getStockIntelDossier(
  store: InvestmentStore,
  rawSymbol: string,
  options?: {
    diagnosis?: StockFullDiagnosisSnapshot | null;
    autoSyncIfMissing?: boolean;
    fetchImpl?: typeof fetch;
  },
): Promise<StockIntelDossier | null> {
  const parsed = parseAShareSymbol(rawSymbol);
  const cached = store.getStockIntelDossier(parsed.symbol);
  if (cached) {
    if (options?.diagnosis) {
      const cninfoCount = store.listIntelligenceEvents({ symbol: parsed.symbol, limit: 15 }).length;
      const refreshed = computeCrossSignalMatrix({
        diagnosis: options.diagnosis,
        capitalFlowDays: cached.capitalFlowDays,
        marginDays: cached.marginDays,
        sellSideConsensus: cached.sellSideConsensus,
        blockTrades: cached.blockTrades,
        stockNews: cached.stockNews,
        cninfoEventCount: cninfoCount,
      });
      return {
        ...cached,
        crossSignalMatrix: refreshed.crossSignalMatrix,
        buySideSummaryVerdict: refreshed.buySideSummaryVerdict,
      };
    }
    return cached;
  }

  if (options?.autoSyncIfMissing) {
    return syncStockIntelDossier(store, parsed.symbol, {
      diagnosis: options.diagnosis ?? null,
      fetchImpl: options.fetchImpl,
    });
  }

  return null;
}
