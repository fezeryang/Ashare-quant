import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CandlestickChart,
  Compass,
  FileSearch,
  GitBranch,
  Radar,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  MarketSectorAiActionScenario,
  MarketSectorAiAnalysisRecord,
  MarketSectorAiCapitalFlow,
  MarketSectorAiRiskItem,
  MarketSectorAiStockVerdict,
} from '../../domain/types';
import { computeRadarPolygonPoints } from '../../core/marketSectorVisuals';
import {
  formatProviderBadgeLabel,
  formatThinkingEffortLabel,
} from '../common/LlmModelControls';
import { SafeInlineMarkdown } from '../intelligence/SafeMarkdownProse';

export interface SectorAiVisualBoardProps {
  analysis: MarketSectorAiAnalysisRecord;
  focusSector?: string | null;
  mode: 'compact' | 'full';
  running?: boolean;
  onNavigateToTerminal: (symbol: string) => void;
  onNavigateToIntelligence: (symbol: string, subTab?: 'factor-qa' | 'harness') => void;
  onSelectSectorByName?: (sectorName: string) => void;
  onReRunVisualAi?: () => void;
}

function scoreTone(score: number): string {
  if (score >= 70) return 'text-rose-700 dark:text-rose-400';
  if (score <= 35) return 'text-emerald-700 dark:text-emerald-400';
  return 'text-sky-700 dark:text-sky-400';
}

function scoreBarFill(score: number): string {
  if (score >= 70) return 'bg-rose-500/85 dark:bg-rose-500';
  if (score <= 35) return 'bg-emerald-500/85 dark:bg-emerald-500';
  return 'bg-sky-500/85 dark:bg-sky-500';
}

function actionBiasTone(bias: MarketSectorAiStockVerdict['actionBias']): {
  dot: string;
  text: string;
} {
  switch (bias) {
    case '重点跟踪':
      return {
        dot: 'fill-rose-600 dark:fill-rose-400',
        text: 'text-rose-700 dark:text-rose-400',
      };
    case '低吸观察':
      return {
        dot: 'fill-sky-600 dark:fill-sky-400',
        text: 'text-sky-700 dark:text-sky-400',
      };
    case '持股防守':
      return {
        dot: 'fill-amber-600 dark:fill-amber-400',
        text: 'text-amber-700 dark:text-amber-400',
      };
    case '严格规避':
    default:
      return {
        dot: 'fill-emerald-700 dark:fill-emerald-400',
        text: 'text-emerald-700 dark:text-emerald-400',
      };
  }
}

function flowStrokeColor(nature: MarketSectorAiCapitalFlow['flowNature']): string {
  switch (nature) {
    case '主升增量切入':
      return 'stroke-rose-500/80 dark:stroke-rose-400/80';
    case '高低切换套利':
      return 'stroke-sky-500/80 dark:stroke-sky-400/80';
    case '防御避险切换':
      return 'stroke-amber-500/80 dark:stroke-amber-400/80';
    case '撤退流出':
    default:
      return 'stroke-emerald-500/80 dark:stroke-emerald-400/80';
  }
}

function flowTextColor(nature: MarketSectorAiCapitalFlow['flowNature']): string {
  switch (nature) {
    case '主升增量切入':
      return 'text-rose-700 dark:text-rose-400';
    case '高低切换套利':
      return 'text-sky-700 dark:text-sky-400';
    case '防御避险切换':
      return 'text-amber-700 dark:text-amber-400';
    case '撤退流出':
    default:
      return 'text-emerald-700 dark:text-emerald-400';
  }
}

function scenarioStyle(type: MarketSectorAiActionScenario['scenarioType']): {
  bar: string;
  label: string;
  text: string;
} {
  if (type === 'CONTINUATION') {
    return {
      bar: 'bg-rose-500/85 hover:bg-rose-600 dark:bg-rose-500/80',
      label: '主升延续',
      text: 'text-rose-700 dark:text-rose-400',
    };
  }
  if (type === 'INVALIDATION_RISK') {
    return {
      bar: 'bg-emerald-600/85 hover:bg-emerald-700 dark:bg-emerald-500/80',
      label: '破位证伪',
      text: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  return {
    bar: 'bg-sky-500/85 hover:bg-sky-600 dark:bg-sky-500/80',
    label: '分歧轮动',
    text: 'text-sky-700 dark:text-sky-400',
  };
}

function riskDotTone(severity: MarketSectorAiRiskItem['severity']): string {
  if (severity === 'HIGH') return 'fill-rose-600 dark:fill-rose-400';
  if (severity === 'MEDIUM') return 'fill-amber-500 dark:fill-amber-400';
  return 'fill-sky-500 dark:fill-sky-400';
}

export const SectorAiVisualBoard: React.FC<SectorAiVisualBoardProps> = ({
  analysis,
  focusSector,
  mode,
  running = false,
  onNavigateToTerminal,
  onNavigateToIntelligence,
  onSelectSectorByName,
  onReRunVisualAi,
}) => {
  const vb = analysis.visualBoard ?? null;

  // Match the focused sector tactical card (if any)
  const matchedCard = useMemo(() => {
    if (!analysis.sectorTacticalCards.length) return null;
    if (focusSector) {
      const exact = analysis.sectorTacticalCards.find(
        (c) =>
          c.sector === focusSector ||
          c.sector.includes(focusSector) ||
          focusSector.includes(c.sector),
      );
      if (exact) return exact;
    }
    return analysis.sectorTacticalCards[0];
  }, [analysis.sectorTacticalCards, focusSector]);

  // Selectable sector cards in full mode for radar overlay & stock quadrant
  const cardsWithDims = useMemo(
    () =>
      analysis.sectorTacticalCards.filter(
        (c) => Array.isArray(c.dimensionScores) && c.dimensionScores.length >= 3,
      ),
    [analysis.sectorTacticalCards],
  );
  const cardsWithStocks = useMemo(
    () =>
      analysis.sectorTacticalCards.filter(
        (c) => Array.isArray(c.stockVerdicts) && c.stockVerdicts.length > 0,
      ),
    [analysis.sectorTacticalCards],
  );

  const [selectedSectorCardName, setSelectedSectorCardName] = useState<string>(
    () => matchedCard?.sector ?? cardsWithDims[0]?.sector ?? cardsWithStocks[0]?.sector ?? '',
  );

  // Sync active card cleanly when focusSector or analysis changes
  const activeSectorCard = useMemo(() => {
    if (mode === 'compact') return matchedCard;
    return (
      analysis.sectorTacticalCards.find((c) => c.sector === selectedSectorCardName) ??
      matchedCard ??
      analysis.sectorTacticalCards[0] ??
      null
    );
  }, [mode, matchedCard, analysis.sectorTacticalCards, selectedSectorCardName]);

  const [radarMode, setRadarMode] = useState<'SECTOR' | 'MACRO'>(
    mode === 'compact' ? 'SECTOR' : 'MACRO',
  );
  const [activeDimIdx, setActiveDimIdx] = useState<number>(0);
  const [selectedStockKey, setSelectedStockKey] = useState<string | null>(null);
  const [selectedFlowIdx, setSelectedFlowIdx] = useState<number>(0);
  const [selectedScenarioIdx, setSelectedScenarioIdx] = useState<number>(0);
  const [selectedRiskIdx, setSelectedRiskIdx] = useState<number>(0);

  // Determine available primary + overlay radar dimensions
  const primaryRadarDims = useMemo(() => {
    const sectorDims = activeSectorCard?.dimensionScores ?? [];
    const macroDims = vb?.macroDimensions ?? [];
    if (radarMode === 'SECTOR' && sectorDims.length >= 3) return sectorDims;
    if (macroDims.length >= 3) return macroDims;
    return sectorDims;
  }, [radarMode, activeSectorCard, vb]);

  const overlayRadarDims = useMemo(() => {
    const sectorDims = activeSectorCard?.dimensionScores ?? [];
    const macroDims = vb?.macroDimensions ?? [];
    if (radarMode === 'SECTOR' && sectorDims.length >= 3 && macroDims.length === sectorDims.length) {
      return macroDims;
    }
    if (radarMode === 'MACRO' && macroDims.length >= 3 && sectorDims.length === macroDims.length) {
      return sectorDims;
    }
    return null;
  }, [radarMode, activeSectorCard, vb]);

  // Stock verdicts for quadrant
  const activeStocks = useMemo(() => {
    if (mode === 'compact') {
      return activeSectorCard?.stockVerdicts ?? [];
    }
    if (activeSectorCard?.stockVerdicts && activeSectorCard.stockVerdicts.length > 0) {
      return activeSectorCard.stockVerdicts;
    }
    return cardsWithStocks.flatMap((c) => c.stockVerdicts ?? []).slice(0, 10);
  }, [mode, activeSectorCard, cardsWithStocks]);

  const activeStock = useMemo(() => {
    if (activeStocks.length === 0) return null;
    return (
      activeStocks.find((s) => `${s.symbol}-${s.name}` === selectedStockKey) ?? activeStocks[0]
    );
  }, [activeStocks, selectedStockKey]);

  // Conditional scenarios
  const scenarios = useMemo(() => {
    if (
      mode === 'compact' &&
      activeSectorCard?.scenarioTriggers &&
      activeSectorCard.scenarioTriggers.length > 0
    ) {
      return activeSectorCard.scenarioTriggers;
    }
    if (vb?.actionScenarios && vb.actionScenarios.length > 0) {
      return vb.actionScenarios;
    }
    return activeSectorCard?.scenarioTriggers ?? [];
  }, [mode, activeSectorCard, vb]);

  const activeScenario = scenarios[Math.min(selectedScenarioIdx, Math.max(0, scenarios.length - 1))] ?? null;

  // Capital flows
  const flows = useMemo(() => {
    const all = vb?.capitalRotationFlows ?? [];
    if (mode === 'full') return all;
    if (!focusSector) return all.slice(0, 4);
    const matched = all.filter(
      (f) =>
        f.toLabel.includes(focusSector) ||
        f.fromLabel.includes(focusSector) ||
        (f.targetSector && f.targetSector.includes(focusSector)),
    );
    return matched.length > 0 ? matched : all.slice(0, 4);
  }, [vb, mode, focusSector]);

  const activeFlow = flows[Math.min(selectedFlowIdx, Math.max(0, flows.length - 1))] ?? null;

  // Risk matrix
  const risks = vb?.riskMatrix ?? [];
  const activeRisk = risks[Math.min(selectedRiskIdx, Math.max(0, risks.length - 1))] ?? null;

  // Check if this is a legacy text-only archive (NO fabricated charts!)
  const hasStructuredVisuals =
    primaryRadarDims.length >= 3 ||
    activeStocks.length > 0 ||
    flows.length > 0 ||
    scenarios.length > 0 ||
    risks.length > 0;

  if (!hasStructuredVisuals) {
    return (
      <div
        data-testid="ai-visual-legacy-notice"
        className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3 dark:border-amber-900/60 dark:bg-amber-950/20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <div>
              <div className="font-semibold">旧版纯文本研判归档（不含结构化图谱数据）</div>
              <p className="mt-0.5 text-[11px] text-amber-800/90 dark:text-amber-300/90">
                为严守真实性边界，系统绝不对旧归档编造 AI 维度评分或个股象限。点击右侧按钮可重新调用 DeepSeek / MiniMax 生成五维雷达、资金轮动流向、成分股博弈象限与条件情景推演。
              </p>
            </div>
          </div>
          {onReRunVisualAi && (
            <button
              type="button"
              disabled={running}
              onClick={onReRunVisualAi}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>重新生成 AI 交互图谱</span>
            </button>
          )}
        </div>

        {/* Concise Legacy Structured Fallback Summary */}
        <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
          <div className="rounded-md border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[10px] font-semibold text-slate-500">核心定性摘要</div>
            <p className="mt-1 leading-relaxed text-slate-800 dark:text-slate-200">
              <SafeInlineMarkdown
                text={matchedCard?.capitalStructureVerdict ?? analysis.broadMarketVerdict}
              />
            </p>
          </div>
          <div className="rounded-md border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[10px] font-semibold text-sky-700 dark:text-sky-400">
              观察触发与风控
            </div>
            <p className="mt-1 leading-relaxed text-slate-800 dark:text-slate-200">
              <SafeInlineMarkdown
                text={matchedCard?.actionableWatchTrigger ?? analysis.positionAndRotationDiscipline}
              />
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Radar SVG geometry (generous horizontal room so Chinese axis labels stay crisp and never clip)
  const radarW = 264;
  const radarH = 226;
  const radarCx = radarW / 2;
  const radarCy = radarH / 2;
  const radarR = 68;
  const primaryVertices = computeRadarPolygonPoints(primaryRadarDims, radarCx, radarCy, radarR);
  const overlayVertices = overlayRadarDims
    ? computeRadarPolygonPoints(overlayRadarDims, radarCx, radarCy, radarR)
    : null;
  const safeDimIdx = Math.min(activeDimIdx, Math.max(0, primaryRadarDims.length - 1));
  const activeDim = primaryRadarDims[safeDimIdx] ?? null;

  // Deterministic label de-collision for Stock Positioning Quadrant
  const plottedStocks = useMemo(() => {
    const raw = activeStocks.map((st, idx) => {
      const cx = 36 + (st.conviction / 100) * 318;
      const cy = 174 - (st.riskLevel / 100) * 152;
      return {
        st,
        idx,
        key: `${st.symbol}-${st.name}`,
        cx,
        cy,
        labelRight: cx < 285,
        labelY: cy + 3,
      };
    });
    const sorted = [...raw].sort((a, b) => a.cy - b.cy);
    for (let i = 1; i < sorted.length; i += 1) {
      const cur = sorted[i];
      for (let j = 0; j < i; j += 1) {
        const prev = sorted[j];
        if (Math.abs(cur.cx - prev.cx) < 76 && Math.abs(cur.labelY - prev.labelY) < 12) {
          cur.labelY = Math.min(176, prev.labelY + 12.5);
        }
      }
    }
    return sorted;
  }, [activeStocks]);

  // Deterministic micro-offset for overlapping Risk Matrix dots
  const plottedRisks = useMemo(() => {
    const out: Array<{ rk: MarketSectorAiRiskItem; idx: number; cx: number; cy: number }> = [];
    risks.forEach((rk, idx) => {
      let cx = 34 + (rk.probabilityPct / 100) * 160;
      let cy = 126 - (rk.impactScore / 100) * 108;
      for (const prev of out) {
        const dist = Math.hypot(cx - prev.cx, cy - prev.cy);
        if (dist < 14) {
          const angle = (idx * 2.2) % (Math.PI * 2);
          cx = Math.max(38, Math.min(192, cx + Math.cos(angle) * 11));
          cy = Math.max(20, Math.min(124, cy + Math.sin(angle) * 11));
        }
      }
      out.push({ rk, idx, cx, cy });
    });
    return out;
  }, [risks]);

  // Capital Flow Sankey layout (left unique outflow nodes -> right unique inflow nodes)
  const leftNodes = Array.from(new Set(flows.map((f) => f.fromLabel)));
  const rightNodes = Array.from(new Set(flows.map((f) => f.toLabel)));
  const sankeyW = 540;
  const sankeyH = Math.max(150, Math.max(leftNodes.length, rightNodes.length) * 44 + 24);
  const leftNodeY = new Map<string, number>();
  leftNodes.forEach((lbl, idx) => {
    leftNodeY.set(lbl, ((idx + 0.5) / Math.max(1, leftNodes.length)) * (sankeyH - 24) + 12);
  });
  const rightNodeY = new Map<string, number>();
  rightNodes.forEach((lbl, idx) => {
    rightNodeY.set(lbl, ((idx + 0.5) / Math.max(1, rightNodes.length)) * (sankeyH - 24) + 12);
  });

  // Exposure cap bar percentage
  const exposureCap = vb?.marketExposureCapPct ?? activeScenario?.suggestedExposurePct ?? 45;

  return (
    <div data-testid="sector-ai-visual-board" className="space-y-3">
      {/* 1. Top AI Regime & Exposure Cap Telemetry Strip */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-400">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {formatProviderBadgeLabel(analysis.providerUsed, analysis.modelUsed)} 深度研判结论
                </span>
              </span>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <span className="font-bold text-slate-900 dark:text-slate-100">
                {vb?.marketRegimeLabel ?? activeSectorCard?.regimeState ?? '结构轮动博弈'}
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {analysis.modelUsed ?? 'AI'}
                {analysis.thinkingEffort ? ` · ${formatThinkingEffortLabel(analysis.thinkingEffort)}` : ''}
                {' · '}
                {analysis.createdAt.slice(11, 16)}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <SafeInlineMarkdown
                text={
                  mode === 'compact' && activeSectorCard
                    ? activeSectorCard.capitalStructureVerdict
                    : analysis.broadMarketVerdict
                }
              />
            </p>
          </div>

          {/* Actionable Visual Exposure Cap Meter */}
          <div className="w-full shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900 sm:w-52">
            <div className="flex items-baseline justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">AI 建议仓位上限</span>
              <span className="font-mono text-sm font-bold text-sky-700 tabular-nums dark:text-sky-400">
                {exposureCap}%
              </span>
            </div>
            <div className="relative mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={`h-full rounded-full ${
                  exposureCap >= 65
                    ? 'bg-rose-500'
                    : exposureCap >= 35
                      ? 'bg-sky-500'
                      : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.max(4, Math.min(100, exposureCap))}%` }}
              />
              {[25, 50, 75].map((tick) => (
                <span
                  key={tick}
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 w-px bg-white/70 dark:bg-slate-950/70"
                  style={{ left: `${tick}%` }}
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[9px] text-slate-400">
              <span>0%防守</span>
              <span>50%中性</span>
              <span>100%进攻</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Primary Visual Grid: 5-Axis AI Radar + AI Stock Positioning Quadrant (stack cleanly in compact drawer so charts stay spacious) */}
      <div
        className={`grid grid-cols-1 gap-3 ${
          mode === 'full' && primaryRadarDims.length >= 3 && activeStocks.length > 0
            ? 'xl:grid-cols-12'
            : ''
        }`}
      >
        {/* 2A. Interactive 5-Axis AI Dimension Radar + Factor Bars */}
        {primaryRadarDims.length >= 3 && (
          <div
            data-testid="ai-dimension-radar"
            className={`rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 ${
              mode === 'full' && activeStocks.length > 0 ? 'xl:col-span-6' : ''
            }`}
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Radar className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>AI 五维深度评估图谱</span>
              </div>

              {/* Switch between Sector & Macro dimensions if both exist */}
              <div className="flex flex-wrap items-center gap-1.5">
                {mode === 'full' && cardsWithDims.length > 1 && (
                  <select
                    aria-label="选择拆解板块维度"
                    value={activeSectorCard?.sector ?? ''}
                    onChange={(e) => {
                      setSelectedSectorCardName(e.target.value);
                      setRadarMode('SECTOR');
                      setActiveDimIdx(0);
                    }}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {cardsWithDims.map((c) => (
                      <option key={c.sector} value={c.sector}>
                        {c.sector}
                      </option>
                    ))}
                  </select>
                )}

                {vb && vb.macroDimensions.length >= 3 && (activeSectorCard?.dimensionScores?.length ?? 0) >= 3 && (
                  <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-950">
                    <button
                      type="button"
                      onClick={() => {
                        setRadarMode('SECTOR');
                        setActiveDimIdx(0);
                      }}
                      className={`rounded px-1.5 py-0.5 font-medium ${
                        radarMode === 'SECTOR'
                          ? 'bg-slate-900 text-white dark:bg-sky-600'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {activeSectorCard?.sector ?? '板块'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRadarMode('MACRO');
                        setActiveDimIdx(0);
                      }}
                      className={`rounded px-1.5 py-0.5 font-medium ${
                        radarMode === 'MACRO'
                          ? 'bg-slate-900 text-white dark:bg-sky-600'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      大盘基准
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-12">
              {/* SVG Radar Polygon */}
              <div className="flex flex-col items-center justify-center sm:col-span-5">
                <svg
                  viewBox={`0 0 ${radarW} ${radarH}`}
                  className="h-48 w-full max-w-[250px] overflow-visible"
                  role="img"
                  aria-label="DeepSeek AI 五维结构雷达图"
                >
                  {/* Concentric guide polygons (25, 50, 75, 100) */}
                  {[0.25, 0.5, 0.75, 1].map((lvl) => {
                    const ringPts = primaryRadarDims
                      .map((_, i) => {
                        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / primaryRadarDims.length;
                        const x = radarCx + radarR * lvl * Math.cos(angle);
                        const y = radarCy + radarR * lvl * Math.sin(angle);
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ');
                    return (
                      <polygon
                        key={lvl}
                        points={ringPts}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={lvl === 0.5 ? 1 : 0.75}
                        strokeDasharray={lvl === 0.5 ? '2 2' : undefined}
                        className="text-slate-200 dark:text-slate-800"
                      />
                    );
                  })}

                  {/* Spokes */}
                  {primaryVertices.map((v, i) => {
                    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / primaryVertices.length;
                    const ox = radarCx + radarR * Math.cos(angle);
                    const oy = radarCy + radarR * Math.sin(angle);
                    return (
                      <line
                        key={v.dimension}
                        x1={radarCx}
                        y1={radarCy}
                        x2={ox}
                        y2={oy}
                        stroke="currentColor"
                        strokeWidth={0.75}
                        className="text-slate-200 dark:text-slate-800"
                      />
                    );
                  })}

                  {/* Secondary comparison overlay polygon */}
                  {overlayVertices && (
                    <polygon
                      points={overlayVertices.map((v) => `${v.x},${v.y}`).join(' ')}
                      fill="currentColor"
                      fillOpacity={0.08}
                      stroke="currentColor"
                      strokeWidth={1.25}
                      strokeDasharray="3 2"
                      className="text-slate-400 dark:text-slate-500"
                    />
                  )}

                  {/* Primary AI Radar Polygon */}
                  <polygon
                    points={primaryVertices.map((v) => `${v.x},${v.y}`).join(' ')}
                    fill="currentColor"
                    fillOpacity={0.18}
                    stroke="currentColor"
                    strokeWidth={2}
                    className="text-sky-600 dark:text-sky-400"
                  />

                  {/* Interactive Vertices & Axis Labels */}
                  {primaryVertices.map((v, idx) => {
                    const isSelected = idx === safeDimIdx;
                    return (
                      <g
                        key={v.dimension}
                        className="cursor-pointer"
                        onMouseEnter={() => setActiveDimIdx(idx)}
                        onClick={() => setActiveDimIdx(idx)}
                      >
                        <circle cx={v.x} cy={v.y} r={12} fill="transparent" />
                        <circle
                          cx={v.x}
                          cy={v.y}
                          r={isSelected ? 5.5 : 3.5}
                          className={
                            isSelected
                              ? 'fill-sky-600 stroke-white dark:fill-sky-300 dark:stroke-slate-900'
                              : 'fill-sky-500 stroke-white dark:fill-sky-400 dark:stroke-slate-900'
                          }
                          strokeWidth={1.5}
                        />
                        <text
                          x={v.labelX}
                          y={v.labelY + 3}
                          textAnchor="middle"
                          className={`text-[11px] ${
                            isSelected
                              ? 'fill-sky-700 font-bold dark:fill-sky-300'
                              : 'fill-slate-600 font-medium dark:fill-slate-400'
                          }`}
                        >
                          {v.dimension}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {overlayVertices && (
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-sky-600 dark:text-sky-400">
                      <span className="inline-block h-0.5 w-3 bg-current" />
                      {radarMode === 'SECTOR' ? activeSectorCard?.sector : '大盘基准'}
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span className="inline-block h-0.5 w-3 border-t border-dashed border-slate-400" />
                      {radarMode === 'SECTOR' ? '大盘对照' : activeSectorCard?.sector}
                    </span>
                  </div>
                )}
              </div>

              {/* Interactive Dimension Bars */}
              <div className="space-y-1.5 sm:col-span-7">
                {primaryRadarDims.map((dim, idx) => {
                  const isSel = idx === safeDimIdx;
                  return (
                    <button
                      key={dim.dimension}
                      type="button"
                      onMouseEnter={() => setActiveDimIdx(idx)}
                      onClick={() => setActiveDimIdx(idx)}
                      className={`block w-full rounded-md border px-2 py-1.5 text-left transition-colors ${
                        isSel
                          ? 'border-sky-400 bg-sky-50/50 dark:border-sky-500/80 dark:bg-sky-950/30'
                          : 'border-slate-200/80 bg-slate-50/30 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {dim.dimension}
                        </span>
                        <span className={`font-mono font-bold tabular-nums ${scoreTone(dim.score)}`}>
                          {dim.score}/100
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${scoreBarFill(dim.score)}`}
                          style={{ width: `${Math.max(5, dim.score)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Dimension AI Evidence & Verdict Readout */}
            {activeDim && (
              <div
                data-testid="ai-dimension-active-detail"
                className="mt-2.5 rounded-md border border-slate-200 bg-slate-50/60 px-2.5 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {activeDim.dimension} · AI 研判依据
                  </span>
                  <span className="font-mono text-[10px] text-sky-700 dark:text-sky-400">
                    关键证据：{activeDim.evidenceMetric}
                  </span>
                </div>
                <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                  <SafeInlineMarkdown text={activeDim.verdict} />
                </p>
              </div>
            )}
          </div>
        )}

        {/* 2B. Interactive AI Stock Positioning Quadrant (Conviction vs Risk Matrix) */}
        {activeStocks.length > 0 && (
          <div
            data-testid="ai-stock-quadrant"
            className={`rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 ${
              mode === 'full' && primaryRadarDims.length >= 3 ? 'xl:col-span-6' : ''
            }`}
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Target className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                <span>AI 成分股胜率 × 风险博弈象限</span>
                {activeSectorCard && (
                  <span className="font-normal text-slate-400">({activeSectorCard.sector})</span>
                )}
              </div>

              {mode === 'full' && cardsWithStocks.length > 1 && (
                <select
                  aria-label="切换成分股象限所属板块"
                  value={activeSectorCard?.sector ?? ''}
                  onChange={(e) => {
                    setSelectedSectorCardName(e.target.value);
                    setSelectedStockKey(null);
                  }}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {cardsWithStocks.map((c) => (
                    <option key={c.sector} value={c.sector}>
                      {c.sector} ({c.stockVerdicts?.length ?? 0}只)
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Interactive SVG 2D Quadrant */}
            <div className="relative">
              <svg
                viewBox="0 0 380 205"
                className="h-48 w-full"
                role="img"
                aria-label="AI 成分股承接胜率与风险拥挤度四象限图"
              >
                {/* Quadrant shading: Bottom-Right = High Conviction + Low Risk (Preferred Watch Zone) */}
                <rect
                  x={195}
                  y={98}
                  width={165}
                  height={82}
                  className="fill-rose-50/70 dark:fill-rose-950/20"
                />
                {/* Top-Left = Low Conviction + High Risk (Danger Avoid Zone) */}
                <rect
                  x={30}
                  y={16}
                  width={165}
                  height={82}
                  className="fill-emerald-50/70 dark:fill-emerald-950/20"
                />
                {/* Outer frame */}
                <rect
                  x={30}
                  y={16}
                  width={330}
                  height={164}
                  fill="none"
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                />
                {/* Midlines (50/50) */}
                <line
                  x1={195}
                  y1={16}
                  x2={195}
                  y2={180}
                  stroke="currentColor"
                  strokeDasharray="3 3"
                  className="text-slate-300 dark:text-slate-700"
                />
                <line
                  x1={30}
                  y1={98}
                  x2={360}
                  y2={98}
                  stroke="currentColor"
                  strokeDasharray="3 3"
                  className="text-slate-300 dark:text-slate-700"
                />

                {/* Quadrant corner guidance labels */}
                <text x={36} y={28} className="fill-emerald-700 text-[9px] font-medium dark:fill-emerald-400">
                  高危排雷区 (低胜率/高风险)
                </text>
                <text
                  x={354}
                  y={28}
                  textAnchor="end"
                  className="fill-amber-700 text-[9px] font-medium dark:fill-amber-400"
                >
                  高标博弈区 (高胜率/高波动)
                </text>
                <text x={36} y={174} className="fill-slate-400 text-[9px]">
                  低波观望区
                </text>
                <text
                  x={354}
                  y={174}
                  textAnchor="end"
                  className="fill-rose-700 text-[9px] font-semibold dark:fill-rose-400"
                >
                  优选承接区 (高胜率/低拥挤)
                </text>

                {/* Axis labels */}
                <text
                  x={195}
                  y={198}
                  textAnchor="middle"
                  className="fill-slate-500 text-[9px] dark:fill-slate-400"
                >
                  AI 承接胜率评分 (0 → 100) →
                </text>
                <text
                  x={12}
                  y={98}
                  textAnchor="middle"
                  transform="rotate(-90 12 98)"
                  className="fill-slate-500 text-[9px] dark:fill-slate-400"
                >
                  风险 / 拥挤度 ↑
                </text>

                {/* Stock dots with de-collided labels */}
                {plottedStocks.map(({ st, idx, key, cx, cy, labelRight, labelY }) => {
                  const isSel = activeStock && `${activeStock.symbol}-${activeStock.name}` === key;
                  const tone = actionBiasTone(st.actionBias);
                  const shifted = Math.abs(labelY - (cy + 3)) > 4;

                  return (
                    <g
                      key={`${key}-${idx}`}
                      className="cursor-pointer"
                      onMouseEnter={() => setSelectedStockKey(key)}
                      onClick={() => setSelectedStockKey(key)}
                    >
                      <circle cx={cx} cy={cy} r={14} fill="transparent" />
                      {shifted && (
                        <line
                          x1={cx}
                          y1={cy}
                          x2={labelRight ? cx + 8 : cx - 8}
                          y2={labelY - 2}
                          stroke="currentColor"
                          strokeWidth={0.75}
                          className="text-slate-300 dark:text-slate-600"
                        />
                      )}
                      {isSel && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={10}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.5}
                          className="text-sky-500 dark:text-sky-400"
                        />
                      )}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSel ? 6.5 : 5}
                        className={`${tone.dot} stroke-white dark:stroke-slate-900`}
                        strokeWidth={1.5}
                      />
                      <text
                        x={labelRight ? cx + 9 : cx - 9}
                        y={labelY}
                        textAnchor={labelRight ? 'start' : 'end'}
                        className={`text-[9.5px] ${
                          isSel
                            ? 'fill-slate-900 font-bold dark:fill-slate-100'
                            : 'fill-slate-700 font-medium dark:fill-slate-300'
                        }`}
                      >
                        {st.name}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Quick-select Stock Switcher Strip (easy access even when dots cluster) */}
            <div className="mt-1.5 flex flex-wrap gap-1">
              {activeStocks.map((st, idx) => {
                const key = `${st.symbol}-${st.name}`;
                const isSel = activeStock && `${activeStock.symbol}-${activeStock.name}` === key;
                const tone = actionBiasTone(st.actionBias);
                return (
                  <button
                    key={`chip-${key}-${idx}`}
                    type="button"
                    onClick={() => setSelectedStockKey(key)}
                    className={`rounded border px-1.5 py-0.5 text-[10.5px] transition-colors ${
                      isSel
                        ? 'border-sky-500 bg-sky-50 font-semibold text-slate-900 dark:border-sky-500 dark:bg-sky-950/40 dark:text-slate-100'
                        : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400'
                    }`}
                  >
                    <span>{st.name}</span>
                    <span className={`ml-1 font-mono text-[9.5px] ${tone.text}`}>
                      {st.conviction}/{st.riskLevel}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Selected Stock Verdict Inspector */}
            {activeStock && (
              <div
                data-testid="ai-stock-active-detail"
                className="mt-2 rounded-md border border-slate-200 bg-slate-50/60 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {activeStock.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {activeStock.symbol}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      [{activeStock.aiRole}]
                    </span>
                    <span className={`text-[11px] font-bold ${actionBiasTone(activeStock.actionBias).text}`}>
                      {activeStock.actionBias}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onNavigateToTerminal(activeStock.symbol)}
                      className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:border-sky-500 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <CandlestickChart className="h-3 w-3" aria-hidden="true" />
                      <span>K线</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateToIntelligence(activeStock.symbol, 'factor-qa')}
                      className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:border-sky-500 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <FileSearch className="h-3 w-3" aria-hidden="true" />
                      <span>360°深研</span>
                    </button>
                  </div>
                </div>

                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                  <span>
                    承接胜率：<strong className="text-slate-900 dark:text-slate-100">{activeStock.conviction}/100</strong>
                  </span>
                  <span>
                    风险拥挤度：<strong className="text-slate-900 dark:text-slate-100">{activeStock.riskLevel}/100</strong>
                  </span>
                  <span>
                    观察临界位：<strong className="text-sky-700 dark:text-sky-400">{activeStock.keyLevelNote}</strong>
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                  <SafeInlineMarkdown text={activeStock.oneLineThesis} />
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Interactive Capital Rotation Flow Diagram (SVG Sankey Ribbons) */}
      {flows.length > 0 && (
        <div
          data-testid="ai-capital-flow-sankey"
          className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <GitBranch className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>AI 识别资金轮动与高低切换流向图</span>
            </div>
            <span className="text-[10px] text-slate-400">
              线宽代表资金切入强度 (1–5) · 点击流向带查看成交依据并直达板块
            </span>
          </div>

          <div className="grid grid-cols-1 items-center gap-3 lg:grid-cols-12">
            {/* SVG Sankey Ribbons */}
            <div className="overflow-x-auto lg:col-span-7">
              <svg
                viewBox={`0 0 ${sankeyW} ${sankeyH}`}
                className="min-w-[360px] w-full"
                style={{ height: `${Math.min(230, sankeyH)}px` }}
                role="img"
                aria-label="资金流出源与流入承接方向桑基流向图"
              >
                {/* Ribbons */}
                {flows.map((flow, idx) => {
                  const y1 = leftNodeY.get(flow.fromLabel) ?? sankeyH / 2;
                  const y2 = rightNodeY.get(flow.toLabel) ?? sankeyH / 2;
                  const x1 = 152;
                  const x2 = 388;
                  const cx1 = 240;
                  const cx2 = 300;
                  const isSel = activeFlow === flow;
                  const strokeW = Math.max(2.5, flow.strength * 2.4);
                  return (
                    <g
                      key={`${flow.fromLabel}-${flow.toLabel}-${idx}`}
                      className="cursor-pointer"
                      onMouseEnter={() => setSelectedFlowIdx(idx)}
                      onClick={() => setSelectedFlowIdx(idx)}
                    >
                      <path
                        d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={18}
                      />
                      <path
                        d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        strokeWidth={isSel ? strokeW + 2 : strokeW}
                        strokeLinecap="round"
                        className={`${flowStrokeColor(flow.flowNature)} transition-opacity ${
                          isSel ? 'opacity-100' : 'opacity-40 hover:opacity-75'
                        }`}
                      />
                    </g>
                  );
                })}

                {/* Left Outflow Source Nodes */}
                {leftNodes.map((lbl) => {
                  const y = leftNodeY.get(lbl) ?? 30;
                  const isConnected = activeFlow?.fromLabel === lbl;
                  return (
                    <g key={`L-${lbl}`}>
                      <rect
                        x={8}
                        y={y - 13}
                        width={142}
                        height={26}
                        rx={5}
                        className={
                          isConnected
                            ? 'fill-slate-900 dark:fill-slate-700'
                            : 'fill-slate-100 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-700'
                        }
                        strokeWidth={1}
                      />
                      <text
                        x={79}
                        y={y + 3.5}
                        textAnchor="middle"
                        className={`text-[10.5px] font-medium ${
                          isConnected
                            ? 'fill-white'
                            : 'fill-slate-700 dark:fill-slate-300'
                        }`}
                      >
                        {lbl.length > 10 ? `${lbl.slice(0, 10)}…` : lbl}
                      </text>
                    </g>
                  );
                })}

                {/* Right Inflow Target Nodes */}
                {rightNodes.map((lbl) => {
                  const y = rightNodeY.get(lbl) ?? 30;
                  const isConnected = activeFlow?.toLabel === lbl;
                  const matchedFlow = flows.find((f) => f.toLabel === lbl);
                  return (
                    <g
                      key={`R-${lbl}`}
                      className={matchedFlow?.targetSector && onSelectSectorByName ? 'cursor-pointer' : ''}
                      onClick={() => {
                        if (matchedFlow?.targetSector && onSelectSectorByName) {
                          onSelectSectorByName(matchedFlow.targetSector);
                        }
                      }}
                    >
                      <rect
                        x={390}
                        y={y - 13}
                        width={142}
                        height={26}
                        rx={5}
                        className={
                          isConnected
                            ? 'fill-sky-600 dark:fill-sky-500'
                            : 'fill-slate-100 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-700'
                        }
                        strokeWidth={1}
                      />
                      <text
                        x={461}
                        y={y + 3.5}
                        textAnchor="middle"
                        className={`text-[10.5px] font-medium ${
                          isConnected
                            ? 'fill-white'
                            : 'fill-slate-700 dark:fill-slate-300'
                        }`}
                      >
                        {lbl.length > 10 ? `${lbl.slice(0, 10)}…` : lbl}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Active Capital Flow Evidence Inspector */}
            {activeFlow && (
              <div
                data-testid="ai-capital-flow-detail"
                className="rounded-md border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/50 lg:col-span-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`font-semibold ${flowTextColor(activeFlow.flowNature)}`}>
                    {activeFlow.flowNature}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    强度 {activeFlow.strength}/5
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <span>{activeFlow.fromLabel}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <span>{activeFlow.toLabel}</span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                  <SafeInlineMarkdown text={activeFlow.evidence} />
                </p>
                {activeFlow.targetSector && onSelectSectorByName && (
                  <button
                    type="button"
                    onClick={() => onSelectSectorByName(activeFlow.targetSector!)}
                    className="mt-2 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-500 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <span>深拆「{activeFlow.targetSector}」</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Interactive Conditional Scenario Playbook + Risk Severity × Probability Matrix */}
      <div
        className={`grid grid-cols-1 gap-3 ${
          mode === 'full' && scenarios.length > 0 && risks.length > 0 ? 'xl:grid-cols-12' : ''
        }`}
      >
        {/* 4A. Conditional Scenario Probability Playbook */}
        {scenarios.length > 0 && (
          <div
            data-testid="ai-scenario-playbook"
            className={`rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 ${
              mode === 'full' && risks.length > 0 ? 'xl:col-span-6' : ''
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Compass className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>次日条件情景推演与执行纪律</span>
              </div>
              <span className="text-[10px] text-slate-400">点击情景条切换对应触发与证伪线</span>
            </div>

            {/* Proportional 100% Probability Bar */}
            <div className="flex h-6 w-full overflow-hidden rounded-md border border-slate-200 dark:border-slate-800">
              {scenarios.map((sc, idx) => {
                const st = scenarioStyle(sc.scenarioType);
                const isSel = activeScenario === sc;
                return (
                  <button
                    key={`${sc.title}-${idx}`}
                    type="button"
                    data-testid={`scenario-btn-${idx}`}
                    onClick={() => setSelectedScenarioIdx(idx)}
                    style={{ width: `${sc.probabilityPct}%` }}
                    className={`flex items-center justify-center gap-1 px-1.5 font-mono text-[10px] font-bold text-white transition-all ${st.bar} ${
                      isSel ? 'ring-2 ring-inset ring-white/80' : 'opacity-75'
                    }`}
                    title={`${sc.title} (${sc.probabilityPct}%)`}
                  >
                    <span className="truncate">{st.label}</span>
                    <span>{sc.probabilityPct}%</span>
                  </button>
                );
              })}
            </div>

            {/* Scenario Selector Tabs */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {scenarios.map((sc, idx) => {
                const st = scenarioStyle(sc.scenarioType);
                const isSel = activeScenario === sc;
                return (
                  <button
                    key={`tab-${sc.title}-${idx}`}
                    type="button"
                    onClick={() => setSelectedScenarioIdx(idx)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      isSel
                        ? 'border-sky-500 bg-sky-50 text-sky-900 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-100'
                        : 'border-slate-200 bg-slate-50/40 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400'
                    }`}
                  >
                    <span className={st.text}>{st.label}</span>
                    <span className="mx-1 text-slate-300 dark:text-slate-700">·</span>
                    <span>{sc.title}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Scenario Execution Grid */}
            {activeScenario && (
              <div
                data-testid="ai-scenario-active-detail"
                className="mt-2.5 space-y-2 rounded-md border border-slate-200 bg-slate-50/50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <div className="text-[10px] font-semibold text-slate-500">触发观察条件</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-800 dark:text-slate-200">
                      <SafeInlineMarkdown text={activeScenario.triggerCondition} />
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold text-sky-700 dark:text-sky-400">
                      对应应对动作 (仓位上限 {activeScenario.suggestedExposurePct}%)
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-800 dark:text-slate-200">
                      <SafeInlineMarkdown text={activeScenario.actionPlan} />
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                  <div className="text-[11px] text-rose-800 dark:text-rose-300">
                    <span className="font-semibold">证伪 / 止损红线：</span>
                    <SafeInlineMarkdown text={activeScenario.invalidationLine} />
                  </div>
                  {activeScenario.watchSymbols.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-slate-400">观察锚：</span>
                      {activeScenario.watchSymbols.map((sym) => (
                        <button
                          key={sym}
                          type="button"
                          onClick={() => onNavigateToTerminal(sym)}
                          className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 hover:border-sky-500 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {sym}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 4B. Interactive Risk Severity × Probability Matrix */}
        {risks.length > 0 && (
          <div
            data-testid="ai-risk-matrix"
            className={`rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 ${
              mode === 'full' && scenarios.length > 0 ? 'xl:col-span-6' : ''
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>反方排雷 · 风险概率 × 冲击矩阵</span>
              </div>
              <span className="text-[10px] text-slate-400">点击风险节点查看触发信号与防御策略</span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              {/* 2D SVG Risk Scatter */}
              <div className="sm:col-span-5">
                <svg
                  viewBox="0 0 210 155"
                  className="h-36 w-full"
                  role="img"
                  aria-label="风险发生概率与冲击强度二维矩阵"
                >
                  {/* Danger Top-Right Zone */}
                  <rect
                    x={116}
                    y={12}
                    width={84}
                    height={60}
                    className="fill-rose-50/80 dark:fill-rose-950/30"
                  />
                  <rect
                    x={28}
                    y={12}
                    width={172}
                    height={120}
                    fill="none"
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800"
                  />
                  <line
                    x1={114}
                    y1={12}
                    x2={114}
                    y2={132}
                    stroke="currentColor"
                    strokeDasharray="2 2"
                    className="text-slate-300 dark:text-slate-700"
                  />
                  <line
                    x1={28}
                    y1={72}
                    x2={200}
                    y2={72}
                    stroke="currentColor"
                    strokeDasharray="2 2"
                    className="text-slate-300 dark:text-slate-700"
                  />
                  <text
                    x={196}
                    y={23}
                    textAnchor="end"
                    className="fill-rose-700 text-[8.5px] font-semibold dark:fill-rose-400"
                  >
                    高危优先排雷
                  </text>
                  <text
                    x={114}
                    y={148}
                    textAnchor="middle"
                    className="fill-slate-400 text-[8.5px]"
                  >
                    发生概率 % →
                  </text>
                  <text
                    x={12}
                    y={72}
                    textAnchor="middle"
                    transform="rotate(-90 12 72)"
                    className="fill-slate-400 text-[8.5px]"
                  >
                    冲击强度 ↑
                  </text>

                  {plottedRisks.map(({ rk, idx, cx, cy }) => {
                    const isSel = activeRisk === rk;
                    return (
                      <g
                        key={`${rk.title}-${idx}`}
                        className="cursor-pointer"
                        onMouseEnter={() => setSelectedRiskIdx(idx)}
                        onClick={() => setSelectedRiskIdx(idx)}
                      >
                        <circle cx={cx} cy={cy} r={14} fill="transparent" />
                        {isSel && (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={10.5}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={1.5}
                            className="text-rose-500"
                          />
                        )}
                        <circle
                          cx={cx}
                          cy={cy}
                          r={isSel ? 8 : 6.5}
                          className={`${riskDotTone(rk.severity)} stroke-white dark:stroke-slate-900`}
                          strokeWidth={1.5}
                        />
                        <text
                          x={cx}
                          y={cy + 3}
                          textAnchor="middle"
                          className="fill-white font-mono text-[8px] font-bold"
                        >
                          R{idx + 1}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Risk Selector List & Inspector */}
              <div className="space-y-1.5 sm:col-span-7">
                <div className="flex flex-wrap gap-1">
                  {risks.map((rk, idx) => {
                    const isSel = activeRisk === rk;
                    return (
                      <button
                        key={`rk-btn-${idx}`}
                        type="button"
                        onClick={() => setSelectedRiskIdx(idx)}
                        className={`rounded border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                          isSel
                            ? 'border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-500 dark:bg-rose-950/40 dark:text-rose-200'
                            : 'border-slate-200 bg-slate-50/40 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400'
                        }`}
                      >
                        <span className="font-mono font-bold">R{idx + 1}</span> {rk.title}
                      </button>
                    );
                  })}
                </div>

                {activeRisk && (
                  <div
                    data-testid="ai-risk-active-detail"
                    className="rounded-md border border-rose-200/80 bg-rose-50/35 p-2.5 text-[11px] dark:border-rose-900/50 dark:bg-rose-950/20"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 font-semibold text-rose-900 dark:text-rose-200">
                      <span>
                        [{activeRisk.category}] {activeRisk.title}
                      </span>
                      <span className="font-mono text-[10px] tabular-nums">
                        概率 {activeRisk.probabilityPct}% · 冲击 {activeRisk.impactScore}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-800 dark:text-slate-200">
                      <span className="font-semibold text-rose-700 dark:text-rose-400">
                        触发信号：
                      </span>
                      <SafeInlineMarkdown text={activeRisk.triggerSignal} />
                    </p>
                    <p className="mt-1 leading-relaxed text-slate-800 dark:text-slate-200">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        防御动作：
                      </span>
                      <SafeInlineMarkdown text={activeRisk.mitigationAction} />
                    </p>
                    {activeRisk.affectedSectors.length > 0 && onSelectSectorByName && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-rose-200/60 pt-1.5 dark:border-rose-900/50">
                        <span className="text-[10px] text-slate-500">波及板块：</span>
                        {activeRisk.affectedSectors.map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => onSelectSectorByName(sec)}
                            className="rounded border border-rose-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-rose-800 hover:border-rose-400 dark:border-rose-900 dark:bg-slate-900 dark:text-rose-300"
                          >
                            {sec}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
