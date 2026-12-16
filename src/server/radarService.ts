import type { Express, Request, Response } from 'express';
import {EventResearch} from './eventResearch.ts';
import type {SearchOptions} from '../core/intelQuery.ts';
import { randomUUID } from 'node:crypto';
import type { DiscoveryGateway } from './intelligenceGateway.ts';
import { digest, fromAnnouncement, publicLink, shanghaiDate } from './intelligenceGatewaySources.ts';
import { StockPublic, stockCoverage } from './stockPublic.ts';
import { impactRows, publicBrief } from './stockImpact.ts';
import { RadarCollector } from './radarCollector.ts';
import type { SourceItem } from './intelligenceGatewayTypes.ts';
import { classifyEvidence, connectSignal, rulesVersion, eventCutoff, financialView, radarForecastBase, type Packet } from './radarEngine.ts';
import { researchIntraday } from './aiHarnessService.ts';
import { feeds, type Feed, type Evidence } from './radarSources.ts';
import { aiStatus, research, savedAnalysis } from './radarResearch.ts';
import { buildEventStudy, readRadarScores } from './radarReplay.ts';

const iso=()=>new Date().toISOString();
const sources=Object.keys(feeds) as Feed[];
export class Radar {
  readonly collector:RadarCollector;
  readonly stockSources:StockPublic;
  private busy=false;
  private lastCall=0;
  private automatic?:AbortController;
  private stopped=false;
  private listeners=new Set<Response>();
  private notify=()=>{for(const res of this.listeners)res.write('data: refresh\n\n')};
  subscribe(res:Response){
    res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
    res.write('retry: 4000\n\ndata: refresh\n\n');this.listeners.add(res);
    const timer=setInterval(()=>res.write(': ping\n\n'),20000);
    res.on('close',()=>{clearInterval(timer);this.listeners.delete(res)});
  }
  private cached?:{stamp:string; rows:ReturnType<typeof classifyEvidence>;duration:number;at:string;count:number};
  constructor(private gateway:DiscoveryGateway){
    gateway.db.exec(`CREATE TABLE IF NOT EXISTS radar_items(source TEXT, url TEXT, version INTEGER, hash TEXT, available TEXT, evidence TEXT, PRIMARY KEY(source,url,version));
      CREATE TABLE IF NOT EXISTS radar_batches(source TEXT PRIMARY KEY, stage TEXT, success TEXT);
      CREATE TABLE IF NOT EXISTS radar_reports(id INTEGER PRIMARY KEY, packet_key TEXT, input TEXT, report TEXT);
      CREATE TABLE IF NOT EXISTS radar_monitor(id INTEGER PRIMARY KEY, next TEXT);
      CREATE TABLE IF NOT EXISTS radar_edges(edge_key TEXT PRIMARY KEY,event_hash TEXT NOT NULL,source TEXT NOT NULL,source_url TEXT NOT NULL,subject TEXT NOT NULL,predicate TEXT NOT NULL,object TEXT NOT NULL,basis TEXT NOT NULL,effective_at TEXT,observed_at TEXT NOT NULL,valid_from TEXT NOT NULL,valid_until TEXT,rules_version TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS radar_edges_event ON radar_edges(event_hash,observed_at);
      CREATE TABLE IF NOT EXISTS radar_event_financials(event_hash TEXT NOT NULL,symbol TEXT NOT NULL,as_of TEXT NOT NULL,statements_hash TEXT NOT NULL,statements_json TEXT NOT NULL,PRIMARY KEY(event_hash,symbol));
      CREATE TABLE IF NOT EXISTS radar_predictions(prediction_id TEXT PRIMARY KEY,event_hash TEXT NOT NULL,symbol TEXT NOT NULL,model TEXT NOT NULL,issued_at TEXT NOT NULL,horizon_sessions INTEGER NOT NULL,base_date TEXT NOT NULL,base_close REAL NOT NULL,p_down REAL NOT NULL,p_flat REAL NOT NULL,p_up REAL NOT NULL,input_hash TEXT NOT NULL,run_id TEXT NOT NULL,UNIQUE(event_hash,symbol,model));
      CREATE TABLE IF NOT EXISTS radar_prediction_outcomes(prediction_id TEXT PRIMARY KEY,outcome_at TEXT NOT NULL,end_date TEXT NOT NULL,realized_pct REAL NOT NULL,actual_class INTEGER NOT NULL,probabilities_json TEXT NOT NULL,brier REAL NOT NULL,FOREIGN KEY(prediction_id) REFERENCES radar_predictions(prediction_id));
      CREATE TABLE IF NOT EXISTS radar_review_labels(event_hash TEXT PRIMARY KEY,label TEXT NOT NULL,note TEXT NOT NULL,updated_at TEXT NOT NULL);`);

    this.db.exec(`CREATE TABLE IF NOT EXISTS radar_auto(id INTEGER PRIMARY KEY,enabled_at TEXT);
      CREATE TABLE IF NOT EXISTS radar_queue(hash TEXT PRIMARY KEY,symbol TEXT,title TEXT,queued TEXT,status TEXT,started TEXT,ended TEXT);
      CREATE TABLE IF NOT EXISTS radar_decisions(hash TEXT PRIMARY KEY,at TEXT,tier TEXT,decision TEXT);
      CREATE INDEX IF NOT EXISTS radar_by_url ON radar_edges(source_url,valid_until);
      UPDATE radar_queue SET status='已中断' WHERE status='分析中';`);
    this.stockSources=new StockPublic(this.db);
    this.collector=new RadarCollector(this.db,records=>this.process(records),this.notify);
    const prior=this.db.prepare(`SELECT evidence FROM radar_items i WHERE NOT EXISTS(SELECT 1 FROM radar_decisions d WHERE d.hash=i.hash) ORDER BY available`).all();
    if(prior.length)this.process(prior.map(r=>JSON.parse(String(r.evidence))),false);
    gateway.onDisclosure=task=>{
      try{
        if(task.status==='completed')this.process(task.results.filter(v=>v.availableAt>=task.startedAt).map(v=>({source:'cninfo',issuer:task.symbol,title:v.title,url:v.url,announcementId:v.announcementId,published:v.publishedAt,hash:v.hash,first:v.firstSeenAt,available:v.availableAt,version:v.version,snapshot:v.sourceHash,blocked:v.blocked})));
      }catch{console.warn('Radar: 巨潮增量处理失败，请核对本地存储')}
      this.notify();
    };
  }
  get db(){return this.gateway.db}
  get store(){return this.gateway.store}
  stop(){this.stopped=true;this.stockSources.close();this.collector.stop();this.automatic?.abort();for(const res of this.listeners)res.end()}
  next(){return this.collector.next()}
  watch(on:boolean){this.collector.watch(on);if(!on)this.auto(false)}
  auto(enabled:boolean){
    if(enabled){
      if(!this.next()||!aiStatus().configured)throw Error();
      this.db.prepare('INSERT OR IGNORE INTO radar_auto VALUES(1,?)').run(iso());
    }else{
      this.automatic?.abort();this.db.exec(`DELETE FROM radar_auto WHERE id=1;UPDATE radar_queue SET status='取消' WHERE status='排队'`);
    }
    this.notify();
  }
  private queue(){
    const start=shanghaiDate(Date.now())+'T00:00:00+08:00';
    const used=Number(this.db.prepare('SELECT count(*) AS n FROM radar_queue WHERE started>=?').get(new Date(start).toISOString())?.n);
    const recent=this.db.prepare('SELECT * FROM radar_queue ORDER BY queued DESC LIMIT 6').all() as Array<{hash:string;symbol:string;title:string;status:string;ended:string|null}>;
    return {enabled:!!this.db.prepare('SELECT 1 FROM radar_auto').get(),used,limit:3,recent};
  }
  private process(records:Evidence[],enqueue=true){
    if(!records.length)return;
    const dir=this.store.radarDirectory(),withReports=this.store.getSymbolsWithFinancialStatements();
    const edge=this.db.prepare('INSERT OR IGNORE INTO radar_edges VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const archive=this.db.prepare('INSERT OR IGNORE INTO radar_event_financials VALUES(?,?,?,?,?)');
    const decision=this.db.prepare('INSERT OR IGNORE INTO radar_decisions VALUES(?,?,?,?)');
    const auto=enqueue&&this.queue().enabled;
    for(const row of classifyEvidence(records,dir))for(const e of [row.e,...row.copies]){
      decision.run(e.hash,iso(),row.tier,JSON.stringify({reasons:row.reasons,direct:row.direct,sectors:row.sectors,version:rulesVersion}));
      this.db.prepare('UPDATE radar_edges SET valid_until=? WHERE source_url=? AND valid_until IS NULL AND observed_at<?').run(e.available,e.url,e.available);
      if(row.tier==='隔离')continue;
      const add=(predicate:string,object:string,basis:string)=>{
        const key=digest(JSON.stringify([e.hash,e.available,predicate,object,rulesVersion]));
        edge.run(key,e.hash,e.source,e.url,e.source+':'+e.hash,predicate,object,basis,e.published,e.available,e.available,null,rulesVersion);
      };
      const targets=new Set<string>();
      for(const v of row.direct){add(e.issuer?'DISCLOSED_BY':'TITLE_MENTION',v.symbol,e.issuer?'发行人代码':v.name);targets.add(v.symbol)}
      for(const v of row.sectors)add('INDUSTRY_RULE',v.name,v.via);
      const cutoff=eventCutoff(e);
      if(cutoff){
        for(const d of dir)if(withReports.has(d.symbol)&&d.listed<=row.day&&row.sectors.some(s=>s.name===d.industry))targets.add(d.symbol);
        for(const symbol of targets){
          const json=JSON.stringify(this.store.getFinancialStatementsAsKnown(symbol,cutoff));
          archive.run(e.hash,symbol,cutoff,digest(json),json);
        }
      }
      if(auto&&e===row.e&&e.version===1&&row.tier==='重点'&&row.direct.length===1&&e.issuer&&cutoff&&Date.now()-Date.parse(cutoff)<1800000){
        this.db.prepare(`INSERT OR IGNORE INTO radar_queue SELECT ?,?,?,?,'排队',NULL,NULL WHERE NOT EXISTS(SELECT 1 FROM radar_queue WHERE symbol=? AND title=? AND queued>=?)`).run(e.hash,e.issuer,e.title,iso(),e.issuer,e.title,new Date(Date.now()-86400000).toISOString());
      }
    }
  }
  modelBusy(){return this.busy||Date.now()-this.lastCall<15000}
  async analyze(packet:Packet,signal:AbortSignal){
    if(this.modelBusy()||this.label(packet.event.hash)==='NOISE')throw Error();
    this.busy=true;this.lastCall=Date.now();
    try{
      const result=await research(packet,signal);signal.throwIfAborted();
      if(this.stopped)throw Error();
      this.db.exec('BEGIN');
      try{
        const run=this.db.prepare('INSERT INTO radar_reports(packet_key,input,report) VALUES(?,?,?)').run(packet.key,JSON.stringify(packet),JSON.stringify(result));
        if(result.prediction){
          const base=radarForecastBase(this.store,packet.symbol,packet.event,packet.market,result.at);
          if(base)this.db.prepare('INSERT OR IGNORE INTO radar_predictions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),packet.event.hash,packet.symbol,result.model+' / radar-v3',result.at,3,base.date,base.close,...result.prediction.probabilities,packet.key,String(run.lastInsertRowid));
        }
        this.db.exec('COMMIT');return result;
      }catch(err){this.db.exec('ROLLBACK');throw err}
    }finally{this.busy=false}
  }
  async poll(){
    this.collector.poll();
    if(this.modelBusy()||!this.next())return;
    const q=this.queue();if(!q.enabled)return;
    this.db.prepare(`UPDATE radar_queue SET status='过期' WHERE status='排队' AND queued<?`).run(new Date(Date.now()-1800000).toISOString());
    if(q.used>=q.limit)return;
    const job=this.db.prepare(`SELECT * FROM radar_queue WHERE status='排队' ORDER BY queued LIMIT 1`).get() as {hash:string;symbol:string}|undefined;
    if(!job)return;
    let status='已跳过';
    try{
      const {packet,report}=this.detail(job.symbol,job.hash,job.symbol);
      if(report||packet.tier!=='重点'||this.label(job.hash)==='NOISE'||!aiStatus().configured)return;
      this.automatic=new AbortController();
      this.db.prepare(`UPDATE radar_queue SET status='分析中',started=? WHERE hash=?`).run(iso(),job.hash);this.notify();
      await this.analyze(packet,this.automatic.signal);status='完成';
    }catch{status=this.automatic?.signal.aborted?'取消':'失败或证据已变更'}
    finally{
      this.automatic=undefined;
      if(!this.stopped){this.db.prepare('UPDATE radar_queue SET status=?,ended=? WHERE hash=?').run(status,iso(),job.hash);this.notify()}
    }
  }
  private label(hash:string){return this.db.prepare('SELECT label FROM radar_review_labels WHERE event_hash=?').get(hash)?.label as string|undefined}
  private read(symbol:string){
    const start=Date.now();
    const evidence:Evidence[]=[...this.stockSources.read(symbol).news?.data?.items??[]];
    for(const source of sources){
      const records=this.db.prepare(`SELECT evidence FROM radar_items i WHERE source=? AND version=(SELECT max(version) FROM radar_items WHERE source=i.source AND url=i.url) ORDER BY available DESC,json_extract(evidence,'$.published') DESC LIMIT ?`).all(source,feeds[source].limit*2);
      for(const r of records)evidence.push(JSON.parse(String(r.evidence)));
    }
    const versions=new Map<string,SourceItem>();
    for(const r of this.db.prepare('SELECT item FROM versions WHERE symbol=? ORDER BY at DESC LIMIT 300').all(symbol)){
      const v:SourceItem=JSON.parse(String(r.item));
      if(v.provider==='cninfo'&&v.announcementId&&!versions.has(v.announcementId))versions.set(v.announcementId,v);
      if((v.provider==='exa'||v.provider==='searxng')&&!versions.has(v.url)&&publicLink(v.url)){
        versions.set(v.url,v);
        evidence.push({source:v.provider,title:v.title,url:v.url,excerpt:v.excerpt,hash:v.hash,first:v.firstSeenAt,available:v.availableAt,version:v.version,snapshot:v.sourceHash,published:v.publishedAt});
      }
    }
    for(const meta of this.store.getAnnouncements(symbol,40)){
      const a=fromAnnouncement(meta,symbol);if(!a||meta.origin==='SIMULATED'||meta.origin==='UNAVAILABLE')continue;
      const v=versions.get(meta.announcementId);
      evidence.push({source:'cninfo',issuer:symbol,announcementId:a.announcementId,title:a.title,url:a.url,published:a.publishedAt,hash:a.hash,blocked:v?.blocked||!!v&&v.hash!==a.hash,
        first:v?.firstSeenAt??meta.receivedTime,available:v?.availableAt??meta.receivedTime,version:v?.version??1,snapshot:v?.sourceHash??''});
    }
    const dir=this.store.radarDirectory();
    const stamp=digest(JSON.stringify([symbol,shanghaiDate(start),evidence,dir.map(d=>[d.symbol,d.name,d.industry,d.listed])]));
    if(this.cached?.stamp!==stamp){
      const rows=classifyEvidence(evidence,dir,start);
      this.cached={stamp,rows,at:iso(),duration:Date.now()-start,count:evidence.length};
    }
    return {dir,...this.cached};
  }
  state(symbol:string){
    const {dir,rows,at,duration,count}=this.read(symbol);
    const target=dir.find(d=>d.symbol===symbol);

    const health=this.collector.health();
    const cn=this.gateway.state(symbol),last=cn.runs.find(r=>r.provider==='cninfo');
    const cninfo={next:cn.watch?.next,success:cn.lastSync,status:last?.status,error:last?.error};
    const reviews=Object.fromEntries(this.db.prepare('SELECT * FROM radar_review_labels').all().map(r=>[String(r.event_hash),String(r.label)]));
    const sectors=new Set(rows.flatMap(r=>r.sectors.map(s=>s.name)));
    const members=dir.filter(d=>sectors.has(d.industry)).map(({symbol,name,industry,listed})=>({symbol,name,industry,listed}));

    return {symbol,name:target?.name,industry:target?.industry,health,rows,members,at,duration,count,version:rulesVersion,ai:aiStatus(),next:this.next(),busy:this.collector.busy,cooldown:this.collector.cooldown,cninfo,reviews,queue:this.queue()};
  }
  async refreshStock(symbol:string){
    const stock=this.store.getInstrument(symbol);
    if(!stock||stock.industry==='市场基准指数')throw Error();
    await this.stockSources.sync(stock);
  }
  impact(symbol:string){
    const {dir,rows}=this.read(symbol);
    const stock=dir.find(d=>d.symbol===symbol);
    if(!stock)throw Error();
    const now=Date.now();
    const ignored=new Set(this.db.prepare("SELECT event_hash FROM radar_review_labels WHERE label='NOISE'").all().map(r=>String(r.event_hash)));
    const items=impactRows(this.store,rows,stock,ignored,now);
    const health=this.collector.health().map(({source,label,status,success,stage,seconds})=>({source,label,status,success,latest:stage?.latest,error:stage?.error,seconds}));
    return {symbol,name:stock.name,industry:stock.industry,items,health,intraday:researchIntraday(this.store,symbol,now),watching:!!this.next(),at:iso(),...stockCoverage(this.stockSources.read(symbol),now)};
  }
  graph(symbol:string,asOf=iso()){
    const time=new Date(asOf).toISOString();if(time>iso())throw Error();
    const industry=this.store.getInstrument(symbol)?.industry??'';
    return this.db.prepare(`SELECT * FROM radar_edges WHERE object IN (?,?) AND valid_from<=? AND (valid_until IS NULL OR valid_until>?) ORDER BY observed_at DESC LIMIT 250`).all(symbol,industry,time,time);
  }
  prices(){return this.db.prepare('SELECT * FROM radar_industry_prices ORDER BY published DESC,product LIMIT 150').all() as Array<{source_url:string;published:string;group_name:string;product:string;unit:string;price:number;pct:number}>}
  calibration(symbol:string){return readRadarScores(this.store,this.db,symbol)}
  replay(symbol:string){return buildEventStudy(this.store,symbol,this.store.radarDirectory())}
  detail(symbol:string,hash:string,focus:string){
    const start=Date.now();
    const {rows,dir}=this.read(symbol);
    const row=rows.find(r=>r.e.hash===hash);if(!row)throw Error('信息已变更');

    const cutoff=eventCutoff(row.e);
    const archived=this.db.prepare('SELECT statements_json FROM radar_event_financials WHERE event_hash=? AND symbol=? AND as_of=?').get(hash,focus,cutoff);
    const packet=connectSignal(this.store,row,focus,dir,start,archived?JSON.parse(String(archived.statements_json)):undefined);
    const current=financialView(this.store.getFinancialStatementsAsKnown(focus,iso()),shanghaiDate(start));
    const edges=this.db.prepare('SELECT predicate,object,basis,observed_at FROM radar_edges WHERE event_hash=? AND valid_until IS NULL').all(hash) as Array<{predicate:string;object:string;basis:string;observed_at:string}>;
    // A moving price belongs next to the immutable EOD packet, outside its hash.
    return {packet,edges,cutoff,current,intraday:researchIntraday(this.store,focus,start),frozen:!!archived,report:savedAnalysis(this.db,packet.key),duration:Date.now()-start,at:iso()};
  }
}
export type StockImpact=ReturnType<Radar['impact']>;
export type RadarState=ReturnType<Radar['state']>;
export type Detail=ReturnType<Radar['detail']>;
export function registerRadar(app:Express,gateway:DiscoveryGateway,stock:(x:unknown)=>string){
  const radar=new Radar(gateway);
  const events=new EventResearch(gateway,radar);
  const check=setInterval(()=>{
    try{events.poll()}catch{console.warn('跟踪检查失败，请核对本地归档')}
  },5000);
  check.unref();
    const timer=setInterval(()=>void radar.poll().catch(()=>console.warn('Radar: 轮询失败')),1000);timer.unref();
  const endpoint=(fn:(req:Request,res:Response)=>unknown)=>async(req:Request,res:Response)=>{
    res.setHeader('Cache-Control','no-store');
    if(req.method==='POST'&&(!req.is('application/json')||req.get('sec-fetch-site')==='cross-site')){res.sendStatus(403);return}
    try{await fn(req,res)}catch(e){
      const message=e instanceof Error?e.message:'';
      if(!res.headersSent)res.status(400).json({error:/^(请使用公开|检索词超出|检索条件无效|跟踪记录无效|缺少核查|请输入要跟踪|原始记录已变化|跟踪状态无效)/.test(message)?message:'关联无效、记录已变化或本地数据不可用，请刷新核对。'});
    }
  };
  app.get('/api/discovery/search',endpoint((req,res)=>res.json(events.read(stock(req.query.symbol),req.query.q??'',req.query.days??90,Date.now(),req.query as SearchOptions))));
  app.get('/api/discovery/tracking',endpoint((_req,res)=>res.json(events.summary())));
  app.post('/api/discovery/seen',endpoint((req,res)=>res.json(events.acknowledge(stock(req.body.symbol),req.body.id,req.body.hashes))));
  app.post('/api/discovery/track',endpoint((req,res)=>res.json(events.save(stock(req.body.symbol),req.body))));
  app.get('/api/discovery/radar/stock',endpoint((req,res)=>res.json(radar.impact(stock(req.query.symbol)))));
  app.post('/api/discovery/radar/stock',endpoint(async(req,res)=>{
    const symbol=stock(req.body.symbol);
    await radar.refreshStock(symbol);
    res.json(radar.impact(symbol));
  }));
  app.get('/api/discovery/radar/events',endpoint((_req,res)=>radar.subscribe(res)));
  app.get('/api/discovery/radar/prices',endpoint((_req,res)=>res.json(radar.prices())));
  app.post('/api/discovery/radar/auto',endpoint((req,res)=>{
    if(typeof req.body.enabled!=='boolean')throw Error();radar.auto(req.body.enabled);res.json({ok:true});
  }));
  app.get('/api/discovery/radar',endpoint((req,res)=>res.json(radar.state(stock(req.query.symbol)))));
  app.post('/api/discovery/radar/collect',endpoint((_req,res)=>{void radar.collector.refresh();res.status(202).json({accepted:true})}));
  app.post('/api/discovery/radar/watch',endpoint((req,res)=>{
    if(typeof req.body.enabled!=='boolean')throw Error();radar.watch(req.body.enabled);res.json({next:radar.next()});
  }));
  const detail=(q:Record<string,unknown>)=>radar.detail(stock(q.symbol),String(q.hash),stock(q.focus));
  app.get('/api/discovery/radar/graph',endpoint((req,res)=>res.json({edges:radar.graph(stock(req.query.symbol),req.query.asOf?String(req.query.asOf):undefined)})));
  app.get('/api/discovery/radar/calibration',endpoint((req,res)=>res.json(radar.calibration(stock(req.query.symbol)))));
  app.get('/api/discovery/radar/replay',endpoint((req,res)=>res.json(radar.replay(stock(req.query.symbol)))));
  app.post('/api/discovery/radar/review',endpoint((req,res)=>{if(!['KEEP','NOISE','UNVERIFIED'].includes(req.body.label)||typeof req.body.hash!=='string')throw Error();const row=radar.state(stock(req.body.symbol)).rows.find(e=>e.e.hash===req.body.hash);if(!row)throw Error();radar.db.prepare(`INSERT INTO radar_review_labels VALUES(?,?,?,?) ON CONFLICT(event_hash) DO UPDATE SET label=excluded.label,note=excluded.note,updated_at=excluded.updated_at`).run(req.body.hash,req.body.label,String(req.body.note??'').slice(0,240),iso());res.json({ok:true})}));
  app.get('/api/discovery/radar/detail',endpoint((req,res)=>res.json(detail(req.query))));
  app.post('/api/discovery/radar/analyze',endpoint(async(req,res)=>{
    if(!aiStatus().configured){res.status(503).json({error:'DeepSeek 未配置，未调用模型'});return}
    const {packet,report}=detail(req.body);
    if(packet.key!==req.body.key){res.status(409).json({error:'证据快照已变化，请重新载入'});return}
    if(report){res.json(report);return}
    if(radar.modelBusy()){res.status(429).json({error:'模型繁忙，请稍后再试'});return}
    const controller=new AbortController();res.on('close',()=>controller.abort());
    try{
      const result=await radar.analyze(packet,controller.signal);
      if(!controller.signal.aborted)res.json(result);
    }catch{res.status(502).json({error:'DeepSeek 调用失败或内容未通过证据编号与安全校验，未生成报告'})}
  }));
  return Object.assign(()=>{clearInterval(timer);clearInterval(check);radar.stop()},{brief:async(symbol:string)=>{
    try{await radar.refreshStock(symbol)}catch{ /* Keep independently verified public sources available. */ }
    return publicBrief(radar.impact(symbol));
  }});
}
