import {DatabaseSync} from 'node:sqlite';
import type {Express} from 'express';
import {parseAShareSymbol} from '../core/ashareRules.ts';
import {BROAD_INDEX_CATALOG} from '../core/marketSectorEngine.ts';
import {liveLoader,liveSession,summarizeLive,type Batch,type Quote,type LivePacket} from './liveMarket.ts';
import {fetchTushareDailyBars,getTushareClient,syncTushareStockDirectory,syncTushareTradeCalendar} from './tushareService.ts';
import {syncMarketSectorStructure} from './marketSectorService.ts';
import type {InvestmentStore} from './storage.ts';

const period=10000;
const expectedIndices=BROAD_INDEX_CATALOG.length;
type Session=ReturnType<typeof liveSession>;
type View={session:Session;rows:Map<string,Quote>;indices:Quote[];latest:string|null;oldest:string|null;board?:ReturnType<typeof summarizeLive>};
const reference=(s:Session)=>Date.parse(s.day+'T'+s.reference+'+08:00');
function distribution(quotes:Iterable<Quote>,ref:number){
  const times=Array.from(quotes,q=>q.eventTime).sort();
  const age=(p:number)=>{
    const time=times[times.length-1-Math.floor(times.length*p)];
    return time?Math.max(0,Math.floor((ref-Date.parse(time))/1000)):null;
  };
  return {valid:times.length,oldest:times[0]??null,latest:times.at(-1)??null,
    lagSeconds:age(0),medianLag:age(.5),p95Lag:age(.95)};
}

// One writer per workstation. The journal is evidence only. On restart, wait for
// a newly validated batch instead of trusting prices read back from disk.
export class MarketFeed {
  private timer?:ReturnType<typeof setTimeout>;
  private stopped=true;
  private busy=false;
  private maintenance=false;
  private nextMaintenance=0;
  private lastDirectory='';
  private lastCalendar='';
  private checkedClose='';
  private readonly retries=new Map<string,number>();
  private nextClose=0;
  private closedIssues?:string;
  private maintenanceError?:string;
  private journalError?:string;
  private seq=0;
  private attempts=0;
  private receivedAt:string|null=null;
  private latest:string|null=null;
  private batch?:Batch;
  private watermark=new Map<string,Quote>();
  private cache?:{key:string;view:View};
  private readonly journal:DatabaseSync;
  private readonly load:()=>Promise<Batch>;
  constructor(private store:InvestmentStore,path:string,private clock=()=>new Date(),loader?:()=>Promise<Batch>){
    const read=liveLoader(store,getTushareClient,clock);
    this.load=loader??(()=>read([]));
    const db=this.journal=new DatabaseSync(path);
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=500;
      CREATE TABLE IF NOT EXISTS batches(seq INTEGER PRIMARY KEY,at TEXT NOT NULL,state TEXT NOT NULL,
        latest TEXT,oldest TEXT,valid INTEGER,total INTEGER,indices INTEGER,lag_seconds INTEGER,error TEXT);
      CREATE TABLE IF NOT EXISTS source_batches(seq INTEGER NOT NULL,source TEXT NOT NULL,
        detail TEXT NOT NULL,PRIMARY KEY(seq,source));
      CREATE TABLE IF NOT EXISTS maintenance(task TEXT PRIMARY KEY,day TEXT,at TEXT,rows INTEGER,status TEXT);
      CREATE TABLE IF NOT EXISTS samples(seq INTEGER PRIMARY KEY,quotes TEXT NOT NULL);`);
    this.seq=Number(db.prepare('SELECT MAX(seq) n FROM batches').get()?.n??0);
  }

  // Check freshness again on every read, including during a stalled request,
  // after system sleep, across lunch, and across a trading-day boundary.
  private view(now:Date):View{
    const session=liveSession(this.store,now);
    const key=[session.day,session.phase,session.reference,session.active,session.quiet].join('/');
    if(this.cache?.key===key)return this.cache.view;
    const v:View={session,rows:new Map(),indices:[],latest:null,oldest:null};
    if(session.active&&this.batch?.session.day===session.day){
      const ref=reference(session);
      const valid=(q:Quote)=>q.eventTime.startsWith(session.day+'T')&&Date.parse(q.receivedTime)<=+now&&
        ref-Date.parse(q.eventTime)<=90000;
      for(const q of this.batch.stocks??[]){
        if(!valid(q))continue;
        v.rows.set(q.symbol,q);
        if(!v.oldest||q.eventTime<v.oldest)v.oldest=q.eventTime;
        if(!v.latest||q.eventTime>v.latest)v.latest=q.eventTime;
      }
      v.indices=this.batch.quotes.filter(valid);
    }
    this.cache={key,view:v};
    return v;
  }
  current(){
    const v=this.view(this.clock());
    // A missing calendar must not silently reopen access to arbitrary old prices.
    return v.session.active||v.session.error?v.rows:undefined;
  }
  status(now=this.clock()){
    const v=this.view(now),{session,rows,indices,oldest}=v;
    const total=this.batch?.session.day===session.day?this.batch.industries?.size??0:0;
    const latest=v.latest??(this.latest?.startsWith(session.day)?this.latest:null);
    const referenceAt=reference(session);
    const stocks=distribution(rows.values(),referenceAt);
    const {medianLag,p95Lag}=stocks;
    const lagSeconds=latest?Math.max(0,Math.floor((reference(session)-Date.parse(latest))/1000)):null;
    const error=session.error??(session.active?(this.batch?.error??(!rows.size?'Tushare rt_k · 等待有效盘中报价':
      rows.size<total*.9?'Tushare rt_k · 有效范围不足目录九成，暂停全市场统计':undefined)):undefined);
    const missing=indices.length?BROAD_INDEX_CATALOG.filter(item=>!indices.some(q=>q.symbol===item.symbol)):[];
    const indexError=session.active?(this.batch?.indexError??(!indices.length?'Tushare rt_idx_k · 暂无有效指数':
      missing.length?'Tushare rt_idx_k · 缺少 '+missing.map(i=>i.name+' '+i.symbol).join('、'):undefined)):undefined;
    const state=session.error?'UNAVAILABLE':!session.active?'CLOSED':!rows.size?latest?'STALE':'UNAVAILABLE':
      session.phase==='午间休市'?'BREAK':rows.size<total*.9||indexError?'PARTIAL':'LIVE';
    const maintenance=this.journal.prepare('SELECT task,day,at,rows,status FROM maintenance ORDER BY task').all();
    // Re-evaluate at read time. A failed source never inherits the last good batch's time or lag.
    const batch=this.batch;
    const sources=session.active&&batch?.session.day===session.day?{
      rt_k:{...batch.traces?.rt_k,...stocks,expected:total,error},
      rt_idx_k:{...batch.traces?.rt_idx_k,...distribution(indices,referenceAt),expected:expectedIndices,error:indexError},
    }:undefined;
    return {state,session,maintenance,latest,oldest,receivedAt:this.receivedAt,valid:rows.size,total,indices:indices.length,
      expectedIndices,lagSeconds,medianLag,p95Lag,seq:this.seq,intervalMs:period,error,indexError,sources,
      maintenanceError:this.journalError??this.maintenanceError??this.closedIssues,closeDay:this.store.latestCloseDay()};
  }
  read(symbols:string[]):LivePacket {
    const now=this.clock();
    const v=this.view(now),{rows,session,indices}=v;
    if(!session.active)return {session,quotes:[],error:session.error,
      closing:symbols.length===1&&!session.error?this.store.closingHeader(symbols[0],this.clock()):undefined};
    if(symbols.length){
      const quotes=symbols.flatMap(s=>rows.get(s)??[]);
      return {session,quotes,error:quotes.length?undefined:this.batch?.error??'Tushare rt_k · 该证券暂无有效报价'};
    }
    const status=this.status(now);
    if(status.error)return {session,quotes:indices,indexError:status.indexError,error:status.error};
    v.board??=summarizeLive([...rows.values()],this.batch!.industries!);
    return {session,quotes:indices,board:v.board,indexError:status.indexError};
  }
  private record(now:Date){
    const db=this.journal,s=this.status(now);
    try{
      db.exec('BEGIN IMMEDIATE');
      db.prepare('INSERT INTO batches VALUES(?,?,?,?,?,?,?,?,?,?)').run(this.seq,now.toISOString(),s.state,
        s.latest,s.oldest,s.valid,s.total,s.indices,s.lagSeconds,s.error??s.indexError??null);
      if(s.sources){
        const insert=db.prepare('INSERT INTO source_batches(seq,source,detail) VALUES(?,?,?)');
        for(const [name,detail] of Object.entries(s.sources))insert.run(this.seq,name,JSON.stringify(detail));
      }
      if(s.valid){
        const sample=[...this.view(now).rows.values()].map(q=>[q.symbol,q.eventTime,q.lastPrice,q.prevClose,q.volumeLots,q.turnoverCny]);
        db.prepare('INSERT INTO samples VALUES(?,?)').run(this.seq,JSON.stringify(sample));
        db.exec('DELETE FROM samples WHERE seq NOT IN (SELECT seq FROM samples ORDER BY seq DESC LIMIT 3)');
      }
      db.prepare('DELETE FROM batches WHERE seq<=?').run(this.seq-20000);
      db.prepare('DELETE FROM source_batches WHERE seq<=?').run(this.seq-20000);
      db.exec('COMMIT');
      this.journalError=undefined;
    }catch{
      if(db.isTransaction)db.exec('ROLLBACK');
      this.journalError='行情采集记录写入失败';
    }
  }
  async collect(){
    if(this.busy)return;
    const session=liveSession(this.store,this.clock());
    if(!session.active)return;
    this.busy=true;
    try{
      const batch=await this.load().catch(():Batch=>({session,quotes:[],error:'Tushare rt_k · 采集异常'}));
      const now=this.clock();
      if(this.batch?.session.day!==batch.session.day){this.watermark.clear();this.latest=null;this.receivedAt=null}
      const advance=(q:Quote)=>{
        const last=this.watermark.get(q.symbol);
        if(last&&(q.eventTime<last.eventTime||q.prevClose!==last.prevClose||
          q.volumeLots!<last.volumeLots!||q.turnoverCny<last.turnoverCny))return false;
        this.watermark.set(q.symbol,q);
        return true;
      };
      this.batch={...batch,stocks:batch.stocks?.filter(advance),quotes:batch.quotes.filter(advance)};
      this.seq++;
      this.cache=undefined;
      const view=this.view(now);
      if(view.latest){this.latest=view.latest;this.receivedAt=baseTime(view.rows);this.attempts=0}
      else this.attempts++;
      this.record(now);
    }finally{this.busy=false}
  }
  // Slow reference-table jobs have a separate cadence. They must never block the next poll.
  private async maintain(now:Date){
    if(this.maintenance||+now<this.nextMaintenance)return;
    this.maintenance=true;
    this.nextMaintenance=+now+60000;
    try{
      if(!getTushareClient().isConfigured())throw Error('Tushare 未配置');
      const s=liveSession(this.store,now);
      const issues:string[]=[];
      const note=(task:string,day:string,rows:number,status='OK')=>{
        this.journal.prepare('INSERT OR REPLACE INTO maintenance VALUES(?,?,?,?,?)').run(task,day,this.clock().toISOString(),rows,status);
      };
      const jobs:Promise<void>[]=[];
      // Refresh a second time before the open so late stock_basic releases are picked up.
      const directoryKey=s.day+(s.reference>='09:15:00'?'/open':'/early');
      if(s.error||this.lastCalendar!==s.day){
        jobs.push(syncTushareTradeCalendar(this.store).then(r=>{
          if(liveSession(this.store,this.clock()).error)throw Error();
          note('trade_cal',s.day,r.savedCount);
          this.lastCalendar=s.day;
        }).catch(()=>{issues.push('trade_cal 交易日历更新失败')}));
      }
      if(this.lastDirectory!==directoryKey){
        jobs.push(syncTushareStockDirectory(this.store).then(r=>{
          note('stock_basic',s.day,r.syncedCount);
          this.lastDirectory=directoryKey;
        }).catch(()=>{issues.push('stock_basic 证券目录更新失败')}));
      }
      await Promise.all(jobs);
      const current=this.clock(),expected=this.store.expectedCloseDay(current);
      // Don't re-download the same five sessions and eight indices on every restart.
      // Incomplete, failed and out-of-date closes are always eligible for repair.
      if(expected&&this.checkedClose!==expected&&!this.nextClose){
        const persisted=this.journal.prepare("SELECT status FROM maintenance WHERE task='daily' AND day=?").get(expected);
        const board=this.store.getLatestMarketSectorSnapshot();
        if(persisted?.status==='EOD'&&board?.tradeDate===expected&&
            (board as {dataStatus?:string}).dataStatus==='EOD')this.checkedClose=expected;
      }
      if(!liveSession(this.store,current).active&&expected&&
          (this.store.latestCloseDay()!==expected||this.checkedClose!==expected)&&+current>=this.nextClose){
        const board=await syncMarketSectorStructure(this.store);
        const valid=board.tradeDate===expected&&this.store.latestCloseDay()===expected&&!['UNAVAILABLE','STALE'].includes(board.dataStatus);
        note('daily',expected,valid?board.marketBreadth.universeCount:0,board.dataStatus);
        if(!valid){
          this.closedIssues='daily · 等待 '+expected+' 完整收盘数据';
          this.nextClose=+current+300000;
        }else{
          this.closedIssues=board.dataIssues.length?'收盘截面 · '+board.dataIssues.slice(0,2).join('，'):undefined;
          if(!this.closedIssues||s.reference<'09:15:00'||new Date(+current+8*3600000).getUTCHours()>=20)
            this.checkedClose=expected;
          else this.nextClose=+current+1800000;
        }
      }
      if(expected&&this.store.latestCloseDay()===expected&&!liveSession(this.store,this.clock()).active){
        const pending=this.store.pendingAdjusted(expected);
        // Cap work per pass. Slow research requests have no access to live priority slots.
        const queue=pending.filter(r=>(this.retries.get(r.symbol)??0)<=+this.clock()).slice(0,24);
        for(let i=0;i<queue.length;i+=2){
          if(this.stopped||liveSession(this.store,this.clock()).active||this.store.expectedCloseDay(this.clock())!==expected)break;
          await Promise.all(queue.slice(i,i+2).map(async row=>{
            const days=row.first?Math.ceil((Date.parse(expected)-Date.parse(row.first))/86400000)+2:240;
            try{
              await fetchTushareDailyBars(this.store,row.symbol,'QFQ',Math.max(240,days),{day:expected,price:row.close});
              this.retries.delete(row.symbol);
            }catch{this.retries.set(row.symbol,+this.clock()+300000)}
          }));
        }
        const remaining=this.store.pendingAdjusted(expected).length;
        note('qfq_pending',expected,remaining,remaining?'INCOMPLETE':'OK');
        if(remaining)issues.push('研究前复权待补齐 '+remaining+' 只');
      }
      this.maintenanceError=issues.join('，')||undefined;
      if(issues.some(s=>!s.includes('前复权')))this.nextMaintenance=+now+300000;
    }catch(e){
      this.maintenanceError=String(e).includes('未配置')?'Tushare 未配置':'行情维护失败，等待重试';
      this.nextMaintenance=+now+300000;
    }finally{this.maintenance=false}
  }
  start(){
    if(!this.stopped)return;
    this.stopped=false;
    const run=async()=>{
      const start=this.clock();
      let delay=period;
      try{
        const s=liveSession(this.store,start);
        void this.maintain(start);
        if(s.active){
          if(!s.quiet||!this.view(start).rows.size)await this.collect();
          delay=Math.min(60000,period*2**Math.min(this.attempts,3));
        }
      }catch{this.maintenanceError='行情调度异常，自动重试'}
      finally{
        if(!this.stopped)this.timer=setTimeout(run,Math.max(1000,delay-(+this.clock()-+start)));
      }
    };
    void run();
  }
  stop(){
    this.stopped=true;
    clearTimeout(this.timer);
  }
}
function baseTime(rows:Map<string,Quote>){
  return rows.values().next().value?.receivedTime??null;
}

export function registerLiveMarket(app:Express,store:InvestmentStore,path:string){
  const feed=new MarketFeed(store,path);
  store.attachMarketFeed(()=>feed.current(),()=>feed.read([]));
  app.get('/api/market/feed/status',(_req,res)=>{res.set('Cache-Control','no-store').json(feed.status())});
  app.get('/api/terminal/live',(req,res)=>{
    res.set('Cache-Control','no-store');
    const symbols=typeof req.query.symbols==='string'?req.query.symbols.split(','):[];
    try{
      if(req.query.board!=='1'&&(!symbols.length||symbols.length>150||symbols.some(s=>parseAShareSymbol(s).symbol!==s)))throw Error();
    }catch{res.status(400).json({error:'证券代码无效'});return}
    res.json(feed.read(req.query.board==='1'?[]:[...new Set(symbols)]));
  });
  return feed;
}
