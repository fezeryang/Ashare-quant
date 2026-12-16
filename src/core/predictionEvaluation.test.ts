import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateClose, topClass, validWeights, summarize, selectEvaluations, breakdown, type EvaluationRow} from './predictionEvaluation.ts';

test('人工闭区间、AI 价格区间、配对规则和不变价分别计算', () => {
  for (const comparison of ['GE','LE'] as const) {
    assert.equal(evaluateClose({source:'MANUAL', comparison, threshold:1}, 11, 11.11).hit, true);
  }
  assert.equal(evaluateClose({source:'MANUAL', comparison:'LE', threshold:-1.2}, 10, 9.89).hit,false);
  const rule = {source:'AI', range:[10,12], reference:[8,10]} as const;
  const r=evaluateClose({...rule,range:[...rule.range],reference:[...rule.reference]},10,12);
  assert.equal(r.hit, true);
  assert.equal(r.errorPct,10);
  assert.equal(r.referenceErrorPct,30);
  assert.equal(Number(r.unchangedErrorPct!.toFixed(3)),20);
  assert.throws(()=>evaluateClose({source:'AI',range:[10,11],reference:null},NaN,10));
});

test('雷达 ±0.5% 归平，三类均方误差除以三，平票不计方向命中率', () => {
  const check = (end:number) => evaluateClose({source:'RADAR',weights:[0.2,0.7,0.1]},100,end);
  assert.deepEqual([99.49,99.5,100.5,100.51].map(n=>check(n).actualClass),[0,1,1,2]);
  assert.equal(check(100.5).hit,true);
  assert.ok(Math.abs(check(100.5).brier! - 0.14/3)<1e-12);
  assert.equal(check(101).hit,false);
  assert.equal(evaluateClose({source:'RADAR',weights:[0.4,0.2,0.4]},100,120).hit,null);
  assert.equal(topClass([0.5,0.5,0]),null);
  for(const weights of [[0,0,0],[1,-1,1],[0.5,0.5],[1,NaN,0]]) assert.equal(validWeights(weights),false);
});

test('上海发布日期过滤不会提高重发版本权重，分母排除未到期、待评价、缺价和异常', () => {
  const row={source:'AI',symbol:'600001.SH',model:'M',version:'v1',primary:true,n:5,leadHours:88,
    published:'2026-12-15T16:01:00Z',repeat:null} as EvaluationRow;
  const rows=['HIT','MISS','PENDING','READY','MISSING','INVALID'].map(status=>({...row,status} as EvaluationRow));
  rows.push({...row,status:'HIT',repeat:'原版',version:'v2'}, {...row,status:'HIT',primary:false,n:1});
  const filter={source:'AI' as const,symbol:'',model:'',n:0,from:'2026-12-16',to:'2026-12-16'};
  const first=selectEvaluations(rows,filter), summary=summarize(first,'AI');
  assert.equal(summary.accuracy,0.5);
  assert.equal(summary.scored,2);
  assert.equal(summary.repeats,1);
  assert.equal(summary.unique,6);
  assert.equal(summarize(selectEvaluations(rows,{...filter,model:'M · v2'}),'AI').accuracy,null);
  assert.equal(selectEvaluations(rows,{...filter,n:1}).length,1);
  assert.equal(selectEvaluations(rows,{...filter,to:'2026-12-15'}).length,0);
  assert.equal(breakdown(first,'MONTH')[0].scored,2);
  assert.equal(summarize(rows,'RADAR').accuracy,null);
});
