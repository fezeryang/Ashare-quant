import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {validateDepth,depthReader} from './terminalDepth.ts';
import {liveSession} from './liveMarket.ts';
const symbol='000001.SZ',now=new Date('2026-12-15T10:15:10+08:00');
const calendar={getTradingCalendarDay:()=>({isOpen:true,pretradeDate:null})};
const fixture={source:'测试源',symbol,eventTime:'2026-12-15T10:15:08+08:00',kind:'L2_SNAPSHOT',origin:'REAL_AUTHORIZED',sequence:4,
  bids:[{price:10,shares:1200},{price:9.99,shares:200}],asks:[{price:10.01,shares:405}]};
test('licensed snapshot validation is strict on metadata, sequence, time, side, price and size',()=>{
  const read=(updates:object)=>validateDepth({...fixture,...updates},symbol,liveSession(calendar,now),now);
  assert.equal(read({}).state,'READY');
  assert.equal(read({asks:[]}).state,'READY');
  assert.equal(read({eventTime:'2026-12-15T10:14:30+08:00'}).state,'STALE');
  for(const patch of [{origin:'SIMULATED'},{symbol:'600000.SH'},{sequence:-1},{eventTime:'2026-12-15T10:15:11+08:00'},
    {bids:[...fixture.bids].reverse()},{asks:fixture.bids},{bids:[],asks:[]},{bids:[{price:12,shares:0}]},
    {bids:[{price:10.004,shares:100}]}])assert.equal(read(patch).state,'UNAVAILABLE');
});
test('disabled by default, local full snapshots reject sequence regression and conflicting repeats',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'workstation-depth-'));
  try{
    const read=depthReader(dir,calendar,()=>now);
    assert.equal((await depthReader(undefined,calendar,()=>now)(symbol)).state,'UNCONFIGURED');
    assert.equal((await read(symbol)).state,'UNAVAILABLE');
    const save=(patch:object)=>writeFile(join(dir,symbol+'.json'),JSON.stringify({...fixture,...patch}));
    await save({});assert.equal((await read(symbol)).state,'READY');
    await save({sequence:3});assert.equal((await read(symbol)).state,'STALE');
    await save({asks:[]});assert.equal((await read(symbol)).state,'UNAVAILABLE');
    await save({sequence:5,asks:[]});assert.equal((await read(symbol)).state,'READY');
  }finally{await rm(dir,{recursive:true,force:true})}
});
