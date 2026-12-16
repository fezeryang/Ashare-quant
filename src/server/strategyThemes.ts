import type {DatabaseSync} from 'node:sqlite';
import type {Express} from 'express';
import {baskets,buildTracks,driverFlag,type Accounts,type Driver,type BarRow,type Basket,type ThemeStudy} from '../core/strategyThemes.ts';
import {frontRow,comparisonSet} from '../core/strategyResearch.ts';
import type {MarketSectorStructureSnapshot as Board} from '../domain/types.ts';
import type {InvestmentStore} from './storage.ts';
import {DAILY_FIELDS,requireMarketClient,parseTushareDailyTableByDate} from './marketDailyTables.ts';
import {syncEastmoneyFinancialStatements} from './quantValuationService.ts';
import {syncCninfoAnnouncements} from './marketService.ts';
import {ingestCninfoAnnouncementPdf} from './intelligenceService.ts';
import {financialView} from './radarEngine.ts';
import {publicLink,shanghaiDate} from './intelligenceGatewaySources.ts';
import {labels,type Evidence} from './radarSources.ts';
import {detectPromptInjection} from '../core/harnessGuard.ts';
import {readIndustryEvidence,registerIndustryEvidence} from './industryEvidence.ts';

const dayMs=86400000;
const safe=(text:string)=>!detectPromptInjection(text).detected;
function members(s:Board){
  const pool=[...new Set([...comparisonSet(s.allSectors),...s.allSectors.slice(-5)])];
  return [...s.marketTopGainers,...s.marketTopLosers,...pool.flatMap(x=>[...frontRow(x),...x.topLosers.slice(0,2)])];
}
function dateMs(s:string){return Date.parse(s.length===10?s+'T00:00:00+08:00':s)}
export function classifyDriver(e:Evidence,cutoff:number):Driver|null{
  const url=publicLink(e.url);
  if(!url||!e.hash||!e.published||e.blocked||!Object.hasOwn(labels,e.source)||!e.title)return null;
  const published=dateMs(e.published),received=Date.parse(e.available);
  const kind=['gov','ndrc','pbc'].includes(e.source)?'政策':e.source==='nbs'?'统计':['sse','szse','cninfo'].includes(e.source)?'公告':'新闻';
  if(!(published<=received&&received<=cutoff&&cutoff-published<=dayMs*(kind==='新闻'?5:45)))return null;
  const text=e.title+' '+(e.excerpt??'').slice(0,420);
  if(!safe(text))return null;
  const matches=baskets.flatMap(b=>{
    const hit=b.terms.find(t=>text.includes(t));
    return hit?[{id:b.id,hit}]:[];
  });
  return {id:'',kind,title:e.title,excerpt:e.excerpt?.slice(0,420),available:e.available,published:e.published,
    flag:driverFlag(e.title),hash:e.hash,source:labels[e.source],url,
    basis:matches.length?'关键词 · '+matches.map(m=>m.hit).join('、'):'未匹配题材',themes:matches.map(m=>m.id)};
}

export function latestDrivers(db:DatabaseSync,cutoff:string){
  const ms=Date.parse(cutoff);
  const items=db.prepare(`SELECT evidence FROM (SELECT evidence,available,row_number() OVER
    (PARTITION BY source,url ORDER BY version DESC) v FROM radar_items WHERE available<=? AND available>=?)
    WHERE v=1 ORDER BY available DESC`).all(cutoff,new Date(ms-45*dayMs).toISOString());
  const rows:Driver[]=[];
  const seen=new Set<string>();
  for(const r of items){
    try{
      const item=classifyDriver(JSON.parse(String(r.evidence)),ms);
      if(!item)continue;
      const key=item.kind+item.title.replace(/\s/g,'');
      if(!seen.has(key))rows.push(item);
      seen.add(key);
    }catch{continue}
  }
  return rows.sort((a,b)=>dateMs(b.published)-dateMs(a.published));
}

type Cached={received:string;baskets:Basket[]};
function cached(db:DatabaseSync,s:Board):Cached|null{
  const embedded=(s as Board&{themeTracks?:Basket[]}).themeTracks;
  if(embedded?.length&&embedded.every(t=>t.days.length===5&&t.days.every((d,i)=>d.date===s.recentTradeDates[i])))
    return {received:s.syncedAt,baskets:embedded};
  const item=db.prepare('SELECT tracks FROM strategy_tracks WHERE snapshot=?').get(s.snapshotId);
  return item?JSON.parse(String(item.tracks)):null;
}
async function capture(store:InvestmentStore,db:DatabaseSync,s:Board){
  if(cached(db,s))return;
  const dates=s.recentTradeDates;
  if(dates.length!==5||dates.at(-1)!==s.tradeDate||new Set(dates).size!==5)throw Error('窗口不完整');
  const dir=new Map(store.radarDirectory().map(d=>[d.symbol,d]));
  const rows:BarRow[]=[];
  const client=requireMarketClient();
  for(const date of dates){
    const {table}=await client.callApi('daily',{trade_date:date.replaceAll('-','')},DAILY_FIELDS,{timeoutMs:15000});
    const raw=parseTushareDailyTableByDate(table,date);
    if(table.data?.has_more||raw.length!==table.data?.items.length||raw.length<1000||raw.length<dir.size*.9)
      throw Error('日线窗口不全');
    if(date===s.tradeDate){
      const prices=new Map(raw.map(x=>[x.symbol,x]));
      if([...s.marketTopGainers,...s.marketTopLosers].some(x=>Math.abs((prices.get(x.symbol)?.close??0)-x.close)>.001)
        ||raw.length!==s.marketBreadth.universeCount)throw Error('日线与快照不匹配');
    }
    for(const x of raw){
      const m=dir.get(x.symbol);
      if(!m||m.listed>date||/^S?\*?ST|^[NC]/i.test(m.name))continue;
      rows.push({symbol:x.symbol,tradeDate:date,name:m.name,industry:m.industry,pctChg:x.pctChg,amountCny:x.amountCny});
    }
  }
  const payload={received:new Date().toISOString(),baskets:buildTracks(rows,dates)};
  if(!payload.baskets.length)throw Error('无题材样本');
  db.prepare('INSERT OR IGNORE INTO strategy_tracks VALUES (?,?)').run(s.snapshotId,JSON.stringify(payload));
}

const significant=/合同|中标|订单|分红|回购|收购|重大|增持|减持|风险|澄清|异动|异常波动|季度报告|业绩|投产|投资者关系|处罚|更正|签署|终止/;
export function announcements(store:InvestmentStore,symbol:string,themeIds:string[],cutoff:number){
  const list:Driver[]=[];
  for(const a of store.getAnnouncements(symbol,15)){
    const url=publicLink(a.adjunctUrl,true);
    const release=Date.parse(a.disclosedTime),received=Date.parse(a.receivedTime);
    if(!url||a.secCode!==symbol.slice(0,6)||!safe(a.title)||
      !(release<=received&&received<=cutoff&&cutoff-release<=dayMs*45))continue;
    const row:Driver={kind:'公告',title:a.title,source:'巨潮资讯',id:'A'+a.announcementId,available:a.receivedTime,
      published:a.disclosedTime,symbol,url,themes:themeIds,basis:'公司披露 · '+symbol+' · 行业映射',flag:driverFlag(a.title)};
    const {document:d,chunks}=store.getAnnouncementDocumentBundle(a.announcementId);
    if(d?.status==='INGESTED'&&d.symbol===symbol&&d.title===a.title&&publicLink(d.adjunctUrl,true)===url&&
       d.sha256&&Date.parse(d.ingestedAt)<=cutoff&&chunks.length===d.chunkCount&&chunks.every(c=>c.symbol===symbol&&safe(c.text))){
      const excerpt=chunks.find(c=>c.text.length>100&&significant.test(c.text))??chunks.find(c=>c.text.length>100);
      if(excerpt){
        row.excerpt='PDF 第 '+excerpt.pageNumber+' 页节选 · '+excerpt.text.slice(0,480);
        row.hash=d.sha256;
        if(Date.parse(d.ingestedAt)>received)row.available=d.ingestedAt;
      }
    }
    list.push(row);
  }
  return list.sort((a,b)=>Number(!!b.excerpt)-Number(!!a.excerpt)||Number(significant.test(b.title))-Number(significant.test(a.title))).slice(0,3);
}

export function themeStudy(store:InvestmentStore,db:DatabaseSync,s:Board,asOf:string,focus:string|null=null):ThemeStudy{
  const series=cached(db,s);
  const tracks=series?.baskets??[];
  const pool=new Map<string,{name:string;industry:string}>(members(s).map(x=>[x.symbol,x]));
  const population=pool.size;
  const sector=s.allSectors.find(x=>x.industry===focus);
  for(const x of [...tracks.flatMap(t=>t.leaders),...sector?.topGainers??[],...sector?.topLosers??[]])pool.set(x.symbol,x);
  const events=latestDrivers(db,asOf);
  const accounts:Accounts[]=[];
  const observed=store.getForecastConnection().prepare(`SELECT recorded_at FROM financial_statement_versions
    WHERE symbol=? AND report_date=? AND recorded_at<=? ORDER BY id DESC LIMIT 1`);
  const cutoff=Date.parse(asOf);
  for(const [symbol,x] of pool){
    const themeIds=baskets.filter(b=>b.sectors.includes(x.industry)).map(b=>b.id);
    events.push(...announcements(store,symbol,themeIds,cutoff));
    const raw=store.getFinancialStatementsAsKnown(symbol,asOf).filter(r=>r.reportDate<r.disclosedDate);
    const f=financialView(raw,shanghaiDate(cutoff),asOf);
    if(!f||!f.metrics.some(m=>m.current!=null))continue;
    const times=[f.report,f.priorReport].filter(Boolean).map(date=>observed.get(symbol,date!,asOf)?.recorded_at).filter(Boolean).sort();
    if(!times.length)continue;
    accounts.push({id:'F'+symbol.slice(0,6),symbol,name:x.name,industry:x.industry,available:String(times.at(-1)),...f});
  }
  const latestNews=events.find(x=>x.kind==='新闻')?.published??null;
  const latestPoll=db.prepare("SELECT max(success) at FROM radar_batches WHERE source IN ('sina','yicai','eastmoney') AND success<=?").get(asOf)?.at;
  const issues:string[]=[];
  if(!tracks.length)issues.push('本批缺少五日逐股排名，请同步研究材料。');
  const companyEvents=events.filter(x=>x.symbol);
  const companyCount=new Set(companyEvents.map(x=>x.symbol)).size;
  if(companyCount<pool.size)issues.push('近 45 日公司公告匹配 '+companyCount+'/'+pool.size+' 家，其余未匹配或来源不可用。');
  if(!latestNews||cutoff-dateMs(latestNews)>1800000)issues.push('最新快讯距今已超过 30 分钟或不可用。');
  const output=events.sort((a,b)=>dateMs(b.published)-dateMs(a.published));
  return {snapshotId:s.snapshotId,asOf,closeDate:s.tradeDate,received:series?.received??null,baskets:tracks,accounts,population,
    industryEvidence:readIndustryEvidence(store,db,asOf),
    events:output.map(x=>x.id?x:{...x,id:({政策:'P',新闻:'N',统计:'B',公告:'X'}[x.kind])+x.hash!.slice(0,10)}),
    monitored:[...pool.keys()],latestNews,latestPoll:latestPoll?String(latestPoll):null,issues};
}

async function replenish(store:InvestmentStore,db:DatabaseSync,s:Board,id:string,issues:string[]){
  try{await capture(store,db,s)}catch{issues.push('日线补取失败或与收盘批次不符，未生成排名。')}
  const tracks=cached(db,s)?.baskets??[];
  const selected=tracks.find(x=>x.id===id);
  const symbols=new Set((selected?[selected]:tracks).flatMap(b=>{
    const d=b.days.at(-1);
    return [...b.leaders].sort((a,b)=>Number(b.symbol===d?.top)-Number(a.symbol===d?.top)).slice(0,selected?10:2).map(x=>x.symbol);
  }));
  const priority=[...symbols,...members(s).map(x=>x.symbol),...tracks.flatMap(b=>b.leaders.map(x=>x.symbol))];
  const order=[...new Set(priority)];
  const now=Date.now();
  const latest=store.getForecastConnection().prepare('SELECT max(updated_at) at FROM financial_statements WHERE symbol=?');
  const jobs=order.map(symbol=>({
    symbol,
    finance:!(Date.parse(String(latest.get(symbol)?.at))>now-86400000),
    notices:!(Date.parse(store.getAnnouncements(symbol,1)[0]?.receivedTime??'')>now-3600000),
  })).filter(x=>x.finance||x.notices).sort((a,b)=>Number(b.finance)-Number(a.finance)).slice(0,24);
  const failures=[0,0,0];
  for(const job of jobs){
    const ok=await Promise.allSettled([
      job.finance?syncEastmoneyFinancialStatements(store,job.symbol):undefined,
      job.notices?syncCninfoAnnouncements(store,job.symbol,{strict:true}):undefined,
    ]);
    ok.forEach((r,i)=>{if(r.status==='rejected')failures[i]++});
    await new Promise(resolve=>setTimeout(resolve,450));
  }
  let pdf=0;
  for(const symbol of order){
    if(pdf>=5)break;
    const a=store.getAnnouncements(symbol,12).find(a=>{
      if(!significant.test(a.title)||!safe(a.title)||a.secCode!==symbol.slice(0,6)||!publicLink(a.adjunctUrl,true)||
        !(Date.parse(a.disclosedTime)>now-30*dayMs&&Date.parse(a.disclosedTime)<=now))return false;
      const doc=store.getAnnouncementDocumentBundle(a.announcementId).document;
      return !doc||doc.status==='FAILED'&&Date.parse(doc.ingestedAt)<now-dayMs;
    });
    if(!a)continue;
    pdf++;
    try{await ingestCninfoAnnouncementPdf(store,a.announcementId)}catch{failures[2]++}
  }
  failures.forEach((count,i)=>{
    if(count)issues.push(['东方财富财报','巨潮公告','巨潮 PDF'][i]+' '+count+' 项未更新，已保留可核实的历史记录。');
  });
}
export function registerThemes(app:Express,store:InvestmentStore,db:DatabaseSync){
  db.exec('CREATE TABLE IF NOT EXISTS strategy_tracks(snapshot TEXT PRIMARY KEY, tracks TEXT NOT NULL)');
  let running=false;
  let previous:ThemeStudy|undefined;
  registerIndustryEvidence(app,store,db,()=>{previous=undefined});
  const path='/api/market-structure/themes';
  app.get(path,(req,res)=>{
    res.set('Cache-Control','no-store');
    const snap=store.getLatestMarketSectorSnapshot();
    if(!snap)return res.status(404).json({error:'请先同步收盘截面'});
    try{
      if(!previous||previous.snapshotId!==snap.snapshotId||Date.now()-Date.parse(previous.asOf)>12000)
        previous=themeStudy(store,db,snap,new Date().toISOString());
      res.json({...previous,running});
    }
    catch{res.status(503).json({error:'题材材料读取失败'})}
  });
  app.post(path,async(req,res)=>{
    if(!req.is('application/json')||req.get('sec-fetch-site')==='cross-site')return res.sendStatus(403);
    const snap=store.getLatestMarketSectorSnapshot();
    if(!snap||snap.snapshotId!==req.body?.snapshotId)return res.status(409).json({error:'行情批次变化，请刷新'});
    if(running)return res.status(409).json({error:'本机正在补取研究材料'});
    running=true;
    const issues:string[]=[];
    try{
      await replenish(store,db,snap,String(req.body.theme??''),issues);
      res.json({issues});
    }catch{res.status(503).json({error:'同步未完成，请核对来源状态'})}
    finally{running=false;previous=undefined}
  });
}
