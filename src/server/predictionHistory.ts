import type {DatabaseSync} from 'node:sqlite';
import type {StockDeepSeekForecastRecord} from '../domain/types.ts';
import {forecastWindows} from '../core/forecastReview.ts';
import {priceRange} from '../core/scenarioPrice.ts';
import {validTradingDate} from '../core/quoteTime.ts';
import {issueDay,validWeights,type EvaluationRow,type Range,type Source} from '../core/predictionEvaluation.ts';
import {verifiedManualRecord} from './forecastLedger.ts';
import {applyObservation,atClose,eligibleBar,EvaluationMarket,fail,positive,setDue,validSequence} from './evaluationMarket.ts';
import {fingerprint,hasTable,makeObservation,verifyObservation,type SavedObservation} from './evaluationArchive.ts';

type Plan = { rows:EvaluationRow[]; ready:Map<string,SavedObservation> };
export const plan = ():Plan => ({rows:[],ready:new Map()});
function initial(source:Source,id:string,symbol:string,published:string,n:number):EvaluationRow {
  return {key:[source,id,n].join(':'),id,source,symbol,name:'',published,n,primary:true,
    baseDate:'',base:null,model:'未记录',version:'未记录',hash:'',due:null,rule:null,detail:'',
    status:'INVALID',reason:'档案内容无法核验',repeat:null,close:null,received:null,quoteSource:'',
    leadHours:null,settled:null,result:null};
}
function validIssue(row:EvaluationRow,now:number) {
  const at=Date.parse(row.published);
  if(!/^\d{6}\.(SH|SZ|BJ)$/.test(row.symbol) || !row.id || !(at<=now) ||
    !validTradingDate(row.baseDate) || !(atClose(row.baseDate)<=at)) {
    fail(row,'证券、基准日或发布时间无效');
    return false;
  }
  return true;
}
function collect(out:Plan,row:EvaluationRow,obs?:SavedObservation) {
  if(row.status==='READY' && obs)out.ready.set(row.key,obs);
  out.rows.push(row);
}

export function manualHistory(db:DatabaseSync,market:EvaluationMarket,portfolio:string,out:Plan) {
  const records=db.prepare(`SELECT v.id,v.parent_id,v.symbol,v.published_at,v.forecast_json,o.outcome_json
    FROM forecast_versions v LEFT JOIN forecast_outcomes o ON o.forecast_id=v.id
    WHERE portfolio=? ORDER BY v.published_at,v.rowid`).all(portfolio);
  for (const r of records) {
    const row=initial('MANUAL',String(r.id),String(r.symbol),String(r.published_at),0);
    out.rows.push(row);
    row.model='人工';
    if (r.parent_id) {
      row.parentId=String(r.parent_id);
      row.repeat='修订版，首发仍保留';
    }
    try {
      const {forecast:f,outcome}=verifiedManualRecord(String(r.forecast_json),r.outcome_json===null?null:String(r.outcome_json));
      if(f.id!==row.id || f.symbol!==row.symbol || f.portfolio!==portfolio || f.publishedAt!==row.published ||
        f.evidence.portfolio!==portfolio || f.evidence.symbol!==row.symbol || (f.parentId??null)!==r.parent_id ||
        f.evidence.sessions.at(-1)!==f.dueDate || ![1,3,5].includes(f.horizon) || f.evidence.horizon!==f.horizon ||
        !['GE','LE'].includes(f.comparison) || !Number.isFinite(f.threshold)) continue;
      row.n=f.horizon;
      row.key=['MANUAL',row.id,row.n].join(':');
      row.hash=f.forecastHash;
      row.version=f.method;
      row.base=f.evidence.base.close;
      row.baseDate=f.evidence.base.date;
      row.detail=f.thesis;
      row.rule={source:'MANUAL',comparison:f.comparison,threshold:f.threshold};
      if(!validIssue(row,market.now))continue;
      if(!eligibleBar(f.evidence.base,row.baseDate,Date.parse(f.publishedAt)) || !validSequence(row,f.evidence.sessions)) {
        fail(row,'冻结的基准或日历与发布时间不符');
        continue;
      }
      if (outcome) {
        if (outcome.finalBar.date!==f.dueDate) continue;
        const saved=makeObservation(row,f.evidence.sessions,[outcome.finalBar],Date.parse(outcome.evaluatedAt));
        applyObservation(row,saved,market.now);
        if(row.result && (outcome.hit!==row.result.hit || Math.abs(outcome.realizedPct-row.result.actualPct)>1e-7)) {
          fail(row,'原结论与冻结判据不符');
        }
      } else {
        const obs=market.prepare(row,f.evidence.sessions,true);
        if (obs)out.ready.set(row.key,obs);
      }
    } catch {fail(row,'人工档案或评价哈希无法核验')}
  }
}

function validAiContext(f:StockDeepSeekForecastRecord) {
  const at=Date.parse(f.createdAt), brief=f.publicBrief, tick=f.intraday;
  if (brief && (brief.symbol!==f.symbol || !(Date.parse(brief.asOf)<=at) ||
    !Array.isArray(brief.items) || brief.items.some(i=>!(Date.parse(i.available)<=at)) ||
    (brief.opinion && !(Date.parse(brief.opinion.at)<=at))))return false;
  return !tick || (tick.symbol===f.symbol && Date.parse(tick.receivedAt)<=at &&
    Date.parse(tick.eventTime)<=Date.parse(tick.receivedAt));
}

export function aiHistory(db:DatabaseSync,market:EvaluationMarket,out:Plan) {
  const seen=new Set<string>();
  const all=db.prepare(`SELECT rowid,forecast_id,symbol,created_at,trade_date,horizon,payload_json
    FROM stock_ai_forecasts ORDER BY julianday(created_at),forecast_id`).all();
  const saved=hasTable(db,'ai_close_evaluations') ?
    db.prepare('SELECT evidence_json FROM ai_close_evaluations WHERE forecast_id=? AND n=?') : null;
  for(const raw of all) {
    const symbol=String(raw.symbol), id=String(raw.forecast_id), published=String(raw.created_at);
    const horizon=String(raw.horizon) as StockDeepSeekForecastRecord['horizon'];
    const windows=Object.hasOwn(forecastWindows,horizon)?forecastWindows[horizon]:[0];
    const key=[symbol,issueDay(published),horizon].join('|');
    const repeat=seen.has(key)?'同股同日同周期重发':null;
    seen.add(key);
    let f:StockDeepSeekForecastRecord|undefined;
    try { f=JSON.parse(String(raw.payload_json)); } catch { /* Keep the failed first issue. */ }
    for(const n of windows) {
      const row=initial('AI',id,symbol,published,n);
      row.primary=n===windows.at(-1);
      row.repeat=repeat;
      let obs:SavedObservation|undefined;
      try {
        if(f && n && f.forecastId===id && f.symbol===symbol && f.tradeDate===raw.trade_date &&
            f.horizon===horizon && f.createdAt===published && Array.isArray(f.scenarioMatrix)) {
          row.hash=fingerprint([id,n,f.requestHash,f.promptVersion,f.modelUsed,f.tradeDate,f.createdAt,
            f.symbol,f.horizon,f.basePrice,f.scenarioMatrix,f.ruleRanges,f.publicBrief,f.intraday]);
          row.name=typeof f.secName==='string'?f.secName:'';
          row.model=typeof f.modelUsed==='string'&&f.modelUsed.trim()?f.modelUsed:'未记录';
          row.version=typeof f.promptVersion==='string'&&f.promptVersion.trim()?f.promptVersion:'未记录';
          row.baseDate=f.tradeDate;
          row.base=positive(f.basePrice)?f.basePrice:null;
          row.detail=typeof f.overallVerdict==='string'?f.overallVerdict:'';
          const cases=f.scenarioMatrix.filter(c=>c?.scenarioType==='BASE');
          const range=cases.length===1 && typeof cases[0].targetPriceRange==='string'?priceRange(cases[0].targetPriceRange):null;
          const ref=f.ruleRanges?.find(s=>s.id.startsWith('BASE_'));
          const reference:Range|null=ref && positive(ref.targetPriceLow) && positive(ref.targetPriceHigh) &&
            ref.targetPriceLow<=ref.targetPriceHigh?[ref.targetPriceLow,ref.targetPriceHigh]:null;
          if(range)row.rule={source:'AI',range,reference};
          if(validIssue(row,market.now)) {
            const sessions=market.sessions(published,n);
            if(sessions.length===n)setDue(row,sessions.at(-1)!);
            if(!validAiContext(f))fail(row,'部分输入晚于发布或缺少可核对时点');
            else if(!row.base || !f.requestHash || !/^[a-f\d]{64}$/i.test(f.requestHash) ||
                row.version==='未记录' || row.model==='未记录') fail(row,'缺基准收盘、请求哈希或模型版本');
            else if(!range)fail(row,'未留存唯一可解析的基准情景区间');
            else {
              const frozen=saved?.get(id,n);
              if(frozen) applyObservation(row,verifyObservation(String(frozen.evidence_json),row),market.now);
              else obs=market.prepare(row,sessions);
            }
          }
        }
      }catch {fail(row,'情景档案或历史评价无法核验')}
      collect(out,row,obs);
    }
  }
}

export function radarHistory(db:DatabaseSync,market:EvaluationMarket,out:Plan,symbol?:string) {
  const records=db.prepare(`SELECT p.*,o.outcome_at,o.end_date,o.realized_pct,o.actual_class,
      o.probabilities_json,o.brier FROM radar_predictions p LEFT JOIN radar_prediction_outcomes o USING(prediction_id)
      WHERE (? IS NULL OR p.symbol=?) ORDER BY julianday(p.issued_at),p.prediction_id`).all(symbol??null,symbol??null);
  const saved=hasTable(db,'radar_close_evidence')?
    db.prepare('SELECT evidence_json FROM radar_close_evidence WHERE prediction_id=?'):null;
  const seen=new Set<string>();
  for (const p of records) {
    const row=initial('RADAR',String(p.prediction_id),String(p.symbol),String(p.issued_at),3);
    const model=String(p.model??'').trim();
    const slash=model.lastIndexOf(' / ');
    row.model=slash<0?model:model.slice(0,slash);
    row.version=slash<0?'未标版本':model.slice(slash+3);
    row.eventHash=String(p.event_hash??'');
    row.detail='事件编号 '+row.eventHash+' · 研究记录 '+String(p.run_id);
    row.baseDate=String(p.base_date);
    row.base=positive(p.base_close)?p.base_close:null;
    const weights=[p.p_down,p.p_flat,p.p_up];
    const key=[p.event_hash,p.symbol,p.model].join('|');
    if(seen.has(key))row.repeat='同事件同标的同模型重发';
    seen.add(key);
    row.hash=fingerprint([row.id,row.symbol,row.published,row.baseDate,row.base,p.model,p.input_hash,p.event_hash,p.run_id,weights]);
    let obs:SavedObservation|undefined;
    try {
      if(validIssue(row,market.now)) {
        const sessions=market.sessions(row.published,3,true);
        if(sessions.length===3)setDue(row,sessions[2]);
        if(!row.base || p.horizon_sessions!==3 || !row.model || !row.eventHash || !p.input_hash || !p.run_id || !validWeights(weights)) {
          fail(row,'雷达基准、期限、权重或版本无效');
        } else {
          row.rule={source:'RADAR',weights};
          const frozen=saved?.get(row.id);
          if(p.outcome_at!=null) {
            if (!frozen) {
              // Older radar outcomes do not have a frozen bar. Check against prices available at settlement.
              const archive=market.prepare(row,sessions);
              if(archive && archive.prices.every(b=>Date.parse(b.receivedAt)<=Date.parse(String(p.outcome_at)))) {
                applyObservation(row,makeObservation(row,sessions,archive.prices,Date.parse(String(p.outcome_at))),market.now);
                row.reason='旧结果，按当时可用日线复核';
              } else fail(row,'旧雷达结论缺同期证据，保留原记录');
            } else applyObservation(row,verifyObservation(String(frozen.evidence_json),row),market.now);
            if(row.result && (p.outcome_at!==row.settled || p.end_date!==row.due ||
              row.result.actualClass!==p.actual_class || Math.abs(row.result.actualPct-Number(p.realized_pct))>1e-7 ||
              Math.abs(row.result.brier!-Number(p.brier))>1e-9 ||
              JSON.stringify(weights)!==JSON.stringify(JSON.parse(String(p.probabilities_json)))))fail(row,'历史方向或误差与冻结证据不符');
          } else if(frozen)fail(row,'雷达历史关联结果缺失');
          else obs=market.prepare(row,sessions);
        }
      }
    }catch {fail(row,'雷达记录或历史评价无法核验')}
    collect(out,row,obs);
  }
}
