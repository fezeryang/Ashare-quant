import { getShanghaiParts, isAShareTradingDay } from './calendar.ts';
import type { AdjustmentType, DailyBar, MarketTerminalBundle, NormalizedCompareSeries, Timeframe } from '../domain/types.ts';

export type TerminalRange = { from: string; to: string };
export type TerminalView = { timeframe: Timeframe; adjustment: AdjustmentType; range?: TerminalRange };

export function selectBars(bars: readonly DailyBar[], range: TerminalRange) {
  const sorted = bars.filter((bar) => bar.date >= range.from && bar.date <= range.to);
  const first = sorted[0];
  const last = sorted.at(-1);
  if (!first || !last || first.date!==range.from || last.date!==range.to || first.close <= 0 || first.date === last.date) return null;
  return {
    from: first.date,
    to: last.date,
    count: sorted.length,
    change: (last.close / first.close - 1) * 100,
    high: Math.max(...sorted.map((bar) => bar.high)),
    low: Math.min(...sorted.map((bar) => bar.low)),
  };
}

export function terminalSma(bars: readonly DailyBar[], period: number) {
  if (!Number.isInteger(period) || period < 1) return [];
  const out: { time: string; value: number }[] = [];
  let rolling = 0;
  for (let i = 0; i < bars.length; i++) {
    rolling += bars[i].close;
    if (i >= period) rolling -= bars[i - period].close;
    if (i >= period - 1) out.push({ time: bars[i].date, value: Number((rolling / period).toFixed(2)) });
  }
  return out;
}

export function isTushareSource(source?: string) {
  return /^tushare(?:[ _./:+（(·-]|$)/i.test(source?.trim() ?? '');
}

function verified(item: {source:string;origin:string}) {
  return isTushareSource(item.source) && ['REAL_AUTHORIZED','DELAYED'].includes(item.origin);
}

export function authorizationDenied(message?: string) {
  return /未授权|未获授权|无权|权限不足|没有权限|未配置|未开通|permission denied|unauthori[sz]ed|forbidden|\b(401|403)\b/i.test(message ?? '');
}

// Compare with the most recent completed Shanghai session, not the browser's local date.
export function lastCompletedSession(now = new Date()) {
  const {dateStr,hour} = getShanghaiParts(now);
  const d = new Date(dateStr);
  if (hour < 15) d.setUTCDate(d.getUTCDate()-1);
  while (!isAShareTradingDay(d.toISOString().slice(0,10))) d.setUTCDate(d.getUTCDate()-1);
  return d.toISOString().slice(0,10);
}

function validDate(date:string, today:string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= '1990-01-01' && date <= today &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;
}

export function quoteStatus(bundle:MarketTerminalBundle, session=lastCompletedSession()) {
  const q = bundle.snapshot;
  const last = bundle.bars.at(-1);
  const delayed = q?.origin==='DELAYED' || bundle.bars.some(b=>b.origin==='DELAYED');
  const stale = !!((q && q.eventTime.slice(0,10)<session) || (last && last.date<session) ||
    /\bSTALE\b/i.test(bundle.failoverReason ?? '') || bundle.bars.some(b=>b.origin==='DELAYED'));
  return {delayed,stale};
}

export function validateBundle(bundle: MarketTerminalBundle, symbol: string, timeframe: Timeframe) {
  if (bundle.symbol !== symbol || bundle.timeframe !== timeframe ||
      (bundle.snapshot && bundle.snapshot.symbol !== symbol) ||
      (bundle.instrument && bundle.instrument.symbol !== symbol) ||
      (bundle.dailyBasic && bundle.dailyBasic.symbol !== symbol)) throw new Error('行情返回标的或周期不符，已停止展示');
  const today = getShanghaiParts(new Date()).dateStr;
  if (!['QFQ','NONE'].includes(bundle.adjustment) || !Array.isArray(bundle.bars)) throw new Error('无法核验 K 线口径');
  for (const [i, b] of bundle.bars.entries()) {
    if (!validDate(b.date,today) || (i && b.date <= bundle.bars[i - 1].date) ||
        b.adjustment !== bundle.adjustment || !verified(b) ||
        ![b.open,b.high,b.low,b.close,b.volumeLots].every(Number.isFinite) || b.low <= 0 ||
        b.high < Math.max(b.open,b.close) || b.low > Math.min(b.open,b.close) || b.volumeLots < 0) {
      throw new Error('无法核验 Tushare K 线来源、日期、复权或量价');
    }
  }
  // Validate quotes independently. A missing quote must not hide verified history.
  const q = bundle.snapshot;
  const event = q?.eventTime?.replace(' Asia/Shanghai','+08:00').replace(' ','T');
  const snapshot = q && verified(q) && event && validDate(event.slice(0,10),today) && Date.parse(event)<=Date.now()+60_000 &&
    Number.isFinite(q.lastPrice) && q.lastPrice! > 0 ? q : null;
  const dailyBasic = bundle.dailyBasic && verified(bundle.dailyBasic) && validDate(bundle.dailyBasic.tradeDate,today) ? bundle.dailyBasic : null;
  return {...bundle, snapshot, dailyBasic, priceLimits:snapshot ? bundle.priceLimits : null,
    announcements:bundle.announcements ?? [],
    replayTicks:(bundle.replayTicks ?? []).filter(t=>t.symbol===symbol && verified(t)),
    qualityEvents:(bundle.qualityEvents ?? []).filter(e=>isTushareSource(e.sourceId)),
  };
}

export function comparisonRange(series: NormalizedCompareSeries[], range:TerminalRange) {
  const points = series[0]?.points ?? [];
  const i = points.findIndex(p=>p.time===range.from);
  const j = points.findIndex(p=>p.time===range.to);
  if (i < 0 || j <= i) return null;
  return {...range, count:j-i+1, returns:series.map(s=>({symbol:s.symbol, name:s.name,
    change:(s.points[j].close/s.points[i].close-1)*100}))};
}

// The legacy endpoint can fall back to different base dates. Such a comparison is misleading.
export function validateComparison(series: NormalizedCompareSeries[], symbols: string[], adjustment: AdjustmentType) {
  const today = getShanghaiParts(new Date()).dateStr;
  const dates = series[0]?.points.map((p) => p.time) ?? [];
  if (dates.length < 2 || series.length !== symbols.length ||
      series.some((s, i) => s.symbol !== symbols[i] || s.adjustment !== adjustment ||
        s.baseDate !== dates[0] || s.points.length !== dates.length ||
        !verified(s) || s.points[0].value !== 0 ||
        s.points.some((p,j) => p.time !== dates[j] || !validDate(p.time,today) || !Number.isFinite(p.close) || p.close<=0 || !Number.isFinite(p.value) || (j > 0 && p.time <= dates[j-1])))) {
    throw new Error('缺少复权一致且交易日期对齐的可比行情');
  }
  return series;
}


// Keep a single common price basis across the plot, cursor and risk table.
export function rebaseComparison(series:NormalizedCompareSeries[],range?:TerminalRange){
  if(!range || !comparisonRange(series,range))return series;
  return series.map(s=>{
    const baseClose=s.points.find(p=>p.time===range.from)!.close;
    const points=s.points.map(p=>({...p,value:100*(p.close/baseClose-1)}));
    return {...s,baseDate:range.from,baseClose,points,latestPctChange:points.at(-1)!.value};
  });
}

export function compareRisk(series:NormalizedCompareSeries[],range?:TerminalRange){
  const dates=series[0]?.points;
  if(!dates?.length)return null;
  const scope=range??{from:dates[0].time,to:dates.at(-1)!.time};
  const selected=comparisonRange(series,scope);
  if(!selected)return null;
  const rows=selected.returns.map((entry,i)=>{
    let peak=0,drawdown=0;
    for(const p of series[i].points){
      if(p.time<scope.from || p.time>scope.to)continue;
      peak=Math.max(peak,p.close);
      drawdown=Math.min(drawdown,100*(p.close/peak-1));
    }
    return {...entry,drawdown,spread:entry.change-selected.returns[0].change};
  });
  return {...scope,rows,count:selected.count};
}
