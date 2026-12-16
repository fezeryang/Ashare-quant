import assert from 'node:assert/strict';
import test from 'node:test';
import {chunkPagesWithProvenance,classifyAnnouncementEvent,extractDeterministicIntelligenceEvent,verifyCitationsAgainstChunks} from '../core/intelligence.ts';
import {InvestmentStore} from './storage.ts';
import {terminalEvidence} from './marketService.ts';
import type {AnnouncementItem} from '../domain/types.ts';

const symbol='000001.SZ';
const item:AnnouncementItem={announcementId:'12345678',secCode:'000001',secName:'测试',title:'关联交易公告',
  disclosedTime:'2026-01-01T00:00:00Z',receivedTime:'2026-01-02T00:00:00Z',source:'CNINFO',origin:'REAL_PUBLIC_PROBE',
  adjunctUrl:'https://static.cninfo.com.cn/test.pdf'};
const chunks=chunkPagesWithProvenance(item.announcementId,symbol,item.disclosedTime,[
  '董事会审议该公告。营业收入增长10%。','本次关联交易金额上限为3亿元。']);
const event=extractDeterministicIntelligenceEvent({...item,symbol,chunks,availableTime:'2026-01-03T00:00:00Z'});

test('explicit related transaction title takes precedence over incidental financial vocabulary',()=>{
  assert.equal(event.eventType,'RELATED_TRANSACTION');
  assert.equal(event.sentiment,'NEUTRAL');assert.equal(event.citations[0].pageNumber,2);
  assert.equal(classifyAnnouncementEvent('关于关联交易的监管函','').eventType,'REGULATORY');
  assert.equal(classifyAnnouncementEvent('关联交易风险提示','').eventType,'RISK');
  const c=event.citations[0];
  for(const patch of [{announcementId:'9999'},{paragraphIndex:99},{pageNumber:1}])
    assert.equal(verifyCitationsAgainstChunks([{...c,...patch}],chunks)[0].verified,false);
});

test('only latest classification counts, with matching PDF text, URL and availability required for terminal proof',()=>{
  const db=new InvestmentStore(':memory:',true);
  try {
    db.saveAnnouncements(symbol,[item]);
    db.saveIntelligenceEvent({...event,eventType:'EARNINGS',eventId:'earlier',availableTime:item.receivedTime});
    db.saveIntelligenceEvent(event);
    assert.equal(db.listIntelligenceEvents({symbol}).length,1);
    assert.equal(db.listIntelligenceEvents({symbol,eventType:'EARNINGS'}).length,0);
    assert.equal(terminalEvidence(db,symbol,[item]).length,0);
    const doc={...item,symbol,sha256:'a'.repeat(64),byteLength:100,pageCount:2,chunkCount:chunks.length,
      status:'INGESTED' as const,errorMessage:null,ingestedAt:item.receivedTime};
    db.saveAnnouncementDocument(doc,chunks);
    assert.equal(terminalEvidence(db,symbol,[item])[0].page,2);
    assert.equal(terminalEvidence(db,symbol,[item],Date.parse(item.receivedTime)).length,0);
    assert.equal(terminalEvidence(db,symbol,[{...item,adjunctUrl:'different'}]).length,0);
    db.saveAnnouncementDocument(doc,chunks.map(c=>({...c,text:'内容改变'})));
    assert.equal(terminalEvidence(db,symbol,[item]).length,0);
  }finally{db.close()}
});
