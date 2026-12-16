import assert from 'node:assert/strict';
import test from 'node:test';
import type { FinancialStatementRecord, MarketSnapshot } from '../domain/types.ts';
import { getCachedMarketBreadthSummary, getPortfolioAttributionReport } from './advancedM7Service.ts';
import { getRiskQuote, submitShadowOrder } from './executionM5Service.ts';
import { liveSession } from './liveMarket.ts';
import { getPortfolioGovernanceSnapshot } from './portfolioM4Service.ts';
import { runDcfForSymbol } from './quantValuationService.ts';
import { InvestmentStore } from './storage.ts';

const symbol = '600001.SH', day = '2026-12-15', prior = '2026-12-14';
const eventTime = day + 'T14:20:00+08:00', receivedTime = day + 'T06:20:04Z';
const clock = Date.parse(day + 'T14:20:06+08:00');
const quote = {
  symbol, name: '测试制造', source: 'Tushare rt_k', origin: 'REAL_AUTHORIZED',
  lastPrice: 10.5, prevClose: 10, openPrice: 10, highPrice: 11, lowPrice: 9,
  changePct: 5, volumeLots: 2000, turnoverCny: 2100000, eventTime, receivedTime, latencyMs: 200,
} satisfies MarketSnapshot;

function isolatedFeed() {
  const store = new InvestmentStore(':memory:');
  store.upsertInstrument(symbol, quote.name, true, { industry: '制造', listDate: '2020-01-01' });
  store.saveTradingCalendar([{ calDate: day, exchange: 'SSE', isOpen: true, pretradeDate: prior }]);
  store.saveSnapshotTick({ ...quote, source: 'Tushare daily', lastPrice: 10, prevClose: 9.8,
    eventTime: prior + 'T15:00:00+08:00', receivedTime: prior + 'T07:01:00Z' });
  const market = new Map<string, MarketSnapshot>([[symbol, quote]]);
  const index = { ...quote, symbol: '000001.SH', source: 'Tushare rt_idx_k' };
  const board = { session: liveSession(store, new Date()), quotes: [index] };
  store.attachMarketFeed(() => market, () => board);
  return { store, market, board };
}

test('valuation and risk use the same live batch, keep historical marks and fail closed on a missing symbol', async t => {
  t.mock.timers.enable({apis: ['Date'], now: clock});
  const { store, market } = isolatedFeed();
  try {
    store.saveFinancialStatements([{
      symbol, secName: quote.name, reportDate: '2025-12-31', reportName: '测试年报',
      disclosedDate: '2026-04-01', revisedDate: null, source: 'fixture', origin: 'REAL_PUBLIC_PROBE',
      bpsCny: null, epsCny: 1, estimatedShares: 2e8, totalEquityCny: null, monetaryFundsCny: 5e8,
      totalLiabilitiesCny: 2e8, freeCashFlowCny: 3e8, operatingCashFlowCny: null, parentNetProfitCny: 2e8,
    } as FinancialStatementRecord]);
    const dcf = await runDcfForSymbol(store, symbol);
    assert.equal(dcf.priceAsOf, eventTime);
    assert.equal(dcf.priceReceivedAt, receivedTime);
    assert.equal(dcf.priceSource, quote.source);
    assert.equal(dcf.valuation.currentPriceCny, quote.lastPrice);
    assert.equal((await runDcfForSymbol(store, symbol, {}, prior)).valuation.currentPriceCny, 10);
    assert.equal(getRiskQuote(store, symbol)?.prevClose, 10);
    assert.equal(getRiskQuote(store, symbol)?.receivedAt, receivedTime);
    const portfolioId = 'sim-only';
    store.createPortfolio(portfolioId, 'isolated test', 'SHADOW_SIM');
    const request = { portfolioId, symbol, side: 'BUY' as const, limitPriceCny: 10, quantity: 100 };
    const stale = await submitShadowOrder(store, {...request, clientOrderId: 'strict', quoteMaxAgeSec: 3});
    assert.match(stale.order.rejectReason!, /行情过期/);
    market.clear();
    assert.equal(getRiskQuote(store, symbol), null);
    assert.equal((await runDcfForSymbol(store, symbol)).valuation.marginOfSafetyPct, null);
    const missing = await submitShadowOrder(store, {...request, clientOrderId: 'missing', syncQuoteIfMissing: true});
    assert.match(missing.order.rejectReason!, /缺失真实最新行情/);
    assert.equal(store.getReplayTicks(symbol).length, 1);
    assert.equal(store.getLedgerEntries(portfolioId).length, 0);
  } finally { store.close(); }
});

test('portfolio monitoring shares a price with attribution, read-only polling has no writes, coverage exceeds the old 120-row limit', async t => {
  t.mock.timers.enable({apis: ['Date'], now: clock});
  const {store, market, board} = isolatedFeed();
  try {
    const portfolioId = 'p-readonly-main';
    const base = {portfolioId, tradeDate: prior, feeCny: 0, taxCny: 0, note: 'isolated fixture'};
    store.appendLedgerEntry({...base, entryType: 'DEPOSIT', symbol: null, quantity: 0, priceCny: 0, cashDeltaCny: 2000});
    store.appendLedgerEntry({...base, entryType: 'BUY', symbol, quantity: 100, priceCny: 10, cashDeltaCny: -1000});
    store.bulkUpsertInstruments(Array.from({length: 330}, (_, i) => {
      const code = String(600100 + i);
      return {symbol: code + '.SH', name: '测试', code, exchange: 'SH', board: 'SH_MAIN', listDate: '2020-01-01'};
    }));
    const breadth = getCachedMarketBreadthSummary(store);
    assert.ok(breadth.totalUniverse >= 331);
    assert.equal(breadth.advancingCount, 1);
    assert.equal(breadth.cachedWithQuote, 1);
    const marks = await getPortfolioGovernanceSnapshot(store, portfolioId, {readOnly: true, syncQuotes: true});
    assert.equal(marks.computed.totalEquityCny, 2050);
    assert.equal(marks.quoteSyncReport.find(x => x.symbol === symbol)?.eventTime, eventTime);
    assert.ok(marks.drift.alerts.length);
    assert.equal(store.listPortfolioAlerts(portfolioId, 10).length, 0);
    const indexBars = Array.from({length: 18}, (_, i) => ({
      date: new Date(Date.parse(prior) - (17 - i) * 86400000).toISOString().slice(0, 10),
      open: 10, close: 10, low: 10, high: 10, volumeLots: 10, adjustment: 'NONE' as const,
      source: 'Tushare index_daily', origin: 'REAL_AUTHORIZED' as const,
    }));
    store.saveDailyBars('000001.SH', 'day', indexBars);
    const report = await getPortfolioAttributionReport(store, portfolioId);
    assert.equal(report.currentEquityCny, 2050);
    assert.equal(report.benchmarkCumulativePct, 5);
    assert.equal(store.getDailyBars('000001.SH', 'day', 'NONE').length, 18);
    board.quotes.length = 0;
    assert.equal((await getPortfolioAttributionReport(store, portfolioId)).excessReturnPct, null);
    market.clear();
    const failed = await getPortfolioGovernanceSnapshot(store, portfolioId, {readOnly: true});
    assert.equal(failed.computed.totalEquityCny, null);
    assert.equal(failed.quoteSyncReport.find(x => x.symbol === symbol)?.source, 'UNAVAILABLE');
    await assert.rejects(getPortfolioAttributionReport(store, portfolioId), /UNAVAILABLE/);
  } finally { store.close(); }
});
