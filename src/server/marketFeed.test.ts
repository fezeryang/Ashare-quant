import test from 'node:test';
import assert from 'node:assert/strict';
import {MarketFeed} from './marketFeed.ts';
import {liveSession,type Batch,type Quote} from './liveMarket.ts';
import {InvestmentStore} from './storage.ts';
import {SharedTushareBudget} from './tushareBudget.ts';
import {fetchMarketPanorama} from './marketService.ts';
import {BROAD_INDEX_CATALOG} from '../core/marketSectorEngine.ts';
import {getRiskQuote} from './executionM5Service.ts';

const day='2026-12-15',symbol='000001.SZ';
const at=(time:string)=>new Date(day+'T'+time+'+08:00');
const directory=[symbol,'000002.SZ','000003.SZ'].map(symbol=>({symbol,name:symbol,code:symbol.slice(0,6),
  exchange:'SZ',board:'SZ_MAIN',industry:'测试',listDate:'2020-01-01'}));
function setup(){
  const store=new InvestmentStore(':memory:',true);
  store.saveTradingCalendar([{exchange:'SSE',calDate:day,isOpen:true,pretradeDate:'2026-12-14'}]);
  store.bulkUpsertInstruments(directory,true);
  const clock={time:at('14:00:20'),calls:0,fail:false,sample:'14:00:00',size:3};
  const quotes=():Batch=>{
    const session=liveSession(store,clock.time);
    const tick=(symbol:string,source:string):Quote=>({symbol,name:symbol,source,origin:'REAL_AUTHORIZED',
      lastPrice:12,prevClose:10,changePct:20,openPrice:10,lowPrice:10,highPrice:12,
      volumeLots:100,turnoverCny:110000,eventTime:day+'T'+clock.sample+'+08:00',
      receivedTime:clock.time.toISOString(),latencyMs:20});
    return {session,industries:new Map(directory.map(d=>[d.symbol,d.industry])),
      stocks:directory.slice(0,clock.size).map(d=>tick(d.symbol,'Tushare rt_k')),
      quotes:BROAD_INDEX_CATALOG.map(d=>tick(d.symbol,'Tushare rt_idx_k'))};
  };
  const feed=new MarketFeed(store,':memory:',()=>clock.time,async()=>{
    clock.calls++;
    if(clock.fail)throw Error('sensitive detail');
    return quotes();
  });
  store.attachMarketFeed(()=>feed.current(),()=>feed.read([]));
  return {store,clock,feed};
}
test('one collected batch serves terminal, directory, panorama, holdings and risk without any reader hitting the provider',async t=>{
  t.mock.timers.enable({apis:['Date'],now:+at('14:00:20')});
  const {store,clock,feed}=setup();
  try{
    await Promise.all([feed.collect(),feed.collect()]);
    assert.equal(feed.status().state,'LIVE');
    assert.equal(feed.status().lagSeconds,20);
    assert.equal(feed.status().p95Lag,20);
    assert.equal(feed.status().sources?.rt_k.medianLag,20);
    assert.equal(feed.status().sources?.rt_idx_k.p95Lag,20);
    assert.equal(feed.status().seq,1);
    const eventTime=feed.read([symbol]).quotes[0].eventTime;
    assert.equal(feed.read([]).board?.marketBreadth.universeCount,3);
    assert.equal((await fetchMarketPanorama(store)).breadth.advancingCount,3);
    assert.equal(store.listInstruments(symbol)[0].latestUpdatedAt,eventTime);
    assert.equal(store.getPriceMarksAt(day)[symbol].eventTime,eventTime);
    assert.equal(store.getLatestPricesMap()[symbol].price,12);
    assert.equal(getRiskQuote(store,symbol)?.eventTime,eventTime);
    assert.equal(store.getReplayTicks(symbol).length,0);
    assert.equal(clock.calls,1);
    clock.time=at('14:01:31');
    assert.equal(feed.status().state,'STALE');
    assert.equal(feed.status().sources?.rt_k.lagSeconds,null);
    assert.equal(feed.status().sources?.rt_idx_k.latest,null);
    assert.equal(feed.read([symbol]).quotes.length,0);
    assert.equal(store.getLatestPricesMap()[symbol],undefined);
    assert.equal(getRiskQuote(store,symbol),null);
  }finally{store.close()}
});
test('a failed cycle, late packets and a partial universe cannot silently pass as live market breadth',async()=>{
  const {feed,store,clock}=setup();
  try{
    await feed.collect();clock.fail=true;await feed.collect();
    assert.equal(feed.status().state,'STALE');
    assert.equal(feed.status().sources?.rt_k.latest,null);
    assert.equal(feed.status().sources?.rt_k.receivedAt,undefined);
    assert.match(feed.read([]).indexError!,/暂无有效指数/);
    assert.doesNotMatch(JSON.stringify(feed.status()),/sensitive/);
    assert.equal(feed.current()?.size,0);
    clock.fail=false;clock.sample='13:59:55';await feed.collect();
    assert.equal(feed.current()?.size,0);
    clock.sample='14:00:15';clock.size=1;await feed.collect();
    assert.equal(feed.read([symbol]).quotes.length,1);
    assert.equal(feed.status().state,'PARTIAL');
    assert.match(feed.status().sources?.rt_k.error!,/九成/);
    assert.equal(feed.status().sources?.rt_idx_k.valid,BROAD_INDEX_CATALOG.length);
    assert.equal(feed.read([]).board,undefined);
    clock.size=3;await feed.collect();
    assert.equal(feed.status().state,'LIVE');
    clock.time=at('15:05:00');await feed.collect();
    assert.equal(clock.calls,5);assert.equal(feed.status().state,'CLOSED');
    assert.equal(feed.current(),undefined);
  }finally{store.close()}
});
test('lunch pins the last observation to the morning session and expires on reopening',async()=>{
  const {feed,store,clock}=setup();
  try{
    clock.time=at('11:30:15');clock.sample='11:29:56';await feed.collect();
    clock.time=at('12:40:00');assert.equal(feed.status().state,'BREAK');
    assert.equal(feed.current()?.size,3);
    clock.time=at('13:00:00');assert.equal(feed.current()?.size,0);
  }finally{store.close()}
});
test('validated catalog replacement excludes old listings without deleting their observation history',()=>{
  const {store}=setup();
  try{
    const before=store.getInstrument(symbol)?.name;
    assert.ok(before);
    store.bulkUpsertInstruments(directory.slice(1),true);
    assert.equal(store.listInstruments(symbol).length,0);
    assert.equal(store.radarDirectory().length,2);
    assert.equal(store.marketBreadthRows().length,2);
    assert.equal(store.listAllInstrumentShortTermMeta().length,2);
    assert.equal(store.getForecastConnection().prepare('SELECT name FROM instruments WHERE symbol=?').get(symbol)?.name,before);
    assert.throws(()=>store.bulkUpsertInstruments([directory[0],directory[0]],true));
    assert.equal(store.radarDirectory().length,2);
  }finally{store.close()}
});
test('service timer runs without a browser, shares one loop, and stops without extra reads',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:+at('14:00:20')});
  const old=process.env.TUSHARE_TOKEN;
  delete process.env.TUSHARE_TOKEN;
  const {feed,store,clock}=setup();
  const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
  try{
    feed.start();feed.start();await flush();
    assert.equal(clock.calls,1);
    clock.time=at('14:00:30');clock.sample='14:00:25';
    t.mock.timers.tick(10000);await flush();
    assert.equal(clock.calls,2);
    assert.equal(feed.status().lagSeconds,5);
    feed.stop();t.mock.timers.tick(30000);await flush();
    assert.equal(clock.calls,2);
  }finally{feed.stop();store.close();if(old!==undefined)process.env.TUSHARE_TOKEN=old}
});
test('pending adjusted research series match current listings, preserve unadjusted history and expire after refresh',()=>{
  const {store}=setup();
  try{
    const close=store.getForecastConnection().prepare('INSERT INTO board_closes VALUES(?,?,?,?,?)');
    close.run(symbol,day,12,10,at('17:00:00').toISOString());
    assert.equal(store.closingHeader(symbol,at('14:50:00')),undefined);
    assert.equal(store.closingHeader(symbol,at('16:00:00')),undefined);
    assert.equal(store.closingHeader(symbol,at('18:00:00'))?.lastPrice,12);
    const bar={date:'2026-12-14',open:10,close:10,high:10,low:10,volumeLots:200,
      source:'Tushare daily',origin:'REAL_AUTHORIZED' as const,adjustment:'QFQ' as const};
    store.saveDailyBars(symbol,'day',[bar,{...bar,date:day,adjustment:'NONE',close:12,high:12}]);
    assert.equal(store.pendingAdjusted(day)[0]?.symbol,symbol);
    store.saveDailyBars(symbol,'day',[{...bar,date:day,close:12,high:12}]);
    assert.deepEqual(store.pendingAdjusted(day),[]);
    assert.equal(store.getDailyBars(symbol,'day','NONE').length,1);
  }finally{store.close()}
});
test('priority slots are inside the existing per-minute quota',()=>{
  const b=new SharedTushareBudget(':memory:',80),now=+at('10:10:10');
  try{
    for(let i=0;i<68;i++)assert.equal(b.reserve(now),0);
    assert.ok(b.reserve(now)>0);
    for(let i=0;i<12;i++)assert.equal(b.reserve(now,true),0);
    assert.ok(b.reserve(now,true)>0);
    assert.equal(b.reserve(now+60000),0);
  }finally{b.close()}
});
