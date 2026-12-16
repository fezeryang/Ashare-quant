import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import type {Express} from 'express';
import type {InvestmentStore} from './storage.ts';
import {parseTushareTable,type TushareTableResponse} from '../core/tushareClient.ts';
import {baskets,type IndustryEvidence} from '../core/strategyThemes.ts';
import {publicLink,shanghaiDate} from './intelligenceGatewaySources.ts';
import {requireMarketClient} from './marketDailyTables.ts';
import {detectPromptInjection} from '../core/harnessGuard.ts';

const negation=/不涉及|不从事|未涉及|未开展|未形成|未实现|尚无|尚未|没有|不具备|占比.{0,5}(?:低|小|不足)|无关|未产生|不存在|终止|未取得|未签署|不会产生|不构成/;
const operations=/主营|研发|制造|生产|销售|供应|运营|产品|提供|签署|合同|订单|中标|投产|建设|业务/;
const safe=(v:string)=>!detectPromptInjection(v).detected;
type Product={name:string;sales:number};
type Report={symbol:string;period:string;items:Product[]};
export function parseProducts(table:TushareTableResponse,symbol:string,asOf:string):Report|null{
  if(table.code!==0||table.data?.has_more||!table.data?.items.length)return null;
  const reports=new Map<string,Map<string,number>>();
  const invalid=new Set<string>();
  for(const row of parseTushareTable(table)){
    const day=String(row.end_date);
    if(row.ts_code!==symbol||!/^\d{4}(0331|0630|0930|1231)$/.test(day)||day>=asOf.replaceAll('-',''))return null;
    if(row.bz_code!=null&&row.bz_code!=='P')return null;
    const name=String(row.bz_item??'').trim(),sales=Number(row.bz_sales);
    if(!name||!safe(name)||name.length>140||row.curr_type!=='CNY'||!Number.isFinite(sales)||!(sales>0)||/合计|小计|汇总|抵消|抵销|内部交易/.test(name))continue;
    const byItem=reports.get(day)??new Map<string,number>();
    if(byItem.has(name)&&byItem.get(name)!==sales)invalid.add(day);
    byItem.set(name,sales);reports.set(day,byItem);
  }
  const day=[...reports.keys()].sort().at(-1);
  if(!day||invalid.has(day))return null;
  const items=[...reports.get(day)!].map(([name,sales])=>({name,sales})).sort((a,b)=>b.sales-a.sales);
  return {symbol,period:day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6),items};
}
export function classifySentence(text:string,terms:string[]){
  for(const sentence of text.split(/(?<=[。！？；])/u)){
    const term=terms.find(t=>sentence.includes(t));
    if(!term||!safe(sentence))continue;
    const at=sentence.indexOf(term);
    const nearby=sentence.slice(Math.max(0,at-84),at+term.length+100);
    const kind=negation.test(nearby)?'反证待核':operations.test(nearby)?'业务线索':null;
    if(kind)return {term,kind,excerpt:nearby} as const;
  }
}
export function readIndustryEvidence(store:InvestmentStore,db:DatabaseSync,asOf:string){
  const cutoff=Date.parse(asOf);
  const directory=new Map(store.radarDirectory().map(v=>[v.symbol,v]));
  const result:IndustryEvidence[]=[];
  const main=store.getForecastConnection();
  const docs=main.prepare("SELECT announcement_id FROM announcement_documents WHERE status='INGESTED' AND julianday(ingested_at)<=julianday(?) ORDER BY ingested_at DESC LIMIT 300").all(asOf);
  for(const record of docs){
    const id=String(record.announcement_id);
    const source=store.getAnnouncementById(id);
    const company=directory.get(source?.symbol??'');
    if(!company||!source||source.secCode!==company.symbol.slice(0,6)||!safe(source.title)||
       !['REAL_AUTHORIZED','REAL_PUBLIC_PROBE','DELAYED'].includes(source.origin)||
       !(Date.parse(source.disclosedTime)<=Date.parse(source.receivedTime)&&Date.parse(source.receivedTime)<=cutoff))continue;
    const url=publicLink(source.adjunctUrl,true);
    const {document:doc,chunks}=store.getAnnouncementDocumentBundle(id);
    if(!doc||!url||doc.status!=='INGESTED'||doc.title!==source.title||doc.symbol!==company.symbol||doc.adjunctUrl!==source.adjunctUrl||
       !doc.sha256||chunks.length!==doc.chunkCount||!chunks.every(c=>c.symbol===company.symbol&&safe(c.text)))continue;
    const available=Date.parse(doc.ingestedAt)>Date.parse(source.receivedTime)?doc.ingestedAt:source.receivedTime;
    const used=new Set<string>();
    for(const {pageNumber,text} of chunks){
      for(const theme of baskets){
        const match=classifySentence(text,theme.terms);
        if(!match||used.has(theme.id+match.kind))continue;
        used.add(theme.id+match.kind);
        result.push({...match,theme:theme.id,symbol:company.symbol,name:company.name,title:source.title,available,
          published:source.disclosedTime,url,page:pageNumber,hash:doc.sha256});
      }
    }
  }
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='industry_reports'").get()){
    const versions=db.prepare('SELECT symbol,observed,hash,payload FROM industry_reports WHERE observed<=? ORDER BY observed DESC').all(asOf);
    const seen=new Set<string>();
    for(const version of versions){
      const company=directory.get(String(version.symbol));
      if(!company||seen.has(company.symbol))continue;
      seen.add(company.symbol);
      const payload=String(version.payload);
      if(hash(payload)!==version.hash)continue;
      const report=JSON.parse(payload) as Report;
      if(report.symbol!==company.symbol)continue;
      for(const theme of baskets){
        for(const product of report.items){
          const term=theme.terms.find(t=>product.name.includes(t));
          if(!term||negation.test(product.name))continue;
          result.push({kind:'产品收入',term,theme:theme.id,symbol:company.symbol,name:company.name,title:product.name,
            period:report.period,available:String(version.observed),sales:product.sales,hash:String(version.hash)});
        }
      }
    }
  }
  return result;
}
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export function registerIndustryEvidence(app:Express,store:InvestmentStore,db:DatabaseSync,invalidate:()=>void){
  db.exec('CREATE TABLE IF NOT EXISTS industry_reports(symbol TEXT,observed TEXT,hash TEXT,payload TEXT,PRIMARY KEY(symbol,observed))');
  let busy=false;
  app.post('/api/market-structure/industry',async(req,res)=>{
    if(!req.is('application/json')||req.get('sec-fetch-site')==='cross-site')return res.sendStatus(403);
    const symbol=String(req.body?.symbol??'');
    const company=store.radarDirectory().find(c=>c.symbol===symbol);
    if(!company)return res.status(400).json({error:'未找到当期证券'});
    if(busy)return res.status(409).json({error:'正在核对产品收入'});
    busy=true;
    try{
      const end=shanghaiDate(Date.now()),start=String(Number(end.slice(0,4))-1)+'0101';
      const {table}=await requireMarketClient().callApi('fina_mainbz',{ts_code:symbol,type:'P',start_date:start,end_date:end.replaceAll('-','')},
        'ts_code,end_date,bz_item,bz_code,bz_sales,curr_type',{timeoutMs:15000,maxRetries:1});
      const report=parseProducts(table,symbol,end);
      if(!report)return res.status(422).json({error:'未取得可核验的人民币产品分项，保留上一次记录'});
      const payload=JSON.stringify(report),at=new Date().toISOString();
      db.prepare('INSERT INTO industry_reports VALUES(?,?,?,?)').run(symbol,at,hash(payload),payload);
      invalidate();
      res.json({...report,at,name:company.name});
    }catch{res.status(503).json({error:'主营构成获取失败，请核对授权或网络'})}
    finally{busy=false}
  });
}
