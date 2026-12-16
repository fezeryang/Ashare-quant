import test from 'node:test';
import assert from 'node:assert/strict';
import {liveLoader,liveSession,parseLive,summarizeLive} from './liveMarket.ts';
import {minuteLoader} from './minuteMarket.ts';
import type {TushareTableResponse} from '../core/tushareClient.ts';

const symbol='000001.SZ',day='2026-12-15';
const clock=(t:string)=>new Date(day+'T'+t+'+08:00');
const store={getTradingCalendarDay:(date:string)=>({isOpen:date===day,pretradeDate:'2026-12-14'}),radarDirectory:()=>[]};
const at=clock('14:19:20');
const row=[symbol,'平安银行',12,11.96,12.01,11.93,11.90,5000,60000,day+' 14:19:00'];
function table(items:unknown[][]):TushareTableResponse{
  return {code:0,msg:null,data:{fields:['ts_code','name','close','pre_close','high','open','low','vol','amount','trade_time'],items:items as (string|number|null)[][]}};
}
const parse=(rows:unknown[][],time=at)=>parseLive(table(rows),'rt_k',new Set([symbol]),liveSession(store,time),time,100);
test('rt_k uses exchange time and share units, never substitutes fetch time or accepts old and mismatched ticks',()=>{
  const [quote]=parse([row]);
  assert.equal(quote.eventTime,day+'T14:19:00+08:00');
  assert.equal(quote.receivedTime,at.toISOString());
  assert.equal(quote.volumeLots,50);
  assert.equal(quote.turnoverCny,60000);
  assert.equal(quote.changePct,0.3344);
  assert.equal(parse([row,row]).length,0);
  for(const [i,v] of [[0,'600519.SH'],[9,'2026-12-14 15:00:00'],[9,day+' 14:19:21'],[9,day+' 14:15:00'],[9,null],[4,10],[5,null],[7,0]] as const){
    const bad:unknown[]=[...row];bad[i]=v;assert.deepEqual(parse([bad]),[]);
  }
  const view=summarizeLive([quote],new Map());
  assert.equal(view.marketBreadth.advancingCount,1);
  assert.equal(view.returnDistribution.reduce((s,b)=>s+b.count,0),1);
  assert.equal(view.allSectors.length,0);
});
test('lunch freezes at the last morning quotation and does not leak into the afternoon',()=>{
  const morning=[...row.slice(0,-1),day+' 11:29:54'];
  assert.equal(parse([morning],clock('12:32:00')).length,1);
  assert.equal(parse([morning],clock('13:01:00')).length,0);
  assert.equal(liveSession(store,clock('09:12:00')).active,false);
  assert.equal(liveSession({getTradingCalendarDay:()=>null},at).active,false);
});
test('same symbol polling shares a single in-flight request and refreshes after expiry without fetching when closed',async()=>{
  let calls=0,now=at;
  const load=liveLoader(store,()=>({isConfigured:()=>true,callApi:async(api,params,fields)=>{
    assert.equal(api,'rt_k');assert.equal(params?.ts_code,symbol);assert.match(fields!,/trade_time/);assert.match(fields!,/bid_volume1/);calls++;
    return {table:table([row]),latencyMs:50,byteLength:140,attempts:1};
  }}),()=>now);
  const [a,b]=await Promise.all([load([symbol]),load([symbol])]);
  assert.deepEqual(a,b);assert.equal(calls,1);
  await load([symbol]);assert.equal(calls,1);
  now=clock('14:19:31');await load([symbol]);assert.equal(calls,2);
  now=clock('19:00:00');assert.equal((await load([symbol])).quotes.length,0);assert.equal(calls,2);
});
test('board traces distinguish missing index codes, expired quotes and independent sanitized failures',async()=>{
  let failing=false;
  const load=liveLoader({...store,radarDirectory:()=>[]},()=>({isConfigured:()=>true,callApi:async api=>{
    if(api==='rt_k')throw Error('Tushare 中转接口返回 HTTP 429 sensitive');
    if(failing)throw Error('timeout sensitive');
    return {table:table([['000001.SH',...row.slice(1)],['000300.SH',...row.slice(1,-1),day+' 14:16:00']]),
      latencyMs:73,byteLength:200,attempts:1};
  }}),()=>at);
  const batch=await load([]),index=batch.traces!.rt_idx_k;
  assert.equal(batch.traces!.rt_k.httpStatus,429);
  assert.equal(batch.traces!.rt_k.receivedAt,undefined);
  assert.equal(index.requestMs,73);
  assert.equal(index.matched,2);
  assert.equal(index.expired,1);
  assert.equal(index.parsed,1);
  assert.ok(index.absentIndices!.includes('899050.BJ'));
  assert.ok(!index.absentIndices!.includes('000300.SH'));
  failing=true;
  const failed=await load([]);
  assert.match(failed.error!,/请求受限/);
  assert.match(failed.indexError!,/请求超时/);
  assert.doesNotMatch(JSON.stringify(failed),/sensitive/);
});
test('rt_k reports best prices and shares independently of the trade, drops crossed or invalid levels',()=>{
  function read(levels:unknown[]){
    const t=table([[...row,...levels]]);
    t.data!.fields.push('bid_price1','bid_volume1','ask_price1','ask_volume1');
    return parseLive(t,'rt_k',new Set([symbol]),liveSession(store,at),at,20)[0];
  }
  const q=read([11.99,2511,12,2300]);
  assert.equal(q.bid1,11.99);assert.equal(q.bidShares,2511);assert.equal(q.askShares,2300);
  assert.equal(read([12,200,11,200]).ask1,undefined);
  assert.equal(read([0,0,12,900]).ask1,12);
  assert.equal(read([11.99,2.5,12,2300]).bid1,undefined);
});
test('rt_min merges incremental observations by symbol and date without filling holes',async()=>{
  let minute=31;
  const load=minuteLoader(store,()=>({isConfigured:()=>true,callApi:async(api,params)=>{
    assert.equal(api,'rt_min');
    return {table:{code:0,msg:null,data:{fields:['ts_code','time','open','high','low','close','vol','amount'],
      items:[[String(params?.ts_code),day+' 09:'+minute+':00',12,12,12,12,1200,14400]]}},latencyMs:10,byteLength:100,attempts:1};
  }}));
  assert.equal((await load(symbol,'intraday',undefined,clock('09:31:15'))).coveredMinutes,1);
  minute=33;
  const next=await load(symbol,'1',undefined,clock('09:33:15'));
  assert.equal(next.coveredMinutes,2);assert.deepEqual(next.missing,['09:32']);
  assert.equal(next.bars[1].volumeLots,12);
  assert.equal((await load('600519.SH','1',undefined,clock('09:33:15'))).coveredMinutes,1);
});
