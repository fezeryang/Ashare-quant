import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeAShareSymbolInput, parseAShareSymbol } from '../core/ashareRules.ts';
import { completedSessions } from './marketDailyTables.ts';
import { getAShareSessionState } from '../core/calendar.ts';
import { computePortfolioState } from '../core/ledger.ts';
import {
  runLocalLatencyBenchmark,
  runMultiModelPortfolioOptimization,
  scanMarketAnomalies,
  summarizeCachedMarketBreadth,
} from '../core/advancedPortfolio.ts';
import { computePortfolioAttribution } from '../core/portfolioAttribution.ts';
import type {
  CachedMarketBreadthSummary,
  LatencyBenchmarkReport,
  MarketAnomalyItem,
  ModelExperimentRecord,
  ModelExperimentRole,
  PortfolioAttributionReport,
  PortfolioOptimizationReport,
  PortfolioOptimizerMethod,
} from '../domain/types.ts';
import { syncKlineBars, syncSnapshotWithFailover } from './marketService.ts';
import { updatePortfolioPolicyAndMonitor, type PortfolioGovernanceSnapshot } from './portfolioM4Service.ts';
import { DEFAULT_QUANT_UNIVERSE } from './quantValuationService.ts';
import type { InvestmentStore } from './storage.ts';

export async function scanWatchlistAnomaliesAndBenchmark(
  store: InvestmentStore,
  options?: {
    symbols?: readonly string[];
    focus?:string;
    syncSnapshots?: boolean;
    syncBars?: boolean;
    iterations?: number;
  },
): Promise<{
  tradeDate:string|null;
  windowStart:string|null;
  refreshedSymbols:string[];
  excluded:{symbol:string;name:string;reason:string}[];
  scannedAt: string;
  symbols: string[];
  anomalies: MarketAnomalyItem[];
  benchmark: LatencyBenchmarkReport;
  syncSummary: {
    requestedSync: boolean;
    syncedQuotes: number;
    syncedBars: number;
  };
}> {
  const instruments = store.listInstruments('',18,{watchlistOnly:true});
  const baseSymbols =
    options?.symbols && options.symbols.length > 0
      ? options.symbols.map((s) => parseAShareSymbol(normalizeAShareSymbolInput(s)).symbol)
      : Array.from(
          new Set([
            ...(options?.focus ? [parseAShareSymbol(normalizeAShareSymbolInput(options.focus)).symbol] : []),
            ...instruments.map(i=>i.symbol),
            ...DEFAULT_QUANT_UNIVERSE,
          ]),
        );

  const symbols = Array.from(new Set(baseSymbols)).slice(0, 18);
  const {dates,verified}=completedSessions(store);
  const tradeDate=verified?dates.at(-1)??null:null;
  const sessions:string[]=[];
  if(tradeDate){
    let t=Date.parse(tradeDate);
    for(let i=0;i<60 && sessions.length<21;i++,t-=86400000){
      const date=new Date(t).toISOString().slice(0,10);
      const day=store.getTradingCalendarDay(date);
      if(!day)break;
      if(day.isOpen)sessions.unshift(date);
    }
  }
  let syncedQuotes = 0;
  const refreshedSymbols = new Set<string>();

  if (options?.syncSnapshots || options?.syncBars) {
    const current = store.getCurrentMarket();
    await Promise.all(
      symbols.map(async (sym) => {
        if (options.syncSnapshots) {
          const quote = current === undefined
            ? (await syncSnapshotWithFailover(store, sym)).snapshot
            : current.get(sym);
          if (quote?.lastPrice != null) syncedQuotes += 1;
        }
        if (options.syncBars) {
          const bars = await syncKlineBars(store,sym,'day','QFQ');
          if (tradeDate && bars.at(-1)?.date===tradeDate)refreshedSymbols.add(sym);
        }
      }),
    );
  }

  // Do not combine unadjusted ticks with prior closes on a different basis.
  const excluded:{symbol:string;name:string;reason:string}[]=[];
  const namesMap:Record<string,string>={};
  const updatedAtMap:Record<string,string|null>={};
  const barsBySymbol=store.getDailyBarsMap(symbols,'day','QFQ');
  const eligible=symbols.filter(symbol=>{
    const bars=barsBySymbol[symbol].slice(-21);
    const latest=bars.at(-1);
    const name=store.getInstrument(symbol)?.name || symbol;
    namesMap[symbol]=name;
    updatedAtMap[symbol]=latest?.date??null;
    let reason='';
    if(!tradeDate || sessions.length<21)reason='交易日历不足';
    else if(!latest)reason='UNAVAILABLE · 缺前复权日线';
    else if(latest.date!==tradeDate)reason=`STALE · 末日 ${latest.date}`;
    else if(bars.length<21)reason=`样本不足 · ${bars.length}/21`;
    else if(bars.some((b,i)=>b.date!==sessions[i]))reason='交易日缺口，需核对停牌';
    else if(bars.some(b=>b.origin!=='REAL_AUTHORIZED' || !b.source.startsWith('Tushare ') || b.adjustment!=='QFQ' ||
      ![b.volumeLots,b.high,b.low,b.open,b.close].every(Number.isFinite) || b.volumeLots<=0 || b.low<=0 ||
      b.low>Math.min(b.open,b.close) || b.high<Math.max(b.open,b.close)))reason='来源或量价无效';
    if(reason){excluded.push({symbol,name,reason});return false}
    barsBySymbol[symbol]=bars;
    return true;
  });
  const input={barsBySymbol,latestQuotes:{},namesMap,updatedAtMap,symbols:eligible};
  const anomalies=scanMarketAnomalies(input);
  const benchmark=runLocalLatencyBenchmark({...input,iterations:options?.iterations??40});
  return {
    scannedAt:new Date().toISOString(),tradeDate,excluded,symbols,anomalies,benchmark,
    windowStart:sessions.length===21?sessions[0]:null,
    refreshedSymbols:symbols.filter(s=>refreshedSymbols.has(s)),
    syncSummary: {
      requestedSync: Boolean(options?.syncSnapshots || options?.syncBars),
      syncedQuotes,
      syncedBars:refreshedSymbols.size,
    },
  };
}

export async function optimizeMultiModelPortfolio(
  store: InvestmentStore,
  options: {
    symbols?: readonly string[];
    cashBufferPct?: number;
    maxSingleWeightPct?: number;
    syncBars?: boolean;
  },
): Promise<PortfolioOptimizationReport> {
  const rawList =
    options.symbols && options.symbols.length > 0
      ? options.symbols
      : DEFAULT_QUANT_UNIVERSE.slice(0, 5);

  const symbols = Array.from(new Set(rawList.map((s) => parseAShareSymbol(normalizeAShareSymbolInput(s)).symbol))).slice(0, 12);
  if (symbols.length < 2) {
    throw new Error('多模型组合优化至少需要 2 只 A 股标的');
  }

  await Promise.all(
    symbols.map(async (sym) => {
      const existing = store.getDailyBars(sym, 'day', 'QFQ');
      if (options.syncBars || existing.length < 25) {
        try {
          await syncKlineBars(store, sym, 'day', 'QFQ');
        } catch {
          // Leave existing cached bars untouched if upstream fails
        }
      }
    }),
  );

  const barsBySymbol = store.getDailyBarsMap(symbols, 'day', 'QFQ');
  const namesMap: Record<string, string> = {};
  for (const inst of store.listInstruments()) {
    namesMap[inst.symbol] = inst.name;
  }

  return runMultiModelPortfolioOptimization({
    barsBySymbol,
    namesMap,
    symbols,
    cashBufferPct: options.cashBufferPct,
    maxSingleWeightPct: options.maxSingleWeightPct,
  });
}

export async function applyOptimizerWeightsToPolicy(
  store: InvestmentStore,
  portfolioId: string,
  input: {
    method: PortfolioOptimizerMethod;
    weights: Array<{ symbol: string; targetWeightPct: number }>;
    cashBufferPct: number;
    maxSingleWeightPct: number;
  },
): Promise<PortfolioGovernanceSnapshot> {
  if (!Array.isArray(input.weights) || input.weights.length === 0) {
    throw new Error('缺少可导入的目标权重序列');
  }
  const cash = input.cashBufferPct;
  const cap = input.maxSingleWeightPct;
  if (!Number.isFinite(cash) || cash < 0 || cash > 100 ||
      !Number.isFinite(cap) || cap < 1 || cap > 100) {
    throw new Error('目标方案的现金或单票约束无效');
  }
  const normalized = input.weights.map((w) => {
    if (!Number.isFinite(w.targetWeightPct) || w.targetWeightPct < 0 ||
        w.targetWeightPct > cap || Number(w.targetWeightPct.toFixed(2)) !== w.targetWeightPct) {
      throw new Error('目标权重无效或超出单票上限，请重新测算');
    }
    return {
      symbol: parseAShareSymbol(normalizeAShareSymbolInput(w.symbol)).symbol,
      targetWeightPct: w.targetWeightPct,
      rationale: `${input.method} 多模型资产配置权重导入`,
    };
  });
  const total = normalized.reduce((sum, w) => sum + w.targetWeightPct, 0);
  if (total <= 0 || total + cash > 100 + 1e-8) {
    throw new Error('方案为空或超过现金约束，请重新测算');
  }
  // Import targets only. M4 validates them against the currently saved policy.
  return updatePortfolioPolicyAndMonitor(store, portfolioId, {
    targetWeights: normalized,
    syncQuotes: false,
  });
}

const VALID_ROLES = new Set<ModelExperimentRole>(['CHAMPION', 'CHALLENGER', 'ARCHIVED']);

export function registerModelExperiment(
  store: InvestmentStore,
  input: {
    modelName: string;
    modelType: 'OPTIMIZER' | 'FACTOR';
    role?: ModelExperimentRole;
    parametersSummary: string;
    annualReturnPct: number;
    sharpeRatio: number;
    maxDrawdownPct: number;
    cvar95DailyPct?: number | null;
    pitVerified?: boolean;
    notes?: string;
  },
): ModelExperimentRecord {
  const modelName = input.modelName.trim();
  if (!modelName) {
    throw new Error('请填写模型实验名称 modelName');
  }
  if (input.modelType !== 'OPTIMIZER' && input.modelType !== 'FACTOR') {
    throw new Error('modelType 必须为 OPTIMIZER 或 FACTOR');
  }
  const role: ModelExperimentRole = input.role && VALID_ROLES.has(input.role) ? input.role : 'CHALLENGER';
  if (role === 'CHAMPION' && input.pitVerified !== true) throw new Error('未验证时点的模型不可晋级');
  const now = new Date().toISOString();

  return store.saveModelExperiment({
    experimentId: `exp-${crypto.randomUUID().slice(0, 8)}`,
    modelName,
    modelType: input.modelType,
    role,
    parametersSummary: input.parametersSummary.trim() || '默认研究参数',
    annualReturnPct: Number(Number(input.annualReturnPct).toFixed(2)),
    sharpeRatio: Number(Number(input.sharpeRatio).toFixed(2)),
    maxDrawdownPct: Number(Number(input.maxDrawdownPct).toFixed(2)),
    cvar95DailyPct:
      typeof input.cvar95DailyPct === 'number' && Number.isFinite(input.cvar95DailyPct)
        ? Number(input.cvar95DailyPct.toFixed(2))
        : null,
    pitVerified: input.pitVerified === true,
    notes: (input.notes ?? '').trim() || '量化模型实验登记',
    createdAt: now,
    updatedAt: now,
  });
}

export function updateModelExperimentRole(
  store: InvestmentStore,
  experimentId: string,
  role: ModelExperimentRole,
  notes?: string,
): ModelExperimentRecord {
  if (!VALID_ROLES.has(role)) {
    throw new Error(`不支持的实验角色: ${role}`);
  }
  if (role === 'CHAMPION' && !store.getModelExperimentById(experimentId)?.pitVerified) {
    throw new Error('未验证时点的模型不可晋级');
  }
  const updated = store.updateModelExperimentRole(experimentId, role, notes);
  if (!updated) {
    throw new Error(`未找到模型实验记录: ${experimentId}`);
  }
  return updated;
}

export function getM6SidecarReadinessStatus(store: InvestmentStore, rootDir: string) {
  const relPath = 'sidecar/windows_qmt_sidecar_readonly.py';
  const fullPath = path.join(rootDir, relPath);
  const exists = fs.existsSync(fullPath);
  const preview = exists ? fs.readFileSync(fullPath, 'utf8') : '';

  return {
    executionChannel: 'DISABLED_PLAN_ONLY' as const,
    liveBrokerUnlocked: false,
    sidecarContractMode: 'READ_ONLY_ONLY' as const,
    blockerReason:
      '实盘券商自动委托通道当前物理锁定：尚未接入本机 Windows MiniQMT/XtQuant 实例与券商只读授权配置。',
    sidecarTemplatePath: relPath,
    sidecarTemplateExists: exists,
    sidecarTemplateLines: exists ? preview.split('\n').length : 0,
    sidecarTemplatePreview: preview,
    killSwitch: store.getKillSwitchState(),
  };
}

export async function getPortfolioAttributionReport(
  store: InvestmentStore,
  portfolioId: string,
  options?: {
    benchmarkSymbol?: string;
    syncBars?: boolean;
  },
): Promise<PortfolioAttributionReport> {
  const portfolios = store.listPortfolios();
  if (!portfolios.some((p) => p.id === portfolioId)) {
    throw new Error(`未找到组合账簿: ${portfolioId}`);
  }

  const benchmarkSymbol = options?.benchmarkSymbol?.trim()
    ? parseAShareSymbol(normalizeAShareSymbolInput(options.benchmarkSymbol.trim())).symbol
    : '000001.SH';

  const entries = store.getLedgerEntries(portfolioId);
  const tradePlans = store.listTradePlans(portfolioId, 20);

  const symbolSet = new Set<string>();
  for (const e of entries) {
    if (e.symbol) symbolSet.add(e.symbol);
  }
  for (const plan of tradePlans) {
    for (const leg of plan.legs) {
      symbolSet.add(leg.symbol);
    }
  }
  const holdingSymbols = Array.from(symbolSet);

  if (options?.syncBars) {
    const toSync = Array.from(new Set([...holdingSymbols, benchmarkSymbol]));
    await Promise.all(
      toSync.map(async (sym) => {
        try {
          await syncKlineBars(store, sym, 'day', 'QFQ');
          if (sym !== benchmarkSymbol && store.getCurrentMarket() === undefined) {
            await syncSnapshotWithFailover(store, sym);
          }
        } catch {
          // Preserve cached real data if upstream times out
        }
      }),
    );
  } else {
    const cachedBench =
      store.getDailyBars(benchmarkSymbol, 'day', 'QFQ').length > 0
        ? store.getDailyBars(benchmarkSymbol, 'day', 'QFQ')
        : store.getDailyBars(benchmarkSymbol, 'day', 'NONE');
    if (cachedBench.length < 15) {
      // Lazily populate benchmark bars only if completely uncached; safe non-blocking
      try {
        await syncKlineBars(store, benchmarkSymbol, 'day', 'QFQ');
      } catch {
        // ignore offline
      }
    }
  }

  const barsBySymbol = store.getDailyBarsMap(holdingSymbols, 'day', 'QFQ');
  const benchQfq = store.getDailyBars(benchmarkSymbol, 'day', 'QFQ');
  let benchmarkBars =
    benchQfq.length > 0 ? benchQfq : store.getDailyBars(benchmarkSymbol, 'day', 'NONE');
  const asOfDate = getAShareSessionState().shanghaiDate;
  const live = store.getCurrentMarket() !== undefined;
  const board = store.getCurrentBoard();
  // An unrelated missing index can make the board partial. Only the selected
  // benchmark's own checked quote and previous close determine its eligibility.
  const index = live ? board?.quotes.find(q => q.symbol === benchmarkSymbol) : undefined;
  const previous = store.getTradingCalendarDay(asOfDate)?.pretradeDate;
  const priorIndex = benchmarkBars.find(b => b.date === previous);
  let benchmarkAligned = false;
  // A temporary endpoint for this calculation only. Never write it to the
  // completed daily series or compare a live portfolio with yesterday's index.
  if (index && index.eventTime.slice(0, 10) === asOfDate && priorIndex && index.prevClose !== null &&
      Math.abs(priorIndex.close - index.prevClose) <= 0.01 && index.openPrice !== null &&
      index.lowPrice !== null && index.highPrice !== null && index.volumeLots !== null) {
    benchmarkBars = [...benchmarkBars.filter(b => b.date < asOfDate), {
      date: asOfDate, open: index.openPrice, high: index.highPrice, low: index.lowPrice,
      close: index.lastPrice, volumeLots: index.volumeLots, adjustment: 'NONE',
      source: index.source, origin: index.origin,
    }];
    benchmarkAligned = true;
  }
  const latestPrices = live ? store.getPriceMarksAt(asOfDate) : store.getLatestPricesMap();
  // The historical attribution engine can carry forward old closes. Do not let
  // that convention silently value an open position during a feed outage.
  if (board || live) {
    const positions = computePortfolioState(entries, latestPrices, asOfDate).positions;
    const missing = positions.filter(p => p.marketPriceCny === null).map(p => p.symbol);
    if (missing.length) throw new Error('组合归因 UNAVAILABLE · 持仓缺少有效报价 ' + missing.join('、'));
  }
  const namesMap: Record<string, string> = {};
  for (const symbol of holdingSymbols) {
    namesMap[symbol] = latestPrices[symbol]?.name ?? store.getInstrument(symbol)?.name ?? symbol;
  }

  const report = computePortfolioAttribution({
    portfolioId,
    entries,
    latestPrices,
    barsBySymbol,
    benchmarkBars,
    benchmarkSymbol,
    tradePlans,
    namesMap,
    asOfDate,
  });
  if (board || live) {
    const missing = new Set(tradePlans.filter(plan => plan.legs.some(leg => !latestPrices[leg.symbol]))
      .map(plan => plan.planId));
    for (const item of report.counterfactuals) {
      if (!missing.has(item.planId)) continue;
      item.holdMarkToMarketDeltaCny = null;
      item.proposedMarkToMarketDeltaCny = null;
      item.strategyAlphaCny = null;
      item.evaluationNote = 'UNAVAILABLE · 部分调仓标的缺少有效报价。';
    }
  }
  if (live) {
    if (!benchmarkAligned) {
      const last = report.navSeries.at(-1);
      if (last?.date === asOfDate) last.benchmarkNav = null;
      report.benchmarkCumulativePct = null;
      report.excessReturnPct = null;
    }
    report.coverageNote = (benchmarkAligned
      ? '期末持仓和基准按盘中报价估值。'
      : '期末持仓按盘中报价估值，基准未对齐，暂停计算超额收益。') + report.coverageNote;
  }
  return report;
}

export function getCachedMarketBreadthSummary(
  store: InvestmentStore,
): CachedMarketBreadthSummary {
  return summarizeCachedMarketBreadth(store.marketBreadthRows());
}

