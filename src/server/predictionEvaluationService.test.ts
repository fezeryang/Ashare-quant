import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {evaluationFixture,iso,owner} from '../../docs/quality/evaluationFixture.ts';
import {InvestmentStore} from './storage.ts';
import {predictionHistory} from './predictionEvaluationService.ts';
import {readRadarScores} from './radarReplay.ts';
import {summarize,sources} from '../core/predictionEvaluation.ts';

function fixture(t:TestContext) {
  const store=new InvestmentStore(':memory:');
  const radar=new DatabaseSync(':memory:');
  t.after(()=>{store.close();radar.close()});
  const f=evaluationFixture(store,radar);
  const read=(write=false,p=owner)=>predictionHistory(store,radar,p,f.clock(),write?f.book:undefined);
  return {...f,store,radar,read};
}

test('三类全历史同一组手算，首发保留失败，重复评价零写入，人工组合隔离',t=>{
  const {read,move,db,radar,save,clock,store}=fixture(t);
  move(18);
  const first=read();
  assert.equal(first.rows.length,16);
  assert.equal(first.rows.filter(r=>r.status==='READY').length,15);
  assert.equal(first.rows.some(r=>r.detail.includes('second')),false);
  assert.equal(Number(db.prepare('SELECT count(*) n FROM forecast_outcomes').get()!.n),0);
  assert.equal(readRadarScores(store,radar,'600519.SH',clock()).settled,0);
  const result=read(true);
  assert.deepEqual(result.batch,{saved:{MANUAL:3,AI:9,RADAR:3},errors:0});
  const primary=result.rows.filter(r=>r.primary);
  const stats=sources.map(s=>summarize(primary,s));
  assert.deepEqual(stats.map(s=>[s.scored,s.hits,s.accuracy,s.repeats]),[[2,1,0.5,1],[2,1,0.5,1],[2,1,0.5,0]]);
  assert.equal(stats[2].tied,1);
  assert.equal(stats[2].pending,1);
  assert.equal(stats[2].distributions,3);
  assert.equal(stats[1].paired,2);
  assert.equal(readRadarScores(store,radar,'600519.SH',clock()).brier,stats[2].brier);
  assert.deepEqual(read(true).batch,{saved:{MANUAL:0,AI:0,RADAR:0},errors:0});
  assert.equal(read(false,'second').rows.filter(r=>r.source==='MANUAL'&&r.status==='READY').length,1);
  assert.throws(()=>read(true,'other'),/组合无效/);
  save(14,11);
  save(16,10.5);
  save(18,8);
  db.prepare("UPDATE trading_calendar SET is_open=0 WHERE cal_date='2026-12-14'").run();
  assert.deepEqual(read().rows.filter(r=>r.settled),result.rows.filter(r=>r.settled));
  assert.throws(()=>db.exec('DELETE FROM ai_close_evaluations'),/immutable/);
  assert.throws(()=>radar.exec('DELETE FROM radar_prediction_outcomes'),/immutable/);
  assert.throws(()=>radar.exec('UPDATE radar_predictions SET p_up=0'),/immutable/);
  assert.throws(()=>db.exec('UPDATE stock_ai_forecasts SET payload_json=NULL'),/immutable/);
  store.updateStockAiForecastLinkedThesis('stkf-00000001','thesis-test');
  assert.equal(store.getStockAiForecast('stkf-00000001')?.promotedThesisId,'thesis-test');
  assert.deepEqual(read().rows.filter(r=>r.settled),result.rows.filter(r=>r.settled));
});

test('日历断档不跳日，停牌、未来接收、收盘前和缺历史记录不得打分，补价可重试',t=>{
  const {move,read,db,save}=fixture(t);
  move(14,'14:59');
  assert.equal(read(true).rows.some(r=>r.settled),false);
  move(16);
  save(14,11,iso(14,'14:59'));
  save(15,10,iso(15,'15:05'),0);
  save(16,9.8,iso(18));
  assert.equal(read(true).rows.some(r=>r.settled),false);
  db.exec("DELETE FROM trading_calendar WHERE cal_date='2026-12-15'");
  save(14,10.5);
  save(15,10.2);
  save(16,9.8);
  assert.equal(read().rows.find(r=>r.id==='down')?.status,'MISSING');
  db.prepare('INSERT INTO trading_calendar VALUES(?,?,?,?,?)').run('SSE','2026-12-15',1,'2026-12-14',iso(1));
  assert.deepEqual(read(true).batch?.saved,{MANUAL:3,AI:6,RADAR:3});
});

test('未校验输入、损坏的首版、过期后的重发均不能被计成首发成功',t=>{
  const {move,read,ai,signal,db}=fixture(t);
  ai('missing',iso(12),'10~11','v1',{requestHash:null});
  ai('late',iso(12,'16:01'),'10~11');
  ai('future',iso(14),'10~11','v1',{publicBrief:{symbol:'600519.SH',asOf:iso(17),items:[]}});
  signal('broken',[1,0,1]);
  db.prepare('INSERT INTO stock_ai_forecasts (forecast_id,symbol,trade_date,horizon,payload_json,created_at) VALUES(?,?,?,?,?,?)')
    .run('bad','600519.SH','2026-12-11','SHORT_1_5D','{',iso(15));
  ai('valid',iso(15,'16:01'),'10~11');
  move(18);
  const report=read(true);
  for(const id of ['missing','bad','broken','future']){
    assert.ok(report.rows.some(r=>r.id===id&&r.status==='INVALID'),id);
  }
  for(const id of ['late','valid'])assert.ok(report.rows.find(r=>r.id===id)?.repeat);
  assert.equal(summarize(report.rows.filter(r=>r.primary),'AI').scored,2);
});
