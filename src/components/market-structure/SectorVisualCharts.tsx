import React, { useMemo, useState } from 'react';
import type {
  MarketSectorStructureSnapshot,
  SectorRegimeState,
  SectorStructureItem,
} from '../../domain/types';
import {
  computeSectorHeatmapTiles,
  type SectorHeatmapFilter,
  type SectorHeatmapMetric,
} from '../../core/chartAnalytics';

function formatSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function formatCnyShort(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e8) return `${(val / 1e8).toFixed(0)}亿`;
  return `${(val / 1e4).toFixed(0)}万`;
}

export interface SectorVisualChartsProps {
  snapshot: MarketSectorStructureSnapshot;
  selectedIndustry: string | null;
  activeRegimeFilter: SectorRegimeState | 'ALL';
  onSelectSector: (industry: string) => void;
  onSelectRegimeFilter: (state: SectorRegimeState | 'ALL') => void;
}

type QuadrantXMode = 'THREE_DAY' | 'ADVANCE_RATIO' | 'TURNOVER';
type QuadrantCatFilter = 'ALL' | 'LEADING_RISE' | 'LEADING_FALL';
type RightChartView = 'HEATMAP' | 'QUADRANT';

function getHeatmapTileTone(intensity: number, isActive: boolean): string {
  const ring = isActive ? 'ring-2 ring-sky-500 ring-offset-1 dark:ring-offset-slate-900' : '';
  if (intensity >= 0.65) {
    return `border-rose-400/80 bg-rose-600 text-white dark:border-rose-500 dark:bg-rose-600/90 ${ring}`;
  }
  if (intensity >= 0.25) {
    return `border-rose-300 bg-rose-500/85 text-white dark:border-rose-700 dark:bg-rose-700/80 ${ring}`;
  }
  if (intensity > 0.04) {
    return `border-rose-200 bg-rose-100 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-200 ${ring}`;
  }
  if (intensity <= -0.65) {
    return `border-emerald-400/80 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-600/90 ${ring}`;
  }
  if (intensity <= -0.25) {
    return `border-emerald-300 bg-emerald-500/85 text-white dark:border-emerald-700 dark:bg-emerald-700/80 ${ring}`;
  }
  if (intensity < -0.04) {
    return `border-emerald-200 bg-emerald-100 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-200 ${ring}`;
  }
  return `border-slate-200 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${ring}`;
}

export const SectorVisualCharts: React.FC<SectorVisualChartsProps> = ({
  snapshot,
  selectedIndustry,
  activeRegimeFilter,
  onSelectSector,
  onSelectRegimeFilter,
}) => {
  const [rightView, setRightView] = useState<RightChartView>('HEATMAP');
  const [heatmapMetric, setHeatmapMetric] = useState<SectorHeatmapMetric>('DAILY_CHG');
  const [heatmapFilter, setHeatmapFilter] = useState<SectorHeatmapFilter>('ALL');
  const [xAxisMode, setXAxisMode] = useState<QuadrantXMode>('THREE_DAY');
  const [catFilter, setCatFilter] = useState<QuadrantCatFilter>('ALL');
  const [hoveredIndustry, setHoveredIndustry] = useState<string | null>(null);

  const heatmapTiles = useMemo(
    () => computeSectorHeatmapTiles(snapshot.allSectors, heatmapMetric, heatmapFilter),
    [snapshot.allSectors, heatmapMetric, heatmapFilter],
  );

  const topRising = useMemo(() => snapshot.leadingSectors.slice(0, 10), [snapshot.leadingSectors]);
  const topFalling = useMemo(() => snapshot.laggingSectors.slice(0, 10), [snapshot.laggingSectors]);

  const maxAbsBarPct = useMemo(() => {
    const vals = [...topRising, ...topFalling].map((s) => Math.abs(s.avgPctChg));
    return Math.max(1.5, ...vals);
  }, [topRising, topFalling]);

  // Scatter plot points: top 40 most active + extreme sectors filtered by catFilter
  const scatterData = useMemo(() => {
    const seen = new Set<string>();
    const chosen: SectorStructureItem[] = [];
    const pools = [
      ...snapshot.leadingSectors.slice(0, 12),
      ...snapshot.laggingSectors.slice(0, 12),
      ...[...snapshot.allSectors]
        .sort((a, b) => b.totalTurnoverCny - a.totalTurnoverCny)
        .slice(0, 18),
    ];
    for (const s of pools) {
      if (seen.has(s.industry)) continue;
      if (catFilter !== 'ALL' && s.regimeCategory !== catFilter) continue;
      seen.add(s.industry);
      chosen.push(s);
    }
    if (selectedIndustry && !seen.has(selectedIndustry)) {
      const sel = snapshot.allSectors.find((s) => s.industry === selectedIndustry);
      if (sel && (catFilter === 'ALL' || sel.regimeCategory === catFilter)) chosen.push(sel);
    }

    const xs = chosen.map((s) => s.threeDayAvgPctChg ?? s.avgPctChg);
    const ys = chosen.map((s) => s.avgPctChg);
    const maxAbsX = Math.max(2.5, ...xs.map((v) => Math.abs(v))) * 1.12;
    const maxAbsY = Math.max(1.8, ...ys.map((v) => Math.abs(v))) * 1.15;
    const maxTurn = Math.max(1, ...chosen.map((s) => s.totalTurnoverCny));

    return { chosen, maxAbsX, maxAbsY, maxTurn };
  }, [snapshot.allSectors, snapshot.leadingSectors, snapshot.laggingSectors, selectedIndustry, catFilter]);

  const labelSet = useMemo(() => {
    const set = new Set<string>();
    for (const s of snapshot.leadingSectors.slice(0, 4)) set.add(s.industry);
    for (const s of snapshot.laggingSectors.slice(0, 4)) set.add(s.industry);
    if (selectedIndustry) set.add(selectedIndustry);
    if (hoveredIndustry) set.add(hoveredIndustry);
    return set;
  }, [snapshot.leadingSectors, snapshot.laggingSectors, selectedIndustry, hoveredIndustry]);

  const svgW = 540;
  const svgH = 290;
  const padL = 44;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const mapXForSector = (sec: SectorStructureItem): number => {
    if (xAxisMode === 'ADVANCE_RATIO') {
      const ratio = Math.max(0, Math.min(100, sec.advancingPct));
      return padL + (ratio / 100) * plotW;
    }
    if (xAxisMode === 'TURNOVER') {
      const ratio = Math.sqrt(Math.max(0, sec.totalTurnoverCny) / scatterData.maxTurn);
      return padL + ratio * plotW;
    }
    const xVal = sec.threeDayAvgPctChg ?? sec.avgPctChg;
    return padL + ((xVal + scatterData.maxAbsX) / (scatterData.maxAbsX * 2)) * plotW;
  };
  const mapY = (yVal: number) =>
    padT + ((scatterData.maxAbsY - yVal) / (scatterData.maxAbsY * 2)) * plotH;

  const zeroX =
    xAxisMode === 'ADVANCE_RATIO'
      ? padL + 0.5 * plotW
      : xAxisMode === 'TURNOVER'
        ? padL + 0.5 * plotW
        : padL + 0.5 * plotW;
  const zeroY = mapY(0);

  const inspectedSector = useMemo(() => {
    const targetName = hoveredIndustry ?? selectedIndustry;
    if (!targetName) return scatterData.chosen[0] ?? null;
    return (
      scatterData.chosen.find((s) => s.industry === targetName) ??
      snapshot.allSectors.find((s) => s.industry === targetName) ??
      scatterData.chosen[0] ??
      null
    );
  }, [hoveredIndustry, selectedIndustry, scatterData.chosen, snapshot.allSectors]);

  return (
    <section className="space-y-4">
      {/* Row 1: Bidirectional Top 10 Leading Rise vs Leading Fall + Sector Rotation Quadrant Scatter */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Bidirectional Top 10 Rise vs Fall */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 xl:col-span-6">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                领涨 Top 10 vs 领跌 Top 10 板块强弱对比
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                点击任意板块立即下钻查看该板块领涨股 / 领跌股及具体涨跌状态
              </p>
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              全行业 {snapshot.sectorCount} 个 · 涨{' '}
              <span className="text-rose-600 dark:text-rose-400">{snapshot.risingSectorCount}</span>
              {' / '}跌{' '}
              <span className="text-emerald-600 dark:text-emerald-400">
                {snapshot.fallingSectorCount}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Top 10 Rising */}
            <div>
              <div className="mb-2 flex items-center justify-between border-b border-slate-200 pb-1.5 text-[11px] font-semibold text-rose-700 dark:border-slate-800 dark:text-rose-400">
                <span>领涨板块 Top 10</span>
                <span>均涨 / 状态</span>
              </div>
              <div className="space-y-1.5">
                {topRising.map((sec) => {
                  const isSel = sec.industry === selectedIndustry;
                  const isHov = sec.industry === hoveredIndustry;
                  const barW = Math.min(100, Math.max(8, (Math.abs(sec.avgPctChg) / maxAbsBarPct) * 100));
                  return (
                    <button
                      key={sec.industry}
                      type="button"
                      onMouseEnter={() => setHoveredIndustry(sec.industry)}
                      onMouseLeave={() => setHoveredIndustry(null)}
                      onClick={() => onSelectSector(sec.industry)}
                      className={`group block w-full rounded-md border px-2 py-1.5 text-left transition-colors ${
                        isSel
                          ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/40'
                          : isHov
                            ? 'border-rose-300 bg-rose-50/50 dark:border-rose-800 dark:bg-rose-950/25'
                            : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {sec.industry}
                        </span>
                        <span className="shrink-0 font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                          {formatSignedPct(sec.avgPctChg)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-rose-500/85"
                            style={{ width: `${barW}%` }}
                          />
                        </div>
                        <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                          {sec.regimeState}
                        </span>
                      </div>
                    </button>
                  );
                })}
                {topRising.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">暂无领涨板块数据</div>
                )}
              </div>
            </div>

            {/* Top 10 Falling */}
            <div>
              <div className="mb-2 flex items-center justify-between border-b border-slate-200 pb-1.5 text-[11px] font-semibold text-emerald-700 dark:border-slate-800 dark:text-emerald-400">
                <span>领跌板块 Top 10</span>
                <span>均跌 / 状态</span>
              </div>
              <div className="space-y-1.5">
                {topFalling.map((sec) => {
                  const isSel = sec.industry === selectedIndustry;
                  const isHov = sec.industry === hoveredIndustry;
                  const barW = Math.min(100, Math.max(8, (Math.abs(sec.avgPctChg) / maxAbsBarPct) * 100));
                  return (
                    <button
                      key={sec.industry}
                      type="button"
                      onMouseEnter={() => setHoveredIndustry(sec.industry)}
                      onMouseLeave={() => setHoveredIndustry(null)}
                      onClick={() => onSelectSector(sec.industry)}
                      className={`group block w-full rounded-md border px-2 py-1.5 text-left transition-colors ${
                        isSel
                          ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/40'
                          : isHov
                            ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/25'
                            : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {sec.industry}
                        </span>
                        <span className="shrink-0 font-mono font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                          {formatSignedPct(sec.avgPctChg)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-emerald-500/85"
                            style={{ width: `${barW}%` }}
                          />
                        </div>
                        <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                          {sec.regimeState}
                        </span>
                      </div>
                    </button>
                  );
                })}
                {topFalling.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">暂无领跌板块数据</div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Interactive Sector Heatmap Grid OR Rotation Quadrant Scatter Plot */}
        <div
          data-testid="sector-heatmap-quadrant-card"
          className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 xl:col-span-6"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {rightView === 'HEATMAP'
                  ? '全行业板块热力方阵（悬停联动读数 · 点击下钻）'
                  : '板块轮动四象限散点图（可切 X 轴与方向筛选）'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {rightView === 'HEATMAP'
                  ? '色块深浅映射强弱度，大权重行业自动跨格呈现；与左侧领涨/领跌榜悬停联动'
                  : '气泡面积代表成交额，悬停预览领涨/领跌股，点击锁定右侧板块深拆'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
              {/* View Mode Switcher: Heatmap vs Quadrant */}
              <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setRightView('HEATMAP')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors ${
                    rightView === 'HEATMAP'
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  板块热力图
                </button>
                <button
                  type="button"
                  onClick={() => setRightView('QUADRANT')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors ${
                    rightView === 'QUADRANT'
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  四象限图
                </button>
              </div>

              {rightView === 'HEATMAP' ? (
                <>
                  <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                    {(
                      [
                        { id: 'DAILY_CHG', label: '当日涨跌' },
                        { id: 'THREE_DAY', label: '3日动量' },
                        { id: 'ADVANCE_RATIO', label: '上涨占比' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setHeatmapMetric(m.id)}
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          heatmapMetric === m.id
                            ? 'bg-sky-600 text-white'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                    {(
                      [
                        { id: 'ALL', label: '全部' },
                        { id: 'TOP20_TURNOVER', label: '成交Top20' },
                        { id: 'LEADING_RISE', label: '领涨' },
                        { id: 'LEADING_FALL', label: '领跌' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setHeatmapFilter(f.id)}
                        className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                          heatmapFilter === f.id
                            ? 'bg-slate-900 text-white dark:bg-sky-600'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                    {(
                      [
                        { id: 'THREE_DAY', label: '3日动量' },
                        { id: 'ADVANCE_RATIO', label: '上涨占比' },
                        { id: 'TURNOVER', label: '成交容量' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setXAxisMode(m.id)}
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          xAxisMode === m.id
                            ? 'bg-slate-900 text-white dark:bg-sky-600'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                    {(
                      [
                        { id: 'ALL', label: '全部' },
                        { id: 'LEADING_RISE', label: '领涨' },
                        { id: 'LEADING_FALL', label: '领跌' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCatFilter(f.id)}
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          catFilter === f.id
                            ? 'bg-slate-900 text-white dark:bg-sky-600'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {rightView === 'HEATMAP' ? (
            heatmapTiles.length > 0 ? (
              <div
                data-testid="sector-heatmap-grid"
                className="grid max-h-[435px] flex-1 content-start grid-cols-3 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-4"
                onMouseLeave={() => setHoveredIndustry(null)}
              >
                {heatmapTiles.map((tile) => {
                  const isAct = tile.industry === selectedIndustry || tile.industry === hoveredIndustry;
                  const metricDisplay =
                    heatmapMetric === 'ADVANCE_RATIO'
                      ? `涨比 ${tile.metricValue.toFixed(0)}%`
                      : formatSignedPct(tile.metricValue, 2);
                  return (
                    <button
                      key={tile.industry}
                      type="button"
                      onMouseEnter={() => setHoveredIndustry(tile.industry)}
                      onClick={() => onSelectSector(tile.industry)}
                      className={`flex flex-col justify-between rounded-md border p-2 text-left transition-all ${
                        tile.colSpan === 2 ? 'col-span-2' : 'col-span-1'
                      } ${getHeatmapTileTone(tile.intensity, isAct)}`}
                      title={`${tile.industry}｜${tile.regimeState}｜当日 ${formatSignedPct(tile.avgPctChg)}｜3日 ${formatSignedPct(tile.threeDayAvgPctChg)}｜上涨占比 ${tile.advancingPct.toFixed(0)}%｜成交 ${formatCnyShort(tile.totalTurnoverCny)}`}
                    >
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="truncate text-[11.5px] font-semibold leading-tight">
                          {tile.industry}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums">
                          {metricDisplay}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-1 font-mono text-[9.5px] opacity-85 tabular-nums">
                        <span className="truncate">{formatCnyShort(tile.totalTurnoverCny)}</span>
                        <span className="shrink-0">
                          {tile.limitUpCount > 0
                            ? `板${tile.limitUpCount}`
                            : `${tile.advancingPct.toFixed(0)}%涨`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
                当前筛选条件下无匹配板块
              </div>
            )
          ) : scatterData.chosen.length > 0 ? (
            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="h-auto w-full select-none"
                role="img"
                aria-label="A股板块轮动交互四象限散点图"
                onMouseLeave={() => setHoveredIndustry(null)}
              >
                {/* Quadrant background tints */}
                <rect
                  x={zeroX}
                  y={padT}
                  width={padL + plotW - zeroX}
                  height={zeroY - padT}
                  className="fill-rose-50/40 dark:fill-rose-950/15"
                />
                <rect
                  x={padL}
                  y={zeroY}
                  width={zeroX - padL}
                  height={padT + plotH - zeroY}
                  className="fill-emerald-50/40 dark:fill-emerald-950/15"
                />

                {/* Border frame */}
                <rect
                  x={padL}
                  y={padT}
                  width={plotW}
                  height={plotH}
                  fill="none"
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="1"
                />

                {/* Zero axes */}
                <line
                  x1={zeroX}
                  y1={padT}
                  x2={zeroX}
                  y2={padT + plotH}
                  className="stroke-slate-300 dark:stroke-slate-700"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <line
                  x1={padL}
                  y1={zeroY}
                  x2={padL + plotW}
                  y2={zeroY}
                  className="stroke-slate-300 dark:stroke-slate-700"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />

                {/* Quadrant labels */}
                <text
                  x={padL + plotW - 6}
                  y={padT + 14}
                  textAnchor="end"
                  className="fill-rose-600/80 text-[10px] font-medium dark:fill-rose-400/80"
                >
                  {xAxisMode === 'THREE_DAY'
                    ? '右上：主升加速区'
                    : xAxisMode === 'ADVANCE_RATIO'
                      ? '右上：普涨共振区'
                      : '右上：大容量主攻区'}
                </text>
                <text
                  x={padL + 6}
                  y={padT + 14}
                  textAnchor="start"
                  className="fill-amber-600/80 text-[10px] font-medium dark:fill-amber-400/80"
                >
                  {xAxisMode === 'THREE_DAY'
                    ? '左上：超跌反弹启动区'
                    : xAxisMode === 'ADVANCE_RATIO'
                      ? '左上：权重拉抬分化区'
                      : '左上：小盘轮动脉冲区'}
                </text>
                <text
                  x={padL + plotW - 6}
                  y={padT + plotH - 6}
                  textAnchor="end"
                  className="fill-amber-600/80 text-[10px] font-medium dark:fill-amber-400/80"
                >
                  {xAxisMode === 'THREE_DAY'
                    ? '右下：高位分歧退潮区'
                    : xAxisMode === 'ADVANCE_RATIO'
                      ? '右下：权重拖累指数区'
                      : '右下：放量派发杀跌区'}
                </text>
                <text
                  x={padL + 6}
                  y={padT + plotH - 6}
                  textAnchor="start"
                  className="fill-emerald-600/80 text-[10px] font-medium dark:fill-emerald-400/80"
                >
                  左下：持续杀跌寻底区
                </text>

                {/* Crosshair for hovered/inspected sector */}
                {inspectedSector && (
                  <>
                    <line
                      x1={mapXForSector(inspectedSector)}
                      y1={padT}
                      x2={mapXForSector(inspectedSector)}
                      y2={padT + plotH}
                      stroke="#0284c7"
                      strokeWidth="0.9"
                      strokeDasharray="3 2"
                      opacity="0.6"
                    />
                    <line
                      x1={padL}
                      y1={mapY(inspectedSector.avgPctChg)}
                      x2={padL + plotW}
                      y2={mapY(inspectedSector.avgPctChg)}
                      stroke="#0284c7"
                      strokeWidth="0.9"
                      strokeDasharray="3 2"
                      opacity="0.6"
                    />
                  </>
                )}

                {/* Bubbles */}
                {scatterData.chosen.map((sec) => {
                  const cx = mapXForSector(sec);
                  const cy = mapY(sec.avgPctChg);
                  const r = 4.5 + Math.sqrt(sec.totalTurnoverCny / scatterData.maxTurn) * 11;
                  const isSel = sec.industry === selectedIndustry;
                  const isHov = sec.industry === hoveredIndustry;
                  const fill =
                    sec.regimeCategory === 'LEADING_RISE'
                      ? '#e11d48'
                      : sec.regimeCategory === 'LEADING_FALL'
                        ? '#059669'
                        : '#64748b';
                  const showLabel = labelSet.has(sec.industry);

                  return (
                    <g
                      key={sec.industry}
                      onMouseEnter={() => setHoveredIndustry(sec.industry)}
                      onClick={() => onSelectSector(sec.industry)}
                      className="cursor-pointer"
                    >
                      <title>
                        {`${sec.industry}｜${
                          sec.aiDeliberation
                            ? `AI·${sec.aiDeliberation.aiRegimeState}`
                            : `初筛:${sec.regimeState}`
                        }｜当日 ${formatSignedPct(
                          sec.avgPctChg,
                        )}｜3日 ${formatSignedPct(sec.threeDayAvgPctChg)}｜上涨占比 ${sec.advancingPct.toFixed(0)}%｜成交 ${formatCnyShort(
                          sec.totalTurnoverCny,
                        )}`}
                      </title>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSel || isHov ? r + 2.5 : r}
                        fill={fill}
                        fillOpacity={isSel || isHov ? 0.92 : 0.45}
                        stroke={isSel || isHov ? '#0284c7' : fill}
                        strokeWidth={isSel || isHov ? 2.4 : 1}
                      />
                      {showLabel && (
                        <text
                          x={cx}
                          y={cy - r - 4}
                          textAnchor="middle"
                          className={`text-[10px] font-medium ${
                            isSel || isHov
                              ? 'fill-sky-700 font-semibold dark:fill-sky-300'
                              : 'fill-slate-700 dark:fill-slate-300'
                          }`}
                        >
                          {sec.industry}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Axis labels */}
                <text
                  x={padL + plotW / 2}
                  y={svgH - 8}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] dark:fill-slate-400"
                >
                  {xAxisMode === 'THREE_DAY'
                    ? '近 3 日板块平均涨跌幅 (%)'
                    : xAxisMode === 'ADVANCE_RATIO'
                      ? '板块内上涨个股占比 (0% ~ 100%)'
                      : '板块当日成交额容量（平方根刻度）'}
                </text>
                <text
                  x={12}
                  y={padT + plotH / 2}
                  textAnchor="middle"
                  transform={`rotate(-90 12 ${padT + plotH / 2})`}
                  className="fill-slate-500 text-[10px] dark:fill-slate-400"
                >
                  当日均涨 (%)
                </text>
              </svg>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
              当前筛选条件下无匹配板块
            </div>
          )}

          {/* Interactive Inspected Sector Readout Strip */}
          {inspectedSector && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {inspectedSector.industry}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {inspectedSector.aiDeliberation
                    ? `AI定性：${inspectedSector.aiDeliberation.aiRegimeState} [${inspectedSector.aiDeliberation.aiTierLevel}]`
                    : `初筛：${inspectedSector.regimeState}`}
                </span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  当日 {formatSignedPct(inspectedSector.avgPctChg)} · 3日{' '}
                  {formatSignedPct(inspectedSector.threeDayAvgPctChg)} · 涨比{' '}
                  {inspectedSector.advancingPct.toFixed(0)}% · 成交{' '}
                  {formatCnyShort(inspectedSector.totalTurnoverCny)}
                </span>
                {inspectedSector.topGainers[0] && (
                  <span className="text-rose-700 dark:text-rose-400">
                    领涨：{inspectedSector.topGainers[0].name} (
                    {formatSignedPct(inspectedSector.topGainers[0].pctChg, 1)})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onSelectSector(inspectedSector.industry)}
                className="shrink-0 whitespace-nowrap font-medium text-sky-700 hover:underline dark:text-sky-400"
              >
                深拆此板块 →
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: 12-State Regime Distribution Interactive Filter Strip + Capital Allocation Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              全板块领涨 / 震荡 / 领跌状态与资金占比分布（点击任意状态直达板块深拆筛选）
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              区分「主升普涨加速 / 龙头领涨分化 / 权重拉抬护盘」等领涨结构，与「恐慌放量杀跌 / 高位退潮核按钮 / 阴跌缩量失血」等领跌结构
            </p>
          </div>
          {activeRegimeFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => onSelectRegimeFilter('ALL')}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              清除状态筛选（当前：{activeRegimeFilter}）
            </button>
          )}
        </div>

        {/* Stacked Turnover Distribution Bar across Leading Rise / Neutral / Leading Fall */}
        {(() => {
          let riseTurn = 0;
          let neutralTurn = 0;
          let fallTurn = 0;
          let riseCnt = 0;
          let neutralCnt = 0;
          let fallCnt = 0;
          for (const item of snapshot.regimeStateSummary) {
            if (item.category === 'LEADING_RISE') {
              riseTurn += item.totalTurnoverCny;
              riseCnt += item.sectorCount;
            } else if (item.category === 'LEADING_FALL') {
              fallTurn += item.totalTurnoverCny;
              fallCnt += item.sectorCount;
            } else {
              neutralTurn += item.totalTurnoverCny;
              neutralCnt += item.sectorCount;
            }
          }
          const totalTurn = Math.max(1, riseTurn + neutralTurn + fallTurn);
          const risePct = (riseTurn / totalTurn) * 100;
          const neutralPct = (neutralTurn / totalTurn) * 100;
          const fallPct = (fallTurn / totalTurn) * 100;

          return (
            <div className="mb-3 rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                <span className="text-rose-700 dark:text-rose-400">
                  领涨类 {riseCnt} 行业 · 成交 {formatCnyShort(riseTurn)} ({risePct.toFixed(1)}%)
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  震荡轮动 {neutralCnt} 行业 · 成交 {formatCnyShort(neutralTurn)} ({neutralPct.toFixed(1)}%)
                </span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  领跌类 {fallCnt} 行业 · 成交 {formatCnyShort(fallTurn)} ({fallPct.toFixed(1)}%)
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div className="bg-rose-500/85" style={{ width: `${risePct}%` }} />
                <div className="bg-slate-400/75 dark:bg-slate-600" style={{ width: `${neutralPct}%` }} />
                <div className="bg-emerald-500/85" style={{ width: `${fallPct}%` }} />
              </div>
            </div>
          );
        })()}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {snapshot.regimeStateSummary.map((item) => {
            const isActive = activeRegimeFilter === item.state;
            const toneBorder =
              item.category === 'LEADING_RISE'
                ? isActive
                  ? 'border-rose-500 bg-rose-50/70 dark:border-rose-500 dark:bg-rose-950/35'
                  : 'border-slate-200 hover:border-rose-300 dark:border-slate-800 dark:hover:border-rose-800'
                : item.category === 'LEADING_FALL'
                  ? isActive
                    ? 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/35'
                    : 'border-slate-200 hover:border-emerald-300 dark:border-slate-800 dark:hover:border-emerald-800'
                  : isActive
                    ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/35'
                    : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700';

            const titleTone =
              item.category === 'LEADING_RISE'
                ? 'text-rose-700 dark:text-rose-400'
                : item.category === 'LEADING_FALL'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300';

            return (
              <button
                key={item.state}
                type="button"
                onClick={() =>
                  onSelectRegimeFilter(activeRegimeFilter === item.state ? 'ALL' : item.state)
                }
                className={`rounded-lg border p-2.5 text-left transition-colors ${toneBorder}`}
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span className={`truncate text-xs font-semibold ${titleTone}`}>
                    {item.state}
                  </span>
                  <span className="shrink-0 font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {item.sectorCount}
                  </span>
                </div>
                <div className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400">
                  {item.sampleSectors.length > 0 ? item.sampleSectors.join('、') : '—'}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                  成交 {formatCnyShort(item.totalTurnoverCny)}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
