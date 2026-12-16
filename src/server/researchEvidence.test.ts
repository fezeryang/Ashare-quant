import test from 'node:test';
import assert from 'node:assert/strict';
import {InvestmentStore} from './storage.ts';
import {attachHoldingsMatch} from './intelligenceService.ts';
import {startResearchRun,resumeResearchRun} from './aiHarnessService.ts';
import {askDeepSeekIntelligenceQa} from './intelligenceQaService.ts';
import {checkDisclosureClaims,readDisclosure,validatedChart} from './researchEvidence.ts';
import {chunkPagesWithProvenance,extractDeterministicIntelligenceEvent} from '../core/intelligence.ts';
import type {ChartInput} from '../domain/types.ts';

const symbol='000001.SZ', announcementId='test-disclosure', portfolioId='p-readonly-main', other='test-B-99281';
const disclosedTime='2024-10-23T16:00:00Z', receivedTime='2024-10-24T01:00:00Z';
const input={symbol,portfolioId,announcementId,skillId:'skill-event-extract' as const};
function setup(t:import('node:test').TestContext){
  const store=new InvestmentStore(':memory:');
  const old=process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY='local-test-only';
  t.after(()=>{store.close();if(old===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=old});
  const meta={announcementId,symbol,secCode:'000001',secName:'测试',title:'关联交易公告',disclosedTime,receivedTime,
    adjunctUrl:'https://static.cninfo.com.cn/test.pdf',source:'CNINFO' as const,origin:'REAL_PUBLIC_PROBE' as const};
  store.saveAnnouncements(symbol,[meta]);
  const chunks=chunkPagesWithProvenance(announcementId,symbol,disclosedTime,['交易上限为 229.44 亿元','定价依据为商业原则，资产总额 132.31 亿元','累计已发生金额为 25.16 万元'].map((text,i)=>
    Array.from({length:[28,30,23][i]},(_,j)=>j===0?text:`测试段落 ${i+1} 第 ${j+1} 段`).join('\n\n')));
  const doc={...meta,sha256:'a'.repeat(64),pageCount:3,chunkCount:81,byteLength:4000,status:'INGESTED' as const,errorMessage:null,ingestedAt:receivedTime};
  store.saveAnnouncementDocument(doc,chunks);
  const event=extractDeterministicIntelligenceEvent({...meta,chunks});
  store.saveIntelligenceEvent(event);
  const citations=chunks.filter(c=>c.paragraphIndex===1).map(c=>({...c,quoteExcerpt:c.text,verified:true}));
  const requests:string[]=[];
  function mock(summary='累计已发生金额为 25.16 万元',cites=citations):typeof fetch {
    return async(_,init)=>{
      requests.push(String(init?.body));
      return Response.json({choices:[{message:{content:JSON.stringify({summary,answerMarkdown:summary,citations:cites,counterThesisPoints:[{claim:'额度并不代表实际使用'}]})}}]});
    };
  }
  store.createPortfolio(other,'测试组合 B','SHADOW_SIM');
  for(const [id,n] of [[portfolioId,100],[other,7300]] as const){
    const entry={portfolioId:id,feeCny:0,taxCny:0,note:'本地备注-79231',tradeDate:'2024-10-21'};
    store.appendLedgerEntry({...entry,symbol:null,quantity:0,priceCny:0,entryType:'DEPOSIT',cashDeltaCny:989876});
    store.appendLedgerEntry({...entry,symbol,quantity:n,priceCny:10,entryType:'BUY',cashDeltaCny:-10*n});
  }
  return {store,chunks,doc,event,citations,requests,mock};
}
test('two local books stay separate in events, persisted runs, QA and public model requests',async t=>{
  const {store,event,requests,mock}=setup(t);
  assert.equal(attachHoldingsMatch([event],store)[0].holdingsMatch,undefined);
  assert.deepEqual(attachHoldingsMatch([event],store,portfolioId)[0].holdingsMatch?.portfolioIds,[portfolioId]);
  assert.equal(attachHoldingsMatch([event],store,portfolioId)[0].holdingsMatch?.totalSharesHeld,100);
  assert.equal(attachHoldingsMatch([event],store,other)[0].holdingsMatch?.totalSharesHeld,7300);
  assert.throws(()=>attachHoldingsMatch([event],store,'unknown'));
  for(const id of [portfolioId,other]){
    const run=await startResearchRun(store,{...input,portfolioId:id},{fetchImpl:mock()});
    assert.equal(run.status,'COMPLETED',run.errorMessage??'');
    assert.equal(run.evidence?.chunks.length,81);
    const qa=await askDeepSeekIntelligenceQa(store,{...input,portfolioId:id,question:'核对定价政策',mode:'QA'},{fetchImpl:mock()});
    assert.equal(qa.disclosure?.pageCount,3);
    assert.doesNotMatch(JSON.stringify(store.getToolAuditLogs(run.runId)),/99281|989876|79231|totalSharesHeld/);
  }
  assert.equal(requests.length,4);
  for(const body of requests){
    assert.doesNotMatch(body,/99281|989876|79231|p-readonly-main|get_portfolio_holdings|holdingsMatch|cashCny|inWatchlist/);
    assert.match(body,/测试段落 3 第 23 段/);
    assert.equal(body.match(/\[chunkId=/g)?.length,81);
  }
  assert.equal(store.listResearchRuns().length,0);
  assert.deepEqual(store.listResearchRuns(20,portfolioId).map(r=>r.portfolioId),[portfolioId]);
  assert.equal(store.clearIntelligenceQaMessages(symbol,other),1);
  assert.equal(store.listIntelligenceQaMessages(symbol,20,portfolioId).length,1);
  await assert.rejects(startResearchRun(store,{...input,focusPrompt:'我持有7300股'},{fetchImpl:mock()}),/移除/);
});
test('partial, changed, future, cross-symbol and oversized evidence fails before inference',async t=>{
  const {store,doc,chunks,mock,requests}=setup(t);
  assert.throws(()=>readDisclosure(store,'600519.SH',announcementId,Date.now()));
  for(const variant of [{...doc,pageCount:4},{...doc,chunkCount:82},{...doc,ingestedAt:'2099-10-10T00:00:00Z'}]){
    store.saveAnnouncementDocument(variant,chunks);
    const r=await startResearchRun(store,input,{fetchImpl:mock()});
    assert.equal(r.status,'FAILED');assert.match(r.errorMessage!,/UNAVAILABLE/);
  }
  store.saveAnnouncementDocument(doc,chunks.map(c=>({...c,text:'测'.repeat(1300)})));
  assert.match((await startResearchRun(store,input,{fetchImpl:mock()})).errorMessage!,/预算/);
  assert.equal(requests.length,0);
});
test('verified first page or even all pages cannot clear a conflicting non-disclosure claim',async t=>{
  const {store,chunks,citations,mock}=setup(t);
  assert.throws(()=>checkDisclosureClaims(chunks,citations.slice(0,1),'内容',true),/逐页/);
  for(const claim of ['公告未披露已发生金额','定价依据未提供','关联方财务数据：UNAVAILABLE']){
    const run=await startResearchRun(store,input,{fetchImpl:mock(claim)});
    assert.equal(run.status,'FAILED');assert.match(run.errorMessage!,/冲突/);assert.equal(run.outputSummary,null);
    await assert.rejects(askDeepSeekIntelligenceQa(store,{...input,question:'核实公告',mode:'QA'},{fetchImpl:mock(claim)}),/冲突/);
  }
});
test('pause, update and resume uses frozen document and chart, excludes late events, rejects chart drift',async t=>{
  const {store,doc,event,chunks,requests,mock}=setup(t);
  store.saveIntelligenceEvent({...event,eventId:'later',availableTime:'2099-01-01T00:00:00Z',summary:'晚到修订'});
  store.saveDailyBars(symbol,'day',['2024-10-21','2024-10-22'].map(date=>({date,adjustment:'NONE',origin:'REAL_AUTHORIZED',source:'Tushare test',close:11,open:10,low:9,high:12,volumeLots:10})));
  const chart:ChartInput={symbol,timeframe:'day',adjustment:'NONE',syncedAt:new Date().toISOString(),bars:store.getDailyBars(symbol,'day','NONE')};
  const r=await startResearchRun(store,{...input,chart,pauseAfterStep:1});
  assert.equal(r.status,'PAUSED',r.errorMessage??'');
  assert.equal(r.evidence?.chart?.bars.length,2);
  chart.bars[0].close=12;
  assert.throws(()=>validatedChart(store,symbol,chart,Date.now()),/不符/);
  store.saveAnnouncementDocument({...doc,sha256:'b'.repeat(64)},chunks.map(c=>({...c,text:'晚到修订'})));
  const resumed=await resumeResearchRun(store,r.runId,'核对公告',{fetchImpl:mock()});
  assert.equal(resumed.status,'COMPLETED',resumed.errorMessage??'');assert.equal(resumed.evidence?.hash,r.evidence?.hash);
  assert.match(requests[0],/累计已发生金额为 25.16 万元/);assert.doesNotMatch(requests[0],/晚到修订/);
  assert.ok(requests[0].includes(r.evidence!.chart!.seriesHash));
  assert.equal(resumed.evidence?.chart?.bars[0].close,11);
});
