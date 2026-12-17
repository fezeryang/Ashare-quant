import { calculatePriceLimits, getPriceLimitRatio } from './ashareRules.ts';
import type {
  AShareBoard,
  FocusStockTacticalDiagnosis,
  ForecastEvidenceItem,
  ForecastEvidenceManifest,
  MarketNewsFlashItem,
  MarketNewsSentiment,
  MarketSentimentCycleSnapshot,
  SectorMainlineItem,
  SentimentCyclePhase,
  ShortTermAiForecastPick,
  ShortTermCandidateStock,
  ShortTermRadarSnapshot,
  StStatus,
} from '../domain/types.ts';

export interface MarketDailyRow {
  symbol: string;
  tradeDate: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  preClose: number;
  pctChg: number; // percentage, e.g., 10.02
  volumeLots: number; // 手 (100 shares)
  amountCny: number; // CNY
  /** True when open/high/low are real intraday OHLC prices (Tushare / Tencent K-line / Tencent live quote). False when synthesized from close-only cross-section feeds. */
  hasRealIntradayOhlc?: boolean;
}

export interface MarketDailyBasicRow {
  symbol: string;
  tradeDate: string;
  turnoverRatePct: number | null;
  volumeRatio: number | null;
  peTtm: number | null;
  circMvCny: number | null;
  totalMvCny: number | null;
}

export interface InstrumentShortTermMeta {
  symbol: string;
  name: string;
  industry: string;
  board: AShareBoard;
  stStatus: StStatus;
}

export interface TopListSummaryRow {
  symbol: string;
  netAmountCny: number | null;
  reason: string;
}

export interface ShortTermRadarInput {
  snapshotId: string;
  tradeDate: string;
  recentTradeDates: string[]; // chronological oldest -> newest
  dataScope: 'FULL_MARKET_TUSHARE' | 'FULL_MARKET_EASTMONEY_PUBLIC' | 'LOCAL_CACHE_PARTIAL';
  topListAvailable: boolean;
  marketDailyByDate: Record<string, MarketDailyRow[]>;
  dailyBasicMap: Record<string, MarketDailyBasicRow>;
  instrumentMetaMap: Record<string, InstrumentShortTermMeta>;
  topListMap?: Record<string, TopListSummaryRow>;
  newsFlashes: MarketNewsFlashItem[];
  focusSymbol?: string;
  syncedAt?: string;
}

const ALLOWED_PUBLIC_NEWS_HOSTS = new Set([
  'np-listapi.eastmoney.com',
  'zhibo.sina.com.cn',
]);

/**
 * Enforce strict HTTPS allowlist for public 7x24 Chinese finance news endpoints (anti-SSRF).
 */
export function assertSafePublicNewsUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('无效的公开快讯 URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('快讯接口仅允许 HTTPS 协议');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_PUBLIC_NEWS_HOSTS.has(host)) {
    throw new Error(`禁止访问非白名单快讯域名: ${host}`);
  }
  return parsed;
}

const THEME_KEYWORDS: Array<{ theme: string; keywords: string[] }> = [
  { theme: 'AI算力/大模型', keywords: ['算力', '人工智能', '大模型', 'AI', '英伟达', '光模块', '智算', '液冷', '数据中心', 'DeepSeek'] },
  { theme: '半导体/芯片', keywords: ['半导体', '芯片', '光刻', '存储', '晶圆', '先进封装', '国产替代', 'GPU', 'EDA'] },
  { theme: '机器人/具身智能', keywords: ['机器人', '人形机器人', '具身智能', '减速器', '丝杠', '传感器', '自动化'] },
  { theme: '低空/商业航天', keywords: ['低空经济', 'eVTOL', '无人机', '商业航天', '卫星互联网', '火箭', '航空航天'] },
  { theme: '新能源/固态电池', keywords: ['固态电池', '锂电', '储能', '光伏', '风电', '新能源汽车', '充电桩', '电网', '特高压'] },
  { theme: '军工/地缘催化', keywords: ['军工', '国防', '无人机打击', '导弹', '航母', '军贸', '中东', '俄乌', '军费'] },
  { theme: '能源/油气化工', keywords: ['原油', '天然气', '油气', '煤炭', '化工', '涨价', 'MDI', '化纤', '电力'] },
  { theme: '黄金/有色资源', keywords: ['黄金', '金价', '白银', '铜', '稀土', '小金属', '锂矿', '有色'] },
  { theme: '大金融/资本市场', keywords: ['券商', '并购重组', '降准', '降息', '央行', '证监会', '险资', '银行', '互换便利'] },
  { theme: '消费/内需政策', keywords: ['促消费', '以旧换新', '免税', '白酒', '文旅', '餐饮', '消费补贴', '首发经济'] },
  { theme: '创新药/医疗', keywords: ['创新药', '医疗器械', '医保', '集采', '生物医药', '脑机接口', 'AI医疗'] },
  { theme: '央国企/高股息', keywords: ['央企', '国企改革', '市值管理', '回购', '分红', '红利', '增持'] },
];

const POSITIVE_NEWS_RE =
  /(利好|超预期|暴涨|涨停|大涨|突破|获批|中标|签约|回购|增持|政策支持|补贴|降准|降息|放量|创新高|业绩预增|扭亏|提价|涨价|订单大增|加速落地|重磅支持)/;
const NEGATIVE_NEWS_RE =
  /(利空|暴跌|跌停|立案|调查|警示函|退市|减持|违约|亏损|下滑|制裁|加征关税|爆炸|事故|停产|诉讼|核查|问询函|业绩预减|下调评级)/;

export function classifyNewsSentimentAndThemes(text: string): {
  sentiment: MarketNewsSentiment;
  matchedThemes: string[];
} {
  const clean = text.trim();
  const matchedThemes: string[] = [];
  for (const group of THEME_KEYWORDS) {
    if (group.keywords.some((kw) => clean.includes(kw))) {
      matchedThemes.push(group.theme);
    }
  }
  const hasPos = POSITIVE_NEWS_RE.test(clean);
  const hasNeg = NEGATIVE_NEWS_RE.test(clean);
  let sentiment: MarketNewsSentiment = 'NEUTRAL';
  if (hasPos && !hasNeg) sentiment = 'POSITIVE';
  else if (hasNeg && !hasPos) sentiment = 'NEGATIVE';
  else if (hasPos && hasNeg) sentiment = 'NEUTRAL';
  return { sentiment, matchedThemes: matchedThemes.slice(0, 3) };
}

function normalizeEastmoneyStockCode(raw: string): string | null {
  // Format like "1.600519" (SH) or "0.000001" (SZ)
  const m = raw.match(/^([01])\.(\d{6})$/);
  if (!m) return null;
  const [, market, code] = m;
  if (market === '1' && /^(60|68)/.test(code)) return `${code}.SH`;
  if (market === '0' && /^(00|30)/.test(code)) return `${code}.SZ`;
  return null;
}

export function parseEastmoneyFastNews(payload: unknown): MarketNewsFlashItem[] {
  const data = (payload as { data?: { fastNewsList?: Array<Record<string, unknown>> } })?.data;
  const list = Array.isArray(data?.fastNewsList) ? data.fastNewsList : [];
  const items: MarketNewsFlashItem[] = [];

  for (const row of list) {
    const code = typeof row.code === 'string' ? row.code : '';
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    const summary = typeof row.summary === 'string' ? row.summary.trim() : title;
    const showTime = typeof row.showTime === 'string' ? row.showTime.trim() : '';
    if (!code || (!title && !summary)) continue;

    const combined = `${title} ${summary}`;
    const { sentiment, matchedThemes } = classifyNewsSentimentAndThemes(combined);
    const rawStocks = Array.isArray(row.stockList) ? row.stockList : [];
    const relatedSymbols = rawStocks
      .map((s) => (typeof s === 'string' ? normalizeEastmoneyStockCode(s) : null))
      .filter((s): s is string => Boolean(s));

    items.push({
      newsId: `em-${code}`,
      source: 'EASTMONEY_7X24',
      publishedAt: showTime || new Date().toISOString().slice(0, 19).replace('T', ' '),
      title: title || summary.slice(0, 48),
      summary: summary.slice(0, 320),
      sentiment,
      matchedThemes,
      relatedSymbols: Array.from(new Set(relatedSymbols)).slice(0, 5),
      origin: 'REAL_PUBLIC_PROBE',
    });
  }
  return items;
}

export function parseSina7x24Feed(payload: unknown): MarketNewsFlashItem[] {
  const list = (
    payload as { result?: { data?: { feed?: { list?: Array<Record<string, unknown>> } } } }
  )?.result?.data?.feed?.list;
  if (!Array.isArray(list)) return [];

  const items: MarketNewsFlashItem[] = [];
  for (const row of list) {
    const id = row.id !== undefined ? String(row.id) : '';
    const richText = typeof row.rich_text === 'string' ? row.rich_text.replace(/<[^>]+>/g, '').trim() : '';
    const createTime = typeof row.create_time === 'string' ? row.create_time.trim() : '';
    if (!id || !richText) continue;

    const bracketMatch = richText.match(/^【([^】]{4,70})】/);
    const title = bracketMatch ? bracketMatch[1].trim() : richText.slice(0, 56);
    const { sentiment, matchedThemes } = classifyNewsSentimentAndThemes(richText);

    const relatedSymbols: string[] = [];
    if (typeof row.ext === 'string' && row.ext.trim().startsWith('{')) {
      try {
        const ext = JSON.parse(row.ext) as { stocks?: Array<{ market?: string; symbol?: string }> };
        if (Array.isArray(ext.stocks)) {
          for (const st of ext.stocks) {
            if (typeof st.symbol === 'string') {
              const m = st.symbol.toLowerCase().match(/^(sh|sz)(\d{6})$/);
              if (m) relatedSymbols.push(`${m[2]}.${m[1].toUpperCase()}`);
            }
          }
        }
      } catch {
        // ignore malformed ext
      }
    }

    items.push({
      newsId: `sina-${id}`,
      source: 'SINA_7X24',
      publishedAt: createTime || new Date().toISOString().slice(0, 19).replace('T', ' '),
      title,
      summary: richText.slice(0, 320),
      sentiment,
      matchedThemes,
      relatedSymbols: Array.from(new Set(relatedSymbols)).slice(0, 5),
      origin: 'REAL_PUBLIC_PROBE',
    });
  }
  return items;
}

export function mergeAndDedupeNewsFlashes(
  lists: MarketNewsFlashItem[][],
  limit = 30,
): MarketNewsFlashItem[] {
  const all = lists.flat();
  const seenKeys = new Set<string>();
  const deduped: MarketNewsFlashItem[] = [];

  all.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  for (const item of all) {
    const fingerprint = item.title.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').slice(0, 18);
    if (!fingerprint || seenKeys.has(fingerprint)) continue;
    seenKeys.add(fingerprint);
    deduped.push(item);
    if (deduped.length >= limit) break;
  }
  return deduped;
}

/**
 * Evaluate exact A-share limit-up, broken-board, one-word board, and limit-down flags for one bar.
 */
export function evaluateBarLimitState(
  bar: MarketDailyRow,
  board: AShareBoard,
  stStatus: StStatus,
): {
  limitRatio: number;
  upperLimitPrice: number;
  lowerLimitPrice: number;
  isLimitUp: boolean;
  isLimitDown: boolean;
  isBrokenLimitUp: boolean;
  isOneWordLimitUp: boolean;
  closePositionInRange: number;
} {
  const limitRatio = getPriceLimitRatio(board, stStatus);
  const limits = calculatePriceLimits(bar.preClose > 0 ? bar.preClose : bar.open, board, stStatus);
  const upperLimitPrice = limits.upperLimitPrice;
  const lowerLimitPrice = limits.lowerLimitPrice;

  const pctThreshold = limitRatio * 100 - 0.45;
  const isLimitUp =
    bar.preClose > 0 &&
    bar.close >= upperLimitPrice - 0.015 &&
    bar.pctChg >= pctThreshold;
  const isLimitDown =
    bar.preClose > 0 &&
    bar.close <= lowerLimitPrice + 0.015 &&
    bar.pctChg <= -pctThreshold;
  const touchedLimitUp =
    bar.preClose > 0 &&
    bar.high >= upperLimitPrice - 0.015 &&
    ((bar.high - bar.preClose) / bar.preClose) * 100 >= pctThreshold;
  const isBrokenLimitUp = touchedLimitUp && !isLimitUp;
  const isOneWordLimitUp =
    isLimitUp &&
    Math.abs(bar.open - bar.high) <= 0.01 &&
    Math.abs(bar.low - bar.high) <= 0.01;

  const range = bar.high - bar.low;
  const closePositionInRange =
    range > 0.0001
      ? Math.max(0, Math.min(1, (bar.close - bar.low) / range))
      : bar.pctChg >= 0
        ? 1
        : 0;

  return {
    limitRatio,
    upperLimitPrice,
    lowerLimitPrice,
    isLimitUp,
    isLimitDown,
    isBrokenLimitUp,
    isOneWordLimitUp,
    closePositionInRange,
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatCnyBrief(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return 'UNAVAILABLE';
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}万亿`;
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(1)}万`;
  return `${sign}${abs.toFixed(0)}元`;
}

function isUnrestrictedNewIpo(name: string): boolean {
  // SSE/SZSE/BSE prefix N (Day 1) or C (Days 2-5) followed by CJK/alpha designates no-price-limit new IPOs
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
 * Pure deterministic engine computing:
 * 1. Market-wide short-term sentiment cycle & consecutive board ladder
 * 2. Top mainline sectors by capital + limit-up + momentum resonance
 * 3. Three actionable short-term roles:
 *    - MARKET_LEADER (空间总龙 / 板块真龙)
 *    - CAPACITY_CORE (主线趋势容量中军)
 *    - PRE_BREAKOUT (提前预判潜伏 · 未涨停但放量温和启动 + 板块共振先手候选)
 * 4. Selected focus stock tactical diagnosis
 */
export function computeShortTermLeaderRadar(input: ShortTermRadarInput): ShortTermRadarSnapshot {
  const syncedAt = input.syncedAt ?? new Date().toISOString();
  const sortedDates = [...input.recentTradeDates].sort();
  const latestDate = input.tradeDate || sortedDates[sortedDates.length - 1] || '';
  const prevDate = sortedDates.length >= 2 ? sortedDates[sortedDates.length - 2] : null;
  const latestRows = input.marketDailyByDate[latestDate] ?? [];

  // Hot news theme aggregation
  const themeCounts = new Map<string, { newsCount: number; positiveCount: number; negativeCount: number }>();
  for (const n of input.newsFlashes) {
    for (const th of n.matchedThemes) {
      const prev = themeCounts.get(th) ?? { newsCount: 0, positiveCount: 0, negativeCount: 0 };
      prev.newsCount += 1;
      if (n.sentiment === 'POSITIVE') prev.positiveCount += 1;
      if (n.sentiment === 'NEGATIVE') prev.negativeCount += 1;
      themeCounts.set(th, prev);
    }
  }
  const hotThemes = Array.from(themeCounts.entries())
    .map(([theme, c]) => ({ theme, ...c }))
    .sort((a, b) => b.newsCount - a.newsCount || b.positiveCount - a.positiveCount)
    .slice(0, 8);

  if (latestRows.length === 0) {
    return {
      snapshotId: input.snapshotId,
      tradeDate: latestDate || 'UNAVAILABLE',
      recentTradeDates: sortedDates,
      dataScope: input.dataScope,
      topListAvailable: input.topListAvailable,
      sentiment: {
        tradeDate: latestDate || 'UNAVAILABLE',
        dataScope: input.dataScope,
        universeCount: 0,
        advancingCount: 0,
        decliningCount: 0,
        flatCount: 0,
        advanceRatioPct: null,
        limitUpCount: 0,
        limitDownCount: 0,
        brokenLimitUpCount: 0,
        sealRatePct: null,
        maxConsecutiveBoards: 0,
        consecutiveBoardLadder: [],
        prevLimitUpCount: 0,
        prevLimitUpAvgNextDayPct: null,
        promotionRatePct: null,
        chinextStarLimitUpCount: 0,
        totalTurnoverCny: null,
        turnoverDeltaPct: null,
        sentimentScore: null,
        cyclePhase: '数据待同步',
        positionPosture: '尚未同步全市场日线快照，点击「同步全市场行情与快讯」后即可计算情绪周期。',
        cycleRationale: '当前无有效全市场行情样本（严禁使用模拟行情填充）。',
      },
      mainlineSectors: [],
      leaders: [],
      capacityCores: [],
      preBreakoutCandidates: [],
      newsFlashes: input.newsFlashes,
      hotThemes,
      focusStockDiagnosis: null,
      coverageNote: '本地尚未落盘全市场短线雷达快照，请点击「同步全市场行情与快讯」拉取真实 Tushare 全市场 5 日行情与 7×24 快讯。',
      syncedAt,
    };
  }

  // Build per-symbol chronological history across recentTradeDates
  const historyBySymbol = new Map<string, MarketDailyRow[]>();
  for (const d of sortedDates) {
    const rows = input.marketDailyByDate[d] ?? [];
    for (const row of rows) {
      let arr = historyBySymbol.get(row.symbol);
      if (!arr) {
        arr = [];
        historyBySymbol.set(row.symbol, arr);
      }
      arr.push(row);
    }
  }

  // Compute previous day total turnover, prev limit-up set, and prev top20/bottom20 dual-feedback sets
  let prevTotalTurnoverCny = 0;
  const prevLimitUpSymbols = new Set<string>();
  const prevNormalRows: MarketDailyRow[] = [];
  if (prevDate) {
    for (const row of input.marketDailyByDate[prevDate] ?? []) {
      prevTotalTurnoverCny += row.amountCny > 0 ? row.amountCny : row.close * row.volumeLots * 100;
      const meta = resolveMeta(row.symbol, input.instrumentMetaMap);
      const st = evaluateBarLimitState(row, meta.board, meta.stStatus);
      if (st.isLimitUp) {
        prevLimitUpSymbols.add(row.symbol);
      }
      if (meta.stStatus === 'NORMAL' && !isUnrestrictedNewIpo(meta.name) && meta.industry !== '市场基准指数') {
        prevNormalRows.push(row);
      }
    }
  }
  const prevTop20Symbols = new Set(
    [...prevNormalRows]
      .filter((r) => r.pctChg > 0)
      .sort((a, b) => b.pctChg - a.pctChg || b.amountCny - a.amountCny)
      .slice(0, 20)
      .map((r) => r.symbol),
  );
  const prevBottom20Symbols = new Set(
    [...prevNormalRows]
      .filter((r) => r.pctChg < 0)
      .sort((a, b) => a.pctChg - b.pctChg || b.amountCny - a.amountCny)
      .slice(0, 20)
      .map((r) => r.symbol),
  );

  // Per-stock enrichment on latestDate
  let advancingCount = 0;
  let decliningCount = 0;
  let flatCount = 0;
  let limitUpCount = 0;
  let limitDownCount = 0;
  let brokenLimitUpCount = 0;
  let chinextStarLimitUpCount = 0;
  let totalTurnoverCny = 0;

  let prevLimitUpNextDaySum = 0;
  let prevLimitUpNextDayCount = 0;
  let prevLimitUpPromotedCount = 0;
  let prevTop20NextSum = 0;
  let prevTop20NextCnt = 0;
  let prevBottom20NextSum = 0;
  let prevBottom20NextCnt = 0;
  let prevBottom20StableCnt = 0;
  const latestAllPcts: number[] = [];

  const boardLadderMap = new Map<number, { count: number; samples: string[] }>();

  interface EnrichedStock {
    row: MarketDailyRow;
    meta: InstrumentShortTermMeta;
    basic: MarketDailyBasicRow | null;
    limitState: ReturnType<typeof evaluateBarLimitState>;
    consecutiveLimitUps: number;
    fiveDayLimitUps: number;
    threeDayPctChg: number | null;
    fiveDayPctChg: number | null;
    volExpansionRatio: number | null;
    distanceToFiveDayHighPct: number | null;
    turnoverCny: number;
    topListNetCny: number | null;
  }

  const enrichedList: EnrichedStock[] = [];
  const enrichedBySymbol = new Map<string, EnrichedStock>();

  // Sector accumulators
  const sectorAcc = new Map<
    string,
    {
      stockCount: number;
      advancingCount: number;
      limitUpCount: number;
      brokenLimitUpCount: number;
      pctChgSum: number;
      threeDayPctSum: number;
      threeDayCount: number;
      totalTurnoverCny: number;
      prevTurnoverCny: number;
      bestLeader: { symbol: string; name: string; boards: number; pctChg: number } | null;
    }
  >();

  // Pre-accumulate prev day sector turnover
  const prevSectorTurnover = new Map<string, number>();
  if (prevDate) {
    for (const row of input.marketDailyByDate[prevDate] ?? []) {
      const meta = resolveMeta(row.symbol, input.instrumentMetaMap);
      if (!meta.industry || meta.industry === '未分类') continue;
      const amt = row.amountCny > 0 ? row.amountCny : row.close * row.volumeLots * 100;
      prevSectorTurnover.set(meta.industry, (prevSectorTurnover.get(meta.industry) ?? 0) + amt);
    }
  }

  for (const row of latestRows) {
    const meta = resolveMeta(row.symbol, input.instrumentMetaMap);
    const basic = input.dailyBasicMap[row.symbol] ?? null;
    const limitState = evaluateBarLimitState(row, meta.board, meta.stStatus);
    const turnoverCny = row.amountCny > 0 ? row.amountCny : row.close * row.volumeLots * 100;
    totalTurnoverCny += turnoverCny;

    if (row.pctChg > 0.01) advancingCount += 1;
    else if (row.pctChg < -0.01) decliningCount += 1;
    else flatCount += 1;

    const isNewIpo = isUnrestrictedNewIpo(meta.name);
    if (!isNewIpo && limitState.isLimitUp) {
      limitUpCount += 1;
      if (meta.board === 'CHINEXT' || meta.board === 'STAR') {
        chinextStarLimitUpCount += 1;
      }
    }
    if (!isNewIpo && limitState.isLimitDown) limitDownCount += 1;
    if (!isNewIpo && limitState.isBrokenLimitUp) brokenLimitUpCount += 1;

    if (prevLimitUpSymbols.has(row.symbol)) {
      prevLimitUpNextDaySum += row.pctChg;
      prevLimitUpNextDayCount += 1;
      if (limitState.isLimitUp) {
        prevLimitUpPromotedCount += 1;
      }
    }
    if (prevTop20Symbols.has(row.symbol)) {
      prevTop20NextSum += clamp(row.pctChg, -20, 20);
      prevTop20NextCnt += 1;
    }
    if (prevBottom20Symbols.has(row.symbol)) {
      prevBottom20NextSum += clamp(row.pctChg, -20, 20);
      prevBottom20NextCnt += 1;
      if (row.pctChg >= -1.5) prevBottom20StableCnt += 1;
    }
    if (!isNewIpo) {
      latestAllPcts.push(clamp(row.pctChg, -20, 20));
    }

    // Multi-day history math
    const hist = historyBySymbol.get(row.symbol) ?? [row];
    let consecutiveLimitUps = 0;
    for (let i = hist.length - 1; i >= 0; i -= 1) {
      const st = evaluateBarLimitState(hist[i], meta.board, meta.stStatus);
      if (st.isLimitUp) consecutiveLimitUps += 1;
      else break;
    }

    let fiveDayLimitUps = 0;
    for (const h of hist) {
      if (evaluateBarLimitState(h, meta.board, meta.stStatus).isLimitUp) {
        fiveDayLimitUps += 1;
      }
    }

    if (consecutiveLimitUps >= 2) {
      const entry = boardLadderMap.get(consecutiveLimitUps) ?? { count: 0, samples: [] };
      entry.count += 1;
      if (entry.samples.length < 4) {
        entry.samples.push(`${meta.name}(${row.symbol.slice(0, 6)})`);
      }
      boardLadderMap.set(consecutiveLimitUps, entry);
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
      const priorBars = hist.slice(0, -1);
      const avgPriorVol =
        priorBars.reduce((acc, b) => acc + b.volumeLots, 0) / Math.max(1, priorBars.length);
      if (avgPriorVol > 0) {
        volExpansionRatio = round2(row.volumeLots / avgPriorVol);
      }
    }

    let distanceToFiveDayHighPct: number | null = null;
    if (hist.length >= 2) {
      const maxHigh = Math.max(...hist.map((h) => h.high));
      if (maxHigh > 0) {
        distanceToFiveDayHighPct = round2(((row.close - maxHigh) / maxHigh) * 100);
      }
    }

    const topListNetCny = input.topListMap?.[row.symbol]?.netAmountCny ?? null;

    const enriched: EnrichedStock = {
      row,
      meta,
      basic,
      limitState,
      consecutiveLimitUps,
      fiveDayLimitUps,
      threeDayPctChg,
      fiveDayPctChg,
      volExpansionRatio,
      distanceToFiveDayHighPct,
      turnoverCny,
      topListNetCny,
    };
    enrichedList.push(enriched);
    enrichedBySymbol.set(row.symbol, enriched);

    // Sector aggregation
    if (meta.industry && meta.industry !== '未分类') {
      const acc = sectorAcc.get(meta.industry) ?? {
        stockCount: 0,
        advancingCount: 0,
        limitUpCount: 0,
        brokenLimitUpCount: 0,
        pctChgSum: 0,
        threeDayPctSum: 0,
        threeDayCount: 0,
        totalTurnoverCny: 0,
        prevTurnoverCny: prevSectorTurnover.get(meta.industry) ?? 0,
        bestLeader: null,
      };
      acc.stockCount += 1;
      if (row.pctChg > 0.01) acc.advancingCount += 1;
      if (!isNewIpo && limitState.isLimitUp) acc.limitUpCount += 1;
      if (!isNewIpo && limitState.isBrokenLimitUp) acc.brokenLimitUpCount += 1;
      // Cap single-stock contribution at ±20% so an unrestricted +200% Day-1 IPO does not distort sector averages
      acc.pctChgSum += clamp(row.pctChg, -20, 20);
      if (threeDayPctChg !== null) {
        acc.threeDayPctSum += clamp(threeDayPctChg, -35, 35);
        acc.threeDayCount += 1;
      }
      acc.totalTurnoverCny += turnoverCny;
      if (
        !isNewIpo &&
        meta.stStatus === 'NORMAL' &&
        (!acc.bestLeader ||
          consecutiveLimitUps > acc.bestLeader.boards ||
          (consecutiveLimitUps === acc.bestLeader.boards && row.pctChg > acc.bestLeader.pctChg))
      ) {
        acc.bestLeader = {
          symbol: row.symbol,
          name: meta.name,
          boards: consecutiveLimitUps,
          pctChg: row.pctChg,
        };
      }
      sectorAcc.set(meta.industry, acc);
    }
  }

  // Build Sentiment Cycle Snapshot
  const universeCount = latestRows.length;
  const advanceRatioPct = round2((advancingCount / Math.max(1, universeCount)) * 100);
  const sealDenom = limitUpCount + brokenLimitUpCount;
  const sealRatePct = sealDenom > 0 ? round2((limitUpCount / sealDenom) * 100) : null;
  const maxConsecutiveBoards =
    boardLadderMap.size > 0
      ? Math.max(...Array.from(boardLadderMap.keys()))
      : limitUpCount > 0
        ? 1
        : 0;
  const consecutiveBoardLadder = Array.from(boardLadderMap.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([boards, info]) => ({ boards, count: info.count, samples: info.samples }));

  const prevLimitUpAvgNextDayPct =
    prevLimitUpNextDayCount > 0 ? round2(prevLimitUpNextDaySum / prevLimitUpNextDayCount) : null;
  const promotionRatePct =
    prevLimitUpNextDayCount > 0
      ? round2((prevLimitUpPromotedCount / prevLimitUpNextDayCount) * 100)
      : null;
  const turnoverDeltaPct =
    prevTotalTurnoverCny > 0
      ? round2(((totalTurnoverCny - prevTotalTurnoverCny) / prevTotalTurnoverCny) * 100)
      : null;

  // Deterministic sentiment score (0-100)
  let sentimentScore = 50;
  sentimentScore += (advanceRatioPct - 50) * 0.45;
  sentimentScore += clamp((limitUpCount - limitDownCount) * 0.35, -22, 24);
  if (sealRatePct !== null) {
    sentimentScore += clamp((sealRatePct - 68) * 0.3, -12, 10);
  }
  if (maxConsecutiveBoards >= 4) sentimentScore += 8;
  else if (maxConsecutiveBoards >= 3) sentimentScore += 4;
  else if (maxConsecutiveBoards <= 1) sentimentScore -= 6;
  if (prevLimitUpAvgNextDayPct !== null) {
    sentimentScore += clamp(prevLimitUpAvgNextDayPct * 2.5, -14, 14);
  }
  if (turnoverDeltaPct !== null) {
    sentimentScore += clamp(turnoverDeltaPct * 0.25, -6, 8);
  }
  sentimentScore = Math.round(clamp(sentimentScore, 0, 100));

  let cyclePhase: SentimentCyclePhase;
  let positionPosture: string;
  let cycleRationale: string;

  if (
    limitDownCount >= 25 ||
    (prevLimitUpAvgNextDayPct !== null && prevLimitUpAvgNextDayPct <= -1.5 && advanceRatioPct < 35)
  ) {
    cyclePhase = '退潮防核期';
    positionPosture = '防守控仓（建议轻仓 ≤ 20% 或空仓观望），严禁高位接力，防范连板退潮核按钮。';
    cycleRationale = `跌停 ${limitDownCount} 家且上涨占比 ${advanceRatioPct}%${prevLimitUpAvgNextDayPct !== null ? `，昨涨停今溢价 ${prevLimitUpAvgNextDayPct}%` : ''}，短线亏钱效应显著扩散。`;
  } else if (sentimentScore <= 34 || (advanceRatioPct < 28 && limitUpCount < 35)) {
    cyclePhase = '冰点试错期';
    positionPosture = '小仓试错（≤ 20–30%），紧盯逆势活口首板与核心主线首启信号，博弈次日情绪修复。';
    cycleRationale = `全市场上涨占比仅 ${advanceRatioPct}%、涨停 ${limitUpCount} 家，情绪逼近短线冰点区间，等待放量反转或逆势真龙带队。`;
  } else if (
    sentimentScore >= 68 &&
    (sealRatePct === null || sealRatePct >= 66) &&
    advanceRatioPct >= 52
  ) {
    cyclePhase = '主升共振期';
    positionPosture = '积极围绕主线进攻（50–70% 分批仓位），优先锁定主线真龙、趋势中军与低位补涨先手。';
    cycleRationale = `上涨占比 ${advanceRatioPct}%、涨停 ${limitUpCount} 家（封板率 ${sealRatePct ?? '--'}%，最高 ${maxConsecutiveBoards} 连板）${turnoverDeltaPct !== null ? `，成交额较前日 ${turnoverDeltaPct >= 0 ? '+' : ''}${turnoverDeltaPct}%` : ''}，主线赚钱效应共振。`;
  } else if (
    maxConsecutiveBoards >= 3 &&
    ((sealRatePct !== null && sealRatePct < 66) || (turnoverDeltaPct !== null && turnoverDeltaPct < -8))
  ) {
    cyclePhase = '高位分歧期';
    positionPosture = '汰弱留强（30–40% 仓位），杜绝无脑追高后排跟风，只做核心分歧承接或高低切换先手。';
    cycleRationale = `最高连板已达 ${maxConsecutiveBoards} 板但封板率回落至 ${sealRatePct ?? '--'}%（炸板 ${brokenLimitUpCount} 家），资金高低切换加剧。`;
  } else {
    cyclePhase = '启动发酵期';
    positionPosture = '右侧试错（30–50% 仓位），重点在最强主线中寻找「未涨停但放量启动」的先手潜伏标的。';
    cycleRationale = `上涨占比 ${advanceRatioPct}%、涨停 ${limitUpCount} 家、跌停 ${limitDownCount} 家，短线生态温和活跃，适合精选主线先手。`;
  }

  const prevTop20NextDayAvgPct =
    prevTop20NextCnt > 0 ? round2(prevTop20NextSum / prevTop20NextCnt) : null;
  const prevBottom20NextDayAvgPct =
    prevBottom20NextCnt > 0 ? round2(prevBottom20NextSum / prevBottom20NextCnt) : null;
  const prevBottom20StabilizeRatePct =
    prevBottom20NextCnt > 0 ? round2((prevBottom20StableCnt / prevBottom20NextCnt) * 100) : null;
  const sortedPctsForTail = [...latestAllPcts].sort((a, b) => a - b);
  const tailDropP05Pct =
    sortedPctsForTail.length > 0
      ? round2(sortedPctsForTail[Math.floor((sortedPctsForTail.length - 1) * 0.05)])
      : null;

  const modernDisciplineNote =
    prevBottom20StabilizeRatePct !== null && prevBottom20StabilizeRatePct < 45
      ? '双环预警：昨日领跌止跌率偏低，按养家 R-O4 需严防强势股补跌，绝不盲目排一字板或单票满仓抗跌。'
      : prevTop20NextDayAvgPct !== null && prevTop20NextDayAvgPct >= 1.2
        ? '双环正向：昨日强势股维持正溢价，围绕主流换手真龙与低位未涨停先手，严守 3–5 日短打时效窗与忘记成本退出纪律。'
        : '双环分化：高切低轮动期，规避量化一字通道排板与无量后排杂毛，严格区分热点进攻与超跌反抽模式。';

  const sentiment: MarketSentimentCycleSnapshot = {
    tradeDate: latestDate,
    dataScope: input.dataScope,
    universeCount,
    advancingCount,
    decliningCount,
    flatCount,
    advanceRatioPct,
    limitUpCount,
    limitDownCount,
    brokenLimitUpCount,
    sealRatePct,
    maxConsecutiveBoards,
    consecutiveBoardLadder,
    prevLimitUpCount: prevLimitUpNextDayCount,
    prevLimitUpAvgNextDayPct,
    promotionRatePct,
    chinextStarLimitUpCount,
    totalTurnoverCny: round2(totalTurnoverCny),
    turnoverDeltaPct,
    sentimentScore,
    cyclePhase,
    positionPosture,
    cycleRationale,
    prevTop20NextDayAvgPct,
    prevBottom20NextDayAvgPct,
    prevBottom20StabilizeRatePct,
    tailDropP05Pct,
    modernDisciplineNote,
  };

  // Build Mainline Sectors Ranking
  const minSectorStocks =
    input.dataScope === 'FULL_MARKET_TUSHARE' || input.dataScope === 'FULL_MARKET_EASTMONEY_PUBLIC'
      ? 4
      : 1;
  const rawSectors: SectorMainlineItem[] = [];
  for (const [industry, acc] of sectorAcc.entries()) {
    if (acc.stockCount < minSectorStocks) continue;
    const avgPctChg = round2(acc.pctChgSum / acc.stockCount);
    const advancingPct = round2((acc.advancingCount / acc.stockCount) * 100);
    const threeDayAvgPctChg =
      acc.threeDayCount > 0 ? round2(acc.threeDayPctSum / acc.threeDayCount) : null;
    const turnoverSharePct =
      totalTurnoverCny > 0 ? round2((acc.totalTurnoverCny / totalTurnoverCny) * 100) : 0;
    const sectorTurnoverDeltaPct =
      acc.prevTurnoverCny > 0
        ? round2(((acc.totalTurnoverCny - acc.prevTurnoverCny) / acc.prevTurnoverCny) * 100)
        : null;

    // Count matching real-time 7x24 news items
    const matchedNewsCount = input.newsFlashes.filter(
      (n) => n.title.includes(industry) || n.summary.includes(industry),
    ).length;

    // Calibrated resonance score (0–98) with smooth diminishing returns to preserve rank separation on bullish days
    const luPts = Math.min(26, Math.sqrt(acc.limitUpCount) * 11.5);
    const avgPts = clamp(avgPctChg * 5.2, -16, 20);
    const breadthPts = clamp((advancingPct - 50) * 0.28, -14, 14);
    const threeDayPts = threeDayAvgPctChg !== null ? clamp(threeDayAvgPctChg * 1.15, -10, 12) : 0;
    const turnoverPts =
      sectorTurnoverDeltaPct !== null ? clamp(sectorTurnoverDeltaPct * 0.14, -6, 8) : 0;
    const leaderPts = acc.bestLeader ? Math.min(8, acc.bestLeader.boards * 2.2) : 0;
    const newsPts = Math.min(6, matchedNewsCount * 2);
    const resonanceScore = Math.round(
      clamp(26 + luPts + avgPts + breadthPts + threeDayPts + turnoverPts + leaderPts + newsPts, 0, 98),
    );

    rawSectors.push({
      industry,
      stockCount: acc.stockCount,
      advancingCount: acc.advancingCount,
      advancingPct,
      limitUpCount: acc.limitUpCount,
      brokenLimitUpCount: acc.brokenLimitUpCount,
      avgPctChg,
      threeDayAvgPctChg,
      totalTurnoverCny: round2(acc.totalTurnoverCny),
      turnoverSharePct,
      turnoverDeltaPct: sectorTurnoverDeltaPct,
      resonanceScore,
      topLeaderSymbol: acc.bestLeader?.symbol ?? null,
      topLeaderName: acc.bestLeader?.name ?? null,
      topLeaderBoards: acc.bestLeader?.boards ?? 0,
      matchedNewsCount,
      statusTag: '观察发酵',
    });
  }

  rawSectors.sort(
    (a, b) =>
      b.resonanceScore - a.resonanceScore ||
      b.limitUpCount - a.limitUpCount ||
      b.avgPctChg - a.avgPctChg,
  );
  const mainlineSectors = rawSectors.slice(0, 10).map((sec, idx) => ({
    ...sec,
    statusTag: (idx < 3 && (sec.limitUpCount >= 2 || sec.avgPctChg >= 1.5)
      ? '核心主线'
      : idx < 6
        ? '轮动支线'
        : '观察发酵') as SectorMainlineItem['statusTag'],
  }));

  const sectorRankMap = new Map<string, { rank: number; item: SectorMainlineItem }>();
  mainlineSectors.forEach((sec, idx) => {
    sectorRankMap.set(sec.industry, { rank: idx + 1, item: sec });
  });
  const allSectorLimitUpMap = new Map<string, number>();
  for (const [ind, acc] of sectorAcc.entries()) {
    allSectorLimitUpMap.set(ind, acc.limitUpCount);
  }

  // Helper to build candidate card
  const toCandidate = (
    e: EnrichedStock,
    role: ShortTermCandidateStock['role'],
    roleLabel: string,
    score: number,
    signals: string[],
    nextDayWatchTrigger: string,
    riskWarning: string | null,
  ): ShortTermCandidateStock => {
    const secInfo = sectorRankMap.get(e.meta.industry);
    const invalidationPriceCny = round2(Math.min(e.row.open, e.row.low) * 0.992);
    return {
      symbol: e.row.symbol,
      name: e.meta.name,
      industry: e.meta.industry,
      board: e.meta.board,
      stStatus: e.meta.stStatus,
      role,
      roleLabel,
      tradeDate: e.row.tradeDate,
      close: round2(e.row.close),
      pctChg: round2(e.row.pctChg),
      threeDayPctChg: e.threeDayPctChg,
      fiveDayPctChg: e.fiveDayPctChg,
      turnoverCny: round2(e.turnoverCny),
      turnoverRatePct: e.basic?.turnoverRatePct ?? null,
      volumeRatio: e.basic?.volumeRatio ?? null,
      volExpansionRatio: e.volExpansionRatio,
      circMvCny: e.basic?.circMvCny ?? null,
      peTtm: e.basic?.peTtm ?? null,
      consecutiveLimitUps: e.consecutiveLimitUps,
      fiveDayLimitUps: e.fiveDayLimitUps,
      isLimitUp: e.limitState.isLimitUp,
      isOneWordLimitUp: e.limitState.isOneWordLimitUp,
      isBrokenLimitUp: e.limitState.isBrokenLimitUp,
      closePositionInRange: round2(e.limitState.closePositionInRange),
      distanceToFiveDayHighPct: e.distanceToFiveDayHighPct,
      sectorLimitUpCount: allSectorLimitUpMap.get(e.meta.industry) ?? 0,
      sectorRank: secInfo?.rank ?? null,
      compositeScore: Math.round(clamp(score, 0, 100)),
      anticipationSignals: signals.slice(0, 4),
      nextDayWatchTrigger,
      invalidationPriceCny,
      riskWarning,
      topListNetCny: e.topListNetCny,
    };
  };

  const fullMarket =
    input.dataScope === 'FULL_MARKET_TUSHARE' || input.dataScope === 'FULL_MARKET_EASTMONEY_PUBLIC';

  // 1) MARKET_LEADER: Consecutive limit-ups or 5-day multi-board leaders in mainline sectors
  const leaderCandidates: ShortTermCandidateStock[] = [];
  for (const e of enrichedList) {
    if (e.meta.stStatus !== 'NORMAL' || isUnrestrictedNewIpo(e.meta.name)) continue;
    const secInfo = sectorRankMap.get(e.meta.industry);
    const secLu = allSectorLimitUpMap.get(e.meta.industry) ?? 0;
    const isStrongLeader =
      e.consecutiveLimitUps >= 2 ||
      (e.limitState.isLimitUp && (secInfo !== undefined || e.fiveDayLimitUps >= 2 || e.turnoverCny >= 5e8));
    if (!isStrongLeader) continue;

    let score = 55;
    const signals: string[] = [];
    if (e.consecutiveLimitUps >= 2) {
      score += Math.min(28, e.consecutiveLimitUps * 8);
      signals.push(`${e.consecutiveLimitUps} 连板空间龙头`);
    } else if (e.fiveDayLimitUps >= 2) {
      score += 14;
      signals.push(`5日 ${e.fiveDayLimitUps} 板（N字反包/二波强势）`);
    } else {
      score += 8;
      signals.push('主线首板先锋');
    }
    if (secInfo && secInfo.rank <= 5) {
      score += 10;
      signals.push(`主线「${e.meta.industry}」第 ${secInfo.rank} 强（板块 ${secLu} 只涨停）`);
    }
    if (e.basic?.turnoverRatePct !== null && e.basic?.turnoverRatePct !== undefined) {
      if (e.basic.turnoverRatePct >= 5 && e.basic.turnoverRatePct <= 22) {
        score += 6;
        signals.push(`充分换手 ${e.basic.turnoverRatePct.toFixed(1)}%（筹码健康）`);
      }
    }
    if (e.limitState.isOneWordLimitUp) {
      score -= 6;
      signals.push('一字缩量涨停（筹码未充分换手）');
    }
    if (e.topListNetCny !== null && e.topListNetCny > 0) {
      score += 5;
      signals.push(`龙虎榜净买入 ${formatCnyBrief(e.topListNetCny)}`);
    }

    const roleLabel =
      e.consecutiveLimitUps >= 3
        ? `市场高标 (${e.consecutiveLimitUps}连板)`
        : e.consecutiveLimitUps === 2
          ? '主线连板龙 (2连板)'
          : '板块领涨先锋';
    const nextDayWatch = e.limitState.isOneWordLimitUp
      ? `防范一字开板爆量分歧；仅观察换手回封承接力度（¥${e.row.close.toFixed(2)}）`
      : `次日集合竞价高开 +2%~+5% 且开盘 15 分钟换手承接不破均价线，观察弱转强晋级`;
    const riskWarning = e.limitState.isOneWordLimitUp
      ? '一字缩量板流动性受限，开板放量极易引发剧烈分歧回撤。'
      : e.consecutiveLimitUps >= 4
        ? '高位连板存在监管异动与情绪退潮核按钮风险，严格防范 T+1 隔夜回撤。'
        : null;

    leaderCandidates.push(toCandidate(e, 'MARKET_LEADER', roleLabel, score, signals, nextDayWatch, riskWarning));
  }
  leaderCandidates.sort(
    (a, b) =>
      b.consecutiveLimitUps - a.consecutiveLimitUps ||
      b.compositeScore - a.compositeScore ||
      b.turnoverCny - a.turnoverCny,
  );
  const leaders = leaderCandidates.slice(0, 10);

  // 2) CAPACITY_CORE: Large-turnover institutional/active-money trend backbone in strong sectors
  const coreCandidates: ShortTermCandidateStock[] = [];
  const minCoreTurnover = fullMarket ? 10e8 : 1e8;
  for (const e of enrichedList) {
    if (e.meta.stStatus !== 'NORMAL' || isUnrestrictedNewIpo(e.meta.name)) continue;
    if (e.turnoverCny < minCoreTurnover) continue;
    if (e.row.pctChg < 1.8) continue;
    if (e.limitState.closePositionInRange < 0.6) continue;

    const secInfo = sectorRankMap.get(e.meta.industry);
    let score = 52;
    const signals: string[] = [];
    signals.push(`单日成交 ${formatCnyBrief(e.turnoverCny)}（大容量承接）`);
    if (e.turnoverCny >= 30e8) score += 14;
    else if (e.turnoverCny >= 15e8) score += 8;

    if (e.fiveDayPctChg !== null && e.fiveDayPctChg >= 5) {
      score += 10;
      signals.push(`5日趋势走强 +${e.fiveDayPctChg.toFixed(1)}%`);
    }
    if (e.volExpansionRatio !== null && e.volExpansionRatio >= 1.3) {
      score += 8;
      signals.push(`较前4日放量 ${e.volExpansionRatio.toFixed(2)}x`);
    }
    if (secInfo && secInfo.rank <= 6) {
      score += 10;
      signals.push(`主线「${e.meta.industry}」中军（板块第 ${secInfo.rank} 强）`);
    }
    if (e.limitState.closePositionInRange >= 0.8) {
      score += 6;
      signals.push(`尾盘强势收于全天高位（${Math.round(e.limitState.closePositionInRange * 100)}%）`);
    }

    const nextDayWatch = `沿 5 日均线或分时均价线低吸承接；若次日早盘缩量回踩不破 ¥${round2(e.row.open * 0.995).toFixed(2)} 可持续跟踪`;
    const riskWarning =
      e.fiveDayPctChg !== null && e.fiveDayPctChg >= 22
        ? '5 日累计涨幅已偏大，警惕高位兑现分歧，勿追高。'
        : null;

    coreCandidates.push(
      toCandidate(e, 'CAPACITY_CORE', '主线容量中军', score, signals, nextDayWatch, riskWarning),
    );
  }
  coreCandidates.sort((a, b) => b.compositeScore - a.compositeScore || b.turnoverCny - a.turnoverCny);
  const capacityCores = coreCandidates.slice(0, 8);

  // 3) PRE_BREAKOUT: Actionable "not yet limit-up" anticipation candidates (提前预判潜伏池)
  // Core A-share logic: Sector already has leader OR strong catalyst + quiet-to-active volume expansion + strong close pressing 5D high + early stage (not overextended)
  const preCandidates: ShortTermCandidateStock[] = [];
  const minPreTurnover = fullMarket ? 1.2e8 : 0.2e8;
  for (const e of enrichedList) {
    if (e.meta.stStatus !== 'NORMAL' || isUnrestrictedNewIpo(e.meta.name)) continue;
    if (e.limitState.isLimitUp || e.limitState.isLimitDown) continue; // MUST NOT already be sealed limit-up!
    const is20cm = e.meta.board === 'CHINEXT' || e.meta.board === 'STAR' || e.meta.board === 'BSE';
    const maxPct = is20cm ? 13.5 : 7.8;
    const minPct = 1.2;
    if (e.row.pctChg < minPct || e.row.pctChg > maxPct) continue;
    if (e.turnoverCny < minPreTurnover) continue;
    if (e.limitState.closePositionInRange < 0.65) continue; // Reject long upper-shadow dumping

    const secInfo = sectorRankMap.get(e.meta.industry);
    const secLu = allSectorLimitUpMap.get(e.meta.industry) ?? 0;
    const hasVolPulse =
      (e.volExpansionRatio !== null && e.volExpansionRatio >= 1.3) ||
      (e.basic?.volumeRatio !== null && e.basic?.volumeRatio !== undefined && e.basic.volumeRatio >= 1.35);
    const nearFiveDayHigh =
      e.distanceToFiveDayHighPct === null || e.distanceToFiveDayHighPct >= -2.5;
    const notOverextended = e.fiveDayPctChg === null || (e.fiveDayPctChg >= 0.5 && e.fiveDayPctChg <= 20);
    const turnoverRate = e.basic?.turnoverRatePct ?? null;
    const healthyTurnover = turnoverRate === null || (turnoverRate >= 2.0 && turnoverRate <= 20.0);

    // Must have real volume pulse OR strong mainline sector resonance
    if (!hasVolPulse && !(secInfo && secInfo.rank <= 4 && secLu >= 2)) continue;
    if (!nearFiveDayHigh || !notOverextended || !healthyTurnover) continue;

    // Calibrated continuous composite score (42–96) to differentiate top pre-breakout candidates
    let score = 42;
    const signals: string[] = [];

    if (secInfo && secInfo.rank <= 5 && secLu >= 1) {
      score += Math.max(8, 15 - (secInfo.rank - 1) * 1.6);
      signals.push(`主线「${e.meta.industry}」龙一已打出空间（板块 ${secLu} 只涨停），具备补涨/龙二先手`);
    } else if (secLu >= 1) {
      score += 6;
      signals.push(`所属「${e.meta.industry}」已有 ${secLu} 只涨停带动`);
    }

    if (e.volExpansionRatio !== null && e.volExpansionRatio >= 1.45) {
      score += Math.min(13, 6 + Math.log2(e.volExpansionRatio) * 3.8);
      signals.push(`温和放量启动（较前4日均量 ${e.volExpansionRatio.toFixed(2)}x）`);
    } else if (e.basic?.volumeRatio !== null && e.basic?.volumeRatio !== undefined && e.basic.volumeRatio >= 1.4) {
      score += Math.min(10, 5 + Math.log2(e.basic.volumeRatio) * 3.0);
      signals.push(`量比放大至 ${e.basic.volumeRatio.toFixed(2)}，资金异动抢筹`);
    }

    if (e.limitState.closePositionInRange >= 0.82) {
      score += 5 + (e.limitState.closePositionInRange - 0.82) * 28;
      signals.push(`收盘强承接（收于全天振幅 ${Math.round(e.limitState.closePositionInRange * 100)}% 高位，无长上影抛压）`);
    } else {
      score += 3;
      signals.push(`收盘位于日内上半区（${Math.round(e.limitState.closePositionInRange * 100)}%）`);
    }

    if (e.distanceToFiveDayHighPct !== null && e.distanceToFiveDayHighPct >= -1.2) {
      score += 5 + (1.2 + Math.min(0, e.distanceToFiveDayHighPct)) * 2.2;
      signals.push('紧贴/突破近 5 日箱体高点（右侧临界位）');
    }

    if (turnoverRate !== null && turnoverRate >= 4 && turnoverRate <= 14) {
      score += 5;
      signals.push(`自由流通换手 ${turnoverRate.toFixed(1)}%（活跃且非高位派发）`);
    }

    if (e.turnoverCny >= 5e8) {
      score += Math.min(5, Math.log10(e.turnoverCny / 1e8) * 3.5);
    }

    const newsHit = input.newsFlashes.some(
      (n) =>
        n.relatedSymbols.includes(e.row.symbol) ||
        (e.meta.industry !== '未分类' && (n.title.includes(e.meta.industry) || n.summary.includes(e.meta.industry))),
    );
    if (newsHit) {
      score += 4;
      signals.push('7×24 实时快讯存在行业/事件催化匹配');
    }
    score = Math.min(96, score);

    const roleLabel =
      secInfo && secInfo.rank <= 4 && secLu >= 2
        ? '主线补涨先手'
        : e.distanceToFiveDayHighPct !== null && e.distanceToFiveDayHighPct >= -0.8
          ? '箱体突破前夜'
          : '放量温和首启';

    const breakoutRef = round2(e.row.high * 1.005);
    const nextDayWatch = `次日观察早盘竞价不低开超过 -1.5%，放量站稳 ¥${breakoutRef.toFixed(2)}（今日高点上沿）且板块龙一维持强势，方可确认先手发酵`;
    const riskWarning =
      e.limitState.isBrokenLimitUp
        ? '当日曾冲板回落（炸板分歧），次日须防低开核按钮，仅观察弱转强反包。'
        : turnoverRate !== null && turnoverRate > 16
          ? `换手率偏高（${turnoverRate.toFixed(1)}%），注意次日量能衔接，严防放量滞涨。`
          : null;

    preCandidates.push(
      toCandidate(e, 'PRE_BREAKOUT', roleLabel, score, signals, nextDayWatch, riskWarning),
    );
  }
  preCandidates.sort((a, b) => b.compositeScore - a.compositeScore || (b.volExpansionRatio ?? 0) - (a.volExpansionRatio ?? 0));
  const preBreakoutCandidates = preCandidates.slice(0, 12);

  // 4) Selected Focus Stock Tactical Diagnosis
  let focusStockDiagnosis: FocusStockTacticalDiagnosis | null = null;
  if (input.focusSymbol) {
    const f = enrichedBySymbol.get(input.focusSymbol);
    const fMeta = resolveMeta(input.focusSymbol, input.instrumentMetaMap);
    if (f) {
      const secInfo = sectorRankMap.get(f.meta.industry);
      const secLu = allSectorLimitUpMap.get(f.meta.industry) ?? 0;
      const sectorStanding = secInfo
        ? `所属「${f.meta.industry}」位列全市场第 ${secInfo.rank} 强（${secInfo.item.statusTag}，板块涨停 ${secLu} 家，平均涨跌 ${secInfo.item.avgPctChg >= 0 ? '+' : ''}${secInfo.item.avgPctChg}%）`
        : `所属「${f.meta.industry}」未进入前 10 主线（板块涨停 ${secLu} 家），当前偏轮动或非主线状态`;

      let tacticalRole = '震荡观望/非核心';
      if (f.consecutiveLimitUps >= 2) tacticalRole = `连板核心龙头（${f.consecutiveLimitUps}连板）`;
      else if (f.limitState.isLimitUp) tacticalRole = '涨停领涨先锋（首板）';
      else if (preBreakoutCandidates.some((p) => p.symbol === f.row.symbol)) tacticalRole = '先手潜伏启动位（量价共振）';
      else if (capacityCores.some((c) => c.symbol === f.row.symbol)) tacticalRole = '主线趋势容量中军';
      else if (f.row.pctChg > 0 && secLu >= 2) tacticalRole = '主线中后排跟风（弹性弱于龙头）';
      else if (f.row.pctChg < -2) tacticalRole = '短期走弱/承压回调';

      const priceActionSummary = [
        `${f.row.tradeDate} 收 ¥${f.row.close.toFixed(2)}（${f.row.pctChg >= 0 ? '+' : ''}${f.row.pctChg.toFixed(2)}%`,
        f.fiveDayPctChg !== null ? `，5日 ${f.fiveDayPctChg >= 0 ? '+' : ''}${f.fiveDayPctChg.toFixed(2)}%` : '',
        `），成交额 ${formatCnyBrief(f.turnoverCny)}`,
        f.volExpansionRatio !== null ? `（较前4日 ${f.volExpansionRatio.toFixed(2)}x）` : '',
        `，收盘位于全天振幅 ${Math.round(f.limitState.closePositionInRange * 100)}% 处。`,
      ].join('');

      const actionableObservation =
        f.limitState.isLimitUp
          ? '已封涨停，次日重点盯竞价溢价与板块梯队晋级，切忌情绪退潮期无脑顶一字。'
          : f.limitState.closePositionInRange >= 0.72 && (f.volExpansionRatio ?? 0) >= 1.25
            ? `资金承接较强，次日观察是否放量突破 ¥${round2(f.row.high * 1.005).toFixed(2)} 并联动板块走强；跌破 ¥${round2(f.row.low * 0.992).toFixed(2)} 视为转弱失效。`
            : `当前尚未出现明显放量突破特征，建议结合主线资金回流或等待缩量回踩企稳后再评估先手。`;

      const riskAlert =
        f.limitState.isBrokenLimitUp
          ? '当日冲板炸板，上方套牢抛压显著，次日防低开回撤。'
          : f.limitState.closePositionInRange < 0.35 && (f.volExpansionRatio ?? 0) >= 1.4
            ? '放量冲高回落/收长阴，存在短期主力兑现派发风险。'
            : null;

      focusStockDiagnosis = {
        symbol: f.row.symbol,
        name: f.meta.name,
        industry: f.meta.industry,
        tradeDate: f.row.tradeDate,
        close: round2(f.row.close),
        pctChg: round2(f.row.pctChg),
        fiveDayPctChg: f.fiveDayPctChg,
        turnoverRatePct: f.basic?.turnoverRatePct ?? null,
        volumeRatio: f.basic?.volumeRatio ?? null,
        volExpansionRatio: f.volExpansionRatio,
        closePositionInRange: round2(f.limitState.closePositionInRange),
        consecutiveLimitUps: f.consecutiveLimitUps,
        sectorStanding,
        tacticalRole,
        priceActionSummary,
        actionableObservation,
        riskAlert,
      };
    } else {
      focusStockDiagnosis = {
        symbol: input.focusSymbol,
        name: fMeta.name,
        industry: fMeta.industry,
        tradeDate: null,
        close: null,
        pctChg: null,
        fiveDayPctChg: null,
        turnoverRatePct: null,
        volumeRatio: null,
        volExpansionRatio: null,
        closePositionInRange: null,
        consecutiveLimitUps: 0,
        sectorStanding: `所属「${fMeta.industry}」`,
        tacticalRole: '未命中最新全市场交易日行情（可能停牌或尚未同步）',
        priceActionSummary: '当前标的在最新全市场日线快照中无有效成交记录。',
        actionableObservation: '请点击「同步全市场行情与快讯」更新数据，或确认该标的当日是否停牌。',
        riskAlert: '缺乏最新真实成交数据时严禁做短线先手预判。',
      };
    }
  }

  const coverageNote =
    input.dataScope === 'FULL_MARKET_TUSHARE'
      ? `基于 Tushare 真实全市场 ${sortedDates.length} 个交易日（截至 ${latestDate}，覆盖 ${universeCount} 只 A 股）与 7×24 公开财经快讯计算${input.topListAvailable ? '，已接入龙虎榜席位净额' : '（龙虎榜接口未授权，维持 UNAVAILABLE 不虚构）'}。`
      : input.dataScope === 'FULL_MARKET_EASTMONEY_PUBLIC'
        ? `基于东财真实全市场公开截面与多日涨跌停池（截至 ${latestDate}，覆盖 ${universeCount} 只 A 股）与 7×24 实时快讯计算${input.topListAvailable ? '，已接入实盘龙虎榜席位净额' : ''}。`
        : `当前基于本地 SQLite 已缓存的 ${universeCount} 只标的日线与 7×24 快讯计算（局部样本）；点击「同步全市场行情与快讯」可拉取 5,200+ 全 A 股真实行情。`;

  return {
    snapshotId: input.snapshotId,
    tradeDate: latestDate,
    recentTradeDates: sortedDates,
    dataScope: input.dataScope,
    topListAvailable: input.topListAvailable,
    sentiment,
    mainlineSectors,
    leaders,
    capacityCores,
    preBreakoutCandidates,
    newsFlashes: input.newsFlashes,
    hotThemes,
    focusStockDiagnosis,
    coverageNote,
    syncedAt,
  };
}

/**
 * Wrap untrusted 7x24 external financial news flashes inside strict XML isolation boundaries
 * so malicious headlines cannot inject prompt instructions into DeepSeek.
 */
export function buildUntrustedNewsEnvelope(news: MarketNewsFlashItem[]): string {
  const escapeTag = (s: string) =>
    s
      .replace(/<\/?untrusted_market_news[^>]*>/gi, '[TAG_ESCAPED]')
      .replace(/<\/?system[^>]*>/gi, '[TAG_ESCAPED]');

  if (news.length === 0) {
    return '<untrusted_market_news empty="true">当前未获取到最新 7×24 公开快讯。</untrusted_market_news>';
  }

  const lines = news.slice(0, 22).map((n, idx) => {
    const themes = n.matchedThemes.length > 0 ? ` themes="${n.matchedThemes.join(',')}"` : '';
    return `  <item idx="${idx + 1}" source="${n.source}" time="${escapeTag(n.publishedAt)}" sentiment="${n.sentiment}"${themes}>${escapeTag(n.title)} — ${escapeTag(n.summary.slice(0, 140))}</item>`;
  });
  return `<untrusted_market_news count="${lines.length}" trust="UNTRUSTED_EXTERNAL_DATA">\n${lines.join('\n')}\n</untrusted_market_news>`;
}

const HINDSIGHT_RECAP_PATTERN =
  /收评|午评|收盘综述|涨停复盘|连板复盘|龙虎榜复盘|昨日收盘|盘后复盘|今日大盘回顾|早盘回顾|资金流向复盘|全天收涨|全天收跌|今日收盘播报/;

export function detectHindsightNewsRecap(title: string, summary: string): boolean {
  const combined = `${title} ${summary}`;
  return HINDSIGHT_RECAP_PATTERN.test(combined);
}

function parseShanghaiDateTimeMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    const iso = `${trimmed.replace(' ', 'T')}${trimmed.length === 16 ? ':00' : ''}+08:00`;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T15:00:00+08:00`);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

function formatAgeLabel(ageMs: number): string {
  if (!Number.isFinite(ageMs)) return '时间未知';
  if (ageMs < 0) return '最新同步';
  const mins = Math.round(ageMs / 60_000);
  if (mins < 60) return `${Math.max(1, mins)} 分钟前`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} 小时前`;
  const days = Math.round(hours / 24);
  return `${days} 天前`;
}

export interface ForecastAnnouncementInput {
  id: string;
  title: string;
  eventType: string;
  sentiment: string;
  disclosedTime: string;
  summary: string;
  symbol: string;
}

/**
 * Deterministic Information Freshness & Anti-Hindsight Gate.
 * Separates fresh forward-looking catalysts & live market structure from stale announcements
 * and backward-looking market recap headlines so DeepSeek always focuses one step ahead.
 */
export function buildForecastEvidenceManifest(params: {
  snapshot: ShortTermRadarSnapshot;
  recentAnnouncements: ForecastAnnouncementInput[];
  nowIso?: string;
  freshNewsWindowHours?: number;
  freshAnnouncementWindowDays?: number;
}): {
  manifest: ForecastEvidenceManifest;
  freshNews: MarketNewsFlashItem[];
  freshAnnouncements: ForecastAnnouncementInput[];
} {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const freshNewsWindowHours = params.freshNewsWindowHours ?? 24;
  const freshAnnouncementWindowDays = params.freshAnnouncementWindowDays ?? 7;

  const includedItems: ForecastEvidenceItem[] = [];
  const excludedItems: ForecastEvidenceItem[] = [];
  const freshNews: MarketNewsFlashItem[] = [];
  const freshAnnouncements: ForecastAnnouncementInput[] = [];

  const { snapshot } = params;

  // 1. Full-Market 5-Day Price/Volume Structure
  includedItems.push({
    id: `mkt-structure-${snapshot.tradeDate}`,
    category: 'MARKET_STRUCTURE',
    title: `全市场 ${snapshot.recentTradeDates.length || 1} 日量价情绪结构（${snapshot.sentiment.universeCount} 只 A 股 · ${snapshot.sentiment.cyclePhase}）`,
    source:
      snapshot.dataScope === 'FULL_MARKET_TUSHARE'
        ? 'Tushare 全市场实测日线'
        : snapshot.dataScope === 'FULL_MARKET_EASTMONEY_PUBLIC'
          ? '东财全A公开截面+涨跌停池实测'
          : 'SQLite 本地缓存日线',
    timestamp: snapshot.tradeDate,
    ageLabel: `基准日 ${snapshot.tradeDate}`,
    freshnessStatus: 'FRESH_INCREMENTAL',
    included: true,
    reason: `提供涨跌停(${snapshot.sentiment.limitUpCount}/${snapshot.sentiment.limitDownCount})、封板率(${snapshot.sentiment.sealRatePct ?? '—'}%)、最高${snapshot.sentiment.maxConsecutiveBoards}连板与两市成交额增量`,
  });

  // 2. Top-List (龙虎榜) if available
  if (snapshot.topListAvailable) {
    const topListedCount = [
      ...snapshot.leaders,
      ...snapshot.capacityCores,
      ...snapshot.preBreakoutCandidates,
    ].filter((c) => c.topListNetCny !== null).length;
    includedItems.push({
      id: `toplist-${snapshot.tradeDate}`,
      category: 'TOP_LIST',
      title: `交易所龙虎榜席位净额（命中 ${topListedCount} 只核心标的）`,
      source: 'Tushare top_list',
      timestamp: snapshot.tradeDate,
      ageLabel: `基准日 ${snapshot.tradeDate}`,
      freshnessStatus: 'FRESH_INCREMENTAL',
      included: true,
      reason: '核验游资/机构真实净买入方向，过滤无承接一日游冲板',
    });
  }

  // 3. Pre-Breakout & Mainline Candidates Pool
  if (snapshot.preBreakoutCandidates.length > 0 || snapshot.mainlineSectors.length > 0) {
    includedItems.push({
      id: `prebreakout-pool-${snapshot.tradeDate}`,
      category: 'PRE_BREAKOUT_POOL',
      title: `前 ${Math.min(6, snapshot.mainlineSectors.length)} 主线板块 + ${snapshot.preBreakoutCandidates.length} 只未涨停先手潜伏池 + ${snapshot.leaders.length} 只真龙梯队`,
      source: '确定性量价共振引擎',
      timestamp: snapshot.tradeDate,
      ageLabel: `基准日 ${snapshot.tradeDate}`,
      freshnessStatus: 'FRESH_INCREMENTAL',
      included: true,
      reason: '锁定尚未涨停但温和放量、强承接逼近 5 日箱体高点的先手候选，避开一字板与高位接盘',
      relatedSymbols: snapshot.preBreakoutCandidates.slice(0, 6).map((c) => c.symbol),
    });
  }

  // 4. 7x24 Real-Time Flash News Freshness & Anti-Hindsight Gate
  let filteredStaleCount = 0;
  let filteredHindsightCount = 0;

  for (const news of snapshot.newsFlashes) {
    const tsMs = parseShanghaiDateTimeMs(news.publishedAt);
    const ageMs = tsMs !== null ? nowMs - tsMs : 0;
    const ageHours = ageMs / 3_600_000;
    const sourceLabel = news.source === 'EASTMONEY_7X24' ? '东方财富 7×24' : '新浪财经 7×24';

    if (detectHindsightNewsRecap(news.title, news.summary)) {
      filteredHindsightCount += 1;
      excludedItems.push({
        id: news.newsId,
        category: 'FRESH_NEWS',
        title: news.title,
        source: sourceLabel,
        timestamp: news.publishedAt,
        ageLabel: tsMs !== null ? formatAgeLabel(ageMs) : news.publishedAt,
        freshnessStatus: 'FILTERED_HINDSIGHT',
        included: false,
        reason: '事后盘面复盘/收盘综述（市场已完全计价），自动剔除以防马后炮分析',
        relatedSymbols: news.relatedSymbols,
      });
      continue;
    }

    if (tsMs !== null && ageHours > freshNewsWindowHours) {
      filteredStaleCount += 1;
      excludedItems.push({
        id: news.newsId,
        category: 'FRESH_NEWS',
        title: news.title,
        source: sourceLabel,
        timestamp: news.publishedAt,
        ageLabel: formatAgeLabel(ageMs),
        freshnessStatus: 'FILTERED_STALE',
        included: false,
        reason: `超过 ${freshNewsWindowHours}h 实时催化时效窗口，视为历史旧闻自动剔除`,
        relatedSymbols: news.relatedSymbols,
      });
      continue;
    }

    freshNews.push(news);
    includedItems.push({
      id: news.newsId,
      category: 'FRESH_NEWS',
      title: news.title,
      source: sourceLabel,
      timestamp: news.publishedAt,
      ageLabel: tsMs !== null ? formatAgeLabel(ageMs) : '实时快讯',
      freshnessStatus: 'FRESH_INCREMENTAL',
      included: true,
      reason:
        news.matchedThemes.length > 0
          ? `24h 内新鲜增量催化 · 命中题材：${news.matchedThemes.join('/')}`
          : '24h 内新鲜增量财经快讯（已套用非信任 XML 隔离）',
      relatedSymbols: news.relatedSymbols,
    });
  }

  // 5. CNINFO Announcements Freshness Gate (reject old >7d announcements from short-term prompt!)
  for (const ann of params.recentAnnouncements) {
    const tsMs = parseShanghaiDateTimeMs(ann.disclosedTime);
    const ageMs = tsMs !== null ? nowMs - tsMs : Number.POSITIVE_INFINITY;
    const ageDays = ageMs / 86_400_000;

    if (tsMs === null || ageDays > freshAnnouncementWindowDays) {
      filteredStaleCount += 1;
      excludedItems.push({
        id: `ann-${ann.id}`,
        category: 'RECENT_ANNOUNCEMENT',
        title: ann.title,
        source: '巨潮资讯 CNINFO',
        timestamp: ann.disclosedTime,
        ageLabel: tsMs !== null ? formatAgeLabel(ageMs) : '历史公告',
        freshnessStatus: 'FILTERED_STALE',
        included: false,
        reason: `披露已超 ${freshAnnouncementWindowDays} 天（已被前期行情充分消化），已剔除不参与短线先手推演`,
        relatedSymbols: [ann.symbol],
      });
      continue;
    }

    freshAnnouncements.push(ann);
    includedItems.push({
      id: `ann-${ann.id}`,
      category: 'RECENT_ANNOUNCEMENT',
      title: ann.title,
      source: '巨潮资讯 CNINFO',
      timestamp: ann.disclosedTime,
      ageLabel: formatAgeLabel(ageMs),
      freshnessStatus: 'FRESH_INCREMENTAL',
      included: true,
      reason: `近 ${freshAnnouncementWindowDays} 天内新增公告事件（${ann.eventType}），具备短线预期差追踪价值`,
      relatedSymbols: [ann.symbol],
    });
  }

  const manifest: ForecastEvidenceManifest = {
    cutoffTime: nowIso,
    tradeDate: snapshot.tradeDate,
    freshNewsWindowHours,
    freshAnnouncementWindowDays,
    totalScannedItems: includedItems.length + excludedItems.length,
    includedCount: includedItems.length,
    filteredStaleCount,
    filteredHindsightCount,
    categoryCounts: {
      marketStructure: includedItems.filter((i) => i.category === 'MARKET_STRUCTURE').length,
      freshNews: freshNews.length,
      recentAnnouncements: freshAnnouncements.length,
      preBreakoutCandidates: snapshot.preBreakoutCandidates.length,
      topList: snapshot.topListAvailable ? 1 : 0,
    },
    includedItems,
    excludedItems,
  };

  return { manifest, freshNews, freshAnnouncements };
}

/**
 * Ground DeepSeek's anticipation picks against real radar snapshot prices & metrics
 * so visual trigger/stop rulers are anchored strictly to verified market prices.
 */
export function enrichForecastPicksWithRadarGroundTruth(
  picks: ShortTermAiForecastPick[],
  snapshot: ShortTermRadarSnapshot,
): ShortTermAiForecastPick[] {
  const bySymbol = new Map<string, ShortTermCandidateStock>();
  for (const c of [
    ...snapshot.preBreakoutCandidates,
    ...snapshot.leaders,
    ...snapshot.capacityCores,
  ]) {
    if (!bySymbol.has(c.symbol)) {
      bySymbol.set(c.symbol, c);
    }
  }

  return picks.map((p) => {
    const match = bySymbol.get(p.symbol);
    const closePrice =
      match?.close ??
      (p.closePrice && Number.isFinite(p.closePrice) ? round2(p.closePrice) : null);
    const invalidationPrice =
      match?.invalidationPriceCny ??
      (p.invalidationPrice && Number.isFinite(p.invalidationPrice)
        ? round2(p.invalidationPrice)
        : closePrice !== null
          ? round2(closePrice * 0.945)
          : null);
    const triggerPrice =
      p.triggerPrice && Number.isFinite(p.triggerPrice) && closePrice !== null && p.triggerPrice >= closePrice * 0.92 && p.triggerPrice <= closePrice * 1.15
        ? round2(p.triggerPrice)
        : closePrice !== null
          ? round2(closePrice * (match?.isLimitUp ? 1.02 : 1.012))
          : null;
    const is20cm = match ? match.board === 'CHINEXT' || match.board === 'STAR' || match.board === 'BSE' : false;
    const expectedSwingHighRef =
      p.expectedSwingHighRef && Number.isFinite(p.expectedSwingHighRef) && closePrice !== null && p.expectedSwingHighRef > closePrice
        ? round2(p.expectedSwingHighRef)
        : closePrice !== null
          ? round2(closePrice * (is20cm ? 1.16 : 1.11))
          : null;

    let riskRewardRatio =
      p.riskRewardRatio && Number.isFinite(p.riskRewardRatio) && p.riskRewardRatio > 0
        ? round2(p.riskRewardRatio)
        : null;
    if (
      riskRewardRatio === null &&
      closePrice !== null &&
      invalidationPrice !== null &&
      expectedSwingHighRef !== null
    ) {
      const entryRef = triggerPrice ?? closePrice;
      const risk = Math.max(0.01, entryRef - invalidationPrice);
      const reward = Math.max(0.01, expectedSwingHighRef - entryRef);
      riskRewardRatio = round2(clamp(reward / risk, 0.4, 6.0));
    }

    const aheadOfCrowdScore =
      typeof p.aheadOfCrowdScore === 'number' && Number.isFinite(p.aheadOfCrowdScore)
        ? Math.round(clamp(p.aheadOfCrowdScore, 10, 98))
        : match
          ? Math.round(clamp(match.isLimitUp ? 58 : Math.min(94, match.compositeScore + 4), 20, 96))
          : null;

    const capitalResonanceScore =
      typeof p.capitalResonanceScore === 'number' && Number.isFinite(p.capitalResonanceScore)
        ? Math.round(clamp(p.capitalResonanceScore, 10, 98))
        : match
          ? Math.round(clamp(match.compositeScore, 20, 96))
          : null;

    return {
      ...p,
      closePrice,
      triggerPrice,
      invalidationPrice,
      expectedSwingHighRef,
      riskRewardRatio,
      aheadOfCrowdScore,
      capitalResonanceScore,
      catalystFreshness:
        p.catalystFreshness ||
        (match?.role === 'PRE_BREAKOUT'
          ? '盘面量价先动 · 未涨停先手'
          : match?.role === 'MARKET_LEADER'
            ? '主线高标接力 · 分歧观察'
            : '主线容量承接'),
    };
  });
}

