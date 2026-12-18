import type {
  HorizonExpectationProfile,
  HorizonExpectationScenario,
  StockForecastHorizon,
  StockFullDiagnosisSnapshot,
  StockMidShortTacticalProfile,
  StockOrderBookSnapshot,
  StockResearchMicroSnapshot,
  StockSectorRelationshipDiagnostic,
  TradingHorizon,
} from '../domain/types.ts';

export interface TradingHorizonMeta {
  id: TradingHorizon;
  label: string;
  shortLabel: string;
  daysLabel: string;
  mappedForecastHorizon: StockForecastHorizon;
  atrMultiplier: number;
  valuationWeightPct: number;
  technicalWeightPct: number;
  capitalWeightPct: number;
  bullProbPct: number;
  baseProbPct: number;
  bearProbPct: number;
  pricingFocusNote: string;
}

export const TRADING_HORIZON_DEFS: readonly TradingHorizonMeta[] = [
  {
    id: 'ULTRA_SHORT',
    label: '超短（1–3日）',
    shortLabel: '超短',
    daysLabel: '1–3日',
    mappedForecastHorizon: 'SHORT_1_5D',
    atrMultiplier: 1.0,
    valuationWeightPct: 10,
    technicalWeightPct: 40,
    capitalWeightPct: 50,
    bullProbPct: 26,
    baseProbPct: 44,
    bearProbPct: 30,
    pricingFocusNote: '锚定分时 VWAP、涨跌停情绪边界与盘口外内盘主动买比，严控 T+1 隔日回撤',
  },
  {
    id: 'SHORT',
    label: '短线（3–10日）',
    shortLabel: '短线',
    daysLabel: '3–10日',
    mappedForecastHorizon: 'SHORT_1_5D',
    atrMultiplier: 1.8,
    valuationWeightPct: 20,
    technicalWeightPct: 45,
    capitalWeightPct: 35,
    bullProbPct: 28,
    baseProbPct: 44,
    bearProbPct: 28,
    pricingFocusNote: '锚定 MA5/MA10 均线趋势、5日主力净流剪刀差与同板块接力身位',
  },
  {
    id: 'MID_SHORT',
    label: '中短趋势（10–30日）',
    shortLabel: '中短趋势',
    daysLabel: '10–30日',
    mappedForecastHorizon: 'SWING_5_20D',
    atrMultiplier: 3.0,
    valuationWeightPct: 35,
    technicalWeightPct: 38,
    capitalWeightPct: 27,
    bullProbPct: 30,
    baseProbPct: 45,
    bearProbPct: 25,
    pricingFocusNote: '锚定 20日主力筹码成本（VWAP20）、波段箱体突破效率与两融增量斜率',
  },
  {
    id: 'MEDIUM',
    label: '中线（30–90日）',
    shortLabel: '中线',
    daysLabel: '30–90日',
    mappedForecastHorizon: 'MEDIUM_20_60D',
    atrMultiplier: 5.0,
    valuationWeightPct: 60,
    technicalWeightPct: 22,
    capitalWeightPct: 18,
    bullProbPct: 32,
    baseProbPct: 46,
    bearProbPct: 22,
    pricingFocusNote: '锚定 Reverse DCF 内在价值、MA60/VWAP60 长期筹码带与盈利预期差兑现节奏',
  },
] as const;

const HORIZON_MAP = new Map<TradingHorizon, TradingHorizonMeta>(
  TRADING_HORIZON_DEFS.map((d) => [d.id, d]),
);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function fmtSignedPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtYiWan(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = signed ? (v > 0 ? '+' : v < 0 ? '-' : '') : v < 0 ? '-' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(abs >= 1e6 ? 0 : 1)}万`;
  return `${sign}${abs.toFixed(0)}元`;
}

function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `¥${v.toFixed(2)}`;
}

function toneOf(v: number | null | undefined): 'up' | 'down' | 'neutral' {
  if (v === null || v === undefined || !Number.isFinite(v) || v === 0) return 'neutral';
  return v > 0 ? 'up' : 'down';
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function adjustProbabilities(
  meta: TradingHorizonMeta,
  compositeScore: number | null,
): { bull: number; base: number; bear: number } {
  if (compositeScore === null || !Number.isFinite(compositeScore)) {
    return { bull: meta.bullProbPct, base: meta.baseProbPct, bear: meta.bearProbPct };
  }
  const shift = clamp(Math.round((compositeScore - 50) * 0.28), -12, 12);
  let bull = clamp(meta.bullProbPct + shift, 12, 56);
  let bear = clamp(meta.bearProbPct - shift, 12, 56);
  let base = 100 - bull - bear;
  if (base < 24) {
    const deficit = 24 - base;
    bull = Math.max(12, bull - Math.ceil(deficit / 2));
    bear = Math.max(12, bear - Math.floor(deficit / 2));
    base = 100 - bull - bear;
  }
  return { bull, base, bear };
}

function resolvePricingAnchor(
  meta: TradingHorizonMeta,
  curPrice: number | null,
  diagnosis: StockFullDiagnosisSnapshot,
  tactical: StockMidShortTacticalProfile | null,
  micro: StockResearchMicroSnapshot | null,
): { label: string; price: number | null } {
  const tech = diagnosis.technicals;
  const val = diagnosis.valuationAnchor;
  const book = micro?.orderBook ?? null;
  if (meta.id === 'ULTRA_SHORT') {
    if (book?.avgPrice && book.avgPrice > 0) {
      return { label: '日内均价 (VWAP)', price: round2(book.avgPrice) };
    }
    if (tech?.ma5 && tech.ma5 > 0) {
      return { label: 'MA5 短线攻击线', price: round2(tech.ma5) };
    }
    return { label: '最新成交价', price: curPrice };
  }
  if (meta.id === 'SHORT') {
    if (tech?.ma10 && tech.ma10 > 0) {
      return { label: 'MA10 短线生命线', price: round2(tech.ma10) };
    }
    if (tech?.ma5 && tech.ma5 > 0) {
      return { label: 'MA5 短线攻击线', price: round2(tech.ma5) };
    }
    return { label: '20日主力成本', price: tactical?.insideOutside.primeCost20d ?? tech?.vwap20 ?? curPrice };
  }
  if (meta.id === 'MID_SHORT') {
    if (tactical?.insideOutside.primeCost20d && tactical.insideOutside.primeCost20d > 0) {
      return { label: '20日主力成本 (VWAP20)', price: round2(tactical.insideOutside.primeCost20d) };
    }
    if (tech?.vwap20 && tech.vwap20 > 0) {
      return { label: '20日筹码均价 VWAP20', price: round2(tech.vwap20) };
    }
    if (tech?.ma20 && tech.ma20 > 0) {
      return { label: 'MA20 趋势中轴', price: round2(tech.ma20) };
    }
    return { label: '最新成交价', price: curPrice };
  }
  // MEDIUM
  if (val.dcfIntrinsicPriceCny && val.dcfIntrinsicPriceCny > 0) {
    return { label: 'Reverse DCF 内在价', price: round2(val.dcfIntrinsicPriceCny) };
  }
  if (tech?.vwap60 && tech.vwap60 > 0) {
    return { label: '60日筹码中枢 VWAP60', price: round2(tech.vwap60) };
  }
  if (tech?.ma60 && tech.ma60 > 0) {
    return { label: 'MA60 季度生命线', price: round2(tech.ma60) };
  }
  return { label: '最新成交价', price: curPrice };
}

function buildKeyFocusMetrics(
  meta: TradingHorizonMeta,
  diagnosis: StockFullDiagnosisSnapshot,
  tactical: StockMidShortTacticalProfile | null,
  micro: StockResearchMicroSnapshot | null,
): Array<{ label: string; value: string; tone?: 'up' | 'down' | 'neutral' }> {
  const tech = diagnosis.technicals;
  const val = diagnosis.valuationAnchor;
  const book = micro?.orderBook ?? null;
  const io = tactical?.insideOutside ?? null;

  if (meta.id === 'ULTRA_SHORT') {
    const outerRatio = io?.outerBuyRatioPct ?? null;
    const vwapDev = tactical?.intradayVwapDeviationPct ?? null;
    return [
      { label: '均价偏离', value: fmtSignedPct(vwapDev), tone: toneOf(vwapDev) },
      { label: '委比', value: fmtSignedPct(book?.entrustRatioPct), tone: toneOf(book?.entrustRatioPct) },
      {
        label: '外盘主动比',
        value: outerRatio !== null ? `${outerRatio.toFixed(1)}%` : '—',
        tone: outerRatio === null ? 'neutral' : outerRatio >= 52 ? 'up' : outerRatio < 46 ? 'down' : 'neutral',
      },
      { label: '当日主力净流', value: fmtYiWan(io?.main1dCny, true), tone: toneOf(io?.main1dCny) },
    ];
  }
  if (meta.id === 'SHORT') {
    return [
      { label: '5日累计涨跌', value: fmtSignedPct(tactical?.ret5dPct), tone: toneOf(tactical?.ret5dPct) },
      { label: 'MA5 乖离率', value: fmtSignedPct(tactical?.biasMa5Pct), tone: toneOf(tactical?.biasMa5Pct) },
      { label: '5日主力净流', value: fmtYiWan(io?.main5dCny, true), tone: toneOf(io?.main5dCny) },
      { label: 'KDJ J 值', value: tech?.kdjJ !== null && tech?.kdjJ !== undefined ? tech.kdjJ.toFixed(1) : '—', tone: 'neutral' },
    ];
  }
  if (meta.id === 'MID_SHORT') {
    return [
      { label: '20日累计涨跌', value: fmtSignedPct(tactical?.ret20dPct), tone: toneOf(tactical?.ret20dPct) },
      { label: 'MA20 乖离率', value: fmtSignedPct(tactical?.biasMa20Pct), tone: toneOf(tactical?.biasMa20Pct) },
      { label: '10日主力剪刀差', value: fmtYiWan(io?.scissors10dCny, true), tone: toneOf(io?.scissors10dCny) },
      {
        label: '20日最大回撤',
        value: fmtSignedPct(tactical?.maxDrawdown20dPct),
        tone: (tactical?.maxDrawdown20dPct ?? 0) < -8 ? 'down' : 'neutral',
      },
    ];
  }
  // MEDIUM
  return [
    { label: '60日累计涨跌', value: fmtSignedPct(tactical?.ret60dPct), tone: toneOf(tactical?.ret60dPct) },
    { label: 'PE(TTM) / PB', value: `${val.peTtm?.toFixed(1) ?? '—'}x / ${val.pb?.toFixed(2) ?? '—'}x`, tone: 'neutral' },
    {
      label: 'DCF 安全边际',
      value: fmtSignedPct(val.dcfMarginOfSafetyPct, 1),
      tone: toneOf(val.dcfMarginOfSafetyPct),
    },
    {
      label: '隐含 5Y 增速',
      value: fmtSignedPct(val.impliedFcfGrowthPct, 1),
      tone: toneOf(val.impliedFcfGrowthPct),
    },
  ];
}

export function buildHorizonExpectationProfile(
  horizon: TradingHorizon,
  diagnosis: StockFullDiagnosisSnapshot,
  tactical: StockMidShortTacticalProfile | null = null,
  micro: StockResearchMicroSnapshot | null = null,
): HorizonExpectationProfile {
  const meta = HORIZON_MAP.get(horizon) ?? TRADING_HORIZON_DEFS[2];
  const curPrice = diagnosis.currentPrice ?? micro?.orderBook?.lastPrice ?? null;
  const tech = diagnosis.technicals;
  const val = diagnosis.valuationAnchor;
  const book = micro?.orderBook ?? null;

  const anchor = resolvePricingAnchor(meta, curPrice, diagnosis, tactical, micro);
  const pricingAnchorVsCurrentPct =
    curPrice && curPrice > 0 && anchor.price && anchor.price > 0
      ? round2(((anchor.price - curPrice) / curPrice) * 100)
      : null;

  const keyFocusMetrics = buildKeyFocusMetrics(meta, diagnosis, tactical, micro);

  if (!curPrice || curPrice <= 0) {
    return {
      horizon: meta.id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      daysLabel: meta.daysLabel,
      mappedForecastHorizon: meta.mappedForecastHorizon,
      atrMultiplier: meta.atrMultiplier,
      pricingAnchorLabel: anchor.label,
      pricingAnchorPrice: anchor.price,
      pricingAnchorVsCurrentPct,
      pricingLogicSummary: meta.pricingFocusNote,
      suggestedStopPrice: null,
      suggestedTargetPrice: null,
      expectedValuePct: null,
      riskRewardRatio: null,
      valuationWeightPct: meta.valuationWeightPct,
      technicalWeightPct: meta.technicalWeightPct,
      capitalWeightPct: meta.capitalWeightPct,
      keyFocusMetrics,
      scenarios: [],
    };
  }

  // Real ATR14 fallback strictly derived from stock board volatility norms only when historical bars < 14
  const atrVal =
    tech?.atr14 && tech.atr14 > 0
      ? tech.atr14
      : curPrice * clamp((tech?.atrPct ?? 2.4) / 100, 0.012, 0.08);
  const moveUnit = atrVal * meta.atrMultiplier;

  // For MEDIUM horizon, softly pull bull/base midpoint toward DCF intrinsic price when available
  const dcfPull =
    meta.id === 'MEDIUM' && val.dcfIntrinsicPriceCny && val.dcfIntrinsicPriceCny > 0
      ? clamp((val.dcfIntrinsicPriceCny - curPrice) * 0.45, -curPrice * 0.25, curPrice * 0.35)
      : 0;

  let bullLow = curPrice + moveUnit * 0.7 + dcfPull * 0.6;
  let bullHigh = curPrice + moveUnit * 1.45 + dcfPull;
  let baseLow = curPrice - moveUnit * 0.45 + dcfPull * 0.25;
  let baseHigh = curPrice + moveUnit * 0.55 + dcfPull * 0.45;
  let bearLow = curPrice - moveUnit * 1.25;
  let bearHigh = curPrice - moveUnit * 0.4;

  // Respect 1-day physical limit bounds for ULTRA_SHORT only when live orderbook provides them
  if (meta.id === 'ULTRA_SHORT' && book?.limitUpPrice && book.limitDownPrice) {
    const capHigh = Math.max(curPrice * 1.02, book.limitUpPrice * 1.06);
    const floorLow = Math.min(curPrice * 0.98, book.limitDownPrice * 0.94);
    bullHigh = Math.min(bullHigh, capHigh);
    bullLow = Math.min(bullLow, bullHigh * 0.98);
    bearLow = Math.max(bearLow, floorLow);
  }

  // Floor sanity & monotonic ordering
  bearLow = Math.max(0.01, bearLow);
  bearHigh = Math.max(bearLow + 0.01, Math.min(curPrice * 0.995, bearHigh));
  baseLow = Math.max(0.01, Math.min(curPrice * 0.995, baseLow));
  baseHigh = Math.max(curPrice * 1.005, baseHigh);
  bullLow = Math.max(curPrice * 1.005, bullLow);
  bullHigh = Math.max(bullLow + 0.01, bullHigh);

  const bullInvalidation = round2(Math.max(0.01, Math.min(curPrice - moveUnit * 0.55, bearHigh)));
  const baseInvalidation = round2(Math.max(0.01, Math.min(curPrice - moveUnit * 0.65, bearLow)));
  const bearInvalidation = round2(Math.max(0.01, bearLow));

  const pct = (p: number) => round2(((p - curPrice) / curPrice) * 100);
  const rr = (target: number, stop: number): number | null => {
    const risk = curPrice - stop;
    const reward = target - curPrice;
    if (risk <= 0.001 || reward <= 0) return null;
    return round2(reward / risk);
  };

  const probs = adjustProbabilities(meta, diagnosis.compositeScore);

  const bullTrigger =
    meta.id === 'ULTRA_SHORT'
      ? `稳站 ${fmtPrice(anchor.price ?? curPrice)} 且外盘主动买比 >53%`
      : meta.id === 'SHORT'
        ? `放量突破近 5 日高点且主力资金维持净流入`
        : meta.id === 'MID_SHORT'
          ? `放量收复/站稳 ${fmtPrice(anchor.price ?? curPrice)} 并突破近 20 日上沿`
          : `季度业绩与 DCF 隐含增速(${fmtSignedPct(val.impliedFcfGrowthPct, 1)})正向剪刀差扩张`;

  const bullVolRule =
    meta.id === 'ULTRA_SHORT'
      ? '开盘 30 分钟量比 >1.3 且封单/买盘承接扎实'
      : meta.id === 'SHORT'
        ? '突破当日成交量 ≥ 近 5 日均量 1.25 倍'
        : meta.id === 'MID_SHORT'
          ? '周线级别量能放大且 5/10 日主力净流同步翻红'
          : '机构调研或公告催化伴随北向/公募型容量成交抬升';

  const scenarios: HorizonExpectationScenario[] = [
    {
      id: 'BULL_BREAKOUT',
      label: `乐观突破（${meta.daysLabel}）`,
      probabilityPct: probs.bull,
      targetPriceLow: round2(bullLow),
      targetPriceHigh: round2(bullHigh),
      expectedReturnLowPct: pct(bullLow),
      expectedReturnHighPct: pct(bullHigh),
      invalidationPrice: bullInvalidation,
      riskRewardRatio: rr((bullLow + bullHigh) / 2, bullInvalidation),
      triggerCondition: bullTrigger,
      volumeConfirmationRule: bullVolRule,
    },
    {
      id: 'BASE_CONSOLIDATION',
      label: `中性震荡（${meta.daysLabel}）`,
      probabilityPct: probs.base,
      targetPriceLow: round2(baseLow),
      targetPriceHigh: round2(baseHigh),
      expectedReturnLowPct: pct(baseLow),
      expectedReturnHighPct: pct(baseHigh),
      invalidationPrice: baseInvalidation,
      riskRewardRatio: rr(baseHigh, baseInvalidation),
      triggerCondition: `围绕 ${anchor.label}（${fmtPrice(anchor.price ?? curPrice)}）箱体换手消化分歧`,
      volumeConfirmationRule: '回踩缩量不破支撑、反抽温和放量',
    },
    {
      id: 'BEAR_INVALIDATION',
      label: `防守证伪（${meta.daysLabel}）`,
      probabilityPct: probs.bear,
      targetPriceLow: round2(bearLow),
      targetPriceHigh: round2(bearHigh),
      expectedReturnLowPct: pct(bearLow),
      expectedReturnHighPct: pct(bearHigh),
      invalidationPrice: bearInvalidation,
      riskRewardRatio: null,
      triggerCondition: `有效跌破 ${fmtPrice(bearHigh)} 且板块联动走弱、主力持续派发`,
      volumeConfirmationRule: '放量阴线失守关键锚位且尾盘无法收回',
    },
  ];

  const bullMidPct = (scenarios[0].expectedReturnLowPct + scenarios[0].expectedReturnHighPct) / 2;
  const baseMidPct = (scenarios[1].expectedReturnLowPct + scenarios[1].expectedReturnHighPct) / 2;
  const bearMidPct = (scenarios[2].expectedReturnLowPct + scenarios[2].expectedReturnHighPct) / 2;
  const expectedValuePct = round2(
    (probs.bull * bullMidPct + probs.base * baseMidPct + probs.bear * bearMidPct) / 100,
  );

  const suggestedTargetPrice = round2((bullLow + bullHigh) / 2);
  const suggestedStopPrice = bullInvalidation;
  const riskRewardRatio = rr(suggestedTargetPrice, suggestedStopPrice);

  return {
    horizon: meta.id,
    label: meta.label,
    shortLabel: meta.shortLabel,
    daysLabel: meta.daysLabel,
    mappedForecastHorizon: meta.mappedForecastHorizon,
    atrMultiplier: meta.atrMultiplier,
    pricingAnchorLabel: anchor.label,
    pricingAnchorPrice: anchor.price,
    pricingAnchorVsCurrentPct,
    pricingLogicSummary: meta.pricingFocusNote,
    suggestedStopPrice,
    suggestedTargetPrice,
    expectedValuePct,
    riskRewardRatio,
    valuationWeightPct: meta.valuationWeightPct,
    technicalWeightPct: meta.technicalWeightPct,
    capitalWeightPct: meta.capitalWeightPct,
    keyFocusMetrics,
    scenarios,
  };
}

export function computeAllHorizonExpectations(
  diagnosis: StockFullDiagnosisSnapshot,
  tactical: StockMidShortTacticalProfile | null = null,
  micro: StockResearchMicroSnapshot | null = null,
): HorizonExpectationProfile[] {
  return TRADING_HORIZON_DEFS.map((d) =>
    buildHorizonExpectationProfile(d.id, diagnosis, tactical, micro),
  );
}

// ============================================================================
// Pure Visualization Series Builders
// ============================================================================

export interface OrderbookDepthPoint {
  side: 'BID' | 'ASK';
  level: number;
  price: number;
  volumeLots: number;
  cumLots: number;
}

export interface OrderbookDepthSeries {
  bids: OrderbookDepthPoint[]; // sorted price ascending (left side -> mid)
  asks: OrderbookDepthPoint[]; // sorted price ascending (mid -> right side)
  maxCumLots: number;
  midPrice: number | null;
  totalBidLots: number;
  totalAskLots: number;
}

export function buildOrderbookDepthSeries(
  book: StockOrderBookSnapshot | null,
): OrderbookDepthSeries {
  if (!book) {
    return { bids: [], asks: [], maxCumLots: 1, midPrice: null, totalBidLots: 0, totalAskLots: 0 };
  }

  const validBids = book.bids
    .filter((b) => b.price !== null && b.price > 0 && b.volumeLots !== null && b.volumeLots >= 0)
    .sort((a, b) => (b.price ?? 0) - (a.price ?? 0)); // highest bid first for cumulative sum
  let cumBid = 0;
  const bidsCumHighFirst: OrderbookDepthPoint[] = validBids.map((b) => {
    cumBid += b.volumeLots ?? 0;
    return {
      side: 'BID',
      level: b.level,
      price: b.price!,
      volumeLots: b.volumeLots ?? 0,
      cumLots: cumBid,
    };
  });
  const bids = bidsCumHighFirst.reverse(); // ascending price left -> right

  const validAsks = book.asks
    .filter((a) => a.price !== null && a.price > 0 && a.volumeLots !== null && a.volumeLots >= 0)
    .sort((a, b) => (a.price ?? 0) - (b.price ?? 0)); // lowest ask first
  let cumAsk = 0;
  const asks: OrderbookDepthPoint[] = validAsks.map((a) => {
    cumAsk += a.volumeLots ?? 0;
    return {
      side: 'ASK',
      level: a.level,
      price: a.price!,
      volumeLots: a.volumeLots ?? 0,
      cumLots: cumAsk,
    };
  });

  const bestBid = bids.length > 0 ? bids[bids.length - 1].price : null;
  const bestAsk = asks.length > 0 ? asks[0].price : null;
  const midPrice =
    bestBid !== null && bestAsk !== null
      ? round2((bestBid + bestAsk) / 2)
      : (book.lastPrice ?? bestBid ?? bestAsk ?? null);

  return {
    bids,
    asks,
    maxCumLots: Math.max(1, cumBid, cumAsk),
    midPrice,
    totalBidLots: cumBid,
    totalAskLots: cumAsk,
  };
}

export interface CumulativeCapitalPoint {
  date: string;
  mainDailyCny: number;
  retailDailyCny: number;
  cumMainCny: number;
  cumRetailCny: number;
  cumScissorsCny: number; // cumMain - cumRetail
}

export function buildCumulativeCapitalFlowSeries(
  dailySeries: StockMidShortTacticalProfile['insideOutside']['dailySeries'],
): CumulativeCapitalPoint[] {
  const ordered = [...dailySeries].sort((a, b) => a.date.localeCompare(b.date));
  let cumMain = 0;
  let cumRetail = 0;
  return ordered.map((d) => {
    const main = Number.isFinite(d.mainNetCny) ? d.mainNetCny : 0;
    const retail = Number.isFinite(d.retailNetCny) ? d.retailNetCny : 0;
    cumMain += main;
    cumRetail += retail;
    return {
      date: d.date,
      mainDailyCny: main,
      retailDailyCny: retail,
      cumMainCny: cumMain,
      cumRetailCny: cumRetail,
      cumScissorsCny: cumMain - cumRetail,
    };
  });
}

export interface PeerPercentileMetric {
  id: 'pct' | 'main' | 'turnover' | 'mv';
  label: string;
  rank: number | null;
  total: number;
  percentile: number | null; // 0..100 where 100 = rank #1
}

export function buildPeerPercentileMetrics(
  sectorRelation: StockSectorRelationshipDiagnostic | null,
): PeerPercentileMetric[] {
  const total = sectorRelation?.peerSampleCount ?? 0;
  const toPct = (rank: number | null | undefined): number | null => {
    if (!rank || total <= 0) return null;
    if (total === 1) return 100;
    return Math.round(((total - rank) / (total - 1)) * 100);
  };
  return [
    {
      id: 'pct',
      label: '涨幅强弱',
      rank: sectorRelation?.targetRankByPct ?? null,
      total,
      percentile: toPct(sectorRelation?.targetRankByPct),
    },
    {
      id: 'main',
      label: '主力资金',
      rank: sectorRelation?.targetRankByMainNet ?? null,
      total,
      percentile: toPct(sectorRelation?.targetRankByMainNet),
    },
    {
      id: 'turnover',
      label: '换手活跃',
      rank: sectorRelation?.targetRankByTurnoverRate ?? null,
      total,
      percentile: toPct(sectorRelation?.targetRankByTurnoverRate),
    },
    {
      id: 'mv',
      label: '市值体量',
      rank: sectorRelation?.targetRankByCircMv ?? null,
      total,
      percentile: toPct(sectorRelation?.targetRankByCircMv),
    },
  ];
}
