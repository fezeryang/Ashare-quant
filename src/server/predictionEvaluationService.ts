import type {Express, Request, Response} from 'express';
import type {DatabaseSync} from 'node:sqlite';
import type {InvestmentStore} from './storage.ts';
import {ForecastBook} from './forecastLedger.ts';
import {installEvaluationArchive,saveObservation} from './evaluationArchive.ts';
import {EvaluationMarket} from './evaluationMarket.ts';
import {manualHistory, aiHistory, radarHistory, plan} from './predictionHistory.ts';
import type {EvaluationReport} from '../core/predictionEvaluation.ts';

function prepare(store:InvestmentStore,radar:DatabaseSync,portfolio:string,now:number) {
  const main=store.getForecastConnection();
  const market=new EvaluationMarket(store,now);
  const out=plan();
  manualHistory(main,market,portfolio,out);
  aiHistory(main,market,out);
  radarHistory(radar,market,out);
  out.rows.sort((a,b)=>(Date.parse(b.published)||0)-(Date.parse(a.published)||0) || a.key.localeCompare(b.key));
  return out;
}

export function predictionHistory(store:InvestmentStore, radar:DatabaseSync, portfolio:string,
  now=Date.now(), book?:ForecastBook):EvaluationReport {
  const owner=store.listPortfolios().find(p=>p.id===portfolio);
  if(!owner)throw Error('组合无效');
  const asOf=new Date(now).toISOString();
  const out=prepare(store,radar,portfolio,now);
  const report:EvaluationReport={asOf,portfolio,portfolioName:owner.name,rows:out.rows};
  if(!book)return report;
  const saved={MANUAL:0,AI:0,RADAR:0};
  let errors=0;
  for(const row of out.rows) {
    const evidence=out.ready.get(row.key);
    if(!evidence || row.status!=='READY')continue;
    try {
      if(row.source==='MANUAL')book.evaluate(row.id,portfolio);
      else saveObservation(row.source==='AI'?store.getForecastConnection():radar,row,evidence);
      saved[row.source]++;
    }catch { errors++ }
  }
  return {...report,rows:prepare(store,radar,portfolio,now).rows,batch:{saved,errors}};
}

export function registerPredictionEvaluation(app:Express,store:InvestmentStore,radar:DatabaseSync) {
  installEvaluationArchive(store.getForecastConnection(),radar);
  const route=(write:boolean)=>(req:Request,res:Response)=>{
    res.set('Cache-Control','no-store');
    const input=write ? req.body : req.query;
    if((write&&!req.is('application/json')) || !input || Object.keys(input).length!==1 ||
       typeof input.portfolio!=='string'|| !/^[\w-]{1,96}$/.test(input.portfolio) ||
       !store.listPortfolios().some(p=>p.id===input.portfolio)){
      res.status(400).json({error:'请指定一个有效组合'});
      return;
    }
    const now=Date.now();
    try {
      const book=write?new ForecastBook(store,()=>now):undefined;
      res.json(predictionHistory(store,radar,input.portfolio,now,book));
    }catch {res.status(500).json({error:'读取评价档案失败，请核对本地数据库'})}
  };
  app.get('/api/prediction-review',route(false));
  app.post('/api/prediction-review/evaluate-due',route(true));
}
