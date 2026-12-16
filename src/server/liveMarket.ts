import type {MarketSnapshot} from '../domain/types.ts';
import {getAShareSessionState,getShanghaiParts} from '../core/calendar.ts';
import {BROAD_INDEX_CATALOG,marketReturnBuckets} from '../core/marketSectorEngine.ts';
import {parseTushareTable,type TushareTableResponse} from '../core/tushareClient.ts';
import {getTushareClient} from './tushareService.ts';
import type {InvestmentStore} from './storage.ts';

const fields='ts_code,name,pre_close,high,open,low,close,vol,amount,trade_time';
const levelOneFields=fields+',bid_price1,bid_volume1,ask_price1,ask_volume1';
type Source='rt_k'|'rt_idx_k';
// No request payloads, credentials or upstream error bodies in the feed journal.
export type SourceTrace={
  startedAt:string;elapsedMs:number;receivedAt?:string;requestMs?:number;
  returned?:number;matched?:number;expired?:number;absentIndices?:string[];parsed?:number;
  httpStatus?:number;
};
export type Quote=MarketSnapshot & {lastPrice:number;changePct:number;turnoverCny:number};
type Calendar=Pick<InvestmentStore,'getTradingCalendarDay'>;
export function liveSession(store:Calendar,now:Date){
  const day=store.getTradingCalendarDay(getShanghaiParts(now).dateStr);
  const s=getAShareSessionState(now,day);
  const time=s.shanghaiTime;
  const lunch=time>='11:30:00' && time<'13:00:00';
  const closing=time>='15:00:00';
  const active=!!day?.isOpen && time>='09:30:00' && time<'15:05:00';
  // Leave two minutes for the relay to deliver the final morning observation.
  return {day:s.shanghaiDate,phase:!day?'日历缺失':s.phaseLabel,active,
    quiet:lunch&&time>='11:32:00',reference:lunch?'11:30:00':closing?'15:00:00':time,
    error:!day?'缺少当日交易日历':undefined};
}
const num=(v:unknown)=>typeof v==='number'?v:typeof v==='string'&&v.trim()?Number(v):NaN;
function levelOne(r:Record<string,unknown>){
  const [bid1,bidShares,ask1,askShares]=[r.bid_price1,r.bid_volume1,r.ask_price1,r.ask_volume1].map(num);
  const valid=(p:number,n:number)=>Number.isFinite(p)&&p>0&&Number.isSafeInteger(n)&&n>0;
  const bid=valid(bid1,bidShares),ask=valid(ask1,askShares);
  if(bid&&ask&&bid1>=ask1)return {};
  return {...(bid?{bid1,bidShares}:{}),...(ask?{ask1,askShares}:{})};
}
export function parseLive(table:TushareTableResponse,source:Source,allowed:Set<string>,session:ReturnType<typeof liveSession>,received:Date,latencyMs:number,trace?:SourceTrace){
  const out=new Map<string,Quote>(),duplicate=new Set<string>();
  if(!session.active||table.code!==0||table.data?.has_more)return [];
  const matched=new Set<string>();
  let expired=0;
  const ref=Date.parse(session.day+'T'+session.reference+'+08:00');
  for(const r of parseTushareTable(table)){
    const symbol=String(r.ts_code),time=String(r.trade_time);
    if(!allowed.has(symbol))continue;
    matched.add(symbol);
    if(duplicate.has(symbol)||!time.startsWith(session.day+' ')||
      !/^\d{4}-\d\d-\d\d \d\d:[0-5]\d:[0-5]\d$/.test(time))continue;
    const h=time.slice(11);
    if(h<'09:15:00'||(h>'11:30:59'&&h<'13:00:00')||h>'15:01:59')continue;
    const eventTime=time.replace(' ','T')+'+08:00',at=Date.parse(eventTime);
    if(!Number.isFinite(at)||at>received.getTime())continue;
    if(ref-at>90000){expired++;continue}
    const [lastPrice,prevClose,openPrice,lowPrice,highPrice,shares,turnoverCny]=
      [r.close,r.pre_close,r.open,r.low,r.high,r.vol,r.amount].map(num);
    if(![lastPrice,prevClose,openPrice,lowPrice,highPrice,shares,turnoverCny].every(x=>Number.isFinite(x)&&x>0)||
      lowPrice>Math.min(lastPrice,openPrice)||highPrice<Math.max(lastPrice,openPrice))continue;
    if(source==='rt_k'&&(turnoverCny/shares<lowPrice*.998||turnoverCny/shares>highPrice*1.002))continue;
    if(out.has(symbol)){duplicate.add(symbol);out.delete(symbol);continue}
    out.set(symbol,{symbol,name:String(r.name||symbol),source:'Tushare '+source,origin:'REAL_AUTHORIZED',
      ...(source==='rt_k'?levelOne(r):{}),
      lastPrice,prevClose,openPrice,lowPrice,highPrice,turnoverCny,volumeLots:shares/100,
      changePct:Math.round((lastPrice/prevClose-1)*1000000)/10000,eventTime,receivedTime:received.toISOString(),latencyMs});
  }
  if(trace){
    trace.matched=matched.size;
    trace.expired=expired;
    trace.parsed=out.size;
    if(source==='rt_idx_k')trace.absentIndices=[...allowed].filter(s=>!matched.has(s));
  }
  return [...out.values()];
}

export function summarizeLive(quotes:Quote[],industry:Map<string,string>){
  const groups=new Map<string,Quote[]>(),counts=marketReturnBuckets.map(()=>0);
  let advancingCount=0,decliningCount=0,totalTurnoverCny=0,first='',last='';
  for(const q of quotes){
    if(q.changePct>0)advancingCount++;
    if(q.changePct<0)decliningCount++;
    totalTurnoverCny+=q.turnoverCny;
    if(!first||q.eventTime<first)first=q.eventTime;
    if(q.eventTime>last)last=q.eventTime;
    counts[marketReturnBuckets.findIndex(b=>b.test(q.changePct))]++;
    const key=industry.get(q.symbol);
    if(!key||key==='未分类')continue;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(q);
  }
  const n=quotes.length;
  const move=(q:Quote)=>({name:q.name,symbol:q.symbol,industry:industry.get(q.symbol)!,close:q.lastPrice,pctChg:q.changePct,turnoverCny:q.turnoverCny,eventTime:q.eventTime});
  const allSectors=[...groups].filter(([,g])=>g.length>=3).map(([industry,g])=>{
    g.sort((a,b)=>b.changePct-a.changePct||b.turnoverCny-a.turnoverCny);
    return {industry,stockCount:g.length,advancingCount:g.filter(q=>q.changePct>0).length,
      avgPctChg:g.reduce((s,q)=>s+q.changePct,0)/g.length,threeDayAvgPctChg:null,
      totalTurnoverCny:g.reduce((s,q)=>s+q.turnoverCny,0),topGainers:g.filter(q=>q.changePct>0).slice(0,12).map(move),
      topLosers:g.filter(q=>q.changePct<0).reverse().slice(0,12).map(move)};
  });
  return {first,last,marketBreadth:{advancingCount,decliningCount,flatCount:n-advancingCount-decliningCount,
    totalTurnoverCny,universeCount:n,advanceRatioPct:n?100*advancingCount/n:null,limitUpCount:null,limitDownCount:null,turnoverDeltaPct:null},
    returnDistribution:marketReturnBuckets.map(({id,tone,label},i)=>({id,tone,label,count:counts[i]})),allSectors};
}
type Packet={closing?:MarketSnapshot;session:ReturnType<typeof liveSession>;quotes:Quote[];board?:ReturnType<typeof summarizeLive>;error?:string;indexError?:string};
export type LivePacket=Packet;
type Provider=Pick<ReturnType<typeof getTushareClient>,'callApi'|'isConfigured'>;
export type Batch=Packet & {stocks?:Quote[];industries?:Map<string,string>;traces?:Record<Source,SourceTrace>};
export function liveLoader(store:Calendar&Pick<InvestmentStore,'radarDirectory'>,provider:()=>Provider=getTushareClient,clock=()=>new Date()){
  const running=new Map<string,Promise<Batch>>();
  const cache=new Map<string,{until:number;packet:Batch}>();
  return async (symbols:string[]):Promise<Batch>=>{
    const now=clock(),session=liveSession(store,now);
    const empty={session,quotes:[],error:session.error};
    if(!session.active)return empty;
    const client=provider();
    if(!client.isConfigured())return {...empty,error:'Tushare 未配置'};
    const board=!symbols.length;
    const key=[session.day,session.phase,session.quiet,...symbols].join(',');
    const prior=cache.get(key);
    if(prior&&prior.until>+now)return prior.packet;
    const pending=running.get(key);
    if(pending)return pending;
    async function read(source:Source,codes:string,allowed:Set<string>){
      const started=clock();
      const trace:SourceTrace={startedAt:started.toISOString(),elapsedMs:0};
      try{
        const {table,latencyMs}=await client.callApi(source,{ts_code:codes},source==='rt_k'?levelOneFields:fields,{maxRetries:0,timeoutMs:codes.includes('*')?18000:8500});
        const received=clock();
        trace.elapsedMs=+received-+started;
        trace.requestMs=latencyMs;
        trace.receivedAt=received.toISOString();
        trace.returned=table.data?.items?.length;
        const quotes=parseLive(table,source,allowed,liveSession(store,received),received,latencyMs,trace);
        return {trace,quotes,error:quotes.length?undefined:'Tushare '+source+' · 无当日有效报价或源时间已过期'};
      }catch(e){
        trace.elapsedMs=+clock()-+started;
        const status=/中转接口返回 HTTP (\d{3})\b/.exec(String(e));
        if(status)trace.httpStatus=Number(status[1]);
        const reason=/超限|频率|限流|429|too many requests/i.test(String(e))?'请求受限':/权限|授权|积分|permission/i.test(String(e))?'未授权':/abort|timeout|timed out|超时/i.test(String(e))?'请求超时':'请求失败';
        return {trace,quotes:[] as Quote[],error:'Tushare '+source+' · '+reason};
      }
    }
    const task=(async():Promise<Batch>=>{
      if(!board){
        const {quotes,error}=await read('rt_k',symbols.join(','),new Set(symbols));
        return {session,quotes,error};
      }
      const industries=new Map(store.radarDirectory().filter(v=>v.listed<=session.day).map(v=>[v.symbol,v.industry]));
      const ids=BROAD_INDEX_CATALOG.map(i=>i.symbol);
      const [stocks,index]=await Promise.all([read('rt_k','3*.SZ,6*.SH,0*.SZ,9*.BJ',new Set(industries.keys())),read('rt_idx_k',ids.join(','),new Set(ids))]);
      index.quotes.sort((a,b)=>ids.indexOf(a.symbol)-ids.indexOf(b.symbol));
      return {session,quotes:index.quotes,indexError:index.error,error:stocks.error,
        stocks:stocks.quotes,industries,traces:{rt_k:stocks.trace,rt_idx_k:index.trace}};
    })().then(packet=>{
      if(cache.size>=64)cache.delete(cache.keys().next().value!);
      if(!board&&packet.quotes.length)cache.set(key,{packet,until:+clock()+7000});
      return packet;
    }).finally(()=>running.delete(key));
    running.set(key,task);
    return task;
  };
}

