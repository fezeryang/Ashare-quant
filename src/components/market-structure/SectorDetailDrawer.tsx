import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CandlestickChart,
  ChevronDown,
  ChevronUp,
  FileSearch,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type {
  ForecastPipelineStep,
  MarketSectorAiAnalysisRecord,
  SectorConstituentMove,
  SectorStructureItem,
} from '../../domain/types';
import { SafeInlineMarkdown } from '../intelligence/SafeMarkdownProse';
import { ForecastPipelineStepper } from '../intelligence/ShortTermVisualBoard';
import { SectorConstituentVisual } from './SectorConstituentVisual';

function formatSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function formatCnyShort(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e8) return `${(val / 1e8).toFixed(2)}亿`;
  return `${(val / 1e4).toFixed(0)}万`;
}

function regimeTitleTone(cat: SectorStructureItem['regimeCategory']): string {
  if (cat === 'LEADING_RISE') return 'text-rose-700 dark:text-rose-400';
  if (cat === 'LEADING_FALL') return 'text-emerald-700 dark:text-emerald-400';
  return 'text-slate-700 dark:text-slate-300';
}

function stockStateTone(direction: 'GAINER' | 'LOSER', stateTag: string): string {
  if (direction === 'GAINER') {
    if (stateTag === '冲板回落分歧') return 'text-amber-700 dark:text-amber-400';
    return 'text-rose-700 dark:text-rose-400';
  }
  if (stateTag === '一字跌停核按钮' || stateTag === '放量恐慌跌停' || stateTag === '炸板大面回落') {
    return 'text-emerald-700 font-semibold dark:text-emerald-400';
  }
  return 'text-emerald-600 dark:text-emerald-400';
}

const CompactStockTable: React.FC<{
  stocks: SectorConstituentMove[];
  emptyText: string;
  onNavigateToTerminal: (symbol: string) => void;
  onNavigateToIntelligence: (symbol: string, subTab?: 'factor-qa' | 'harness') => void;
}> = ({ stocks, emptyText, onNavigateToTerminal, onNavigateToIntelligence }) => {
  if (stocks.length === 0) {
    return <div className="py-5 text-center text-xs text-slate-400">{emptyText}</div>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <tr>
            <th className="py-1.5 pr-2 font-medium">标的 / 状态成因</th>
            <th className="px-2 py-1.5 font-medium">状态</th>
            <th className="px-2 py-1.5 text-right font-medium">涨跌 / 收盘</th>
            <th className="px-2 py-1.5 text-right font-medium">成交 / 量比</th>
            <th className="py-1.5 pl-2 text-right font-medium">跳转</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {stocks.map((st) => {
            const pctColor =
              st.pctChg > 0
                ? 'text-rose-600 dark:text-rose-400'
                : st.pctChg < 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-400';

            return (
              <tr key={st.symbol} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                <td className="max-w-[230px] py-2 pr-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {st.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{st.symbol}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400" title={st.stateReason}>
                    {st.stateReason}
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-2">
                  <span className={`text-[11px] font-medium ${stockStateTone(st.direction, st.stateTag)}`}>
                    {st.stateTag}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums">
                  <div className={`font-semibold ${pctColor}`}>{formatSignedPct(st.pctChg)}</div>
                  <div className="text-[10px] text-slate-400">¥{st.close.toFixed(2)}</div>
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-400">
                  <div>{formatCnyShort(st.turnoverCny)}</div>
                  <div className="text-[10px] text-slate-400">
                    {st.volExpansionRatio !== null ? `${st.volExpansionRatio.toFixed(2)}x` : '—'}
                    {st.turnoverRatePct !== null ? ` · ${st.turnoverRatePct.toFixed(1)}%` : ''}
                  </div>
                </td>
                <td className="whitespace-nowrap py-2 pl-2 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onNavigateToTerminal(st.symbol)}
                      className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <CandlestickChart className="h-3 w-3" aria-hidden="true" />
                      <span>K线</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateToIntelligence(st.symbol, 'factor-qa')}
                      className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <FileSearch className="h-3 w-3" aria-hidden="true" />
                      <span>深研</span>
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export interface SectorDetailDrawerProps {
  sector: SectorStructureItem | null;
  sectorAnalysis: MarketSectorAiAnalysisRecord | null;
  aiRunningForThisSector: boolean;
  aiRunningAny: boolean;
  liveSteps: ForecastPipelineStep[];
  liveElapsedMs: number | null;
  liveDetail: string | null;
  onNavigateToTerminal: (symbol: string) => void;
  onNavigateToIntelligence: (symbol: string, subTab?: 'factor-qa' | 'harness') => void;
  onTriggerInlineSectorAi: (sector: SectorStructureItem) => void;
  onOpenFullAiTab: (analysis?: MarketSectorAiAnalysisRecord | null) => void;
}

export const SectorDetailDrawer: React.FC<SectorDetailDrawerProps> = ({
  sector,
  sectorAnalysis,
  aiRunningForThisSector,
  aiRunningAny,
  liveSteps,
  liveElapsedMs,
  liveDetail,
  onNavigateToTerminal,
  onNavigateToIntelligence,
  onTriggerInlineSectorAi,
  onOpenFullAiTab,
}) => {
  const [aiBoxOpen, setAiBoxOpen] = useState(true);
  const [strategyBoxOpen, setStrategyBoxOpen] = useState(false);
  const [listSectionOpen, setListSectionOpen] = useState(true);
  const [listSideTab, setListSideTab] = useState<'GAINERS' | 'LOSERS'>('GAINERS');

  const matchingAiCard = useMemo(() => {
    if (!sector || !sectorAnalysis) return null;
    return (
      sectorAnalysis.sectorTacticalCards.find(
        (c) =>
          c.sector === sector.industry ||
          c.sector.includes(sector.industry) ||
          sector.industry.includes(c.sector),
      ) ?? sectorAnalysis.sectorTacticalCards[0] ?? null
    );
  }, [sector, sectorAnalysis]);

  if (!sector) {
    return (
      <div className="flex h-full min-h-[420px] items-center justify-center rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-900">
        请在左侧全板块列表中选择任意行业，查看该板块的领涨 / 领跌股气泡图、柱状图与 AI 深度诊断
      </div>
    );
  }

  const advWidth = Math.max(0, Math.min(100, sector.advancingPct));
  const decWidth = Math.max(
    0,
    Math.min(
      100 - advWidth,
      sector.stockCount > 0 ? (sector.decliningCount / sector.stockCount) * 100 : 0,
    ),
  );

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      {/* 1. Compact Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="min-w-[240px] flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {sector.industry}
            </h3>
            {sector.tierLevel && (
              <span
                className={`text-xs font-bold ${
                  sector.tierLevel === '主流'
                    ? 'text-rose-700 dark:text-rose-400'
                    : sector.tierLevel === '次主流'
                      ? 'text-amber-700 dark:text-amber-400'
                      : sector.tierLevel === '退潮观察'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-sky-700 dark:text-sky-400'
                }`}
              >
                [{sector.tierLevel}]
              </span>
            )}
            <span className={`text-xs font-semibold ${regimeTitleTone(sector.regimeCategory)}`}>
              {sector.regimeState}
            </span>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              全行业排名 #{sector.rankByReturn} · {sector.stockCount} 只成分股
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {sector.regimeRationale}
            {sector.tierRationale ? `（${sector.tierRationale}）` : ''}
          </p>
        </div>

        <button
          type="button"
          disabled={aiRunningAny}
          onClick={() => {
            setAiBoxOpen(true);
            onTriggerInlineSectorAi(sector);
            if (typeof document !== 'undefined') {
              requestAnimationFrame(() => {
                document
                  .getElementById('inline-sector-ai-box')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              });
            }
          }}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          {aiRunningForThisSector ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>AI 诊断中...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>AI 深度诊断此板块</span>
            </>
          )}
        </button>
      </div>

      {/* 2. Compact Structure Metrics + Breadth Bar */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">等权均涨 / 中位数</div>
          <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums">
            <span
              className={
                sector.avgPctChg >= 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }
            >
              {formatSignedPct(sector.avgPctChg)}
            </span>
            <span className="mx-1 text-slate-400">/</span>
            <span className="text-slate-600 dark:text-slate-300">
              {formatSignedPct(sector.medianPctChg)}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">加权 − 等权差</div>
          <div
            className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${
              sector.weightVsEqualSpreadPct >= 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatSignedPct(sector.weightVsEqualSpreadPct)}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">成交额 / 较前日</div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-slate-100">
            {formatCnyShort(sector.totalTurnoverCny)}
            <span className="ml-1 text-[10px] font-normal text-slate-500">
              ({formatSignedPct(sector.turnoverDeltaPct, 1)})
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">涨停 / 跌停 / 极差</div>
          <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums">
            <span className="text-rose-600 dark:text-rose-400">{sector.limitUpCount}</span>
            <span className="text-slate-400"> / </span>
            <span className="text-emerald-600 dark:text-emerald-400">{sector.limitDownCount}</span>
            <span className="ml-1 text-[10px] font-normal text-slate-500">
              ({sector.dispersionPct.toFixed(1)}%)
            </span>
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between font-mono text-[10px] tabular-nums">
          <span className="text-rose-600 dark:text-rose-400">
            上涨 {sector.advancingCount} 家 ({sector.advancingPct.toFixed(1)}%)
          </span>
          <span className="text-slate-400">
            3日 {formatSignedPct(sector.threeDayAvgPctChg, 1)} · 5日{' '}
            {formatSignedPct(sector.fiveDayAvgPctChg, 1)}
          </span>
          <span className="text-emerald-600 dark:text-emerald-400">
            下跌 {sector.decliningCount} 家
          </span>
        </div>
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div className="bg-rose-500" style={{ width: `${advWidth}%` }} />
          <div
            className="bg-slate-300 dark:bg-slate-700"
            style={{ width: `${Math.max(0, 100 - advWidth - decWidth)}%` }}
          />
          <div className="bg-emerald-500" style={{ width: `${decWidth}%` }} />
        </div>
      </div>

      {/* 3. Visual-First Intra-Sector Constituent Bubble / Diverging Bar Chart */}
      <SectorConstituentVisual
        sector={sector}
        onNavigateToTerminal={onNavigateToTerminal}
        onNavigateToIntelligence={onNavigateToIntelligence}
      />

      {/* 3.5 Collapsible Intra-Sector Arbitrage Chain & Chip Guardrail (R-C5/C6 + R-X9) */}
      {sector.arbitrageChain && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setStrategyBoxOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800/40"
          >
            <span className="truncate">
              板块龙头溢价 × 同板块低位套利链（R-C5/C6 现代校准 · 候选{' '}
              {sector.arbitrageChain.lowPositionPeers.length} 只）
            </span>
            {strategyBoxOpen ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            )}
          </button>

          {strategyBoxOpen && (
            <div className="space-y-2 border-t border-slate-200 p-3 text-xs dark:border-slate-800">
              <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                {sector.arbitrageChain.chainNote}
              </p>

              {sector.arbitrageChain.anchorLeader && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-200/80 bg-rose-50/35 px-2.5 py-2 dark:border-rose-900/50 dark:bg-rose-950/20">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                      核心锚：
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {sector.arbitrageChain.anchorLeader.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {sector.arbitrageChain.anchorLeader.symbol}
                    </span>
                    <span className="font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                      {formatSignedPct(sector.arbitrageChain.anchorLeader.pctChg)}
                    </span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-300">
                      {sector.arbitrageChain.anchorLeader.stateTag}
                      {sector.arbitrageChain.anchorLeader.isOneWordTrap
                        ? '（一字通道慎追）'
                        : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateToTerminal(sector.arbitrageChain!.anchorLeader!.symbol)}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    看K线
                  </button>
                </div>
              )}

              {sector.arbitrageChain.lowPositionPeers.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                    同板块未涨停低位放量套利观察（待首动承接确认）：
                  </div>
                  {sector.arbitrageChain.lowPositionPeers.map((peer) => (
                    <div
                      key={peer.symbol}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/40 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {peer.name}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">{peer.symbol}</span>
                          <span className="font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                            {formatSignedPct(peer.pctChg)}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            成交 {formatCnyShort(peer.turnoverCny)}
                            {peer.volExpansionRatio !== null
                              ? ` · 量比 ${peer.volExpansionRatio.toFixed(2)}x`
                              : ''}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                          {peer.rationale}
                        </div>
                      </div>
                      <div className="inline-flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onNavigateToTerminal(peer.symbol)}
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          K线
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateToIntelligence(peer.symbol, 'factor-qa')}
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          深研
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. Collapsible Inline AI Sector Deep Diagnosis Panel */}
      <div
        id="inline-sector-ai-box"
        className="rounded-lg border border-slate-200 dark:border-slate-800"
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <button
            type="button"
            onClick={() => setAiBoxOpen((v) => !v)}
            className="flex flex-1 items-center gap-2 text-left text-xs font-semibold text-slate-900 dark:text-slate-100"
          >
            <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>DeepSeek 板块 AI 深度诊断（{sector.industry}）</span>
            {sectorAnalysis && (
              <span className="font-mono text-[10px] font-normal text-emerald-700 dark:text-emerald-400">
                已生成 · {sectorAnalysis.createdAt.slice(11, 16)}
              </span>
            )}
            {aiBoxOpen ? (
              <ChevronUp className="ml-auto h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            ) : (
              <ChevronDown className="ml-auto h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            )}
          </button>

          {sectorAnalysis && (
            <button
              type="button"
              onClick={() => onOpenFullAiTab(sectorAnalysis)}
              className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-sky-700 hover:text-sky-800 dark:text-sky-400"
            >
              <span>完整报告</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>

        {aiBoxOpen && (
          <div className="border-t border-slate-200 p-3 dark:border-slate-800">
            {aiRunningForThisSector ? (
              <ForecastPipelineStepper
                steps={liveSteps}
                liveRunning
                elapsedMs={liveElapsedMs}
                statusDetail={liveDetail}
                compact
              />
            ) : sectorAnalysis ? (
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-md border border-slate-200 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      板块结构与资金定性
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-800 dark:text-slate-200">
                      <SafeInlineMarkdown
                        text={
                          matchingAiCard?.capitalStructureVerdict ??
                          sectorAnalysis.broadMarketVerdict
                        }
                      />
                    </p>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="text-[10px] font-semibold text-sky-700 dark:text-sky-400">
                      次日观察与风控触发
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-800 dark:text-slate-200">
                      <SafeInlineMarkdown
                        text={
                          matchingAiCard?.actionableWatchTrigger ??
                          sectorAnalysis.positionAndRotationDiscipline
                        }
                      />
                    </p>
                  </div>
                </div>

                {matchingAiCard && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-md border border-rose-200/70 bg-rose-50/25 p-2.5 dark:border-rose-900/50 dark:bg-rose-950/15">
                      <div className="text-[10px] font-semibold text-rose-700 dark:text-rose-400">
                        领涨股承接评估
                      </div>
                      <p className="mt-1 leading-relaxed text-slate-800 dark:text-slate-200">
                        <SafeInlineMarkdown text={matchingAiCard.leaderBehaviorNote} />
                      </p>
                    </div>
                    <div className="rounded-md border border-emerald-200/70 bg-emerald-50/25 p-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/15">
                      <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                        领跌股排雷警示
                      </div>
                      <p className="mt-1 leading-relaxed text-slate-800 dark:text-slate-200">
                        <SafeInlineMarkdown text={matchingAiCard.laggardWarningNote} />
                      </p>
                    </div>
                  </div>
                )}

                {sectorAnalysis.dualFeedbackDiagnosis && (
                  <div className="rounded-md border border-sky-200/80 bg-sky-50/35 px-2.5 py-2 text-[11px] text-slate-800 dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-slate-200">
                    <span className="font-semibold text-sky-800 dark:text-sky-300">
                      双环博弈与2026实情校准：
                    </span>
                    <SafeInlineMarkdown text={sectorAnalysis.dualFeedbackDiagnosis} />
                  </div>
                )}

                {sectorAnalysis.contrarianWarnings.length > 0 && (
                  <div className="rounded-md border border-rose-200 bg-rose-50/40 px-2.5 py-2 text-[11px] text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-200">
                    <div className="flex items-center gap-1 font-semibold">
                      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>反方警示：</span>
                    </div>
                    <p className="mt-0.5 leading-relaxed">
                      <SafeInlineMarkdown text={sectorAnalysis.contrarianWarnings[0]} />
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  一键调用 DeepSeek 针对「{sector.industry}」的领涨/领跌股量价分化与承接真伪进行深度诊断。
                </span>
                <button
                  type="button"
                  disabled={aiRunningAny}
                  onClick={() => onTriggerInlineSectorAi(sector)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:border-sky-500 hover:text-sky-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>立即诊断</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. Collapsible Tabbed Constituent Detail List (Eliminates vertical sprawl) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <button
            type="button"
            onClick={() => setListSectionOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
          >
            <span>板块领涨 / 领跌股状态明细表</span>
            <span className="font-mono text-[10px] font-normal text-slate-400">
              (涨 {sector.topGainers.length} / 跌 {sector.topLosers.length})
            </span>
            {listSectionOpen ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            )}
          </button>

          {listSectionOpen && (
            <div className="inline-flex items-center gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => setListSideTab('GAINERS')}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  listSideTab === 'GAINERS'
                    ? 'bg-rose-600 text-white'
                    : 'text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30'
                }`}
              >
                领涨股 ({sector.topGainers.length})
              </button>
              <button
                type="button"
                onClick={() => setListSideTab('LOSERS')}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  listSideTab === 'LOSERS'
                    ? 'bg-emerald-600 text-white'
                    : 'text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/30'
                }`}
              >
                领跌股 ({sector.topLosers.length})
              </button>
            </div>
          )}
        </div>

        {listSectionOpen && (
          <div className="border-t border-slate-200 px-3 py-2 dark:border-slate-800">
            {listSideTab === 'GAINERS' ? (
              <CompactStockTable
                stocks={sector.topGainers}
                emptyText="该板块今日无显著领涨标的"
                onNavigateToTerminal={onNavigateToTerminal}
                onNavigateToIntelligence={onNavigateToIntelligence}
              />
            ) : (
              <CompactStockTable
                stocks={sector.topLosers}
                emptyText="该板块今日无显著领跌标的"
                onNavigateToTerminal={onNavigateToTerminal}
                onNavigateToIntelligence={onNavigateToIntelligence}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
