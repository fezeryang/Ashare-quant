import { normalizeAShareSymbolInput, parseAShareSymbol } from './ashareRules.ts';
import type { EastmoneyBoardFlowRow } from './leaderCycleEngine.ts';
import type { DragonTigerStockSummary } from '../domain/types.ts';

const ALLOWED_PUBLIC_MARKET_HOSTS = new Set<string>([
  'datacenter-web.eastmoney.com',
  'push2.eastmoney.com',
  'push2ex.eastmoney.com',
  'push2his.eastmoney.com',
  'qt.gtimg.cn',
  'web.ifzq.gtimg.cn',
  'np-listapi.eastmoney.com',
  'zhibo.sina.com.cn',
]);

export function assertSafePublicMarketUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error(`公开行情采集仅允许 HTTPS 协议: ${parsed.protocol}`);
  }
  if (!ALLOWED_PUBLIC_MARKET_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`域名不在公开行情采集白名单内: ${parsed.hostname}`);
  }
  return parsed;
}

function toFinite(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || v === '-') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

export interface FullMarketStockFlowRow {
  symbol: string;
  code: string;
  name: string;
  tradeDate: string;
  close: number;
  preClose: number;
  pctChg: number;
  turnoverRatePct: number | null;
  peDynamic: number | null;
  turnoverCny: number;
  mainNetCny: number | null;
  superLargeNetCny: number | null;
  largeNetCny: number | null;
  mainNetRatioPct: number | null;
  primeCost20d: number | null;
  orgParticipatePct: number | null;
}

export interface OrgInfoCatalogItem {
  symbol: string;
  code: string;
  name: string;
  industry: string;
}

export interface UlistLiveStockQuote {
  symbol: string;
  code: string;
  name: string;
  industry: string | null;
  close: number;
  preClose: number;
  open: number;
  high: number;
  low: number;
  pctChg: number;
  volumeLots: number;
  turnoverCny: number;
  turnoverRatePct: number | null;
  volumeRatio: number | null;
  circMvCny: number | null;
  totalMvCny: number | null;
  peTtm: number | null;
  mainNetCny: number | null;
  superLargeNetCny: number | null;
  largeNetCny: number | null;
  mediumNetCny: number | null;
  smallNetCny: number | null;
  mainNetRatioPct: number | null;
}

/**
 * Parse Eastmoney Datacenter RPT_DMSK_TS_STOCKNEW (all ~5,200 A-shares daily real prices,
 * turnover rate, main/super-large/large capital flows, 20-day main cost, and institutional participation).
 */
export function parseEastmoneyStockNewRows(raw: unknown): FullMarketStockFlowRow[] {
  const items = (raw as { result?: { data?: Array<Record<string, unknown>> } } | null)?.result?.data;
  if (!Array.isArray(items)) return [];
  const out: FullMarketStockFlowRow[] = [];

  for (const row of items) {
    const rawSecu = String(row.SECUCODE ?? '').trim().toUpperCase();
    const code = String(row.SECURITY_CODE ?? rawSecu.slice(0, 6)).trim();
    if (!/^\d{6}$/.test(code)) continue;
    const symbol = /^\d{6}\.(SH|SZ|BJ)$/.test(rawSecu) ? rawSecu : normalizeAShareSymbolInput(code);
    const name = String(row.SECURITY_NAME_ABBR ?? symbol).trim() || symbol;
    const tradeDate = String(row.TRADE_DATE ?? '').trim().slice(0, 10);
    const close = toFinite(row.CLOSE_PRICE);
    const pctChg = toFinite(row.CHANGE_RATE);
    if (!tradeDate || close === null || close <= 0 || pctChg === null) continue;

    const preClose = round2(close / (1 + pctChg / 100));
    const turnoverRatePct = toFinite(row.TURNOVERRATE);
    const peDynamic = toFinite(row.PE_DYNAMIC);
    const mainNetCny = toFinite(row.PRIME_INFLOW);
    const superIn = toFinite(row.SUPERDEAL_INFLOW);
    const superOut = toFinite(row.SUPERDEAL_OUTFLOW);
    const bigIn = toFinite(row.BIGDEAL_INFLOW);
    const bigOut = toFinite(row.BIGDEAL_OUTFLOW);
    const buySuperRatio = toFinite(row.BUY_SUPERDEAL_RATIO);
    const buyBigRatio = toFinite(row.BUY_BIGDEAL_RATIO);

    const superLargeNetCny = superIn !== null && superOut !== null ? superIn - superOut : null;
    const largeNetCny = bigIn !== null && bigOut !== null ? bigIn - bigOut : null;

    // Derive exact daily turnover from Eastmoney's buy-side super/big deal ratios:
    // (SUPERDEAL_INFLOW + BIGDEAL_INFLOW) / (BUY_SUPERDEAL_RATIO + BUY_BIGDEAL_RATIO)
    let turnoverCny = 0;
    const combinedIn = (superIn ?? 0) + (bigIn ?? 0);
    const combinedRatio = (buySuperRatio ?? 0) + (buyBigRatio ?? 0);
    if (combinedIn > 0 && combinedRatio >= 0.02 && combinedRatio <= 1.0) {
      turnoverCny = combinedIn / combinedRatio;
    } else if (superIn !== null && superIn > 0 && buySuperRatio !== null && buySuperRatio >= 0.01) {
      turnoverCny = superIn / buySuperRatio;
    } else if (bigIn !== null && bigIn > 0 && buyBigRatio !== null && buyBigRatio >= 0.01) {
      turnoverCny = bigIn / buyBigRatio;
    }

    const mainNetRatioPct =
      mainNetCny !== null && turnoverCny > 0 ? round2((mainNetCny / turnoverCny) * 100) : null;
    const primeCost20d = toFinite(row.PRIME_COST_20DAYS);
    const orgRaw = toFinite(row.ORG_PARTICIPATE);
    const orgParticipatePct = orgRaw !== null ? round2(orgRaw * 100) : null;

    out.push({
      symbol,
      code,
      name,
      tradeDate,
      close: round2(close),
      preClose: preClose > 0 ? preClose : round2(close),
      pctChg: round2(pctChg),
      turnoverRatePct: turnoverRatePct !== null ? round2(turnoverRatePct) : null,
      peDynamic: peDynamic !== null ? round2(peDynamic) : null,
      turnoverCny: Number.isFinite(turnoverCny) && turnoverCny > 0 ? turnoverCny : 0,
      mainNetCny,
      superLargeNetCny,
      largeNetCny,
      mainNetRatioPct,
      primeCost20d: primeCost20d !== null && primeCost20d > 0 ? round2(primeCost20d) : null,
      orgParticipatePct,
    });
  }
  return out;
}

/**
 * Extract level-2 industry name from Eastmoney ORGINFO BOARD_NAME_LEVEL or EM2016 string.
 * Example: "通信-通信设备-通信网络设备及器件" -> "通信设备"
 */
export function extractLevel2Industry(boardLevel?: unknown, em2016?: unknown): string {
  for (const candidate of [boardLevel, em2016]) {
    const raw = typeof candidate === 'string' ? candidate.trim() : '';
    if (!raw) continue;
    const parts = raw
      .split('-')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) return parts[1];
    if (parts.length === 1) return parts[0];
  }
  return '未分类';
}

export function parseEastmoneyOrgInfoCatalog(raw: unknown): OrgInfoCatalogItem[] {
  const items = (raw as { result?: { data?: Array<Record<string, unknown>> } } | null)?.result?.data;
  if (!Array.isArray(items)) return [];
  const out: OrgInfoCatalogItem[] = [];
  for (const row of items) {
    const rawSecu = String(row.SECUCODE ?? '').trim().toUpperCase();
    const code = String(row.SECURITY_CODE ?? rawSecu.slice(0, 6)).trim();
    if (!/^\d{6}$/.test(code)) continue;
    const symbol = /^\d{6}\.(SH|SZ|BJ)$/.test(rawSecu) ? rawSecu : normalizeAShareSymbolInput(code);
    const name = String(row.SECURITY_NAME_ABBR ?? symbol).trim() || symbol;
    const industry = extractLevel2Industry(row.BOARD_NAME_LEVEL, row.EM2016);
    out.push({ symbol, code, name, industry });
  }
  return out;
}

/**
 * Canonical Shenwan-2 / truncated Eastmoney ZT pool `hybk` ↔ Eastmoney industry alias mapping.
 */
const INDUSTRY_ALIAS_MAP: Record<string, string[]> = {
  汽车零部: ['汽车零部件', '汽车配件'],
  旅游及景: ['旅游及景区', '旅游酒店', '景点及旅游'],
  酒店餐饮: ['酒店餐饮', '旅游酒店', '餐饮旅游'],
  'IT服务Ⅱ': ['IT服务', '互联网服务', '软件开发', '计算机应用'],
  '电机Ⅱ': ['电机', '电源设备', '电网设备'],
  自动化设: ['自动化设备', '通用设备', '工业母机'],
  其他电源: ['其他电源设备', '电源设备', '电网设备'],
  商用车: ['商用车', '汽车整车'],
  乘用车: ['乘用车', '汽车整车'],
  一般零售: ['一般零售', '商业百货', '零售'],
  专业连锁: ['专业连锁', '商业百货'],
  食品加工: ['食品加工', '食品饮料'],
  非白酒: ['非白酒', '酿酒行业', '食品饮料'],
  数字媒体: ['数字媒体', '文化传媒', '游戏'],
  广告营销: ['广告营销', '文化传媒'],
  影视院线: ['影视院线', '文化传媒'],
  软件开发: ['软件开发', 'IT服务', '互联网服务'],
  通信设备: ['通信设备', '通信服务'],
  电网设备: ['电网设备', '电源设备', '电力行业'],
  电力: ['电力', '电力行业', '公用事业'],
  半导体: ['半导体', '电子元件', '消费电子'],
  消费电子: ['消费电子', '光学光电子', '电子元件'],
  化学制药: ['化学制药', '医药商业', '中药'],
  医疗服务: ['医疗服务', '医疗器械'],
  军工电子: ['军工电子', '航天航空', '国防军工'],
  航天装备: ['航天装备', '航天航空'],
  航海装备: ['航海装备', '船舶制造'],
  小金属: ['小金属', '有色金属', '能源金属'],
  贵金属: ['贵金属', '有色金属'],
  工业金属: ['工业金属', '有色金属'],
  化学制品: ['化学制品', '化学原料', '化工行业'],
  化学原料: ['化学原料', '化学制品'],
  房地产开: ['房地产开发', '房地产'],
  证券Ⅱ: ['证券', '多元金融'],
};

export function normalizeThemeCanonicalKeys(rawTheme: string): string[] {
  const cleaned = rawTheme.trim().replace(/[ⅡⅢⅠ]+$/u, '');
  const keys = new Set<string>([rawTheme.trim(), cleaned]);
  const directAliases = INDUSTRY_ALIAS_MAP[rawTheme.trim()] ?? INDUSTRY_ALIAS_MAP[cleaned] ?? [];
  for (const a of directAliases) keys.add(a);
  return Array.from(keys).filter(Boolean);
}

export function matchBoardFlowWithAliases(
  theme: string,
  boardFlows: readonly EastmoneyBoardFlowRow[],
): EastmoneyBoardFlowRow | null {
  if (!theme || boardFlows.length === 0) return null;
  const candidateKeys = normalizeThemeCanonicalKeys(theme);
  const byName = new Map<string, EastmoneyBoardFlowRow>();
  for (const bf of boardFlows) {
    byName.set(bf.name.trim(), bf);
    byName.set(bf.name.trim().replace(/[ⅡⅢⅠ]+$/u, ''), bf);
  }
  for (const key of candidateKeys) {
    const exact = byName.get(key);
    if (exact) return exact;
  }
  // Controlled prefix/substring match (min 3 chars or exact 2-char industry like 电机/电力/煤炭/钢铁/银行/证券/影视/游戏)
  for (const key of candidateKeys) {
    if (key.length >= 3) {
      const hit = boardFlows.find((bf) => bf.name.includes(key) || key.includes(bf.name));
      if (hit) return hit;
    }
  }
  const shortKey = theme.trim().replace(/[ⅡⅢⅠ]+$/u, '');
  if (shortKey.length === 2) {
    const hit = boardFlows.find((bf) => bf.name.startsWith(shortKey));
    if (hit) return hit;
  }
  return null;
}

/**
 * Aggregate real industry-level returns, turnover, advancing/declining breadth, and sum(mainNetCny)
 * directly from all ~5,200 full-market A-share stock rows so EVERY rising AND falling industry
 * has exact real boardMainNetCny even if push2 clist/get is rate-limited.
 */
export function aggregateIndustryBoardFlowsFromFullMarket(
  rows: readonly FullMarketStockFlowRow[],
  industryBySymbol: Record<string, string>,
): EastmoneyBoardFlowRow[] {
  const groups = new Map<
    string,
    {
      name: string;
      count: number;
      pctSum: number;
      turnoverSum: number;
      turnoverRateSum: number;
      turnoverRateCount: number;
      mainNetSum: number;
      mainNetCount: number;
      advancing: number;
      declining: number;
      leaderName: string | null;
      leaderPct: number;
    }
  >();

  for (const r of rows) {
    const ind = (industryBySymbol[r.symbol] ?? '').trim();
    if (!ind || ind === '未分类' || ind === '待分类' || ind === '市场基准指数') continue;
    let g = groups.get(ind);
    if (!g) {
      g = {
        name: ind,
        count: 0,
        pctSum: 0,
        turnoverSum: 0,
        turnoverRateSum: 0,
        turnoverRateCount: 0,
        mainNetSum: 0,
        mainNetCount: 0,
        advancing: 0,
        declining: 0,
        leaderName: null,
        leaderPct: -Infinity,
      };
      groups.set(ind, g);
    }
    g.count += 1;
    g.pctSum += r.pctChg;
    g.turnoverSum += r.turnoverCny;
    if (r.turnoverRatePct !== null) {
      g.turnoverRateSum += r.turnoverRatePct;
      g.turnoverRateCount += 1;
    }
    if (r.mainNetCny !== null) {
      g.mainNetSum += r.mainNetCny;
      g.mainNetCount += 1;
    }
    if (r.pctChg > 0) g.advancing += 1;
    else if (r.pctChg < 0) g.declining += 1;
    if (r.pctChg > g.leaderPct) {
      g.leaderPct = r.pctChg;
      g.leaderName = r.name;
    }
  }

  return Array.from(groups.values())
    .filter((g) => g.count >= 2)
    .map((g, idx) => ({
      boardCode: `AGG-${idx + 1}`,
      name: g.name,
      pctChg: round2(g.pctSum / g.count),
      turnoverCny: g.turnoverSum,
      turnoverRatePct:
        g.turnoverRateCount > 0 ? round2(g.turnoverRateSum / g.turnoverRateCount) : null,
      mainNetCny: g.mainNetCount > 0 ? g.mainNetSum : null,
      advancingCount: g.advancing,
      decliningCount: g.declining,
      leaderName: g.leaderName,
    }))
    .sort((a, b) => (b.mainNetCny ?? -1e15) - (a.mainNetCny ?? -1e15));
}

/**
 * Parse Eastmoney push2 ulist.np/get batch response (live OHLC, turnover, volumeRatio, main/super/small flows, industry).
 */
export function parseEastmoneyUlistQuotes(raw: unknown): Record<string, UlistLiveStockQuote> {
  const diff = (raw as { data?: { diff?: Array<Record<string, unknown>> } } | null)?.data?.diff;
  if (!Array.isArray(diff)) return {};
  const out: Record<string, UlistLiveStockQuote> = {};

  for (const item of diff) {
    const code = String(item.f12 ?? '').trim();
    if (!/^\d{6}$/.test(code)) continue;
    const market = toFinite(item.f13);
    let symbol: string;
    if (market === 1) symbol = `${code}.SH`;
    else if (market === 0) {
      symbol =
        code.startsWith('8') || code.startsWith('4') || code.startsWith('92')
          ? `${code}.BJ`
          : `${code}.SZ`;
    } else {
      symbol = normalizeAShareSymbolInput(code);
    }

    const close = toFinite(item.f2);
    if (close === null || close <= 0) continue;
    const preClose = toFinite(item.f18) ?? close;
    const open = toFinite(item.f17) ?? close;
    const high = toFinite(item.f15) ?? Math.max(open, close);
    const low = toFinite(item.f16) ?? Math.min(open, close);
    const pctChg =
      toFinite(item.f3) ?? (preClose > 0 ? round2(((close - preClose) / preClose) * 100) : 0);
    const indRaw = typeof item.f100 === 'string' ? item.f100.trim() : '';

    out[symbol] = {
      symbol,
      code,
      name: String(item.f14 ?? symbol).trim() || symbol,
      industry: indRaw && indRaw !== '-' ? indRaw : null,
      close: round2(close),
      preClose: round2(preClose),
      open: round2(open),
      high: round2(high),
      low: round2(low),
      pctChg: round2(pctChg),
      volumeLots: toFinite(item.f5) ?? 0,
      turnoverCny: toFinite(item.f6) ?? 0,
      turnoverRatePct: toFinite(item.f8) !== null ? round2(toFinite(item.f8)!) : null,
      volumeRatio: toFinite(item.f10) !== null ? round2(toFinite(item.f10)!) : null,
      circMvCny: toFinite(item.f21),
      totalMvCny: toFinite(item.f20),
      peTtm: toFinite(item.f9) !== null ? round2(toFinite(item.f9)!) : null,
      mainNetCny: toFinite(item.f62),
      superLargeNetCny: toFinite(item.f66),
      largeNetCny: toFinite(item.f72),
      mediumNetCny: toFinite(item.f78),
      smallNetCny: toFinite(item.f84),
      mainNetRatioPct: toFinite(item.f184) !== null ? round2(toFinite(item.f184)!) : null,
    };
  }
  return out;
}

/**
 * Parse and aggregate Eastmoney Dragon-Tiger List daily buy & sell seat records
 * (`RPT_BILLBOARD_DAILYDETAILSBUY` + `RPT_BILLBOARD_DAILYDETAILSSELL`) into per-stock summaries.
 */
export function parseEastmoneyLhbSummaries(
  buyRaw: unknown,
  sellRaw: unknown,
  stockNameMap: Record<string, string> = {},
): Record<string, DragonTigerStockSummary> {
  const buyRows =
    (buyRaw as { result?: { data?: Array<Record<string, unknown>> } } | null)?.result?.data ?? [];
  const sellRows =
    (sellRaw as { result?: { data?: Array<Record<string, unknown>> } } | null)?.result?.data ?? [];

  type Acc = {
    symbol: string;
    name: string;
    tradeDate: string;
    explanation: string;
    totalBuyCny: number;
    totalSellCny: number;
    institutionNetCny: number;
    hasInstitution: boolean;
    northboundNetCny: number;
    hasNorthbound: boolean;
    seats: Map<string, number>;
    seenKeys: Set<string>;
  };

  const map = new Map<string, Acc>();

  const ingest = (rows: Array<Record<string, unknown>>, side: 'BUY' | 'SELL') => {
    for (const r of rows) {
      const secu = String(r.SECUCODE ?? '').trim().toUpperCase();
      const code = String(r.SECURITY_CODE ?? secu.slice(0, 6)).trim();
      if (!/^\d{6}$/.test(code)) continue;
      // Exclude convertible bonds (11xxxx / 12xxxx) — keep A-share equities only
      if (code.startsWith('11') || code.startsWith('12') || code.startsWith('13')) continue;
      const symbol = /^\d{6}\.(SH|SZ|BJ)$/.test(secu) ? secu : normalizeAShareSymbolInput(code);
      const tradeDate = String(r.TRADE_DATE ?? '').trim().slice(0, 10);
      const dept = String(r.OPERATEDEPT_NAME ?? '').trim();
      const expl = String(r.EXPLANATION ?? '').trim();
      const buy = toFinite(r.BUY) ?? 0;
      const sell = toFinite(r.SELL) ?? 0;
      const net = toFinite(r.NET) ?? buy - sell;
      if (!dept || (!buy && !sell && !net)) continue;

      let acc = map.get(symbol);
      if (!acc) {
        acc = {
          symbol,
          name: stockNameMap[symbol] ?? symbol,
          tradeDate,
          explanation: expl || '龙虎榜上榜',
          totalBuyCny: 0,
          totalSellCny: 0,
          institutionNetCny: 0,
          hasInstitution: false,
          northboundNetCny: 0,
          hasNorthbound: false,
          seats: new Map(),
          seenKeys: new Set(),
        };
        map.set(symbol, acc);
      }

      // Deduplicate identical seat entries that appear in both BUY and SELL responses
      const dedupeKey = `${side}:${dept}:${Math.round(buy)}:${Math.round(sell)}:${String(r.TRADE_ID ?? '')}`;
      if (acc.seenKeys.has(dedupeKey)) continue;
      acc.seenKeys.add(dedupeKey);

      acc.totalBuyCny += buy;
      acc.totalSellCny += sell;

      if (dept.includes('机构专用')) {
        acc.hasInstitution = true;
        acc.institutionNetCny += net;
      } else if (dept.includes('沪股通专用') || dept.includes('深股通专用')) {
        acc.hasNorthbound = true;
        acc.northboundNetCny += net;
      } else {
        acc.seats.set(dept, (acc.seats.get(dept) ?? 0) + net);
      }
    }
  };

  ingest(buyRows, 'BUY');
  ingest(sellRows, 'SELL');

  const out: Record<string, DragonTigerStockSummary> = {};
  for (const [symbol, acc] of map.entries()) {
    const netAmountCny = acc.totalBuyCny - acc.totalSellCny;
    const topHotMoneySeats = Array.from(acc.seats.entries())
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
      .slice(0, 2)
      .map(([dept, net]) => {
        const shortDept = dept
          .replace(/股份有限公司|有限责任公司|证券营业部|证券股份有限公司/g, '')
          .slice(0, 14);
        const sign = net >= 0 ? '+' : '';
        const val =
          Math.abs(net) >= 1e8 ? `${sign}${(net / 1e8).toFixed(2)}亿` : `${sign}${(net / 1e4).toFixed(0)}万`;
        return `${shortDept}(${val})`;
      });

    const seatTags: string[] = [];
    if (acc.hasInstitution) {
      const sign = acc.institutionNetCny >= 0 ? '+' : '';
      seatTags.push(
        `机构${sign}${Math.abs(acc.institutionNetCny) >= 1e8 ? `${(acc.institutionNetCny / 1e8).toFixed(2)}亿` : `${(acc.institutionNetCny / 1e4).toFixed(0)}万`}`,
      );
    }
    if (acc.hasNorthbound) {
      const sign = acc.northboundNetCny >= 0 ? '+' : '';
      seatTags.push(
        `北向${sign}${Math.abs(acc.northboundNetCny) >= 1e8 ? `${(acc.northboundNetCny / 1e8).toFixed(2)}亿` : `${(acc.northboundNetCny / 1e4).toFixed(0)}万`}`,
      );
    }
    if (seatTags.length === 0) {
      seatTags.push(netAmountCny >= 0 ? '游资净买主导' : '游资净卖兑现');
    }

    out[symbol] = {
      symbol,
      name: acc.name,
      tradeDate: acc.tradeDate,
      explanation: acc.explanation.slice(0, 60),
      totalBuyCny: acc.totalBuyCny,
      totalSellCny: acc.totalSellCny,
      netAmountCny,
      institutionNetCny: acc.hasInstitution ? acc.institutionNetCny : null,
      northboundNetCny: acc.hasNorthbound ? acc.northboundNetCny : null,
      topHotMoneySeats,
      seatTags,
    };
  }

  return out;
}

/**
 * Rigorous A-share OHLC limit-up/limit-down verifier.
 * Prevents factual contradictions when Eastmoney ZT pool omits a real limit-up stock
 * (e.g., 华新精科 603370.SH closing at +10.02% with close === high).
 */
export function detectOhlcLimitState(params: {
  symbol: string;
  name: string;
  close: number;
  high: number;
  low: number;
  preClose: number;
  pctChg: number;
}): { isLimitUp: boolean; isLimitDown: boolean; isBrokenLimitUp: boolean; limitPct: number } {
  const { symbol, name, close, high, low, preClose, pctChg } = params;
  if (close <= 0 || preClose <= 0) {
    return { isLimitUp: false, isLimitDown: false, isBrokenLimitUp: false, limitPct: 10 };
  }
  const parsed = parseAShareSymbol(symbol);
  const isSt = /^(?:\*?ST|S\*?ST)/i.test(name.trim());
  let limitRatio = 0.1;
  if (parsed.board === 'BSE') limitRatio = 0.3;
  else if (parsed.board === 'CHINEXT' || parsed.board === 'STAR') limitRatio = 0.2;
  else if (isSt) limitRatio = 0.05;

  const expectedUpper = Math.round(preClose * (1 + limitRatio) * 100) / 100;
  const expectedLower = Math.round(preClose * (1 - limitRatio) * 100) / 100;
  const eps = Math.max(0.015, preClose * 0.0018);

  const closeAtUpper = close >= expectedUpper - eps && pctChg >= limitRatio * 100 - 0.35;
  const highAtUpper = high >= expectedUpper - eps;
  const closeAtLower = close <= expectedLower + eps && pctChg <= -(limitRatio * 100 - 0.35);

  const isLimitUp = closeAtUpper && (high <= 0 || close >= high - eps);
  const isBrokenLimitUp = !isLimitUp && highAtUpper && close < high - eps;
  const isLimitDown = closeAtLower && (low <= 0 || close <= low + eps);

  return {
    isLimitUp,
    isLimitDown,
    isBrokenLimitUp,
    limitPct: Math.round(limitRatio * 100),
  };
}
