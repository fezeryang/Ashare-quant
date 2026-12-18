import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Compass,
  FileSpreadsheet,
  FlaskConical,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type {
  DailyBar,
  DcfAssumptionInput,
  DcfValuationResult,
  FactorBacktestResult,
  FactorId,
  FinancialStatementRecord,
  ModelExperimentRecord,
  ModelExperimentRole,
  OpportunityThesis,
  OpportunityThesisStatus,
  PortfolioOptimizationReport,
  PortfolioOptimizerMethod,
  PortfolioRecord,
  QuantLiveScreenerMode,
  QuantLiveScreenerReport,
  ReverseDcfInsight,
} from '../domain/types';
import {
  computeBacktestAlignedSeries,
  sliceSeriesByZoom,
  type ChartZoomPreset,
} from '../core/chartAnalytics';
import { StockSearchBar } from './StockSearchBar';
import { QuantLiveScreenerSubPanel } from './quant/QuantLiveScreenerSubPanel';
import { ValuationBandChart } from './quant/ValuationBandChart';

type SubTab = 'screener' | 'valuation' | 'quant' | 'thesis' | 'optimizer';

interface FactorMetaItem {
  id: FactorId;
  name: string;
  formula: string;
  requiresFundamentals: boolean;
}

interface DcfApiResponse {
  symbol: string;
  secName: string;
  basisReportName: string;
  basisDisclosedDate: string;
  assumptions: DcfAssumptionInput;
  valuation: DcfValuationResult;
  reverseDcf?: ReverseDcfInsight;
  latestStatement: FinancialStatementRecord;
}

const QUICK_SYMBOLS = [
  { symbol: '600519.SH', label: '600519.SH 贵州茅台' },
  { symbol: '600036.SH', label: '600036.SH 招商银行' },
  { symbol: '300750.SZ', label: '300750.SZ 宁德时代' },
  { symbol: '601318.SH', label: '601318.SH 中国平安' },
  { symbol: '002594.SZ', label: '002594.SZ 比亚迪' },
  { symbol: '000001.SZ', label: '000001.SZ 平安银行' },
];

const THESIS_STATUS_LABELS: Record<OpportunityThesisStatus, string> = {
  CANDIDATE: '待研判 (CANDIDATE)',
  RESEARCHING: '深入研究中 (RESEARCHING)',
  VERIFIED: '逻辑已验证 (VERIFIED)',
  INSUFFICIENT_EVIDENCE: '证据不足 (INSUFFICIENT)',
  REJECTED: '反方证伪否决 (REJECTED)',
  WATCHING: '持续跟踪观察 (WATCHING)',
};

function fmtBillions(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '--';
  return (val / 1e8).toFixed(2);
}

function fmtPct(val: number | null, decimals = 2): string {
  if (val === null || !Number.isFinite(val)) return '--';
  return `${val >= 0 ? '+' : ''}${val.toFixed(decimals)}%`;
}

function fmtPlainPct(val: number | null, decimals = 2): string {
  if (val === null || !Number.isFinite(val)) return '--';
  return `${val.toFixed(decimals)}%`;
}

interface QuantValuationPanelProps {
  requestedSymbol?: string;
  requestNonce?: number;
  onSymbolChange?: (symbol: string) => void;
  onNavigateToTerminal?: (symbol: string) => void;
  onNavigateToIntelligence?: (symbol: string) => void;
  onNavigateToMarketSector?: () => void;
}

export const QuantValuationPanel: React.FC<QuantValuationPanelProps> = ({
  requestedSymbol,
  requestNonce = 0,
  onSymbolChange,
  onNavigateToTerminal,
  onNavigateToIntelligence,
  onNavigateToMarketSector,
}) => {
  const [subTab, setSubTab] = useState<SubTab>(requestNonce > 0 ? 'valuation' : 'screener');

  // --- Sub-tab 0: Live Real-Market Quant Screener & Dual-Feedback Routing ---
  const [screenerMode, setScreenerMode] = useState<QuantLiveScreenerMode | null>(null);
  const [screenerReport, setScreenerReport] = useState<QuantLiveScreenerReport | null>(null);
  const [screenerLoading, setScreenerLoading] = useState(false);
  const [screenerError, setScreenerError] = useState<string | null>(null);

  // --- Sub-tab 1: Valuation & Three Statements ---
  const [valSymbol, setValSymbol] = useState(requestedSymbol || '600519.SH');
  const [pitAsOfDate, setPitAsOfDate] = useState('');
  const [statements, setStatements] = useState<FinancialStatementRecord[]>([]);
  const [valBars, setValBars] = useState<DailyBar[]>([]);
  const [dcfResult, setDcfResult] = useState<DcfApiResponse | null>(null);
  const [valLoading, setValLoading] = useState(false);
  const [valError, setValError] = useState<string | null>(null);

  // Editable DCF form fields (in 亿元 / 亿股 for ergonomic input)
  const [baseFcfBn, setBaseFcfBn] = useState('800');
  const [netCashBn, setNetCashBn] = useState('1200');
  const [sharesBn, setSharesBn] = useState('12.56');
  const [growthPct, setGrowthPct] = useState('8.0');
  const [waccPct, setWaccPct] = useState('9.0');
  const [termGrowthPct, setTermGrowthPct] = useState('2.5');
  const [projYears, setProjYears] = useState('5');
  const [overridePrice, setOverridePrice] = useState('');
  const [selectedSensCell, setSelectedSensCell] = useState<{
    waccPct: number;
    terminalGrowthPct: number;
    intrinsicValuePerShareCny: number;
    upsidePct: number | null;
  } | null>(null);
  const [hoveredSensCell, setHoveredSensCell] = useState<{
    waccPct: number;
    terminalGrowthPct: number;
    intrinsicValuePerShareCny: number;
    upsidePct: number | null;
  } | null>(null);
  const [hoveredReportDate, setHoveredReportDate] = useState<string | null>(null);

  // --- Sub-tab 2: Quant Factor Backtest ---
  const [factors, setFactors] = useState<FactorMetaItem[]>([]);
  const [selectedFactor, setSelectedFactor] = useState<FactorId>('MOM_20D');
  const [universeSymbols, setUniverseSymbols] = useState<string[]>([
    '600519.SH',
    '600036.SH',
    '300750.SZ',
    '601318.SH',
    '000001.SZ',
    '002594.SZ',
  ]);
  const [customUniverseSymbol, setCustomUniverseSymbol] = useState('');
  const [rebalanceDays, setRebalanceDays] = useState('5');
  const [topK, setTopK] = useState('2');
  const [slippageBps, setSlippageBps] = useState('10');
  const [enforcePriceLimits, setEnforcePriceLimits] = useState(true);
  const [forceSyncBars, setForceSyncBars] = useState(false);
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [backtestError, setBacktestError] = useState<string | null>(null);
  const [backtestNotice, setBacktestNotice] = useState<string | null>(null);
  const [backtestResult, setBacktestResult] = useState<FactorBacktestResult | null>(null);

  // --- Sub-tab 3: Opportunity Thesis Lifecycle ---
  const [theses, setTheses] = useState<OpportunityThesis[]>([]);
  const [thesisStatusFilter, setThesisStatusFilter] = useState<'ALL' | OpportunityThesisStatus>('ALL');
  const [newThesisSymbol, setNewThesisSymbol] = useState(requestedSymbol || '600519.SH');
  const [newThesisHeadline, setNewThesisHeadline] = useState('');
  const [newThesisRisk, setNewThesisRisk] = useState('');
  const [thesisLoading, setThesisLoading] = useState(false);
  const [thesisError, setThesisError] = useState<string | null>(null);

  // --- Sub-tab 4: Multi-Model Optimization (HRP/CVaR) & Champion/Challenger Registry ---
  const [optSymbols, setOptSymbols] = useState<string[]>([
    '600519.SH',
    '600036.SH',
    '300750.SZ',
    '601318.SH',
    '000001.SZ',
  ]);
  const [optCashPct, setOptCashPct] = useState('10');
  const [optMaxCapPct, setOptMaxCapPct] = useState('35');
  const [optSyncBars, setOptSyncBars] = useState(false);
  const [optLoading, setOptLoading] = useState(false);
  const [optError, setOptError] = useState<string | null>(null);
  const [optNotice, setOptNotice] = useState<string | null>(null);
  const [optReport, setOptReport] = useState<PortfolioOptimizationReport | null>(null);
  const [selectedOptMethod, setSelectedOptMethod] = useState<PortfolioOptimizerMethod>('HRP');
  const [portfolios, setPortfolios] = useState<PortfolioRecord[]>([]);
  const [optPortfolioId, setOptPortfolioId] = useState('p-readonly-main');
  const [modelExperiments, setModelExperiments] = useState<ModelExperimentRecord[]>([]);
  const [modelActionLoading, setModelActionLoading] = useState(false);

  const hydrateDcfForm = (res: DcfApiResponse) => {
    setBaseFcfBn((res.assumptions.baseFcfCny / 1e8).toFixed(2));
    setNetCashBn((res.assumptions.netCashCny / 1e8).toFixed(2));
    setSharesBn((res.assumptions.sharesOutstanding / 1e8).toFixed(3));
    setGrowthPct(res.assumptions.fcfGrowthRatePct.toFixed(1));
    setWaccPct(res.assumptions.waccPct.toFixed(1));
    setTermGrowthPct(res.assumptions.terminalGrowthPct.toFixed(1));
    setProjYears(String(res.assumptions.projectionYears));
    setOverridePrice(
      res.assumptions.currentPriceCny !== null ? res.assumptions.currentPriceCny.toFixed(2) : '',
    );
  };

  const loadLocalFinancialsAndDcf = useCallback(async (sym: string, asOf?: string) => {
    setValLoading(true);
    setValError(null);
    setSelectedSensCell(null);
    setHoveredSensCell(null);
    try {
      const qs = asOf ? `?symbol=${encodeURIComponent(sym)}&asOfDate=${encodeURIComponent(asOf)}` : `?symbol=${encodeURIComponent(sym)}`;
      const [finRes, barsRes] = await Promise.all([
        fetch(`/api/m3/financials${qs}`),
        fetch(`/api/terminal/bars?symbol=${encodeURIComponent(sym)}&timeframe=day&adjustment=QFQ`).catch(
          () => null,
        ),
      ]);
      const finJson = (await finRes.json()) as { statements?: FinancialStatementRecord[]; error?: string };
      if (!finRes.ok) throw new Error(finJson.error || '读取本地财务三表失败');
      const stmts = finJson.statements ?? [];
      setStatements(stmts);

      let loadedBars: DailyBar[] = [];
      if (barsRes && barsRes.ok) {
        const barsJson = (await barsRes.json()) as { bars?: DailyBar[] };
        loadedBars = barsJson.bars ?? [];
      }
      setValBars(loadedBars);

      if (stmts.length > 0) {
        const dcfResp = await fetch('/api/m3/valuation/dcf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol: sym, pitAsOfDate: asOf || undefined }),
        });
        const dcfJson = (await dcfResp.json()) as DcfApiResponse & { error?: string };
        if (!dcfResp.ok) throw new Error(dcfJson.error || 'DCF 估值失败');
        setDcfResult(dcfJson);
        hydrateDcfForm(dcfJson);
      } else {
        setDcfResult(null);
      }

      // If local SQLite has no daily bars yet, fetch in background without blocking DCF/financials
      if (loadedBars.length === 0) {
        void fetch(`/api/terminal/sync?symbol=${encodeURIComponent(sym)}&timeframe=day&adjustment=QFQ`)
          .then((r) => (r.ok ? r.json() : null))
          .then((j: { bars?: DailyBar[]; symbol?: string } | null) => {
            if (j?.bars && j.bars.length > 0) {
              setValBars(j.bars);
            }
          })
          .catch(() => {
            // ignore background bar hydration failure
          });
      }
    } catch (err) {
      setValError(err instanceof Error ? err.message : '加载财务与估值失败');
    } finally {
      setValLoading(false);
    }
  }, []);

  const handleSyncFinancials = async () => {
    setValLoading(true);
    setValError(null);
    try {
      const syncRes = await fetch('/api/m3/financials/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: valSymbol }),
      });
      const syncJson = (await syncRes.json()) as { statements?: FinancialStatementRecord[]; error?: string };
      if (!syncRes.ok) throw new Error(syncJson.error || '同步东方财富三表失败');

      await loadLocalFinancialsAndDcf(valSymbol, pitAsOfDate || undefined);
    } catch (err) {
      setValError(err instanceof Error ? err.message : '同步财务三表失败');
      setValLoading(false);
    }
  };

  const runDcfCalculation = async (overrideWacc?: number, overrideTermG?: number) => {
    const nextWacc = overrideWacc ?? Number(waccPct);
    const nextTermG = overrideTermG ?? Number(termGrowthPct);
    if (overrideWacc !== undefined) setWaccPct(overrideWacc.toFixed(1));
    if (overrideTermG !== undefined) setTermGrowthPct(overrideTermG.toFixed(1));
    setValLoading(true);
    setValError(null);
    try {
      const resp = await fetch('/api/m3/valuation/dcf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: valSymbol,
          pitAsOfDate: pitAsOfDate || undefined,
          overrides: {
            baseFcfCny: Number(baseFcfBn) * 1e8,
            netCashCny: Number(netCashBn) * 1e8,
            sharesOutstanding: Number(sharesBn) * 1e8,
            fcfGrowthRatePct: Number(growthPct),
            waccPct: nextWacc,
            terminalGrowthPct: nextTermG,
            projectionYears: Number(projYears),
            currentPriceCny: overridePrice.trim() ? Number(overridePrice) : undefined,
          },
        }),
      });
      const json = (await resp.json()) as DcfApiResponse & { error?: string };
      if (!resp.ok) throw new Error(json.error || 'DCF 计算失败');
      setDcfResult(json);
      setSelectedSensCell(null);
    } catch (err) {
      setValError(err instanceof Error ? err.message : 'DCF 计算失败');
    } finally {
      setValLoading(false);
    }
  };

  const handleRecalculateDcf = async (e: React.FormEvent) => {
    e.preventDefault();
    await runDcfCalculation();
  };

  const loadFactorMetaAndTheses = useCallback(async () => {
    try {
      const [fRes, tRes, mRes, pRes] = await Promise.all([
        fetch('/api/m3/quant/factors'),
        fetch('/api/m3/theses'),
        fetch('/api/m7/models'),
        fetch('/api/portfolio/list'),
      ]);
      if (fRes.ok) {
        const fj = (await fRes.json()) as { factors: FactorMetaItem[] };
        setFactors(fj.factors ?? []);
      }
      if (tRes.ok) {
        const tj = (await tRes.json()) as { theses: OpportunityThesis[] };
        setTheses(tj.theses ?? []);
      }
      if (mRes.ok) {
        const mj = (await mRes.json()) as { models: ModelExperimentRecord[] };
        setModelExperiments(mj.models ?? []);
      }
      if (pRes.ok) {
        const pj = (await pRes.json()) as { portfolios: PortfolioRecord[] };
        const list = pj.portfolios ?? [];
        setPortfolios(list);
        if (list.length > 0 && !list.some((p) => p.id === 'p-readonly-main')) {
          setOptPortfolioId(list[0].id);
        }
      }
    } catch {
      // ignore initial metadata failure
    }
  }, []);

  const loadLiveScreener = useCallback(async (mode?: QuantLiveScreenerMode | null) => {
    setScreenerLoading(true);
    setScreenerError(null);
    try {
      const qs = mode ? `?mode=${encodeURIComponent(mode)}` : '';
      const res = await fetch(`/api/quant/live-screener${qs}`);
      const json = (await res.json()) as { report?: QuantLiveScreenerReport; error?: string };
      if (!res.ok || !json.report) throw new Error(json.error || '实盘量化动态选股加载失败');
      setScreenerReport(json.report);
    } catch (err) {
      setScreenerError(err instanceof Error ? err.message : '实盘量化动态选股加载失败');
    } finally {
      setScreenerLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFactorMetaAndTheses();
    loadLocalFinancialsAndDcf(requestedSymbol || '600519.SH');
    void loadLiveScreener(null);
  }, [loadFactorMetaAndTheses, loadLocalFinancialsAndDcf, loadLiveScreener, requestedSymbol]);

  useEffect(() => {
    if (!requestedSymbol) return;
    if (requestNonce > 0) {
      setSubTab('valuation');
    }
    if (requestedSymbol !== valSymbol || requestNonce > 0) {
      setValSymbol(requestedSymbol);
      setNewThesisSymbol(requestedSymbol);
      void loadLocalFinancialsAndDcf(requestedSymbol, pitAsOfDate || undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestNonce, requestedSymbol]);

  const handleImportPoolToBacktest = (
    symbols: string[],
    factorId?: FactorId,
    poolLabel?: string,
  ) => {
    const clean = Array.from(new Set(symbols)).slice(0, 12);
    if (clean.length < 3) return;
    setUniverseSymbols(clean);
    if (factorId) setSelectedFactor(factorId);
    setTopK(String(Math.max(1, Math.min(3, Math.floor(clean.length / 2)))));
    setBacktestNotice(
      `已从「${poolLabel ?? '实盘选股池'}」导入 ${clean.length} 只标的${
        factorId ? `并匹配因子 ${factorId}` : ''
      }；点击「运行 PIT 因子回测」即可自动补齐日线并完成无泄漏回测。`,
    );
    setBacktestError(null);
    setSubTab('quant');
  };

  const handleImportPoolToOptimizer = (
    symbols: string[],
    applyRegimeCaps: boolean,
    poolLabel?: string,
  ) => {
    const clean = Array.from(new Set(symbols)).slice(0, 10);
    if (clean.length < 2) return;
    setOptSymbols(clean);
    if (applyRegimeCaps && screenerReport) {
      setOptCashPct(String(screenerReport.recommendedCashFloorPct));
      setOptMaxCapPct(String(Math.max(15, screenerReport.singleStockCapPct)));
    }
    setOptNotice(
      `已从「${poolLabel ?? '实盘选股池'}」导入 ${clean.length} 只标的${
        applyRegimeCaps && screenerReport
          ? `，并自动套用今日 2026 双环风控约束（现金缓冲 ${screenerReport.recommendedCashFloorPct}% / 单票上限 ${Math.max(15, screenerReport.singleStockCapPct)}%）`
          : ''
      }；勾选「强制刷新日线」可补齐新股历史收益率矩阵。`,
    );
    setOptSyncBars(true);
    setOptError(null);
    setSubTab('optimizer');
  };

  const handleOpenValuationForSymbol = (symbol: string) => {
    setValSymbol(symbol);
    setNewThesisSymbol(symbol);
    onSymbolChange?.(symbol);
    setSubTab('valuation');
    void loadLocalFinancialsAndDcf(symbol, pitAsOfDate || undefined);
  };

  const handleRunMultiModelOpt = async () => {
    setOptLoading(true);
    setOptError(null);
    setOptNotice(null);
    try {
      const res = await fetch('/api/m7/portfolio/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: optSymbols,
          cashBufferPct: Number(optCashPct),
          maxSingleWeightPct: Number(optMaxCapPct),
          syncBars: optSyncBars,
        }),
      });
      const json = (await res.json()) as { report?: PortfolioOptimizationReport; error?: string };
      if (!res.ok || !json.report) throw new Error(json.error || `HTTP ${res.status}`);
      setOptReport(json.report);
    } catch (err) {
      setOptError(err instanceof Error ? err.message : '多模型组合优化失败');
    } finally {
      setOptLoading(false);
    }
  };

  const handleApplyWeightsToPolicy = async () => {
    if (!optReport) return;
    const model = optReport.models.find((m) => m.method === selectedOptMethod);
    if (!model) return;
    setModelActionLoading(true);
    setOptError(null);
    setOptNotice(null);
    try {
      const res = await fetch(
        `/api/m7/portfolio/${encodeURIComponent(optPortfolioId)}/apply-policy-weights`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            method: model.method,
            weights: model.weights.map((w) => ({
              symbol: w.symbol,
              targetWeightPct: w.targetWeightPct,
            })),
            cashBufferPct: optReport.cashBufferPct,
            maxSingleWeightPct: optReport.maxSingleWeightPct,
          }),
        },
      );
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setOptNotice(
        `已将 ${model.method} 最优目标权重导入 ${optPortfolioId} 的组合投资政策（只读计划模式，未产生委托）。`,
      );
    } catch (err) {
      setOptError(err instanceof Error ? err.message : '导入研究政策权重失败');
    } finally {
      setModelActionLoading(false);
    }
  };

  const handleRegisterOptimizerExperiment = async () => {
    if (!optReport) return;
    const model = optReport.models.find((m) => m.method === selectedOptMethod);
    if (!model) return;
    setModelActionLoading(true);
    setOptError(null);
    setOptNotice(null);
    try {
      const hasChampion = modelExperiments.some(
        (m) => m.modelType === 'OPTIMIZER' && m.role === 'CHAMPION',
      );
      const res = await fetch('/api/m7/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelName: `${model.method}_${optReport.symbols.length}Asset_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`,
          modelType: 'OPTIMIZER',
          role: hasChampion ? 'CHALLENGER' : 'CHAMPION',
          parametersSummary: `cash=${optReport.cashBufferPct}%, cap=${optReport.maxSingleWeightPct}%, days=${optReport.alignedDays}`,
          annualReturnPct: model.annualReturnPct,
          sharpeRatio: model.sharpeRatio,
          maxDrawdownPct: model.maxDrawdownPct,
          cvar95DailyPct: model.cvar95DailyPct,
          pitVerified: true,
          notes: `基于 ${optReport.dateRangeStart}..${optReport.dateRangeEnd} 对齐历史样本计算`,
        }),
      });
      const json = (await res.json()) as { models?: ModelExperimentRecord[]; error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setModelExperiments(json.models ?? []);
      setOptNotice(`已登记 ${model.method} 实验记录至 Champion/Challenger 模型库。`);
    } catch (err) {
      setOptError(err instanceof Error ? err.message : '登记模型实验失败');
    } finally {
      setModelActionLoading(false);
    }
  };

  const handleUpdateModelRole = async (experimentId: string, role: ModelExperimentRole) => {
    setModelActionLoading(true);
    setOptError(null);
    try {
      const res = await fetch(`/api/m7/models/${encodeURIComponent(experimentId)}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const json = (await res.json()) as { models?: ModelExperimentRecord[]; error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setModelExperiments(json.models ?? []);
    } catch (err) {
      setOptError(err instanceof Error ? err.message : '切换实验角色失败');
    } finally {
      setModelActionLoading(false);
    }
  };

  const handleRunBacktest = async () => {
    setBacktestLoading(true);
    setBacktestError(null);
    setBacktestNotice(null);
    try {
      const resp = await fetch('/api/m3/quant/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: universeSymbols,
          forceSync: forceSyncBars,
          config: {
            factorId: selectedFactor,
            rebalancePeriodDays: Number(rebalanceDays),
            topHoldingsCount: Number(topK),
            commissionRate: 0.00025,
            stampDutySellRate: 0.0005,
            slippageBps: Number(slippageBps),
            enforcePriceLimits,
          },
        }),
      });
      const json = (await resp.json()) as { result?: FactorBacktestResult; error?: string };
      if (!resp.ok || !json.result) throw new Error(json.error || 'PIT 回测失败');
      setBacktestResult(json.result);
    } catch (err) {
      setBacktestError(err instanceof Error ? err.message : 'PIT 回测失败');
    } finally {
      setBacktestLoading(false);
    }
  };

  const handleRegisterFactorExperiment = async () => {
    if (!backtestResult) return;
    setModelActionLoading(true);
    setBacktestError(null);
    setBacktestNotice(null);
    try {
      const hasFactorChampion = modelExperiments.some(
        (m) => m.modelType === 'FACTOR' && m.role === 'CHAMPION',
      );
      const res = await fetch('/api/m7/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelName: `${backtestResult.factorId}_${backtestResult.universeSize}S_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`,
          modelType: 'FACTOR',
          role: hasFactorChampion ? 'CHALLENGER' : 'CHAMPION',
          parametersSummary: `rebal=${rebalanceDays}d, topK=${topK}, slip=${slippageBps}bps, RankIC=${backtestResult.rankIcMean.toFixed(3)}`,
          annualReturnPct: backtestResult.annualizedReturnPct,
          sharpeRatio: backtestResult.sharpeRatio,
          maxDrawdownPct: backtestResult.maxDrawdownPct,
          cvar95DailyPct: null,
          pitVerified: backtestResult.pitAuditPassed,
          notes: `${backtestResult.factorName} (${backtestResult.barPeriodStart}..${backtestResult.barPeriodEnd}) · 超额 ${fmtPct(backtestResult.excessReturnPct)}`,
        }),
      });
      const json = (await res.json()) as { models?: ModelExperimentRecord[]; error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setModelExperiments(json.models ?? []);
      setBacktestNotice(
        `已登记因子 ${backtestResult.factorId} 实验至 Champion/Challenger 模型库（可在「多模型组合优化与模型库」对比晋升）。`,
      );
    } catch (err) {
      setBacktestError(err instanceof Error ? err.message : '登记因子实验失败');
    } finally {
      setModelActionLoading(false);
    }
  };

  const handleCreateThesis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newThesisHeadline.trim()) return;
    setThesisLoading(true);
    setThesisError(null);
    try {
      const resp = await fetch('/api/m3/theses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: newThesisSymbol,
          headline: newThesisHeadline,
          counterThesisRisk: newThesisRisk || undefined,
          factorSummary: backtestResult
            ? `最近因子检验 (${backtestResult.factorName}): Rank IC ${backtestResult.rankIcMean}, 超额收益 ${fmtPct(backtestResult.excessReturnPct)}`
            : undefined,
        }),
      });
      const json = (await resp.json()) as { thesis?: OpportunityThesis; error?: string };
      if (!resp.ok || !json.thesis) throw new Error(json.error || '创建假设卡片失败');
      setTheses((prev) => [json.thesis!, ...prev]);
      setNewThesisHeadline('');
      setNewThesisRisk('');
    } catch (err) {
      setThesisError(err instanceof Error ? err.message : '创建假设卡片失败');
    } finally {
      setThesisLoading(false);
    }
  };

  const handleCreateThesisFromDcf = async () => {
    if (!dcfResult) return;
    setThesisLoading(true);
    setThesisError(null);
    try {
      const resp = await fetch('/api/m3/theses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: dcfResult.symbol,
          headline: `${dcfResult.secName} 两阶段 DCF 估值跟踪（WACC ${dcfResult.assumptions.waccPct}% / 永续 ${dcfResult.assumptions.terminalGrowthPct}%）`,
          intrinsicValuePerShareCny: dcfResult.valuation.intrinsicValuePerShareCny,
          currentPriceCny: dcfResult.valuation.currentPriceCny,
          valuationSummary: `基于 ${dcfResult.basisReportName}（披露日 ${dcfResult.basisDisclosedDate}）：每股内在价值 ¥${dcfResult.valuation.intrinsicValuePerShareCny.toFixed(2)}，现价 ${dcfResult.valuation.currentPriceCny !== null ? `¥${dcfResult.valuation.currentPriceCny.toFixed(2)}` : '未拉取'}，安全边际 ${dcfResult.valuation.marginOfSafetyPct !== null ? `${dcfResult.valuation.marginOfSafetyPct.toFixed(1)}%` : '--'}`,
        }),
      });
      const json = (await resp.json()) as { thesis?: OpportunityThesis; error?: string };
      if (!resp.ok || !json.thesis) throw new Error(json.error || '创建假设失败');
      setTheses((prev) => [json.thesis!, ...prev]);
      setSubTab('thesis');
    } catch (err) {
      setValError(err instanceof Error ? err.message : '生成投资假设失败');
    } finally {
      setThesisLoading(false);
    }
  };

  const handleTransitionThesis = async (thesisId: string, nextStatus: OpportunityThesisStatus) => {
    try {
      const resp = await fetch(`/api/m3/theses/${encodeURIComponent(thesisId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = (await resp.json()) as { thesis?: OpportunityThesis; error?: string };
      if (!resp.ok || !json.thesis) throw new Error(json.error || '更新状态失败');
      setTheses((prev) => prev.map((t) => (t.thesisId === thesisId ? json.thesis! : t)));
    } catch (err) {
      setThesisError(err instanceof Error ? err.message : '更新状态失败');
    }
  };

  const waccSteps = Array.from(
    new Set((dcfResult?.valuation.sensitivityGrid ?? []).map((c) => c.waccPct)),
  ).sort((a, b) => a - b);
  const gSteps = Array.from(
    new Set((dcfResult?.valuation.sensitivityGrid ?? []).map((c) => c.terminalGrowthPct)),
  ).sort((a, b) => a - b);

  const activeFactorMeta = factors.find((f) => f.id === selectedFactor);
  const filteredTheses =
    thesisStatusFilter === 'ALL'
      ? theses
      : theses.filter((t) => t.status === thesisStatusFilter);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header & Sub-Navigation */}
      <div className="flex flex-col gap-3.5 border-b border-slate-200 pb-4 dark:border-slate-800 sm:gap-4 sm:pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400">
            量化研究与估值建模 · 东财真实财报三表 (PIT 披露日) · 两阶段 DCF 数学核验 · A 股 T+1 防泄漏回测
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            量化因子研究与企业财务三表估值
          </h1>
        </div>

        <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
          <button
            type="button"
            onClick={() => setSubTab('screener')}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors sm:min-h-0 sm:text-xs ${
              subTab === 'screener'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>实盘量化选股与联动</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('valuation')}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors sm:min-h-0 sm:text-xs ${
              subTab === 'valuation'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>企业三表与 DCF 估值</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('quant')}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors sm:min-h-0 sm:text-xs ${
              subTab === 'quant'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>PIT 量化因子回测</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('thesis')}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors sm:min-h-0 sm:text-xs ${
              subTab === 'thesis'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>投资假设生命周期 ({theses.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('optimizer')}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors sm:min-h-0 sm:text-xs ${
              subTab === 'optimizer'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>HRP/CVaR 优化与模型库 ({modelExperiments.length})</span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* SUB-TAB 0: Live Real-Market Quant Screener & Dual-Feedback Routing  */}
      {/* =================================================================== */}
      {subTab === 'screener' && (
        <QuantLiveScreenerSubPanel
          report={screenerReport}
          loading={screenerLoading}
          error={screenerError}
          activeMode={screenerMode}
          onChangeMode={(mode) => {
            setScreenerMode(mode);
            void loadLiveScreener(mode);
          }}
          onRefresh={() => void loadLiveScreener(screenerMode)}
          onImportToBacktest={handleImportPoolToBacktest}
          onImportToOptimizer={handleImportPoolToOptimizer}
          onOpenValuation={handleOpenValuationForSymbol}
          onNavigateToTerminal={onNavigateToTerminal}
          onNavigateToIntelligence={onNavigateToIntelligence}
          onNavigateToMarketSector={onNavigateToMarketSector}
        />
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 1: Three-Statement Financials & Two-Stage DCF Valuation    */}
      {/* =================================================================== */}
      {subTab === 'valuation' && (
        <div className="space-y-6">
          {/* Controls Bar */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-60">
                  <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    标的搜索（代码 / 名称 / 拼音）
                  </span>
                  <StockSearchBar
                    compact
                    selectedSymbol={valSymbol}
                    allowWatchlistToggle={false}
                    ariaLabel="搜索估值目标股票"
                    placeholder="搜代码 / 名称 / 拼音..."
                    onSelectSymbol={(sym) => {
                      setValSymbol(sym);
                      setNewThesisSymbol(sym);
                      onSymbolChange?.(sym);
                      loadLocalFinancialsAndDcf(sym, pitAsOfDate || undefined);
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    PIT 时点截断日期 (可选防未来)
                  </label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      type="date"
                      value={pitAsOfDate}
                      onChange={(e) => {
                        const next = e.target.value;
                        setPitAsOfDate(next);
                        loadLocalFinancialsAndDcf(valSymbol, next || undefined);
                      }}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:[color-scheme:dark]"
                    />
                    {pitAsOfDate && (
                      <button
                        type="button"
                        onClick={() => {
                          setPitAsOfDate('');
                          loadLocalFinancialsAndDcf(valSymbol);
                        }}
                        className="whitespace-nowrap rounded border border-slate-300 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                      >
                        清除
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={valLoading}
                  onClick={handleSyncFinancials}
                  className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${valLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{valLoading ? '同步并核算中...' : '同步真实财务三表'}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_SYMBOLS.map((q) => (
                  <button
                    key={q.symbol}
                    type="button"
                    onClick={() => {
                      setValSymbol(q.symbol);
                      setNewThesisSymbol(q.symbol);
                      onSymbolChange?.(q.symbol);
                      loadLocalFinancialsAndDcf(q.symbol, pitAsOfDate || undefined);
                    }}
                    className={`whitespace-nowrap rounded border px-2.5 py-1 text-xs font-mono transition-colors ${
                      valSymbol === q.symbol
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>

            {valError && (
              <div className="mt-3 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {valError}
              </div>
            )}
          </div>

          {statements.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                本地尚无 {valSymbol} {pitAsOfDate ? `截至 ${pitAsOfDate} 的` : ''}三表财报记录
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                点击上方「同步真实财务三表」将直接请求东方财富 F10/数据中心利润表、资产负债表与现金流量表并按披露日入库。
              </p>
            </div>
          ) : (
            <>
              {/* DuPont & Accounting Identity Summary */}
              {statements[0] && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-xs text-slate-500 dark:text-slate-400">最新报告期与 PIT 披露日</div>
                    <div className="mt-1.5 font-mono text-base font-semibold text-slate-900 dark:text-slate-100">
                      {statements[0].secName} · {statements[0].reportName}
                    </div>
                    <div className="mt-1 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      披露日 {statements[0].disclosedDate}
                      {statements[0].revisedDate ? ` (更新 ${statements[0].revisedDate})` : ''}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-xs text-slate-500 dark:text-slate-400">杜邦 ROE 拆解 (净利率 × 周转 × 杠杆)</div>
                    <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      ROE {fmtPlainPct(statements[0].roePct)}
                    </div>
                    <div className="mt-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {fmtPlainPct(statements[0].netMarginPct)} ×{' '}
                      {statements[0].assetTurnover !== null ? statements[0].assetTurnover.toFixed(3) : '--'} ×{' '}
                      {statements[0].equityMultiplier !== null ? statements[0].equityMultiplier.toFixed(2) : '--'}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-xs text-slate-500 dark:text-slate-400">自由现金流 FCF (OCF - Capex)</div>
                    <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {fmtBillions(statements[0].freeCashFlowCny)} 亿元
                    </div>
                    <div className="mt-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      经营 {fmtBillions(statements[0].operatingCashFlowCny)} 亿 · Capex{' '}
                      {fmtBillions(statements[0].capexCny)} 亿
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-xs text-slate-500 dark:text-slate-400">资产负债表恒等式校验 (A - L - E)</div>
                    <div className="mt-1.5 flex items-center gap-1.5 font-mono text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        差额 ¥
                        {statements[0].balanceIdentityDiffCny !== null
                          ? statements[0].balanceIdentityDiffCny.toFixed(2)
                          : '--'}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      资产负债率 {fmtPlainPct(statements[0].debtToAssetPct)}
                    </div>
                  </div>
                </div>
              )}

              {/* Interactive Multi-Period PIT Valuation Band & Financial Trend Chart */}
              <ValuationBandChart
                symbol={valSymbol}
                secName={statements[0]?.secName}
                bars={valBars}
                statements={statements}
                sharesOutstanding={dcfResult?.assumptions.sharesOutstanding ?? null}
                dcfCorridor={
                  dcfResult
                    ? (() => {
                        const vals = dcfResult.valuation.sensitivityGrid.map(
                          (c) => c.intrinsicValuePerShareCny,
                        );
                        return {
                          lowPrice: vals.length > 0 ? Math.min(...vals) : null,
                          basePrice: dcfResult.valuation.intrinsicValuePerShareCny,
                          highPrice: vals.length > 0 ? Math.max(...vals) : null,
                        };
                      })()
                    : null
                }
                previewDcfScenario={hoveredSensCell ?? selectedSensCell}
                hoveredReportDate={hoveredReportDate}
                onHoverReportDate={setHoveredReportDate}
              />

              {/* Standardized Three-Statement Financial Table */}
              <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    标准化财务三表摘要（利润表 / 资产负债表 / 现金流量表 · 悬停行联动上方趋势图）
                  </h2>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    共 {statements.length} 期 · 单位：亿元人民币
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                        <th className="whitespace-nowrap px-3.5 py-2.5 font-medium">报告期</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 font-medium">PIT 披露日</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">营业总收入</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">归母净利润</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">毛利率</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">净利率</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">总资产</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">总负债</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">归母/总权益</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">经营现金流</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">自由现金流</th>
                        <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">ROE</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                      {statements.slice(0, 8).map((s) => {
                        const isLinkedRow = hoveredReportDate === s.reportDate;
                        return (
                        <tr
                          key={s.reportDate}
                          onMouseEnter={() => setHoveredReportDate(s.reportDate)}
                          onMouseLeave={() => setHoveredReportDate(null)}
                          className={`transition-colors ${
                            isLinkedRow
                              ? 'bg-sky-50/90 dark:bg-sky-950/40'
                              : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="whitespace-nowrap px-3.5 py-2.5 font-sans font-medium text-slate-900 dark:text-slate-100">
                            {s.reportName}
                            <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                              {s.reportDate}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-slate-600 dark:text-slate-400">
                            {s.disclosedDate}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-slate-900 dark:text-slate-100">
                            {fmtBillions(s.totalOperateIncomeCny)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-slate-900 dark:text-slate-100">
                            {fmtBillions(s.parentNetProfitCny)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-slate-700 dark:text-slate-300">
                            {fmtPlainPct(s.grossMarginPct)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-slate-700 dark:text-slate-300">
                            {fmtPlainPct(s.netMarginPct)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-slate-700 dark:text-slate-300">
                            {fmtBillions(s.totalAssetsCny)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-slate-700 dark:text-slate-300">
                            {fmtBillions(s.totalLiabilitiesCny)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-slate-700 dark:text-slate-300">
                            {fmtBillions(s.totalEquityCny)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-slate-900 dark:text-slate-100">
                            {fmtBillions(s.operatingCashFlowCny)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                            {fmtBillions(s.freeCashFlowCny)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right text-emerald-700 dark:text-emerald-400">
                            {fmtPlainPct(s.roePct)}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Two-Stage DCF Calculator & 5x5 Sensitivity Heatmap */}
              {dcfResult && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  {/* Left: DCF Parameters */}
                  <form
                    onSubmit={handleRecalculateDcf}
                    className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <Calculator className="h-4 w-4 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          两阶段 DCF 估值假设
                        </h2>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        基准: {dcfResult.basisReportName}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-400">
                          基准 FCF (亿元)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={baseFcfBn}
                          onChange={(e) => setBaseFcfBn(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-400">
                          净现金 (亿元)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={netCashBn}
                          onChange={(e) => setNetCashBn(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-400">
                          总股本 (亿股)
                        </label>
                        <input
                          type="number"
                          step="0.001"
                          value={sharesBn}
                          onChange={(e) => setSharesBn(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-400">
                          参考现价 (CNY)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={overridePrice}
                          onChange={(e) => setOverridePrice(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-400">
                          一阶段 FCF 增速 (%)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          value={growthPct}
                          onChange={(e) => setGrowthPct(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-400">
                          WACC 折现率 (%)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          value={waccPct}
                          onChange={(e) => setWaccPct(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-400">
                          永续增长率 g (%)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          value={termGrowthPct}
                          onChange={(e) => setTermGrowthPct(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-400">
                          显性预测期 (年)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={projYears}
                          onChange={(e) => setProjYears(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 pt-2">
                      <button
                        type="submit"
                        disabled={valLoading}
                        className="w-full whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                      >
                        重新计算 DCF 与敏感性矩阵
                      </button>
                      <button
                        type="button"
                        disabled={thesisLoading}
                        onClick={handleCreateThesisFromDcf}
                        className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <span>基于此估值生成投资假设卡</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </form>

                  {/* Right: Intrinsic Value KPIs & 5x5 Sensitivity Grid */}
                  <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-8">
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">每股内在价值</div>
                        <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          ¥{dcfResult.valuation.intrinsicValuePerShareCny.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">当前参考市价</div>
                        <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {dcfResult.valuation.currentPriceCny !== null
                            ? `¥${dcfResult.valuation.currentPriceCny.toFixed(2)}`
                            : '--'}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">安全边际 (IV-P)/IV</div>
                        <div
                          className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                            (dcfResult.valuation.marginOfSafetyPct ?? 0) >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {fmtPct(dcfResult.valuation.marginOfSafetyPct)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">股权总价值 / 终值占比</div>
                        <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {fmtBillions(dcfResult.valuation.equityValueCny)} 亿
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          TV 占 EV {dcfResult.valuation.terminalValueSharePct.toFixed(1)}%
                        </div>
                      </div>
                    </div>

                    {/* Relative Multiples + Math Identity */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        <span>PE: {dcfResult.valuation.relativeMultiples.peStaticOrTtm ?? '--'}x</span>
                        <span>PB: {dcfResult.valuation.relativeMultiples.pbMrq ?? '--'}x</span>
                        <span>
                          FCF Yield: {fmtPlainPct(dcfResult.valuation.relativeMultiples.fcfYieldPct)}
                        </span>
                        <span>EV/FCF: {dcfResult.valuation.relativeMultiples.evToFcf ?? '--'}x</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          数学校验:{' '}
                          {dcfResult.valuation.mathChecks.pvSumMatchesEv &&
                          dcfResult.valuation.mathChecks.evToEquityConsistent
                            ? 'PV+TV=EV 与 EV+净现金=股权价值 恒等通过'
                            : '存在舍入差异'}
                        </span>
                      </div>
                    </div>

                    {/* Reverse DCF Implied Growth × 2026 Dual-Feedback Market Timing Card */}
                    {dcfResult.reverseDcf && (
                      <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Reverse DCF 市场隐含预期 × 2026 双环择时共振
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                                dcfResult.reverseDcf.valuationVerdict === '明显低估' ||
                                dcfResult.reverseDcf.valuationVerdict === '合理偏低'
                                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : dcfResult.reverseDcf.valuationVerdict === '预期偏贵' ||
                                      dcfResult.reverseDcf.valuationVerdict === '高估透支'
                                    ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                                    : 'bg-slate-200/70 text-slate-800 dark:bg-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {dcfResult.reverseDcf.valuationVerdict}
                            </span>
                            {dcfResult.reverseDcf.impliedFcfGrowthPct !== null && (
                              <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">
                                现价隐含 5Y FCF 年化增速：
                                {dcfResult.reverseDcf.impliedFcfGrowthPct >= 0 ? '+' : ''}
                                {dcfResult.reverseDcf.impliedFcfGrowthPct.toFixed(1)}%
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {onNavigateToTerminal && (
                              <button
                                type="button"
                                onClick={() => onNavigateToTerminal(dcfResult.symbol)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                <Activity className="h-3 w-3" aria-hidden="true" />
                                <span>看量价前瞻</span>
                              </button>
                            )}
                            {onNavigateToIntelligence && (
                              <button
                                type="button"
                                onClick={() => onNavigateToIntelligence(dcfResult.symbol)}
                                className="inline-flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60"
                              >
                                <Sparkles className="h-3 w-3" aria-hidden="true" />
                                <span>DeepSeek 360° 预测</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">
                          {dcfResult.reverseDcf.expectationGapNote}
                        </p>
                        <div className="mt-2 grid grid-cols-1 gap-2 border-t border-slate-200/80 pt-2 text-[11px] dark:border-slate-800 md:grid-cols-2">
                          <div className="text-slate-600 dark:text-slate-400">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              大盘与板块天气：
                            </span>
                            {dcfResult.reverseDcf.marketRegimeTimingVerdict}
                          </div>
                          <div className="text-slate-600 dark:text-slate-400">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              估值×择时姿态：
                            </span>
                            {dcfResult.reverseDcf.combinedActionPosture}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Interactive 5x5 Sensitivity Grid */}
                    <div>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          WACC × 永续增长率 (g) 5×5 每股内在价值敏感性矩阵 (CNY · 点击任意格情景测算)
                        </h3>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          深色中心格为当前设定参数 · 点击格可一键套用重算
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-center font-mono text-xs tabular-nums">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                              <th className="whitespace-nowrap px-2.5 py-2 text-left">WACC \ g</th>
                              {gSteps.map((g) => (
                                <th key={g} className="whitespace-nowrap px-2.5 py-2">
                                  g={g.toFixed(1)}%
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {waccSteps.map((w) => (
                              <tr key={w}>
                                <td className="whitespace-nowrap bg-slate-50 px-2.5 py-2 text-left font-medium text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                                  {w.toFixed(1)}%
                                </td>
                                {gSteps.map((g) => {
                                  const cell = dcfResult.valuation.sensitivityGrid.find(
                                    (c) => Math.abs(c.waccPct - w) < 0.01 && Math.abs(c.terminalGrowthPct - g) < 0.01,
                                  );
                                  const isCenter =
                                    Math.abs(w - dcfResult.assumptions.waccPct) < 0.01 &&
                                    Math.abs(g - dcfResult.assumptions.terminalGrowthPct) < 0.01;
                                  const isSelected =
                                    selectedSensCell !== null &&
                                    Math.abs(selectedSensCell.waccPct - w) < 0.01 &&
                                    Math.abs(selectedSensCell.terminalGrowthPct - g) < 0.01;
                                  const positive = (cell?.upsidePct ?? 0) >= 0;
                                  return (
                                    <td
                                      key={`${w}-${g}`}
                                      className={`whitespace-nowrap p-0 ${
                                        isCenter
                                          ? 'bg-slate-900 font-semibold text-white dark:bg-sky-600'
                                          : cell
                                            ? positive
                                              ? 'bg-emerald-50/70 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                                              : 'bg-rose-50/60 text-rose-900 dark:bg-rose-950/25 dark:text-rose-300'
                                            : 'text-slate-400'
                                      }`}
                                    >
                                      {cell ? (
                                        <button
                                          type="button"
                                          onMouseEnter={() =>
                                            setHoveredSensCell({
                                              waccPct: cell.waccPct,
                                              terminalGrowthPct: cell.terminalGrowthPct,
                                              intrinsicValuePerShareCny: cell.intrinsicValuePerShareCny,
                                              upsidePct: cell.upsidePct,
                                            })
                                          }
                                          onMouseLeave={() => setHoveredSensCell(null)}
                                          onClick={() =>
                                            setSelectedSensCell({
                                              waccPct: cell.waccPct,
                                              terminalGrowthPct: cell.terminalGrowthPct,
                                              intrinsicValuePerShareCny: cell.intrinsicValuePerShareCny,
                                              upsidePct: cell.upsidePct,
                                            })
                                          }
                                          className={`block w-full px-2.5 py-2 text-center transition-all hover:opacity-90 focus:outline-none ${
                                            isSelected ? 'ring-2 ring-inset ring-sky-500' : ''
                                          }`}
                                          title={`悬停可在上方估值带实时预览 WACC=${cell.waccPct.toFixed(1)}%, g=${cell.terminalGrowthPct.toFixed(1)}% 情景线；点击锁定重算`}
                                        >
                                          <div>¥{cell.intrinsicValuePerShareCny.toFixed(2)}</div>
                                          {cell.upsidePct !== null && (
                                            <div className="text-[10px] opacity-80">
                                              {fmtPct(cell.upsidePct, 1)}
                                            </div>
                                          )}
                                        </button>
                                      ) : (
                                        <span className="block px-2.5 py-2">N/A</span>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {selectedSensCell && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50/50 px-3 py-2 text-xs dark:border-sky-900/60 dark:bg-sky-950/25">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            <span>
                              情景参数：<strong>WACC {selectedSensCell.waccPct.toFixed(1)}%</strong> ·{' '}
                              <strong>g {selectedSensCell.terminalGrowthPct.toFixed(1)}%</strong>
                            </span>
                            <span>
                              内在价值：<strong>¥{selectedSensCell.intrinsicValuePerShareCny.toFixed(2)}</strong>
                            </span>
                            {selectedSensCell.upsidePct !== null && (
                              <span
                                className={
                                  selectedSensCell.upsidePct >= 0
                                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                    : 'font-semibold text-rose-700 dark:text-rose-400'
                                }
                              >
                                隐含空间 {fmtPct(selectedSensCell.upsidePct, 1)}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={valLoading}
                            onClick={() =>
                              void runDcfCalculation(
                                selectedSensCell.waccPct,
                                selectedSensCell.terminalGrowthPct,
                              )
                            }
                            className="whitespace-nowrap rounded bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                          >
                            套用此 (WACC, g) 重算 DCF
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: PIT Factor Research & Leakage-Free Backtest              */}
      {/* =================================================================== */}
      {subTab === 'quant' && (
        <div className="space-y-6">
          {/* Config Panel */}
          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    研究因子选择
                  </label>
                  <select
                    value={selectedFactor}
                    onChange={(e) => setSelectedFactor(e.target.value as FactorId)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {factors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  {activeFactorMeta && (
                    <p className="mt-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      定义公式：{activeFactorMeta.formula}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-400">
                      调仓持有天数 (&ge;1)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={rebalanceDays}
                      onChange={(e) => setRebalanceDays(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-400">
                      Top-K 持仓数
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={topK}
                      onChange={(e) => setTopK(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-400">
                      双边滑点 (bps)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={slippageBps}
                      onChange={(e) => setSlippageBps(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    实盘标的股票池（已选 {universeSymbols.length} 只真实 A 股）
                  </label>
                  <div className="flex items-center gap-2">
                    <StockSearchBar
                      compact
                      clearOnSelect
                      className="w-56"
                      allowWatchlistToggle={false}
                      ariaLabel="搜索并添加股票至因子股票池"
                      placeholder="搜代码 / 名称加股票池..."
                      onSelectSymbol={(s) => {
                        if (s && !universeSymbols.includes(s)) {
                          setUniverseSymbols((prev) => [...prev, s]);
                        }
                        setCustomUniverseSymbol('');
                      }}
                    />
                    {customUniverseSymbol && (
                      <button
                        type="button"
                        onClick={() => {
                          const s = customUniverseSymbol.trim();
                          if (s && !universeSymbols.includes(s)) {
                            setUniverseSymbols((prev) => [...prev, s]);
                            setCustomUniverseSymbol('');
                          }
                        }}
                        className="whitespace-nowrap rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                      >
                        加入股票池
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {universeSymbols.map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() =>
                        setUniverseSymbols((prev) =>
                          prev.length > 3 ? prev.filter((x) => x !== sym) : prev,
                        )
                      }
                      title="点击移出股票池（至少保留3只）"
                      className="rounded border border-slate-300 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-800 hover:border-rose-400 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {sym} ×
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={enforcePriceLimits}
                        onChange={(e) => setEnforcePriceLimits(e.target.checked)}
                      />
                      <span>A 股涨跌停与 T+1 成交限制</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={forceSyncBars}
                        onChange={(e) => setForceSyncBars(e.target.checked)}
                      />
                      <span>强制重拉腾讯前复权日线</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={backtestLoading}
                    onClick={handleRunBacktest}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${backtestLoading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{backtestLoading ? '拉取真实日线并回测中...' : '同步真实日线并运行 PIT 回测'}</span>
                  </button>
                </div>
              </div>
            </div>

            {backtestError && (
              <div className="mt-3 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {backtestError}
              </div>
            )}
          </div>

          {!backtestResult ? (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                点击「同步真实日线并运行 PIT 回测」开始跨标的截面因子验证
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                系统将自动同步各标的真实前复权日线（若选用 QUALITY_ROE 同步东财 PIT 财报），严控 T+1、涨跌停、印花税/佣金/滑点与等权基准对比。
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Zero-Leakage PIT Audit Banner & Register Factor Experiment Action */}
              <div
                className={`flex flex-col justify-between gap-3 rounded-lg border px-4 py-3 text-xs sm:flex-row sm:items-center ${
                  backtestResult.pitAuditPassed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                }`}
              >
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">
                      {backtestResult.pitAuditPassed
                        ? 'PIT 防未来函数审计通过 (0 次未来泄漏)'
                        : '检测到 PIT 时点异常'}
                    </div>
                    <div className="mt-0.5 opacity-90">{backtestResult.pitAuditDetails}</div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={modelActionLoading}
                  onClick={() => void handleRegisterFactorExperiment()}
                  className="shrink-0 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  登记因子至 Champion/Challenger 台账
                </button>
              </div>

              {backtestNotice && (
                <div className="flex items-center gap-2 rounded-lg border border-sky-300 bg-sky-50 px-4 py-2.5 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{backtestNotice}</span>
                </div>
              )}

              {/* 6 Metrics Grid */}
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">均值 IC / Rank IC</div>
                  <div className="mt-1.5 whitespace-nowrap font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {backtestResult.icMean.toFixed(3)} / {backtestResult.rankIcMean.toFixed(3)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">ICIR 稳定性</div>
                  <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {backtestResult.icIr.toFixed(3)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">策略年化净收益</div>
                  <div
                    className={`mt-1.5 font-mono text-lg font-semibold tabular-nums ${
                      backtestResult.annualizedReturnPct >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {fmtPct(backtestResult.annualizedReturnPct)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">超额收益 (vs 等权基准)</div>
                  <div
                    className={`mt-1.5 font-mono text-lg font-semibold tabular-nums ${
                      backtestResult.excessReturnPct >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {fmtPct(backtestResult.excessReturnPct)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    基准 {fmtPct(backtestResult.benchmarkAnnualReturnPct)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">最大回撤 / Sharpe</div>
                  <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    -{backtestResult.maxDrawdownPct.toFixed(2)}%
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Sharpe {backtestResult.sharpeRatio.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">换手与费用拖累</div>
                  <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                    {backtestResult.totalCostDragPct.toFixed(2)}%
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    平均单边换手 {backtestResult.avgTurnoverPct.toFixed(1)}%
                  </div>
                </div>
              </div>

              {/* Charts Row: NAV Curve + Q1-Q5 Quantile Monotonicity */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        扣费后净值曲线 vs 等权基准 ({backtestResult.barPeriodStart} ~ {backtestResult.barPeriodEnd})
                      </h2>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        实线：扣佣金/印花税/滑点后净值 · 虚线：同股票池等权基准
                      </p>
                    </div>
                  </div>
                  <NavCurveSvg points={backtestResult.navSeries} />
                </section>

                <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
                  <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Q1–Q5 分层单调性检验 (平均单期收益率)
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Q1 最低因子分位 → Q5 最高因子分位（{backtestResult.rebalanceCount} 次截面调仓）
                    </p>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {backtestResult.quantileStats.map((q) => {
                      const widthPct = Math.min(100, Math.max(4, Math.abs(q.avgPeriodReturnPct) * 18));
                      const pos = q.avgPeriodReturnPct >= 0;
                      return (
                        <div key={q.quantile} className="flex items-center gap-3 text-xs">
                          <span className="w-8 font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {q.quantile}
                          </span>
                          <div className="h-5 flex-1 overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                            <svg
                              viewBox="0 0 100 16"
                              preserveAspectRatio="none"
                              className="h-full w-full block"
                            >
                              <rect
                                x="0"
                                y="0"
                                width={widthPct}
                                height="16"
                                className={
                                  pos ? 'fill-emerald-600 dark:fill-emerald-500' : 'fill-rose-600 dark:fill-rose-500'
                                }
                              />
                            </svg>
                          </div>
                          <span
                            className={`w-20 text-right font-mono tabular-nums ${
                              pos
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {fmtPct(q.avgPeriodReturnPct)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: Opportunity Thesis Lifecycle                             */}
      {/* =================================================================== */}
      {subTab === 'thesis' && (
        <div className="space-y-6">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              研究安全边界：投资假设卡片仅用于研究命题、估值安全边际、量化信号与反方证伪风险追踪，严禁自动触发任何资金交易或券商路由。
            </span>
          </div>

          <form
            onSubmit={handleCreateThesis}
            className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              新建研究驱动投资假设 (OpportunityThesis)
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="lg:col-span-3">
                <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  A 股标的
                </span>
                <StockSearchBar
                  compact
                  selectedSymbol={newThesisSymbol}
                  allowWatchlistToggle={false}
                  ariaLabel="选择投资假设标的"
                  placeholder="搜代码 / 名称..."
                  onSelectSymbol={(sym) => setNewThesisSymbol(sym)}
                />
              </div>
              <div className="lg:col-span-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  核心假设命题 (自动关联 DCF 估值与公告情报事件)
                </label>
                <input
                  type="text"
                  required
                  value={newThesisHeadline}
                  onChange={(e) => setNewThesisHeadline(e.target.value)}
                  placeholder="例如：高分红叠加低估值安全边际修复跟踪"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="lg:col-span-3">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  反方证伪风险边界 (可选)
                </label>
                <input
                  type="text"
                  value={newThesisRisk}
                  onChange={(e) => setNewThesisRisk(e.target.value)}
                  placeholder="若扣非增速转负或现金流恶化则否决"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="flex items-end lg:col-span-2">
                <button
                  type="submit"
                  disabled={thesisLoading}
                  className="w-full whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  {thesisLoading ? '落盘中...' : '落盘投资假设'}
                </button>
              </div>
            </div>
            {thesisError && (
              <div className="mt-3 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {thesisError}
              </div>
            )}
          </form>

          {/* Filter & Cards */}
          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'CANDIDATE', 'RESEARCHING', 'VERIFIED', 'WATCHING', 'INSUFFICIENT_EVIDENCE', 'REJECTED'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setThesisStatusFilter(st)}
                  className={`whitespace-nowrap rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                    thesisStatusFilter === st
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {st === 'ALL' ? `全部 (${theses.length})` : THESIS_STATUS_LABELS[st]}
                </button>
              ),
            )}
          </div>

          {filteredTheses.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              当前筛选条件下暂无投资假设卡片。可在上方新建或从「企业三表与 DCF 估值」一键生成。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredTheses.map((t) => (
                <article
                  key={t.thesisId}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400">
                          {t.symbol} · {t.secName} · ID {t.thesisId}
                        </div>
                        <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                          {t.headline}
                        </h3>
                      </div>
                      <span
                        className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${
                          t.status === 'VERIFIED'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : t.status === 'REJECTED'
                              ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                              : 'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-3 rounded-md border border-slate-100 bg-slate-50 p-3 font-mono text-xs tabular-nums dark:border-slate-800 dark:bg-slate-950/60">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">DCF 每股估值</div>
                        <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                          {t.intrinsicValuePerShareCny !== null
                            ? `¥${t.intrinsicValuePerShareCny.toFixed(2)}`
                            : '--'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">记录现价</div>
                        <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                          {t.currentPriceCny !== null ? `¥${t.currentPriceCny.toFixed(2)}` : '--'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">隐含空间</div>
                        <div
                          className={`mt-0.5 font-semibold ${
                            (t.upsidePct ?? 0) >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {fmtPct(t.upsidePct)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                      <p>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">估值依据：</span>
                        {t.valuationSummary}
                      </p>
                      <p>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">因子信号：</span>
                        {t.factorSummary}
                      </p>
                      <p className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t.counterThesisRisk}</span>
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      关联公告事件 {t.linkedEventIds.length} 条 · 更新 {t.updatedAt.slice(0, 10)}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { status: 'RESEARCHING', label: '深入研究' },
                          { status: 'VERIFIED', label: '验证通过' },
                          { status: 'WATCHING', label: '观察' },
                          { status: 'REJECTED', label: '证伪否决' },
                        ] as const
                      ).map((btn) => (
                        <button
                          key={btn.status}
                          type="button"
                          disabled={t.status === btn.status}
                          onClick={() => handleTransitionThesis(t.thesisId, btn.status)}
                          className="whitespace-nowrap rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 4: HRP / CVaR Portfolio Optimizer & Model Registry          */}
      {/* =================================================================== */}
      {subTab === 'optimizer' && (
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  多模型资产配置优化：HRP / IVP / 限额最小方差 / 等权 + 95% CVaR 尾部风险核验
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  采用公共交易日对齐收益率矩阵与 Lopez de Prado 层次风险平价分解；输出仅作组合目标政策建议，不自动产生任何交易指令
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {screenerReport && screenerReport.tradeDate !== 'UNAVAILABLE' && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextCash = String(screenerReport.recommendedCashFloorPct);
                      const nextCap = String(Math.max(15, screenerReport.singleStockCapPct));
                      setOptCashPct(nextCash);
                      setOptMaxCapPct(nextCap);
                      setOptNotice(
                        `已套用今日 2026 双环「${screenerReport.marketStage}」风控约束：现金缓冲 ≥ ${nextCash}%，单票上限 ≤ ${nextCap}%。`,
                      );
                    }}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/50"
                  >
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      套用今日双环约束 (现金≥{screenerReport.recommendedCashFloorPct}% / 单票≤
                      {Math.max(15, screenerReport.singleStockCapPct)}%)
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={optLoading}
                  onClick={() => void handleRunMultiModelOpt()}
                  className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${optLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{optLoading ? '协方差求解中...' : '运行 4 模型协同优化'}</span>
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-2 lg:col-span-6">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  优化资产池（点击增减，当前已选 {optSymbols.length} 只；支持从「实盘量化选股」一键导入动态池）
                </span>
                <div className="flex flex-wrap gap-2">
                  {Array.from(new Set([...optSymbols, ...QUICK_SYMBOLS.map((q) => q.symbol)])).map(
                    (sym) => {
                      const quick = QUICK_SYMBOLS.find((q) => q.symbol === sym);
                      const selected = optSymbols.includes(sym);
                      return (
                        <button
                          key={sym}
                          type="button"
                          onClick={() => {
                            setOptSymbols((prev) =>
                              selected
                                ? prev.length > 2
                                  ? prev.filter((s) => s !== sym)
                                  : prev
                                : [...prev, sym],
                            );
                          }}
                          className={`whitespace-nowrap rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                            selected
                              ? 'border-sky-600 bg-sky-50 text-sky-900 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-200'
                              : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                          }`}
                        >
                          {quick ? quick.label : sym}
                        </button>
                      );
                    },
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs lg:col-span-6 sm:grid-cols-4">
                <div>
                  <label htmlFor="m7-cash-pct" className="block font-medium text-slate-600 dark:text-slate-400">
                    现金缓冲 (%)
                  </label>
                  <input
                    id="m7-cash-pct"
                    type="number"
                    min={0}
                    max={80}
                    value={optCashPct}
                    onChange={(e) => setOptCashPct(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="m7-cap-pct" className="block font-medium text-slate-600 dark:text-slate-400">
                    单票上限 (%)
                  </label>
                  <input
                    id="m7-cap-pct"
                    type="number"
                    min={15}
                    max={100}
                    value={optMaxCapPct}
                    onChange={(e) => setOptMaxCapPct(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="m7-target-portfolio" className="block font-medium text-slate-600 dark:text-slate-400">
                    导入目标账簿
                  </label>
                  <select
                    id="m7-target-portfolio"
                    value={optPortfolioId}
                    onChange={(e) => setOptPortfolioId(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {(portfolios.length > 0
                      ? portfolios
                      : [{ id: 'p-readonly-main', name: '个人实盘主账簿', accountType: 'REAL_READONLY', createdAt: '' }]
                    ).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end pb-1">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={optSyncBars}
                      onChange={(e) => setOptSyncBars(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>强制刷新日线</span>
                  </label>
                </div>
              </div>
            </div>

            {optError && (
              <div className="mt-4 rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {optError}
              </div>
            )}
            {optNotice && (
              <div className="mt-4 rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                {optNotice}
              </div>
            )}
          </section>

          {optReport && (
            <>
              {/* 4-Model Risk & Return Matrix */}
              <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    四模型样本对照与尾部风险 (VaR / CVaR 95%)
                  </h3>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                    公共对齐 {optReport.alignedDays} 交易日 ({optReport.dateRangeStart} ~ {optReport.dateRangeEnd})
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <tr className="whitespace-nowrap">
                        <th className="px-4 py-2.5 font-medium">选择</th>
                        <th className="px-4 py-2.5 font-medium">优化方法</th>
                        <th className="px-4 py-2.5 font-medium text-right">样本年化收益</th>
                        <th className="px-4 py-2.5 font-medium text-right">年化波动</th>
                        <th className="px-4 py-2.5 font-medium text-right">夏普 / 索提诺</th>
                        <th className="px-4 py-2.5 font-medium text-right">最大回撤</th>
                        <th className="px-4 py-2.5 font-medium text-right">日度 95% VaR</th>
                        <th className="px-4 py-2.5 font-medium text-right">日度 95% CVaR</th>
                        <th className="px-4 py-2.5 font-medium text-right">分散化比率</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                      {optReport.models.map((m) => {
                        const active = m.method === selectedOptMethod;
                        return (
                          <tr
                            key={m.method}
                            onClick={() => setSelectedOptMethod(m.method)}
                            className={`cursor-pointer transition-colors ${
                              active
                                ? 'bg-sky-50/70 dark:bg-sky-950/30'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="px-4 py-2.5">
                              <input
                                type="radio"
                                name="m7-opt-method"
                                checked={active}
                                onChange={() => setSelectedOptMethod(m.method)}
                                aria-label={`选择 ${m.label}`}
                              />
                            </td>
                            <td className="px-4 py-2.5 font-sans font-medium text-slate-900 dark:text-slate-100">
                              {m.label}
                            </td>
                            <td className="px-4 py-2.5 text-right">{fmtPct(m.annualReturnPct)}</td>
                            <td className="px-4 py-2.5 text-right">{m.annualVolPct.toFixed(2)}%</td>
                            <td className="px-4 py-2.5 text-right">
                              {m.sharpeRatio.toFixed(2)} / {m.sortinoRatio.toFixed(2)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-amber-700 dark:text-amber-400">
                              -{m.maxDrawdownPct.toFixed(2)}%
                            </td>
                            <td className="px-4 py-2.5 text-right">{m.var95DailyPct.toFixed(2)}%</td>
                            <td className="px-4 py-2.5 text-right font-semibold text-rose-700 dark:text-rose-400">
                              {m.cvar95DailyPct.toFixed(2)}%
                            </td>
                            <td className="px-4 py-2.5 text-right">{m.diversificationRatio.toFixed(2)}x</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Selected Model Asset Weights & Policy Export */}
              {(() => {
                const chosen = optReport.models.find((m) => m.method === selectedOptMethod) ?? optReport.models[0];
                return (
                  <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          当前选中方案权重明细：{chosen.label}（现金保留 {optReport.cashBufferPct}%）
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          单票风险贡献 (Marginal Risk Contribution) 与建议配比
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={modelActionLoading}
                          onClick={() => void handleRegisterOptimizerExperiment()}
                          className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          登记为挑战者模型实验
                        </button>
                        <button
                          type="button"
                          disabled={modelActionLoading}
                          onClick={() => void handleApplyWeightsToPolicy()}
                          className="whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                        >
                          导入组合投资政策 (只读计划)
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                          <tr className="whitespace-nowrap">
                            <th className="px-4 py-2 font-medium">标的</th>
                            <th className="px-4 py-2 font-medium">名称</th>
                            <th className="px-4 py-2 font-medium text-right">建议组合权重</th>
                            <th className="px-4 py-2 font-medium text-right">个体年化波动</th>
                            <th className="px-4 py-2 font-medium text-right">组合风险贡献占比</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                          {chosen.weights.map((w) => (
                            <tr key={w.symbol}>
                              <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                                {w.symbol}
                              </td>
                              <td className="px-4 py-2 font-sans text-slate-700 dark:text-slate-300">
                                {w.name}
                              </td>
                              <td className="px-4 py-2 text-right font-semibold text-sky-700 dark:text-sky-400">
                                {w.targetWeightPct.toFixed(2)}%
                              </td>
                              <td className="px-4 py-2 text-right">{w.annualVolPct.toFixed(2)}%</td>
                              <td className="px-4 py-2 text-right">{w.riskContributionPct.toFixed(2)}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                );
              })()}
            </>
          )}

          {/* Champion vs Challenger Model Experiment Registry */}
          <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Champion / Challenger 模型实验台账
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  晋升某实验为 CHAMPION 将自动把同类型原冠军降级为 CHALLENGER，支持可审计回滚与归档
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                共 {modelExperiments.length} 条记录
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <tr className="whitespace-nowrap">
                    <th className="px-4 py-2.5 font-medium">角色</th>
                    <th className="px-4 py-2.5 font-medium">模型名称</th>
                    <th className="px-4 py-2.5 font-medium">类型 / 参数</th>
                    <th className="px-4 py-2.5 font-medium text-right">年化收益</th>
                    <th className="px-4 py-2.5 font-medium text-right">夏普</th>
                    <th className="px-4 py-2.5 font-medium text-right">最大回撤</th>
                    <th className="px-4 py-2.5 font-medium text-right">CVaR95</th>
                    <th className="px-4 py-2.5 font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {modelExperiments.map((exp) => (
                    <tr key={exp.experimentId}>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-block rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            exp.role === 'CHAMPION'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : exp.role === 'CHALLENGER'
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {exp.role}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                        <div>{exp.modelName}</div>
                        <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          {exp.notes}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        {exp.modelType} · {exp.parametersSummary}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {fmtPct(exp.annualReturnPct)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {exp.sharpeRatio.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        -{exp.maxDrawdownPct.toFixed(2)}%
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {exp.cvar95DailyPct !== null ? `${exp.cvar95DailyPct.toFixed(2)}%` : '--'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={modelActionLoading || exp.role === 'CHAMPION'}
                            onClick={() => void handleUpdateModelRole(exp.experimentId, 'CHAMPION')}
                            className="whitespace-nowrap rounded border border-emerald-300 px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                          >
                            设为冠军
                          </button>
                          <button
                            type="button"
                            disabled={modelActionLoading || exp.role === 'ARCHIVED'}
                            onClick={() => void handleUpdateModelRole(exp.experimentId, 'ARCHIVED')}
                            className="whitespace-nowrap rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            归档
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {modelExperiments.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        暂无已登记实验记录；运行上方 4 模型协同优化后点击“登记为挑战者模型实验”即可纳入基线对照
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

const NavCurveSvg: React.FC<{
  points: FactorBacktestResult['navSeries'];
}> = ({ points }) => {
  const [zoomPreset, setZoomPreset] = useState<ChartZoomPreset>('ALL');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showGross, setShowGross] = useState(false);

  const alignedAll = React.useMemo(() => computeBacktestAlignedSeries(points), [points]);
  const visible = React.useMemo(
    () => sliceSeriesByZoom(alignedAll, zoomPreset),
    [alignedAll, zoomPreset],
  );

  if (visible.length < 2) {
    return (
      <div className="py-12 text-center text-xs text-slate-500">
        调仓数据点不足，无法绘制净值曲线
      </div>
    );
  }

  const width = 680;
  const padL = 48;
  const padR = 16;
  const upperTop = 14;
  const upperH = 156;
  const gapY = 22;
  const lowerTop = upperTop + upperH + gapY;
  const lowerH = 74;
  const height = lowerTop + lowerH + 24;
  const innerW = width - padL - padR;

  const allVals = visible.flatMap((p) =>
    showGross
      ? [p.strategyNetNav, p.strategyGrossNav, p.benchmarkNav]
      : [p.strategyNetNav, p.benchmarkNav],
  );
  const minVal = Math.min(...allVals) * 0.985;
  const maxVal = Math.max(...allVals) * 1.015;
  const span = Math.max(0.01, maxVal - minVal);

  const minDd = Math.min(-2, ...visible.map((p) => p.drawdownPct)) * 1.15;
  const spanDd = Math.max(2, Math.abs(minDd));

  const toX = (idx: number) => padL + (idx / Math.max(1, visible.length - 1)) * innerW;
  const toUpperY = (v: number) => upperTop + upperH - ((v - minVal) / span) * upperH;
  const toLowerY = (ddPct: number) => lowerTop + (Math.abs(Math.min(0, ddPct)) / spanDd) * lowerH;

  const netPath = visible
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${toX(idx).toFixed(1)},${toUpperY(p.strategyNetNav).toFixed(1)}`)
    .join(' ');
  const grossPath = visible
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${toX(idx).toFixed(1)},${toUpperY(p.strategyGrossNav).toFixed(1)}`)
    .join(' ');
  const benchPath = visible
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${toX(idx).toFixed(1)},${toUpperY(p.benchmarkNav).toFixed(1)}`)
    .join(' ');

  const ddAreaPath = `${visible
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${toX(idx).toFixed(1)},${toLowerY(p.drawdownPct).toFixed(1)}`)
    .join(' ')} L${toX(visible.length - 1).toFixed(1)},${lowerTop} L${toX(0).toFixed(1)},${lowerTop} Z`;

  const ticks = [minVal, (minVal + maxVal) / 2, maxVal];
  const activeIdx = hoveredIdx !== null && hoveredIdx < visible.length ? hoveredIdx : visible.length - 1;
  const activePt = visible[activeIdx];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padL, Math.min(padL + innerW, relX));
    const ratio = (clamped - padL) / innerW;
    setHoveredIdx(Math.round(ratio * (visible.length - 1)));
  };

  return (
    <div className="mt-3 space-y-2" data-testid="backtest-interactive-chart">
      {/* Zoom + Gross Toggle Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
          {(['3M', '6M', '1Y', 'ALL'] as const).map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => {
                setZoomPreset(z);
                setHoveredIdx(null);
              }}
              className={`rounded px-2 py-0.5 font-mono transition-colors ${
                zoomPreset === z
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              {z === '3M' ? '近3月' : z === '6M' ? '近6月' : z === '1Y' ? '近1年' : '全部'}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowGross((v) => !v)}
          className={`rounded border px-2 py-0.5 font-mono transition-colors ${
            showGross
              ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
              : 'border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400'
          }`}
        >
          {showGross ? '已叠加扣费前净值' : '+ 对比扣费前净值'}
        </button>
      </div>

      {/* Synchronized Crosshair Readout HUD */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-slate-200/80 bg-slate-50/75 px-2.5 py-1.5 font-mono text-[11px] tabular-nums dark:border-slate-800 dark:bg-slate-950/60">
        <span className="font-semibold text-slate-900 dark:text-slate-100">{activePt.date}</span>
        <span className="text-sky-700 dark:text-sky-400">
          扣费净值 {activePt.strategyNetNav.toFixed(3)}
        </span>
        <span className="text-slate-500 dark:text-slate-400">
          基准 {activePt.benchmarkNav.toFixed(3)}
        </span>
        <span
          className={
            activePt.excessReturnPct >= 0
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-rose-700 dark:text-rose-400'
          }
        >
          超额 {activePt.excessReturnPct >= 0 ? '+' : ''}
          {activePt.excessReturnPct.toFixed(2)}%
        </span>
        <span className="text-rose-600 dark:text-rose-400">
          回撤 {activePt.drawdownPct.toFixed(2)}%
        </span>
        <span className="text-slate-500 dark:text-slate-400">
          当期换手 {activePt.turnoverPct.toFixed(1)}%
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full select-none overflow-visible"
        role="img"
        aria-label="扣费后净值曲线与动态回撤双面板联动图"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {ticks.map((t, i) => {
          const y = toUpperY(t);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
              >
                {t.toFixed(3)}
              </text>
            </g>
          );
        })}

        <path
          d={benchPath}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeDasharray="5 4"
          className="text-slate-400 dark:text-slate-500"
        />
        {showGross && (
          <path
            d={grossPath}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={1.5}
            strokeDasharray="3 2"
          />
        )}
        <path
          d={netPath}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          className="text-sky-600 dark:text-sky-400"
        />

        {/* Lower Synchronized Drawdown Sub-Pane */}
        <text
          x={padL}
          y={lowerTop - 6}
          className="fill-slate-500 font-mono text-[9.5px] dark:fill-slate-400"
        >
          动态回撤副图（% · 与上方净值时间轴严格对齐）
        </text>
        <rect
          x={padL}
          y={lowerTop}
          width={innerW}
          height={lowerH}
          fill="none"
          className="stroke-slate-200 dark:stroke-slate-800"
        />
        <path d={ddAreaPath} className="fill-rose-500/20 stroke-rose-500 dark:fill-rose-500/25" strokeWidth={1.2} />
        <text
          x={padL - 6}
          y={lowerTop + 8}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[9.5px] dark:fill-slate-400"
        >
          0%
        </text>
        <text
          x={padL - 6}
          y={lowerTop + lowerH}
          textAnchor="end"
          className="fill-rose-500 font-mono text-[9.5px]"
        >
          {minDd.toFixed(1)}%
        </text>

        {/* Crosshair aligned across both NAV & Drawdown panes */}
        {hoveredIdx !== null && (
          <g pointerEvents="none">
            <line
              x1={toX(activeIdx)}
              y1={upperTop}
              x2={toX(activeIdx)}
              y2={lowerTop + lowerH}
              stroke="#0284c7"
              strokeWidth={1}
              strokeDasharray="3 2"
            />
            <circle
              cx={toX(activeIdx)}
              cy={toUpperY(activePt.strategyNetNav)}
              r={4}
              className="fill-sky-600 stroke-white dark:fill-sky-400 dark:stroke-slate-900"
              strokeWidth={1.5}
            />
            <circle
              cx={toX(activeIdx)}
              cy={toUpperY(activePt.benchmarkNav)}
              r={3}
              className="fill-slate-500 stroke-white dark:stroke-slate-900"
              strokeWidth={1.2}
            />
            <circle
              cx={toX(activeIdx)}
              cy={toLowerY(activePt.drawdownPct)}
              r={3.5}
              className="fill-rose-600 stroke-white dark:stroke-slate-900"
              strokeWidth={1.2}
            />
          </g>
        )}

        <text
          x={padL}
          y={height - 6}
          textAnchor="start"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {visible[0].date}
        </text>
        <text
          x={width - padR}
          y={height - 6}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {visible[visible.length - 1].date}
        </text>
      </svg>
    </div>
  );
};
