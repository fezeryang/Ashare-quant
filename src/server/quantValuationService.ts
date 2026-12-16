import { validTradingDate } from '../core/quoteTime.ts';
import { getShanghaiParts } from '../core/calendar.ts';
import crypto from 'node:crypto';
import { normalizeAShareSymbolInput, parseAShareSymbol, roundCnyCents } from '../core/ashareRules.ts';
import {
  computeDcfAndSensitivityValuation,
  filterPitFinancialStatements,
  parseEastmoneyFinancialStatements,
} from '../core/financialModel.ts';
import { runLiveMarketQuantScreener, runPitFactorBacktest } from '../core/quantEngine.ts';
import { computeReverseDcfInsight } from '../core/stockPredictiveEngine.ts';
import type {
  DcfAssumptionInput,
  DcfValuationResult,
  FactorBacktestConfig,
  FactorBacktestResult,
  FinancialStatementRecord,
  OpportunityThesis,
  OpportunityThesisStatus,
  QuantLiveScreenerMode,
  QuantLiveScreenerReport,
  ReverseDcfInsight,
} from '../domain/types.ts';
import {
  fetchWithTimeout,
  syncKlineBars,
  syncSnapshotWithFailover,
} from './marketService.ts';
import type { InvestmentStore } from './storage.ts';

export const DEFAULT_QUANT_UNIVERSE: readonly string[] = [
  '600519.SH',
  '600036.SH',
  '300750.SZ',
  '601318.SH',
  '000001.SZ',
  '002594.SZ',
];

const ALLOWED_EASTMONEY_HOSTS = new Set([
  'emweb.securities.eastmoney.com',
  'datacenter-web.eastmoney.com',
]);

export function assertSafeEastmoneyUrl(rawUrl: string): URL {
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:' || !ALLOWED_EASTMONEY_HOSTS.has(url.hostname)) {
    throw new Error(`拦截非白名单财务数据源域名: ${url.hostname}`);
  }
  return url;
}

export async function syncEastmoneyFinancialStatements(
  store: InvestmentStore,
  rawSymbol: string,
): Promise<{
  symbol: string;
  statements: FinancialStatementRecord[];
  syncedCount: number;
  syncedAt: string;
  latencyMs: number;
}> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const emF10Code = `${parsed.exchange}${parsed.code}`;
  const secucode = encodeURIComponent(parsed.symbol);

  const zyzbUrl = assertSafeEastmoneyUrl(
    `https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis/ZYZBAjaxNew?type=0&code=${emF10Code}`,
  ).toString();
  const incomeUrl = assertSafeEastmoneyUrl(
    `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_DMSK_FN_INCOME&columns=ALL&filter=(SECUCODE%3D%22${secucode}%22)&sortColumns=REPORT_DATE&sortTypes=-1&pageSize=12`,
  ).toString();
  const balanceUrl = assertSafeEastmoneyUrl(
    `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_DMSK_FN_BALANCE&columns=ALL&filter=(SECUCODE%3D%22${secucode}%22)&sortColumns=REPORT_DATE&sortTypes=-1&pageSize=12`,
  ).toString();
  const cashflowUrl = assertSafeEastmoneyUrl(
    `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_DMSK_FN_CASHFLOW&columns=ALL&filter=(SECUCODE%3D%22${secucode}%22)&sortColumns=REPORT_DATE&sortTypes=-1&pageSize=12`,
  ).toString();

  const headers = {
    Referer: 'https://emweb.securities.eastmoney.com/',
  };

  const startedAt = Date.now();
  const [zyzbRes, incomeRes, balanceRes, cashflowRes] = await Promise.allSettled([
    fetchWithTimeout(zyzbUrl, { headers }, 6500),
    fetchWithTimeout(incomeUrl, { headers }, 6500),
    fetchWithTimeout(balanceUrl, { headers }, 6500),
    fetchWithTimeout(cashflowUrl, { headers }, 6500),
  ]);

  const safeJson = (r: PromiseSettledResult<{ status: number; buffer: Buffer }>): unknown => {
    if (r.status !== 'fulfilled' || r.value.status !== 200) return null;
    try {
      return JSON.parse(r.value.buffer.toString('utf8')) as unknown;
    } catch {
      return null;
    }
  };

  const records = parseEastmoneyFinancialStatements({
    symbol: parsed.symbol,
    zyzbJson: safeJson(zyzbRes),
    incomeJson: safeJson(incomeRes),
    balanceJson: safeJson(balanceRes),
    cashflowJson: safeJson(cashflowRes),
  });
  const latencyMs = Date.now() - startedAt;

  if (records.length === 0) {
    store.recordQualityEvent(
      'eastmoney-financials',
      parsed.symbol,
      'ERROR',
      null,
      latencyMs,
      '东方财富三表接口未返回有效财报记录',
    );
    throw new Error(`未能从东方财富同步 ${parsed.symbol} 的真实财务三表数据`);
  }

  store.saveFinancialStatements(records);
  store.upsertInstrument(parsed.symbol, records[0].secName);
  store.recordQualityEvent(
    'eastmoney-financials',
    parsed.symbol,
    'OK',
    200,
    latencyMs,
    `同步 ${records.length} 期三表财报 (最新: ${records[0].reportName}, 披露日 ${records[0].disclosedDate})`,
  );

  return {
    symbol: parsed.symbol,
    statements: store.getFinancialStatements(parsed.symbol),
    syncedCount: records.length,
    syncedAt: new Date().toISOString(),
    latencyMs,
  };
}

function estimateAnnualizedFcfFromStatements(statements: readonly FinancialStatementRecord[]): {
  baseFcfCny: number;
  basisReportName: string;
  basisDisclosedDate: string;
  latest: FinancialStatementRecord;
} {
  const latestAnnual = statements.find(
    (s) => s.reportDate.endsWith('-12-31') && s.freeCashFlowCny !== null,
  );
  if (latestAnnual && latestAnnual.freeCashFlowCny !== null) {
    return {
      baseFcfCny: latestAnnual.freeCashFlowCny,
      basisReportName: latestAnnual.reportName,
      basisDisclosedDate: latestAnnual.disclosedDate,
      latest: latestAnnual,
    };
  }

  const latest = statements[0];
  const rawFcf = latest.freeCashFlowCny;
  if (rawFcf == null || !Number.isFinite(rawFcf)) {
    throw new Error('缺少自由现金流，无法估值。请核实经营现金流和资本开支');
  }
  let multiplier = 1;
  if (latest.reportDate.endsWith('-03-31')) multiplier = 4;
  else if (latest.reportDate.endsWith('-06-30')) multiplier = 2;
  else if (latest.reportDate.endsWith('-09-30')) multiplier = 4 / 3;

  return {
    baseFcfCny: roundCnyCents(rawFcf * multiplier),
    basisReportName: `${latest.reportName} (年化折算)`,
    basisDisclosedDate: latest.disclosedDate,
    latest,
  };
}

export async function runDcfForSymbol(
  store: InvestmentStore,
  rawSymbol: string,
  overrides: Partial<Omit<DcfAssumptionInput, 'symbol'>> = {},
  pitAsOfDate?: string,
): Promise<{
  symbol: string;
  secName: string;
  basisReportName: string;
  basisDisclosedDate: string;
  assumptions: DcfAssumptionInput;
  valuation: DcfValuationResult;
  reverseDcf: ReverseDcfInsight;
  latestStatement: FinancialStatementRecord;
  notes: string[];
  priceAsOf: string | null;
  priceSource: string;
  priceReceivedAt: string | null;
}> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const today = getShanghaiParts(new Date()).dateStr;
  const day = pitAsOfDate ?? today;
  if (!validTradingDate(day) || day > today) throw new Error('估值截止日期无效或晚于今天');
  const inst = store.getInstrument(parsed.symbol);
  if (/银行|证券|保险|多元金融|非银金融/.test(inst?.industry ?? '')) {
    throw new Error('金融行业不适用当前通用现金流折现模型');
  }
  if (!pitAsOfDate && store.getFinancialStatements(parsed.symbol).length === 0) {
    await syncEastmoneyFinancialStatements(store, parsed.symbol);
  }
  const pitStatements = store.getFinancialStatements(parsed.symbol, day);
  if (pitStatements.length === 0) {
    throw new Error(`截至 ${pitAsOfDate ?? '当前'} 尚无已披露的 ${parsed.symbol} PIT 财报记录`);
  }

  const latest = pitStatements[0];
  if (/银行|证券|保险|信托/.test(latest.secName)) throw new Error('金融行业不适用当前通用现金流折现模型');
  const notes: string[] = [];
  if (pitAsOfDate) notes.push('按披露和修订日期重建，未认证当日已入库');
  const { baseFcfCny, basisReportName, basisDisclosedDate } = overrides.baseFcfCny != null
    ? { baseFcfCny: overrides.baseFcfCny, basisReportName: '手工现金流假设', basisDisclosedDate: latest.disclosedDate }
    : estimateAnnualizedFcfFromStatements(pitStatements);
  if (!Number.isFinite(baseFcfCny)) throw new Error('自由现金流无效');
  const manual = Object.entries(overrides).filter(([, value]) => value != null);
  if (manual.some(([, value]) => !Number.isFinite(value))) throw new Error('手工假设须为有限数值');
  if (manual.length) notes.push('含手工假设，结果仅供敏感性分析');
  let currentPriceCny = overrides.currentPriceCny;
  let priceAsOf: string | null = null;
  let priceSource = currentPriceCny == null ? 'UNAVAILABLE' : 'MANUAL';
  let priceReceivedAt: string | null = null;
  if (currentPriceCny === undefined) {
    let mark = store.getPriceMarksAt(day)[parsed.symbol];
    if (!mark && !pitAsOfDate && store.getCurrentMarket() === undefined) {
      await syncSnapshotWithFailover(store, parsed.symbol);
      mark = store.getPriceMarksAt(day)[parsed.symbol];
    }
    currentPriceCny = mark?.price ?? null;
    priceAsOf = mark?.eventTime ?? null;
    priceSource = mark?.source ?? 'UNAVAILABLE';
    priceReceivedAt = mark?.receivedAt ?? null;
  } else if (currentPriceCny !== null && currentPriceCny <= 0) {
    throw new Error('手工价格须大于零');
  }
  if (currentPriceCny == null) notes.push('缺少有效报价，安全边际和逆向估值不可用');
  else notes.push(priceAsOf ? priceSource + ' · 报价时间 ' + priceAsOf : '使用手工价格');

  const defaultShares =
    latest.estimatedShares && latest.estimatedShares > 0
      ? latest.estimatedShares
      : latest.totalEquityCny && latest.bpsCny && latest.bpsCny > 0
        ? Math.round(latest.totalEquityCny / latest.bpsCny)
        : null;
  const shares = overrides.sharesOutstanding ?? defaultShares;
  if (!shares || !Number.isFinite(shares) || shares <= 0) throw new Error('缺少有效总股本，无法计算每股估值');
  if (overrides.sharesOutstanding == null && !latest.estimatedShares) notes.push('股本由净资产和每股净资产推算');
  let netCash = overrides.netCashCny;
  if (netCash == null) {
    if (latest.monetaryFundsCny == null || latest.totalLiabilitiesCny == null) throw new Error('净现金资料不足');
    netCash = roundCnyCents(latest.monetaryFundsCny - latest.totalLiabilitiesCny);
    notes.push('净现金以货币资金减总负债近似，含非付息负债');
  }

  const assumptions: DcfAssumptionInput = {
    symbol: parsed.symbol,
    currentPriceCny: currentPriceCny ?? null,
    baseFcfCny: overrides.baseFcfCny ?? baseFcfCny,
    netCashCny: netCash,
    sharesOutstanding: shares,
    fcfGrowthRatePct: overrides.fcfGrowthRatePct ?? 8.0,
    waccPct: overrides.waccPct ?? 9.0,
    terminalGrowthPct: overrides.terminalGrowthPct ?? 2.5,
    projectionYears: overrides.projectionYears ?? 5,
    latestEpsCny: overrides.latestEpsCny ?? latest.epsCny,
    latestBpsCny: overrides.latestBpsCny ?? latest.bpsCny,
  };

  const valuation = computeDcfAndSensitivityValuation(assumptions);
  const lastBoard = pitAsOfDate ? null : store.getLatestMarketSectorSnapshot();
  const marketSnapshot = lastBoard && lastBoard.tradeDate === store.expectedCloseDay() ? lastBoard : null;
  if (marketSnapshot) notes.push('行业参照来自 ' + marketSnapshot.tradeDate + ' 收盘截面');
  const matchedSector =
    marketSnapshot?.allSectors.find((s) => inst?.industry && s.industry === inst.industry) ??
    marketSnapshot?.allSectors.find(
      (s) =>
        s.topGainers.some((g) => g.symbol === parsed.symbol) ||
        s.topLosers.some((l) => l.symbol === parsed.symbol),
    ) ??
    null;

  const reverseDcf = computeReverseDcfInsight({
    assumptions,
    dcfIntrinsicPriceCny: valuation.intrinsicValuePerShareCny,
    marginOfSafetyPct: valuation.marginOfSafetyPct,
    sectorItem: matchedSector,
    marketSnapshot,
  });

  return {
    symbol: parsed.symbol,
    secName: latest.secName,
    basisReportName,
    basisDisclosedDate,
    assumptions,
    valuation,
    reverseDcf,
    latestStatement: latest,
    notes,
    priceAsOf,
    priceSource,
    priceReceivedAt,
  };
}

export function getLiveQuantScreener(
  store: InvestmentStore,
  requestedMode?: QuantLiveScreenerMode | null,
): QuantLiveScreenerReport {
  // These scores require a completed session. Never treat a previous day's
  // turnover or valuation multiples as observations for another close.
  const lastBoard = store.getLatestMarketSectorSnapshot();
  const expected = store.expectedCloseDay();
  const snapshot = lastBoard && lastBoard.tradeDate === expected ? lastBoard : null;
  const dailyBasicBySymbol = Object.fromEntries(Object.entries(store.listAllCachedDailyBasicMap())
    .filter(([, metrics]) => metrics.tradeDate === snapshot?.tradeDate));
  const localBarSymbols = store.getSymbolsWithDailyBars(20);
  const localFinancialSymbols = store.getSymbolsWithFinancialStatements();

  const report = runLiveMarketQuantScreener({
    snapshot,
    requestedMode: requestedMode ?? null,
    dailyBasicBySymbol,
    localBarSymbols,
    localFinancialSymbols,
  });
  if (!snapshot) {
    report.regimeGuidance = expected
      ? 'UNAVAILABLE · 需要 ' + expected + ' 收盘截面，当前缓存 ' + (lastBoard?.tradeDate ?? '缺失')
      : 'UNAVAILABLE · 交易日历未核实';
    return report;
  }
  report.regimeGuidance = snapshot.tradeDate + ' 收盘评分 · ' + report.regimeGuidance;
  if (report.candidates.some(c => !(c.close > 0))) {
    const closes = new Map(store.radarDirectory().filter(r => r.day === snapshot.tradeDate)
      .map(r => [r.symbol, r.close]));
    report.candidates = report.candidates.filter(c => {
      if (c.close > 0) return true;
      const close = closes.get(c.symbol);
      if (!close || close <= 0) return false;
      c.close = close;
      return true;
    });
  }
  for (const pool of report.poolPresets) {
    pool.label = pool.label.replaceAll('今日', snapshot.tradeDate + ' 收盘');
    pool.description = pool.description.replaceAll('今日', snapshot.tradeDate + ' 收盘');
  }
  return report;
}

export async function syncUniverseAndRunFactorBacktest(
  store: InvestmentStore,
  rawSymbols: readonly string[] | undefined,
  config: FactorBacktestConfig,
  forceSync = false,
): Promise<{
  symbols: string[];
  config: FactorBacktestConfig;
  result: FactorBacktestResult;
}> {
  const inputList =
    rawSymbols && rawSymbols.length > 0 ? rawSymbols : DEFAULT_QUANT_UNIVERSE;
  const dedupedSymbols = Array.from(
    new Set(inputList.map((s) => parseAShareSymbol(normalizeAShareSymbolInput(s)).symbol)),
  ).slice(0, 12);

  if (dedupedSymbols.length < 3) {
    throw new Error('量化因子回测股票池至少需要 3 只 A 股标的');
  }

  // Sync missing daily bars (and financials for QUALITY_ROE) in bounded batches
  await Promise.all(
    dedupedSymbols.map(async (sym) => {
      const existingBars = store.getDailyBars(sym, 'day', 'QFQ');
      if (forceSync || existingBars.length < 60) {
        await syncKlineBars(store, sym, 'day', 'QFQ');
      }
      if (
        config.factorId === 'QUALITY_ROE' &&
        (forceSync || store.getFinancialStatements(sym).length === 0)
      ) {
        try {
          await syncEastmoneyFinancialStatements(store, sym);
        } catch {
          // Allow backtest to continue with available PIT symbols
        }
      }
    }),
  );

  const barsBySymbol = store.getDailyBarsMap(dedupedSymbols, 'day', 'QFQ');
  const financialsBySymbol = Object.fromEntries(dedupedSymbols.map((sym) => [sym, store.getStatementHistory(sym)]));
  const result = runPitFactorBacktest(barsBySymbol, financialsBySymbol, config);

  return {
    symbols: dedupedSymbols,
    config,
    result,
  };
}

const VALID_THESIS_STATUSES = new Set<OpportunityThesisStatus>([
  'CANDIDATE',
  'RESEARCHING',
  'VERIFIED',
  'INSUFFICIENT_EVIDENCE',
  'REJECTED',
  'WATCHING',
]);

export function assertValidThesisStatus(raw: string): OpportunityThesisStatus {
  if (!VALID_THESIS_STATUSES.has(raw as OpportunityThesisStatus)) {
    throw new Error(`不支持的投资假设状态: ${raw}`);
  }
  return raw as OpportunityThesisStatus;
}

export async function createOpportunityThesisCard(
  store: InvestmentStore,
  input: {
    symbol: string;
    headline: string;
    status?: OpportunityThesisStatus;
    valuationSummary?: string;
    factorSummary?: string;
    counterThesisRisk?: string;
    intrinsicValuePerShareCny?: number | null;
    currentPriceCny?: number | null;
    linkedEventIds?: string[];
  },
): Promise<OpportunityThesis> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(input.symbol));
  const headline = input.headline.trim();
  if (!headline) {
    throw new Error('请填写投资假设核心命题 (headline)');
  }
  const status = input.status ? assertValidThesisStatus(input.status) : 'CANDIDATE';

  const inst = store
    .listInstruments(parsed.symbol)
    .find((item) => item.symbol === parsed.symbol);
  const secName = inst?.name ?? parsed.symbol;

  let intrinsic = input.intrinsicValuePerShareCny ?? null;
  let current = input.currentPriceCny;
  if (current != null && (!Number.isFinite(current) || current <= 0)) throw new Error('估值参考价格无效');
  let valuationSummary = input.valuationSummary?.trim() || '';

  if (intrinsic === null || !valuationSummary) {
    try {
      const dcf = await runDcfForSymbol(store, parsed.symbol, {currentPriceCny: current});
      intrinsic = intrinsic ?? dcf.valuation.intrinsicValuePerShareCny;
      current = dcf.valuation.currentPriceCny;
      const pe = dcf.valuation.relativeMultiples.peStaticOrTtm;
      const mos = dcf.valuation.marginOfSafetyPct;
      valuationSummary =
        valuationSummary ||
        `基准 DCF 每股内在价值 ¥${dcf.valuation.intrinsicValuePerShareCny.toFixed(2)}（依据 ${dcf.basisReportName}，安全边际 ${mos !== null ? `${mos.toFixed(1)}%` : '--'}，PE ${pe ?? '--'}）`;
    } catch {
      valuationSummary =
        valuationSummary || '待同步财务三表并完成两阶段 DCF 估值核算';
    }
  }

  if (current === undefined) current = store.getPriceMarksAt(getShanghaiParts(new Date()).dateStr)[parsed.symbol]?.price ?? null;
  const upsidePct =
    intrinsic !== null && current !== null && current > 0
      ? Number((((intrinsic - current) / current) * 100).toFixed(2))
      : null;

  const recentEvents = store.listIntelligenceEvents({ symbol: parsed.symbol, limit: 3 });
  const linkedEventIds =
    input.linkedEventIds && input.linkedEventIds.length > 0
      ? input.linkedEventIds
      : recentEvents.map((e) => e.eventId);

  const now = new Date().toISOString();
  const thesis: OpportunityThesis = {
    thesisId: `th-${crypto.randomUUID().slice(0, 8)}`,
    symbol: parsed.symbol,
    secName,
    status,
    headline,
    valuationSummary,
    factorSummary:
      input.factorSummary?.trim() ||
      '已纳入截面动量 / 低波 / PIT 质量因子跟踪队列（严守 T+1 与零泄漏边界）',
    counterThesisRisk:
      input.counterThesisRisk?.trim() ||
      '反方证伪边界：若未来两期扣非净利润或经营现金流显著恶化，或行业竞争格局破坏毛利率护城河，需降级为 REJECTED。',
    intrinsicValuePerShareCny: intrinsic,
    currentPriceCny: current,
    upsidePct,
    linkedEventIds,
    createdAt: now,
    updatedAt: now,
  };

  return store.saveOpportunityThesis(thesis);
}
