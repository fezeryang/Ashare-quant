import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, LineChart, Minus } from 'lucide-react';
import type {
  BroadIndexRegimeTag,
  BroadIndexSnapshot,
  MarketSectorStructureSnapshot,
} from '../../domain/types';

function formatSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function formatCnyBillion(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e12) return `${(val / 1e12).toFixed(2)}万亿`;
  if (val >= 1e8) return `${(val / 1e8).toFixed(0)}亿`;
  return `${(val / 1e4).toFixed(0)}万`;
}

function pctToneClass(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return 'text-slate-500 dark:text-slate-400';
  }
  if (val > 0) return 'text-rose-600 dark:text-rose-400';
  if (val < 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-600 dark:text-slate-300';
}

function regimeTextClass(tag: BroadIndexRegimeTag): string {
  switch (tag) {
    case '放量主升':
      return 'text-rose-700 dark:text-rose-400';
    case '缩量反弹':
      return 'text-rose-600 dark:text-rose-300';
    case '放量破位杀跌':
      return 'text-emerald-700 dark:text-emerald-400';
    case '缩量阴跌磨底':
      return 'text-emerald-600 dark:text-emerald-300';
    case '高位震荡分歧':
    case '放量滞涨':
      return 'text-amber-700 dark:text-amber-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

const COMPARE_COLORS = [
  '#e11d48',
  '#0284c7',
  '#d97706',
  '#059669',
  '#7c3aed',
  '#0891b2',
  '#db2777',
  '#475569',
];

const IndexSparkline: React.FC<{ closes: number[]; changePct: number | null }> = ({
  closes,
  changePct,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!closes || closes.length < 2) {
    return (
      <div className="flex h-10 w-full items-center justify-center text-[10px] text-slate-400 dark:text-slate-600">
        暂无20日走势
      </div>
    );
  }
  const width = 156;
  const height = 34;
  const padY = 3;
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const coords = closes.map((val, idx) => ({
    x: (idx / (closes.length - 1)) * width,
    y: height - padY - ((val - min) / span) * (height - padY * 2),
    val,
  }));
  const points = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`);
  const first = closes[0];
  const last = closes[closes.length - 1];
  const isUp = changePct !== null ? changePct >= 0 : last >= first;
  const strokeColor = isUp ? '#e11d48' : '#059669';
  const fillPath = `M 0,${height} L ${points.join(' L ')} L ${width},${height} Z`;
  const activeCoord = hoverIdx !== null ? coords[hoverIdx] : null;
  const cumPct =
    activeCoord && first > 0 ? ((activeCoord.val - first) / first) * 100 : null;

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-9 w-full cursor-crosshair overflow-visible"
        role="img"
        aria-label="近20日指数交互走势折线"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0) return;
          const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const idx = Math.round(relX * (closes.length - 1));
          setHoverIdx(idx);
        }}
      >
        <path d={fillPath} fill={strokeColor} fillOpacity="0.08" />
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={points.join(' ')}
        />
        {activeCoord ? (
          <>
            <line
              x1={activeCoord.x}
              y1={0}
              x2={activeCoord.x}
              y2={height}
              stroke="#64748b"
              strokeWidth="0.9"
              strokeDasharray="2 2"
            />
            <circle cx={activeCoord.x} cy={activeCoord.y} r="3" fill={strokeColor} stroke="#fff" strokeWidth="1" />
          </>
        ) : (
          <circle
            cx={width}
            cy={coords[coords.length - 1].y}
            r="2.2"
            fill={strokeColor}
          />
        )}
      </svg>
      <div className="h-3.5 font-mono text-[9.5px] tabular-nums text-slate-500 dark:text-slate-400">
        {activeCoord && hoverIdx !== null ? (
          <span>
            D{hoverIdx + 1}/{closes.length} · {activeCoord.val.toFixed(2)}{' '}
            <span className={pctToneClass(cumPct)}>({formatSignedPct(cumPct, 1)})</span>
          </span>
        ) : (
          <span className="opacity-70">悬停查看近{closes.length}日点位与累计涨跌</span>
        )}
      </div>
    </div>
  );
};

export interface BroadMarketIndexStripProps {
  snapshot: MarketSectorStructureSnapshot;
  onSelectIndexSymbol?: (symbol: string) => void;
}

export const BroadMarketIndexStrip: React.FC<BroadMarketIndexStripProps> = ({
  snapshot,
  onSelectIndexSymbol,
}) => {
  const [viewMode, setViewMode] = useState<'CARDS' | 'COMPARE' | 'COMPACT'>('CARDS');
  const [hiddenCompareSymbols, setHiddenCompareSymbols] = useState<Record<string, boolean>>({});
  const [compareHoverIdx, setCompareHoverIdx] = useState<number | null>(null);
  const [selectedBucketId, setSelectedBucketId] = useState<string | null>(null);

  const { indices, styleDivergence, marketBreadth, returnDistribution } = snapshot;
  const maxBucketCount = Math.max(1, ...returnDistribution.map((b) => b.count));

  // Build normalized 20D relative-return series for 8-index comparison chart
  const compareModel = useMemo(() => {
    const valid = indices
      .map((idx, i) => ({
        symbol: idx.symbol,
        name: idx.name,
        color: COMPARE_COLORS[i % COMPARE_COLORS.length],
        closes: idx.sparklineCloses ?? [],
      }))
      .filter((s) => s.closes.length >= 2);

    const maxLen = valid.reduce((m, s) => Math.max(m, s.closes.length), 0);
    const activeSeries = valid
      .filter((s) => !hiddenCompareSymbols[s.symbol])
      .map((s) => {
        const base = s.closes[0] || 1;
        const pctSeries = s.closes.map((v) => ((v - base) / base) * 100);
        return { ...s, pctSeries };
      });

    const allVals = activeSeries.flatMap((s) => s.pctSeries);
    const minVal = allVals.length > 0 ? Math.min(-1, ...allVals) : -3;
    const maxVal = allVals.length > 0 ? Math.max(1, ...allVals) : 3;
    return { valid, activeSeries, maxLen, minVal, maxVal };
  }, [indices, hiddenCompareSymbols]);

  const bucketStats = useMemo(() => {
    const total = Math.max(
      1,
      returnDistribution.reduce((acc, b) => acc + b.count, 0),
    );
    let running = 0;
    return returnDistribution.map((b) => {
      const leftTailBefore = running;
      running += b.count;
      const rightTailIncl = total - leftTailBefore;
      return {
        ...b,
        cumLeftPct: (running / total) * 100,
        cumRightPct: (rightTailIncl / total) * 100,
      };
    });
  }, [returnDistribution]);

  const activeBucket =
    bucketStats.find((b) => b.id === selectedBucketId) ??
    bucketStats.find((b) => b.count === maxBucketCount) ??
    null;

  return (
    <section className="space-y-4">
      {/* 1. 8 Broad Indices Grid / Normalized 20D Comparison Chart / Compact Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              大盘核心宽基指数与量价状态
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              覆盖主板、双创、大中小盘与北证 8 大指数，支持单卡悬停读数与 20 日归一相对强弱同屏对比
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              全市场成交{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {formatCnyBillion(marketBreadth.totalTurnoverCny)}
              </span>
              {marketBreadth.turnoverDeltaPct !== null && (
                <span className={`ml-1.5 ${pctToneClass(marketBreadth.turnoverDeltaPct)}`}>
                  (较前日 {formatSignedPct(marketBreadth.turnoverDeltaPct, 1)})
                </span>
              )}
            </div>
            <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950">
              {(
                [
                  { id: 'CARDS', label: '8指数卡片' },
                  { id: 'COMPARE', label: '20日归一对比' },
                  { id: 'COMPACT', label: '精简条带' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  className={`whitespace-nowrap rounded px-2.5 py-1 font-medium transition-colors ${
                    viewMode === m.id
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {viewMode === 'COMPACT' ? (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {indices.map((idx) => (
              <button
                key={idx.symbol}
                type="button"
                onClick={() => onSelectIndexSymbol?.(idx.symbol)}
                className="rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-left transition-colors hover:border-sky-400 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="truncate text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                  {idx.name}
                </div>
                <div className={`font-mono text-xs font-semibold tabular-nums ${pctToneClass(idx.changePct)}`}>
                  {formatSignedPct(idx.changePct)}
                </div>
                <div className={`truncate text-[10px] ${regimeTextClass(idx.regimeTag)}`}>
                  {idx.regimeTag}
                </div>
              </button>
            ))}
          </div>
        ) : viewMode === 'COMPARE' ? (
          <div className="mt-3 space-y-3">
            {/* Interactive Series Toggle Checkboxes */}
            <div className="flex flex-wrap items-center gap-2">
              {compareModel.valid.map((s) => {
                const enabled = !hiddenCompareSymbols[s.symbol];
                const lastPct =
                  s.closes.length >= 2 && s.closes[0] > 0
                    ? ((s.closes[s.closes.length - 1] - s.closes[0]) / s.closes[0]) * 100
                    : null;
                return (
                  <button
                    key={s.symbol}
                    type="button"
                    onClick={() =>
                      setHiddenCompareSymbols((prev) => ({
                        ...prev,
                        [s.symbol]: !prev[s.symbol],
                      }))
                    }
                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                      enabled
                        ? 'border-slate-300 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100'
                        : 'border-slate-200 bg-slate-100/60 text-slate-400 line-through dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: enabled ? s.color : '#94a3b8' }}
                    />
                    <span>{s.name}</span>
                    <span className={`font-mono text-[10px] tabular-nums ${enabled ? pctToneClass(lastPct) : ''}`}>
                      {formatSignedPct(lastPct, 1)}
                    </span>
                  </button>
                );
              })}
            </div>

            {compareModel.activeSeries.length > 0 && compareModel.maxLen >= 2 ? (
              (() => {
                const svgW = 760;
                const svgH = 220;
                const padL = 46;
                const padR = 16;
                const padT = 16;
                const padB = 26;
                const plotW = svgW - padL - padR;
                const plotH = svgH - padT - padB;
                const span = Math.max(1, compareModel.maxVal - compareModel.minVal);
                const xFor = (i: number, len: number) =>
                  padL + (len <= 1 ? 0 : (i / (len - 1)) * plotW);
                const yFor = (val: number) =>
                  padT + ((compareModel.maxVal - val) / span) * plotH;
                const zeroY = yFor(0);
                const hoverX =
                  compareHoverIdx !== null
                    ? xFor(compareHoverIdx, compareModel.maxLen)
                    : null;

                return (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                        <LineChart className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                        <span>8 宽基近 {compareModel.maxLen} 日归一累计涨跌幅对比（起点=0%，悬停任意交易日横切比对）</span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {compareHoverIdx !== null
                          ? `第 ${compareHoverIdx + 1}/${compareModel.maxLen} 交易日横切读数`
                          : '点击上方指数标签可自由隐藏/显示曲线'}
                      </span>
                    </div>

                    <svg
                      viewBox={`0 0 ${svgW} ${svgH}`}
                      className="h-auto w-full cursor-crosshair select-none"
                      role="img"
                      aria-label="8大宽基指数20日归一化相对强弱交互折线图"
                      onMouseLeave={() => setCompareHoverIdx(null)}
                      onMouseMove={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        if (rect.width <= 0) return;
                        const svgMouseX = ((e.clientX - rect.left) / rect.width) * svgW;
                        const ratio = Math.max(0, Math.min(1, (svgMouseX - padL) / plotW));
                        setCompareHoverIdx(Math.round(ratio * (compareModel.maxLen - 1)));
                      }}
                    >
                      {/* Horizontal gridlines */}
                      {[compareModel.maxVal, 0, compareModel.minVal].map((tick, tIdx) => (
                        <g key={tIdx}>
                          <line
                            x1={padL}
                            y1={yFor(tick)}
                            x2={padL + plotW}
                            y2={yFor(tick)}
                            className={
                              tick === 0
                                ? 'stroke-slate-400 dark:stroke-slate-600'
                                : 'stroke-slate-200 dark:stroke-slate-800'
                            }
                            strokeDasharray={tick === 0 ? '4 2' : undefined}
                            strokeWidth="1"
                          />
                          <text
                            x={padL - 6}
                            y={yFor(tick) + 3}
                            textAnchor="end"
                            className="fill-slate-500 font-mono text-[9.5px] dark:fill-slate-400"
                          >
                            {tick > 0 ? '+' : ''}
                            {tick.toFixed(1)}%
                          </text>
                        </g>
                      ))}

                      {/* Zero line safety */}
                      {zeroY >= padT && zeroY <= padT + plotH && (
                        <line
                          x1={padL}
                          y1={zeroY}
                          x2={padL + plotW}
                          y2={zeroY}
                          className="stroke-slate-400/80 dark:stroke-slate-600"
                          strokeDasharray="3 3"
                          strokeWidth="1"
                        />
                      )}

                      {/* Polylines */}
                      {compareModel.activeSeries.map((s) => {
                        const pts = s.pctSeries
                          .map((v, idx) => `${xFor(idx, s.pctSeries.length).toFixed(1)},${yFor(v).toFixed(1)}`)
                          .join(' ');
                        const hoverPoint =
                          compareHoverIdx !== null && compareHoverIdx < s.pctSeries.length
                            ? {
                                x: xFor(compareHoverIdx, s.pctSeries.length),
                                y: yFor(s.pctSeries[compareHoverIdx]),
                              }
                            : null;
                        return (
                          <g key={s.symbol}>
                            <polyline
                              fill="none"
                              stroke={s.color}
                              strokeWidth="1.8"
                              strokeLinejoin="round"
                              strokeLinecap="round"
                              points={pts}
                            />
                            {hoverPoint && (
                              <circle
                                cx={hoverPoint.x}
                                cy={hoverPoint.y}
                                r="3.5"
                                fill={s.color}
                                stroke="#fff"
                                strokeWidth="1.2"
                              />
                            )}
                          </g>
                        );
                      })}

                      {/* Vertical crosshair */}
                      {hoverX !== null && (
                        <line
                          x1={hoverX}
                          y1={padT}
                          x2={hoverX}
                          y2={padT + plotH}
                          stroke="#0284c7"
                          strokeWidth="1"
                          strokeDasharray="3 2"
                        />
                      )}

                      {/* X labels */}
                      <text x={padL} y={svgH - 6} className="fill-slate-400 font-mono text-[9px]">
                        D1 (基准=0%)
                      </text>
                      <text
                        x={padL + plotW}
                        y={svgH - 6}
                        textAnchor="end"
                        className="fill-slate-400 font-mono text-[9px]"
                      >
                        D{compareModel.maxLen} ({snapshot.tradeDate})
                      </text>
                    </svg>

                    {/* Live Crosshair Readout Strip */}
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200/80 pt-2 font-mono text-[11px] tabular-nums dark:border-slate-800">
                      {compareModel.activeSeries.map((s) => {
                        const idxPos =
                          compareHoverIdx !== null
                            ? Math.min(compareHoverIdx, s.pctSeries.length - 1)
                            : s.pctSeries.length - 1;
                        const val = s.pctSeries[idxPos];
                        return (
                          <span key={s.symbol} className="inline-flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: s.color }}
                            />
                            <span className="font-sans text-slate-700 dark:text-slate-300">{s.name}</span>
                            <span className={`font-semibold ${pctToneClass(val)}`}>
                              {formatSignedPct(val, 2)}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="py-10 text-center text-xs text-slate-400">
                请至少保留 1 条指数曲线以展示 20 日相对强弱对比图。
              </div>
            )}
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {indices.map((idx: BroadIndexSnapshot) => {
              const isUp = (idx.changePct ?? 0) > 0;
              const isDown = (idx.changePct ?? 0) < 0;
              return (
                <div
                  key={idx.symbol}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/40 p-3 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {onSelectIndexSymbol ? (
                            <button
                              type="button"
                              onClick={() => onSelectIndexSymbol(idx.symbol)}
                              className="truncate text-xs font-semibold text-slate-900 hover:text-sky-600 dark:text-slate-100 dark:hover:text-sky-400"
                            >
                              {idx.name}
                            </button>
                          ) : (
                            <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {idx.name}
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                            {idx.symbol}
                          </span>
                        </div>
                        <div
                          className={`mt-0.5 text-[11px] font-medium ${regimeTextClass(idx.regimeTag)}`}
                        >
                          {idx.regimeTag}
                        </div>
                      </div>

                      <div className="text-right font-mono tabular-nums">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {idx.lastPrice !== null ? idx.lastPrice.toFixed(2) : '—'}
                        </div>
                        <div
                          className={`inline-flex items-center justify-end gap-0.5 text-xs font-semibold ${pctToneClass(idx.changePct)}`}
                        >
                          {isUp ? (
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          ) : isDown ? (
                            <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Minus className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{formatSignedPct(idx.changePct)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-2">
                      <IndexSparkline closes={idx.sparklineCloses} changePct={idx.changePct} />
                    </div>
                  </div>

                  <div className="mt-2 space-y-1 border-t border-slate-200/80 pt-2 dark:border-slate-800/80">
                    <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      <span>
                        5日{' '}
                        <span className={pctToneClass(idx.fiveDayPctChg)}>
                          {formatSignedPct(idx.fiveDayPctChg, 1)}
                        </span>
                      </span>
                      <span>
                        量比{' '}
                        <span className="text-slate-700 dark:text-slate-300">
                          {idx.volExpansionRatio !== null ? `${idx.volExpansionRatio.toFixed(2)}x` : '—'}
                        </span>
                      </span>
                      <span>
                        MA20{' '}
                        <span
                          className={
                            idx.aboveMa20 === true
                              ? 'text-rose-600 dark:text-rose-400'
                              : idx.aboveMa20 === false
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400'
                          }
                        >
                          {idx.aboveMa20 === true ? '上' : idx.aboveMa20 === false ? '下' : '—'}
                        </span>
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                      {idx.regimeNote}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Style Divergence & Interactive Whole-Market Return Distribution */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Style Scissor & Breadth Card */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                大小盘剪刀差与全市场赚钱效应
              </h3>
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {styleDivergence.indexVsBreadthStatus}
              </span>
            </div>

            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {styleDivergence.headlineVerdict}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {styleDivergence.detailNote}
            </p>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                沪深300 − 中证1000
              </div>
              <div
                className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${pctToneClass(
                  styleDivergence.largeVsSmallSpreadPct,
                )}`}
              >
                {formatSignedPct(styleDivergence.largeVsSmallSpreadPct)}
              </div>
              <div className="text-[10px] text-slate-400 dark:text-slate-500">
                正值偏大盘权重 · 负值偏中小盘
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                创业板指 − 上证指数
              </div>
              <div
                className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${pctToneClass(
                  styleDivergence.growthVsMainSpreadPct,
                )}`}
              >
                {formatSignedPct(styleDivergence.growthVsMainSpreadPct)}
              </div>
              <div className="text-[10px] text-slate-400 dark:text-slate-500">
                正值偏高弹成长 · 负值偏主板防御
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-2 border-t border-slate-200 pt-3 text-center font-mono tabular-nums dark:border-slate-800">
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">上涨家数</div>
              <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {marketBreadth.advancingCount}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">下跌家数</div>
              <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                {marketBreadth.decliningCount}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">非ST涨停 / 炸板</div>
              <div className="flex flex-wrap items-baseline gap-x-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                <span>
                  {marketBreadth.limitUpCount}
                  <span className="text-slate-400"> / </span>
                  <span className="text-amber-600 dark:text-amber-400">
                    {marketBreadth.brokenLimitUpCount}
                  </span>
                </span>
                {(marketBreadth.stLimitUpCount ?? 0) > 0 && (
                  <span className="whitespace-nowrap text-[10px] font-normal text-slate-400">
                    (+ST {marketBreadth.stLimitUpCount})
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">非ST跌停 / 大跌</div>
              <div className="flex flex-wrap items-baseline gap-x-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <span>
                  {marketBreadth.limitDownCount}
                  <span className="text-slate-400"> / </span>
                  {marketBreadth.bigDropCount}
                </span>
                {(marketBreadth.stLimitDownCount ?? 0) > 0 && (
                  <span className="whitespace-nowrap text-[10px] font-normal text-slate-400">
                    (+ST {marketBreadth.stLimitDownCount})
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Clickable 11-Bucket Whole-Market Return Distribution Histogram */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                全市场个股涨跌幅分布直方图（点击任意区间柱查看分位与占比）
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                真实覆盖{' '}
                <span className="font-mono font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                  {marketBreadth.universeCount}
                </span>{' '}
                只标的 · 中位数{' '}
                <span
                  className={`font-mono font-semibold tabular-nums ${pctToneClass(
                    marketBreadth.medianPctChg,
                  )}`}
                >
                  {formatSignedPct(marketBreadth.medianPctChg)}
                </span>{' '}
                · 上涨占比{' '}
                <span className="font-mono font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                  {marketBreadth.advanceRatioPct !== null
                    ? `${marketBreadth.advanceRatioPct.toFixed(1)}%`
                    : '—'}
                </span>
              </p>
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              涨超5% <span className="text-rose-600 dark:text-rose-400">{marketBreadth.bigRiseCount}</span>
              {' · '}
              跌超5% <span className="text-emerald-600 dark:text-emerald-400">{marketBreadth.bigDropCount}</span>
            </div>
          </div>

          {bucketStats.length > 0 ? (
            <>
              <div className="mt-3 flex h-36 items-end gap-1 pt-4">
                {bucketStats.map((bucket) => {
                  const heightPct = Math.max(4, Math.round((bucket.count / maxBucketCount) * 100));
                  const isSel = activeBucket?.id === bucket.id;
                  const barClass =
                    bucket.tone === 'up'
                      ? isSel
                        ? 'bg-rose-600 ring-2 ring-sky-500/80 dark:bg-rose-500'
                        : 'bg-rose-500/80 hover:bg-rose-500 dark:bg-rose-500/75'
                      : bucket.tone === 'down'
                        ? isSel
                          ? 'bg-emerald-600 ring-2 ring-sky-500/80 dark:bg-emerald-500'
                          : 'bg-emerald-500/80 hover:bg-emerald-500 dark:bg-emerald-500/75'
                        : isSel
                          ? 'bg-slate-600 ring-2 ring-sky-500/80 dark:bg-slate-500'
                          : 'bg-slate-400/80 hover:bg-slate-500 dark:bg-slate-600';
                  const countClass =
                    bucket.tone === 'up'
                      ? 'text-rose-700 dark:text-rose-400'
                      : bucket.tone === 'down'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-600 dark:text-slate-400';

                  return (
                    <button
                      key={bucket.id}
                      type="button"
                      onClick={() => setSelectedBucketId(bucket.id)}
                      className="flex h-full min-w-0 flex-1 flex-col items-center justify-end focus:outline-none"
                      title={`${bucket.label}: ${bucket.count}只 (${bucket.pctOfUniverse.toFixed(1)}%)`}
                    >
                      <span className={`mb-1 font-mono text-[10px] font-semibold tabular-nums ${countClass}`}>
                        {bucket.count}
                      </span>
                      <div className="flex w-full flex-1 items-end">
                        <div
                          className={`w-full rounded-t transition-all ${barClass}`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                      <span
                        className={`mt-1.5 w-full truncate text-center font-mono text-[9px] ${
                          isSel
                            ? 'font-bold text-sky-700 dark:text-sky-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {bucket.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeBucket && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    选中区间 <strong className="text-slate-900 dark:text-slate-100">{activeBucket.label}</strong>：
                    <strong className="ml-1 text-slate-900 dark:text-slate-100">{activeBucket.count}</strong> 只（占全市场{' '}
                    <strong>{activeBucket.pctOfUniverse.toFixed(1)}%</strong>）
                  </div>
                  <div className="font-mono text-[10.5px] tabular-nums text-slate-500 dark:text-slate-400">
                    左尾累计 ≤此档 {activeBucket.cumLeftPct.toFixed(1)}% · 右尾累计 ≥此档 {activeBucket.cumRightPct.toFixed(1)}%
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="mt-4 flex h-36 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
              点击上方「同步大盘与全板块」拉取最新全市场个股涨跌分布
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
