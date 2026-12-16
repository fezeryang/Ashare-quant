import test from 'node:test';
import assert from 'node:assert/strict';
import type { DailyBar, MarketTerminalBundle } from '../domain/types.ts';
import { computeNormalizedComparison } from './marketTerminalMath.ts';
import { compareRisk, rebaseComparison, authorizationDenied, lastCompletedSession, quoteStatus, comparisonRange, selectBars, terminalSma, validateBundle, validateComparison } from './terminalChart.ts';

const bars = [10, 12, 14, 16].map((close, i): DailyBar => ({
  date: '2026-05-0' + (5 + i), open: close - 1, high: close + 2, low: close - 2, close,
  volumeLots: 1000, origin: 'REAL_AUTHORIZED', source: 'Tushare unit test', adjustment: 'QFQ',
}));

test('区间以交易日收盘价对齐，不向窗口外借数据', () => {
  assert.equal(selectBars(bars, { from: '2026-05-06', to:'2026-05-10' }), null);
  assert.equal(selectBars(bars, { from: '2026-05-02', to:'2026-05-08' }), null);
  const result = selectBars(bars, { from: '2026-05-06', to:'2026-05-08' })!;
  assert.equal(result.count, 3);
  assert.equal(result.to, '2026-05-08');
  assert.equal(result.low, 10);
  assert.equal(result.high, 18);
  assert.ok(Math.abs(result.change - 100 / 3) < 1e-10);
  assert.equal(selectBars(bars, { from:'2026-05-08', to:'2026-05-11' }), null);
  assert.deepEqual(terminalSma(bars, 3), [{time:'2026-05-07',value:12}, {time:'2026-05-08',value:14}]);
});

test('终端拒绝标的错配、混用复权、无序、非法日期和模拟价格', () => {
  const bundle = {symbol:'600519.SH', timeframe:'day', adjustment:'QFQ', bars} as MarketTerminalBundle;
  const validate = (data: MarketTerminalBundle) => validateBundle(data, '600519.SH', 'day');
  assert.deepEqual(validate(bundle).bars, bars);
  assert.throws(() => validate({...bundle, symbol:'000001.SZ'}));
  assert.throws(() => validate({...bundle, timeframe:'week'}));
  assert.throws(() => validate({...bundle, adjustment:'NONE'}));
  assert.throws(() => validate({...bundle, bars:[...bars].reverse()}));
  assert.throws(() => validate({...bundle, bars:[{...bars[0],date:'2026-02-31'}]}));
  assert.throws(() => validate({...bundle, bars:[{...bars[0],origin:'SIMULATED'}]}));
});

test('拒绝没有共同基日的旧版归一化对比结果', () => {
  const symbols = ['600519.SH', '000001.SZ'];
  const aligned = computeNormalizedComparison(symbols.map((symbol) => ({ symbol, name:symbol, bars, adjustment:'QFQ' })));
  assert.equal(validateComparison(aligned, symbols, 'QFQ'), aligned);
  assert.throws(() => validateComparison(aligned, symbols, 'NONE'));
  assert.throws(() => validateComparison([aligned[0]], symbols, 'QFQ'));
  assert.throws(() => validateComparison([aligned[0], {...aligned[1],baseDate:'2026-05-06'}], symbols, 'QFQ'));
});


test('仅接受可核验的 Tushare 量价；非授权快照不得覆盖有效历史或关联涨跌停价', () => {
  const bundle = {symbol:'600519.SH', timeframe:'day', adjustment:'QFQ', bars,
    snapshot:{symbol:'600519.SH',source:'legacy',eventTime:bars[0].date,origin:'REAL_PUBLIC_PROBE',lastPrice:10},
    priceLimits:{upperLimitPrice:11}} as MarketTerminalBundle;
  const validate = (rows:DailyBar[]) => validateBundle({...bundle,bars:rows},bundle.symbol,'day');
  const result = validate(bars);
  assert.equal(result.snapshot,null);
  assert.equal(result.priceLimits,null);
  assert.equal(result.bars.length,bars.length);
  assert.throws(()=>validate([{...bars[0],source:'legacy'}]));
  assert.throws(()=>validate([{...bars[0],date:'2099-01-01'}]));
  assert.throws(()=>validate([{...bars[0],low:0}]));
  assert.throws(()=>validate([{...bars[0],origin:'UNAVAILABLE'}]));
  assert.equal(validate([{...bars[0],origin:'DELAYED'}]).bars[0].origin,'DELAYED');
});

test('跨标的区间按共同交易日和各自起点收盘计算，拒绝无效样本', () => {
  const symbols = ['600519.SH','000001.SZ'];
  const series = computeNormalizedComparison(symbols.map((symbol,i)=>({symbol,name:symbol,adjustment:'QFQ',
    bars:i ? [bars[0],bars[1],{...bars[3],close:9}] : bars})));
  const selected = comparisonRange(series,{from:bars[1].date,to:bars[3].date});
  assert.equal(selected?.count,2);
  assert.equal(selected?.returns[1].change,-25);
  assert.equal(comparisonRange(series,{from:bars[2].date,to:bars[3].date}),null);
  for (const invalid of [{source:'legacy'}, {points:series[1].points.map(p=>({...p,close:0}))}]) {
    assert.throws(()=>validateComparison([series[0],{...series[1],...invalid}],symbols,'QFQ'));
  }
});

test('上海收盘前、收盘后及周末的最后完整交易日与授权态', () => {
  assert.equal(lastCompletedSession(new Date('2026-12-13T11:00:00Z')),'2026-12-11');
  assert.equal(lastCompletedSession(new Date('2026-12-14T06:59:00Z')),'2026-12-11');
  assert.equal(lastCompletedSession(new Date('2026-12-14T07:00:00Z')),'2026-12-14');
  assert.ok(authorizationDenied('HTTP 403'));
  assert.ok(authorizationDenied('Tushare 未授权'));
  assert.equal(authorizationDenied('HTTP 503'),false);
  assert.deepEqual(terminalSma(bars,0),[]);
});

test('已收盘的延迟快照与过期快照分开标识', () => {
  const bundle = {bars,snapshot:{eventTime:'2026-05-08T15:00:00+08:00',origin:'DELAYED'}} as MarketTerminalBundle;
  assert.deepEqual(quoteStatus(bundle,'2026-05-08'),{delayed:true,stale:false});
  assert.deepEqual(quoteStatus(bundle,'2026-05-11'),{delayed:true,stale:true});
  assert.ok(quoteStatus({...bundle,failoverReason:'STALE'},'2026-05-08').stale);
});

test('comparison rebases all series to selected common close and computes drawdown only within range',()=>{
  const raw=computeNormalizedComparison(['600519.SH','000001.SZ'].map((symbol,i)=>({symbol,name:symbol,adjustment:'QFQ',
    bars:bars.map((b,j)=>({...b,close:(i?[50,10,8,12]:[70,20,20,20])[j]}))})));
  const range={from:bars[1].date,to:bars[3].date};
  const series=rebaseComparison(raw,range);
  assert.equal(series[0].baseDate,range.from);
  assert.equal(series[1].points[1].value,0);
  const result=compareRisk(series,range)!;
  assert.equal(result.rows[0].drawdown,0);
  assert.ok(Math.abs(result.rows[1].drawdown+20)<1e-8);
  assert.ok(Math.abs(result.rows[1].spread-20)<1e-8);
  assert.notEqual(raw[0].baseDate,series[0].baseDate);
});
