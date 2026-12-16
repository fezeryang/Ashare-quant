import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dispatchTradePlanToShadowOrders,
  getShadowExecutionState,
  runShadowExecutionChaosSuite,
  simulateShadowOrderAction,
  submitShadowOrder,
  toggleGlobalKillSwitch,
} from './executionM5Service.ts';
import { generateAndSaveTradePlan, updatePortfolioPolicyAndMonitor } from './portfolioM4Service.ts';
import { InvestmentStore } from './storage.ts';
import { recordStatement } from './portfolioReconciliation.ts';

test('older pending buys still reserve all costs and exposure after 200 newer closed orders', async t => {
  const store = new InvestmentStore(':memory:');
  t.after(() => store.close());
  const portfolioId = 'order-test', symbol = '000001.SZ', day = '2026-12-14';
  const now = day + 'T14:25:00+08:00';
  t.mock.timers.enable({apis: ['Date'], now: Date.parse(now)});
  store.createPortfolio(portfolioId, 'Test', 'SHADOW_SIM');
  store.saveSnapshotTick({symbol, name: '测试', source: 'UNIT_TEST_FEED', origin: 'REAL_PUBLIC_PROBE',
    lastPrice: 10, prevClose: 10, openPrice: 10, highPrice: 10, lowPrice: 10, volumeLots: 1000,
    turnoverCny: 1000000, changePct: 0, eventTime: now, receivedTime: now, latencyMs: 0});
  store.appendLedgerEntry({portfolioId, entryType: 'DEPOSIT', symbol: null, tradeDate: day, quantity: 0,
    priceCny: 0, feeCny: 0, taxCny: 0, cashDeltaCny: 8000, note: 'test'});
  const buy = {portfolioId, symbol, side: 'BUY' as const, limitPriceCny: 10, quantity: 100};
  const first = (await submitShadowOrder(store, {...buy, clientOrderId: 'first'})).order;
  assert.equal(first.status, 'SUBMITTED');
  for (let i = 0; i < 205; i++) {
    store.saveShadowOrder({...first, status: 'CANCELED', orderId: 'closed-' + i,
      clientOrderId: 'canceled-' + i, createdAt: day + 'T06:25:01Z'});
  }
  assert.equal(store.listShadowOrders(portfolioId, 200).some(o => o.orderId === first.orderId), false);
  assert.deepEqual(store.listOpenShadowOrders(portfolioId).map(o => o.orderId), [first.orderId]);
  const second = (await submitShadowOrder(store, {...buy, clientOrderId: 'second'})).order;
  assert.equal(second.status, 'RISK_REJECTED');
  assert.match(second.rejectReason!, /单票集中度/);
  await updatePortfolioPolicyAndMonitor(store, portfolioId, {maxSinglePositionWeightPct: 100, minCashBufferPct: 0});
  const full = (await submitShadowOrder(store, {...buy, quantity: 700, clientOrderId: 'full'})).order;
  assert.match(full.rejectReason!, /超过可用资金/);
  assert.deepEqual(toggleGlobalKillSwitch(store, {active: true, reason: 'test', cancelOpenOrders: true}).canceledOrderIds,
    [first.orderId]);
  toggleGlobalKillSwitch(store, {active: false, reason: 'test'});
  recordStatement(store, portfolioId, {day, cashCny: 8100, positions: []});
  const mismatch = (await submitShadowOrder(store, {...buy, clientOrderId: 'mismatch'})).order;
  assert.match(mismatch.rejectReason!, /外部对账存在差异/);
  recordStatement(store, portfolioId, {day, cashCny: 8000, positions: []});
  assert.equal((await submitShadowOrder(store, {...buy, clientOrderId: 'match'})).order.status, 'SUBMITTED');
});

test('M5 Chaos Drill Suite passes all 7 fault-injection checks without polluting caller store', async () => {
  const hostStore = new InvestmentStore(':memory:');
  try {
    const report = await runShadowExecutionChaosSuite(hostStore);
    assert.equal(report.totalCount, 7);
    assert.equal(report.passedCount, 7);
    assert.equal(report.allPassed, true);
    for (const c of report.cases) {
      assert.equal(c.passed, true, `${c.caseId} failed: ${c.observedDetail}`);
    }

    // Host store should have the drill report saved, but zero shadow orders leaked from chaos run
    assert.equal(hostStore.listChaosDrillRuns(10).length, 1);
    assert.equal(hostStore.listShadowOrders().length, 0);
  } finally {
    hostStore.close();
  }
});

test('M5 dispatches RISK_APPROVED M4 TradePlan idempotently and enforces open-order cash reservation', async () => {
  const store = new InvestmentStore(':memory:');
  try {
    const simId = 'p-shadow-research';
    store.createPortfolio(simId, 'Unit Test SIM', 'SHADOW_SIM');
    const nowIso = new Date().toISOString();
    store.saveSnapshotTick({
      symbol: '000001.SZ',
      name: '平安银行',
      lastPrice: 12.0,
      prevClose: 11.9,
      openPrice: 11.95,
      highPrice: 12.1,
      lowPrice: 11.85,
      volumeLots: 500000,
      turnoverCny: 600000000,
      changePct: 0.84,
      eventTime: nowIso,
      receivedTime: nowIso,
      latencyMs: 25,
      source: 'UNIT_TEST_FEED',
      origin: 'REAL_PUBLIC_PROBE',
    });

    store.appendLedgerEntry({
      portfolioId: simId,
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2025-01-02',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 50000,
      note: '测试资金',
    });

    await updatePortfolioPolicyAndMonitor(store, simId, {
      maxSinglePositionWeightPct: 60,
      minCashBufferPct: 10,
      driftThresholdPct: 3,
      targetWeights: [{ symbol: '000001.SZ', targetWeightPct: 40, rationale: '测试目标' }],
    });

    const planRes = await generateAndSaveTradePlan(store, simId, { syncQuotes: false });
    assert.equal(planRes.plan.riskStatus, 'RISK_APPROVED');
    assert.ok(planRes.plan.legs.length >= 1);

    const d1 = await dispatchTradePlanToShadowOrders(store, simId, planRes.plan.planId);
    assert.ok(d1.dispatchedCount >= 1);
    assert.equal(d1.deduplicatedCount, 0);

    // Repeating dispatch of the same TradePlan must deduplicate cleanly
    const d2 = await dispatchTradePlanToShadowOrders(store, simId, planRes.plan.planId);
    assert.equal(d2.dispatchedCount, 0);
    assert.equal(d2.deduplicatedCount, d1.dispatchedCount);

    // Verify open BUY order reserves cash and blocks oversized duplicate BUY on different clientOrderId
    const openBuy = await submitShadowOrder(store, {
      portfolioId: simId,
      clientOrderId: 'reserve-cash-test-2',
      symbol: '000001.SZ',
      side: 'BUY',
      limitPriceCny: 12.0,
      quantity: 3000, // 36,000 CNY, while ~20,000 already reserved -> exceeds 50,000 cash
    });
    assert.equal(openBuy.order.status, 'RISK_REJECTED');
    assert.ok(openBuy.order.rejectReason?.includes('超过可用资金'));

    // Execute Kill Switch and verify clean recovery + ledger consistency
    const ksOn = toggleGlobalKillSwitch(store, {
      active: true,
      reason: '单元测试急停',
      cancelOpenOrders: true,
    });
    assert.ok(ksOn.canceledOrderIds.length >= 1);
    toggleGlobalKillSwitch(store, { active: false, reason: '恢复正常' });

    const finalState = getShadowExecutionState(store, simId);
    assert.equal(finalState.killSwitch.active, false);
    assert.ok(finalState.orders.length >= 2);
  } finally {
    store.close();
  }
});

test('M5 partial fill and reconcile attribution accurately track weighted slippage bps', async () => {
  const store = new InvestmentStore(':memory:');
  try {
    const simId = 'p-shadow-research';
    store.createPortfolio(simId, 'Unit Test SIM', 'SHADOW_SIM');
    const nowIso = new Date().toISOString();
    store.saveSnapshotTick({
      symbol: '600519.SH',
      name: '贵州茅台',
      lastPrice: 1500.0,
      prevClose: 1495.0,
      openPrice: 1498.0,
      highPrice: 1510.0,
      lowPrice: 1490.0,
      volumeLots: 15000,
      turnoverCny: 2250000000,
      changePct: 0.33,
      eventTime: nowIso,
      receivedTime: nowIso,
      latencyMs: 20,
      source: 'UNIT_TEST_FEED',
      origin: 'REAL_PUBLIC_PROBE',
    });

    store.appendLedgerEntry({
      portfolioId: simId,
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2025-01-02',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 1500000,
      note: '测试入金',
    });

    const sub = await submitShadowOrder(store, {
      portfolioId: simId,
      clientOrderId: 'partial-slip-001',
      symbol: '600519.SH',
      side: 'BUY',
      limitPriceCny: 1500.0,
      quantity: 200,
    });
    assert.equal(sub.order.status, 'SUBMITTED');

    const p1 = simulateShadowOrderAction(store, {
      portfolioId: simId,
      orderId: sub.order.orderId,
      action: 'PARTIAL_FILL',
      fillRatio: 0.5,
      slippageBps: 10,
    });
    assert.equal(p1.order.status, 'PARTIAL_FILLED');
    assert.equal(p1.order.filledShares, 100);
    assert.equal(p1.order.avgFillPriceCny, 1501.5);
    assert.equal(p1.order.slippageBps, 10);

    const p2 = simulateShadowOrderAction(store, {
      portfolioId: simId,
      orderId: sub.order.orderId,
      action: 'FILL_ALL',
      slippageBps: 20,
    });
    assert.equal(p2.order.status, 'FILLED');
    assert.equal(p2.order.filledShares, 200);
    assert.equal(p2.order.avgFillPriceCny, 1502.25);
    assert.equal(p2.order.slippageBps, 15);
    assert.equal(p2.order.ledgerEntryIds.length, 2);
    assert.equal(p2.state.attribution.weightedAvgSlippageBps, 15);
  } finally {
    store.close();
  }
});
