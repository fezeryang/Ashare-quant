import {open} from 'node:fs/promises';
import {join} from 'node:path';
import type {Express} from 'express';
import {parseAShareSymbol} from '../core/ashareRules.ts';
import {liveSession} from './liveMarket.ts';
import type {InvestmentStore} from './storage.ts';

export type Level={price:number;shares:number};
type Session=ReturnType<typeof liveSession>;
type Snapshot={state:'READY';symbol:string;source:string;eventTime:string;receivedTime:string;sequence:number;bids:Level[];asks:Level[]};
export type DepthResult=Snapshot|{state:'UNCONFIGURED'|'CLOSED'|'UNAVAILABLE'|'STALE';reason:string};
const invalid:DepthResult={state:'UNAVAILABLE',reason:'快照内容或授权标记无效'};
function levels(rows:unknown,side:1|-1){
  if(!Array.isArray(rows)||rows.length>10)return;
  const result:Level[]=[];
  for(const row of rows){
    const price=row?.price,shares=row?.shares;
    if(!Number.isFinite(price)||price<=0||Math.abs(price*100-Math.round(price*100))>1e-6||
       !Number.isSafeInteger(shares)||shares<=0||
       (result.length&&side*(price-result.at(-1)!.price)<=0))return;
    result.push({price,shares});
  }
  return result;
}
export function validateDepth(value:unknown,symbol:string,session:Session,now:Date):DepthResult{
  if(!session.active||session.quiet||session.reference>='15:00:00')return {state:'CLOSED',reason:'非连续采集时段'};
  if(!value||typeof value!=='object')return invalid;
  const v=value as Record<string,unknown>;
  const {eventTime,source,sequence}=v;
  if(v.origin!=='REAL_AUTHORIZED'||v.kind!=='L2_SNAPSHOT'||v.symbol!==symbol||
    typeof source!=='string'||!/^[\p{L}\p{N} _.-]{1,48}$/u.test(source)||
    typeof sequence!=='number'||!Number.isSafeInteger(sequence)||sequence<0||
    typeof eventTime!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:[0-5]\d:[0-5]\d(?:\.\d{1,3})?\+08:00$/.test(eventTime))return invalid;
  const time=Date.parse(eventTime);
  if(!Number.isFinite(time)||time>+now)return invalid;
  if(!eventTime.startsWith(session.day+'T')||+now-time>15000||
     (session.reference>='13:00:00'&&eventTime.slice(11,19)<'13:00:00')||
     eventTime.slice(11,19)<'09:30:00'||(eventTime.slice(11,19)>'11:30:00'&&eventTime.slice(11,19)<'13:00:00'))
    return {state:'STALE',reason:'源时间已过期'};
  const bids=levels(v.bids,-1),asks=levels(v.asks,1);
  if(!bids||!asks||(!bids.length&&!asks.length)||(bids.length&&asks.length&&bids[0].price>=asks[0].price))return invalid;
  return {state:'READY',source,symbol,sequence,eventTime,receivedTime:now.toISOString(),bids,asks};
}
export function depthReader(dir:string|undefined,store:Pick<InvestmentStore,'getTradingCalendarDay'>,clock=()=>new Date()){
  const previous=new Map<string,Snapshot>();
  return async(symbol:string):Promise<DepthResult>=>{
    if(!dir)return {state:'UNCONFIGURED',reason:'未配置授权源'};
    const session=liveSession(store,clock());
    if(session.error)return {state:'UNAVAILABLE',reason:session.error};
    if(!session.active||session.quiet||session.reference>='15:00:00')return {state:'CLOSED',reason:'非连续采集时段'};
    try{
      if(parseAShareSymbol(symbol).symbol!==symbol)return invalid;
      const f=await open(join(dir,symbol+'.json'),'r');
      const buffer=Buffer.alloc(16385);
      let count=0;
      try{
        if(!(await f.stat()).isFile())return invalid;
        while(count<buffer.length){
          const {bytesRead}=await f.read(buffer,count,buffer.length-count,count);
          if(!bytesRead)break;
          count+=bytesRead;
        }
      }finally{await f.close()}
      if(count===buffer.length)return invalid;
      const now=clock();
      const next=validateDepth(JSON.parse(buffer.toString('utf8',0,count)),symbol,liveSession(store,now),now);
      if(next.state!=='READY')return next;
      const last=previous.get(symbol);
      if(last&&next.eventTime.slice(0,10)===last.eventTime.slice(0,10)){
        if(last.source!==next.source||next.sequence<last.sequence||Date.parse(next.eventTime)<Date.parse(last.eventTime))
          return {state:'STALE',reason:'快照序号或时间回退'};
        if(next.sequence===last.sequence){
          if(JSON.stringify({...next,receivedTime:last.receivedTime})!==JSON.stringify(last))return invalid;
          return last;
        }
      }
      previous.set(symbol,next);
      return next;
    }catch{return {state:'UNAVAILABLE',reason:'该证券暂无有效授权快照'}}
  };
}
export function registerTerminalDepth(app:Express,store:InvestmentStore){
  const read=depthReader(process.env.INVESTMENT_L2_SNAPSHOT_DIR?.trim(),store);
  app.get('/api/terminal/depth',async(req,res)=>{
    res.set('Cache-Control','no-store');
    const symbol=String(req.query.symbol??'');
    try{if(parseAShareSymbol(symbol).symbol!==symbol)throw Error()}
    catch{res.status(400).json({error:'证券代码无效'});return}
    res.json(await read(symbol));
  });
}
