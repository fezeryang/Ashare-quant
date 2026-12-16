import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {parseFeed,type Evidence} from './radarSources.ts';
import {classifyEvidence} from './radarEngine.ts';
import {briefInput,verifyUse} from './evidenceUse.ts';
import {related,observed,publicBrief} from './stockImpact.ts';
import {parseForum,opinion,toneOf,parseStockNews,stockCoverage,StockPublic} from './stockPublic.ts';
import type {StockImpact} from './radarService.ts';

const now=Date.parse('2026-12-15T12:00:00+08:00');
const stamp=new Date(now).toISOString();
const company={symbol:'000001.SZ',name:'平安银行',industry:'银行',listed:'1991-04-03',day:null,previous:null,close:null,received:null};
const peer={...company,symbol:'600036.SH',name:'招商银行'};
const event:Evidence={title:'金融统计数据报告',source:'pbc',published:'2026-12-14',available:stamp,first:stamp,hash:'test',version:1,snapshot:'test',url:'https://www.pbc.gov.cn/'};
const forumPage=(re:unknown[])=>'var article_list='+JSON.stringify({bar_code:'000001',re})+'; var other_list={}';
const post={post_id:1,post_title:'继续看好',post_type:0,post_state:0,stockbar_code:'000001',post_publish_time:'2026-12-15 10:00:00'};

test('policy sources reject off-domain, malformed and future releases, retain day precision',()=>{
  const item={TITLE:'政策文件',URL:'https://www.gov.cn/zhengce/202612/content_123.htm',DOCRELPUBTIME:'2026-12-14'};
  const result=parseFeed('gov',JSON.stringify([item,{...item,URL:item.URL.replace('gov.cn','gov.cn.invalid')},{...item,DOCRELPUBTIME:'2026-12-16',URL:item.URL.replace('123','222')}]),now);
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].published,'2026-12-14');
  assert.equal(parseFeed('ndrc','<li><a href="./202612/t20261201_123.html" title="虚拟电厂交易通知">通知</a><span>2026/12/01</span>',now).items[0].published,'2026-12-01');
  assert.throws(()=>parseFeed('ndrc','error',now));
});
test('forum validates stock, deduplicates titles, excludes ads, future posts, different securities and non-user items',()=>{
  const html=forumPage([post,{...post,post_id:2},{...post,post_id:3,post_title:'看空',stockbar_code:'600036'},
    {...post,post_id:4,post_title:'上涨',post_type:20},{...post,post_id:5,post_title:'必涨加群'},
    {...post,post_id:6,post_title:'下跌',post_publish_time:'2026-12-16 08:00:00'},
    {...post,post_id:7,post_title:'割肉',post_publish_time:'2026-12-14 10:00:00'}]);
  assert.throws(()=>parseForum(html,'600036',now));
  const entries=parseForum(html,'000001',now);
  assert.equal(entries.posts.length,2);
  const summary=opinion(entries.posts,now);
  assert.equal(summary.rows.length,1);assert.equal(summary.positive,1);
  for(const text of ['不看好','看好？','看好还是看空','明天开会'])assert.equal(toneOf(text).tone,'未判定');
  assert.equal(toneOf('今天减仓').tone,'偏消极');
});
test('stock news checks the page and requires an explicit title match',()=>{
  const line=(title:string)=>"2026-12-14&nbsp;10:01&nbsp;&nbsp;<a target='_blank' href='https://finance.sina.com.cn/roll/"+title+".shtml'>"+title+"</a>";
  const content='(000001)个股资讯'+line('平安银行分红')+line('招商银行')+line('平安银行分红');
  assert.equal(parseStockNews(content,company,now).articles.length,1);
  assert.throws(()=>parseStockNews(content,peer,now));
});
test('concurrent reads share requests, failure retains prior sample and labels it delayed',async()=>{
  const db=new DatabaseSync(':memory:');
  let calls=0;
  const collector=new StockPublic(db,async()=>{calls++;throw Error('HTTP 429')});
  const cached={success:stamp,next:'2020-01-01',data:parseForum(forumPage([post]),'000001',now)};
  db.prepare('INSERT INTO radar_stock_sources VALUES(?,?)').run(company.symbol,JSON.stringify({forum:cached}));
  await Promise.all([collector.sync(company),collector.sync(company)]);
  await collector.sync(company);
  assert.equal(calls,2);
  const view=stockCoverage(collector.read(company.symbol),now);
  assert.equal(view.forum.sample?.positive,1);
  assert.equal(view.forum.status,'DELAYED');
  assert.equal(view.news.status,'UNAVAILABLE');
  assert.equal(collector.read(peer.symbol).forum,undefined);db.close();
});
test('industry rule is a hypothesis, peer disclosure, isolated and undated items stay out',()=>{
  const match=(extra:Partial<Evidence>)=>classifyEvidence([{...event,...extra}],[company,peer],now)[0];
  assert.equal(related(match({}),company,now)?.group,'政策与数据');
  assert.equal(related(match({issuer:company.symbol,source:'cninfo'}),company,now)?.group,'公司');
  assert.equal(related(match({issuer:peer.symbol,source:'cninfo'}),company,now),undefined);
  assert.equal(related(match({blocked:true}),company,now),undefined);
  assert.equal(related(match({published:null}),company,now),undefined);
  assert.equal(related(match({title:'招商银行分红',source:'sina'}),company,now),undefined);
  assert.equal(match({available:'2026-12-16'}),undefined);
});
test('first post-receipt close anchors exact trading sessions, missing sessions are not filled',()=>{
  const dates=['2026-12-10','2026-12-11','2026-12-14','2026-12-15'];
  const prices=new Map(dates.map((date,i)=>[date,{date,close:10+i,volumeLots:500}]));
  const result=observed({available:'2026-12-10T15:05:00+08:00'},dates,prices,now)!;
  assert.equal(result.start,'2026-12-11');assert.equal(result.observations[0].pct,(12/11-1)*100);
  assert.equal(result.observations[1].pct,null);
  assert.equal(observed(event,dates,prices,now),null);
  prices.delete('2026-12-11');
  assert.equal(observed({available:'2026-12-10T15:05:00+08:00'},dates,prices,now),null);
});
test('forecast receives no raw posts, delayed samples or future evidence',()=>{
  const data=stockCoverage({forum:{next:stamp,success:stamp,data:parseForum(forumPage([post]),'000001',now)}},now);
  const i={...related(classifyEvidence([event],[company],now)[0],company,now)!,market:null};
  const d:StockImpact={...data,intraday:null,at:stamp,watching:true,health:[],items:[i,{...i,available:'2026-12-16'}],symbol:company.symbol,name:company.name,industry:company.industry};
  const brief=publicBrief(d);
  assert.equal(brief.items.length,1);assert.equal(brief.opinion?.positive,1);
  assert.ok(!JSON.stringify(brief).includes(post.post_title));
  assert.equal(briefInput(brief)?.items[0].id,'N1');
  const used={id:'N1',decision:'采纳',scenario:'BEAR',reason:'风险扩大',verify:'核实敞口'};
  const bear={scenarioType:'BEAR',triggerCondition:'[N1] 下行风险'};
  assert.equal(verifyUse(brief,[used],[bear])[0].decision,'采纳');
  const condition='本行按揭贷款逾期率上升';
  const technical=[{...bear,triggerCondition:'跌破前低'}];
  assert.equal(verifyUse(brief,[{...used,condition}],technical)[0].condition,condition);
  assert.equal(verifyUse(brief,[{...used,condition:'股吧出现负面评论'}],technical)[0].decision,'未说明');
  for(const triggers of [[],[{...bear,scenarioType:'BULL'}],[bear,{...bear,scenarioType:'BASE'}]]){
    assert.equal(verifyUse(brief,[used],triggers)[0].decision,'未说明');
  }
  assert.equal(verifyUse(brief,[used,used],[bear])[0].decision,'未说明');
  assert.equal(verifyUse(brief,[{...used,id:'O1'}],[bear])[1].decision,'未说明');
  const donation={...i,title:'抗震救灾捐赠1000万元'};
  assert.equal(publicBrief({...d,items:[donation,{...i,title:'捐款1000万元支援地震灾区'},{...i,title:'捐款1000万元助学'}]}).items.length,2);
  d.forum.status='DELAYED';assert.equal(publicBrief(d).opinion,null);
});
