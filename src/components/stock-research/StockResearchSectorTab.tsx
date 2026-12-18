import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  Compass,
  Flame,
  Layers,
  Loader2,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type {
  StockBelongingBoardItem,
  StockPeerEnrichedRow,
  StockRealTimeStateDiagnosis,
  StockResearchLeaderLinkContext,
  StockResearchMicroSnapshot,
  StockSectorRelationshipDiagnostic,
  TradingHorizon,
} from '../../domain/types';
import {
  PeerPercentileBars,
  PeerRankingBarChart,
  ThemeResonanceBarChart,
} from './StockResearchCharts';

function fmtSignedPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtYiWan(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = signed ? (v > 0 ? '+' : v < 0 ? '-' : '') : v < 0 ? '-' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(0)}万`;
  return `${sign}${abs.toFixed(0)}`;
}

function pctTone(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'text-slate-600 dark:text-slate-300';
  if (v > 0) return 'text-rose-600 dark:text-rose-400';
  if (v < 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-600 dark:text-slate-300';
}

function relationTone(label: StockSectorRelationshipDiagnostic['relationLabel']): string {
  switch (label) {
    case '板块领涨核心':
    case '主升同频共振':
      return 'border-rose-300 bg-rose-50/75 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200';
    case '逆势抗跌独狼':
      return 'border-sky-300 bg-sky-50/75 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200';
    case '掉队滞涨跟风':
      return 'border-amber-300 bg-amber-50/75 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200';
    case '放量拖累补跌':
    case '同步弱势调整':
      return 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200';
    default:
      return 'border-slate-200 bg-slate-50/70 text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100';
  }
}

const PeerEcosystemScatter: React.FC<{
  peers: StockPeerEnrichedRow[];
  boardAvgPct: number | null;
  targetSymbol: string;
  onSelectSymbol: (sym: string) => void;
}> = ({ peers, boardAvgPct, targetSymbol, onSelectSymbol }) => {
  const [xAxisMode, setXAxisMode] = useState<'turnover' | 'circMv'>('turnover');
  const [hoverSym, setHoverSym] = useState<string | null>(null);

  const validPoints = useMemo(() => {
    return peers.filter(
      (p) =>
        p.pctChg !== null &&
        Number.isFinite(p.pctChg) &&
        (xAxisMode === 'turnover'
          ? p.turnoverRatePct !== null && Number.isFinite(p.turnoverRatePct)
          : p.circMvCny !== null && p.circMvCny > 0),
    );
  }, [peers, xAxisMode]);

  if (validPoints.length < 3) {
    return (
      <div className="flex h-48 items-center justify-center rounded-md border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
        当前板块同业点位少于 3 只，暂不绘制同业散点象限图。
      </div>
    );
  }

  const rawCircYi = validPoints.map((p) => Math.max(5, (p.circMvCny ?? 0) / 1e8));
  const xValues = validPoints.map((p, i) =>
    xAxisMode === 'turnover' ? p.turnoverRatePct ?? 0 : Math.log10(rawCircYi[i]),
  );
  const minX =
    xAxisMode === 'turnover'
      ? 0
      : Math.min(...xValues) - 0.12;
  const maxX =
    xAxisMode === 'turnover'
      ? Math.max(minX + 1, Math.max(...xValues) * 1.1)
      : Math.max(minX + 0.4, Math.max(...xValues) + 0.12);
  const minY = Math.min(-2, Math.min(...validPoints.map((p) => p.pctChg ?? 0)) - 1);
  const maxY = Math.max(2, Math.max(...validPoints.map((p) => p.pctChg ?? 0)) + 1);

  const W = 900;
  const H = 235;
  const padL = 50;
  const padR = 24;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xAt = (val: number) =>
    padL + ((val - minX) / Math.max(0.05, maxX - minX)) * plotW;
  const yAt = (val: number) =>
    padT + ((maxY - val) / Math.max(0.1, maxY - minY)) * plotH;

  const avgYVal = boardAvgPct ?? 0;
  const zeroY = yAt(0);
  const avgY = yAt(avgYVal);

  const activePeer =
    validPoints.find((p) => p.symbol === hoverSym) ??
    validPoints.find((p) => p.isTarget || p.symbol === targetSymbol) ??
    validPoints[0];

  const maxMainAbs = Math.max(
    1e7,
    ...validPoints.map((p) => Math.abs(p.mainNetCny ?? 0)),
  );

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
          <strong>{activePeer.name}</strong> ({activePeer.symbol}) · {activePeer.peerRole} ·{' '}
          <span className={pctTone(activePeer.pctChg)}>{fmtSignedPct(activePeer.pctChg)}</span> · 换手{' '}
          {activePeer.turnoverRatePct !== null ? `${activePeer.turnoverRatePct.toFixed(2)}%` : '—'} · 流通{' '}
          {fmtYiWan(activePeer.circMvCny)} · 主力{' '}
          <span className={pctTone(activePeer.mainNetCny)}>
            {fmtYiWan(activePeer.mainNetCny, true)}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setXAxisMode('turnover')}
            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
              xAxisMode === 'turnover'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            换手率 × 涨幅
          </button>
          <button
            type="button"
            onClick={() => setXAxisMode('circMv')}
            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
              xAxisMode === 'circMv'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            流通市值(对数) × 涨幅
          </button>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full select-none rounded-md border border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-950/60"
        onMouseLeave={() => setHoverSym(null)}
      >
        <rect x={padL} y={padT} width={plotW} height={plotH} fill="none" stroke="#cbd5e1" strokeWidth="0.6" />
        {/* 0% line */}
        {zeroY >= padT && zeroY <= padT + plotH && (
          <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} stroke="#94a3b8" strokeWidth="0.8" />
        )}
        {/* Board Avg line */}
        {avgY >= padT && avgY <= padT + plotH && (
          <>
            <line
              x1={padL}
              x2={W - padR}
              y1={avgY}
              y2={avgY}
              stroke="#0284c7"
              strokeDasharray="4 3"
              strokeWidth="1"
            />
            <text
              x={W - padR - 4}
              y={avgY - 4}
              textAnchor="end"
              className="fill-sky-600 font-mono text-[10px] dark:fill-sky-400"
            >
              板块均线 {fmtSignedPct(avgYVal)}
            </text>
          </>
        )}

        <text x={padL - 4} y={padT + 9} textAnchor="end" className="fill-rose-600 font-mono text-[9.5px]">
          +{maxY.toFixed(1)}%
        </text>
        <text x={padL - 4} y={padT + plotH} textAnchor="end" className="fill-emerald-600 font-mono text-[9.5px]">
          {minY.toFixed(1)}%
        </text>
        <text x={padL} y={H - 6} className="fill-slate-400 font-mono text-[9.5px]">
          {xAxisMode === 'turnover' ? '低换手' : `${Math.round(Math.min(...rawCircYi))}亿`}
        </text>
        <text x={W - padR} y={H - 6} textAnchor="end" className="fill-slate-400 font-mono text-[9.5px]">
          {xAxisMode === 'turnover' ? `${maxX.toFixed(1)}% 高换手` : `${Math.round(Math.max(...rawCircYi))}亿大盘中军`}
        </text>

        {validPoints.map((p, idx) => {
          const xVal = xValues[idx];
          const cx = xAt(xVal);
          const cy = yAt(p.pctChg ?? 0);
          const isSelf = p.isTarget || p.symbol === targetSymbol;
          const r = isSelf
            ? 8.5
            : 4.5 + Math.min(5.5, (Math.abs(p.mainNetCny ?? 0) / maxMainAbs) * 5.5);
          const fill = isSelf
            ? '#0284c7'
            : (p.mainNetCny ?? 0) >= 0
              ? '#e11d48'
              : '#059669';
          const showLabel = isSelf || idx < 4 || p.symbol === hoverSym;
          return (
            <g
              key={p.symbol}
              onMouseEnter={() => setHoverSym(p.symbol)}
              onClick={() => !isSelf && onSelectSymbol(p.symbol)}
              className={isSelf ? 'cursor-default' : 'cursor-pointer'}
            >
              {isSelf && (
                <circle cx={cx} cy={cy} r={r + 4} fill="none" stroke="#0284c7" strokeWidth="1.5" opacity="0.55" />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill={fill}
                fillOpacity={isSelf ? 0.95 : 0.72}
                stroke={isSelf ? '#ffffff' : 'none'}
                strokeWidth="1.2"
              />
              {showLabel && (
                <text
                  x={isSelf ? cx : cx + (cx > W - 95 ? -r - 4 : r + 4)}
                  y={isSelf ? cy - r - 6 : cy + 3}
                  textAnchor={isSelf ? 'middle' : cx > W - 95 ? 'end' : 'start'}
                  className={`font-sans text-[10px] ${
                    isSelf
                      ? 'fill-sky-700 font-bold dark:fill-sky-300'
                      : 'fill-slate-600 dark:fill-slate-300'
                  }`}
                >
                  {p.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export interface StockResearchSectorTabProps {
  symbol: string;
  micro: StockResearchMicroSnapshot | null;
  leaderContext: StockResearchLeaderLinkContext;
  selectedBoardCode: string | null;
  selectedBoardName: string | null;
  sectorRelation: StockSectorRelationshipDiagnostic | null;
  realtimeState?: StockRealTimeStateDiagnosis | null;
  tradingHorizon?: TradingHorizon;
  peersLoading: boolean;
  onSelectBoard: (board: StockBelongingBoardItem) => void;
  onSelectSymbol: (symbol: string) => void;
  onNavigateToMarketSector: (sector?: string | null) => void;
}

export const StockResearchSectorTab: React.FC<StockResearchSectorTabProps> = ({
  symbol,
  micro,
  leaderContext,
  selectedBoardCode,
  selectedBoardName,
  sectorRelation,
  realtimeState = null,
  peersLoading,
  onSelectBoard,
  onSelectSymbol,
  onNavigateToMarketSector,
}) => {
  const [boardFilter, setBoardFilter] = useState<'ALL' | 'CONCEPT' | 'INDUSTRY' | 'STYLE_REGION'>('ALL');
  const [boardQuery, setBoardQuery] = useState('');
  const [peerSortKey, setPeerSortKey] = useState<'pct' | 'main' | 'turnover' | 'mv'>('pct');

  const boards = useMemo(() => {
    const raw = micro?.belongingBoards ?? [];
    const byType = boardFilter === 'ALL' ? raw : raw.filter((b) => b.boardType === boardFilter);
    const q = boardQuery.trim().toLowerCase();
    return q ? byType.filter((b) => b.boardName.toLowerCase().includes(q)) : byType;
  }, [micro?.belongingBoards, boardFilter, boardQuery]);

  const sortedPeers = useMemo(() => {
    const list = [...(sectorRelation?.peers ?? [])];
    list.sort((a, b) => {
      if (peerSortKey === 'main') return (b.mainNetCny ?? -1e15) - (a.mainNetCny ?? -1e15);
      if (peerSortKey === 'turnover') return (b.turnoverRatePct ?? -1) - (a.turnoverRatePct ?? -1);
      if (peerSortKey === 'mv') return (b.circMvCny ?? -1) - (a.circMvCny ?? -1);
      return (b.pctChg ?? -999) - (a.pctChg ?? -999);
    });
    return list;
  }, [sectorRelation?.peers, peerSortKey]);

  return (
    <div className="space-y-4">
      {/* Part 1: Individual Stock <-> Belonging Sector/Theme Relationship Diagnostic */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Compass className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>个股与所选板块/题材关系状态（{selectedBoardName ?? sectorRelation?.boardName ?? '未匹配'}）</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              定量衡量本股与该板块的超额强弱 (Alpha)、成交虹吸度、同业 4 维身位排名及大盘双环/龙头周期定位
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateToMarketSector(leaderContext.industryName ?? selectedBoardName)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0"
          >
            <span>前往大盘与板块深拆</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Stock-vs-Sector Verdict Banner */}
          <div
            className={`rounded-md border p-3.5 lg:col-span-5 ${
              sectorRelation ? relationTone(sectorRelation.relationLabel) : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60'
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium opacity-80">本股 ↔ 板块共振定性</span>
              <span className="font-mono font-semibold tabular-nums">
                {sectorRelation?.targetPeerRole ? `身位：${sectorRelation.targetPeerRole}` : ''}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
              <span className="text-base font-bold">
                {sectorRelation?.relationLabel ?? '请选择所属板块'}
              </span>
              {sectorRelation?.excessAlphaPct !== null && sectorRelation?.excessAlphaPct !== undefined && (
                <span className="font-mono text-sm font-bold tabular-nums">
                  超额 {fmtSignedPct(sectorRelation.excessAlphaPct)}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed opacity-90">
              {sectorRelation?.relationDetail ?? '请在下方所属板块列表中选择行业或热门概念计算联动强弱。'}
            </p>
            <div className="mt-2.5 border-t border-current/15 pt-2 font-mono text-[11px] tabular-nums">
              板块天气：{sectorRelation?.boardWeatherLabel ?? '—'} · 板块主力{' '}
              {fmtYiWan(sectorRelation?.boardMainNetCny, true)}
              {realtimeState?.sectorRelationState ? ` · ${realtimeState.sectorRelationState.multiBoardResonanceLabel}` : ''}
            </div>
          </div>

          {/* 4-Dimension Real-Time Ranking Inside Peers */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:col-span-7">
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] whitespace-nowrap text-slate-500">同业涨幅排名 / 距龙一</div>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                <span className="whitespace-nowrap">
                  {sectorRelation?.targetRankByPct
                    ? `第 ${sectorRelation.targetRankByPct}/${sectorRelation.peerSampleCount}`
                    : '—'}
                </span>
                {realtimeState?.peerCompetitionState.gapToPctLeaderPct !== null &&
                realtimeState?.peerCompetitionState.gapToPctLeaderPct !== undefined ? (
                  <span className={`whitespace-nowrap text-xs ${pctTone(realtimeState.peerCompetitionState.gapToPctLeaderPct)}`}>
                    ({fmtSignedPct(realtimeState.peerCompetitionState.gapToPctLeaderPct)})
                  </span>
                ) : null}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                本股 <span className={pctTone(sectorRelation?.targetPctChg)}>{fmtSignedPct(sectorRelation?.targetPctChg)}</span> vs 均{' '}
                {fmtSignedPct(sectorRelation?.boardAvgPeerPctChg)}
                {realtimeState?.peerCompetitionState.pctLeader
                  ? ` · 龙一${realtimeState.peerCompetitionState.pctLeader.name}`
                  : ''}
              </div>
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">同业主力资金排名</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {sectorRelation?.targetRankByMainNet
                  ? `第 ${sectorRelation.targetRankByMainNet} / ${sectorRelation.peerSampleCount}`
                  : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                成交占样本 {sectorRelation?.targetTurnoverShareOfSamplePct !== null && sectorRelation?.targetTurnoverShareOfSamplePct !== undefined
                  ? `${sectorRelation.targetTurnoverShareOfSamplePct.toFixed(1)}%`
                  : '—'}
              </div>
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">换手活跃 / 市值体量</div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                换手#{sectorRelation?.targetRankByTurnoverRate ?? '—'} · 市值#{sectorRelation?.targetRankByCircMv ?? '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                龙头周期：{leaderContext.leaderStockCohort ?? leaderContext.leaderCycleStage ?? '常规轮动'}
              </div>
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500">全市场行业排名 / 双环</div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {leaderContext.industryName ?? '未匹配'}
                {leaderContext.industryRank && leaderContext.industryTotalCount
                  ? ` #${leaderContext.industryRank}/${leaderContext.industryTotalCount}`
                  : ''}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                双环：{leaderContext.marketStage}
                {leaderContext.marketSingleStockCapPct ? ` (上限${leaderContext.marketSingleStockCapPct}%)` : ''}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-3">
          <PeerPercentileBars sectorRelation={sectorRelation} />
        </div>

        {(leaderContext.aiDeliberatedSector || leaderContext.aiDeliberatedRole?.trapWarning || leaderContext.dragonTiger) && (
          <div className="mt-3 flex flex-col gap-1.5 rounded-md border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
            {leaderContext.aiDeliberatedSector && (
              <div className="flex items-start gap-1.5">
                <Flame className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>
                  <strong>AI 行业研判 ({leaderContext.aiDeliberatedSector.industry})：</strong>
                  {leaderContext.aiDeliberatedSector.deliberationSummary} · 证伪条件：
                  {leaderContext.aiDeliberatedSector.falsificationCondition}
                </span>
              </div>
            )}
            {leaderContext.dragonTiger && (
              <div className="font-mono text-[11px]">
                龙虎榜席位提示：净买 {fmtYiWan(leaderContext.dragonTiger.netAmountCny, true)} ·{' '}
                {leaderContext.dragonTiger.explanation}
              </div>
            )}
            {leaderContext.aiDeliberatedRole?.trapWarning && (
              <div className="flex items-start gap-1.5">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                <span>
                  <strong>AI 角色排雷：</strong>
                  {leaderContext.aiDeliberatedRole.trapWarning}（证伪：
                  {leaderContext.aiDeliberatedRole.invalidationSignal}）
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Part 2: Peer Ecosystem Scatter Quadrant */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              同板块同题材生态定位图：{sectorRelation?.boardName ?? selectedBoardName ?? '待选择'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              蓝圈为当前个股，红点主力净流入、绿点净流出，点击任意同行节点即可切换研究对象
            </p>
          </div>
          {peersLoading && <Loader2 className="h-4 w-4 animate-spin text-sky-600" />}
        </div>

        <PeerEcosystemScatter
          peers={sectorRelation?.peers ?? []}
          boardAvgPct={sectorRelation?.boardAvgPeerPctChg ?? null}
          targetSymbol={symbol}
          onSelectSymbol={onSelectSymbol}
        />

        {(micro?.belongingBoards.length ?? 0) > 0 && (
          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
            <ThemeResonanceBarChart
              boards={micro?.belongingBoards ?? []}
              selectedBoardCode={selectedBoardCode}
              targetPctChg={sectorRelation?.targetPctChg ?? micro?.orderBook?.changePct ?? null}
              onSelectBoard={onSelectBoard}
            />
          </div>
        )}
      </section>

      {/* Part 3: Belonging Boards Selector (5 cols) + Sortable Peer Matrix (7 cols) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-4 lg:col-span-5">
          <div className="mb-2.5 space-y-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Layers className="h-4 w-4 text-slate-500" />
                <span>所属题材概念与行业 ({micro?.belongingBoards.length ?? 0})</span>
              </h3>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'ALL', label: '全部' },
                    { id: 'CONCEPT', label: '概念' },
                    { id: 'INDUSTRY', label: '行业' },
                    { id: 'STYLE_REGION', label: '风格' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setBoardFilter(tab.id)}
                    className={`min-h-[28px] rounded px-2 py-0.5 text-[11px] font-medium ${
                      boardFilter === tab.id
                        ? 'bg-slate-900 text-white dark:bg-sky-600'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={boardQuery}
                onChange={(e) => setBoardQuery(e.target.value)}
                placeholder="筛选所属概念或行业关键词..."
                className="w-full rounded border border-slate-200 bg-slate-50/70 py-1 pr-2.5 pl-7 text-xs text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              />
            </div>
          </div>

          {boards.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              未匹配到所属板块（可清空过滤条件或同步全维数据）。
            </div>
          ) : (
            <div className="max-h-96 overflow-auto">
              <table className="w-full min-w-[320px] border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-white text-[11px] text-slate-400 dark:bg-slate-900">
                  <tr>
                    <th className="py-1.5 pr-2 font-medium">板块名称</th>
                    <th className="py-1.5 pr-2 text-right font-medium">涨幅%</th>
                    <th className="py-1.5 pr-2 text-right font-medium">主力净流</th>
                    <th className="py-1.5 pr-1 text-right font-medium">领涨</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {boards.map((b) => {
                    const active = selectedBoardCode === b.boardCode;
                    return (
                      <tr
                        key={b.boardCode}
                        onClick={() => onSelectBoard(b)}
                        className={`cursor-pointer transition-colors ${
                          active
                            ? 'bg-sky-50/85 dark:bg-sky-950/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2 pr-2 font-medium text-slate-800 dark:text-slate-200">
                          <div>{b.boardName}</div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {b.boardType === 'INDUSTRY' ? '行业' : b.boardType === 'CONCEPT' ? '概念' : '风格'} · {b.boardCode}
                          </div>
                        </td>
                        <td className={`py-2 pr-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${pctTone(b.pctChg)}`}>
                          {fmtSignedPct(b.pctChg)}
                        </td>
                        <td className={`py-2 pr-2 text-right font-mono tabular-nums whitespace-nowrap ${pctTone(b.mainNetCny)}`}>
                          {fmtYiWan(b.mainNetCny, true)}
                        </td>
                        <td className="py-2 pr-1 text-right whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {b.leadStockName ?? '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-4 lg:col-span-7">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                同业身位与梯队对照表：{selectedBoardName ?? sectorRelation?.boardName ?? '未选择'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                点击同业个股直接切换研究对象
              </p>
            </div>
            <div className="flex items-center gap-1">
              <ArrowUpDown className="mr-0.5 h-3.5 w-3.5 text-slate-400" />
              {(
                [
                  { id: 'pct', label: '涨幅' },
                  { id: 'main', label: '主力' },
                  { id: 'turnover', label: '换手' },
                  { id: 'mv', label: '市值' },
                ] as const
              ).map((sk) => (
                <button
                  key={sk.id}
                  type="button"
                  onClick={() => setPeerSortKey(sk.id)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    peerSortKey === sk.id
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {sk.label}
                </button>
              ))}
            </div>
          </div>

          {sortedPeers.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              暂无该板块同业领涨/对比标的列表
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-md border border-slate-200 bg-slate-50/40 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                <PeerRankingBarChart
                  peers={sortedPeers}
                  sortKey={peerSortKey}
                  targetSymbol={symbol}
                  boardAvgPct={sectorRelation?.boardAvgPeerPctChg ?? null}
                  onSelectSymbol={onSelectSymbol}
                />
              </div>
              <div className="max-h-72 overflow-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-white text-[11px] text-slate-400 dark:border-slate-800 dark:bg-slate-900">
                  <tr>
                    <th className="py-1.5 font-medium">#</th>
                    <th className="py-1.5 font-medium">标的</th>
                    <th className="py-1.5 font-medium">同业定位</th>
                    <th className="py-1.5 text-right font-medium">现价</th>
                    <th className="py-1.5 text-right font-medium">涨幅%</th>
                    <th className="py-1.5 text-right font-medium">换手%</th>
                    <th className="py-1.5 text-right font-medium">主力净流入</th>
                    <th className="py-1.5 text-right font-medium">流通市值</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800/70">
                  {sortedPeers.map((peer, idx) => {
                    const isSelf = peer.isTarget || peer.symbol === symbol;
                    return (
                      <tr
                        key={peer.symbol}
                        onClick={() => !isSelf && onSelectSymbol(peer.symbol)}
                        className={`${
                          isSelf
                            ? 'bg-sky-50/75 font-semibold dark:bg-sky-950/35'
                            : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2 text-slate-400">{idx + 1}</td>
                        <td className="py-2 font-sans">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {peer.name}
                          </span>
                          <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                            {peer.symbol}
                          </span>
                          {isSelf && (
                            <span className="ml-1.5 text-[11px] font-medium text-sky-600 dark:text-sky-400">
                              (本股)
                            </span>
                          )}
                        </td>
                        <td className="py-2 font-sans text-[11px] text-slate-600 dark:text-slate-300">
                          {peer.peerRole}
                        </td>
                        <td className="py-2 text-right text-slate-800 dark:text-slate-200">
                          {peer.price !== null ? peer.price.toFixed(2) : '—'}
                        </td>
                        <td className={`py-2 text-right font-semibold ${pctTone(peer.pctChg)}`}>
                          {fmtSignedPct(peer.pctChg)}
                        </td>
                        <td className="py-2 text-right text-slate-600 dark:text-slate-300">
                          {peer.turnoverRatePct !== null ? `${peer.turnoverRatePct.toFixed(2)}%` : '—'}
                        </td>
                        <td className={`py-2 text-right ${pctTone(peer.mainNetCny)}`}>
                          {fmtYiWan(peer.mainNetCny, true)}
                        </td>
                        <td className="py-2 text-right text-slate-600 dark:text-slate-300">
                          {fmtYiWan(peer.circMvCny)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
