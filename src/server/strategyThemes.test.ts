import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTracks,driverFlag,type ThemeStudy,type BarRow} from '../core/strategyThemes.ts';
import {classifyDriver} from './strategyThemes.ts';
import {freezeStudy} from './themeEvidence.ts';
import type {Evidence} from './radarSources.ts';
import {validateFindings} from './strategyEvidence.ts';
import {topics,auditFinding,type StrategyResearch} from '../core/strategyResearch.ts';

const dates=['2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-14'];
const row=(tradeDate:string,symbol:string,pctChg:number,amount:number,industry='电气设备'):BarRow=>
  ({name:symbol,symbol,pctChg,tradeDate,industry,amountCny:amount*1e8});
const rows=dates.flatMap((d,i)=>[row(d,'A',i?2:-2,1),row(d,'B',1,i===2?0:3),row(d,'C',0,8,'汽车整车')]);
const tracks=buildTracks(rows,dates);

test('themes use daily breadth, distinguish cash leadership and break a missing trajectory',()=>{
  assert.deepEqual(tracks.map(b=>b.id),['T1','T3']);
  const a=tracks[0];
  assert.deepEqual(a.days.map(x=>x.rank),[2,1,1,1,1]);
  assert.deepEqual(a.days.map(x=>x.advance),[1,2,1,2,2]);
  assert.equal(a.days[0].average,-.5);
  assert.equal(a.days[1].lead,'A');
  assert.equal(a.days[1].cash,'B');
  assert.equal(a.leaders.find(x=>x.name==='B')!.track[2],null);
  assert.equal(a.days[1].amount,4);
  assert.equal(buildTracks(rows.slice(3),dates).length,0);
});

const asOf='2026-12-15T05:00:00.000Z';
const entry:Evidence={source:'gov',title:'电网项目终止',url:'https://www.gov.cn/test',
  published:'2026-12-14',available:asOf,hash:'abcdef012345',snapshot:'a',version:1,first:asOf};
const ms=Date.parse(asOf);
test('catalyst eligibility respects publication and acquisition times, source, risk and recency',()=>{
  const accepted=classifyDriver(entry,ms)!;
  assert.equal(accepted.kind,'政策');
  assert.equal(accepted.flag,'反证待核');
  assert.deepEqual(accepted.themes,['T1']);
  assert.equal(driverFlag('拟签署重大合同'),'尚待确认');
  assert.equal(classifyDriver(entry,ms-1),null);
  assert.equal(classifyDriver({...entry,published:'2026-12-16'},ms),null);
  assert.equal(classifyDriver({...entry,source:'sina',published:'2026-12-01'},ms),null);
  assert.equal(classifyDriver({...entry,blocked:true},ms),null);
  assert.equal(classifyDriver({...entry,url:'javascript:alert(1)'},ms),null);
  assert.equal(classifyDriver({...entry,hash:''},ms),null);
});
const policy=classifyDriver(entry,ms)!;
const study:ThemeStudy={snapshotId:'test',asOf,closeDate:dates[4],received:asOf,baskets:tracks,accounts:[],
  population:3,monitored:['A','B','C'],latestNews:null,latestPoll:null,issues:[],
  events:Array.from({length:7},(_,i)=>({...policy,id:'P'+i,themes:[i===6?'T1':'T3'],title:'材料'+i}))};
test('frozen evidence prioritizes the requested theme, keeps source detail, and bounds input',()=>{
  const frozen=freezeStudy(study,null,'T1');
  assert.equal(frozen.study.events.length,5);
  assert.equal(frozen.study.events[0].title,'材料6');
  assert.equal(frozen.study.events[0].id,'P1');
  assert.equal(frozen.sources.find(s=>s.id==='P1')?.hash,entry.hash);
  assert.equal(frozen.coverage.events,7);
  assert.equal(study.events[0].id,'P0');
  assert.throws(()=>freezeStudy(study,null,'T99'),/缺失/);
});
test('six topic review must cite the actual theme and all available source types',()=>{
  const ids=['M','D','G','L','S1','T1','T3','F1','A1','P1','N1'];
  const packet={study,theme:'T1',sources:ids.map(id=>({id,label:id,details:id,source:'source'}))};
  const findings=[...topics,'题材与催化'].map((topic,i)=>({
    topic,judgment:'待核查的引用与后续确认条件。'.repeat(5),counter:'反证',gap:'未知',confirm:'确认',invalidate:'失效',
    evidence:[['M','D'],['M','S1'],['M','S1'],['M','G'],['M','L'],['T1','F1','A1','P1','N1']][i],
  }));
  assert.equal(validateFindings(findings,packet,null).length,6);
  assert.throws(()=>validateFindings(findings.slice(0,5),packet,null),/缺少/);
  findings[5].evidence[0]='T3';
  assert.throws(()=>validateFindings(findings,packet,null),/引用/);
  findings[5].evidence[0]='T1';
  findings[5].evidence.pop();
  assert.throws(()=>validateFindings(findings,packet,null),/N 类/);
  findings[5].evidence.push('N1');
  findings[5].judgment+='600001.SH';
  assert.throws(()=>validateFindings(findings,packet,null),/证券代码/);
});

test('finding checks flag averages, dates, and references omitted by the model without changing its text',()=>{
  const packet={sources:[{id:'A1'},{id:'A2'}],study:{events:[{id:'A1',symbol:'600001.SH',published:'2026-12-14T16:00:00.000Z'}]}} as unknown as StrategyResearch;
  const finding={topic:'市场与双环' as const,judgment:'前五有效日均量，A1、A2，未列出P9，无公司公告',evidence:['A1'],counter:'',confirm:'',invalidate:'',gap:''};
  const check=auditFinding(finding,packet);
  assert.deepEqual(check.extra,['A2']);
  assert.deepEqual(finding.evidence,['A1']);
  for(const expected of ['最多四天','2026-12-15 零点','P9','无法证明没有公告'])assert.ok(check.notes.join('').includes(expected));
});
