import type {
  DualFeedbackMetrics,
  MarketSectorAiActionScenario,
  MarketSectorAiCapitalFlow,
  MarketSectorAiDimensionScore,
  MarketSectorAiRiskItem,
  MarketSectorAiStockVerdict,
  MarketSectorAiVisualBoard,
  SectorStructureItem,
} from '../domain/types.ts';

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function round1(val: number): number {
  return Number(val.toFixed(1));
}

function percentileRank(values: number[], target: number): number {
  if (values.length === 0) return 50;
  let less = 0;
  let equal = 0;
  for (const v of values) {
    if (v < target) less += 1;
    else if (v === target) equal += 1;
  }
  return round1(((less + equal * 0.5) / values.length) * 100);
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface SectorPeerMetricTrack {
  id: 'RETURN' | 'BREADTH' | 'TURNOVER' | 'DISPERSION' | 'MOMENTUM_3D';
  label: string;
  rawValueDisplay: string;
  marketMedianDisplay: string;
  percentile: number | null; // 0..100 among all sectors; null when historical data is unavailable
  higherIsStronger: boolean;
  peerSummary: string;
}

export interface SectorTrajectoryPoint {
  horizon: '5日均' | '3日均' | '当日';
  value: number | null;
}

export interface SectorPeerFingerprint {
  industry: string;
  totalSectors: number;
  tracks: SectorPeerMetricTrack[];
  weightVsEqualSpreadPct: number;
  weightSkewLabel: '大权重显著领拉' | '权重与中小盘均衡' | '中小题材弹性占优';
  trajectory: SectorTrajectoryPoint[];
  trajectorySlopeLabel: '加速走强' | '冲高减速' | '止跌拐头' | '加速走弱' | '窄幅震荡' | '历史数据不足';
  oneWordTrapCount: number;
  brokenBoardRatePct: number | null;
}

/**
 * Pure objective quantitative fingerprint positioning a sector against all real market sectors.
 * Never fabricates AI judgments or synthetic multi-day slopes — reports null honestly when history is unavailable.
 */
export function computeSectorPeerFingerprint(
  sector: SectorStructureItem,
  allSectors: readonly SectorStructureItem[],
): SectorPeerFingerprint {
  const pool = allSectors.length > 0 ? allSectors : [sector];
  const returns = pool.map((s) => s.avgPctChg);
  const breadths = pool.map((s) => s.advancingPct);
  const turnovers = pool.map((s) => s.turnoverSharePct);
  const dispersions = pool.map((s) => s.dispersionPct);
  const threeDays = pool
    .map((s) => s.threeDayAvgPctChg)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const retPct = percentileRank(returns, sector.avgPctChg);
  const brdPct = percentileRank(breadths, sector.advancingPct);
  const trnPct = percentileRank(turnovers, sector.turnoverSharePct);
  const dspPct = percentileRank(dispersions, sector.dispersionPct);
  const hasReal3d = sector.threeDayAvgPctChg !== null && Number.isFinite(sector.threeDayAvgPctChg) && threeDays.length > 0;
  const m3Pct = hasReal3d ? percentileRank(threeDays, sector.threeDayAvgPctChg!) : null;

  const fmtSign = (v: number, d = 2) => `${v > 0 ? '+' : ''}${v.toFixed(d)}%`;
  const retMed = medianOf(returns);
  const brdMed = medianOf(breadths);
  const trnMed = medianOf(turnovers);
  const dspMed = medianOf(dispersions);
  const m3Med = threeDays.length > 0 ? medianOf(threeDays) : null;

  const tracks: SectorPeerMetricTrack[] = [
    {
      id: 'RETURN',
      label: '当日强弱分位',
      rawValueDisplay: fmtSign(sector.avgPctChg),
      marketMedianDisplay: `中位 ${fmtSign(retMed)}`,
      percentile: retPct,
      higherIsStronger: true,
      peerSummary: `全市场 ${pool.length} 行业中排第 #${sector.rankByReturn}（跑赢 ${retPct.toFixed(0)}% 行业，中位数 ${fmtSign(retMed)}）`,
    },
    {
      id: 'BREADTH',
      label: '板块宽度分位',
      rawValueDisplay: `${sector.advancingPct.toFixed(1)}% 涨`,
      marketMedianDisplay: `中位 ${brdMed.toFixed(0)}%`,
      percentile: brdPct,
      higherIsStronger: true,
      peerSummary: `${sector.advancingCount} 涨 / ${sector.decliningCount} 跌（宽度高于 ${brdPct.toFixed(0)}% 行业，反映普涨或局部拉升）`,
    },
    {
      id: 'TURNOVER',
      label: '成交资金占比',
      rawValueDisplay: `${sector.turnoverSharePct.toFixed(2)}%`,
      marketMedianDisplay: `中位 ${trnMed.toFixed(2)}%`,
      percentile: trnPct,
      higherIsStronger: true,
      peerSummary: `成交 ${(sector.totalTurnoverCny / 1e8).toFixed(1)} 亿（较前日 ${
        sector.turnoverDeltaPct !== null ? fmtSign(sector.turnoverDeltaPct, 1) : '缺前日数据'
      }，容量高于 ${trnPct.toFixed(0)}% 行业）`,
    },
    {
      id: 'MOMENTUM_3D',
      label: '3日动量分位',
      rawValueDisplay: hasReal3d ? fmtSign(sector.threeDayAvgPctChg!) : '—',
      marketMedianDisplay: m3Med !== null ? `中位 ${fmtSign(m3Med)}` : '缺历史',
      percentile: m3Pct,
      higherIsStronger: true,
      peerSummary: hasReal3d
        ? `3日累计均涨 ${fmtSign(sector.threeDayAvgPctChg!)}，5日 ${
            sector.fiveDayAvgPctChg !== null ? fmtSign(sector.fiveDayAvgPctChg) : '无历史'
          }（动量位于前 ${(100 - m3Pct!).toFixed(0)}%）`
        : '缺少近 3 日全市场历史截面，暂不计算 3 日动量分位（严禁以当日涨幅替代）',
    },
    {
      id: 'DISPERSION',
      label: '内部分化极差',
      rawValueDisplay: `${sector.dispersionPct.toFixed(1)}%`,
      marketMedianDisplay: `中位 ${dspMed.toFixed(1)}%`,
      percentile: dspPct,
      higherIsStronger: false,
      peerSummary: `领涨与领跌极差 ${sector.dispersionPct.toFixed(1)}%（分化高于 ${dspPct.toFixed(0)}% 行业，越高代表筹码撕裂越剧烈）`,
    },
  ];

  const weightSkewLabel: SectorPeerFingerprint['weightSkewLabel'] =
    sector.weightVsEqualSpreadPct >= 0.45
      ? '大权重显著领拉'
      : sector.weightVsEqualSpreadPct <= -0.45
        ? '中小题材弹性占优'
        : '权重与中小盘均衡';

  const d1 = sector.avgPctChg;
  const has3d = sector.threeDayAvgPctChg !== null && Number.isFinite(sector.threeDayAvgPctChg);
  const has5d = sector.fiveDayAvgPctChg !== null && Number.isFinite(sector.fiveDayAvgPctChg);

  let trajectory: SectorTrajectoryPoint[];
  let trajectorySlopeLabel: SectorPeerFingerprint['trajectorySlopeLabel'];

  if (!has3d && !has5d) {
    // Strictly refuse to divide today's return by 3 and 5 to fabricate a rising slope
    trajectory = [
      { horizon: '5日均', value: null },
      { horizon: '3日均', value: null },
      { horizon: '当日', value: round1(d1) },
    ];
    trajectorySlopeLabel = '历史数据不足';
  } else {
    const d3PerDay = has3d ? sector.threeDayAvgPctChg! / 3 : null;
    const d5PerDay = has5d ? sector.fiveDayAvgPctChg! / 5 : null;
    const refPerDay = d3PerDay ?? d5PerDay ?? 0;
    const ref3dCum = has3d ? sector.threeDayAvgPctChg! : sector.fiveDayAvgPctChg!;
    const accel = d1 - refPerDay;

    trajectorySlopeLabel = '窄幅震荡';
    if (d1 >= 0.6 && accel >= 0.4) trajectorySlopeLabel = '加速走强';
    else if (d1 > 0 && refPerDay > d1 + 0.35) trajectorySlopeLabel = '冲高减速';
    else if (d1 >= 0.25 && ref3dCum < -0.5) trajectorySlopeLabel = '止跌拐头';
    else if (d1 <= -0.6 && accel <= -0.35) trajectorySlopeLabel = '加速走弱';

    trajectory = [
      { horizon: '5日均', value: d5PerDay !== null ? round1(d5PerDay) : null },
      { horizon: '3日均', value: d3PerDay !== null ? round1(d3PerDay) : null },
      { horizon: '当日', value: round1(d1) },
    ];
  }

  const oneWordTrapCount = sector.topGainers.filter(
    (g) => g.stateTag === '一字缩量顶板' || g.strategyRoleTag === '一字通道慎追',
  ).length;
  const totalLimitAttempt = sector.limitUpCount + sector.brokenLimitUpCount;
  const brokenBoardRatePct =
    totalLimitAttempt > 0 ? round1((sector.brokenLimitUpCount / totalLimitAttempt) * 100) : null;

  return {
    industry: sector.industry,
    totalSectors: pool.length,
    tracks,
    weightVsEqualSpreadPct: sector.weightVsEqualSpreadPct,
    weightSkewLabel,
    trajectory,
    trajectorySlopeLabel,
    oneWordTrapCount,
    brokenBoardRatePct,
  };
}

export interface DualFeedbackPhasePoint {
  hasLiveCoordinates: boolean;
  xNormalized: number | null; // 0..100 (Chasing loop strength: -4%..+5%)
  yNormalized: number | null; // 0..100 (Dip-buying stabilize rate: 0%..100%)
  chasingPct: number | null;
  stabilizePct: number | null;
  quadrantId: 'RESONANCE_ATTACK' | 'CHOPPY_DIVERGENCE' | 'CATCH_DOWN_RISK' | 'ICE_CLEARANCE' | 'INSUFFICIENT_DATA';
  quadrantLabel: string;
}

export function computeDualFeedbackCoordinates(df: DualFeedbackMetrics): DualFeedbackPhasePoint {
  const chasingRaw = df.prevLimitUpNextDayAvgPct ?? df.prevTop20NextDayAvgPct;
  const stabilizeRaw = df.prevBottom20StabilizeRatePct;

  if (chasingRaw === null || stabilizeRaw === null || !Number.isFinite(chasingRaw) || !Number.isFinite(stabilizeRaw)) {
    return {
      hasLiveCoordinates: false,
      xNormalized: null,
      yNormalized: null,
      chasingPct: chasingRaw !== null && Number.isFinite(chasingRaw) ? round1(chasingRaw) : null,
      stabilizePct: stabilizeRaw !== null && Number.isFinite(stabilizeRaw) ? round1(stabilizeRaw) : null,
      quadrantId: 'INSUFFICIENT_DATA',
      quadrantLabel: '缺少前一日截面 · 暂不定位象限',
    };
  }

  const xNormalized = round1(clamp(((chasingRaw + 4) / 9) * 100, 4, 96));
  const yNormalized = round1(clamp(stabilizeRaw, 4, 96));

  let quadrantId: DualFeedbackPhasePoint['quadrantId'];
  let quadrantLabel: string;
  if (chasingRaw >= 0.5 && stabilizeRaw >= 55) {
    quadrantId = 'RESONANCE_ATTACK';
    quadrantLabel = '双环正反馈 · 主升共振区';
  } else if (chasingRaw >= 0.5 && stabilizeRaw < 55) {
    quadrantId = 'CHOPPY_DIVERGENCE';
    quadrantLabel = '抱团分化 · 防弱转强补跌区';
  } else if (chasingRaw < 0.5 && stabilizeRaw >= 55) {
    quadrantId = 'ICE_CLEARANCE';
    quadrantLabel = '恐慌出清 · 抄底企稳试错区';
  } else {
    quadrantId = 'CATCH_DOWN_RISK';
    quadrantLabel = '双杀退潮 · 严控仓位防守区';
  }

  return {
    hasLiveCoordinates: true,
    xNormalized,
    yNormalized,
    chasingPct: round1(chasingRaw),
    stabilizePct: round1(stabilizeRaw),
    quadrantId,
    quadrantLabel,
  };
}

export interface RadarVertex {
  x: number;
  y: number;
  labelX: number;
  labelY: number;
  dimension: string;
  score: number;
}

/**
 * Pure SVG radar chart geometry helper for 3..8 quantitative dimensions.
 */
export function computeRadarPolygonPoints(
  dimensions: readonly { dimension: string; score: number }[],
  cx: number,
  cy: number,
  radius: number,
): RadarVertex[] {
  const n = dimensions.length;
  if (n === 0) return [];
  return dimensions.map((d, idx) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    const ratio = clamp(d.score, 0, 100) / 100;
    const r = radius * Math.max(0.08, ratio);
    const labelR = radius + 22;
    return {
      x: round1(cx + r * Math.cos(angle)),
      y: round1(cy + r * Math.sin(angle)),
      labelX: round1(cx + labelR * Math.cos(angle)),
      labelY: round1(cy + labelR * Math.sin(angle)),
      dimension: d.dimension,
      score: Math.round(clamp(d.score, 0, 100)),
    };
  });
}

function strOrEmpty(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function numOr(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeDimensionScores(raw: unknown): MarketSectorAiDimensionScore[] {
  if (!Array.isArray(raw)) return [];
  const out: MarketSectorAiDimensionScore[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const dimension = strOrEmpty(obj.dimension);
    if (!dimension) continue;
    out.push({
      dimension: dimension.slice(0, 16),
      score: Math.round(clamp(numOr(obj.score, 50), 0, 100)),
      verdict: strOrEmpty(obj.verdict) || '结合实时量价结构综合评估',
      evidenceMetric: strOrEmpty(obj.evidenceMetric) || '基于当前实盘截面核算',
    });
  }
  return out.slice(0, 6);
}

export function normalizeStockVerdicts(raw: unknown): MarketSectorAiStockVerdict[] {
  if (!Array.isArray(raw)) return [];
  const validRoles = new Set(['真龙核心', '低位套利', '通道慎追', '派发排雷', '超跌观察']);
  const validBias = new Set(['重点跟踪', '低吸观察', '严格规避', '持股防守']);
  const out: MarketSectorAiStockVerdict[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const symbol = strOrEmpty(obj.symbol);
    const name = strOrEmpty(obj.name);
    if (!symbol && !name) continue;
    const rawRole = strOrEmpty(obj.aiRole);
    const rawBias = strOrEmpty(obj.actionBias);
    out.push({
      symbol: symbol || name,
      name: name || symbol,
      aiRole: (validRoles.has(rawRole)
        ? rawRole
        : '低位套利') as MarketSectorAiStockVerdict['aiRole'],
      conviction: Math.round(clamp(numOr(obj.conviction, 50), 0, 100)),
      riskLevel: Math.round(clamp(numOr(obj.riskLevel, 50), 0, 100)),
      actionBias: (validBias.has(rawBias)
        ? rawBias
        : '低吸观察') as MarketSectorAiStockVerdict['actionBias'],
      keyLevelNote: strOrEmpty(obj.keyLevelNote) || '观察次日开盘承接与量能变化',
      oneLineThesis: strOrEmpty(obj.oneLineThesis) || '基于当日量价与板块位置判定',
    });
  }
  return out.slice(0, 10);
}

export function normalizeActionScenarios(raw: unknown): MarketSectorAiActionScenario[] {
  if (!Array.isArray(raw)) return [];
  const out: MarketSectorAiActionScenario[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = strOrEmpty(obj.title);
    if (!title) continue;
    const rawType = strOrEmpty(obj.scenarioType).toUpperCase();
    const scenarioType: MarketSectorAiActionScenario['scenarioType'] =
      rawType === 'CONTINUATION'
        ? 'CONTINUATION'
        : rawType === 'INVALIDATION_RISK'
          ? 'INVALIDATION_RISK'
          : 'DIVERGENCE_ROTATION';
    const watchSymbols = Array.isArray(obj.watchSymbols)
      ? (obj.watchSymbols as unknown[])
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim())
          .slice(0, 5)
      : [];
    out.push({
      scenarioType,
      title: title.slice(0, 32),
      probabilityPct: Math.round(clamp(numOr(obj.probabilityPct, 33), 1, 98)),
      triggerCondition: strOrEmpty(obj.triggerCondition) || '观察次日量能与板块宽度确认',
      actionPlan: strOrEmpty(obj.actionPlan) || '严格执行分批观察与风控纪律',
      invalidationLine: strOrEmpty(obj.invalidationLine) || '核心锚炸板或板块转弱翻绿',
      suggestedExposurePct: Math.round(clamp(numOr(obj.suggestedExposurePct, 30), 0, 100)),
      watchSymbols,
    });
  }
  if (out.length === 0) return [];
  const trimmed = out.slice(0, 3);
  const sum = trimmed.reduce((acc, s) => acc + s.probabilityPct, 0);
  if (sum > 0 && sum !== 100) {
    let running = 0;
    for (let i = 0; i < trimmed.length; i += 1) {
      if (i === trimmed.length - 1) {
        trimmed[i].probabilityPct = Math.max(1, 100 - running);
      } else {
        const scaled = Math.max(1, Math.round((trimmed[i].probabilityPct / sum) * 100));
        trimmed[i].probabilityPct = scaled;
        running += scaled;
      }
    }
  }
  return trimmed;
}

export function normalizeCapitalFlows(raw: unknown): MarketSectorAiCapitalFlow[] {
  if (!Array.isArray(raw)) return [];
  const validNatures = new Set(['主升增量切入', '高低切换套利', '防御避险切换', '撤退流出']);
  const out: MarketSectorAiCapitalFlow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const fromLabel = strOrEmpty(obj.fromLabel);
    const toLabel = strOrEmpty(obj.toLabel);
    if (!fromLabel || !toLabel) continue;
    const rawNature = strOrEmpty(obj.flowNature);
    out.push({
      fromLabel: fromLabel.slice(0, 24),
      toLabel: toLabel.slice(0, 24),
      targetSector: strOrEmpty(obj.targetSector) || null,
      strength: Math.round(clamp(numOr(obj.strength, 3), 1, 5)),
      flowNature: (validNatures.has(rawNature)
        ? rawNature
        : '高低切换套利') as MarketSectorAiCapitalFlow['flowNature'],
      evidence: strOrEmpty(obj.evidence) || '基于行业成交占比与涨跌剪刀差识别',
    });
  }
  return out.slice(0, 6);
}

export function normalizeRiskMatrix(raw: unknown): MarketSectorAiRiskItem[] {
  if (!Array.isArray(raw)) return [];
  const validCat = new Set(['指数虚强', '高位退潮', '筹码拥挤', '补跌传导', '流动性衰竭']);
  const out: MarketSectorAiRiskItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = strOrEmpty(obj.title);
    if (!title) continue;
    const rawCat = strOrEmpty(obj.category);
    const rawSev = strOrEmpty(obj.severity).toUpperCase();
    const severity: MarketSectorAiRiskItem['severity'] =
      rawSev === 'HIGH' ? 'HIGH' : rawSev === 'LOW' ? 'LOW' : 'MEDIUM';
    const affectedSectors = Array.isArray(obj.affectedSectors)
      ? (obj.affectedSectors as unknown[])
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim())
          .slice(0, 5)
      : [];
    out.push({
      title: title.slice(0, 32),
      category: (validCat.has(rawCat) ? rawCat : '高位退潮') as MarketSectorAiRiskItem['category'],
      severity,
      probabilityPct: Math.round(clamp(numOr(obj.probabilityPct, 50), 5, 95)),
      impactScore: Math.round(clamp(numOr(obj.impactScore, 60), 10, 100)),
      triggerSignal: strOrEmpty(obj.triggerSignal) || '核心高标炸板或成交额大幅萎缩',
      mitigationAction: strOrEmpty(obj.mitigationAction) || '严守仓位上限与止损纪律，不逆势补仓',
      affectedSectors,
    });
  }
  return out.slice(0, 6);
}

/**
 * Validates and normalizes DeepSeek's structured visualBoard payload.
 * Returns null if the AI response omitted visualBoard (never fabricates fake AI visuals!).
 */
export function normalizeMarketSectorAiVisualBoard(raw: unknown): MarketSectorAiVisualBoard | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const macroDimensions = normalizeDimensionScores(obj.macroDimensions);
  const capitalRotationFlows = normalizeCapitalFlows(obj.capitalRotationFlows);
  const actionScenarios = normalizeActionScenarios(obj.actionScenarios);
  const riskMatrix = normalizeRiskMatrix(obj.riskMatrix);

  if (
    macroDimensions.length === 0 &&
    capitalRotationFlows.length === 0 &&
    actionScenarios.length === 0 &&
    riskMatrix.length === 0
  ) {
    return null;
  }

  return {
    marketRegimeLabel: strOrEmpty(obj.marketRegimeLabel) || '结构轮动博弈',
    marketExposureCapPct: Math.round(clamp(numOr(obj.marketExposureCapPct, 45), 0, 100)),
    macroDimensions,
    capitalRotationFlows,
    actionScenarios,
    riskMatrix,
  };
}
