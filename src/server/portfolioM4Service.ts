import {compareStatement, type StatementCheck} from './portfolioReconciliation.ts';
import { normalizeAShareSymbolInput, parseAShareSymbol } from '../core/ashareRules.ts';
import { getAShareSessionState } from '../core/calendar.ts';
import { validTradingDate } from '../core/quoteTime.ts';
import { computePortfolioState } from '../core/ledger.ts';
import {
  analyzePortfolioDriftAndAlerts,
  buildRebalanceTradePlan,
} from '../core/rebalanceEngine.ts';
import { syncSnapshotWithFailover } from './marketService.ts';
import type {
  ComputedPortfolioState,
  PortfolioAlertRecord,
  PortfolioPolicy,
  PortfolioRecord,
  TargetWeightEntry,
  TradePlanRecord,
} from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';

export interface PortfolioGovernanceSnapshot {
  portfolio: PortfolioRecord;
  policy: PortfolioPolicy;
  computed: ComputedPortfolioState;
  external: StatementCheck;
  drift: ReturnType<typeof analyzePortfolioDriftAndAlerts>;
  alerts: PortfolioAlertRecord[];
  tradePlans: TradePlanRecord[];
  quoteSyncReport: Array<{
    symbol: string;
    ok: boolean;
    source: string;
    priceCny: number | null;
    eventTime: string | null;
    receivedAt: string | null;
  }>;
}

type MonitorOptions = { syncQuotes?: boolean; asOfDate?: string; readOnly?: boolean };

export async function getPortfolioGovernanceSnapshot(
  store: InvestmentStore,
  portfolioId: string,
  options?: MonitorOptions,
): Promise<PortfolioGovernanceSnapshot> {
  return (await loadGovernanceSnapshot(store, portfolioId, options)).snapshot;
}

async function loadGovernanceSnapshot(
  store: InvestmentStore,
  portfolioId: string,
  options?: MonitorOptions,
) {
  const portfolio = store.listPortfolios().find((p) => p.id === portfolioId);
  if (!portfolio) {
    throw new Error(`未找到组合账簿: ${portfolioId}`);
  }

  const policy = store.getPortfolioPolicy(portfolioId);
  const asOfDate = options?.asOfDate ?? getAShareSessionState().shanghaiDate;
  if (!validTradingDate(asOfDate) || asOfDate > getAShareSessionState().shanghaiDate) {
    throw new Error('组合截止日无效或晚于今天');
  }

  const relevant = (state: ComputedPortfolioState) => [...new Set([
    ...state.positions.map(p => p.symbol),
    ...policy.targetWeights.filter(p => p.targetWeightPct > 0).map(p => p.symbol),
  ])].sort();
  // Refreshing a history view must never fetch today's price. During trading
  // a missing mark stays missing until the feed supplies an eligible quote.
  if (options?.syncQuotes && !options.readOnly && asOfDate === getAShareSessionState().shanghaiDate &&
      store.getCurrentMarket() === undefined) {
    const positions = computePortfolioState(store.getLedgerEntries(portfolioId), {}, asOfDate);
    await Promise.all(relevant(positions).map(sym => syncSnapshotWithFailover(store, sym)));
  }

  const entries = store.getLedgerEntries(portfolioId);
  const latestPrices = store.getPriceMarksAt(asOfDate);
  const computed = computePortfolioState(entries, latestPrices, asOfDate);
  const quoteSyncReport = relevant(computed).map(symbol => {
    const mark = latestPrices[symbol];
    return {
      symbol, ok: !!mark, source: mark?.source ?? 'UNAVAILABLE', priceCny: mark?.price ?? null,
      eventTime: mark?.eventTime ?? null, receivedAt: mark?.receivedAt ?? null,
    };
  });
  const drift = analyzePortfolioDriftAndAlerts({
    portfolioId,
    state: computed,
    policy,
    latestPrices,
  });

  if (!options?.readOnly && drift.alerts.length > 0) {
    store.upsertPortfolioAlerts(drift.alerts);
  }

  const snapshot: PortfolioGovernanceSnapshot = {
    portfolio,
    policy,
    computed,
    drift,
    external: compareStatement(store, portfolioId, computed),
    alerts: store.listPortfolioAlerts(portfolioId, 40),
    tradePlans: store.listTradePlans(portfolioId, 20),
    quoteSyncReport,
  };
  return { snapshot, latestPrices };
}

export async function updatePortfolioPolicyAndMonitor(
  store: InvestmentStore,
  portfolioId: string,
  input: {
    maxSinglePositionWeightPct?: number;
    minCashBufferPct?: number;
    maxPortfolioDrawdownPct?: number;
    driftThresholdPct?: number;
    minTradeAmountCny?: number;
    slippageBps?: number;
    targetWeights?: Array<{ symbol: string; targetWeightPct: number; rationale?: string }>;
    syncQuotes?: boolean;
  },
): Promise<PortfolioGovernanceSnapshot> {
  const portfolio = store.listPortfolios().find((p) => p.id === portfolioId);
  if (!portfolio) {
    throw new Error(`未找到组合账簿: ${portfolioId}`);
  }

  const existing = store.getPortfolioPolicy(portfolioId);
  const maxSingle = Number(
    input.maxSinglePositionWeightPct ?? existing.maxSinglePositionWeightPct,
  );
  const minCash = Number(input.minCashBufferPct ?? existing.minCashBufferPct);
  const maxDrawdown = Number(input.maxPortfolioDrawdownPct ?? existing.maxPortfolioDrawdownPct);
  const driftThreshold = Number(input.driftThresholdPct ?? existing.driftThresholdPct);
  const minTradeAmt = Number(input.minTradeAmountCny ?? existing.minTradeAmountCny);
  const slippageBps = Number(input.slippageBps ?? existing.slippageBps);

  if (!Number.isFinite(maxSingle) || maxSingle < 1 || maxSingle > 100) {
    throw new Error('单票持仓上限须介于 1% 到 100% 之间');
  }
  if (!Number.isFinite(minCash) || minCash < 0 || minCash > 95) {
    throw new Error('最低现金缓冲比例须介于 0% 到 95% 之间');
  }
  if (!Number.isFinite(maxDrawdown) || maxDrawdown < 1 || maxDrawdown > 90) {
    throw new Error('组合回撤预警阈值须介于 1% 到 90% 之间');
  }
  if (!Number.isFinite(driftThreshold) || driftThreshold < 0.5 || driftThreshold > 50) {
    throw new Error('权重偏离触发阈值须介于 0.5% 到 50% 之间');
  }
  if (!Number.isFinite(minTradeAmt) || minTradeAmt < 0 || minTradeAmt > 500000) {
    throw new Error('最小调仓交易门槛须介于 0 到 500,000 CNY 之间');
  }
  if (!Number.isFinite(slippageBps) || slippageBps < 0 || slippageBps > 200) {
    throw new Error('预估滑点成本 bps 须介于 0 到 200 bps 之间');
  }

  const dedupTargets = new Map<string, TargetWeightEntry>();
  const rawTargets = input.targetWeights ?? existing.targetWeights;
  for (const item of rawTargets) {
    const parsed = parseAShareSymbol(normalizeAShareSymbolInput(item.symbol));
    const weight = Number(item.targetWeightPct);
    if (!Number.isFinite(weight) || weight < 0 || weight > 100) {
      throw new Error(`${parsed.symbol} 目标权重须介于 0% 到 100% 之间`);
    }
    if (dedupTargets.has(parsed.symbol)) throw new Error('组合中存在重复标的 ' + parsed.symbol);
    dedupTargets.set(parsed.symbol, {
      symbol: parsed.symbol,
      targetWeightPct: Number(weight.toFixed(2)),
      rationale: (item.rationale ?? '').trim() || '目标资产配置',
    });
  }

  const targetWeights = Array.from(dedupTargets.values());
  const sumWeights = targetWeights.reduce((acc, t) => acc + t.targetWeightPct, 0);
  if (sumWeights > 100 - minCash + 1e-6) {
    throw new Error(
      `目标持仓权重之和 (${sumWeights.toFixed(1)}%) + 最低现金缓冲 (${minCash.toFixed(1)}%) 超过 100%`,
    );
  }

  for (const item of targetWeights) {
    if (item.targetWeightPct > Number(maxSingle.toFixed(2))) {
      throw new Error(`${item.symbol} 目标权重 ${item.targetWeightPct}% 超过组合单票上限 ${maxSingle}%，请重新测算`);
    }
  }
  for (const item of targetWeights) store.upsertInstrument(item.symbol);
  store.savePortfolioPolicy({
    portfolioId,
    maxSinglePositionWeightPct: Number(maxSingle.toFixed(2)),
    minCashBufferPct: Number(minCash.toFixed(2)),
    maxPortfolioDrawdownPct: Number(maxDrawdown.toFixed(2)),
    driftThresholdPct: Number(driftThreshold.toFixed(2)),
    minTradeAmountCny: Math.round(minTradeAmt),
    slippageBps: Number(slippageBps.toFixed(1)),
    targetWeights,
    updatedAt: new Date().toISOString(),
  });

  return getPortfolioGovernanceSnapshot(store, portfolioId, {
    syncQuotes: Boolean(input.syncQuotes),
  });
}

export async function generateAndSaveTradePlan(
  store: InvestmentStore,
  portfolioId: string,
  options?: { syncQuotes?: boolean; asOfDate?: string },
): Promise<{ plan: TradePlanRecord; snapshot: PortfolioGovernanceSnapshot }> {
  // Price legs and equity from exactly the same validated batch.
  const {snapshot: preSnapshot, latestPrices} = await loadGovernanceSnapshot(store, portfolioId, options);
  const blocked: string[] = [];
  if (preSnapshot.external.status === 'MISMATCH') {
    blocked.push('外部对账存在差异，请核对流水和对账单', ...preSnapshot.external.differences.slice(0,10));
  }
  const lock = store.getKillSwitchState();
  if (lock.active) blocked.push('全局急停已启用');
  if (!preSnapshot.policy.targetWeights.length) blocked.push('请先明确保存组合目标，空目标不能推导清仓');
  const required = new Set([
    ...preSnapshot.computed.positions.map((p) => p.symbol),
    ...preSnapshot.policy.targetWeights.filter((p) => p.targetWeightPct > 0).map((p) => p.symbol),
  ]);
  for (const symbol of required) {
    if (!latestPrices[symbol]) blocked.push(`${symbol} 缺少截止日内有效报价，请核对行情日期、接收时间与来源`);
    const meta = store.getInstrument(symbol);
    if (!meta || meta.stStatus === 'REVIEW' || meta.listingStatus !== 'LISTED') {
      blocked.push(`${symbol} 证券状态待核或不可交易`);
    }
  }
  const plan = buildRebalanceTradePlan({
    portfolioId,
    state: preSnapshot.computed,
    policy: preSnapshot.policy,
    latestPrices,
    blocked,
  });

  plan.external = preSnapshot.external;
  store.saveTradePlan(plan);
  const postSnapshot = await getPortfolioGovernanceSnapshot(store, portfolioId, {
    syncQuotes: false,
    asOfDate: preSnapshot.computed.asOfDate,
  });

  return {
    plan,
    snapshot: postSnapshot,
  };
}
