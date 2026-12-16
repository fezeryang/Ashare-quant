import test from 'node:test';
import assert from 'node:assert/strict';
import {priceDomain,priceRange} from './scenarioPrice.ts';

test('情景只接受准确的人民币价格区间，不误读日期、收益率或多个区间',()=>{
  assert.deepEqual(priceRange('￥1,020.50 元 至 ¥1,150 元'),[1020.5,1150]);
  assert.deepEqual(priceRange('9–11.2（阻力位）'),[9,11.2]);
  for(const text of ['10-15%','2026-02-03','10-9','0-3','20-25 / 30-40','9,10-30','2.2-3.1倍','缺数据'])assert.equal(priceRange(text),undefined);
});
test('图上坐标与悬停数值互逆，单价有宽度，缺数据不捏造坐标轴',()=>{
  assert.equal(priceDomain([NaN,-1,0]),undefined);
  const d=priceDomain([208,193,214])!;
  assert.equal(d.at(d.position(208)/100),208);
  assert.ok(d.min<193&&d.max>214);
  assert.equal(priceDomain([50])!.at(.5),50);
});
