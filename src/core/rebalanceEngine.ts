import crypto from 'node:crypto';
import { roundCnyCents } from './ashareRules.ts';
import { estimateOrderCosts } from './tradeCosts.ts';
import type {
  ComputedPortfolioState,
  DriftPositionRow,
  PortfolioAlertRecord,
  PortfolioPolicy,
  RebalanceComparisonBaseline,
  RebalanceOrderLeg,
  TradePlanRecord,
} from '../domain/types.ts';

export function buildDefaultPortfolioPolicy(portfolioId: string): PortfolioPolicy {
  return {
    portfolioId,
    maxSinglePositionWeightPct: 25,
    minCashBufferPct: 10,
    maxPortfolioDrawdownPct: 15,
    driftThresholdPct: 3,
    minTradeAmountCny: 2000,
    slippageBps: 10,
    targetWeights: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Reconcile double-entry portfolio accounting and inspect target weight drift & black-line alerts.
 */
export function analyzePortfolioDriftAndAlerts(params: {
  portfolioId: string;
  state: ComputedPortfolioState;
  policy: PortfolioPolicy;
  latestPrices: Record<string, { price: number; name?: string; source?: string }>;
  nowIso?: string;
}): {
  reconciliationPassed: boolean;
  reconciliationDiffCny: number | null;
  cashPct: number | null;
  maxAbsDriftPct: number | null;
  maxSingleWeightPct: number | null;
  rows: DriftPositionRow[];
  alerts: PortfolioAlertRecord[];
} {
  const { portfolioId, state, policy, latestPrices } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();

  const reconciliationDiffCny =
    state.totalEquityCny !== null && state.totalMarketValueCny !== null
      ? roundCnyCents(state.totalEquityCny - (state.cashCny + state.totalMarketValueCny))
      : null;
  const reconciliationPassed =
    reconciliationDiffCny !== null && Math.abs(reconciliationDiffCny) <= 0.01;

  const equity = state.totalEquityCny;
  const cashPct =
    equity !== null && equity > 0 ? Number(((state.cashCny / equity) * 100).toFixed(2)) : null;

  const targetMap = new Map<string, number>();
  for (const tw of policy.targetWeights) {
    targetMap.set(tw.symbol, tw.targetWeightPct);
  }
  const allSymbols = new Set<string>([
    ...state.positions.map((p) => p.symbol),
    ...policy.targetWeights.map((t) => t.symbol),
  ]);

  const posMap = new Map(state.positions.map((p) => [p.symbol, p]));
  const rows: DriftPositionRow[] = [];
  const alerts: PortfolioAlertRecord[] = [];
  const alertSeenKeys = new Set<string>();

  const pushAlert = (
    alertType: PortfolioAlertRecord['alertType'],
    symbol: string | null,
    severity: PortfolioAlertRecord['severity'],
    message: string,
  ) => {
    const dedupKey = `${portfolioId}:${alertType}:${symbol ?? 'PORTFOLIO'}:${state.asOfDate}`;
    if (alertSeenKeys.has(dedupKey)) return;
    alertSeenKeys.add(dedupKey);
    alerts.push({
      alertId: `al-${crypto.createHash('sha256').update(dedupKey).digest('hex').slice(0, 10)}`,
      dedupKey,
      portfolioId,
      alertType,
      symbol,
      severity,
      message,
      tradeDate: state.asOfDate,
      acknowledged: false,
      createdAt: nowIso,
    });
  };

  let maxAbsDriftPct: number | null = 0;
  let maxSingleWeightPct: number | null = 0;

  for (const sym of Array.from(allSymbols).sort()) {
    const pos = posMap.get(sym);
    const quote = latestPrices[sym];
    const targetWeightPct = targetMap.get(sym) ?? 0;
    const marketPriceCny = pos?.marketPriceCny ?? quote?.price ?? null;
    const marketValueCny = pos ? pos.marketValueCny : 0;
    const actualWeightPct =
      pos?.weightPct !== undefined && pos?.weightPct !== null
        ? pos.weightPct
        : equity !== null && equity > 0 && pos === undefined
          ? 0
          : null;

    if (pos && marketPriceCny === null) {
      pushAlert(
        'MISSING_QUOTE',
        sym,
        'CRITICAL',
        `${sym} 当前持仓 ${pos.totalShares} 股缺少最新真实行情报价，无法进行公允估值与风控测算`,
      );
    }

    const driftPct =
      actualWeightPct !== null ? Number((actualWeightPct - targetWeightPct).toFixed(2)) : null;

    if (actualWeightPct !== null) {
      maxSingleWeightPct = Math.max(maxSingleWeightPct ?? 0, actualWeightPct);
    } else {
      maxSingleWeightPct = null;
    }

    if (driftPct !== null && maxAbsDriftPct !== null) {
      maxAbsDriftPct = Math.max(maxAbsDriftPct, Math.abs(driftPct));
    } else if (driftPct === null) {
      maxAbsDriftPct = null;
    }

    const breachesSingleCap =
      actualWeightPct !== null && actualWeightPct > policy.maxSinglePositionWeightPct + 1e-6;
    const needsRebalance =
      breachesSingleCap ||
      (driftPct !== null && Math.abs(driftPct) >= policy.driftThresholdPct);

    if (breachesSingleCap && actualWeightPct !== null) {
      pushAlert(
        'CONCENTRATION_BREACH',
        sym,
        'CRITICAL',
        `${sym} 实际权重 ${actualWeightPct.toFixed(2)}% 突破单票风控黑线上限 ${policy.maxSinglePositionWeightPct.toFixed(1)}%`,
      );
    } else if (needsRebalance && driftPct !== null) {
      pushAlert(
        'DRIFT_THRESHOLD',
        sym,
        'WARN',
        `${sym} 权重偏离 ${driftPct >= 0 ? '+' : ''}${driftPct.toFixed(2)}%（阈值 ±${policy.driftThresholdPct.toFixed(1)}%）`,
      );
    }

    rows.push({
      symbol: sym,
      name: pos?.name ?? quote?.name ?? sym,
      totalShares: pos?.totalShares ?? 0,
      sellableShares: pos?.sellableShares ?? 0,
      t0FrozenShares: pos?.t0FrozenShares ?? 0,
      marketPriceCny,
      marketValueCny,
      actualWeightPct,
      targetWeightPct,
      driftPct,
      breachesSingleCap,
      needsRebalance,
    });
  }

  if (cashPct !== null && cashPct < policy.minCashBufferPct - 1e-6) {
    pushAlert(
      'CASH_BUFFER_LOW',
      null,
      'WARN',
      `当前现金缓冲比例 ${cashPct.toFixed(2)}% 低于风控下限 ${policy.minCashBufferPct.toFixed(1)}%`,
    );
  }

  return {
    reconciliationPassed,
    reconciliationDiffCny,
    cashPct,
    maxAbsDriftPct,
    maxSingleWeightPct,
    rows,
    alerts,
  };
}

/**
 * Deterministic A-share Rebalance Optimizer + Independent Pre-Trade Risk Gate.
 * Outputs side-by-side HOLD_UNCHANGED baseline vs REBALANCE_PROPOSED TradePlan.
 * Enforces T+1 sell limits, 100-share buy lots, explicit fee/tax/slippage drag,
 * cash buffer floor, single-name cap, and physical live-execution lock.
 */
export function buildRebalanceTradePlan(params: {
  planId?: string;
  portfolioId: string;
  state: ComputedPortfolioState;
  policy: PortfolioPolicy;
  latestPrices: Record<string, { price: number; name?: string; source?: string }>;
  nowIso?: string;
  blocked?: string[];
}): TradePlanRecord {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const planId = params.planId ?? `tp-${crypto.randomUUID().slice(0, 8)}`;
  const { portfolioId, state, policy, latestPrices } = params;

  const driftReport = analyzePortfolioDriftAndAlerts({
    portfolioId,
    state,
    policy,
    latestPrices,
    nowIso,
  });

  const holdBaseline: RebalanceComparisonBaseline = {
    label: '维持现状 (HOLD_UNCHANGED)',
    tradeCount: 0,
    turnoverPct: 0,
    totalFeeAndTaxCny: 0,
    totalSlippageCny: 0,
    projectedCashCny: state.cashCny,
    projectedCashPct: driftReport.cashPct,
    maxAbsDriftPct: driftReport.maxAbsDriftPct,
    maxSingleWeightPct: driftReport.maxSingleWeightPct,
  };

  const riskReasons: string[] = [...(params.blocked ?? [])];
  if (!driftReport.reconciliationPassed || state.totalEquityCny === null || state.totalEquityCny <= 0) {
    riskReasons.push(
      state.totalEquityCny === null
        ? '组合存在缺失最新真实报价的持仓，无法核算总净值与风控边界'
        : '组合总净值必须大于 0 且账簿核对无差异，方可生成再平衡方案',
    );
  }

  const targetSum = policy.targetWeights.reduce((acc, t) => acc + t.targetWeightPct, 0);
  if (targetSum > 100 - policy.minCashBufferPct + 1e-6) {
    riskReasons.push(
      `目标持仓权重之和 (${targetSum.toFixed(1)}%) + 最低现金缓冲 (${policy.minCashBufferPct.toFixed(1)}%) 超过 100%`,
    );
  }
  for (const tw of policy.targetWeights) {
    if (tw.targetWeightPct > policy.maxSinglePositionWeightPct + 1e-6) {
      riskReasons.push(
        `${tw.symbol} 目标权重 ${tw.targetWeightPct.toFixed(1)}% 超过风控单票上限 ${policy.maxSinglePositionWeightPct.toFixed(1)}%`,
      );
    }
  }

  const equity = state.totalEquityCny ?? 0;
  const legs: RebalanceOrderLeg[] = [];
  let projectedCash = state.cashCny;
  let totalTradedGross = 0;
  let totalFeeAndTax = 0;
  let totalSlippage = 0;

  // Map mutable simulated post-trade values per symbol
  const postValueBySymbol = new Map<string, number>();
  for (const row of driftReport.rows) {
    postValueBySymbol.set(row.symbol, row.marketValueCny ?? 0);
  }

  // Sort SELLs before BUYs so freed cash is accounted conservatively
  const orderedRows = [...driftReport.rows].sort((a, b) => {
    const da = a.driftPct ?? 0;
    const db = b.driftPct ?? 0;
    return db - da; // highest positive drift (needs SELL) first
  });

  if (equity > 0 && !params.blocked?.length) {
    // Pass 1: SELL legs
    for (const row of orderedRows) {
      if (row.driftPct === null || !row.needsRebalance) continue;
      if (row.driftPct <= 0) continue; // not overweight
      if (row.marketPriceCny === null || row.marketPriceCny <= 0) {
        riskReasons.push(`${row.symbol} 缺少真实报价，无法生成卖出计划`);
        continue;
      }

      const targetVal = (row.targetWeightPct / 100) * equity;
      const currentVal = row.marketValueCny ?? 0;
      const excessVal = currentVal - targetVal;
      if (excessVal < policy.minTradeAmountCny && !row.breachesSingleCap) continue;

      const rawSellShares = Math.floor(excessVal / row.marketPriceCny);
      const minCapClearShares = row.breachesSingleCap
        ? Math.ceil(
            Math.max(0, currentVal - (policy.maxSinglePositionWeightPct / 100) * equity) /
              row.marketPriceCny /
              100,
          ) * 100
        : 0;
      // Use 100-share lots unless closing entire position (target == 0); if breaching cap, sell enough lots to clear cap
      const desiredSellShares =
        row.targetWeightPct === 0
          ? row.totalShares
          : Math.min(row.totalShares, Math.max(Math.floor(rawSellShares / 100) * 100, minCapClearShares));
      if (desiredSellShares <= 0) continue;

      const executableShares = Math.min(desiredSellShares, row.sellableShares);
      const t1BlockedShares = Math.max(0, desiredSellShares - executableShares);
      if (t1BlockedShares > 0) {
        riskReasons.push(
          `${row.symbol} 计划卖出 ${desiredSellShares} 股，但受 A 股 T+1 限制当日仅可卖 ${row.sellableShares} 股（冻结 ${t1BlockedShares} 股）`,
        );
      }
      if (executableShares <= 0) continue;

      const gross = roundCnyCents(executableShares * row.marketPriceCny);
      const { fees, slippage, totalFriction } = estimateOrderCosts('SELL', gross, policy.slippageBps);

      projectedCash = roundCnyCents(projectedCash + gross - totalFriction);
      totalTradedGross = roundCnyCents(totalTradedGross + gross);
      totalFeeAndTax = roundCnyCents(totalFeeAndTax + fees.totalCostCny);
      totalSlippage = roundCnyCents(totalSlippage + slippage);
      postValueBySymbol.set(row.symbol, Math.max(0, roundCnyCents(currentVal - gross)));

      legs.push({
        symbol: row.symbol,
        name: row.name,
        side: 'SELL',
        targetSharesDelta: -desiredSellShares,
        executableShares,
        t1BlockedShares,
        limitPriceCny: row.marketPriceCny,
        estimatedAmountCny: gross,
        estimatedCommissionCny: fees.commissionCny,
        estimatedStampDutyCny: fees.stampDutyCny,
        estimatedTransferFeeCny: fees.transferFeeCny,
        estimatedSlippageCny: slippage,
        totalFrictionCostCny: totalFriction,
        reason: row.breachesSingleCap
          ? `超单票黑线上限 ${policy.maxSinglePositionWeightPct}% 强制减仓`
          : `超配偏离 +${row.driftPct.toFixed(2)}%，向目标权重 ${row.targetWeightPct}% 收敛`,
      });
    }

    // Pass 2: BUY legs respecting cash buffer floor & 100-share lot size
    const minCashCny = roundCnyCents((policy.minCashBufferPct / 100) * equity);
    for (const row of orderedRows.slice().reverse()) {
      if (row.driftPct === null || !row.needsRebalance) continue;
      if (row.driftPct >= 0) continue; // not underweight
      if (row.marketPriceCny === null || row.marketPriceCny <= 0) {
        riskReasons.push(`${row.symbol} 缺少真实报价，无法生成买入计划`);
        continue;
      }

      const targetVal = (row.targetWeightPct / 100) * equity;
      const currentVal = row.marketValueCny ?? 0;
      const deficitVal = targetVal - currentVal;
      if (deficitVal < policy.minTradeAmountCny) continue;

      const availableForBuy = Math.max(0, projectedCash - minCashCny);
      const maxAffordableShares =
        Math.floor(availableForBuy / (row.marketPriceCny * (1 + 0.0005 + policy.slippageBps / 10000)) / 100) *
        100;
      const desiredLots = Math.floor(deficitVal / row.marketPriceCny / 100) * 100;
      const executableShares = Math.min(desiredLots, maxAffordableShares);
      if (desiredLots > 0 && executableShares < desiredLots) {
        riskReasons.push(
          `${row.symbol} 需补仓 ${desiredLots} 股，但扣除 ${policy.minCashBufferPct}% 最低现金缓冲后仅可买 ${executableShares} 股`,
        );
      }
      if (executableShares <= 0) continue;

      const gross = roundCnyCents(executableShares * row.marketPriceCny);
      const { fees, slippage, totalFriction } = estimateOrderCosts('BUY', gross, policy.slippageBps);

      projectedCash = roundCnyCents(projectedCash - gross - totalFriction);
      totalTradedGross = roundCnyCents(totalTradedGross + gross);
      totalFeeAndTax = roundCnyCents(totalFeeAndTax + fees.totalCostCny);
      totalSlippage = roundCnyCents(totalSlippage + slippage);
      postValueBySymbol.set(row.symbol, roundCnyCents(currentVal + gross));

      legs.push({
        symbol: row.symbol,
        name: row.name,
        side: 'BUY',
        targetSharesDelta: desiredLots,
        executableShares,
        t1BlockedShares: 0,
        limitPriceCny: row.marketPriceCny,
        estimatedAmountCny: gross,
        estimatedCommissionCny: fees.commissionCny,
        estimatedStampDutyCny: fees.stampDutyCny,
        estimatedTransferFeeCny: fees.transferFeeCny,
        estimatedSlippageCny: slippage,
        totalFrictionCostCny: totalFriction,
        reason: `低配偏离 ${row.driftPct.toFixed(2)}%，按整百股补齐目标权重 ${row.targetWeightPct}%`,
      });
    }
  }

  // Post-trade metrics & red-line verification
  let afterMaxAbsDrift: number | null = equity > 0 ? 0 : null;
  let afterMaxSingleWeight: number | null = equity > 0 ? 0 : null;
  const targetLookup = new Map(policy.targetWeights.map((t) => [t.symbol, t.targetWeightPct]));

  const netEquity = roundCnyCents(equity - totalFeeAndTax - totalSlippage);
  if (equity > 0 && netEquity <= 0) riskReasons.push('扣除费用后净值不足');
  if (netEquity > 0) {
    for (const [sym, val] of postValueBySymbol.entries()) {
      const postW = (val / netEquity) * 100;
      const tgt = targetLookup.get(sym) ?? 0;
      afterMaxSingleWeight = Math.max(afterMaxSingleWeight ?? 0, postW);
      afterMaxAbsDrift = Math.max(afterMaxAbsDrift ?? 0, Math.abs(Number((postW - tgt).toFixed(2))));
    }
  }

  const projectedCashPct = netEquity > 0 ? (projectedCash / netEquity) * 100 : null;
  if (projectedCashPct !== null && projectedCashPct < policy.minCashBufferPct - 1e-6) {
    riskReasons.push(
      `再平衡后现金比例 ${projectedCashPct.toFixed(2)}% 仍低于最低现金缓冲 ${policy.minCashBufferPct.toFixed(1)}%`,
    );
  }
  if (
    afterMaxSingleWeight !== null &&
    afterMaxSingleWeight > policy.maxSinglePositionWeightPct + 1e-6
  ) {
    riskReasons.push(
      `再平衡后最大单票权重 ${afterMaxSingleWeight.toFixed(2)}% 仍高于单票上限 ${policy.maxSinglePositionWeightPct.toFixed(1)}%`,
    );
  }

  const proposedPlan: RebalanceComparisonBaseline = {
    label: '再平衡调仓方案 (REBALANCE_PROPOSED)',
    tradeCount: legs.length,
    turnoverPct: equity > 0 ? Number(((totalTradedGross / equity) * 100).toFixed(2)) : 0,
    totalFeeAndTaxCny: totalFeeAndTax,
    totalSlippageCny: totalSlippage,
    projectedCashCny: projectedCash,
    projectedCashPct,
    maxAbsDriftPct: afterMaxAbsDrift,
    maxSingleWeightPct: afterMaxSingleWeight,
  };

  const driftBefore = holdBaseline.maxAbsDriftPct ?? 0;
  const driftAfter = proposedPlan.maxAbsDriftPct ?? driftBefore;
  const driftReduction = Number((driftBefore - driftAfter).toFixed(2));
  const worthTrading =
    riskReasons.length === 0 && legs.length > 0 && (driftReduction >= 1.0 || (holdBaseline.maxSingleWeightPct ?? 0) > policy.maxSinglePositionWeightPct);

  const worthTradingReason =
    riskReasons.length ? '试算未通过，请先处理风险事项' : legs.length === 0
      ? '各持仓偏离处于容忍区间或现金/整手限制下无需调仓，建议维持现状 (HOLD_UNCHANGED)'
      : worthTrading
        ? `预计降低最大偏离 ${driftReduction.toFixed(2)} 个百分点，总显性摩擦成本 ¥${(totalFeeAndTax + totalSlippage).toFixed(2)}`
        : `偏离改善仅 ${driftReduction.toFixed(2)} 个百分点，不足以覆盖摩擦成本，建议观察等待`;

  return {
    planId,
    portfolioId,
    asOfDate: state.asOfDate,
    reconciliationPassed: driftReport.reconciliationPassed,
    reconciliationDiffCny: driftReport.reconciliationDiffCny,
    riskStatus: riskReasons.length === 0 ? 'RISK_APPROVED' : 'RISK_REJECTED',
    riskReasons,
    executionChannelStatus: 'DISABLED_PLAN_ONLY',
    worthTrading,
    worthTradingReason,
    holdBaseline,
    proposedPlan,
    legs,
    createdAt: nowIso,
  };
}
