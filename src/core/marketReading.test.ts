import assert from 'node:assert/strict';
import test from 'node:test';
import {disclosureWindow,relativeClose,type ClosingBoard,assessWindow,readPricePath,reviewAfter,streamTerminal} from './marketReading.ts';
import type {AnnouncementItem,DailyBar,MarketTerminalBundle,TerminalStep} from '../domain/types.ts';

const dates=['02','03','04','05','06','09','10','11','12','13','16'];
const bars=[10,11,10,10,9,12,12,13,9,10,11].map((close,i):DailyBar=>({date:`2026-03-${dates[i]}`,
  close,open:close,low:close-.5,high:close+.5,volumeLots:i===5?150:100,origin:'REAL_AUTHORIZED',source:'Tushare test',adjustment:'NONE'}));
const scope={symbol:'000001.SZ',timeframe:'day',adjustment:'NONE',range:{from:bars[0].date,to:bars[5].date}} as const;
const bundle={...scope,bars,syncedAt:'2026-03-16T16:00:00+08:00',calendar:{verified:true,lastClose:bars.at(-1)!.date,missing:[],unknown:[]},
  announcements:[],dailyBasic:{tradeDate:bars.at(-1)!.date,origin:'REAL_AUTHORIZED'},trace:[{id:'basic',state:'ready'}]} as unknown as MarketTerminalBundle;

test('readings respect the selected endpoints, prior volume only and peak before trough',()=>{
  const {reading:r,basic,issues}=assessWindow(bundle,scope);
  assert.deepEqual(issues,[]);assert.equal(basic,null);
  assert.equal(r.volume,1.5);assert.equal(r.title,'向上突破 · 放量');assert.equal(r.previousHigh,11.5);
  assert.deepEqual([r.up,r.down,r.flat,r.peakAt,r.troughAt],[2,2,1,bars[1].date,bars[4].date]);
  assert.ok(Math.abs(r.drawdown-(9/11-1)*100)<1e-9);
  const changed=bars.map((b,i)=>i>5?{...b,close:400,high:401}:b);
  assert.deepEqual(assessWindow({...bundle,bars:changed},scope).reading,r);
  assert.equal(readPricePath(bars.slice(0,5)).volume,null);
  assert.equal(readPricePath(bars.map(b=>({...b,volumeLots:0}))).volume,null);
  assert.equal(readPricePath(bars,false).volume,null);
  assert.throws(()=>readPricePath([bars[1],bars[1]]));
  assert.throws(()=>assessWindow(bundle,{...scope,adjustment:'QFQ'}));
});

test('historical follow-up isolates later outcomes and refuses to jump over a missing session',()=>{
  const r=assessWindow(bundle,scope).reading;
  const review=reviewAfter(bundle,r);
  assert.deepEqual(review.map(x=>x.close),[12,9,11]);
  assert.equal(review[0].change,0);assert.equal(review[1].change,-25);
  assert.notEqual(review[0].status,review[1].status);
  const hole={...bundle,calendar:{...bundle.calendar!,missing:[bars[7].date]}};
  assert.deepEqual(assessWindow(hole,scope).issues,[]);
  assert.deepEqual(reviewAfter(hole,r).map(x=>x.close),[12,undefined,undefined]);
  assert.equal(reviewAfter({...bundle,timeframe:'week'},r).length,0);
});

test('gaps, stale observations and incompatible closing quotes suppress research',()=>{
  for(const calendar of [{missing:[bars[2].date]},{verified:false},{unknown:[bars[3].date]}]){
    const a=assessWindow({...bundle,calendar:{...bundle.calendar!,...calendar}},scope);
    assert.ok(a.issues.length);assert.equal(a.reading.volume,null);
  }
  assert.ok(assessWindow({...bundle,bars:bars.map(b=>({...b,origin:'DELAYED'}))},scope).issues.length);
  const a=assessWindow({...bundle,snapshot:{eventTime:bars.at(-1)!.date,lastPrice:35} as MarketTerminalBundle['snapshot']},{...scope,range:undefined});
  assert.ok(a.issues.includes('末收与快照不符'));
  assert.equal(assessWindow({...bundle,trace:[]},{...scope,range:undefined}).basic,null);
});

test('NDJSON reader handles split UTF-8, reports actual stages and rejects a missing result',async t=>{
  const step:TerminalStep={id:'bars',state:'ready',elapsedMs:31,detail:'取回量价'};
  let complete=true;
  t.mock.method(globalThis,'fetch',async()=>{
    const bytes=new TextEncoder().encode(JSON.stringify({step})+'\n'+(complete?JSON.stringify({bundle})+'\n':''));
    return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=5)c.enqueue(bytes.slice(i,i+5));c.close()}}));
  });
  const log:TerminalStep[]=[];
  const read=()=>streamTerminal(new URLSearchParams(),new AbortController().signal,s=>log.push(s));
  assert.deepEqual(await read(),bundle);assert.deepEqual(log,[step]);
  complete=false;await assert.rejects(read(),/同步中断/);
});


test('disclosure date follows Shanghai midnight, never jumps across unknown dates or issuers',()=>{
  const item={source:'CNINFO',secCode:'000001',origin:'REAL_PUBLIC_PROBE',announcementId:'12',title:'test',
    disclosedTime:'2026-03-03T16:00:00Z',receivedTime:'2026-03-04T17:00:00Z'} as AnnouncementItem;
  const result=disclosureWindow(bundle,item)!;
  assert.deepEqual([result.from,result.to],['2026-03-03','2026-03-05']);
  assert.equal(disclosureWindow(bundle,{...item,secCode:'600519'}),null);
  assert.equal(disclosureWindow({...bundle,calendar:{...bundle.calendar!,unknown:['2026-03-04']}},item),null);
  assert.equal(disclosureWindow(bundle,{...item,receivedTime:item.disclosedTime}),null);
});

test('industry context needs synchronized complete breadth, and calculates a percentage point gap',()=>{
  const day=bars.at(-1)!.date;
  const data={...bundle,instrument:{industry:'银行'},snapshot:{eventTime:day,symbol:scope.symbol,changePct:1.2}} as MarketTerminalBundle;
  const board={tradeDate:day,dataStatus:'EOD',dataScope:'FULL_MARKET_TUSHARE',marketBreadth:{avgPctChg:0.45,
    advancingCount:5,flatCount:2,decliningCount:3,universeCount:10},allSectors:[{industry:'银行',avgPctChg:-0.1,
      stockCount:4,advancingCount:1,flatCount:1,decliningCount:2}]} as ClosingBoard;
  const r=relativeClose(data,day,board)!;
  assert.equal(r.group.share,25);assert.equal(r.market.share,50);assert.match(r.note,/反向，强于行业 1.30 个百分点/);
  assert.equal(relativeClose(data,day,{...board,dataStatus:'INCOMPLETE'}),null);
  assert.equal(relativeClose(data,'2026-03-12',board),null);
  assert.equal(relativeClose(data,day,{...board,marketBreadth:{...board.marketBreadth,flatCount:0}}),null);
});
