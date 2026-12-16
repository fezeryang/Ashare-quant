import { calculatePriceLimits } from './ashareRules.ts';
import type {
  AShareBoard,
  DailyBar,
  FinancialStatementRecord,
  IntelligenceEvent,
  MidShortFactorDecomposition,
  MidShortFactorDimension,
  MidShortFactorId,
  MidShortFactorMetric,
  MidShortFactorSignal,
  MidShortLandmineFlag,
  MidShortPlaybook,
  MidShortRegimeTag,
  ReplayTick,
  StStatus,
  StockDailyBasicMetrics,
} from '../domain/types.ts';

export interface MidShortFactorInput {
  symbol: string;
  secName: string;
  board: AShareBoard;
  stStatus: StStatus;
  industry?: string;
  asOfDate: string; // YYYY-MM-DD (Asia/Shanghai)
  financials: FinancialStatementRecord[];
  dailyBars: DailyBar[]; // day QFQ bars
  dailyBasic: StockDailyBasicMetrics | null;
  latestQuote: ReplayTick | null;
  events: IntelligenceEvent[];
  holdingsShares: number;
  inWatchlist: boolean;
}

const FACTOR_WEIGHTS: Record<MidShortFactorId, number> = {
  earnings_inflection: 0.22,
  cash_quality_landmine: 0.18,
  event_catalyst: 0.2,
  valuation_odds: 0.15,
  momentum_chips: 0.15,
  microstructure_risk: 0.1,
};

function clampScore(score: number): number {
  return Math.max(5, Math.min(95, Math.round(score)));
}

function formatCnyScale(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'UNAVAILABLE';
  const abs = Math.abs(val);
  if (abs >= 1e8) return `${(val / 1e8).toFixed(2)} 亿`;
  if (abs >= 1e4) return `${(val / 1e4).toFixed(1)} 万`;
  return `${val.toFixed(2)} 元`;
}

function formatPct(val: number | null | undefined, signed = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'UNAVAILABLE';
  const prefix = signed && val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(2)}%`;
}

function daysBetweenIsoDate(earlier: string, later: string): number | null {
  const d1 = new Date(`${earlier.slice(0, 10)}T00:00:00Z`).getTime();
  const d2 = new Date(`${later.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(d1) || !Number.isFinite(d2)) return null;
  return Math.round((d2 - d1) / 86_400_000);
}

function safeYoyPct(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return null;
  if (!Number.isFinite(cur) || !Number.isFinite(prev) || Math.abs(prev) < 1e-6) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

function scoreToSignal(score: number | null, hasHighLandmine = false): MidShortFactorSignal {
  if (score === null) return 'UNAVAILABLE';
  if (hasHighLandmine) return 'LANDMINE';
  if (score >= 66) return 'BULLISH';
  if (score >= 46) return 'NEUTRAL';
  return 'CAUTION';
}

function isLikelyFinancialSector(industry?: string, latestStmt?: FinancialStatementRecord | null): boolean {
  if (industry && /(银行|保险|证券|金融|信托|多元金融)/.test(industry)) return true;
  if (
    latestStmt &&
    latestStmt.grossMarginPct === null &&
    latestStmt.inventoryCny === null &&
    latestStmt.debtToAssetPct !== null &&
    latestStmt.debtToAssetPct > 80
  ) {
    return true;
  }
  return false;
}

/**
 * Pure deterministic 6-Factor A-Share Mid-Short Term (5-60 Trading Days) Decomposition Engine.
 * Zero fabricated consensus expectations; strictly PIT-filtered by disclosedDate <= asOfDate.
 */
export function computeMidShortFactorDecomposition(
  input: MidShortFactorInput,
): MidShortFactorDecomposition {
  const asOfDate = input.asOfDate.slice(0, 10);
  const landmineFlags: MidShortLandmineFlag[] = [];

  // Strictly PIT-filter financial statements (disclosedDate <= asOfDate)
  const pitFinancials = [...input.financials]
    .filter((f) => typeof f.disclosedDate === 'string' && f.disclosedDate.slice(0, 10) <= asOfDate)
    .sort((a, b) => b.reportDate.localeCompare(a.reportDate));

  // Strictly chronological bars <= asOfDate
  const bars = [...input.dailyBars]
    .filter((b) => typeof b.date === 'string' && b.date.slice(0, 10) <= asOfDate && Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  // Strictly PIT-filtered events <= asOfDate
  const pitEvents = [...input.events]
    .filter((e) => typeof e.disclosedTime === 'string' && e.disclosedTime.slice(0, 10) <= asOfDate)
    .sort((a, b) => b.disclosedTime.localeCompare(a.disclosedTime));

  const latestStmt = pitFinancials[0] ?? null;
  const financialSector = isLikelyFinancialSector(input.industry, latestStmt);
  const latestBar = bars.length > 0 ? bars[bars.length - 1] : null;
  const currentPrice = input.latestQuote?.lastPrice ?? latestBar?.close ?? null;
  const prevClose =
    input.latestQuote?.prevClose ??
    (bars.length >= 2 ? bars[bars.length - 2].close : latestBar?.close ?? null);

  // ============================================================================
  // 1. 盈利加速度与边际改善 (earnings_inflection, 22%)
  // ============================================================================
  const earningsDim: MidShortFactorDimension = (() => {
    if (!latestStmt) {
      return {
        id: 'earnings_inflection',
        name: '盈利加速度与边际改善',
        weightPct: Math.round(FACTOR_WEIGHTS.earnings_inflection * 100),
        score: null,
        signal: 'UNAVAILABLE',
        summary: '本地尚无该标的 PIT 财报数据，无法计算盈利拐点与利润率边际变化。',
        metrics: [
          { label: '最新 PIT 财报期', value: 'UNAVAILABLE', tone: 'muted' },
          { label: '扣非净利占比', value: 'UNAVAILABLE', tone: 'muted' },
        ],
        evidencePoints: [],
        dataGapNote: '需点击「一键同步财报与行情补齐因子」拉取东方财富真实三表。',
      };
    }

    const curYear = Number(latestStmt.reportDate.slice(0, 4));
    const curMd = latestStmt.reportDate.slice(5, 10);
    const yoyPeer =
      pitFinancials.find(
        (f) => f.reportDate.slice(5, 10) === curMd && Number(f.reportDate.slice(0, 4)) === curYear - 1,
      ) ?? null;
    const prevPeer = pitFinancials.length >= 2 ? pitFinancials[1] : null;
    const comparePeer = yoyPeer ?? prevPeer;
    const compareLabel = yoyPeer ? '同比(同报告期)' : prevPeer ? '较上期' : null;

    const revGrowth = comparePeer
      ? safeYoyPct(latestStmt.totalOperateIncomeCny, comparePeer.totalOperateIncomeCny)
      : null;
    const deductGrowth = comparePeer
      ? safeYoyPct(latestStmt.deductNetProfitCny, comparePeer.deductNetProfitCny)
      : null;
    const parentGrowth = comparePeer
      ? safeYoyPct(latestStmt.parentNetProfitCny, comparePeer.parentNetProfitCny)
      : null;
    const primaryProfitGrowth = deductGrowth ?? parentGrowth;

    const deductSharePct =
      latestStmt.parentNetProfitCny !== null &&
      latestStmt.parentNetProfitCny > 0 &&
      latestStmt.deductNetProfitCny !== null
        ? (latestStmt.deductNetProfitCny / latestStmt.parentNetProfitCny) * 100
        : null;

    const grossMarginDelta =
      comparePeer && latestStmt.grossMarginPct !== null && comparePeer.grossMarginPct !== null
        ? latestStmt.grossMarginPct - comparePeer.grossMarginPct
        : null;
    const netMarginDelta =
      comparePeer && latestStmt.netMarginPct !== null && comparePeer.netMarginPct !== null
        ? latestStmt.netMarginPct - comparePeer.netMarginPct
        : null;

    const spreadPct =
      primaryProfitGrowth !== null && revGrowth !== null ? primaryProfitGrowth - revGrowth : null;

    let score = 50;
    const evidence: string[] = [];

    if (primaryProfitGrowth !== null) {
      if (primaryProfitGrowth >= 30) {
        score += 22;
        evidence.push(`核心利润${compareLabel}高增 ${formatPct(primaryProfitGrowth, true)}，具备中短线景气弹性。`);
      } else if (primaryProfitGrowth >= 12) {
        score += 12;
        evidence.push(`核心利润${compareLabel}增长 ${formatPct(primaryProfitGrowth, true)}，盈利保持扩张。`);
      } else if (primaryProfitGrowth >= 0) {
        score += 3;
        evidence.push(`核心利润${compareLabel}温和增长 ${formatPct(primaryProfitGrowth, true)}。`);
      } else if (primaryProfitGrowth <= -25) {
        score -= 22;
        evidence.push(`核心利润${compareLabel}大幅下滑 ${formatPct(primaryProfitGrowth, true)}，警惕景气下修杀估值。`);
      } else {
        score -= 10;
        evidence.push(`核心利润${compareLabel}回落 ${formatPct(primaryProfitGrowth, true)}。`);
      }
    }

    if (spreadPct !== null) {
      if (spreadPct >= 5) {
        score += 8;
        evidence.push(`利润增速领先营收 ${formatPct(spreadPct, true)}，体现正向经营杠杆释放。`);
      } else if (spreadPct <= -10) {
        score -= 8;
        evidence.push(`增收不增利（利润与营收增速差 ${formatPct(spreadPct, true)}），费用或价格端承压。`);
      }
    }

    if (grossMarginDelta !== null) {
      if (grossMarginDelta >= 1.5) {
        score += 8;
        evidence.push(`毛利率${compareLabel}提升 +${grossMarginDelta.toFixed(2)}pp 至 ${formatPct(latestStmt.grossMarginPct)}。`);
      } else if (grossMarginDelta <= -2.0) {
        score -= 8;
        evidence.push(`毛利率${compareLabel}下滑 ${grossMarginDelta.toFixed(2)}pp 至 ${formatPct(latestStmt.grossMarginPct)}。`);
      }
    } else if (netMarginDelta !== null) {
      if (netMarginDelta >= 1.0) score += 6;
      else if (netMarginDelta <= -1.5) score -= 6;
    }

    if (deductSharePct !== null) {
      if (deductSharePct >= 85) {
        score += 6;
        evidence.push(`扣非净利占归母净利 ${deductSharePct.toFixed(1)}%，主业盈利纯度高。`);
      } else if (deductSharePct < 65) {
        score -= 10;
        evidence.push(`扣非净利占比仅 ${deductSharePct.toFixed(1)}%，存在非经常性损益粉饰风险。`);
      }
    }

    if (latestStmt.parentNetProfitCny !== null && latestStmt.parentNetProfitCny < 0) {
      score -= 18;
      evidence.push(`最新报告期归母净利润亏损（${formatCnyScale(latestStmt.parentNetProfitCny)}）。`);
    }

    const finalScore = comparePeer ? clampScore(score) : null;
    const metrics: MidShortFactorMetric[] = [
      {
        label: '最新 PIT 报告期',
        value: `${latestStmt.reportName}（公告 ${latestStmt.disclosedDate}）`,
        tone: 'neutral',
      },
      {
        label: compareLabel ? `营收${compareLabel}` : '最新营收',
        value: revGrowth !== null ? formatPct(revGrowth, true) : formatCnyScale(latestStmt.totalOperateIncomeCny),
        tone: revGrowth !== null ? (revGrowth >= 10 ? 'positive' : revGrowth < 0 ? 'negative' : 'neutral') : 'neutral',
      },
      {
        label: compareLabel ? `扣非/归母净利${compareLabel}` : '归母净利润',
        value:
          primaryProfitGrowth !== null
            ? formatPct(primaryProfitGrowth, true)
            : formatCnyScale(latestStmt.parentNetProfitCny),
        tone:
          primaryProfitGrowth !== null
            ? primaryProfitGrowth >= 12
              ? 'positive'
              : primaryProfitGrowth < 0
                ? 'negative'
                : 'neutral'
            : 'neutral',
      },
      {
        label: '扣非净利占比',
        value: deductSharePct !== null ? `${deductSharePct.toFixed(1)}%` : 'UNAVAILABLE',
        tone: deductSharePct !== null ? (deductSharePct >= 85 ? 'positive' : deductSharePct < 65 ? 'negative' : 'neutral') : 'muted',
      },
      {
        label: '毛利率 / 边际变化',
        value:
          latestStmt.grossMarginPct !== null
            ? `${latestStmt.grossMarginPct.toFixed(2)}%${grossMarginDelta !== null ? ` (${grossMarginDelta >= 0 ? '+' : ''}${grossMarginDelta.toFixed(2)}pp)` : ''}`
            : latestStmt.netMarginPct !== null
              ? `净利率 ${latestStmt.netMarginPct.toFixed(2)}%`
              : 'UNAVAILABLE',
        tone: grossMarginDelta !== null ? (grossMarginDelta >= 1 ? 'positive' : grossMarginDelta <= -1.5 ? 'negative' : 'neutral') : 'neutral',
      },
    ];

    return {
      id: 'earnings_inflection',
      name: '盈利加速度与边际改善',
      weightPct: Math.round(FACTOR_WEIGHTS.earnings_inflection * 100),
      score: finalScore,
      signal: scoreToSignal(finalScore),
      summary:
        finalScore === null
          ? `仅有 1 期财报（${latestStmt.reportName}），缺少可比历史基期，暂不给出盈利增速评分。`
          : finalScore >= 66
            ? `盈利增速与利润率边际改善共振，主业成色较扎实。`
            : finalScore >= 46
              ? `盈利表现总体平稳，尚未形成显著加速拐点。`
              : `盈利增速放缓或主业含金量偏弱，中短线需防范业绩下修。`,
      metrics,
      evidencePoints: evidence,
      dataGapNote: !yoyPeer
        ? prevPeer
          ? '未命中去年同报告期财报，当前已降级使用相邻报告期对比（请留意季节性）。'
          : '仅存单期财报，缺少同比基期。'
        : null,
    };
  })();

  // ============================================================================
  // 2. 盈利含金量与排雷因子 (cash_quality_landmine, 18%)
  // ============================================================================
  const cashQualityDim: MidShortFactorDimension = (() => {
    const SEVERE_REGULATORY_RE =
      /(问询函|关注函|立案|行政处罚|警示函|监管函|责令改正|退市风险|违规担保|资金占用|重大诉讼|业绩下修|业绩预亏|商誉减值|债务违约|冻结)/;
    const ROUTINE_DISCLOSURE_RE = /(日常关联交易|赎回选择权|利润分配|权益分派|董事会决议|监事会决议)/;

    const recent60dSevereRegulatory = pitEvents.filter((e) => {
      const days = daysBetweenIsoDate(e.disclosedTime, asOfDate);
      if (days === null || days < 0 || days > 60) return false;
      const text = `${e.title} ${e.summary}`;
      if (ROUTINE_DISCLOSURE_RE.test(e.title) && !SEVERE_REGULATORY_RE.test(text)) {
        return false;
      }
      return (
        SEVERE_REGULATORY_RE.test(text) ||
        e.eventType === 'RISK' ||
        (e.eventType === 'REGULATORY' && e.sentiment === 'RISK_ALERT')
      );
    });

    if (input.stStatus !== 'NORMAL') {
      landmineFlags.push({
        code: 'ST_RISK_WARNING',
        severity: 'HIGH',
        title: `风险警示标的（${input.stStatus}）`,
        detail: '存在退市或持续经营重大风险警示，中短线波段策略默认一票否决或极严格控仓。',
      });
    }

    if (recent60dSevereRegulatory.length > 0) {
      const hasSevereKeyword = recent60dSevereRegulatory.some((e) =>
        SEVERE_REGULATORY_RE.test(`${e.title} ${e.summary}`),
      );
      landmineFlags.push({
        code: 'REGULATORY_OR_RISK_NOTICE',
        severity: hasSevereKeyword ? 'HIGH' : 'MEDIUM',
        title: `近 60 日披露 ${recent60dSevereRegulatory.length} 条实质监管问询/风险提示公告`,
        detail: `最新：${recent60dSevereRegulatory[0].title}（${recent60dSevereRegulatory[0].disclosedTime.slice(0, 10)}）。`,
      });
    }

    if (!latestStmt) {
      return {
        id: 'cash_quality_landmine',
        name: '盈利含金量与排雷因子',
        weightPct: Math.round(FACTOR_WEIGHTS.cash_quality_landmine * 100),
        score: landmineFlags.some((f) => f.severity === 'HIGH') ? 20 : null,
        signal: landmineFlags.some((f) => f.severity === 'HIGH') ? 'LANDMINE' : 'UNAVAILABLE',
        summary:
          landmineFlags.length > 0
            ? '虽缺三表财务数据，但已触发监管/ST 排雷警示，需高度警惕。'
            : '缺少本地 PIT 现金流与资产负债表数据，暂无法执行排雷体检。',
        metrics: [
          { label: 'ST 风险状态', value: input.stStatus, tone: input.stStatus === 'NORMAL' ? 'positive' : 'negative' },
          {
            label: '近 60 日实质监管/风险',
            value: `${recent60dSevereRegulatory.length} 条`,
            tone: recent60dSevereRegulatory.length > 0 ? 'negative' : 'positive',
          },
        ],
        evidencePoints: landmineFlags.map((f) => `${f.title}：${f.detail}`),
        dataGapNote: '需同步真实财务三表以核验净现比、应收/存货与负债率。',
      };
    }

    const ocf = latestStmt.operatingCashFlowCny;
    const np = latestStmt.parentNetProfitCny;
    const ocfToNp = ocf !== null && np !== null && np > 0 ? ocf / np : null;
    const arInvRatioPct =
      latestStmt.totalAssetsCny !== null &&
      latestStmt.totalAssetsCny > 0 &&
      (latestStmt.accountsReceivableCny !== null || latestStmt.inventoryCny !== null)
        ? (((latestStmt.accountsReceivableCny ?? 0) + (latestStmt.inventoryCny ?? 0)) / latestStmt.totalAssetsCny) * 100
        : null;
    const cashToAssetsPct =
      latestStmt.totalAssetsCny !== null &&
      latestStmt.totalAssetsCny > 0 &&
      latestStmt.monetaryFundsCny !== null
        ? (latestStmt.monetaryFundsCny / latestStmt.totalAssetsCny) * 100
        : null;

    let score = 62;
    const evidence: string[] = [];

    if (ocf !== null && np !== null) {
      if (np > 0 && ocf < 0) {
        score -= 32;
        landmineFlags.push({
          code: 'PROFIT_CASH_DIVERGENCE',
          severity: 'HIGH',
          title: '纸面盈利与经营现金流严重背离',
          detail: `${latestStmt.reportName} 归母净利 ${formatCnyScale(np)}，但经营现金流净额为负（${formatCnyScale(ocf)}），存在回款恶化或业绩透支风险。`,
        });
        evidence.push(`归母净利为正但经营现金流为负（${formatCnyScale(ocf)}），触发高危排雷红线。`);
      } else if (ocfToNp !== null) {
        if (ocfToNp >= 1.0) {
          score += 18;
          evidence.push(`净现比（OCF/归母净利）达 ${ocfToNp.toFixed(2)}x，盈利真金白银回流。`);
        } else if (ocfToNp >= 0.7) {
          score += 6;
          evidence.push(`净现比 ${ocfToNp.toFixed(2)}x，回款质量尚可。`);
        } else {
          score -= 14;
          evidence.push(`净现比偏低（${ocfToNp.toFixed(2)}x），需核查应收账款账期与回款压力。`);
        }
      }
    }

    if (latestStmt.debtToAssetPct !== null) {
      if (!financialSector && latestStmt.debtToAssetPct >= 80) {
        score -= 22;
        landmineFlags.push({
          code: 'HIGH_LEVERAGE_NON_FINANCIAL',
          severity: 'HIGH',
          title: `非金融企业高资产负债率（${latestStmt.debtToAssetPct.toFixed(1)}%）`,
          detail: '杠杆水平过高，利率或信用环境波动下易产生偿债与再融资稀释压力。',
        });
        evidence.push(`资产负债率达 ${latestStmt.debtToAssetPct.toFixed(1)}%，偿债杠杆偏高。`);
      } else if (!financialSector && latestStmt.debtToAssetPct >= 68) {
        score -= 8;
        evidence.push(`资产负债率 ${latestStmt.debtToAssetPct.toFixed(1)}%，处于中等偏高区间。`);
      } else if (!financialSector && latestStmt.debtToAssetPct <= 45) {
        score += 10;
        evidence.push(`资产负债率仅 ${latestStmt.debtToAssetPct.toFixed(1)}%，资产负债表稳健。`);
      } else if (financialSector) {
        evidence.push(`金融属性标的资产负债率 ${latestStmt.debtToAssetPct.toFixed(1)}%（行业高杠杆常态，豁免非金融负债预警）。`);
      }
    }

    if (arInvRatioPct !== null && !financialSector) {
      if (arInvRatioPct >= 45) {
        score -= 12;
        landmineFlags.push({
          code: 'WORKING_CAPITAL_BLOATING',
          severity: 'MEDIUM',
          title: `应收+存货占总资产偏高（${arInvRatioPct.toFixed(1)}%）`,
          detail: '营运资本占用较重，需防范坏账计提或存货跌价减值冲击单季业绩。',
        });
        evidence.push(`应收账款与存货合计占总资产 ${arInvRatioPct.toFixed(1)}%，需警惕减值风险。`);
      } else if (arInvRatioPct <= 20) {
        score += 6;
        evidence.push(`应收+存货占总资产仅 ${arInvRatioPct.toFixed(1)}%，周转负担较轻。`);
      }
    }

    if (input.stStatus !== 'NORMAL') score -= 35;
    if (recent60dSevereRegulatory.length > 0) score -= 18;

    const finalScore = clampScore(score);
    const hasHighLandmine = landmineFlags.some((f) => f.severity === 'HIGH');

    return {
      id: 'cash_quality_landmine',
      name: '盈利含金量与排雷因子',
      weightPct: Math.round(FACTOR_WEIGHTS.cash_quality_landmine * 100),
      score: finalScore,
      signal: scoreToSignal(finalScore, hasHighLandmine),
      summary: hasHighLandmine
        ? '触发高危排雷红线（现金流背离/高杠杆/监管或 ST），建议中短线优先规避或待证伪。'
        : finalScore >= 66
          ? '经营现金流与资产负债表健康，无明显财务暴雷与监管红线。'
          : '存在部分回款或负债隐忧，需结合公告附注进一步核查。',
      metrics: [
        {
          label: '净现比 (OCF/归母净利)',
          value: ocfToNp !== null ? `${ocfToNp.toFixed(2)}x` : formatCnyScale(ocf),
          tone: ocfToNp !== null ? (ocfToNp >= 1 ? 'positive' : ocfToNp < 0.6 ? 'negative' : 'neutral') : ocf !== null && ocf < 0 ? 'negative' : 'muted',
        },
        {
          label: '资产负债率',
          value: formatPct(latestStmt.debtToAssetPct),
          tone:
            latestStmt.debtToAssetPct === null
              ? 'muted'
              : financialSector
                ? 'neutral'
                : latestStmt.debtToAssetPct >= 75
                  ? 'negative'
                  : latestStmt.debtToAssetPct <= 45
                    ? 'positive'
                    : 'neutral',
        },
        {
          label: '应收+存货 / 总资产',
          value: arInvRatioPct !== null ? `${arInvRatioPct.toFixed(1)}%` : financialSector ? '金融业不适用' : 'UNAVAILABLE',
          tone: arInvRatioPct !== null && !financialSector ? (arInvRatioPct >= 45 ? 'negative' : 'neutral') : 'muted',
        },
        {
          label: '货币资金 / 总资产',
          value: cashToAssetsPct !== null ? `${cashToAssetsPct.toFixed(1)}%` : 'UNAVAILABLE',
          tone: cashToAssetsPct !== null && cashToAssetsPct >= 18 ? 'positive' : 'neutral',
        },
        {
          label: '监管/ST 排雷状态',
          value:
            input.stStatus !== 'NORMAL'
              ? `${input.stStatus} 警示`
              : recent60dSevereRegulatory.length > 0
                ? `${recent60dSevereRegulatory.length} 条问询/风险`
                : '近 60 日无红线',
          tone: input.stStatus !== 'NORMAL' || recent60dSevereRegulatory.length > 0 ? 'negative' : 'positive',
        },
      ],
      evidencePoints: evidence,
      dataGapNote: null,
    };
  })();

  // ============================================================================
  // 3. 公告催化与事件驱动 (event_catalyst, 20%)
  // ============================================================================
  let catalystWindowText = '近 60 日无重大公告催化';
  let postEventReactionSummary = '暂无近期重大公告用于校验市场量价反馈。';
  const eventDim: MidShortFactorDimension = (() => {
    const recent90d = pitEvents.filter((e) => {
      const days = daysBetweenIsoDate(e.disclosedTime, asOfDate);
      return days !== null && days >= 0 && days <= 90;
    });

    if (recent90d.length === 0) {
      return {
        id: 'event_catalyst',
        name: '公告催化与事件驱动',
        weightPct: Math.round(FACTOR_WEIGHTS.event_catalyst * 100),
        score: null,
        signal: 'UNAVAILABLE',
        summary: '近 90 日尚未解析入库该标的的巨潮结构化事件，无法评估公告催化与事件后量价反馈。',
        metrics: [
          { label: '近 90 日结构化事件', value: '0 条', tone: 'muted' },
          { label: '卖方一致预期数据', value: 'UNAVAILABLE', tone: 'muted' },
        ],
        evidencePoints: [],
        dataGapNote: '请先在「情报事件与 PDF 溯源」或点击「一键同步财报与行情补齐因子」拉取并解析近期公告。',
      };
    }

    let score = 52;
    const evidence: string[] = [];
    let positiveCount = 0;
    let negativeCount = 0;

    for (const evt of recent90d.slice(0, 12)) {
      const daysAgo = daysBetweenIsoDate(evt.disclosedTime, asOfDate) ?? 30;
      const decay = daysAgo <= 7 ? 1.0 : daysAgo <= 20 ? 0.75 : daysAgo <= 45 ? 0.45 : 0.25;

      if (evt.eventType === 'EARNINGS' && evt.sentiment === 'POSITIVE') {
        score += 18 * decay;
        positiveCount += 1;
      } else if (evt.eventType === 'BUYBACK' || evt.eventType === 'DIVIDEND') {
        score += 12 * decay;
        positiveCount += 1;
      } else if (evt.eventType === 'STAKE_CHANGE' && (evt.sentiment === 'NEGATIVE' || evt.sentiment === 'RISK_ALERT')) {
        score -= 22 * decay;
        negativeCount += 1;
        if (daysAgo <= 30) {
          landmineFlags.push({
            code: 'MAJOR_HOLDER_REDUCTION',
            severity: 'MEDIUM',
            title: '近期重要股东减持压制',
            detail: `${evt.title}（${evt.disclosedTime.slice(0, 10)}），中短线反弹易受减持筹码抛压制约。`,
          });
        }
      } else if (evt.eventType === 'REGULATORY' || evt.eventType === 'RISK') {
        score -= 20 * decay;
        negativeCount += 1;
      } else if (evt.eventType === 'BOND_FINANCING') {
        score -= 8 * decay;
        negativeCount += 1;
      } else if (evt.sentiment === 'POSITIVE') {
        score += 6 * decay;
        positiveCount += 1;
      } else if (evt.sentiment === 'NEGATIVE' || evt.sentiment === 'RISK_ALERT') {
        score -= 10 * decay;
        negativeCount += 1;
      }
    }

    const leadEvent = recent90d[0];
    const leadDaysAgo = daysBetweenIsoDate(leadEvent.disclosedTime, asOfDate) ?? 0;
    if (leadDaysAgo <= 5) {
      catalystWindowText = `黄金发酵期（最新事件距今 ${leadDaysAgo} 天）`;
    } else if (leadDaysAgo <= 20) {
      catalystWindowText = `波段延续窗口（最新事件距今 ${leadDaysAgo} 天）`;
    } else if (leadDaysAgo <= 60) {
      catalystWindowText = `催化逐步钝化（最新事件距今 ${leadDaysAgo} 天）`;
    } else {
      catalystWindowText = `事件较久远（距今 ${leadDaysAgo} 天）`;
    }

    // Verify post-event price reaction from real daily bars (honest proxy for market expectation gap)
    let postEventReturnPct: number | null = null;
    if (bars.length >= 2) {
      const evtDate = leadEvent.disclosedTime.slice(0, 10);
      const beforeIdx = (() => {
        for (let i = bars.length - 1; i >= 0; i -= 1) {
          if (bars[i].date < evtDate) return i;
        }
        return -1;
      })();
      if (beforeIdx >= 0 && beforeIdx < bars.length - 1) {
        const baseClose = bars[beforeIdx].close;
        const endClose = currentPrice ?? bars[bars.length - 1].close;
        if (baseClose > 0 && endClose > 0) {
          postEventReturnPct = ((endClose - baseClose) / baseClose) * 100;
        }
      }
    }

    if (postEventReturnPct !== null) {
      const isPositiveLead =
        leadEvent.sentiment === 'POSITIVE' || leadEvent.eventType === 'BUYBACK' || leadEvent.eventType === 'DIVIDEND';
      const isNegativeLead =
        leadEvent.sentiment === 'NEGATIVE' ||
        leadEvent.sentiment === 'RISK_ALERT' ||
        leadEvent.eventType === 'REGULATORY';

      if (isPositiveLead && postEventReturnPct >= 3) {
        score += 10;
        postEventReactionSummary = `公告后累计涨跌幅 ${formatPct(postEventReturnPct, true)}，资金用真金白银确认正向催化。`;
      } else if (isPositiveLead && postEventReturnPct <= -4) {
        score -= 10;
        postEventReactionSummary = `公告偏正面但之后股价回落 ${formatPct(postEventReturnPct, true)}，警惕「利好兑现派发」或市场预期更高。`;
      } else if (isNegativeLead && postEventReturnPct >= 2) {
        score += 5;
        postEventReactionSummary = `利空公告后股价反涨 ${formatPct(postEventReturnPct, true)}，呈现一定「利空出尽承接」特征。`;
      } else if (isNegativeLead && postEventReturnPct <= -3) {
        score -= 8;
        postEventReactionSummary = `负面公告后股价续跌 ${formatPct(postEventReturnPct, true)}，资金仍在消化风险。`;
      } else {
        postEventReactionSummary = `最新事件披露以来股价变动 ${formatPct(postEventReturnPct, true)}，市场反应相对平淡。`;
      }
      evidence.push(postEventReactionSummary);
    }

    evidence.unshift(
      `近 90 日共 ${recent90d.length} 条结构化公告（正向 ${positiveCount} / 负向或警示 ${negativeCount}），最新为「${leadEvent.title}」（${leadEvent.disclosedTime.slice(0, 10)}）。`,
    );

    const finalScore = clampScore(score);
    return {
      id: 'event_catalyst',
      name: '公告催化与事件驱动',
      weightPct: Math.round(FACTOR_WEIGHTS.event_catalyst * 100),
      score: finalScore,
      signal: scoreToSignal(finalScore),
      summary:
        finalScore >= 66
          ? `近期具备正向公告催化且处于${catalystWindowText}，可跟踪资金承接持续性。`
          : finalScore >= 46
            ? `近期公告以常规治理/中性事件为主，缺乏强事件驱动催化。`
            : `存在减持/监管/风险类负面公告压制，或利好兑现后资金派发。`,
      metrics: [
        { label: '近 90 日正/负事件', value: `${positiveCount} 正 / ${negativeCount} 负（共 ${recent90d.length}）`, tone: positiveCount > negativeCount ? 'positive' : negativeCount > positiveCount ? 'negative' : 'neutral' },
        { label: '催化时效窗口', value: catalystWindowText, tone: leadDaysAgo <= 20 ? 'positive' : 'neutral' },
        {
          label: '公告后量价反馈',
          value: postEventReturnPct !== null ? formatPct(postEventReturnPct, true) : 'UNAVAILABLE',
          tone: postEventReturnPct !== null ? (postEventReturnPct >= 2 ? 'positive' : postEventReturnPct <= -3 ? 'negative' : 'neutral') : 'muted',
        },
        { label: '卖方一致预期', value: 'UNAVAILABLE（仅核验量价反馈）', tone: 'muted' },
      ],
      evidencePoints: evidence,
      dataGapNote: '未接入卖方一致预期数据库（UNAVAILABLE），严禁编造“超预期幅度”，已改用公告后真实量价反馈校验。',
    };
  })();

  // ============================================================================
  // 4. 估值安全边际与赔率 (valuation_odds, 15%)
  // ============================================================================
  const valuationDim: MidShortFactorDimension = (() => {
    const basic = input.dailyBasic;
    if (!basic) {
      return {
        id: 'valuation_odds',
        name: '估值安全边际与赔率',
        weightPct: Math.round(FACTOR_WEIGHTS.valuation_odds * 100),
        score: null,
        signal: 'UNAVAILABLE',
        summary: '缺少 Tushare 每日估值指标（PE-TTM / PB / 股息率 / 市值），暂无法评估赔率与防御垫。',
        metrics: [
          { label: 'PE-TTM / PB', value: 'UNAVAILABLE', tone: 'muted' },
          { label: '股息率 (TTM)', value: 'UNAVAILABLE', tone: 'muted' },
        ],
        evidencePoints: [],
        dataGapNote: '点击「一键同步财报与行情补齐因子」拉取真实每日估值指标。',
      };
    }

    let score = 52;
    const evidence: string[] = [];
    const pe = basic.peTtm;
    const pb = basic.pb;
    const dv = basic.dvTtmPct;
    const mvYi = basic.totalMvCny !== null ? basic.totalMvCny / 1e8 : null;
    const roe = latestStmt?.roePct ?? null;
    const roeToPb = roe !== null && pb !== null && pb > 0 ? roe / pb : null;

    if (pe !== null) {
      if (pe < 0) {
        score -= 18;
        evidence.push(`PE-TTM 为负（亏损状态），中短线缺乏盈利估值锚。`);
      } else if (pe <= 15) {
        score += 14;
        evidence.push(`PE-TTM ${pe.toFixed(1)}x，处于低估值安全边际区间。`);
      } else if (pe <= 30) {
        score += 5;
        evidence.push(`PE-TTM ${pe.toFixed(1)}x，估值处于合理区间。`);
      } else if (pe >= 65) {
        score -= 15;
        evidence.push(`PE-TTM 高达 ${pe.toFixed(1)}x，高估值透支预期，需强业绩兑现支撑。`);
      } else if (pe >= 45) {
        score -= 7;
        evidence.push(`PE-TTM ${pe.toFixed(1)}x 偏高，波动弹性与回撤风险并存。`);
      }
    }

    if (dv !== null) {
      if (dv >= 4.0) {
        score += 14;
        evidence.push(`股息率（TTM）达 ${dv.toFixed(2)}%，具备较强高股息向下防御垫。`);
      } else if (dv >= 2.5) {
        score += 6;
        evidence.push(`股息率（TTM）${dv.toFixed(2)}%，提供一定分红缓冲。`);
      }
    }

    if (roeToPb !== null) {
      if (roeToPb >= 6.0) {
        score += 10;
        evidence.push(`隐含资本回报率（ROE/PB）=${roeToPb.toFixed(1)}%，盈利能力与市净率匹配度优。`);
      } else if (roeToPb <= 2.0) {
        score -= 8;
        evidence.push(`ROE/PB 仅 ${roeToPb.toFixed(1)}%，当前市净率对资本回报溢价较高。`);
      }
    }

    const mvTier =
      mvYi === null
        ? 'UNAVAILABLE'
        : mvYi >= 1000
          ? `大盘蓝筹（${mvYi.toFixed(0)}亿）`
          : mvYi >= 200
            ? `中盘成长（${mvYi.toFixed(0)}亿）`
            : `小盘弹性（${mvYi.toFixed(0)}亿）`;

    const finalScore = clampScore(score);
    return {
      id: 'valuation_odds',
      name: '估值安全边际与赔率',
      weightPct: Math.round(FACTOR_WEIGHTS.valuation_odds * 100),
      score: finalScore,
      signal: scoreToSignal(finalScore),
      summary:
        finalScore >= 66
          ? '估值赔率与股息/ROE 匹配度占优，回撤安全垫较厚。'
          : finalScore >= 46
            ? '估值总体中性，中短线收益更多依赖业绩边际变化与催化。'
            : '当前估值偏贵或处于亏损态，需严格依托右侧趋势与止损纪律。',
      metrics: [
        {
          label: 'PE-TTM / PB',
          value: `${pe !== null ? `${pe.toFixed(1)}x` : 'N/A'} / ${pb !== null ? `${pb.toFixed(2)}x` : 'N/A'}`,
          tone: pe !== null && pe > 0 && pe <= 20 ? 'positive' : pe !== null && (pe < 0 || pe >= 60) ? 'negative' : 'neutral',
        },
        {
          label: '股息率 (TTM)',
          value: dv !== null ? `${dv.toFixed(2)}%` : 'UNAVAILABLE',
          tone: dv !== null && dv >= 3.5 ? 'positive' : 'neutral',
        },
        {
          label: 'ROE / PB 性价比',
          value: roeToPb !== null ? `${roeToPb.toFixed(1)}%` : 'UNAVAILABLE',
          tone: roeToPb !== null ? (roeToPb >= 6 ? 'positive' : roeToPb <= 2 ? 'negative' : 'neutral') : 'muted',
        },
        { label: '总市值风格', value: mvTier, tone: 'neutral' },
      ],
      evidencePoints: evidence,
      dataGapNote: roe === null ? '缺少最新 PIT 财报 ROE，暂无法计算 PB-ROE 性价比。' : null,
    };
  })();

  // ============================================================================
  // 5. 量价动量与筹码换手 (momentum_chips, 15%)
  // ============================================================================
  let ma20Value: number | null = null;
  let biasMa20Pct: number | null = null;
  let highBiasOverheated = false;
  const momentumDim: MidShortFactorDimension = (() => {
    if (bars.length < 20 || currentPrice === null) {
      return {
        id: 'momentum_chips',
        name: '量价动量与筹码换手',
        weightPct: Math.round(FACTOR_WEIGHTS.momentum_chips * 100),
        score: null,
        signal: 'UNAVAILABLE',
        summary: `前复权日线仅 ${bars.length} 根（需 ≥20 根），暂无法计算 MA20 乖离、波段动量与相对量比。`,
        metrics: [{ label: '已落库前复权日线', value: `${bars.length} 根`, tone: 'muted' }],
        evidencePoints: [],
        dataGapNote: '点击「一键同步财报与行情补齐因子」拉取真实历史前复权日线。',
      };
    }

    const closes = bars.map((b) => b.close);
    const lastClose = currentPrice;
    const ret5d = bars.length >= 6 ? ((lastClose - closes[closes.length - 6]) / closes[closes.length - 6]) * 100 : null;
    const ret20d = bars.length >= 21 ? ((lastClose - closes[closes.length - 21]) / closes[closes.length - 21]) * 100 : null;
    const ret60d = bars.length >= 61 ? ((lastClose - closes[closes.length - 61]) / closes[closes.length - 61]) * 100 : null;

    const ma20Slice = closes.slice(-20);
    ma20Value = ma20Slice.reduce((a, b) => a + b, 0) / ma20Slice.length;
    biasMa20Pct = ((lastClose - ma20Value) / ma20Value) * 100;

    const ma60Value =
      closes.length >= 60 ? closes.slice(-60).reduce((a, b) => a + b, 0) / 60 : null;

    const volSlice20 = bars.slice(-20).map((b) => b.volumeLots).filter((v) => v > 0);
    const avgVol20 = volSlice20.length > 0 ? volSlice20.reduce((a, b) => a + b, 0) / volSlice20.length : null;
    const rvol20 =
      avgVol20 !== null && avgVol20 > 0 && latestBar && latestBar.volumeLots > 0
        ? latestBar.volumeLots / avgVol20
        : null;

    const recent60Bars = bars.slice(-60);
    const high60 = Math.max(...recent60Bars.map((b) => b.high));
    const low60 = Math.min(...recent60Bars.map((b) => b.low));
    const rangePos60Pct = high60 > low60 ? ((lastClose - low60) / (high60 - low60)) * 100 : null;

    const turnoverPct = input.dailyBasic?.turnoverRatePct ?? null;

    let score = 50;
    const evidence: string[] = [];

    // Trend alignment
    if (ma60Value !== null && lastClose > ma20Value && ma20Value > ma60Value) {
      score += 16;
      evidence.push(`现价站上 MA20（¥${ma20Value.toFixed(2)}）且 MA20>MA60（¥${ma60Value.toFixed(2)}），右侧多头排列成形。`);
    } else if (lastClose > ma20Value) {
      score += 8;
      evidence.push(`现价位于 MA20（¥${ma20Value.toFixed(2)}）上方，短线趋势偏强。`);
    } else if (ma60Value !== null && lastClose < ma20Value && lastClose < ma60Value) {
      score -= 14;
      evidence.push(`现价跌破 MA20 与 MA60，处于左侧下行趋势，中短线不宜盲目抄底。`);
    } else {
      score -= 6;
      evidence.push(`现价位于 MA20（¥${ma20Value.toFixed(2)}）下方，筹码承压。`);
    }

    // Swing bias discipline (anti-chasing)
    if (biasMa20Pct >= 15) {
      highBiasOverheated = true;
      score -= 14;
      evidence.push(`MA20 乖离率达 +${biasMa20Pct.toFixed(1)}%，短期涨幅过快，存在均值回归与获利盘兑现风险（防追高）。`);
    } else if (biasMa20Pct >= 2 && biasMa20Pct <= 10) {
      score += 8;
      evidence.push(`MA20 乖离率 +${biasMa20Pct.toFixed(1)}%，处于健康右侧顺势区间。`);
    }

    // Volume-price structure & distribution detection
    if (rvol20 !== null) {
      if (biasMa20Pct >= 10 && rvol20 >= 2.0 && ret5d !== null && ret5d < 2.5) {
        score -= 14;
        evidence.push(`高位放量滞涨警示：20 日相对量比 ${rvol20.toFixed(2)}x 但近 5 日仅 ${formatPct(ret5d, true)}，警惕主力筹码派发。`);
      } else if (rvol20 >= 1.25 && rvol20 <= 2.5 && ret5d !== null && ret5d > 0 && lastClose > ma20Value) {
        score += 10;
        evidence.push(`温和放量上行（相对量比 ${rvol20.toFixed(2)}x），量价配合良好。`);
      } else if (rvol20 < 0.65 && lastClose < ma20Value) {
        evidence.push(`缩量弱势整理（相对量比 ${rvol20.toFixed(2)}x），等待放量拐点信号。`);
      }
    }

    if (turnoverPct !== null && turnoverPct >= 15) {
      score -= 6;
      evidence.push(`日换手率高达 ${turnoverPct.toFixed(2)}%，筹码分歧剧烈，短线波动显著放大。`);
    }

    const finalScore = clampScore(score);
    return {
      id: 'momentum_chips',
      name: '量价动量与筹码换手',
      weightPct: Math.round(FACTOR_WEIGHTS.momentum_chips * 100),
      score: finalScore,
      signal: scoreToSignal(finalScore),
      summary: highBiasOverheated
        ? '右侧趋势偏强但 MA20 乖离过高，中短线防追高，宜等待回踩均线确认。'
        : finalScore >= 66
          ? '量价配合健康，右侧均线多头结构清晰，筹码承接顺畅。'
          : finalScore >= 46
            ? '处于震荡整理期，等待放量突破或方向明朗。'
            : '处于均线压制或放量滞涨格局，暂不具备高胜率右侧买点。',
      metrics: [
        {
          label: '5日 / 20日 / 60日涨跌',
          value: `${formatPct(ret5d, true)} / ${formatPct(ret20d, true)} / ${formatPct(ret60d, true)}`,
          tone: ret20d !== null ? (ret20d > 0 ? 'positive' : 'negative') : 'neutral',
        },
        {
          label: 'MA20 偏离度',
          value: `${biasMa20Pct >= 0 ? '+' : ''}${biasMa20Pct.toFixed(2)}%（MA20 ¥${ma20Value.toFixed(2)}）`,
          tone: biasMa20Pct >= 15 ? 'negative' : biasMa20Pct >= 0 ? 'positive' : 'negative',
        },
        {
          label: '20日相对量比 (RVOL)',
          value: rvol20 !== null ? `${rvol20.toFixed(2)}x` : 'UNAVAILABLE',
          tone: rvol20 !== null && rvol20 >= 1.2 && rvol20 <= 2.5 ? 'positive' : 'neutral',
        },
        {
          label: '日换手率 / 60日分位',
          value: `${turnoverPct !== null ? `${turnoverPct.toFixed(2)}%` : 'N/A'} / ${rangePos60Pct !== null ? `${rangePos60Pct.toFixed(0)}%` : 'N/A'}`,
          tone: 'neutral',
        },
      ],
      evidencePoints: evidence,
      dataGapNote: turnoverPct === null ? '缺少每日换手率指标，仅依据成交量比评估筹码活跃度。' : null,
    };
  })();

  // ============================================================================
  // 6. A 股微观交易约束与波动止损预算 (microstructure_risk, 10%)
  // ============================================================================
  let atr14Pct: number | null = null;
  let atr14Cny: number | null = null;
  const microDim: MidShortFactorDimension = (() => {
    const limits =
      prevClose !== null && prevClose > 0
        ? calculatePriceLimits(prevClose, input.board, input.stStatus, input.asOfDate)
        : null;

    if (bars.length < 15 || currentPrice === null) {
      return {
        id: 'microstructure_risk',
        name: '微观交易约束与波动止损',
        weightPct: Math.round(FACTOR_WEIGHTS.microstructure_risk * 100),
        score: null,
        signal: 'UNAVAILABLE',
        summary: '前复权日线不足 15 根，暂无法测算真实 ATR(14) 波动率与日均成交额流动性约束。',
        metrics: [
          {
            label: '板块涨跌停约束',
            value: limits ? `±${Math.round(limits.limitRatio * 100)}%（T+1）` : `${input.board}（T+1）`,
            tone: 'neutral',
          },
        ],
        evidencePoints: [],
        dataGapNote: '需补齐 ≥15 根历史日线以计算 ATR(14) 统计止损观察带。',
      };
    }

    // True Range & ATR(14)
    const trs: number[] = [];
    for (let i = Math.max(1, bars.length - 14); i < bars.length; i += 1) {
      const b = bars[i];
      const pc = bars[i - 1].close;
      const tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
      trs.push(tr);
    }
    atr14Cny = trs.length > 0 ? trs.reduce((a, b) => a + b, 0) / trs.length : null;
    atr14Pct = atr14Cny !== null && currentPrice > 0 ? (atr14Cny / currentPrice) * 100 : null;

    // 20D annualized vol
    const rets: number[] = [];
    for (let i = Math.max(1, bars.length - 20); i < bars.length; i += 1) {
      const r = (bars[i].close - bars[i - 1].close) / bars[i - 1].close;
      if (Number.isFinite(r)) rets.push(r);
    }
    let annualVol20dPct: number | null = null;
    if (rets.length >= 5) {
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const variance = rets.reduce((acc, r) => acc + (r - mean) ** 2, 0) / Math.max(1, rets.length - 1);
      annualVol20dPct = Math.sqrt(variance) * Math.sqrt(252) * 100;
    }

    const turnoverSlice = bars
      .slice(-20)
      .map((b) => (Number.isFinite(b.volumeLots) && b.volumeLots > 0 && b.close > 0 ? b.close * b.volumeLots * 100 : 0))
      .filter((v) => v > 0);
    const turnoverEstimated = turnoverSlice.length > 0;
    const avgTurnover20dCny =
      turnoverSlice.length > 0 ? turnoverSlice.reduce((a, b) => a + b, 0) / turnoverSlice.length : null;

    let score = 68;
    const evidence: string[] = [];

    if (avgTurnover20dCny !== null) {
      if (avgTurnover20dCny < 5e7) {
        score -= 28;
        landmineFlags.push({
          code: 'LOW_LIQUIDITY_TURNOVER',
          severity: 'MEDIUM',
          title: `近 20 日日均成交额不足 5000 万（${formatCnyScale(avgTurnover20dCny)}）`,
          detail: '流动性偏薄，中短线进出存在明显冲击滑点与跌停锁死风险。',
        });
        evidence.push(`日均成交额仅 ${formatCnyScale(avgTurnover20dCny)}，流动性偏弱。`);
      } else if (avgTurnover20dCny >= 3e8) {
        score += 12;
        evidence.push(`近 20 日日均成交额 ${formatCnyScale(avgTurnover20dCny)}，流动性充裕、滑点可控。`);
      } else {
        evidence.push(`近 20 日日均成交额 ${formatCnyScale(avgTurnover20dCny)}，流动性处于常规区间。`);
      }
    }

    if (atr14Pct !== null) {
      if (atr14Pct >= 5.5) {
        score -= 16;
        evidence.push(`ATR(14) 占现价 ${atr14Pct.toFixed(2)}%，日内振幅偏大，中短线仓位需按波动率下调。`);
      } else if (atr14Pct <= 2.5) {
        score += 8;
        evidence.push(`ATR(14) 占现价 ${atr14Pct.toFixed(2)}%，波动率平稳易于设定止损观察带。`);
      } else {
        evidence.push(`ATR(14) 占现价 ${atr14Pct.toFixed(2)}%，波动幅度适中。`);
      }
    }

    if (limits) {
      const pctLabel = Math.round(limits.limitRatio * 100);
      evidence.push(
        `适用 ${input.board} ±${pctLabel}% 涨跌停（参考涨停 ¥${limits.upperLimitPrice.toFixed(2)} / 跌停 ¥${limits.lowerLimitPrice.toFixed(2)}），买入后次日方可卖出（T+1 隔夜风险）。`,
      );
    }

    const finalScore = clampScore(score);
    return {
      id: 'microstructure_risk',
      name: '微观交易约束与波动止损',
      weightPct: Math.round(FACTOR_WEIGHTS.microstructure_risk * 100),
      score: finalScore,
      signal: scoreToSignal(finalScore),
      summary:
        finalScore >= 66
          ? '成交流动性充裕、日内波动可控，适合执行标准中短线纪律。'
          : finalScore >= 46
            ? '波动率或涨跌停弹性偏高，建议缩小单笔仓位并拉宽观察止损带。'
            : '流动性偏薄或剧烈高波动，冲击成本与 T+1 隔夜回撤风险较高。',
      metrics: [
        {
          label: 'ATR(14) 振幅占比',
          value: atr14Pct !== null && atr14Cny !== null ? `${atr14Pct.toFixed(2)}%（¥${atr14Cny.toFixed(2)}）` : 'UNAVAILABLE',
          tone: atr14Pct !== null ? (atr14Pct >= 5.5 ? 'negative' : atr14Pct <= 2.8 ? 'positive' : 'neutral') : 'muted',
        },
        {
          label: '20日年化波动率',
          value: annualVol20dPct !== null ? `${annualVol20dPct.toFixed(1)}%` : 'UNAVAILABLE',
          tone: annualVol20dPct !== null && annualVol20dPct >= 45 ? 'negative' : 'neutral',
        },
        {
          label: turnoverEstimated ? '20日估算日均成交额' : '20日日均成交额',
          value: formatCnyScale(avgTurnover20dCny),
          tone: avgTurnover20dCny !== null ? (avgTurnover20dCny < 5e7 ? 'negative' : avgTurnover20dCny >= 3e8 ? 'positive' : 'neutral') : 'muted',
        },
        {
          label: '涨跌停与 T+1 规则',
          value: limits ? `±${Math.round(limits.limitRatio * 100)}% · T+1` : `${input.board} · T+1`,
          tone: 'neutral',
        },
      ],
      evidencePoints: evidence,
      dataGapNote: null,
    };
  })();

  // ============================================================================
  // Composite Score, Regime Classification & Mid-Short Playbook
  // ============================================================================
  const dimensions: MidShortFactorDimension[] = [
    earningsDim,
    cashQualityDim,
    eventDim,
    valuationDim,
    momentumDim,
    microDim,
  ];

  const availableDims = dimensions.filter((d) => d.score !== null);
  const dataCoveragePct = Math.round((availableDims.length / dimensions.length) * 100);

  let compositeScore: number | null = null;
  if (availableDims.length >= 2) {
    let weightedSum = 0;
    let totalWeight = 0;
    for (const d of availableDims) {
      const w = FACTOR_WEIGHTS[d.id];
      weightedSum += (d.score as number) * w;
      totalWeight += w;
    }
    compositeScore = totalWeight > 0 ? clampScore(weightedSum / totalWeight) : null;
    if (landmineFlags.some((f) => f.severity === 'HIGH') && compositeScore !== null) {
      // Hard landmine caps composite conviction strictly below 42
      compositeScore = Math.min(compositeScore, 42);
    }
  }

  const hasHighLandmine = landmineFlags.some((f) => f.severity === 'HIGH');
  let regimeTag: MidShortRegimeTag = '数据不足待同步';
  if (availableDims.length < 2 || compositeScore === null) {
    regimeTag = '数据不足待同步';
  } else if (hasHighLandmine) {
    regimeTag = '排雷规避';
  } else if (highBiasOverheated) {
    regimeTag = '高乖离防追高';
  } else if (
    compositeScore >= 64 &&
    (momentumDim.score === null || momentumDim.score >= 56) &&
    ((earningsDim.score ?? 50) >= 58 || (eventDim.score ?? 50) >= 62)
  ) {
    regimeTag = '右侧景气共振';
  } else if ((eventDim.score ?? 0) >= 62 && compositeScore >= 52) {
    regimeTag = '事件催化观察';
  } else if ((valuationDim.score ?? 0) >= 62 && (momentumDim.score ?? 100) < 52) {
    regimeTag = '低估防御等待右侧';
  } else if (compositeScore >= 52) {
    regimeTag = '事件催化观察';
  } else {
    regimeTag = '低估防御等待右侧';
  }

  // Statistical Stop-Loss / Observation Band (strictly statistical research reference, never auto-trade)
  let statisticalStopBand = '缺少历史日线，暂无法测算 ATR 统计波动观察带。';
  if (currentPrice !== null && atr14Cny !== null && atr14Pct !== null) {
    const stop15 = Math.max(0.01, currentPrice - 1.5 * atr14Cny);
    const stop20 = Math.max(0.01, currentPrice - 2.0 * atr14Cny);
    const ma20Note = ma20Value !== null ? `；MA20 动态参考 ¥${ma20Value.toFixed(2)}` : '';
    statisticalStopBand = `纯统计波动观察带（非下单指令）：1.5×ATR ≈ ¥${stop15.toFixed(2)}（-${(1.5 * atr14Pct).toFixed(1)}%） / 2.0×ATR ≈ ¥${stop20.toFixed(2)}（-${(2.0 * atr14Pct).toFixed(1)}%）${ma20Note}`;
  }

  const observationTriggers: string[] = [];
  if (regimeTag === '排雷规避') {
    observationTriggers.push('存在高危排雷红线，需先通过最新公告或下期财报彻底证伪风险后再行评估。');
  } else if (regimeTag === '高乖离防追高') {
    observationTriggers.push(`当前相对 MA20 偏离 ${biasMa20Pct !== null ? `+${biasMa20Pct.toFixed(1)}%` : '偏高'}，优先等待缩量回踩均线或横盘消化乖离。`);
  } else if (regimeTag === '右侧景气共振') {
    observationTriggers.push('盈利/事件与右侧均线结构共振，重点观察 5–20 日内放量承接与回调不破 MA20。');
  } else if (regimeTag === '低估防御等待右侧') {
    observationTriggers.push('估值具备安全垫但右侧动量尚未转强，宜等待放量站稳 MA20 或明确业绩催化。');
  } else {
    observationTriggers.push('持续跟踪近期财报/公告催化兑现进度与量能变化，避免在数据缺口下重仓博弈。');
  }
  if (input.holdingsShares > 0) {
    observationTriggers.push(`当前真实账簿持有 ${input.holdingsShares.toLocaleString()} 股，任何调仓均须回到组合风控模块复核 T+1 与仓位上限。`);
  }

  const invalidationConditions: string[] = [
    '下一报告期扣非净利润同比转负或经营现金流与净利润出现显著背离。',
    '盘中或收盘有效跌破 2.0×ATR 统计波动下沿且放量无法收回 MA20。',
    '新增重要股东大额减持计划、交易所监管问询或业绩预告下修。',
  ];

  const playbook: MidShortPlaybook = {
    horizonLabel: '中短线波段与事件驱动（5–60 交易日）',
    catalystWindow: catalystWindowText,
    postEventReaction: postEventReactionSummary,
    observationTriggers,
    statisticalStopBand,
    invalidationConditions,
    consensusGapNotice:
      '系统未接入卖方一致预期数据库（UNAVAILABLE），严禁编造“超预期幅度”；请结合公告后量价反馈与 PDF 原文人工核验预期差。',
  };

  return {
    symbol: input.symbol,
    secName: input.secName,
    board: input.board,
    stStatus: input.stStatus,
    asOfDate,
    currentPriceCny: currentPrice,
    compositeScore,
    dataCoveragePct,
    availableDimensionCount: availableDims.length,
    totalDimensionCount: dimensions.length,
    regimeTag,
    landmineFlags,
    dimensions,
    playbook,
    dataFreshness: {
      latestFinancialReport: latestStmt ? `${latestStmt.reportName}（公告日 ${latestStmt.disclosedDate}）` : null,
      financialPeriodCount: pitFinancials.length,
      dailyBarCount: bars.length,
      latestBarDate: latestBar?.date ?? null,
      dailyBasicDate: input.dailyBasic?.tradeDate ?? null,
      recentEventCount: pitEvents.length,
    },
    computedAt: new Date().toISOString(),
  };
}

/**
 * Compact deterministic summary passed into DeepSeek Q&A / Deep Report prompts so every LLM answer
 * is grounded in exact computed A-share mid-short factors rather than guessed numbers.
 */
export function buildMidShortQaContextSummary(decomp: MidShortFactorDecomposition): Record<string, unknown> {
  return {
    symbol: decomp.symbol,
    secName: decomp.secName,
    board: decomp.board,
    stStatus: decomp.stStatus,
    asOfDate: decomp.asOfDate,
    currentPriceCny: decomp.currentPriceCny,
    compositeScore: decomp.compositeScore,
    regimeTag: decomp.regimeTag,
    dataCoveragePct: decomp.dataCoveragePct,
    landmineFlags: decomp.landmineFlags,
    dimensions: decomp.dimensions.map((d) => ({
      id: d.id,
      name: d.name,
      weightPct: d.weightPct,
      score: d.score,
      signal: d.signal,
      summary: d.summary,
      metrics: d.metrics.map((m) => `${m.label}: ${m.value}`),
      evidencePoints: d.evidencePoints,
      dataGapNote: d.dataGapNote,
    })),
    playbook: decomp.playbook,
    dataFreshness: decomp.dataFreshness,
  };
}
