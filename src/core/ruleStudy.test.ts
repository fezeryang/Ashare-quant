import assert from 'node:assert/strict';
import test from 'node:test';
import {studyRules,studyOutcomes,summarizeRules} from './ruleStudy.ts';
import type {DailyBar} from '../domain/types.ts';

const bars:DailyBar[]=Array.from({length:65},(_,i)=>({date:new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),
  close:10,open:10,low:9,high:11,volumeLots:100,source:'Tushare fixture',origin:'REAL_AUTHORIZED',adjustment:'QFQ'}));

test('scanner and rule evidence compare unrounded values, including decimal noise at equality',()=>{
  const tag=(close:number,volumeLots:number)=>studyRules([...bars.slice(0,20),{...bars[20],close,volumeLots}])!.current.signalTag;
  assert.equal(tag(10.3499,179.99),'NORMAL');
  assert.equal(tag(10.35,179.99),'PRICE_JUMP');
  assert.equal(tag(9.65,179.99),'PRICE_JUMP');
  assert.equal(tag(10.35,180),'VOLUME_SURGE');
});

test('rolling scan uses only preceding bars, includes the last completed outcome once and separates outstanding dates',()=>{
  const data=bars.slice(0,36);
  const study=studyRules(data)!;
  const result=studyOutcomes(study,data,'NORMAL');
  assert.deepEqual([result.matches,result.pending,result.overlap,result.done.length,result.up,result.median],[16,5,8,3,0,0]);
  assert.deepEqual(result.done.map(r=>r.index),[20,25,30]);
  const changed=data.map((r,i)=>i>20?{...r,close:10.5}:r);
  const fresh=studyRules(changed)!;
  assert.deepEqual(fresh.samples[0],study.samples[0]);
  assert.ok(Math.abs(studyOutcomes(fresh,changed,'NORMAL').done[0].result-5)<1e-9);
  assert.equal(studyOutcomes(study,data,'HIGH_VOL').median,null);
});

test('divergent horizons change the research follow-up and invalid observations stop the study',()=>{
  const data=bars.map((b,i)=>({...b,close:i===59?10.8:i===64?10.3:10}));
  assert.match(summarizeRules(data),/优先核对短期反向/);
  assert.equal(studyRules(data.slice(-60))!.trends[2].change,null);
  assert.ok(studyRules(data)!.trends[2].change!>0);
  assert.equal(studyRules(data.slice(-20)),null);
  for(const patch of [{volumeLots:0},{origin:'DELAYED' as const},{adjustment:'NONE' as const},{source:'Tushare other'}])
    assert.equal(studyRules([{...data[0],...patch},...data.slice(1)]),null);
});
