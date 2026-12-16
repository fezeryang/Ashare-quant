import { parseTushareDailyBasic, type TushareTableResponse, type TushareProxyClient } from '../core/tushareClient.ts';
import type { MarketDailyRow, MarketDailyBasicRow } from '../core/shortTermLeaderEngine.ts';

import { getShanghaiParts, isAShareTradingDay } from '../core/calendar.ts';
import type { MarketSectorStructureSnapshot, ShortTermRadarSnapshot } from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';
import { getTushareClient } from './tushareService.ts';
import { isHistoricalDate } from './marketDataQuality.ts';

export const DAILY_FIELDS = 'ts_code,trade_date,open,high,low,close,pre_close,pct_chg,vol,amount';

export function numeric(value: unknown): number | null {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function formatYyyymmddToIso(raw: string): string {
  const s = raw.trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s;
}

export function parseTushareDailyTableByDate(raw: TushareTableResponse, requestedDate: string): MarketDailyRow[] {
  if (raw.code !== 0 || !isHistoricalDate(requestedDate)) return [];
  const fields = raw.data?.fields ?? [];
  const items = raw.data?.items ?? [];
  if (fields.length === 0 || items.length === 0) return [];
  const idx = (name: string) => fields.indexOf(name);
  const iCode = idx('ts_code');
  const iDate = idx('trade_date');
  const iOpen = idx('open');
  const iHigh = idx('high');
  const iLow = idx('low');
  const iClose = idx('close');
  const iPre = idx('pre_close');
  const iPct = idx('pct_chg');
  const iVol = idx('vol');
  const iAmt = idx('amount');

  const seen = new Set<string>();
  const out: MarketDailyRow[] = [];
  for (const row of items) {
    if (!Array.isArray(row)) continue;
    const symbol = typeof row[iCode] === 'string' ? row[iCode].trim() : '';
    const tradeDate = typeof row[iDate] === 'string' ? formatYyyymmddToIso(row[iDate]) : '';
    const open = Number(row[iOpen]);
    const high = Number(row[iHigh]);
    const low = Number(row[iLow]);
    const close = Number(row[iClose]);
    const preClose = Number(row[iPre]);
    const pctChg = Number(row[iPct]);
    const volumeLots = Number(row[iVol]);
    const amountK = Number(row[iAmt]);
    if (!/^\d{6}\.(SH|SZ|BJ)$/.test(symbol) || tradeDate !== requestedDate ||
        [iOpen,iHigh,iLow,iClose,iPre,iPct,iVol,iAmt].some(i => numeric(row[i]) === null) ||
        ![open, high, low, close, preClose, pctChg, volumeLots, amountK].every(Number.isFinite) ||
        low <= 0 || low > Math.min(open, close) || high < Math.max(open, close) ||
        preClose <= 0 || volumeLots < 0 || amountK < 0 || !Number.isFinite(amountK * 1000) || seen.has(symbol)) continue;
    seen.add(symbol);
    out.push({ symbol, tradeDate, open, high, low, close, preClose, pctChg, volumeLots, amountCny: amountK * 1000 });
  }
  return out;
}

export function parseTushareDailyBasicTable(raw: TushareTableResponse, requestedDate: string): Record<string, MarketDailyBasicRow> {
  const fields = raw.data?.fields ?? [];
  const items = raw.data?.items ?? [];
  const out: Record<string, MarketDailyBasicRow> = {};
  if (raw.code !== 0 || !isHistoricalDate(requestedDate) || !fields.length || !items.length) return out;
  const idx = (name: string) => fields.indexOf(name);
  const iCode = idx('ts_code');
  const iDate = idx('trade_date');
  const iTr = idx('turnover_rate_f') >= 0 ? idx('turnover_rate_f') : idx('turnover_rate');
  const iVr = idx('volume_ratio');
  const iPe = idx('pe_ttm');
  const iCirc = idx('circ_mv');
  const iTotal = idx('total_mv');

  for (const row of items) {
    if (!Array.isArray(row)) continue;
    const symbol = typeof row[iCode] === 'string' ? row[iCode].trim() : '';
    const tradeDate = typeof row[iDate] === 'string' ? formatYyyymmddToIso(row[iDate]) : '';
    if (!/^\d{6}\.(SH|SZ|BJ)$/.test(symbol) || out[symbol] || tradeDate !== requestedDate) continue;
    const circWan = iCirc >= 0 ? numeric(row[iCirc]) : null;
    const totalWan = iTotal >= 0 ? numeric(row[iTotal]) : null;
    if ([iTr, iVr, iPe, iCirc, iTotal].every(i => numeric(row[i]) === null)) continue;
    out[symbol] = {
      symbol,
      tradeDate,
      turnoverRatePct: iTr >= 0 ? numeric(row[iTr]) : null,
      volumeRatio: iVr >= 0 ? numeric(row[iVr]) : null,
      peTtm: iPe >= 0 ? numeric(row[iPe]) : null,
      circMvCny: circWan !== null ? circWan * 10_000 : null,
      totalMvCny: totalWan !== null ? totalWan * 10_000 : null,
    };
  }
  return out;
}

// Keep operational messages local. Upstream errors can contain reflected request data.
export class MarketDataError extends Error {}
export function requireMarketClient(injected?: TushareProxyClient) {
  let client: TushareProxyClient;
  try {
    client = injected ?? getTushareClient();
  } catch {
    throw new MarketDataError('Tushare HTTPS 中转配置不可用');
  }
  if (!client.isConfigured()) throw new MarketDataError('未配置 Tushare 服务端凭据');
  if (!client.getApiUrl().startsWith('https://')) throw new MarketDataError('Tushare 仅允许 HTTPS');
  return client;
}

// Only completed sessions count. Missing calendar rows lower confidence even on weekends.
export function completedSessions(store: InvestmentStore, now = new Date()) {
  const { dateStr, hour } = getShanghaiParts(now);
  const cursor = new Date(`${dateStr}T00:00:00Z`);
  const dates: string[] = [];
  let verified = true;
  if (hour < 15) cursor.setUTCDate(cursor.getUTCDate() - 1);
  for (let i = 0; i < 40 && dates.length < 5; ++i) {
    const date = cursor.toISOString().slice(0, 10);
    const calendar = store.getTradingCalendarDay(date);
    if (!calendar) verified = false;
    if (isAShareTradingDay(date, calendar)) dates.unshift(date);
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return { dates, verified: verified && dates.length === 5 };
}

export async function readMarketWindow(store: InvestmentStore, client: TushareProxyClient) {
  const { dates: recentTradeDates, verified } = completedSessions(store);
  const tradeDate = recentTradeDates.at(-1);
  if (!tradeDate || recentTradeDates.length !== 5) throw new MarketDataError('交易日历不足 5 日');
  const meta = store.listAllInstrumentShortTermMeta();
  const instrumentMetaMap = Object.fromEntries(meta.map(item => [item.symbol, item]));
  // A watchlist alone is not a credible denominator for a full-market coverage check.
  if (meta.length < 1000) throw new MarketDataError('证券目录不足，请先同步 Tushare stock_basic');
  const marketDailyByDate: Record<string, MarketDailyRow[]> = {};
  const issues: string[] = verified ? [] : ['trade_cal 未完整核验'];
  await Promise.all(recentTradeDates.map(async date => {
    const { table } = await client.callApi('daily', { trade_date: date.replaceAll('-', '') }, DAILY_FIELDS,
      { timeoutMs: 15_000 }).catch(() => { throw new MarketDataError(`${date} daily 请求失败`); });
    const rows = parseTushareDailyTableByDate(table, date);
    if (!rows.length || table.data?.has_more || rows.length !== table.data?.items.length)
      throw new MarketDataError(`${date} daily 缺失、截断、重复或含无效记录`);
    const matched = rows.filter(row => instrumentMetaMap[row.symbol]).length;
    if (matched < meta.length * 0.9 || matched < rows.length * 0.9)
      throw new MarketDataError(`${date} daily 与证券目录匹配不足 90%`);
    marketDailyByDate[date] = rows;
  }));
  const basic = await client.callApi('daily_basic', { trade_date: tradeDate.replaceAll('-', '') },
    'ts_code,trade_date,close,turnover_rate_f,volume_ratio,pe_ttm,pb,ps_ttm,dv_ttm,total_mv,circ_mv',
    { timeoutMs: 15_000 }).then(r => r.table).catch(() => null);
  const data = basic?.data;
  const dailyBasicMap = basic && !data?.has_more ? parseTushareDailyBasicTable(basic, tradeDate) : {};
  const latest = marketDailyByDate[tradeDate];
  const covered = new Set(latest.map(row=>row.symbol));
  const missing = meta.filter(row=>!covered.has(row.symbol));
  const unexpected = latest.filter(row=>!instrumentMetaMap[row.symbol]);
  if(unexpected.length)issues.push(`日线中有 ${unexpected.length} 只未匹配目录`);
  const suspended:string[]=[];
  if(missing.length){
    const date=tradeDate.replaceAll('-','');
    const suspension=await client.callApi('suspend_d',{trade_date:date},'ts_code,trade_date,suspend_type')
      .then(r=>r.table.data).catch(()=>null);
    if(suspension && !suspension.has_more){
      const [code,day,type]=['ts_code','trade_date','suspend_type'].map(k=>suspension.fields.indexOf(k));
      const stops=new Set(suspension.items.filter(r=>r[day]===date && r[type]==='S').map(r=>r[code]));
      for(const row of missing)if(stops.has(row.symbol))suspended.push(row.symbol);
    }
    if(suspended.length!==missing.length)issues.push(`目录缺少 ${missing.length} 只日线，停牌核实 ${suspended.length} 只`);
  }
  const matched = latest.filter(row => dailyBasicMap[row.symbol]).length;
  if (!data || data.has_more || Object.keys(dailyBasicMap).length !== data.items.length || matched < latest.length) {
    issues.push(`daily_basic 覆盖不足 ${matched}/${latest.length}`);
  }
  const code = data?.fields.indexOf('ts_code') ?? -1;
  const metrics = !basic || !data || data.has_more || code < 0 ? [] : data.items.flatMap(row => {
    const symbol = String(row[code]);
    if (!dailyBasicMap[symbol]) return [];
    const item = parseTushareDailyBasic({ ...basic, data: { ...data, items: [row] } }, symbol);
    return item?.tradeDate === tradeDate ? [item] : [];
  });
  return { tradeDate, recentTradeDates, marketDailyByDate, dailyBasicMap, instrumentMetaMap, metrics, issues, suspended };
}

type MarketEod = MarketSectorStructureSnapshot | ShortTermRadarSnapshot;
interface MarketStatus {
  dataStatus: 'EOD' | 'STALE' | 'INCOMPLETE' | 'UNAVAILABLE';
  dataIssues: string[];
  coverageNote: string;
}
export type WithMarketStatus<T> = T & MarketStatus;

export function withMarketStatus<T extends MarketEod>(snapshot: T, issues: string[], failure?: string): WithMarketStatus<T> {
  const dataStatus: MarketStatus['dataStatus'] = (!snapshot.tradeDate || snapshot.tradeDate === 'UNAVAILABLE') ? 'UNAVAILABLE'
    : failure ? 'STALE' : issues.length ? 'INCOMPLETE' : 'EOD';
  const dataIssues = failure ? [failure, ...issues] : issues;
  return { ...snapshot, dataStatus, dataIssues,
    coverageNote: `[${dataStatus}] ${dataIssues.length ? dataIssues.join('；') + '。' : ''}${snapshot.coverageNote}` };
}

// Read failures back from the quality log so GET after a failed POST still reports stale data.
export function readMarketStatus<T extends MarketEod>(store: InvestmentStore, source: string, snapshot: T) {
  const last = store.getQualityEvents('ALL_A_SHARE', 100).find(e => e.sourceId === source);
  const failed = last?.status === 'ERROR' && last.recordedAt >= snapshot.syncedAt;
  if (!snapshot.tradeDate || snapshot.tradeDate === 'UNAVAILABLE') return withMarketStatus(snapshot, [], failed ? last.message : undefined);
  const { dates, verified } = completedSessions(store);
  const saved = snapshot as T & Partial<MarketStatus>;
  const issues = [...(saved.dataIssues ?? [])];
  if (!saved.dataStatus || snapshot.dataScope !== 'FULL_MARKET_TUSHARE') issues.push('历史快照来源或覆盖未经完整核验');
  if (!verified && !issues.includes('trade_cal 未完整核验')) issues.push('trade_cal 未完整核验');
  const outdated = snapshot.tradeDate !== dates.at(-1);
  const failure = failed ? last.message : outdated ? `当前应为 ${dates.at(-1) ?? '未知'} 收盘，保留 ${snapshot.tradeDate} 快照` : undefined;
  const base = { ...snapshot, coverageNote: snapshot.coverageNote.replace(/^\[(EOD|INCOMPLETE)\] /, '') };
  if (saved.dataIssues?.length) base.coverageNote = base.coverageNote.replace(saved.dataIssues.join('；') + '。', '');
  return withMarketStatus(base, issues, failure);
}
