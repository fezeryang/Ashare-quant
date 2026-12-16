import test from 'node:test';
import assert from 'node:assert/strict';
import {parseProducts,classifySentence} from './industryEvidence.ts';
import {mergeDay,strategySessions} from './strategyHistory.ts';
import type {TushareTableResponse} from '../core/tushareClient.ts';

const code='000001.SZ';
const table=(fields:string,items:(number|string|null)[][]):TushareTableResponse=>({code:0,msg:null,data:{fields:fields.split(','),items}});
test('product evidence requires matching issuer, currency, time and non-conflicting item values',()=>{
  const raw=[code,'20260630','储能电池','P',12340000,'CNY'];
  const check=(items:(number|string|null)[][])=>parseProducts(table('ts_code,end_date,bz_item,bz_code,bz_sales,curr_type',items),code,'2026-12-15');
  assert.equal(check([raw])?.items[0].sales,12340000);
  assert.equal(check([raw,raw])?.items.length,1);
  for(const [i,x] of [[0,'600519.SH'],[1,'20261231'],[2,'主营合计'],[3,'I'],[4,null],[5,'USD']] as const){
    const edit:(string|number|null)[]=[...raw];edit[i]=x;assert.equal(check([edit]),null);
  }
  assert.equal(check([raw,[...raw.slice(0,4),222,'CNY']]),null);
});
test('negative business statements must not confirm revenue',()=>{
  assert.equal(classifySentence('公司储能产品尚未形成收入。',['储能'])?.kind,'反证待核');
  assert.equal(classifySentence('公司提供储能产品。',['储能'])?.kind,'业务线索');
  assert.equal(classifySentence('光伏行业回暖。',['储能']),undefined);
});
test('dated snapshots reject duplicates, mismatched prices and missing open calendar days',()=>{
  const row=[code,'20261214',10,11,9,10,10,0,500,500];
  const daily=table('ts_code,trade_date,open,high,low,close,pre_close,pct_chg,vol,amount',[row]);
  const p=[code,'20261214',11,9];
  const read=(rows:(number|string)[][])=>mergeDay('2026-12-14',daily,table('ts_code,trade_date,up_limit,down_limit',rows),1);
  assert.equal(read([p]).merged[0].amountCny,500000);
  assert.throws(()=>read([p,p]));assert.throws(()=>read([[code,'20261213',11,9]]));assert.throws(()=>read([]));
  assert.deepEqual(strategySessions({getTradingCalendarDay:d=>d==='2026-12-13'?null:{isOpen:true,pretradeDate:null}},5,'2026-12-14'),['2026-12-14']);
});
