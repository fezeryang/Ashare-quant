// Post-close verification only. Real provider times and actual receipt time.
// Replay the closing reference in memory. Never publish these rows to the service.
import {DatabaseSync} from 'node:sqlite';
import {parseTushareTable} from '../../src/core/tushareClient.ts';
import {getTushareClient} from '../../src/server/tushareService.ts';
import {liveSession,parseLive,summarizeLive} from '../../src/server/liveMarket.ts';
import {BROAD_INDEX_CATALOG} from '../../src/core/marketSectorEngine.ts';
import {getShanghaiParts} from '../../src/core/calendar.ts';
import assert from 'node:assert/strict';
const db=new DatabaseSync('data/investment_os.db',{readOnly:true});
const sh=getShanghaiParts(new Date()),day=sh.dateStr;
const calendar={getTradingCalendarDay(d){
  const row=db.prepare("SELECT is_open FROM trading_calendar WHERE exchange='SSE' AND cal_date=?").get(d);
  return row?{isOpen:!!row.is_open}:null;
}};
assert(sh.hour>=15&&calendar.getTradingCalendarDay(day)?.isOpen);
const session=liveSession(calendar,new Date(day+'T15:00:00+08:00'));
const directory=new Map(db.prepare('SELECT i.symbol,i.industry FROM current_listings l JOIN instruments i USING(symbol)').all().map(x=>[x.symbol,x.industry]));
const closes=new Map(db.prepare('SELECT symbol,close,pre_close FROM board_closes WHERE trade_date=?').all(day).map(x=>[x.symbol,x]));
const ids=BROAD_INDEX_CATALOG.map(x=>x.symbol);
const client=getTushareClient();
async function verify(api,ts_code,allowed){
  const {table,latencyMs}=await client.callApi(api,{ts_code},'ts_code,name,pre_close,high,open,low,close,vol,amount,trade_time',{maxRetries:0,timeoutMs:18000});
  const received=new Date();
  const quotes=parseLive(table,api,allowed,session,received,latencyMs);
  const times=quotes.map(q=>q.eventTime).sort();
  return {data:{api,received:received.toISOString(),rows:table.data?.items.length,valid:quotes.length,
    earliest:times[0],latest:times.at(-1)},quotes,raw:new Map(parseTushareTable(table).map(q=>[q.ts_code,q]))};
}
const [a,b]=await Promise.all([verify('rt_k','3*.SZ,6*.SH,0*.SZ,9*.BJ',new Set(directory.keys())),verify('rt_idx_k',ids.join(','),new Set(ids))]);
const board=summarizeLive(a.quotes,directory);
const compare=a.quotes.filter(q=>closes.has(q.symbol));
const mismatch=compare.filter(q=>Math.abs(q.lastPrice-closes.get(q.symbol).close)>.0049);
const previous=compare.filter(q=>Math.abs(q.prevClose-closes.get(q.symbol).pre_close)>.0049);
const results={mode:'post-close only',day,stocks:a.data,index:b.data,matched:compare.length,priceMismatch:mismatch.length,
  previousMismatch:previous.length,examples:mismatch.slice(0,6).map(q=>[q.symbol,q.eventTime,q.lastPrice,closes.get(q.symbol).close]),
  sectors:board.allSectors.length,
  missingIndex:ids.filter(s=>!b.quotes.some(q=>q.symbol===s)),
  excluded:[...closes.keys()].filter(s=>!a.quotes.some(q=>q.symbol===s)).map(symbol=>{
    const r=a.raw.get(symbol);
    return r?{symbol,time:r.trade_time,price:r.close,previous:r.pre_close,low:r.low,high:r.high,open:r.open,
      average:r.vol?Math.round(10000*r.amount/r.vol)/10000:null}:{symbol,reason:'missing'};
  })};
console.log(JSON.stringify(results));
if(compare.length<directory.size*.9||mismatch.length||!b.quotes.length)process.exitCode=1;
db.close();
