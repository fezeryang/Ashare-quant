import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calculator,
  ChevronDown,
  Compass,
  Layers,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  HorizonExpectationProfile,
  StockFullDiagnosisSnapshot,
  StockIntelDossier,
  TradingHorizon,
} from '../../domain/types';
import { StockIntelDossierPanel } from '../intelligence/StockIntelDossierPanel';

function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '--';
  return `¥${v.toFixed(2)}`;
}

function fmtSignedPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '--';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function scoreBarColor(score: number | null): string {
  if (score === null) return 'bg-slate-300 dark:bg-slate-700';
  if (score >= 70) return 'bg-emerald-600 dark:bg-emerald-500';
  if (score >= 52) return 'bg-sky-600 dark:bg-sky-500';
  if (score >= 38) return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-rose-600 dark:bg-rose-500';
}

interface StockPredictiveCockpitProps {
  diagnosis: StockFullDiagnosisSnapshot | null;
  loading: boolean;
  tradingHorizon?: TradingHorizon;
  horizonProfile?: HorizonExpectationProfile | null;
  allHorizonProfiles?: HorizonExpectationProfile[];
  onChangeTradingHorizon?: (horizon: TradingHorizon) => void;
  onRefresh: () => void;
  onNavigateToStockForecast?: (symbol: string) => void;
  onNavigateToQuant?: (symbol: string) => void;
  onNavigateToMarketSector?: (sector?: string) => void;
}

export const StockPredictiveCockpit: React.FC<StockPredictiveCockpitProps> = ({
  diagnosis,
  loading,
  tradingHorizon,
  horizonProfile = null,
  allHorizonProfiles = [],
  onChangeTradingHorizon,
  onRefresh,
  onNavigateToStockForecast,
  onNavigateToQuant,
  onNavigateToMarketSector,
}) => {
  const [selectedDimId, setSelectedDimId] = useState<string | null>(null);
  const [hoveredScenarioId, setHoveredScenarioId] = useState<string | null>(null);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(null);

  // Interactive R/R Plan Simulator state (read-only math calculator, zero order execution)
  const [simEntry, setSimEntry] = useState<string>('');
  const [simStop, setSimStop] = useState<string>('');
  const [simTarget, setSimTarget] = useState<string>('');

  // Embedded 8-channel real intelligence dossier
  const [dossier, setDossier] = useState<StockIntelDossier | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierSyncing, setDossierSyncing] = useState(false);
  const [dossierError, setDossierError] = useState<string | null>(null);

  const activeSymbol = diagnosis?.symbol ?? null;

  useEffect(() => {
    if (!diagnosis) return;
    const cur = diagnosis.currentPrice;
    const activeList =
      horizonProfile && horizonProfile.scenarios.length > 0
        ? horizonProfile.scenarios
        : diagnosis.predictiveScenarios;
    const bear = activeList.find((s) => s.id === 'BEAR_INVALIDATION');
    const bull = activeList.find((s) => s.id === 'BULL_BREAKOUT');
    if (cur && cur > 0) {
      setSimEntry(cur.toFixed(2));
      const defaultStop =
        horizonProfile?.suggestedStopPrice ??
        diagnosis.technicals?.supportLevels[0]?.price ??
        bear?.invalidationPrice ??
        cur * 0.94;
      const defaultTarget =
        horizonProfile?.suggestedTargetPrice ??
        bull?.targetPriceHigh ??
        diagnosis.technicals?.resistanceLevels[0]?.price ??
        cur * 1.09;
      setSimStop(Math.max(0.01, defaultStop).toFixed(2));
      setSimTarget(Math.max(cur * 1.01, defaultTarget).toFixed(2));
    }
    setSelectedDimId(diagnosis.dimensions[0]?.id ?? null);
    setSelectedScenarioId(null);
  }, [diagnosis, horizonProfile?.horizon]);

  useEffect(() => {
    if (!activeSymbol) {
      setDossier(null);
      return;
    }
    let cancelled = false;
    setDossierLoading(true);
    setDossierError(null);
    fetch(`/api/intelligence/stock-dossier?symbol=${encodeURIComponent(activeSymbol)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { dossier?: StockIntelDossier | null } | null) => {
        if (!cancelled) setDossier(json?.dossier ?? null);
      })
      .catch(() => {
        if (!cancelled) setDossier(null);
      })
      .finally(() => {
        if (!cancelled) setDossierLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSymbol]);

  const handleSyncDossier = useCallback(async () => {
    if (!activeSymbol) return;
    setDossierSyncing(true);
    setDossierError(null);
    try {
      const resp = await fetch('/api/intelligence/stock-dossier/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: activeSymbol }),
      });
      const json = (await resp.json()) as { dossier?: StockIntelDossier; error?: string };
      if (!resp.ok || !json.dossier) throw new Error(json.error || `HTTP ${resp.status}`);
      setDossier(json.dossier);
    } catch (err) {
      setDossierError(err instanceof Error ? err.message : '同步 8 源个股情报失败');
    } finally {
      setDossierSyncing(false);
    }
  }, [activeSymbol]);

  if (loading && !diagnosis) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        正在计算个股五维全维诊断、VWAP 筹码结构与 1–5 交易日三情景价格走廊...
      </div>
    );
  }

  if (!diagnosis) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        暂无该标的的全维前瞻快照，请点击「刷新全维诊断」加载真实 K 线与全市场结构。
      </div>
    );
  }

  const tech = diagnosis.technicals;
  const sec = diagnosis.sectorStanding;
  const val = diagnosis.valuationAnchor;
  const scenarios =
    horizonProfile && horizonProfile.scenarios.length > 0
      ? horizonProfile.scenarios.map((s) => ({
          ...s,
          horizonLabel: horizonProfile.daysLabel,
        }))
      : diagnosis.predictiveScenarios.map((s) => ({
          ...s,
          probabilityPct: null as number | null,
        }));

  const bearSc = scenarios.find((s) => s.id === 'BEAR_INVALIDATION');
  const bullSc = scenarios.find((s) => s.id === 'BULL_BREAKOUT');
  const baseSc = scenarios.find((s) => s.id === 'BASE_CONSOLIDATION');
  const curP = diagnosis.currentPrice;

  const entryNum = Number(simEntry);
  const stopNum = Number(simStop);
  const targetNum = Number(simTarget);
  const simValid =
    Number.isFinite(entryNum) &&
    Number.isFinite(stopNum) &&
    Number.isFinite(targetNum) &&
    entryNum > 0 &&
    stopNum > 0 &&
    targetNum > 0;
  const riskPct = simValid ? ((entryNum - stopNum) / entryNum) * 100 : null;
  const rewardPct = simValid ? ((targetNum - entryNum) / entryNum) * 100 : null;
  const rrRatio =
    riskPct !== null && rewardPct !== null && riskPct > 0.05 ? rewardPct / riskPct : null;
  const breakevenWinRatePct = rrRatio !== null && rrRatio > 0 ? (1 / (1 + rrRatio)) * 100 : null;
  const singleCapPct = sec.singleStockCapPct ?? 15;
  // Risk-budgeted suggested position: limit single-trade drawdown to <= 1.2% of total NAV, capped by 2026 dual-feedback singleCapPct
  const suggestedPosPct =
    riskPct !== null && riskPct > 0.2
      ? Math.min(singleCapPct, Math.max(2, Math.round((1.2 / (riskPct / 100)) * 10) / 10))
      : null;

  const corridorPoints = [
    bearSc?.invalidationPrice,
    bearSc?.targetPriceLow,
    baseSc?.targetPriceLow,
    curP,
    tech?.vwap20,
    simValid ? stopNum : null,
    simValid ? targetNum : null,
    baseSc?.targetPriceHigh,
    bullSc?.targetPriceHigh,
  ].filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0);

  const minScale = corridorPoints.length > 0 ? Math.min(...corridorPoints) * 0.985 : 0;
  const maxScale = corridorPoints.length > 0 ? Math.max(...corridorPoints) * 1.015 : 1;
  const scaleX = (price: number) => {
    if (maxScale <= minScale) return 300;
    const ratio = (price - minScale) / (maxScale - minScale);
    return Math.max(24, Math.min(576, 24 + ratio * 552));
  };

  const activeScenarioId = hoveredScenarioId ?? selectedScenarioId;
  const inspectedScenario = scenarios.find((s) => s.id === activeScenarioId) ?? null;
  const selectedDim = diagnosis.dimensions.find((d) => d.id === selectedDimId) ?? null;

  return (
    <div className="space-y-4">
      {/* 1. Executive Summary & Cross-Module Actions */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <Compass className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span className="whitespace-nowrap">个股五维确定性前瞻诊断</span>
              <span className="font-mono whitespace-nowrap">· 截至 {diagnosis.asOfDate}</span>
              <span className="font-mono whitespace-nowrap">· {diagnosis.symbol} {diagnosis.secName}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
              <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {diagnosis.compositeScore !== null ? `${diagnosis.compositeScore}` : '--'}
                <span className="ml-0.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                  / 100
                </span>
              </span>
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {diagnosis.overallRegimeLabel}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {diagnosis.actionablePosture}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onNavigateToStockForecast && (
              <button
                type="button"
                onClick={() => onNavigateToStockForecast(diagnosis.symbol)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>DeepSeek 买方投委会推演</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {onNavigateToQuant && (
              <button
                type="button"
                onClick={() => onNavigateToQuant(diagnosis.symbol)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                <span>三表与 Reverse DCF</span>
              </button>
            )}
            {onNavigateToMarketSector && sec.industry !== '未分类' && (
              <button
                type="button"
                onClick={() => onNavigateToMarketSector(sec.industry)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{sec.industry} 板块深拆</span>
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>刷新</span>
            </button>
          </div>
        </div>

        {/* Interactive 5-Dimension Scorecard Row */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-2 xl:grid-cols-5">
          {diagnosis.dimensions.map((dim) => {
            const isSelected = selectedDimId === dim.id;
            return (
              <button
                key={dim.id}
                type="button"
                onClick={() => setSelectedDimId(isSelected ? null : dim.id)}
                className={`rounded-md border p-3 text-left transition-colors ${
                  isSelected
                    ? 'border-sky-500 bg-sky-50/60 dark:border-sky-500 dark:bg-sky-950/30'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    {dim.label}
                  </span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {dim.score !== null ? dim.score : '--'}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${scoreBarColor(dim.score)}`}
                    style={{ width: `${dim.score ?? 0}%` }}
                  />
                </div>
                <div className="mt-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {dim.verdict}
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  {dim.detail}
                </p>
              </button>
            );
          })}
        </div>

        {/* Interactive Dimension Detail Drawer */}
        {selectedDim && (
          <div className="mt-3 flex flex-col gap-2 rounded-md border border-sky-200/80 bg-sky-50/40 px-3.5 py-2.5 text-xs dark:border-sky-900/60 dark:bg-sky-950/20 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                维度深拆 · {selectedDim.label}（{selectedDim.score ?? '--'}/100 · {selectedDim.verdict}）
              </div>
              <div className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                {selectedDim.detail}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {selectedDim.id === 'VALUATION_FUNDAMENTAL' && onNavigateToQuant && (
                <button
                  type="button"
                  onClick={() => onNavigateToQuant(diagnosis.symbol)}
                  className="whitespace-nowrap rounded border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-medium text-sky-700 hover:bg-sky-50 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300"
                >
                  打开三表与 DCF 敏感性矩阵
                </button>
              )}
              {selectedDim.id === 'SECTOR_MARKET' && onNavigateToMarketSector && sec.industry !== '未分类' && (
                <button
                  type="button"
                  onClick={() => onNavigateToMarketSector(sec.industry)}
                  className="whitespace-nowrap rounded border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-medium text-sky-700 hover:bg-sky-50 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300"
                >
                  进入 {sec.industry} 板块龙虎深拆
                </button>
              )}
              {(selectedDim.id === 'CATALYST_RISK' || selectedDim.id === 'TECHNICAL' || selectedDim.id === 'CHIP_VOLUME') &&
                onNavigateToStockForecast && (
                  <button
                    type="button"
                    onClick={() => onNavigateToStockForecast(diagnosis.symbol)}
                    className="whitespace-nowrap rounded border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-medium text-sky-700 hover:bg-sky-50 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300"
                  >
                    进入 DeepSeek 买方推演核查
                  </button>
                )}
            </div>
          </div>
        )}
      </section>

      {/* 2. Embedded 8-Channel Real Intelligence Dossier & Buy-Side Cross-Signal Matrix */}
      <StockIntelDossierPanel
        symbol={diagnosis.symbol}
        dossier={dossier}
        loading={dossierLoading}
        syncing={dossierSyncing}
        error={dossierError}
        onSync={() => void handleSyncDossier()}
      />

      {/* 3. Middle 2-Column Technical/Chips + Sector/Valuation Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Technicals + Chip VWAP + Click-to-Snap Support/Resistance Ladder */}
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              技术动能、VWAP 筹码成本代理与关键支撑/压力梯子
            </h3>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {tech ? `${tech.barCount} 根日K · ${tech.trendRegime}` : 'K线样本不足'}
            </span>
          </div>

          {tech ? (
            <>
              <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                <div className="rounded border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">MACD (12/26/9)</div>
                  <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                    {tech.macdSignal}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                    DIF {tech.macdDif ?? '--'} / HIST {tech.macdHist ?? '--'}
                  </div>
                </div>
                <div className="rounded border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">RSI(14) / KDJ(J)</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {tech.rsi14 !== null ? tech.rsi14.toFixed(1) : '--'} /{' '}
                    {tech.kdjJ !== null ? tech.kdjJ.toFixed(1) : '--'}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                    ATR14 {tech.atrPct !== null ? `${tech.atrPct.toFixed(2)}%` : '--'}
                  </div>
                </div>
                <div className="rounded border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">20日筹码均价 VWAP</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {fmtPrice(tech.vwap20)}
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-[10px] tabular-nums ${
                      (tech.priceVsVwap20Pct ?? 0) >= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    偏离 {fmtSignedPct(tech.priceVsVwap20Pct)}
                  </div>
                </div>
                <div className="rounded border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">量比(20D) / 60D分位</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {tech.volRatio20d !== null ? `${tech.volRatio20d.toFixed(2)}x` : '--'} /{' '}
                    {tech.posIn60dRangePct !== null ? `${tech.posIn60dRangePct.toFixed(0)}%` : '--'}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                    VWAP60 {fmtPrice(tech.vwap60)}
                  </div>
                </div>
              </div>

              {/* Support / Resistance Ladder (Click to snap Stop/Target in R/R Simulator) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      下方支撑防守梯子（点击设为模拟止损）
                    </span>
                  </div>
                  <div className="mt-2 space-y-1 font-mono text-xs tabular-nums">
                    {tech.supportLevels.length > 0 ? (
                      tech.supportLevels.map((lv) => (
                        <button
                          key={lv.label}
                          type="button"
                          onClick={() => setSimStop(lv.price.toFixed(2))}
                          className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                        >
                          <span className="font-sans text-slate-600 dark:text-slate-400">{lv.label}</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            ¥{lv.price.toFixed(2)}
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className="font-sans text-[11px] text-slate-400">现价处于区间低位，警惕破位寻底</div>
                    )}
                  </div>
                </div>

                <div className="rounded-md border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-rose-700 dark:text-rose-400">
                      上方压力突破梯子（点击设为模拟目标）
                    </span>
                  </div>
                  <div className="mt-2 space-y-1 font-mono text-xs tabular-nums">
                    {tech.resistanceLevels.length > 0 ? (
                      tech.resistanceLevels.map((lv) => (
                        <button
                          key={lv.label}
                          type="button"
                          onClick={() => setSimTarget(lv.price.toFixed(2))}
                          className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left transition-colors hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <span className="font-sans text-slate-600 dark:text-slate-400">{lv.label}</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            ¥{lv.price.toFixed(2)}
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className="font-sans text-[11px] text-slate-400">现价创近期新高，上方无明显历史套牢压制</div>
                    )}
                  </div>
                </div>
              </div>

              {/* Volume-Price Signals */}
              {tech.volumePriceSignals.length > 0 && (
                <div className="rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">量价信号捕捉：</span>
                  <span className="text-slate-600 dark:text-slate-300">
                    {tech.volumePriceSignals.join(' · ')}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              当前标的日 K 线少于 5 根，请点击顶部「刷新行情」拉取前复权历史 K 线。
            </div>
          )}
        </section>

        {/* Right: Sector Dual-Feedback Standing + Valuation Anchor */}
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              大盘双环与板块身位 × 估值安全边际锚
            </h3>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {sec.industry} · {sec.sectorTier}
            </span>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  2026 双环大盘天气：{sec.marketStage}
                </span>
                {sec.marketPositionBandPct && (
                  <span className="font-mono text-[11px] text-sky-700 dark:text-sky-400">
                    总仓 {sec.marketPositionBandPct[0]}%–{sec.marketPositionBandPct[1]}% · 单票≤
                    {sec.singleStockCapPct ?? 15}%
                  </span>
                )}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                <div>板块状态：{sec.sectorRegimeState}</div>
                <div>板块当日：{fmtSignedPct(sec.sectorAvgPctChg)}</div>
                <div>板块3日：{fmtSignedPct(sec.sectorThreeDayPctChg)}</div>
                <div>个股超额：{fmtSignedPct(sec.relativeAlphaVsSectorPct)}</div>
              </div>
              {sec.sectorAnchorLeader && (
                <div className="mt-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  同板块锚定龙头：
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {sec.sectorAnchorLeader.name} ({sec.sectorAnchorLeader.symbol})
                  </span>{' '}
                  <span className="font-mono">{fmtSignedPct(sec.sectorAnchorLeader.pctChg)}</span>
                  {sec.sectorAnchorLeader.isOneWordTrap && (
                    <span className="ml-1.5 font-medium text-amber-700 dark:text-amber-400">
                      [一字通道慎追]
                    </span>
                  )}
                </div>
              )}
              {sec.strongStockCatchDownRisk && (
                <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-400">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>触发 R-O4 强势股补跌预警：抄底环失血期严禁重仓接力高位股。</span>
                </div>
              )}
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                基本面与 Reverse DCF 估值锚
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">PE(TTM): </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {val.peTtm !== null ? `${val.peTtm.toFixed(1)}x` : '--'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">PB: </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {val.pb !== null ? `${val.pb.toFixed(2)}x` : '--'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">DCF 内在价: </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {fmtPrice(val.dcfIntrinsicPriceCny)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">隐含5Y增速: </span>
                  <span className="font-semibold text-sky-700 dark:text-sky-400">
                    {fmtSignedPct(val.impliedFcfGrowthPct, 1)}
                  </span>
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
                {val.valuationSummary}
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* 4. Horizon-Aware Expectation & Pricing Corridor & Live R/R Simulator */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {horizonProfile
                ? `预期与定价走廊 · ${horizonProfile.label}`
                : '交互式 1–5 交易日三情景价格走廊 & 盈亏比沙盘'}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {allHorizonProfiles.length > 0 && onChangeTradingHorizon && (
              <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
                {allHorizonProfiles.map((hp) => {
                  const active = (tradingHorizon ?? horizonProfile?.horizon) === hp.horizon;
                  return (
                    <button
                      key={hp.horizon}
                      type="button"
                      onClick={() => onChangeTradingHorizon(hp.horizon)}
                      className={`whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-sky-600'
                          : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {hp.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {inspectedScenario
                ? `聚焦：${inspectedScenario.label} (¥${inspectedScenario.targetPriceLow.toFixed(2)} ~ ¥${inspectedScenario.targetPriceHigh.toFixed(2)})`
                : `参考现价 ${fmtPrice(curP)}`}
            </span>
          </div>
        </div>

        {/* Active Horizon Pricing Anchor & Valuation/Technical/Capital Weight Bar */}
        {horizonProfile && (
          <div className="mt-3 grid grid-cols-1 gap-3 rounded-md border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/50 lg:grid-cols-12">
            <div className="space-y-1.5 lg:col-span-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  核心定价锚：{horizonProfile.pricingAnchorLabel}
                </span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {fmtPrice(horizonProfile.pricingAnchorPrice)}
                  {horizonProfile.pricingAnchorVsCurrentPct !== null && (
                    <span
                      className={`ml-1.5 text-[11px] ${
                        horizonProfile.pricingAnchorVsCurrentPct >= 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      ({fmtSignedPct(horizonProfile.pricingAnchorVsCurrentPct, 1)})
                    </span>
                  )}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                {horizonProfile.pricingLogicSummary}
              </p>
            </div>

            <div className="space-y-1.5 lg:col-span-4">
              <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums text-slate-600 dark:text-slate-300">
                <span>估值锚 {horizonProfile.valuationWeightPct}%</span>
                <span>技术趋势 {horizonProfile.technicalWeightPct}%</span>
                <span>资金筹码 {horizonProfile.capitalWeightPct}%</span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div className="bg-violet-500" style={{ width: `${horizonProfile.valuationWeightPct}%` }} />
                <div className="bg-sky-500" style={{ width: `${horizonProfile.technicalWeightPct}%` }} />
                <div className="bg-rose-500" style={{ width: `${horizonProfile.capitalWeightPct}%` }} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums">
                <span className="text-slate-500">
                  预期值 EV{' '}
                  <strong className={horizonProfile.expectedValuePct !== null && horizonProfile.expectedValuePct >= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>
                    {fmtSignedPct(horizonProfile.expectedValuePct, 2)}
                  </strong>
                </span>
                <span className="text-slate-500">
                  赔率 R/R{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {horizonProfile.riskRewardRatio !== null ? `${horizonProfile.riskRewardRatio.toFixed(2)}:1` : '--'}
                  </strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] tabular-nums lg:col-span-3">
              {horizonProfile.keyFocusMetrics.map((km) => (
                <div key={km.label} className="rounded border border-slate-200/80 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900">
                  <div className="font-sans text-[10px] text-slate-400">{km.label}</div>
                  <div
                    className={`font-semibold ${
                      km.tone === 'up'
                        ? 'text-rose-600 dark:text-rose-400'
                        : km.tone === 'down'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {km.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Interactive SVG Corridor Visual Ruler */}
        {curP !== null && scenarios.length > 0 && (
          <div className="mt-3 w-full">
            <svg
              viewBox="0 0 600 86"
              className="h-auto w-full select-none"
              role="img"
              aria-label="1至5交易日三情景价格走廊交互标尺"
              onMouseLeave={() => setHoveredScenarioId(null)}
            >
              {/* Base track */}
              <line
                x1="24"
                y1="42"
                x2="576"
                y2="42"
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="6"
                strokeLinecap="round"
              />
              {/* Bear band */}
              {bearSc && (
                <g
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredScenarioId(bearSc.id)}
                  onClick={() =>
                    setSelectedScenarioId((prev) => (prev === bearSc.id ? null : bearSc.id))
                  }
                >
                  <line
                    x1={scaleX(bearSc.targetPriceLow)}
                    y1="42"
                    x2={scaleX(bearSc.targetPriceHigh)}
                    y2="42"
                    stroke="#10b981"
                    strokeWidth={activeScenarioId === bearSc.id ? 12 : 8}
                    strokeLinecap="round"
                    opacity={activeScenarioId && activeScenarioId !== bearSc.id ? 0.35 : 0.85}
                  />
                </g>
              )}
              {/* Base band */}
              {baseSc && (
                <g
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredScenarioId(baseSc.id)}
                  onClick={() =>
                    setSelectedScenarioId((prev) => (prev === baseSc.id ? null : baseSc.id))
                  }
                >
                  <line
                    x1={scaleX(baseSc.targetPriceLow)}
                    y1="42"
                    x2={scaleX(baseSc.targetPriceHigh)}
                    y2="42"
                    stroke="#0284c7"
                    strokeWidth={activeScenarioId === baseSc.id ? 12 : 8}
                    strokeLinecap="round"
                    opacity={activeScenarioId && activeScenarioId !== baseSc.id ? 0.35 : 0.85}
                  />
                </g>
              )}
              {/* Bull band */}
              {bullSc && (
                <g
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredScenarioId(bullSc.id)}
                  onClick={() =>
                    setSelectedScenarioId((prev) => (prev === bullSc.id ? null : bullSc.id))
                  }
                >
                  <line
                    x1={scaleX(bullSc.targetPriceLow)}
                    y1="42"
                    x2={scaleX(bullSc.targetPriceHigh)}
                    y2="42"
                    stroke="#e11d48"
                    strokeWidth={activeScenarioId === bullSc.id ? 12 : 8}
                    strokeLinecap="round"
                    opacity={activeScenarioId && activeScenarioId !== bullSc.id ? 0.35 : 0.9}
                  />
                </g>
              )}

              {/* Simulated Stop & Target Dashed Markers */}
              {simValid && (
                <>
                  <g transform={`translate(${scaleX(stopNum)}, 42)`}>
                    <line y1="-16" y2="16" stroke="#059669" strokeWidth="1.5" strokeDasharray="3 2" />
                    <text y="32" textAnchor="middle" className="fill-emerald-700 font-mono text-[9.5px] font-semibold dark:fill-emerald-400">
                      止损 ¥{stopNum.toFixed(2)}
                    </text>
                  </g>
                  <g transform={`translate(${scaleX(targetNum)}, 42)`}>
                    <line y1="-16" y2="16" stroke="#e11d48" strokeWidth="1.5" strokeDasharray="3 2" />
                    <text y="32" textAnchor="middle" className="fill-rose-700 font-mono text-[9.5px] font-semibold dark:fill-rose-400">
                      目标 ¥{targetNum.toFixed(2)}
                    </text>
                  </g>
                </>
              )}

              {/* VWAP20 Marker */}
              {tech?.vwap20 && (
                <g
                  transform={`translate(${scaleX(tech.vwap20)}, 42)`}
                  className="cursor-pointer"
                  onClick={() => setSimEntry(tech.vwap20!.toFixed(2))}
                >
                  <polygon points="0,-7 5,0 0,7 -5,0" fill="#d97706" />
                  <title>{`点击将 20日筹码均价 VWAP ¥${tech.vwap20.toFixed(2)} 设为模拟介入价`}</title>
                </g>
              )}

              {/* Current Price Marker */}
              <g
                transform={`translate(${scaleX(curP)}, 42)`}
                className="cursor-pointer"
                onClick={() => setSimEntry(curP.toFixed(2))}
              >
                <circle r="5.5" fill="#0f172a" stroke="#ffffff" strokeWidth="2" />
                <text y="-16" textAnchor="middle" className="fill-slate-900 font-mono text-[11px] font-bold dark:fill-slate-100">
                  现价 ¥{curP.toFixed(2)}
                </text>
              </g>
            </svg>
          </div>
        )}

        {/* 3 Scenario Cards (Linked with Corridor Hover/Click) */}
        {scenarios.length > 0 ? (
          <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
            {scenarios.map((sc) => {
              const isHighlighted = activeScenarioId === sc.id;
              const toneBorder =
                sc.id === 'BULL_BREAKOUT'
                  ? isHighlighted
                    ? 'border-rose-500 bg-rose-50/70 dark:border-rose-500 dark:bg-rose-950/35'
                    : 'border-rose-200 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20'
                  : sc.id === 'BEAR_INVALIDATION'
                    ? isHighlighted
                      ? 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/35'
                      : 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                    : isHighlighted
                      ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/35'
                      : 'border-sky-200 bg-sky-50/40 dark:border-sky-900/50 dark:bg-sky-950/20';
              return (
                <button
                  key={sc.id}
                  type="button"
                  onMouseEnter={() => setHoveredScenarioId(sc.id)}
                  onMouseLeave={() => setHoveredScenarioId(null)}
                  onClick={() => {
                    setSelectedScenarioId((prev) => (prev === sc.id ? null : sc.id));
                    if (sc.id === 'BULL_BREAKOUT') {
                      setSimTarget(sc.targetPriceHigh.toFixed(2));
                      setSimStop(sc.invalidationPrice.toFixed(2));
                    } else if (sc.id === 'BEAR_INVALIDATION') {
                      setSimStop(sc.targetPriceLow.toFixed(2));
                    } else {
                      setSimTarget(sc.targetPriceHigh.toFixed(2));
                      setSimStop(sc.invalidationPrice.toFixed(2));
                    }
                  }}
                  className={`rounded-md border p-3.5 text-left text-xs transition-colors ${toneBorder}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {sc.label}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      {sc.probabilityPct !== null ? `概率 ${sc.probabilityPct}%` : ''}
                      {sc.probabilityPct !== null && sc.riskRewardRatio !== null ? ' · ' : ''}
                      {sc.riskRewardRatio !== null ? `R/R ${sc.riskRewardRatio.toFixed(2)}:1` : ''}
                    </span>
                  </div>
                  <div className="mt-1.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    ¥{sc.targetPriceLow.toFixed(2)} ~ ¥{sc.targetPriceHigh.toFixed(2)}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                    区间 {fmtSignedPct(sc.expectedReturnLowPct, 1)} ~{' '}
                    {fmtSignedPct(sc.expectedReturnHighPct, 1)} · 失效线 ¥
                    {sc.invalidationPrice.toFixed(2)}
                  </div>
                  <div className="mt-2 space-y-1 text-[11px] leading-snug text-slate-700 dark:text-slate-300">
                    <div>
                      <span className="font-semibold">触发条件：</span>
                      {sc.triggerCondition}
                    </div>
                    <div>
                      <span className="font-semibold">量价确认：</span>
                      {sc.volumeConfirmationRule}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
            日 K 线样本不足，暂无法推算确定性 ATR 波动走廊。
          </div>
        )}

        {/* Interactive Read-Only Trade Plan R/R & Position Budget Simulator */}
        {curP !== null && (
          <div className="mt-4 rounded-md border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <SlidersHorizontal className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>交易计划盈亏比 &amp; 2026 双环仓位沙盘（只读测算，不触发任何委托）</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setSimEntry(curP.toFixed(2))}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  介入=现价
                </button>
                {tech?.vwap20 && (
                  <button
                    type="button"
                    onClick={() => setSimEntry(tech.vwap20!.toFixed(2))}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    介入=VWAP20
                  </button>
                )}
                {tech?.supportLevels[0] && (
                  <button
                    type="button"
                    onClick={() => setSimStop(tech.supportLevels[0].price.toFixed(2))}
                    className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-400"
                  >
                    止损=第一支撑
                  </button>
                )}
                {bullSc && (
                  <button
                    type="button"
                    onClick={() => setSimTarget(bullSc.targetPriceHigh.toFixed(2))}
                    className="rounded border border-rose-300 bg-white px-2 py-0.5 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-400"
                  >
                    目标=突破上沿
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="grid grid-cols-3 gap-2 lg:col-span-5">
                <label className="text-[11px] text-slate-600 dark:text-slate-400">
                  <span>计划介入价 (¥)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={simEntry}
                    onChange={(e) => setSimEntry(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  <span>失效止损价 (¥)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={simStop}
                    onChange={(e) => setSimStop(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="text-[11px] text-rose-700 dark:text-rose-400">
                  <span>预期目标价 (¥)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={simTarget}
                    onChange={(e) => setSimTarget(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums sm:grid-cols-4 lg:col-span-7">
                <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">潜在盈亏比</div>
                  <div
                    className={`mt-0.5 text-sm font-bold ${
                      rrRatio !== null && rrRatio >= 2
                        ? 'text-rose-600 dark:text-rose-400'
                        : rrRatio !== null && rrRatio >= 1.2
                          ? 'text-sky-700 dark:text-sky-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {rrRatio !== null ? `${rrRatio.toFixed(2)} : 1` : '需止损<介入'}
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">上行 / 止损幅度</div>
                  <div className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <span className="text-rose-600 dark:text-rose-400">
                      {rewardPct !== null ? `+${rewardPct.toFixed(1)}%` : '--'}
                    </span>
                    <span className="mx-1 text-slate-400">/</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {riskPct !== null ? `-${riskPct.toFixed(1)}%` : '--'}
                    </span>
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">盈亏平衡胜率</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {breakevenWinRatePct !== null ? `${breakevenWinRatePct.toFixed(0)}%` : '--'}
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">风险预算建议仓</div>
                  <div className="mt-0.5 text-sm font-bold text-sky-700 dark:text-sky-400">
                    {suggestedPosPct !== null ? `≤ ${suggestedPosPct.toFixed(1)}%` : '--'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 4-Horizon Expectation & Pricing Comparison Matrix */}
        {allHorizonProfiles.length > 0 && (
          <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                四周期预期与定价全景对比矩阵（点击行切换分析周期）
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                超短 / 短线 / 中短趋势 / 中线
              </span>
            </div>
            <table className="w-full min-w-[680px] border-collapse text-left font-mono text-[11px] tabular-nums">
              <thead className="border-b border-slate-200 text-slate-400 dark:border-slate-800">
                <tr>
                  <th className="py-1.5 font-sans font-medium">交易周期</th>
                  <th className="py-1.5 font-sans font-medium">核心定价锚</th>
                  <th className="py-1.5 text-right font-medium">锚位价</th>
                  <th className="py-1.5 text-right font-medium">防守低沿</th>
                  <th className="py-1.5 text-right font-medium">突破高沿</th>
                  <th className="py-1.5 text-right font-medium">权重(估/技/资)</th>
                  <th className="py-1.5 text-right font-medium">期望EV</th>
                  <th className="py-1.5 text-right font-medium">赔率R/R</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {allHorizonProfiles.map((hp) => {
                  const bull = hp.scenarios.find((s) => s.id === 'BULL_BREAKOUT');
                  const bear = hp.scenarios.find((s) => s.id === 'BEAR_INVALIDATION');
                  const active = (tradingHorizon ?? horizonProfile?.horizon) === hp.horizon;
                  return (
                    <tr
                      key={hp.horizon}
                      onClick={() => onChangeTradingHorizon?.(hp.horizon)}
                      className={`cursor-pointer transition-colors ${
                        active
                          ? 'bg-sky-50/80 font-semibold dark:bg-sky-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2 font-sans text-slate-900 dark:text-slate-100">
                        {hp.shortLabel}
                        <span className="ml-1 font-mono text-[10px] text-slate-400">{hp.daysLabel}</span>
                      </td>
                      <td className="py-2 font-sans text-slate-600 dark:text-slate-300">
                        {hp.pricingAnchorLabel}
                      </td>
                      <td className="py-2 text-right text-slate-900 dark:text-slate-100">
                        {fmtPrice(hp.pricingAnchorPrice)}
                      </td>
                      <td className="py-2 text-right text-emerald-600 dark:text-emerald-400">
                        {bear ? `¥${bear.targetPriceLow.toFixed(2)}` : '—'}
                      </td>
                      <td className="py-2 text-right text-rose-600 dark:text-rose-400">
                        {bull ? `¥${bull.targetPriceHigh.toFixed(2)}` : '—'}
                      </td>
                      <td className="py-2 text-right text-slate-500">
                        {hp.valuationWeightPct}/{hp.technicalWeightPct}/{hp.capitalWeightPct}
                      </td>
                      <td
                        className={`py-2 text-right font-semibold ${
                          (hp.expectedValuePct ?? 0) >= 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {fmtSignedPct(hp.expectedValuePct, 2)}
                      </td>
                      <td className="py-2 text-right text-slate-800 dark:text-slate-200">
                        {hp.riskRewardRatio !== null ? `${hp.riskRewardRatio.toFixed(2)}:1` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 5. Collapsible Checklist, Risk Redlines & Data Coverage */}
      <details className="group rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-semibold text-slate-800 dark:text-slate-200">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>
              次日盯盘核对清单 ({diagnosis.nextDayWatchChecklist.length}) · 风控红线 (
              {diagnosis.riskRedlines.length}) · 数据覆盖边界
            </span>
          </div>
          <ChevronDown
            className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="grid grid-cols-1 gap-4 border-t border-slate-100 p-4 text-xs dark:border-slate-800 md:grid-cols-2">
          <div>
            <div className="font-semibold text-slate-800 dark:text-slate-200">次日盯盘核对清单</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              {diagnosis.nextDayWatchChecklist.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="font-semibold text-rose-700 dark:text-rose-400">风控红线与证据缺口</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              {diagnosis.riskRedlines.map((item, idx) => (
                <li key={`r-${idx}`}>{item}</li>
              ))}
              {diagnosis.dataCoverageNotes.map((note, idx) => (
                <li key={`c-${idx}`} className="text-slate-500 dark:text-slate-400">
                  [覆盖边界] {note}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
};
