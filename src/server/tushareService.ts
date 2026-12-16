import { normalizeAShareSymbolInput, parseAShareSymbol } from '../core/ashareRules.ts';
import {
  DEFAULT_TUSHARE_MAX_RETRIES,
  DEFAULT_TUSHARE_MAX_RPM,
  DEFAULT_TUSHARE_PROXY_URL,
  DEFAULT_TUSHARE_RETRY_DELAY_MS,
  TushareProxyClient,
  parseTushareDailyAndAdj,
  parseTushareDailyBasic,
  parseTushareStockBasic,
  parseTushareTradeCal,
  type TushareTelemetrySnapshot,
} from '../core/tushareClient.ts';
import type {
  AdjustmentType,
  DailyBar,
  EndpointProbeResult,
  StockDailyBasicMetrics,
} from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';
import { completedDay } from './relayHistory.ts';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { SharedTushareBudget } from './tushareBudget.ts';
import { isHistoricalDate, validatedBars } from './marketDataQuality.ts';

let cachedClient: TushareProxyClient | null = null;
let cachedSignature = '';
let budget: SharedTushareBudget | undefined;

function readRuntimeSettings() {
  const token = (process.env.TUSHARE_TOKEN || '').trim();
  const apiUrl = (process.env.TUSHARE_API_URL || DEFAULT_TUSHARE_PROXY_URL).trim();
  const maxRpmRaw = Number(process.env.TUSHARE_MAX_RPM);
  const maxRetriesRaw = Number(process.env.TUSHARE_MAX_RETRIES);
  const retryDelayRaw = Number(process.env.TUSHARE_RETRY_DELAY_MS);

  const maxRequestsPerMinute =
    Number.isFinite(maxRpmRaw) && maxRpmRaw > 0
      ? Math.min(100, Math.floor(maxRpmRaw))
      : DEFAULT_TUSHARE_MAX_RPM;
  const maxRetries =
    Number.isFinite(maxRetriesRaw) && maxRetriesRaw >= 3
      ? Math.min(5, Math.floor(maxRetriesRaw))
      : DEFAULT_TUSHARE_MAX_RETRIES;
  const retryDelayMs =
    Number.isFinite(retryDelayRaw) && retryDelayRaw >= 30_000
      ? Math.floor(retryDelayRaw)
      : DEFAULT_TUSHARE_RETRY_DELAY_MS;

  return { token, apiUrl, maxRequestsPerMinute, maxRetries, retryDelayMs };
}

export function getTushareClient(): TushareProxyClient {
  const cfg = readRuntimeSettings();
  const sig = `${cfg.apiUrl}|${cfg.token ? 'SET' : 'EMPTY'}|${cfg.maxRequestsPerMinute}|${cfg.maxRetries}|${cfg.retryDelayMs}|${createHash('sha256').update(cfg.token).digest('hex')}`;
  if (!cachedClient || cachedSignature !== sig) {
    budget?.close();
    budget = undefined;
    if (cfg.token) {
      if (cfg.apiUrl !== DEFAULT_TUSHARE_PROXY_URL) throw new Error('仅允许指定的 Tushare HTTPS 中转地址');
      const dataDir = resolve(import.meta.dirname, '../../data');
      mkdirSync(dataDir, { recursive: true });
      budget = new SharedTushareBudget(resolve(dataDir, 'tushare-budget.sqlite'), cfg.maxRequestsPerMinute);
    }
    cachedClient = new TushareProxyClient({ ...cfg, sharedBudget: budget });
    cachedSignature = sig;
  }
  return cachedClient;
}

export function getTushareRuntimeStatus(): {
  configured: boolean;
  apiUrl: string;
  maxRequestsPerMinute: number;
  maxRetries: number;
  retryDelayMs: number;
  telemetry: TushareTelemetrySnapshot;
} {
  const cfg = readRuntimeSettings();
  const client = getTushareClient();
  return {
    configured: cfg.token.length > 0,
    apiUrl: client.getApiUrl(),
    maxRequestsPerMinute: cfg.maxRequestsPerMinute,
    maxRetries: cfg.maxRetries,
    retryDelayMs: cfg.retryDelayMs,
    telemetry: client.getTelemetry(),
  };
}

function formatDateYyyymmdd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/**
 * Sync full listed China A-share stock directory (`stock_basic`) into local SQLite.
 */
export async function syncTushareStockDirectory(
  store: InvestmentStore,
): Promise<{
  syncedCount: number;
  totalInstruments: number;
  attempts: number;
  latencyMs: number;
}> {
  const client = getTushareClient();

  const res = await client.callApi(
    'stock_basic',
    { exchange: '', list_status: 'L' },
    'ts_code,symbol,name,area,industry,market,list_date,cnspell',
    { timeoutMs: 20_000 },
  );
  const rows = parseTushareStockBasic(res.table);
  if(res.table.data?.has_more||rows.length<1000||new Set(rows.map(r=>r.symbol)).size!==rows.length||
    rows.length<store.radarDirectory().length*.99||rows.some(r=>!r.listDate))throw Error('stock_basic 行数不足、重复或截断，保留原目录');
  const syncedCount = store.bulkUpsertInstruments(rows,true);
  const metrics = store.getOverviewMetrics();
  return {
    syncedCount,
    totalInstruments: metrics.instrumentsCount,
    attempts: res.attempts,
    latencyMs: res.latencyMs,
  };
}

/**
 * Sync official SSE exchange trading calendar (`trade_cal`) into SQLite.
 */
export async function syncTushareTradeCalendar(
  store: InvestmentStore,
  startYyyymmdd?: string,
  endYyyymmdd?: string,
): Promise<{ savedCount: number; attempts: number; latencyMs: number }> {
  const client = getTushareClient();
  const now = new Date();
  const start =
    startYyyymmdd ||
    formatDateYyyymmdd(new Date(Date.UTC(now.getUTCFullYear(), 0, 1)));
  const end =
    endYyyymmdd ||
    formatDateYyyymmdd(new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 31)));

  const res = await client.callApi(
    'trade_cal',
    { exchange: 'SSE', start_date: start, end_date: end },
    'exchange,cal_date,is_open,pretrade_date',
    { timeoutMs: 15_000 },
  );
  const calRows = parseTushareTradeCal(res.table);
  if(res.table.data?.has_more||!calRows.length||new Set(calRows.map(r=>r.calDate)).size!==calRows.length||
    calRows.some(r=>r.exchange!=='SSE'||r.pretradeDate&&r.pretradeDate>=r.calDate))
    throw Error('trade_cal 存在无效、跨市场或重复记录');
  const savedCount = store.saveTradingCalendar(calRows);
  return { savedCount, attempts: res.attempts, latencyMs: res.latencyMs };
}

/**
 * Fetch authentic daily OHLCV + adj_factor from Tushare HTTP proxy and save to SQLite.
 * Uses the configured <=100/min rate limiter and 3-5x 30s retry policy.
 */
export async function fetchTushareDailyBars(
  store: InvestmentStore,
  rawSymbol: string,
  adjustment: AdjustmentType = 'QFQ',
  lookbackDays = 240,
  requiredClose?:{day:string;price:number},
): Promise<DailyBar[]> {
  const client = getTushareClient();
  if (!client.isConfigured()) return [];

  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const endDate = new Date(completedDay());
  const startDate = new Date(endDate.getTime() - lookbackDays * 86_400_000);
  const params = {
    ts_code: parsed.symbol,
    start_date: formatDateYyyymmdd(startDate),
    end_date: formatDateYyyymmdd(endDate),
  };

  const callOptions=requiredClose?{timeoutMs:15000,maxRetries:0}:{timeoutMs:15000};
  const [dailyRes, adjRes] = await Promise.all([
    client.callApi('daily', params, undefined, callOptions),
    adjustment === 'QFQ' ? client.callApi('adj_factor', params, undefined, callOptions) : null,
  ]);
  const adjTable = adjRes?.table ?? null;
  for (const table of [dailyRes.table, adjTable]) {
    if (!table?.data) continue;
    const code=table.data.fields.indexOf('ts_code');
    const date=table.data.fields.indexOf('trade_date');
    if (table.data.has_more || table.data.items.some(row=>row[code]!==parsed.symbol || String(row[date])>params.end_date))
      throw new Error('Tushare 数据截断、证券或日期不匹配');
  }

  const bars = validatedBars(parseTushareDailyAndAdj(dailyRes.table, adjTable, adjustment));
  if(requiredClose){
    const last=bars.at(-1);
    if(!last||last.date!==requiredClose.day||last.adjustment!=='QFQ'||
      Math.abs(last.close-requiredClose.price)>.0049||bars.length!==dailyRes.table.data?.items.length||
      new Set(bars.map(b=>b.date)).size!==bars.length)
      throw Error('前复权序列与当期收盘截面不符');
  }
  if (bars.length > 0) {
    if (adjustment==='QFQ') {
      const raw=validatedBars(parseTushareDailyAndAdj(dailyRes.table,null,'NONE'));
      store.saveDailyBars(parsed.symbol,'day',raw);
    }
    store.saveDailyBars(parsed.symbol, 'day', bars);
    store.recordQualityEvent(
      'tushare-proxy',
      parsed.symbol,
      'OK',
      200,
      dailyRes.latencyMs,
      `Tushare 中转同步 day/${bars[0].adjustment} ${bars.length} 根日线`,
    );
  }
  return bars;
}

export async function probeTushareConnection(rawSymbol = '600519.SH'): Promise<EndpointProbeResult> {
  const status = getTushareRuntimeStatus();
  const nowIso = new Date().toISOString();

  if (!status.configured) {
    return {
      id: 'tushare-proxy',
      name: 'Tushare HTTPS 中转 · daily',
      url: status.apiUrl,
      status: 'ERROR',
      httpStatus: null,
      latencyMs: 0,
      receivedTime: nowIso,
      origin: 'UNAVAILABLE',
      errorMessage: '未配置服务端环境变量 TUSHARE_TOKEN（支持 100次/分钟流控与失败重试）',
    };
  }

  const client = getTushareClient();
  try {
    const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
    const today = formatDateYyyymmdd(new Date());
    const start = formatDateYyyymmdd(new Date(Date.now() - 14 * 86_400_000));
    const res = await client.callApi(
      'daily',
      { ts_code: parsed.symbol, start_date: start, end_date: today },
      undefined,
      { timeoutMs: 8000 },
    );
    return {
      id: 'tushare-proxy',
      name: 'Tushare HTTPS 中转 · daily',
      url: status.apiUrl,
      status: 'OK',
      httpStatus: 200,
      latencyMs: res.latencyMs,
      receivedTime: new Date().toISOString(),
      origin: 'REAL_AUTHORIZED',
      encoding: `UTF-8 JSON (${res.table.data?.items?.length ?? 0} rows)`,
      byteLength: res.byteLength,
    };
  } catch (err) {
    return {
      id: 'tushare-proxy',
      name: 'Tushare HTTPS 中转 · daily',
      url: status.apiUrl,
      status: 'ERROR',
      httpStatus: null,
      latencyMs: 0,
      receivedTime: new Date().toISOString(),
      origin: 'UNAVAILABLE',
      errorMessage: err instanceof Error ? err.message : 'Tushare 中转探测失败',
    };
  }
}

/**
 * Automatically bootstrap full A-share stock directory and SSE trading calendar in the
 * background when TUSHARE_TOKEN is configured and local tables are not yet populated.
 */
export async function bootstrapTushareIfNeeded(store: InvestmentStore): Promise<void> {
  const client = getTushareClient();
  if (!client.isConfigured()) return;

  const metrics = store.getOverviewMetrics();
  if (metrics.instrumentsCount < 100) {
    try {
      await syncTushareStockDirectory(store);
    } catch {
      // Errors are reflected in telemetry without interrupting startup
    }
  }
  if (store.getTradingCalendarCount('SSE') === 0) {
    try {
      await syncTushareTradeCalendar(store);
    } catch {
      // Errors are reflected in telemetry without interrupting startup
    }
  }
}

/**
 * Fetch authentic daily valuation/turnover metrics (`daily_basic`) via Tushare HTTP proxy
 * with local SQLite cache fallback. Returns null cleanly when unavailable or unentitled.
 */
export async function fetchTushareDailyBasic(
  store: InvestmentStore,
  rawSymbol: string,
  onFallback?: (reason:string)=>void,
): Promise<StockDailyBasicMetrics | null> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const stored = store.getDailyBasic(parsed.symbol);
  const cached = stored && isHistoricalDate(stored.tradeDate,completedDay()) ? stored : null;
  const client = getTushareClient();
  if (!client.isConfigured()) {
    onFallback?.('未配置 Tushare');
    return cached ? {...cached,origin:'DELAYED'} : null;
  }

  // Skip index symbols (`000001.SH`, `399001.SZ`, etc.) that don't have equity daily_basic rows
  if (parsed.symbol === '000001.SH' || parsed.code.startsWith('399')) {
    return null;
  }

  try {
    const endDate = new Date(completedDay());
    const startDate = new Date(endDate.getTime() - 21 * 86_400_000);
    const res = await client.callApi(
      'daily_basic',
      {
        ts_code: parsed.symbol,
        start_date: formatDateYyyymmdd(startDate),
        end_date: formatDateYyyymmdd(endDate),
      },
      'ts_code,trade_date,close,turnover_rate_f,volume_ratio,pe_ttm,pb,ps_ttm,dv_ttm,total_mv,circ_mv',
      { timeoutMs: 8000 },
    );
    const parsedMetrics = parseTushareDailyBasic(res.table, parsed.symbol);
    if (parsedMetrics && isHistoricalDate(parsedMetrics.tradeDate,completedDay())) {
      store.saveDailyBasic(parsedMetrics);
      return parsedMetrics;
    }
    onFallback?.('未取得有效估值');
  } catch {
    onFallback?.('估值请求失败，请检查授权或连接');
  }
  return cached ? {...cached,origin:'DELAYED'} : null;
}
