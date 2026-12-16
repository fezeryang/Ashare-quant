import test from 'node:test';
import assert from 'node:assert/strict';
import type { DailyBar, FinancialStatementRecord, FactorBacktestConfig } from '../domain/types.ts';
import { runPitFactorBacktest } from './quantEngine.ts';

const dates = Array.from({length: 42}, (_, i) => new Date(Date.UTC(2026, 7, 3 + i + 2*Math.floor(i/5))).toISOString().slice(0, 10));
const symbols = ['600001.SH','600002.SH','600003.SH','600004.SH'];
const config: FactorBacktestConfig = {
  factorId: 'MOM_20D', topHoldingsCount: 1, rebalancePeriodDays: 5, enforcePriceLimits: true,
  commissionRate: 0, stampDutySellRate: 0, slippageBps: 0,
};
function market(getPrice: (stock: number, time: number) => number): Record<string, DailyBar[]> {
  return Object.fromEntries(symbols.map((symbol, index) => [symbol, dates.map((date, time) => {
    const close = getPrice(index, time);
    return {date, close, open: close, high: close, low: close, volumeLots: 100,
      source: 'test', adjustment: 'QFQ', origin: 'SIMULATED'};
  })]));
}
const gap = () => market((index, t) => index || t < 20 ? 10 : t === 20 ? 10.5 : 11.34);

test('unfilled signals hold cash, no fallback and no phantom fees', () => {
  const bars = market((_, t) => t < 20 ? 10 : t === 20 ? 11 : 11.55);
  const first = runPitFactorBacktest(bars, {}, {...config, commissionRate: .001}).navSeries[1];
  assert.equal(first.turnoverPct, 0);
  assert.equal(first.strategyNetNav, 1);
  assert.equal(first.cashPct, 100);
  assert.equal(first.blocked?.length, 1);
  assert.deepEqual(first.held, []);
});

test('the signal close cannot capture an overnight gap, missing future bars never change selection', () => {
  const original = runPitFactorBacktest(gap(), {}, config);
  const first = original.navSeries[1];
  assert.equal(first.strategyNetNav, 1);
  assert.equal(first.executionDate, dates[21]);
  assert.deepEqual(first.held, [symbols[0]]);
  const bars = gap();
  bars[symbols[0]].splice(25, 1);
  const incomplete = runPitFactorBacktest(bars, {}, config);
  assert.deepEqual(incomplete.navSeries[1].selected, first.selected);
  assert.deepEqual(incomplete.navSeries[1].held, first.held);
  assert.equal(incomplete.pitAuditPassed, false);
});

test('a locked exit preserves actual units, cash and subsequent drawdown', () => {
  const bars = market((i,t) => i || t < 20 ? 10 : t < 25 ? 10.5 : t < 29 ? 9.45 : 9.0);
  const r = runPitFactorBacktest(bars, {}, config);
  assert.deepEqual(r.navSeries[2].held, [symbols[0]]);
  assert.equal(r.navSeries[2].turnoverPct, 0);
  assert.equal(r.navSeries[2].cashPct, 0);
  assert.equal(r.navSeries[2].strategyNetNav, .8571);
  assert.match(r.navSeries[2].blocked?.join('') ?? '', /卖出受限/);
});

test('later ROE revisions do not replace an earlier disclosed statement', () => {
  const data = gap();
  const original: Record<string, FinancialStatementRecord[]> = {};
  for (const [i, symbol] of symbols.entries()) {
    original[symbol] = [{symbol, reportDate: '2026-03-31', disclosedDate: dates[1], revisedDate: null,
      roePct: i + 1} as FinancialStatementRecord];
  }
  const cfg: FactorBacktestConfig = {...config, factorId: 'QUALITY_ROE'};
  const before = runPitFactorBacktest(data, original, cfg);
  original[symbols[0]].unshift({...original[symbols[0]][0], revisedDate: dates[30], roePct: 99});
  const after = runPitFactorBacktest(data, original, cfg);
  assert.deepEqual(after.navSeries.slice(0,4), before.navSeries.slice(0,4));
  assert.deepEqual(after.navSeries[4].selected, [symbols[0]]);
});

test('open gaps at the price limit and zero-volume sessions cannot be purchased', () => {
  for (const mode of ['limit','suspended']) {
    const data = gap();
    const next = data[symbols[0]][21];
    if (mode === 'limit') next.open = 11.55;
    else next.volumeLots = 0;
    assert.deepEqual(runPitFactorBacktest(data, {}, config).navSeries[1].held, []);
  }
});
