import {compareStatement, recordStatement} from './src/server/portfolioReconciliation.ts';
import { validTradingDate, usableMark } from './src/core/quoteTime.ts';
import 'dotenv/config';
import { localScope } from './src/server/researchEvidence.ts';
import {withFollowup,readForecastArchive} from './src/server/stockFollowup.ts';
import { registerForecastLedger } from './src/server/forecastLedger.ts';
import { registerPredictionEvaluation } from './src/server/predictionEvaluationService.ts';
import {registerForwardBook} from './src/server/forwardBook.ts';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculatePriceLimits,
  evaluatePreTradeRisk,
  normalizeAShareSymbolInput,
  parseAShareSymbol,
  roundCnyCents,
} from './src/core/ashareRules.ts';
import { getAShareSessionState, getShanghaiParts } from './src/core/calendar.ts';
import { computePortfolioState, estimateAShareFees } from './src/core/ledger.ts';
import {registerLiveMarket} from './src/server/marketFeed.ts';
import {registerTerminalDepth} from './src/server/terminalDepth.ts';
import {registerStrategyHistory} from './src/server/strategyHistory.ts';
import { registerMinuteMarket } from './src/server/minuteMarket.ts';
import {registerLeaderDesk} from './src/server/leaderDesk.ts';
import {registerCrossThemes} from './src/server/crossThemes.ts';
import {registerPullbacks} from './src/server/pullbackResearch.ts';
import { registerThemes } from './src/server/strategyThemes.ts';
import { registerDiscovery } from './src/server/intelligenceGateway.ts';
import {
  compareSymbolsSeries,
  fetchMarketPanorama,
  searchAShareStocks,
  syncSnapshotWithFailover,
  syncTerminalBundle,
} from './src/server/marketService.ts';
import {
  getTushareRuntimeStatus,
  probeTushareConnection,
  syncTushareStockDirectory,
  syncTushareTradeCalendar,
} from './src/server/tushareService.ts';
import {
  HARNESS_READONLY_TOOLS,
  HARNESS_SKILLS,
  runBuiltInInjectionAuditSuite,
} from './src/core/harnessGuard.ts';
import {
  cancelResearchRun,
  getDeepSeekRuntimeConfig,
  getEffectiveHarnessSkills,
  pauseResearchRun,
  promoteRunToOpportunityThesis,
  resumeResearchRun,
  reviewResearchRun,
  startResearchRun,
} from './src/server/aiHarnessService.ts';
import {
  attachHoldingsMatch,
  ingestCninfoAnnouncementPdf,
  syncAndListAnnouncementsForHub,
} from './src/server/intelligenceService.ts';
import {
  PromptInjectionBlockedError,
  askDeepSeekIntelligenceQa,
  getMidShortFactorAnalysis,
  promoteQaToOpportunityThesis,
  syncSymbolDataForFactors,
} from './src/server/intelligenceQaService.ts';
import {
  getShortTermRadarView,
  promoteShortTermForecastToThesis,
  runDeepSeekShortTermForecast,
  syncFullMarketShortTermRadar,
} from './src/server/shortTermRadarService.ts';
import {
  getMarketSectorStructureView,
  runDeepSeekMarketSectorAnalysis,
  syncMarketSectorStructure,
} from './src/server/marketSectorService.ts';
import { FACTOR_CATALOG } from './src/core/quantEngine.ts';
import {
  DEFAULT_QUANT_UNIVERSE,
  assertValidThesisStatus,
  createOpportunityThesisCard,
  getLiveQuantScreener,
  runDcfForSymbol,
  syncEastmoneyFinancialStatements,
  syncUniverseAndRunFactorBacktest,
} from './src/server/quantValuationService.ts';
import {
  getStockFullDiagnosis,
  promoteStockForecastToThesis,
  runDeepSeekStockForecast,
} from './src/server/stockPredictiveService.ts';
import {
  generateAndSaveTradePlan,
  getPortfolioGovernanceSnapshot,
  updatePortfolioPolicyAndMonitor,
} from './src/server/portfolioM4Service.ts';
import { toggleGlobalKillSwitch, getRiskQuote, orderCapacity } from './src/server/executionM5Service.ts';
import {
  applyOptimizerWeightsToPolicy,
  getCachedMarketBreadthSummary,
  getM6SidecarReadinessStatus,
  getPortfolioAttributionReport,
  optimizeMultiModelPortfolio,
  registerModelExperiment,
  scanWatchlistAnomaliesAndBenchmark,
  updateModelExperimentRole,
} from './src/server/advancedM7Service.ts';
import { InvestmentStore } from './src/server/storage.ts';
import type {
  AdjustmentType,
  DcfAssumptionInput,
  FactorBacktestConfig,
  FactorId,
  HarnessSkillId,
  LedgerEntry,
  LedgerEntryType,
  MarketProbeBundle,
  ModelExperimentRole,
  OrderSide,
  PortfolioOptimizerMethod,
  QuantLiveScreenerMode,
  Timeframe,
} from './src/domain/types.ts';

const PORT = Number(process.env.PORT || 3014);
const ROOT_DIR = process.cwd();
const DB_PATH = path.join(ROOT_DIR, 'data', 'investment_os.db');

const store = new InvestmentStore(DB_PATH, true);

function getStoreSessionState(now: Date = new Date()) {
  const parts = getShanghaiParts(now);
  const cal = store.getTradingCalendarDay(parts.dateStr, 'SSE');
  return getAShareSessionState(now, cal);
}

// Production mode: project governance/build doc inspectors intentionally omitted.

async function runRealMarketProbe(rawSymbol: string): Promise<MarketProbeBundle> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const [bundle,probe]=await Promise.all([
    syncTerminalBundle(store,parsed.symbol,'day','QFQ'),probeTushareConnection(parsed.symbol),
  ]);
  return {symbol:parsed.symbol,probedAt:new Date().toISOString(),endpoints:[probe],
    primarySnapshot:store.getCurrentMarket()?bundle.intraday??null:bundle.snapshot,crossCheckSnapshots:[],dailyBars:bundle.bars.slice(-15),announcements:bundle.announcements};
}

async function startServer() {
  const app = express();
  app.use(express.json());
  registerMinuteMarket(app,store);
  registerTerminalDepth(app,store);
  registerStrategyHistory(app,store,path.join(ROOT_DIR,'data','strategy-lab.sqlite'));
  const feed=registerLiveMarket(app,store,path.join(ROOT_DIR,'data','market-feed.sqlite'));
  const {gateway,stockBrief}=registerDiscovery(app,store,path.join(ROOT_DIR,'data','discovery.db'));
  registerForecastLedger(app,store,gateway);
  registerPredictionEvaluation(app,store,gateway.db);
  registerForwardBook(app,store);
  registerThemes(app,store,gateway.db);
  registerLeaderDesk(app,store,gateway.db);
  registerCrossThemes(app,store,gateway.db);
  registerPullbacks(app,store,gateway.db);

  app.get('/api/system/status', (_req, res) => {
    const marketSession = getStoreSessionState();
    const ds = getDeepSeekRuntimeConfig();
    const tushareStatus = getTushareRuntimeStatus();
    const killSwitch = store.getKillSwitchState();
    const overviewMetrics = store.getOverviewMetrics();
    const portfolios = store.listPortfolios();
    const primaryPortfolioMeta = portfolios[0] ?? null;

    let primaryPortfolio: {
      id: string;
      name: string;
      cashCny: number;
      totalMarketValueCny: number | null;
      totalEquityCny: number | null;
      positionsCount: number;
      realizedPnlCny: number;
      unrealizedPnlCny: number | null;
    } | null = null;

    if (primaryPortfolioMeta) {
      const entries = store.getLedgerEntries(primaryPortfolioMeta.id);
      const latestPrices = store.getPriceMarksAt(getAShareSessionState().shanghaiDate);
      const computed = computePortfolioState(entries, latestPrices, marketSession.shanghaiDate);
      primaryPortfolio = {
        id: primaryPortfolioMeta.id,
        name: primaryPortfolioMeta.name,
        cashCny: computed.cashCny,
        totalMarketValueCny: computed.totalMarketValueCny,
        totalEquityCny: computed.totalEquityCny,
        positionsCount: computed.positions.length,
        realizedPnlCny: computed.realizedPnlCny,
        unrealizedPnlCny: computed.unrealizedPnlCny,
      };
    }

    res.json({
      projectName: 'Investment OS',
      operationMode: 'RESEARCH_AND_RISK_CONTROL',
      timezone: 'Asia/Shanghai',
      currency: 'CNY',
      marketSession,
      storageStatus: 'SQLite WAL (data/investment_os.db)',
      deepseekConfigured: ds.configured,
      deepseekModel: ds.model,
      tushareConfigured: tushareStatus.configured,
      tushareStatus,
      killSwitch,
      overviewMetrics,
      primaryPortfolio,
      tradingAuthorization: {
        status: 'DISABLED',
        executionChannel: 'DISABLED_PLAN_ONLY',
        brokerAdapter: '未接入本机券商通道（当前为人工复核与只读核验）',
        reason: '所有再平衡方案与事前风控均经独立规则校验后供人工决策，未授权任何自动实盘发单',
      },
      serverTimeIso: new Date().toISOString(),
    });
  });

  app.get('/api/market/probe', async (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol : '600519.SH';
    let normalized = rawSymbol;
    try {
      normalized = normalizeAShareSymbolInput(rawSymbol);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '无效的证券代码参数',
      });
      return;
    }
    const bundle = await runRealMarketProbe(normalized);
    res.json(bundle);
  });

  app.get('/api/terminal/stock-diagnosis', async (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
      ? req.query.symbol.trim()
      : '600519.SH';
    const autoSync = req.query.sync === '1' || req.query.sync === 'true';
    try {
      const diagnosis = await getStockFullDiagnosis(store, rawSymbol, {
        autoSyncIfMissing: autoSync,stockBrief,
      });
      res.json({ diagnosis });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '个股全维前瞻诊断计算失败',
      });
    }
  });

  // Broker-style Full A-Share Search & Terminal Endpoints
  app.get('/api/terminal/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limitRaw = Number(req.query.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(60, Math.floor(limitRaw)) : 25;
    try {
      const results = await searchAShareStocks(store, q, limit);
      res.json({
        query: q,
        results,
        totalCachedInstruments: store.getOverviewMetrics().instrumentsCount,
        tushareConfigured: getTushareRuntimeStatus().configured,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '股票检索失败' });
    }
  });

  app.get('/api/tushare/status', (_req, res) => {
    res.json({
      ...getTushareRuntimeStatus(),
      totalCachedInstruments: store.getOverviewMetrics().instrumentsCount,
    });
  });

  app.post('/api/tushare/sync-directory', async (_req, res) => {
    try {
      const outcome = await syncTushareStockDirectory(store);
      res.json({
        ok: true,
        ...outcome,
        status: getTushareRuntimeStatus(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Tushare 全市场股票列表同步失败',
      });
    }
  });

  app.post('/api/tushare/sync-calendar', async (_req, res) => {
    try {
      const outcome = await syncTushareTradeCalendar(store);
      res.json({
        ok: true,
        ...outcome,
        status: getTushareRuntimeStatus(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Tushare 交易日历同步失败',
      });
    }
  });

  app.get('/api/terminal/instruments', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const board = typeof req.query.board === 'string' ? req.query.board : undefined;
    const watchlistOnly = req.query.watchlistOnly === '1' || req.query.watchlistOnly === 'true';
    res.json({
      instruments: store.listInstruments(q, 120, { board, watchlistOnly }),
      totalCount: store.getOverviewMetrics().instrumentsCount,
      session: getStoreSessionState(),
    });
  });

  app.post('/api/terminal/watchlist', (req, res) => {
    const { symbol, inWatchlist, name } = req.body as {
      symbol?: string;
      inWatchlist?: boolean;
      name?: string;
    };
    if (typeof symbol !== 'string' || typeof inWatchlist !== 'boolean') {
      res.status(400).json({ error: '请提供有效的 symbol 与 inWatchlist 参数' });
      return;
    }
    try {
      const parsed = parseAShareSymbol(normalizeAShareSymbolInput(symbol));
      store.upsertInstrument(parsed.symbol, typeof name === 'string' ? name : undefined, inWatchlist);
      res.json({ ok: true, symbol: parsed.symbol, instruments: store.listInstruments() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '无效证券代码' });
    }
  });

  app.get('/api/terminal/sync', async (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol : '600519.SH';
    const rawTf = typeof req.query.timeframe === 'string' ? req.query.timeframe : 'day';
    const rawAdj = typeof req.query.adjustment === 'string' ? req.query.adjustment : 'QFQ';

    if (rawTf !== 'day' && rawTf !== 'week' && rawTf !== 'month') {
      res.status(400).json({ error: 'timeframe 仅支持 day / week / month' });
      return;
    }
    if (rawAdj !== 'QFQ' && rawAdj !== 'NONE') {
      res.status(400).json({ error: 'adjustment 仅支持 QFQ / NONE' });
      return;
    }
    let normalized = rawSymbol;
    try {
      normalized = normalizeAShareSymbolInput(rawSymbol);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '无效证券代码' });
      return;
    }

    const stream=req.query.trace==='1';
    res.set('Cache-Control','no-store');
    const send=(event:unknown)=>{if(!res.destroyed && !res.writableEnded)res.write(JSON.stringify(event)+'\n')};
    if(stream)res.type('application/x-ndjson');
    try {
      const bundle = await syncTerminalBundle(store, normalized, rawTf, rawAdj,
        rawTf==='day' && req.query.limit==='1200' ? 1200 : Number(req.query.limit)===480 ? 480 : 120,
        stream ? step=>send({step}) : undefined);
      if(stream){send({bundle});res.end()}else res.json(bundle);
    } catch {
      const failure={origin:'UNAVAILABLE',error:'终端同步失败，请检查服务与证券代码'};
      if(stream){send(failure);res.end()}else res.status(502).json(failure);
    }
  });

  app.get('/api/terminal/quality', (_req, res) => {
    res.json({
      events: store.getQualityEvents(undefined, 40),
      latencyStats: store.getLatencyStats(),
    });
  });

  app.get('/api/terminal/panorama', async (_req, res) => {
    try {
      const panorama = await fetchMarketPanorama(store);
      res.json(panorama);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '市场全景获取失败',
      });
    }
  });

  app.get('/api/terminal/compare', async (req, res) => {
    const rawSymbols = typeof req.query.symbols === 'string' ? req.query.symbols : '';
    const rawTf = typeof req.query.timeframe === 'string' ? req.query.timeframe : 'day';
    const rawAdj = typeof req.query.adjustment === 'string' ? req.query.adjustment : 'QFQ';
    if (rawTf !== 'day' && rawTf !== 'week' && rawTf !== 'month') {
      res.status(400).json({ error: 'timeframe 仅支持 day / week / month' });
      return;
    }
    if (rawAdj !== 'QFQ' && rawAdj !== 'NONE') {
      res.status(400).json({ error: 'adjustment 仅支持 QFQ / NONE' });
      return;
    }
    const list = rawSymbols
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length === 0) {
      res.status(400).json({ error: '请提供至少 1 个对比标的 symbols 参数' });
      return;
    }
    try {
      const series = await compareSymbolsSeries(
        store,
        list,
        rawTf as Timeframe,
        rawAdj as AdjustmentType,
      );
      res.json({ series });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '多标的对比行情同步失败',
      });
    }
  });

  app.get('/api/terminal/workspaces', (_req, res) => {
    res.json({ workspaces: store.listTerminalWorkspaces() });
  });

  app.post('/api/terminal/workspaces', (req, res) => {
    const body = req.body as {
      id?: string;
      name?: string;
      symbol?: string;
      timeframe?: Timeframe;
      adjustment?: AdjustmentType;
      boardFilter?: string;
      compareSymbols?: string[];
      indicators?: { ma5?: boolean; ma20?: boolean; ma60?: boolean; boll?: boolean };
    };
    if (!body.name || !body.name.trim()) {
      res.status(400).json({ error: '请提供工作区方案名称' });
      return;
    }
    try {
      const symbol = normalizeAShareSymbolInput(body.symbol || '600519.SH');
      const timeframe: Timeframe =
        body.timeframe === 'week' || body.timeframe === 'month' ? body.timeframe : 'day';
      const adjustment: AdjustmentType = body.adjustment === 'NONE' ? 'NONE' : 'QFQ';
      const saved = store.saveTerminalWorkspace({
        id: body.id,
        name: body.name,
        symbol,
        timeframe,
        adjustment,
        boardFilter: typeof body.boardFilter === 'string' ? body.boardFilter : 'ALL',
        compareSymbols: Array.isArray(body.compareSymbols) ? body.compareSymbols.slice(0, 4) : [],
        indicators: {
          ma5: Boolean(body.indicators?.ma5 ?? true),
          ma20: Boolean(body.indicators?.ma20 ?? true),
          ma60: Boolean(body.indicators?.ma60 ?? false),
          boll: Boolean(body.indicators?.boll ?? false),
        },
      });
      res.json({ workspace: saved, workspaces: store.listTerminalWorkspaces() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '保存工作区失败' });
    }
  });

  app.delete('/api/terminal/workspaces/:id', (req, res) => {
    const deleted = store.deleteTerminalWorkspace(req.params.id);
    res.json({ deleted, workspaces: store.listTerminalWorkspaces() });
  });

  // M1 Read-Only Portfolio Ledger Endpoints
  app.get('/api/portfolio/list', (_req, res) => {
    res.json({ portfolios: store.listPortfolios() });
  });

  app.get('/api/portfolio/:id/state', (req, res) => {
    const portfolioId = req.params.id;
    const portfolios = store.listPortfolios();
    const portfolio = portfolios.find((p) => p.id === portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: `未找到组合账簿: ${portfolioId}` });
      return;
    }
    const entries = store.getLedgerEntries(portfolioId);
    const today = getAShareSessionState().shanghaiDate;
    const asOfDate = String(req.query.asOfDate ?? today);
    if (!validTradingDate(asOfDate) || asOfDate > today) {
      res.status(400).json({ error: '无效的账簿截止日' });
      return;
    }
    try {
      const computed = computePortfolioState(entries, store.getPriceMarksAt(asOfDate), asOfDate);
      res.json({ portfolio, entries: entries.filter((e) => e.tradeDate <= asOfDate), computed,
        reversals: store.listLedgerReversals(portfolioId) });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : '历史流水校验未通过' });
    }
  });

  app.post('/api/portfolio/:id/entries', (req, res) => {
    const portfolioId = req.params.id;
    const portfolio = store.listPortfolios().find((p) => p.id === portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: `未找到组合账簿: ${portfolioId}` });
      return;
    }

    const body = req.body as {
      entryType?: LedgerEntryType;
      symbol?: string;
      tradeDate?: string;
      quantity?: number;
      priceCny?: number;
      amountCny?: number;
      note?: string;
    };

    const entryType = body.entryType;
    const tradeDate = body.tradeDate || getAShareSessionState().shanghaiDate;
    if (!validTradingDate(tradeDate) || tradeDate > getAShareSessionState().shanghaiDate) {
      res.status(400).json({ error: '交易日期须为有效日期且不得晚于今天' });
      return;
    }

    let candidate: Omit<LedgerEntry, 'id' | 'createdAt'>;
    try {
      if (entryType === 'DEPOSIT' || entryType === 'WITHDRAW' || entryType === 'DIVIDEND') {
        const amt = Number(body.amountCny);
        if (!Number.isFinite(amt) || roundCnyCents(amt) <= 0) {
          throw new Error('资金/分红金额必须大于 0');
        }
        let symbol: string | null = null;
        if (entryType === 'DIVIDEND' && body.symbol?.trim()) {
          symbol = parseAShareSymbol(normalizeAShareSymbolInput(body.symbol)).symbol;
        }
        candidate = {
          portfolioId,
          entryType,
          symbol,
          tradeDate,
          quantity: 0,
          priceCny: 0,
          feeCny: 0,
          taxCny: 0,
          cashDeltaCny: entryType === 'WITHDRAW' ? -roundCnyCents(amt) : roundCnyCents(amt),
          note: (body.note || '').trim(),
        };
      } else if (entryType === 'BUY' || entryType === 'SELL') {
        if (typeof body.symbol !== 'string') {
          throw new Error('买卖流水必须提供有效 A 股证券代码');
        }
        const parsed = parseAShareSymbol(normalizeAShareSymbolInput(body.symbol));
        const qty = Number(body.quantity);
        const price = Number(body.priceCny);
        if (!Number.isInteger(qty) || qty <= 0) {
          throw new Error('成交数量必须为正整数股');
        }
        if (entryType === 'BUY' && qty % 100 !== 0) {
          throw new Error('A 股买入数量必须为 100 股整数倍');
        }
        if (!Number.isFinite(price) || price <= 0 || price !== roundCnyCents(price)) {
          throw new Error('成交价格须为正数，最多两位小数');
        }
        const gross = roundCnyCents(qty * price);
        const fees = estimateAShareFees(entryType, gross);
        const feeCny = fees.commissionCny;
        const taxCny = roundCnyCents(fees.stampDutyCny + fees.transferFeeCny);
        const cashDeltaCny =
          entryType === 'BUY'
            ? -roundCnyCents(gross + feeCny + taxCny)
            : roundCnyCents(gross - feeCny - taxCny);

        candidate = {
          portfolioId,
          entryType,
          symbol: parsed.symbol,
          tradeDate,
          quantity: qty,
          priceCny: roundCnyCents(price),
          feeCny,
          taxCny,
          cashDeltaCny,
          note: (body.note || '').trim(),
        };
      } else {
        throw new Error('不支持的账簿流水类型');
      }

      // Chronological accounting validation before persisting
      const existing = store.getLedgerEntries(portfolioId);
      const simulatedList: LedgerEntry[] = [
        ...existing,
        { ...candidate, id: Number.MAX_SAFE_INTEGER, createdAt: new Date().toISOString() },
      ];
      const latestPrices = store.getPriceMarksAt(getAShareSessionState().shanghaiDate);
      computePortfolioState(simulatedList, {}, '9999-12-31');
      if (candidate.symbol) store.upsertInstrument(candidate.symbol);
      const saved = store.appendLedgerEntry(candidate);
      const finalEntries = store.getLedgerEntries(portfolioId);
      const computed = computePortfolioState(
        finalEntries,
        latestPrices,
        getAShareSessionState().shanghaiDate,
      );
      res.status(201).json({ entry: saved, entries: finalEntries, computed });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '流水校验失败' });
    }
  });

  app.delete('/api/portfolio/:id/entries/:entryId', (req, res) => {
    const portfolioId = req.params.id;
    const entryId = Number(req.params.entryId);
    if (!Number.isInteger(entryId)) {
      res.status(400).json({ error: '无效的流水 ID' });
      return;
    }
    const existing = store.getLedgerEntries(portfolioId);
    const remaining = existing.filter((e) => e.id !== entryId);
    if (remaining.length === existing.length) {
      res.status(404).json({ error: '未找到对应流水记录' });
      return;
    }
    try {
      const day = getAShareSessionState().shanghaiDate;
      const checkState = computePortfolioState(remaining, store.getPriceMarksAt(day), day);
      store.reverseLedgerEntry(portfolioId, entryId, String(req.body?.reason ?? ''));
      res.json({ entries: remaining, computed: checkState, reversals: store.listLedgerReversals(portfolioId) });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '冲销该流水会导致后续卖出持仓不足',
      });
    }
  });

  // ==========================================================================
  // M2 Intelligence Hub, CNINFO PDF Provenance & Read-Only AI Harness APIs
  // ==========================================================================

  // Local single-user workspace. Scope records server-side, never pass the book to a model.
  app.use('/api/intelligence',(req,res,next)=>{
    res.set('Cache-Control','no-store');
    try {
      const id=localScope(store,req.query.portfolioId??req.body?.portfolioId);
      if(req.body?.portfolioId!=null && id!==req.body.portfolioId)throw Error('组合范围不一致');
      res.locals.scope=id;
      next();
    }catch{res.status(400).json({error:'研究组合无效'})}
  });
  app.use('/api/intelligence/runs/:id',(req,res,next)=>{
    if(req.params.id==='start')return next();
    const run=store.getResearchRun(req.params.id);
    if(!run || run.portfolioId!==res.locals.scope){res.status(404).json({error:'当前范围无此任务'});return}
    next();
  });
  app.use('/api/intelligence/qa/:id',(req,res,next)=>{
    if(req.params.id==='ask')return next();
    const message=store.getIntelligenceQaMessage(req.params.id);
    if(!message || message.portfolioId!==res.locals.scope){res.status(404).json({error:'当前范围无此问答'});return}
    next();
  });
  app.get('/api/intelligence/announcements', async (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
      ? req.query.symbol.trim()
      : undefined;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    try {
      const symbol = rawSymbol ? parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol)).symbol : undefined;
      const items = await syncAndListAnnouncementsForHub(store, symbol, forceRefresh);
      res.json({ announcements: items, refreshed: forceRefresh });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '公告列表读取失败' });
    }
  });

  app.get('/api/intelligence/chunks/search', (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
      ? req.query.symbol.trim()
      : undefined;
    const announcementId = typeof req.query.announcementId === 'string' && req.query.announcementId.trim()
      ? req.query.announcementId.trim()
      : undefined;
    const keyword = typeof req.query.keyword === 'string' && req.query.keyword.trim()
      ? req.query.keyword.trim().slice(0, 100)
      : undefined;
    const limitRaw = Number(req.query.limit ?? 20);
    const limit = Number.isFinite(limitRaw) ? Math.min(40, Math.max(1, Math.round(limitRaw))) : 20;
    try {
      const symbol = rawSymbol ? parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol)).symbol : undefined;
      const chunks = store.searchAnnouncementChunks({ symbol, announcementId, keyword, limit });
      res.json({ chunks });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'PDF 切片检索失败' });
    }
  });

  app.post('/api/intelligence/ingest-pdf', async (req, res) => {
    const { announcementId } = req.body as { announcementId?: string };
    if (typeof announcementId !== 'string' || !announcementId.trim()) {
      res.status(400).json({ error: '请提供有效的 announcementId' });
      return;
    }
    try {
      const result = await ingestCninfoAnnouncementPdf(store, announcementId.trim());
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'CNINFO PDF 解析失败',
      });
    }
  });

  app.get('/api/intelligence/document/:announcementId', (req, res) => {
    const bundle = store.getAnnouncementDocumentBundle(req.params.announcementId);
    if (!bundle.document) {
      res.status(404).json({ error: '该公告尚未拉取解析 PDF 原文' });
      return;
    }
    res.json(bundle);
  });

  app.get('/api/intelligence/events', (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
      ? req.query.symbol.trim()
      : undefined;
    const eventType = typeof req.query.eventType === 'string' ? req.query.eventType : 'ALL';
    try {
      const symbol = rawSymbol ? parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol)).symbol : undefined;
      const rawEvents = store.listIntelligenceEvents({ symbol, eventType, limit: 60 });
      const events = attachHoldingsMatch(rawEvents, store, res.locals.scope);
      res.json({ events });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '事件流查询失败' });
    }
  });

  app.get('/api/intelligence/harness/meta', (_req, res) => {
    const ds = getDeepSeekRuntimeConfig();
    res.json({
      skills: getEffectiveHarnessSkills(store),
      tools: HARNESS_READONLY_TOOLS,
      deepseekConfigured: ds.configured,
      deepseekModel: ds.model,
      availableModels: ds.availableModels,
    });
  });

  app.post('/api/intelligence/skills/:skillId/status', (req, res) => {
    const skillId = req.params.skillId as HarnessSkillId;
    const { status } = (req.body || {}) as { status?: string };
    const exists = HARNESS_SKILLS.some((s) => s.id === skillId);
    if (!exists) {
      res.status(404).json({ error: `未找到指定 Skill: ${skillId}` });
      return;
    }
    if (status !== 'ACTIVE' && status !== 'PAUSED') {
      res.status(400).json({ error: '状态仅允许 ACTIVE 或 PAUSED' });
      return;
    }
    store.setSkillStatusOverride(skillId, status);
    res.json({ skills: getEffectiveHarnessSkills(store) });
  });

  app.get('/api/intelligence/runs', (_req, res) => {
    const runs=store.listResearchRuns(25,res.locals.scope,typeof _req.query.symbol==='string'?_req.query.symbol:null);
    res.json({
      runs,
      auditLogs:runs.flatMap(r=>store.getToolAuditLogs(r.runId,30)).sort((a,b)=>b.id-a.id).slice(0,80),
    });
  });

  app.post('/api/intelligence/runs/start', async (req, res) => {
    const body = req.body as {
      skillId?: HarnessSkillId;
      symbol?: string;
      announcementId?: string | null;
      focusPrompt?: string;
      pauseAfterStep?: number;
      requestedModel?: string | null;
      maxToolTurns?: number;
    };
    if (!body.skillId || !body.symbol) {
      res.status(400).json({ error: '请指定 skillId 与 symbol' });
      return;
    }
    try {
      const run = await startResearchRun(store, {
        portfolioId:res.locals.scope,chart:req.body.chart,
        skillId: body.skillId,
        symbol: body.symbol,
        announcementId: body.announcementId ?? null,
        focusPrompt: body.focusPrompt ?? '',
        pauseAfterStep: typeof body.pauseAfterStep === 'number' ? body.pauseAfterStep : undefined,
        requestedModel: typeof body.requestedModel === 'string' ? body.requestedModel : null,
        maxToolTurns: typeof body.maxToolTurns === 'number' ? body.maxToolTurns : undefined,
      },{stockBrief});
      res.status(201).json({
        run,
        auditLogs: store.getToolAuditLogs(run.runId, 30),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '启动研究任务失败' });
    }
  });

  app.post('/api/intelligence/runs/:runId/resume', async (req, res) => {
    const body = (req.body || {}) as { focusPrompt?: string };
    try {
      const run = await resumeResearchRun(store, req.params.runId, body.focusPrompt ?? '');
      res.json({
        run,
        auditLogs: store.getToolAuditLogs(run.runId, 30),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '恢复研究任务失败' });
    }
  });

  app.post('/api/intelligence/runs/:runId/pause', (req, res) => {
    try {
      const run = pauseResearchRun(store, req.params.runId);
      res.json({ run });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '暂停研究任务失败' });
    }
  });

  app.post('/api/intelligence/runs/:runId/cancel', (req, res) => {
    try {
      const run = cancelResearchRun(store, req.params.runId);
      res.json({ run });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '取消研究任务失败' });
    }
  });

  app.post('/api/intelligence/runs/:runId/review', (req, res) => {
    const body = (req.body || {}) as { reviewStatus?: string; reviewNote?: string };
    if (
      body.reviewStatus !== 'PENDING_REVIEW' &&
      body.reviewStatus !== 'APPROVED' &&
      body.reviewStatus !== 'REJECTED'
    ) {
      res.status(400).json({ error: '复核状态仅允许 PENDING_REVIEW / APPROVED / REJECTED' });
      return;
    }
    try {
      const run = reviewResearchRun(store, req.params.runId, body.reviewStatus, body.reviewNote ?? '');
      res.json({ run });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '提交人工复核失败' });
    }
  });

  app.post('/api/intelligence/runs/:runId/promote-thesis', (req, res) => {
    try {
      const result = promoteRunToOpportunityThesis(store, req.params.runId);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '沉淀为机会研究假设失败' });
    }
  });

  app.post('/api/intelligence/injection-audit', (_req, res) => {
    const cases = runBuiltInInjectionAuditSuite();
    const blockedCount = cases.filter((c) => c.blocked).length;
    res.json({
      executedAt: new Date().toISOString(),
      totalCases: cases.length,
      blockedCount,
      passRatePct: Math.round((blockedCount / cases.length) * 100),
      cases,
    });
  });

  // Mid-Short Term (5-60 Trading Days) Factor Decomposition & DeepSeek Grounded Q&A
  app.get('/api/intelligence/factor-analysis', (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
      ? req.query.symbol.trim()
      : '600519.SH';
    try {
      const analysis = getMidShortFactorAnalysis(store, rawSymbol,res.locals.scope);
      res.json({ analysis });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '中短线因子拆解计算失败' });
    }
  });

  app.post('/api/intelligence/factor-analysis/sync', async (req, res) => {
    const { symbol } = (req.body || {}) as { symbol?: string };
    if (typeof symbol !== 'string' || !symbol.trim()) {
      res.status(400).json({ error: '请提供有效 A 股代码 symbol' });
      return;
    }
    try {
      const result = await syncSymbolDataForFactors(store, symbol.trim());
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '同步因子数据源失败' });
    }
  });

  app.get('/api/intelligence/qa', (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
      ? req.query.symbol.trim()
      : '600519.SH';
    try {
      const symbol = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol)).symbol;
      res.json({
        symbol,
        messages: store.listIntelligenceQaMessages(symbol, 30,res.locals.scope),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '读取智能问答历史失败' });
    }
  });

  app.post('/api/intelligence/qa/ask', async (req, res) => {
    const body = (req.body || {}) as {
      symbol?: string;
      question?: string;
      mode?: 'QA' | 'DEEP_REPORT';
      requestedModel?: string | null;
      announcementId?: string | null;
    };
    if (typeof body.symbol !== 'string' || !body.symbol.trim()) {
      res.status(400).json({ error: '请提供有效 A 股代码 symbol' });
      return;
    }
    if (typeof body.question !== 'string' || !body.question.trim()) {
      res.status(400).json({ error: '请输入有效研究问题或深度研报指令' });
      return;
    }
    try {
      const message = await askDeepSeekIntelligenceQa(store, {
        portfolioId:res.locals.scope,
        symbol: body.symbol.trim(),
        question: body.question.trim(),
        mode: body.mode === 'DEEP_REPORT' ? 'DEEP_REPORT' : 'QA',
        requestedModel: typeof body.requestedModel === 'string' ? body.requestedModel : null,
        announcementId: typeof body.announcementId === 'string' ? body.announcementId : null,
      });
      res.status(201).json({ message });
    } catch (err) {
      if (err instanceof PromptInjectionBlockedError) {
        res.status(400).json({
          error: err.message,
          blockedInjectionSignals: err.matchedSignals,
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'DeepSeek 智能问答执行失败' });
    }
  });

  app.delete('/api/intelligence/qa', (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
      ? req.query.symbol.trim()
      : '';
    if (!rawSymbol) {
      res.status(400).json({ error: '请指定待清空问答历史的标的 symbol' });
      return;
    }
    try {
      const symbol = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol)).symbol;
      const deletedCount = store.clearIntelligenceQaMessages(symbol,res.locals.scope);
      res.json({ ok: true, symbol, deletedCount });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '清空智能问答历史失败' });
    }
  });

  app.post('/api/intelligence/qa/:messageId/promote-thesis', (req, res) => {
    try {
      const result = promoteQaToOpportunityThesis(store, req.params.messageId);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '沉淀机会研究假设失败' });
    }
  });

  // Short-Term A-Share Leader Recognition, Market Sentiment Cycle & DeepSeek Anticipation Radar
  app.get('/api/intelligence/short-term-radar', (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
      ? req.query.symbol.trim()
      : undefined;
    try {
      const data = getShortTermRadarView(store, rawSymbol);
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '读取短线情绪与龙头雷达失败' });
    }
  });

  app.post('/api/intelligence/short-term-radar/sync', async (req, res) => {
    const { symbol } = (req.body || {}) as { symbol?: string };
    try {
      const snapshot = await syncFullMarketShortTermRadar(
        store,
        typeof symbol === 'string' && symbol.trim() ? symbol.trim() : undefined,
      );
      res.json({
        snapshot,
        forecasts: store.listShortTermAiForecasts(10),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '同步全市场短线行情与快讯失败' });
    }
  });

  app.post('/api/intelligence/short-term-radar/ai-forecast', async (req, res) => {
    const body = (req.body || {}) as {
      symbol?: string;
      focusQuestion?: string;
      requestedModel?: string | null;
    };
    const focusSymbol = typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : '600519.SH';
    const focusQuestion = typeof body.focusQuestion === 'string' ? body.focusQuestion.trim() : '';
    if (!focusQuestion) {
      res.status(400).json({ error: '请输入短线龙头与情绪预判指令' });
      return;
    }
    try {
      const forecast = await runDeepSeekShortTermForecast(store, {
        focusSymbol,
        focusQuestion,
        requestedModel: typeof body.requestedModel === 'string' ? body.requestedModel : null,
      });
      res.status(201).json({ forecast });
    } catch (err) {
      if (err instanceof PromptInjectionBlockedError) {
        res.status(400).json({
          error: err.message,
          blockedInjectionSignals: err.matchedSignals,
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'DeepSeek 短线预判执行失败' });
    }
  });

  app.post('/api/intelligence/short-term-radar/ai-forecast-stream', async (req, res) => {
    const body = (req.body || {}) as {
      symbol?: string;
      focusQuestion?: string;
      requestedModel?: string | null;
    };
    const focusSymbol = typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : '600519.SH';
    const focusQuestion = typeof body.focusQuestion === 'string' ? body.focusQuestion.trim() : '';
    if (!focusQuestion) {
      res.status(400).json({ error: '请输入短线龙头与情绪预判指令' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (eventName: string, payload: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const forecast = await runDeepSeekShortTermForecast(
        store,
        {
          focusSymbol,
          focusQuestion,
          requestedModel: typeof body.requestedModel === 'string' ? body.requestedModel : null,
        },
        {
          onProgress: (ev) => sendEvent('progress', ev),
        },
      );
      sendEvent('complete', { forecast });
      res.end();
    } catch (err) {
      if (err instanceof PromptInjectionBlockedError) {
        sendEvent('error', {
          error: err.message,
          blockedInjectionSignals: err.matchedSignals,
        });
      } else {
        sendEvent('error', {
          error: err instanceof Error ? err.message : 'DeepSeek 短线预判执行失败',
        });
      }
      res.end();
    }
  });

  app.post('/api/intelligence/short-term-radar/forecasts/:forecastId/promote-thesis', (req, res) => {
    const body = (req.body || {}) as { pickSymbol?: string };
    try {
      const result = promoteShortTermForecastToThesis(
        store,
        req.params.forecastId,
        typeof body.pickSymbol === 'string' && body.pickSymbol.trim() ? body.pickSymbol.trim() : undefined,
      );
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '沉淀短线先手研究假设失败' });
    }
  });

  // ==========================================================================
  // Individual Stock 360° Predictive DeepSeek Forecast APIs (SSE + SQLite)
  // ==========================================================================

  app.get('/api/intelligence/forecast-review', (_req,res)=>{
    try{res.set('Cache-Control','no-store').json(readForecastArchive(store))}
    catch{res.status(500).json({error:'无法读取情景档案和交易日历'})}
  });
  app.get('/api/intelligence/stock-forecasts', (req, res) => {
    const rawSymbol =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : undefined;
    const limitRaw = Number(req.query.limit ?? 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(25, Math.max(1, Math.floor(limitRaw))) : 10;
    try {
      const symbol = rawSymbol
        ? parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol)).symbol
        : undefined;
      const existing=store.listStockAiForecasts(symbol,limit);
      const include=req.query.include;
      if(symbol&&typeof include==='string'&&/^stkf-[a-f0-9]{8}$/.test(include)&&!existing.some(f=>f.forecastId===include)){
        const archived=store.getStockAiForecast(include);
        if(archived?.symbol===symbol)existing.push(archived);
      }
      res.json({symbol:symbol??null,forecasts:withFollowup(store,existing)});
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '读取个股前瞻记录失败' });
    }
  });

  app.post('/api/intelligence/stock-forecast-stream', async (req, res) => {
    const body = (req.body || {}) as {
      symbol?: string;
      horizon?: string;
      question?: string;
      requestedModel?: string | null;
    };
    const rawSymbol = typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : '';
    if (!rawSymbol) {
      res.status(400).json({ error: '请提供有效 A 股代码 symbol' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (eventName: string, payload: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const forecast = await runDeepSeekStockForecast(
        store,
        {
          symbol: rawSymbol,
          horizon: typeof body.horizon === 'string' ? body.horizon : 'SHORT_1_5D',
          question: typeof body.question === 'string' ? body.question : '',
          requestedModel: typeof body.requestedModel === 'string' ? body.requestedModel : null,
        },
        {
          stockBrief,
          onProgress: (ev) => sendEvent('progress', ev),
        },
      );
      sendEvent('complete', { forecast:withFollowup(store,[forecast])[0] });
      res.end();
    } catch (err) {
      if (err instanceof PromptInjectionBlockedError) {
        sendEvent('error', {
          error: err.message,
          blockedInjectionSignals: err.matchedSignals,
        });
      } else {
        sendEvent('error', {
          error: err instanceof Error ? err.message : 'DeepSeek 个股 360° 前瞻推演失败',
        });
      }
      res.end();
    }
  });

  app.post('/api/intelligence/stock-forecasts/:forecastId/promote-thesis', (req, res) => {
    try {
      const result = promoteStockForecastToThesis(store, req.params.forecastId);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '沉淀个股前瞻假设失败' });
    }
  });

  // ==========================================================================
  // Broad Market + All-Sector + Leading Gainers/Losers Regime & DeepSeek AI APIs
  // ==========================================================================

  app.get('/api/market-structure/snapshot', async (_req, res) => {
    try {
      const view = await getMarketSectorStructureView(store);
      res.json(view);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '加载大盘与全板块结构快照失败',
      });
    }
  });

  app.post('/api/market-structure/sync', async (_req, res) => {
    try {
      const snapshot = await syncMarketSectorStructure(store);
      res.json({
        snapshot,
        analyses: store.listMarketSectorAiAnalyses(12),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '同步大盘指数与全板块领涨领跌结构失败',
      });
    }
  });

  app.get('/api/market-structure/analyses', (req, res) => {
    const limitRaw = Number(req.query.limit ?? 12);
    const limit = Number.isFinite(limitRaw) ? Math.min(30, Math.max(1, Math.floor(limitRaw))) : 12;
    res.json({
      analyses: store.listMarketSectorAiAnalyses(limit),
    });
  });

  app.post('/api/market-structure/ai-analyze', async (req, res) => {
    const body = (req.body || {}) as {
      question?: string;
      focusSector?: string | null;
      requestedModel?: string | null;
      snapshotId?: string;
      currentSources?:boolean;
      theme?:string;
    };
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: '请输入大盘与板块 DeepSeek 分析指令' });
      return;
    }
    try {
      const analysis = await runDeepSeekMarketSectorAnalysis(store, {
        question,
        focusSector: typeof body.focusSector === 'string' ? body.focusSector : null,
        currentSources: body.currentSources===true,
        theme: typeof body.theme==='string' && /^T[0-9]{1,2}$/.test(body.theme) ? body.theme : undefined,
        snapshotId: typeof body.snapshotId === 'string' ? body.snapshotId : undefined,
        requestedModel: typeof body.requestedModel === 'string' ? body.requestedModel : null,
      }, { radarDb: gateway.db });
      res.status(201).json({ analysis });
    } catch (err) {
      if (err instanceof PromptInjectionBlockedError) {
        res.status(400).json({
          error: err.message,
          blockedInjectionSignals: err.matchedSignals,
        });
        return;
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : 'DeepSeek 大盘与板块结构分析执行失败',
      });
    }
  });

  app.post('/api/market-structure/ai-analyze-stream', async (req, res) => {
    const body = (req.body || {}) as {
      question?: string;
      focusSector?: string | null;
      requestedModel?: string | null;
      snapshotId?: string;
      currentSources?:boolean;
      theme?:string;
    };
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: '请输入大盘与板块 DeepSeek 分析指令' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (eventName: string, payload: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const analysis = await runDeepSeekMarketSectorAnalysis(
        store,
        {
          question,
          focusSector: typeof body.focusSector === 'string' ? body.focusSector : null,
          currentSources: body.currentSources===true,
        theme: typeof body.theme==='string' && /^T[0-9]{1,2}$/.test(body.theme) ? body.theme : undefined,
        snapshotId: typeof body.snapshotId === 'string' ? body.snapshotId : undefined,
        requestedModel: typeof body.requestedModel === 'string' ? body.requestedModel : null,
        },
        {
          radarDb: gateway.db,
          onProgress: (ev) => sendEvent('progress', ev),
        },
      );
      sendEvent('complete', { analysis });
      res.end();
    } catch (err) {
      if (err instanceof PromptInjectionBlockedError) {
        sendEvent('error', {
          error: err.message,
          blockedInjectionSignals: err.matchedSignals,
        });
      } else {
        sendEvent('error', {
          error: err instanceof Error ? err.message : 'DeepSeek 大盘与板块结构分析执行失败',
        });
      }
      res.end();
    }
  });

  // ==========================================================================
  // M3 Quant Factor Research, Three-Statement DCF Valuation & Thesis APIs
  // ==========================================================================

  app.get('/api/m3/financials', (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol : '600519.SH';
    const asOfDate =
      typeof req.query.asOfDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.asOfDate)
        ? req.query.asOfDate
        : undefined;
    try {
      const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
      const statements = store.getFinancialStatements(parsed.symbol, asOfDate);
      res.json({
        symbol: parsed.symbol,
        pitAsOfDate: asOfDate ?? null,
        statements,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '读取财务三表失败' });
    }
  });

  app.post('/api/m3/financials/sync', async (req, res) => {
    const { symbol } = (req.body || {}) as { symbol?: string };
    if (typeof symbol !== 'string' || !symbol.trim()) {
      res.status(400).json({ error: '请提供有效 A 股代码 symbol' });
      return;
    }
    try {
      const result = await syncEastmoneyFinancialStatements(store, symbol);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '同步财务三表失败' });
    }
  });

  app.post('/api/m3/valuation/dcf', async (req, res) => {
    const body = (req.body || {}) as {
      symbol?: string;
      pitAsOfDate?: string;
      overrides?: Partial<Omit<DcfAssumptionInput, 'symbol'>>;
    };
    const rawSymbol = typeof body.symbol === 'string' ? body.symbol : '600519.SH';
    const pitAsOfDate =
      typeof body.pitAsOfDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.pitAsOfDate)
        ? body.pitAsOfDate
        : undefined;
    try {
      const result = await runDcfForSymbol(store, rawSymbol, body.overrides ?? {}, pitAsOfDate);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'DCF 估值计算失败' });
    }
  });

  app.get('/api/m3/quant/factors', (_req, res) => {
    res.json({
      factors: FACTOR_CATALOG,
      defaultUniverse: DEFAULT_QUANT_UNIVERSE,
    });
  });

  app.get('/api/quant/live-screener', (req, res) => {
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode.trim() : '';
    const allowedModes = new Set<QuantLiveScreenerMode>([
      'MAINSTREAM_MOMENTUM',
      'LOW_POS_ARBITRAGE',
      'OVERSOLD_BOUNCE',
      'VALUE_QUALITY_LOWVOL',
    ]);
    const mode = allowedModes.has(rawMode as QuantLiveScreenerMode)
      ? (rawMode as QuantLiveScreenerMode)
      : null;
    try {
      const report = getLiveQuantScreener(store, mode);
      res.json({ report });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '实盘量化动态选股计算失败',
      });
    }
  });

  app.post('/api/m3/quant/backtest', async (req, res) => {
    const body = (req.body || {}) as {
      symbols?: string[];
      forceSync?: boolean;
      config?: Partial<FactorBacktestConfig>;
    };
    const factorId = (body.config?.factorId ?? 'MOM_20D') as FactorId;
    if (!FACTOR_CATALOG.some((f) => f.id === factorId)) {
      res.status(400).json({ error: `不支持的因子 ID: ${factorId}` });
      return;
    }
    const config: FactorBacktestConfig = {
      factorId,
      rebalancePeriodDays: Number(body.config?.rebalancePeriodDays ?? 5),
      topHoldingsCount: Math.max(1, Math.min(10, Number(body.config?.topHoldingsCount ?? 2))),
      commissionRate: Number(body.config?.commissionRate ?? 0.00025),
      stampDutySellRate: Number(body.config?.stampDutySellRate ?? 0.0005),
      slippageBps: Number(body.config?.slippageBps ?? 10),
      enforcePriceLimits: body.config?.enforcePriceLimits ?? true,
    };
    try {
      const outcome = await syncUniverseAndRunFactorBacktest(
        store,
        body.symbols,
        config,
        Boolean(body.forceSync),
      );
      res.json(outcome);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'PIT 因子回测失败' });
    }
  });

  app.get('/api/m3/theses', (req, res) => {
    const rawSymbol =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : undefined;
    try {
      const symbol = rawSymbol ? parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol)).symbol : undefined;
      res.json({ theses: store.listOpportunityTheses(symbol, 50) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '读取投资假设失败' });
    }
  });

  app.post('/api/m3/theses', async (req, res) => {
    const body = (req.body || {}) as {
      symbol?: string;
      headline?: string;
      valuationSummary?: string;
      factorSummary?: string;
      counterThesisRisk?: string;
      intrinsicValuePerShareCny?: number | null;
      currentPriceCny?: number | null;
    };
    if (typeof body.symbol !== 'string' || typeof body.headline !== 'string') {
      res.status(400).json({ error: '请提供 symbol 与 headline' });
      return;
    }
    try {
      const thesis = await createOpportunityThesisCard(store, {
        symbol: body.symbol,
        headline: body.headline,
        valuationSummary: body.valuationSummary,
        factorSummary: body.factorSummary,
        counterThesisRisk: body.counterThesisRisk,
        intrinsicValuePerShareCny: body.intrinsicValuePerShareCny,
        currentPriceCny: body.currentPriceCny,
      });
      res.status(201).json({ thesis });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '创建投资假设失败' });
    }
  });

  app.patch('/api/m3/theses/:id', (req, res) => {
    const body = (req.body || {}) as { status?: string; counterThesisRisk?: string };
    if (typeof body.status !== 'string') {
      res.status(400).json({ error: '请提供目标状态 status' });
      return;
    }
    try {
      const status = assertValidThesisStatus(body.status);
      const updated = store.updateOpportunityThesisStatus(
        req.params.id,
        status,
        body.counterThesisRisk,
      );
      if (!updated) {
        res.status(404).json({ error: '未找到对应投资假设卡片' });
        return;
      }
      res.json({ thesis: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '更新投资假设状态失败' });
    }
  });

  // ==========================================================================
  // M4 Portfolio Governance, Drift Monitor & Pre-Trade Risk TradePlan APIs
  // ==========================================================================

  app.post('/api/m4/portfolio/:id/statement', async (req, res) => {
    try {
      if (!req.is('application/json')) throw new Error('需要 JSON 格式的对账快照');
      recordStatement(store, req.params.id, req.body);
      const snapshot = await getPortfolioGovernanceSnapshot(store, req.params.id, {asOfDate:req.body.day});
      res.status(201).json(snapshot);
    } catch(err) {
      res.status(400).json({error:err instanceof Error ? err.message : '保存对账快照失败'});
    }
  });

  app.get('/api/m4/portfolio/:id/monitor', async (req, res) => {
    const syncQuotes = req.query.syncQuotes === '1' || req.query.syncQuotes === 'true';
    const asOfDate =
      typeof req.query.asOfDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.asOfDate)
        ? req.query.asOfDate
        : undefined;
    try {
      const snapshot = await getPortfolioGovernanceSnapshot(store, req.params.id, {
        readOnly:req.query.readOnly==='1',
        syncQuotes:req.query.readOnly!=='1'&&syncQuotes,
        asOfDate,
      });
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '读取组合治理快照失败' });
    }
  });

  app.put('/api/m4/portfolio/:id/policy', async (req, res) => {
    const body = (req.body || {}) as {
      maxSinglePositionWeightPct?: number;
      minCashBufferPct?: number;
      maxPortfolioDrawdownPct?: number;
      driftThresholdPct?: number;
      minTradeAmountCny?: number;
      slippageBps?: number;
      targetWeights?: Array<{ symbol: string; targetWeightPct: number; rationale?: string }>;
      syncQuotes?: boolean;
    };
    try {
      const snapshot = await updatePortfolioPolicyAndMonitor(store, req.params.id, body);
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '保存组合投资政策失败' });
    }
  });

  app.post('/api/m4/portfolio/:id/alerts/:alertId/ack', (req, res) => {
    const ok = store.acknowledgePortfolioAlert(req.params.id, req.params.alertId);
    if (!ok) {
      res.status(404).json({ error: '未找到对应告警记录' });
      return;
    }
    res.json({ ok: true, alerts: store.listPortfolioAlerts(req.params.id, 40) });
  });

  app.post('/api/m4/portfolio/:id/trade-plan', async (req, res) => {
    const body = (req.body || {}) as { syncQuotes?: boolean; asOfDate?: string };
    const asOfDate =
      typeof body.asOfDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.asOfDate)
        ? body.asOfDate
        : undefined;
    try {
      const result = await generateAndSaveTradePlan(store, req.params.id, {
        syncQuotes: Boolean(body.syncQuotes),
        asOfDate,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '生成再平衡方案失败' });
    }
  });

  app.get('/api/m4/portfolio/:id/trade-plans', (req, res) => {
    res.json({ tradePlans: store.listTradePlans(req.params.id, 20) });
  });

  // ==========================================================================
  // Real Pre-Trade Compliance Check & Global Kill Switch APIs
  // ==========================================================================

  app.post('/api/risk/check-order', async (req, res) => {
    const body = (req.body || {}) as {
      portfolioId?: string;
      symbol?: string;
      side?: OrderSide;
      limitPriceCny?: number;
      quantity?: number;
      syncQuote?: boolean;
      maxQuoteAgeSeconds?: number;
    };

    try {
      const parsed = parseAShareSymbol(normalizeAShareSymbolInput(typeof body.symbol === 'string' ? body.symbol : ''));
      const portfolioId = body.portfolioId || 'p-readonly-main';
      const portfolio = store.listPortfolios().find((p) => p.id === portfolioId);
      if (!portfolio) {
        res.status(404).json({ error: `未找到组合账簿: ${portfolioId}` });
        return;
      }
      if (body.side !== 'BUY' && body.side !== 'SELL') {
        res.status(400).json({ error: '委托方向须为 BUY 或 SELL' });
        return;
      }

      if (body.syncQuote && !store.getCurrentMarket()) {
        await syncSnapshotWithFailover(store, parsed.symbol);
      }

      const inst = store.listInstruments(parsed.code).find((i) => i.symbol === parsed.symbol);
      const latestTick = getRiskQuote(store,parsed.symbol);
      const policy = store.getPortfolioPolicy(portfolio.id);
      const killSwitch = store.getKillSwitchState();
      const asOfDate = getAShareSessionState().shanghaiDate;
      const computed = computePortfolioState(
        store.getLedgerEntries(portfolio.id),
        store.getPriceMarksAt(asOfDate, Date.now(), 3600),
        asOfDate,
      );

      const pos = computed.positions.find((p) => p.symbol === parsed.symbol) ?? null;
      const external = compareStatement(store, portfolio.id, computed);
      const capacity = orderCapacity(store, portfolio.id, parsed.symbol, computed, policy.slippageBps);
      const stStatus = inst?.stStatus ?? 'NORMAL';
      const listingStatus = inst?.listingStatus ?? 'LISTED';

      if (!latestTick || latestTick.lastPrice === null || latestTick.prevClose === null || latestTick.prevClose <= 0) {
        res.json({
          symbol: parsed.symbol,
          secName: inst?.name ?? parsed.symbol,
          board: parsed.board,
          stStatus,
          quote: latestTick,
          killSwitch,
          external,
          portfolioSummary: {
            availableCashCny: capacity.availableCashCny,
            minCashBufferPct: policy.minCashBufferPct,
            portfolioId: portfolio.id,
            portfolioName: portfolio.name,
            cashCny: computed.cashCny,
            totalEquityCny: computed.totalEquityCny,
            sellableShares: capacity.sellableShares,
            totalShares: pos?.totalShares ?? 0,
            existingValueCny: pos?.marketValueCny ?? 0,
            maxSinglePositionWeightPct: policy.maxSinglePositionWeightPct,
          },
          decision: {
            approved: false,
            reasons: ['后台缺少有效报价或昨收，请核对行情状态后重新试算'],
            checkedAtIso: new Date().toISOString(),
            upperLimitPrice: 0,
            lowerLimitPrice: 0,
            estimatedOrderValueCny: 0,
            estimatedFeesCny: null,
            estimatedSlippageCny: null,
            projectedCashCny: null,
            projectedWeight: 0,
          },
        });
        return;
      }

      const limitPrice = Number(body.limitPriceCny ?? latestTick.lastPrice);
      const quantity = Number(body.quantity ?? 100);
      if (!Number.isFinite(limitPrice) || limitPrice <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0) {
        throw new Error('委托价格与数量无效');
      }
      const limits = calculatePriceLimits(latestTick.prevClose, parsed.board, stStatus);
      const decision = evaluatePreTradeRisk({
        clientOrderId: `chk-${Date.now()}`,
        symbol: parsed.symbol,
        board: parsed.board,
        stStatus,
        listingStatus,
        side: body.side,
        limitPrice,
        quantity,
        prevClose: latestTick.prevClose,
        ...capacity,
        minCashBufferPct: policy.minCashBufferPct,
        slippageBps: policy.slippageBps,
        maxSinglePositionWeight: policy.maxSinglePositionWeightPct / 100,
        quoteReceivedAtIso: latestTick.receivedAt,
        nowIso: new Date().toISOString(),
        maxQuoteAgeSeconds: typeof body.maxQuoteAgeSeconds === 'number' ? body.maxQuoteAgeSeconds : 3600,
        operationMode: 'MANUAL_ASSIST_LIVE',
      });

      const reasons = [...decision.reasons];
      if(!inst)reasons.push('证券目录未核验');
      if (external.status === 'MISMATCH') reasons.push('外部对账存在差异');
      if (!usableMark({
        price: latestTick.lastPrice, source: latestTick.source, origin: latestTick.origin,
        eventTime: latestTick.eventTime, receivedAt: latestTick.receivedAt,
      }, asOfDate, Date.now(), body.maxQuoteAgeSeconds ?? 3600)) reasons.push('行情过期、来源无效或时点异常');
      if (computed.totalEquityCny === null) reasons.push('持仓报价不完整，无法复核组合净值');
      if (killSwitch.active) {
        reasons.unshift(`全局急停锁已激活：${killSwitch.reason}`);
      }

      res.json({
        symbol: parsed.symbol,
        secName: inst?.name ?? parsed.symbol,
        board: parsed.board,
        stStatus,
        quote: latestTick,
        limits,
        killSwitch,
        external,
        portfolioSummary: {
          availableCashCny: capacity.availableCashCny,
          minCashBufferPct: policy.minCashBufferPct,
          portfolioId: portfolio.id,
          portfolioName: portfolio.name,
          cashCny: computed.cashCny,
          totalEquityCny: computed.totalEquityCny,
          sellableShares: capacity.sellableShares,
          totalShares: pos?.totalShares ?? 0,
          existingValueCny: pos?.marketValueCny ?? 0,
          maxSinglePositionWeightPct: policy.maxSinglePositionWeightPct,
        },
        decision: {
          ...decision,
          approved: reasons.length === 0,
          reasons,
        },
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '合规试算失败' });
    }
  });

  app.post('/api/risk/kill-switch', (req, res) => {
    const body = (req.body || {}) as {
      active?: boolean;
      reason?: string;
    };
    if (typeof body.active !== 'boolean') {
      res.status(400).json({ error: '请提供布尔值参数 active' });
      return;
    }
    const result = toggleGlobalKillSwitch(store, {
      active: body.active,
      reason: typeof body.reason === 'string' ? body.reason : '',
      updatedBy: 'OPERATOR_UI',
      cancelOpenOrders: false,
    });
    res.json(result);
  });

  app.post('/api/m5/execution/kill-switch', (req, res) => {
    const body = (req.body || {}) as {
      active?: boolean;
      reason?: string;
      cancelOpenOrders?: boolean;
    };
    if (typeof body.active !== 'boolean') {
      res.status(400).json({ error: '请提供布尔值参数 active' });
      return;
    }
    const result = toggleGlobalKillSwitch(store, {
      active: body.active,
      reason: typeof body.reason === 'string' ? body.reason : '',
      updatedBy: 'OPERATOR_UI',
      cancelOpenOrders: Boolean(body.cancelOpenOrders),
    });
    res.json(result);
  });

  // ==========================================================================
  // M7 Advanced Optimization (HRP/CVaR), Anomaly Scanner, Models & M6 Read-Only Readiness
  // ==========================================================================

  app.post('/api/m7/anomalies', async (req, res) => {
    const body = (req.body || {}) as {
      focus?:string;
      symbols?: string[];
      syncSnapshots?: boolean;
      syncBars?: boolean;
      iterations?: number;
    };
    try {
      const result = await scanWatchlistAnomaliesAndBenchmark(store, {
        focus:typeof body.focus==='string'?body.focus:undefined,
        symbols: Array.isArray(body.symbols) ? body.symbols : undefined,
        syncSnapshots: Boolean(body.syncSnapshots),
        syncBars: Boolean(body.syncBars),
        iterations: typeof body.iterations === 'number' ? body.iterations : 40,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '异动扫描与延迟压测失败' });
    }
  });

  app.post('/api/m7/portfolio/optimize', async (req, res) => {
    const body = (req.body || {}) as {
      symbols?: string[];
      cashBufferPct?: number;
      maxSingleWeightPct?: number;
      syncBars?: boolean;
    };
    try {
      const report = await optimizeMultiModelPortfolio(store, {
        symbols: Array.isArray(body.symbols) ? body.symbols : undefined,
        cashBufferPct: typeof body.cashBufferPct === 'number' ? body.cashBufferPct : undefined,
        maxSingleWeightPct:
          typeof body.maxSingleWeightPct === 'number' ? body.maxSingleWeightPct : undefined,
        syncBars: Boolean(body.syncBars),
      });
      res.json({ report });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '多模型组合优化失败' });
    }
  });

  app.post('/api/m7/portfolio/:id/apply-policy-weights', async (req, res) => {
    const body = (req.body || {}) as {
      method?: PortfolioOptimizerMethod;
      weights?: Array<{ symbol: string; targetWeightPct: number }>;
      cashBufferPct?: number;
      maxSingleWeightPct?: number;
    };
    if (!body.method || !Array.isArray(body.weights)) {
      res.status(400).json({ error: '请提供有效优化方法 method 与目标权重数组 weights' });
      return;
    }
    try {
      const snapshot = await applyOptimizerWeightsToPolicy(store, req.params.id, {
        method: body.method,
        weights: body.weights,
        cashBufferPct: Number(body.cashBufferPct ?? 10),
        maxSingleWeightPct: Number(body.maxSingleWeightPct ?? 35),
      });
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '导入研究政策权重失败' });
    }
  });

  app.get('/api/m7/models', (_req, res) => {
    res.json({ models: store.listModelExperiments(40) });
  });

  app.post('/api/m7/models', (req, res) => {
    const body = (req.body || {}) as {
      modelName?: string;
      modelType?: 'OPTIMIZER' | 'FACTOR';
      role?: ModelExperimentRole;
      parametersSummary?: string;
      annualReturnPct?: number;
      sharpeRatio?: number;
      maxDrawdownPct?: number;
      cvar95DailyPct?: number | null;
      pitVerified?: boolean;
      notes?: string;
    };
    if (typeof body.modelName !== 'string' || !body.modelName.trim()) {
      res.status(400).json({ error: '请提供模型实验名称 modelName' });
      return;
    }
    try {
      const experiment = registerModelExperiment(store, {
        modelName: body.modelName,
        modelType: body.modelType === 'FACTOR' ? 'FACTOR' : 'OPTIMIZER',
        role: body.role,
        parametersSummary: body.parametersSummary ?? '',
        annualReturnPct: Number(body.annualReturnPct ?? 0),
        sharpeRatio: Number(body.sharpeRatio ?? 0),
        maxDrawdownPct: Number(body.maxDrawdownPct ?? 0),
        cvar95DailyPct: typeof body.cvar95DailyPct === 'number' ? body.cvar95DailyPct : null,
        pitVerified: false,
        notes: body.notes,
      });
      res.status(201).json({ experiment, models: store.listModelExperiments(40) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '登记模型实验失败' });
    }
  });

  app.patch('/api/m7/models/:id/role', (req, res) => {
    const body = (req.body || {}) as { role?: ModelExperimentRole; notes?: string };
    if (!body.role) {
      res.status(400).json({ error: '请提供目标实验角色 role' });
      return;
    }
    try {
      const experiment = updateModelExperimentRole(store, req.params.id, body.role, body.notes);
      res.json({ experiment, models: store.listModelExperiments(40) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '更新实验角色失败' });
    }
  });

  app.get('/api/m7/portfolio/:id/attribution', async (req, res) => {
    const benchmark =
      typeof req.query.benchmark === 'string' && req.query.benchmark.trim()
        ? req.query.benchmark.trim()
        : '000001.SH';
    const syncBars = req.query.syncBars === '1' || req.query.syncBars === 'true';
    try {
      const report = await getPortfolioAttributionReport(store, req.params.id, {
        benchmarkSymbol: benchmark,
        syncBars,
      });
      res.json({ report });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '读取组合归因失败' });
    }
  });

  app.get('/api/m7/market-breadth', (_req, res) => {
    try {
      const breadth = getCachedMarketBreadthSummary(store);
      res.json({ breadth });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '计算市场宽度失败' });
    }
  });

  app.get('/api/m6/readiness', (_req, res) => {
    res.json(getM6SidecarReadinessStatus(store, ROOT_DIR));
  });

  const distPath = path.join(ROOT_DIR, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (isProd) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`Investment OS server listening on http://127.0.0.1:${PORT}`);
    feed.start();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
