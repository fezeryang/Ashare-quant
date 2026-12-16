// All money in CNY 100m, volume in 10k lots. Only descriptive statistics here.
import type {MarketDailyRow} from './shortTermLeaderEngine';
export type Tick=MarketDailyRow & {at:string;name:string;industry:string};
export type Book={at:string;turn:number|null;bids:number[];asks:number[]};
export type PulseStock={
  id:string;symbol:string;name:string;group:string;industry:string;at:string;price:number;pct:number;
  limits?:{upper:number;lower:number};high:number;low:number;open:number;amount:number;vol:number;amountRank:number;sectorRank:number;
  attention:number|null;priorRank:number|null;net:number|null;board:number|null;book:Book|null;
  path:{date:string;pct:number;vol:number;amount:number}[];relative:number|null;
};
export type PulseGroup={
  id:string;industry:string;amount:number;share:number;avg:number;count:number;up:number;down:number;
  hot:number;top:string;mostTraded:string;net:number|null;netCount:number;
};
export type Pulse={
  id:string;asOf:string;date:string;quoteAt:string;hotAt:string|null;baseline:string;priorAt:string|null;
  source:'rt_k'|'daily';issues:string[];groups:PulseGroup[];stocks:PulseStock[];
  excluded?:number;total:number;up:number;down:number;amount:number;coverage:number;rankCount:number;
};
export type PulseSource={id:string;label:string;text:string;source:string;at:string;url?:string};
export type Callout={id:string;state:string;reason:string;counter:string;refs:string[]};
export type Verdict={
  market:string;leader:string;sector:string;intent:string;outside:string;verify:string;
  refs:string[];stocks:Callout[];groups:Callout[];review:string;
};
export type LeaderReport={
  id:string;model:string;at:string;inputAt:string;tokens:number;focus:string|null;
  board:Pulse;sources:PulseSource[];verdict:Verdict;hash:string;
};
export type PulseView={board:Pulse|null;reports:LeaderReport[];phase:string;error:string;refreshError:string};
export const round=(v:number)=>Math.round(v*100)/100;
export function summarize(ticks:Tick[],history:Map<string,MarketDailyRow[]>,ranks:Map<string,number>,
  prior:Map<string,number>,flow:Map<string,number>,boards:Map<string,number>){
  const sorted=[...ticks].sort((a,b)=>b.amountCny-a.amountCny||a.symbol.localeCompare(b.symbol));
  const total=sorted.reduce((a,x)=>a+x.amountCny,0);
  const up=sorted.filter(x=>x.pctChg>0).length,down=sorted.filter(x=>x.pctChg<0).length;
  const sectors=new Map<string,Tick[]>();
  for(const x of sorted){
    if(!sectors.has(x.industry))sectors.set(x.industry,[]);
    sectors.get(x.industry)!.push(x);
  }
  const groups:PulseGroup[]=[];
  const eligible=new Set<string>(sorted.slice(0,20).map(x=>x.symbol));
  const movers=[...sorted].sort((a,b)=>b.pctChg-a.pctChg);
  movers.slice(0,15).forEach(x=>eligible.add(x.symbol));
  for(const [industry,rows] of sectors){
    const amount=rows.reduce((a,b)=>a+b.amountCny,0);
    const net=rows.flatMap(r=>flow.has(r.symbol)?[flow.get(r.symbol)!]:[]);
    const top=rows.reduce((a,b)=>a.pctChg>=b.pctChg?a:b);
    groups.push({id:'',industry,amount:round(amount/1e8),share:round(100*amount/total),
      count:rows.length,up:rows.filter(r=>r.pctChg>0).length,down:rows.filter(r=>r.pctChg<0).length,
      avg:round(rows.reduce((a,b)=>a+b.pctChg,0)/rows.length),hot:rows.filter(r=>ranks.has(r.symbol)).length,
      net:net.length?round(net.reduce((a,b)=>a+b,0)):null,netCount:net.length,
      top:top.symbol,mostTraded:rows[0].symbol});
    eligible.add(top.symbol);
    rows.slice(0,3).forEach(r=>eligible.add(r.symbol));
  }
  groups.sort((a,b)=>b.amount-a.amount);
  const groupIds=new Map(groups.map((g,i)=>[g.industry,g.id='G'+(i+1)]));
  const stocks:PulseStock[]=[];
  sorted.forEach((x,i)=>{
    const symbol=x.symbol;
    if(!eligible.has(symbol)&&!ranks.has(symbol)&&!(boards.get(symbol)!>=2))return;
    const path=(history.get(symbol)??[]).map(r=>({date:r.tradeDate,pct:round(r.pctChg),vol:round(r.volumeLots/1e4),amount:round(r.amountCny/1e8)}));
    const mean=path.length===5?path.reduce((s,t)=>s+t.vol,0)/5:0;
    stocks.push({id:'K'+symbol.slice(0,6),symbol,name:x.name,group:groupIds.get(x.industry)!,industry:x.industry,
      at:x.at,price:x.close,open:x.open,high:x.high,low:x.low,pct:round(x.pctChg),
      amount:round(x.amountCny/1e8),vol:round(x.volumeLots/1e4),amountRank:i+1,
      sectorRank:sectors.get(x.industry)!.indexOf(x)+1,attention:ranks.get(symbol)??null,
      priorRank:prior.get(symbol)??null,net:flow.has(symbol)?round(flow.get(symbol)!):null,
      board:boards.get(symbol)??null,book:null,path,relative:mean>0?round(x.volumeLots/1e4/mean):null});
  });
  return {up,down,total:sorted.length,amount:round(total/1e8),groups,stocks,rankCount:ranks.size,coverage:stocks.filter(s=>s.attention).length};
}
export function shortlist(board:Pulse,focus?:string){
  const all=board.stocks;
  const byAttention=all.filter(x=>x.attention).sort((a,b)=>a.attention!-b.attention!);
  const byBoards=all.filter(x=>x.board).sort((a,b)=>b.board!-a.board!);
  const hotGroups=[...board.groups].filter(g=>g.hot).sort((a,b)=>b.hot-a.hot);
  const peers=hotGroups.slice(0,4).flatMap(g=>[g.mostTraded,g.top].map(k=>all.find(s=>s.symbol===k)!));
  const selected=all.find(s=>s.symbol===focus);
  return [...new Set([...(selected?[selected]:[]),...byAttention.slice(0,6),...all.slice(0,4),
    ...byBoards.slice(0,2),...peers,...byAttention.slice(6,10)])].slice(0,16);
}

// Keep supplementary lookup separate from the model's formal citations.
export function supplementary(r:LeaderReport){
  const v=r.verdict;
  const text=[v.market,v.intent,v.outside,v.verify,v.review].join('\n');
  const ids=new Set(text.match(/(?:[GKEQHFN]\d+|A\d+_\d+)/g)??[]);
  for(const s of r.board.stocks){
    if(!text.includes(s.name))continue;
    ids.add(s.id);
    for(const prefix of ['H','Q'])ids.add(prefix+s.symbol.slice(0,6));
  }
  return r.sources.filter(x=>ids.has(x.id)&&!v.refs.includes(x.id)).map(x=>x.id);
}
export function discussion(r:LeaderReport,s:PulseStock){
  const x=r.sources.find(x=>x.id==='H'+s.symbol.slice(0,6));
  const count=x?.text.match(/可见标题样本 (\d+) 条/)?.[1];
  return count?Number(count):null;
}

// Compare only same-day observations. A changing candidate pool can drop a security.
export function compareClose(intraday:LeaderReport,close:Pulse){
  const base=intraday.board;
  if(base.source!=='rt_k'||close.source!=='daily'||base.date!==close.date||
    !(Date.parse(base.quoteAt)<Date.parse(close.quoteAt))||Date.parse(base.asOf)>Date.parse(close.asOf))return [];
  return intraday.verdict.stocks.flatMap(note=>{
    const prior=base.stocks.find(s=>s.id===note.id);
    if(!prior)return [];
    const last=close.stocks.find(s=>s.symbol===prior.symbol);
    const limits=last?.limits;
    const limitPrice=(price:number)=>!limits?'—':price===limits.upper?'涨停价':price===limits.lower?'跌停价':'区间内';
    const verified=last&&last.amount>=prior.amount&&last.vol>=prior.vol&&last.high>=prior.high&&last.low<=prior.low;
    return [{prior,note,last:verified?last:undefined,
      then:verified?limitPrice(prior.price):'—',end:verified?limitPrice(last.price):'—',
      extra:verified?round(last.amount-prior.amount):null,change:verified?round((last.price/prior.price-1)*100):null}];
  });
}
