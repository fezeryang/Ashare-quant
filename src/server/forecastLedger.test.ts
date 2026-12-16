import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { InvestmentStore } from './storage.ts';
import { ForecastBook, type Draft } from './forecastLedger.ts';
import type { AnnouncementItem, DailyBar } from '../domain/types.ts';

const symbol='600519.SH';
const selection={symbol,portfolio:'p-readonly-main',horizon:1};
const friday='2026-12-11', sunday='2026-12-13', monday='2026-12-14';
const at=(date:string,time='16:00')=>date+'T'+time+':00+08:00';
const announcement:AnnouncementItem={
  secCode:'600519',secName:'测试样本',title:'测试公告',announcementId:'A',
  source:'CNINFO',origin:'REAL_AUTHORIZED',receivedTime:at(friday,'17:00'),disclosedTime:at(friday),
  adjunctUrl:'https://static.cninfo.com.cn/test.pdf'
};
function fixture(){
  const store=new InvestmentStore(':memory:');
  const db=store.getForecastConnection();
  let now=Date.parse(at(sunday));
  store.saveTradingCalendar(Array.from({length:8},(_,i)=>({
    exchange:'SSE',calDate:'2026-12-'+(11+i),isOpen:i!==1&&i!==2,pretradeDate:null
  })));
  db.prepare('UPDATE trading_calendar SET updated_at=?').run(at('2026-12-01'));
  function save(date:string,price:number,origin:DailyBar['origin']='REAL_AUTHORIZED',when=at(date)){
    store.saveDailyBars(symbol,'day',[{date,adjustment:'NONE',origin,source:'Tushare · test fixture only',close:price,
      open:price,high:price,low:price,volumeLots:1234}]);
    db.prepare('UPDATE daily_bars SET origin=?,received_at=? WHERE trade_date=?').run(origin,when,date);
  }
  save(friday,10);
  store.saveAnnouncements(symbol,[announcement]);
  const book=new ForecastBook(store,()=>now);
  function draft():Draft {
    return {...selection,sector:'测试组',threshold:2,comparison:'GE',thesis:'测试假设',confirmation:'确认测试',invalidation:'反证测试',
      requestId:randomUUID(),evidenceHash:book.view(selection).preview!.hash};
  }
  return {book,db,store,draft,save,move:(date:string,time?:string)=>{now=Date.parse(at(date,time))}};
}

test('validated chart survives reload and cannot be silently replaced before freeze', () => {
  const { book, store, draft, save } = fixture();
  try {
    save('2026-12-10', 9);
    const chart = { symbol, timeframe: 'day' as const, adjustment: 'NONE' as const,
      syncedAt: at(sunday, '14:00'), bars: store.getDailyBars(symbol,'day','NONE') };
    const view = book.view({...selection, chart});
    assert.ok(view.preview, view.warning);
    assert.equal(view.preview.evidence.chart?.count, 2);
    const input = {...draft(), chart, evidenceHash:view.preview.hash};
    const frozen = book.freeze(input);
    save('2026-12-10', 8);
    assert.throws(() => book.freeze({...input,requestId:randomUUID()}), /候选图表/);
    const reloaded = new ForecastBook(store, () => Date.parse(at(sunday))).view(selection);
    assert.equal(reloaded.rows[0].evidence.chart?.bars[0].close, 9);
    assert.equal(reloaded.rows[0].evidence.chart?.seriesHash, frozen.evidence.chart?.seriesHash);
    assert.throws(() => book.view({...selection, chart:{...chart, symbol:'000001.SZ'}}), /证券/);
  } finally {store.close()}
});

test('portfolio settlement retains misses, skips future deadlines and retries missing prices once available', () => {
  const {book,store,draft,save,move} = fixture();
  try {
    book.freeze(draft());
    book.freeze({...draft(), threshold: 10});
    const later = {...selection,horizon:3};
    book.freeze({...draft(), ...later, evidenceHash:book.view(later).preview!.hash});
    assert.throws(() => book.evaluateDue('other'), /组合不存在/);
    assert.equal(book.evaluateDue(selection.portfolio).pending,3);
    move(monday);
    assert.equal(book.evaluateDue(selection.portfolio).errors.length,2);
    save(monday,10.5);
    assert.deepEqual(book.evaluateDue(selection.portfolio), {settled:2, pending:1, errors:[]});
    assert.equal(book.evaluateDue(selection.portfolio).settled,0);
    assert.deepEqual(book.view(selection).rows.filter(r=>r.outcome).map(r=>r.outcome!.hit).sort(),[false,true]);
  } finally {store.close()}
});

test('forecast freeze uses next full SSE sessions and immutable source timestamps, duplicate POST is idempotent',()=>{
  const {book,db,store,draft,save,move}=fixture();
  try{
    store.saveAnnouncements(symbol,[
      {...announcement,announcementId:'late',disclosedTime:at(sunday,'12:00'),receivedTime:at(monday)},
      {...announcement,announcementId:'future',disclosedTime:at(monday)},
      {...announcement,announcementId:'fake',origin:'SIMULATED'},
    ]);
    const preview=book.view({...selection,horizon:3});
    assert.deepEqual(preview.disclosures.map(d=>d.announcementId),['A']);
    assert.deepEqual(preview.preview?.evidence.sessions,[monday,'2026-12-15','2026-12-16']);
    assert.equal(book.view({...selection,announcementId:'future'}).preview,null);
    const input=draft();
    const first=book.freeze(input);
    assert.equal(first.evidence.disclosure?.title,'测试公告');
    assert.equal(first.dueDate,monday);
    assert.equal(first.forecastHash.length,64);
    assert.equal(book.freeze(input).id,first.id);
    assert.throws(()=>book.freeze({...input,threshold:3}),/请求编号/);
    const changed=book.freeze({...draft(),threshold:3,parentId:first.id});
    assert.equal(changed.revision,2);
    assert.throws(()=>book.freeze({...draft(),parentId:first.id}),/已有修订/);
    save(friday,20);
    assert.equal(book.view(selection).rows.find(r=>r.id===first.id)?.evidence.base.close,10);
    assert.throws(()=>db.exec('INSERT OR REPLACE INTO forecast_versions SELECT * FROM forecast_versions'),/immutable/);
    assert.throws(()=>db.exec('DELETE FROM forecast_versions'),/immutable/);
    assert.throws(()=>db.exec("UPDATE forecast_versions SET forecast_json='{}'"),/immutable/);
    move(monday,'09:14');
    assert.equal(book.view(selection).preview?.evidence.sessions[0],monday);
    move(monday,'09:15');
    assert.equal(book.view(selection).preview?.evidence.sessions[0],'2026-12-15');
  }finally{store.close()}
});

test('no guessed date, untrusted close, pre-close value, stale preview, or user-supplied time can be frozen',()=>{
  const {store,db,book,draft,save}=fixture();
  try{
    const input=draft();
    assert.throws(()=>book.freeze({...input,publishedAt:'2026-01-01'} as Draft),/额外字段/);
    assert.throws(()=>book.freeze({...input,threshold:NaN}),/阈值/);
    assert.throws(()=>book.freeze({...input,confirmation:' '}),/确认条件/);
    save(friday,10,'REAL_PUBLIC_PROBE');
    assert.equal(book.view(selection).preview,null);
    save(friday,10,'SIMULATED');
    assert.equal(book.view(selection).preview,null);
    save(friday,10,'REAL_AUTHORIZED',at(friday,'14:59'));
    assert.equal(book.view(selection).preview,null);
    save(friday,10,'REAL_AUTHORIZED',at(monday));
    assert.equal(book.view(selection).preview,null);
    save(friday,10.01);
    assert.throws(()=>book.freeze(input),/窗口已变化/);
    db.prepare('DELETE FROM trading_calendar WHERE cal_date=?').run('2026-12-12');
    assert.match(book.view(selection).warning,/交易日历/);
    assert.deepEqual(book.view(selection).rows,[]);
  }finally{store.close()}
});

test('end-of-day settlement requires exact unadjusted date and is appended once for both hits and misses',()=>{
  const {store,db,book,draft,save,move}=fixture();
  try{
    const hit=book.freeze(draft());
    const miss=book.freeze({...draft(),threshold:-1,comparison:'LE'});
    save(monday,10.20);
    assert.throws(()=>book.evaluate(hit.id),/尚未到期/);
    move(monday,'15:30');
    assert.throws(()=>book.evaluate(hit.id),/尚无可用日线/);
    move('2026-12-15');
    db.prepare('DELETE FROM daily_bars WHERE trade_date=?').run(monday);
    save('2026-12-15',10.87);
    assert.throws(()=>book.evaluate(hit.id),/缺少有效/);
    save(monday,10.20);
    const settlement=book.evaluate(hit.id);
    assert.equal(settlement.hit,true);
    assert.equal(settlement.leadHours,23);
    assert.ok(Math.abs(settlement.realizedPct-2)<1e-8);
    assert.equal(book.evaluate(miss.id).hit,false);
    save(monday,10.50);
    assert.equal(book.evaluate(hit.id).finalBar.close,10.20);
    assert.equal(book.view(selection).rows.filter(r=>r.outcome).length,2);
    assert.throws(()=>db.exec('DELETE FROM forecast_outcomes'),/immutable/);
    assert.throws(()=>db.exec("UPDATE forecast_outcomes SET outcome_json='{}'"),/immutable/);
    assert.throws(()=>book.freeze({...draft(),parentId:hit.id}),/原预测已到期/);
  }finally{store.close()}
});


test('PDF, event, pending catalyst and forecast stay pinned through a revision',()=>{
  const {store,book,draft}=fixture();
  try{
    const chunk={chunkId:'ref',symbol,announcementId:'A',pageNumber:1,paragraphIndex:1,disclosedTime:announcement.disclosedTime,
      text:'股东大会召开日期：2026年12月18日',charStart:0,charEnd:21};
    const doc={...announcement,symbol,sha256:'1'.repeat(64),byteLength:1024,pageCount:1,chunkCount:1,status:'INGESTED' as const,
      errorMessage:null,ingestedAt:at(friday,'18:00')};
    store.saveAnnouncementDocument(doc,[chunk]);
    assert.equal(book.view(selection).preview,null);
    store.saveIntelligenceEvent({...announcement,symbol,eventId:'evt-test',eventType:'GOVERNANCE',sentiment:'NEUTRAL',impactScore:1,summary:'测试',keyMetrics:[],
      citations:[{...chunk,quoteExcerpt:chunk.text,verified:true}],extractionEngine:'DETERMINISTIC_PARSER',availableTime:at(friday,'19:00'),createdAt:at(friday,'19:00')});
    const first=book.freeze(draft());
    assert.equal(first.evidence.proof?.catalysts[0]?.date,'2026-12-18');
    assert.equal(first.evidence.proof?.eventId,'evt-test');
    const stale=draft();
    store.saveAnnouncementDocument({...doc,sha256:'2'.repeat(64)},[chunk]);
    assert.throws(()=>book.freeze(stale),/变化/);
    const revision=book.freeze({...draft(),parentId:first.id});
    assert.equal(revision.evidence.proof?.pdfHash,'2'.repeat(64));
    assert.equal(book.view(selection).rows.find(r=>r.id===first.id)?.evidence.proof?.pdfHash,doc.sha256);
    assert.throws(()=>book.evaluate(first.id,'other'),/组合/);
  }finally{store.close()}
});
