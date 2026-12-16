import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseWorkspace,updateWorkspace,workspaceURL} from './workspace.ts';

test('旧情报地址按研究对象归位，保留行情选区和预测编号',()=>{
  const original=parseWorkspace('?space=intel&symbol=301120.SZ&view=stock-forecast&forecast=stkf-abcd1234&tf=week&adj=NONE&from=2026-11-01&to=2026-12-11');
  assert.equal(original.space,'stock');
  assert.equal(original.forecast,'stkf-abcd1234');
  assert.equal(original.range?.to,'2026-12-11');
  assert.deepEqual(parseWorkspace(workspaceURL(original)),original);
  const changed=updateWorkspace(original,{symbol:'600519.SH'});
  assert.equal(changed.range,undefined);
  assert.equal(changed.forecast,undefined);
  assert.equal(updateWorkspace(changed,{space:'intel',view:'impact'}).space,'stock');
  assert.equal(parseWorkspace('?space=intel&view=harness').space,'stock');
  assert.equal(parseWorkspace('?space=intel&view=sources').view,'events');
  const article=parseWorkspace('?space=intel&disclosure=1225711707&symbol=301120.SZ');
  assert.equal(article.view,'events');
  assert.equal(article.disclosure,'1225711707');
  assert.equal(updateWorkspace(article,{symbol:'600519.SH'}).disclosure,undefined);
  assert.equal(updateWorkspace(article,{view:'search'}).disclosure,undefined);
  assert.equal(parseWorkspace('?space=intel&view=bad').view,'');
});
