import assert from 'node:assert/strict';
import test from 'node:test';
import type {MarketSnapshot} from '../domain/types.ts';
import {researchIntraday,researchValuation,resumeResearchRun,startResearchRun} from './aiHarnessService.ts';
import {getMidShortFactorAnalysis} from './intelligenceQaService.ts';
import {getStockFullDiagnosis,runDeepSeekStockForecast} from './stockPredictiveService.ts';
import {InvestmentStore} from './storage.ts';

const symbol='600519.SH';
const cutoff=Date.parse('2026-12-15T10:15:30+08:00');
const q:MarketSnapshot={symbol,name:'test',source:'Tushare rt_k',origin:'REAL_AUTHORIZED',lastPrice:13,
  prevClose:12,openPrice:12,lowPrice:12,highPrice:13,changePct:8.3333,turnoverCny:125000,volumeLots:100,
  eventTime:'2026-12-15T10:15:02+08:00',receivedTime:'2026-12-15T10:15:27+08:00',latencyMs:700,
  notes:'internal note'};

function fixture(){
  const store=new InvestmentStore(':memory:',true);
  store.saveTradingCalendar([{exchange:'SSE',calDate:'2026-12-15',isOpen:true,pretradeDate:'2026-12-14'}]);
  store.upsertInstrument(symbol);
  store.saveDailyBars(symbol,'day',['07','08','09','10','11','14'].map(d=>({
    date:'2026-12-'+d,close:12,high:12,low:11,open:11,volumeLots:1000,source:'Tushare daily',origin:'REAL_AUTHORIZED',adjustment:'QFQ',
  })));
  const market=new Map([[symbol,{...q}]]);
  store.attachMarketFeed(()=>market,()=>{throw Error('unexpected board request')});
  return {store,market};
}

test('research freezes the public quote separately from completed factor and forecast anchors',async t=>{
  t.mock.timers.enable({apis:['Date'],now:cutoff});
  const {store,market}=fixture();
  t.after(()=>store.close());
  const analysis=getMidShortFactorAnalysis(store,symbol);
  assert.equal(analysis.intraday?.lastPrice,13);
  assert.equal(analysis.currentPriceCny,12);
  const diagnosis=await getStockFullDiagnosis(store,symbol);
  assert.equal(diagnosis.currentPrice,12);
  assert.equal(diagnosis.asOfDate,'2026-12-14');
  assert.equal(diagnosis.intraday?.eventTime,q.eventTime);
  assert.equal(diagnosis.intraday?.receivedAt,q.receivedTime);
  assert.equal('notes' in diagnosis.intraday!,false);
  const run=await startResearchRun(store,{skillId:'skill-data-quality',symbol,pauseAfterStep:0});
  assert.equal(run.status,'PAUSED');
  assert.deepEqual(run.evidence?.context.quote,analysis.intraday);
  market.get(symbol)!.lastPrice=14;
  const resumed=await resumeResearchRun(store,run.runId);
  assert.equal(resumed.status,'COMPLETED');
  assert.deepEqual(resumed.evidence?.context.quote,analysis.intraday);
  assert.match(resumed.outputSummary!,/10:15:02.*13/);
  market.clear();
  const missing=await startResearchRun(store,{skillId:'skill-data-quality',symbol});
  assert.equal(missing.evidence?.context.quote,null);
  assert.equal((missing.evidence?.context.risk as {status:string}).status,'UNAVAILABLE');
});

test('future receipts, snapshots for a different symbol and late historical revisions are excluded',t=>{
  t.mock.timers.enable({apis:['Date'],now:cutoff});
  const {store,market}=fixture();
  t.after(()=>store.close());
  assert.equal(researchIntraday(store,symbol,cutoff-5000),null);
  for(const patch of [{symbol:'000001.SZ'},{origin:'SIMULATED' as const},{source:'Tushare daily'},
    {eventTime:'2026-12-14T15:00:00+08:00'},{eventTime:'2026-12-15T10:15:31+08:00'}]){
    market.set(symbol,{...q,...patch});
    assert.equal(researchIntraday(store,symbol,cutoff),null);
  }
  store.saveDailyBasic({symbol,tradeDate:'2026-12-14',close:12,turnoverRatePct:1,volumeRatio:null,
    peTtm:15,pb:null,psTtm:null,dvTtmPct:null,totalMvCny:null,circMvCny:null,origin:'REAL_AUTHORIZED',source:'Tushare daily_basic'});
  assert.equal(researchValuation(store,symbol,cutoff)?.peTtm,15);
  assert.equal(researchValuation(store,symbol,cutoff-1),null);
  assert.equal(getMidShortFactorAnalysis(store,symbol,null,cutoff-1).currentPriceCny,null);
});

test('stale baselines cannot trigger a paid forecast even with a fresh intraday price',async t=>{
  t.mock.timers.enable({apis:['Date'],now:cutoff});
  const {store}=fixture();
  t.after(()=>store.close());
  store.getForecastConnection().prepare('DELETE FROM daily_bars WHERE trade_date=?').run('2026-12-14');
  const previous=process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY='unit-test-key';
  t.after(()=>{if(previous===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=previous});
  await assert.rejects(runDeepSeekStockForecast(store,{symbol,question:'请复核技术形态',horizon:'SHORT_1_5D'},
    {fetchImpl:async()=>{throw Error('unexpected network call')}}),/STALE.*2026-12-14.*2026-12-11/);
});
