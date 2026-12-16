import test from 'node:test';
import assert from 'node:assert/strict';
import {portfolioSimulation,signalEngine,runStrategyStudy,type LabSignal,type SignalDay} from './strategyLab.ts';
import type {LabDay,LabPrice} from '../server/strategyHistory.ts';
const cfg={hold:1,cost:10,sellExtra:5,window:60} as const;
const id='ST-03';
const date=(i:number)=>new Date(Date.parse('2025-01-01')+i*86400000).toISOString().slice(0,10);
const price=(symbol:string,patch:Partial<LabPrice>={}):LabPrice=>({symbol,open:10,high:10,low:10,close:10,preClose:10,
  amountCny:5e8,volumeLots:5e5,upper:11,lower:9,...patch});
const A='000001.SZ',B='000002.SZ';
function stepper(){
  const book=portfolioSimulation(id,cfg);
  return (i:number,picks:string[],quotes:LabPrice[])=>{
    const day={date:date(i),benchmark:{open:10,close:10,preClose:10},rows:quotes};
    const signals={[id]:{count:picks.length,picks:picks.map(symbol=>({symbol,name:symbol} as LabSignal))}} as SignalDay['signals'];
    book.step(day,{date:date(i),signals,observed:2,eligible:2,listed:2,advancing:0,missingLimit:0},new Map(quotes.map(q=>[q.symbol,q])));
    return book.summary();
  };
}
test('close-to-open gap belongs to neither signal nor benchmark, entry and exit charge costs exactly once',()=>{
  const step=stepper();
  step(0,[A],[price(A)]);
  const d=step(1,[],[price(A,{open:10.8,high:10.8,close:10.8})]);
  assert.equal(d.closed,0);assert.equal(d.opened,1);assert.ok(Math.abs(d.net-(.8+.2/1.001-1)*100)<1e-10);
  const e=step(2,[],[price(A,{preClose:10.8,open:10.8,high:10.8,close:10.8})]);
  assert.equal(e.closed,1);assert.ok(Math.abs(e.net+e.cost)<1e-10);
  assert.equal(e.points[2].trades[0].days,1);
});
test('limit up, missing prices and unknown limits do not substitute a future winner',()=>{
  for(const rows of [[price(A,{open:11})],[],[price(A,{upper:null})]]){
    const step=stepper();step(0,[A],[price(A)]);
    const r=step(1,[],[...rows,price(B)]);
    assert.equal(r.opened,0);assert.equal(r.blocked,1);assert.equal(r.net,0);
    assert.equal(r.points[1].trades[0].symbol,A);
  }
});
test('blocked exits carry the same lot, missing marks remain visible on the curve',()=>{
  const step=stepper();step(0,[A],[price(A)]);step(1,[],[price(A)]);
  const locked=step(2,[],[price(A,{open:9,close:9})]);
  assert.equal(locked.remaining,1);assert.equal(locked.points[2].trades[0].action,'延后');
  const missing=step(3,[],[]);
  assert.equal(missing.incomplete,1);assert.equal(missing.closed,0);
  const exit=step(4,[],[price(A,{preClose:9,open:9.5,lower:8.1})]);
  assert.equal(exit.closed,1);assert.equal(exit.points[4].trades[0].days,3);
  assert.equal(exit.positive,0);
});
const listings=Array.from({length:10},(_,i)=>({symbol:'00000'+i+'.SZ',name:'样本'+i,industry:'同组',listed:'2020-01-01'}));
const cross=(i:number):LabDay=>({date:date(i),benchmark:{open:10,close:10,preClose:10},
  rows:listings.map(s=>price(s.symbol,i%12===10?{close:9.4,low:9.4,amountCny:8e8}:{}))});
test('industry oversold and former leader rules have separate samples, reject duplicates and require continuous history',()=>{
  const screen=signalEngine(listings);
  for(let i=0;i<10;i++)assert.equal(screen(cross(i)).eligible,0);
  const r=screen(cross(10));assert.equal(r.signals[id].count,10);assert.equal(r.signals[id].picks.length,5);
  assert.equal(r.signals['ST-04'].count,0);
  assert.throws(()=>screen(cross(10)),/顺序/);
  assert.throws(()=>signalEngine(listings)({...cross(0),rows:[price(A),price(A)]}),/重复/);
});
test('holdout starts flat, closed history unaffected by the final day, no forced exit',()=>{
  const days=Array.from({length:42},(_,i)=>date(i));
  const read=(d:string)=>cross(days.indexOf(d));
  const r=runStrategyStudy(listings,days,read,cfg);
  assert.equal(r.length,3);assert.equal(r[2].curves[0].points[0].nav,1);assert.equal(r[2].curves[0].points[0].positions.length,0);
  const changed=runStrategyStudy(listings,days,d=>d===days.at(-1)?{...read(d),rows:[]}:read(d),cfg);
  assert.deepEqual(r[0].curves[0].points.slice(0,-1),changed[0].curves[0].points.slice(0,-1));
});
