import type {Driver} from './strategyThemes';
export type SearchItem={title:string;index:number};
export type OffMarket={at:string;issues:string[];funds:{code:string;name:string;url:string;
  quarters:{end:string;buy:number;redeem:number;net:number;units:number;assets:number}[]}[]};
export type HeatStock={
  symbol:string;name:string;industry:string;east:number|null;ths:number|null;heat:number|null;
  pct:number;amount:number;volume:number;net:number|null;margin:number|null;terms:string[];
};
export type TrendDay={date:string;count:number;up:number;avg:number;amount:number;price:string;cash:string};
export type Topic={
  id:string;name:string;origin:string;basis:string;industries:number;members:string[];
  days:TrendDay[];events:Driver[];search:SearchItem[];overlap:number;
};
export type CrossScan={
  id:string;snapshot:string;date:string;at:string;eastAt:string|null;searchAt:string|null;thsTime:string;
  issues:string[];funds:{margin:number|null;etfs:number;inc:number;dec:number;shares:number|null;prev:string};
  hot:HeatStock[];topics:Topic[];search:SearchItem[];news:Driver[];pulseAt:string|null;
  intraday:Record<string,{pct:number;amount:number;at:string}>;off?:OffMarket;
  lastEast?:{at:string;ranks:Record<string,number>};
};
export type CrossFinding={id:string;symbol:string|null;status:string;evolution:string;driver:string;counter:string;test:string;refs:string[]};
export type CrossReport={id:string;scanId:string;at:string;hash:string;tokens:number;model:string;
  market:string;attention:string;funds:string;review:string;focus:string|null;findings:CrossFinding[];
  sources:{id:string;text:string;url?:string}[]};
export type CrossView={scan:CrossScan|null;report:CrossReport|null;phase:string;error:string;prior?:CrossScan|null;off?:OffMarket};

export function parseSearch(html:string):SearchItem[]{
  const raw=html.split('<!--s-data:')[1]?.split('-->')[0];
  const rows=raw&&JSON.parse(raw).data?.cards?.[0]?.content;
  if(!Array.isArray(rows))return [];
  return rows.flatMap(r=>typeof r?.word==='string'&&r.word.trim()&&r.word.length<=100&&
    /^\d{1,10}$/.test(String(r.hotScore))?[{title:r.word.trim(),index:Number(r.hotScore)}]:[]);
}

export const round=(n:number)=>Math.round(n*100)/100;
export function termsOf(name:string){
  return [...new Set([name,...name.split(/[()（）]/).map(t=>t.replace(/概念$/,'')).filter(x=>x.length>=3)])];
}
export function matchText(title:string,terms:string[]){
  const text=title.toUpperCase();
  return terms.some(term=>term.length>=2&&(/^[A-Za-z0-9]+$/.test(term)
    ?new RegExp('(?:^|[^A-Z0-9])'+term.toUpperCase()+'(?:[^A-Z0-9]|$)').test(text):text.includes(term.toUpperCase())));
}
export function computeShares(current:Map<string,number>,prior:Map<string,number>){
  const pairs=[...current].flatMap(([symbol,value])=>prior.has(symbol)?[value-prior.get(symbol)!]:[]);
  return {etfs:pairs.length,inc:pairs.filter(x=>x>0).length,dec:pairs.filter(x=>x<0).length,
    shares:pairs.length?round(pairs.reduce((a,b)=>a+b,0)/1e4):null};
}
export function rankOverlap(s:HeatStock){return Number(s.east!=null)+Number(s.ths!=null)}
export function reviewFinding(f:CrossFinding,sources:CrossReport['sources'],last:TrendDay){
  const text=[f.status,f.evolution,f.counter,f.driver,f.test].join('。');
  const cited=new Set(text.match(/\b(?:C\d+(?:E\d+)?|N\d+|[FO]\d{6})\b/g)??[]);
  const extra=[...cited].filter(key=>!f.refs.includes(key));
  const ids=new Set(sources.map(s=>s.id));
  const missing=extra.filter(k=>!ids.has(k));
  const threshold=f.test.match(/(?:板块|概念)成交(?:额)?(?:回落至|低于|跌破|降至|<)\s*(\d+(?:\.\d+)?)\s*亿/);
  const warning=threshold&&last.amount<Number(threshold[1])?
    last.date+' 成交 '+last.amount.toFixed(2)+' 亿，已低于文中 '+threshold[1]+' 亿。不能单独用这个条件判断后续失效。':'';
  return {extra:extra.filter(k=>ids.has(k)),missing,warning};
}
export function crossSort(a:HeatStock,b:HeatStock){
  return rankOverlap(b)-rankOverlap(a)||((a.east??101)+(a.ths??101))-((b.east??101)+(b.ths??101))||b.amount-a.amount;
}
export function trend(date:string,rows:{symbol:string;pctChg:number;amountCny:number}[]):TrendDay{
  if(!rows.length)throw Error('缺少成分交易数据');
  const price=rows.reduce((a,b)=>a.pctChg>=b.pctChg?a:b);
  const cash=rows.reduce((a,b)=>a.amountCny>=b.amountCny?a:b);
  return {date,count:rows.length,up:rows.filter(r=>r.pctChg>0).length,
    avg:round(rows.reduce((s,r)=>s+r.pctChg,0)/rows.length),amount:round(rows.reduce((s,r)=>s+r.amountCny,0)/1e8),
    price:price.symbol,cash:cash.symbol};
}
