import crypto from 'node:crypto';
import {
  evaluatePreTradeRisk,
  parseAShareSymbol,
  roundCnyCents,
} from '../core/ashareRules.ts';
import { getAShareSessionState } from '../core/calendar.ts';
import { usableMark } from '../core/quoteTime.ts';
import { computePortfolioState, estimateAShareFees } from '../core/ledger.ts';
import { estimateOrderCosts } from '../core/tradeCosts.ts';
import { compareStatement } from './portfolioReconciliation.ts';
import {
  canTransitionShadowOrder,
  computeSimulatedFillPrice,
  computeSlippageAttribution,
  computeWeightedAvgFillPrice,
  getWindowsQmtReadinessChecklist,
  summarizeExecutionAttribution,
} from '../core/shadowExecution.ts';
import { syncSnapshotWithFailover } from './marketService.ts';
import { InvestmentStore } from './storage.ts';
import type {
  ChaosDrillCaseResult,
  ChaosDrillRunReport,
  ComputedPortfolioState,
  ExecutionAttributionSummary,
  KillSwitchState,
  OrderSide,
  PortfolioRecord,
  ShadowOrderRecord,
  TradePlanRecord,
  WindowsQmtChecklistItem,
} from '../domain/types.ts';

export interface ShadowExecutionStatePayload {
  portfolio: PortfolioRecord;
  portfolios: PortfolioRecord[];
  killSwitch: KillSwitchState;
  orders: ShadowOrderRecord[];
  attribution: ExecutionAttributionSummary;
  approvedTradePlans: TradePlanRecord[];
  chaosDrills: ChaosDrillRunReport[];
  windowsQmtChecklist: WindowsQmtChecklistItem[];
  computed: ComputedPortfolioState;
}

export type ShadowOrderSimAction =
  | 'FILL_ALL'
  | 'PARTIAL_FILL'
  | 'TIMEOUT_UNKNOWN'
  | 'RECONCILE_FILL'
  | 'CANCEL';

function getPortfolioOrThrow(store: InvestmentStore, portfolioId: string): PortfolioRecord {
  const portfolio = store.listPortfolios().find((p) => p.id === portfolioId);
  if (!portfolio) {
    throw new Error(`未找到组合账簿: ${portfolioId}`);
  }
  return portfolio;
}

export function getShadowExecutionState(
  store: InvestmentStore,
  portfolioId: string,
): ShadowExecutionStatePayload {
  const portfolios = store.listPortfolios();
  const portfolio = portfolios.find((p) => p.id === portfolioId);
  if (!portfolio) {
    throw new Error(`未找到组合账簿: ${portfolioId}`);
  }

  const asOfDate = getAShareSessionState().shanghaiDate;
  const entries = store.getLedgerEntries(portfolioId);
  const latestPrices = store.getLatestPricesMap();
  const computed = computePortfolioState(entries, latestPrices, asOfDate);
  const orders = store.listShadowOrders(portfolioId, 80);
  const approvedTradePlans = store
    .listTradePlans(portfolioId, 20)
    .filter((p) => p.riskStatus === 'RISK_APPROVED');

  return {
    portfolio,
    portfolios,
    killSwitch: store.getKillSwitchState(),
    orders,
    attribution: summarizeExecutionAttribution(orders),
    approvedTradePlans,
    chaosDrills: store.listChaosDrillRuns(10),
    windowsQmtChecklist: getWindowsQmtReadinessChecklist(),
    computed,
  };
}

// During trading the active batch is authoritative, including when it is empty.
// A live quote has no replay id and is never written into the closing-tick table.
export function getRiskQuote(store: InvestmentStore, symbol: string) {
  const market = store.getCurrentMarket();
  if (market === undefined) return store.getReplayTicks(symbol, 1).at(-1) ?? null;
  const quote = market.get(symbol);
  if (!quote || quote.symbol !== symbol) return null;
  const {receivedTime, ...tick} = quote;
  return {...tick, id: null, receivedAt: receivedTime};
}

function freshRiskQuote(quote: ReturnType<typeof getRiskQuote>, day: string, maxAge: number) {
  return quote && quote.lastPrice !== null && quote.prevClose !== null &&
    Number.isFinite(quote.prevClose) && quote.prevClose > 0 &&
    usableMark({ ...quote, price: quote.lastPrice }, day, Date.now(), maxAge);
}

export function orderCapacity(
  store: InvestmentStore, portfolioId: string, symbol: string, computed: ComputedPortfolioState, slippageBps: number,
) {
  const position = computed.positions.find(p => p.symbol === symbol);
  let availableCashCny = computed.cashCny;
  let sellableShares = position?.sellableShares ?? 0;
  let existingPositionValueCny = position?.marketValueCny ?? 0;
  let totalPortfolioEquityCny = computed.totalEquityCny ?? 0;
  for (const order of store.listOpenShadowOrders(portfolioId)) {
    const remaining = order.orderedShares - order.filledShares;
    if (remaining <= 0) continue;
    if (order.side === 'SELL') {
      if (order.symbol === symbol) sellableShares -= remaining;
      continue;
    }
    const gross = roundCnyCents(remaining * order.limitPriceCny);
    const {totalFriction} = estimateOrderCosts('BUY', gross, slippageBps);
    availableCashCny = roundCnyCents(availableCashCny - gross - totalFriction);
    totalPortfolioEquityCny = roundCnyCents(totalPortfolioEquityCny - totalFriction);
    if (order.symbol === symbol) existingPositionValueCny = roundCnyCents(existingPositionValueCny + gross);
  }
  return { availableCashCny: Math.max(0, availableCashCny), sellableShares: Math.max(0, sellableShares),
    existingPositionValueCny, totalPortfolioEquityCny };
}

export async function submitShadowOrder(
  store: InvestmentStore,
  params: {
    portfolioId: string;
    planId?: string | null;
    clientOrderId: string;
    symbol: string;
    side: OrderSide;
    limitPriceCny: number;
    quantity: number;
    quoteMaxAgeSec?: number;
    syncQuoteIfMissing?: boolean;
  },
): Promise<{
  order: ShadowOrderRecord;
  deduplicated: boolean;
  state: ShadowExecutionStatePayload;
}> {
  const clientOrderId = params.clientOrderId.trim();
  if (!clientOrderId) {
    throw new Error('请提供非空的幂等单号 clientOrderId');
  }

  const existing = store.getShadowOrderByClientOrderId(clientOrderId);
  if (existing) {
    return {
      order: existing,
      deduplicated: true,
      state: getShadowExecutionState(store, existing.portfolioId),
    };
  }

  const portfolio = getPortfolioOrThrow(store, params.portfolioId);
  const parsed = parseAShareSymbol(params.symbol);
  if (params.side !== 'BUY' && params.side !== 'SELL') {
    throw new Error('委托方向仅支持 BUY / SELL');
  }

  const limitPriceCny = Number(params.limitPriceCny);
  const quantity = Number(params.quantity);
  const inst = store.getInstrument(parsed.symbol);
  const secName = inst?.name || parsed.symbol;
  const stStatus = inst?.stStatus ?? 'NORMAL';
  const listingStatus = inst?.listingStatus ?? 'LISTED';

  const maxAge = params.quoteMaxAgeSec ?? 1800;
  if (params.syncQuoteIfMissing && store.getCurrentMarket() === undefined &&
      !freshRiskQuote(getRiskQuote(store, parsed.symbol), getAShareSessionState().shanghaiDate, maxAge)) {
    await syncSnapshotWithFailover(store, parsed.symbol);
  }

  const asOfDate = getAShareSessionState().shanghaiDate;
  const entries = store.getLedgerEntries(portfolio.id);
  const latestPrices = store.getPriceMarksAt(asOfDate, Date.now(), maxAge);
  const computed = computePortfolioState(entries, latestPrices, asOfDate);
  const policy = store.getPortfolioPolicy(portfolio.id);
  const killSwitch = store.getKillSwitchState();

  const capacity = orderCapacity(store, portfolio.id, parsed.symbol, computed, policy.slippageBps);

  const latestTick = getRiskQuote(store, parsed.symbol);
  const reasons: string[] = [];
  if (compareStatement(store, portfolio.id, computed).status === 'MISMATCH') reasons.push('外部对账存在差异');
  if (!inst) reasons.push('证券状态未核实，禁止报单');
  if (computed.totalEquityCny === null) reasons.push('持仓报价缺失或过期，无法核实组合权益');

  if (portfolio.accountType !== 'SHADOW_SIM') {
    reasons.push(
      `账户 ${portfolio.name} 类型为 ${portfolio.accountType}，实盘通道物理锁定 DISABLED_PLAN_ONLY，仅 SHADOW_SIM 账簿可执行影子报单`,
    );
  }

  if (killSwitch.active) {
    reasons.push(`全局急停开关 (Kill Switch) 已激活：${killSwitch.reason}`);
  }

  if (
    !latestTick ||
    latestTick.lastPrice === null ||
    latestTick.prevClose === null ||
    latestTick.prevClose <= 0 || !Number.isFinite(latestTick.prevClose)
  ) {
    reasons.push(`${parsed.symbol} 缺失真实最新行情快照或昨收价，系统禁止估算补全并硬性拒绝报单`);
  } else if (!freshRiskQuote(latestTick, asOfDate, maxAge)) {
    reasons.push('行情过期、来源无效或时点异常，拒绝影子报单');
  } else {
    const decision = evaluatePreTradeRisk({
      clientOrderId,
      symbol: parsed.symbol,
      board: parsed.board,
      stStatus,
      listingStatus,
      side: params.side,
      limitPrice: limitPriceCny,
      quantity,
      prevClose: latestTick.prevClose,
      ...capacity,
      minCashBufferPct: policy.minCashBufferPct,
      slippageBps: policy.slippageBps,
      maxSinglePositionWeight: policy.maxSinglePositionWeightPct / 100,
      quoteReceivedAtIso: latestTick.receivedAt,
      nowIso: new Date().toISOString(),
      maxQuoteAgeSeconds: params.quoteMaxAgeSec ?? 1800,
      operationMode: 'SHADOW_SIM',
      allowSimulatedExecution: true,
    });
    reasons.push(...decision.reasons);
  }

  const now = new Date().toISOString();
  const approved = reasons.length === 0;
  const order: ShadowOrderRecord = {
    orderId: `ord_${crypto.randomUUID().slice(0, 12)}`,
    clientOrderId,
    portfolioId: portfolio.id,
    planId: params.planId ?? null,
    symbol: parsed.symbol,
    secName,
    side: params.side,
    status: approved ? 'SUBMITTED' : 'RISK_REJECTED',
    executionChannel: 'SHADOW_SIM_ONLY',
    limitPriceCny: Number.isFinite(limitPriceCny) ? limitPriceCny : 0,
    orderedShares: Number.isFinite(quantity) ? quantity : 0,
    filledShares: 0,
    avgFillPriceCny: null,
    feeCny: 0,
    taxCny: 0,
    slippageBps: null,
    slippageCostCny: 0,
    rejectReason: approved ? null : reasons.join('；'),
    ledgerEntryIds: [],
    stateHistory: [
      {
        timestamp: now,
        fromStatus: null,
        toStatus: 'PENDING_RISK',
        filledDeltaShares: 0,
        fillPriceCny: null,
        note: `收到影子委托请求 (${parsed.symbol} ${params.side} ${quantity} 股 @ ¥${limitPriceCny.toFixed(2)})`,
      },
      {
        timestamp: now,
        fromStatus: 'PENDING_RISK',
        toStatus: approved ? 'SUBMITTED' : 'RISK_REJECTED',
        filledDeltaShares: 0,
        fillPriceCny: null,
        note: approved
          ? '独立事前风控门放行，进入影子 OMS 挂单队列'
          : `事前风控拦截：${reasons.join('；')}`,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  const saved = store.saveShadowOrder(order);
  return {
    order: saved,
    deduplicated: false,
    state: getShadowExecutionState(store, portfolio.id),
  };
}

export async function dispatchTradePlanToShadowOrders(
  store: InvestmentStore,
  portfolioId: string,
  planId: string,
): Promise<{
  planId: string;
  dispatchedCount: number;
  deduplicatedCount: number;
  orders: ShadowOrderRecord[];
  state: ShadowExecutionStatePayload;
}> {
  const portfolio = getPortfolioOrThrow(store, portfolioId);
  if (portfolio.accountType !== 'SHADOW_SIM') {
    throw new Error('仅 SHADOW_SIM 影子验证组合允许将再平衡方案下发至影子 OMS');
  }

  const plan = store.listTradePlans(portfolioId, 50).find((p) => p.planId === planId);
  if (!plan) {
    throw new Error(`未找到再平衡方案: ${planId}`);
  }
  if (plan.riskStatus !== 'RISK_APPROVED') {
    throw new Error(`方案 ${planId} 未通过事前风控放行 (${plan.riskStatus})，严禁下发委托`);
  }

  const executableLegs = plan.legs.filter((l) => l.executableShares > 0);
  if (executableLegs.length === 0) {
    throw new Error(`方案 ${planId} 无可执行分腿（可能受 T+1 冻结或零手过滤）`);
  }

  const orders: ShadowOrderRecord[] = [];
  let dispatchedCount = 0;
  let deduplicatedCount = 0;

  for (const leg of executableLegs) {
    const clientOrderId = `${plan.planId}:${leg.symbol}:${leg.side}`;
    const res = await submitShadowOrder(store, {
      portfolioId,
      planId: plan.planId,
      clientOrderId,
      symbol: leg.symbol,
      side: leg.side,
      limitPriceCny: leg.limitPriceCny,
      quantity: leg.executableShares,
    });
    orders.push(res.order);
    if (res.deduplicated) deduplicatedCount += 1;
    else dispatchedCount += 1;
  }

  return {
    planId: plan.planId,
    dispatchedCount,
    deduplicatedCount,
    orders,
    state: getShadowExecutionState(store, portfolioId),
  };
}

export function simulateShadowOrderAction(
  store: InvestmentStore,
  params: {
    portfolioId: string;
    orderId: string;
    action: ShadowOrderSimAction;
    fillRatio?: number;
    slippageBps?: number;
  },
): {
  order: ShadowOrderRecord;
  state: ShadowExecutionStatePayload;
} {
  const portfolio = getPortfolioOrThrow(store, params.portfolioId);
  const existing = store.getShadowOrderById(params.orderId);
  if (!existing || existing.portfolioId !== portfolio.id) {
    throw new Error(`未在组合 ${portfolio.id} 中找到影子委托: ${params.orderId}`);
  }

  const killSwitch = store.getKillSwitchState();
  const now = new Date().toISOString();

  if (params.action === 'TIMEOUT_UNKNOWN') {
    if (!canTransitionShadowOrder(existing.status, 'UNKNOWN_PENDING')) {
      throw new Error(`委托当前状态 (${existing.status}) 不允许转为 UNKNOWN_PENDING`);
    }
    const updated: ShadowOrderRecord = {
      ...existing,
      status: 'UNKNOWN_PENDING',
      stateHistory: [
        ...existing.stateHistory,
        {
          timestamp: now,
          fromStatus: existing.status,
          toStatus: 'UNKNOWN_PENDING',
          filledDeltaShares: 0,
          fillPriceCny: null,
          note: '通道回报超时，挂起进入待对账未知状态（防止重复下单）',
        },
      ],
      updatedAt: now,
    };
    const saved = store.saveShadowOrder(updated);
    return { order: saved, state: getShadowExecutionState(store, portfolio.id) };
  }

  if (params.action === 'CANCEL') {
    if (!canTransitionShadowOrder(existing.status, 'CANCELED')) {
      throw new Error(`委托当前状态 (${existing.status}) 不允许撤单`);
    }
    const updated: ShadowOrderRecord = {
      ...existing,
      status: 'CANCELED',
      stateHistory: [
        ...existing.stateHistory,
        {
          timestamp: now,
          fromStatus: existing.status,
          toStatus: 'CANCELED',
          filledDeltaShares: 0,
          fillPriceCny: null,
          note:
            existing.filledShares > 0
              ? `撤销剩余未成交 ${existing.orderedShares - existing.filledShares} 股（已成 ${existing.filledShares} 股账簿不变）`
              : '全单撤单完成',
        },
      ],
      updatedAt: now,
    };
    const saved = store.saveShadowOrder(updated);
    return { order: saved, state: getShadowExecutionState(store, portfolio.id) };
  }

  // Fill actions: FILL_ALL, PARTIAL_FILL, RECONCILE_FILL
  if (
    killSwitch.active &&
    (params.action === 'FILL_ALL' || params.action === 'PARTIAL_FILL')
  ) {
    throw new Error(`全局急停开关已激活（${killSwitch.reason}），严禁继续模拟撮合挂单，请先撤单或解除急停`);
  }

  if (params.action === 'RECONCILE_FILL' && existing.status !== 'UNKNOWN_PENDING') {
    throw new Error('仅 UNKNOWN_PENDING 挂起状态的委托可执行对账恢复成交');
  }

  const remainingShares = existing.orderedShares - existing.filledShares;
  if (remainingShares <= 0) {
    throw new Error('该委托已全部成交，无剩余股数可撮合');
  }

  let deltaShares = remainingShares;
  if (params.action === 'PARTIAL_FILL' && remainingShares > 100) {
    const ratio = Math.min(0.9, Math.max(0.1, params.fillRatio ?? 0.5));
    const roundedLots = Math.floor((remainingShares * ratio) / 100) * 100;
    deltaShares = Math.max(100, Math.min(remainingShares - 100, roundedLots));
  }

  const nextStatus =
    existing.filledShares + deltaShares >= existing.orderedShares ? 'FILLED' : 'PARTIAL_FILLED';

  if (!canTransitionShadowOrder(existing.status, nextStatus)) {
    throw new Error(`状态迁移非法：${existing.status} -> ${nextStatus}`);
  }

  const slippageBpsInput = params.slippageBps ?? 8;
  const fillPrice = computeSimulatedFillPrice(existing.side, existing.limitPriceCny, slippageBpsInput);
  const grossDelta = roundCnyCents(deltaShares * fillPrice);
  const fees = estimateAShareFees(existing.side, grossDelta);
  const deltaFee = fees.commissionCny;
  const deltaTax = roundCnyCents(fees.stampDutyCny + fees.transferFeeCny);
  const tradeDate = getAShareSessionState().shanghaiDate;

  // Validate cash/sellable ledger constraints before writing fill to ledger
  const ledgerEntries = store.getLedgerEntries(portfolio.id);
  const latestPrices = store.getLatestPricesMap();
  const currentState = computePortfolioState(ledgerEntries, latestPrices, tradeDate);
  if (existing.side === 'BUY') {
    const totalOutflow = roundCnyCents(grossDelta + deltaFee + deltaTax);
    if (totalOutflow > currentState.cashCny + 1e-6) {
      throw new Error(
        `成交扣款校验失败：需要 ¥${totalOutflow.toFixed(2)}，当前账簿现金仅 ¥${currentState.cashCny.toFixed(2)}`,
      );
    }
  } else {
    const pos = currentState.positions.find((p) => p.symbol === existing.symbol);
    if (!pos || deltaShares > pos.sellableShares) {
      throw new Error(
        `成交卖出校验失败：${existing.symbol} 可卖数量仅 ${pos?.sellableShares ?? 0} 股，小于成交 ${deltaShares} 股`,
      );
    }
  }

  const ledgerEntry = store.appendLedgerEntry({
    portfolioId: portfolio.id,
    entryType: existing.side,
    symbol: existing.symbol,
    tradeDate,
    quantity: deltaShares,
    priceCny: fillPrice,
    feeCny: deltaFee,
    taxCny: deltaTax,
    cashDeltaCny:
      existing.side === 'BUY'
        ? -roundCnyCents(grossDelta + deltaFee + deltaTax)
        : roundCnyCents(grossDelta - deltaFee - deltaTax),
    note: `M5影子成交 [${existing.clientOrderId}]${params.action === 'RECONCILE_FILL' ? ' (UNKNOWN_PENDING对账恢复)' : ''}`,
  });

  const newFilledShares = existing.filledShares + deltaShares;
  const newAvgFillPrice = computeWeightedAvgFillPrice(
    existing.filledShares,
    existing.avgFillPriceCny,
    deltaShares,
    fillPrice,
  );
  const totalFee = roundCnyCents(existing.feeCny + deltaFee);
  const totalTax = roundCnyCents(existing.taxCny + deltaTax);
  const slippage = computeSlippageAttribution({
    side: existing.side,
    limitPriceCny: existing.limitPriceCny,
    avgFillPriceCny: newAvgFillPrice,
    filledShares: newFilledShares,
  });

  const updated: ShadowOrderRecord = {
    ...existing,
    status: nextStatus,
    filledShares: newFilledShares,
    avgFillPriceCny: newAvgFillPrice,
    feeCny: totalFee,
    taxCny: totalTax,
    slippageBps: slippage.slippageBps,
    slippageCostCny: slippage.slippageCostCny,
    ledgerEntryIds: [...existing.ledgerEntryIds, ledgerEntry.id],
    stateHistory: [
      ...existing.stateHistory,
      {
        timestamp: now,
        fromStatus: existing.status,
        toStatus: nextStatus,
        filledDeltaShares: deltaShares,
        fillPriceCny: fillPrice,
        note: `${params.action === 'RECONCILE_FILL' ? '对账恢复成交' : '模拟撮合成交'} ${deltaShares} 股 @ ¥${fillPrice.toFixed(2)}，已回写账簿流水 #${ledgerEntry.id}`,
      },
    ],
    updatedAt: now,
  };

  const saved = store.saveShadowOrder(updated);
  return { order: saved, state: getShadowExecutionState(store, portfolio.id) };
}

export function toggleGlobalKillSwitch(
  store: InvestmentStore,
  params: {
    active: boolean;
    reason: string;
    updatedBy?: string;
    cancelOpenOrders?: boolean;
  },
): {
  killSwitch: KillSwitchState;
  canceledOrderIds: string[];
} {
  const killSwitch = store.setKillSwitchState({
    active: params.active,
    reason: params.reason,
    updatedBy: params.updatedBy ?? 'OPERATOR_UI',
  });

  const canceledOrderIds: string[] = [];
  if (params.active && params.cancelOpenOrders) {
    const now = new Date().toISOString();
    const allOrders = store.listOpenShadowOrders();
    for (const order of allOrders) {
      if (
        order.status === 'SUBMITTED' ||
        order.status === 'PARTIAL_FILLED' ||
        order.status === 'UNKNOWN_PENDING'
      ) {
        store.saveShadowOrder({
          ...order,
          status: 'CANCELED',
          stateHistory: [
            ...order.stateHistory,
            {
              timestamp: now,
              fromStatus: order.status,
              toStatus: 'CANCELED',
              filledDeltaShares: 0,
              fillPriceCny: null,
              note: `全局急停开关批撤：${killSwitch.reason}`,
            },
          ],
          updatedAt: now,
        });
        canceledOrderIds.push(order.orderId);
      }
    }
  }

  return { killSwitch, canceledOrderIds };
}

export async function runShadowExecutionChaosSuite(
  persistToStore?: InvestmentStore,
): Promise<ChaosDrillRunReport> {
  const simStore = new InvestmentStore(':memory:');
  const cases: ChaosDrillCaseResult[] = [];
  const executedAt = new Date().toISOString();
  const simPortfolioId = 'p-shadow-research';
  const readonlyPortfolioId = 'p-readonly-main';

  try {
    simStore.createPortfolio(simPortfolioId, 'Isolated Chaos SIM', 'SHADOW_SIM');
    // Seed real-shaped fresh snapshots in isolated memory DB (no fake fallback in production store)
    const nowIso = new Date().toISOString();
    simStore.saveSnapshotTick({
      symbol: '600519.SH',
      name: '贵州茅台',
      lastPrice: 1520.0,
      prevClose: 1510.0,
      openPrice: 1512.0,
      highPrice: 1530.0,
      lowPrice: 1508.0,
      volumeLots: 18500,
      turnoverCny: 2812000000,
      changePct: 0.66,
      eventTime: nowIso,
      receivedTime: nowIso,
      latencyMs: 32,
      source: 'CHAOS_ISOLATED_SNAPSHOT',
      origin: 'REAL_PUBLIC_PROBE',
    });
    simStore.saveSnapshotTick({
      symbol: '000001.SZ',
      name: '平安银行',
      lastPrice: 11.5,
      prevClose: 11.4,
      openPrice: 11.42,
      highPrice: 11.6,
      lowPrice: 11.35,
      volumeLots: 620000,
      turnoverCny: 713000000,
      changePct: 0.88,
      eventTime: nowIso,
      receivedTime: nowIso,
      latencyMs: 28,
      source: 'CHAOS_ISOLATED_SNAPSHOT',
      origin: 'REAL_PUBLIC_PROBE',
    });

    // Seed ¥1,000,000 initial cash in isolated SIM ledger
    simStore.appendLedgerEntry({
      portfolioId: simPortfolioId,
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2025-01-02',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 1000000,
      note: '混沌演练初始注资',
    });

    // CHAOS-01: Duplicate clientOrderId idempotency
    const r1a = await submitShadowOrder(simStore, {
      portfolioId: simPortfolioId,
      clientOrderId: 'chaos-cid-dup-01',
      symbol: '600519.SH',
      side: 'BUY',
      limitPriceCny: 1525.0,
      quantity: 100,
    });
    const r1b = await submitShadowOrder(simStore, {
      portfolioId: simPortfolioId,
      clientOrderId: 'chaos-cid-dup-01',
      symbol: '600519.SH',
      side: 'BUY',
      limitPriceCny: 1525.0,
      quantity: 100,
    });
    const fill1 = simulateShadowOrderAction(simStore, {
      portfolioId: simPortfolioId,
      orderId: r1a.order.orderId,
      action: 'FILL_ALL',
      slippageBps: 5,
    });
    const c1Ok =
      !r1a.deduplicated &&
      r1b.deduplicated &&
      r1b.order.orderId === r1a.order.orderId &&
      fill1.order.status === 'FILLED' &&
      fill1.order.ledgerEntryIds.length === 1;
    cases.push({
      caseId: 'CHAOS-01',
      title: 'clientOrderId 重复请求幂等防重与单次记账',
      passed: c1Ok,
      expectedBehavior: '相同 clientOrderId 二次提交须返回原委托且 deduplicated=true，仅写入 1 条账簿流水',
      observedDetail: `首次=${r1a.order.orderId}, 二次deduplicated=${String(r1b.deduplicated)}, 流水数=${fill1.order.ledgerEntryIds.length}`,
    });

    // CHAOS-02: Network timeout UNKNOWN_PENDING + reconcile recovery
    const r2 = await submitShadowOrder(simStore, {
      portfolioId: simPortfolioId,
      clientOrderId: 'chaos-cid-unknown-02',
      symbol: '000001.SZ',
      side: 'BUY',
      limitPriceCny: 11.5,
      quantity: 100,
    });
    const timeout2 = simulateShadowOrderAction(simStore, {
      portfolioId: simPortfolioId,
      orderId: r2.order.orderId,
      action: 'TIMEOUT_UNKNOWN',
    });
    const rec2 = simulateShadowOrderAction(simStore, {
      portfolioId: simPortfolioId,
      orderId: r2.order.orderId,
      action: 'RECONCILE_FILL',
      slippageBps: 8,
    });
    const c2Ok =
      timeout2.order.status === 'UNKNOWN_PENDING' &&
      timeout2.order.ledgerEntryIds.length === 0 &&
      rec2.order.status === 'FILLED' &&
      rec2.order.ledgerEntryIds.length === 1;
    cases.push({
      caseId: 'CHAOS-02',
      title: '网络超时 UNKNOWN_PENDING 挂起与对账恢复成交',
      passed: c2Ok,
      expectedBehavior: '超时后进入 UNKNOWN_PENDING（0 账簿回写），对账确认后恢复为 FILLED 并补录唯一流水',
      observedDetail: `超时态=${timeout2.order.status}, 恢复态=${rec2.order.status}, 成交价=¥${rec2.order.avgFillPriceCny ?? 'N/A'}`,
    });

    // CHAOS-03: Partial fill (100/200) + cancel remaining + zero ledger diff
    const r3 = await submitShadowOrder(simStore, {
      portfolioId: simPortfolioId,
      clientOrderId: 'chaos-cid-partial-03',
      symbol: '000001.SZ',
      side: 'BUY',
      limitPriceCny: 11.5,
      quantity: 200,
    });
    const part3 = simulateShadowOrderAction(simStore, {
      portfolioId: simPortfolioId,
      orderId: r3.order.orderId,
      action: 'PARTIAL_FILL',
      fillRatio: 0.5,
      slippageBps: 10,
    });
    const canc3 = simulateShadowOrderAction(simStore, {
      portfolioId: simPortfolioId,
      orderId: r3.order.orderId,
      action: 'CANCEL',
    });
    const pos000001 = canc3.state.computed.positions.find((p) => p.symbol === '000001.SZ');
    const c3Ok =
      part3.order.status === 'PARTIAL_FILLED' &&
      part3.order.filledShares === 100 &&
      canc3.order.status === 'CANCELED' &&
      canc3.order.filledShares === 100 &&
      pos000001?.totalShares === 200; // 100 from CHAOS-02 + 100 from CHAOS-03
    cases.push({
      caseId: 'CHAOS-03',
      title: '部分成交 100/200 股后撤余单，账簿持仓零偏差',
      passed: c3Ok,
      expectedBehavior: '先成 100 股入账，余单撤单不回滚已成持仓（累计 000001.SZ 精确 200 股）',
      observedDetail: `部分成=${part3.order.filledShares}, 撤后状态=${canc3.order.status}, 账簿000001.SZ总股数=${pos000001?.totalShares ?? 0}`,
    });

    // CHAOS-04: T+1 same-day sell block + upper price limit block
    const r4T1 = await submitShadowOrder(simStore, {
      portfolioId: simPortfolioId,
      clientOrderId: 'chaos-cid-t1-04',
      symbol: '600519.SH',
      side: 'SELL',
      limitPriceCny: 1520.0,
      quantity: 100,
    });
    const r4Lim = await submitShadowOrder(simStore, {
      portfolioId: simPortfolioId,
      clientOrderId: 'chaos-cid-limit-04',
      symbol: '000001.SZ',
      side: 'BUY',
      limitPriceCny: 13.0, // > +10% limit over 11.40 prevClose (12.54)
      quantity: 100,
    });
    const c4Ok =
      r4T1.order.status === 'RISK_REJECTED' &&
      Boolean(r4T1.order.rejectReason?.includes('T+1')) &&
      r4Lim.order.status === 'RISK_REJECTED' &&
      Boolean(r4Lim.order.rejectReason?.includes('涨停价'));
    cases.push({
      caseId: 'CHAOS-04',
      title: 'T+1 当日卖出拦截与 +10% 涨停价格笼子拦截',
      passed: c4Ok,
      expectedBehavior: '当日买入持仓卖出被 T+1 硬拦截，超涨停价委托被价格笼子硬拦截',
      observedDetail: `T+1=${r4T1.order.status}, 超涨停=${r4Lim.order.status}`,
    });

    // CHAOS-05: Missing real quote strict reject (zero price fabrication)
    const r5 = await submitShadowOrder(simStore, {
      portfolioId: simPortfolioId,
      clientOrderId: 'chaos-cid-missing-quote-05',
      symbol: '300750.SZ', // Not seeded in simStore snapshot_ticks
      side: 'BUY',
      limitPriceCny: 210.0,
      quantity: 100,
    });
    const c5Ok =
      r5.order.status === 'RISK_REJECTED' &&
      Boolean(r5.order.rejectReason?.includes('缺失真实最新行情快照'));
    cases.push({
      caseId: 'CHAOS-05',
      title: '缺失真实行情快照时硬拒绝（零价格伪造）',
      passed: c5Ok,
      expectedBehavior: '缺少 300750.SZ 真实最新行情或昨收时严禁估算补全，直接 RISK_REJECTED',
      observedDetail: `状态=${r5.order.status}, 原因=${r5.order.rejectReason ?? ''}`,
    });

    // CHAOS-06: Global Kill Switch blocks new orders & cancels open orders
    const openOrder = await submitShadowOrder(simStore, {
      portfolioId: simPortfolioId,
      clientOrderId: 'chaos-cid-open-before-ks-06',
      symbol: '000001.SZ',
      side: 'BUY',
      limitPriceCny: 11.5,
      quantity: 100,
    });
    const ksRes = toggleGlobalKillSwitch(simStore, {
      active: true,
      reason: '混沌演练触发全局急停',
      updatedBy: 'CHAOS_SUITE',
      cancelOpenOrders: true,
    });
    const blockedAfterKs = await submitShadowOrder(simStore, {
      portfolioId: simPortfolioId,
      clientOrderId: 'chaos-cid-after-ks-06',
      symbol: '000001.SZ',
      side: 'BUY',
      limitPriceCny: 11.5,
      quantity: 100,
    });
    toggleGlobalKillSwitch(simStore, {
      active: false,
      reason: '混沌演练结束自动复位',
      updatedBy: 'CHAOS_SUITE',
    });
    const c6Ok =
      openOrder.order.status === 'SUBMITTED' &&
      ksRes.canceledOrderIds.includes(openOrder.order.orderId) &&
      blockedAfterKs.order.status === 'RISK_REJECTED' &&
      Boolean(blockedAfterKs.order.rejectReason?.includes('Kill Switch'));
    cases.push({
      caseId: 'CHAOS-06',
      title: '全局急停开关批撤未结挂单并阻断新委托',
      passed: c6Ok,
      expectedBehavior: '开启急停后自动撤销在途 SUBMITTED 单，且任何新报单均被即刻拦截',
      observedDetail: `批撤单数=${ksRes.canceledOrderIds.length}, 急停后新单=${blockedAfterKs.order.status}`,
    });

    // CHAOS-07: REAL_READONLY isolation guard
    const r7 = await submitShadowOrder(simStore, {
      portfolioId: readonlyPortfolioId,
      clientOrderId: 'chaos-cid-readonly-07',
      symbol: '000001.SZ',
      side: 'BUY',
      limitPriceCny: 11.5,
      quantity: 100,
    });
    const c7Ok =
      r7.order.status === 'RISK_REJECTED' &&
      Boolean(r7.order.rejectReason?.includes('DISABLED_PLAN_ONLY'));
    cases.push({
      caseId: 'CHAOS-07',
      title: 'REAL_READONLY 只读实盘账簿物理隔离防护',
      passed: c7Ok,
      expectedBehavior: '试图向只读真实组合发起影子报单必须触发 DISABLED_PLAN_ONLY 硬阻断',
      observedDetail: `只读账簿拦截=${r7.order.status} (${r7.order.rejectReason ?? ''})`,
    });
  } finally {
    simStore.close();
  }

  const passedCount = cases.filter((c) => c.passed).length;
  const report: ChaosDrillRunReport = {
    drillId: `drill_${crypto.randomUUID().slice(0, 10)}`,
    executedAt,
    passedCount,
    totalCount: cases.length,
    allPassed: passedCount === cases.length,
    cases,
  };

  if (persistToStore) {
    persistToStore.saveChaosDrillRun(report);
  }
  return report;
}
