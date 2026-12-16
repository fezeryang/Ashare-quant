import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {liveRow,parseLimits,parseBook,readRanks,flowAmount,preparePulse,latestBoard} from './leaderPulse.ts';
import {discussion,shortlist,summarize,supplementary,type LeaderReport,type Pulse,type Tick,type PulseSource} from '../core/leaderPulse.ts';
import {validateVerdict} from './leaderResearch.ts';

const day='2026-12-15', time=day+'T14:10:00+08:00',now=Date.parse(time);
const raw={ts_code:'002467.SZ',trade_time:day+' 14:09:59',pre_close:10,open:10,high:11,low:9,close:10.2,vol:2000000,amount:20000000};
test('leader tape requires same Shanghai date, real timestamp, non-crossed OHLC and consistent shares/amount',()=>{
  const t=liveRow(raw,day,now)!;
  assert.equal(t.volumeLots,20000);
  assert.equal(t.amountCny,2e7);
  assert.equal(liveRow({...raw,trade_time:day+' 14:10:01'},day,now),undefined);
  assert.equal(liveRow({...raw,trade_time:day+' 12:01:00'},day,now),undefined);
  assert.equal(liveRow({...raw,trade_time:'2026-12-14 14:00:00'},day,now),undefined);
  for(const override of [{vol:0},{amount:200},{high:10},{pre_close:null},{trade_time:null}])assert.equal(liveRow({...raw,...override},day,now),undefined);
  assert.equal(flowAmount({...raw,net_mf_amount:-12000}),-1.2);
  assert.equal(flowAmount({...raw,net_mf_amount:null}),null);
  assert.equal(flowAmount({...raw,ts_code:'920001.BJ',net_mf_amount:1}),null);
});
test('book is stock and date bound, converts lots to CNY 10k and preserves one-sided zero',()=>{
  const f=Array(39).fill('0');
  f[2]='002467';f[4]='10';f[9]='10.1';f[10]='1200';f[30]='20261215140900';f[38]='3.14';
  const line=()=> 'v_sz002467="'+f.join('~')+'"';
  const result=parseBook(line(),day,now)!;
  assert.equal(result.book.bids[0],121.2);assert.deepEqual(result.book.asks,[0,0,0,0,0]);
  assert.equal(result.book.turn,3.14);
  assert.equal(parseBook(line(),'2026-12-14',now),undefined);
  f[10]='';
  assert.equal(parseBook(line(),day,now),undefined);
  f[10]='10';f[2]='000001';
  assert.equal(parseBook(line(),day,now),undefined);
});
test('reject partial or duplicate popularity rankings instead of manufacturing an order',()=>{
  const sample={status:0,code:0,data:Array.from({length:100},(_,i)=>({rk:i+1,sc:'SZ000'+(100+i)}))};
  assert.equal(readRanks(sample).get('000100.SZ'),1);
  sample.data[0].rk=2;
  assert.throws(()=>readRanks(sample));
  sample.data.shift();
  assert.throws(()=>readRanks(sample));
});
const ticks:Tick[]=Array.from({length:7},(_,i)=>({...liveRow(raw,day,now)!,symbol:'00000'+i+'.SZ',name:'样本'+i,
  amountCny:(i+1)*1e8,industry:'行业'+(i%3),pctChg:i-3}));
const stock=ticks[0];
const ranks=new Map(ticks.map((x,i)=>[x.symbol,i+1]));
const board:Pulse={id:'test',date:day,baseline:'2026-12-14',asOf:time,quoteAt:time,hotAt:time,priorAt:null,source:'rt_k',issues:[],
  ...summarize(ticks,new Map([[stock.symbol,Array(5).fill({...stock,volumeLots:10000})]]),ranks,new Map(),
    new Map([[stock.symbol,1.6]]),new Map([[stock.symbol,2]]))};
test('market volume, sector breadth and attention ranks remain separate observations',()=>{
  assert.equal(board.amount,28);assert.equal(board.up,3);assert.equal(board.down,3);
  assert.equal(board.stocks[0].amountRank,1);
  const focus=shortlist(board)[0];
  assert.equal(focus.attention,1);assert.equal(focus.amountRank,7);assert.equal(focus.vol,2);assert.equal(focus.relative,2);
  assert.equal(board.stocks[0].relative,null);
  const g=board.groups.find(x=>x.industry===focus.industry)!;
  assert.equal(g.netCount,1);assert.equal(g.net,1.6);assert.equal(g.count,3);assert.equal(g.up,1);
  assert.equal(board.groups.filter(g=>g.net===null).length,2);
  const db=new DatabaseSync(':memory:');
  preparePulse(db);assert.equal(latestBoard(db),null);
  db.prepare('INSERT INTO pulse_boards VALUES(?,?,?)').run(board.id,board.asOf,JSON.stringify(board));
  assert.deepEqual(latestBoard(db),board);db.close();
});
test('two-pass verdict links must include corresponding sectors, the required leaders and verifiable sources',()=>{
  const text='成交量和价格表现仍存在显著分歧，必须继续核查同行上涨宽度及成交变化后才可进一步分析。';
  const rows=[...board.stocks,...board.groups];
  const sources:PulseSource[]=[...rows.map(x=>x.id),'M','E91','H000006'].map(id=>({id,at:time,text:'可见标题样本 16 条',label:id,source:'来源'}));
  const s=board.stocks[0];
  const note=(id:string,refs:string[])=>({id,state:'样本',reason:text,counter:'尚需核对后续成交量',refs});
  const v={leader:s.id,sector:s.group,market:text,verify:text,intent:text+'E91',outside:s.name+text,review:'复核完成',
    refs:['M',s.id,s.group],stocks:board.stocks.map(x=>note(x.id,[x.id,x.group])),
    groups:board.groups.map(g=>note(g.id,[g.id,board.stocks.find(x=>x.group===g.id)!.id]))};
  const verdict=validateVerdict(v,board,sources);
  const r={board,sources,verdict} as LeaderReport;
  assert.deepEqual(supplementary(r),['E91','H000006']);
  assert.equal(discussion(r,s),16);
  assert.equal(discussion(r,board.stocks[1]),null);
  assert.throws(()=>validateVerdict({...v,sector:'G99'},board,sources));
  assert.throws(()=>validateVerdict({...v,stocks:v.stocks.slice(0,6)},board,sources));
  assert.throws(()=>validateVerdict({...v,refs:[...v.refs,'E44']},board,sources));
  assert.throws(()=>validateVerdict({...v,market:text+'建议买入'},board,sources));
  assert.throws(()=>validateVerdict({...v,intent:'强'},board,sources));
  v.stocks[0].refs=[s.id];assert.throws(()=>validateVerdict(v,board,sources));
});

test('limits are date matched and ordered and missing fields are not zero',()=>{
  const row={ts_code:'000001.SZ',trade_date:'20261215',up_limit:11,down_limit:9};
  assert.deepEqual(parseLimits([row],day).get(row.ts_code),{upper:11,lower:9});
  assert.equal(parseLimits([row],'2026-12-14').size,0);
  assert.equal(parseLimits([{...row,down_limit:12},{...row,up_limit:null}],day).size,0);
});

import {compareClose} from '../core/leaderPulse.ts';
test('only same day later close may be used for a quote-to-close comparison',()=>{
  const first=board.stocks[0];
  const record={board,verdict:{stocks:[{id:first.id}]}} as LeaderReport;
  const later:Pulse={...board,source:'daily',quoteAt:day+'T15:00:00+08:00',asOf:day+'T16:00:00+08:00',
    stocks:[{...first,limits:{upper:11,lower:9},price:11,amount:first.amount+1.5}]};
  const [row]=compareClose(record,later);
  assert.equal(row.change,7.84);assert.equal(row.extra,1.5);
  assert.equal(row.then,'区间内');assert.equal(row.end,'涨停价');
  assert.deepEqual(compareClose(record,{...later,date:'2026-12-16'}),[]);
  assert.deepEqual(compareClose(record,{...later,source:'rt_k'}),[]);
  assert.equal(compareClose(record,{...later,stocks:[]})[0].change,null);
  assert.equal(compareClose(record,{...later,stocks:[{...first,vol:0}]})[0].last,undefined);
});
