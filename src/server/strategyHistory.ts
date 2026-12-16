import type {Express} from 'express';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import type {LabConfig,LabResult} from '../core/strategyLab.ts';
import {gzipSync,gunzipSync} from 'node:zlib';
import {parseTushareTable,type TushareTableResponse} from '../core/tushareClient.ts';
import {DAILY_FIELDS,parseTushareDailyTableByDate,requireMarketClient} from './marketDailyTables.ts';
import {completedDay} from './relayHistory.ts';
import type {InvestmentStore} from './storage.ts';

export type LabPrice={symbol:string;open:number;high:number;low:number;close:number;preClose:number;volumeLots:number;amountCny:number;upper:number|null;lower:number|null};
export type LabDay={date:string;rows:LabPrice[];benchmark:{open:number;close:number;preClose:number}|null};
export type LabListing={symbol:string;name:string;industry:string;listed:string};
const stamp=()=>new Date().toISOString();
const digest=(x:Uint8Array)=>createHash('sha256').update(x).digest('hex');
const compact=(s:string)=>s.replaceAll('-','');
const options={maxRetries:1,timeoutMs:18000};

export function strategySessions(store:Pick<InvestmentStore,'getTradingCalendarDay'>,count:number,cutoff=completedDay()){
  const dates:string[]=[];
  for(let t=Date.parse(cutoff);dates.length<count&&Number.isFinite(t);t-=86400000){
    const date=new Date(t).toISOString().slice(0,10);
    const day=store.getTradingCalendarDay(date);
    if(!day)break;
    if(day.isOpen)dates.push(date);
  }
  return dates.reverse();
}
export function mergeDay(date:string,daily:TushareTableResponse,prices:TushareTableResponse,minimum=4000){
  const rows=parseTushareDailyTableByDate(daily,date);
  if(daily.data?.has_more||rows.length!==daily.data?.items.length||rows.length<minimum)throw Error('日线缺失、截断或不完整');
  if(prices.code!==0||!prices.data||prices.data.has_more)throw Error('涨跌停价缺失或截断');
  const limits=new Map<string,{upper:number;lower:number}>();
  const seen=new Set<string>();
  for(const r of parseTushareTable(prices)){
    const symbol=String(r.ts_code);
    if(!/^\d{6}\.(SH|SZ|BJ)$/.test(symbol))continue;
    if(seen.has(symbol)||String(r.trade_date)!==compact(date))throw Error('涨跌停价重复或日期错误');
    seen.add(symbol);
    const upper=Number(r.up_limit),lower=Number(r.down_limit);
    if(Number.isFinite(upper)&&upper>lower&&lower>0)limits.set(symbol,{upper,lower});
  }
  const merged:LabPrice[]=rows.map(({symbol,open,high,low,close,preClose,volumeLots,amountCny})=>({
    symbol,open,high,low,close,preClose,volumeLots,amountCny,...(limits.get(symbol)??{upper:null,lower:null}),
  }));
  const covered=merged.filter(r=>r.upper!=null).length;
  if(covered<rows.length*.9)throw Error('有效涨跌停价覆盖不足九成');
  return {merged,covered};
}
export function createStudyDb(path:string){
  const db=new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL;PRAGMA busy_timeout=3000;CREATE TABLE IF NOT EXISTS sessions(day TEXT PRIMARY KEY,received TEXT,n INTEGER,covered INTEGER,hash TEXT,body BLOB);CREATE TABLE IF NOT EXISTS benchmark(day TEXT PRIMARY KEY,received TEXT,open REAL,close REAL,preClose REAL);');
  return db;
}
export function loadStudyDay(db:DatabaseSync,day:string):LabDay{
  const r=db.prepare('SELECT hash,body FROM sessions WHERE day=?').get(day) as {hash:string;body:Uint8Array}|undefined;
  if(!r||digest(r.body)!==r.hash)throw Error('截面缺失或校验失败');
  const stored=JSON.parse(gunzipSync(r.body).toString()) as {date:string;rows:LabPrice[]};
  if(stored.date!==day)throw Error('日期异常');
  const benchmark=(db.prepare('SELECT open,close,preClose FROM benchmark WHERE day=?').get(day)??null) as LabDay['benchmark'];
  return {...stored,benchmark};
}
export function registerStrategyHistory(app:Express,store:InvestmentStore,path:string){
  const db=createStudyDb(path);
  let busy=false,stopping=false,phase='就绪',goal=0,done=0,failures:string[]=[];
  const status=()=>{
    const rows=db.prepare('SELECT s.day,s.n,s.covered,s.received,b.day AS idx FROM sessions s LEFT JOIN benchmark b ON b.day=s.day ORDER BY s.day').all();
    const days=strategySessions(store,260);
    const seen=new Set(rows.map(r=>String(r.day)));
    const missing=days.filter(d=>!seen.has(d));
    const available=days.slice(days.indexOf(missing.at(-1)??'')+1);
    return {busy,stopping,phase,goal,done,failures,days:available,total:rows.length,latest:days.at(-1),calendar:days.length,
      missing,received:rows.at(-1)?.received,benchmark:rows.filter(r=>r.idx).length};
  };
  async function sync(dates:string[]){
    let stage='沪深 300';
    try{
      const client=requireMarketClient();
      phase='核对沪深 300';
      const {table}=await client.callApi('index_daily',{ts_code:'000300.SH',start_date:compact(dates[0]),end_date:compact(dates.at(-1)!)},
        'ts_code,trade_date,open,close,pre_close',options);
      if(table.data?.has_more||!table.data?.items?.length)throw Error();
      const indices=new Map<string,{open:number;close:number;preClose:number}>();
      for(const r of parseTushareTable(table)){
        const date=String(r.trade_date);
        const [open,close,preClose]=[r.open,r.close,r.pre_close].map(Number);
        if(r.ts_code!=='000300.SH'||indices.has(date)||![open,close,preClose].every(x=>Number.isFinite(x)&&x>0))throw Error();
        indices.set(date,{open,close,preClose});
      }
      const write=db.prepare('INSERT OR IGNORE INTO benchmark VALUES(?,?,?,?,?)');
      for(const date of dates){
        const row=indices.get(compact(date));
        if(row)write.run(date,stamp(),row.open,row.close,row.preClose);
      }
      let consecutive=0;
      for(const date of dates.slice().reverse()){
        if(stopping)break;
        if(db.prepare('SELECT 1 FROM sessions WHERE day=?').get(date)){done++;continue}
        try{
          const params={trade_date:compact(date)};
          stage='日线';phase=date+' · '+stage;
          const daily=await client.callApi('daily',params,DAILY_FIELDS,options);
          if(stopping)break;
          stage='涨跌停价';phase=date+' · '+stage;
          const prices=await client.callApi('stk_limit',params,'trade_date,ts_code,up_limit,down_limit',options);
          stage='截面校验';
          const {merged,covered}=mergeDay(date,daily.table,prices.table);
          const body=gzipSync(JSON.stringify({date,rows:merged}),{level:2});
          db.prepare('INSERT OR IGNORE INTO sessions VALUES(?,?,?,?,?,?)').run(date,stamp(),merged.length,covered,digest(body),body);
          consecutive=0;
        }catch(e){
          const why=stage==='截面校验'&&e instanceof Error?e.message:/授权|权限|积分/.test(String(e))?'权限不足':'未成功';
          failures.push(date+' '+stage+' · '+why);
          if(++consecutive>=3||why==='权限不足')break;
        }
        done++;
      }
      phase=stopping?'已中止':failures.length?'部分缺失':'同步完成';
    }catch{failures.push(stage+' 请求失败，核对授权或连接');phase='同步失败'}
    finally{busy=false;stopping=false}
  }
  app.get('/api/strategy/history',(_req,res)=>{res.set('Cache-Control','no-store').json(status())});
  app.post('/api/strategy/history',(req,res)=>{
    if(req.body?.action==='stop'){if(busy)stopping=true;res.json(status());return}
    if(busy){res.status(409).json({error:'历史同步中'});return}
    const count=req.body?.sessions;
    if(![5,60,130,260].includes(count)){res.status(400).json({error:'历史范围无效'});return}
    const days=strategySessions(store,count);
    if(!days.length){res.status(409).json({error:'缺少交易日历'});return}
    busy=true;failures=[];done=0;goal=days.length;
    void sync(days);
    res.status(202).json(status());
  });
  let active:Worker|undefined;
  app.post('/api/strategy/run',async(req,res)=>{
    const {hold,cost,sellExtra,window}=req.body??{};
    if(![1,3,5].includes(hold)||![60,130,260].includes(window)||
       ![cost,sellExtra].every(n=>Number.isFinite(n)&&n>=0&&n<=100)){
      res.status(400).json({error:'持有期、成本或历史长度无效'});return;
    }
    if(active){res.status(409).json({error:'另一组回测正在运行'});return}
    const dates=status().days.slice(-window);
    if(dates.length<30){res.status(409).json({error:'截至最近收盘日的连续截面不足 30 日，请补取历史'});return}
    const listings=store.radarDirectory().map(({symbol,name,industry,listed})=>({symbol,name,industry,listed}));
    if(!listings.length){res.status(409).json({error:'证券目录缺失'});return}
    const config:LabConfig={hold,cost,sellExtra,window};
    const worker=new Worker(new URL('./strategyLabWorker.ts',import.meta.url),{workerData:{dates,listings,config,path}});
    active=worker;
    const timer=setTimeout(()=>void worker.terminate(),90000);
    res.once('close',()=>{if(!res.writableEnded)void worker.terminate()});
    try{
      const result=await new Promise<LabResult>((resolve,reject)=>{
        worker.once('message',resolve);worker.once('error',reject);worker.once('exit',()=>reject(Error('计算已退出')));
      });
      if(!res.destroyed)res.set('Cache-Control','no-store').json(result);
    }catch{
      if(!res.destroyed)res.status(503).json({error:'回测未完成，请检查截面完整性或重试'});
    }finally{clearTimeout(timer);active=undefined}
  });
  return {db,status};
}
