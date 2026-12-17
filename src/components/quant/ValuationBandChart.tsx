import React, { useMemo, useState } from 'react';
import type { DailyBar, FinancialStatementRecord } from '../../domain/types';
import {
  computePitValuationBandSeries,
  sliceSeriesByZoom,
  type ChartZoomPreset,
  type DcfCorridorRef,
} from '../../core/chartAnalytics';

export interface ValuationBandChartProps {
  symbol: string;
  secName?: string;
  bars: DailyBar[];
  statements: FinancialStatementRecord[];
  sharesOutstanding: number | null;
  dcfCorridor?: DcfCorridorRef | null;
  previewDcfScenario?: {
    waccPct: number;
    terminalGrowthPct: number;
    intrinsicValuePerShareCny: number;
    upsidePct: number | null;
  } | null;
  hoveredReportDate: string | null;
  onHoverReportDate?: (reportDate: string | null) => void;
}

type ChartMode = 'VALUATION_BAND' | 'FINANCIAL_TREND';
type LowerMetric = 'PE' | 'PB';
type PeriodZoom = '4P' | '8P' | 'ALL';

function fmtBn(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '--';
  return `${(v / 1e8).toFixed(2)}亿`;
}

export const ValuationBandChart: React.FC<ValuationBandChartProps> = ({
  symbol,
  secName,
  bars,
  statements,
  sharesOutstanding,
  dcfCorridor,
  previewDcfScenario,
  hoveredReportDate,
  onHoverReportDate,
}) => {
  const [mode, setMode] = useState<ChartMode>('VALUATION_BAND');
  const [zoomPreset, setZoomPreset] = useState<ChartZoomPreset>('ALL');
  const [lowerMetric, setLowerMetric] = useState<LowerMetric>('PE');
  const [periodZoom, setPeriodZoom] = useState<PeriodZoom>('8P');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const bandResult = useMemo(
    () => computePitValuationBandSeries(bars, statements, sharesOutstanding, dcfCorridor),
    [bars, statements, sharesOutstanding, dcfCorridor],
  );

  const visibleBandPoints = useMemo(
    () => sliceSeriesByZoom(bandResult.points, zoomPreset),
    [bandResult.points, zoomPreset],
  );

  const chronologicalStatements = useMemo(() => {
    const asc = [...statements].sort((a, b) => a.reportDate.localeCompare(b.reportDate));
    if (periodZoom === '4P') return asc.slice(-4);
    if (periodZoom === '8P') return asc.slice(-8);
    return asc;
  }, [statements, periodZoom]);

  const activeBandPoint = useMemo(() => {
    if (visibleBandPoints.length === 0) return null;
    if (hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < visibleBandPoints.length) {
      return visibleBandPoints[hoveredIdx];
    }
    return visibleBandPoints[visibleBandPoints.length - 1];
  }, [visibleBandPoints, hoveredIdx]);

  const activeFinStmt = useMemo(() => {
    if (chronologicalStatements.length === 0) return null;
    if (hoveredReportDate) {
      const matched = chronologicalStatements.find((s) => s.reportDate === hoveredReportDate);
      if (matched) return matched;
    }
    if (hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < chronologicalStatements.length) {
      return chronologicalStatements[hoveredIdx];
    }
    return chronologicalStatements[chronologicalStatements.length - 1];
  }, [chronologicalStatements, hoveredIdx, hoveredReportDate]);

  // SVG Layout geometry (dual aligned upper + lower panes sharing exact X scale)
  const svgW = 860;
  const padL = 56;
  const padR = 24;
  const innerW = svgW - padL - padR;

  const upperTop = 18;
  const upperH = 190;
  const gapY = 26;
  const lowerTop = upperTop + upperH + gapY;
  const lowerH = 104;
  const svgH = lowerTop + lowerH + 26;

  // Render Mode 1: Price vs PIT Valuation Band + DCF Corridor (aligned with lower PE/PB curve)
  const renderValuationBandSvg = () => {
    if (visibleBandPoints.length < 2) {
      return (
        <div className="flex h-64 items-center justify-center rounded-md border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          本地尚无 {symbol} 的复权历史日线，切换至「行情终端」同步行情或切换到「三表财务趋势」视图查看财报周期趋势。
        </div>
      );
    }

    const priceValues: number[] = [];
    for (const p of visibleBandPoints) {
      priceValues.push(p.close);
      if (p.peLowBandPrice !== null) priceValues.push(p.peLowBandPrice);
      if (p.peHighBandPrice !== null) priceValues.push(p.peHighBandPrice);
    }
    if (dcfCorridor?.lowPrice) priceValues.push(dcfCorridor.lowPrice);
    if (dcfCorridor?.basePrice) priceValues.push(dcfCorridor.basePrice);
    if (dcfCorridor?.highPrice) priceValues.push(dcfCorridor.highPrice);
    if (previewDcfScenario?.intrinsicValuePerShareCny) {
      priceValues.push(previewDcfScenario.intrinsicValuePerShareCny);
    }

    const minP = Math.max(0.01, Math.min(...priceValues) * 0.94);
    const maxP = Math.max(...priceValues) * 1.06;
    const spanP = Math.max(0.1, maxP - minP);

    const toX = (idx: number) =>
      padL + (idx / Math.max(1, visibleBandPoints.length - 1)) * innerW;
    const toUpperY = (val: number) => upperTop + upperH - ((val - minP) / spanP) * upperH;

    // Build close price path
    const closePath = visibleBandPoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toUpperY(p.close).toFixed(1)}`)
      .join(' ');

    // Build PE ±1σ band polygon & mid line when available
    const peBandPoints = visibleBandPoints
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => p.peLowBandPrice !== null && p.peHighBandPrice !== null && p.peMidBandPrice !== null);

    let peAreaPath = '';
    let peMidPath = '';
    if (peBandPoints.length >= 2) {
      const upperEdge = peBandPoints
        .map(({ p, idx }, i) => `${i === 0 ? 'M' : 'L'}${toX(idx).toFixed(1)},${toUpperY(p.peHighBandPrice!).toFixed(1)}`)
        .join(' ');
      const lowerEdge = [...peBandPoints]
        .reverse()
        .map(({ p, idx }) => `L${toX(idx).toFixed(1)},${toUpperY(p.peLowBandPrice!).toFixed(1)}`)
        .join(' ');
      peAreaPath = `${upperEdge} ${lowerEdge} Z`;
      peMidPath = peBandPoints
        .map(({ p, idx }, i) => `${i === 0 ? 'M' : 'L'}${toX(idx).toFixed(1)},${toUpperY(p.peMidBandPrice!).toFixed(1)}`)
        .join(' ');
    }

    // Lower pane: Implied PE or PB curve aligned on exact same X axis
    const lowerSeries = visibleBandPoints.map((p) =>
      lowerMetric === 'PE' ? p.impliedPe : p.impliedPb,
    );
    const validLower = lowerSeries.filter((v): v is number => v !== null);
    const stats = lowerMetric === 'PE' ? bandResult.peStats : bandResult.pbStats;
    const minL = validLower.length > 0 ? Math.max(0, Math.min(...validLower) * 0.88) : 0;
    const maxL = validLower.length > 0 ? Math.max(...validLower) * 1.12 : 10;
    const spanL = Math.max(0.5, maxL - minL);
    const toLowerY = (val: number) => lowerTop + lowerH - ((val - minL) / spanL) * lowerH;

    const lowerSegments: string[] = [];
    let currentSeg = '';
    lowerSeries.forEach((v, idx) => {
      if (v === null) {
        if (currentSeg) {
          lowerSegments.push(currentSeg);
          currentSeg = '';
        }
        return;
      }
      currentSeg += `${currentSeg ? ' L' : 'M'}${toX(idx).toFixed(1)},${toLowerY(v).toFixed(1)}`;
    });
    if (currentSeg) lowerSegments.push(currentSeg);

    const upperTicks = [minP, (minP + maxP) / 2, maxP];
    const lowerTicks = validLower.length > 0 ? [minL, (minL + maxL) / 2, maxL] : [];
    const activeIndex =
      hoveredIdx !== null && hoveredIdx < visibleBandPoints.length
        ? hoveredIdx
        : visibleBandPoints.length - 1;
    const activePt = visibleBandPoints[activeIndex];
    const activeLowerVal = lowerSeries[activeIndex];

    const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const relX = ((e.clientX - rect.left) / rect.width) * svgW;
      const clamped = Math.max(padL, Math.min(padL + innerW, relX));
      const ratio = (clamped - padL) / innerW;
      const idx = Math.round(ratio * (visibleBandPoints.length - 1));
      setHoveredIdx(idx);
      const pt = visibleBandPoints[idx];
      onHoverReportDate?.(pt?.reportDate ?? null);
    };

    const handlePointerLeave = () => {
      setHoveredIdx(null);
      onHoverReportDate?.(null);
    };

    return (
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full select-none overflow-visible"
        role="img"
        aria-label={`${symbol} 股价与 PIT 估值带联动图表`}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
      >
        {/* Upper Pane Frame & Grid */}
        {upperTicks.map((t, idx) => {
          const y = toUpperY(t);
          return (
            <g key={`ut-${idx}`}>
              <line
                x1={padL}
                y1={y}
                x2={padL + innerW}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
              >
                ¥{t.toFixed(1)}
              </text>
            </g>
          );
        })}

        {/* DCF 5x5 Sensitivity Corridor Band */}
        {dcfCorridor?.lowPrice && dcfCorridor?.highPrice && (
          <rect
            x={padL}
            y={Math.min(toUpperY(dcfCorridor.highPrice), toUpperY(dcfCorridor.lowPrice))}
            width={innerW}
            height={Math.max(
              2,
              Math.abs(toUpperY(dcfCorridor.lowPrice) - toUpperY(dcfCorridor.highPrice)),
            )}
            className="fill-emerald-500/10 dark:fill-emerald-400/10"
          />
        )}
        {dcfCorridor?.basePrice && (
          <g>
            <line
              x1={padL}
              y1={toUpperY(dcfCorridor.basePrice)}
              x2={padL + innerW}
              y2={toUpperY(dcfCorridor.basePrice)}
              stroke="#059669"
              strokeWidth={1.3}
              strokeDasharray="5 4"
            />
            <text
              x={padL + innerW - 4}
              y={toUpperY(dcfCorridor.basePrice) - 4}
              textAnchor="end"
              className="fill-emerald-700 font-mono text-[10px] font-medium dark:fill-emerald-400"
            >
              DCF基准 ¥{dcfCorridor.basePrice.toFixed(2)}
            </text>
          </g>
        )}

        {/* Live Hovered DCF 5x5 Matrix Cell Preview Marker */}
        {previewDcfScenario && (
          <g>
            <line
              x1={padL}
              y1={toUpperY(previewDcfScenario.intrinsicValuePerShareCny)}
              x2={padL + innerW}
              y2={toUpperY(previewDcfScenario.intrinsicValuePerShareCny)}
              stroke="#d97706"
              strokeWidth={1.7}
              strokeDasharray="3 2"
            />
            <text
              x={padL + 6}
              y={Math.max(upperTop + 12, toUpperY(previewDcfScenario.intrinsicValuePerShareCny) - 4)}
              textAnchor="start"
              className="fill-amber-700 font-mono text-[10px] font-semibold dark:fill-amber-400"
            >
              情景预览(WACC {previewDcfScenario.waccPct.toFixed(1)}%/g {previewDcfScenario.terminalGrowthPct.toFixed(1)}%): ¥
              {previewDcfScenario.intrinsicValuePerShareCny.toFixed(2)}
            </text>
          </g>
        )}

        {/* PIT Historical PE ±1σ Corridor */}
        {peAreaPath && (
          <path d={peAreaPath} className="fill-sky-500/12 dark:fill-sky-400/14" />
        )}
        {peMidPath && (
          <path
            d={peMidPath}
            fill="none"
            stroke="#0284c7"
            strokeWidth={1.2}
            strokeDasharray="4 3"
            opacity={0.75}
          />
        )}

        {/* Close Price Line */}
        <path
          d={closePath}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          className="text-slate-900 dark:text-slate-100"
        />

        {/* Lower Pane Separator & Title */}
        <text
          x={padL}
          y={lowerTop - 8}
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {lowerMetric === 'PE'
            ? `PIT 隐含市盈率 PE 走势${stats ? `（均值 ${stats.mean.toFixed(1)}x · 当前分位 ${stats.percentile.toFixed(0)}%）` : '（当前窗口无足够披露盈利样本）'}`
            : `PIT 隐含市净率 PB 走势${stats ? `（均值 ${stats.mean.toFixed(2)}x · 当前分位 ${stats.percentile.toFixed(0)}%）` : '（当前窗口无足够披露净资产样本）'}`}
        </text>
        <rect
          x={padL}
          y={lowerTop}
          width={innerW}
          height={lowerH}
          fill="none"
          className="stroke-slate-200 dark:stroke-slate-800"
          strokeWidth={1}
        />

        {lowerTicks.map((t, idx) => {
          const y = toLowerY(t);
          return (
            <g key={`lt-${idx}`}>
              <line
                x1={padL}
                y1={y}
                x2={padL + innerW}
                y2={y}
                stroke="currentColor"
                className="text-slate-200/80 dark:text-slate-800/80"
                strokeDasharray="2 3"
              />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
              >
                {t.toFixed(1)}x
              </text>
            </g>
          );
        })}

        {stats && (
          <line
            x1={padL}
            y1={toLowerY(stats.mean)}
            x2={padL + innerW}
            y2={toLowerY(stats.mean)}
            stroke="#0284c7"
            strokeWidth={1}
            strokeDasharray="4 3"
            opacity={0.7}
          />
        )}

        {lowerSegments.map((d, i) => (
          <path
            key={`lseg-${i}`}
            d={d}
            fill="none"
            stroke="#0284c7"
            strokeWidth={1.8}
          />
        ))}

        {/* Synchronized Vertical Crosshair across BOTH panes */}
        {hoveredIdx !== null && activePt && (
          <g>
            <line
              x1={toX(activeIndex)}
              y1={upperTop}
              x2={toX(activeIndex)}
              y2={lowerTop + lowerH}
              stroke="#0284c7"
              strokeWidth={1}
              strokeDasharray="3 2"
            />
            <circle
              cx={toX(activeIndex)}
              cy={toUpperY(activePt.close)}
              r={4}
              className="fill-sky-600 stroke-white dark:fill-sky-400 dark:stroke-slate-900"
              strokeWidth={1.5}
            />
            {activeLowerVal !== null && (
              <circle
                cx={toX(activeIndex)}
                cy={toLowerY(activeLowerVal)}
                r={3.5}
                className="fill-sky-600 stroke-white dark:fill-sky-400 dark:stroke-slate-900"
                strokeWidth={1.5}
              />
            )}
          </g>
        )}

        {/* X Axis Date Labels */}
        <text
          x={padL}
          y={svgH - 6}
          textAnchor="start"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {visibleBandPoints[0].date}
        </text>
        <text
          x={padL + innerW / 2}
          y={svgH - 6}
          textAnchor="middle"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {visibleBandPoints[Math.floor(visibleBandPoints.length / 2)].date}
        </text>
        <text
          x={padL + innerW}
          y={svgH - 6}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {visibleBandPoints[visibleBandPoints.length - 1].date}
        </text>
      </svg>
    );
  };

  // Render Mode 2: Multi-Period 3-Statement Trend (Revenue / Net Profit / FCF + aligned Margin & ROE)
  const renderFinancialTrendSvg = () => {
    if (chronologicalStatements.length < 2) {
      return (
        <div className="flex h-64 items-center justify-center rounded-md border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          需要至少 2 期真实财报才能绘制跨期财务趋势图。
        </div>
      );
    }

    const n = chronologicalStatements.length;
    const colW = innerW / n;
    const revVals = chronologicalStatements.flatMap((s) => [
      s.totalOperateIncomeCny ?? 0,
      s.parentNetProfitCny ?? 0,
      s.freeCashFlowCny ?? 0,
    ]);
    const minVal = Math.min(0, ...revVals);
    const maxVal = Math.max(1e8, ...revVals) * 1.1;
    const spanV = Math.max(1e8, maxVal - minVal);
    const toUpperY = (v: number) => upperTop + upperH - ((v - minVal) / spanV) * upperH;
    const zeroY = toUpperY(0);

    const pctVals = chronologicalStatements.flatMap((s) =>
      [s.grossMarginPct, s.netMarginPct, s.roePct].filter((v): v is number => v !== null),
    );
    const minPct = pctVals.length > 0 ? Math.min(0, Math.min(...pctVals) - 5) : 0;
    const maxPct = pctVals.length > 0 ? Math.max(20, Math.max(...pctVals) + 5) : 100;
    const spanPct = Math.max(10, maxPct - minPct);
    const toLowerY = (v: number) => lowerTop + lowerH - ((v - minPct) / spanPct) * lowerH;

    const colCenterX = (i: number) => padL + (i + 0.5) * colW;
    const activeIndex = hoveredReportDate
      ? chronologicalStatements.findIndex((s) => s.reportDate === hoveredReportDate)
      : hoveredIdx ?? -1;

    const buildLine = (getter: (s: FinancialStatementRecord) => number | null) =>
      chronologicalStatements
        .map((s, i) => {
          const val = getter(s);
          if (val === null) return null;
          return `${colCenterX(i).toFixed(1)},${toLowerY(val).toFixed(1)}`;
        })
        .filter((x): x is string => x !== null)
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt}`)
        .join(' ');

    const grossPath = buildLine((s) => s.grossMarginPct);
    const netPath = buildLine((s) => s.netMarginPct);
    const roePath = buildLine((s) => s.roePct);

    return (
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full select-none overflow-visible"
        role="img"
        aria-label={`${symbol} 三表财务趋势与盈利能力联动图`}
        onMouseLeave={() => {
          setHoveredIdx(null);
          onHoverReportDate?.(null);
        }}
      >
        {/* Upper grid */}
        {[minVal, (minVal + maxVal) / 2, maxVal].map((t, i) => {
          const y = toUpperY(t);
          return (
            <g key={`fg-${i}`}>
              <line
                x1={padL}
                y1={y}
                x2={padL + innerW}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
              >
                {(t / 1e8).toFixed(0)}亿
              </text>
            </g>
          );
        })}

        {/* Hover column highlight spanning BOTH panes */}
        {activeIndex >= 0 && (
          <rect
            x={padL + activeIndex * colW}
            y={upperTop}
            width={colW}
            height={lowerTop + lowerH - upperTop}
            className="fill-sky-500/10 dark:fill-sky-400/12"
          />
        )}

        {/* Grouped Bars per Report Period */}
        {chronologicalStatements.map((s, i) => {
          const cx = colCenterX(i);
          const barW = Math.max(6, Math.min(20, (colW * 0.72) / 3));
          const rev = s.totalOperateIncomeCny ?? 0;
          const np = s.parentNetProfitCny ?? 0;
          const fcf = s.freeCashFlowCny ?? 0;
          const rectProps = (val: number, offset: number) => {
            const yVal = toUpperY(val);
            return {
              x: cx + offset - barW / 2,
              y: Math.min(yVal, zeroY),
              width: barW,
              height: Math.max(2, Math.abs(zeroY - yVal)),
            };
          };
          return (
            <g
              key={s.reportDate}
              className="cursor-pointer"
              onMouseEnter={() => {
                setHoveredIdx(i);
                onHoverReportDate?.(s.reportDate);
              }}
            >
              <rect
                x={padL + i * colW}
                y={upperTop}
                width={colW}
                height={lowerTop + lowerH - upperTop}
                fill="transparent"
              />
              <rect {...rectProps(rev, -barW - 1)} rx={1.5} className="fill-slate-400/80 dark:fill-slate-500/80" />
              <rect {...rectProps(np, 0)} rx={1.5} className="fill-sky-600/90 dark:fill-sky-400/90" />
              <rect
                {...rectProps(fcf, barW + 1)}
                rx={1.5}
                className={fcf >= 0 ? 'fill-emerald-600/85 dark:fill-emerald-400/85' : 'fill-rose-500/85'}
              />
              <text
                x={cx}
                y={svgH - 6}
                textAnchor="middle"
                className={`font-mono text-[9.5px] ${
                  activeIndex === i
                    ? 'fill-sky-700 font-semibold dark:fill-sky-300'
                    : 'fill-slate-500 dark:fill-slate-400'
                }`}
              >
                {s.reportDate.slice(2, 7)}
              </text>
            </g>
          );
        })}

        {/* Lower Pane: Gross Margin / Net Margin / ROE lines */}
        <text
          x={padL}
          y={lowerTop - 8}
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          联动盈利能力指标：毛利率（琥珀）/ 净利率（天蓝）/ ROE（翠绿）%
        </text>
        <rect
          x={padL}
          y={lowerTop}
          width={innerW}
          height={lowerH}
          fill="none"
          className="stroke-slate-200 dark:stroke-slate-800"
          strokeWidth={1}
        />
        {[minPct, (minPct + maxPct) / 2, maxPct].map((t, i) => (
          <text
            key={`pt-${i}`}
            x={padL - 8}
            y={toLowerY(t) + 3}
            textAnchor="end"
            className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
          >
            {t.toFixed(0)}%
          </text>
        ))}

        {grossPath && <path d={grossPath} fill="none" stroke="#f59e0b" strokeWidth={1.8} />}
        {netPath && <path d={netPath} fill="none" stroke="#0284c7" strokeWidth={1.8} />}
        {roePath && <path d={roePath} fill="none" stroke="#059669" strokeWidth={2} />}

        {chronologicalStatements.map((s, i) => {
          const cx = colCenterX(i);
          const isAct = activeIndex === i;
          return (
            <g key={`dots-${s.reportDate}`} pointerEvents="none">
              {s.grossMarginPct !== null && (
                <circle cx={cx} cy={toLowerY(s.grossMarginPct)} r={isAct ? 4 : 2.5} fill="#f59e0b" />
              )}
              {s.netMarginPct !== null && (
                <circle cx={cx} cy={toLowerY(s.netMarginPct)} r={isAct ? 4 : 2.5} fill="#0284c7" />
              )}
              {s.roePct !== null && (
                <circle cx={cx} cy={toLowerY(s.roePct)} r={isAct ? 4 : 2.5} fill="#059669" />
              )}
            </g>
          );
        })}
      </svg>
    );
  };

  return (
    <section
      data-testid="valuation-band-chart"
      className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {secName ? `${secName} (${symbol})` : symbol} · 交互式估值带与财务趋势联动图
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {mode === 'VALUATION_BAND'
              ? bandResult.methodologyNote
              : '悬停任意报告期列可联动高亮下方三表对应行；对比营业总收入、归母净利润、自由现金流与毛利率/净利率/ROE'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Mode Switch */}
          <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => {
                setMode('VALUATION_BAND');
                setHoveredIdx(null);
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                mode === 'VALUATION_BAND'
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              股价与估值带
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('FINANCIAL_TREND');
                setHoveredIdx(null);
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                mode === 'FINANCIAL_TREND'
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              三表财务趋势
            </button>
          </div>

          {mode === 'VALUATION_BAND' ? (
            <>
              <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                {(['3M', '6M', '1Y', 'ALL'] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoomPreset(z)}
                    className={`rounded px-2 py-0.5 font-mono text-[11px] transition-colors ${
                      zoomPreset === z
                        ? 'bg-slate-900 text-white dark:bg-sky-600'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                    }`}
                  >
                    {z === '3M' ? '近3月' : z === '6M' ? '近6月' : z === '1Y' ? '近1年' : '全部'}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                {(['PE', 'PB'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setLowerMetric(m)}
                    className={`rounded px-2 py-0.5 font-mono text-[11px] transition-colors ${
                      lowerMetric === m
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                    }`}
                  >
                    副图:{m}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
              {(
                [
                  { id: '4P', label: '近4期' },
                  { id: '8P', label: '近8期' },
                  { id: 'ALL', label: '全部报告期' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriodZoom(p.id)}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] transition-colors ${
                    periodZoom === p.id
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Interactive Crosshair Hover Readout HUD */}
      <div
        data-testid="valuation-chart-hud"
        className="mt-3 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200/80 bg-slate-50/75 px-3 py-2 font-mono text-[11px] tabular-nums dark:border-slate-800 dark:bg-slate-950/60"
      >
        {mode === 'VALUATION_BAND' && activeBandPoint ? (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-slate-700 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {activeBandPoint.date}
            </span>
            <span>
              复权价 <strong className="text-slate-900 dark:text-slate-100">¥{activeBandPoint.close.toFixed(2)}</strong>
            </span>
            <span>
              PIT PE{' '}
              <strong className="text-sky-700 dark:text-sky-400">
                {activeBandPoint.impliedPe !== null ? `${activeBandPoint.impliedPe.toFixed(2)}x` : '--'}
              </strong>
            </span>
            <span>
              PIT PB{' '}
              <strong className="text-sky-700 dark:text-sky-400">
                {activeBandPoint.impliedPb !== null ? `${activeBandPoint.impliedPb.toFixed(2)}x` : '--'}
              </strong>
            </span>
            {activeBandPoint.peLowBandPrice !== null && activeBandPoint.peHighBandPrice !== null && (
              <span className="text-slate-600 dark:text-slate-400">
                PE±1σ 价格带 ¥{activeBandPoint.peLowBandPrice.toFixed(1)} ~ ¥{activeBandPoint.peHighBandPrice.toFixed(1)}
              </span>
            )}
            {activeBandPoint.reportName && (
              <span className="font-sans text-slate-500 dark:text-slate-400">
                锚定财报：{activeBandPoint.reportName}（披露 {activeBandPoint.disclosedDate}）
              </span>
            )}
          </div>
        ) : mode === 'FINANCIAL_TREND' && activeFinStmt ? (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-slate-700 dark:text-slate-300">
            <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">
              {activeFinStmt.reportName} ({activeFinStmt.reportDate})
            </span>
            <span>营收 {fmtBn(activeFinStmt.totalOperateIncomeCny)}</span>
            <span className="text-sky-700 dark:text-sky-400">
              归母净利 {fmtBn(activeFinStmt.parentNetProfitCny)}
            </span>
            <span className="text-emerald-700 dark:text-emerald-400">
              FCF {fmtBn(activeFinStmt.freeCashFlowCny)}
            </span>
            <span className="text-amber-600 dark:text-amber-400">
              毛利率 {activeFinStmt.grossMarginPct !== null ? `${activeFinStmt.grossMarginPct.toFixed(1)}%` : '--'}
            </span>
            <span className="text-sky-700 dark:text-sky-400">
              净利率 {activeFinStmt.netMarginPct !== null ? `${activeFinStmt.netMarginPct.toFixed(1)}%` : '--'}
            </span>
            <span className="text-emerald-700 dark:text-emerald-400">
              ROE {activeFinStmt.roePct !== null ? `${activeFinStmt.roePct.toFixed(1)}%` : '--'}
            </span>
          </div>
        ) : (
          <span className="font-sans text-slate-500">悬停图表查看跨指标精确对齐读数</span>
        )}
      </div>

      <div className="mt-2 overflow-hidden">
        {mode === 'VALUATION_BAND' ? renderValuationBandSvg() : renderFinancialTrendSvg()}
      </div>

      {/* Legend */}
      <div className="mt-2 flex flex-wrap items-center justify-end gap-4 font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
        {mode === 'VALUATION_BAND' ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3.5 bg-slate-900 dark:bg-slate-100" />
              前复权收盘价
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-3.5 rounded-sm bg-sky-500/20 border border-sky-500/50" />
              PIT PE 均值±1σ带
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-emerald-600" />
              DCF 基准与敏感性区间
            </span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-400" />
              营业总收入
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-sky-600" />
              归母净利润
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-600" />
              自由现金流 FCF
            </span>
          </>
        )}
      </div>
    </section>
  );
};
