import type {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {getShanghaiParts} from '../core/calendar.ts';
import {parseTushareTable} from '../core/tushareClient.ts';
import {summarize,round,type Tick,type Book,type Pulse} from '../core/leaderPulse.ts';
import type {MarketDailyRow} from '../core/shortTermLeaderEngine.ts';
import {completedSessions,DAILY_FIELDS,numeric,parseTushareDailyTableByDate,requireMarketClient} from './marketDailyTables.ts';
import type {InvestmentStore} from './storage.ts';

type Row=Record<string,unknown>;
const stamp=()=>new Date().toISOString();
const symbolPattern=/^\d{6}\.(?:SZ|SH|BJ)$/;
export function readRanks(raw:unknown){
  const parsed=raw as {status:number;code:number;data:{sc:string;rk:number}[]};
  const ranks=new Map<string,number>();
  if(parsed?.code!==0||parsed.status!==0||!Array.isArray(parsed.data))throw Error('榜单不可用');
  const used=new Set<number>();
  for(const x of parsed.data){
    const m=/^(SH|SZ|BJ)(\d{6})$/.exec(x.sc);
    if(!m||!Number.isInteger(x.rk)||x.rk<1||x.rk>100||used.has(x.rk))throw Error('人气编号异常');
    used.add(x.rk);ranks.set(m[2]+'.'+m[1],x.rk);
  }
  if(ranks.size!==100)throw Error('人气榜不完整');
  return ranks;
}
export async function attention(){
  const res=await fetch('https://emappdata.eastmoney.com/stockrank/getAllCurrentList',{
    method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(8500),
    body:JSON.stringify({appId:'appId01',globalId:'786e4c21-70dc-435a-93bb-38',marketType:'',pageNo:1,pageSize:100})});
  if(!res.ok)throw Error();
  return {ranks:readRanks(await res.json()),at:stamp()};
}
function quoteTime(t:string,day:string,now:number){
  const m=/^(\d{4}-\d\d-\d\d) (\d\d:\d\d):\d\d$/.exec(t);
  if(!m||m[1]!==day||m[2]<'09:25'||m[2]>'15:05'||(m[2]>'11:30'&&m[2]<'13:00'))return;
  const at=t.replace(' ','T')+'+08:00';
  if(!(Date.parse(at)<=now))return;
  return at;
}
export function liveRow(x:Row,date:string,now:number){
  const symbol=String(x.ts_code);
  const at=quoteTime(String(x.trade_time),date,now);
  if(!at||!symbolPattern.test(symbol))return;
  const [open,high,low,close,preClose,vol,amountCny]=['open','high','low','close','pre_close','vol','amount'].map(k=>numeric(x[k])??NaN);
  if(!([open,high,low,close,preClose,vol,amountCny].every(v=>v>0)&&high>=Math.max(open,close)&&
    low<=Math.min(open,close)&&amountCny/vol>=low*.998&&amountCny/vol<=high*1.002))return;
  return {symbol,tradeDate:date,at,open,high,low,close,preClose,amountCny,volumeLots:vol/100,pctChg:(close/preClose-1)*100};
}
export function parseBook(line:string,day:string,now:number){
  const match=/v_(sz|sh|bj)(\d{6})="([^"]+)"/.exec(line);
  if(!match)return;
  const f=match[3].split('~');
  const at=quoteTime((f[30]??'').replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/,'$1-$2-$3 $4:$5:$6'),day,now);
  if(!at||f[2]!==match[2]||f.length<=38)return;
  const levels=(start:number)=>Array.from({length:5},(_,i)=>{
    const k=start+i*2;
    const price=numeric(f[k]),lots=numeric(f[k+1]);
    if(price===null||lots===null||price<0||lots<0||(!price&&lots))return NaN;
    return round(price*lots/100);
  });
  const bids=levels(9),asks=levels(19);
  if(![...bids,...asks].every(Number.isFinite)||![...bids,...asks].some(Boolean))return;
  const turn=numeric(f[38]);
  return {symbol:match[2]+'.'+match[1].toUpperCase(),pre:Number(f[4]),book:{at,bids,asks,turn:turn!==null&&turn>=0?turn:null} as Book};
}
export async function enrichBooks(board:Pulse,subset=board.stocks.filter(x=>x.attention||x.amountRank<=20||Number(x.board)>=2)){
  const codes=subset.map(x=>x.symbol.slice(-2).toLowerCase()+x.symbol.slice(0,6));
  if(!codes.length||!codes.every(s=>/^(sz|sh|bj)\d{6}$/.test(s)))return;
  const res=await fetch('https://qt.gtimg.cn/q='+codes.join(','),{redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!res.ok)throw Error();
  const lines=new TextDecoder('gbk').decode(await res.arrayBuffer()).split(';');
  for(const line of lines){
    const item=parseBook(line,board.date,Date.now());
    if(!item)continue;
    const row=subset.find(s=>s.symbol===item.symbol);
    if(!row||Math.abs(Date.parse(item.book.at)-Date.parse(row.at))>180000||
       Math.abs(row.price/(1+row.pct/100)-item.pre)>Math.max(.02,item.pre*.001))continue;
    row.book=item.book;
  }
}
const options={timeoutMs:18000,maxRetries:0};
const compact=(date:string)=>date.replaceAll('-','');
export function flowAmount(r:Row){
  const v=numeric(r.net_mf_amount);
  return v==null||String(r.ts_code).endsWith('.BJ')?null:v/1e4;
}
export async function history(db:DatabaseSync,day:string){
  const saved=db.prepare('SELECT payload FROM pulse_history WHERE day=?').get(day);
  if(saved)return JSON.parse(String(saved.payload)) as MarketDailyRow[];
  const {table}=await requireMarketClient().callApi('daily',{trade_date:compact(day)},DAILY_FIELDS,options);
  const rows=parseTushareDailyTableByDate(table,day);
  if(rows.length<4000||table.data?.has_more||rows.length!==table.data?.items.length)throw Error('日线不全');
  db.prepare('INSERT OR IGNORE INTO pulse_history VALUES(?,?)').run(day,JSON.stringify(rows));
  return rows;
}
export function parseLimits(rows:Row[],day:string){
  const result=new Map<string,{upper:number;lower:number}>();
  for(const row of rows){
    const symbol=String(row.ts_code);
    const upper=numeric(row.up_limit),lower=numeric(row.down_limit);
    if(String(row.trade_date)===compact(day)&&symbolPattern.test(symbol)&&upper&&lower&&upper>lower&&lower>0)
      result.set(symbol,{upper,lower});
  }
  return result;
}
async function dailyLimits(db:DatabaseSync,date:string){
  const key='limits'+date;
  const raw=db.prepare('SELECT payload FROM pulse_history WHERE day=?').get(key);
  if(raw)return new Map<string,{upper:number;lower:number}>(JSON.parse(String(raw.payload)));
  const {table}=await requireMarketClient().callApi('stk_limit',{trade_date:compact(date)},'trade_date,ts_code,up_limit,down_limit',options);
  if(table.data?.has_more)throw Error();
  const result=parseLimits(parseTushareTable(table),date);
  if(result.size<4000)throw Error();
  db.prepare('INSERT OR IGNORE INTO pulse_history VALUES(?,?)').run(key,JSON.stringify([...result]));
  return result;
}
export async function auxiliary(db:DatabaseSync,day:string,mode:'moneyflow'|'limit_list_d'){
  const key=mode+day;
  const saved=db.prepare('SELECT payload FROM pulse_history WHERE day=?').get(key);
  if(saved)return new Map<string,number>(JSON.parse(String(saved.payload)));
  const {table}=await requireMarketClient().callApi(mode,{trade_date:compact(day),...(mode==='moneyflow'?{}:{limit_type:'U'})},
    mode==='moneyflow'?'ts_code,trade_date,net_mf_amount':'ts_code,trade_date,limit_times,limit',options);
  if(table.data?.has_more)throw Error();
  const result=new Map<string,number>();
  for(const r of parseTushareTable(table)){
    if(String(r.trade_date)!==compact(day)||!symbolPattern.test(String(r.ts_code)))continue;
    const v=mode==='moneyflow'?flowAmount(r):r.limit==='U'?numeric(r.limit_times):null;
    if(v!==null)result.set(String(r.ts_code),v);
  }
  if(!result.size)throw Error();
  if(result.size>4000||mode==='limit_list_d')db.prepare('INSERT OR IGNORE INTO pulse_history VALUES(?,?)').run(key,JSON.stringify([...result]));
  return result;
}
export function preparePulse(db:DatabaseSync){
  db.exec('CREATE TABLE IF NOT EXISTS pulse_history(day TEXT PRIMARY KEY,payload TEXT);CREATE TABLE IF NOT EXISTS pulse_boards(id TEXT PRIMARY KEY,at TEXT,payload TEXT);CREATE TABLE IF NOT EXISTS pulse_reports(id TEXT PRIMARY KEY,at TEXT,payload TEXT)');
}
export function latestBoard(db:DatabaseSync){
  const row=db.prepare('SELECT payload FROM pulse_boards ORDER BY at DESC LIMIT 1').get();
  return row?JSON.parse(String(row.payload)) as Pulse:null;
}
export async function capturePulse(store:InvestmentStore,db:DatabaseSync){
  const now=new Date(),sh=getShanghaiParts(now),today=sh.dateStr;
  const day=store.getTradingCalendarDay(today);
  const isSession=day?.isOpen&&sh.hour*60+sh.minute>=570&&sh.hour*60+sh.minute<905;
  const issues:string[]=[];
  const dir=new Map(store.radarDirectory().map(x=>[x.symbol,x]));
  const sessions=completedSessions(store,now);
  if(!sessions.verified||sessions.dates.length!==5)throw Error('trade_cal 交易日历不完整，请先同步。');
  const dates=sessions.dates;
  const yesterday=day?.pretradeDate;
  if(isSession&&sh.hour>=15)dates.pop();
  if(!isSession||dates.length<5){
    const first=store.getTradingCalendarDay(dates[0])?.pretradeDate;
    if(first&&first<dates[0])dates.unshift(first);
  }
  const before=await Promise.all(dates.map(d=>history(db,d).catch(()=>null)));
  const latest=dates.at(-1)!;
  if(!isSession&&(!before.at(-1)||before.at(-1)!.length<dir.size*.9))throw Error('日线缺少完整收盘截面。');
  if(isSession&&latest!==yesterday)throw Error('前交易日与日历不匹配。');
  const aux=Promise.all([auxiliary(db,latest,'moneyflow').catch(()=>null),auxiliary(db,latest,'limit_list_d').catch(()=>null)]);
  const limits=dailyLimits(db,isSession?today:latest).catch(()=>null);
  const hot=attention().catch(()=>null);
  const ticks:Tick[]=[];
  let excluded=0;
  const add=(x:MarketDailyRow&{at:string})=>{
    const item=dir.get(x.symbol);
    if(!item||!item.industry||item.listed>x.tradeDate||x.volumeLots<=0||x.amountCny<=0)return;
    ticks.push({...x,name:item.name,industry:item.industry});
  };
  if(isSession){
    const market=store.getCurrentMarket();
    if(!market?.size)throw Error('行情 UNAVAILABLE · 暂无后台核验报价。');
    excluded=Math.max(0,dir.size-market.size);
    for(const q of market.values()){
      const row=liveRow({ts_code:q.symbol,trade_time:q.eventTime.slice(0,19).replace('T',' '),open:q.openPrice,
        high:q.highPrice,low:q.lowPrice,close:q.lastPrice,pre_close:q.prevClose,vol:Number(q.volumeLots)*100,
        amount:q.turnoverCny},today,Date.now());
      if(row)add(row);
      else excluded++;
    }
  }else{
    for(const row of before.at(-1)??[])add({...row,at:latest+'T15:00:00+08:00'});
  }
  if(ticks.length<4000||ticks.length<dir.size*.9)throw Error('行情 UNAVAILABLE · 有效交易样本 '+ticks.length+' 家，未达到目录九成。');
  const date=ticks[0].tradeDate,quoteAt=ticks.reduce((v,x)=>x.at>v?x.at:v,'');
  const [net,boards]=await aux;
  if(!net)issues.push('moneyflow 主动净额 UNAVAILABLE');
  else if(net.size<ticks.length*.9)issues.push('moneyflow 仅返回 '+net.size+' 家，板块净额为局部样本。');
  if(!boards)issues.push('limit_list_d 涨停记录 UNAVAILABLE');
  const current=await hot;
  if(!current)issues.push('东财人气榜 UNAVAILABLE，可按成交额浏览。');
  const prev=latestBoard(db);
  const prior=prev?.hotAt?prev:null;
  const historyMap=new Map<string,MarketDailyRow[]>();
  for(const day of before){
    if(!day){issues.push('部分历史日线不可用，缺失时不算量倍。');continue}
    for(const r of day){
      if(r.tradeDate>=date)continue;
      if(!historyMap.has(r.symbol))historyMap.set(r.symbol,[]);
      historyMap.get(r.symbol)!.push(r);
    }
  }
  const board:Pulse={id:randomUUID(),date,quoteAt,hotAt:current?.at??null,priorAt:prior?.hotAt??null,
    asOf:stamp(),baseline:latest,source:isSession?'rt_k':'daily',issues,excluded,
    ...summarize(ticks,historyMap,current?.ranks??new Map(),new Map(prior?.stocks.flatMap(s=>s.attention?[[s.symbol,s.attention] as const]:[])??[]),net??new Map(),boards??new Map())};
  const limitMap=await limits;
  if(!limitMap)issues.push('stk_limit 当日涨跌停价 UNAVAILABLE');
  for(const s of board.stocks){
    const lim=limitMap?.get(s.symbol);
    if(lim&&s.low>=lim.lower&&s.high<=lim.upper)s.limits=lim;
  }
  await enrichBooks(board).catch(()=>issues.push('腾讯五档快照 UNAVAILABLE'));
  if(!board.stocks.some(x=>x.book))issues.push('没有同日且时间相近的盘口样本。');
  board.asOf=stamp();
  db.prepare('INSERT INTO pulse_boards VALUES(?,?,?)').run(board.id,board.asOf,JSON.stringify(board));
  db.exec('DELETE FROM pulse_boards WHERE id NOT IN (SELECT id FROM pulse_boards ORDER BY at DESC LIMIT 12)');
  return board;
}
