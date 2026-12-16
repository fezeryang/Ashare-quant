import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTushareDailyAndAdj, TushareProxyClient } from '../core/tushareClient.ts';
import { syncKlineBars,syncTerminalBundle } from './marketService.ts';
import { InvestmentStore } from './storage.ts';
import { SharedTushareBudget } from './tushareBudget.ts';

import {aggregateHistory,closingQuote} from './relayHistory.ts';
import {validatedBars} from './marketDataQuality.ts';

test('relay history rejects malformed and future records and uses the last actual session for each weekly bar',()=>{
  const rows=[['20240104',10,11,12,9,30],['20240105',11,12,13,10,70.05],['20240108',11,10,12,9,80],
    ['20240109',10,11,12,9,null],['20240110',10,11,9,9,60],['20990102',10,11,12,9,30]];
  const bars=validatedBars(parseTushareDailyAndAdj({code:0,msg:null,data:{
    fields:['trade_date','open','close','high','low','vol'],items:rows}},null,'NONE'));
  assert.deepEqual(bars.map(b=>b.date),['2024-01-04','2024-01-05','2024-01-08']);
  const weeks=aggregateHistory(bars,'week');
  assert.equal(weeks.length,2);
  assert.deepEqual(weeks[0],{...bars[0],date:'2024-01-05',close:12,high:13,volumeLots:100.05,source:bars[0].source+' · 日线聚合周线'});
  assert.equal(aggregateHistory(bars,'month').length,1);
});

test('no token never triggers a public quote request, and old provider bars are excluded',async()=>{
  const db=new InvestmentStore(':memory:',true);
  const original=globalThis.fetch, token=process.env.TUSHARE_TOKEN;
  delete process.env.TUSHARE_TOKEN;
  let calls=0;
  globalThis.fetch=async()=>{calls++;throw Error('unexpected request')};
  try {
    db.saveDailyBars('600519.SH','day',[{date:'2024-01-02',open:9,close:10,low:9,high:11,volumeLots:12,source:'腾讯行情',origin:'REAL_PUBLIC_PROBE',adjustment:'NONE'}]);
    assert.deepEqual(db.getDailyBars('600519.SH','day','NONE'),[]);
    assert.deepEqual(await syncKlineBars(db,'600519.SH','day','NONE',480),[]);
    assert.equal(calls,0);
  } finally {
    if(token!==undefined)process.env.TUSHARE_TOKEN=token;
    globalThis.fetch=original;db.close();
  }
});

test('no current-day close before Shanghai 15:00 and amount in thousands becomes yuan',()=>{
  const table={code:0,msg:null,data:{fields:['ts_code','trade_date','open','close','high','low','vol','amount','pre_close','pct_chg'],items:[['000001.SZ','20240103',10,11,12,9,13.24,14.7,10,10]]}};
  assert.equal(closingQuote(table,'000001.SZ','',0,new Date('2024-01-03T06:59Z')),null);
  assert.equal(closingQuote(table,'000001.SZ','',0,new Date('2024-01-03T07:01Z'))?.turnoverCny,14700);
});

test('partial adjustment factors cannot silently mix unadjusted and QFQ history', () => {
  const daily = { code: 0, msg: null, data: {
    fields: ['trade_date', 'open', 'high', 'low', 'close', 'vol'],
    items: [['20240102', 20, 21, 18, 19, 75], ['20240103', 10, 11, 9, 10, 500]],
  }};
  const adj = { code: 0, msg: null, data: { fields: ['trade_date', 'adj_factor'], items: [['20240103', 2]] } };
  assert.deepEqual(parseTushareDailyAndAdj(daily, adj, 'QFQ'), []);
  assert.equal(parseTushareDailyAndAdj(daily, null, 'NONE').length, 2);
});

test('permanent HTTP and API failures stop immediately and never expose credentials', async () => {
  for (const status of [401, 200]) {
    const client = new TushareProxyClient({
      token: 'test-only-token',
      fetchImpl: async () => Response.json({ code: 40101, msg: 'invalid test-only-token' }, { status }),
      sleepFn: async () => {},
    });
    await assert.rejects(() => client.callApi('daily'), err => !String(err).includes('test-only-token'));
    assert.equal(client.getTelemetry().totalRequests, 1);
    assert.equal(client.getTelemetry().totalRetries, 0);
    assert.ok(!client.getTelemetry().lastError?.includes('test-only-token'));
  }
});

test('one SQLite rolling budget counts every attempt, including retries and external writers', async () => {
  const budget = new SharedTushareBudget(':memory:', 2);
  try {
    assert.equal(budget.reserve(1000), 0);
    assert.equal(budget.reserve(2000), 0);
    assert.equal(budget.reserve(3000), 58000);
    assert.equal(budget.reserve(61000), 0);
    assert.equal(budget.reserve(61001), 999);
  } finally {
    budget.close();
  }
});

test('terminal trace reports failed feeds separately from cached basic metrics when unauthorized',async t=>{
  const db=new InvestmentStore(':memory:',true);
  const token=process.env.TUSHARE_TOKEN;
  delete process.env.TUSHARE_TOKEN;
  const symbol='000001.SZ';
  const steps:import('../domain/types.ts').TerminalStep[]=[];
  t.mock.method(globalThis,'fetch',async()=>{throw Error('offline')});
  try {
    db.saveDailyBasic({symbol,tradeDate:'2024-01-04',close:12,peTtm:8,pb:null,psTtm:null,turnoverRatePct:null,
      volumeRatio:null,totalMvCny:null,circMvCny:null,dvTtmPct:null,source:'Tushare daily_basic',origin:'REAL_AUTHORIZED'});
    const result=await syncTerminalBundle(db,symbol,'day','QFQ',120,step=>steps.push(step));
    assert.equal(steps.length,8);
    assert.deepEqual(steps.slice(4),result.trace);
    assert.ok(steps.slice(0,4).every(s=>s.state==='running'));
    assert.equal(result.dailyBasic?.origin,'DELAYED');
    assert.deepEqual(result.bars,[]);assert.equal(result.snapshot,null);
    assert.deepEqual(Object.fromEntries(result.trace!.map(s=>[s.id,s.state])),{quote:'failed',bars:'failed',news:'failed',basic:'cached'});
  }finally{if(token!==undefined)process.env.TUSHARE_TOKEN=token;db.close()}
});
