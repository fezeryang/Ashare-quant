import test from 'node:test';
import assert from 'node:assert/strict';
import { computePortfolioState, estimateAShareFees } from './ledger.ts';
import type { LedgerEntry } from '../domain/types.ts';

test('estimateAShareFees applies min 5 CNY commission, 0.05% sell stamp duty, and 0.001% transfer fee', () => {
  const smallBuy = estimateAShareFees('BUY', 10000);
  assert.equal(smallBuy.commissionCny, 5);
  assert.equal(smallBuy.stampDutyCny, 0);
  assert.equal(smallBuy.transferFeeCny, 0.1);
  assert.equal(smallBuy.totalCostCny, 5.1);

  const largeSell = estimateAShareFees('SELL', 100000);
  assert.equal(largeSell.commissionCny, 25);
  assert.equal(largeSell.stampDutyCny, 50);
  assert.equal(largeSell.transferFeeCny, 1);
  assert.equal(largeSell.totalCostCny, 76);
});

test('computePortfolioState enforces T+1 sellable shares, cash reconciliation, and PIT date cutoff', () => {
  const entries: LedgerEntry[] = [
    {
      id: 1,
      portfolioId: 'p-readonly',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-12-01',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 200000,
      note: '初始入金',
      createdAt: '2026-12-01T09:00:00Z',
    },
    {
      id: 2,
      portfolioId: 'p-readonly',
      entryType: 'BUY',
      symbol: '000001.SZ',
      tradeDate: '2026-12-04',
      quantity: 1000,
      priceCny: 11.0,
      feeCny: 5,
      taxCny: 0.11,
      cashDeltaCny: -11005.11,
      note: '买入平安银行',
      createdAt: '2026-12-04T10:00:00Z',
    },
    {
      id: 3,
      portfolioId: 'p-readonly',
      entryType: 'BUY',
      symbol: '000001.SZ',
      tradeDate: '2026-12-07',
      quantity: 500,
      priceCny: 11.5,
      feeCny: 5,
      taxCny: 0.06,
      cashDeltaCny: -5755.06,
      note: '当日加仓 500 股（T+0 冻结不可卖）',
      createdAt: '2026-12-07T10:00:00Z',
    },
  ];

  const state = computePortfolioState(
    entries,
    { '000001.SZ': { price: 12.0, name: '平安银行', source: '腾讯行情' } },
    '2026-12-07',
  );

  assert.equal(state.cashCny, 183239.83);
  assert.equal(state.positions.length, 1);
  assert.equal(state.positions[0].totalShares, 1500);
  assert.equal(state.positions[0].sellableShares, 1000); // 500 bought on 2026-12-07 are frozen
  assert.equal(state.positions[0].t0FrozenShares, 500);
  assert.equal(state.totalMarketValueCny, 18000);
  assert.equal(state.totalEquityCny, 201239.83);
});

test('computePortfolioState rejects T+0 selling of newly bought shares and marks missing market price as null', () => {
  const badEntries: LedgerEntry[] = [
    {
      id: 1,
      portfolioId: 'p1',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-12-07',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 500000,
      note: '',
      createdAt: '2026-12-07T09:00:00Z',
    },
    {
      id: 2,
      portfolioId: 'p1',
      entryType: 'BUY',
      symbol: '600519.SH',
      tradeDate: '2026-12-07',
      quantity: 100,
      priceCny: 1500,
      feeCny: 37.5,
      taxCny: 1.5,
      cashDeltaCny: -150039,
      note: '',
      createdAt: '2026-12-07T09:35:00Z',
    },
    {
      id: 3,
      portfolioId: 'p1',
      entryType: 'SELL',
      symbol: '600519.SH',
      tradeDate: '2026-12-07',
      quantity: 100,
      priceCny: 1520,
      feeCny: 38,
      taxCny: 76,
      cashDeltaCny: 151886,
      note: '违规 T+0 卖出',
      createdAt: '2026-12-07T14:00:00Z',
    },
  ];

  assert.throws(() => computePortfolioState(badEntries, {}, '2026-12-07'), /T\+1/);

  // Without market price, valuation must be null (never 0)
  const validOnly = badEntries.slice(0, 2);
  const noPriceState = computePortfolioState(validOnly, {}, '2026-12-07');
  assert.equal(noPriceState.totalMarketValueCny, null);
  assert.equal(noPriceState.totalEquityCny, null);
  assert.equal(noPriceState.positions[0].marketPriceCny, null);
  assert.throws(() => computePortfolioState(badEntries, {}, '2026-12-08'), /T\+1/);
  const withPriorLot = [
    badEntries[0], { ...badEntries[1], id: 2 },
    { ...badEntries[1], id: 3, tradeDate: '2026-12-08' },
    { ...badEntries[2], id: 4, tradeDate: '2026-12-08' },
  ];
  const held = computePortfolioState(withPriorLot, {}, '2026-12-08').positions[0];
  assert.equal(held.totalShares, 100);
  assert.equal(held.sellableShares, 0);
  assert.equal(computePortfolioState(withPriorLot, {}, '2026-12-09').positions[0].sellableShares, 100);
  assert.throws(() => computePortfolioState([
    { ...badEntries[0], tradeDate: '2026-12-04', entryType: 'WITHDRAW', cashDeltaCny: -100 },
    badEntries[0],
  ], {}, '2026-12-08'), /现金不足/);
});
