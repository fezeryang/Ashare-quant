import type {
  AnomalySignalTag,
  CachedMarketBreadthSummary,
  DailyBar,
  LatencyBenchmarkReport,
  MarketAnomalyItem,
  OptimizerAssetWeight,
  PortfolioOptimizationModelResult,
  PortfolioOptimizationReport,
  PortfolioOptimizerMethod,
  WatchlistInstrument,
} from '../domain/types.ts';

/**
 * Project non-negative weights onto bounded simplex:
 *   sum(w_i) = 1, 0 <= w_i <= maxCap
 */
export function projectBoundedSimplex(rawWeights: readonly number[], maxCap = 1): number[] {
  const n = rawWeights.length;
  if (n === 0) return [];
  if (!Number.isFinite(maxCap) || maxCap * n < 1 - 1e-12) {
    throw new Error('资产数量不足以在单票上限内分配全部权重');
  }
  const cap = Math.min(1, maxCap);

  const w = rawWeights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  let sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 1e-12) {
    return new Array<number>(n).fill(1 / n);
  }
  for (let i = 0; i < n; i++) w[i] /= sum;

  // Iterative water-filling cap enforcement
  const fixed = new Array<boolean>(n).fill(false);
  let remainingMass = 1.0;
  for (let iter = 0; iter < n + 2; iter++) {
    let anyCapped = false;
    let freeSum = 0;
    for (let i = 0; i < n; i++) {
      if (!fixed[i]) freeSum += w[i];
    }
    if (freeSum <= 1e-12) {
      const count = fixed.filter((locked) => !locked).length;
      if (count) for (let i = 0; i < n; i++) if (!fixed[i]) w[i] = remainingMass / count;
      break;
    }

    for (let i = 0; i < n; i++) {
      if (!fixed[i]) {
        w[i] = (w[i] / freeSum) * remainingMass;
      }
    }
    for (let i = 0; i < n; i++) {
      if (!fixed[i] && w[i] > cap + 1e-9) {
        w[i] = cap;
        fixed[i] = true;
        remainingMass -= cap;
        anyCapped = true;
      }
    }
    if (!anyCapped) break;
  }

  sum = w.reduce((a, b) => a + b, 0);
  return sum > 1e-12 ? w.map((x) => x / sum) : new Array<number>(n).fill(1 / n);
}

/**
 * Compute daily simple return matrix aligned across common trade dates.
 */
export function buildAlignedReturnSeries(
  barsBySymbol: Record<string, DailyBar[]>,
  symbolsInput: readonly string[],
): {
  symbols: string[];
  returnDates: string[];
  returnsMatrix: number[][]; // [assetIdx][dayIdx]
} {
  const symbols = [...new Set(symbolsInput)].filter((s) => (barsBySymbol[s]?.length ?? 0) >= 15);
  if (symbols.length < 2) {
    throw new Error(`组合优化至少需要 2 只包含 15 根以上日线的标的（当前有效: ${symbols.length}）`);
  }

  const priceMaps = symbols.map((sym) => {
    const map = new Map<string, number>();
    const sorted = [...barsBySymbol[sym]].sort((a, b) => a.date.localeCompare(b.date));
    for (const bar of sorted) {
      if (bar.close > 0) map.set(bar.date, bar.close);
    }
    return map;
  });

  // Common trading date intersection
  const firstDates = Array.from(priceMaps[0].keys()).sort();
  const commonDates = firstDates.filter((d) => priceMaps.every((m) => m.has(d)));
  if (commonDates.length < 15) {
    throw new Error(`多标的公共对齐交易日仅 ${commonDates.length} 天（至少需要 15 天），请先同步日线行情`);
  }

  const returnDates = commonDates.slice(1);
  const returnsMatrix: number[][] = symbols.map((_, assetIdx) => {
    const map = priceMaps[assetIdx];
    const series: number[] = [];
    for (let t = 1; t < commonDates.length; t++) {
      const pPrev = map.get(commonDates[t - 1])!;
      const pCurr = map.get(commonDates[t])!;
      series.push(pPrev > 0 ? pCurr / pPrev - 1 : 0);
    }
    return series;
  });

  return { symbols, returnDates, returnsMatrix };
}

export function computeDailyCovarianceAndCorrelation(returnsMatrix: readonly number[][]): {
  means: number[];
  cov: number[][];
  corr: number[][];
  dailyStds: number[];
} {
  const n = returnsMatrix.length;
  const T = returnsMatrix[0]?.length ?? 0;
  const means = returnsMatrix.map((s) => (T > 0 ? s.reduce((a, b) => a + b, 0) / T : 0));

  const cov: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const corr: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));

  const denom = Math.max(1, T - 1);
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      let sumProd = 0;
      for (let t = 0; t < T; t++) {
        sumProd += (returnsMatrix[i][t] - means[i]) * (returnsMatrix[j][t] - means[j]);
      }
      const c = sumProd / denom;
      cov[i][j] = c;
      cov[j][i] = c;
    }
  }

  const dailyStds = cov.map((row, idx) => Math.sqrt(Math.max(1e-12, row[idx])));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      corr[i][j] = i === j ? 1 : Math.max(-1, Math.min(1, cov[i][j] / (dailyStds[i] * dailyStds[j])));
    }
  }

  return { means, cov, corr, dailyStds };
}

/**
 * Single-linkage hierarchical clustering + quasi-diagonalization ordering (Lopez de Prado HRP).
 */
function getHrpQuasiDiagOrder(corr: readonly number[][]): number[] {
  const n = corr.length;
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);

  // Distance matrix d_ij = sqrt(0.5 * (1 - corr_ij))
  const dist: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 0 : Math.sqrt(Math.max(0, 0.5 * (1 - corr[i][j]))))),
  );

  interface Cluster {
    members: number[];
  }
  const clusters: Cluster[] = Array.from({ length: n }, (_, i) => ({ members: [i] }));

  while (clusters.length > 1) {
    let bestI = 0;
    let bestJ = 1;
    let bestDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        // Single linkage: min distance between members of cluster i and cluster j
        let minD = Number.POSITIVE_INFINITY;
        for (const a of clusters[i].members) {
          for (const b of clusters[j].members) {
            if (dist[a][b] < minD) minD = dist[a][b];
          }
        }
        if (minD < bestDist) {
          bestDist = minD;
          bestI = i;
          bestJ = j;
        }
      }
    }

    const merged: Cluster = {
      members: [...clusters[bestI].members, ...clusters[bestJ].members],
    };
    clusters.splice(bestJ, 1);
    clusters.splice(bestI, 1);
    clusters.push(merged);
  }

  return clusters[0].members;
}

function getClusterVariance(cov: readonly number[][], indices: readonly number[]): number {
  if (indices.length === 1) {
    return Math.max(1e-12, cov[indices[0]][indices[0]]);
  }
  const invVars = indices.map((idx) => 1 / Math.max(1e-12, cov[idx][idx]));
  const invSum = invVars.reduce((a, b) => a + b, 0);
  const w = invVars.map((v) => v / invSum);

  let quad = 0;
  for (let a = 0; a < indices.length; a++) {
    for (let b = 0; b < indices.length; b++) {
      quad += w[a] * cov[indices[a]][indices[b]] * w[b];
    }
  }
  return Math.max(1e-12, quad);
}

/**
 * Pure Hierarchical Risk Parity (HRP) recursive bisection optimizer.
 */
export function computeHrpWeights(cov: readonly number[][], corr: readonly number[][]): number[] {
  const n = cov.length;
  const order = getHrpQuasiDiagOrder(corr);
  const weights = new Array<number>(n).fill(1.0);

  const stack: number[][] = [order];
  while (stack.length > 0) {
    const items = stack.pop()!;
    if (items.length <= 1) continue;
    const mid = Math.floor(items.length / 2);
    const left = items.slice(0, mid);
    const right = items.slice(mid);

    const varLeft = getClusterVariance(cov, left);
    const varRight = getClusterVariance(cov, right);
    const alpha = 1 - varLeft / Math.max(1e-12, varLeft + varRight);

    for (const idx of left) weights[idx] *= alpha;
    for (const idx of right) weights[idx] *= 1 - alpha;

    if (left.length > 1) stack.push(left);
    if (right.length > 1) stack.push(right);
  }

  const sum = weights.reduce((a, b) => a + b, 0);
  return sum > 1e-12 ? weights.map((w) => w / sum) : new Array<number>(n).fill(1 / n);
}

/**
 * Projected gradient minimum-variance optimizer with L2 ridge and upper single-weight cap.
 */
export function computeMinVarianceWeights(
  cov: readonly number[][],
  maxCap: number,
): number[] {
  const n = cov.length;
  let w = new Array<number>(n).fill(1 / n);
  const avgDiag =
    cov.reduce((acc, row, i) => acc + row[i], 0) / Math.max(1, n);
  const stepSize = avgDiag > 1e-10 ? 0.25 / (avgDiag * n) : 10;

  for (let iter = 0; iter < 250; iter++) {
    const grad = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < n; j++) {
        sum += cov[i][j] * w[j];
      }
      grad[i] = 2 * sum + 1e-5 * w[i];
    }
    const candidate = w.map((wi, i) => wi - stepSize * grad[i]);
    w = projectBoundedSimplex(candidate, maxCap);
  }

  return w;
}

export function evaluatePortfolioMethod(params: {
  method: PortfolioOptimizerMethod;
  label: string;
  equityWeights: readonly number[]; // sum to 1 (within equity sleeve)
  equityScale: number; // e.g. 0.90 if 10% cash buffer
  symbols: readonly string[];
  namesMap: Record<string, string>;
  returnsMatrix: readonly number[][];
  cov: readonly number[][];
  dailyStds: readonly number[];
}): PortfolioOptimizationModelResult {
  const {
    method,
    label,
    equityWeights,
    equityScale,
    symbols,
    namesMap,
    returnsMatrix,
    cov,
    dailyStds,
  } = params;

  const n = symbols.length;
  const T = returnsMatrix[0]?.length ?? 0;

  // Realized portfolio return series scaled by (1 - cashBuffer)
  const portRets: number[] = [];
  for (let t = 0; t < T; t++) {
    let r = 0;
    for (let i = 0; i < n; i++) {
      r += equityWeights[i] * equityScale * returnsMatrix[i][t];
    }
    portRets.push(r);
  }

  const meanDaily = T > 0 ? portRets.reduce((a, b) => a + b, 0) / T : 0;
  const varDaily =
    T > 1
      ? portRets.reduce((acc, r) => acc + (r - meanDaily) ** 2, 0) / (T - 1)
      : 0;
  const stdDaily = Math.sqrt(Math.max(0, varDaily));

  const annualReturnPct = Number((meanDaily * 252 * 100).toFixed(2));
  const annualVolPct = Number((stdDaily * Math.sqrt(252) * 100).toFixed(2));
  const riskFreeAnnual = 0.015;
  const sharpeRatio =
    annualVolPct > 0.01
      ? Number(((annualReturnPct / 100 - riskFreeAnnual) / (annualVolPct / 100)).toFixed(2))
      : 0;

  const downsideSq =
    T > 0
      ? portRets.reduce((acc, r) => acc + (r < 0 ? r * r : 0), 0) / T
      : 0;
  const downsideAnnual = Math.sqrt(downsideSq * 252);
  const sortinoRatio =
    downsideAnnual > 1e-4
      ? Number(((annualReturnPct / 100 - riskFreeAnnual) / downsideAnnual).toFixed(2))
      : 0;

  // Max drawdown
  let nav = 1.0;
  let peak = 1.0;
  let maxDd = 0;
  for (const r of portRets) {
    nav *= 1 + r;
    if (nav > peak) peak = nav;
    const dd = (peak - nav) / peak;
    if (dd > maxDd) maxDd = dd;
  }

  // Historical 95% VaR & CVaR (positive numbers representing daily tail loss %)
  const sortedRets = [...portRets].sort((a, b) => a - b);
  const tailCount = Math.max(1, Math.floor(sortedRets.length * 0.05));
  const varRaw = -sortedRets[tailCount - 1];
  const cvarRaw =
    -sortedRets.slice(0, tailCount).reduce((a, b) => a + b, 0) / tailCount;

  // Marginal risk contribution within equity sleeve
  let sleeveVar = 0;
  const marginal = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = 0; j < n; j++) {
      m += cov[i][j] * equityWeights[j];
    }
    marginal[i] = m;
    sleeveVar += equityWeights[i] * m;
  }
  const sleeveVol = Math.sqrt(Math.max(1e-12, sleeveVar));
  const weightedAvgVol = equityWeights.reduce((acc, wi, i) => acc + wi * dailyStds[i], 0);
  const diversificationRatio =
    sleeveVol > 1e-9 ? Number((weightedAvgVol / sleeveVol).toFixed(2)) : 1;

  const weights: OptimizerAssetWeight[] = symbols.map((sym, i) => ({
    symbol: sym,
    name: namesMap[sym] || sym,
    targetWeightPct: Number((equityWeights[i] * equityScale * 100).toFixed(2)),
    annualVolPct: Number((dailyStds[i] * Math.sqrt(252) * 100).toFixed(2)),
    riskContributionPct:
      sleeveVar > 1e-12
        ? Number((((equityWeights[i] * marginal[i]) / sleeveVar) * 100).toFixed(2))
        : Number((100 / n).toFixed(2)),
  }));

  const maxSingleWeightPct = weights.reduce((mx, w) => Math.max(mx, w.targetWeightPct), 0);

  return {
    method,
    label,
    annualReturnPct,
    annualVolPct,
    sharpeRatio,
    sortinoRatio,
    maxDrawdownPct: Number((maxDd * 100).toFixed(2)),
    var95DailyPct: Number((Math.max(0, varRaw) * 100).toFixed(2)),
    cvar95DailyPct: Number((Math.max(0, Math.max(varRaw, cvarRaw)) * 100).toFixed(2)),
    diversificationRatio,
    maxSingleWeightPct: Number(maxSingleWeightPct.toFixed(2)),
    weights,
  };
}

// Allocate whole basis points before computing returns so saved and reported weights agree.
function settleWeights(weights: number[], totalBps: number, capBps: number): number[] {
  const raw = weights.map((w) => w * totalBps);
  const bps = raw.map((w) => Math.min(capBps, Math.floor(w)));
  const order = raw.map((w, i) => ({ i, remainder: w - bps[i] }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  let left = totalBps - bps.reduce((sum, w) => sum + w, 0);
  for (const { i } of order) {
    if (left > 0 && bps[i] < capBps) { bps[i]++; left--; }
  }
  if (left !== 0) throw new Error('权重舍入后无法满足现金与单票约束');
  return bps.map((w) => w / totalBps);
}

export function runMultiModelPortfolioOptimization(params: {
  barsBySymbol: Record<string, DailyBar[]>;
  namesMap: Record<string, string>;
  symbols: readonly string[];
  cashBufferPct?: number;
  maxSingleWeightPct?: number;
}): PortfolioOptimizationReport {
  const cashFloor = params.cashBufferPct ?? 10;
  const maxTotalWeightCapPct = params.maxSingleWeightPct ?? 35;
  if (!Number.isFinite(cashFloor) || cashFloor < 0 || cashFloor > 95 ||
      !Number.isFinite(maxTotalWeightCapPct) || maxTotalWeightCapPct < 1 || maxTotalWeightCapPct > 100) {
    throw new Error('最低现金比例须在 0–95%，单票上限须在 1–100%');
  }

  const { symbols, returnDates, returnsMatrix } = buildAlignedReturnSeries(
    params.barsBySymbol,
    params.symbols,
  );
  const { cov, corr, dailyStds } = computeDailyCovarianceAndCorrelation(returnsMatrix);

  const n = symbols.length;
  const capBps = Math.floor(maxTotalWeightCapPct * 100 + 1e-9);
  const equityBps = Math.min(10000 - Math.ceil(cashFloor * 100 - 1e-9), n * capBps);
  const cashBufferPct = (10000 - equityBps) / 100;
  const equityScale = equityBps / 10000;
  const sleeveCap = Math.min(1, capBps / equityBps);
  const settle = (w: number[]) => settleWeights(w, equityBps, capBps);
  const ewWeights = settle(projectBoundedSimplex(new Array<number>(n).fill(1 / n), sleeveCap));
  const ivpRaw = dailyStds.map((s) => 1 / Math.max(1e-6, s));
  const ivpWeights = settle(projectBoundedSimplex(ivpRaw, sleeveCap));
  const hrpWeights = settle(projectBoundedSimplex(computeHrpWeights(cov, corr), sleeveCap));
  const minVarWeights = settle(computeMinVarianceWeights(cov, sleeveCap));

  const models: PortfolioOptimizationModelResult[] = [
    evaluatePortfolioMethod({
      method: 'HRP',
      label: '层次风险平价 (HRP · Lopez de Prado)',
      equityWeights: hrpWeights,
      equityScale,
      symbols,
      namesMap: params.namesMap,
      returnsMatrix,
      cov,
      dailyStds,
    }),
    evaluatePortfolioMethod({
      method: 'IVP',
      label: '逆波动率风险平价 (IVP)',
      equityWeights: ivpWeights,
      equityScale,
      symbols,
      namesMap: params.namesMap,
      returnsMatrix,
      cov,
      dailyStds,
    }),
    evaluatePortfolioMethod({
      method: 'MIN_VAR',
      label: '带限额最小方差优化 (Min-Variance)',
      equityWeights: minVarWeights,
      equityScale,
      symbols,
      namesMap: params.namesMap,
      returnsMatrix,
      cov,
      dailyStds,
    }),
    evaluatePortfolioMethod({
      method: 'EW',
      label: '等权基线组合 (Equal-Weight)',
      equityWeights: ewWeights,
      equityScale,
      symbols,
      namesMap: params.namesMap,
      returnsMatrix,
      cov,
      dailyStds,
    }),
  ];

  return {
    generatedAt: new Date().toISOString(),
    symbols,
    alignedDays: returnDates.length,
    dateRangeStart: returnDates[0],
    dateRangeEnd: returnDates[returnDates.length - 1],
    cashBufferPct,
    maxSingleWeightPct: maxTotalWeightCapPct,
    models,
  };
}

/**
 * Deterministic market anomaly scanner (RVOL, 1D jump, 20D breakout, realized volatility).
 */
export function scanMarketAnomalies(params: {
  barsBySymbol: Record<string, DailyBar[]>;
  latestQuotes: Record<string, { price: number; name?: string; source?: string }>;
  namesMap: Record<string, string>;
  updatedAtMap: Record<string, string | null>;
  symbols: readonly string[];
}): MarketAnomalyItem[] {
  const results: MarketAnomalyItem[] = [];

  for (const sym of params.symbols) {
    const bars = [...(params.barsBySymbol[sym] ?? [])].sort((a, b) => a.date.localeCompare(b.date));
    const quote = params.latestQuotes[sym];
    const name = quote?.name || params.namesMap[sym] || sym;
    const latestBar = bars.at(-1) ?? null;
    const prevBar = bars.length >= 2 ? bars[bars.length - 2] : null;

    if (!latestBar && !quote) {
      results.push({
        symbol: sym,
        name,
        tradeDate: '--',
        lastPrice: null,
        changePct1d: null,
        rvol20d: null,
        annualVol20dPct: null,
        breakout20d: 'NONE',
        signalTag: 'NORMAL',
        anomalyScore: 0,
        source: 'UNAVAILABLE',
        updatedAt: params.updatedAtMap[sym] ?? null,
      });
      continue;
    }

    const lastPrice = latestBar?.close ?? quote?.price ?? null;
    const changePct1d =
      latestBar && prevBar && prevBar.close > 0 && lastPrice !== null
        ? ((lastPrice - prevBar.close) / prevBar.close) * 100
        : null;

    // 20D average volume ratio (RVOL)
    let rvol20d: number | null = null;
    if (bars.length >= 21 && latestBar) {
      const lookback = bars.slice(-Math.min(21, bars.length), -1);
      const avgVol = lookback.reduce((acc, b) => acc + b.volumeLots, 0) / Math.max(1, lookback.length);
      if (avgVol > 0) {
        rvol20d = latestBar.volumeLots / avgVol;
      }
    }

    // 20D realized volatility
    let annualVol20dPct: number | null = null;
    if (bars.length >= 21) {
      const slice = bars.slice(-Math.min(21, bars.length));
      const rets: number[] = [];
      for (let i = 1; i < slice.length; i++) {
        if (slice[i - 1].close > 0) {
          rets.push(slice[i].close / slice[i - 1].close - 1);
        }
      }
      if (rets.length === 20) {
        const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
        const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1);
        annualVol20dPct = Math.sqrt(Math.max(0, variance) * 252) * 100;
      }
    }

    // 20D breakout
    let breakout20d: MarketAnomalyItem['breakout20d'] = 'NONE';
    if (bars.length >= 21 && lastPrice !== null) {
      const prev20 = bars.slice(-21, -1);
      const maxHigh = prev20.reduce((mx, b) => Math.max(mx, b.high), 0);
      const minLow = prev20.reduce((mn, b) => Math.min(mn, b.low), Number.POSITIVE_INFINITY);
      if (maxHigh > 0 && lastPrice >= maxHigh) breakout20d = 'HIGH';
      else if (minLow < Number.POSITIVE_INFINITY && lastPrice <= minLow) breakout20d = 'LOW';
    }

    // Compare the raw measurements. Allow only floating point noise at the boundary.
    const reaches = (value: number, limit: number) => value >= limit - 1e-12;
    let signalTag: AnomalySignalTag = 'NORMAL';
    if (rvol20d !== null && reaches(rvol20d, 1.8)) signalTag = 'VOLUME_SURGE';
    else if (changePct1d !== null && reaches(Math.abs(changePct1d), 3.5)) signalTag = 'PRICE_JUMP';
    else if (breakout20d !== 'NONE') signalTag = 'BREAKOUT_20D';
    else if (annualVol20dPct !== null && reaches(annualVol20dPct, 45)) signalTag = 'HIGH_VOL';

    const score =
      (changePct1d !== null ? Math.abs(changePct1d) * 10 : 0) +
      (rvol20d !== null && rvol20d > 1 ? (rvol20d - 1) * 18 : 0) +
      (breakout20d !== 'NONE' ? 15 : 0);

    results.push({
      symbol: sym,
      name,
      tradeDate: latestBar?.date ?? '--',
      lastPrice,
      changePct1d,
      rvol20d,
      annualVol20dPct,
      breakout20d,
      signalTag,
      anomalyScore: Number(score.toFixed(1)),
      source: latestBar?.source ?? quote?.source ?? 'LOCAL_SQLITE',
      updatedAt: params.updatedAtMap[sym] ?? null,
    });
  }

  return results.sort((a, b) => b.anomalyScore - a.anomalyScore);
}

/**
 * Measure local deterministic scanner processing latency (N iterations) against PRD §8 budget
 * (P95 <= 10ms, P99 <= 50ms). Uses high-resolution performance.now().
 */
export function runLocalLatencyBenchmark(params: {
  barsBySymbol: Record<string, DailyBar[]>;
  latestQuotes: Record<string, { price: number; name?: string; source?: string }>;
  namesMap: Record<string, string>;
  updatedAtMap: Record<string, string | null>;
  symbols: readonly string[];
  iterations?: number;
}): LatencyBenchmarkReport {
  const iterations = Math.max(10, Math.min(200, params.iterations ?? 40));
  const durationsMs: number[] = [];

  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    scanMarketAnomalies(params);
    const dt = performance.now() - t0;
    durationsMs.push(dt);
  }

  durationsMs.sort((a, b) => a - b);
  const pct = (p: number) => {
    const idx = Math.min(durationsMs.length - 1, Math.max(0, Math.ceil((p / 100) * durationsMs.length) - 1));
    return Number(durationsMs[idx].toFixed(3));
  };
  const p50Ms = pct(50);
  const p95Ms = pct(95);
  const p99Ms = pct(99);

  return {
    executedAt: new Date().toISOString(),
    iterations,
    symbolCount: params.symbols.length,
    p50Ms,
    p95Ms,
    p99Ms,
    withinPrdBudget: p95Ms <= 10 && p99Ms <= 50,
  };
}

/**
 * Summarize real cached market breadth from SQLite watchlist/universe snapshots.
 * Never fabricates missing prices: symbols without valid changePct/latestPrice are
 * explicitly tallied under missingQuoteCount.
 */
export function summarizeCachedMarketBreadth<T extends Pick<WatchlistInstrument, 'board' | 'latestPrice' | 'changePct'>>(
  instruments: readonly T[],
): CachedMarketBreadthSummary {
  const changes: number[] = [];
  let cachedWithQuote = 0;
  let missingQuoteCount = 0;
  let advancingCount = 0;
  let decliningCount = 0;
  let flatCount = 0;
  let limitUpNearCount = 0;
  let limitDownNearCount = 0;

  const boardAcc = new Map<
    string,
    { total: number; cached: number; advancing: number; declining: number; changes: number[] }
  >();

  for (const inst of instruments) {
    const board = inst.board || '其他';
    const bEntry = boardAcc.get(board) ?? {
      total: 0,
      cached: 0,
      advancing: 0,
      declining: 0,
      changes: [],
    };
    bEntry.total += 1;

    if (inst.latestPrice !== null && inst.changePct !== null && Number.isFinite(inst.changePct)) {
      cachedWithQuote += 1;
      bEntry.cached += 1;
      changes.push(inst.changePct);
      bEntry.changes.push(inst.changePct);
      if (inst.changePct > 0) {
        advancingCount += 1;
        bEntry.advancing += 1;
      } else if (inst.changePct < 0) {
        decliningCount += 1;
        bEntry.declining += 1;
      } else {
        flatCount += 1;
      }
      if (inst.changePct >= 9.5) limitUpNearCount += 1;
      if (inst.changePct <= -9.5) limitDownNearCount += 1;
    } else {
      missingQuoteCount += 1;
    }

    boardAcc.set(board, bEntry);
  }

  const sortedChanges = [...changes].sort((a, b) => a - b);
  const avgChangePct =
    changes.length > 0
      ? Number((changes.reduce((a, b) => a + b, 0) / changes.length).toFixed(2))
      : null;
  const medianChangePct =
    sortedChanges.length > 0
      ? Number(
          (sortedChanges.length % 2 === 1
            ? sortedChanges[(sortedChanges.length - 1) / 2]
            : (sortedChanges[sortedChanges.length / 2 - 1] +
                sortedChanges[sortedChanges.length / 2]) /
              2
          ).toFixed(2),
        )
      : null;

  const boardBreakdown = Array.from(boardAcc.entries()).map(([board, st]) => ({
    board,
    total: st.total,
    cached: st.cached,
    advancing: st.advancing,
    declining: st.declining,
    avgChangePct:
      st.changes.length > 0
        ? Number((st.changes.reduce((a, b) => a + b, 0) / st.changes.length).toFixed(2))
        : null,
  }));

  return {
    computedAt: new Date().toISOString(),
    totalUniverse: instruments.length,
    cachedWithQuote,
    missingQuoteCount,
    advancingCount,
    decliningCount,
    flatCount,
    limitUpNearCount,
    limitDownNearCount,
    avgChangePct,
    medianChangePct,
    boardBreakdown,
  };
}

