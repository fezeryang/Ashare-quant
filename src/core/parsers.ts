import type { AnnouncementItem, DailyBar, MarketSnapshot } from '../domain/types.ts';

function toNullableNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Tencent (`qt.gtimg.cn` and `web.ifzq.gtimg.cn`) reports STAR Market (科创板 688xxx/689xxx)
 * volume in raw SHARES (股), whereas Main/ChiNext/BSE report volume in LOTS (手 = 100 shares).
 */
export function isTencentShareVolumeSymbol(symbolOrPrefixed: string): boolean {
  const s = symbolOrPrefixed.trim().toUpperCase();
  return /^(SH)?68[89]\d{3}(\.SH)?$/.test(s);
}

/**
 * Parse Tencent real-time snapshot line:
 * v_sh600519="1~贵州茅台~600519~1532.88~1513.00~1518.00~43230~..."
 */
export function parseTencentQuote(
  rawText: string,
  symbol: string,
  receivedTime: string,
  latencyMs: number,
): MarketSnapshot | null {
  const match = /="([^"]+)"/.exec(rawText);
  if (!match) return null;
  const parts = match[1].split('~');
  if (parts.length < 38) return null;

  const lastPrice = toNullableNumber(parts[3]);
  const prevClose = toNullableNumber(parts[4]);
  const openPrice = toNullableNumber(parts[5]);
  const rawVol = toNullableNumber(parts[6]);
  const volumeLots =
    rawVol !== null
      ? isTencentShareVolumeSymbol(symbol)
        ? Math.round(rawVol / 100)
        : rawVol
      : null;
  const bid1 = toNullableNumber(parts[9]);
  const ask1 = toNullableNumber(parts[19]);
  const rawTime = parts[30] || '';
  const changePct = toNullableNumber(parts[32]);
  const highPrice = toNullableNumber(parts[33]);
  const lowPrice = toNullableNumber(parts[34]);
  const turnoverWan = toNullableNumber(parts[37]);

  const formattedEventTime =
    rawTime.length === 14
      ? `${rawTime.slice(0, 4)}-${rawTime.slice(4, 6)}-${rawTime.slice(6, 8)} ${rawTime.slice(8, 10)}:${rawTime.slice(10, 12)}:${rawTime.slice(12, 14)} Asia/Shanghai`
      : rawTime || receivedTime;

  return {
    symbol,
    name: parts[1] || symbol,
    source: '腾讯行情快照 (qt.gtimg.cn)',
    origin: 'REAL_PUBLIC_PROBE',
    lastPrice,
    prevClose,
    openPrice,
    highPrice,
    lowPrice,
    changePct,
    volumeLots,
    turnoverCny: turnoverWan !== null ? Math.round(turnoverWan * 10000) : null,
    eventTime: formattedEventTime,
    receivedTime,
    latencyMs,
    bid1,
    ask1,
  };
}

/**
 * Parse Sina real-time snapshot line:
 * var hq_str_sh600519="贵州茅台,1518.000,1513.000,1532.880,1532.880,1507.500,..."
 */
export function parseSinaQuote(
  rawText: string,
  symbol: string,
  receivedTime: string,
  latencyMs: number,
): MarketSnapshot | null {
  const match = /="([^"]+)"/.exec(rawText);
  if (!match) return null;
  const parts = match[1].split(',');
  if (parts.length < 32) return null;

  const openPrice = toNullableNumber(parts[1]);
  const prevClose = toNullableNumber(parts[2]);
  const lastPrice = toNullableNumber(parts[3]);
  const highPrice = toNullableNumber(parts[4]);
  const lowPrice = toNullableNumber(parts[5]);
  const bid1 = toNullableNumber(parts[6]);
  const ask1 = toNullableNumber(parts[7]);
  const volumeShares = toNullableNumber(parts[8]);
  const turnoverCny = toNullableNumber(parts[9]);
  const datePart = parts[30] || '';
  const timePart = parts[31] || '';

  const changePct =
    lastPrice !== null && prevClose !== null && prevClose > 0
      ? Number((((lastPrice - prevClose) / prevClose) * 100).toFixed(2))
      : null;

  return {
    symbol,
    name: parts[0] || symbol,
    source: '新浪财经快照 (hq.sinajs.cn)',
    origin: 'REAL_PUBLIC_PROBE',
    lastPrice,
    prevClose,
    openPrice,
    highPrice,
    lowPrice,
    changePct,
    volumeLots: volumeShares !== null ? Math.round(volumeShares / 100) : null,
    turnoverCny,
    eventTime: datePart && timePart ? `${datePart} ${timePart} Asia/Shanghai` : receivedTime,
    receivedTime,
    latencyMs,
    bid1,
    ask1,
  };
}

/**
 * Parse Eastmoney push2 single-stock quote JSON.
 * Fields f43, f44, f45, f46, f60, f170 are scaled by 100.
 */
export function parseEastmoneyQuote(
  json: unknown,
  symbol: string,
  receivedTime: string,
  latencyMs: number,
): MarketSnapshot | null {
  if (!json || typeof json !== 'object') return null;
  const data = (json as { data?: Record<string, unknown> }).data;
  if (!data || typeof data !== 'object') return null;

  const scalePrice = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? Number((v / 100).toFixed(2)) : null;

  return {
    symbol,
    name: typeof data.f58 === 'string' ? data.f58 : symbol,
    source: '东方财富单股快照 (push2.eastmoney.com)',
    origin: 'REAL_PUBLIC_PROBE',
    lastPrice: scalePrice(data.f43),
    highPrice: scalePrice(data.f44),
    lowPrice: scalePrice(data.f45),
    openPrice: scalePrice(data.f46),
    prevClose: scalePrice(data.f60),
    changePct: scalePrice(data.f170),
    volumeLots: typeof data.f47 === 'number' ? data.f47 : null,
    turnoverCny: typeof data.f48 === 'number' ? data.f48 : null,
    eventTime: receivedTime,
    receivedTime,
    latencyMs,
  };
}

/**
 * Parse Tencent K-line JSON (`qfqday`/`day`, `qfqweek`/`week`, `qfqmonth`/`month`).
 */
export function parseTencentDailyKline(
  json: unknown,
  prefixedSymbol: string,
  timeframe: 'day' | 'week' | 'month' = 'day',
  preferredAdjustment: 'QFQ' | 'NONE' = 'QFQ',
): DailyBar[] {
  if (!json || typeof json !== 'object') return [];
  const root = (json as { data?: Record<string, Record<string, unknown>> }).data;
  if (!root || !root[prefixedSymbol]) return [];

  const stockNode = root[prefixedSymbol];
  const qfqKey = `qfq${timeframe}`;
  const rawBars = (
    preferredAdjustment === 'QFQ'
      ? stockNode[qfqKey] || stockNode[timeframe]
      : stockNode[timeframe]
  ) as unknown;
  if (!Array.isArray(rawBars)) return [];

  const usedQfq = preferredAdjustment === 'QFQ' && Boolean(stockNode[qfqKey]);
  const divideSharesToLots = isTencentShareVolumeSymbol(prefixedSymbol);
  const bars: DailyBar[] = [];
  for (const row of rawBars) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const date = String(row[0]);
    const open = Number(row[1]);
    const close = Number(row[2]);
    const high = Number(row[3]);
    const low = Number(row[4]);
    const rawVol = Number(row[5]);
    if ([open, close, high, low, rawVol].some((n) => !Number.isFinite(n))) {
      continue;
    }
    const volumeLots = divideSharesToLots ? Math.round(rawVol / 100) : rawVol;
    bars.push({
      date,
      open,
      close,
      high,
      low,
      volumeLots,
      adjustment: usedQfq ? 'QFQ' : 'NONE',
      origin: 'REAL_PUBLIC_PROBE',
      source: usedQfq
        ? '腾讯前复权 K 线 (web.ifzq.gtimg.cn)'
        : '腾讯不复权 K 线 (web.ifzq.gtimg.cn)',
    });
  }
  return bars;
}

/**
 * Parse Sina Finance daily K-line JSON array (`CN_MarketData.getKLineData`).
 * Used as a real public fallback for indices like 北证50 (bj899050) where Tencent fqkline returns empty.
 */
export function parseSinaDailyKline(rawJson: unknown): DailyBar[] {
  if (!Array.isArray(rawJson)) return [];
  const bars: DailyBar[] = [];
  for (const item of rawJson) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const date = String(r.day ?? '').trim().slice(0, 10);
    const open = Number(r.open);
    const high = Number(r.high);
    const low = Number(r.low);
    const close = Number(r.close);
    const rawVolShares = Number(r.volume);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || [open, high, low, close].some((n) => !Number.isFinite(n) || n <= 0)) {
      continue;
    }
    const volumeLots = Number.isFinite(rawVolShares) && rawVolShares >= 0 ? Math.round(rawVolShares / 100) : 0;
    bars.push({
      date,
      open,
      close,
      high,
      low,
      volumeLots,
      adjustment: 'NONE',
      origin: 'REAL_PUBLIC_PROBE',
      source: '新浪日线 K 线 (money.finance.sina.com.cn)',
    });
  }
  return bars;
}

/**
 * Parse CNINFO announcement query JSON response.
 */
export function parseCninfoAnnouncements(json: unknown, receivedTime: string): AnnouncementItem[] {
  if (!json || typeof json !== 'object') return [];
  const list = (json as { announcements?: unknown[] }).announcements;
  if (!Array.isArray(list)) return [];

  const items: AnnouncementItem[] = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const title = typeof r.announcementTitle === 'string' ? r.announcementTitle.replace(/<[^>]+>/g, '') : '';
    const secCode = typeof r.secCode === 'string' ? r.secCode : '';
    const secName = typeof r.secName === 'string' ? r.secName : '';
    const adjunctUrl = typeof r.adjunctUrl === 'string' ? `https://static.cninfo.com.cn/${r.adjunctUrl}` : '';
    const ts = typeof r.announcementTime === 'number' ? r.announcementTime : NaN;
    const disclosedTime = Number.isFinite(ts)
      ? new Date(ts).toISOString()
      : receivedTime;

    items.push({
      announcementId: String(r.announcementId || `${secCode}-${disclosedTime}-${title.slice(0, 12)}`),
      secCode,
      secName,
      title,
      disclosedTime,
      receivedTime,
      adjunctUrl,
      source: 'CNINFO',
      origin: 'REAL_PUBLIC_PROBE',
    });
  }
  return items;
}

export interface SmartboxMatchItem {
  symbol: string;
  code: string;
  exchange: 'SH' | 'SZ' | 'BJ';
  name: string;
  pinyin: string;
  typeTag: string;
}

function decodeUnicodeEscapes(input: string): string {
  return input.replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

/**
 * Parse Tencent Smartbox response (`v_hint="sh~600519~\u8d35\u5dde\u8305\u53f0~gzmt~GP-A^..."`)
 * Filtered strictly to listed China A-share equities & core mainland benchmarks.
 */
export function parseTencentSmartbox(rawText: string): SmartboxMatchItem[] {
  const match = /v_hint="([^"]*)"/.exec(rawText);
  if (!match || !match[1] || match[1] === 'N') return [];

  const decoded = decodeUnicodeEscapes(match[1]);
  const rows = decoded.split('^');
  const results: SmartboxMatchItem[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const parts = row.split('~');
    if (parts.length < 5) continue;
    const market = parts[0].trim().toLowerCase();
    const code = parts[1].trim();
    const name = parts[2].trim();
    const pinyin = parts[3].trim().toLowerCase();
    const typeTag = parts[4].trim().toUpperCase();

    if ((market !== 'sh' && market !== 'sz' && market !== 'bj') || !/^\d{6}$/.test(code)) {
      continue;
    }
    // Include A-share stocks (GP-A, GP-A-KCB, GP-A-CYB, etc.) and mainland indices (ZS)
    if (!typeTag.startsWith('GP-A') && typeTag !== 'ZS') {
      continue;
    }

    const exchange = market.toUpperCase() as 'SH' | 'SZ' | 'BJ';
    const symbol = `${code}.${exchange}`;
    if (seen.has(symbol)) continue;
    seen.add(symbol);

    results.push({
      symbol,
      code,
      exchange,
      name: name || symbol,
      pinyin,
      typeTag,
    });
  }

  return results;
}
