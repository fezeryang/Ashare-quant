import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BrainCircuit,
  CandlestickChart,
  ChevronDown,
  ChevronUp,
  Compass,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type {
  ForecastPipelineStep,
  LeaderCycleAiAnalysisRecord,
  LeaderCycleSnapshot,
  LeaderCycleStage,
  LeaderCycleStockNode,
  LeaderCycleThemeSummary,
  LlmProvidersRuntimeMeta,
  LlmResilienceTelemetry,
  ThinkingEffort,
} from '../../domain/types';
import {
  LlmModelSelect,
  LlmReasoningSummaryBox,
  ThinkingEffortSelect,
  formatProviderBadgeLabel,
  formatThinkingEffortLabel,
  resolveDefaultComplexModel,
  resolveEffectiveLlmConfigured,
} from '../common/LlmModelControls';
import { StreamingThinkingPanel } from '../common/StreamingThinkingPanel';
import { ForecastPipelineStepper } from '../intelligence/ShortTermVisualBoard';

function parseLeaderSseChunks(
  buffer: string,
  onEvent: (eventName: string, dataJson: string) => void,
): string {
  const parts = buffer.split('\n\n');
  const remainder = parts.pop() ?? '';
  for (const chunk of parts) {
    const lines = chunk.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      onEvent(eventName, dataLines.join('\n'));
    }
  }
  return remainder;
}

export interface LeaderCyclePanelProps {
  deepseekConfigured: boolean;
  llmProviders?: LlmProvidersRuntimeMeta | null;
  onNavigateToTerminal: (symbol: string) => void;
  onNavigateToIntelligence: (symbol: string, subTab?: 'factor-qa' | 'harness') => void;
}

type ScatterAxisMode = 'TURNOVER_WILLINGNESS' | 'CAPITAL_CHIP' | 'VOLUME_SCORE';
type CohortFilter = 'ALL' | 'NEW' | 'OLD';

const CYCLE_STAGES: LeaderCycleStage[] = [
  '旧周期主升加速',
  '旧周期高位分歧',
  '旧周期退潮切换期',
  '混沌冰点试错期',
  '新周期破局启动期',
];

function formatCnySigned(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v > 0 ? '+' : '';
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${sign}${(v / 1e12).toFixed(2)}万亿`;
  if (abs >= 1e8) return `${sign}${(v / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(v / 1e4).toFixed(0)}万`;
  return `${sign}${v.toFixed(0)}`;
}

function formatCnyAbs(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return '—';
  if (v >= 1e12) return `${(v / 1e12).toFixed(2)}万亿`;
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  return `${(v / 1e4).toFixed(0)}万`;
}

function formatPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toFixed(digits)}%`;
}

function pctTone(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'text-slate-500 dark:text-slate-400';
  if (v > 0.01) return 'text-rose-600 dark:text-rose-400';
  if (v < -0.01) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-700 dark:text-slate-300';
}

function evolutionTone(state: string): string {
  if (
    state === '连板加速' ||
    state === '换手卡位龙头' ||
    state === '20cm弹性先锋' ||
    state === '新周期发酵' ||
    state === '高位延续'
  ) {
    return 'text-rose-600 dark:text-rose-400';
  }
  if (
    state === '核按钮跌停' ||
    state === '退潮破位A杀' ||
    state === '退潮出清'
  ) {
    return 'text-emerald-600 dark:text-emerald-400';
  }
  if (state === '趋势主升中军') {
    return 'text-indigo-600 dark:text-indigo-400';
  }
  if (state === '放量容量中军' || state === '逆势破局首板' || state === '反核修复' || state === '反核二波试探') {
    return 'text-sky-600 dark:text-sky-400';
  }
  return 'text-amber-600 dark:text-amber-400';
}

function persistenceTone(label?: string): string {
  if (label === '持续多日主线' || label === '新题材连日发酵') {
    return 'text-rose-600 dark:text-rose-400';
  }
  if (label === '老题材二波反抽') {
    return 'text-sky-600 dark:text-sky-400';
  }
  if (label === '老主线退潮') {
    return 'text-emerald-600 dark:text-emerald-400';
  }
  return 'text-amber-600 dark:text-amber-400';
}

function stageTone(stage: LeaderCycleStage): string {
  if (stage === '旧周期主升加速' || stage === '新周期破局启动期') {
    return 'text-rose-600 dark:text-rose-400';
  }
  if (stage === '旧周期退潮切换期') {
    return 'text-emerald-600 dark:text-emerald-400';
  }
  if (stage === '混沌冰点试错期') {
    return 'text-sky-600 dark:text-sky-400';
  }
  return 'text-amber-600 dark:text-amber-400';
}

function getDimScore(stock: LeaderCycleStockNode, key: LeaderCycleStockNode['dimensions'][number]['key']): number {
  const found = stock.dimensions.find((d) => d.key === key);
  return found?.score ?? 50;
}

/**
 * Interactive 6-Axis Radar SVG for an individual stock's Capital/Volume/Turnover/Willingness/OnOffFlow/Chip profile.
 */
const SixDimensionRadarSvg: React.FC<{
  stock: LeaderCycleStockNode;
  activeDimKey: string | null;
  onSelectDim: (key: string) => void;
}> = ({ stock, activeDimKey, onSelectDim }) => {
  const cx = 130;
  const cy = 112;
  const maxR = 76;
  const count = stock.dimensions.length;

  const angleFor = (idx: number) => -Math.PI / 2 + (idx * 2 * Math.PI) / count;
  const pointFor = (idx: number, pct: number) => {
    const a = angleFor(idx);
    const r = (pct / 100) * maxR;
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  };

  const rings = [25, 50, 75, 100];
  const polyPoints = stock.dimensions
    .map((d, idx) => {
      const pt = pointFor(idx, d.score ?? 35);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    })
    .join(' ');

  const isOld = stock.cohort === 'OLD_CYCLE_LEADER' || stock.cohort === 'OLD_CYCLE_CORE';
  const strokeColor = isOld ? '#f59e0b' : '#0284c7';
  const fillColor = isOld ? 'rgba(245, 158, 11, 0.22)' : 'rgba(2, 132, 199, 0.22)';

  return (
    <svg
      viewBox="0 0 260 226"
      className="h-52 w-full max-w-[270px] mx-auto select-none"
      role="img"
      aria-label={`${stock.name} 六维资金筹码雷达图`}
    >
      {rings.map((r) => {
        const pts = stock.dimensions
          .map((_, idx) => {
            const pt = pointFor(idx, r);
            return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polygon
            key={r}
            points={pts}
            fill="none"
            className="stroke-slate-200 dark:stroke-slate-700/80"
            strokeWidth={r === 50 ? 1.2 : 0.75}
            strokeDasharray={r === 50 ? '2 2' : undefined}
          />
        );
      })}

      {stock.dimensions.map((d, idx) => {
        const outer = pointFor(idx, 100);
        const labelPt = pointFor(idx, 126);
        const valPt = pointFor(idx, d.score ?? 35);
        const isActive = activeDimKey === d.key;
        return (
          <g key={d.key} className="cursor-pointer" onClick={() => onSelectDim(d.key)}>
            <line
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              className="stroke-slate-200 dark:stroke-slate-700/80"
              strokeWidth={0.8}
            />
            <text
              x={labelPt.x}
              y={labelPt.y}
              textAnchor="middle"
              dominantBaseline="middle"
              className={`text-[10px] font-medium ${
                isActive
                  ? 'fill-sky-600 dark:fill-sky-400 font-semibold'
                  : 'fill-slate-600 dark:fill-slate-300'
              }`}
            >
              {d.label}
            </text>
            <circle
              cx={valPt.x}
              cy={valPt.y}
              r={isActive ? 5 : 3.5}
              fill={d.score === null ? '#94a3b8' : strokeColor}
              className="stroke-white dark:stroke-slate-900"
              strokeWidth={1.5}
            />
          </g>
        );
      })}

      <polygon points={polyPoints} fill={fillColor} stroke={strokeColor} strokeWidth={2} />
      <text
        x={cx}
        y={cy - 4}
        textAnchor="middle"
        className="fill-slate-900 dark:fill-slate-100 font-mono text-base font-bold"
      >
        {stock.compositeScore}
      </text>
      <text
        x={cx}
        y={cy + 11}
        textAnchor="middle"
        className="fill-slate-500 dark:fill-slate-400 text-[9px]"
      >
        六维初筛
      </text>
    </svg>
  );
};

export const LeaderCyclePanel: React.FC<LeaderCyclePanelProps> = ({
  deepseekConfigured,
  llmProviders,
  onNavigateToTerminal,
  onNavigateToIntelligence,
}) => {
  const llmConfigured = resolveEffectiveLlmConfigured(llmProviders, deepseekConfigured);
  const [snapshot, setSnapshot] = useState<LeaderCycleSnapshot | null>(null);
  const [latestAnalysis, setLatestAnalysis] = useState<LeaderCycleAiAnalysisRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [selectedModel, setSelectedModel] = useState<string>(() =>
    resolveDefaultComplexModel(llmProviders, 'deepseek-v4-pro'),
  );
  const [modelTouched, setModelTouched] = useState(false);
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>(
    llmProviders?.defaultThinkingEffort ?? 'high',
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [aiLiveSteps, setAiLiveSteps] = useState<ForecastPipelineStep[]>([]);
  const [aiElapsedMs, setAiElapsedMs] = useState<number | null>(null);
  const [aiLiveDetail, setAiLiveDetail] = useState<string | null>(null);
  const [aiThinkingText, setAiThinkingText] = useState<string>('');
  const [aiThinkingChars, setAiThinkingChars] = useState<number>(0);
  const [aiContentChars, setAiContentChars] = useState<number>(0);
  const [aiThinkingPhase, setAiThinkingPhase] = useState<'thinking' | 'content' | null>(null);
  const [aiResilience, setAiResilience] = useState<LlmResilienceTelemetry | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!modelTouched && llmProviders?.defaultComplexModel) {
      setSelectedModel(llmProviders.defaultComplexModel);
    }
  }, [llmProviders?.defaultComplexModel, modelTouched]);

  // Interactive states
  const [selectedDayDate, setSelectedDayDate] = useState<string | null>(null);
  const [timelineWindow, setTimelineWindow] = useState<'15D' | '6D'>('15D');
  const [timelineBottomMode, setTimelineBottomMode] = useState<'RATES' | 'CAPITAL'>('RATES');
  const [themeFilter, setThemeFilter] = useState<string | null>(null);
  const [cohortFilter, setCohortFilter] = useState<CohortFilter>('ALL');
  const [axisMode, setAxisMode] = useState<ScatterAxisMode>('TURNOVER_WILLINGNESS');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [hoveredSymbol, setHoveredSymbol] = useState<string | null>(null);
  const [activeDimKey, setActiveDimKey] = useState<string | null>('capitalVolume');
  const [aiReportExpanded, setAiReportExpanded] = useState<boolean>(true);

  const loadCycleData = useCallback(async (autoSync = true) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/leader-cycle?autoSync=${autoSync ? '1' : '0'}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '加载龙头周期数据失败');
      const snap = (data.snapshot ?? null) as LeaderCycleSnapshot | null;
      setSnapshot(snap);
      setLatestAnalysis((data.latestAnalysis ?? null) as LeaderCycleAiAnalysisRecord | null);
      if (snap) {
        const lastDay = snap.timeline[snap.timeline.length - 1];
        setSelectedDayDate(lastDay?.tradeDate ?? null);
        const defaultStock = snap.newLeaderCandidates[0] ?? snap.oldCycleStocks[0] ?? null;
        if (defaultStock) setSelectedSymbol(defaultStock.symbol);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载龙头周期失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCycleData(true);
  }, [loadCycleData]);

  const handleSync = async () => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/leader-cycle/sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '同步实盘龙头周期失败');
      const snap = (data.snapshot ?? null) as LeaderCycleSnapshot | null;
      setSnapshot(snap);
      setLatestAnalysis((data.latestAnalysis ?? null) as LeaderCycleAiAnalysisRecord | null);
      if (snap) {
        const lastDay = snap.timeline[snap.timeline.length - 1];
        setSelectedDayDate(lastDay?.tradeDate ?? null);
        const defaultStock = snap.newLeaderCandidates[0] ?? snap.oldCycleStocks[0] ?? null;
        if (defaultStock) setSelectedSymbol(defaultStock.symbol);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '同步失败');
    } finally {
      setSyncing(false);
    }
  };

  const handleCancelAi = useCallback(() => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
  }, []);

  const handleAnalyzeAi = async () => {
    aiAbortRef.current?.abort();
    const abortController = new AbortController();
    aiAbortRef.current = abortController;

    setAnalyzing(true);
    setErrorMsg(null);
    setAiElapsedMs(0);
    setAiLiveDetail('正在进入 AI 调度队列并建立流式思维链通道...');
    setAiThinkingText('');
    setAiThinkingChars(0);
    setAiContentChars(0);
    setAiThinkingPhase('thinking');
    setAiResilience(null);
    setAiLiveSteps([
      {
        stepId: 'prepare',
        title: '多日梯队与资金证据聚合',
        status: 'RUNNING',
        summary: '聚合同步近15日涨跌停情绪波段、筹码与 7×24 快讯',
        metrics: [],
        durationMs: null,
        completedAt: null,
      },
    ]);

    try {
      const res = await fetch('/api/leader-cycle/analyze-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: abortController.signal,
        body: JSON.stringify({ requestedModel: selectedModel, thinkingEffort }),
      });

      const ct = (res.headers.get('content-type') ?? '').toLowerCase();
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          data.error || `${formatProviderBadgeLabel(undefined, selectedModel)} 龙头周期深度研判失败`,
        );
      }

      if (!ct.includes('text/event-stream') || !res.body) {
        const data = await res.json();
        setLatestAnalysis(data.analysis ?? null);
        setAiReportExpanded(true);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamErr: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = parseLeaderSseChunks(buffer, (eventName, dataJson) => {
          try {
            const parsed = JSON.parse(dataJson) as Record<string, unknown>;
            if (eventName === 'progress') {
              if (Array.isArray(parsed.steps)) {
                setAiLiveSteps(parsed.steps as ForecastPipelineStep[]);
              }
              if (typeof parsed.elapsedMs === 'number') {
                setAiElapsedMs(parsed.elapsedMs);
              }
              if (typeof parsed.detail === 'string') {
                setAiLiveDetail(parsed.detail);
              }
              if (typeof parsed.thinkingText === 'string' && parsed.thinkingText) {
                setAiThinkingText(parsed.thinkingText);
              } else if (typeof parsed.thinkingDelta === 'string' && parsed.thinkingDelta) {
                setAiThinkingText((prev) => (prev + parsed.thinkingDelta).slice(-14000));
              }
              if (typeof parsed.thinkingChars === 'number') {
                setAiThinkingChars(parsed.thinkingChars);
              }
              if (typeof parsed.contentChars === 'number') {
                setAiContentChars(parsed.contentChars);
              }
              if (parsed.phase === 'thinking' || parsed.phase === 'content') {
                setAiThinkingPhase(parsed.phase);
              }
              if (parsed.resilience && typeof parsed.resilience === 'object') {
                setAiResilience(parsed.resilience as LlmResilienceTelemetry);
              }
            } else if (eventName === 'complete' && parsed.analysis) {
              setLatestAnalysis(parsed.analysis as LeaderCycleAiAnalysisRecord);
              setAiReportExpanded(true);
            } else if (eventName === 'error') {
              streamErr = typeof parsed.error === 'string' ? parsed.error : 'AI 周期研判失败';
            }
          } catch {
            // ignore malformed SSE chunk
          }
        });
      }

      if (streamErr) {
        throw new Error(streamErr);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setErrorMsg('已手动中止龙头周期 AI 深度研判请求');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'AI 周期研判失败');
      }
    } finally {
      if (aiAbortRef.current === abortController) {
        aiAbortRef.current = null;
      }
      setAnalyzing(false);
    }
  };

  const allStocks = useMemo(() => {
    if (!snapshot) return [];
    const map = new Map<string, LeaderCycleStockNode>();
    for (const s of snapshot.newLeaderCandidates) map.set(s.symbol, s);
    for (const s of snapshot.oldCycleStocks) {
      if (!map.has(s.symbol)) map.set(s.symbol, s);
    }
    return Array.from(map.values());
  }, [snapshot]);

  const filteredStocks = useMemo(() => {
    return allStocks.filter((s) => {
      if (themeFilter && s.theme !== themeFilter) return false;
      const isOld = s.cohort === 'OLD_CYCLE_LEADER' || s.cohort === 'OLD_CYCLE_CORE';
      if (cohortFilter === 'OLD' && !isOld) return false;
      if (cohortFilter === 'NEW' && isOld) return false;
      return true;
    });
  }, [allStocks, themeFilter, cohortFilter]);

  const activeStock = useMemo(() => {
    if (selectedSymbol) {
      const exact = allStocks.find((s) => s.symbol === selectedSymbol);
      if (exact) return exact;
    }
    return filteredStocks[0] ?? allStocks[0] ?? null;
  }, [allStocks, filteredStocks, selectedSymbol]);

  const hoveredStock = useMemo(() => {
    if (!hoveredSymbol) return null;
    return allStocks.find((s) => s.symbol === hoveredSymbol) ?? null;
  }, [allStocks, hoveredSymbol]);

  const activeStockAiVerdict = useMemo(() => {
    if (!activeStock || !latestAnalysis) return null;
    return latestAnalysis.stockVerdicts.find((v) => v.symbol === activeStock.symbol) ?? null;
  }, [activeStock, latestAnalysis]);

  const effectiveStage: LeaderCycleStage =
    latestAnalysis && snapshot && latestAnalysis.tradeDate === snapshot.tradeDate
      ? latestAnalysis.aiCycleStage
      : snapshot?.cycleStage ?? 'UNAVAILABLE';
  const stageIsAiVerified = Boolean(
    latestAnalysis && snapshot && latestAnalysis.tradeDate === snapshot.tradeDate,
  );

  // Scatter plot coordinate helper
  const scatterPoints = useMemo(() => {
    const list = filteredStocks;
    if (list.length === 0) return { points: [], xLabel: '', yLabel: '', xMax: 30, yMax: 100 };
    const getXY = (s: LeaderCycleStockNode): { x: number; y: number } => {
      if (axisMode === 'TURNOVER_WILLINGNESS') {
        return {
          x: Math.min(38, Math.max(0, s.turnoverRatePct ?? 8)),
          y: getDimScore(s, 'willingness'),
        };
      }
      if (axisMode === 'CAPITAL_CHIP') {
        const yi = Math.min(50, Math.max(0.2, s.turnoverCny / 1e8));
        return {
          x: yi,
          y: getDimScore(s, 'chipStructure'),
        };
      }
      return {
        x: Math.min(8, Math.max(0.3, s.volExpansionRatio ?? 1.5)),
        y: s.compositeScore,
      };
    };

    const rawPts = list.map((s) => ({ stock: s, ...getXY(s) }));
    const xMax =
      axisMode === 'TURNOVER_WILLINGNESS'
        ? Math.max(28, ...rawPts.map((p) => p.x * 1.1))
        : axisMode === 'CAPITAL_CHIP'
          ? Math.max(15, ...rawPts.map((p) => p.x * 1.12))
          : Math.max(5, ...rawPts.map((p) => p.x * 1.12));

    const xLabel =
      axisMode === 'TURNOVER_WILLINGNESS'
        ? '换手率 (%)'
        : axisMode === 'CAPITAL_CHIP'
          ? '当日成交额 (亿元)'
          : '量比 / 5日放量倍数 (x)';
    const yLabel =
      axisMode === 'TURNOVER_WILLINGNESS'
        ? '承接与封板意愿分'
        : axisMode === 'CAPITAL_CHIP'
          ? '筹码锁仓与位置分'
          : '六维综合初筛分';

    const padL = 44;
    const padR = 24;
    const padT = 18;
    const padB = 34;
    const W = 540;
    const H = 264;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const points = rawPts.map((p) => {
      const sx = padL + (Math.min(xMax, p.x) / xMax) * plotW;
      const sy = padT + (1 - Math.min(100, Math.max(0, p.y)) / 100) * plotH;
      const r = Math.min(13, Math.max(6, 5.5 + Math.sqrt(p.stock.turnoverCny / 1e8) * 1.4));
      return { ...p, sx, sy, r };
    });
    return { points, xLabel, yLabel, xMax, yMax: 100 };
  }, [filteredStocks, axisMode]);

  if (loading && !snapshot) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white py-16 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin text-sky-600" aria-hidden="true" />
        <p className="mt-2.5">正在同步近 15 个交易日全市场涨跌停情绪波段、历史炸板/跌停率、非连板趋势中军与核心龙头筹码结构...</p>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
          尚未同步全市场龙头周期实盘数据
        </p>
        {errorMsg && <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>}
        <button
          type="button"
          onClick={() => void handleSync()}
          disabled={syncing}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>立即同步龙头周期数据</span>
        </button>
      </div>
    );
  }

  const visibleTimeline =
    timelineWindow === '6D' ? snapshot.timeline.slice(-6) : snapshot.timeline;
  const activeDay =
    visibleTimeline.find((d) => d.tradeDate === selectedDayDate) ??
    snapshot.timeline.find((d) => d.tradeDate === selectedDayDate) ??
    visibleTimeline[visibleTimeline.length - 1] ??
    null;

  const renderThemeCard = (t: LeaderCycleThemeSummary) => {
    const isSelectedTheme = themeFilter === t.theme;
    const isPrev = t.lifecycleBucket === 'PREV_CYCLE';
    const spark = t.dailySparkline ?? [];
    const maxSparkZt = Math.max(3, ...spark.map((p) => p.ztCount));
    return (
      <div
        key={`${t.lifecycleBucket}-${t.theme}`}
        className={`rounded-lg border p-3.5 transition-colors ${
          isSelectedTheme
            ? 'border-sky-500 bg-sky-50/40 dark:border-sky-500 dark:bg-sky-950/25'
            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setThemeFilter(isSelectedTheme ? null : t.theme)}
            className="text-left group"
          >
            <span className="text-sm font-semibold text-slate-900 group-hover:text-sky-600 dark:text-slate-100 dark:group-hover:text-sky-400">
              {t.theme}
            </span>
            <span className={`ml-2 text-xs font-semibold ${evolutionTone(t.evolutionState)}`}>
              {t.evolutionState}
            </span>
            {t.persistenceLabel && (
              <span className={`ml-2 text-[11px] font-medium ${persistenceTone(t.persistenceLabel)}`}>
                · {t.persistenceLabel}
              </span>
            )}
          </button>

          <div className="flex items-center gap-2.5">
            {spark.length >= 2 && (
              <svg
                viewBox={`0 0 ${spark.length * 7} 18`}
                className="h-4.5 w-16 shrink-0"
                role="img"
                aria-label={`${t.theme} 近${spark.length}日涨停活跃轨迹`}
              >
                {spark.map((pt, idx) => {
                  const h = pt.ztCount > 0 ? Math.max(2.5, (pt.ztCount / maxSparkZt) * 14) : 1.5;
                  return (
                    <g key={pt.tradeDate}>
                      <title>{`${pt.tradeDate}: ${pt.ztCount}涨停 / ${pt.maxBoards}板 / ${pt.dtCount}跌停`}</title>
                      <rect
                        x={idx * 7 + 1}
                        y={16 - h}
                        width={5}
                        height={h}
                        rx={1}
                        className={
                          pt.ztCount > 0
                            ? idx === spark.length - 1
                              ? 'fill-rose-500'
                              : 'fill-rose-400/65 dark:fill-rose-500/55'
                            : 'fill-slate-200 dark:fill-slate-700'
                        }
                      />
                      {pt.dtCount > 0 && (
                        <rect
                          x={idx * 7 + 1}
                          y={16.5}
                          width={5}
                          height={1.5}
                          className="fill-emerald-500"
                        />
                      )}
                    </g>
                  );
                })}
              </svg>
            )}
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {isPrev ? (
                <span>
                  前高 {t.prevPeakBoards}板 → 今 {t.todayLimitUpCount}涨/{t.todayBrokenCount}炸/{t.todayLimitDownCount}跌
                </span>
              ) : (
                <span>
                  今涨停 {t.todayLimitUpCount} · 最高 {t.todayMaxBoards}板 · 热度{t.heatDelta >= 0 ? '+' : ''}
                  {t.heatDelta}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          {t.activeDaysLast5d !== undefined && (
            <>
              <span className="font-mono tabular-nums">
                近5日活 <strong className="text-slate-700 dark:text-slate-200">{t.activeDaysLast5d}</strong>天
                {t.activeDaysLast10d !== undefined && ` / 10日活${t.activeDaysLast10d}天`}
              </span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>
            板块涨跌{' '}
            <strong className={`font-mono tabular-nums ${pctTone(t.boardSectorPctChg)}`}>
              {formatPct(t.boardSectorPctChg)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            板块主力{' '}
            <strong className={`font-mono tabular-nums ${pctTone(t.boardMainNetCny)}`}>
              {formatCnySigned(t.boardMainNetCny)}
            </strong>
          </span>
          {t.boardTurnoverRatePct !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">换手 {t.boardTurnoverRatePct.toFixed(2)}%</span>
            </>
          )}
        </div>

        {t.coreStocks.length > 0 && (
          <div className="mt-2.5 divide-y divide-slate-100 border-t border-slate-100 pt-1.5 dark:divide-slate-800 dark:border-slate-800">
            {t.coreStocks.map((cs) => {
              const isPicked = activeStock?.symbol === cs.symbol;
              return (
                <button
                  key={cs.symbol}
                  type="button"
                  onClick={() => {
                    setSelectedSymbol(cs.symbol);
                  }}
                  className={`flex w-full items-center justify-between gap-2 py-1.5 text-left text-xs transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                    isPicked ? 'bg-sky-50/70 px-1.5 -mx-1.5 rounded dark:bg-sky-950/40' : ''
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {cs.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{cs.symbol}</span>
                    <span className={`text-[11px] font-medium ${evolutionTone(cs.evolutionState)}`}>
                      {cs.evolutionState}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5 font-mono text-[11px] tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400">
                      {cs.todayBoards > 0
                        ? `${cs.todayBoards}连板`
                        : cs.peakRecentBoards > 0
                          ? `前${cs.peakRecentBoards}板`
                          : '非连板'}
                    </span>
                    <span className={`font-semibold ${pctTone(cs.pctChg)}`}>
                      {formatPct(cs.pctChg)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-6" data-testid="leader-cycle-panel">
      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 1. Hero Cycle Stage Stepper & On/Off-Exchange Capital Overview */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3.5 sm:gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>交易日 {snapshot.tradeDate}</span>
              <span aria-hidden="true">·</span>
              <span>已追踪近 {snapshot.trackedDates.length} 个交易日连板梯队与筹码演变</span>
              <span aria-hidden="true">·</span>
              <span className={stageIsAiVerified ? 'font-medium text-sky-600 dark:text-sky-400' : 'text-amber-600 dark:text-amber-400'}>
                {stageIsAiVerified
                  ? `已完成 ${formatProviderBadgeLabel(latestAnalysis?.providerUsed, latestAnalysis?.modelUsed)} · ${latestAnalysis?.modelUsed} 周期深度定性${latestAnalysis?.thinkingEffort ? `（${formatThinkingEffortLabel(latestAnalysis.thinkingEffort)}）` : ''}`
                  : '当前为客观多维初筛（可选择 DeepSeek 或 MiniMax 套餐执行周期深研）'}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                龙头周期状态：
                <span className={stageTone(effectiveStage)}>{effectiveStage}</span>
              </h2>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                空间高度 {snapshot.prevMaxBoards}板 → {snapshot.todayMaxBoards}板 ({snapshot.heightTrendLabel})
              </span>
            </div>

            <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {stageIsAiVerified && latestAnalysis
                ? latestAnalysis.cycleTransitionVerdict
                : snapshot.cycleStageRationale}
            </p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 lg:shrink-0">
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing}
              className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:min-h-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{syncing ? '同步实盘周期...' : '同步实盘周期数据'}</span>
            </button>

            <LlmModelSelect
              ariaLabel="龙头周期 AI 研判模型"
              value={selectedModel}
              llmProviders={llmProviders}
              disabled={analyzing}
              onChange={(m) => {
                setModelTouched(true);
                setSelectedModel(m);
              }}
            />

            <ThinkingEffortSelect
              ariaLabel="龙头周期 AI 思考度"
              value={thinkingEffort}
              disabled={analyzing}
              onChange={setThinkingEffort}
            />

            <button
              type="button"
              data-testid="leader-cycle-ai-trigger"
              onClick={() => void handleAnalyzeAi()}
              disabled={analyzing || !llmConfigured}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50 sm:min-h-0 sm:w-auto"
            >
              {analyzing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <BrainCircuit className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{analyzing ? `${selectedModel} 深度推演中...` : '深度周期切换研判'}</span>
            </button>
          </div>
        </div>

        {/* 5-Stage Cycle Stepper */}
        <div className="mt-4 grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-4 sm:grid-cols-5 dark:border-slate-800">
          {CYCLE_STAGES.map((st, idx) => {
            const active = effectiveStage === st;
            return (
              <div
                key={st}
                className={`rounded-md border px-3 py-2 text-xs transition-colors ${
                  active
                    ? 'border-sky-500 bg-sky-50/70 font-semibold text-sky-900 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-200'
                    : 'border-slate-200/80 bg-slate-50/50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-400'
                }`}
              >
                <span className="font-mono text-[10px] opacity-70">0{idx + 1}</span>
                <div className="mt-0.5 truncate">{st}</div>
              </div>
            );
          })}
        </div>

        {/* 4 Flat Tabular KPI Columns */}
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4 dark:border-slate-800">
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">今日涨停 / 炸板 / 跌停</div>
            <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              <span className="text-rose-600 dark:text-rose-400">{snapshot.todayLimitUpCount}</span>
              <span className="mx-1 text-slate-400">/</span>
              <span className="text-amber-600 dark:text-amber-400">{snapshot.todayBrokenCount}</span>
              <span className="mx-1 text-slate-400">/</span>
              <span className="text-emerald-600 dark:text-emerald-400">{snapshot.todayLimitDownCount}</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
              封板率 {snapshot.todaySealRatePct !== null ? `${snapshot.todaySealRatePct}%` : '—'}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">场内主力净流入 (两市)</div>
            <div className={`mt-1 font-mono text-sm font-semibold tabular-nums ${pctTone(snapshot.onOffCapital.latestMainNetCny)}`}>
              {formatCnySigned(snapshot.onOffCapital.latestMainNetCny)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {snapshot.onOffCapital.fiveDayMainNetCny !== null &&
              (snapshot.onOffCapital.mainFlowDaysCount ?? 0) >= 5 ? (
                <>
                  5日累计{' '}
                  <span className={`font-mono tabular-nums ${pctTone(snapshot.onOffCapital.fiveDayMainNetCny)}`}>
                    {formatCnySigned(snapshot.onOffCapital.fiveDayMainNetCny)}
                  </span>
                </>
              ) : (
                <span>
                  当日实盘（已归档 {snapshot.onOffCapital.mainFlowDaysCount ?? (snapshot.onOffCapital.latestMainNetCny !== null ? 1 : 0)}/5日）
                </span>
              )}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">场内散户小单净流入</div>
            <div className={`mt-1 font-mono text-sm font-semibold tabular-nums ${pctTone(snapshot.onOffCapital.latestSmallNetCny)}`}>
              {formatCnySigned(snapshot.onOffCapital.latestSmallNetCny)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {snapshot.onOffCapital.onExchangePosture}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              场外两融增量 ({snapshot.onOffCapital.marginDate ?? '最新'})
            </div>
            <div className={`mt-1 font-mono text-sm font-semibold tabular-nums ${pctTone(snapshot.onOffCapital.fiveDayMarginNetBuyCny)}`}>
              5日 {formatCnySigned(snapshot.onOffCapital.fiveDayMarginNetBuyCny)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              余额 {formatCnyAbs(snapshot.onOffCapital.marginBalanceCny)} (占流通{' '}
              {snapshot.onOffCapital.marginToFloatRatioPct !== null
                ? `${snapshot.onOffCapital.marginToFloatRatioPct}%`
                : '—'}
              )
            </div>
          </div>
        </div>

        <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
          场内外资金博弈观察：{snapshot.onOffCapital.capitalScissorsVerdict}
        </p>

        {/* Multi-Day Historical Cycle Wave Context Strip (Breaks Single-Day ZT Myopia!) */}
        {snapshot.historicalCycleContext && (
          <div
            data-testid="leader-cycle-historical-wave"
            className="mt-3 border-t border-slate-100 pt-3 text-[11px] dark:border-slate-800"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  近 {snapshot.historicalCycleContext.lookbackTradingDays} 日历史波段脉络：
                </span>
                <span className="font-semibold text-sky-700 dark:text-sky-400">
                  {snapshot.historicalCycleContext.wavePhaseLabel}
                </span>
                <span className="font-mono text-slate-400">
                  ({snapshot.historicalCycleContext.dateRangeLabel})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {snapshot.historicalCycleContext.sentimentPeakDay && (
                  <span>
                    情绪高点 {snapshot.historicalCycleContext.sentimentPeakDay.tradeDate.slice(5)} (
                    <strong className="text-rose-600 dark:text-rose-400">
                      {snapshot.historicalCycleContext.sentimentPeakDay.limitUpCount}涨
                    </strong>
                    ·距今{snapshot.historicalCycleContext.daysSinceSentimentPeak}日)
                  </span>
                )}
                {snapshot.historicalCycleContext.heightPeakDay && (
                  <span>
                    高度峰值 {snapshot.historicalCycleContext.heightPeakDay.tradeDate.slice(5)} (
                    <strong>{snapshot.historicalCycleContext.heightPeakDay.maxBoards}板</strong>)
                  </span>
                )}
                <span>
                  前5日→近3日：涨停 {snapshot.historicalCycleContext.limitUpPrev5dAvg ?? '—'}→
                  {snapshot.historicalCycleContext.limitUp3dAvg ?? '—'} · 跌停{' '}
                  {snapshot.historicalCycleContext.limitDownPrev5dAvg ?? '—'}→
                  {snapshot.historicalCycleContext.limitDown3dAvg ?? '—'} · 晋级率{' '}
                  {snapshot.historicalCycleContext.promotionRateToday ?? '—'}% (3日均
                  {snapshot.historicalCycleContext.promotionRate3dAvg ?? '—'}%)
                </span>
                {snapshot.historicalCycleContext.nonLimitUpTrendLeadersCount > 0 && (
                  <span className="text-indigo-600 dark:text-indigo-400">
                    非连板趋势中军 {snapshot.historicalCycleContext.nonLimitUpTrendLeadersCount}只
                  </span>
                )}
              </div>
            </div>
            <p className="mt-1 leading-relaxed text-slate-500 dark:text-slate-400">
              {snapshot.historicalCycleContext.waveNarrative}
            </p>
          </div>
        )}

        {/* Transparent Real-Data Coverage & AI Evidence Completeness Audit Strip */}
        {snapshot.dataAudit && (
          <div
            data-testid="leader-cycle-data-audit"
            className="mt-3 border-t border-slate-100 pt-3 text-[11px] dark:border-slate-800"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                实盘证据完整度审计：
              </span>
              <span className="font-mono tabular-nums">
                历史回溯 {snapshot.dataAudit.historicalDaysTracked ?? snapshot.trackedDates.length}日
                {snapshot.dataAudit.historicalZbDtDaysTracked !== undefined &&
                  ` (炸/跌停 ${snapshot.dataAudit.historicalZbDtDaysTracked}日)`}
              </span>
              <span className="font-mono tabular-nums">
                全A横截面 {snapshot.dataAudit.fullMarketStockCount > 0 ? `${snapshot.dataAudit.fullMarketStockCount}只` : 'UNAVAILABLE'}
                {snapshot.fullMarketBreadth && (
                  <span className="ml-1 text-slate-400">
                    (涨{snapshot.fullMarketBreadth.advancingCount}/跌{snapshot.fullMarketBreadth.decliningCount}·中位数
                    {formatPct(snapshot.fullMarketBreadth.medianPctChg)})
                  </span>
                )}
              </span>
              <span className="font-mono tabular-nums">
                宽基指数 {snapshot.dataAudit.broadIndexLiveCount}/8
              </span>
              <span className="font-mono tabular-nums">
                老龙头主力 {snapshot.dataAudit.oldLeadersWithMainFlow}/{snapshot.dataAudit.oldLeadersTracked}
              </span>
              <span className="font-mono tabular-nums">
                新候选主力 {snapshot.dataAudit.newCandidatesWithMainFlow}/{snapshot.dataAudit.newCandidatesTracked}
              </span>
              <span className="font-mono tabular-nums">
                当日龙虎榜 {snapshot.dataAudit.dragonTigerStockCount}只 (命中 {snapshot.dataAudit.dragonTigerMatchedLeaders} 核心标)
              </span>
              <span className="font-mono tabular-nums">
                7×24快讯 {snapshot.dataAudit.liveNewsCount}条
              </span>
            </div>

            {snapshot.dataAudit.ohlcCrossCheckedLimitUps.length > 0 && (
              <div className="mt-1.5 text-[11px] text-sky-700 dark:text-sky-400">
                OHLC 盘口交叉核验补录涨停：{snapshot.dataAudit.ohlcCrossCheckedLimitUps.join('、')}
              </div>
            )}

            {snapshot.dataAudit.knownDataGaps.length > 0 && (
              <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                已知口径边界（严禁臆造补齐）：{snapshot.dataAudit.knownDataGaps.join('；')}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 1.5 Live Streaming CoT & Queue/Retry/Circuit Resilience Progress */}
      {(analyzing || (errorMsg && (aiThinkingText || aiResilience))) && (
        <section className="space-y-2.5 rounded-lg border border-indigo-200/80 bg-white p-4 dark:border-indigo-900/50 dark:bg-slate-900">
          {aiLiveSteps.length > 0 && (
            <ForecastPipelineStepper
              steps={aiLiveSteps}
              liveRunning={analyzing}
              elapsedMs={aiElapsedMs}
              statusDetail={aiLiveDetail}
              compact
            />
          )}
          <StreamingThinkingPanel
            running={analyzing}
            thinkingText={aiThinkingText}
            thinkingChars={aiThinkingChars}
            contentChars={aiContentChars}
            phase={aiThinkingPhase}
            elapsedMs={aiElapsedMs}
            provider={aiResilience?.provider}
            model={aiResilience?.model ?? selectedModel}
            thinkingEffort={thinkingEffort}
            resilience={aiResilience}
            statusDetail={aiLiveDetail}
            onCancel={analyzing ? handleCancelAi : undefined}
          />
        </section>
      )}

      {/* 2. Multi-Provider AI Structured Cycle Transition Analysis (when available) */}
      {latestAnalysis && (
        <section
          data-testid="leader-cycle-ai-result"
          className="rounded-lg border border-sky-200 bg-sky-50/30 p-3.5 sm:p-5 dark:border-sky-900/60 dark:bg-sky-950/20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <BrainCircuit className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                <span className="font-mono text-sky-700 dark:text-sky-400">
                  {formatProviderBadgeLabel(latestAnalysis.providerUsed, latestAnalysis.modelUsed)} · {latestAnalysis.modelUsed}
                </span>
                <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                <span>龙头周期切换深度研判</span>
              </h3>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                · 交易日 {latestAnalysis.tradeDate}
                {latestAnalysis.thinkingEffort
                  ? ` · ${formatThinkingEffortLabel(latestAnalysis.thinkingEffort)}`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAiReportExpanded((v) => !v)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded px-2 text-xs text-slate-600 hover:text-slate-900 sm:min-h-0 sm:px-0 dark:text-slate-400 dark:hover:text-slate-100"
            >
              <span>{aiReportExpanded ? '收起研判' : '展开研判'}</span>
              {aiReportExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          {aiReportExpanded && (
            <div className="mt-4 space-y-4">
              <LlmReasoningSummaryBox
                reasoningSummary={latestAnalysis.reasoningSummary}
                providerUsed={latestAnalysis.providerUsed}
                modelUsed={latestAnalysis.modelUsed}
                thinkingEffort={latestAnalysis.thinkingEffort}
              />

              {latestAnalysis.evidenceAuditNote && (
                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  {latestAnalysis.evidenceAuditNote}
                </div>
              )}

              {latestAnalysis.consistencyWarnings && latestAnalysis.consistencyWarnings.length > 0 && (
                <div className="rounded-md border border-amber-300/80 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-300">
                  <div className="font-semibold">AI 输出事实核验提醒</div>
                  <ul className="mt-1 space-y-0.5">
                    {latestAnalysis.consistencyWarnings.map((cw, idx) => (
                      <li key={idx}>· {cw}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="border-t border-sky-200/70 pt-2.5 dark:border-sky-900/60">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    上一周期老龙头审计
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    {latestAnalysis.prevCycleAuditSummary}
                  </p>
                </div>
                <div className="border-t border-sky-200/70 pt-2.5 dark:border-sky-900/60">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    潜在新周期成色判定
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    {latestAnalysis.emergingCycleSummary}
                  </p>
                </div>
                <div className="border-t border-sky-200/70 pt-2.5 dark:border-sky-900/60">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    场内外资金剪刀差研判
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    {latestAnalysis.capitalFlowInsight}
                  </p>
                </div>
              </div>

              {(latestAnalysis.counterThesisWarnings.length > 0 ||
                latestAnalysis.falsificationConditions.length > 0) && (
                <div className="grid grid-cols-1 gap-3 border-t border-sky-200/70 pt-3 text-xs md:grid-cols-2 dark:border-sky-900/60">
                  <div>
                    <div className="flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>反方排雷与接盘陷阱警示</span>
                    </div>
                    <ul className="mt-1 space-y-1 text-slate-700 dark:text-slate-300">
                      {latestAnalysis.counterThesisWarnings.map((w, i) => (
                        <li key={i}>· {w}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-semibold text-rose-700 dark:text-rose-400">
                      次日证伪红线（推翻本判断的客观条件）
                    </div>
                    <ul className="mt-1 space-y-1 text-slate-700 dark:text-slate-300">
                      {latestAnalysis.falsificationConditions.map((c, i) => (
                        <li key={i}>· {c}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 3. Interactive Multi-Day Historical Cycle Timeline (Up to 15 Trading Days) */}
      {visibleTimeline.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-3.5 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                近 {visibleTimeline.length} 日空间连板高度、涨跌停情绪与
                {timelineBottomMode === 'RATES' ? '封板率/连板晋级率' : '场内外资金'}历史波段
              </h3>
              <p className="mt-0.5 text-xs sm:text-[11px] text-slate-500 dark:text-slate-400">
                点击任意历史交易日列，回看当日涨停/炸板/跌停、封板率、连板晋级率、最高标与领涨题材
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {snapshot.timeline.length > 6 && (
                <div className="flex items-center rounded-md bg-slate-100 p-0.5 text-xs sm:text-[11px] dark:bg-slate-800">
                  <button
                    type="button"
                    data-testid="timeline-window-15d"
                    onClick={() => setTimelineWindow('15D')}
                    className={`min-h-[34px] rounded px-2.5 py-1.5 font-medium transition-colors sm:min-h-0 sm:px-2 sm:py-1 ${
                      timelineWindow === '15D'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    近{snapshot.timeline.length}日全景
                  </button>
                  <button
                    type="button"
                    data-testid="timeline-window-6d"
                    onClick={() => setTimelineWindow('6D')}
                    className={`min-h-[34px] rounded px-2.5 py-1.5 font-medium transition-colors sm:min-h-0 sm:px-2 sm:py-1 ${
                      timelineWindow === '6D'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    近6日聚焦
                  </button>
                </div>
              )}

              <div className="flex items-center rounded-md bg-slate-100 p-0.5 text-xs sm:text-[11px] dark:bg-slate-800">
                <button
                  type="button"
                  data-testid="timeline-mode-rates"
                  onClick={() => setTimelineBottomMode('RATES')}
                  className={`min-h-[34px] rounded px-2.5 py-1.5 font-medium transition-colors sm:min-h-0 sm:px-2 sm:py-1 ${
                    timelineBottomMode === 'RATES'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  封板率×晋级率
                </button>
                <button
                  type="button"
                  data-testid="timeline-mode-capital"
                  onClick={() => setTimelineBottomMode('CAPITAL')}
                  className={`min-h-[34px] rounded px-2.5 py-1.5 font-medium transition-colors sm:min-h-0 sm:px-2 sm:py-1 ${
                    timelineBottomMode === 'CAPITAL'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  场内外资金
                </button>
              </div>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span>— 最高连板高度</span>
            <span className="text-rose-600 dark:text-rose-400">■ 涨停家数</span>
            <span className="text-emerald-600 dark:text-emerald-400">■ 跌停家数</span>
            {timelineBottomMode === 'RATES' ? (
              <>
                <span className="text-amber-600 dark:text-amber-400">— 封板率 (%)</span>
                <span className="text-sky-600 dark:text-sky-400">— 连板晋级率 (%)</span>
              </>
            ) : (
              <>
                <span className="text-sky-600 dark:text-sky-400">■ 场内主力净流</span>
                <span className="text-amber-600 dark:text-amber-400">■ 场外两融净买</span>
              </>
            )}
          </div>

          <div className="mt-3 overflow-x-auto">
            {(() => {
              const days = visibleTimeline;
              const dense = days.length > 8;
              const W = dense ? 820 : 720;
              const H = 236;
              const padL = 44;
              const padR = 42;
              const plotW = W - padL - padR;
              const colW = plotW / Math.max(1, days.length);
              const maxZt = Math.max(40, ...days.map((d) => Math.max(d.limitUpCount, d.limitDownCount ?? 0)));
              const maxB = Math.max(5, ...days.map((d) => d.maxConsecutiveBoards));
              const maxCapAbs = Math.max(
                5e9,
                ...days.flatMap((d) => [
                  Math.abs(d.mainNetCny ?? 0),
                  Math.abs(d.marginNetBuyCny ?? 0),
                ]),
              );

              const topY0 = 18;
              const topH = 92;
              const botTopY = 132;
              const botH = 74;
              const botMidY = botTopY + botH / 2;
              const botHalfH = 32;

              const linePts = days
                .map((d, i) => {
                  const cx = padL + colW * (i + 0.5);
                  const y = topY0 + topH - (d.maxConsecutiveBoards / maxB) * (topH - 12);
                  return `${cx.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');

              const sealRatePts = days
                .map((d, i) => {
                  if (d.sealRatePct === null) return null;
                  const cx = padL + colW * (i + 0.5);
                  const y = botTopY + botH - (Math.min(100, Math.max(0, d.sealRatePct)) / 100) * botH;
                  return `${cx.toFixed(1)},${y.toFixed(1)}`;
                })
                .filter((p): p is string => Boolean(p))
                .join(' ');

              const promoRatePts = days
                .map((d, i) => {
                  if (d.promotionRatePct === null || d.promotionRatePct === undefined) return null;
                  const cx = padL + colW * (i + 0.5);
                  const y = botTopY + botH - (Math.min(100, Math.max(0, d.promotionRatePct)) / 100) * botH;
                  return `${cx.toFixed(1)},${y.toFixed(1)}`;
                })
                .filter((p): p is string => Boolean(p))
                .join(' ');

              const ztBarW = dense ? Math.max(10, Math.min(18, colW * 0.42)) : 22;
              const dtBarW = dense ? Math.max(6, Math.min(10, colW * 0.24)) : 12;

              return (
                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="h-60 w-full min-w-[540px] select-none"
                  role="img"
                  aria-label={`近${days.length}日龙头连板高度与历史情绪波段图`}
                >
                  {/* Top lane baseline */}
                  <line
                    x1={padL}
                    y1={topY0 + topH}
                    x2={W - padR}
                    y2={topY0 + topH}
                    className="stroke-slate-200 dark:stroke-slate-800"
                  />
                  {/* Bottom lane reference line */}
                  <line
                    x1={padL}
                    y1={botMidY}
                    x2={W - padR}
                    y2={botMidY}
                    className="stroke-slate-300 dark:stroke-slate-700"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={padL}
                    y1={botTopY + botH}
                    x2={W - padR}
                    y2={botTopY + botH}
                    className="stroke-slate-200 dark:stroke-slate-800"
                  />

                  <text x={4} y={topY0 + 10} className="fill-slate-400 font-mono text-[9px]">
                    家数{maxZt}
                  </text>
                  <text x={W - padR + 4} y={topY0 + 10} className="fill-slate-500 font-mono text-[9px]">
                    {maxB}板
                  </text>
                  {timelineBottomMode === 'RATES' ? (
                    <>
                      <text x={4} y={botTopY + 8} className="fill-slate-400 font-mono text-[9px]">
                        100%
                      </text>
                      <text x={4} y={botMidY + 3} className="fill-slate-400 font-mono text-[9px]">
                        50%
                      </text>
                      <text x={4} y={botTopY + botH} className="fill-slate-400 font-mono text-[9px]">
                        0%
                      </text>
                    </>
                  ) : (
                    <text x={4} y={botMidY + 3} className="fill-slate-400 font-mono text-[9px]">
                      资金0
                    </text>
                  )}

                  {days.map((d, i) => {
                    const cx = padL + colW * (i + 0.5);
                    const isSelected = activeDay?.tradeDate === d.tradeDate;
                    const ztH = (d.limitUpCount / maxZt) * (topH - 16);
                    const dtH =
                      d.limitDownCount !== null && d.limitDownCount > 0
                        ? Math.max(2, (d.limitDownCount / maxZt) * (topH - 16))
                        : 0;
                    const boardY = topY0 + topH - (d.maxConsecutiveBoards / maxB) * (topH - 12);

                    const mainH =
                      d.mainNetCny !== null
                        ? Math.max(2, (Math.abs(d.mainNetCny) / maxCapAbs) * botHalfH)
                        : 0;
                    const marginH =
                      d.marginNetBuyCny !== null
                        ? Math.max(2, (Math.abs(d.marginNetBuyCny) / maxCapAbs) * botHalfH)
                        : 0;

                    return (
                      <g
                        key={d.tradeDate}
                        data-testid={`cycle-day-${d.tradeDate}`}
                        className="cursor-pointer"
                        onClick={() => setSelectedDayDate(d.tradeDate)}
                      >
                        <rect
                          x={padL + colW * i + 2}
                          y={6}
                          width={Math.max(8, colW - 4)}
                          height={H - 22}
                          rx={5}
                          className={
                            isSelected
                              ? 'fill-sky-500/10 stroke-sky-500/50'
                              : 'fill-transparent hover:fill-slate-500/5'
                          }
                        />
                        {/* Limit-up bar */}
                        <rect
                          x={cx - ztBarW / 2 - (dtH > 0 ? dtBarW * 0.35 : 0)}
                          y={topY0 + topH - ztH}
                          width={ztBarW}
                          height={ztH}
                          rx={2}
                          className={
                            isSelected
                              ? 'fill-rose-500/60 dark:fill-rose-500/55'
                              : 'fill-rose-500/30 dark:fill-rose-500/28'
                          }
                        />
                        {/* Limit-down bar */}
                        {dtH > 0 && (
                          <rect
                            x={cx + ztBarW / 2 - dtBarW * 0.2}
                            y={topY0 + topH - dtH}
                            width={dtBarW}
                            height={dtH}
                            rx={2}
                            className={
                              isSelected
                                ? 'fill-emerald-500/80'
                                : 'fill-emerald-500/45 dark:fill-emerald-500/40'
                            }
                          />
                        )}
                        <text
                          x={cx - (dtH > 0 ? dtBarW * 0.35 : 0)}
                          y={ztH >= 18 ? topY0 + topH - 4 : topY0 + topH - ztH - 3}
                          textAnchor="middle"
                          className="fill-rose-900/80 dark:fill-rose-100/90 font-mono text-[8.5px] font-medium pointer-events-none"
                        >
                          {d.limitUpCount}
                        </text>

                        {/* Bottom Lane: Capital Bars when CAPITAL mode */}
                        {timelineBottomMode === 'CAPITAL' && (
                          <>
                            {d.mainNetCny !== null && (
                              <rect
                                x={cx - (dense ? 9 : 13)}
                                y={d.mainNetCny >= 0 ? botMidY - mainH : botMidY}
                                width={dense ? 8 : 11}
                                height={mainH}
                                rx={2}
                                className={
                                  d.mainNetCny >= 0
                                    ? 'fill-sky-500/80'
                                    : 'fill-emerald-500/75'
                                }
                              />
                            )}
                            {d.marginNetBuyCny !== null && (
                              <rect
                                x={cx + 1}
                                y={d.marginNetBuyCny >= 0 ? botMidY - marginH : botMidY}
                                width={dense ? 8 : 11}
                                height={marginH}
                                rx={2}
                                className={
                                  d.marginNetBuyCny >= 0
                                    ? 'fill-amber-500/85'
                                    : 'fill-slate-400/75'
                                }
                              />
                            )}
                          </>
                        )}

                        {/* Bottom Lane: Seal Rate & Promotion Rate Dots when RATES mode */}
                        {timelineBottomMode === 'RATES' && (
                          <>
                            {d.sealRatePct !== null && (
                              <circle
                                cx={cx}
                                cy={botTopY + botH - (Math.min(100, Math.max(0, d.sealRatePct)) / 100) * botH}
                                r={isSelected ? 4 : 2.8}
                                className="fill-amber-500 stroke-white dark:stroke-slate-900"
                                strokeWidth={1.2}
                              />
                            )}
                            {d.promotionRatePct !== null && d.promotionRatePct !== undefined && (
                              <circle
                                cx={cx}
                                cy={botTopY + botH - (Math.min(100, Math.max(0, d.promotionRatePct)) / 100) * botH}
                                r={isSelected ? 4 : 2.8}
                                className="fill-sky-500 stroke-white dark:stroke-slate-900"
                                strokeWidth={1.2}
                              />
                            )}
                          </>
                        )}

                        {/* Date label */}
                        <text
                          x={cx}
                          y={H - 5}
                          textAnchor="middle"
                          className={`font-mono ${dense ? 'text-[8.5px]' : 'text-[10px]'} ${
                            isSelected
                              ? 'fill-sky-700 dark:fill-sky-300 font-semibold'
                              : 'fill-slate-500 dark:fill-slate-400'
                          }`}
                        >
                          {d.tradeDate.slice(5)}
                        </text>

                        {/* Max board node */}
                        <circle
                          cx={cx}
                          cy={boardY}
                          r={isSelected ? 4.5 : 3.2}
                          className="fill-slate-900 stroke-white dark:fill-sky-300 dark:stroke-slate-900"
                          strokeWidth={1.4}
                        />
                        <text
                          x={cx}
                          y={boardY - 7}
                          textAnchor="middle"
                          className={`fill-slate-900 dark:fill-slate-100 font-mono ${dense ? 'text-[9px]' : 'text-[10px]'} font-bold`}
                        >
                          {d.maxConsecutiveBoards}板
                        </text>
                      </g>
                    );
                  })}

                  <polyline
                    points={linePts}
                    fill="none"
                    className="stroke-slate-900 dark:stroke-sky-300 pointer-events-none"
                    strokeWidth={1.8}
                  />
                  {timelineBottomMode === 'RATES' && sealRatePts && (
                    <polyline
                      points={sealRatePts}
                      fill="none"
                      className="stroke-amber-500 pointer-events-none"
                      strokeWidth={1.7}
                    />
                  )}
                  {timelineBottomMode === 'RATES' && promoRatePts && (
                    <polyline
                      points={promoRatePts}
                      fill="none"
                      className="stroke-sky-500 pointer-events-none"
                      strokeWidth={1.7}
                    />
                  )}
                </svg>
              );
            })()}
          </div>

          {/* Selected Day Interactive Readout Strip */}
          {activeDay && (
            <div
              data-testid="cycle-selected-day-readout"
              className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 dark:text-slate-200">
                <span className="font-mono font-semibold text-sky-700 dark:text-sky-400">
                  {activeDay.tradeDate}
                </span>
                <span className="font-mono text-[11px] tabular-nums">
                  <strong className="text-rose-600 dark:text-rose-400">{activeDay.limitUpCount}涨</strong>
                  {' / '}
                  <strong className="text-amber-600 dark:text-amber-400">{activeDay.brokenCount ?? '—'}炸</strong>
                  {' / '}
                  <strong className="text-emerald-600 dark:text-emerald-400">{activeDay.limitDownCount ?? '—'}跌</strong>
                  {' · '}封板率 {activeDay.sealRatePct !== null ? `${activeDay.sealRatePct}%` : '—'}
                  {' · '}晋级率{' '}
                  {activeDay.promotionRatePct !== null && activeDay.promotionRatePct !== undefined
                    ? `${activeDay.promotionRatePct}%`
                    : '—'}
                  {activeDay.twoPlusBoardCount !== undefined && ` (${activeDay.twoPlusBoardCount}只2+板)`}
                </span>
                <span>
                  最高标：
                  {activeDay.highestBoardSamples.length > 0
                    ? activeDay.highestBoardSamples.join('、')
                    : `${activeDay.maxConsecutiveBoards}板`}
                </span>
                {activeDay.topThemes.length > 0 && (
                  <span className="text-slate-500 dark:text-slate-400">
                    领涨题材：
                    {activeDay.topThemes.map((t) => `${t.theme}(${t.count}家/${t.maxBoards}板)`).join(' · ')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                <span className={pctTone(activeDay.mainNetCny)}>
                  场内主力 {formatCnySigned(activeDay.mainNetCny)}
                </span>
                <span className={pctTone(activeDay.marginNetBuyCny)}>
                  场外两融 {formatCnySigned(activeDay.marginNetBuyCny)}
                </span>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 4. Previous-Cycle Themes vs Emerging New-Cycle Themes Split Comparison */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                上一周期核心题材与老龙头状态演进
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                追踪近 5 日高标主线的续命、分歧、断板承接或核按钮退潮；点击题材筛选下方图谱，点击个股拆解六维筹码
              </p>
            </div>
            {themeFilter && (
              <button
                type="button"
                onClick={() => setThemeFilter(null)}
                className="shrink-0 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
              >
                清除题材筛选 ({themeFilter})
              </button>
            )}
          </div>
          {snapshot.prevCycleThemes.length > 0 ? (
            <div className="space-y-3">{snapshot.prevCycleThemes.map(renderThemeCard)}</div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              近几日未检测到 3 连板以上集中旧周期主线，市场处于轮动混沌状态。
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              潜在新周期发酵题材与新龙头梯队
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              结合今日涨停爆发增量、2–3板卡位梯队与板块主力资金净流入筛选出的潜在接棒方向
            </p>
          </div>
          {snapshot.emergingThemes.length > 0 ? (
            <div className="space-y-3">{snapshot.emergingThemes.map(renderThemeCard)}</div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              当前尚未检测到显著放量共振的新发酵题材，建议重点跟踪首板卡位与次日弱转强晋级信号。
            </div>
          )}
        </div>
      </section>

      {/* 5. Interactive Multi-Dimensional Leader Scatter Quadrant + 6-Dimension Stock Deep Inspector */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left 7 cols: Scatter Quadrant + Interactive Table */}
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 xl:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                潜在新龙头与老龙头多维博弈象限
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                气泡大小代表成交额体量 · 蓝色=潜在新龙头 · 琥珀=老周期演变 · 点击节点切换右侧六维体检
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {(
                [
                  { id: 'ALL', label: `全部(${allStocks.length})` },
                  { id: 'NEW', label: `新龙头(${snapshot.newLeaderCandidates.length})` },
                  { id: 'OLD', label: `老周期(${snapshot.oldCycleStocks.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCohortFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    cohortFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Switchable Axis Modes */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3 dark:border-slate-800">
            {(
              [
                { id: 'TURNOVER_WILLINGNESS', label: '换手率 × 承接意愿' },
                { id: 'CAPITAL_CHIP', label: '资金量 × 筹码状态' },
                { id: 'VOLUME_SCORE', label: '放量倍数 × 综合评分' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setAxisMode(mode.id)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  axisMode === mode.id
                    ? 'border-sky-500 bg-sky-50 text-sky-800 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {/* Interactive SVG Scatter */}
          <div className="relative overflow-x-auto">
            <svg
              viewBox="0 0 540 264"
              className="h-64 w-full min-w-[440px] select-none"
              role="img"
              aria-label="龙头多维博弈散点象限图"
            >
              {/* Grid lines */}
              {[25, 50, 75].map((yVal) => {
                const y = 18 + (1 - yVal / 100) * 212;
                return (
                  <g key={yVal}>
                    <line
                      x1={44}
                      y1={y}
                      x2={516}
                      y2={y}
                      className="stroke-slate-100 dark:stroke-slate-800"
                      strokeDasharray={yVal === 50 ? '3 3' : undefined}
                    />
                    <text x={38} y={y + 3} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">
                      {yVal}
                    </text>
                  </g>
                );
              })}

              {/* Highlight Healthy Sweet Spot for TURNOVER_WILLINGNESS */}
              {axisMode === 'TURNOVER_WILLINGNESS' && (
                <rect
                  x={44 + (3 / scatterPoints.xMax) * 472}
                  y={18}
                  width={((Math.min(18, scatterPoints.xMax) - 3) / scatterPoints.xMax) * 472}
                  height={212 * 0.35}
                  className="fill-sky-500/6 stroke-sky-500/25"
                  strokeDasharray="3 3"
                />
              )}

              {/* Axes */}
              <line x1={44} y1={230} x2={516} y2={230} className="stroke-slate-300 dark:stroke-slate-700" />
              <line x1={44} y1={18} x2={44} y2={230} className="stroke-slate-300 dark:stroke-slate-700" />

              {/* X-axis numeric ticks */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const tickX = 44 + frac * 472;
                const val = scatterPoints.xMax * frac;
                const label =
                  axisMode === 'TURNOVER_WILLINGNESS'
                    ? `${Math.round(val)}%`
                    : axisMode === 'CAPITAL_CHIP'
                      ? `${val.toFixed(val >= 10 ? 0 : 1)}亿`
                      : `${val.toFixed(1)}x`;
                return (
                  <g key={frac}>
                    <line
                      x1={tickX}
                      y1={230}
                      x2={tickX}
                      y2={234}
                      className="stroke-slate-300 dark:stroke-slate-700"
                    />
                    <text
                      x={tickX}
                      y={243}
                      textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                      className="fill-slate-400 font-mono text-[9px]"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}

              <text x={280} y={258} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10px]">
                {scatterPoints.xLabel}
              </text>
              <text
                x={14}
                y={124}
                textAnchor="middle"
                transform="rotate(-90 14 124)"
                className="fill-slate-500 dark:fill-slate-400 text-[10px]"
              >
                {scatterPoints.yLabel}
              </text>

              {(() => {
                // 2D greedy collision-free label placement (always show selected & hovered labels on top)
                const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
                const labelLayout = new Map<string, { lx: number; ly: number; visible: boolean }>();

                const tryPlace = (sx: number, sy: number, r: number, name: string, force: boolean) => {
                  const halfW = Math.max(20, name.length * 5.2);
                  const candidates =
                    sy < 38
                      ? [
                          { lx: sx, ly: sy + r + 11 },
                          { lx: sx, ly: sy - r - 5 },
                        ]
                      : [
                          { lx: sx, ly: sy - r - 5 },
                          { lx: sx, ly: sy + r + 11 },
                        ];
                  for (const c of candidates) {
                    const clampedX = Math.max(44 + halfW, Math.min(516 - halfW, c.lx));
                    const box = {
                      x1: clampedX - halfW,
                      y1: c.ly - 10,
                      x2: clampedX + halfW,
                      y2: c.ly + 2,
                    };
                    const collides = placedBoxes.some(
                      (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2),
                    );
                    if (!collides || force) {
                      placedBoxes.push(box);
                      return { lx: clampedX, ly: c.ly, visible: true };
                    }
                  }
                  return { lx: sx, ly: sy - r - 5, visible: false };
                };

                // Priority order: hovered -> selected -> highest compositeScore
                const prioritized = [...scatterPoints.points].sort((a, b) => {
                  const pa =
                    a.stock.symbol === hoveredSymbol ? 3 : a.stock.symbol === activeStock?.symbol ? 2 : 1;
                  const pb =
                    b.stock.symbol === hoveredSymbol ? 3 : b.stock.symbol === activeStock?.symbol ? 2 : 1;
                  if (pa !== pb) return pb - pa;
                  return b.stock.compositeScore - a.stock.compositeScore;
                });

                for (const p of prioritized) {
                  const isFocus =
                    p.stock.symbol === hoveredSymbol || p.stock.symbol === activeStock?.symbol;
                  labelLayout.set(
                    p.stock.symbol,
                    tryPlace(p.sx, p.sy, p.r, p.stock.name, isFocus),
                  );
                }

                // Render non-focused dots first, focused dot last so focus stays visually on top
                const renderOrder = [...scatterPoints.points].sort((a, b) => {
                  const fa =
                    a.stock.symbol === hoveredSymbol ? 2 : a.stock.symbol === activeStock?.symbol ? 1 : 0;
                  const fb =
                    b.stock.symbol === hoveredSymbol ? 2 : b.stock.symbol === activeStock?.symbol ? 1 : 0;
                  return fa - fb;
                });

                return renderOrder.map(({ stock, sx, sy, r }) => {
                  const isOld = stock.cohort === 'OLD_CYCLE_LEADER' || stock.cohort === 'OLD_CYCLE_CORE';
                  const isSelected = activeStock?.symbol === stock.symbol;
                  const isHovered = hoveredSymbol === stock.symbol;
                  const lbl = labelLayout.get(stock.symbol);
                  const fillClass = isOld
                    ? stock.isLimitDownToday
                      ? 'fill-emerald-500/80'
                      : 'fill-amber-500/75'
                    : stock.cohort === 'NEW_CAPACITY_CORE'
                      ? 'fill-indigo-500/80'
                      : 'fill-sky-500/80';

                  return (
                    <g
                      key={stock.symbol}
                      data-testid={`leader-scatter-node-${stock.symbol}`}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredSymbol(stock.symbol)}
                      onMouseLeave={() => setHoveredSymbol(null)}
                      onClick={() => setSelectedSymbol(stock.symbol)}
                    >
                      <circle
                        cx={sx}
                        cy={sy}
                        r={isSelected ? r + 2.5 : isHovered ? r + 1.5 : r}
                        className={`${fillClass} transition-all ${
                          isSelected
                            ? 'stroke-slate-900 dark:stroke-white'
                            : 'stroke-white dark:stroke-slate-900'
                        }`}
                        strokeWidth={isSelected ? 2.2 : 1.2}
                      />
                      {lbl?.visible && (
                        <text
                          x={lbl.lx}
                          y={lbl.ly}
                          textAnchor="middle"
                          paintOrder="stroke"
                          strokeWidth={3}
                          className={`text-[10px] pointer-events-none stroke-white dark:stroke-slate-900 ${
                            isSelected || isHovered
                              ? 'fill-slate-900 dark:fill-white font-semibold'
                              : 'fill-slate-600 dark:fill-slate-300'
                          }`}
                        >
                          {stock.name}
                        </text>
                      )}
                    </g>
                  );
                });
              })()}
            </svg>

            {/* Hover / Active Micro Readout */}
            {(hoveredStock ?? activeStock) && (
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300">
                {(() => {
                  const s = hoveredStock ?? activeStock!;
                  return (
                    <>
                      <span>
                        <strong className="text-slate-900 dark:text-slate-100">{s.name}</strong>{' '}
                        <span className="font-mono text-slate-400">{s.symbol}</span> · {s.theme} ·{' '}
                        <span className={evolutionTone(s.evolutionState)}>{s.evolutionState}</span>
                      </span>
                      <span className="font-mono tabular-nums">
                        成交 {formatCnyAbs(s.turnoverCny)} · 换手{' '}
                        {s.turnoverRatePct !== null ? `${s.turnoverRatePct.toFixed(1)}%` : '—'} · 主力{' '}
                        {formatCnySigned(s.mainNetCny)} · 评分 {s.compositeScore}
                      </span>
                    </>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Interactive Compact Multi-Factor Comparison Table */}
          <div className="overflow-x-auto border-t border-slate-100 pt-3 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-1.5 pr-2 font-medium">标的 / 题材</th>
                  <th className="py-1.5 px-2 font-medium">演变状态</th>
                  <th className="py-1.5 px-2 text-right font-medium">涨跌 / 板数</th>
                  <th className="py-1.5 px-2 text-right font-medium">成交 / 主力</th>
                  <th className="py-1.5 px-2 text-right font-medium">换手 / 量比</th>
                  <th className="py-1.5 pl-2 text-right font-medium">六维分</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredStocks.slice(0, 12).map((s) => {
                  const isPicked = activeStock?.symbol === s.symbol;
                  return (
                    <tr
                      key={s.symbol}
                      onClick={() => setSelectedSymbol(s.symbol)}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                        isPicked ? 'bg-sky-50/60 dark:bg-sky-950/30' : ''
                      }`}
                    >
                      <td className="py-2 pr-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{s.name}</div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {s.symbol} · {s.theme}
                        </div>
                      </td>
                      <td className="py-2 px-2">
                        <div className={`text-[11px] font-medium ${evolutionTone(s.evolutionState)}`}>
                          {s.evolutionState}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {s.historyPatternLabel ?? s.cohortLabel}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        <div className={`font-semibold ${pctTone(s.pctChg)}`}>{formatPct(s.pctChg)}</div>
                        <div className="text-[10px] text-slate-400">
                          {s.todayBoards > 0
                            ? `${s.todayBoards}连板`
                            : s.peakRecentBoards > 0
                              ? `前${s.peakRecentBoards}板`
                              : '非连板'}
                          {s.twentyDayPctChg !== null && s.twentyDayPctChg !== undefined && (
                            <span className="ml-1">· 20日{formatPct(s.twentyDayPctChg, 0)}</span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        <div className="text-slate-800 dark:text-slate-200">{formatCnyAbs(s.turnoverCny)}</div>
                        <div className={`text-[10px] ${pctTone(s.mainNetCny)}`}>
                          {s.mainNetCny !== null ? `主力 ${formatCnySigned(s.mainNetCny)}` : '主力 UNAVAILABLE'}
                        </div>
                        {s.dragonTiger && s.dragonTiger.seatTags.length > 0 && (
                          <div className="text-[10px] text-sky-600 dark:text-sky-400 truncate">
                            榜:{s.dragonTiger.seatTags.slice(0, 2).join('/')}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        <div className="text-slate-800 dark:text-slate-200">
                          {s.turnoverRatePct !== null ? `${s.turnoverRatePct.toFixed(1)}%` : '—'}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {s.volExpansionRatio !== null ? `量比 ${s.volExpansionRatio.toFixed(1)}x` : '—'}
                        </div>
                      </td>
                      <td className="py-2 pl-2 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {s.compositeScore}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right 5 cols: Selected Stock 6-Dimension Capital & Chip Deep Inspector */}
        <div
          data-testid="leader-stock-inspector"
          className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-5 dark:border-slate-800 dark:bg-slate-900"
        >
          {activeStock ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {activeStock.name}
                    </h3>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      {activeStock.symbol}
                    </span>
                    <span className={`text-xs font-semibold ${evolutionTone(activeStock.evolutionState)}`}>
                      {activeStock.evolutionState}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{activeStock.theme}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeStock.cohortLabel}</span>
                    {activeStock.limitUpStatText && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-rose-600 dark:text-rose-400">
                          {activeStock.limitUpStatText}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className={`font-mono font-semibold tabular-nums ${pctTone(activeStock.pctChg)}`}>
                      ¥{activeStock.close.toFixed(2)} ({formatPct(activeStock.pctChg)})
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onNavigateToTerminal(activeStock.symbol)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <CandlestickChart className="h-3 w-3" aria-hidden="true" />
                    <span>K 线</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateToIntelligence(activeStock.symbol, 'factor-qa')}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Compass className="h-3 w-3" aria-hidden="true" />
                    <span>深研</span>
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {activeStock.evolutionSummary}
              </p>

              {/* 15D / 20D Historical DNA & Position Context */}
              {(activeStock.historyPatternLabel ||
                activeStock.twentyDayPctChg != null ||
                activeStock.limitUpCount15d != null) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  {activeStock.historyPatternLabel && (
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      历史股性：{activeStock.historyPatternLabel}
                    </span>
                  )}
                  <span className="font-mono tabular-nums">
                    近15日 {activeStock.limitUpCount15d ?? 0}涨 / {activeStock.brokenCount15d ?? 0}炸 /{' '}
                    {activeStock.limitDownCount15d ?? 0}跌
                  </span>
                  {activeStock.tenDayPctChg != null && (
                    <span className={`font-mono tabular-nums ${pctTone(activeStock.tenDayPctChg)}`}>
                      10日 {formatPct(activeStock.tenDayPctChg, 1)}
                    </span>
                  )}
                  {activeStock.twentyDayPctChg != null && (
                    <span className={`font-mono tabular-nums ${pctTone(activeStock.twentyDayPctChg)}`}>
                      20日 {formatPct(activeStock.twentyDayPctChg, 1)}
                    </span>
                  )}
                </div>
              )}

              {/* Institutional Participation, 20D Main Cost & Live Dragon-Tiger Seat Readout */}
              {(activeStock.dragonTiger ||
                activeStock.primeCost20d != null ||
                activeStock.orgParticipatePct != null) && (
                <div className="space-y-1 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums">
                    {activeStock.primeCost20d != null && activeStock.primeCost20d > 0 && (
                      <span>20日主力成本 ¥{activeStock.primeCost20d.toFixed(2)}</span>
                    )}
                    {activeStock.orgParticipatePct != null && (
                      <span>机构参与度 {activeStock.orgParticipatePct.toFixed(1)}%</span>
                    )}
                  </div>
                  {activeStock.dragonTiger && (
                    <div className="text-[11px]">
                      <span className="font-semibold text-sky-700 dark:text-sky-400">
                        龙虎榜 ({activeStock.dragonTiger.tradeDate})：
                      </span>
                      <span className={`font-mono tabular-nums ${pctTone(activeStock.dragonTiger.netAmountCny)}`}>
                        净额 {formatCnySigned(activeStock.dragonTiger.netAmountCny)}
                      </span>
                      {activeStock.dragonTiger.institutionNetCny !== null && (
                        <span className={`ml-2 font-mono tabular-nums ${pctTone(activeStock.dragonTiger.institutionNetCny)}`}>
                          机构 {formatCnySigned(activeStock.dragonTiger.institutionNetCny)}
                        </span>
                      )}
                      {activeStock.dragonTiger.northboundNetCny !== null && (
                        <span className={`ml-2 font-mono tabular-nums ${pctTone(activeStock.dragonTiger.northboundNetCny)}`}>
                          北向 {formatCnySigned(activeStock.dragonTiger.northboundNetCny)}
                        </span>
                      )}
                      {activeStock.dragonTiger.seatTags.length > 0 && (
                        <span className="ml-2 text-slate-500 dark:text-slate-400">
                          [{activeStock.dragonTiger.seatTags.join(' · ')}]
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 6-Dimension Interactive Radar */}
              <SixDimensionRadarSvg
                stock={activeStock}
                activeDimKey={activeDimKey}
                onSelectDim={setActiveDimKey}
              />

              {/* 6-Dimension Metric Breakdown Rows */}
              <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                {activeStock.dimensions.map((d) => {
                  const isActive = activeDimKey === d.key;
                  const pct = d.score ?? 0;
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => setActiveDimKey(d.key)}
                      className={`block w-full rounded-md px-2 py-1.5 text-left transition-colors ${
                        isActive
                          ? 'bg-sky-50/70 dark:bg-sky-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {d.label}
                          <span className="ml-2 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            {d.verdictLabel}
                          </span>
                        </span>
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                          {d.score !== null ? `${d.score}分` : 'UNAVAILABLE'}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            d.score === null
                              ? 'bg-slate-300 dark:bg-slate-600'
                              : pct >= 72
                                ? 'bg-rose-500'
                                : pct >= 48
                                  ? 'bg-sky-500'
                                  : 'bg-emerald-500'
                          }`}
                          style={{ width: `${d.score ?? 12}%` }}
                        />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums">{d.rawMetricDisplay}</span>
                        {isActive && <span>{d.detailNote}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* 5-Day Stock State Evolution Strip */}
              {activeStock.dailyTrajectory.length > 0 && (
                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    近 {activeStock.dailyTrajectory.length} 日个股状态演变轨迹
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                    {activeStock.dailyTrajectory.map((step) => (
                      <div
                        key={step.tradeDate}
                        className="rounded border border-slate-200/80 bg-slate-50/60 px-2 py-1.5 text-center dark:border-slate-800 dark:bg-slate-950/40"
                      >
                        <div className="font-mono text-[10px] text-slate-400">
                          {step.tradeDate.slice(5)}
                        </div>
                        <div
                          className={`mt-0.5 truncate text-[10px] font-semibold ${
                            step.wasLimitUp
                              ? 'text-rose-600 dark:text-rose-400'
                              : step.wasLimitDown
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : step.wasBroken
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {step.stepTag}
                        </div>
                        <div className={`font-mono text-[10px] tabular-nums ${pctTone(step.pctChg)}`}>
                          {step.pctChg !== null ? formatPct(step.pctChg, 1) : '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Risk Flags */}
              {activeStock.riskFlags.length > 0 && (
                <div className="rounded-md border border-amber-200/80 bg-amber-50/50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-300">
                  <span className="font-semibold">风险红灯：</span>
                  {activeStock.riskFlags.join(' · ')}
                </div>
              )}

              {/* Multi-Provider AI Per-Stock Verdict (if available) */}
              {activeStockAiVerdict ? (
                <div className="space-y-1.5 rounded-md border border-sky-200 bg-sky-50/40 p-3 text-xs dark:border-sky-900/60 dark:bg-sky-950/25">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sky-800 dark:text-sky-300">
                      {formatProviderBadgeLabel(latestAnalysis?.providerUsed, latestAnalysis?.modelUsed)} · {latestAnalysis?.modelUsed} 定性：{activeStockAiVerdict.roleClassification}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      成色 {activeStockAiVerdict.convictionScore}/100
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-200">
                    {activeStockAiVerdict.multiFactorReasoning}
                  </p>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="font-medium">资金与筹码：</span>
                    {activeStockAiVerdict.capitalAndChipVerdict}
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    <span className="font-medium">次日确认：</span>
                    {activeStockAiVerdict.nextSessionTrigger}
                  </div>
                  <div className="text-[11px] text-rose-700 dark:text-rose-400">
                    <span className="font-medium">证伪红线：</span>
                    {activeStockAiVerdict.falsificationRedLine}
                  </div>
                </div>
              ) : (
                <div className="border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  以上为客观六维资金/筹码/意愿初筛结果；点击顶部「深度周期切换研判」即可由 DeepSeek 或 MiniMax 套餐模型对该标的给出大白话成色定性与证伪红线。
                </div>
              )}
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">点击左侧任意标的查看六维资金筹码深度体检</div>
          )}
        </div>
      </section>

      {/* Subtle Real-Source Provenance Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span>{snapshot.coverageNote}</span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono">
          {snapshot.channelHealth.map((ch) => (
            <span
              key={ch.channel}
              className={
                ch.status === 'LIVE'
                  ? 'text-slate-600 dark:text-slate-300'
                  : 'text-amber-600 dark:text-amber-400'
              }
            >
              {ch.channel}: {ch.status === 'LIVE' ? ch.detail : 'UNAVAILABLE'}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
