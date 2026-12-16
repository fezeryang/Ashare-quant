import {studyRules,summarizeRules} from './ruleStudy.ts';
import {readBreadth,shanghaiDay, inspectInterval, inspectDisclosures, type ChartScope} from './dockResearch.ts';
import {lastCompletedSession, quoteStatus} from './terminalChart.ts';
import type {MarketSectorStructureSnapshot,AnnouncementItem,MarketTerminalBundle, TerminalStep} from '../domain/types.ts';

export type PricePoint = {date:string;close:number;high:number;low:number;volumeLots:number};
export type Reading = ReturnType<typeof readPricePath>;
export const ratioText=(n:number|null)=>n==null?'—':n.toFixed(2)+'×';
export const signed=(n:number)=>`${n>0?'+':''}${n.toFixed(2)}%`;

// Everything, including the volume reference, must be inside the selected dates.
export function readPricePath(rows:readonly PricePoint[], comparableVolume=true) {
  if(rows.length<2)throw Error('至少需要两根有效 K 线');
  let peak=rows[0],peakAt='',troughAt='',low=peak.low,high=peak.high,drawdown=0,up=0,down=0,total=0;
  const path=rows.map((r,i)=>{
    if(![r.close,r.low,r.high,r.volumeLots].every(Number.isFinite) || r.low<=0 || r.close<r.low || r.close>r.high ||
      r.volumeLots<0 || !r.date || (i && r.date<=rows[i-1].date))throw Error('量价或先后顺序异常');
    if(r.close>=peak.close)peak=r;
    high=Math.max(r.high,high);low=Math.min(low,r.low);total+=r.volumeLots;
    const dd=(r.close/peak.close-1)*100;
    if(dd<drawdown){drawdown=dd;peakAt=peak.date;troughAt=r.date}
    if(i && r.close>rows[i-1].close)up++;
    if(i && r.close<rows[i-1].close)down++;
    return dd;
  });
  const last=rows.at(-1)!;
  const change=(last.close/rows[0].close-1)*100;
  const position=high>low?(last.close-low)/(high-low)*100:null;
  const prior=rows.slice(-6,-1);
  const mean=comparableVolume && prior.length===5 ? prior.reduce((sum,r)=>sum+r.volumeLots,0)/5 : null;
  const volume=mean && mean>0?last.volumeLots/mean:null;
  const previousHigh=Math.max(...prior.map(b=>b.high)), previousLow=Math.min(...prior.map(b=>b.low));
  const breakout=prior.length===5 && last.close>previousHigh;
  const breakdown=prior.length===5 && last.close<previousLow;
  const location=breakout?'收盘突破前 5 根高点':breakdown?'收盘跌破前 5 根低点':
    prior.length<5?'不足 6 根，暂不判突破':'收盘仍在前 5 根区间内';
  const magnitude=volume==null?'量能未判定':volume>=1.5?'放量':volume<=0.7?'缩量':'量能平稳';
  const direction=change>0?'区间上涨':change<0?'区间下跌':'区间持平';
  const title=(breakout?'向上突破':breakdown?'向下破位':direction)+' · '+magnitude;
  const follow=breakout || breakdown
    ? `复核下一根收盘能否${breakout?'守在':'保持低于'} ${(breakout?previousHigh:previousLow).toFixed(2)}${breakout?' 之上':''}，回到原区间则突破失效。`
    : change>0 && path.at(-1)!<0 ? `末收仍低于区间最高收盘 ${peak.close.toFixed(2)}，检查回撤是否扩大。`
    : prior.length<5?'扩大选区后复核量价。':`跟踪后续收盘是否越过 ${previousLow.toFixed(2)} – ${previousHigh.toFixed(2)}。`;
  return {title,location,follow,breakout,breakdown,mean,volume,total,low,high,position,change,drawdown,peakAt,troughAt,path,
    up,down,flat:rows.length-1-up-down,previousHigh,previousLow,close:last.close,from:rows[0].date,to:last.date,count:rows.length};
}

export function summarizePath(r:Reading) {
  return `${r.title}。${r.location}。末量 / 前 5 根均量 ${ratioText(r.volume)}。区间收盘涨跌 ${signed(r.change)}，最大回撤 ${signed(r.drawdown)}。${r.follow}`;
}

export type ClosingBoard=MarketSectorStructureSnapshot & {dataStatus?:string};
export function relativeClose(bundle:MarketTerminalBundle,day:string,board?:ClosingBoard){
  const q=bundle.snapshot, name=bundle.instrument?.industry;
  if(!q || q.symbol!==bundle.symbol || q.eventTime.slice(0,10)!==day || q.changePct==null || !Number.isFinite(q.changePct) ||
    !board || board.dataStatus!=='EOD' || board.dataScope!=='FULL_MARKET_TUSHARE' || board.tradeDate!==day)return null;
  const sector=board.allSectors.find(s=>s.industry===name);
  const b=board.marketBreadth;
  if(!sector || sector.stockCount<2 || !Number.isFinite(sector.avgPctChg) || b.avgPctChg==null || !Number.isFinite(b.avgPctChg))return null;
  return readBreadth({symbol:bundle.symbol,day,name:name??'',stock:q.changePct,industry:sector.avgPctChg,overall:b.avgPctChg,
    group:{up:sector.advancingCount,flat:sector.flatCount,down:sector.decliningCount,total:sector.stockCount},
    market:{up:b.advancingCount,flat:b.flatCount,down:b.decliningCount,total:b.universeCount}},bundle.symbol,day);
}

export function assessWindow(bundle:MarketTerminalBundle, scope:ChartScope, now=Date.now(),board?:ClosingBoard) {
  const metrics=inspectInterval(bundle,scope,now);
  const {calendar, dailyBasic, snapshot}=bundle;
  const session=calendar?.verified && calendar.lastClose || lastCompletedSession(new Date(now));
  const within=(d:string)=>d>=metrics.from && d<=metrics.to;
  const missing=calendar?.missing.filter(within)??[], unknown=calendar?.unknown.filter(within)??[];
  const daily=scope.timeframe==='day';
  const issues:string[]=[];
  if(quoteStatus(bundle,session).stale || metrics.delayed)issues.push('STALE · 仅供回看');
  if(!calendar?.verified)issues.push('最近交易日历未核实');
  if(metrics.to>session)issues.push('超出已收盘日期');
  if(missing.length)issues.push(`${missing.length} 个交易日无记录，请核对停牌或缺数`);
  if(unknown.length)issues.push(`${unknown.length} 天日历未核实`);
  if(metrics.to===session && snapshot && snapshot.eventTime.slice(0,10)===session &&
     snapshot.lastPrice!=null && Math.abs(snapshot.lastPrice-metrics.close)>0.011)issues.push('末收与快照不符');
  const reading=readPricePath(metrics.bars,daily && !issues.length);
  const basic=dailyBasic?.tradeDate===metrics.to && dailyBasic.origin==='REAL_AUTHORIZED' &&
    bundle.trace?.some(t=>t.id==='basic' && t.state==='ready') ? dailyBasic : null;
  const news=inspectDisclosures(bundle.announcements,scope.symbol,now);
  const history=metrics.to<session;
  const relative=!issues.length && !history ? relativeClose(bundle,metrics.to,board) : null;
  const study=daily && !issues.length ? studyRules(metrics.bars) : null;
  return {study,reading,history,issues,metrics,basic,missing,unknown,news,session,relative};
}

export function summarizeInterval(metrics:ReturnType<typeof inspectInterval>,daily:boolean) {
  return summarizePath(readPricePath(metrics.bars,daily))+(daily?summarizeRules(metrics.bars):'');
}

// Retrospective observations are isolated from both the reading and research handoff.
export function reviewAfter(bundle:MarketTerminalBundle,r:Reading){
  const cal=bundle.calendar;
  if(bundle.timeframe!=='day' || !cal?.verified || !cal.lastClose || r.to>=cal.lastClose)return [];
  const lastClose=cal.lastClose;
  const after=bundle.bars.filter(b=>b.date>r.to);
  const gaps=[...cal.missing,...cal.unknown].filter(d=>d>r.to);
  return [1,3,5].map(days=>{
    const row=after[days-1];
    if(gaps.some(d=>!row || d<=row.date))return {days,status:'存在缺口'};
    if(!row || row.date>lastClose)return {days,status:'尚无收盘'};
    const held=r.breakout ? row.close>r.previousHigh : r.breakdown ? row.close<r.previousLow : null;
    const status=held==null?'收盘对照':held?'仍在突破位外':'已回到突破位内侧';
    return {days,status,date:row.date,change:(row.close/r.close-1)*100,close:row.close};
  });
}

// Match the last close before the Shanghai disclosure date with the first close
// strictly after it. A date does not establish when a release became tradeable.
export function disclosureWindow(bundle:MarketTerminalBundle,item:AnnouncementItem){
  const cal=bundle.calendar;
  if(bundle.timeframe!=='day' || !cal?.verified || !cal.lastClose || item.disclosedTime===item.receivedTime ||
      !inspectDisclosures([item],bundle.symbol,Date.now()).length)return null;
  const date=shanghaiDay(item.disclosedTime);
  const before=bundle.bars.filter(b=>b.date<date).at(-1);
  const after=bundle.bars.find(b=>b.date>date);
  if(!before || !after || after.date>cal.lastClose || before.origin!=='REAL_AUTHORIZED' || after.origin!=='REAL_AUTHORIZED' ||
    before.adjustment!==after.adjustment || before.source!==after.source ||
    [...cal.missing,...cal.unknown].some(d=>d>=before.date && d<=after.date))return null;
  return {from:before.date,to:after.date,change:(after.close/before.close-1)*100};
}

export async function streamTerminal(params:URLSearchParams,signal:AbortSignal,onStep:(step:TerminalStep)=>void):Promise<MarketTerminalBundle>{
  const response=await fetch('/api/terminal/sync?'+params+'&trace=1',{signal});
  if(!response.ok)throw Error('行情请求失败 HTTP '+response.status);
  if(response.headers.get('content-type')?.includes('application/json'))return response.json();
  if(!response.body)throw Error('未收到行情响应');
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer='';
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      buffer+=value;
      const lines=buffer.split('\n');buffer=lines.pop()!;
      for(const line of lines){
        if(!line.trim())continue;
        const event=JSON.parse(line);
        if(event.error)throw Error(event.error);
        if(event.step)onStep(event.step);
        if(event.bundle)return event.bundle;
      }
    }
    throw Error('同步中断，未收到完整行情');
  } finally {void reader.cancel().catch(()=>{})}
}
