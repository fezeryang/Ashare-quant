import assert from 'node:assert/strict';
import test from 'node:test';
import {minuteSession,buildMinuteSeries} from './minuteMarket.ts';
import {checkTradingDates} from './marketService.ts';
import {InvestmentStore} from './storage.ts';
import {parseTushareTradeCal} from '../core/tushareClient.ts';
import {parseWorkspace,workspaceURL,updateWorkspace} from '../core/workspace.ts';
import type {DailyBar} from '../domain/types.ts';

const day='2026-03-04',prev='2026-03-03',symbol='000001.SZ';
const calendar={getTradingCalendarDay:(date:string)=>({isOpen:date===day || date===prev,pretradeDate:prev})};
const at=(time:string)=>new Date(day+'T'+time+':00+08:00');

test('minute date persists across minute modes, clears on day charts and rejects non-session or future dates',()=>{
  const w=parseWorkspace('?space=terminal&view=m-5&date='+prev);
  assert.equal(parseWorkspace(workspaceURL(updateWorkspace(w,{view:'m-15'}))).minuteDate,prev);
  assert.equal(updateWorkspace(w,{view:''}).minuteDate,undefined);
  assert.equal(updateWorkspace(w,{space:'market'}).minuteDate,undefined);
  assert.equal(minuteSession(calendar,undefined,at('09:30')).tradeDate,prev);
  assert.equal(minuteSession(calendar,prev,at('10:00')).expectedMinutes,240);
  assert.equal(minuteSession(calendar,undefined,at('12:59')).expectedMinutes,120);
  assert.equal(minuteSession(calendar,undefined,at('13:01')).expectedMinutes,121);
  assert.throws(()=>minuteSession(calendar,'2026-03-05',at('10:00')),/未来/);
  assert.throws(()=>minuteSession(calendar,'2026-03-01',at('10:00')),/休市/);
});

test('incomplete morning bar never borrows afternoon minutes, conflicting ticks are refused',()=>{
  const fields=['ts_code','trade_time','open','high','low','close','vol','amount'];
  const items=['11:26','11:27','11:29','11:30','12:00','13:01','13:02','13:03','13:04','13:05'].map(t=>[symbol,day+' '+t+':00',1,1,1,1,100,100]);
  const run=()=>buildMinuteSeries(symbol,'5',minuteSession(calendar,day,at('13:05')),{code:0,msg:null,data:{fields,items}},at('13:05').toISOString());
  const result=run();
  assert.equal(result.excluded,1);
  assert.deepEqual(result.bars.map(r=>[r.date,r.volumeLots]),[[day+' 13:05',5]]);
  assert.ok(result.missing.includes('11:28'));
  items.push([...items[0].slice(0,6),200,200]);
  assert.throws(run,/冲突/);
});

test('calendar repair rechecks SQLite after the request and never assumes a missing day was closed',async()=>{
  const db=new InvestmentStore(':memory:',true);
  const bars=[{date:'2026-03-02'},{date:day}] as DailyBar[];
  try {
    const failed=await checkTradingDates(db,bars,async()=>{throw Error('offline')});
    assert.equal(failed.unknown.length,3);
    const repaired=await checkTradingDates(db,bars,async store=>{
      store.saveTradingCalendar(['2026-03-02',prev,day].map(calDate=>({exchange:'SSE',calDate,isOpen:true,pretradeDate:null})));
      return {savedCount:3,attempts:1,latencyMs:1};
    });
    assert.deepEqual(repaired.missing,[prev]);assert.equal(repaired.unknown.length,0);
    assert.equal(parseTushareTradeCal({code:0,msg:null,data:{fields:['cal_date','is_open'],items:[['20260304',null],['20260231',1]]}}).length,0);
  }finally{db.close()}
});
