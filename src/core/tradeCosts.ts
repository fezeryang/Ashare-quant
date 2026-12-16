/**
 * Round CNY price to 0.01 precision (half away from zero for positive prices).
 */
export function roundCnyCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface FeeSchedule {
  commissionRate: number; // e.g., 0.00025 (万2.5)
  minCommissionCny: number; // e.g., 5.0
  stampDutySellRate: number; // e.g., 0.0005 (千0.5 卖出单边)
  transferFeeRate: number; // e.g., 0.00001 (十万分之1)
}

export const DEFAULT_ASHARE_FEES: FeeSchedule = {
  commissionRate: 0.00025,
  minCommissionCny: 5,
  stampDutySellRate: 0.0005,
  transferFeeRate: 0.00001,
};

export function estimateAShareFees(
  side: 'BUY' | 'SELL',
  grossAmountCny: number,
  schedule: FeeSchedule = DEFAULT_ASHARE_FEES,
): { commissionCny: number; stampDutyCny: number; transferFeeCny: number; totalCostCny: number } {
  const commissionCny = roundCnyCents(
    Math.max(schedule.minCommissionCny, grossAmountCny * schedule.commissionRate),
  );
  const stampDutyCny =
    side === 'SELL' ? roundCnyCents(grossAmountCny * schedule.stampDutySellRate) : 0;
  const transferFeeCny = roundCnyCents(grossAmountCny * schedule.transferFeeRate);
  const totalCostCny = roundCnyCents(commissionCny + stampDutyCny + transferFeeCny);
  return { commissionCny, stampDutyCny, transferFeeCny, totalCostCny };
}

export function estimateOrderCosts(side: 'BUY' | 'SELL', gross: number, slippageBps: number) {
  const fees = estimateAShareFees(side, gross);
  const slippage = roundCnyCents(gross * (slippageBps / 10000));
  return { fees, slippage, totalFriction: roundCnyCents(fees.totalCostCny + slippage) };
}
