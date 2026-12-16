import {plan,radarHistory} from './predictionHistory.ts';
import {EvaluationMarket} from './evaluationMarket.ts';
import {summarize} from '../core/predictionEvaluation.ts';
import { shanghaiDate } from './intelligenceGatewaySources.ts';
import type { InvestmentStore } from './storage.ts';
type ReplayInstrument=ReturnType<InvestmentStore['radarDirectory']>[number];

export function readRadarScores(store:InvestmentStore,db:ReturnType<InvestmentStore['getForecastConnection']>,symbol:string,now=Date.now()){
  const out=plan();
  radarHistory(db,new EvaluationMarket(store,now),out,symbol);
  const latest=out.rows.at(-1);
  const cohort=out.rows.filter(r=>r.model===latest?.model && r.version===latest?.version && !r.repeat);
  const summary=summarize(cohort,'RADAR');
  const pairs=cohort.flatMap(r=>r.rule?.source==='RADAR' && r.result?.actualClass!=null ?
    [{weight:r.rule.weights[2],up:r.result.actualClass===2}]:[]);
  const bins=Array.from({length:5},(_,i)=>{
    const x=pairs.filter(p=>Math.min(4,Math.floor(p.weight*5))===i);
    return {range:`${i*20}–${(i+1)*20}%`,n:x.length,
      forecast:x.length?x.reduce((sum,p)=>sum+p.weight,0)/x.length:null,
      observed:x.length?x.filter(p=>p.up).length/x.length:null};
  });
  return {model:latest ? latest.model+(latest.version==='未标版本'?'':' / '+latest.version) : null,
    count:summary.unique,settled:pairs.length,brier:summary.brier,bins,
    readiness:pairs.length<20?'样本不足，未做时间留出校准':'仅作历史跟踪，尚需时间留出和漂移检查',
    boundary:'按签发日之后第 3 个交易日的未复权收盘评价。涨跌幅在 ±0.5% 以内含端点为平。仅统计已保存结果。'};
}
export function buildEventStudy(store:InvestmentStore,symbol:string,directory:ReplayInstrument[],now=Date.now()){
 const issuer=store.getInstrument(symbol);if(!issuer)throw Error('证券不存在');
 const rows=store.getAnnouncements(symbol,200).filter(e=>e.origin==='REAL_PUBLIC_PROBE'||e.origin==='REAL_AUTHORIZED').filter(e=>Date.parse(e.disclosedTime)<=now&&Date.parse(e.receivedTime)<=now);
 const target=store.getDailyBarsKnown(symbol,new Date(now).toISOString()).filter(b=>b.adjustment==='NONE'&&b.volumeLots>0).sort((a,b)=>a.date.localeCompare(b.date));
 const peers=directory.filter(i=>i.industry===issuer.industry&&i.symbol!==symbol).slice(0,120);
 const peerBars=new Map(peers.map(x=>[x.symbol,new Map(store.getDailyBarsKnown(x.symbol,new Date(now).toISOString()).map(b=>[b.date,b]))]));
 const end=shanghaiDate(now);
 const eventRows=rows.flatMap(event=>{
  const day=new Date(Date.parse(event.disclosedTime)+8*3600000).toISOString().slice(0,10);
  const after=calendarDates(store,day,end);if(!after.length)return [];
  const base=target.filter(b=>b.date<=day).at(-1),start=after[0];if(!base||!start)return [];
  const impact:Array<{horizon:number;end:string;stockPct:number;industryMedianPct:number|null;excessPct:number|null;peerN:number;class:string}>=[];
  for(const n of [1,3,5]){
   const end=after[n-1],bar=target.find(b=>b.date===end);if(!end||!bar)continue;
   const returns=peers.flatMap(p=>{const b=peerBars.get(p.symbol)?.get(end),b0=peerBars.get(p.symbol)?.get(base.date);return b&&b0&&b0.close>0?[(b.close/b0.close-1)*100]:[]});
   const peerMedian=median(returns);
   const pct=(bar.close/base.close-1)*100;
   impact.push({horizon:n,end,stockPct:pct,industryMedianPct:peerMedian,excessPct:peerMedian===null?null:pct-peerMedian,peerN:returns.length,class:pct<-.5?'down':pct>.5?'up':'flat'});
  }
  return impact.length?[{event:{id:event.announcementId,title:event.title,published:event.disclosedTime,firstSeen:event.receivedTime,url:event.adjunctUrl},baseDate:base.date,industry:issuer.industry,results:impact}]:[];
 }).sort((a,b)=>a.event.published.localeCompare(b.event.published));
 const horizon=(n:number)=>eventRows.flatMap(e=>e.results.filter(r=>r.horizon===n&&Number.isFinite(r.stockPct)));
 const summary=[1,3,5].map(n=>{const x=horizon(n),ex=x.flatMap(r=>r.excessPct===null?[]:[r.excessPct]).sort((a,b)=>a-b);return {sessions:n,n:x.length,positive:x.filter(r=>r.stockPct>0).length,medianStock:x.length?median(x.map(r=>r.stockPct)):null,medianPeerExcess:ex.length?median(ex):null,medianIndustryPeers:x.length?median(x.map(r=>r.peerN)):null}});
 const overlaps=eventRows.map((e,i)=>({date:e.event.published.slice(0,10),overlapsPrevious:i>0&&Date.parse(e.event.published)-Date.parse(eventRows[i-1].event.published)<5*86400000}));
 return {symbol,name:issuer.name,industry:issuer.industry,count:eventRows.length,summary,events:eventRows,overlaps,mode:'RETROSPECTIVE_EVENT_STUDY',caveat:'事后历史事件窗口研究，不是 AI 历史预测回测、事前可得性检验或因果推断。历史资讯不可确保当时已被系统采集；行业成分用当前证券目录回看；收益不含分红、复权、停牌选择与交易成本。重叠事件不独立，未作显著性或交易策略结论。小样本只描述，不验证模型。'};
}
function calendarDates(store:InvestmentStore,after:string,until:string){
 return (store.getForecastConnection().prepare("SELECT cal_date FROM trading_calendar WHERE exchange='SSE' AND is_open=1 AND cal_date>? AND cal_date<=? ORDER BY cal_date").all(after,until) as Array<{cal_date:string}>).map(r=>r.cal_date);
}
function median(x:number[]){x.sort((a,b)=>a-b);const n=x.length;if(!n)return null;return n%2?x[(n-1)/2]:(x[n/2-1]+x[n/2])/2}
