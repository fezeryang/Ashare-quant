import { estimateOrderCosts, roundCnyCents } from './tradeCosts.ts';
export { roundCnyCents } from './tradeCosts.ts';
import type {
  AShareBoard,
  AShareExchange,
  OrderIntent,
  PitRecord,
  RiskCheckDecision,
  StStatus,
} from '../domain/types.ts';

/**
 * Normalize and classify an A-share symbol like "600519.SH" or "000001.SZ".
 */
export function parseAShareSymbol(raw: string): {
  symbol: string;
  code: string;
  exchange: AShareExchange;
  board: AShareBoard;
} {
  const cleaned = raw.trim().toUpperCase();
  const match = /^(\d{6})\.(SH|SZ|BJ)$/.exec(cleaned);
  if (!match) {
    throw new Error(`无效的 A 股证券代码格式: "${raw}"，应为 6 位数字 + .SH/.SZ/.BJ`);
  }

  const code = match[1];
  const exchange = match[2] as AShareExchange;

  let board: AShareBoard;
  if (exchange === 'SH') {
    if (code.startsWith('688') || code.startsWith('689')) {
      board = 'STAR';
    } else {
      board = 'SH_MAIN';
    }
  } else if (exchange === 'SZ') {
    if (code.startsWith('300') || code.startsWith('301')) {
      board = 'CHINEXT';
    } else {
      board = 'SZ_MAIN';
    }
  } else {
    board = 'BSE';
  }

  return {
    symbol: `${code}.${exchange}`,
    code,
    exchange,
    board,
  };
}

/**
 * Normalize user input like "600519", "sh600519", "002415", or "830799.bj" into standard "CODE.EX".
 * Throws if the input cannot be mapped to a valid A-share code.
 */
export function normalizeAShareSymbolInput(raw: string): string {
  const cleaned = raw.trim().toUpperCase();
  if (/^\d{6}\.(SH|SZ|BJ)$/.test(cleaned)) {
    return parseAShareSymbol(cleaned).symbol;
  }
  const prefixed = /^(SH|SZ|BJ)(\d{6})$/.exec(cleaned);
  if (prefixed) {
    return parseAShareSymbol(`${prefixed[2]}.${prefixed[1]}`).symbol;
  }
  const bare = /^(\d{6})$/.exec(cleaned);
  if (bare) {
    const code = bare[1];
    if (code.startsWith('60') || code.startsWith('688') || code.startsWith('689')) {
      return `${code}.SH`;
    }
    if (code.startsWith('00') || code.startsWith('30')) {
      return `${code}.SZ`;
    }
    if (code.startsWith('8') || code.startsWith('4') || code.startsWith('92')) {
      return `${code}.BJ`;
    }
  }
  throw new Error(`无法识别的 A 股证券代码: "${raw}"`);
}

export function tryNormalizeAShareSymbol(raw: string): string | null {
  try {
    return normalizeAShareSymbolInput(raw);
  } catch {
    return null;
  }
}

/**
 * Convert standardized symbol "600519.SH" to Tencent/Sina prefix "sh600519".
 */
export function toPrefixedSymbol(symbol: string): string {
  const { code, exchange } = parseAShareSymbol(symbol);
  return `${exchange.toLowerCase()}${code}`;
}

/**
 * Convert standardized symbol "600519.SH" to Eastmoney secid "1.600519" / "0.000001".
 */
export function toEastmoneySecId(symbol: string): string {
  const { code, exchange } = parseAShareSymbol(symbol);
  const marketPrefix = exchange === 'SH' ? '1' : '0';
  return `${marketPrefix}.${code}`;
}

/**
 * Determine A-share daily price limit ratio by board & ST status.
 * Shanghai and Shenzhen main-board risk warnings changed on 2026-07-06.
 */
export function getPriceLimitRatio(board: AShareBoard, stStatus: StStatus, day?: string): number {
  if (board === 'BSE') return 0.3;
  if (board === 'CHINEXT' || board === 'STAR') return 0.2;
  const tradeDate = day ?? new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeDate)) throw new Error('缺少有效交易日期');
  if (tradeDate < '2026-07-06' && (stStatus === 'ST' || stStatus === 'STAR_ST')) return 0.05;
  return 0.1;
}

/**
 * Compute A-share upper & lower daily price limits from previous close.
 */
export function calculatePriceLimits(
  prevClose: number,
  board: AShareBoard,
  stStatus: StStatus,
  tradeDate?: string,
): { upperLimitPrice: number; lowerLimitPrice: number; limitRatio: number } {
  if (!Number.isFinite(prevClose) || prevClose <= 0) {
    throw new Error('昨收价必须为大于 0 的有限数值');
  }
  const limitRatio = getPriceLimitRatio(board, stStatus, tradeDate);
  return {
    upperLimitPrice: roundCnyCents(prevClose * (1 + limitRatio)),
    lowerLimitPrice: roundCnyCents(prevClose * (1 - limitRatio)),
    limitRatio,
  };
}

/**
 * Point-in-Time (PIT) data availability guard.
 * Prevents future-data leakage: strictly requires availableTime <= asOfTime.
 */
export function isRecordAvailableAtPit(record: PitRecord, asOfIso: string): boolean {
  const availMs = Date.parse(record.availableTimeIso);
  const asOfMs = Date.parse(asOfIso);
  if (Number.isNaN(availMs) || Number.isNaN(asOfMs)) {
    return false;
  }
  return availMs <= asOfMs;
}

export function filterPitRecords<T extends PitRecord>(records: readonly T[], asOfIso: string): T[] {
  return records.filter((r) => isRecordAvailableAtPit(r, asOfIso));
}

/**
 * Independent Pre-Trade Risk Management Gate (RMS).
 * Pure deterministic function: never silently relaxes constraints,
 * never allows unapproved live modes, enforces T+1, lot size, price limits,
 * stale quote rejection, cash/sellable checks, and single-name concentration.
 */
export function evaluatePreTradeRisk(intent: OrderIntent): RiskCheckDecision {
  const reasons: string[] = [];

  // 1. Mode & Authorization Gate
  if (intent.operationMode === 'M0_FEASIBILITY' || intent.operationMode === 'RESEARCH_OBSERVE') {
    reasons.push(`当前运行模式 (${intent.operationMode}) 为只读/研究模式，严禁提交交易委托`);
  } else if (intent.operationMode === 'SHADOW_SIM' && !intent.allowSimulatedExecution) {
    reasons.push('仿真影子模式未显式开启模拟撮合许可');
  }

  if (intent.stStatus === 'REVIEW') reasons.push('证券风险警示状态待核，暂不放行');
  if (intent.listingStatus !== 'LISTED') {
    reasons.push(`证券当前状态为 ${intent.listingStatus}，不可委托交易`);
  }

  // 3. Market data freshness check
  const quoteMs = Date.parse(intent.quoteReceivedAtIso);
  const nowMs = Date.parse(intent.nowIso);
  if (Number.isNaN(quoteMs) || Number.isNaN(nowMs)) {
    reasons.push('行情时间或系统时间无效，风控拒绝放行');
  } else {
    const ageSeconds = (nowMs - quoteMs) / 1000;
    if (ageSeconds < 0) {
      reasons.push(`行情时间戳异常超前系统时间 (${ageSeconds.toFixed(1)}s)`);
    } else if (ageSeconds > intent.maxQuoteAgeSeconds) {
      reasons.push(`行情已陈旧 (${ageSeconds.toFixed(1)}s > 阈值 ${intent.maxQuoteAgeSeconds}s)，拒绝新增风险敞口`);
    }
  }

  // 4. Price limits & tick size check
  let upperLimitPrice = 0;
  let lowerLimitPrice = 0;
  if (!Number.isFinite(intent.prevClose) || intent.prevClose <= 0) {
    reasons.push('昨收价缺失或无效，无法校验涨跌停笼子');
  } else {
    const day = Number.isFinite(nowMs) ? new Date(nowMs + 8 * 3600000).toISOString().slice(0, 10) : undefined;
    const limits = calculatePriceLimits(intent.prevClose, intent.board, intent.stStatus, day);
    upperLimitPrice = limits.upperLimitPrice;
    lowerLimitPrice = limits.lowerLimitPrice;

    if (!Number.isFinite(intent.limitPrice) || intent.limitPrice <= 0) {
      reasons.push('委托价格必须大于 0');
    } else {
      const roundedInput = roundCnyCents(intent.limitPrice);
      if (Math.abs(roundedInput - intent.limitPrice) > 1e-6) {
        reasons.push('A 股委托价格最小变动单位为 0.01 元');
      }
      if (intent.limitPrice > upperLimitPrice) {
        reasons.push(`委托价 ${intent.limitPrice.toFixed(2)} 高于涨停价 ${upperLimitPrice.toFixed(2)}`);
      }
      if (intent.limitPrice < lowerLimitPrice) {
        reasons.push(`委托价 ${intent.limitPrice.toFixed(2)} 低于跌停价 ${lowerLimitPrice.toFixed(2)}`);
      }
    }
  }

  // 5. Quantity, Lot Size & T+1 Sellable check
  if (!Number.isSafeInteger(intent.quantity) || intent.quantity <= 0) {
    reasons.push('委托数量必须为正整数股');
  } else if (intent.side === 'BUY') {
    if (intent.quantity % 100 !== 0) {
      reasons.push(`A 股买入数量 (${intent.quantity} 股) 必须为 100 股整数倍`);
    }
  } else if (intent.side === 'SELL') {
    if (intent.quantity > intent.sellableShares) {
      reasons.push(
        `卖出数量 (${intent.quantity} 股) 超过 T+1 可卖数量 (${intent.sellableShares} 股)`,
      );
    }
    // Odd-lot sell check: if < 100 shares, must sell entire sellable balance
    if (intent.quantity % 100 !== 0 && intent.quantity !== intent.sellableShares) {
      reasons.push('卖出不足 100 股零股时，必须一次性全额卖出可用零股');
    }
  }

  // 6. Cash & Concentration check
  const gross = roundCnyCents(intent.limitPrice * intent.quantity);
  const slippageBps = intent.slippageBps ?? 0;
  const minCash = intent.minCashBufferPct ?? 0;
  const validAmount = Number.isSafeInteger(Math.round(gross * 100)) && gross > 0;
  const validPolicy = Number.isFinite(slippageBps) && slippageBps >= 0 && slippageBps <= 200 &&
    Number.isFinite(minCash) && minCash >= 0 && minCash <= 95 &&
    Number.isFinite(intent.maxSinglePositionWeight) && intent.maxSinglePositionWeight > 0 && intent.maxSinglePositionWeight <= 1;
  if (!validAmount) reasons.push('委托金额无效或超出可计算范围');
  if (!validPolicy) reasons.push('仓位上限、最低现金缓冲或滑点参数无效');
  const estimatedOrderValueCny = validAmount ? gross : 0;
  const cost = validAmount && validPolicy ? estimateOrderCosts(intent.side, gross, slippageBps) : null;
  const equity = roundCnyCents(intent.totalPortfolioEquityCny - (cost?.totalFriction ?? 0));
  const cashValid = Number.isFinite(intent.availableCashCny) && intent.availableCashCny >= 0;
  const projectedCashCny = cost && cashValid
    ? roundCnyCents(intent.availableCashCny + (intent.side === 'BUY' ? -gross : gross) - cost.totalFriction)
    : null;
  if (!cashValid || !Number.isFinite(intent.existingPositionValueCny) || intent.existingPositionValueCny < 0) {
    reasons.push('可用现金或持仓市值无效');
  }
  if (projectedCashCny !== null && projectedCashCny < 0) {
    reasons.push(`预计扣款含费用及滑点，超过可用资金 ¥${intent.availableCashCny.toFixed(2)}，缺口 ¥${(-projectedCashCny).toFixed(2)}`);
  } else if (intent.side === 'BUY' && projectedCashCny !== null && projectedCashCny < equity * minCash / 100 - 1e-6) {
    reasons.push(`买入后现金 ¥${projectedCashCny.toFixed(2)} 低于最低现金缓冲 ${minCash}%`);
  }
  let projectedWeight = 0;
  if (!Number.isFinite(equity) || equity <= 0) {
    reasons.push('扣除费用和滑点后的组合净值必须大于 0');
  } else if (cost && Number.isFinite(intent.existingPositionValueCny)) {
    const newPositionValue =
      intent.side === 'BUY'
        ? intent.existingPositionValueCny + estimatedOrderValueCny
        : Math.max(0, intent.existingPositionValueCny - estimatedOrderValueCny);
    projectedWeight = newPositionValue / equity;
    if (intent.side === 'BUY' && projectedWeight > intent.maxSinglePositionWeight + 1e-9) {
      reasons.push(
        `买入后单票集中度 ${(projectedWeight * 100).toFixed(2)}% 超过风控上限 ${(intent.maxSinglePositionWeight * 100).toFixed(2)}%`,
      );
    }
  }

  return {
    approved: reasons.length === 0,
    reasons,
    checkedAtIso: intent.nowIso,
    upperLimitPrice,
    lowerLimitPrice,
    estimatedOrderValueCny,
    estimatedFeesCny: cost?.fees.totalCostCny ?? null,
    estimatedSlippageCny: cost?.slippage ?? null,
    projectedCashCny,
    projectedWeight,
  };
}
