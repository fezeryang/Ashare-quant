import type {DatabaseSync} from 'node:sqlite';
import {parseTushareTable} from '../core/tushareClient.ts';
import {computeShares,parseSearch,round,matchText,termsOf} from '../core/crossThemes.ts';
import {requireMarketClient,numeric} from './marketDailyTables.ts';
import {detectPromptInjection} from '../core/harnessGuard.ts';
import type {Driver} from '../core/strategyThemes.ts';

type Row=Record<string,unknown>;
type Ths={rank:number;heat:number|null;terms:string[];time:string};
const valid=/^\d{6}\.(SH|SZ|BJ)$/;
export function readThs(rows:Row[]){
  const map=new Map<string,Ths>();
  const ranks=new Set<number>();
  for(const r of rows){
    const code=String(r.ts_code),rank=Number(r.rank);
    if(r.data_type!=='热股'||!valid.test(code)||rank<1||rank>100||!Number.isInteger(rank)||ranks.has(rank)||map.has(code))continue;
    let terms:string[]=[];
    try{
      const tags=JSON.parse(String(r.concept));
      if(Array.isArray(tags))terms=tags.filter(t=>typeof t==='string'&&t.length>=2&&t.length<=22&&!detectPromptInjection(t).detected);
    }catch{}
    ranks.add(rank);
    map.set(code,{rank,heat:numeric(r.hot),terms:[...new Set(terms)],time:String(r.rank_time??'')});
  }
  return map;
}
export function finance(r:Row){
  const buy=numeric(r.rzmre),repay=numeric(r.rzche);
  return buy!=null&&repay!=null&&buy>=0&&repay>=0?(buy-repay)/1e8:null;
}
export async function baidu(){
  const res=await fetch('https://top.baidu.com/board?tab=finance',{redirect:'error',signal:AbortSignal.timeout(9500)});
  if(!res.ok)throw Error();
  const rows=parseSearch(await res.text()).filter(x=>!detectPromptInjection(x.title).detected);
  if(!rows.length)throw Error();
  return {rows,at:new Date().toISOString()};
}
export function prepareCross(db:DatabaseSync){
  db.exec('CREATE TABLE IF NOT EXISTS cross_data(k TEXT PRIMARY KEY,day TEXT,body TEXT);CREATE TABLE IF NOT EXISTS cross_scans(id TEXT PRIMARY KEY,at TEXT,body TEXT);CREATE TABLE IF NOT EXISTS cross_reports(id TEXT PRIMARY KEY,at TEXT,scan TEXT,body TEXT)');
}
export async function dayTable(db:DatabaseSync,api:string,date:string,params:Record<string,string>={}):Promise<Row[]>{
  const key=api+date+JSON.stringify(params);
  const saved=db.prepare('SELECT body FROM cross_data WHERE k=?').get(key);
  if(saved)return JSON.parse(String(saved.body));
  const trade_date=date.replaceAll('-','');
  const {table}=await requireMarketClient().callApi(api,{trade_date,...params},'',{timeoutMs:18000,maxRetries:1});
  const rows=parseTushareTable(table);
  if(table.data?.has_more||!rows.length||rows.some(r=>String(r.trade_date)!==trade_date))throw Error('日期或覆盖异常');
  if(api==='dc_member'&&rows.some(x=>x.ts_code!==params.ts_code||!valid.test(String(x.con_code))))throw Error('概念错配');
  if(api==='ths_hot'&&readThs(rows).size!==100)throw Error('热股榜不完整');
  db.prepare('INSERT OR REPLACE INTO cross_data VALUES(?,?,?)').run(key,date,JSON.stringify(rows));
  return rows;
}
export function capital(market:Row[],details:Row[],curr:Row[],prev:Row[],issues:string[]){
  const etfs=(rows:Row[])=>new Map(rows.flatMap(r=>r.fund_type==='ETF'&&valid.test(String(r.ts_code))&&Number(r.fd_share)>0?
    [[String(r.ts_code),Number(r.fd_share)] as const]:[]));
  const exchanges=new Map(market.map(r=>[r.exchange_id,finance(r)]));
  const margin=['SSE','SZSE','BSE'].every(e=>exchanges.get(e)!=null)?round(['SSE','SZSE','BSE'].reduce((s,e)=>s+exchanges.get(e)!,0)):null;
  if(margin==null)issues.push('三所融资汇总 UNAVAILABLE');
  const stocks=new Map(details.map(r=>[String(r.ts_code),finance(r)]));
  const shares=computeShares(etfs(curr),etfs(prev));
  if(!shares.etfs)issues.push('ETF 可比样本 UNAVAILABLE');
  return {funds:{margin,...shares},stocks};
}

export function candidates(rows:Row[],ths:Map<string,Ths>,news:Driver[],search:string[]){
  const tags=new Map<string,Set<string>>();
  for(const [code,r] of ths)for(const name of r.terms){
    if(!tags.has(name))tags.set(name,new Set());
    tags.get(name)!.add(code);
  }
  const indices=rows.filter(r=>r.idx_type==='概念板块'&&/^BK\d+\.DC$/.test(String(r.ts_code))&&
    typeof r.name==='string'&&r.name.length>=2&&numeric(r.pct_change)!=null&&
    !/昨日|涨停|历史新高|百元股|持股|重仓|举牌|融资融券|基金|成份|破净|低价股|转债|连板|预增|ST股/.test(r.name));
  const topics=indices.map(r=>{
    const name=String(r.name),terms=termsOf(name);
    return {name,code:String(r.ts_code),gain:Number(r.pct_change),
      hot:tags.get(name)?.size??0,events:news.filter(n=>matchText(n.title,terms)).length,
      search:search.filter(t=>matchText(t,terms)).length};
  });
  const picked=new Map<string,string>();
  const pick=(list:typeof topics,n:number,why:string)=>{
    for(const item of list)if(!picked.has(item.code)){picked.set(item.code,why);if(!--n)break}
  };
  pick(topics.sort((a,b)=>b.gain-a.gain),5,'概念涨幅');
  pick(topics.filter(x=>x.events||x.search).sort((a,b)=>b.search-a.search||b.events-a.events),4,'事件或热搜');
  pick(topics.filter(x=>x.hot>=2).sort((a,b)=>b.hot-a.hot),3,'同花顺热股共现');
  return {items:[...picked].map(([code,basis])=>({...topics.find(t=>t.code===code)!,basis})),tags};
}
