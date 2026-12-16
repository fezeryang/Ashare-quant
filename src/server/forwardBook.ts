import type {Express} from 'express';
import type {InvestmentStore} from './storage.ts';
import {computePortfolioState} from '../core/ledger.ts';
import {findCatalysts,shanghaiDate} from './intelligenceGatewaySources.ts';
import type {Catalyst} from './intelligenceGatewayTypes.ts';

type Candidate=Catalyst & {name:string;available:string};
const revise=/(?:撤回|取消|延期|终止|暂缓|更正|变更|推迟|延后|作废)/;
const categories=[
  /股东大会|股东会/,/股权登记|派息|分红|权益分派|除权|现金红利/,/限售|解禁|上市流通/,
  /业绩说明会/,/回售/,/申购/
];
function sameSubject(a:string,b:string){
  return categories.some(re=>re.test(a)&&re.test(b))||a.replace(revise,'')===b.replace(revise,'');
}
export function readCatalysts(store:InvestmentStore,now=Date.now()){
  const db=store.getForecastConnection(),asOf=new Date(now).toISOString();
  const rows=db.prepare("SELECT announcement_id FROM announcement_documents WHERE status='INGESTED' AND julianday(ingested_at)<=julianday(?) AND julianday(disclosed_time)<=julianday(?) ORDER BY disclosed_time DESC").all(asOf,asOf);
  const revisions=db.prepare('SELECT symbol,title,disclosed_time FROM announcements WHERE julianday(disclosed_time)<=julianday(?) AND julianday(received_at)<=julianday(?)').all(asOf,asOf).filter(row=>revise.test(String(row.title)));
  const candidates=new Map<string,Candidate>();
  let excluded=0,conflicts=0;
  for(const row of rows){
    const id=String(row.announcement_id);
    const origin=store.getAnnouncementById(id);
    const {document:doc,chunks}=store.getAnnouncementDocumentBundle(id);
    if(!doc||!origin||origin.symbol!==doc.symbol||origin.adjunctUrl!==doc.adjunctUrl||
      !(Date.parse(origin.receivedTime)<=now)||doc.chunkCount!==chunks.length||!doc.sha256||
      !['REAL_PUBLIC_PROBE','REAL_AUTHORIZED','DELAYED'].includes(origin.origin)){
      excluded++;continue;
    }
    for(const item of findCatalysts(origin,doc.sha256,chunks,now)){
      if(revisions.some(x=>x.symbol===item.symbol&&Date.parse(String(x.disclosed_time))>Date.parse(origin.disclosedTime)&&
        sameSubject(item.title+item.label,String(x.title)))){conflicts++;continue}
      const key=[item.symbol,item.announcementId,item.hash,item.date,item.label].join('|');
      candidates.set(key,{...item,name:origin.secName,available:doc.ingestedAt});
    }
  }
  return {candidates:[...candidates.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.symbol.localeCompare(b.symbol)),
    documents:rows.length,excluded,conflicts};
}

export function forwardBook(store:InvestmentStore,portfolioId:string,now=Date.now(),calendar=readCatalysts(store,now)){
  const portfolio=store.listPortfolios().find(p=>p.id===portfolioId);
  if(!portfolio)throw Error('组合不可用');
  const day=shanghaiDate(now);
  const entries=store.getLedgerEntries(portfolioId).filter(e=>e.portfolioId===portfolioId&&e.tradeDate<=day&&Date.parse(e.createdAt)<=now);
  const db=store.getForecastConnection();
  const policy=db.prepare('SELECT * FROM portfolio_policies WHERE portfolio_id=?').get(portfolioId)?store.getPortfolioPolicy(portfolioId):null;
  const marks=entries.length?store.getPriceMarksAt(day,now):{};
  const state=computePortfolioState(entries,marks,day);
  const positions=state.positions.filter(x=>x.totalShares>0).map(p=>{
    const events=store.listIntelligenceEvents({symbol:p.symbol,asOf:now,limit:30})
      .filter(x=>x.symbol===p.symbol&&Date.parse(x.disclosedTime)>=now-30*86400000);
    const flags=events.filter(e=>e.sentiment==='NEGATIVE'||e.sentiment==='RISK_ALERT'||e.confidenceStatus==='CONFLICTED');
    return {symbol:p.symbol,name:p.name,weight:p.weightPct,shares:p.totalShares,frozen:p.t0FrozenShares,
      mark:marks[p.symbol]?.eventTime??null,source:marks[p.symbol]?.source??null,
      overLimit:policy&&p.weightPct!=null?p.weightPct>policy.maxSinglePositionWeightPct:null,
      events:events.map(({title,announcementId,sentiment,disclosedTime,confidenceStatus})=>({title,announcementId,sentiment,disclosedTime,confidenceStatus})),
      riskCount:flags.length,upcoming:calendar.candidates.filter(c=>c.symbol===p.symbol).length};
  }).sort((a,b)=>Number(!!b.overLimit)-Number(!!a.overLimit)||b.riskCount-a.riskCount||b.upcoming-a.upcoming);
  const cashPct=state.totalEquityCny&&state.totalEquityCny>0?100*state.cashCny/state.totalEquityCny:null;
  return {day,at:now,portfolio:portfolio.name,accountType:portfolio.accountType,hasEntries:entries.length>0,positions,cashPct,
    maxWeight:policy?.maxSinglePositionWeightPct??null,minCash:policy?.minCashBufferPct??null,
    belowCash:policy&&cashPct!=null?cashPct<policy.minCashBufferPct:null,...calendar};
}
export type ForwardBook=ReturnType<typeof forwardBook>;

export function registerForwardBook(app:Express,store:InvestmentStore){
  let latest:ReturnType<typeof readCatalysts>|undefined,validUntil=0;
  app.get('/api/market/forward-book',(req,res)=>{
    res.set('Cache-Control','no-store');
    try{
      const now=Date.now(),portfolio=String(req.query.portfolio??'');
      if(!/^[\w-]{1,96}$/.test(portfolio))return res.status(400).json({error:'组合无效'});
      if(!latest||now>=validUntil||shanghaiDate(now)!==shanghaiDate(validUntil-30000)){
        latest=readCatalysts(store,now);
        validUntil=now+30000;
      }
      res.json(forwardBook(store,portfolio,now,latest));
    }catch{res.status(400).json({error:'组合或公告档案暂不可核对'})}
  });
}
