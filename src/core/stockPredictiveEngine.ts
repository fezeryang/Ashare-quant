import { computeDcfAndSensitivityValuation } from './financialModel.ts';
import type {
  AShareBoard,
  DailyBar,
  DcfAssumptionInput,
  FinancialStatementRecord,
  MarketSectorStructureSnapshot,
  MidShortFactorDecomposition,
  ReverseDcfInsight,
  SectorStructureItem,
  StStatus,
  StockDailyBasicMetrics,
  StockDimensionScore,
  StockFullDiagnosisSnapshot,
  StockPredictiveScenario,
  StockSectorStanding,
  StockTechnicalIndicators,
  StockValuationAnchor,
} from '../domain/types.ts';

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sma(vals: readonly number[], period: number): number | null {
  if (vals.length < period || period <= 0) return null;
  let s = 0;
  for (let i = vals.length - period; i < vals.length; i += 1) {
    s += vals[i];
  }
  return s / period;
}

function emaSeries(vals: readonly number[], period: number): number[] {
  if (vals.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [vals[0]];
  for (let i = 1; i < vals.length; i += 1) {
    out.push(vals[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

/**
 * Pure deterministic A-share technical, chip-cost (VWAP proxy), and support/resistance engine.
 * Never fabricates missing bars; explicitly flags UNAVAILABLE / insufficient bars.
 */
export function computeStockTechnicalIndicators(
  rawBars: readonly DailyBar[],
): StockTechnicalIndicators | null {
  const bars = [...rawBars]
    .filter((b) => Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (bars.length < 5 || bars.length!==rawBars.length || bars.some((b,i)=>
    (i>0 && b.date===bars[i-1].date) || b.adjustment!==bars[0].adjustment ||
    ![b.low,b.high,b.volumeLots,b.open].every(Number.isFinite) || b.low<=0 || b.volumeLots<0 ||
    b.low>Math.min(b.open,b.close) || b.high<Math.max(b.open,b.close))) return null;

  const latest = bars[bars.length - 1];
  const prev = bars.length >= 2 ? bars[bars.length - 2] : null;
  const closes = bars.map((b) => b.close);
  const lastClose = latest.close;
  const changePct =
    prev && prev.close > 0 ? round2(((lastClose - prev.close) / prev.close) * 100) : null;

  const ma5Val = sma(closes, 5);
  const ma10Val = sma(closes, 10);
  const ma20Val = sma(closes, 20);
  const ma60Val = sma(closes, 60);

  // MACD (12, 26, 9)
  let macdDif: number | null = null;
  let macdDea: number | null = null;
  let macdHist: number | null = null;
  let macdSignal: StockTechnicalIndicators['macdSignal'] = '样本不足';

  if (closes.length >= 26) {
    const ema12 = emaSeries(closes, 12);
    const ema26 = emaSeries(closes, 26);
    const difSeries = closes.map((_, i) => ema12[i] - ema26[i]);
    const deaSeries = emaSeries(difSeries, 9);
    const histSeries = difSeries.map((d, i) => (d - deaSeries[i]) * 2);

    const lastIdx = closes.length - 1;
    macdDif = Number(difSeries[lastIdx].toFixed(3));
    macdDea = Number(deaSeries[lastIdx].toFixed(3));
    macdHist = Number(histSeries[lastIdx].toFixed(3));
    const prevHist = histSeries[lastIdx - 1] ?? 0;

    if (prevHist <= 0 && macdHist > 0) {
      macdSignal = '金叉放量';
    } else if (macdDif > macdDea && macdHist >= prevHist) {
      macdSignal = '多头扩张';
    } else if (macdDif > macdDea && macdHist < prevHist) {
      macdSignal = '多头钝化';
    } else if (macdDif <= macdDea && macdHist > prevHist && macdHist < 0) {
      macdSignal = '空头底背离迹象';
    } else {
      macdSignal = '死叉走弱';
    }
  }

  // RSI (14)
  let rsi14: number | null = null;
  if (closes.length >= 15) {
    let gains = 0;
    let losses = 0;
    for (let i = closes.length - 14; i < closes.length; i += 1) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses += -diff;
    }
    const avgGain = gains / 14;
    const avgLoss = losses / 14;
    rsi14 = avgLoss <= 1e-9 ? (avgGain<=1e-9?null:100) : round2(100 - 100 / (1 + avgGain / avgLoss));
  }

  // KDJ (9, 3, 3)
  let kdjK: number | null = null;
  let kdjD: number | null = null;
  let kdjJ: number | null = null;
  if (bars.length >= 9) {
    let k = 50;
    let d = 50;
    for (let i = 8; i < bars.length; i += 1) {
      let low9 = Infinity;
      let high9 = -Infinity;
      for (let j = i - 8; j <= i; j += 1) {
        if (bars[j].low < low9) low9 = bars[j].low;
        if (bars[j].high > high9) high9 = bars[j].high;
      }
      const rsv = high9 > low9 ? ((bars[i].close - low9) / (high9 - low9)) * 100 : 50;
      k = (2 / 3) * k + (1 / 3) * rsv;
      d = (2 / 3) * d + (1 / 3) * k;
    }
    kdjK = round2(k);
    kdjD = round2(d);
    kdjJ = round2(3 * k - 2 * d);
  }

  // ATR (14)
  let atr14: number | null = null;
  let atrPct: number | null = null;
  if (bars.length >= 15) {
    let trSum = 0;
    for (let i = bars.length - 14; i < bars.length; i += 1) {
      const b = bars[i];
      const pClose = bars[i - 1].close;
      const tr = Math.max(b.high - b.low, Math.abs(b.high - pClose), Math.abs(b.low - pClose));
      trSum += tr;
    }
    atr14 = round2(trSum / 14);
    atrPct = lastClose > 0 ? round2((atr14 / lastClose) * 100) : null;
  }

  // Volume Ratio vs prior 20D avg
  let volRatio20d: number | null = null;
  if (bars.length >= 21 && latest.volumeLots > 0) {
    const winStart = Math.max(0, bars.length - 21);
    const prior = bars.slice(winStart, bars.length - 1).filter((b) => b.volumeLots > 0);
    if (prior.length === 20) {
      const avgVol = prior.reduce((s, b) => s + b.volumeLots, 0) / prior.length;
      if (avgVol > 0) volRatio20d = round2(latest.volumeLots / avgVol);
    }
  }

  // VWAP-20 & VWAP-60 (proxy for short/medium-term market chip holding cost)
  const computeVwap = (windowLen: number): number | null => {
    const slice = bars.slice(-Math.min(bars.length, windowLen));
    if (slice.length < windowLen) return null;
    let pvSum = 0;
    let vSum = 0;
    for (const b of slice) {
      const typPrice = (b.high + b.low + b.close) / 3;
      const w = b.volumeLots;
      pvSum += typPrice * w;
      vSum += w;
    }
    return vSum > 0 ? round2(pvSum / vSum) : null;
  };
  const vwap20 = computeVwap(20);
  const vwap60 = computeVwap(60);
  const priceVsVwap20Pct =
    vwap20 && vwap20 > 0 ? round2(((lastClose - vwap20) / vwap20) * 100) : null;
  const priceVsVwap60Pct =
    vwap60 && vwap60 > 0 ? round2(((lastClose - vwap60) / vwap60) * 100) : null;

  // 20D & 60D price range positions + swing support/resistance
  const slice20 = bars.slice(-Math.min(bars.length, 20));
  const high20 = Math.max(...slice20.map((b) => b.high));
  const low20 = Math.min(...slice20.map((b) => b.low));
  const posIn20dRangePct =
    high20 > low20 ? round2(clamp(((lastClose - low20) / (high20 - low20)) * 100, 0, 100)) : 50;

  const slice60 = bars.slice(-Math.min(bars.length, 60));
  const high60 = Math.max(...slice60.map((b) => b.high));
  const low60 = Math.min(...slice60.map((b) => b.low));
  const posIn60dRangePct =
    bars.length >= 60 && high60 > low60
      ? round2(clamp(((lastClose - low60) / (high60 - low60)) * 100, 0, 100))
      : null;

  const supportRaw: Array<{ label: string; price: number }> = [];
  const resistRaw: Array<{ label: string; price: number }> = [];

  const pushLevel = (label: string, price: number | null) => {
    if (price === null || !Number.isFinite(price) || price <= 0) return;
    const p = round2(price);
    if (p <= lastClose * 1.002) supportRaw.push({ label, price: p });
    if (p >= lastClose * 0.998) resistRaw.push({ label, price: p });
  };
  pushLevel('MA5 短期均线', ma5Val);
  pushLevel('MA20 生命线', ma20Val);
  pushLevel('20日筹码成本(VWAP)', vwap20);
  pushLevel('MA60 季线支撑/压制', ma60Val);
  if (bars.length >= 20) {
    pushLevel('20日箱体下沿', low20);
    pushLevel('20日箱体上沿', high20);
  }
  if (bars.length >= 60) {
    pushLevel('60日波段低点', low60);
    pushLevel('60日波段高点', high60);
  }

  const supportLevels = supportRaw
    .filter((l) => l.price < lastClose * 0.999)
    .sort((a, b) => b.price - a.price)
    .slice(0, 3);
  const resistanceLevels = resistRaw
    .filter((l) => l.price > lastClose * 1.001)
    .sort((a, b) => a.price - b.price)
    .slice(0, 3);

  // Volume-Price & Pattern Signals
  const volumePriceSignals: string[] = [];
  if (volRatio20d !== null && changePct !== null) {
    if (volRatio20d >= 1.5 && changePct >= 2.5 && posIn20dRangePct >= 82) {
      volumePriceSignals.push(`放量突破前高区（量比 ${volRatio20d.toFixed(2)}x，处于20日区间 ${posIn20dRangePct.toFixed(0)}%）`);
    } else if (volRatio20d >= 1.7 && changePct <= -2.5) {
      volumePriceSignals.push(`放量下跌派发信号（量比 ${volRatio20d.toFixed(2)}x，跌幅 ${changePct.toFixed(2)}%）`);
    } else if (volRatio20d <= 0.78 && ma20Val !== null && Math.abs((lastClose - ma20Val) / ma20Val) <= 0.025) {
      volumePriceSignals.push(`缩量回踩 MA20 支撑（量比 ${volRatio20d.toFixed(2)}x），筹码惜售待放量方向选择`);
    }
  }
  if (bars.length >= 20 && posIn20dRangePct >= 85 && volRatio20d !== null && volRatio20d < 0.85) {
    volumePriceSignals.push('高位缩量滞涨/量价顶背离隐患（股价逼近20日高点但量能不足均量 0.85x）');
  }
  if (rsi14 !== null && rsi14 <= 30) {
    volumePriceSignals.push(`RSI(14)=${rsi14.toFixed(1)} 进入短线超卖区，关注缩量止跌与左侧反转信号`);
  } else if (rsi14 !== null && rsi14 >= 74) {
    volumePriceSignals.push(`RSI(14)=${rsi14.toFixed(1)} 短线超买，严防高位一致分歧回撤`);
  }
  if (priceVsVwap20Pct !== null) {
    if (priceVsVwap20Pct >= 9) {
      volumePriceSignals.push(`现价高于20日均筹成本 +${priceVsVwap20Pct.toFixed(1)}%，短线获利盘丰厚易触发兑现`);
    } else if (priceVsVwap20Pct <= -7) {
      volumePriceSignals.push(`现价低于20日均筹成本 ${priceVsVwap20Pct.toFixed(1)}%，上方套牢筹码待消化`);
    } else {
      volumePriceSignals.push(`现价紧贴20日均筹成本（偏离 ${priceVsVwap20Pct >= 0 ? '+' : ''}${priceVsVwap20Pct.toFixed(1)}%），筹码结构相对均衡`);
    }
  }
  if (volumePriceSignals.length === 0) {
    volumePriceSignals.push(volRatio20d==null?'前 20 日有效成交量不足，未判断量能。':'未命中量价异动规则。');
  }

  let trendRegime: StockTechnicalIndicators['trendRegime'] = '区间箱体整理';
  if (ma5Val !== null && ma20Val !== null) {
    const aboveMa5 = lastClose >= ma5Val;
    const aboveMa20 = lastClose >= ma20Val;
    const maBullStack = ma5Val > ma20Val && (ma60Val === null || ma20Val >= ma60Val * 0.98);
    if (aboveMa5 && aboveMa20 && maBullStack && (macdDif === null || macdDif >= (macdDea ?? -Infinity))) {
      if (rsi14 !== null && rsi14 >= 74 && volRatio20d !== null && volRatio20d >= 1.6) {
        trendRegime = '高位放量分歧';
      } else {
        trendRegime = '多头主升趋势';
      }
    } else if (aboveMa20 && posIn20dRangePct >= 65 && posIn20dRangePct <= 95 && (volRatio20d ?? 1) >= 1.05) {
      trendRegime = '震荡蓄势突破前夜';
    } else if (!aboveMa20 && rsi14 !== null && rsi14 <= 33) {
      trendRegime = '急跌超卖待企稳';
    } else if (!aboveMa5 && !aboveMa20 && ma5Val < ma20Val) {
      trendRegime = '弱势下跌通道';
    }
  }

  return {
    asOfDate: latest.date,
    barCount: bars.length,
    lastClose: round2(lastClose),
    prevClose: prev ? round2(prev.close) : null,
    changePct,
    ma5: ma5Val !== null ? round2(ma5Val) : null,
    ma10: ma10Val !== null ? round2(ma10Val) : null,
    ma20: ma20Val !== null ? round2(ma20Val) : null,
    ma60: ma60Val !== null ? round2(ma60Val) : null,
    macdDif,
    macdDea,
    macdHist,
    macdSignal,
    rsi14,
    kdjK,
    kdjD,
    kdjJ,
    atr14,
    atrPct,
    volRatio20d,
    vwap20,
    vwap60,
    priceVsVwap20Pct,
    priceVsVwap60Pct,
    posIn20dRangePct:bars.length>=20 && high20>low20 ? posIn20dRangePct : null,
    posIn60dRangePct,
    supportLevels,
    resistanceLevels,
    volumePriceSignals,
    trendRegime,
  };
}

/**
 * Reverse DCF Solver (bisection): finds the 5-year FCF CAGR (%) currently priced in by the market price.
 * Also cross-checks valuation safety against today's live 2026 Dual-Feedback Market Regime.
 */
export function computeReverseDcfInsight(params: {
  assumptions: DcfAssumptionInput;
  dcfIntrinsicPriceCny: number | null;
  marginOfSafetyPct: number | null;
  sectorItem?: SectorStructureItem | null;
  marketSnapshot?: MarketSectorStructureSnapshot | null;
}): ReverseDcfInsight {
  const { assumptions, marginOfSafetyPct, sectorItem, marketSnapshot } = params;
  const price = assumptions.currentPriceCny;

  let impliedFcfGrowthPct: number | null = null;
  if (
    price !== null &&
    price > 0 &&
    assumptions.baseFcfCny > 0 &&
    assumptions.sharesOutstanding > 0 &&
    assumptions.waccPct > assumptions.terminalGrowthPct
  ) {
    let lo = -35;
    let hi = 65;
    const evalPrice = (g: number) =>
      computeDcfAndSensitivityValuation({
        ...assumptions,
        fcfGrowthRatePct: g,
      }).intrinsicValuePerShareCny;

    const pLo = evalPrice(lo);
    const pHi = evalPrice(hi);
    if (price <= pLo) {
      impliedFcfGrowthPct = lo;
    } else if (price >= pHi) {
      impliedFcfGrowthPct = hi;
    } else {
      for (let iter = 0; iter < 32; iter += 1) {
        const mid = (lo + hi) / 2;
        const pMid = evalPrice(mid);
        if (pMid < price) lo = mid;
        else hi = mid;
      }
      impliedFcfGrowthPct = round2((lo + hi) / 2);
    }
  }

  let valuationVerdict: ReverseDcfInsight['valuationVerdict'] = '样本不足';
  if (marginOfSafetyPct !== null) {
    if (marginOfSafetyPct >= 22) valuationVerdict = '明显低估';
    else if (marginOfSafetyPct >= 8) valuationVerdict = '合理偏低';
    else if (marginOfSafetyPct >= -10) valuationVerdict = '合理区间';
    else if (marginOfSafetyPct >= -25) valuationVerdict = '预期偏贵';
    else valuationVerdict = '高估透支';
  }

  const expectationGapNote =
    impliedFcfGrowthPct !== null
      ? `按 WACC ${assumptions.waccPct.toFixed(1)}% 与永续 ${assumptions.terminalGrowthPct.toFixed(
          1,
        )}% 反推，现价 ¥${price?.toFixed(2)} 隐含未来 ${assumptions.projectionYears} 年 FCF 年化增速约 ${
          impliedFcfGrowthPct >= 0 ? '+' : ''
        }${impliedFcfGrowthPct.toFixed(1)}%（对比模型假设 ${assumptions.fcfGrowthRatePct.toFixed(1)}%）。`
      : '因自由现金流为负或缺少现价，无法反推隐含 FCF 增速（银行/周期/高投入成长期建议结合 PB-ROE 与景气度交叉估值）。';

  const marketStage = marketSnapshot?.adaptiveStrategy?.stage ?? '数据待同步';
  const posBand = marketSnapshot?.adaptiveStrategy?.suggestedPositionBandPct;
  const tier = sectorItem?.tierLevel ?? '未分级';
  const sectorState = sectorItem?.regimeState ?? '待同步';

  let marketRegimeTimingVerdict =
    '尚未同步大盘与板块双环快照，请前往「大盘与板块」同步以联动 2026 择时与仓位约束。';
  let combinedActionPosture = '建议先完成基本面估值与行情技术面双重核验，再制定观察计划。';

  if (marketSnapshot?.adaptiveStrategy) {
    const catchDown = marketSnapshot.dualFeedback?.strongStockCatchDownRisk ?? false;
    marketRegimeTimingVerdict = `今日大盘处于「${marketStage}」（建议总仓 ${posBand?.[0] ?? 0}%–${
      posBand?.[1] ?? 0
    }%），标的所属「${sectorItem?.industry ?? '行业'}」归类为「${tier} / ${sectorState}」${
      catchDown ? '，且触发 R-O4 强势股补跌预警' : ''
    }。`;

    if (valuationVerdict === '明显低估' || valuationVerdict === '合理偏低') {
      if (tier === '主流' || tier === '次主流') {
        combinedActionPosture =
          '估值安全边际与主线资金共振（攻守兼备）：可在总仓带约束内等待回踩支撑分批跟踪，严控单票上限。';
      } else if (tier === '退潮观察' || catchDown) {
        combinedActionPosture =
          '基本面便宜但板块/情绪承压（防价值陷阱与补跌）：严禁左侧满仓硬扛，等待板块止跌企稳与右侧放量确认。';
      } else {
        combinedActionPosture =
          '估值具备一定保护但缺乏主线催化，宜作为中线底仓观察标的，避免用短线重仓追高。';
      }
    } else if (valuationVerdict === '预期偏贵' || valuationVerdict === '高估透支') {
      if (tier === '主流' || tier === '次主流') {
        combinedActionPosture =
          '属于高预期趋势/主线博弈（估值保护弱）：严格按趋势与 3–5 日短打纪律执行，跌破 MA5/MA20 支撑立即止盈/止损。';
      } else {
        combinedActionPosture =
          '高估值且不在主流资金风口，性价比偏低，建议回避或等待深度回撤后再评估。';
      }
    } else {
      combinedActionPosture =
        '估值处于合理区间，胜率核心取决于行业景气催化与量价突破确认，遵循双环仓位与止损铁律。';
    }
  }

  return {
    impliedFcfGrowthPct,
    valuationVerdict,
    expectationGapNote,
    marketRegimeTimingVerdict,
    combinedActionPosture,
  };
}

export interface StockFullDiagnosisInput {
  symbol: string;
  secName: string;
  board: AShareBoard;
  stStatus: StStatus;
  industry?: string;
  asOfDate: string;
  dailyBars: DailyBar[];
  dailyBasic: StockDailyBasicMetrics | null;
  latestPrice: number | null;
  financials: FinancialStatementRecord[];
  midShortDecomposition: MidShortFactorDecomposition | null;
  marketSnapshot: MarketSectorStructureSnapshot | null;
}

/**
 * Synthesize comprehensive 360° individual-stock analysis & deterministic 1-5D predictive scenarios
 * bridging Market Terminal, Quant/Valuation, MarketSector Dual-Feedback, and DeepSeek Intelligence.
 */
export function computeStockFullDiagnosis(
  input: StockFullDiagnosisInput,
): StockFullDiagnosisSnapshot {
  const technicals = computeStockTechnicalIndicators(input.dailyBars);
  const currentPrice = input.latestPrice ?? technicals?.lastClose ?? null;
  const industry = (input.industry || '').trim() || '未分类';

  // Match stock in latest MarketSectorStructureSnapshot
  const matchedSector: SectorStructureItem | null =
    input.marketSnapshot?.allSectors.find((s) => s.industry === industry) ??
    input.marketSnapshot?.allSectors.find(
      (s) =>
        s.topGainers.some((g) => g.symbol === input.symbol) ||
        s.topLosers.some((l) => l.symbol === input.symbol),
    ) ??
    null;

  const matchedMove =
    matchedSector?.topGainers.find((g) => g.symbol === input.symbol) ??
    matchedSector?.topLosers.find((l) => l.symbol === input.symbol) ??
    input.marketSnapshot?.marketTopGainers.find((g) => g.symbol === input.symbol) ??
    input.marketSnapshot?.marketTopLosers.find((l) => l.symbol === input.symbol) ??
    null;

  const matchedOversold =
    input.marketSnapshot?.oversoldBounceCandidates?.find((c) => c.symbol === input.symbol) ?? null;

  const stockPct = matchedMove?.pctChg ?? technicals?.changePct ?? null;
  const relativeAlphaVsSectorPct =
    stockPct !== null && matchedSector ? round2(stockPct - matchedSector.avgPctChg) : null;

  const sectorStanding: StockSectorStanding = {
    industry: matchedSector?.industry ?? industry,
    sectorTier: matchedSector?.tierLevel ?? '未分级',
    sectorRegimeState: matchedSector?.regimeState ?? '待同步全市场板块',
    sectorAvgPctChg: matchedSector?.avgPctChg ?? null,
    sectorThreeDayPctChg: matchedSector?.threeDayAvgPctChg ?? null,
    relativeAlphaVsSectorPct,
    stockStateTag: matchedMove?.stateTag ?? null,
    strategyRoleTag: matchedMove?.strategyRoleTag ?? null,
    sectorAnchorLeader: matchedSector?.arbitrageChain?.anchorLeader
      ? {
          symbol: matchedSector.arbitrageChain.anchorLeader.symbol,
          name: matchedSector.arbitrageChain.anchorLeader.name,
          pctChg: matchedSector.arbitrageChain.anchorLeader.pctChg,
          isOneWordTrap: matchedSector.arbitrageChain.anchorLeader.isOneWordTrap,
        }
      : null,
    marketStage: input.marketSnapshot?.adaptiveStrategy?.stage ?? '数据待同步',
    marketPositionBandPct: input.marketSnapshot?.adaptiveStrategy?.suggestedPositionBandPct ?? null,
    singleStockCapPct: input.marketSnapshot?.adaptiveStrategy?.singleStockCapPct ?? null,
    strongStockCatchDownRisk: input.marketSnapshot?.dualFeedback?.strongStockCatchDownRisk ?? false,
    oversoldBounceScore: matchedOversold?.bounceScore ?? null,
    oversoldRejectedByHeavyLimitDown: matchedOversold?.rejectedByHeavyLimitDown ?? false,
  };

  // Valuation anchor & quick Reverse DCF if financials exist
  let dcfIntrinsicPriceCny: number | null = null;
  let dcfMarginOfSafetyPct: number | null = null;
  let impliedFcfGrowthPct: number | null = null;
  const latestFin = input.financials[0] ?? null;
  const financialIssuer=/银行|证券|保险|多元金融/.test(industry);
  if (!financialIssuer && latestFin && currentPrice !== null) {
    const annual =
      input.financials.find((f) => f.reportDate.endsWith('-12-31') && f.freeCashFlowCny !== null) ??
      latestFin;
    let baseFcf = annual.freeCashFlowCny ?? 0;
    if (annual !== latestFin || annual.reportDate.endsWith('-12-31')) {
      // already annual
    } else if (annual.reportDate.endsWith('-03-31')) baseFcf *= 4;
    else if (annual.reportDate.endsWith('-06-30')) baseFcf *= 2;
    else if (annual.reportDate.endsWith('-09-30')) baseFcf *= 4 / 3;

    const shares =
      latestFin.estimatedShares && latestFin.estimatedShares > 0
        ? latestFin.estimatedShares
        : latestFin.totalEquityCny && latestFin.bpsCny && latestFin.bpsCny > 0
          ? latestFin.totalEquityCny / latestFin.bpsCny
          : input.dailyBasic?.totalMvCny && currentPrice > 0
            ? input.dailyBasic.totalMvCny / currentPrice
            : 0;

    if (baseFcf > 0 && shares > 0) {
      const netCash =
        latestFin.monetaryFundsCny !== null && latestFin.totalLiabilitiesCny !== null
          ? latestFin.monetaryFundsCny - latestFin.totalLiabilitiesCny
          : latestFin.monetaryFundsCny ?? 0;
      const dcfAssump: DcfAssumptionInput = {
        symbol: input.symbol,
        currentPriceCny: currentPrice,
        baseFcfCny: baseFcf,
        netCashCny: netCash,
        sharesOutstanding: shares,
        fcfGrowthRatePct: 8.0,
        waccPct: 9.0,
        terminalGrowthPct: 2.5,
        projectionYears: 5,
        latestEpsCny: latestFin.epsCny,
        latestBpsCny: latestFin.bpsCny,
      };
      const val = computeDcfAndSensitivityValuation(dcfAssump);
      dcfIntrinsicPriceCny = val.intrinsicValuePerShareCny;
      dcfMarginOfSafetyPct = val.marginOfSafetyPct;
      const rev = computeReverseDcfInsight({
        assumptions: dcfAssump,
        dcfIntrinsicPriceCny,
        marginOfSafetyPct: dcfMarginOfSafetyPct,
        sectorItem: matchedSector,
        marketSnapshot: input.marketSnapshot,
      });
      impliedFcfGrowthPct = rev.impliedFcfGrowthPct;
    }
  }

  const valuationSummaryParts: string[] = [];
  if(financialIssuer)valuationSummaryParts.push('金融企业停用通用现金流折现，结合 PB、ROE 与资本监管指标核查');
  if (input.dailyBasic?.peTtm !== null && input.dailyBasic?.peTtm !== undefined) {
    valuationSummaryParts.push(`PE(TTM) ${input.dailyBasic.peTtm.toFixed(1)}x`);
  }
  if (input.dailyBasic?.pb !== null && input.dailyBasic?.pb !== undefined) {
    valuationSummaryParts.push(`PB ${input.dailyBasic.pb.toFixed(2)}x`);
  }
  if (dcfMarginOfSafetyPct !== null) {
    valuationSummaryParts.push(
      `DCF安全边际 ${dcfMarginOfSafetyPct >= 0 ? '+' : ''}${dcfMarginOfSafetyPct.toFixed(1)}%`,
    );
  }
  if (impliedFcfGrowthPct !== null) {
    valuationSummaryParts.push(
      `现价隐含FCF增速 ${impliedFcfGrowthPct >= 0 ? '+' : ''}${impliedFcfGrowthPct.toFixed(1)}%`,
    );
  }

  const valuationAnchor: StockValuationAnchor = {
    peTtm: input.dailyBasic?.peTtm ?? null,
    pb: input.dailyBasic?.pb ?? null,
    totalMvCny: input.dailyBasic?.totalMvCny ?? null,
    circMvCny: input.dailyBasic?.circMvCny ?? null,
    turnoverRatePct: input.dailyBasic?.turnoverRatePct ?? null,
    dcfIntrinsicPriceCny,
    dcfMarginOfSafetyPct,
    impliedFcfGrowthPct,
    valuationSummary:
      valuationSummaryParts.length > 0
        ? valuationSummaryParts.join(' · ')
        : '本地尚缺财报或估值基数，建议在「量化与估值」一键同步东方财富三表。',
  };

  // 5-Dimension Scoring
  const techScore: number | null = technicals && technicals.ma20!=null
    ? Math.round(
        clamp(
          50 +
            (technicals.ma5 && technicals.lastClose >= technicals.ma5 ? 10 : -8) +
            (technicals.ma20 && technicals.lastClose >= technicals.ma20 ? 12 : -10) +
            (technicals.macdSignal === '金叉放量'
              ? 14
              : technicals.macdSignal === '多头扩张'
                ? 10
                : technicals.macdSignal === '死叉走弱'
                  ? -12
                  : 0) +
            (technicals.rsi14 !== null
              ? technicals.rsi14 >= 75
                ? -8
                : technicals.rsi14 <= 28
                  ? 4
                  : technicals.rsi14 >= 50
                    ? 6
                    : -4
              : 0),
          12,
          95,
        ),
      )
    : null;

  const chipScore: number | null = technicals && (technicals.priceVsVwap20Pct!=null || technicals.volRatio20d!=null)
    ? Math.round(
        clamp(
          52 +
            (technicals.priceVsVwap20Pct !== null
              ? technicals.priceVsVwap20Pct >= 0 && technicals.priceVsVwap20Pct <= 6
                ? 14
                : technicals.priceVsVwap20Pct > 10
                  ? -10
                  : technicals.priceVsVwap20Pct < -8
                    ? -12
                    : 0
              : 0) +
            (technicals.volRatio20d !== null
              ? technicals.volRatio20d >= 1.2 && (technicals.changePct ?? 0) > 0
                ? 14
                : technicals.volRatio20d >= 1.6 && (technicals.changePct ?? 0) < -2
                  ? -18
                  : 0
              : 0) +
            (matchedMove?.strategyRoleTag === '一字通道慎追' ? -15 : 0),
          10,
          95,
        ),
      )
    : null;

  const sectorScore: number | null = matchedSector
    ? Math.round(
        clamp(
          (matchedSector.tierLevel === '主流'
            ? 80
            : matchedSector.tierLevel === '次主流'
              ? 70
              : matchedSector.tierLevel === '支流'
                ? 56
                : matchedSector.tierLevel === '退潮观察'
                  ? 28
                  : 46) +
            (relativeAlphaVsSectorPct !== null ? clamp(relativeAlphaVsSectorPct * 2.5, -12, 12) : 0) -
            (sectorStanding.strongStockCatchDownRisk ? 10 : 0),
          10,
          95,
        ),
      )
    : null;

  const midShortValDim = input.midShortDecomposition?.dimensions.find(
    (d) => d.id === 'valuation_odds',
  );
  const midShortEarnDim = input.midShortDecomposition?.dimensions.find(
    (d) => d.id === 'earnings_inflection',
  );
  const valFundScore: number | null = (() => {
    const parts: number[] = [];
    if (midShortValDim?.score !== null && midShortValDim?.score !== undefined) {
      parts.push(midShortValDim.score);
    }
    if (midShortEarnDim?.score !== null && midShortEarnDim?.score !== undefined) {
      parts.push(midShortEarnDim.score);
    }
    if (dcfMarginOfSafetyPct !== null) {
      parts.push(clamp(55 + dcfMarginOfSafetyPct * 0.8, 15, 92));
    }
    if (parts.length === 0) return null;
    return Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
  })();

  const midShortCatDim = input.midShortDecomposition?.dimensions.find(
    (d) => d.id === 'event_catalyst',
  );
  const midShortCashDim = input.midShortDecomposition?.dimensions.find(
    (d) => d.id === 'cash_quality_landmine',
  );
  const highLandmines =
    input.midShortDecomposition?.landmineFlags.filter((f) => f.severity === 'HIGH') ?? [];
  const catalystRiskScore: number | null = (() => {
    if (input.stStatus !== 'NORMAL') return 12;
    if (highLandmines.length > 0) return 22;
    const parts: number[] = [];
    if (midShortCatDim?.score !== null && midShortCatDim?.score !== undefined) parts.push(midShortCatDim.score);
    if (midShortCashDim?.score !== null && midShortCashDim?.score !== undefined) parts.push(midShortCashDim.score);
    if (parts.length === 0) return null;
    return Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
  })();

  const dimensions: StockDimensionScore[] = [
    {
      id: 'TECHNICAL',
      label: '技术动能与趋势',
      score: techScore,
      verdict: techScore!=null && technicals ? technicals.trendRegime : '有效日线不足',
      detail: technicals
        ? `MACD ${technicals.macdSignal} · RSI(14) ${technicals.rsi14 ?? '--'} · 20日区间位置 ${technicals.posIn20dRangePct ?? '--'}%`
        : '同步至少 20 日前复权 K 线后计算均线、MACD、RSI 与 KDJ。',
    },
    {
      id: 'CHIP_VOLUME',
      label: '筹码成本与量价',
      score: chipScore,
      verdict:
        technicals?.priceVsVwap20Pct !== null && technicals?.priceVsVwap20Pct !== undefined
          ? `较20日均筹 ${technicals.priceVsVwap20Pct >= 0 ? '+' : ''}${technicals.priceVsVwap20Pct.toFixed(1)}%`
          : '待补量价',
      detail: technicals?.volumePriceSignals[0] ?? '等待量价历史数据同步。',
    },
    {
      id: 'SECTOR_MARKET',
      label: '大盘双环与板块共振',
      score: sectorScore,
      verdict: `${sectorStanding.sectorTier} · ${sectorStanding.sectorRegimeState}`,
      detail: `大盘「${sectorStanding.marketStage}」${
        relativeAlphaVsSectorPct !== null
          ? ` · 相对板块超额 ${relativeAlphaVsSectorPct >= 0 ? '+' : ''}${relativeAlphaVsSectorPct.toFixed(2)}%`
          : ''
      }`,
    },
    {
      id: 'VALUATION_FUNDAMENTAL',
      label: '估值安全边际与盈利',
      score: valFundScore,
      verdict:
        dcfMarginOfSafetyPct !== null
          ? `安全边际 ${dcfMarginOfSafetyPct >= 0 ? '+' : ''}${dcfMarginOfSafetyPct.toFixed(1)}%`
          : input.dailyBasic?.peTtm
            ? `PE ${input.dailyBasic.peTtm.toFixed(1)}x`
            : '待同步三表',
      detail: valuationAnchor.valuationSummary,
    },
    {
      id: 'CATALYST_RISK',
      label: '事件催化与排雷护栏',
      score: catalystRiskScore,
      verdict:
        input.stStatus !== 'NORMAL'
          ? 'ST风险警示'
          : highLandmines.length > 0
            ? `高危排雷 ${highLandmines.length} 项`
            : '常规观察',
      detail:
        highLandmines.length > 0
          ? highLandmines[0].title
          : midShortCatDim?.summary ?? '建议结合最新巨潮公告原文切片核验事件预期差。',
    },
  ];

  const validDimScores = dimensions.map((d) => d.score).filter((s): s is number => s !== null);
  const compositeScore =
    validDimScores.length >= 2 && techScore!=null
      ? Math.round(validDimScores.reduce((a, b) => a + b, 0) / validDimScores.length)
      : null;

  // Deterministic 1–5 Trading Day Predictive Price Corridors (anchored strictly to real ATR14 + support/resistance)
  const predictiveScenarios: StockPredictiveScenario[] = [];
  const atr = technicals?.atr14;
  const nearestSupport = technicals?.supportLevels[0]?.price;
  const nearestResist = technicals?.resistanceLevels[0]?.price;
  if (currentPrice !== null && currentPrice > 0 && atr && atr>0 && nearestSupport && nearestResist &&
      nearestSupport<currentPrice && nearestResist>currentPrice && currentPrice>atr*2.1 && input.dailyBars.length>=20) {
    const hardStop = round2(Math.min(nearestSupport * 0.985, currentPrice - atr * 1.35));

    const bullLow = round2(Math.max(nearestResist, currentPrice + atr * 1.1));
    const bullHigh = Math.max(bullLow,round2(currentPrice + atr * 2.4));
    const bullRisk = Math.max(0.01, currentPrice - hardStop);
    const bullMidReward = (bullLow + bullHigh) / 2 - currentPrice;

    const baseLow = round2(Math.max(hardStop, currentPrice - atr * 0.75));
    const baseHigh = round2(Math.max(currentPrice + atr * 0.6, nearestResist * 0.995));

    const bearHigh = round2(Math.min(currentPrice - atr * 0.6, nearestSupport));
    const bearLow = Math.min(bearHigh,round2(Math.max(0.01, currentPrice - atr * 2.1)));

    predictiveScenarios.push(
      {
        id: 'BULL_BREAKOUT',
        label: '多头放量突破情景',
        horizonLabel: '未来 1–5 交易日',
        targetPriceLow: bullLow,
        targetPriceHigh: bullHigh,
        expectedReturnLowPct: round2(((bullLow - currentPrice) / currentPrice) * 100),
        expectedReturnHighPct: round2(((bullHigh - currentPrice) / currentPrice) * 100),
        triggerCondition: `放量站稳压力位 ¥${nearestResist.toFixed(2)} 且所属「${sectorStanding.industry}」维持正反馈`,
        volumeConfirmationRule: '盘中量比需放大至 ≥ 1.35x（较20日均量），拒绝缩量假突破',
        invalidationPrice: hardStop,
        riskRewardRatio: round2(bullMidReward / bullRisk),
      },
      {
        id: 'BASE_CONSOLIDATION',
        label: '箱体震荡换手情景',
        horizonLabel: '未来 1–5 交易日',
        targetPriceLow: baseLow,
        targetPriceHigh: baseHigh,
        expectedReturnLowPct: round2(((baseLow - currentPrice) / currentPrice) * 100),
        expectedReturnHighPct: round2(((baseHigh - currentPrice) / currentPrice) * 100),
        triggerCondition: `在支撑 ¥${nearestSupport.toFixed(2)} 与压力 ¥${nearestResist.toFixed(2)} 之间缩量换手消化筹码`,
        volumeConfirmationRule: '回调缩量至 ≤ 0.85x 且收盘守住 20 日均筹成本附近',
        invalidationPrice: hardStop,
        riskRewardRatio: round2(((baseHigh - currentPrice) / bullRisk)),
      },
      {
        id: 'BEAR_INVALIDATION',
        label: '破位证伪防守情景',
        horizonLabel: '未来 1–5 交易日',
        targetPriceLow: bearLow,
        targetPriceHigh: bearHigh,
        expectedReturnLowPct: round2(((bearLow - currentPrice) / currentPrice) * 100),
        expectedReturnHighPct: round2(((bearHigh - currentPrice) / currentPrice) * 100),
        triggerCondition: `放量跌破关键防守位 ¥${hardStop.toFixed(2)} 或大盘触发强势股补跌传导`,
        volumeConfirmationRule: '若下跌伴随量比 ≥ 1.5x 派发或板块转入「退潮观察」，立即触发离场证伪',
        invalidationPrice: hardStop,
        riskRewardRatio: null,
      },
    );
  }

  const riskRedlines: string[] = [];
  if (input.stStatus !== 'NORMAL') {
    riskRedlines.push('ST/*ST 警示标的：受注册制退市与 5% 涨跌停流动性约束，严禁纳入常规短线进攻池。');
  }
  if (sectorStanding.strongStockCatchDownRisk) {
    riskRedlines.push('R-O4 大盘补跌预警生效：昨日领跌板块止跌率偏低，严防高位强势股突发补跌。');
  }
  if (sectorStanding.strategyRoleTag === '一字通道慎追') {
    riskRedlines.push('触发 R-X9 一字通道风险：缩量一字板难以成交且一旦开板易遭遇量化兑现。');
  }
  if (sectorStanding.oversoldRejectedByHeavyLimitDown) {
    riskRedlines.push('触发 asking A-B8 警示：巨量跌停打开筹码压顶，短期严禁左侧接飞刀。');
  }
  for (const lm of highLandmines) {
    riskRedlines.push(`排雷红线：${lm.title}（${lm.detail}）`);
  }
  if (riskRedlines.length === 0) {
    riskRedlines.push(sectorStanding.singleStockCapPct==null
      ? '缺少单票风险限额，需独立风控核验。' : `板块研究参考上限 ${sectorStanding.singleStockCapPct}%，需独立风控核验。`);
  }

  const nextDayWatchChecklist: string[] = [];
  if (technicals?.resistanceLevels[0]) {
    nextDayWatchChecklist.push(
      `上方突破确认：放量站稳 ¥${technicals.resistanceLevels[0].price.toFixed(2)}（${technicals.resistanceLevels[0].label}）且量比 ≥ 1.35x。`,
    );
  }
  if (technicals?.supportLevels[0]) {
    nextDayWatchChecklist.push(
      `下方防守底线：盯紧 ¥${technicals.supportLevels[0].price.toFixed(2)}（${technicals.supportLevels[0].label}），放量击穿则短线逻辑证伪。`,
    );
  }
  if (sectorStanding.sectorAnchorLeader) {
    nextDayWatchChecklist.push(
      `板块溢价锚联动：观察同板块龙头「${sectorStanding.sectorAnchorLeader.name}」次日竞价承接，锚定板块资金是否延续。`,
    );
  }
  nextDayWatchChecklist.push(
    `大盘双环天气约束：当前「${sectorStanding.marketStage}」${
      sectorStanding.marketPositionBandPct
        ? `（参考总仓带 ${sectorStanding.marketPositionBandPct[0]}%–${sectorStanding.marketPositionBandPct[1]}%）`
        : ''
    }，先看天气再决定是否出击。`,
  );

  let overallRegimeLabel = '中性观察·等待右侧信号';
  let actionablePosture = '量价与基本面信号分化，保持跟踪等待明确放量突破或回踩企稳触发。';
  if (input.stStatus !== 'NORMAL' || highLandmines.length > 0 || sectorStanding.oversoldRejectedByHeavyLimitDown) {
    overallRegimeLabel = '高危排雷·主动规避';
    actionablePosture = '触发硬性排雷或巨量跌停压顶警示，严禁博弈反弹，优先保护本金。';
  } else if (compositeScore===null) {
    overallRegimeLabel='证据不足 · 暂停综合判断';
    actionablePosture='需至少 20 根前复权日线及另一项有效维度。';
  } else if ((compositeScore ?? 0) >= 70 && (sectorStanding.sectorTier === '主流' || sectorStanding.sectorTier === '次主流')) {
    overallRegimeLabel = '多维共振·主线强势观察';
    actionablePosture = `处于「${sectorStanding.sectorTier}」主线且技术/筹码占优，按双环总仓带与单票上限（≤${
      sectorStanding.singleStockCapPct ?? 15
    }%）严控节奏，只做确认不盲追高。`;
  } else if (sectorStanding.oversoldBounceScore !== null && sectorStanding.oversoldBounceScore >= 72) {
    overallRegimeLabel = '高人气急跌·短打反抽观察';
    actionablePosture = `超跌评分 ${sectorStanding.oversoldBounceScore}/100，待分时放量止跌确认后仅作 3–5 交易日短打反抽观察，严禁满仓抗跌。`;
  } else if ((compositeScore ?? 50) <= 40 || sectorStanding.sectorTier === '退潮观察') {
    overallRegimeLabel = '弱势退潮·防守观望';
    actionablePosture = '趋势或所属板块处于资金净流出阶段，遵循「忘记成本」纪律，等待右侧企稳后再评估。';
  }

  const dataCoverageNotes: string[] = [];
  if(!predictiveScenarios.length)dataCoverageNotes.push('缺少完整 20 日窗口、有效 ATR14 或双侧支撑压力，不生成情景区间。');
  if (!technicals) dataCoverageNotes.push('缺少 ≥5 日前复权 K 线，请在行情终端同步日线');
  if (!input.marketSnapshot) dataCoverageNotes.push('未同步全市场 109 行业与双环快照');
  if (input.financials.length === 0) dataCoverageNotes.push('未同步东方财富三表，DCF/Reverse DCF 暂不可用');
  if (!input.dailyBasic) dataCoverageNotes.push('未缓存日频 PE/PB/换手指标');

  return {
    symbol: input.symbol,
    secName: input.secName,
    board: input.board,
    stStatus: input.stStatus,
    asOfDate: technicals?.asOfDate ?? input.asOfDate,
    currentPrice: currentPrice !== null ? round2(currentPrice) : null,
    compositeScore,
    overallRegimeLabel,
    actionablePosture,
    dimensions,
    technicals,
    sectorStanding,
    valuationAnchor,
    predictiveScenarios,
    nextDayWatchChecklist,
    riskRedlines,
    dataCoverageNotes,
    generatedAt: new Date().toISOString(),
  };
}
