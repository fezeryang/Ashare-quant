import test from 'node:test';
import assert from 'node:assert/strict';
import { readCandidates, saveCandidate, checkCandidate, sameDisclosure, chartKey, inspectInterval, inspectDisclosures, safeDisclosureLink, type ChartScope } from './dockResearch.ts';
import type { DailyBar, AnnouncementItem } from '../domain/types.ts';

const scope: ChartScope = {symbol:'600519.SH', timeframe:'day', adjustment:'QFQ'};
const bars: DailyBar[] = [7,10,15,12,14,17].map((close,i) => ({
  date:'2026-01-0'+(i+1), open:close-1, high:close+1, low:close-2, close,
  volumeLots:100, source:'fixture', adjustment:'QFQ', origin:'REAL_PUBLIC_PROBE',
}));
const bundle = { ...scope, bars, syncedAt:'2026-01-06T16:00:00+08:00' };
const selected = {...scope, range:{from:bars[1].date,to:bars[4].date}};

test('Research dock computes close returns, path drawdown and OHLC strictly inside the selected dates', () => {
  const m = inspectInterval(bundle,selected);
  assert.deepEqual([m.count,m.open,m.high,m.low,m.close,m.base],[4,9,16,8,14,10]);
  assert.ok(Math.abs(m.changePct-40)<1e-9 && Math.abs(m.drawdownPct+20)<1e-9);
  assert.notEqual(chartKey(selected),chartKey(scope));
  assert.notEqual(chartKey(selected),chartKey({...selected,timeframe:'week'}));
  assert.equal(inspectInterval({...bundle,bars:bars.map(b=>({...b,origin:'DELAYED'}))},scope).delayed,true);
});

test('Research dock rejects mismatches, mixed price bases, future or invalid bars, incomplete endpoints and simulated inputs', () => {
  for(const b of [
    {...bundle, symbol:'000001.SZ'}, {...bundle,bars:bars.slice(2)},
    {...bundle, syncedAt:'2026-01-01T00:00:00Z'}, {...bundle,bars:[...bars,bars[4]]},
  ]) assert.throws(()=>inspectInterval(b,selected));
  for(const patch of [{origin:'SIMULATED' as const},{adjustment:'NONE' as const},{close:0},{date:bars[1].date},{low:99}]) {
    const copy = bars.slice();
    copy[2] = {...copy[2],...patch};
    assert.throws(()=>inspectInterval({...bundle,bars:copy},selected));
  }
});

test('Research dock separates issuers, rejects future disclosures, deduplicates and only links trusted CNINFO PDFs', () => {
  const item: AnnouncementItem = {
    announcementId:'sample', secCode:'600519', secName:'fixture', title:'fixture', source:'CNINFO',
    disclosedTime:'2026-01-01T01:00:00Z', receivedTime:'2026-01-01T02:00:00Z',
    origin:'REAL_PUBLIC_PROBE', adjunctUrl:'https://static.cninfo.com.cn/finalpage/2026-01-01/a.PDF',
  };
  assert.deepEqual(inspectDisclosures([item,item,{...item,announcementId:'b',secCode:'600518'},
    {...item,announcementId:'c',disclosedTime:'2030-01-01T11:00:00Z'}], scope.symbol, Date.parse(bundle.syncedAt)), [item]);
  assert.equal(safeDisclosureLink(item.adjunctUrl),item.adjunctUrl);
  assert.equal(safeDisclosureLink('https://static.cninfo.com.cn.attacker.invalid/a.PDF'),undefined);
  assert.equal(safeDisclosureLink('javascript:invalid'),undefined);
});

test('interval preserves the selected path and identifies the actual high-water mark and trough', () => {
  const m=inspectInterval(bundle,selected);
  assert.deepEqual(m.bars,bars.slice(1,5));
  assert.deepEqual([m.peakAt,m.troughAt],[bars[2].date,bars[3].date]);
  assert.equal(inspectInterval({...bundle,bars:bars.slice(0,3)},scope).peakAt,'');
  for(const syncedAt of ['2026-01-07T12:00:00','2026-02-30T00:00:00Z','2026-01-06T08:00:01Z'])
    assert.throws(()=>inspectInterval({...bundle,syncedAt},scope,Date.parse(bundle.syncedAt)));
  for(const patch of [{source:'   '},{source:'different'},{volumeLots:-1},{origin:'DELAYED' as const}]){
    const copy=bars.slice();copy[2]={...copy[2],...patch};
    assert.throws(()=>inspectInterval({...bundle,bars:copy},selected));
  }
});

const candidate = {
  id:'job-1',scope:selected,portfolio:'p1',savedAt:Date.parse(bundle.syncedAt),
  metrics:inspectInterval({...bundle,bars:bars.map(b=>({...b,source:'Tushare fixture',origin:'REAL_AUTHORIZED'}))},selected),
  disclosure:{secCode:'600519',secName:'fixture',announcementId:'1234',title:'fixture',origin:'REAL_PUBLIC_PROBE',source:'CNINFO',
    disclosedTime:'2026-01-06T01:00:00Z',receivedTime:'2026-01-06T02:00:00Z',adjunctUrl:'https://static.cninfo.com.cn/fixture.pdf'} as AnnouncementItem,
};

test('candidate readback recalculates metrics, deduplicates the same action, and isolates symbol and portfolio',()=>{
  const db=new Map<string,string>();
  const storage={getItem:(k:string)=>db.get(k)??null,setItem:(k:string,v:string)=>{db.set(k,v)}};
  saveCandidate(storage,{...candidate,metrics:{...candidate.metrics,changePct:0}});
  assert.equal(saveCandidate(storage,candidate).length,1);
  assert.deepEqual(readCandidates(storage,scope.symbol,'p1'),[candidate]);
  assert.deepEqual(readCandidates(storage,'000001.SZ','p1'),[]);
  assert.deepEqual(readCandidates(storage,scope.symbol,'p2'),[]);
  assert.throws(()=>saveCandidate({...storage,setItem:()=>{throw Error('quota')}},{...candidate,id:'job-2'}),/quota/);
  assert.equal(saveCandidate(storage,{...candidate,id:'job-2',disclosure:undefined}).length,2);
  assert.throws(()=>saveCandidate(storage,{...candidate,metrics:inspectInterval(bundle,selected)}));
});

test('candidate rejects untrusted links and late, cross-issuer or changed disclosure evidence',()=>{
  const a=candidate.disclosure;
  assert.ok(sameDisclosure(a,{...a}));
  assert.equal(sameDisclosure(a,{...a,title:'revised'}),false);
  assert.equal(sameDisclosure(a,null),false);
  for(const patch of [{secCode:'000001'},{symbol:'600519.SZ'},{origin:'SIMULATED' as const},
    {disclosedTime:'2026-01-06T03:00:00Z'},{receivedTime:'2026-01-06T09:00:00Z'},
    {adjunctUrl:'https://static.cninfo.com.cn/fixture.pdf?redirect=abc'},{title:' '}]){
    assert.throws(()=>checkCandidate({...candidate,disclosure:{...a,...patch}},scope.symbol,'p1',candidate.savedAt));
  }
  assert.throws(()=>checkCandidate(candidate,scope.symbol,'p1',candidate.savedAt-1));
  assert.throws(()=>checkCandidate({...candidate,metrics:{...candidate.metrics,bars:candidate.metrics.bars.slice(1)}},scope.symbol,'p1',candidate.savedAt));
});


test('candidate retains the dated market context and recalculates shares and lead from inputs',async()=>{
  const {readBreadth}=await import('./dockResearch.ts');
  const day=candidate.metrics.to;
  const relative=readBreadth({symbol:scope.symbol,day,name:'行业',stock:-1,industry:2,overall:0,
    group:{up:1,flat:0,down:1,total:2},market:{up:2,flat:0,down:3,total:5}},scope.symbol,day)!;
  const restored=checkCandidate({...candidate,relative:{...relative,note:'bad',group:{...relative.group,share:99}}},scope.symbol,'p1',candidate.savedAt);
  assert.equal(restored.relative!.group.share,50);
  assert.match(restored.relative!.note,/弱于行业 3.00 个百分点/);
  assert.match(restored.relative!.note,/独立事件/);
  for(const patch of [{day:'2026-01-01'},{symbol:'000001.SZ'},{market:{...relative.market,total:10}}])
    assert.throws(()=>checkCandidate({...candidate,relative:{...relative,...patch}},scope.symbol,'p1',candidate.savedAt));
});
