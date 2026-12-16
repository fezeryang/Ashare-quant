import { registerRadar } from './radarService.ts';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Express, Request, Response } from 'express';
import { normalizeAShareSymbolInput } from '../core/ashareRules.ts';
import { detectPromptInjection } from '../core/harnessGuard.ts';
import { syncCninfoAnnouncements } from './marketService.ts';
import { ingestCninfoAnnouncementPdf } from './intelligenceService.ts';
import type { InvestmentStore } from './storage.ts';
import { digest, enabledSources, findCatalysts, fromAnnouncement, publicLink, shanghaiDate, webSearch, type Draft } from './intelligenceGatewaySources.ts';
import type { Catalyst, DiscoveryStage, DiscoveryState, DiscoveryTask, Provider, SourceItem } from './intelligenceGatewayTypes.ts';

const now = () => new Date().toISOString();
const nextPoll = (minutes = 3) => new Date(Date.now() + minutes*60_000).toISOString();
const title = (p:Provider)=>({cninfo:'巨潮披露',pdf:'原文取证',local:'本地全文',exa:'Exa 检索',searxng:'关键词检索'})[p];
export function stock(value:unknown) {
  if(typeof value!=='string' || !/^\d{6}\.(SH|SZ|BJ)$/.test(value) || normalizeAShareSymbolInput(value.slice(0,6))!==value)
    throw Error('请选择沪深北 A 股证券');
  return value;
}
function checkedQuery(value:unknown) {
  if (typeof value!=='string' || value.length>80 || /[\x00-\x1f]|(?:[a-z0-9_-]{30,})/i.test(value) ||
       /(?:密钥|账户|持仓|余额|口令|密码|api[_-]?key|token|authorization|https?:|@|\d{11,})/i.test(value) ||
       detectPromptInjection(value).detected) throw Error('仅允许公开检索词，最多 80 字');
  return value.trim();
}

export class DiscoveryGateway {
  readonly db:DatabaseSync;
  onDisclosure?:(task:DiscoveryTask)=>void;
  private active=new Map<string,{task:DiscoveryTask;controller:AbortController}>();
  private closing=false;
  private requests:number[]=[];
  constructor(readonly store:InvestmentStore,file='data/discovery.db'){
    this.db=new DatabaseSync(file);
    this.db.exec([
      'PRAGMA journal_mode=WAL',
      'PRAGMA busy_timeout=2000',
      'CREATE TABLE IF NOT EXISTS raw(hash TEXT PRIMARY KEY,at TEXT NOT NULL,body BLOB NOT NULL)',
      'CREATE TABLE IF NOT EXISTS versions(symbol TEXT,link TEXT,version INTEGER,hash TEXT,at TEXT,item TEXT,PRIMARY KEY(symbol,link,version))',
      'CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,symbol TEXT,started TEXT,provider TEXT,status TEXT,task TEXT)',
      'CREATE INDEX IF NOT EXISTS q_jobs ON jobs(symbol,started DESC)',
      'CREATE TABLE IF NOT EXISTS watches(symbol TEXT PRIMARY KEY,next TEXT NOT NULL)',
    ].join(';\n'));
    for(const row of this.db.prepare("SELECT task FROM jobs WHERE status='running'").all()){
      const task:DiscoveryTask=JSON.parse(String(row.task));
      task.status='failed';
      task.error='上次运行中断，请重新执行';
      task.finishedAt=now();
      this.save(task);
    }
  }
  close(){
    this.closing=true;
    for(const {controller} of this.active.values())controller.abort();
    if(!this.active.size)this.db.close();
  }
  private save(task:DiscoveryTask){
    this.db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?,?,?,?,?)')
      .run(task.id,task.symbol,task.startedAt,task.provider,task.status,JSON.stringify(task));
  }
  archive(body:Buffer,received:string){
    const hash=digest(body);
    this.db.prepare('INSERT OR IGNORE INTO raw VALUES(?,?,?)').run(hash,received,body);
    return hash;
  }
  record(symbol:string,r:Draft,sourceHash:string,received:string):SourceItem {
    const link=r.provider==='pdf'?'pdf:'+r.announcementId:r.announcementId?'id:'+r.announcementId:r.url;
    const previous=this.db.prepare('SELECT * FROM versions WHERE symbol=? AND link=? ORDER BY version DESC LIMIT 1').get(symbol,link);
    const prior:SourceItem|undefined=previous?JSON.parse(String(previous.item)):undefined;
    const item:SourceItem={...r,version:(prior?.version??0)+1,firstSeenAt:prior?.firstSeenAt??received,availableAt:now(),sourceHash};
    if(prior && prior.hash===item.hash){
      // First availability is immutable. A later request may use another discovery path.
      return {...item,version:prior.version,availableAt:prior.availableAt};
    }
    this.db.prepare('INSERT INTO versions VALUES(?,?,?,?,?,?)').run(symbol,link,item.version,item.hash,item.availableAt,JSON.stringify(item));
    return item;
  }
  pdfVersion(symbol:string,id:string){
    const row=this.db.prepare('SELECT item FROM versions WHERE symbol=? AND link=? ORDER BY version DESC LIMIT 1').get(symbol,'pdf:'+id);
    return row?JSON.parse(String(row.item)) as SourceItem:undefined;
  }
  calendar(symbol?:string):Catalyst[]{
    const day=shanghaiDate(Date.now());
    const rows=this.db.prepare("SELECT v.item FROM versions v WHERE v.link LIKE 'pdf:%' AND (?='' OR v.symbol=?) AND v.version=(SELECT MAX(version) FROM versions WHERE symbol=v.symbol AND link=v.link)").all(symbol??'',symbol??'');
    return rows.flatMap(r=>(JSON.parse(String(r.item)) as SourceItem).catalysts??[])
      .filter(c=>c.date>day).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,100);
  }
  state(symbol:string,disclosure?:string):DiscoveryState {
    const runs=this.db.prepare('SELECT task FROM jobs WHERE symbol=? ORDER BY started DESC LIMIT 16').all(symbol)
      .map(r=>JSON.parse(String(r.task)) as DiscoveryTask);
    const watch=this.db.prepare('SELECT next FROM watches WHERE symbol=?').get(symbol);
    const last=this.db.prepare("SELECT task FROM jobs WHERE symbol=? AND provider='cninfo' AND status='completed' ORDER BY started DESC LIMIT 1").get(symbol);
    const notices=this.store.getAnnouncements(symbol,100);
    const docs=this.store.getForecastConnection().prepare('SELECT announcement_id,sha256,ingested_at,page_count,chunk_count,status,adjunct_url,disclosed_time FROM announcement_documents WHERE symbol=? ORDER BY ingested_at DESC LIMIT 600').all(symbol);
    const known=new Set(notices.map(n=>n.announcementId));
    for(const doc of docs){
      if(known.has(String(doc.announcement_id)))continue;
      const meta=this.store.getAnnouncementById(String(doc.announcement_id));
      if(meta?.symbol===symbol)notices.push(meta);
    }
    if(disclosure&&!notices.some(n=>n.announcementId===disclosure)){
      const item=this.store.getAnnouncementById(disclosure);
      if(item?.symbol===symbol)notices.push(item);
    }
    const cached=notices.flatMap<SourceItem>(meta=>{
      if(['SIMULATED','UNAVAILABLE'].includes(meta.origin))return [];
      const item=fromAnnouncement(meta,symbol);
      if(!item)return [];
      const prior=this.db.prepare('SELECT item FROM versions WHERE symbol=? AND link=? ORDER BY version DESC LIMIT 1').get(symbol,'id:'+item.announcementId);
      const version:SourceItem=prior?JSON.parse(String(prior.item)):{...item,version:1,firstSeenAt:meta.receivedTime,availableAt:meta.receivedTime,sourceHash:''};
      const doc=docs.find(d=>d.announcement_id===item.announcementId);
      if(version.hash!==item.hash||doc&&(doc.adjunct_url!==item.url||doc.disclosed_time!==item.publishedAt||!(Date.parse(String(doc.ingested_at))<=Date.now())))return [{...version,blocked:true}];
      return [{...version,document:doc?{sha256:String(doc.sha256),ingestedAt:String(doc.ingested_at),pageCount:Number(doc.page_count),
        chunkCount:Number(doc.chunk_count),status:String(doc.status)}:undefined}];
    });
    return {symbol,name:this.store.getInstrument(symbol)?.name,enabled:enabledSources(),watch:watch?{next:String(watch.next)}:undefined,
      lastSync:last?JSON.parse(String(last.task)).finishedAt:undefined,runs,cached,catalysts:this.calendar(symbol)};
  }
  watch(symbol:string,enabled:boolean){
    if(!enabled){
      this.db.prepare('DELETE FROM watches WHERE symbol=?').run(symbol);
      if(this.active.get(symbol)?.task.trigger==='monitor')this.active.get(symbol)?.controller.abort();
      return;
    }
    const count=this.db.prepare('SELECT COUNT(*) AS n FROM watches').get()!;
    if(Number(count.n)>=20)throw Error('最多订阅 20 只股票');
    this.db.prepare('INSERT OR IGNORE INTO watches VALUES(?,?)').run(symbol,now());
    this.poll();
  }
  poll(){
    if(this.closing || this.active.size>=2)return;
    const row=this.db.prepare('SELECT symbol FROM watches WHERE next<=? ORDER BY next LIMIT 1').get(now());
    if(!row)return;
    const symbol=String(row.symbol);
    if(this.active.has(symbol))return;
    this.db.prepare('UPDATE watches SET next=? WHERE symbol=?').run(nextPoll(),symbol);
    try{this.run(symbol,'cninfo','','monitor')}
    catch{this.db.prepare('UPDATE watches SET next=? WHERE symbol=?').run(nextPoll(5),symbol)}
  }
  cancel(symbol:string,id:string){
    const job=this.active.get(symbol);
    if(job?.task.id!==id)return false;
    job.controller.abort();
    return true;
  }
  run(symbol:string,p:Provider,input:string,trigger:DiscoveryTask['trigger']='manual'){
    stock(symbol);
    const q=checkedQuery(input);
    if(this.closing)throw Error('服务即将关闭');
    if(!['cninfo','pdf','local','exa','searxng'].includes(p))throw Error('不支持的来源');
    if((p==='exa'||p==='searxng')&&!enabledSources()[p])throw Error('该来源未获启用');
    if(!q&&p!=='cninfo')throw Error('请输入公开检索词或公告编号');
    if(p==='pdf'&&!/^\d{4,32}$/.test(q))throw Error('公告编号格式错误');
    if(this.active.has(symbol)){
      const job=this.active.get(symbol)!.task;
      if(job.provider===p && job.query===q)return job;
      throw Error('该证券已有任务运行中');
    }
    this.requests=this.requests.filter(n=>n>Date.now()-60_000);
    if(this.active.size>=3 || (p!=='local' && this.requests.length>=15))throw Error('达到并发或每分钟任务上限，请稍后重试');
    if(p!=='local')this.requests.push(Date.now());
    const task:DiscoveryTask={symbol,id:randomUUID(),provider:p,trigger,query:q,status:'running',startedAt:now(),stages:[],results:[],costUsd:p==='exa'?null:0};
    const controller=new AbortController();
    this.active.set(symbol,{task,controller});
    this.save(task);
    void this.execute(task,controller.signal);
    return task;
  }
  private async execute(task:DiscoveryTask,signal:AbortSignal){
    const {symbol,provider:p,query:q}=task;
    let sourceHash='',received='',rows:Draft[]=[];
    const start=(name:string)=>{
      signal.throwIfAborted();
      const step:DiscoveryStage={name,start:now()};
      task.stages.push(step);
      this.save(task);
      return (detail:string)=>{
        step.end=now();step.ms=Date.parse(step.end)-Date.parse(step.start);step.detail=detail;
        this.save(task);
      };
    };
    let done=start(title(p));
    const onSource=(data:Buffer,t:string)=>{
      signal.throwIfAborted();
      sourceHash=this.archive(data,t);
      received=t;
      done(data.length.toLocaleString('en-US')+' B · SHA-256 '+sourceHash.slice(0,12));
      done=start(p==='pdf'?'解析正文与事件':'核对证券与时点');
    };
    try{
      if(p==='cninfo'){
        const batch=await syncCninfoAnnouncements(this.store,symbol,{strict:true,keyword:q,signal,onSource,
          onCount:(total,fetched)=>{task.page={total,fetched}}});
        for(const meta of batch){
          const draft=fromAnnouncement(meta,symbol);
          if(!draft)continue;
          const stored=this.store.getAnnouncementById(meta.announcementId);
          if(!stored || stored.symbol!==symbol || stored.title!==meta.title || stored.adjunctUrl!==meta.adjunctUrl || stored.disclosedTime!==meta.disclosedTime)
            draft.blocked=true;
          rows.push(draft);
        }
        done('来源共 '+(task.page?.total??'未知')+' 条 · 首批 '+task.page?.fetched+' 条 · 可追溯 '+rows.length+' 条');
        if(batch.length&&!rows.length)throw Error('没有可验证的公告链接');
      }else if(p==='pdf'){
        const meta=this.store.getAnnouncementById(q);
        if(!meta||meta.symbol!==symbol||!fromAnnouncement(meta,symbol))throw Error('未找到匹配此证券的已公开公告');
        const latest=this.db.prepare('SELECT item FROM versions WHERE symbol=? AND link=? ORDER BY version DESC LIMIT 1').get(symbol,'id:'+q);
        if(latest && JSON.parse(String(latest.item)).blocked)throw Error('源数据已变更，请核对原文后再取证');
        const {document,chunks,event,injectionWarnings}=await ingestCninfoAnnouncementPdf(this.store,q,{signal,onSource});
        done(document.pageCount+' 页 · '+chunks.length+' 段 · '+(event?.eventId??'无事件'));
        if(injectionWarnings.length)throw Error('发现可疑文本指令，已隔离本次证据');
        done=start('识别未来日期');
        const catalysts=findCatalysts(meta,document.sha256,chunks);
        rows=[{provider:p,title:meta.title,publishedAt:meta.disclosedTime,announcementId:q,url:meta.adjunctUrl,
          excerpt:catalysts[0]?.quote??event?.citations[0]?.quoteExcerpt,page:catalysts[0]?.page??event?.citations[0]?.pageNumber,eventType:event?.eventType,
          hash:document.sha256,catalysts}];
        done(catalysts.length+' 项待核候选');
      }else if(p==='local'){
        const pieces=this.store.searchAnnouncementChunks({symbol,keyword:q,limit:40});
        for(const c of pieces){
          const meta=this.store.getAnnouncementById(c.announcementId);
          const item=meta&&meta.symbol===symbol?fromAnnouncement(meta,symbol):undefined;
          if(!item || !c.text.toLowerCase().includes(q.toLowerCase()))continue;
          const doc=this.store.getAnnouncementDocumentBundle(c.announcementId).document;
          if(doc?.status!=='INGESTED'||!doc.sha256)continue;
          const i=c.text.toLowerCase().indexOf(q.toLowerCase());
          task.results.push({...item,provider:p,hash:doc.sha256,sourceHash:doc.sha256,version:1,
            firstSeenAt:meta!.receivedTime,availableAt:doc.ingestedAt,page:c.pageNumber,
            excerpt:c.text.slice(Math.max(0,i-55),i+q.length+85)});
        }
        done(task.results.length+' 段匹配 · 上限 40 段');
      }else{
        const result=await webSearch(p,q,signal);
        rows=result.rows;
        received=now();
        sourceHash=this.archive(result.body,received);
        done(rows.length+' 条 HTTPS 来源 · SHA-256 '+sourceHash.slice(0,12));
      }
      signal.throwIfAborted();
      if(p!=='local'){
        done=start('版本归档与去重');
        const unique=new Map(rows.map(r=>[r.url,r]));
        const before=this.db.prepare('SELECT COUNT(*) AS n FROM versions').get()!;
        task.results=[...unique.values()].map(row=>this.record(symbol,row,sourceHash,received));
        const after=this.db.prepare('SELECT COUNT(*) AS n FROM versions').get()!;
        const changes=Number(after.n)-Number(before.n);
        done('新增版本 '+changes+' · 重复 '+(rows.length-changes));
      }
      task.status='completed';
    }catch(error){
      task.status=signal.aborted?'cancelled':'failed';
      const msg=error instanceof Error?error.message:'';
      task.error=signal.aborted?'已取消':/^(巨潮|搜索|PDF|没有可验证|未找到匹配|源数据已|发现可疑文本|响应非有效)/.test(msg)?
        msg.split(/[(（]/)[0].slice(0,90):'来源连接或解析失败，请核对原文与网络后重试';
      const step=task.stages.at(-1);
      if(step&&!step.end)done(task.error);
    }finally{
      task.finishedAt=now();
      this.save(task);
      this.active.delete(symbol);
      if(!this.closing&&p==='cninfo'){
        if(task.trigger==='monitor'&&task.status==='failed')this.db.prepare('UPDATE watches SET next=? WHERE symbol=?').run(nextPoll(10),symbol);
        this.onDisclosure?.(task);
      }
      if(this.closing&&!this.active.size)this.db.close();
    }
  }
}

export function registerDiscovery(app:Express,store:InvestmentStore,filename?:string){
  const gateway=new DiscoveryGateway(store,filename);
  const closeRadar=registerRadar(app,gateway,stock);
  const timer=setInterval(()=>gateway.poll(),5_000);
  timer.unref();
  const wrap=(fn:(req:Request,res:Response)=>unknown)=>(req:Request,res:Response)=>{
    try{
      res.setHeader('Cache-Control','no-store');
      if(req.method==='POST' && (!req.is('application/json') || req.get('sec-fetch-site')==='cross-site')){
        res.status(403).json({error:'仅接收工作站 JSON 请求'});return;
      }
      fn(req,res);
    }catch(e){
      const message=e instanceof Error?e.message:'';
      res.status(400).json({error:/^(请选择|仅允许|不支持|该来源|该证券|请输入|达到|最多|公告编号)/.test(message)?message:'请求无效或本地存储不可用'});
    }
  };
  app.get('/api/discovery/calendar',wrap((_req,res)=>res.json({catalysts:gateway.calendar()})));
  app.get('/api/discovery',wrap((req,res)=>res.json(gateway.state(stock(req.query.symbol),
    typeof req.query.disclosure==='string'&&/^\d{4,32}$/.test(req.query.disclosure)?req.query.disclosure:undefined))));
  app.post('/api/discovery/run',wrap((req,res)=>{
    const {symbol,provider,query}=req.body;
    res.status(202).json(gateway.run(stock(symbol),provider,query??''));
  }));
  app.post('/api/discovery/cancel',wrap((req,res)=>res.json({cancelled:gateway.cancel(stock(req.body.symbol),req.body.id)})));
  app.post('/api/discovery/watch',wrap((req,res)=>{
    const symbol=stock(req.body.symbol);
    if(typeof req.body.enabled!=='boolean')throw Error('无效监控参数');
    gateway.watch(symbol,req.body.enabled);
    res.json(gateway.state(symbol));
  }));
  return Object.assign(()=>{clearInterval(timer);closeRadar();gateway.close()},{gateway,stockBrief:closeRadar.brief});
}
