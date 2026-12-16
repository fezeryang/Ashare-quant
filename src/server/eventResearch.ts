import type { DiscoveryGateway } from './intelligenceGateway.ts';
import type { Radar } from './radarService.ts';
import { digest, fromAnnouncement, publicLink, shanghaiDate } from './intelligenceGatewaySources.ts';
import { labels, type Evidence } from './radarSources.ts';
import type { SourceItem } from './intelligenceGatewayTypes.ts';
import {detectPromptInjection} from '../core/harnessGuard.ts';

import {counterTerms,searchScopes,splitTerms,verificationStages,windows,type SearchOptions,type Stage} from '../core/intelQuery.ts';
export {counterTerms};
type Query=Required<SearchOptions>&{days:number;query:string};
export type Hit={
  hash:string;url:string;title:string;excerpt:string;published:string|null;first:string;available:string;version:number;
  source:string;counter:string[];matched:string[];announcementId?:string;page?:number;direct:boolean;
  issuer?:string;sourceKey?:string;snapshot?:string;
};
type Track=Query&{
  id:string;stage:Stage;symbol:string;at:string;since?:string;hit?:Hit;
  history:{stage:Stage;note:string;at:string}[];
};
type Item=Evidence & {page?:number;body?:{page:number;text:string;digest:string;available:string}[]};
type Input=SearchOptions&{query:string;days:number;hash?:string;stage:Stage;note:string;id?:string;radar?:boolean};
const hex=/^[a-f0-9]{64}$/;
export function keywords(value:unknown){
  if(typeof value!=='string'||value.length>60||/[\u0000-\u001f@]|(?:密钥|账户|持仓|余额|密码|口令|api[_-]?key|token|authorization|https?:|\d{11,}|[a-z0-9_-]{30,})/i.test(value)||
     detectPromptInjection(value).detected)throw Error('请使用公开事件关键词');
  const parts=splitTerms(value);
  if(parts.length>5||parts.some(p=>p.length>28))throw Error('检索词超出限制');
  return parts;
}
function queryOf(value:unknown,range:unknown,options:SearchOptions):Query{
  const days=Number(range),scope=options.scope??'all',mode=options.mode??'any';
  if(!windows.includes(days)||!Object.hasOwn(searchScopes,scope)||!['any','all'].includes(mode))throw Error('检索条件无效');
  return {days,scope,mode,query:keywords(value).join(' ')};
}

export function classifyHits(raw:Item[],terms:string[],symbol:string,now:number,days:number,options:SearchOptions={},limit=300){
  const rows=new Map<string,Hit>();
  const {scope='all',mode='any'}=options;
  let excluded=0;
  for(const item of raw){
    const direct=item.issuer===symbol;
    if((scope==='stock'&&!direct)||(['notice','pdf'].includes(scope)&&(!direct||item.source!=='cninfo'))||
      (scope==='policy'&&!['gov','ndrc','pbc','nbs'].includes(item.source)))continue;
    const directOnly=!terms.length&&scope!=='policy';
    if(directOnly&&!direct)continue;
    const head=(item.title+' '+(item.excerpt??'')).toLowerCase();
    const has=(text:string)=>terms.filter(p=>text.includes(p.toLowerCase()));
    const inTitle=has(head);
    let matched=inTitle;
    let chunk:NonNullable<Item['body']>[number]|undefined;
    if(item.body?.length&&(terms.length||scope==='pdf')){
      const pieces=item.body.filter(p=>Date.parse(p.available)<=now);
      const pending=terms.filter(t=>!inTitle.includes(t)||scope==='pdf');
      chunk=pieces.find(p=>!terms.length||pending.some(k=>p.text.toLowerCase().includes(k.toLowerCase())));
      if(!chunk&&scope!=='pdf'&&terms.length)chunk=pieces.find(p=>has(p.text.toLowerCase()).length);
      if(chunk)matched=has((scope==='pdf'?'':head)+' '+pieces.map(p=>p.text.toLowerCase()).join('\n'));
    }
    if(scope==='pdf'&&!chunk)continue;
    if(terms.length&&(!matched.length||mode==='all'&&terms.length!==matched.length))continue;
    if(!direct&&matched.length&&matched.every(k=>counterTerms.includes(k)))continue;
    const url=publicLink(item.url),available=chunk?.available??item.available;
    const at=Date.parse(available);
    const timestamp=item.published?Date.parse(item.published):at;
    if(!url||item.blocked||!Object.hasOwn(labels,item.source)||!(timestamp<=at&&at<=now&&Date.parse(item.first)<=at&&Date.parse(item.available)<=now)||
      !hex.test(item.hash)||detectPromptInjection(item.title+' '+(item.excerpt??'')+' '+(chunk?.text??'')).detected){
      excluded++; continue;
    }
    if(timestamp<now-days*86400000)continue;
    const start=chunk&&terms.length?Math.max(0,Math.min(...terms.map(t=>chunk.text.toLowerCase().indexOf(t.toLowerCase())).filter(n=>n>=0))-75):0;
    const excerpt=chunk?chunk.text.slice(start,start+280):item.excerpt??'';
    const hash=chunk?digest(JSON.stringify([item.hash,chunk.digest])):item.hash;
    const hit:Hit={hash,source:labels[item.source],sourceKey:item.source,title:item.title,url,excerpt,direct,issuer:item.issuer,
      published:item.published,first:item.first,available,version:item.version,matched,snapshot:chunk?.digest??item.snapshot,
      counter:counterTerms.filter(x=>(head+' '+excerpt).includes(x)),announcementId:direct&&item.source==='cninfo'?item.announcementId:undefined,
      page:chunk?.page??item.page};
    const prior=rows.get(hash);
    if(!prior||prior.version<hit.version||(!prior.excerpt&&hit.excerpt))rows.set(hash,hit);
  }
  const sorted=[...rows.values()].sort((a,b)=>Date.parse(b.available)-Date.parse(a.available)||a.hash.localeCompare(b.hash));
  return {items:sorted.slice(0,limit),total:sorted.length,excluded};
}

export class EventResearch{
  constructor(private gateway:DiscoveryGateway,private radar:Radar){
    gateway.db.exec([
      'CREATE TABLE IF NOT EXISTS tracked_evidence(id TEXT PRIMARY KEY,symbol TEXT NOT NULL,record TEXT NOT NULL,updated TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS tracked_queries(id TEXT PRIMARY KEY,symbol TEXT NOT NULL,record TEXT NOT NULL,updated TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS intel_matches(track TEXT NOT NULL,hash TEXT NOT NULL,available TEXT NOT NULL,item TEXT NOT NULL,seen TEXT,PRIMARY KEY(track,hash))',
      'CREATE INDEX IF NOT EXISTS intel_inbox ON intel_matches(track,seen,available DESC)',
      'CREATE TABLE IF NOT EXISTS intel_checks(symbol TEXT PRIMARY KEY,at TEXT NOT NULL,error TEXT)',
      'CREATE INDEX IF NOT EXISTS intel_recent ON radar_items(available DESC)',
    ].join(';'));
  }
  private records(symbol?:string){
    const sql='SELECT record FROM tracked_evidence UNION ALL SELECT record FROM tracked_queries';
    const active=symbol?sql.replaceAll(/FROM (tracked_\w+)/g,'FROM $1 WHERE symbol=?'):sql;
    return this.gateway.db.prepare(active).all(...symbol?[symbol,symbol]:[]).map(r=>{
      const t=JSON.parse(String(r.record)) as Track;
      return {...t,scope:t.scope??'all',days:t.days??365,mode:t.mode??'any'};
    });
  }
  private corpus(symbol:string,now:number){
    const {store,db}=this.gateway;
    const at=new Date(now).toISOString();
    const records=db.prepare('SELECT evidence FROM radar_items i WHERE available<=? AND version=(SELECT MAX(version) FROM radar_items WHERE source=i.source AND url=i.url AND available<=?) ORDER BY available DESC LIMIT 5000').all(at,at);
    const data:Item[]=records.map(r=>JSON.parse(String(r.evidence)));
    const stock=this.radar.stockSources.read(symbol);
    const news=stock.news?.data?.items??[];
    data.push(...news.map(e=>({...e,issuer:symbol})));
    const versions=db.prepare('SELECT item FROM versions v WHERE symbol=? AND at<=? AND version=(SELECT MAX(version) FROM versions WHERE symbol=v.symbol AND link=v.link AND at<=?) ORDER BY at DESC LIMIT 600').all(symbol,at,at);
    const known=new Map<string,SourceItem>();
    for(const item of versions){
      const v=JSON.parse(String(item.item)) as SourceItem;
      if(v.provider==='cninfo'&&v.announcementId)known.set(v.announcementId,v);
      if(v.provider==='searxng'||v.provider==='exa')data.push({hash:v.hash,title:v.title,excerpt:v.excerpt,
        source:v.provider,url:v.url,published:v.publishedAt,available:v.availableAt,first:v.firstSeenAt,snapshot:v.sourceHash,version:v.version,blocked:v.blocked});
    }
    const notices=store.getAnnouncements(symbol,600);
    const documents=new Set(store.getForecastConnection().prepare("SELECT announcement_id FROM announcement_documents WHERE symbol=? AND status='INGESTED' AND julianday(ingested_at)<=julianday(?)").all(symbol,at).map(r=>String(r.announcement_id)));
    let parsed=0;
    for(const meta of notices){
      const row=fromAnnouncement(meta,symbol,now);
      if(!row||['SIMULATED','UNAVAILABLE'].includes(meta.origin))continue;
      const v=known.get(meta.announcementId);
      const first=Date.parse(meta.receivedTime)<Date.parse(v?.firstSeenAt??'')?meta.receivedTime:v?.firstSeenAt??meta.receivedTime;
      const base:Item={source:'cninfo',issuer:symbol,title:row.title,url:row.url,published:row.publishedAt,
        version:v?.version??1,hash:row.hash,first,available:v&&v.version>1?v.availableAt:first,snapshot:v?.sourceHash??'',announcementId:meta.announcementId,
        blocked:v?.blocked||!!v&&v.hash!==row.hash};
      data.push(base);
      if(!documents.has(meta.announcementId))continue;
      const {document,chunks}=store.getAnnouncementDocumentBundle(meta.announcementId);
      if(!document||document.status!=='INGESTED'||document.symbol!==symbol||document.adjunctUrl!==meta.adjunctUrl||
         document.disclosedTime!==meta.disclosedTime||!hex.test(document.sha256)||!(Date.parse(document.ingestedAt)<=now))continue;
      base.body=chunks.filter(c=>c.symbol===symbol&&c.announcementId===meta.announcementId).map(c=>({
        page:c.pageNumber,text:c.text,digest:document.sha256,available:document.ingestedAt}));
      parsed++;
    }
    return {data,coverage:{radar:records.length,news:news.length,notices:notices.length,parsed,health:this.radar.collector.health(),
      monitoring:!!this.radar.next(),newsStatus:stock.news?.error?'失败':stock.news?.data?'已归档':'未采集'}};
  }
  private inspect(tracks:Track[],data:Item[],symbol:string,now:number){
    const db=this.gateway.db;
    const put=db.prepare('INSERT OR IGNORE INTO intel_matches(track,hash,available,item) VALUES(?,?,?,?)');
    for(const t of tracks){
      if(t.stage==='已归档')continue;
      const since=Date.parse(t.since??t.at);
      const recent=data.filter(e=>Date.parse(e.available)>since||e.body?.some(p=>Date.parse(p.available)>since));
      const terms=keywords(t.query);
      // New versions of the very same URL remain relevant after the original wording disappears.
      const matches=terms.length?classifyHits(recent,terms,symbol,now,t.days,t,Infinity).items:[];
      const revisions=t.hit?classifyHits(recent.filter(e=>e.url===t.hit?.url&&e.source===(t.hit?.sourceKey??e.source)).map(e=>({...e,issuer:symbol})),[],symbol,now,Infinity,{},Infinity).items:[];
      for(const h of [...revisions,...matches]){
        const same=t.hit?.url===h.url;
        if(h.hash===t.hit?.hash||Date.parse(h.available)<=since||(!same&&t.hit?.direct&&!h.direct))continue;
        if(same&&t.hit){h.direct=t.hit.direct;h.issuer=t.hit.issuer}
        put.run(t.id,h.hash,h.available,JSON.stringify(h));
      }
    }
    db.prepare('INSERT OR REPLACE INTO intel_checks VALUES (?,?,NULL)').run(symbol,new Date(now).toISOString());
  }
  scan(symbol:string,now=Date.now()){
    const tracks=this.records(symbol).filter(t=>t.stage!=='已归档');
    if(tracks.length)this.inspect(tracks,this.corpus(symbol,now).data,symbol,now);
  }
  poll(){
    const symbols=[...new Set(this.records().filter(t=>t.stage!=='已归档').map(t=>t.symbol))];
    const db=this.gateway.db;
    const last=db.prepare('SELECT at FROM intel_checks WHERE symbol=?');
    const oldest=symbols.map(symbol=>({symbol,at:Date.parse(String(last.get(symbol)?.at??''))||0})).sort((a,b)=>a.at-b.at)[0];
    if(!oldest||Date.now()-oldest.at<30000)return;
    try{this.scan(oldest.symbol)}
    catch{db.prepare('INSERT OR REPLACE INTO intel_checks VALUES (?,?,?)').run(oldest.symbol,new Date().toISOString(),'本地归档核对失败')}
  }
  summary(){
    const db=this.gateway.db;
    const count=db.prepare('SELECT COUNT(*) AS n FROM intel_matches WHERE track=? AND seen IS NULL');
    const rows=this.records().filter(t=>t.stage!=='已归档').map(t=>({
      id:t.id,symbol:t.symbol,label:t.hit?.title??t.query,unread:Number(count.get(t.id)?.n),kind:t.hit?'线索':'专题'
    })).sort((a,b)=>b.unread-a.unread);
    return {rows,unread:rows.reduce((sum,t)=>sum+t.unread,0)};
  }
  acknowledge(symbol:string,id:string,hashes:string[]){
    if(!this.records(symbol).some(t=>t.id===id)||!Array.isArray(hashes)||!hashes.length||hashes.length>50||hashes.some(x=>!hex.test(x)))throw Error('跟踪记录无效');
    const mark=this.gateway.db.prepare('UPDATE intel_matches SET seen=? WHERE track=? AND hash=? AND seen IS NULL');
    for(const hash of hashes)mark.run(new Date().toISOString(),id,hash);
    return {ok:true};
  }
  read(symbol:string,value:unknown,range:unknown,now=Date.now(),options:SearchOptions={}){
    const q=queryOf(value,range,options),terms=keywords(value);
    const {store,db}=this.gateway;
    const {data,coverage}=this.corpus(symbol,now);
    const result=classifyHits(data,terms,symbol,now,q.days,q);
    const tracks=this.records(symbol);
    if(tracks.length)this.inspect(tracks,data,symbol,now);
    const counts=db.prepare('SELECT COUNT(*) AS total,COUNT(*) FILTER (WHERE seen IS NULL) AS n FROM intel_matches WHERE track=? AND available<=?');
    const results=db.prepare('SELECT item,seen FROM intel_matches WHERE track=? AND available<=? ORDER BY seen IS NULL DESC,available DESC LIMIT 30');
    const at=new Date(now).toISOString();
    const groups=tracks.map(t=>{
      const row=counts.get(t.id,at)!;
      const updates=results.all(t.id,at).map(r=>({...JSON.parse(String(r.item)) as Hit,unread:!r.seen}));
      return {...t,updates,newCount:Number(row.n),total:Number(row.total)};
    }).sort((a,b)=>b.newCount-a.newCount||b.history.at(-1)!.at.localeCompare(a.history.at(-1)!.at));
    const check=db.prepare('SELECT at,error FROM intel_checks WHERE symbol=?').get(symbol);
    return {symbol,name:store.getInstrument(symbol)?.name??symbol,at,day:shanghaiDate(now),terms,...q,...result,
      tracks:groups.filter((t):t is typeof t&{hit:Hit}=>!!t.hit),topicTracks:groups.filter(t=>!t.hit),
      lastChecked:check?String(check.at):null,checkError:check?.error?String(check.error):null,
      coverage:{...coverage,excerpts:result.items.filter(h=>h.page).length}};
  }
  save(symbol:string,body:Input){
    if(!verificationStages.includes(body.stage)||typeof body.note!=='string'||body.note.length>280)throw Error('跟踪状态无效');
    const note=body.note.trim();
    if(['已确认','已失效'].includes(body.stage)&&!note)throw Error('缺少核查依据');
    const q=queryOf(body.query,body.days,body);
    if(!body.hash&&!q.query)throw Error('请输入要跟踪的公开主题');
    if(body.hash&&!hex.test(body.hash))throw Error('原始记录已变化');
    const key=body.hash??'';
    const id=digest(symbol+'|'+(key||JSON.stringify(['topic',keywords(q.query.toLowerCase()).sort(),q.scope,q.mode,q.days])));
    if(body.id&&body.id!==id)throw Error('跟踪记录无效');
    const now=new Date().toISOString();
    let t:Track|undefined=this.records(symbol).find(x=>x.id===id);
    if(!t){
      if(body.stage!=='跟踪中'||body.id)throw Error('跟踪记录无效');
      let hit:Hit|undefined;
      if(key){
        if(body.radar){
          const row=this.radar.state(symbol).rows.find(r=>r.e.hash===key&&r.tier!=='隔离');
          if(row){
            const e=row.e;
            if(publicLink(e.url)&&!e.blocked&&!detectPromptInjection(e.title+' '+(e.excerpt??'')).detected&&Date.parse(e.available)<=Date.now())
              hit={hash:key,title:e.title,url:e.url,excerpt:e.excerpt??'',published:e.published,available:e.available,first:e.first,version:e.version,
                direct:e.issuer===symbol,issuer:e.issuer,source:labels[e.source],sourceKey:e.source,snapshot:e.snapshot,
                announcementId:e.source==='cninfo'&&e.issuer===symbol?e.announcementId:undefined,matched:[],counter:counterTerms.filter(k=>e.title.includes(k))};
          }
        }else hit=this.read(symbol,q.query,q.days,Date.now(),q).items.find(h=>h.hash===key);
        if(!hit)throw Error('原始记录已变化');
      }
      t={...q,id,stage:'跟踪中',symbol,at:now,hit,history:[]};
    }
    const previous=t.history.at(-1);
    if(previous?.stage===body.stage&&previous.note===note)return t;
    if(t.stage==='已归档'&&body.stage!=='已归档')t.since=now;
    t.stage=body.stage;
    t.history.push({stage:body.stage,note,at:now});
    const table=key?'tracked_evidence':'tracked_queries';
    this.gateway.db.prepare('INSERT INTO '+table+' VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record,updated=excluded.updated').run(id,symbol,JSON.stringify(t),now);
    return t;
  }
}
export type SearchResult=ReturnType<EventResearch['read']>;
export type TrackingSummary=ReturnType<EventResearch['summary']>;
