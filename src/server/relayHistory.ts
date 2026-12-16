import { getShanghaiParts } from '../core/calendar.ts';
import { parseTushareTable, type TushareTableResponse } from '../core/tushareClient.ts';
import type { DailyBar, MarketSnapshot, Timeframe } from '../domain/types.ts';
import { formatYyyymmddToIso, parseTushareDailyTableByDate } from './marketDailyTables.ts';
import { isHistoricalDate } from './marketDataQuality.ts';

export function completedDay(now = new Date()) {
  const { dateStr, hour } = getShanghaiParts(now);
  return hour >= 15 ? dateStr : new Date(Date.parse(dateStr) - 86400000).toISOString().slice(0,10);
}

// Use dated observations only. rt_k on the relay may return an undated price.
export function closingQuote(table:TushareTableResponse, symbol:string, name:string,
    latencyMs:number, now = new Date()):MarketSnapshot | null {
  const end = completedDay(now);
  const dates = parseTushareTable(table).filter(r=>r.ts_code===symbol)
    .map(r=>formatYyyymmddToIso(String(r.trade_date))).filter(d=>isHistoricalDate(d,end)).sort();
  const day = dates.at(-1);
  if (!day || dates.at(-2) === day) return null;
  const row = parseTushareDailyTableByDate(table,day).find(r=>r.symbol===symbol);
  if (!row) return null;
  return {symbol,name,source:'Tushare daily · 收盘',origin:'DELAYED',lastPrice:row.close,
    prevClose:row.preClose, openPrice:row.open,highPrice:row.high,lowPrice:row.low,
    volumeLots:row.volumeLots,turnoverCny:row.amountCny,changePct:row.pctChg,
    eventTime:day+'T15:00:00+08:00',receivedTime:now.toISOString(),latencyMs,
    notes:'交易日收盘价，非实时行情。未提供盘口。'};
}

// Aggregate after adjustment. Exchange dates identify the last session, not a calendar Sunday.
export function aggregateHistory(bars:DailyBar[], timeframe:Timeframe):DailyBar[] {
  if (timeframe==='day') return bars;
  const output:DailyBar[]=[];
  let previous = '';
  for (const b of bars) {
    const key = timeframe==='month' ? b.date.slice(0,7) : String(Math.floor((Date.parse(b.date)/86400000 + 3)/7));
    const last = output.at(-1);
    if (!last || key!==previous) {
      output.push({...b, source:`${b.source} · 日线聚合${timeframe==='month'?'月':'周'}线`});
      previous=key;
    } else {
      last.high=Math.max(last.high,b.high);
      last.low=Math.min(last.low,b.low);
      last.close=b.close;
      last.date=b.date;
      last.volumeLots=Math.round((last.volumeLots+b.volumeLots)*100)/100;
    }
  }
  return output;
}
