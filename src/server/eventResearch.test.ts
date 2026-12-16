import assert from 'node:assert/strict';
import {test} from 'node:test';
import {InvestmentStore} from './storage.ts';
import {DiscoveryGateway} from './intelligenceGateway.ts';
import {Radar} from './radarService.ts';
import {keywords,classifyHits,EventResearch} from './eventResearch.ts';
import type {Evidence} from './radarSources.ts';
import {cninfoPage} from './marketService.ts';

test('巨潮真实空页、部分返回与异常结构分开处理',()=>{
  const zero={announcements:null,totalRecordNum:0,totalAnnouncement:0,hasMore:false,totalpages:0};
  assert.deepEqual(cninfoPage(zero),{rows:[],total:0});
  for(const invalid of [{},{...zero,totalRecordNum:3},{...zero,hasMore:true},{...zero,totalAnnouncement:4},{announcements:[],totalRecordNum:10}])
    assert.throws(()=>cninfoPage(invalid));
  assert.equal(cninfoPage({announcements:[{secCode:'301120'}],totalRecordNum:27}).total,27);
});

test('订阅从零命中开始，独立于当前搜索，支持已读、归档、恢复及同词去重',()=>{
  const store=new InvestmentStore(':memory:');
  const gateway=new DiscoveryGateway(store,':memory:');
  const radar=new Radar(gateway);
  try{
    const service=new EventResearch(gateway,radar);
    const save={query:'储能 电池',days:7,mode:'all',scope:'all',stage:'跟踪中',note:''} as const;
    const t=service.save(symbol,save);
    assert.equal(service.save(symbol,{...save,query:'电池 储能'}).id,t.id);
    assert.equal(service.read(symbol,'',7).topicTracks.length,1);
    const later=Date.now()+60000;
    const seed=(v:Evidence)=>gateway.db.prepare('INSERT INTO radar_items VALUES (?,?,?,?,?,?)').run(v.source,v.url,v.version,v.hash,v.available,JSON.stringify(v));
    seed(raw('储能电池项目延期','a',later));
    seed(raw('电池','b',later));
    seed(raw('储能电池旧闻','c',later-9*86400000));
    service.scan(symbol,later);
    assert.equal(service.summary().rows[0].unread,1);
    const reopened=new EventResearch(gateway,radar);
    const info=reopened.read(symbol,'互联网',365,later);
    assert.equal(info.items.length,0);
    assert.equal(info.topicTracks[0].updates[0].title,'储能电池项目延期');
    assert.throws(()=>reopened.acknowledge('600519.SH',t.id,[raw('','a').hash]));
    reopened.acknowledge(symbol,t.id,[raw('','a').hash]);
    assert.equal(reopened.summary().rows[0].unread,0);
    reopened.save(symbol,{...save,stage:'已归档'});
    seed(raw('储能电池中标','d',later+30000));
    assert.equal(reopened.read(symbol,'',90,later+31000).topicTracks[0].updates.length,1);
    assert.equal(reopened.read('600519.SH','',90,later+31000).topicTracks.length,0);
    assert.throws(()=>reopened.save(symbol,{...save,stage:'已确认'}));
  }finally{radar.stop();gateway.close();store.close()}
});

const symbol='000001.SZ',now=Date.now();
function raw(text:string,key:string,ms=now-60000):Evidence{
  const time=new Date(ms).toISOString();
  return {issuer:symbol,source:'sina',title:text,url:'https://finance.sina.com.cn/test/'+key,
    published:time,first:time,available:time,version:1,snapshot:key.repeat(64),hash:key.repeat(64)};
}
test('主动检索日期、重复、反证、输入约束和其他公司的排除',()=>{
  assert.deepEqual(keywords(' 储能，澄清 储能'),['储能','澄清']);
  assert.throws(()=>keywords('账户余额'));
  const candidate=raw('储能项目延期公告','a');
  const result=classifyHits([candidate,candidate,raw('储能项目','b',now+1000),{...raw('澄清公告','c'),issuer:'600519.SH'},
    {...raw('储能','d'),blocked:true}],['储能','澄清'],symbol,now,30);
  assert.equal(result.total,1);
  assert.equal(result.excluded,2);
  assert.deepEqual(result.items[0].counter,['延期']);
});
test('跟踪原版在来源修订后保持不变，跨股票和无依据的确认受限',()=>{
 const store=new InvestmentStore(':memory:');
 const gateway=new DiscoveryGateway(store,':memory:');
 const radar=new Radar(gateway);
 try{
   const service=new EventResearch(gateway,radar);
   const seed=(v:Evidence)=>gateway.db.prepare('INSERT INTO radar_items VALUES (?,?,?,?,?,?)').run(v.source,v.url,v.version,v.hash,v.available,JSON.stringify(v));
   const a=raw('测试公司新项目','a');
   seed(a);
   const info=service.read(symbol,'新项目',30);
   assert.equal(info.items.length,1);
   const body={query:'新项目',hash:a.hash,days:30,note:'',stage:'跟踪中'} as const;
   service.save(symbol,body);
   assert.equal(service.save(symbol,body).history.length,1);
   assert.throws(()=>service.save(symbol,{...body,stage:'已确认'}));
   assert.equal(service.save(symbol,{...body,stage:'已失效',note:'取消公告'}).history.length,2);
   const later=now+300000;
   seed({...raw('新项目延期','b',later),version:2,url:a.url});
   assert.equal(service.read(symbol,'新项目',30,now).items[0].hash,a.hash);
   const state=service.read(symbol,'新项目',30,later+1000);
   assert.equal(state.tracks[0].hit.title,a.title);
   assert.equal(state.tracks[0].newCount,1);
   assert.equal(state.tracks[0].updates[0].title,'新项目延期');
   assert.equal(service.read('600519.SH','',30).tracks.length,0);
 }finally{radar.stop();gateway.close();store.close()}
});
