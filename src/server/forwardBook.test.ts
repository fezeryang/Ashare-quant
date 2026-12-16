import {test} from 'node:test';
import assert from 'node:assert/strict';
import {InvestmentStore} from './storage.ts';
import {forwardBook,readCatalysts} from './forwardBook.ts';

test('首页只读组合，缺价不展示权重，未来公告可追溯、同主题后续延期排除旧日期',()=>{
  const store=new InvestmentStore(':memory:');
  const portfolioId='p-readonly-main';
  const now=Date.parse('2032-04-07T15:31:00+08:00');
  const symbol='600519.SH';
  try{
    store.createPortfolio('other','隔离测试','SHADOW_SIM');
    const entry={portfolioId,tradeDate:'2032-04-07',feeCny:0,taxCny:0,note:'单测'};
    store.appendLedgerEntry({...entry,entryType:'DEPOSIT',quantity:0,priceCny:0,cashDeltaCny:10000,symbol:null});
    store.appendLedgerEntry({...entry,entryType:'BUY',symbol,quantity:100,priceCny:10,cashDeltaCny:-1000});
    const meta={secCode:'600519',secName:'隔离样本',announcementId:'1100000011',title:'股东会召开通知',
      adjunctUrl:'https://static.cninfo.com.cn/finalpage/2032-04-07/1100000011.PDF',
      disclosedTime:'2032-04-07T08:00:00+08:00',receivedTime:'2032-04-07T08:30:00+08:00',
      origin:'REAL_PUBLIC_PROBE',source:'CNINFO'} as const;
    store.saveAnnouncements(symbol,[meta]);
    const chunk={chunkId:'z',announcementId:meta.announcementId,symbol,disclosedTime:meta.disclosedTime,pageNumber:1,paragraphIndex:1,charStart:0,charEnd:25,text:'股东会召开日期：2032年4月10日'};
    store.saveAnnouncementDocument({...meta,symbol,pageCount:1,chunkCount:1,sha256:'a'.repeat(64),status:'INGESTED',errorMessage:null,byteLength:42,ingestedAt:'2032-04-07T09:00:00+08:00'},[chunk]);
    const db=store.getForecastConnection();
    const count=()=>db.prepare("SELECT total_changes() AS n").get()?.n;
    const before=count();
    const a=forwardBook(store,portfolioId,now);
    assert.equal(a.positions[0].upcoming,1);
    assert.equal(a.positions[0].weight,null);
    assert.equal(a.positions[0].frozen,100);
    assert.equal(a.cashPct,null);
    assert.equal(a.candidates[0].page,1);
    const b=forwardBook(store,'other',now);
    assert.equal(b.hasEntries,false);
    assert.deepEqual(b.positions,[]);
    assert.throws(()=>forwardBook(store,'unknown',now));
    assert.equal(count(),before);
    assert.deepEqual(readCatalysts(store,Date.parse('2032-04-07T08:40:00+08:00')).candidates,[]);
    assert.deepEqual(readCatalysts(store,Date.parse('2032-04-10T00:00:00+08:00')).candidates,[]);
    store.saveAnnouncements(symbol,[{...meta,announcementId:'1100000012',title:'股东会延期通知',
      disclosedTime:'2032-04-07T09:30:00+08:00',receivedTime:'2032-04-07T09:35:00+08:00'}]);
    assert.equal(readCatalysts(store,now).conflicts,1);
    assert.equal(readCatalysts(store,now).candidates.length,0);
  }finally{store.close()}
});
