import { evaluateBarLimitState, type InstrumentShortTermMeta, type MarketDailyBasicRow, type MarketDailyRow } from './shortTermLeaderEngine.ts';
import type {
  AdaptiveMarketStage,
  AdaptiveMarketStrategy,
  AdaptiveModernCalibrationItem,
  AShareBoard,
  BroadIndexRegimeTag,
  BroadIndexSnapshot,
  DailyBar,
  DualFeedbackMetrics,
  MarketReturnBucket,
  MarketSectorStructureSnapshot,
  MarketSnapshot,
  MarketStyleDivergence,
  OversoldBounceCandidate,
  SectorArbitrageChain,
  SectorConstituentMove,
  SectorRegimeCategory,
  SectorRegimeState,
  SectorRegimeSummaryItem,
  SectorStructureItem,
  SectorTierLevel,
  StockMomentumState,
} from '../domain/types.ts';

export interface BroadIndexMeta {
  symbol: string;
  name: string;
  prefixed: string;
  category: BroadIndexSnapshot['category'];
}

export const BROAD_INDEX_CATALOG: readonly BroadIndexMeta[] = [
  { symbol: '000001.SH', name: '上证指数', prefixed: 'sh000001', category: 'BROAD' },
  { symbol: '399001.SZ', name: '深证成指', prefixed: 'sz399001', category: 'BROAD' },
  { symbol: '399006.SZ', name: '创业板指', prefixed: 'sz399006', category: 'GROWTH' },
  { symbol: '000300.SH', name: '沪深300', prefixed: 'sh000300', category: 'LARGE_CAP' },
  { symbol: '000688.SH', name: '科创50', prefixed: 'sh000688', category: 'GROWTH' },
  { symbol: '000905.SH', name: '中证500', prefixed: 'sh000905', category: 'SMALL_MID' },
  { symbol: '000852.SH', name: '中证1000', prefixed: 'sh000852', category: 'SMALL_MID' },
  { symbol: '899050.BJ', name: '北证50', prefixed: 'bj899050', category: 'BSE' },
];

const ALLOWED_INDEX_HOSTS = new Set(['qt.gtimg.cn', 'web.ifzq.gtimg.cn', 'money.finance.sina.com.cn']);

/**
 * Enforce strict HTTPS host allowlist for broad index quotes & K-lines (anti-SSRF).
 */
export function assertSafeMarketIndexUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('无效的大盘指数接口 URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('大盘指数接口仅允许 HTTPS 协议');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_INDEX_HOSTS.has(host)) {
    throw new Error(`禁止访问非白名单指数域名: ${host}`);
  }
  return parsed;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function medianOf(nums: readonly number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return round2(sorted[mid]);
  return round2((sorted[mid - 1] + sorted[mid]) / 2);
}

function percentileOf(nums: readonly number[], p: number): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const idx = clamp(Math.floor((sorted.length - 1) * p), 0, sorted.length - 1);
  return round2(sorted[idx]);
}

function isUnrestrictedNewIpo(name: string): boolean {
  return /^[NC][\u4e00-\u9fa5]/.test(name.trim());
}

function inferBoardFromSymbol(symbol: string): AShareBoard {
  if (symbol.endsWith('.BJ')) return 'BSE';
  if (symbol.startsWith('688') || symbol.startsWith('689')) return 'STAR';
  if (symbol.startsWith('300') || symbol.startsWith('301')) return 'CHINEXT';
  if (symbol.endsWith('.SZ')) return 'SZ_MAIN';
  return 'SH_MAIN';
}

function resolveMeta(
  symbol: string,
  metaMap: Record<string, InstrumentShortTermMeta>,
): InstrumentShortTermMeta {
  const existing = metaMap[symbol];
  if (existing) return existing;
  return {
    symbol,
    name: symbol,
    industry: '未分类',
    board: inferBoardFromSymbol(symbol),
    stStatus: 'NORMAL',
  };
}

/**
 * Evaluate a single broad A-share index snapshot + recent daily bars into technical regime state.
 */
export function evaluateBroadIndexSnapshot(
  meta: BroadIndexMeta,
  quote: MarketSnapshot | null,
  bars: DailyBar[],
): BroadIndexSnapshot {
  const sortedBars = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  const latestBar = sortedBars.length > 0 ? sortedBars[sortedBars.length - 1] : null;
  const lastPrice = quote?.lastPrice ?? latestBar?.close ?? null;
  const prevClose =
    quote?.prevClose ??
    (sortedBars.length >= 2 ? sortedBars[sortedBars.length - 2].close : latestBar?.open ?? null);
  const open = quote?.openPrice ?? latestBar?.open ?? null;
  const high = quote?.highPrice ?? latestBar?.high ?? null;
  const low = quote?.lowPrice ?? latestBar?.low ?? null;
  const changePct =
    quote?.changePct !== null && quote?.changePct !== undefined
      ? round2(quote.changePct)
      : lastPrice !== null && prevClose !== null && prevClose > 0
        ? round2(((lastPrice - prevClose) / prevClose) * 100)
        : null;

  const closes = sortedBars.map((b) => b.close).filter((c) => Number.isFinite(c) && c > 0);
  if (lastPrice !== null && closes.length > 0 && Math.abs(closes[closes.length - 1] - lastPrice) > 0.005) {
    closes[closes.length - 1] = lastPrice;
  } else if (lastPrice !== null && closes.length === 0) {
    closes.push(lastPrice);
  }

  const ma5 =
    closes.length >= 5
      ? round2(closes.slice(-5).reduce((acc, v) => acc + v, 0) / 5)
      : null;
  const ma20 =
    closes.length >= 20
      ? round2(closes.slice(-20).reduce((acc, v) => acc + v, 0) / 20)
      : null;
  const aboveMa5 = lastPrice !== null && ma5 !== null ? lastPrice >= ma5 : null;
  const aboveMa20 = lastPrice !== null && ma20 !== null ? lastPrice >= ma20 : null;

  const fiveDayPctChg =
    closes.length >= 6 && lastPrice !== null && closes[closes.length - 6] > 0
      ? round2(((lastPrice - closes[closes.length - 6]) / closes[closes.length - 6]) * 100)
      : closes.length >= 2 && lastPrice !== null && closes[0] > 0
        ? round2(((lastPrice - closes[0]) / closes[0]) * 100)
        : null;

  const twentyDayPctChg =
    closes.length >= 20 && lastPrice !== null && closes[closes.length - 20] > 0
      ? round2(((lastPrice - closes[closes.length - 20]) / closes[closes.length - 20]) * 100)
      : null;

  let volExpansionRatio: number | null = null;
  if (sortedBars.length >= 5) {
    const latestVol = quote?.volumeLots ?? sortedBars[sortedBars.length - 1].volumeLots;
    const prior = sortedBars.slice(-6, -1).map((b) => b.volumeLots).filter((v) => v > 0);
    if (latestVol > 0 && prior.length > 0) {
      const avgVol = prior.reduce((acc, v) => acc + v, 0) / prior.length;
      if (avgVol > 0) volExpansionRatio = round2(latestVol / avgVol);
    }
  }

  let closePositionInRange: number | null = null;
  if (lastPrice !== null && high !== null && low !== null) {
    const range = high - low;
    closePositionInRange =
      range > 0.0001
        ? round2(clamp((lastPrice - low) / range, 0, 1))
        : changePct !== null && changePct >= 0
          ? 1
          : 0;
  }

  let regimeTag: BroadIndexRegimeTag = '数据待同步';
  let regimeNote = '尚未同步指数实时行情与 K 线数据';

  if (lastPrice !== null && changePct !== null) {
    const vol = volExpansionRatio ?? 1.0;
    const cpos = closePositionInRange ?? 0.5;
    if (changePct >= 0.8 && (vol >= 1.1 || cpos >= 0.72) && aboveMa5 !== false) {
      regimeTag = '放量主升';
      regimeNote = `站稳 5 日线且量能配合（${volExpansionRatio ? `${volExpansionRatio}x` : '强承接'}），多头趋势主导`;
    } else if (changePct <= -1.0 && (vol >= 1.08 || aboveMa20 === false || cpos <= 0.28)) {
      regimeTag = '放量破位杀跌';
      regimeNote = `抛压集中释放（收盘位 ${Math.round(cpos * 100)}%${aboveMa20 === false ? '，跌破 20 日均线' : ''}），严防情绪连带杀跌`;
    } else if (vol >= 1.25 && Math.abs(changePct) <= 0.65 && cpos < 0.52) {
      regimeTag = '放量滞涨';
      regimeNote = `放量 ${vol}x 但指数收于日内下半区，上方兑现筹码显著`;
    } else if (fiveDayPctChg !== null && fiveDayPctChg >= 2.5 && Math.abs(changePct) < 0.9) {
      regimeTag = '高位震荡分歧';
      regimeNote = `5 日累计 +${fiveDayPctChg.toFixed(1)}% 后转入高位换手分歧，盯紧 5 日线支撑`;
    } else if (changePct >= 0.3 && volExpansionRatio !== null && volExpansionRatio < 0.95) {
      regimeTag = '缩量反弹';
      regimeNote = `量能缩减至 ${volExpansionRatio}x 的弱修复反抽，持续性需次日补量验证`;
    } else if (changePct <= -0.3 && (volExpansionRatio === null || volExpansionRatio < 1.05)) {
      regimeTag = '缩量阴跌磨底';
      regimeNote = `缩量回落（${volExpansionRatio ? `${volExpansionRatio}x` : '交投偏弱'}），资金观望等待放量止跌信号`;
    } else {
      regimeTag = '箱体震荡';
      regimeNote = `多空力量相对均衡（${aboveMa20 === true ? '20 日线上方震荡' : aboveMa20 === false ? '20 日线下方整理' : '窄幅整理'}）`;
    }
  }

  return {
    symbol: meta.symbol,
    name: quote?.name || meta.name,
    category: meta.category,
    lastPrice,
    prevClose,
    open,
    high,
    low,
    changePct,
    fiveDayPctChg,
    twentyDayPctChg,
    ma5,
    ma20,
    aboveMa5,
    aboveMa20,
    turnoverCny: quote?.turnoverCny ?? null,
    volExpansionRatio,
    closePositionInRange,
    sparklineCloses: closes.slice(-20),
    regimeTag,
    regimeNote,
    tradeDate: latestBar?.date ?? quote?.eventTime.slice(0, 10) ?? 'UNAVAILABLE',
    origin: quote?.origin ?? (latestBar ? latestBar.origin : 'UNAVAILABLE'),
    source: quote?.source ?? (latestBar ? latestBar.source : '腾讯行情快照'),
  };
}

/**
 * Compute Broad-Market Style Scissor & Index-vs-Breadth Divergence Diagnosis.
 */
export function computeMarketStyleDivergence(
  indices: readonly BroadIndexSnapshot[],
  advanceRatioPct: number | null,
  medianPctChg: number | null,
): MarketStyleDivergence {
  const bySymbol = new Map(indices.map((i) => [i.symbol, i]));
  const sh = bySymbol.get('000001.SH')?.changePct ?? null;
  const hs300 = bySymbol.get('000300.SH')?.changePct ?? null;
  const chinext = bySymbol.get('399006.SZ')?.changePct ?? null;
  const csi1000 = bySymbol.get('000852.SH')?.changePct ?? null;

  const largeVsSmallSpreadPct =
    hs300 !== null && csi1000 !== null ? round2(hs300 - csi1000) : null;
  const growthVsMainSpreadPct =
    chinext !== null && sh !== null ? round2(chinext - sh) : null;

  if (sh === null && advanceRatioPct === null) {
    return {
      largeVsSmallSpreadPct,
      growthVsMainSpreadPct,
      indexVsBreadthStatus: '数据待同步',
      headlineVerdict: '尚未同步大盘指数与全市场板块快照',
      detailNote: '点击「同步大盘与全板块」拉取 8 大核心指数与全市场 5,500+ 只 A 股实时结构数据。',
    };
  }

  const adv = advanceRatioPct ?? 50;
  const shVal = sh ?? 0;
  const hs300Val = hs300 ?? shVal;
  const spread = largeVsSmallSpreadPct ?? 0;
  const medStr = medianPctChg !== null ? `${medianPctChg >= 0 ? '+' : ''}${medianPctChg.toFixed(2)}%` : '—';

  if (shVal >= 0.3 && adv >= 62) {
    return {
      largeVsSmallSpreadPct,
      growthVsMainSpreadPct,
      indexVsBreadthStatus: '普涨共振',
      headlineVerdict: '指数与个股赚钱效应共振走强，主线进攻窗口打开',
      detailNote: `上证 ${shVal >= 0 ? '+' : ''}${shVal.toFixed(2)}%，全市场上涨占比 ${adv.toFixed(1)}%（个股中位数 ${medStr}），属于指数与广度同步共振格局。`,
    };
  }

  if (hs300Val >= -0.05 && (adv < 44 || spread >= 0.85)) {
    return {
      largeVsSmallSpreadPct,
      growthVsMainSpreadPct,
      indexVsBreadthStatus: '权重护盘·小票失血',
      headlineVerdict: '指数表面偏稳但小盘股失血（赚指数不赚钱）',
      detailNote: `沪深300相对中证1000超额 ${spread >= 0 ? '+' : ''}${spread.toFixed(2)}%，全市场上涨占比仅 ${adv.toFixed(1)}%（中位数 ${medStr}），严防盲目追高题材小票。`,
    };
  }

  if ((csi1000 !== null && csi1000 >= 0.35 && spread <= -0.75) || (shVal <= 0.1 && adv >= 56)) {
    return {
      largeVsSmallSpreadPct,
      growthVsMainSpreadPct,
      indexVsBreadthStatus: '小盘题材活跃·权重压盘',
      headlineVerdict: '权重压盘但中小盘题材局部赚钱效应活跃',
      detailNote: `中证1000显著跑赢沪深300（剪刀差 ${spread.toFixed(2)}%），上涨占比 ${adv.toFixed(1)}%（中位数 ${medStr}），资金向高弹性细分题材集中。`,
    };
  }

  if (shVal <= -0.45 && adv <= 36) {
    return {
      largeVsSmallSpreadPct,
      growthVsMainSpreadPct,
      indexVsBreadthStatus: '普跌泥沙俱下',
      headlineVerdict: '大盘与个股同步走弱，系统性风险偏好回落',
      detailNote: `上证 ${shVal.toFixed(2)}%，全市场上涨占比仅 ${adv.toFixed(1)}%（中位数 ${medStr}），场内防守为主，警惕高位板块补跌核按钮。`,
    };
  }

  return {
    largeVsSmallSpreadPct,
    growthVsMainSpreadPct,
    indexVsBreadthStatus: '结构分化震荡',
    headlineVerdict: '大盘区间震荡，板块间高切低与结构分化主导',
    detailNote: `上证 ${shVal >= 0 ? '+' : ''}${shVal.toFixed(2)}%，上涨占比 ${adv.toFixed(1)}%（中位数 ${medStr}），沪深300-中证1000 差值 ${largeVsSmallSpreadPct !== null ? `${largeVsSmallSpreadPct >= 0 ? '+' : ''}${largeVsSmallSpreadPct}%` : '—'}，需精选主线并规避领跌退潮板块。`,
  };
}

/**
 * Deterministic A-share stock rising-state classifier (领涨状态).
 */
export function classifyStockRisingState(params: {
  pctChg: number;
  threeDayPctChg: number | null;
  volExpansionRatio: number | null;
  closePositionInRange: number;
  hasRealIntradayOhlc?: boolean;
  consecutiveLimitUps: number;
  isLimitUp: boolean;
  isOneWordLimitUp: boolean;
  isBrokenLimitUp: boolean;
}): { stateTag: StockMomentumState; stateReason: string } {
  const vol = params.volExpansionRatio;
  const realOhlc = params.hasRealIntradayOhlc !== false;
  if (params.isOneWordLimitUp) {
    return {
      stateTag: '一字缩量顶板',
      stateReason: `全天一字封死（${params.consecutiveLimitUps}连板），买盘惜售但筹码未充分换手`,
    };
  }
  if (params.isLimitUp && params.consecutiveLimitUps >= 2) {
    return {
      stateTag: '换手连板真龙',
      stateReason: `${params.consecutiveLimitUps}连板充分换手晋级，确立板块空间高度锚`,
    };
  }
  if (params.isLimitUp) {
    return {
      stateTag: '主线放量首板',
      stateReason: `日内封死涨停${vol !== null ? `（量能 ${vol.toFixed(2)}x）` : ''}，充当板块日内进攻先锋`,
    };
  }
  if (params.isBrokenLimitUp) {
    return {
      stateTag: '冲板回落分歧',
      stateReason: `盘中触及涨停后开板${realOhlc ? `（收盘位 ${Math.round(params.closePositionInRange * 100)}%）` : ''}，高位换手分歧加剧`,
    };
  }
  if (
    params.pctChg >= 3.2 &&
    params.threeDayPctChg !== null &&
    params.threeDayPctChg < params.pctChg - 1.5 &&
    (vol === null || vol >= 1.3)
  ) {
    return {
      stateTag: '低位放量反包',
      stateReason: `前期回撤后放量反包（${vol !== null ? `${vol.toFixed(2)}x` : '资金回流'}${realOhlc ? `，收盘承接 ${Math.round(params.closePositionInRange * 100)}%` : ''}），资金右侧回流`,
    };
  }
  if (
    params.pctChg >= 3.0 &&
    ((vol !== null && vol >= 1.25) || (realOhlc && params.closePositionInRange >= 0.72) || (!realOhlc && params.pctChg >= 5.0))
  ) {
    return {
      stateTag: '趋势放量主升',
      stateReason: `强势走高（${realOhlc ? `收盘位 ${Math.round(params.closePositionInRange * 100)}%` : `涨幅 +${params.pctChg.toFixed(2)}%`}${vol !== null ? `，量能 ${vol.toFixed(2)}x` : ''}），买盘主动承接`,
    };
  }
  return {
    stateTag: '缩量温和跟涨',
    stateReason: `跟随板块温和走高（${vol !== null ? `量能 ${vol.toFixed(2)}x` : '暂缺前日量能对比'}），需观察后续补量持续性`,
  };
}

/**
 * Deterministic A-share stock falling-state classifier (领跌状态).
 */
export function classifyStockFallingState(params: {
  pctChg: number;
  highPctFromPrevClose: number;
  fiveDayPctChg: number | null;
  volExpansionRatio: number | null;
  closePositionInRange: number;
  hasRealIntradayOhlc?: boolean;
  consecutiveLimitDowns: number;
  isLimitDown: boolean;
  isOneWordLimitDown: boolean;
  isBrokenLimitUp: boolean;
}): { stateTag: StockMomentumState; stateReason: string } {
  const vol = params.volExpansionRatio;
  const realOhlc = params.hasRealIntradayOhlc !== false;
  if (params.isOneWordLimitDown || (params.isLimitDown && params.consecutiveLimitDowns >= 2)) {
    return {
      stateTag: '一字跌停核按钮',
      stateReason: `流动性枯竭封死跌停（${Math.max(1, params.consecutiveLimitDowns)}连跌停），严禁左侧徒手接飞刀`,
    };
  }
  if (params.isLimitDown) {
    return {
      stateTag: '放量恐慌跌停',
      stateReason: `放量砸至跌停板${vol !== null ? `（量能 ${vol.toFixed(2)}x）` : ''}，恐慌踩踏盘集中出清`,
    };
  }
  if (params.isBrokenLimitUp || (realOhlc && params.highPctFromPrevClose >= 6.0 && params.pctChg <= -2.0)) {
    return {
      stateTag: '炸板大面回落',
      stateReason: `盘中冲高 +${params.highPctFromPrevClose.toFixed(1)}% 后大幅跳水至 ${params.pctChg.toFixed(2)}%，套牢盘沉重`,
    };
  }
  if (
    params.pctChg <= -3.0 &&
    params.fiveDayPctChg !== null &&
    params.fiveDayPctChg >= 3.5 &&
    (vol === null || vol >= 1.2)
  ) {
    return {
      stateTag: '高位放量派发',
      stateReason: `近 5 日高位累积涨幅后放量砸盘（${vol !== null ? `${vol.toFixed(2)}x` : '资金兑现'}），谨防主升转退潮`,
    };
  }
  if (
    params.pctChg <= -3.2 &&
    ((vol !== null && vol >= 1.18) || (realOhlc && params.closePositionInRange <= 0.25) || (!realOhlc && params.pctChg <= -5.5))
  ) {
    return {
      stateTag: '破位放量下杀',
      stateReason: `破位下杀（${realOhlc ? `收盘位 ${Math.round(params.closePositionInRange * 100)}%` : `跌幅 ${params.pctChg.toFixed(2)}%`}${vol !== null ? `，量能 ${vol.toFixed(2)}x` : ''}），空头宣泄尚未企稳`,
    };
  }
  return {
    stateTag: '缩量阴跌寻底',
    stateReason: `交投偏弱阴跌走低（${vol !== null ? `量能 ${vol.toFixed(2)}x` : '暂缺前日量能对比'}），缺乏主动买盘护盘`,
  };
}

/**
 * Deterministic 12-state A-share sector regime classifier covering 领涨状态 / 震荡分化 / 领跌状态.
 */
export function classifySectorRegimeState(params: {
  stockCount: number;
  avgPctChg: number;
  medianPctChg: number;
  weightVsEqualSpreadPct: number;
  advancingPct: number;
  limitUpCount: number;
  limitDownCount: number;
  brokenLimitUpCount: number;
  bigDropCount: number;
  threeDayAvgPctChg: number | null;
  fiveDayAvgPctChg: number | null;
  turnoverDeltaPct: number | null;
  dispersionPct: number;
  topGainerPct: number;
  worstLoserPct: number;
}): {
  regimeCategory: SectorRegimeCategory;
  regimeState: SectorRegimeState;
  regimeRationale: string;
} {
  const bigDropRatio = params.bigDropCount / Math.max(1, params.stockCount);

  // 1) LEADING_RISE states (领涨状态)
  if (params.avgPctChg >= 0.35) {
    if (
      params.avgPctChg >= 1.8 &&
      params.advancingPct >= 72 &&
      (params.limitUpCount >= 2 || (params.turnoverDeltaPct !== null && params.turnoverDeltaPct >= 8))
    ) {
      return {
        regimeCategory: 'LEADING_RISE',
        regimeState: '主升普涨加速',
        regimeRationale: `板块均涨 +${params.avgPctChg.toFixed(2)}%，上涨率 ${params.advancingPct.toFixed(0)}%，涨停 ${params.limitUpCount} 家，资金全面做多共振`,
      };
    }
    if (params.weightVsEqualSpreadPct >= 0.85 && params.medianPctChg < params.avgPctChg * 0.65) {
      return {
        regimeCategory: 'LEADING_RISE',
        regimeState: '权重拉抬护盘',
        regimeRationale: `成交加权涨幅领先等权 +${params.weightVsEqualSpreadPct.toFixed(2)}%，大市值权重拉抬明显而中小成员涨幅落后`,
      };
    }
    if (
      (params.limitUpCount >= 2 || params.topGainerPct >= 9.5) &&
      params.advancingPct < 72
    ) {
      return {
        regimeCategory: 'LEADING_RISE',
        regimeState: '龙头领涨分化',
        regimeRationale: `前排龙头打出高度（涨停 ${params.limitUpCount} 家，极差 ${params.dispersionPct.toFixed(1)}%），但板块上涨率仅 ${params.advancingPct.toFixed(0)}%，资金抱团核心弃后排`,
      };
    }
    if (
      params.avgPctChg >= 0.8 &&
      params.threeDayAvgPctChg !== null &&
      params.threeDayAvgPctChg <= params.avgPctChg - 0.8 &&
      params.turnoverDeltaPct !== null &&
      params.turnoverDeltaPct >= 5
    ) {
      return {
        regimeCategory: 'LEADING_RISE',
        regimeState: '放量底部启动',
        regimeRationale: `前 3 日偏弱（${params.threeDayAvgPctChg.toFixed(2)}%）今日放量 +${params.turnoverDeltaPct.toFixed(1)}% 转强至 +${params.avgPctChg.toFixed(2)}%，呈现右侧启动切换特征`,
      };
    }
    if (params.turnoverDeltaPct !== null && params.turnoverDeltaPct >= 10) {
      return {
        regimeCategory: 'LEADING_RISE',
        regimeState: '放量底部启动',
        regimeRationale: `板块均涨 +${params.avgPctChg.toFixed(2)}% 且较前日显著放量 +${params.turnoverDeltaPct.toFixed(1)}%（上涨率 ${params.advancingPct.toFixed(0)}%），增量资金主动切入`,
      };
    }
    return {
      regimeCategory: 'LEADING_RISE',
      regimeState: '缩量弱修复',
      regimeRationale: `板块均涨 +${params.avgPctChg.toFixed(2)}%（${
        params.turnoverDeltaPct !== null
          ? `较前日成交 ${params.turnoverDeltaPct >= 0 ? '+' : ''}${params.turnoverDeltaPct.toFixed(1)}%`
          : '缺前日量能对比'
      }），属温和修复轮动，需观察次日接力`,
    };
  }

  // 2) LEADING_FALL states (领跌状态)
  if (params.avgPctChg <= -0.35) {
    if (
      params.avgPctChg <= -0.8 &&
      ((params.fiveDayAvgPctChg !== null && params.fiveDayAvgPctChg >= 3.0) ||
        (params.brokenLimitUpCount >= 2 && params.limitDownCount >= 1))
    ) {
      return {
        regimeCategory: 'LEADING_FALL',
        regimeState: '高位退潮核按钮',
        regimeRationale: `前期强势（5日 ${params.fiveDayAvgPctChg !== null ? `+${params.fiveDayAvgPctChg.toFixed(1)}%` : '高位'}）后转跌 ${params.avgPctChg.toFixed(2)}%（跌停 ${params.limitDownCount} 家 / 炸板 ${params.brokenLimitUpCount} 家），严防高位退潮核按钮`,
      };
    }
    if (
      params.avgPctChg <= -1.6 &&
      (params.limitDownCount >= 1 ||
        bigDropRatio >= 0.16 ||
        (params.turnoverDeltaPct !== null && params.turnoverDeltaPct >= 8))
    ) {
      return {
        regimeCategory: 'LEADING_FALL',
        regimeState: '恐慌放量杀跌',
        regimeRationale: `均跌 ${params.avgPctChg.toFixed(2)}%，大跌超 5% 占比 ${(bigDropRatio * 100).toFixed(0)}%（跌停 ${params.limitDownCount} 家），恐慌筹码集中宣泄`,
      };
    }
    if (params.weightVsEqualSpreadPct <= -0.85 && params.medianPctChg > params.avgPctChg + 0.45) {
      return {
        regimeCategory: 'LEADING_FALL',
        regimeState: '权重砸盘拖累',
        regimeRationale: `加权跌幅弱于等权 ${params.weightVsEqualSpreadPct.toFixed(2)}%，大市值权重补跌拖累板块与指数`,
      };
    }
    if ((params.limitDownCount >= 1 || params.worstLoserPct <= -7.5) && params.medianPctChg >= -0.65) {
      return {
        regimeCategory: 'LEADING_FALL',
        regimeState: '局部爆雷拖累',
        regimeRationale: `板块中位数仅 ${params.medianPctChg.toFixed(2)}%，但个别标的暴跌 ${params.worstLoserPct.toFixed(1)}% 拉低均值，属局部风险非全面溃败`,
      };
    }
    return {
      regimeCategory: 'LEADING_FALL',
      regimeState: '阴跌缩量失血',
      regimeRationale: `均跌 ${params.avgPctChg.toFixed(2)}%（上涨率仅 ${params.advancingPct.toFixed(0)}%${params.turnoverDeltaPct !== null ? `，成交变化 ${params.turnoverDeltaPct >= 0 ? '+' : ''}${params.turnoverDeltaPct.toFixed(1)}%` : ''}），资金持续流出缺乏承接`,
    };
  }

  // 3) NEUTRAL_ROTATION states (震荡分化)
  if (
    (params.fiveDayAvgPctChg !== null && params.fiveDayAvgPctChg >= 3.5) ||
    params.dispersionPct >= 14 ||
    params.brokenLimitUpCount >= 2
  ) {
    return {
      regimeCategory: 'NEUTRAL_ROTATION',
      regimeState: '高位分歧震荡',
      regimeRationale: `板块均值持平（${params.avgPctChg >= 0 ? '+' : ''}${params.avgPctChg.toFixed(2)}%）但内部极差达 ${params.dispersionPct.toFixed(1)}%，资金高位换手分歧`,
    };
  }

  return {
    regimeCategory: 'NEUTRAL_ROTATION',
    regimeState: '缩量横盘轮动',
    regimeRationale: `板块窄幅整理（${params.avgPctChg >= 0 ? '+' : ''}${params.avgPctChg.toFixed(2)}%），等待主线外溢或新催化打破平衡`,
  };
}

/**
 * Classify sector into Yangjia's 4-tier hotspot hierarchy (R-C1), calibrated to modern A-share turnover share & 5-day persistence.
 */
export function classifySectorTier(params: {
  regimeCategory: SectorRegimeCategory;
  regimeState: SectorRegimeState;
  avgPctChg: number;
  threeDayAvgPctChg: number | null;
  fiveDayAvgPctChg: number | null;
  advancingPct: number;
  limitUpCount: number;
  turnoverSharePct: number;
  turnoverDeltaPct: number | null;
  maxConsecutiveBoards: number;
}): { tierLevel: SectorTierLevel; tierRationale: string } {
  const fiveDay = params.fiveDayAvgPctChg ?? params.threeDayAvgPctChg ?? params.avgPctChg;
  const threeDay = params.threeDayAvgPctChg ?? params.avgPctChg;

  if (params.regimeCategory === 'LEADING_FALL') {
    return {
      tierLevel: '退潮观察',
      tierRationale: `当前处于「${params.regimeState}」，资金净流出期，严禁将其误判为主流主线硬扛`,
    };
  }

  // 主流：持续多日走强 + 大体量成交占比 + 板块宽度或涨停集群共振
  if (
    params.avgPctChg >= 0.6 &&
    fiveDay >= 2.2 &&
    params.advancingPct >= 60 &&
    (params.limitUpCount >= 2 || params.turnoverSharePct >= 2.0) &&
    (params.turnoverDeltaPct === null || params.turnoverDeltaPct >= -10)
  ) {
    return {
      tierLevel: '主流',
      tierRationale: `5日累计 ${fiveDay >= 0 ? '+' : ''}${fiveDay.toFixed(1)}% 且成交占比 ${params.turnoverSharePct.toFixed(1)}%、上涨率 ${params.advancingPct.toFixed(0)}%（涨停 ${params.limitUpCount} 家），具备持续容量与反复波段基础`,
    };
  }

  // 次主流：由高标连板/强龙头带队持续数日，容量略小于主流
  if (
    (params.maxConsecutiveBoards >= 2 || params.limitUpCount >= 2) &&
    threeDay >= 1.2 &&
    params.avgPctChg >= 0.35
  ) {
    return {
      tierLevel: '次主流',
      tierRationale: `由 ${Math.max(1, params.maxConsecutiveBoards)} 连板核心龙头带队（3日 ${threeDay >= 0 ? '+' : ''}${threeDay.toFixed(1)}%），适合围绕真龙承接与低位首动套利`,
    };
  }

  // 支流：资金轮动衍生或放量底部启动，宽度尚可但持续性仍需验证
  if (
    params.avgPctChg >= 0.35 &&
    (params.advancingPct >= 55 || (params.turnoverDeltaPct !== null && params.turnoverDeltaPct >= 10))
  ) {
    return {
      tierLevel: '支流',
      tierRationale: `今日资金轮动活跃（均涨 +${params.avgPctChg.toFixed(2)}%${params.turnoverDeltaPct !== null ? `，成交变化 ${params.turnoverDeltaPct >= 0 ? '+' : ''}${params.turnoverDeltaPct.toFixed(1)}%` : ''}），属主线外溢或轮动支流，需防隔日一日游`,
    };
  }

  return {
    tierLevel: '非主流',
    tierRationale: `当前缺乏持续资金容量与集群涨停验证，若属突发消息刺激仅宜按超短节奏审视，不追后排杂毛`,
  };
}

/**
 * Build modernized Yangjia Dual-Feedback Metrics (追涨环 O-1 + 抄底环 O-2 + 现代多板宽 P05 跌幅收敛 + 相对量能比).
 */
export function computeDualFeedbackMetrics(params: {
  indices: readonly BroadIndexSnapshot[];
  prevDateRows: readonly MarketDailyRow[];
  latestBySymbol: ReadonlyMap<string, MarketDailyRow>;
  instrumentMetaMap: Record<string, InstrumentShortTermMeta>;
  allPcts: readonly number[];
  limitDownCount: number;
  bigDropCount: number;
  universeCount: number;
  dailyTurnoversChrono: readonly number[]; // oldest -> newest
  laggingSectorAvgToday?: number | null;
  panicFallingSectorCount: number;
}): DualFeedbackMetrics {
  const normalPrevRows = params.prevDateRows.filter((r) => {
    const meta = resolveMeta(r.symbol, params.instrumentMetaMap);
    return meta.industry !== '市场基准指数' && !isUnrestrictedNewIpo(meta.name) && meta.stStatus === 'NORMAL';
  });

  // O-1: 昨日涨幅前 20 & 昨日涨停股今日次日溢价
  const prevTop20 = [...normalPrevRows]
    .filter((r) => r.pctChg > 0)
    .sort((a, b) => b.pctChg - a.pctChg || b.amountCny - a.amountCny)
    .slice(0, 20);

  let top20Sum = 0;
  let top20Cnt = 0;
  let top20Pos = 0;
  for (const prev of prevTop20) {
    const today = params.latestBySymbol.get(prev.symbol);
    if (!today) continue;
    top20Sum += clamp(today.pctChg, -20, 20);
    top20Cnt += 1;
    if (today.pctChg > 0.01) top20Pos += 1;
  }

  let prevLuCnt = 0;
  let prevLuNextSum = 0;
  let prevLuPromoted = 0;
  for (const prev of normalPrevRows) {
    const meta = resolveMeta(prev.symbol, params.instrumentMetaMap);
    const prevSt = evaluateBarLimitState(prev, meta.board, meta.stStatus);
    if (!prevSt.isLimitUp) continue;
    const today = params.latestBySymbol.get(prev.symbol);
    if (!today) continue;
    prevLuCnt += 1;
    prevLuNextSum += clamp(today.pctChg, -20, 20);
    const todaySt = evaluateBarLimitState(today, meta.board, meta.stStatus);
    if (todaySt.isLimitUp) prevLuPromoted += 1;
  }

  const prevTop20NextDayAvgPct = top20Cnt > 0 ? round2(top20Sum / top20Cnt) : null;
  const prevTop20PositiveRatePct = top20Cnt > 0 ? round2((top20Pos / top20Cnt) * 100) : null;
  const prevLimitUpNextDayAvgPct = prevLuCnt > 0 ? round2(prevLuNextSum / prevLuCnt) : null;
  const prevLimitUpPromotionRatePct = prevLuCnt > 0 ? round2((prevLuPromoted / prevLuCnt) * 100) : null;

  let chasingLoopState: DualFeedbackMetrics['chasingLoopState'] = '样本不足';
  const chasingAnchor = prevLimitUpNextDayAvgPct ?? prevTop20NextDayAvgPct;
  if (chasingAnchor !== null) {
    if (chasingAnchor >= 2.0 && (prevTop20PositiveRatePct === null || prevTop20PositiveRatePct >= 55)) {
      chasingLoopState = '赚钱效应扩散';
    } else if (chasingAnchor >= 0.35) {
      chasingLoopState = '温和正溢价';
    } else if (chasingAnchor >= -1.2) {
      chasingLoopState = '溢价衰减分歧';
    } else {
      chasingLoopState = '追涨亏钱效应';
    }
  }

  // O-2: 昨日跌幅前 20 今日是否止跌企稳
  const prevBottom20 = [...normalPrevRows]
    .filter((r) => r.pctChg < 0)
    .sort((a, b) => a.pctChg - b.pctChg || b.amountCny - a.amountCny)
    .slice(0, 20);

  let bot20Sum = 0;
  let bot20Cnt = 0;
  let bot20Stable = 0;
  for (const prev of prevBottom20) {
    const today = params.latestBySymbol.get(prev.symbol);
    if (!today) continue;
    bot20Sum += clamp(today.pctChg, -20, 20);
    bot20Cnt += 1;
    if (today.pctChg >= -1.5) bot20Stable += 1;
  }

  const prevBottom20NextDayAvgPct = bot20Cnt > 0 ? round2(bot20Sum / bot20Cnt) : null;
  const prevBottom20StabilizeRatePct = bot20Cnt > 0 ? round2((bot20Stable / bot20Cnt) * 100) : null;

  let dipBuyingLoopState: DualFeedbackMetrics['dipBuyingLoopState'] = '样本不足';
  if (prevBottom20NextDayAvgPct !== null && prevBottom20StabilizeRatePct !== null) {
    if (prevBottom20NextDayAvgPct >= 0.3 && prevBottom20StabilizeRatePct >= 65) {
      dipBuyingLoopState = '超跌止跌企稳';
    } else if (prevBottom20NextDayAvgPct >= -1.2 && prevBottom20StabilizeRatePct >= 45) {
      dipBuyingLoopState = '弱势震荡消化';
    } else if (prevBottom20NextDayAvgPct >= -3.0) {
      dipBuyingLoopState = '抄底亏钱·警惕补跌';
    } else {
      dipBuyingLoopState = '无抵抗崩溃';
    }
  }

  // O-3/O-4/O-5 现代校准版
  const tailDropP05Pct = percentileOf(params.allPcts, 0.05);
  const bigDropRatioPct =
    params.universeCount > 0 ? round2((params.bigDropCount / params.universeCount) * 100) : null;

  let marketVolumeRatioVs5d: number | null = null;
  if (params.dailyTurnoversChrono.length >= 2) {
    const latestAmt = params.dailyTurnoversChrono[params.dailyTurnoversChrono.length - 1];
    const priorAmts = params.dailyTurnoversChrono.slice(0, -1).filter((v) => v > 0);
    if (latestAmt > 0 && priorAmts.length > 0) {
      const avgPrior = priorAmts.reduce((a, b) => a + b, 0) / priorAmts.length;
      if (avgPrior > 0) marketVolumeRatioVs5d = round2(latestAmt / avgPrior);
    }
  }
  // Real fallback from broad market indices (000001.SH + 399001.SZ 20D K-lines) when multi-day full-market turnovers are unavailable
  if (marketVolumeRatioVs5d === null) {
    const coreIdxRatios = params.indices
      .filter((i) => i.symbol === '000001.SH' || i.symbol === '399001.SZ')
      .map((i) => i.volExpansionRatio)
      .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
    if (coreIdxRatios.length > 0) {
      marketVolumeRatioVs5d = round2(
        coreIdxRatios.reduce((a, b) => a + b, 0) / coreIdxRatios.length,
      );
    }
  }

  const shIndex = params.indices.find((i) => i.symbol === '000001.SH') ?? params.indices[0] ?? null;
  const indexMa5BiasPct =
    shIndex && shIndex.lastPrice !== null && shIndex.ma5 !== null && shIndex.ma5 > 0
      ? round2(((shIndex.lastPrice - shIndex.ma5) / shIndex.ma5) * 100)
      : null;

  // R-O4: 若抄底环持续亏钱且尾端跌幅发散，则触发强势股补跌预警
  const strongStockCatchDownRisk =
    dipBuyingLoopState === '抄底亏钱·警惕补跌' ||
    dipBuyingLoopState === '无抵抗崩溃' ||
    (tailDropP05Pct !== null && tailDropP05Pct <= -5.5 && params.limitDownCount >= 18);

  // R-M5 现代校准版超跌四条件检测
  const oversoldConditionDetails: string[] = [];
  let metCount = 0;
  if (shIndex && shIndex.fiveDayPctChg !== null && shIndex.fiveDayPctChg <= -2.2) {
    metCount += 1;
    oversoldConditionDetails.push(`条件1命中：上证 5 日累计 ${shIndex.fiveDayPctChg.toFixed(2)}%（连跌释放）`);
  }
  if (shIndex && shIndex.changePct !== null && shIndex.changePct <= -1.2) {
    metCount += 1;
    oversoldConditionDetails.push(`条件2命中：上证单日中大阴线 ${shIndex.changePct.toFixed(2)}%`);
  }
  if (indexMa5BiasPct !== null && indexMa5BiasPct <= -1.3) {
    metCount += 1;
    oversoldConditionDetails.push(`条件3命中：指数向下偏离 5 日线 ${indexMa5BiasPct.toFixed(2)}%`);
  }
  if (params.panicFallingSectorCount >= 3 || (bigDropRatioPct !== null && bigDropRatioPct >= 10)) {
    metCount += 1;
    oversoldConditionDetails.push(
      `条件4命中：恐慌/退潮领跌板块 ${params.panicFallingSectorCount} 个（跌幅≤-5% 占比 ${bigDropRatioPct ?? 0}%）`,
    );
  }
  if (oversoldConditionDetails.length === 0) {
    oversoldConditionDetails.push('当前未触发 R-M5 恐慌超跌四条件，不宜切换至纯恐慌抄底模式。');
  }

  return {
    prevTop20SampleCount: top20Cnt,
    prevTop20NextDayAvgPct,
    prevTop20PositiveRatePct,
    prevLimitUpCount: prevLuCnt,
    prevLimitUpNextDayAvgPct,
    prevLimitUpPromotionRatePct,
    chasingLoopState,
    prevBottom20SampleCount: bot20Cnt,
    prevBottom20NextDayAvgPct,
    prevBottom20StabilizeRatePct,
    prevLaggingSectorsNextDayAvgPct: params.laggingSectorAvgToday ?? null,
    dipBuyingLoopState,
    tailDropP05Pct,
    bigDropRatioPct,
    marketVolumeRatioVs5d,
    indexMa5BiasPct,
    strongStockCatchDownRisk,
    oversoldFourConditionsMetCount: metCount,
    oversoldConditionDetails,
  };
}

/**
 * Synthesize Modernized Adaptive Market Strategy combining Yangjia's dual-feedback + stage framework
 * and asking's chip/liquidity discipline, explicitly recalibrated for 2026 A-share reality (quant, 20cm/30cm, trillion-level volume, registration-system risk).
 */
export function computeAdaptiveMarketStrategy(params: {
  dualFeedback: DualFeedbackMetrics;
  advanceRatioPct: number | null;
  limitUpCount: number;
  limitDownCount: number;
  totalTurnoverCny: number | null;
  mainstreamSectorCount: number;
}): AdaptiveMarketStrategy {
  const df = params.dualFeedback;
  const adv = params.advanceRatioPct;
  if (adv === null) {
    return {
      stage: '数据待同步',
      recommendedMode: '数据待同步',
      objectiveEdgePct: null,
      suggestedPositionBandPct: [0, 0],
      singleStockCapPct: 15,
      modeExclusionRule: '同步真实全市场 5 日行情后自动判定热点进攻或超跌防御模式。',
      stageSummary: '等待真实行情快照同步。',
      exitDisciplineReminder: '严禁基于未同步数据或模拟数据制定仓位计划。',
      modernAdaptations: [],
    };
  }

  // Objective Edge Index (0-100) derived strictly from measurable real-market dual-feedback metrics (replacing subjective win-rate guesswork in R-X1)
  let edge = 50;
  edge += clamp((adv - 50) * 0.42, -18, 18);
  if (df.prevLimitUpNextDayAvgPct !== null) {
    edge += clamp(df.prevLimitUpNextDayAvgPct * 3.0, -14, 14);
  } else if (df.prevTop20NextDayAvgPct !== null) {
    edge += clamp(df.prevTop20NextDayAvgPct * 2.5, -12, 12);
  }
  if (df.prevBottom20StabilizeRatePct !== null) {
    edge += clamp((df.prevBottom20StabilizeRatePct - 55) * 0.25, -10, 10);
  }
  if (df.tailDropP05Pct !== null) {
    // Tighter tail drop (e.g. -2.2%) is healthier than wide tail drop (-6.8%)
    edge += clamp((df.tailDropP05Pct + 4.0) * 2.2, -10, 8);
  }
  if (df.marketVolumeRatioVs5d !== null) {
    edge += clamp((df.marketVolumeRatioVs5d - 1.0) * 18, -8, 8);
  }
  if (params.limitDownCount >= 20) edge -= 10;
  if (params.mainstreamSectorCount >= 2) edge += 5;
  const objectiveEdgePct = Math.round(clamp(edge, 15, 92));

  let stage: AdaptiveMarketStage;
  let recommendedMode: AdaptiveMarketStrategy['recommendedMode'];
  let suggestedPositionBandPct: [number, number];
  let singleStockCapPct: number;
  let stageSummary: string;
  let modeExclusionRule: string;

  const tailConverged =
    df.tailDropP05Pct !== null && df.tailDropP05Pct >= -3.6 && params.limitDownCount <= 12;

  if (
    df.dipBuyingLoopState === '无抵抗崩溃' ||
    (df.oversoldFourConditionsMetCount >= 3 && params.limitDownCount >= 20)
  ) {
    stage = '弱势中段·恐慌崩溃';
    recommendedMode = '超跌反抽试错';
    suggestedPositionBandPct = [10, 25];
    singleStockCapPct = 10;
    stageSummary = `抄底环承压（昨日领跌今日企稳率 ${df.prevBottom20StabilizeRatePct ?? '--'}%）且触发 ${df.oversoldFourConditionsMetCount}/4 项超跌共振条件，属恐慌抛压出清期。`;
    modeExclusionRule =
      'R-M5 现代执行：当前处于恐慌期，严禁追高高位强势题材（防补跌核按钮）；仅允许按 asking 人气超跌评分卡分批小仓试错，且绝不单票满仓硬扛。';
  } else if (df.strongStockCatchDownRisk || (df.chasingLoopState === '追涨亏钱效应' && adv < 42)) {
    stage = '弱势初段·防补跌';
    recommendedMode = '控仓防御观望';
    suggestedPositionBandPct = [0, 20];
    singleStockCapPct = 10;
    stageSummary = `追涨环「${df.chasingLoopState}」与抄底环「${df.dipBuyingLoopState}」同步转弱（P05 尾端跌幅 ${df.tailDropP05Pct ?? '--'}%），强势股存在补跌传导风险（R-O4）。`;
    modeExclusionRule =
      'R-M5 现代执行：赚钱效应与超跌出清均未确立，进入空仓/极轻仓观望窗口；看天气先减仓，不提前接飞刀。';
  } else if (
    (df.chasingLoopState === '赚钱效应扩散' || df.chasingLoopState === '温和正溢价') &&
    adv >= 52 &&
    !df.strongStockCatchDownRisk
  ) {
    stage = '主升共振进攻期';
    recommendedMode = '主线热点进攻';
    // Half-Kelly risk-capped sizing (never blindly 100% heavy as in 2011 retail era)
    suggestedPositionBandPct = objectiveEdgePct >= 75 ? [50, 75] : [35, 55];
    singleStockCapPct = 20;
    stageSummary = `追涨环「${df.chasingLoopState}」（昨涨停今溢价 ${df.prevLimitUpNextDayAvgPct ?? '--'}%）叠加抄底环企稳，全市场上涨率 ${adv.toFixed(1)}%，主流板块 ${params.mainstreamSectorCount} 个。`;
    modeExclusionRule =
      'R-M5 现代执行：赚钱效应主导时聚焦「主流/次主流」换手真龙与低位套利潜伏，不浪费仓位去博弈阴跌弱势杂毛。';
  } else if (
    tailConverged &&
    df.dipBuyingLoopState === '超跌止跌企稳' &&
    df.chasingLoopState !== '追涨亏钱效应'
  ) {
    stage = '弱势末段·收敛转强';
    recommendedMode = '核心轮动套利';
    suggestedPositionBandPct = [25, 45];
    singleStockCapPct = 15;
    stageSummary = `尾端跌幅收敛（P05 ${df.tailDropP05Pct ?? '--'}%，跌停 ${params.limitDownCount} 家）且昨日领跌止跌企稳（${df.prevBottom20StabilizeRatePct ?? '--'}%），接近养家 R-M3 弱转强拐点。`;
    modeExclusionRule =
      'R-M5 现代执行：优先盯紧率先放量启动的「主流/支流」新领涨方向与龙头首动后的低位套利，放弃缩量阴跌无量标的。';
  } else {
    stage = '结构轮动分歧期';
    recommendedMode = '核心轮动套利';
    suggestedPositionBandPct = [20, 40];
    singleStockCapPct = 15;
    stageSummary = `市场处于结构分化轮动（上涨率 ${adv.toFixed(1)}%，追涨环「${df.chasingLoopState}」，抄底环「${df.dipBuyingLoopState}」），资金高切低频繁。`;
    modeExclusionRule =
      'R-M5 现代执行：杜绝追高一致性后排，只做主流分歧承接或龙头确立后的同板块低位套利潜伏（R-C5/C6）。';
  }

  const amtTrillion =
    params.totalTurnoverCny !== null ? `${(params.totalTurnoverCny / 1e12).toFixed(2)}万亿` : '—';
  const volRatioText =
    df.marketVolumeRatioVs5d !== null ? `${df.marketVolumeRatioVs5d.toFixed(2)}x (较5日均额)` : '样本不足';

  const modernAdaptations: AdaptiveModernCalibrationItem[] = [
    {
      topic: '量能基准动态化',
      classicPrinciple: '2011 养家口径以“1000亿以上成交额”判定大盘活水',
      modernAdjustment: '2026 年 5500+ 只 A 股常态万亿级成交，改用「全市场当日/5日均额量比」与板块成交占比变化判定增量资金。',
      currentReading: `当前成交 ${amtTrillion} · 相对5日量比 ${volRatioText}`,
    },
    {
      topic: '多板宽跌幅收敛校准',
      classicPrinciple: '养家 R-M3 以“无跌停+跌幅榜收敛至-2%~-3%”判定弱势末期',
      modernAdjustment: '现代存在 20cm/30cm 与高频量化波动，改用「全市场 P05 尾端跌幅分位 + ≤-5% 占比 + 跌停家数」三维判定出清度。',
      currentReading: `P05尾端 ${df.tailDropP05Pct !== null ? `${df.tailDropP05Pct.toFixed(2)}%` : '—'} · 跌停 ${params.limitDownCount} 家 · ≤-5%占 ${df.bigDropRatioPct ?? 0}%`,
    },
    {
      topic: '量化通道与一字板反排陷阱',
      classicPrinciple: '养家 R-X9 早已指出通道包场导致一字龙头买不到、买到即分歧',
      modernAdjustment: '当今量化排板放大该失效风险：系统自动标记「一字通道慎追」，引导转向换手真龙、容量中军及同板块低位套利链。',
      currentReading: `当前客观盘面赢面指数 ${objectiveEdgePct}/100（基于真实双环指标，非主观臆断）`,
    },
    {
      topic: '废除“越跌越买至满仓”旧习',
      classicPrinciple: 'asking A-B2 2009年曾主张超跌人气股越跌越买直至满仓',
      modernAdjustment: '注册制退市常态化与量化抽干流动性下，单票满仓抗跌致命：强制前置排雷（剔ST/一字跌停/A-B8巨量跌停压顶）、单票上限≤' +
        `${singleStockCapPct}% 与 3–5 交易日硬时效证伪。`,
      currentReading: `当前建议总仓带 ${suggestedPositionBandPct[0]}%–${suggestedPositionBandPct[1]}% · 单票上限 ≤${singleStockCapPct}%`,
    },
  ];

  return {
    stage,
    recommendedMode,
    objectiveEdgePct,
    suggestedPositionBandPct,
    singleStockCapPct,
    modeExclusionRule,
    stageSummary,
    exitDisciplineReminder:
      '退出铁律：执行养家「忘记成本（空仓假设三问）」+「看天气先减仓」；若属超跌反抽，严格遵守 asking 3–5 个交易日短打时效窗，证伪即离场（仅作研究纪律参考，绝不自动下单）。',
    modernAdaptations,
  };
}

/**
 * Evaluate a stock against asking's Oversold Popular Stock Bounce Scorecard (战法A: A-S1..S4, A-B4/A-B8),
 * strictly calibrated to real 5-day observable window & modern registration-system guardrails.
 */
export function evaluateOversoldBounceCandidate(params: {
  symbol: string;
  name: string;
  industry: string;
  board: AShareBoard;
  stStatus: string;
  close: number;
  pctChg: number;
  fiveDayPctChg: number | null;
  fiveDayHigh: number;
  turnoverCny: number;
  turnoverRatePct: number | null;
  volExpansionRatio: number | null;
  closePositionInRange: number;
  hasRealIntradayOhlc?: boolean;
  isLimitDown: boolean;
  isOneWordLimitDown: boolean;
  hadPriorActiveDay: boolean; // e.g., at least one day in 5d with pctChg >= 4% or high turnover
  sectorTurnoverRankPct: number; // 0..1 (1 = highest liquidity in sector)
}): OversoldBounceCandidate | null {
  // Fundamental, liquidity & sealed-limit-down hard vetoes (A-S4 + A-B8 + strict zero-fabrication multi-day gate)
  // NEVER recommend a stock currently sealed at limit-down or lacking multi-day history for 5D drawdown!
  if (params.stStatus !== 'NORMAL' || params.isOneWordLimitDown || params.isLimitDown) return null;
  if (params.fiveDayPctChg === null) return null;
  if (params.fiveDayHigh <= 0 || params.close <= 0) return null;

  const drawdownFrom5dHighPct = round2(((params.close - params.fiveDayHigh) / params.fiveDayHigh) * 100);
  // Require meaningful short-term pullback (calibrated for 5-day window: at least -8% for 10cm, -11% for 20cm/30cm)
  const minDrawdown = params.board === 'CHINEXT' || params.board === 'STAR' || params.board === 'BSE' ? -11 : -8;
  if (drawdownFrom5dHighPct > minDrawdown) return null;

  // Liquidity floor: must be genuinely popular (turnover >= 1.5亿 CNY)
  if (params.turnoverCny < 1.5e8) return null;

  const realOhlc = params.hasRealIntradayOhlc !== false;

  // A-B8: Heavy-volume crash / near-limit-down trap ("巨量砸盘如泰山压顶，短期不碰")
  const nearLimitDown =
    params.board === 'SH_MAIN' || params.board === 'SZ_MAIN'
      ? params.pctChg <= -8.5
      : params.pctChg <= -16.0;
  const rejectedByHeavyLimitDown =
    nearLimitDown &&
    ((params.volExpansionRatio !== null && params.volExpansionRatio >= 1.6) ||
      (params.turnoverRatePct !== null && params.turnoverRatePct >= 14));

  // 1) 前期强势 / 活跃度 (max 30)
  let priorStrengthScore = 10;
  if (params.hadPriorActiveDay) priorStrengthScore += 14;
  if (params.turnoverCny >= 8e8) priorStrengthScore += 6;
  else if (params.turnoverCny >= 3.5e8) priorStrengthScore += 3;
  priorStrengthScore = Math.min(30, priorStrengthScore);

  // 2) 急跌回撤到位度 (max 30, scaled for 5D window & board limit width)
  const absDd = Math.abs(drawdownFrom5dHighPct);
  const targetDd = params.board === 'CHINEXT' || params.board === 'STAR' || params.board === 'BSE' ? 24 : 16;
  let drawdownDepthScore = Math.round(clamp((absDd / targetDd) * 26, 8, 26));
  // Bonus ONLY when real intraday OHLC shows stabilization / lower shadow
  if (realOhlc && params.closePositionInRange >= 0.45 && !params.isLimitDown) {
    drawdownDepthScore = Math.min(30, drawdownDepthScore + 4);
  }

  // 3) 人气与板块流动性排名 (max 25)
  let popularityLiquidityScore = Math.round(clamp(params.sectorTurnoverRankPct * 17, 4, 17));
  if (params.turnoverRatePct !== null && params.turnoverRatePct >= 5 && params.turnoverRatePct <= 25) {
    popularityLiquidityScore += 8;
  } else if (params.turnoverCny >= 5e8) {
    popularityLiquidityScore += 5;
  }
  popularityLiquidityScore = Math.min(25, popularityLiquidityScore);

  // 4) 基本面与合规前置无雷分 (max 15; strictly conservative since full announcements need Factor-QA verification)
  const cleanFundamentalScore = params.stStatus === 'NORMAL' ? 12 : 0;

  let bounceScore =
    priorStrengthScore + drawdownDepthScore + popularityLiquidityScore + cleanFundamentalScore;
  if (rejectedByHeavyLimitDown) {
    bounceScore = Math.min(bounceScore, 38);
  }

  const chipStructureNote = rejectedByHeavyLimitDown
    ? `触发 A-B8 警示：巨量重挫/近跌停承压（量比 ${params.volExpansionRatio ?? '--'}x，换手 ${params.turnoverRatePct?.toFixed(1) ?? '--'}%），上方套牢筹码如泰山压顶，短期规避`
    : realOhlc && params.closePositionInRange >= 0.5
      ? `5日高点急撤 ${drawdownFrom5dHighPct.toFixed(1)}% 后出现日内承接（收盘位 ${Math.round(params.closePositionInRange * 100)}%），板块流动性居前`
      : `5日高点急撤 ${drawdownFrom5dHighPct.toFixed(1)}%（急杀释放），待次日放量止跌阳线或分时企稳确认`;

  const modernRiskGuard =
    '现代风控：仅作 3–5 交易日短打反抽观察（A-B5），需先在「因子深研」核验无立案/业绩雷，严禁单票重仓硬扛。';

  return {
    symbol: params.symbol,
    name: params.name,
    industry: params.industry,
    board: params.board,
    close: round2(params.close),
    pctChg: round2(params.pctChg),
    fiveDayPctChg: params.fiveDayPctChg,
    drawdownFrom5dHighPct,
    turnoverCny: round2(params.turnoverCny),
    turnoverRatePct: params.turnoverRatePct,
    volExpansionRatio: params.volExpansionRatio,
    closePositionInRange: round2(params.closePositionInRange),
    bounceScore: Math.round(clamp(bounceScore, 0, 100)),
    breakdown: {
      priorStrengthScore,
      drawdownDepthScore,
      popularityLiquidityScore,
      cleanFundamentalScore,
    },
    chipStructureNote,
    modernRiskGuard,
    rejectedByHeavyLimitDown,
  };
}

export interface MarketSectorStructureInput {
  snapshotId: string;
  tradeDate: string;
  recentTradeDates: string[];
  dataScope: 'FULL_MARKET_TUSHARE' | 'FULL_MARKET_EASTMONEY_PUBLIC' | 'LOCAL_CACHE_PARTIAL';
  indices: BroadIndexSnapshot[];
  marketDailyByDate: Record<string, MarketDailyRow[]>;
  dailyBasicMap: Record<string, MarketDailyBasicRow>;
  instrumentMetaMap: Record<string, InstrumentShortTermMeta>;
  syncedAt?: string;
}

/**
 * Pure deterministic engine computing:
 * - 8 broad index states & market style divergence
 * - Full-market breadth & 10-bucket return distribution histogram
 * - ALL A-share sectors (~110 industries) with 12-state leading-rise/falling regime classification
 * - Per-sector Top 5 Leading Gainers & Top 5 Leading Losers with explicit stock rising/falling states
 * - Whole-market Top 12 Gainers & Top 12 Losers
 */
export function computeMarketSectorStructure(
  input: MarketSectorStructureInput,
): MarketSectorStructureSnapshot {
  const syncedAt = input.syncedAt ?? new Date().toISOString();
  const sortedDates = [...input.recentTradeDates].sort();
  const latestDate = input.tradeDate || sortedDates[sortedDates.length - 1] || '';
  const prevDate = sortedDates.length >= 2 ? sortedDates[sortedDates.length - 2] : null;
  const latestRows = input.marketDailyByDate[latestDate] ?? [];

  if (latestRows.length === 0) {
    return {
      snapshotId: input.snapshotId,
      tradeDate: latestDate || 'UNAVAILABLE',
      recentTradeDates: sortedDates,
      dataScope: input.dataScope,
      indices: input.indices,
      styleDivergence: computeMarketStyleDivergence(input.indices, null, null),
      marketBreadth: {
        universeCount: 0,
        advancingCount: 0,
        decliningCount: 0,
        flatCount: 0,
        advanceRatioPct: null,
        limitUpCount: 0,
        limitDownCount: 0,
        brokenLimitUpCount: 0,
        bigRiseCount: 0,
        bigDropCount: 0,
        medianPctChg: null,
        avgPctChg: null,
        totalTurnoverCny: null,
        turnoverDeltaPct: null,
      },
      returnDistribution: [],
      sectorCount: 0,
      risingSectorCount: 0,
      fallingSectorCount: 0,
      allSectors: [],
      leadingSectors: [],
      laggingSectors: [],
      regimeStateSummary: [],
      marketTopGainers: [],
      marketTopLosers: [],
      coverageNote: '尚未同步全市场 5 日行情快照，请点击「同步大盘与全板块」拉取真实 A 股大盘与 110+ 行业板块结构。',
      syncedAt,
    };
  }

  // Chronological per-symbol history
  const historyBySymbol = new Map<string, MarketDailyRow[]>();
  for (const d of sortedDates) {
    for (const row of input.marketDailyByDate[d] ?? []) {
      let arr = historyBySymbol.get(row.symbol);
      if (!arr) {
        arr = [];
        historyBySymbol.set(row.symbol, arr);
      }
      arr.push(row);
    }
  }

  // Previous day turnover (market & per-sector)
  let prevTotalTurnoverCny = 0;
  const prevSectorTurnover = new Map<string, number>();
  if (prevDate) {
    for (const row of input.marketDailyByDate[prevDate] ?? []) {
      const meta = resolveMeta(row.symbol, input.instrumentMetaMap);
      const amt = row.amountCny > 0 ? row.amountCny : row.close * row.volumeLots * 100;
      prevTotalTurnoverCny += amt;
      if (meta.industry && meta.industry !== '未分类' && meta.industry !== '市场基准指数') {
        prevSectorTurnover.set(meta.industry, (prevSectorTurnover.get(meta.industry) ?? 0) + amt);
      }
    }
  }

  // Return distribution histogram (10 buckets)
  const bucketDefs: Array<{ id: string; label: string; tone: 'up' | 'down' | 'flat'; test: (p: number) => boolean }> = [
    { id: 'drop_gt7', label: '≤-7%', tone: 'down', test: (p) => p <= -7 },
    { id: 'drop_5_7', label: '-7~-5%', tone: 'down', test: (p) => p > -7 && p <= -5 },
    { id: 'drop_3_5', label: '-5~-3%', tone: 'down', test: (p) => p > -5 && p <= -3 },
    { id: 'drop_1_3', label: '-3~-1%', tone: 'down', test: (p) => p > -3 && p <= -1 },
    { id: 'drop_0_1', label: '-1~0%', tone: 'down', test: (p) => p > -1 && p < -0.01 },
    { id: 'flat', label: '平盘', tone: 'flat', test: (p) => Math.abs(p) <= 0.01 },
    { id: 'rise_0_1', label: '0~+1%', tone: 'up', test: (p) => p > 0.01 && p < 1 },
    { id: 'rise_1_3', label: '+1~+3%', tone: 'up', test: (p) => p >= 1 && p < 3 },
    { id: 'rise_3_5', label: '+3~+5%', tone: 'up', test: (p) => p >= 3 && p < 5 },
    { id: 'rise_5_7', label: '+5~+7%', tone: 'up', test: (p) => p >= 5 && p < 7 },
    { id: 'rise_gt7', label: '≥+7%', tone: 'up', test: (p) => p >= 7 },
  ];
  const bucketCounts = new Array<number>(bucketDefs.length).fill(0);

  let advancingCount = 0;
  let decliningCount = 0;
  let flatCount = 0;
  let limitUpCount = 0;
  let limitDownCount = 0;
  let stLimitUpCount = 0;
  let stLimitDownCount = 0;
  let brokenLimitUpCount = 0;
  let bigRiseCount = 0;
  let bigDropCount = 0;
  let totalTurnoverCny = 0;
  const allPcts: number[] = [];

  interface EnrichedConstituent {
    row: MarketDailyRow;
    meta: InstrumentShortTermMeta;
    basic: MarketDailyBasicRow | null;
    limitState: ReturnType<typeof evaluateBarLimitState>;
    isNewIpo: boolean;
    isOneWordLimitDown: boolean;
    highPctFromPrevClose: number;
    consecutiveLimitUps: number;
    consecutiveLimitDowns: number;
    threeDayPctChg: number | null;
    fiveDayPctChg: number | null;
    fiveDayHigh: number;
    drawdownFrom5dHighPct: number | null;
    hadPriorActiveDay: boolean;
    volExpansionRatio: number | null;
    turnoverCny: number;
  }

  const enrichedAll: EnrichedConstituent[] = [];
  const sectorMembers = new Map<string, EnrichedConstituent[]>();

  for (const row of latestRows) {
    const meta = resolveMeta(row.symbol, input.instrumentMetaMap);
    if (meta.industry === '市场基准指数') continue;
    const basic = input.dailyBasicMap[row.symbol] ?? null;
    const limitState = evaluateBarLimitState(row, meta.board, meta.stStatus);
    const isNewIpo = isUnrestrictedNewIpo(meta.name);
    const turnoverCny = row.amountCny > 0 ? row.amountCny : row.close * row.volumeLots * 100;
    totalTurnoverCny += turnoverCny;

    const cappedPct = clamp(row.pctChg, -20, 20);
    allPcts.push(cappedPct);

    if (row.pctChg > 0.01) advancingCount += 1;
    else if (row.pctChg < -0.01) decliningCount += 1;
    else flatCount += 1;

    const isSt = meta.stStatus !== 'NORMAL';
    if (!isNewIpo && limitState.isLimitUp) {
      if (isSt) stLimitUpCount += 1;
      else limitUpCount += 1;
    }
    if (!isNewIpo && limitState.isLimitDown) {
      if (isSt) stLimitDownCount += 1;
      else limitDownCount += 1;
    }
    if (!isNewIpo && !isSt && limitState.isBrokenLimitUp) brokenLimitUpCount += 1;
    if (!isNewIpo && row.pctChg >= 5) bigRiseCount += 1;
    if (!isNewIpo && row.pctChg <= -5) bigDropCount += 1;

    for (let bi = 0; bi < bucketDefs.length; bi += 1) {
      if (bucketDefs[bi].test(row.pctChg)) {
        bucketCounts[bi] += 1;
        break;
      }
    }

    const hist = historyBySymbol.get(row.symbol) ?? [row];
    let consecutiveLimitUps = 0;
    for (let i = hist.length - 1; i >= 0; i -= 1) {
      if (!isNewIpo && evaluateBarLimitState(hist[i], meta.board, meta.stStatus).isLimitUp) {
        consecutiveLimitUps += 1;
      } else {
        break;
      }
    }
    let consecutiveLimitDowns = 0;
    for (let i = hist.length - 1; i >= 0; i -= 1) {
      if (!isNewIpo && evaluateBarLimitState(hist[i], meta.board, meta.stStatus).isLimitDown) {
        consecutiveLimitDowns += 1;
      } else {
        break;
      }
    }

    let threeDayPctChg: number | null = null;
    if (hist.length >= 3) {
      const base = hist[hist.length - 3].preClose || hist[hist.length - 3].open;
      if (base > 0) threeDayPctChg = round2(((row.close - base) / base) * 100);
    }

    let fiveDayPctChg: number | null = null;
    if (hist.length >= 2) {
      const base = hist[0].preClose || hist[0].open;
      if (base > 0) fiveDayPctChg = round2(((row.close - base) / base) * 100);
    }

    let volExpansionRatio: number | null = null;
    if (hist.length >= 2) {
      const prior = hist.slice(0, -1);
      const avgVol = prior.reduce((acc, b) => acc + b.volumeLots, 0) / Math.max(1, prior.length);
      if (avgVol > 0) volExpansionRatio = round2(row.volumeLots / avgVol);
    } else if (basic?.volumeRatio !== null && basic?.volumeRatio !== undefined && basic.volumeRatio > 0) {
      volExpansionRatio = round2(basic.volumeRatio);
    }

    const isOneWordLimitDown =
      !isNewIpo &&
      limitState.isLimitDown &&
      Math.abs(row.open - row.low) <= 0.01 &&
      Math.abs(row.high - row.low) <= 0.01;
    const highPctFromPrevClose =
      row.preClose > 0 ? round2(((row.high - row.preClose) / row.preClose) * 100) : row.pctChg;

    const fiveDayHigh = Math.max(...hist.map((h) => h.high));
    const drawdownFrom5dHighPct =
      fiveDayHigh > 0 ? round2(((row.close - fiveDayHigh) / fiveDayHigh) * 100) : null;
    const hadPriorActiveDay = hist
      .slice(0, -1)
      .some((h) => h.pctChg >= 4.0 || (h.amountCny > 0 && h.amountCny >= 6e8));

    const enriched: EnrichedConstituent = {
      row,
      meta,
      basic,
      limitState,
      isNewIpo,
      isOneWordLimitDown,
      highPctFromPrevClose,
      consecutiveLimitUps,
      consecutiveLimitDowns,
      threeDayPctChg,
      fiveDayPctChg,
      fiveDayHigh,
      drawdownFrom5dHighPct,
      hadPriorActiveDay,
      volExpansionRatio,
      turnoverCny,
    };

    enrichedAll.push(enriched);
    if (meta.industry && meta.industry !== '未分类') {
      let members = sectorMembers.get(meta.industry);
      if (!members) {
        members = [];
        sectorMembers.set(meta.industry, members);
      }
      members.push(enriched);
    }
  }

  const toMove = (e: EnrichedConstituent, direction: 'GAINER' | 'LOSER'): SectorConstituentMove => {
    const hasRealIntradayOhlc = e.row.hasRealIntradayOhlc !== false;
    const classified =
      direction === 'GAINER'
        ? classifyStockRisingState({
            pctChg: e.row.pctChg,
            threeDayPctChg: e.threeDayPctChg,
            volExpansionRatio: e.volExpansionRatio,
            closePositionInRange: e.limitState.closePositionInRange,
            hasRealIntradayOhlc,
            consecutiveLimitUps: e.consecutiveLimitUps,
            isLimitUp: !e.isNewIpo && e.limitState.isLimitUp,
            isOneWordLimitUp: !e.isNewIpo && e.limitState.isOneWordLimitUp,
            isBrokenLimitUp: !e.isNewIpo && e.limitState.isBrokenLimitUp,
          })
        : classifyStockFallingState({
            pctChg: e.row.pctChg,
            highPctFromPrevClose: e.highPctFromPrevClose,
            fiveDayPctChg: e.fiveDayPctChg,
            volExpansionRatio: e.volExpansionRatio,
            closePositionInRange: e.limitState.closePositionInRange,
            hasRealIntradayOhlc,
            consecutiveLimitDowns: e.consecutiveLimitDowns,
            isLimitDown: !e.isNewIpo && e.limitState.isLimitDown,
            isOneWordLimitDown: e.isOneWordLimitDown,
            isBrokenLimitUp: !e.isNewIpo && e.limitState.isBrokenLimitUp,
          });

    const isHeavyLimitDownTrap =
      !e.isNewIpo &&
      e.limitState.isLimitDown &&
      ((e.volExpansionRatio !== null && e.volExpansionRatio >= 1.6) ||
        (e.basic?.turnoverRatePct !== null &&
          e.basic?.turnoverRatePct !== undefined &&
          e.basic.turnoverRatePct >= 14));

    let strategyRoleTag: SectorConstituentMove['strategyRoleTag'] = '普通成分';
    if (direction === 'GAINER') {
      if (!e.isNewIpo && e.limitState.isOneWordLimitUp) {
        strategyRoleTag = '一字通道慎追';
      } else if (!e.isNewIpo && e.limitState.isLimitUp) {
        strategyRoleTag = '龙头溢价锚';
      } else if (
        e.row.pctChg >= 1.2 &&
        e.row.pctChg <= 7.5 &&
        (e.threeDayPctChg === null || e.threeDayPctChg <= 9) &&
        (e.volExpansionRatio === null || e.volExpansionRatio >= 1.15)
      ) {
        strategyRoleTag = '低位套利潜伏';
      }
    } else if (isHeavyLimitDownTrap || e.isOneWordLimitDown || (!e.isNewIpo && e.limitState.isLimitDown)) {
      strategyRoleTag = '巨量压顶规避';
    } else if (
      e.fiveDayPctChg !== null &&
      e.drawdownFrom5dHighPct !== null &&
      e.drawdownFrom5dHighPct <= -8 &&
      e.turnoverCny >= 1.5e8 &&
      e.meta.stStatus === 'NORMAL'
    ) {
      strategyRoleTag = '人气超跌观察';
    }

    return {
      symbol: e.row.symbol,
      name: e.meta.name,
      industry: e.meta.industry,
      board: e.meta.board,
      stStatus: e.meta.stStatus,
      direction,
      close: round2(e.row.close),
      pctChg: round2(e.row.pctChg),
      threeDayPctChg: e.threeDayPctChg,
      fiveDayPctChg: e.fiveDayPctChg,
      turnoverCny: round2(e.turnoverCny),
      turnoverRatePct: e.basic?.turnoverRatePct ?? null,
      volExpansionRatio: e.volExpansionRatio,
      closePositionInRange: round2(e.limitState.closePositionInRange),
      hasRealIntradayOhlc,
      consecutiveLimitUps: e.consecutiveLimitUps,
      consecutiveLimitDowns: e.consecutiveLimitDowns,
      isLimitUp: !e.isNewIpo && e.limitState.isLimitUp,
      isLimitDown: !e.isNewIpo && e.limitState.isLimitDown,
      isBrokenLimitUp: !e.isNewIpo && e.limitState.isBrokenLimitUp,
      isOneWordLimitUp: !e.isNewIpo && e.limitState.isOneWordLimitUp,
      stateTag: classified.stateTag,
      stateReason: classified.stateReason,
      strategyRoleTag,
      drawdownFrom5dHighPct: e.drawdownFrom5dHighPct,
    };
  };

  // Track oversold bounce candidates across all sectors (asking 战法A + modern risk guard)
  const oversoldBounceCandidatesRaw: OversoldBounceCandidate[] = [];

  // Aggregate ALL valid sectors
  const minSectorSize =
    input.dataScope === 'FULL_MARKET_TUSHARE' || input.dataScope === 'FULL_MARKET_EASTMONEY_PUBLIC'
      ? 3
      : 1;
  const allSectorsRaw: Omit<SectorStructureItem, 'rankByReturn'>[] = [];

  for (const [industry, members] of sectorMembers.entries()) {
    if (members.length < minSectorSize) continue;
    let adv = 0;
    let dec = 0;
    let flt = 0;
    let lu = 0;
    let ld = 0;
    let broken = 0;
    let bigRise = 0;
    let bigDrop = 0;
    let pctSum = 0;
    let weightedNum = 0;
    let weightedDen = 0;
    let threeDaySum = 0;
    let threeDayCnt = 0;
    let fiveDaySum = 0;
    let fiveDayCnt = 0;
    let secTurnover = 0;
    const secPcts: number[] = [];

    for (const m of members) {
      const capped = clamp(m.row.pctChg, -20, 20);
      secPcts.push(capped);
      pctSum += capped;
      const weight = m.basic?.circMvCny && m.basic.circMvCny > 0 ? m.basic.circMvCny : Math.max(1e6, m.turnoverCny);
      weightedNum += capped * weight;
      weightedDen += weight;

      if (m.row.pctChg > 0.01) adv += 1;
      else if (m.row.pctChg < -0.01) dec += 1;
      else flt += 1;

      if (!m.isNewIpo && m.meta.stStatus === 'NORMAL' && m.limitState.isLimitUp) lu += 1;
      if (!m.isNewIpo && m.meta.stStatus === 'NORMAL' && m.limitState.isLimitDown) ld += 1;
      if (!m.isNewIpo && m.meta.stStatus === 'NORMAL' && m.limitState.isBrokenLimitUp) broken += 1;
      if (!m.isNewIpo && m.row.pctChg >= 5) bigRise += 1;
      if (!m.isNewIpo && m.row.pctChg <= -5) bigDrop += 1;

      if (m.threeDayPctChg !== null) {
        threeDaySum += clamp(m.threeDayPctChg, -35, 35);
        threeDayCnt += 1;
      }
      if (m.fiveDayPctChg !== null) {
        fiveDaySum += clamp(m.fiveDayPctChg, -45, 45);
        fiveDayCnt += 1;
      }
      secTurnover += m.turnoverCny;
    }

    const avgPctChg = round2(pctSum / members.length);
    const medianPctChg = medianOf(secPcts) ?? avgPctChg;
    const weightedPctChg = weightedDen > 0 ? round2(weightedNum / weightedDen) : avgPctChg;
    const weightVsEqualSpreadPct = round2(weightedPctChg - avgPctChg);
    const advancingPct = round2((adv / members.length) * 100);
    const threeDayAvgPctChg = threeDayCnt > 0 ? round2(threeDaySum / threeDayCnt) : null;
    const fiveDayAvgPctChg = fiveDayCnt > 0 ? round2(fiveDaySum / fiveDayCnt) : null;
    const turnoverSharePct = totalTurnoverCny > 0 ? round2((secTurnover / totalTurnoverCny) * 100) : 0;
    const prevSecT = prevSectorTurnover.get(industry) ?? 0;
    const turnoverDeltaPct = prevSecT > 0 ? round2(((secTurnover - prevSecT) / prevSecT) * 100) : null;

    // Exclude unrestricted Day-1/Day-5 N/C IPOs from leader/laggard extremes when normal stocks exist
    const normalPool = members.filter((m) => !m.isNewIpo);
    const pool = normalPool.length >= 2 ? normalPool : members;

    const gainersPool = [...pool]
      .filter((m) => m.row.pctChg > 0)
      .sort(
        (a, b) =>
          (b.limitState.isLimitUp ? b.consecutiveLimitUps : 0) -
            (a.limitState.isLimitUp ? a.consecutiveLimitUps : 0) ||
          b.row.pctChg - a.row.pctChg ||
          b.turnoverCny - a.turnoverCny,
      )
      .slice(0, 8);
    const losersPool = [...pool]
      .filter((m) => m.row.pctChg < 0)
      .sort(
        (a, b) =>
          (b.limitState.isLimitDown ? b.consecutiveLimitDowns : 0) -
            (a.limitState.isLimitDown ? a.consecutiveLimitDowns : 0) ||
          a.row.pctChg - b.row.pctChg ||
          b.turnoverCny - a.turnoverCny,
      )
      .slice(0, 8);

    const topGainerPct = gainersPool[0]?.row.pctChg ?? Math.max(...secPcts);
    const worstLoserPct = losersPool[0]?.row.pctChg ?? Math.min(...secPcts);
    const dispersionPct = round2(Math.max(0, topGainerPct - worstLoserPct));

    const regime = classifySectorRegimeState({
      stockCount: members.length,
      avgPctChg,
      medianPctChg,
      weightVsEqualSpreadPct,
      advancingPct,
      limitUpCount: lu,
      limitDownCount: ld,
      brokenLimitUpCount: broken,
      bigDropCount: bigDrop,
      threeDayAvgPctChg,
      fiveDayAvgPctChg,
      turnoverDeltaPct,
      dispersionPct,
      topGainerPct,
      worstLoserPct,
    });

    const maxConsecutiveBoards = members.reduce(
      (maxB, m) => Math.max(maxB, !m.isNewIpo && m.limitState.isLimitUp ? m.consecutiveLimitUps : 0),
      0,
    );

    const tier = classifySectorTier({
      regimeCategory: regime.regimeCategory,
      regimeState: regime.regimeState,
      avgPctChg,
      threeDayAvgPctChg,
      fiveDayAvgPctChg,
      advancingPct,
      limitUpCount: lu,
      turnoverSharePct,
      turnoverDeltaPct,
      maxConsecutiveBoards,
    });

    const topGainersMoves = gainersPool.map((m) => toMove(m, 'GAINER'));
    const topLosersMoves = losersPool.map((m) => toMove(m, 'LOSER'));

    // R-C5 / R-C6 Intra-sector Arbitrage Chain (龙头溢价锚 vs 同板块低位放量套利潜伏)
    const leadGainer = topGainersMoves[0] ?? null;
    let arbitrageChain: SectorArbitrageChain | null = null;
    if (leadGainer && (regime.regimeCategory === 'LEADING_RISE' || lu >= 1)) {
      const lowPeers = [...pool]
        .filter(
          (m) =>
            m.row.symbol !== leadGainer.symbol &&
            m.meta.stStatus === 'NORMAL' &&
            !m.limitState.isLimitUp &&
            m.row.pctChg >= 0.8 &&
            m.row.pctChg <= 6.8 &&
            m.turnoverCny >= 8e7 &&
            (m.fiveDayPctChg === null || m.fiveDayPctChg <= 12) &&
            (m.volExpansionRatio === null || m.volExpansionRatio >= 1.15),
        )
        .sort(
          (a, b) =>
            (b.volExpansionRatio ?? 1) - (a.volExpansionRatio ?? 1) ||
            b.turnoverCny - a.turnoverCny,
        )
        .slice(0, 3)
        .map((m) => ({
          symbol: m.row.symbol,
          name: m.meta.name,
          pctChg: round2(m.row.pctChg),
          threeDayPctChg: m.threeDayPctChg,
          volExpansionRatio: m.volExpansionRatio,
          turnoverCny: round2(m.turnoverCny),
          rationale: `未涨停温和放量（${m.volExpansionRatio !== null ? `${m.volExpansionRatio.toFixed(2)}x` : '流动性充沛'}），低位受益于龙头溢价传导`,
        }));

      arbitrageChain = {
        anchorLeader: {
          symbol: leadGainer.symbol,
          name: leadGainer.name,
          pctChg: leadGainer.pctChg,
          consecutiveLimitUps: leadGainer.consecutiveLimitUps,
          stateTag: leadGainer.stateTag,
          isOneWordTrap: leadGainer.isOneWordLimitUp,
        },
        lowPositionPeers: lowPeers,
        chainNote: leadGainer.isOneWordLimitUp
          ? `前排「${leadGainer.name}」一字缩量封板（R-X9 通道垄断风险），不建议盲目排板，优先跟踪同板块已放量首动的低位补涨套利标的。`
          : lowPeers.length > 0
            ? `「${leadGainer.name}」确立板块溢价锚（${leadGainer.stateTag}），同板块筛选出 ${lowPeers.length} 只未涨停放量低位套利观察标的（R-C5/C6）。`
            : `「${leadGainer.name}」领涨但板块内暂缺放量低位跟风承接，警惕独苗冲高回落。`,
      };
    }

    // Score asking Oversold Bounce candidates inside this sector
    const sortedByTurnover = [...members].sort((a, b) => a.turnoverCny - b.turnoverCny);
    const turnoverRankMap = new Map<string, number>();
    const denomRank = Math.max(1, sortedByTurnover.length - 1);
    for (let ri = 0; ri < sortedByTurnover.length; ri += 1) {
      turnoverRankMap.set(sortedByTurnover[ri].row.symbol, sortedByTurnover.length === 1 ? 1 : ri / denomRank);
    }
    for (const m of members) {
      if (m.isNewIpo) continue;
      const cand = evaluateOversoldBounceCandidate({
        symbol: m.row.symbol,
        name: m.meta.name,
        industry,
        board: m.meta.board,
        stStatus: m.meta.stStatus,
        close: m.row.close,
        pctChg: m.row.pctChg,
        fiveDayPctChg: m.fiveDayPctChg,
        fiveDayHigh: m.fiveDayHigh,
        turnoverCny: m.turnoverCny,
        turnoverRatePct: m.basic?.turnoverRatePct ?? null,
        volExpansionRatio: m.volExpansionRatio,
        closePositionInRange: m.limitState.closePositionInRange,
        hasRealIntradayOhlc: m.row.hasRealIntradayOhlc !== false,
        isLimitDown: m.limitState.isLimitDown,
        isOneWordLimitDown: m.isOneWordLimitDown,
        hadPriorActiveDay: m.hadPriorActiveDay,
        sectorTurnoverRankPct: turnoverRankMap.get(m.row.symbol) ?? 0.5,
      });
      if (cand) oversoldBounceCandidatesRaw.push(cand);
    }

    allSectorsRaw.push({
      industry,
      stockCount: members.length,
      advancingCount: adv,
      decliningCount: dec,
      flatCount: flt,
      advancingPct,
      limitUpCount: lu,
      limitDownCount: ld,
      brokenLimitUpCount: broken,
      bigRiseCount: bigRise,
      bigDropCount: bigDrop,
      avgPctChg,
      medianPctChg,
      weightedPctChg,
      weightVsEqualSpreadPct,
      threeDayAvgPctChg,
      fiveDayAvgPctChg,
      totalTurnoverCny: round2(secTurnover),
      turnoverSharePct,
      turnoverDeltaPct,
      dispersionPct,
      regimeCategory: regime.regimeCategory,
      regimeState: regime.regimeState,
      regimeRationale: regime.regimeRationale,
      tierLevel: tier.tierLevel,
      tierRationale: tier.tierRationale,
      arbitrageChain,
      topGainers: topGainersMoves,
      topLosers: topLosersMoves,
    });
  }

  allSectorsRaw.sort(
    (a, b) =>
      b.avgPctChg - a.avgPctChg ||
      b.advancingPct - a.advancingPct ||
      b.totalTurnoverCny - a.totalTurnoverCny,
  );

  const allSectors: SectorStructureItem[] = allSectorsRaw.map((sec, idx) => ({
    ...sec,
    rankByReturn: idx + 1,
  }));

  const leadingSectors = allSectors.slice(0, 12);
  const laggingSectors = [...allSectors]
    .sort(
      (a, b) =>
        a.avgPctChg - b.avgPctChg ||
        b.limitDownCount - a.limitDownCount ||
        b.totalTurnoverCny - a.totalTurnoverCny,
    )
    .slice(0, 12);

  // Regime state summary across all sectors
  const regimeMap = new Map<
    SectorRegimeState,
    { category: SectorRegimeCategory; sectorCount: number; totalTurnoverCny: number; sampleSectors: string[] }
  >();
  for (const s of allSectors) {
    const prev = regimeMap.get(s.regimeState) ?? {
      category: s.regimeCategory,
      sectorCount: 0,
      totalTurnoverCny: 0,
      sampleSectors: [],
    };
    prev.sectorCount += 1;
    prev.totalTurnoverCny += s.totalTurnoverCny;
    if (prev.sampleSectors.length < 3) prev.sampleSectors.push(s.industry);
    regimeMap.set(s.regimeState, prev);
  }
  const regimeStateSummary: SectorRegimeSummaryItem[] = Array.from(regimeMap.entries())
    .map(([state, info]) => ({
      state,
      category: info.category,
      sectorCount: info.sectorCount,
      totalTurnoverCny: round2(info.totalTurnoverCny),
      sampleSectors: info.sampleSectors,
    }))
    .sort((a, b) => {
      const catOrder = { LEADING_RISE: 0, NEUTRAL_ROTATION: 1, LEADING_FALL: 2 };
      return catOrder[a.category] - catOrder[b.category] || b.sectorCount - a.sectorCount;
    });

  // Whole-market Top 12 Gainers & Top 12 Losers (normal non-new-IPO stocks with meaningful turnover)
  const normalStocks = enrichedAll.filter((e) => !e.isNewIpo && e.meta.stStatus === 'NORMAL');
  const marketPool = normalStocks.length >= 10 ? normalStocks : enrichedAll;
  const marketTopGainers = [...marketPool]
    .filter((e) => e.row.pctChg > 0)
    .sort((a, b) => b.row.pctChg - a.row.pctChg || b.turnoverCny - a.turnoverCny)
    .slice(0, 12)
    .map((e) => toMove(e, 'GAINER'));
  const marketTopLosers = [...marketPool]
    .filter((e) => e.row.pctChg < 0)
    .sort((a, b) => a.row.pctChg - b.row.pctChg || b.turnoverCny - a.turnoverCny)
    .slice(0, 12)
    .map((e) => toMove(e, 'LOSER'));

  const universeCount = enrichedAll.length;
  const advanceRatioPct = round2((advancingCount / Math.max(1, universeCount)) * 100);
  const medianPctChg = medianOf(allPcts);
  const avgPctChg =
    allPcts.length > 0 ? round2(allPcts.reduce((a, b) => a + b, 0) / allPcts.length) : null;
  const turnoverDeltaPct =
    prevTotalTurnoverCny > 0
      ? round2(((totalTurnoverCny - prevTotalTurnoverCny) / prevTotalTurnoverCny) * 100)
      : null;

  const returnDistribution: MarketReturnBucket[] = bucketDefs.map((def, idx) => ({
    id: def.id,
    label: def.label,
    tone: def.tone,
    count: bucketCounts[idx],
    pctOfUniverse: round2((bucketCounts[idx] / Math.max(1, universeCount)) * 100),
  }));

  const styleDivergence = computeMarketStyleDivergence(input.indices, advanceRatioPct, medianPctChg);
  const risingSectorCount = allSectors.filter((s) => s.avgPctChg > 0.01).length;
  const fallingSectorCount = allSectors.filter((s) => s.avgPctChg < -0.01).length;

  // Compute daily market turnovers chronologically for relative 5D volume ratio
  const dailyTurnoversChrono = sortedDates.map((d) =>
    (input.marketDailyByDate[d] ?? []).reduce(
      (acc, r) => acc + (r.amountCny > 0 ? r.amountCny : r.close * r.volumeLots * 100),
      0,
    ),
  );
  const latestBySymbol = new Map(latestRows.map((r) => [r.symbol, r]));
  const prevDateRows = prevDate ? input.marketDailyByDate[prevDate] ?? [] : [];

  // Compute yesterday's bottom-5 sectors' average performance today (O-2 sector continuity check)
  let laggingSectorAvgToday: number | null = null;
  if (prevDateRows.length > 0 && allSectors.length > 0) {
    const prevSecSum = new Map<string, { sum: number; cnt: number }>();
    for (const r of prevDateRows) {
      const m = resolveMeta(r.symbol, input.instrumentMetaMap);
      if (!m.industry || m.industry === '未分类' || m.industry === '市场基准指数') continue;
      const cur = prevSecSum.get(m.industry) ?? { sum: 0, cnt: 0 };
      cur.sum += clamp(r.pctChg, -20, 20);
      cur.cnt += 1;
      prevSecSum.set(m.industry, cur);
    }
    const prevLaggingNames = Array.from(prevSecSum.entries())
      .filter(([, v]) => v.cnt >= minSectorSize)
      .map(([ind, v]) => ({ ind, avg: v.sum / v.cnt }))
      .sort((a, b) => a.avg - b.avg)
      .slice(0, 5)
      .map((x) => x.ind);
    const todayMatches = allSectors.filter((s) => prevLaggingNames.includes(s.industry));
    if (todayMatches.length > 0) {
      laggingSectorAvgToday = round2(
        todayMatches.reduce((acc, s) => acc + s.avgPctChg, 0) / todayMatches.length,
      );
    }
  }

  const panicFallingSectorCount = allSectors.filter(
    (s) => s.regimeState === '恐慌放量杀跌' || s.regimeState === '高位退潮核按钮',
  ).length;
  const mainstreamSectorCount = allSectors.filter((s) => s.tierLevel === '主流').length;

  const dualFeedback = computeDualFeedbackMetrics({
    indices: input.indices,
    prevDateRows,
    latestBySymbol,
    instrumentMetaMap: input.instrumentMetaMap,
    allPcts,
    limitDownCount,
    bigDropCount,
    universeCount,
    dailyTurnoversChrono,
    laggingSectorAvgToday,
    panicFallingSectorCount,
  });

  const adaptiveStrategy = computeAdaptiveMarketStrategy({
    dualFeedback,
    advanceRatioPct,
    limitUpCount,
    limitDownCount,
    totalTurnoverCny: round2(totalTurnoverCny),
    mainstreamSectorCount,
  });

  const oversoldBounceCandidates = oversoldBounceCandidatesRaw
    .sort(
      (a, b) =>
        Number(a.rejectedByHeavyLimitDown) - Number(b.rejectedByHeavyLimitDown) ||
        b.bounceScore - a.bounceScore ||
        b.turnoverCny - a.turnoverCny,
    )
    .slice(0, 12);

  return {
    snapshotId: input.snapshotId,
    tradeDate: latestDate,
    recentTradeDates: sortedDates,
    dataScope: input.dataScope,
    indices: input.indices,
    styleDivergence,
    marketBreadth: {
      universeCount,
      advancingCount,
      decliningCount,
      flatCount,
      advanceRatioPct,
      limitUpCount,
      limitDownCount,
      stLimitUpCount,
      stLimitDownCount,
      brokenLimitUpCount,
      bigRiseCount,
      bigDropCount,
      medianPctChg,
      avgPctChg,
      totalTurnoverCny: round2(totalTurnoverCny),
      turnoverDeltaPct,
    },
    returnDistribution,
    sectorCount: allSectors.length,
    risingSectorCount,
    fallingSectorCount,
    allSectors,
    leadingSectors,
    laggingSectors,
    regimeStateSummary,
    marketTopGainers,
    marketTopLosers,
    dualFeedback,
    adaptiveStrategy,
    oversoldBounceCandidates,
    coverageNote:
      input.dataScope === 'FULL_MARKET_TUSHARE'
        ? `真实全市场覆盖 (Tushare)：${universeCount} 只 A 股 · ${allSectors.length} 个行业板块（领涨 ${risingSectorCount} / 领跌 ${fallingSectorCount}）· 8 大宽基指数实时同步；策略模型已按 2026 多板宽与动态量能口径校准。`
        : input.dataScope === 'FULL_MARKET_EASTMONEY_PUBLIC'
          ? `真实全市场公开实测 (东财全A截面+涨跌停池)：${universeCount} 只 A 股 · ${allSectors.length} 个行业板块（领涨 ${risingSectorCount} / 领跌 ${fallingSectorCount}）· 8 大宽基指数与龙虎榜实时同步。`
          : `本地缓存样本覆盖：${universeCount} 只标的 · ${allSectors.length} 个行业；点击「同步大盘与全板块」可拉取完整 5,200+ A 股全市场数据。`,
    syncedAt,
  };
}

export interface SectorConstituentBubblePoint {
  stock: SectorConstituentMove;
  xValue: number;
  yValue: number;
  radius: number;
  quadrant: 'VOL_SURGE_UP' | 'LOW_VOL_UP' | 'VOL_SURGE_DOWN' | 'LOW_VOL_DOWN';
}

export interface SectorConstituentChartModel {
  xAxisMode: 'VOL_RATIO' | 'TURNOVER_RATE';
  yAxisMode: 'PCT_1D' | 'PCT_3D';
  xAxisLabel: string;
  yAxisLabel: string;
  xMidline: number;
  minX: number;
  maxX: number;
  maxAbsY: number;
  maxTurnoverCny: number;
  quadrantCounts: {
    volSurgeUp: number;
    lowVolUp: number;
    volSurgeDown: number;
    lowVolDown: number;
  };
  points: SectorConstituentBubblePoint[];
}

/**
 * Pure chart coordinate normalizer for intra-sector & whole-market leading gainers/losers bubble/bar charts.
 */
export function buildSectorConstituentChartPoints(
  sector: Pick<SectorStructureItem, 'topGainers' | 'topLosers'>,
  options?: {
    preferredXMode?: 'AUTO' | 'VOL_RATIO' | 'TURNOVER_RATE';
    preferredYMode?: 'PCT_1D' | 'PCT_3D';
  },
): SectorConstituentChartModel {
  const seen = new Set<string>();
  const combined: SectorConstituentMove[] = [];
  for (const st of [...sector.topGainers, ...sector.topLosers]) {
    if (seen.has(st.symbol)) continue;
    seen.add(st.symbol);
    combined.push(st);
  }

  const hasVolRatio = combined.filter(
    (s) => s.volExpansionRatio !== null && Number.isFinite(s.volExpansionRatio),
  ).length;
  const hasTurnoverRate = combined.filter(
    (s) => s.turnoverRatePct !== null && Number.isFinite(s.turnoverRatePct),
  ).length;

  let xAxisMode: 'VOL_RATIO' | 'TURNOVER_RATE';
  if (options?.preferredXMode === 'TURNOVER_RATE' && hasTurnoverRate > 0) {
    xAxisMode = 'TURNOVER_RATE';
  } else if (options?.preferredXMode === 'VOL_RATIO' && hasVolRatio > 0) {
    xAxisMode = 'VOL_RATIO';
  } else {
    xAxisMode =
      hasVolRatio >= Math.ceil(combined.length * 0.4) || hasVolRatio > 0
        ? 'VOL_RATIO'
        : 'TURNOVER_RATE';
  }

  const has3d = combined.filter((s) => s.threeDayPctChg !== null && Number.isFinite(s.threeDayPctChg)).length;
  const yAxisMode: 'PCT_1D' | 'PCT_3D' =
    options?.preferredYMode === 'PCT_3D' && has3d > 0 ? 'PCT_3D' : 'PCT_1D';

  const rawXs = combined.map((s) => {
    if (xAxisMode === 'VOL_RATIO') {
      return clamp(s.volExpansionRatio ?? 1.0, 0.2, 5.0);
    }
    return clamp(s.turnoverRatePct ?? 2.0, 0.1, 45);
  });

  const rawYs = combined.map((s) => {
    if (yAxisMode === 'PCT_3D') {
      return clamp(s.threeDayPctChg ?? s.pctChg, -35, 35);
    }
    return s.pctChg;
  });

  const xMidline = xAxisMode === 'VOL_RATIO' ? 1.2 : 5.0;
  const minX = xAxisMode === 'VOL_RATIO' ? 0.15 : 0;
  const maxX = Math.max(
    xAxisMode === 'VOL_RATIO' ? 2.6 : 12,
    ...(rawXs.length > 0 ? rawXs.map((x) => x * 1.12) : [xAxisMode === 'VOL_RATIO' ? 2.6 : 12]),
  );

  const maxAbsY = Math.max(
    yAxisMode === 'PCT_3D' ? 6.0 : 3.5,
    ...rawYs.map((y) => Math.abs(y) * 1.15),
  );
  const maxTurnoverCny = Math.max(1, ...combined.map((s) => Math.max(0, s.turnoverCny)));

  const quadrantCounts = {
    volSurgeUp: 0,
    lowVolUp: 0,
    volSurgeDown: 0,
    lowVolDown: 0,
  };

  const points: SectorConstituentBubblePoint[] = combined.map((stock, idx) => {
    const xValue = round2(rawXs[idx]);
    const yValue = round2(rawYs[idx]);
    const radius = round2(5.5 + Math.sqrt(Math.max(0, stock.turnoverCny) / maxTurnoverCny) * 12);
    const isHighVol = xValue >= xMidline;
    const quadrant: SectorConstituentBubblePoint['quadrant'] =
      yValue >= 0
        ? isHighVol
          ? 'VOL_SURGE_UP'
          : 'LOW_VOL_UP'
        : isHighVol
          ? 'VOL_SURGE_DOWN'
          : 'LOW_VOL_DOWN';

    if (quadrant === 'VOL_SURGE_UP') quadrantCounts.volSurgeUp += 1;
    else if (quadrant === 'LOW_VOL_UP') quadrantCounts.lowVolUp += 1;
    else if (quadrant === 'VOL_SURGE_DOWN') quadrantCounts.volSurgeDown += 1;
    else quadrantCounts.lowVolDown += 1;

    return { stock, xValue, yValue, radius, quadrant };
  });

  return {
    xAxisMode,
    yAxisMode,
    xAxisLabel: xAxisMode === 'VOL_RATIO' ? '量能扩张比 (相对前5日均量)' : '换手率 (%)',
    yAxisLabel: yAxisMode === 'PCT_3D' ? '近3日累计涨跌幅 (%)' : '当日涨跌幅 (%)',
    xMidline,
    minX: round2(minX),
    maxX: round2(maxX),
    maxAbsY: round2(maxAbsY),
    maxTurnoverCny,
    quadrantCounts,
    points,
  };
}

