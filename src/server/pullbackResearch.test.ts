import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyPullbacks,pullbackIssue,runPullbacks,registerPullbacks} from './pullbackResearch.ts';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import express from 'express';
import type {InvestmentStore} from './storage.ts';
import type {MarketSectorStructureSnapshot} from '../domain/types.ts';
import {auditPullback} from '../core/pullbackResearch.ts';
const pairs=[{symbol:'000001.SZ',price:'R1',sector:'S1',company:['F1']},
  {symbol:'600000.SH',price:'R2',sector:'S2',company:[]}];
const sources=['R1','S1','F1','R2','S2','E5'].map(id=>({id,source:'test',label:id,details:'test'}));
const raw={market:'根据测试用的组合比较量价冲突及行业广度，不能推断主观意图。',review:'复核价格和日期，财报缺失不做判断。',
  stocks:pairs.map(p=>({symbol:p.symbol,state:'证据不足',reason:'测试用量价、行业、广度和公司资料的交叉检验说明。'.repeat(3),
    counter:'行业延续性弱',confirm:'成交量和广度需同步变化',invalidate:'低点持续下移',gap:'缺少盘口记录',
    refs:[p.price,p.sector,...p.company]}))};
test('pullback checks separate evidence conflicts from conditional future claims',()=>{
  const note={...raw.stocks[0],state:'放量下跌延续',confirm:'放量收复且净流出收窄'};
  const days=[{vol:100},{vol:74}];
  assert.match(auditPullback(note,0.61,days)[0].detail,/0.61.*0.74.*均不支持/);
  assert.deepEqual(auditPullback({...note,state:'缩量回撤'},0.61,days),[]);
  assert.deepEqual(auditPullback({...note,state:'事件冲击下跌',counter:'主动净额负值收窄'},null,[]).map(i=>i.label),
    ['资金变化待核','事件归因待核']);
});
test('pullback review requires complete symbol coverage and retains real source IDs',()=>{
  const result=verifyPullbacks(raw,pairs,sources);
  assert.deepEqual(result.stocks.map(x=>x.symbol),pairs.map(p=>p.symbol));
  assert.throws(()=>verifyPullbacks({...raw,stocks:[raw.stocks[1]]},pairs,sources));
  assert.throws(()=>verifyPullbacks({...raw,stocks:[raw.stocks[0],raw.stocks[0]]},pairs,sources));
  assert.throws(()=>verifyPullbacks(raw,pairs,sources.slice(1)));
});
test('pullback verdict rejects unsupported claims, cross-stock references, missing company evidence and thin reasoning',()=>{
  const withFirst=(change:object)=>verifyPullbacks({...raw,stocks:[{...raw.stocks[0],...change},raw.stocks[1]]},pairs,sources);
  for(const refs of [['R1','S1'],['R1','S2','F1'],['R1','S1','F1','R2'],['R1','S1','F1','E33']])assert.throws(()=>withFirst({refs}));
  for(const change of [{gap:''},{confirm:''},{reason:'已修复'},{counter:'建议买入'},{invalidate:'无'}])assert.throws(()=>withFirst(change));
  assert.equal(withFirst({refs:['R1','F1','S1','E5']}).stocks[0].refs.at(-1),'E5');
  assert.match(withFirst({gap:'主动卖出明细尚不可用'}).stocks[0].gap,/尚不可用/);
  assert.match(withFirst({gap:'无法区分主动卖出与被动成交'}).stocks[0].gap,/未展示/);
  assert.throws(()=>withFirst({gap:'建议买入'}));
  assert.throws(()=>withFirst({reason:'量价指标需要核对。'.repeat(6)+'现在买入'}));
});
test('private provider details stay out of error text and report stage survives',()=>{
  assert.match(pullbackIssue(Object.assign(Error('private'),{statusCode:402}),'复核'),/复核 · DeepSeek 可用额度不足/);
  assert.doesNotMatch(pullbackIssue(Error('private'),'初研'),/private/);
});
test('review can resume one frozen draft and only publish verified results',async t=>{
  const db=new DatabaseSync(':memory:');
  const store={} as InvestmentStore;
  registerPullbacks(express(),store,db);
  const inputAt=new Date().toISOString(),snapshotId='unit';
  const meta={snapshotId,tradeDate:'2026-12-15',inputAt,sources};
  const hash=createHash('sha256').update(JSON.stringify({...meta,pairs})).digest('hex');
  const pending={hash,draft:raw,packet:{...meta,paths:[],pairs},tokens:7};
  db.prepare('INSERT INTO pullback_pending VALUES(?,?,?)').run(snapshotId,inputAt,JSON.stringify(pending));
  const previous=process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY='unit-only-no-network';
  t.after(()=>{db.close();if(previous===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=previous});
  let valid=false;
  const request=t.mock.method(globalThis,'fetch',async (_url:unknown,options?:RequestInit)=>{
    const req=JSON.parse(String(options?.body));
    assert.equal(req.model,'deepseek-v4-pro');
    assert.equal(req.reasoning_effort,'high');
    assert.equal(req.messages.length,3);
    return Response.json({model:req.model,choices:[{message:{content:JSON.stringify(valid?raw:{stocks:[]})}}],usage:{total_tokens:31}});
  });
  const run=()=>runPullbacks(store,db,{snapshotId} as MarketSectorStructureSnapshot,()=>{});
  await assert.rejects(run(),/逐股覆盖/);
  assert.equal(db.prepare('SELECT * FROM pullback_reports').all().length,0);
  valid=true;
  const result=await run();
  assert.equal(result.tokens,38);
  assert.equal(request.mock.callCount(),2);
  assert.equal(db.prepare('SELECT * FROM pullback_pending').all().length,0);
  assert.equal(db.prepare('SELECT * FROM pullback_reports').all().length,1);
});
