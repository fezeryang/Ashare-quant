import type {
  DailyBar,
  FactorBacktestConfig,
  FactorBacktestResult,
  FactorId,
  FactorNavPoint,
  FactorQuantileStat,
  FinancialStatementRecord,
  MarketSectorStructureSnapshot,
  QuantLiveScreenerMode,
  QuantLiveScreenerReport,
  QuantScreenerCandidate,
  QuantScreenerPoolPreset,
  StockDailyBasicMetrics,
} from '../domain/types.ts';

export const FACTOR_CATALOG: Array<{
  id: FactorId;
  name: string;
  formula: string;
  requiresFundamentals: boolean;
}> = [
  {
    id: 'MOM_20D',
    name: '20日截面动量 (Momentum 20D)',
    formula: '(Close[t] / Close[t-20]) - 1',
    requiresFundamentals: false,
  },
  {
    id: 'REV_5D',
    name: '5日短周期反转 (Reversal 5D)',
    formula: '-((Close[t] / Close[t-5]) - 1)',
    requiresFundamentals: false,
  },
  {
    id: 'VOL_ADJ_MOM',
    name: '波动率调整动量 (Risk-Adj Momentum)',
    formula: 'Return_20D / StdDev(DailyReturn, 20D)',
    requiresFundamentals: false,
  },
  {
    id: 'LOW_VOL_20D',
    name: '20日低波防御因子 (Low Volatility)',
    formula: '-StdDev(DailyReturn, 20D)',
    requiresFundamentals: false,
  },
  {
    id: 'QUALITY_ROE',
    name: 'PIT 净资产收益率质量因子 (Quality ROE)',
    formula: 'Latest ROE_JQ where disclosedDate <= t',
    requiresFundamentals: true,
  },
  {
    id: 'VOL_PRICE_BREAKOUT',
    name: '量价共振突破因子 (2026 短线主线)',
    formula: 'Return_5D * clamp(VolRatio_5D, 0.5, 3.0) * ClosePosInRange',
    requiresFundamentals: false,
  },
  {
    id: 'OVERSOLD_LIQ_BOUNCE',
    name: '高人气急跌反抽因子 (asking 战法校准)',
    formula: 'DrawdownFrom5dHigh * (1 + ClosePosInRange) (exclude limit-down crash)',
    requiresFundamentals: false,
  },
];

export function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const denom = Math.sqrt(varX * varY);
  return denom > 1e-12 ? cov / denom : 0;
}

function rankArray(vals: readonly number[]): number[] {
  const indexed = vals.map((v, idx) => ({ v, idx })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(vals.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && Math.abs(indexed[j + 1].v - indexed[i].v) <= 1e-12) {
      j++;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].idx] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

export function spearmanRankCorrelation(xs: readonly number[], ys: readonly number[]): number {
  if (xs.length < 3 || ys.length < 3) return 0;
  return pearsonCorrelation(rankArray(xs), rankArray(ys));
}

function getPriceLimitThreshold(symbol: string): number {
  const upper = symbol.toUpperCase();
  if (upper.endsWith('.BJ')) return 0.295;
  const code = upper.split('.')[0] ?? '';
  if (code.startsWith('300') || code.startsWith('301') || code.startsWith('688') || code.startsWith('689')) {
    return 0.195;
  }
  return 0.095;
}

function computeFactorValueAtIndex(
  factorId: FactorId,
  symbol: string,
  bars: readonly DailyBar[],
  idx: number,
  financials: readonly FinancialStatementRecord[],
): number | null {
  const date = bars[idx]?.date;
  if (!date) return null;

  if (factorId === 'MOM_20D') {
    if (idx < 20) return null;
    const base = bars[idx - 20].close;
    return base > 0 ? bars[idx].close / base - 1 : null;
  }
  if (factorId === 'REV_5D') {
    if (idx < 5) return null;
    const base = bars[idx - 5].close;
    return base > 0 ? -(bars[idx].close / base - 1) : null;
  }
  if (factorId === 'VOL_ADJ_MOM' || factorId === 'LOW_VOL_20D') {
    if (idx < 20) return null;
    const rets: number[] = [];
    for (let k = idx - 19; k <= idx; k++) {
      const prev = bars[k - 1].close;
      if (prev > 0) rets.push(bars[k].close / prev - 1);
    }
    if (rets.length < 15) return null;
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
    const std = Math.sqrt(variance);
    if (factorId === 'LOW_VOL_20D') {
      return -std;
    }
    const ret20 = bars[idx - 20].close > 0 ? bars[idx].close / bars[idx - 20].close - 1 : 0;
    return std > 1e-6 ? ret20 / std : null;
  }
  if (factorId === 'QUALITY_ROE') {
    // Date-only disclosures have no publication clock. Use them after that trading day.
    const available = financials
      .filter((f) => f.symbol === symbol && f.reportDate <= f.disclosedDate &&
        f.disclosedDate < date && (!f.revisedDate || f.revisedDate < date) && Number.isFinite(f.roePct))
      .sort((a, b) => b.reportDate.localeCompare(a.reportDate) ||
        (b.revisedDate ?? b.disclosedDate).localeCompare(a.revisedDate ?? a.disclosedDate));
    return available[0]?.roePct ?? null;
  }
  if (factorId === 'VOL_PRICE_BREAKOUT') {
    if (idx < 6) return null;
    const base = bars[idx - 5].close;
    if (base <= 0) return null;
    const ret5 = bars[idx].close / base - 1;
    let volSum = 0;
    let volCnt = 0;
    for (let k = Math.max(0, idx - 5); k < idx; k += 1) {
      if (bars[k].volumeLots > 0) {
        volSum += bars[k].volumeLots;
        volCnt += 1;
      }
    }
    const volRatio =
      volCnt > 0 && bars[idx].volumeLots > 0
        ? Math.max(0.5, Math.min(3.0, bars[idx].volumeLots / (volSum / volCnt)))
        : 1.0;
    const range = bars[idx].high - bars[idx].low;
    const closePos = range > 1e-6 ? (bars[idx].close - bars[idx].low) / range : 0.5;
    return ret5 * volRatio * (0.4 + 0.6 * closePos);
  }
  if (factorId === 'OVERSOLD_LIQ_BOUNCE') {
    if (idx < 5) return null;
    let high5 = 0;
    for (let k = idx - 5; k <= idx; k += 1) {
      if (bars[k].high > high5) high5 = bars[k].high;
    }
    if (high5 <= 0) return null;
    const drawdown = (high5 - bars[idx].close) / high5; // positive when pulled back
    const dailyRet = bars[idx - 1].close > 0 ? bars[idx].close / bars[idx - 1].close - 1 : 0;
    if (dailyRet <= -0.095) return -1; // A-B8 style penalty: avoid heavy limit-down knife
    const range = bars[idx].high - bars[idx].low;
    const closePos = range > 1e-6 ? (bars[idx].close - bars[idx].low) / range : 0.5;
    return drawdown * (0.6 + 0.8 * closePos);
  }
  return null;
}

interface ResearchBook {
  cash: number;
  lots: Map<string, { units: number; price: number }>;
}

function rebalanceAtOpen(book: ResearchBook, symbols: string[], quotes: Map<string, {
  open: number | null; buyable: boolean; sellable: boolean;
}>, buyCost: number, sellCost: number) {
  const blocked: string[] = [];
  let openingNav = book.cash;
  for (const [sym, lot] of book.lots) {
    lot.price = quotes.get(sym)?.open ?? lot.price;
    openingNav += lot.units * lot.price;
  }
  const budget = symbols.length ? openingNav / symbols.length : 0;
  let sold = 0;
  let bought = 0;
  for (const [sym, lot] of book.lots) {
    const desired = symbols.includes(sym) ? budget / lot.price : 0;
    const units = lot.units - desired;
    if (units <= 1e-12) continue;
    if (!quotes.get(sym)?.sellable) {
      blocked.push(sym + ' 卖出受限，继续持有');
      continue;
    }
    const amount = units * lot.price;
    sold += amount;
    book.cash += amount * (1 - sellCost);
    if (desired <= 0) book.lots.delete(sym);
    else lot.units = desired;
  }
  const requests: Array<{ symbol: string; amount: number; price: number }> = [];
  for (const symbol of symbols) {
    const quote = quotes.get(symbol);
    const lot = book.lots.get(symbol);
    const amount = budget - (lot ? lot.units * lot.price : 0);
    if (amount <= 1e-12) continue;
    if (!quote?.buyable || !quote.open) {
      blocked.push(symbol + ' 买入受限，保留现金');
      continue;
    }
    requests.push({ symbol, amount, price: quote.open });
  }
  const required = requests.reduce((sum, order) => sum + order.amount, 0) * (1 + buyCost);
  const scale = required > 0 ? Math.min(1, Math.max(0, book.cash) / required) : 0;
  for (const { symbol, amount, price } of requests) {
    const trade = amount * scale;
    if (trade <= 1e-12) continue;
    const units = (book.lots.get(symbol)?.units ?? 0) + trade / price;
    book.lots.set(symbol, { units, price });
    book.cash -= trade * (1 + buyCost);
    bought += trade;
  }
  book.cash = Math.max(0, book.cash);
  return { blocked, turnover: openingNav > 0 ? Math.max(bought, sold) / openingNav : 0 };
}

/** Research units, not executable share lots. Orders follow a frozen close signal at the next open. */
export function runPitFactorBacktest(
  barsBySymbol: Record<string, DailyBar[]>,
  financialsBySymbol: Record<string, FinancialStatementRecord[]>,
  config: FactorBacktestConfig,
): FactorBacktestResult {
  if (!Number.isSafeInteger(config.topHoldingsCount) || config.topHoldingsCount < 1 ||
      ![config.commissionRate, config.stampDutySellRate, config.slippageBps].every(v => Number.isFinite(v) && v >= 0) ||
      config.commissionRate + config.stampDutySellRate + config.slippageBps / 10000 >= 1) {
    throw new Error('回测持仓数或交易成本无效');
  }
  if (!Number.isSafeInteger(config.rebalancePeriodDays) || config.rebalancePeriodDays < 1) {
    throw new Error('A 股实行 T+1 交收制度，调仓持有期必须 >= 1 个交易日');
  }
  const symbols = Object.keys(barsBySymbol).sort();
  const history: Record<string, DailyBar[]> = {};
  if (symbols.length < 3) throw new Error('因子截面回测至少需要 3 只标的');

  // Build aligned date intersection / union index map
  const dateSet = new Set<string>();
  const barIndexMap = new Map<string, Map<string, number>>();
  for (const sym of symbols) {
    const sorted = [...barsBySymbol[sym]].sort((a, b) => a.date.localeCompare(b.date));
    history[sym] = sorted;
    const idxMap = new Map<string, number>();
    sorted.forEach((b, idx) => {
      if (idxMap.has(b.date)) throw new Error(sym + ' 的日线日期重复');
      idxMap.set(b.date, idx);
      dateSet.add(b.date);
    });
    barIndexMap.set(sym, idxMap);
  }

  const activeDates = Array.from(dateSet).sort();
  if (activeDates.length < 35) {
    throw new Error('日线交易日不足 35 日，请先同步更多日 K 线');
  }

  const warmup = 20;
  const startOffset = activeDates.findIndex((date, i) => i >= warmup && symbols.filter((symbol) => {
    const idx = barIndexMap.get(symbol)?.get(date);
    if (idx == null || idx < warmup || history[symbol][idx].close <= 0) return false;
    return Number.isFinite(computeFactorValueAtIndex(config.factorId, symbol, history[symbol], idx, financialsBySymbol[symbol] ?? []));
  }).length >= 3);
  if (startOffset === -1) throw new Error('有效调仓周期不足，至少需要三只在同日可计算因子的标的');
  const step = config.rebalancePeriodDays;
  const icList: number[] = [];
  const rankIcList: number[] = [];
  const periodReturnsNet: number[] = [];
  const turnovers: number[] = [];
  let netNav = 1.0;
  let grossNav = 1.0;
  let benchNav = 1.0;
  let peakNav = 1.0;
  let maxDrawdown = 0;
  const pitViolations = new Set<string>();
  if (!config.enforcePriceLimits) pitViolations.add('未启用涨跌停约束');

  const quantileBuckets: Array<{ sum: number; count: number }> = Array.from({ length: 5 }, () => ({
    sum: 0,
    count: 0,
  }));

  const navSeries: FactorNavPoint[] = [
    {
      date: activeDates[startOffset],
      strategyNetNav: 1,
      strategyGrossNav: 1,
      benchmarkNav: 1,
      turnoverPct: 0,
    },
  ];

  let rebalanceCount = 0;
  let eligiblePeriods = 0;
  let blockedCount = 0;
  const gross: ResearchBook = { cash: 1, lots: new Map() };
  const strategy: ResearchBook = { cash: 1, lots: new Map() };
  const benchmark: ResearchBook = { cash: 1, lots: new Map() };
  const buyCost = config.commissionRate + config.slippageBps / 10000;
  const sellCost = buyCost + config.stampDutySellRate;
  const barAt = (symbol: string, day: string) => {
    const index = barIndexMap.get(symbol)?.get(day);
    return index == null ? undefined : history[symbol][index];
  };
  const markBook = (book: ResearchBook, day: string) => {
    let value = book.cash;
    for (const [symbol, lot] of book.lots) {
      const close = barAt(symbol, day)?.close;
      if (close && close > 0 && Number.isFinite(close)) lot.price = close;
      else pitViolations.add(`${day} ${symbol} 收盘价缺失，沿用上次估值`);
      value += lot.units * lot.price;
    }
    return value;
  };
  for (let i = startOffset; i + step < activeDates.length; i += step) {
    const tDate = activeDates[i];
    const executionDate = activeDates[i+1];
    const nextDate = activeDates[i + step];
    const candidates: Array<{ symbol: string; factorScore: number }> = [];
    for (const symbol of symbols) {
      const index = barIndexMap.get(symbol)!.get(tDate);
      if (index == null || index < warmup) continue;
      const bars = history[symbol];
      if (!(bars[index].close > 0)) continue;
      const factorScore = computeFactorValueAtIndex(config.factorId, symbol, bars, index, financialsBySymbol[symbol] ?? []);
      if (factorScore !== null && Number.isFinite(factorScore)) candidates.push({ symbol, factorScore });
    }
    // Freeze rank and membership before looking at any price after the signal.
    candidates.sort((a, b) => b.factorScore - a.factorScore || a.symbol.localeCompare(b.symbol));
    const universe = candidates.length >= 3 ? candidates.map((c) => c.symbol) : [];
    const selected = universe.slice(0, config.topHoldingsCount);
    if (universe.length) eligiblePeriods++;
    const quotes = new Map<string, { open: number | null; buyable: boolean; sellable: boolean }>();
    for (const symbol of new Set([...universe, ...strategy.lots.keys(), ...gross.lots.keys(), ...benchmark.lots.keys()])) {
      const previous = barAt(symbol, activeDates[i-1]);
      const signal = barAt(symbol, tDate);
      const next = barAt(symbol, executionDate);
      const open = next && next.open > 0 && Number.isFinite(next.open) ? next.open : null;
      if (open === null || !previous?.close || !signal?.close) {
        pitViolations.add(`${executionDate} ${symbol} 缺开盘或参考价，暂停交易`);
        continue;
      }
      const threshold = getPriceLimitThreshold(symbol);
      const atSignal = signal.close / previous.close - 1;
      const atOpen = open / signal.close - 1;
      const canTrade = signal.volumeLots > 0 && next!.volumeLots > 0;
      quotes.set(symbol, {
        open,
        buyable: canTrade && (!config.enforcePriceLimits || Math.max(atSignal, atOpen) < threshold),
        sellable: canTrade && (!config.enforcePriceLimits || Math.min(atSignal, atOpen) > -threshold),
      });
    }
    const fills = universe.length
      ? rebalanceAtOpen(strategy, selected, quotes, buyCost, sellCost)
      : { blocked: ['有效截面不足，维持原持仓'], turnover: 0 };
    if (universe.length) {
      rebalanceAtOpen(gross, selected, quotes, 0, 0);
      rebalanceAtOpen(benchmark, universe, quotes, buyCost, sellCost);
    }
    if (universe.length) blockedCount += fills.blocked.length;
    turnovers.push(fills.turnover);
    // Future labels are used only for IC and mark-to-market after the orders are frozen.
    const labels = candidates.flatMap(({symbol, factorScore}) => {
      const open = quotes.get(symbol)?.open;
      const end = barAt(symbol, nextDate)?.close;
      if (!end || end <= 0) pitViolations.add(`${nextDate} ${symbol} 缺期末价，标签不完整`);
      return open && end && end > 0 ? [{factorScore, fwdRet: end / open - 1}] : [];
    });
    if (labels.length >= 3) {
      const xs = labels.map((c) => c.factorScore);
      const ys = labels.map((c) => c.fwdRet);
      icList.push(pearsonCorrelation(xs, ys));
      rankIcList.push(spearmanRankCorrelation(xs, ys));
      labels.reverse().forEach((c, rankIndex) => {
        const q = Math.round(rankIndex * 4 / (labels.length - 1));
        quantileBuckets[q].sum += c.fwdRet;
        quantileBuckets[q].count++;
      });
    }
    const previousNav = netNav;
    for (let day = i + 1; day <= i + step; day++) {
      netNav = markBook(strategy, activeDates[day]);
      grossNav = markBook(gross, activeDates[day]);
      benchNav = markBook(benchmark, activeDates[day]);
      peakNav = Math.max(peakNav, netNav);
      maxDrawdown = Math.max(maxDrawdown, (peakNav - netNav) / peakNav);
    }
    periodReturnsNet.push(previousNav > 0 ? netNav / previousNav - 1 : 0);
    rebalanceCount++;
    navSeries.push({
      date: nextDate, signalDate: tDate, executionDate, selected,
      held: [...strategy.lots.keys()], blocked: fills.blocked,
      cashPct: netNav > 0 ? Number((100 * strategy.cash / netNav).toFixed(2)) : 0,
      strategyNetNav: Number(netNav.toFixed(4)),
      strategyGrossNav: Number(grossNav.toFixed(4)),
      benchmarkNav: Number(benchNav.toFixed(4)),
      turnoverPct: Number((fills.turnover * 100).toFixed(1)),
    });
  }

  if (eligiblePeriods === 0) {
    throw new Error('有效调仓周期不足，未能形成可信回测序列');
  }

  const totalTradingDays = rebalanceCount * step;
  const annScale = 252 / Math.max(1, totalTradingDays);
  const annualizedReturnPct = Number(((Math.pow(Math.max(0.01, netNav), annScale) - 1) * 100).toFixed(2));
  const grossAnnualizedReturnPct = Number(
    ((Math.pow(Math.max(0.01, grossNav), annScale) - 1) * 100).toFixed(2),
  );
  const benchmarkAnnualReturnPct = Number(
    ((Math.pow(Math.max(0.01, benchNav), annScale) - 1) * 100).toFixed(2),
  );

  const icMean = Number(
    (icList.reduce((a, b) => a + b, 0) / Math.max(1, icList.length)).toFixed(4),
  );
  const rankIcMean = Number(
    (rankIcList.reduce((a, b) => a + b, 0) / Math.max(1, rankIcList.length)).toFixed(4),
  );
  const icStd = Math.sqrt(
    icList.reduce((a, x) => a + (x - icMean) ** 2, 0) / Math.max(1, icList.length),
  );
  const icIr = Number((icStd > 1e-6 ? icMean / icStd : 0).toFixed(3));

  const meanPeriod = periodReturnsNet.reduce((a, b) => a + b, 0) / periodReturnsNet.length;
  const stdPeriod = Math.sqrt(
    periodReturnsNet.reduce((a, x) => a + (x - meanPeriod) ** 2, 0) / periodReturnsNet.length,
  );
  const sharpeRatio = Number(
    (stdPeriod > 1e-6 ? (meanPeriod / stdPeriod) * Math.sqrt(252 / step) : 0).toFixed(2),
  );

  const factorMeta = FACTOR_CATALOG.find((f) => f.id === config.factorId);
  const quantileStats: FactorQuantileStat[] = quantileBuckets.map((b, idx) => ({
    quantile: `Q${idx + 1}`,
    avgPeriodReturnPct: b.count > 0 ? Number(((b.sum / b.count) * 100).toFixed(2)) : 0,
    sampleCount: b.count,
  }));

  return {
    factorId: config.factorId,
    factorName: factorMeta?.name ?? config.factorId,
    universeSize: symbols.length,
    barPeriodStart: navSeries[0].date,
    barPeriodEnd: navSeries[navSeries.length - 1].date,
    rebalanceCount,
    icMean,
    rankIcMean,
    icIr,
    annualizedReturnPct,
    benchmarkAnnualReturnPct,
    excessReturnPct: Number((annualizedReturnPct - benchmarkAnnualReturnPct).toFixed(2)),
    grossAnnualizedReturnPct,
    maxDrawdownPct: Number((maxDrawdown * 100).toFixed(2)),
    sharpeRatio,
    avgTurnoverPct: Number(
      ((turnovers.reduce((a, b) => a + b, 0) / Math.max(1, turnovers.length)) * 100).toFixed(1),
    ),
    totalCostDragPct: Number((grossAnnualizedReturnPct - annualizedReturnPct).toFixed(2)),
    pitAuditPassed: pitViolations.size === 0,
    pitAuditDetails: [
      `收盘选股，次日开盘试算。有效选股 ${eligiblePeriods} / ${rebalanceCount} 期，弃权 ${rebalanceCount - eligiblePeriods} 期，受阻 ${blockedCount} 笔`,
      `首个有效截面前 ${startOffset} 个交易日未计入收益`,
      '按样本日线及披露日期重建，未验证历史成分和复权版本',
      ...[...pitViolations].slice(0, 6),
    ].join('。'),
    quantileStats,
    navSeries,
  };
}

/**
 * Real-Market Actionable Quant Screener bridging MarketSectorStructureSnapshot (dual-feedback + 4-tier hotspot
 * + arbitrage chains + asking oversold scorecard) directly into Quant Backtest, DCF Valuation, and HRP Optimizer.
 */
export function runLiveMarketQuantScreener(params: {
  snapshot: MarketSectorStructureSnapshot | null;
  requestedMode?: QuantLiveScreenerMode | null;
  dailyBasicBySymbol: Record<string, StockDailyBasicMetrics>;
  localBarSymbols: ReadonlySet<string>;
  localFinancialSymbols: ReadonlySet<string>;
}): QuantLiveScreenerReport {
  const { snapshot, dailyBasicBySymbol, localBarSymbols, localFinancialSymbols } = params;

  if (!snapshot || snapshot.allSectors.length === 0) {
    return {
      tradeDate: 'UNAVAILABLE',
      universeCount: 0,
      marketStage: '数据待同步',
      recommendedStrategyMode: '数据待同步',
      suggestedPositionBandPct: [0, 0],
      singleStockCapPct: 15,
      recommendedCashFloorPct: 50,
      activeMode: params.requestedMode ?? 'MAINSTREAM_MOMENTUM',
      regimeGuidance: '请先在「大盘与板块」点击「同步大盘与全板块」拉取最新 5 日全市场实盘，再使用动态选股与策略池联动。',
      candidates: [],
      poolPresets: [],
      syncedAt: null,
    };
  }

  const strategy = snapshot.adaptiveStrategy;
  const marketStage = strategy?.stage ?? '结构轮动分歧期';
  const suggestedPositionBandPct: [number, number] = strategy?.suggestedPositionBandPct ?? [30, 50];
  const singleStockCapPct = strategy?.singleStockCapPct ?? 15;
  const recommendedCashFloorPct = Math.max(10, Math.min(90, 100 - suggestedPositionBandPct[1]));

  // Auto-select default mode matching today's real dual-feedback weather if user did not override
  const autoMode: QuantLiveScreenerMode =
    strategy?.recommendedMode === '超跌反抽试错'
      ? 'OVERSOLD_BOUNCE'
      : strategy?.recommendedMode === '控仓防御观望'
        ? 'VALUE_QUALITY_LOWVOL'
        : snapshot.dualFeedback?.chasingLoopState === '赚钱效应扩散'
          ? 'MAINSTREAM_MOMENTUM'
          : 'LOW_POS_ARBITRAGE';

  const activeMode = params.requestedMode ?? autoMode;

  const dedupMap = new Map<string, QuantScreenerCandidate>();
  const upsertCand = (c: QuantScreenerCandidate) => {
    const existing = dedupMap.get(c.symbol);
    if (!existing || c.compositeScore > existing.compositeScore) {
      dedupMap.set(c.symbol, c);
    }
  };

  // Pool 1: Mainstream & Sub-Mainstream Momentum Leaders (excluding R-X9 one-word channel traps)
  const mainstreamSymbols: string[] = [];
  const lowPosArbSymbols: string[] = [];
  const oversoldSymbols: string[] = [];
  const valueDefSymbols: string[] = [];

  const mainstreamSectors = snapshot.allSectors.filter(
    (s) => s.tierLevel === '主流' || s.tierLevel === '次主流',
  );
  const candidateSectors =
    mainstreamSectors.length > 0 ? mainstreamSectors : snapshot.leadingSectors.slice(0, 12);

  for (const sec of candidateSectors) {
    for (const g of sec.topGainers) {
      const basic = dailyBasicBySymbol[g.symbol];
      if (g.name.includes('ST') || g.turnoverCny < 8e7) continue;
      if (!g.isOneWordLimitUp && mainstreamSymbols.length < 8) {
        mainstreamSymbols.push(g.symbol);
      }

      if (activeMode === 'MAINSTREAM_MOMENTUM') {
        let score = sec.tierLevel === '主流' ? 68 : 60;
        if (!g.isOneWordLimitUp) score += 10;
        else score -= 22;
        if (g.volExpansionRatio !== null && g.volExpansionRatio >= 1.3 && g.volExpansionRatio <= 3.2) {
          score += 10;
        }
        if (g.turnoverCny >= 5e8) score += 6;
        if (g.consecutiveLimitUps >= 2 && !g.isOneWordLimitUp) score += 6;
        upsertCand({
          symbol: g.symbol,
          name: g.name,
          industry: sec.industry,
          sectorTier: sec.tierLevel ?? '未分级',
          sectorRegimeState: sec.regimeState,
          close: g.close,
          pctChg: g.pctChg,
          threeDayPctChg: g.threeDayPctChg,
          fiveDayPctChg: g.fiveDayPctChg,
          drawdownFrom5dHighPct: g.drawdownFrom5dHighPct ?? null,
          turnoverCny: g.turnoverCny,
          turnoverRatePct: g.turnoverRatePct ?? basic?.turnoverRatePct ?? null,
          volExpansionRatio: g.volExpansionRatio,
          peTtm: basic?.peTtm ?? null,
          pb: basic?.pb ?? null,
          compositeScore: Math.max(15, Math.min(98, Math.round(score))),
          strategyFitTag: g.isOneWordLimitUp ? '一字通道慎追(R-X9)' : g.stateTag,
          actionTrigger: g.isOneWordLimitUp
            ? '勿盲目排板，待放量换手开板回封再评估'
            : '关注次日分歧回踩 MA5/分时均线承接，跌破前低止损',
          riskTag: g.isOneWordLimitUp
            ? 'R-X9 通道垄断失效风险'
            : snapshot.dualFeedback?.strongStockCatchDownRisk
              ? 'R-O4 大盘补跌预警期严控仓位'
              : null,
          inLocalBars: localBarSymbols.has(g.symbol),
          inLocalFinancials: localFinancialSymbols.has(g.symbol),
        });
      }
    }

    // Pool 2: Intra-sector Low-Position Arbitrage Peers (R-C5 / R-C6)
    if (sec.arbitrageChain) {
      for (const peer of sec.arbitrageChain.lowPositionPeers) {
        if (lowPosArbSymbols.length < 8 && !lowPosArbSymbols.includes(peer.symbol)) {
          lowPosArbSymbols.push(peer.symbol);
        }
        if (activeMode === 'LOW_POS_ARBITRAGE') {
          const basic = dailyBasicBySymbol[peer.symbol];
          const move = sec.topGainers.find((g) => g.symbol === peer.symbol);
          let score = sec.tierLevel === '主流' ? 74 : 66;
          if (peer.volExpansionRatio !== null && peer.volExpansionRatio >= 1.5) score += 10;
          if (peer.turnoverCny >= 3e8) score += 6;
          if (peer.pctChg >= 1.5 && peer.pctChg <= 5.5) score += 6;
          upsertCand({
            symbol: peer.symbol,
            name: peer.name,
            industry: sec.industry,
            sectorTier: sec.tierLevel ?? '未分级',
            sectorRegimeState: sec.regimeState,
            close: move?.close ?? 0,
            pctChg: peer.pctChg,
            threeDayPctChg: peer.threeDayPctChg,
            fiveDayPctChg: move?.fiveDayPctChg ?? null,
            drawdownFrom5dHighPct: move?.drawdownFrom5dHighPct ?? null,
            turnoverCny: peer.turnoverCny,
            turnoverRatePct: move?.turnoverRatePct ?? basic?.turnoverRatePct ?? null,
            volExpansionRatio: peer.volExpansionRatio,
            peTtm: basic?.peTtm ?? null,
            pb: basic?.pb ?? null,
            compositeScore: Math.max(20, Math.min(96, Math.round(score))),
            strategyFitTag: sec.arbitrageChain.anchorLeader
              ? `锚定龙头:${sec.arbitrageChain.anchorLeader.name}`
              : '同板块低位套利(R-C5)',
            actionTrigger: sec.arbitrageChain.anchorLeader
              ? `盯住板块锚「${sec.arbitrageChain.anchorLeader.name}」溢价，未涨停放量首动潜伏`
              : '板块保持正反馈时，关注未涨停放量首动低位标的',
            riskTag: sec.arbitrageChain.anchorLeader?.isOneWordTrap
              ? '前排一字板若炸板则同板块套利逻辑失效'
              : null,
            inLocalBars: localBarSymbols.has(peer.symbol),
            inLocalFinancials: localFinancialSymbols.has(peer.symbol),
          });
        }
      }
    }
  }

  // Pool 3: asking Oversold Popular Stock Bounce Candidates (with A-B8 veto)
  for (const ov of snapshot.oversoldBounceCandidates ?? []) {
    if (!ov.rejectedByHeavyLimitDown && oversoldSymbols.length < 8) {
      oversoldSymbols.push(ov.symbol);
    }
    if (activeMode === 'OVERSOLD_BOUNCE') {
      const basic = dailyBasicBySymbol[ov.symbol];
      const sec = snapshot.allSectors.find((s) => s.industry === ov.industry);
      upsertCand({
        symbol: ov.symbol,
        name: ov.name,
        industry: ov.industry,
        sectorTier: sec?.tierLevel ?? '未分级',
        sectorRegimeState: sec?.regimeState ?? '超跌观察',
        close: ov.close,
        pctChg: ov.pctChg,
        threeDayPctChg: null,
        fiveDayPctChg: ov.fiveDayPctChg,
        drawdownFrom5dHighPct: ov.drawdownFrom5dHighPct,
        turnoverCny: ov.turnoverCny,
        turnoverRatePct: ov.turnoverRatePct ?? basic?.turnoverRatePct ?? null,
        volExpansionRatio: ov.volExpansionRatio,
        peTtm: basic?.peTtm ?? null,
        pb: basic?.pb ?? null,
        compositeScore: ov.bounceScore,
        strategyFitTag: ov.rejectedByHeavyLimitDown ? 'A-B8巨量跌停压顶·规避' : 'asking急跌反抽观察',
        actionTrigger: ov.rejectedByHeavyLimitDown
          ? '严禁接飞刀：上方巨量跌停筹码如泰山压顶'
          : '等待次日缩量企稳或放量阳包阴，严守 3–5 日短打时效窗',
        riskTag: ov.rejectedByHeavyLimitDown
          ? 'A-B8 硬性规避'
          : `单票上限 ≤${singleStockCapPct}% · 先核验无业绩/立案雷`,
        inLocalBars: localBarSymbols.has(ov.symbol),
        inLocalFinancials: localFinancialSymbols.has(ov.symbol),
      });
    }
  }

  // Pool 4: Value / Quality / Defensive High-Liquidity Stocks (PE < 28, PB < 4.5, steady turnover)
  const allSampleMoves = snapshot.allSectors.flatMap((sec) =>
    [...sec.topGainers, ...sec.topLosers].map((m) => ({ sec, move: m })),
  );
  for (const { sec, move } of allSampleMoves) {
    const basic = dailyBasicBySymbol[move.symbol];
    if (move.name.includes('ST') || move.turnoverCny < 2e8) continue;
    const pe = basic?.peTtm ?? null;
    const pb = basic?.pb ?? null;
    const isReasonableVal = pe !== null && pe > 0 && pe <= 28 && (pb === null || pb <= 4.5);
    const isSteady = Math.abs(move.pctChg) <= 5.5 && !move.isLimitDown;
    if (isReasonableVal && isSteady && valueDefSymbols.length < 8 && !valueDefSymbols.includes(move.symbol)) {
      valueDefSymbols.push(move.symbol);
    }
    if (activeMode === 'VALUE_QUALITY_LOWVOL' && (isReasonableVal || move.turnoverCny >= 8e8) && isSteady) {
      let score = 55;
      if (pe !== null && pe > 0 && pe <= 18) score += 16;
      else if (pe !== null && pe > 0 && pe <= 28) score += 10;
      if (pb !== null && pb > 0 && pb <= 2.5) score += 10;
      if (sec.tierLevel === '主流' || sec.tierLevel === '次主流') score += 10;
      else if (sec.tierLevel === '退潮观察') score -= 12;
      if (move.turnoverCny >= 8e8) score += 6;
      upsertCand({
        symbol: move.symbol,
        name: move.name,
        industry: sec.industry,
        sectorTier: sec.tierLevel ?? '未分级',
        sectorRegimeState: sec.regimeState,
        close: move.close,
        pctChg: move.pctChg,
        threeDayPctChg: move.threeDayPctChg,
        fiveDayPctChg: move.fiveDayPctChg,
        drawdownFrom5dHighPct: move.drawdownFrom5dHighPct ?? null,
        turnoverCny: move.turnoverCny,
        turnoverRatePct: move.turnoverRatePct ?? basic?.turnoverRatePct ?? null,
        volExpansionRatio: move.volExpansionRatio,
        peTtm: pe,
        pb,
        compositeScore: Math.max(20, Math.min(95, Math.round(score))),
        strategyFitTag: pe !== null ? `低估防御 PE ${pe.toFixed(1)}x` : '高流动性大票防御',
        actionTrigger: '适合在弱势/分歧期做低波底仓与三表 DCF 安全边际核验',
        riskTag: sec.tierLevel === '退潮观察' ? '所属行业偏弱，防价值陷阱需等右侧' : null,
        inLocalBars: localBarSymbols.has(move.symbol),
        inLocalFinancials: localFinancialSymbols.has(move.symbol),
      });
    }
  }

  const candidates = Array.from(dedupMap.values())
    .sort((a, b) => b.compositeScore - a.compositeScore || b.turnoverCny - a.turnoverCny)
    .slice(0, 20);

  const poolPresets: QuantScreenerPoolPreset[] = [];
  if (mainstreamSymbols.length >= 3) {
    poolPresets.push({
      id: 'mainstream_leaders',
      label: `今日主流主线池 (${mainstreamSymbols.length}只)`,
      description: '来自今日「主流/次主流」板块高换手真龙（自动剔除一字通道与ST）',
      symbols: mainstreamSymbols,
      recommendedFactorId: 'VOL_PRICE_BREAKOUT',
    });
  }
  if (lowPosArbSymbols.length >= 3) {
    poolPresets.push({
      id: 'low_pos_arb',
      label: `同板块低位套利池 (${lowPosArbSymbols.length}只)`,
      description: '依托 R-C5/C6 龙头溢价锚筛选的同板块未涨停放量低位标的',
      symbols: lowPosArbSymbols,
      recommendedFactorId: 'VOL_PRICE_BREAKOUT',
    });
  }
  if (oversoldSymbols.length >= 3) {
    poolPresets.push({
      id: 'oversold_bounce',
      label: `人气超跌反抽池 (${oversoldSymbols.length}只)`,
      description: 'asking 战法 A 四因子筛选（已剔除 ST、一字跌停与 A-B8 巨量跌停压顶）',
      symbols: oversoldSymbols,
      recommendedFactorId: 'OVERSOLD_LIQ_BOUNCE',
    });
  }
  if (valueDefSymbols.length >= 3) {
    poolPresets.push({
      id: 'value_defensive',
      label: `低估低波防御池 (${valueDefSymbols.length}只)`,
      description: 'PE≤28 / 高流动性稳健标的，适配弱势防守与 HRP 风险平价配置',
      symbols: valueDefSymbols,
      recommendedFactorId: 'LOW_VOL_20D',
    });
  }

  const regimeGuidance = strategy
    ? `当前大盘阶段「${strategy.stage}」→ 系统推荐主模式「${strategy.recommendedMode}」，参考总仓带 ${suggestedPositionBandPct[0]}%–${suggestedPositionBandPct[1]}%（建议组合优化最低现金缓冲 ≥${recommendedCashFloorPct}%，单票上限 ≤${singleStockCapPct}%）。${strategy.modeExclusionRule}`
    : '已接入真实全市场行情池，可直接一键导入因子回测或组合优化器验证。';

  return {
    tradeDate: snapshot.tradeDate,
    universeCount: snapshot.marketBreadth.universeCount,
    marketStage,
    recommendedStrategyMode: strategy?.recommendedMode ?? '常规观察',
    suggestedPositionBandPct,
    singleStockCapPct,
    recommendedCashFloorPct,
    activeMode,
    regimeGuidance,
    candidates,
    poolPresets,
    syncedAt: snapshot.syncedAt,
  };
}

