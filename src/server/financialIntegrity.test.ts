import test from 'node:test';
import assert from 'node:assert/strict';
import type { FinancialStatementRecord } from '../domain/types.ts';
import { InvestmentStore } from './storage.ts';
import { runDcfForSymbol } from './quantValuationService.ts';
import { usableMark } from '../core/quoteTime.ts';
import { registerModelExperiment, updateModelExperimentRole } from './advancedM7Service.ts';

const symbol = '600001.SH';
const account = 'p-readonly-main';
const statement = {
  symbol, secName: '测试公司', reportDate: '2025-12-31', reportName: '2025 年报',
  disclosedDate: '2026-04-01', revisedDate: null, source: 'isolated fixture', origin: 'REAL_PUBLIC_PROBE',
  bpsCny: null, epsCny: 1, estimatedShares: 2e8, totalEquityCny: null, monetaryFundsCny: 5e8,
  totalLiabilitiesCny: 2e8, freeCashFlowCny: 3e8, operatingCashFlowCny: null, parentNetProfitCny: 2e8,
} as FinancialStatementRecord;

test('calendar refresh preserves availability of identical rows and timestamps actual changes', t => {
  const store = new InvestmentStore(':memory:');
  t.after(() => store.close());
  const first = '2026-12-15T06:16:30.937Z';
  t.mock.timers.enable({apis: ['Date'], now: Date.parse(first)});
  const calendar = {exchange:'SSE', calDate:'2026-12-15', isOpen:true, pretradeDate:'2026-12-14'};
  const read = () => store.getForecastConnection().prepare(
    'SELECT updated_at FROM trading_calendar WHERE exchange=? AND cal_date=?'
  ).get(calendar.exchange,calendar.calDate)?.updated_at;
  store.saveTradingCalendar([calendar]);
  t.mock.timers.tick(60000);
  store.saveTradingCalendar([calendar]);
  assert.equal(read(), first);
  store.saveTradingCalendar([{...calendar, isOpen:false}]);
  assert.equal(read(), new Date().toISOString());
  t.mock.timers.tick(60000);
  store.saveTradingCalendar([{...calendar, isOpen:false, pretradeDate:null}]);
  assert.equal(read(), new Date().toISOString());
});

test('historical DCF does not use future prices or future revisions, requires shares, FCF and eligible sector', async () => {
  const store = new InvestmentStore(':memory:');
  try {
    store.upsertInstrument(symbol, '测试公司', false, { industry: '制造' });
    const day = '2026-05-05';
    store.saveFinancialStatements([{ ...statement, estimatedShares: null }]);
    await assert.rejects(runDcfForSymbol(store, symbol, {}, day), /股本/);
    const manual = await runDcfForSymbol(store, symbol, { sharesOutstanding: 1e8 }, day);
    assert.ok(manual.notes.some(n => n.includes('手工假设')));
    store.saveFinancialStatements([{...statement, freeCashFlowCny: null}]);
    await assert.rejects(runDcfForSymbol(store, symbol, { currentPriceCny: 9 }), /现金流/);
    store.saveFinancialStatements([statement]);
    const current = await runDcfForSymbol(store, symbol, {currentPriceCny: 9});
    assert.equal(current.assumptions.sharesOutstanding, 2e8);
    assert.equal(current.valuation.currentPriceCny, 9);
    store.upsertInstrument(symbol, '测试银行', false, {industry: '银行'});
    await assert.rejects(runDcfForSymbol(store, symbol, {currentPriceCny: 9}), /金融行业/);
    store.upsertInstrument(symbol, '测试公司', false, {industry: '制造'});
    store.saveSnapshotTick({symbol, name: '测试公司', source: 'Tushare fixture', origin: 'DELAYED',
      lastPrice: 20, prevClose: 19, openPrice: 20, highPrice: 20, lowPrice: 20, changePct: 5,
      volumeLots: 100, turnoverCny: 20000, eventTime: '2026-12-14T15:00:00+08:00',
      receivedTime: '2026-12-14T07:00:00Z', latencyMs: 20});
    const past = await runDcfForSymbol(store, symbol, {sharesOutstanding: 1e8}, day);
    assert.equal(past.assumptions.currentPriceCny, null);
    assert.equal(past.valuation.marginOfSafetyPct, null);
    assert.equal(past.latestStatement.estimatedShares, null);
  } finally { store.close(); }
});

test('reversal preserves original rows, rejects a dependent withdrawal, duplicate and foreign account', () => {
  const store = new InvestmentStore(':memory:');
  try {
    const cash = {portfolioId: account, entryType: 'DEPOSIT' as const, symbol: null, tradeDate: '2026-12-01',
      quantity: 0, priceCny: 0, feeCny: 0, taxCny: 0, cashDeltaCny: 10000, note: 'original'};
    const deposit = store.appendLedgerEntry(cash);
    const withdrawal = store.appendLedgerEntry({...cash, entryType: 'WITHDRAW', cashDeltaCny: -500});
    assert.throws(() => store.reverseLedgerEntry(account, deposit.id, 'test'), /现金不足/);
    assert.throws(() => store.reverseLedgerEntry('other', withdrawal.id, 'test'), /未找到/);
    assert.throws(() => store.reverseLedgerEntry(account, withdrawal.id, '  '), /冲销原因/);
    store.reverseLedgerEntry(account, withdrawal.id, 'duplicate import');
    assert.throws(() => store.reverseLedgerEntry(account, withdrawal.id, 'again'), /已冲销/);
    assert.equal(store.getLedgerEntries(account).length, 1);
    assert.equal(store.listLedgerReversals(account)[0].reason, 'duplicate import');
    const db = store.getForecastConnection();
    assert.equal(db.prepare('SELECT COUNT(*) n FROM ledger_entries').get()?.n, 2);
    assert.throws(() => db.prepare('DELETE FROM ledger_entries WHERE id=?').run(withdrawal.id), /append-only/);
    assert.throws(() => db.prepare('UPDATE ledger_reversals SET reason=?').run('changed'), /append-only/);
  } finally { store.close(); }
});

test('security conflicts stay under review until an explicit status is received', () => {
  const store = new InvestmentStore(':memory:');
  try {
    const item = { symbol, name: '*ST样本', code: '600001', board: 'SH_MAIN', exchange: 'SH' };
    store.bulkUpsertInstruments([item]);
    assert.equal(store.getInstrument(symbol)?.stStatus, 'REVIEW');
    store.upsertInstrument(symbol, '测试公司');
    assert.equal(store.getInstrument(symbol)?.stStatus, 'REVIEW');
    store.bulkUpsertInstruments([{...item, stStatus: 'STAR_ST'}]);
    store.bulkUpsertInstruments([item]);
    assert.equal(store.getInstrument(symbol)?.stStatus, 'STAR_ST');
    store.bulkUpsertInstruments([{...item, name: '测试公司', stStatus: 'NORMAL'}]);
    assert.equal(store.getInstrument(symbol)?.stStatus, 'NORMAL');
    store.upsertInstrument(symbol, 'ST样本');
    assert.equal(store.getInstrument(symbol)?.stStatus, 'REVIEW');
  } finally { store.close(); }
});

test('price eligibility tests both event and ingestion time, data origin, day and age', () => {
  const day = '2026-12-14';
  const now = Date.parse(day + 'T15:10:00+08:00');
  const mark = {price: 10, source: 'exchange test', origin: 'DELAYED', eventTime: day+' 15:00:00 Asia/Shanghai',
    receivedAt: day+'T07:03:00Z'};
  assert.ok(usableMark(mark, day, now));
  assert.ok(!usableMark(mark, day, now, 60));
  for (const bad of [{price: NaN}, {origin: 'SIMULATED'}, {receivedAt: day+'T08:10:00Z'},
    {eventTime: day+'T09:31:00+08:00'}, {eventTime: '2026-12-13T15:00:00+08:00'}]) {
    assert.ok(!usableMark({...mark, ...bad}, day, now));
  }
});

test('an experiment without an independent check cannot be promoted', () => {
  const store = new InvestmentStore(':memory:');
  try {
    const exp = registerModelExperiment(store, {modelName: 'test factor', modelType: 'FACTOR',
      parametersSummary: 'sample', annualReturnPct: 1, sharpeRatio: 1, maxDrawdownPct: 1});
    assert.equal(exp.pitVerified, false);
    assert.throws(() => updateModelExperimentRole(store, exp.experimentId, 'CHAMPION'), /未验证/);
  } finally { store.close(); }
});
