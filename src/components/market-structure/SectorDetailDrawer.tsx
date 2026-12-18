import React, { useState } from 'react';
import {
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
  LlmResilienceTelemetry,
  MarketSectorAiAnalysisRecord,
  SectorConstituentMove,
  SectorStructureItem,
  ThinkingEffort,
} from '../../domain/types';
import { ForecastPipelineStepper } from '../intelligence/ShortTermVisualBoard';
import { StreamingThinkingPanel } from '../common/StreamingThinkingPanel';
import { SectorAiVisualBoard } from './SectorAiVisualBoard';
import { SectorConstituentVisual } from './SectorConstituentVisual';
import { SectorQuantFingerprint } from './SectorQuantFingerprint';
import { SectorDeliberationCard, StockRoleDeliberationBadge } from '../common/AiDeliberationBadge';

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
            <th className="px-2 py-1.5 text-right font-medium">涨跌 / 现价</th>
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
                <td className="max-w-[260px] py-2 pr-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {st.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{st.symbol}</span>
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-relaxed whitespace-normal text-slate-600 dark:text-slate-400">
                    {st.stateReason}
                  </div>
                </td>
                <td className="px-2 py-2">
                  <div className="flex flex-col items-start gap-1">
                    <span className={`whitespace-nowrap text-[11px] font-medium ${stockStateTone(st.direction, st.stateTag)}`}>
                      {st.stateTag}
                    </span>
                    <StockRoleDeliberationBadge
                      verdict={st.aiRoleVerdict}
                      quantPreScreenRole={st.strategyRoleTag ?? '普通成分'}
                      compact
                    />
                  </div>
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
                  <div className="inline-flex items-center gap-1.5 sm:gap-1">
                    <button
                      type="button"
                      onClick={() => onNavigateToTerminal(st.symbol)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0 sm:gap-0.5 sm:px-1.5 sm:py-0.5 sm:text-[10px]"
                    >
                      <CandlestickChart className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
                      <span>K线</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateToIntelligence(st.symbol, 'factor-qa')}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0 sm:gap-0.5 sm:px-1.5 sm:py-0.5 sm:text-[10px]"
                    >
                      <FileSearch className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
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
  allSectors: readonly SectorStructureItem[];
  sectorAnalysis: MarketSectorAiAnalysisRecord | null;
  aiRunningForThisSector: boolean;
  aiRunningAny: boolean;
  liveSteps: ForecastPipelineStep[];
  liveElapsedMs: number | null;
  liveDetail: string | null;
  liveThinkingText?: string;
  liveThinkingChars?: number;
  liveContentChars?: number;
  liveThinkingPhase?: 'thinking' | 'content' | null;
  liveResilience?: LlmResilienceTelemetry | null;
  thinkingEffort?: ThinkingEffort;
  onCancelAi?: () => void;
  onNavigateToTerminal: (symbol: string) => void;
  onNavigateToIntelligence: (symbol: string, subTab?: 'factor-qa' | 'harness') => void;
  onSelectSectorByName?: (sectorName: string) => void;
  onTriggerInlineSectorAi: (sector: SectorStructureItem) => void;
  onOpenFullAiTab: (analysis?: MarketSectorAiAnalysisRecord | null) => void;
}

export const SectorDetailDrawer: React.FC<SectorDetailDrawerProps> = ({
  sector,
  allSectors,
  sectorAnalysis,
  aiRunningForThisSector,
  aiRunningAny,
  liveSteps,
  liveElapsedMs,
  liveDetail,
  liveThinkingText = '',
  liveThinkingChars = 0,
  liveContentChars = 0,
  liveThinkingPhase = null,
  liveResilience = null,
  thinkingEffort = 'high',
  onCancelAi,
  onNavigateToTerminal,
  onNavigateToIntelligence,
  onSelectSectorByName,
  onTriggerInlineSectorAi,
  onOpenFullAiTab,
}) => {
  const [aiBoxOpen, setAiBoxOpen] = useState(true);
  const [strategyBoxOpen, setStrategyBoxOpen] = useState(false);
  const [listSectionOpen, setListSectionOpen] = useState(true);
  const [listSideTab, setListSideTab] = useState<'GAINERS' | 'LOSERS'>('GAINERS');

  if (!sector) {
    return (
      <div className="flex h-full min-h-[420px] items-center justify-center rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-900">
        请在左侧全板块列表中选择任意行业，查看 109 行业量化分位指纹、领涨/领跌股图谱与 DeepSeek AI 深度可视化研判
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
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-4">
      {/* 1. Objective Header with Explicit AI Deliberation vs Quant Pre-Screen Provenance */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="min-w-[240px] flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {sector.industry}
            </h3>
            {sector.aiDeliberation ? (
              <>
                <span
                  className={`text-xs font-bold ${regimeTitleTone(sector.aiDeliberation.aiRegimeCategory)}`}
                >
                  AI 定性：{sector.aiDeliberation.aiRegimeState}
                </span>
                <span className="font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                  · 分层 [{sector.aiDeliberation.aiTierLevel}]
                </span>
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  ({sector.aiDeliberation.modelUsed} · 置信 {sector.aiDeliberation.confidence}%)
                </span>
              </>
            ) : (
              <>
                <span className={`text-xs font-semibold ${regimeTitleTone(sector.regimeCategory)}`}>
                  量价初筛：{sector.regimeState}
                </span>
                {sector.tierLevel && (
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    · 初筛分层 [{sector.tierLevel}]
                  </span>
                )}
              </>
            )}
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              · 全行业 #{sector.rankByReturn}/{allSectors.length || 109} · {sector.stockCount} 只
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
            <span
              className={
                sector.aiDeliberation || sectorAnalysis
                  ? 'font-medium text-sky-700 dark:text-sky-400'
                  : 'font-medium text-amber-700 dark:text-amber-400'
              }
            >
              {sector.aiDeliberation
                ? `已完成 ${sector.aiDeliberation.modelUsed} 后台多源深度定性`
                : sectorAnalysis
                  ? `已完成 ${sectorAnalysis.modelUsed ?? 'AI'} 专项可视化诊断 (${sectorAnalysis.createdAt.slice(11, 16)})`
                  : '当前为客观量价初筛基线 · 尚未完成后台大模型深度研判'}
            </span>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="text-slate-500 dark:text-slate-400">
              点击右侧可针对该板块发起更详尽的图文多维推演
            </span>
          </div>
        </div>

        <button
          type="button"
          data-testid="drawer-run-ai-btn"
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
              <span>AI 深度推演中...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>AI 深度可视化诊断</span>
            </>
          )}
        </button>
      </div>

      {/* 1.5 Background AI Multi-Source Deliberation Verdict vs Quant Pre-Screen */}
      <SectorDeliberationCard sector={sector} />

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

        <div
          className="rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/40"
          title="大盘权重股涨跌幅与小票平均涨跌幅的差值：正值代表大票强于小票，负值代表中小盘题材更活跃"
        >
          <div className="text-[10px] text-slate-500 dark:text-slate-400">大小票强弱差 (加权−等权)</div>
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
          <div className="text-[10px] text-slate-500 dark:text-slate-400">成交额 / 较前日增减</div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-slate-100">
            {formatCnyShort(sector.totalTurnoverCny)}
            <span className="ml-1 text-[10px] font-normal text-slate-500">
              ({formatSignedPct(sector.turnoverDeltaPct, 1)})
            </span>
          </div>
        </div>

        <div
          className="rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/40"
          title="极差 = 板块领涨第一与领跌第一的涨跌幅差距，越大说明板块内分化越剧烈"
        >
          <div className="text-[10px] text-slate-500 dark:text-slate-400">涨停 / 跌停 / 内部分化</div>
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

      {/* 2.5 Objective 109-Sector Peer Quant Fingerprint (Non-AI Verifiable Statistics) */}
      <SectorQuantFingerprint sector={sector} allSectors={allSectors} />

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
                        <div className="mt-0.5 text-[10.5px] leading-relaxed whitespace-normal text-slate-600 dark:text-slate-400">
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
            <span>板块 AI 深度诊断（{sector.industry}）</span>
            {sectorAnalysis && (
              <span className="font-mono text-[10px] font-normal text-emerald-700 dark:text-emerald-400">
                {sectorAnalysis.modelUsed ?? 'AI'} · {sectorAnalysis.createdAt.slice(11, 16)}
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
              <div className="space-y-2.5">
                <ForecastPipelineStepper
                  steps={liveSteps}
                  liveRunning
                  elapsedMs={liveElapsedMs}
                  statusDetail={liveDetail}
                  compact
                />
                <StreamingThinkingPanel
                  running
                  compact
                  thinkingText={liveThinkingText}
                  thinkingChars={liveThinkingChars}
                  contentChars={liveContentChars}
                  phase={liveThinkingPhase}
                  elapsedMs={liveElapsedMs}
                  provider={liveResilience?.provider}
                  model={liveResilience?.model}
                  thinkingEffort={thinkingEffort}
                  resilience={liveResilience}
                  statusDetail={liveDetail}
                  onCancel={onCancelAi}
                />
              </div>
            ) : sectorAnalysis ? (
              <SectorAiVisualBoard
                analysis={sectorAnalysis}
                focusSector={sector.industry}
                mode="compact"
                running={aiRunningAny}
                onNavigateToTerminal={onNavigateToTerminal}
                onNavigateToIntelligence={onNavigateToIntelligence}
                onSelectSectorByName={onSelectSectorByName}
                onReRunVisualAi={() => onTriggerInlineSectorAi(sector)}
              />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-slate-200 bg-slate-50/40 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-400">
                <div className="min-w-[220px] flex-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    尚未对「{sector.industry}」运行 AI 深度可视化诊断
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed">
                    将融合全市场 {allSectors.length || 109} 行业分位、前 8 领涨与前 8 领跌股筹码结构及实时 7×24 快讯，生成通俗白话解释、五维雷达评估与次日 3 情景执行预案。
                  </p>
                </div>
                <button
                  type="button"
                  disabled={aiRunningAny}
                  onClick={() => onTriggerInlineSectorAi(sector)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>立即生成 AI 研判图谱</span>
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
