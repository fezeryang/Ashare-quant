import type { Express } from 'express';
import { getShanghaiParts } from '../core/calendar.ts';
import { parseTushareTable, type TushareTableResponse } from '../core/tushareClient.ts';
import { getTushareClient } from './tushareService.ts';
import type { InvestmentStore } from './storage.ts';
import { isHistoricalDate } from './marketDataQuality.ts';

const modes = new Set(['intraday','1','5','15','30','60']);
class MinuteError extends Error {
  constructor(message:string, public status=422){ super(message); }
}
type Calendar = Pick<InvestmentStore,'getTradingCalendarDay'>;
type MinuteRow = {
  date:string;open:number;high:number;low:number;close:number;
  volumeLots:number;amountCny:number;
};
export interface MinuteSeries {
  symbol:string;mode:string;tradeDate:string;source:'Tushare stk_mins'|'Tushare rt_min';adjustment:'NONE';
  origin:'REAL_AUTHORIZED';syncedAt:string;expectedMinutes:number;coveredMinutes:number;
  delivery?:'cache'|'request'|'shared';
  missing:string[];excluded:number;bars:MinuteRow[];partialMinutes:number;
}

// Minute labels denote the end of a completed interval, in Shanghai.
const pad=(v:number)=>String(v).padStart(2,'0');
const labels=[570,780].flatMap(start=>Array.from({length:120},(_,i)=>{
  const t=start+1+i;
  return pad(Math.floor(t/60))+':'+pad(t%60);
}));

export function minuteSession(store:Calendar, date?:string, now=new Date()){
  const sh=getShanghaiParts(now);
  const localMinutes=sh.hour*60+sh.minute;
  const current=store.getTradingCalendarDay(sh.dateStr);
  const tradeDate=date || (current?.isOpen && localMinutes>=571 ? sh.dateStr:current?.pretradeDate);
  if(!tradeDate)throw new MinuteError('缺少当日交易日历，请先同步 Tushare 交易日历。');
  if(!isHistoricalDate(tradeDate,sh.dateStr))throw new MinuteError('请使用有效的非未来日期。',400);
  const day=store.getTradingCalendarDay(tradeDate);
  if(!day)throw new MinuteError('该日未收录在本地交易日历，暂不可查。');
  if(!day.isOpen)throw new MinuteError('所选日期休市，请改选交易日。');
  const elapsed=tradeDate===sh.dateStr ? localMinutes:900;
  const expectedMinutes=Math.max(0,Math.min(120,elapsed-570))+Math.max(0,Math.min(120,elapsed-780));
  if(!expectedMinutes)throw new MinuteError('当日尚无已闭合的交易分钟。');
  return {tradeDate,expectedMinutes};
}

function numeric(value:unknown){
  if(typeof value==='number')return value;
  return typeof value==='string' && value.trim() ? Number(value):NaN;
}
function verifyMode(mode:string){
  if(!modes.has(mode))throw new MinuteError('暂不支持该分钟周期。',400);
}
export function buildMinuteSeries(
  symbol:string,mode:string,session:ReturnType<typeof minuteSession>,table:TushareTableResponse,syncedAt:string,
):MinuteSeries {
  verifyMode(mode);
  if(table.code!==0 || !table.data || table.data.has_more)throw new MinuteError('分钟源响应异常或已截断。',502);
  const {tradeDate,expectedMinutes}=session;
  const slots=labels.slice(0,expectedMinutes);
  const valid=new Set(slots);
  const byTime=new Map<string,MinuteRow>();
  let excluded=0;
  for(const raw of parseTushareTable(table)){
    const time=String(raw.trade_time ?? raw.time ?? '');
    const label=time.slice(11,16);
    if(raw.ts_code!==symbol || time!==tradeDate+' '+label+':00' || !valid.has(label)){
      excluded++;continue;
    }
    const [open,high,low,close,shares,amount]=[raw.open,raw.high,raw.low,raw.close,raw.vol,raw.amount].map(numeric);
    if(![open,high,low,close,shares,amount].every(Number.isFinite) || low<=0 ||
      high<Math.max(open,close) || low>Math.min(open,close) || shares<0 || amount<0){
      excluded++;continue;
    }
    const row={date:time.slice(0,16),open,high,low,close,volumeLots:shares/100,amountCny:amount};
    const prior=byTime.get(label);
    if(prior && JSON.stringify(prior)!==JSON.stringify(row))throw new MinuteError('同一分钟存在冲突行情，已停止计算。',502);
    if(prior)excluded++;
    byTime.set(label,row);
  }
  const step=mode==='intraday'?1:Number(mode);
  const bars:MinuteRow[]=[];
  // All accepted periods divide 120. Never join the closing morning bar and the afternoon.
  for(const start of [0,120]){
    for(let i=start;i+step<=Math.min(start+120,expectedMinutes);i+=step){
      const points=slots.slice(i,i+step).flatMap(t=>byTime.get(t)??[]);
      if(points.length!==step)continue;
      const end=points.at(-1)!;
      bars.push({
        date:end.date,open:points[0].open,high:Math.max(...points.map(p=>p.high)),
        low:Math.min(...points.map(p=>p.low)),close:end.close,
        volumeLots:Number(points.reduce((n,p)=>n+p.volumeLots,0).toFixed(6)),
        amountCny:Number(points.reduce((n,p)=>n+p.amountCny,0).toFixed(4)),
      });
    }
  }
  return {symbol,tradeDate,mode,source:'Tushare stk_mins',adjustment:'NONE',origin:'REAL_AUTHORIZED',
    syncedAt,expectedMinutes,coveredMinutes:byTime.size,missing:slots.filter(t=>!byTime.has(t)),
    excluded,partialMinutes:expectedMinutes%step,bars};
}

type Slice={table:TushareTableResponse;syncedAt:string};
type Provider=Pick<ReturnType<typeof getTushareClient>,'callApi'|'isConfigured'>;
export function minuteLoader(store:Calendar,clientFor:()=>Provider=getTushareClient){
  const cache=new Map<string,{until:number;data:Slice}>();
  const requests=new Map<string,Promise<Slice>>();
  const intraday=new Map<string,MinuteRow[]>();
  return async (symbol:string,mode:string,date?:string,now=new Date())=>{
    verifyMode(mode);
    if(!/^\d{6}\.(SH|SZ|BJ)$/.test(symbol))throw new MinuteError('证券代码无效。',400);
    const session=minuteSession(store,date,now);
    const {tradeDate,expectedMinutes}=session;
    const client=clientFor();
    if(!client.isConfigured())throw new MinuteError('未配置 Tushare 分钟源，请检查服务端配置。',503);
    const key=[symbol,tradeDate,expectedMinutes].join('|');
    const cached=cache.get(key);
    let data=cached && cached.until>now.getTime()?cached.data:undefined;
    const delivery=data?'cache':requests.has(key)?'shared':'request';
    if(!data){
      if(!requests.has(key)){
        const current=tradeDate===getShanghaiParts(now).dateStr;
        const pending=(current?client.callApi('rt_min',{ts_code:symbol,freq:'1MIN'},
          undefined,{timeoutMs:10000,maxRetries:0}):client.callApi('stk_mins',{
          ts_code:symbol,freq:'1min',start_date:tradeDate+' 09:00:00',
          end_date:tradeDate+' '+labels[expectedMinutes-1]+':00',
        },'ts_code,trade_time,open,high,low,close,vol,amount',{timeoutMs:12000}))
          .then(r=>({table:r.table,syncedAt:new Date().toISOString()}))
          .catch(e=>{
            if(/权限|无权|permission|积分/i.test(String(e)))throw new MinuteError('Tushare 分钟线暂未获授权。',403);
            throw new MinuteError('Tushare 分钟源请求失败，请稍后重试。',502);
          }).finally(()=>requests.delete(key));
        requests.set(key,pending);
      }
      data=await requests.get(key)!;
    }
    const current=tradeDate===getShanghaiParts(now).dateStr;
    let result:MinuteSeries;
    if(current){
      // Relays may return just the newest close. Only merge verified slots from this day and symbol.
      const latest=buildMinuteSeries(symbol,'1',session,data.table,data.syncedAt);
      if(!latest.coveredMinutes)throw new MinuteError('当日无有效分钟报价。');
      const cacheId=symbol+'|'+tradeDate;
      const prior=intraday.get(cacheId)??[];
      const merged=new Map(prior.map(r=>[r.date,r]));
      for(const row of latest.bars)merged.set(row.date,row);
      if(intraday.size>=64&&!intraday.has(cacheId))intraday.delete(intraday.keys().next().value!);
      intraday.set(cacheId,[...merged.values()]);
      result=buildMinuteSeries(symbol,mode,session,{code:0,msg:null,data:{
        fields:['ts_code','time','open','high','low','close','vol','amount'],
        items:[...merged.values()].map(r=>[symbol,r.date+':00',r.open,r.high,r.low,r.close,r.volumeLots*100,r.amountCny])
      }},data.syncedAt);
      result.excluded+=latest.excluded;
      result.source='Tushare rt_min';
    }else result=buildMinuteSeries(symbol,mode,session,data.table,data.syncedAt);
    result.delivery=delivery;
    if(!result.coveredMinutes)throw new MinuteError('当日暂无有效分钟线，可能停牌或数据尚未发布。');
    if(!result.bars.length)throw new MinuteError('所选周期没有完整 K 线，请切换更短周期。');
    if(data!==cached?.data){
      if(cache.size>=128)cache.delete(cache.keys().next().value!);
      const ttl=result.missing.length || expectedMinutes<240 ? 12_000:600_000;
      cache.set(key,{data,until:now.getTime()+ttl});
    }
    return result;
  };
}

export function registerMinuteMarket(app:Express,store:InvestmentStore){
  const load=minuteLoader(store);
  app.get('/api/terminal/minutes',async(req,res)=>{
    res.set('Cache-Control','no-store');
    try {
      const {symbol,mode,date}=req.query;
      if(typeof symbol!=='string'||typeof mode!=='string'||(date!=null&&typeof date!=='string')){
        throw new MinuteError('请选择证券、分钟周期与有效日期。',400);
      }
      res.json(await load(symbol,mode,date));
    } catch(e){
      res.status(e instanceof MinuteError?e.status:500).json({origin:'UNAVAILABLE',
        error:e instanceof MinuteError?e.message:'分钟数据暂不可用。'});
    }
  });
}

