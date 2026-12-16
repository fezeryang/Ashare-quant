import type { DatabaseSync } from 'node:sqlite';
import { digest } from './intelligenceGatewaySources.ts';
import { feeds, fetchIndex, type Feed, type Evidence } from './radarSources.ts';

export const intervals:Record<Feed,number>={gov:600,ndrc:600,sina:15,yicai:60,eastmoney:120,szse:60,sse:180,pbc:300,nbs:300};
const sources=Object.keys(intervals) as Feed[];
const iso=(ms=Date.now())=>new Date(ms).toISOString();
type Stage={source:Feed;note?:string;start:string;end:string;ms:number;error?:string;count?:number;added?:number;scanned?:number;latest?:string;size?:number;snapshot?:string;next?:string;failures?:number;analysisMs?:number;lagSeconds?:number;lastNew?:string};
export function delaySeconds(source:Feed,failures:number,error?:string){
  return Math.min(3600,Math.max(/^HTTP (403|429)/.test(error??'')?900:0,intervals[source]*2**Math.min(8,failures)));
}
export class RadarCollector {
  private running=new Map<Feed,AbortController>();
  private history=new Map<Feed,Stage>();
  private enabled=false;
  private manual=0;
  constructor(private db:DatabaseSync,private process:(records:Evidence[])=>void,private notify:()=>void,private fetcher=fetchIndex){
    db.exec(`CREATE TABLE IF NOT EXISTS radar_industry_prices(source_url TEXT NOT NULL,published TEXT NOT NULL,group_name TEXT NOT NULL,product TEXT NOT NULL,unit TEXT NOT NULL,price REAL NOT NULL,delta REAL NOT NULL,pct REAL NOT NULL,hash TEXT NOT NULL,PRIMARY KEY(source_url,product));
      CREATE INDEX IF NOT EXISTS radar_recent ON radar_items(source,available DESC);
      CREATE TABLE IF NOT EXISTS radar_cycles(id INTEGER PRIMARY KEY,source TEXT NOT NULL,stage TEXT NOT NULL);`);
    for(const r of db.prepare('SELECT source,stage FROM radar_batches').all())this.history.set(r.source as Feed,JSON.parse(String(r.stage)));
    this.enabled=!!db.prepare('SELECT 1 FROM radar_monitor WHERE id=1').get();
  }
  get busy(){return !!this.running.size}
  get cooldown(){return Math.max(0,Math.ceil((this.manual-Date.now())/1000))}
  private due(s:Feed){const prev=this.history.get(s);return prev?.next?Date.parse(prev.next):0}
  next(){return this.enabled?iso(Math.max(Date.now(),Math.min(...sources.map(s=>this.due(s))))):null}
  stop(){for(const c of this.running.values())c.abort()}
  watch(on:boolean){
    this.enabled=on;
    if(on)this.db.prepare('INSERT OR IGNORE INTO radar_monitor VALUES(1,?)').run(iso());
    else{this.db.exec('DELETE FROM radar_monitor WHERE id=1');this.stop()}
    this.poll();this.notify();
  }
  poll(){if(this.enabled)void this.refresh(false)}
  async refresh(manual=true){
    if(manual&&this.cooldown)return;
    if(manual)this.manual=Date.now()+15000;
    await Promise.all(sources.map(async source=>{
      const prev=this.history.get(source);
      if(this.running.has(source)||this.due(source)>Date.now()&&(!manual||prev?.error||Date.now()-Date.parse(prev!.end)<15000))return;
      const c=new AbortController();this.running.set(source,c);
      try{await this.collect(source,c.signal,prev)}
      catch{if(!c.signal.aborted)this.history.set(source,{source,start:iso(),end:iso(),ms:0,error:'本地批次写入失败',next:iso(Date.now()+60000)})}
      finally{this.running.delete(source);if(!c.signal.aborted)this.notify()}
    }));
  }
  private async collect(source:Feed,signal:AbortSignal,prev?:Stage){
    const stage:Stage={source,start:iso(),end:'',ms:0,lastNew:prev?.lastNew};
    try{
      const {items,snapshot,note,prices,size,scanned}=await this.fetcher(source,signal);
      if(signal.aborted)return;
      const available=iso(),records:Evidence[]=[];
      const find=this.db.prepare('SELECT evidence FROM radar_items WHERE source=? AND url=? ORDER BY version DESC LIMIT 1');
      const put=this.db.prepare('INSERT INTO radar_items VALUES(?,?,?,?,?,?)');
      this.db.exec('BEGIN IMMEDIATE');
      try{
        for(const row of items){
          const prior=find.get(source,row.url);
          const old:Evidence|undefined=prior?JSON.parse(String(prior.evidence)):undefined;
          const hash=digest(JSON.stringify({...row,articleHash:undefined}));
          if(old?.hash===hash||old?.title===row.title&&old.articleHash&&!row.articleHash)continue;
          const record:Evidence={...row,hash,first:old?.first??available,available,version:(old?.version??0)+1,snapshot};
          put.run(source,row.url,record.version,hash,available,JSON.stringify(record));records.push(record);
        }
        const putPrice=this.db.prepare('INSERT OR REPLACE INTO radar_industry_prices VALUES(?,?,?,?,?,?,?,?,?)');
        for(const r of prices)for(const p of r.points)putPrice.run(r.url,r.published,p.group,p.product,p.unit,p.price,p.delta,p.pct,r.hash);
        if(records.length)this.process(records);
        this.db.exec('COMMIT');
      }catch(e){this.db.exec('ROLLBACK');throw e}
      const latest=items.find(r=>r.published)?.published??undefined;
      const first=records.find(r=>r.version===1&&r.published===latest);
      Object.assign(stage,{size,note,snapshot,scanned,count:items.length,added:records.length,latest,analysisMs:Date.now()-Date.parse(available),lastNew:records.length?available:prev?.lastNew,
        lagSeconds:latest&&latest.length>10&&first&&source!=='eastmoney'?Math.round((Date.parse(first.first)-Date.parse(latest))/1000):latest===prev?.latest?prev?.lagSeconds:undefined});
    }catch(e){
      if(signal.aborted)return;
      const msg=e instanceof Error?e.message:'';
      stage.error=/^(HTTP \d+|未解析出|响应超过)/.test(msg)?msg:'网络、解析或本地分析失败';stage.failures=(prev?.failures??0)+1;
    }
    stage.end=iso();stage.ms=Date.parse(stage.end)-Date.parse(stage.start);
    stage.next=iso(Date.now()+delaySeconds(source,stage.failures??0,stage.error)*1000);
    const json=JSON.stringify(stage);
    this.db.prepare(`INSERT INTO radar_batches VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET stage=excluded.stage,success=coalesce(excluded.success,radar_batches.success)`).run(source,json,stage.error?null:stage.end);
    const {lastInsertRowid}=this.db.prepare('INSERT INTO radar_cycles(source,stage) VALUES(?,?)').run(source,json);
    this.db.prepare('DELETE FROM radar_cycles WHERE id<=?').run(Number(lastInsertRowid)-5000);
    this.history.set(source,stage);
  }
  health(){return sources.map(source=>{
    const stage=this.history.get(source),seconds=intervals[source];
    const success=this.db.prepare('SELECT success FROM radar_batches WHERE source=?').get(source)?.success as string|undefined;
    const stale=stage&&(Date.now()-Date.parse(stage.end)>seconds*3000||stage.latest&&Date.now()-Date.parse(stage.latest)>(source==='sina'?900000:feeds[source].days*86400000));
    return {source,label:feeds[source].label,seconds,stage,success,next:this.enabled?stage?.next:null,status:this.running.has(source)?'采集中':!stage?'未采集':stage.error?'UNAVAILABLE':stale?'STALE':!stage.latest?'时间未知':'已采集'};
  })}
}
