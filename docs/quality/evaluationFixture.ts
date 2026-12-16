import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {ForecastBook} from '../../src/server/forecastLedger.ts';
import {installEvaluationArchive} from '../../src/server/evaluationArchive.ts';
import type {InvestmentStore} from '../../src/server/storage.ts';
import type {StockDeepSeekForecastRecord} from '../../src/domain/types.ts';

export const ticker='600519.SH',owner='p-readonly-main';
export const iso=(d:number,time='16:00')=>'2026-12-'+String(d).padStart(2,'0')+'T'+time+':00+08:00';
export function evaluationFixture(store:InvestmentStore,radar:DatabaseSync) {
  const db=store.getForecastConnection();
  for(const conn of [db,radar]) {
    if(conn.prepare('PRAGMA database_list').all().some(r=>r.file && !String(r.file).includes('review-fixture-'))) {
      throw Error('仅允许隔离验收目录或内存库');
    }
  }
  radar.exec(`CREATE TABLE IF NOT EXISTS radar_predictions(prediction_id TEXT PRIMARY KEY,event_hash TEXT NOT NULL,
    symbol TEXT NOT NULL,model TEXT NOT NULL,issued_at TEXT NOT NULL,horizon_sessions INTEGER NOT NULL,base_date TEXT NOT NULL,
    base_close REAL NOT NULL,p_down REAL NOT NULL,p_flat REAL NOT NULL,p_up REAL NOT NULL,input_hash TEXT NOT NULL,run_id TEXT NOT NULL,
    UNIQUE(event_hash,symbol,model));
    CREATE TABLE IF NOT EXISTS radar_prediction_outcomes(prediction_id TEXT PRIMARY KEY,outcome_at TEXT NOT NULL,
    end_date TEXT NOT NULL,realized_pct REAL NOT NULL,actual_class INTEGER NOT NULL,probabilities_json TEXT NOT NULL,brier REAL NOT NULL)`);
  installEvaluationArchive(db,radar);
  let time=Date.parse(iso(11));
  const book=new ForecastBook(store,()=>time);
  store.createPortfolio('second','测试组合乙','SHADOW_SIM');
  store.upsertInstrument(ticker,'隔离样本',true,{listDate:'2001-01-01'});
  store.saveTradingCalendar(Array.from({length:16},(_,i)=>({
    exchange:'SSE',calDate:iso(11+i).slice(0,10),isOpen:![12,13,19,20,26].includes(i+11),pretradeDate:null
  })));
  db.prepare('UPDATE trading_calendar SET updated_at=?').run(iso(1));
  function save(d:number,price:number,received=iso(d,'15:10'),volumeLots=1000) {
    const date=iso(d).slice(0,10);
    store.saveDailyBars(ticker,'day',[{date,adjustment:'NONE',origin:'REAL_AUTHORIZED',source:'Tushare · 隔离合成样本',
      close:price,open:price,high:price,low:price,volumeLots}]);
    db.prepare("UPDATE daily_bars SET received_at=? WHERE trade_date=? AND symbol=? AND adjustment='NONE'").run(received,date,ticker);
  }
  for(const [d,p] of [[11,10],[14,10.5],[15,10.2],[16,9.8],[17,10.1],[18,11]])save(d,p);
  function manual(threshold:number,parentId?:string,portfolio=owner) {
    const scope={symbol:ticker,portfolio,horizon:1};
    return book.freeze({...scope,sector:'测试',comparison:'GE',threshold,thesis:'隔离样本 '+portfolio,
      confirmation:'测试确认',invalidation:'测试失效',requestId:randomUUID(),parentId,evidenceHash:book.view(scope).preview!.hash});
  }
  const first=manual(6);
  manual(5,first.id);
  manual(5);
  manual(-1,undefined,'second');
  const ai=(id:string,date:string,range:string,version='v1',extra={})=>{
    const record:StockDeepSeekForecastRecord={forecastId:id,symbol:ticker,secName:'隔离样本',horizon:'SHORT_1_5D',
      tradeDate:'2026-12-11',modelUsed:'测试模型',requestHash:'a'.repeat(64),promptVersion:version,
      createdAt:date,basePrice:10,overallVerdict:'隔离情景推演',horizonLabel:'短期',question:'测试',
      predictionBias:'震荡分化',leadEdgeThesis:'',capitalAndChipRead:'',sectorAndDualFeedbackFit:'',
      valuationAndExpectationGap:'',contrarianTraps:[],answerMarkdown:'隔离测试',epistemicBreakdown:null,
      pipelineSteps:[],tokenUsage:null,scenarioMatrix:[{scenarioType:'BASE',targetPriceRange:range,
        title:'测试',probabilityPct:50,triggerCondition:'',invalidationCondition:'',tacticalPlan:''}],
      ruleRanges:[{id:'BASE_CONSOLIDATION',targetPriceLow:9,targetPriceHigh:10}],...extra};
    store.saveStockAiForecast(record);
    return record;
  };
  ai('stkf-00000001',iso(11),'10~10.5');
  ai('stkf-00000002',iso(11,'16:01'),'10~11','v2');
  ai('stkf-00000003',iso(13),'10~11');
  function signal(id:string,weights:number[],when=iso(11),target=ticker) {
    radar.prepare('INSERT INTO radar_predictions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
      id,'event-'+id,target,'测试模型 / radar-v3',when,3,'2026-12-11',10,...weights,'q-'+id,'run-'+id);
  }
  signal('down',[0.6,0.3,0.1]);
  signal('up',[0.1,0.3,0.6]);
  signal('tie',[0.4,0.2,0.4]);
  signal('later',[0.2,0.3,0.5],iso(18));
  return {db,book,first,save,ai,signal,clock:()=>time,move:(d:number,h='16:00')=>{time=Date.parse(iso(d,h))}};
}
