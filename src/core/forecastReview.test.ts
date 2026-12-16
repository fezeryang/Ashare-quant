import test from 'node:test';
import assert from 'node:assert/strict';
import {forecastAudit,forecastStats,type ReviewInput} from './forecastReview.ts';

const record={
  forecastId:'a',symbol:'600001.SH',secName:'测试标的',createdAt:'2026-12-15T13:31:00+08:00',
  tradeDate:'2026-12-14',horizon:'SHORT_1_5D',basePrice:10,modelUsed:'test',predictionBias:'震荡分化',
  promptVersion:'v1',requestHash:'1'.repeat(64),overallVerdict:'',
  scenarioMatrix:[{scenarioType:'BASE',targetPriceRange:'10–12 元',title:'测试',probabilityPct:50,triggerCondition:'',invalidationCondition:'',tacticalPlan:''}],
  ruleRanges:[{id:'BASE_CONSOLIDATION',targetPriceLow:9,targetPriceHigh:11}],
  observations:[{n:1,date:'2026-12-16',status:'已收盘',close:12}]
} satisfies ReviewInput;
const cutoff=Date.parse('2026-12-16T15:30:00+08:00');
test('情景复核按首版计数，后发版本不能替换错误或缺失项',()=>{
  const all=forecastAudit([{...record,forecastId:'b',createdAt:'2026-12-15T13:32:00+08:00'},record],'BASE',cutoff);
  const scored=all.filter(r=>r.n===1);
  assert.equal(all.length,6);
  assert.equal(scored.find(x=>x.duplicate)?.forecastId,'b');
  assert.deepEqual(forecastStats(scored),{total:2,unique:1,scored:1,pending:0,hit:1,error:10,naive:20,paired:1,pairedModel:10,rule:20});
  assert.equal(all.filter(x=>x.status==='日历缺失').length,4);
  const first=forecastAudit([{...record,basePrice:null},{...record,forecastId:'b',createdAt:'2026-12-15T13:32:00+08:00'}],'BASE',cutoff);
  assert.equal(forecastStats(first).scored,0);
  assert.equal(forecastStats(first).naive,null);
});
test('时点异常、结算前和无可比区间均不得评分',()=>{
  const check=(changes:Partial<ReviewInput>,now=cutoff)=>forecastAudit([{...record,...changes}],'BASE',now).find(x=>x.n===1)!;
  assert.equal(check({},cutoff-3600000).status,'待观察');
  assert.equal(check({},cutoff-3600000).close,null);
  assert.equal(check({tradeDate:'2026-12-15'}).status,'时点异常');
  assert.equal(check({createdAt:'2026-12-16T09:20:00+08:00'}).status,'时点异常');
  assert.equal(check({requestHash:undefined}).status,'缺少版本');
  assert.equal(check({scenarioMatrix:[]}).error,null);
  assert.equal(forecastStats([check({ruleRanges:undefined})]).pairedModel,null);
  assert.equal(forecastStats([check({ruleRanges:undefined})]).error,10);
});
