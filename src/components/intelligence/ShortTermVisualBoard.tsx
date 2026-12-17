import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Filter,
  LineChart,
  Loader2,
  ShieldAlert,
  Target,
  XCircle,
} from 'lucide-react';
import type {
  ForecastEvidenceItem,
  ForecastEvidenceManifest,
  ForecastPipelineStep,
  SecondOrderTransmissionChain,
  ShortTermAiForecastPick,
  ShortTermCandidateStock,
  ShortTermRadarSnapshot,
} from '../../domain/types';

function formatDurationCompact(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatCnyShort(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  if (abs >= 1e8) return `${(val / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(val / 1e4).toFixed(0)}万`;
  return `${val.toFixed(0)}元`;
}

function categoryLabel(cat: ForecastEvidenceItem['category']): string {
  switch (cat) {
    case 'MARKET_STRUCTURE':
      return '全市场结构';
    case 'PRE_BREAKOUT_POOL':
      return '先手候选池';
    case 'TOP_LIST':
      return '龙虎榜席位';
    case 'FRESH_NEWS':
      return '7×24 快讯';
    case 'RECENT_ANNOUNCEMENT':
      return 'CNINFO 公告';
    default:
      return cat;
  }
}

function freshnessLabel(status: ForecastEvidenceItem['freshnessStatus']): string {
  if (status === 'FRESH_INCREMENTAL') return '新鲜增量';
  if (status === 'FILTERED_HINDSIGHT') return '已剔除·事后复盘';
  return '已剔除·过期信息';
}

// ============================================================================
// 1. RadarVisualAnalyticsStrip: Gauge + Mainline Bars + Interactive Quadrant Map
// ============================================================================

export interface RadarVisualAnalyticsStripProps {
  snapshot: ShortTermRadarSnapshot;
  onSelectSymbol: (symbol: string) => void;
  onInspectFactorDeepDive: (symbol: string) => void;
  onNavigateToTerminal?: (symbol: string) => void;
}

const SENTIMENT_ZONES = [
  {
    id: 0,
    range: '0–22',
    label: '冰点防守',
    start: 0,
    end: 22,
    strokeClass: 'stroke-sky-500/80 dark:stroke-sky-500/70',
    tactic: '亏钱效应极致释放，空仓/轻仓等待首板冰点试错与核心活口。',
  },
  {
    id: 1,
    range: '23–40',
    label: '试探修复',
    start: 23,
    end: 40,
    strokeClass: 'stroke-emerald-500/80 dark:stroke-emerald-500/70',
    tactic: '局部资金回流，优先聚焦新周期先手潜伏与高承接首板，忌追杂毛。',
  },
  {
    id: 2,
    range: '41–60',
    label: '震荡轮动',
    start: 41,
    end: 60,
    strokeClass: 'stroke-amber-400/85 dark:stroke-amber-500/75',
    tactic: '电风扇轮动特征明显，遵循买在分歧低吸、卖在一致冲高，控制单票仓位。',
  },
  {
    id: 3,
    range: '61–76',
    label: '主线聚焦',
    start: 61,
    end: 76,
    strokeClass: 'stroke-orange-500/85 dark:stroke-orange-500/80',
    tactic: '赚钱效应健康扩散，核心主线龙一与趋势中军具较高溢价，可顺势围绕主线博弈。',
  },
  {
    id: 4,
    range: '77–100',
    label: '高潮/过热',
    start: 77,
    end: 100,
    strokeClass: 'stroke-rose-500/90 dark:stroke-rose-500/85',
    tactic: '情绪一致性高潮，警惕次日强分歧与高位核按钮，去弱留强不盲目顶一字。',
  },
];

export const RadarVisualAnalyticsStrip: React.FC<RadarVisualAnalyticsStripProps> = ({
  snapshot,
  onSelectSymbol,
  onInspectFactorDeepDive,
  onNavigateToTerminal,
}) => {
  const sentiment = snapshot.sentiment;
  const score = Math.max(0, Math.min(100, sentiment.sentimentScore ?? 50));
  const currentZoneIdx = SENTIMENT_ZONES.findIndex((z) => score >= z.start && score <= z.end);
  const [selectedZoneIdx, setSelectedZoneIdx] = useState<number | null>(null);
  const activeZone =
    SENTIMENT_ZONES[selectedZoneIdx ?? (currentZoneIdx >= 0 ? currentZoneIdx : 2)];

  const [sectorSortBy, setSectorSortBy] = useState<'RESONANCE' | 'LIMIT_UP' | 'AVG_PCT'>('RESONANCE');
  const [scatterRoleFilter, setScatterRoleFilter] = useState<
    'ALL' | 'PRE_BREAKOUT' | 'MARKET_LEADER' | 'CAPACITY_CORE'
  >('ALL');
  const [hoveredScatterSymbol, setHoveredScatterSymbol] = useState<string | null>(null);

  // Build scatter points from preBreakout + leaders + capacityCores (deduped by symbol)
  const scatterNodes = useMemo(() => {
    const seen = new Set<string>();
    const combined: ShortTermCandidateStock[] = [];
    for (const group of [
      snapshot.preBreakoutCandidates,
      snapshot.leaders,
      snapshot.capacityCores,
    ]) {
      for (const item of group) {
        if (seen.has(item.symbol)) continue;
        seen.add(item.symbol);
        combined.push(item);
      }
    }
    const filtered =
      scatterRoleFilter === 'ALL'
        ? combined
        : combined.filter((s) =>
            scatterRoleFilter === 'PRE_BREAKOUT'
              ? s.role !== 'MARKET_LEADER' && s.role !== 'CAPACITY_CORE'
              : s.role === scatterRoleFilter,
          );
    return filtered.slice(0, 26);
  }, [snapshot, scatterRoleFilter]);

  const [selectedScatterSymbol, setSelectedScatterSymbol] = useState<string | null>(null);
  const activeScatterStock = useMemo(() => {
    if (scatterNodes.length === 0) return null;
    const target = hoveredScatterSymbol ?? selectedScatterSymbol;
    if (target) {
      const found = scatterNodes.find((s) => s.symbol === target);
      if (found) return found;
    }
    return scatterNodes[0] ?? null;
  }, [scatterNodes, hoveredScatterSymbol, selectedScatterSymbol]);

  // Semi-circle gauge needle math (center 110, 108; radius 78; 180deg -> 0deg)
  const gaugeAngleRad = Math.PI - (score / 100) * Math.PI;
  const needleX = 110 + Math.cos(gaugeAngleRad) * 62;
  const needleY = 108 - Math.sin(gaugeAngleRad) * 62;

  const arcSegment = (startPct: number, endPct: number, radius = 78): string => {
    const a1 = Math.PI - (startPct / 100) * Math.PI;
    const a2 = Math.PI - (endPct / 100) * Math.PI;
    const x1 = 110 + Math.cos(a1) * radius;
    const y1 = 108 - Math.sin(a1) * radius;
    const x2 = 110 + Math.cos(a2) * radius;
    const y2 = 108 - Math.sin(a2) * radius;
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius} ${radius} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };

  const topSectors = useMemo(() => {
    const sorted = [...snapshot.mainlineSectors].sort((a, b) => {
      if (sectorSortBy === 'LIMIT_UP') return b.limitUpCount - a.limitUpCount || b.resonanceScore - a.resonanceScore;
      if (sectorSortBy === 'AVG_PCT') return b.avgPctChg - a.avgPctChg;
      return b.resonanceScore - a.resonanceScore;
    });
    return sorted.slice(0, 7);
  }, [snapshot.mainlineSectors, sectorSortBy]);

  const maxSectorMetric = useMemo(() => {
    if (sectorSortBy === 'LIMIT_UP') return Math.max(1, ...topSectors.map((s) => s.limitUpCount));
    if (sectorSortBy === 'AVG_PCT') return Math.max(1, ...topSectors.map((s) => Math.abs(s.avgPctChg)));
    return Math.max(100, ...topSectors.map((s) => s.resonanceScore));
  }, [topSectors, sectorSortBy]);

  // Scatter coordinate scaling: X = volExpansion (0.6x..4.2x), Y = closePos (35%..100%)
  const chartW = 420;
  const chartH = 216;
  const padL = 38;
  const padR = 14;
  const padT = 20;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const xScale = (volRatio: number) => {
    const clamped = Math.max(0.6, Math.min(4.2, volRatio));
    return padL + ((clamped - 0.6) / (4.2 - 0.6)) * plotW;
  };
  const yScale = (closePosPct: number) => {
    const clamped = Math.max(35, Math.min(100, closePosPct));
    return padT + ((100 - clamped) / (100 - 35)) * plotH;
  };

  // Sweet-spot highlight box: vol >= 1.4x, closePos >= 75%
  const sweetX = xScale(1.4);
  const sweetW = padL + plotW - sweetX;
  const sweetY = yScale(100);
  const sweetH = yScale(75) - sweetY;

  return (
    <section
      aria-label="短线情绪温度与先手潜伏可视化看板"
      className="grid grid-cols-1 gap-4 lg:grid-cols-12"
    >
      {/* Card 1: Interactive 5-Zone Sentiment Temperature Gauge SVG */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 lg:col-span-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              情绪温度仪表盘
            </h3>
            <span className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
              {snapshot.tradeDate}
            </span>
          </div>

          <div className="mt-1 flex justify-center">
            <svg
              viewBox="0 0 220 126"
              className="w-full max-w-[220px] select-none"
              role="img"
              aria-label={`市场情绪温度 ${score} 分，处于${sentiment.cyclePhase}`}
            >
              {/* 5 Interactive Phase Arc Segments */}
              {SENTIMENT_ZONES.map((z) => {
                const isSelected = activeZone.id === z.id;
                return (
                  <path
                    key={z.id}
                    d={arcSegment(z.start, z.end)}
                    fill="none"
                    strokeWidth={isSelected ? 15 : 11}
                    className={`cursor-pointer transition-all ${z.strokeClass}`}
                    opacity={isSelected ? 1 : 0.6}
                    onClick={() => setSelectedZoneIdx(z.id)}
                  >
                    <title>{`${z.label} (${z.range}分)：${z.tactic}`}</title>
                  </path>
                );
              })}

              {/* Needle */}
              <line
                x1="110"
                y1="108"
                x2={needleX.toFixed(1)}
                y2={needleY.toFixed(1)}
                strokeWidth="2.5"
                strokeLinecap="round"
                className="stroke-slate-900 dark:stroke-slate-100"
              />
              <circle
                cx="110"
                cy="108"
                r="4.5"
                className="fill-slate-900 dark:fill-slate-100"
              />

              {/* Numeric Readout */}
              <text
                x="110"
                y="90"
                textAnchor="middle"
                className="fill-slate-900 font-mono text-[22px] font-bold dark:fill-slate-100"
              >
                {sentiment.sentimentScore !== null ? score : '—'}
              </text>
              <text
                x="24"
                y="122"
                textAnchor="middle"
                className="fill-slate-400 font-mono text-[9px]"
              >
                冰点 0
              </text>
              <text
                x="110"
                y="123"
                textAnchor="middle"
                className="fill-slate-700 text-[10px] font-semibold dark:fill-slate-300"
              >
                {sentiment.cyclePhase}
              </text>
              <text
                x="194"
                y="122"
                textAnchor="middle"
                className="fill-slate-400 font-mono text-[9px]"
              >
                100 主升
              </text>
            </svg>
          </div>

          {/* Clickable Zone Tactical Readout */}
          <div className="mt-1.5 rounded border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5 text-[10.5px] leading-snug text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200">
              <span>
                {activeZone.label} ({activeZone.range})
              </span>
              {activeZone.id === currentZoneIdx && (
                <span className="font-mono text-[9.5px] text-sky-700 dark:text-sky-400">当前区间</span>
              )}
            </div>
            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{activeZone.tactic}</p>
          </div>
        </div>

        {/* 3 Comparative Breadth Micro-Bars */}
        <div className="mt-2 space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          {[
            {
              label: '封板率',
              value: sentiment.sealRatePct,
              barClass: 'bg-rose-500 dark:bg-rose-400',
            },
            {
              label: '全市场上涨占比',
              value: sentiment.advanceRatioPct,
              barClass: 'bg-sky-600 dark:bg-sky-400',
            },
            {
              label: '连板晋级率',
              value: sentiment.promotionRatePct,
              barClass: 'bg-amber-500 dark:bg-amber-400',
            },
          ].map((m) => (
            <div key={m.label} className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-600 dark:text-slate-400">{m.label}</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                  {m.value !== null ? `${m.value.toFixed(1)}%` : '—'}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full ${m.barClass}`}
                  style={{ width: `${Math.max(0, Math.min(100, m.value ?? 0))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Card 2: Sortable Mainline Sector Capital Resonance Bar Chart */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              主线题材共振强度图谱
            </h3>
            <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-950">
              {(
                [
                  { id: 'RESONANCE', label: '共振分' },
                  { id: 'LIMIT_UP', label: '涨停数' },
                  { id: 'AVG_PCT', label: '均涨%' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSectorSortBy(s.id)}
                  className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                    sectorSortBy === s.id
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {topSectors.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-400">
              同步全市场行情后自动绘制主线板块共振柱图
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {topSectors.map((sec, idx) => {
                const metricVal =
                  sectorSortBy === 'LIMIT_UP'
                    ? sec.limitUpCount
                    : sectorSortBy === 'AVG_PCT'
                      ? Math.abs(sec.avgPctChg)
                      : sec.resonanceScore;
                const widthPct = Math.max(8, Math.min(100, (metricVal / maxSectorMetric) * 100));
                const isTop2 = idx < 2;
                return (
                  <button
                    key={sec.industry}
                    type="button"
                    disabled={!sec.topLeaderSymbol}
                    onClick={() => sec.topLeaderSymbol && onSelectSymbol(sec.topLeaderSymbol)}
                    className="group block w-full text-left disabled:cursor-default"
                  >
                    <div className="flex items-baseline justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-baseline gap-1.5">
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="truncate font-medium text-slate-800 group-hover:text-sky-700 dark:text-slate-200 dark:group-hover:text-sky-400">
                          {sec.industry}
                        </span>
                        {sec.topLeaderName && (
                          <span className="truncate text-[10px] text-slate-400">
                            · {sec.topLeaderName}
                          </span>
                        )}
                      </div>
                      <div className="shrink-0 font-mono text-[10px] tabular-nums">
                        <span className="font-semibold text-rose-600 dark:text-rose-400">
                          {sec.limitUpCount}停
                        </span>
                        <span className="mx-1 text-slate-300 dark:text-slate-700">|</span>
                        <span className="text-slate-700 dark:text-slate-300">
                          {sec.resonanceScore}分
                        </span>
                      </div>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-sm bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-sm transition-all ${
                            isTop2
                              ? 'bg-rose-500 dark:bg-rose-400'
                              : 'bg-sky-600/80 dark:bg-sky-500/80'
                          }`}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                      <span
                        className={`w-12 shrink-0 text-right font-mono text-[10px] tabular-nums ${
                          sec.avgPctChg > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : sec.avgPctChg < 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {sec.avgPctChg > 0 ? '+' : ''}
                        {sec.avgPctChg.toFixed(1)}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-3 border-t border-slate-100 pt-2 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
          点击任意行业立即切入该主线龙一；支持按共振分 / 涨停数 / 均涨动态重排
        </div>
      </div>

      {/* Card 3: Interactive Pre-Breakout Opportunity Quadrant Map SVG */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              先手潜伏与龙头量价象限图
            </h3>
            <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-950">
              {(
                [
                  { id: 'ALL', label: '全部' },
                  { id: 'PRE_BREAKOUT', label: '先手潜伏' },
                  { id: 'MARKET_LEADER', label: '真龙梯队' },
                  { id: 'CAPACITY_CORE', label: '趋势中军' },
                ] as const
              ).map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => setScatterRoleFilter(rf.id)}
                  className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                    scatterRoleFilter === rf.id
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>
          </div>

          {scatterNodes.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-400">
              当前角色筛选下暂无量价象限样本，可切换回「全部」查看。
            </div>
          ) : (
            <div className="mt-2">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full select-none"
                role="img"
                aria-label="放量倍数与收盘承接强度象限散点图，悬停预览、点击锁定节点"
                onMouseLeave={() => setHoveredScatterSymbol(null)}
              >
                {/* Sweet-spot Pre-Breakout Target Zone */}
                <rect
                  x={sweetX}
                  y={sweetY}
                  width={sweetW}
                  height={sweetH}
                  className="fill-sky-500/8 stroke-sky-500/30 dark:fill-sky-400/10 dark:stroke-sky-400/30"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <text
                  x={padL + plotW - 4}
                  y={sweetY + sweetH - 4}
                  textAnchor="end"
                  className="fill-sky-700/90 text-[8.5px] font-medium dark:fill-sky-300/90"
                >
                  先手蓄势黄金区 (放量≥1.4x · 承接≥75%)
                </text>

                {/* Gridlines */}
                {[50, 75, 100].map((yVal) => (
                  <g key={yVal}>
                    <line
                      x1={padL}
                      y1={yScale(yVal)}
                      x2={padL + plotW}
                      y2={yScale(yVal)}
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 5}
                      y={yScale(yVal) + 3}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[9px]"
                    >
                      {yVal}%
                    </text>
                  </g>
                ))}
                {[1.0, 2.0, 3.0, 4.0].map((xVal) => (
                  <g key={xVal}>
                    <line
                      x1={xScale(xVal)}
                      y1={padT}
                      x2={xScale(xVal)}
                      y2={padT + plotH}
                      className="stroke-slate-200/70 dark:stroke-slate-800/80"
                      strokeWidth="1"
                    />
                    <text
                      x={xScale(xVal)}
                      y={chartH - 10}
                      textAnchor="middle"
                      className="fill-slate-400 font-mono text-[9px]"
                    >
                      {xVal.toFixed(0)}x
                    </text>
                  </g>
                ))}

                {/* Active Node Crosshair */}
                {activeScatterStock && (() => {
                  const vf = activeScatterStock.volExpansionRatio ?? activeScatterStock.volumeRatio ?? 1.2;
                  const cp = Math.round(activeScatterStock.closePositionInRange * 100);
                  const ax = xScale(vf);
                  const ay = yScale(cp);
                  return (
                    <>
                      <line
                        x1={ax}
                        y1={padT}
                        x2={ax}
                        y2={padT + plotH}
                        stroke="#0284c7"
                        strokeWidth="0.9"
                        strokeDasharray="3 2"
                        opacity="0.65"
                      />
                      <line
                        x1={padL}
                        y1={ay}
                        x2={padL + plotW}
                        y2={ay}
                        stroke="#0284c7"
                        strokeWidth="0.9"
                        strokeDasharray="3 2"
                        opacity="0.65"
                      />
                    </>
                  );
                })()}

                {/* Axes labels */}
                <text
                  x={padL + plotW / 2}
                  y={chartH - 1}
                  textAnchor="middle"
                  className="fill-slate-400 text-[8.5px]"
                >
                  量能放大倍数 (相对前日)
                </text>

                {/* Stock Nodes */}
                {scatterNodes.map((node) => {
                  const volFactor = node.volExpansionRatio ?? node.volumeRatio ?? 1.2;
                  const closePosPct = Math.round(node.closePositionInRange * 100);
                  const cx = xScale(volFactor);
                  const cy = yScale(closePosPct);
                  const r = Math.max(
                    4.2,
                    Math.min(9.5, Math.log10(Math.max(1e7, node.turnoverCny)) * 1.4 - 7.2),
                  );
                  const isSelected = activeScatterStock?.symbol === node.symbol;
                  const fillClass =
                    node.role === 'MARKET_LEADER'
                      ? 'fill-rose-500/80 stroke-rose-700 dark:fill-rose-400/85 dark:stroke-rose-200'
                      : node.role === 'CAPACITY_CORE'
                        ? 'fill-amber-500/80 stroke-amber-700 dark:fill-amber-400/85 dark:stroke-amber-200'
                        : 'fill-sky-500/80 stroke-sky-700 dark:fill-sky-400/85 dark:stroke-sky-200';

                  return (
                    <g
                      key={node.symbol}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredScatterSymbol(node.symbol)}
                      onClick={() => setSelectedScatterSymbol(node.symbol)}
                    >
                      {isSelected && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={r + 3.5}
                          fill="none"
                          strokeWidth="1.5"
                          className="stroke-slate-900 dark:stroke-white"
                        />
                      )}
                      <circle cx={cx} cy={cy} r={r} strokeWidth="1" className={fillClass}>
                        <title>
                          {`${node.name} (${node.symbol}) · ${node.roleLabel} · 放量 ${volFactor.toFixed(2)}x · 收盘承接 ${closePosPct}% · 成交 ${formatCnyShort(node.turnoverCny)}`}
                        </title>
                      </circle>
                      {isSelected && (
                        <text
                          x={cx > chartW - 85 ? cx - r - 5 : cx + r + 5}
                          y={cy < padT + 14 ? cy + r + 11 : cy + 3}
                          textAnchor={cx > chartW - 85 ? 'end' : 'start'}
                          className="fill-slate-900 text-[9.5px] font-semibold dark:fill-slate-100"
                        >
                          {node.name}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Selected Node Interactive Detail Footer */}
        {activeScatterStock && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {activeScatterStock.name}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {activeScatterStock.symbol}
                </span>
                <span className="text-[10px] text-sky-700 dark:text-sky-400">
                  · {activeScatterStock.roleLabel}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-600 tabular-nums dark:text-slate-400">
                ¥{activeScatterStock.close.toFixed(2)} ·{' '}
                {activeScatterStock.pctChg > 0 ? '+' : ''}
                {activeScatterStock.pctChg.toFixed(2)}% · 放量{' '}
                {(activeScatterStock.volExpansionRatio ?? activeScatterStock.volumeRatio ?? 1).toFixed(2)}x ·
                承接 {Math.round(activeScatterStock.closePositionInRange * 100)}%
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onNavigateToTerminal && (
                <button
                  type="button"
                  onClick={() => onNavigateToTerminal(activeScatterStock.symbol)}
                  className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-[10px] font-medium text-sky-700 hover:underline dark:text-sky-400"
                >
                  <LineChart className="h-3 w-3" aria-hidden="true" />
                  看 K 线
                </button>
              )}
              <button
                type="button"
                onClick={() => onInspectFactorDeepDive(activeScatterStock.symbol)}
                className="inline-flex items-center gap-0.5 whitespace-nowrap font-mono text-[10px] font-medium text-slate-700 hover:underline dark:text-slate-300"
              >
                财报因子
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

// ============================================================================
// 2. ForecastPipelineStepper: Live SSE + Persisted 5-Stage Visual Execution Trace
// ============================================================================

export interface ForecastPipelineStepperProps {
  steps: ForecastPipelineStep[];
  liveRunning?: boolean;
  elapsedMs?: number | null;
  statusDetail?: string | null;
  compact?: boolean;
}

export const ForecastPipelineStepper: React.FC<ForecastPipelineStepperProps> = ({
  steps,
  liveRunning = false,
  elapsedMs = null,
  statusDetail = null,
  compact = false,
}) => {
  if (!steps || steps.length === 0) return null;

  const totalMeasuredMs = steps.reduce((acc, s) => acc + (s.durationMs ?? 0), 0);
  const doneCount = steps.filter((s) => s.status === 'DONE' || s.status === 'FILTERED').length;

  return (
    <div
      className={`rounded-lg border ${
        liveRunning
          ? 'border-sky-300 bg-sky-50/40 dark:border-sky-800/80 dark:bg-sky-950/20'
          : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/50'
      } ${compact ? 'p-3' : 'p-4'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {liveRunning ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600 dark:text-sky-400" aria-hidden="true" />
          ) : (
            <Clock className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          )}
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {liveRunning
              ? 'DeepSeek 实时前瞻推演流水线（SSE 实测进度）'
              : `推演执行过程回溯（${steps.length} 阶段实测链路）`}
          </span>
        </div>

        <div className="font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-400">
          {doneCount}/{steps.length} 阶段 · 耗时{' '}
          {formatDurationCompact(liveRunning && elapsedMs !== null ? elapsedMs : totalMeasuredMs)}
        </div>
      </div>

      {statusDetail && liveRunning && (
        <div className="mt-1.5 text-[11px] text-sky-800 dark:text-sky-300">{statusDetail}</div>
      )}

      {/* 5-Stage Horizontal Progress Grid */}
      <ol className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((step, idx) => {
          const isDone = step.status === 'DONE' || step.status === 'FILTERED';
          const isRunning = step.status === 'RUNNING';
          const isBlocked = step.status === 'BLOCKED';

          const cardStyle = isBlocked
            ? 'border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-950/30'
            : isRunning
              ? 'border-sky-400 bg-white dark:border-sky-600 dark:bg-slate-900'
              : isDone
                ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                : 'border-slate-200/70 bg-slate-100/50 opacity-65 dark:border-slate-800/70 dark:bg-slate-900/40';

          return (
            <li key={step.stepId} className={`rounded-md border p-2.5 ${cardStyle}`}>
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold">
                  {isBlocked ? (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                  ) : isRunning ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  ) : isDone ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  ) : (
                    <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-slate-300 text-[9px] text-slate-400 dark:border-slate-700">
                      {idx + 1}
                    </span>
                  )}
                  <span
                    className={
                      isBlocked
                        ? 'text-rose-700 dark:text-rose-300'
                        : isRunning
                          ? 'text-sky-700 dark:text-sky-300'
                          : isDone
                            ? 'text-slate-700 dark:text-slate-300'
                            : 'text-slate-400'
                    }
                  >
                    0{idx + 1}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                  {step.durationMs !== null ? formatDurationCompact(step.durationMs) : isRunning ? '运行中' : '等待'}
                </span>
              </div>

              <div className="mt-1.5 text-[11px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                {step.title}
              </div>

              {!compact && (
                <p className="mt-1 text-[10px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {step.summary}
                </p>
              )}

              {step.metrics.length > 0 && (
                <div className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1.5 font-mono text-[10px] text-slate-600 tabular-nums dark:border-slate-800 dark:text-slate-300">
                  {step.metrics.slice(0, compact ? 2 : 3).map((m, mIdx) => (
                    <div key={mIdx} className="truncate" title={m}>
                      {m}
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
};

// ============================================================================
// 3. EvidenceAuditPanel: What Was Analyzed vs Filtered (Anti-Hindsight Gate)
// ============================================================================

export interface EvidenceAuditPanelProps {
  manifest: ForecastEvidenceManifest;
  defaultOpen?: boolean;
  onSelectSymbol?: (symbol: string) => void;
}

export const EvidenceAuditPanel: React.FC<EvidenceAuditPanelProps> = ({
  manifest,
  defaultOpen = false,
  onSelectSymbol,
}) => {
  const [expanded, setExpanded] = useState(defaultOpen);
  const [activeTab, setActiveTab] = useState<'INCLUDED' | 'EXCLUDED'>('INCLUDED');

  const excludedTotal = manifest.filteredStaleCount + manifest.filteredHindsightCount;
  const totalDenominator = Math.max(1, manifest.includedCount + excludedTotal);

  const marketCount =
    manifest.categoryCounts.marketStructure +
    manifest.categoryCounts.preBreakoutCandidates +
    manifest.categoryCounts.topList;
  const newsCount = manifest.categoryCounts.freshNews;
  const annCount = manifest.categoryCounts.recentAnnouncements;

  const pctMarket = (marketCount / totalDenominator) * 100;
  const pctNews = (newsCount / totalDenominator) * 100;
  const pctAnn = (annCount / totalDenominator) * 100;
  const pctExcluded = (excludedTotal / totalDenominator) * 100;

  const visibleList = activeTab === 'INCLUDED' ? manifest.includedItems : manifest.excludedItems;

  return (
    <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              信息源透明审计 · 新鲜度门禁与防事后复盘过滤
            </span>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="whitespace-nowrap font-mono text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-400"
          >
            {expanded ? '收起信息明细' : `查看分析与剔除明细 (${manifest.totalScannedItems} 条)`}
          </button>
        </div>

        {/* Key Freshness Summary Line */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-400">
          <span>
            基准日 <strong className="text-slate-900 dark:text-slate-100">{manifest.tradeDate}</strong>
          </span>
          <span>·</span>
          <span>
            时效门禁：快讯 ≤{manifest.freshNewsWindowHours}h / 公告 ≤{manifest.freshAnnouncementWindowDays}日
          </span>
          <span>·</span>
          <span className="text-emerald-700 dark:text-emerald-400">
            纳入推演 {manifest.includedCount} 条
          </span>
          <span>·</span>
          <span className="text-rose-700 dark:text-rose-400">
            剔除过期 {manifest.filteredStaleCount} + 事后复盘 {manifest.filteredHindsightCount} 条
          </span>
        </div>

        {/* Stacked Proportional Bar */}
        <div
          className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          role="img"
          aria-label={`证据构成：量价结构 ${marketCount} 条，新鲜快讯 ${newsCount} 条，近7日公告 ${annCount} 条，已剔除过期与复盘 ${excludedTotal} 条`}
        >
          {pctMarket > 0 && (
            <div
              className="h-full bg-sky-600 dark:bg-sky-400"
              style={{ width: `${pctMarket}%` }}
              title={`盘面结构与先手候选：${marketCount} 条`}
            />
          )}
          {pctNews > 0 && (
            <div
              className="h-full bg-emerald-500 dark:bg-emerald-400"
              style={{ width: `${pctNews}%` }}
              title={`24h 内新鲜增量快讯：${newsCount} 条`}
            />
          )}
          {pctAnn > 0 && (
            <div
              className="h-full bg-amber-500 dark:bg-amber-400"
              style={{ width: `${pctAnn}%` }}
              title={`近 7 日最新公告：${annCount} 条`}
            />
          )}
          {pctExcluded > 0 && (
            <div
              className="h-full bg-rose-400/80 dark:bg-rose-500/75"
              style={{ width: `${pctExcluded}%` }}
              title={`已自动剔除（过期旧闻/事后复盘）：${excludedTotal} 条`}
            />
          )}
        </div>

        {/* Legend Row */}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-sky-600 dark:bg-sky-400" />
            量价/先手/龙虎榜 {marketCount}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-emerald-500 dark:bg-emerald-400" />
            24h 新鲜快讯 {newsCount}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-amber-500 dark:bg-amber-400" />
            近7日公告 {annCount}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-rose-400 dark:bg-rose-500" />
            已剔除过期/事后复盘 {excludedTotal}
          </span>
        </div>
      </div>

      {/* Expandable Interactive Evidence Audit List */}
      {expanded && (
        <div className="border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setActiveTab('INCLUDED')}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  activeTab === 'INCLUDED'
                    ? 'bg-slate-900 text-white dark:bg-sky-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                已纳入推演 ({manifest.includedItems.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('EXCLUDED')}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  activeTab === 'EXCLUDED'
                    ? 'bg-rose-700 text-white dark:bg-rose-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                已剔除过期与事后复盘 ({manifest.excludedItems.length})
              </button>
            </div>

            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              {activeTab === 'INCLUDED'
                ? '仅以下新鲜信号进入 DeepSeek 推理上下文'
                : '以下过时旧闻与“收评/涨停复盘”类事后内容已被硬过滤，未喂给模型'}
            </span>
          </div>

          <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {visibleList.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                {activeTab === 'INCLUDED'
                  ? '暂无已纳入的证据条目。'
                  : '本次扫描无过期旧闻或事后复盘被剔除，所有输入均满足实时新鲜度门禁。'}
              </div>
            ) : (
              visibleList.map((item) => (
                <div key={item.id} className="space-y-1 px-4 py-2.5 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-1.5">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {categoryLabel(item.category)}
                      </span>
                      <span>·</span>
                      <span>{item.source}</span>
                      <span>·</span>
                      <span>{item.timestamp}</span>
                      <span>·</span>
                      <span>{item.ageLabel}</span>
                    </div>
                    <span
                      className={
                        item.included
                          ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                          : 'font-semibold text-rose-700 dark:text-rose-400'
                      }
                    >
                      {freshnessLabel(item.freshnessStatus)}
                    </span>
                  </div>
                  <div className="font-medium leading-snug text-slate-900 dark:text-slate-100">
                    {item.title}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-400">
                    <span>判定：{item.reason}</span>
                    {onSelectSymbol && item.relatedSymbols && item.relatedSymbols.length > 0 && (
                      <div className="flex items-center gap-1.5 font-mono">
                        {item.relatedSymbols.slice(0, 3).map((sym) => (
                          <button
                            key={sym}
                            type="button"
                            onClick={() => onSelectSymbol(sym)}
                            className="text-sky-700 hover:underline dark:text-sky-400"
                          >
                            {sym}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 4. SecondOrderEdgeBoard: "比竞争者多走一步" Second-Order Transmission Graph
// ============================================================================

export interface SecondOrderEdgeBoardProps {
  chains: SecondOrderTransmissionChain[];
  onSelectSymbol?: (symbol: string) => void;
}

export const SecondOrderEdgeBoard: React.FC<SecondOrderEdgeBoardProps> = ({
  chains,
  onSelectSymbol,
}) => {
  if (!chains || chains.length === 0) return null;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
          <Target className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span>二阶预期差推演 · 比市场明牌多走一步</span>
        </div>
        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
          拒绝事后复盘 · 量化拥挤度 vs 先手优势
        </span>
      </div>

      <div className="space-y-2.5">
        {chains.map((chain, idx) => (
          <div
            key={`${chain.theme}-${idx}`}
            className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {chain.theme}
              </div>
              <span className="font-mono text-[10px] text-sky-700 dark:text-sky-400">
                领先窗口：{chain.timeWindow}
              </span>
            </div>

            {/* 2-Column Visual Flow: Consensus -> Second-Order Edge */}
            <div className="mt-2.5 grid grid-cols-1 items-stretch gap-2.5 md:grid-cols-11">
              <div className="rounded-md border border-slate-200/80 bg-white p-2.5 md:col-span-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  市场明牌共识（竞争者当前看到的）
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                  {chain.consensusView}
                </p>
              </div>

              <div className="hidden items-center justify-center md:col-span-1 md:flex">
                <ArrowRight className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              </div>

              <div className="rounded-md border border-sky-200 bg-sky-50/50 p-2.5 md:col-span-5 dark:border-sky-900/60 dark:bg-sky-950/30">
                <div className="text-[10px] font-semibold text-sky-800 dark:text-sky-300">
                  二阶前瞻传导（比竞争者多走一步）
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-900 dark:text-slate-100">
                  {chain.nextStepEdge}
                </p>
              </div>
            </div>

            {/* Dual Comparison Meters + Beneficiary Symbols */}
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-600 dark:text-slate-400">当前市场拥挤度（越低越具先手）</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      chain.crowdCongestionPct >= 75
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {chain.crowdCongestionPct}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      chain.crowdCongestionPct >= 75
                        ? 'bg-rose-500 dark:bg-rose-400'
                        : 'bg-amber-500 dark:bg-amber-400'
                    }`}
                    style={{ width: `${Math.max(4, Math.min(100, chain.crowdCongestionPct))}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-600 dark:text-slate-400">二阶先手优势与赔率信心</span>
                  <span className="font-mono font-semibold text-sky-700 tabular-nums dark:text-sky-400">
                    {chain.edgeConfidencePct}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-sky-600 dark:bg-sky-400"
                    style={{ width: `${Math.max(4, Math.min(100, chain.edgeConfidencePct))}%` }}
                  />
                </div>
              </div>
            </div>

            {chain.beneficiarySymbols.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2 font-mono text-[10px] dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">潜在二阶受益标的：</span>
                {chain.beneficiarySymbols.map((sym) =>
                  onSelectSymbol ? (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => onSelectSymbol(sym)}
                      className="font-medium text-sky-700 hover:underline dark:text-sky-400"
                    >
                      {sym}
                    </button>
                  ) : (
                    <span key={sym} className="text-slate-700 dark:text-slate-300">
                      {sym}
                    </span>
                  ),
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// ============================================================================
// 5. PickTacticalRuler: Calibrated Price Ruler SVG + Ahead-of-Crowd Scores
// ============================================================================

export interface PickTacticalRulerProps {
  pick: ShortTermAiForecastPick;
}

export const PickTacticalRuler: React.FC<PickTacticalRulerProps> = ({ pick }) => {
  const inv = pick.invalidationPrice ?? null;
  const close = pick.closePrice ?? null;
  const trig = pick.triggerPrice ?? null;
  const high = pick.expectedSwingHighRef ?? null;

  const hasRuler =
    inv !== null &&
    close !== null &&
    trig !== null &&
    high !== null &&
    inv > 0 &&
    high > inv;

  const rulerMin = hasRuler ? Math.min(inv, close) * 0.985 : 0;
  const rulerMax = hasRuler ? Math.max(high, trig, close) * 1.015 : 100;
  const toPct = (p: number) =>
    Math.max(2, Math.min(98, ((p - rulerMin) / Math.max(0.01, rulerMax - rulerMin)) * 100));

  const hasScores =
    (pick.aheadOfCrowdScore !== null && pick.aheadOfCrowdScore !== undefined) ||
    (pick.capitalResonanceScore !== null && pick.capitalResonanceScore !== undefined);

  return (
    <div className="mt-2 space-y-2">
      {/* Competitor Blind Spot Callout */}
      {pick.competitorBlindSpot && (
        <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-sky-900 dark:text-sky-200">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span>
            <span className="font-semibold">竞争者盲区（预期差）：</span>
            {pick.competitorBlindSpot}
            {pick.catalystFreshness ? `（${pick.catalystFreshness}）` : ''}
          </span>
        </div>
      )}

      {/* Calibrated Horizontal Price Tactical Ruler SVG */}
      {hasRuler && (
        <div className="rounded-md border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
            <span className="font-medium text-slate-600 dark:text-slate-400">
              实盘价位战术标尺（校准收盘价）
            </span>
            {pick.riskRewardRatio !== null && pick.riskRewardRatio !== undefined && (
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                预期盈亏比 {pick.riskRewardRatio.toFixed(2)} : 1
              </span>
            )}
          </div>

          <svg
            viewBox="0 0 400 44"
            className="mt-1.5 w-full"
            role="img"
            aria-label={`${pick.name} 战术价位标尺：止损 ¥${inv.toFixed(2)}，现价 ¥${close.toFixed(2)}，触发 ¥${trig.toFixed(2)}，博弈上沿 ¥${high.toFixed(2)}`}
          >
            {/* Base Track */}
            <rect
              x="8"
              y="18"
              width="384"
              height="6"
              rx="3"
              className="fill-slate-200 dark:fill-slate-800"
            />
            {/* Stop-loss to Close risk segment */}
            <rect
              x={8 + (toPct(inv) / 100) * 384}
              y="18"
              width={Math.max(2, ((toPct(close) - toPct(inv)) / 100) * 384)}
              height="6"
              className="fill-rose-400/80 dark:fill-rose-500/75"
            />
            {/* Trigger to Swing High reward segment */}
            <rect
              x={8 + (toPct(trig) / 100) * 384}
              y="18"
              width={Math.max(2, ((toPct(high) - toPct(trig)) / 100) * 384)}
              height="6"
              className="fill-emerald-500/80 dark:fill-emerald-400/80"
            />

            {/* Marker: Invalidation Stop */}
            <g>
              <line
                x1={8 + (toPct(inv) / 100) * 384}
                y1="13"
                x2={8 + (toPct(inv) / 100) * 384}
                y2="29"
                strokeWidth="2"
                className="stroke-rose-600 dark:stroke-rose-400"
              />
              <text
                x={Math.max(36, Math.min(364, 8 + (toPct(inv) / 100) * 384))}
                y="40"
                textAnchor="middle"
                className="fill-rose-700 font-mono text-[8.5px] font-semibold dark:fill-rose-400"
              >
                止损¥{inv.toFixed(2)}
              </text>
            </g>

            {/* Marker: Close Price */}
            <g>
              <circle
                cx={8 + (toPct(close) / 100) * 384}
                cy="21"
                r="4"
                className="fill-slate-900 dark:fill-white"
              />
              <text
                x={Math.max(36, Math.min(364, 8 + (toPct(close) / 100) * 384))}
                y="10"
                textAnchor="middle"
                className="fill-slate-800 font-mono text-[8.5px] font-semibold dark:fill-slate-200"
              >
                现¥{close.toFixed(2)}
              </text>
            </g>

            {/* Marker: Breakout Trigger */}
            <g>
              <line
                x1={8 + (toPct(trig) / 100) * 384}
                y1="14"
                x2={8 + (toPct(trig) / 100) * 384}
                y2="28"
                strokeWidth="2"
                className="stroke-sky-600 dark:stroke-sky-400"
              />
              <text
                x={Math.max(36, Math.min(364, 8 + (toPct(trig) / 100) * 384))}
                y="40"
                textAnchor="middle"
                className="fill-sky-700 font-mono text-[8.5px] font-semibold dark:fill-sky-400"
              >
                触发¥{trig.toFixed(2)}
              </text>
            </g>

            {/* Marker: Expected Swing High */}
            <g>
              <line
                x1={8 + (toPct(high) / 100) * 384}
                y1="14"
                x2={8 + (toPct(high) / 100) * 384}
                y2="28"
                strokeWidth="2"
                className="stroke-emerald-600 dark:stroke-emerald-400"
              />
              <text
                x={Math.max(36, Math.min(364, 8 + (toPct(high) / 100) * 384))}
                y="10"
                textAnchor="middle"
                className="fill-emerald-700 font-mono text-[8.5px] font-semibold dark:fill-emerald-400"
              >
                上沿¥{high.toFixed(2)}
              </text>
            </g>
          </svg>
        </div>
      )}

      {/* Dual Ahead-of-Crowd & Capital Resonance Micro-Bars */}
      {hasScores && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {pick.aheadOfCrowdScore !== null && pick.aheadOfCrowdScore !== undefined && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-500 dark:text-slate-400">领先市场先手度</span>
                <span className="font-mono font-semibold text-sky-700 tabular-nums dark:text-sky-400">
                  {pick.aheadOfCrowdScore}/100
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-sky-600 dark:bg-sky-400"
                  style={{ width: `${Math.max(5, Math.min(100, pick.aheadOfCrowdScore))}%` }}
                />
              </div>
            </div>
          )}

          {pick.capitalResonanceScore !== null && pick.capitalResonanceScore !== undefined && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-500 dark:text-slate-400">量价与主线资金共振度</span>
                <span className="font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                  {pick.capitalResonanceScore}/100
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-rose-500 dark:bg-rose-400"
                  style={{ width: `${Math.max(5, Math.min(100, pick.capitalResonanceScore))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
