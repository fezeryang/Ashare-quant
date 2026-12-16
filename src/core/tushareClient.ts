import { parseAShareSymbol } from './ashareRules.ts';
import type {
  AShareBoard,
  AShareExchange,
  AdjustmentType,
  DailyBar,
  StockDailyBasicMetrics,
} from '../domain/types.ts';

export const DEFAULT_TUSHARE_PROXY_URL = 'https://tus.sxdata.top/tu_share/';
export const DEFAULT_TUSHARE_MAX_RPM = 80;
export const DEFAULT_TUSHARE_MAX_RETRIES = 4; // 3-5 retries recommended by proxy provider
export const DEFAULT_TUSHARE_RETRY_DELAY_MS = 30_000; // 30s interval recommended by proxy provider

export interface TushareTableResponse {
  request_id?: string;
  code: number;
  msg: string | null;
  data: {
    fields: string[];
    items: unknown[][];
    has_more?: boolean;
  } | null;
}

export interface TushareStockBasicRow {
  pinyin?: string;
  symbol: string;
  code: string;
  exchange: AShareExchange;
  board: AShareBoard;
  name: string;
  industry: string;
  area: string;
  market: string;
  listDate: string;
}

export interface TushareTradeCalRow {
  exchange: string;
  calDate: string; // YYYY-MM-DD
  isOpen: boolean;
  pretradeDate: string | null;
}

export interface TushareTelemetrySnapshot {
  requestsInLastMinute: number;
  maxRequestsPerMinute: number;
  totalRequests: number;
  totalRetries: number;
  lastSuccessAt: string | null;
  lastError: string | null;
}

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function assertSafeTushareUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('无效的 Tushare 中转地址');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Tushare 中转地址禁止携带认证信息或查询参数');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Tushare 中转地址仅支持 http 或 https 协议: ${parsed.protocol}`);
  }
  if (isBlockedPrivateHost(parsed.hostname)) {
    throw new Error(`禁止访问本地回环或内网地址: ${parsed.hostname}`);
  }
  return parsed.toString();
}

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Sliding-window rate limiter enforcing <= maxPerMinute calls in any 60s window.
 */
export class SlidingWindowRateLimiter {
  private readonly timestamps: number[] = [];
  private queue: Promise<void> = Promise.resolve();
  private readonly maxPerMinute: number;
  private readonly windowMs: number;
  private readonly nowFn: () => number;
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(options?: {
    maxPerMinute?: number;
    windowMs?: number;
    nowFn?: () => number;
    sleepFn?: (ms: number) => Promise<void>;
  }) {
    this.maxPerMinute = Math.max(1, Math.min(100, options?.maxPerMinute ?? DEFAULT_TUSHARE_MAX_RPM));
    this.windowMs = options?.windowMs ?? 60_000;
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.sleepFn = options?.sleepFn ?? defaultSleep;
  }

  getMaxPerMinute(): number {
    return this.maxPerMinute;
  }

  getRequestsInWindow(): number {
    const cutoff = this.nowFn() - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
      this.timestamps.shift();
    }
    return this.timestamps.length;
  }

  async acquire(): Promise<void> {
    const prev = this.queue;
    let release!: () => void;
    this.queue = new Promise<void>((res) => {
      release = res;
    });
    await prev;

    try {
      while (true) {
        const now = this.nowFn();
        const cutoff = now - this.windowMs;
        while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
          this.timestamps.shift();
        }
        if (this.timestamps.length < this.maxPerMinute) {
          this.timestamps.push(now);
          return;
        }
        const waitMs = Math.max(10, this.timestamps[0] + this.windowMs - now + 5);
        await this.sleepFn(waitMs);
      }
    } finally {
      release();
    }
  }
}

export interface TushareProxyClientOptions {
  sharedBudget?: { acquire(priority?:boolean): Promise<void>; count(): number };
  apiUrl?: string;
  token: string;
  maxRequestsPerMinute?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
}

export interface TushareCallOverrides {
  maxRetries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

function isPermanentTushareError(code: number, msg: string | null): boolean {
  const text = (msg || '').toLowerCase();
  // Explicit permission/auth failure shouldn't burn retries unless transient rate-limit
  if (
    (text.includes('token') && (text.includes('invalid') || text.includes('无效') || text.includes('过期'))) ||
    text.includes('没有接口权限')
  ) {
    return true;
  }
  return code === 40101 || code === 40102;
}

/**
 * Tushare HTTP Proxy Client implementing 100 req/min sliding window rate limiting
 * and 3-5x configurable retry/cooldown on transient failures.
 * Never logs or exposes the token in errors or telemetry.
 */
export class TushareProxyClient {
  private readonly sharedBudget?: TushareProxyClientOptions['sharedBudget'];
  private readonly apiUrl: string;
  private readonly token: string;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly limiter: SlidingWindowRateLimiter;

  private totalRequests = 0;
  private totalRetries = 0;
  private lastSuccessAt: string | null = null;
  private lastError: string | null = null;

  constructor(options: TushareProxyClientOptions) {
    this.sharedBudget = options.sharedBudget;
    this.apiUrl = assertSafeTushareUrl(options.apiUrl || DEFAULT_TUSHARE_PROXY_URL);
    this.token = options.token.trim();
    this.maxRetries = Math.min(5, Math.max(0, options.maxRetries ?? DEFAULT_TUSHARE_MAX_RETRIES));
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_TUSHARE_RETRY_DELAY_MS);
    this.timeoutMs = Math.max(1000, options.timeoutMs ?? 12_000);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.limiter = new SlidingWindowRateLimiter({
      maxPerMinute: options.maxRequestsPerMinute ?? DEFAULT_TUSHARE_MAX_RPM,
      nowFn: options.nowFn,
      sleepFn: options.sleepFn,
    });
  }

  isConfigured(): boolean {
    return this.token.length > 0;
  }

  getApiUrl(): string {
    return this.apiUrl;
  }

  getTelemetry(): TushareTelemetrySnapshot {
    return {
      requestsInLastMinute: this.sharedBudget?.count() ?? this.limiter.getRequestsInWindow(),
      maxRequestsPerMinute: this.limiter.getMaxPerMinute(),
      totalRequests: this.totalRequests,
      totalRetries: this.totalRetries,
      lastSuccessAt: this.lastSuccessAt,
      lastError: this.lastError,
    };
  }

  async callApi(
    apiName: string,
    params: Record<string, string | number> = {},
    fields?: string,
    overrides?: TushareCallOverrides,
  ): Promise<{
    table: TushareTableResponse;
    latencyMs: number;
    byteLength: number;
    attempts: number;
  }> {
    if (!this.isConfigured()) {
      throw new Error('未配置 TUSHARE_TOKEN，请在服务端环境变量中设置代理中转 Token');
    }

    const effectiveRetries = Math.min(
      5,
      Math.max(0, overrides?.maxRetries ?? this.maxRetries),
    );
    const effectiveDelayMs = Math.max(0, overrides?.retryDelayMs ?? this.retryDelayMs);
    const effectiveTimeoutMs = Math.max(1000, overrides?.timeoutMs ?? this.timeoutMs);

    const payload: Record<string, unknown> = {
      api_name: apiName,
      token: this.token,
      params,
    };
    if (fields?.trim()) {
      payload.fields = fields.trim();
    }

    let lastFailure = '未知代理请求错误';

    for (let attempt = 0; attempt <= effectiveRetries; attempt++) {
      if(this.sharedBudget)await this.sharedBudget.acquire(apiName==='rt_k'||apiName==='rt_idx_k');
      else await this.limiter.acquire();
      this.totalRequests += 1;

      const start = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);

      let retryable = true;
      try {
        const res = await this.fetchImpl(this.apiUrl, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'InvestmentOS/1.0',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        const rawText = await res.text();
        const latencyMs = Date.now() - start;
        const byteLength = Buffer.byteLength(rawText, 'utf8');

        if (!res.ok) {
          lastFailure = `Tushare 中转接口返回 HTTP ${res.status}`;
          retryable = isRetryableHttpStatus(res.status);
          throw new Error(lastFailure);
        }

        const parsed = JSON.parse(rawText) as TushareTableResponse;
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('Tushare 中转接口返回非 JSON 对象');
        }

        if (parsed.code !== 0) {
          const msg = parsed.msg ? String(parsed.msg) : `code=${parsed.code}`;
          lastFailure = `Tushare 接口 ${apiName} 返回错误 (${parsed.code}): ${msg}`;
          retryable = !isPermanentTushareError(parsed.code, msg);
          throw new Error(lastFailure);
        }

        this.lastSuccessAt = new Date().toISOString();
        this.lastError = null;
        return {
          table: parsed,
          latencyMs,
          byteLength,
          attempts: attempt + 1,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '网络请求异常';
        // Redact any accidental token reflection
        const safeMsg = this.token ? msg.split(this.token).join('***') : msg;
        lastFailure = safeMsg;
        this.lastError = safeMsg;

        clearTimeout(timer);
        if (retryable && attempt < effectiveRetries && !safeMsg.includes('TUSHARE_TOKEN')) {
          this.totalRetries += 1;
          await this.sleepFn(effectiveDelayMs);
          continue;
        }
        throw new Error(safeMsg);
      } finally {
        clearTimeout(timer);
      }
    }

    throw new Error(lastFailure);
  }
}

export function parseTushareTable(json: TushareTableResponse): Array<Record<string, unknown>> {
  const fields = json.data?.fields;
  const items = json.data?.items;
  if (!Array.isArray(fields) || !Array.isArray(items)) return [];

  return items.map((row) => {
    const rec: Record<string, unknown> = {};
    for (let i = 0; i < fields.length; i++) {
      rec[fields[i]] = Array.isArray(row) ? row[i] : undefined;
    }
    return rec;
  });
}

function formatYyyymmddToIso(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s;
}

export function parseTushareStockBasic(json: TushareTableResponse): TushareStockBasicRow[] {
  const rows = parseTushareTable(json);
  const out: TushareStockBasicRow[] = [];

  for (const r of rows) {
    const tsCode = typeof r.ts_code === 'string' ? r.ts_code.trim().toUpperCase() : '';
    if (!tsCode) continue;
    try {
      const parsed = parseAShareSymbol(tsCode);
      out.push({
        symbol: parsed.symbol,
        code: parsed.code,
        exchange: parsed.exchange,
        board: parsed.board,
        name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : parsed.symbol,
        industry: typeof r.industry === 'string' && r.industry.trim() ? r.industry.trim() : '未分类',
        area: typeof r.area === 'string' ? r.area.trim() : '',
        market: typeof r.market === 'string' ? r.market.trim() : '',
        ...(typeof r.cnspell==='string' ? {pinyin:r.cnspell.trim().toLowerCase()} : {}),
        listDate: formatYyyymmddToIso(r.list_date),
      });
    } catch {
      // Skip non-A-share rows
    }
  }

  return out;
}

export function parseTushareTradeCal(json: TushareTableResponse): TushareTradeCalRow[] {
  const rows = parseTushareTable(json);
  const out: TushareTradeCalRow[] = [];

  for (const r of rows) {
    const calDate = formatYyyymmddToIso(r.cal_date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(calDate) || !Number.isFinite(Date.parse(calDate)) ||
        new Date(calDate).toISOString().slice(0,10)!==calDate || ![0,1,'0','1'].includes(r.is_open as string|number)) continue;
    const pre = formatYyyymmddToIso(r.pretrade_date);
    out.push({
      exchange: typeof r.exchange === 'string' ? r.exchange.trim() : 'SSE',
      calDate,
      isOpen: Number(r.is_open) === 1,
      pretradeDate: /^\d{4}-\d{2}-\d{2}$/.test(pre) ? pre : null,
    });
  }

  return out.sort((a, b) => a.calDate.localeCompare(b.calDate));
}

/**
 * Parse Tushare `daily` + optional `adj_factor` tables into ascending `DailyBar[]`.
 * When `adjustment === 'QFQ'` and `adj_factor` is provided, computes true forward-adjusted
 * OHLC values scaled by (factor / latestFactor).
 */
export function parseTushareDailyAndAdj(
  dailyJson: TushareTableResponse,
  adjJson: TushareTableResponse | null,
  adjustment: AdjustmentType = 'QFQ',
): DailyBar[] {
  const dailyRows = parseTushareTable(dailyJson);
  if (dailyRows.length === 0) return [];

  const factorMap = new Map<string, number>();
  if (adjJson) {
    for (const row of parseTushareTable(adjJson)) {
      const date = formatYyyymmddToIso(row.trade_date);
      const factor = Number(row.adj_factor);
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(factor) && factor > 0) {
        factorMap.set(date, factor);
      }
    }
  }

  // Sort chronological ascending
  const normalized = dailyRows
    .map((r) => ({
      date: formatYyyymmddToIso(r.trade_date),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volLots: toFiniteOrNull(r.vol) ?? NaN,
    }))
    .filter(
      (b) =>
        /^\d{4}-\d{2}-\d{2}$/.test(b.date) &&
        [b.open, b.high, b.low, b.close, b.volLots].every(Number.isFinite) &&
        b.volLots >= 0 && b.low > 0 && b.low <= Math.min(b.open, b.close) && b.high >= Math.max(b.open, b.close),
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  if (normalized.length === 0) return [];

  const latestDate = normalized[normalized.length - 1].date;
  const latestAdj = factorMap.get(latestDate) ?? null;
  const useQfq = adjustment === 'QFQ' && latestAdj !== null && latestAdj > 0;
  if (adjustment === 'QFQ' && (!useQfq || normalized.some(bar => !factorMap.has(bar.date)))) return [];

  const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

  return normalized.map((bar) => {
    const ratio = useQfq
      ? factorMap.get(bar.date)! / latestAdj
      : 1;
    return {
      date: bar.date,
      open: round2(bar.open * ratio),
      close: round2(bar.close * ratio),
      high: round2(bar.high * ratio),
      low: round2(bar.low * ratio),
      volumeLots: Math.round(bar.volLots * 100) / 100,
      adjustment: useQfq ? 'QFQ' : 'NONE',
      origin: 'REAL_AUTHORIZED',
      source: useQfq ? 'Tushare 中转接口 (前复权 QFQ)' : 'Tushare 中转接口 (不复权 NONE)',
    };
  });
}

function toFiniteOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse Tushare `daily_basic` response into normalized CNY valuation & turnover metrics.
 * Note: Tushare `total_mv` / `circ_mv` are reported in 万元 (10,000 CNY); converted to CNY here.
 */
export function parseTushareDailyBasic(
  json: TushareTableResponse,
  expectedSymbol: string,
): StockDailyBasicMetrics | null {
  const rows = parseTushareTable(json)
    .map((r) => ({
      raw: r,
      tradeDate: formatYyyymmddToIso(r.trade_date),
    }))
    .filter(item => item.raw.ts_code === expectedSymbol && /^\d{4}-\d{2}-\d{2}$/.test(item.tradeDate))
    .sort((a, b) => b.tradeDate.localeCompare(a.tradeDate));

  if (rows.length === 0) return null;
  const latest = rows[0];
  const r = latest.raw;
  const totalMvWan = toFiniteOrNull(r.total_mv);
  const circMvWan = toFiniteOrNull(r.circ_mv);

  return {
    symbol: typeof r.ts_code === 'string' && r.ts_code.trim() ? r.ts_code.trim().toUpperCase() : expectedSymbol,
    tradeDate: latest.tradeDate,
    close: toFiniteOrNull(r.close),
    turnoverRatePct: toFiniteOrNull(r.turnover_rate_f ?? r.turnover_rate),
    volumeRatio: toFiniteOrNull(r.volume_ratio),
    peTtm: toFiniteOrNull(r.pe_ttm ?? r.pe),
    pb: toFiniteOrNull(r.pb),
    psTtm: toFiniteOrNull(r.ps_ttm ?? r.ps),
    dvTtmPct: toFiniteOrNull(r.dv_ttm ?? r.dv_ratio),
    totalMvCny: totalMvWan !== null ? totalMvWan * 10_000 : null,
    circMvCny: circMvWan !== null ? circMvWan * 10_000 : null,
    origin: 'REAL_AUTHORIZED',
    source: 'Tushare 中转 daily_basic',
  };
}
