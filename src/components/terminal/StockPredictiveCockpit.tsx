import React from 'react';
import {PublicBrief} from '../PublicBrief';
import {
  AlertTriangle,
  ArrowUpRight,
  Calculator,
  ChevronDown,
  Compass,
  Layers,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
} from 'lucide-react';
import type { StockFullDiagnosisSnapshot } from '../../domain/types';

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
  expectedDate?:string;
  onRefresh: () => void;
  onNavigateToStockForecast?: (symbol: string) => void;
  onNavigateToQuant?: (symbol: string) => void;
  onNavigateToMarketSector?: (sector?: string) => void;
}

export const StockPredictiveCockpit: React.FC<StockPredictiveCockpitProps> = ({
  diagnosis,
  expectedDate,
  loading,
  onRefresh,
  onNavigateToStockForecast,
  onNavigateToQuant,
  onNavigateToMarketSector,
}) => {
  if (loading && !diagnosis) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        正在计算个股五维全维诊断、VWAP 筹码结构与 1–5 交易日三情景价格走廊...
      </div>
    );
  }

  if (!diagnosis || (expectedDate && diagnosis.asOfDate!==expectedDate)) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        {diagnosis?`STALE · 前复权日线截至 ${diagnosis.asOfDate}，预期 ${expectedDate}，暂停诊断。`:'未取得可核实的个股诊断。'}
        <button className="ml-2 underline" onClick={onRefresh}>刷新全维诊断</button>
      </div>
    );
  }

  const tech = diagnosis.technicals;
  const sec = diagnosis.sectorStanding;
  const val = diagnosis.valuationAnchor;
  const scenarios = diagnosis.predictiveScenarios;

  // Build compact SVG Price Corridor scale from deterministic scenarios
  const bearSc = scenarios.find((s) => s.id === 'BEAR_INVALIDATION');
  const bullSc = scenarios.find((s) => s.id === 'BULL_BREAKOUT');
  const baseSc = scenarios.find((s) => s.id === 'BASE_CONSOLIDATION');
  const curP = diagnosis.currentPrice;

  const corridorPoints = [
    bearSc?.invalidationPrice,
    bearSc?.targetPriceLow,
    baseSc?.targetPriceLow,
    curP,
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

  return (
    <div className="space-y-4">
      <PublicBrief data={diagnosis.publicBrief}/>
      {/* 1. Executive Summary & Cross-Module Actions */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <Compass className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span className="whitespace-nowrap">独立前复权日线诊断 · 不沿用图表选区</span>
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
                <span>DeepSeek 360° 前瞻预测</span>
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

        <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          有效维度 {diagnosis.dimensions.filter(d=>d.score!=null).length} / {diagnosis.dimensions.length} · 有效分等权平均，至少两项且含技术维度 · 研究规则分，不代表上涨概率
        </div>
        <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-2 xl:grid-cols-5">
          {diagnosis.dimensions.map((dim) => (
            <div
              key={dim.id}
              className="rounded-md border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/60"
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
              <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                {dim.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Middle 2-Column Technical/Chips + Sector/Valuation Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Technicals + Chip VWAP + Support/Resistance Ladder */}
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

              {/* Support / Resistance Ladder */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    下方支撑防守梯子（由近及远）
                  </div>
                  <div className="mt-2 space-y-1.5 font-mono text-xs tabular-nums">
                    {tech.supportLevels.length > 0 ? (
                      tech.supportLevels.map((lv) => (
                        <div key={lv.label} className="flex items-center justify-between">
                          <span className="font-sans text-slate-600 dark:text-slate-400">{lv.label}</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            ¥{lv.price.toFixed(2)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="font-sans text-[11px] text-slate-400">基准收盘处于区间低位，警惕破位寻底</div>
                    )}
                  </div>
                </div>

                <div className="rounded-md border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                    上方压力突破梯子（由近及远）
                  </div>
                  <div className="mt-2 space-y-1.5 font-mono text-xs tabular-nums">
                    {tech.resistanceLevels.length > 0 ? (
                      tech.resistanceLevels.map((lv) => (
                        <div key={lv.label} className="flex items-center justify-between">
                          <span className="font-sans text-slate-600 dark:text-slate-400">{lv.label}</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            ¥{lv.price.toFixed(2)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="font-sans text-[11px] text-slate-400">基准收盘创近期新高，上方无明显历史套牢压制</div>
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

      {/* 3. Deterministic 1-5 Trading Day 3-Scenario Price Corridor */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              确定性 1–5 交易日三情景价格走廊（基于 ATR14 波动率与真实支撑/压力位推算，非主观拍脑袋）
            </h3>
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            基准收盘 {fmtPrice(curP)}
          </span>
        </div>

        {/* SVG Corridor Visual Ruler */}
        {curP !== null && scenarios.length > 0 && (
          <div className="mt-3 w-full">
            <svg
              viewBox="0 0 600 68"
              className="h-auto w-full"
              role="img"
              aria-label="1至5交易日三情景价格走廊标尺"
            >
              {/* Base track */}
              <line
                x1="24"
                y1="34"
                x2="576"
                y2="34"
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="6"
                strokeLinecap="round"
              />
              {/* Bear band */}
              {bearSc && (
                <line
                  x1={scaleX(bearSc.targetPriceLow)}
                  y1="34"
                  x2={scaleX(bearSc.targetPriceHigh)}
                  y2="34"
                  stroke="#10b981"
                  strokeWidth="8"
                  strokeLinecap="round"
                  opacity="0.7"
                />
              )}
              {/* Base band */}
              {baseSc && (
                <line
                  x1={scaleX(baseSc.targetPriceLow)}
                  y1="34"
                  x2={scaleX(baseSc.targetPriceHigh)}
                  y2="34"
                  stroke="#0284c7"
                  strokeWidth="8"
                  strokeLinecap="round"
                  opacity="0.7"
                />
              )}
              {/* Bull band */}
              {bullSc && (
                <line
                  x1={scaleX(bullSc.targetPriceLow)}
                  y1="34"
                  x2={scaleX(bullSc.targetPriceHigh)}
                  y2="34"
                  stroke="#e11d48"
                  strokeWidth="8"
                  strokeLinecap="round"
                  opacity="0.75"
                />
              )}
              {/* Bear Low label */}
              {bearSc && (
                <g transform={`translate(${scaleX(bearSc.targetPriceLow)}, 34)`}>
                  <circle r="4" fill="#059669" />
                  <text y="22" textAnchor="middle" className="fill-emerald-700 font-mono text-[10px] dark:fill-emerald-400">
                    悲观 ¥{bearSc.targetPriceLow.toFixed(2)}
                  </text>
                </g>
              )}
              {/* Current Price Marker */}
              <g transform={`translate(${scaleX(curP)}, 34)`}>
                <circle r="5.5" fill="#0f172a" stroke="#ffffff" strokeWidth="2" />
                <text y="-14" textAnchor="middle" className="fill-slate-900 font-mono text-[11px] font-bold dark:fill-slate-100">
                  基准收盘 ¥{curP.toFixed(2)}
                </text>
              </g>
              {/* Bull High label */}
              {bullSc && (
                <g transform={`translate(${scaleX(bullSc.targetPriceHigh)}, 34)`}>
                  <circle r="4" fill="#e11d48" />
                  <text y="22" textAnchor="middle" className="fill-rose-700 font-mono text-[10px] dark:fill-rose-400">
                    突破 ¥{bullSc.targetPriceHigh.toFixed(2)}
                  </text>
                </g>
              )}
            </svg>
          </div>
        )}

        {/* 3 Scenario Cards */}
        {scenarios.length > 0 ? (
          <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
            {scenarios.map((sc) => {
              const toneBorder =
                sc.id === 'BULL_BREAKOUT'
                  ? 'border-rose-200 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20'
                  : sc.id === 'BEAR_INVALIDATION'
                    ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                    : 'border-sky-200 bg-sky-50/40 dark:border-sky-900/50 dark:bg-sky-950/20';
              return (
                <div key={sc.id} className={`rounded-md border p-3.5 text-xs ${toneBorder}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {sc.label}
                    </span>
                    {sc.riskRewardRatio !== null && (
                      <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        盈亏比 {sc.riskRewardRatio.toFixed(2)}:1
                      </span>
                    )}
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
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
            需要完整 20 日窗口、有效 ATR14 和双侧支撑压力，暂不生成情景区间。
          </div>
        )}
      </section>

      {/* 4. Collapsible Checklist, Risk Redlines & Data Coverage */}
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
