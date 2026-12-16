import {priceRange} from './scenarioPrice.ts';
import type {StockDeepSeekForecastRecord as Forecast} from '../domain/types';

export type ReviewInput=Pick<Forecast,'forecastId'|'horizon'|'symbol'|'secName'|'createdAt'|'tradeDate'|'modelUsed'|'promptVersion'|'scenarioMatrix'|'ruleRanges'|'basePrice'|'observations'|'overallVerdict'|'predictionBias'|'requestHash'>;
type Scenario=Forecast['scenarioMatrix'][number]['scenarioType'];
export const forecastWindows={SHORT_1_5D:[1,3,5],SWING_5_20D:[5,10,20],MEDIUM_20_60D:[20,40,60]};
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
type Result='有效'|'行情缺失'|'待观察'|'日历缺失'|'基准缺失'|'缺少版本'|'区间缺失'|'时点异常';
export type Assessment={id:string; n:number; date:string|null; symbol:string; secName:string;
  model:string; createdAt:string; tradeDate:string; forecastId:string; horizon:Forecast['horizon']; prompt:string;
  bias:string; status:Result; close:number|null;base:number|null;range:[number,number]|null;
  inRange:boolean|null; error:number|null; naive:number|null; rule:number|null; duplicate:boolean;
  ruleRange:[number,number]|null; note:string};

function assess(f:ReviewInput,n:number,scenario:Scenario,now:number):Assessment{
  const observation=f.observations?.find(o=>o.n===n);
  const date=observation?.date??null;
  const issue=Date.parse(f.createdAt);
  const closed=date?Date.parse(date+'T15:00:00+08:00'):NaN;
  const baseDate=Date.parse(f.tradeDate+'T15:00:00+08:00');
  const timely=Number.isFinite(issue)&&issue<=now&&baseDate<=issue&&
    (!date||Date.parse(date+'T09:15:00+08:00')>issue);
  const close=timely&&closed<=now&&observation?.status==='已收盘'&&valid(observation.close)?observation.close:null;
  const base=valid(f.basePrice)?f.basePrice:null;
  const raw=f.scenarioMatrix.filter(s=>s.scenarioType===scenario);
  const range=raw.length===1?priceRange(raw[0].targetPriceRange)??null:null;
  const ref=f.ruleRanges?.find(q=>q.id.startsWith(scenario+'_'));
  const ruleRange:[number,number]|null=ref&&valid(ref.targetPriceLow)&&valid(ref.targetPriceHigh)&&ref.targetPriceHigh>=ref.targetPriceLow?
    [ref.targetPriceLow,ref.targetPriceHigh]:null;
  const status:Result=!timely?'时点异常':!date?'日历缺失':closed>now?'待观察':!close?'行情缺失':
    !base?'基准缺失':!f.requestHash||!f.promptVersion?'缺少版本':!range?'区间缺失':'有效';
  // Compare like for like. The model does not supply a calibrated predictive distribution.
  const deviation=(prediction:number)=>status==='有效'&&close&&base?100*Math.abs(prediction-close)/base:null;
  const midpoint=(pair:[number,number])=>(pair[0]+pair[1])/2;
  return {id:f.forecastId+'-'+n,n,date,symbol:f.symbol,secName:f.secName,createdAt:f.createdAt,tradeDate:f.tradeDate,
    model:f.modelUsed||'未知',forecastId:f.forecastId,horizon:f.horizon,prompt:f.promptVersion||'未记录',
    bias:f.predictionBias,status,close,base,range,ruleRange,note:f.overallVerdict,
    inRange:status==='有效'&&range&&close?close>=range[0]&&close<=range[1]:null,
    error:range?deviation(midpoint(range)):null,naive:base?deviation(base):null,rule:ruleRange?deviation(midpoint(ruleRange)):null,
    duplicate:false};
}

export function forecastAudit(records:ReviewInput[],scenario:Scenario,now:number){
  const keys=new Set<string>();
  // First issue of each Shanghai civil day, symbol and horizon. A later revision never replaces a failed issue.
  return [...records].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||a.forecastId.localeCompare(b.forecastId)).flatMap(f=>{
    const issue=Date.parse(f.createdAt);
    const day=Number.isFinite(issue)?new Date(issue+28800000).toISOString().slice(0,10):f.forecastId;
    const key=[f.symbol,f.horizon,day].join('|');
    const duplicate=keys.has(key);
    keys.add(key);
    return forecastWindows[f.horizon].map(n=>({...assess(f,n,scenario,now),duplicate}));
  }).reverse();
}

export function forecastStats(rows:Assessment[]){
  const eligible=rows.filter(r=>!r.duplicate);
  const scored=eligible.filter(r=>r.status==='有效');
  const pair=scored.filter(r=>r.rule!==null);
  const mean=(list:Assessment[],k:'error'|'naive'|'rule')=>list.length?list.reduce((t,x)=>t+x[k]!,0)/list.length:null;
  return {total:rows.length,unique:eligible.length,scored:scored.length,
    pending:eligible.filter(r=>r.status==='待观察').length,hit:scored.filter(r=>r.inRange).length,
    error:mean(scored,'error'),naive:mean(scored,'naive'),rule:mean(pair,'rule'),pairedModel:mean(pair,'error'),paired:pair.length};
}
