import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Briefcase,
  Calculator,
  CandlestickChart,
  Compass,
  FileSearch,
  Layers,
  Loader2,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type {
  LlmProvidersRuntimeMeta,
  StockBelongingBoardItem,
  StockRealTimeStateDiagnosis,
  StockResearchWorkspaceBundle,
  StockSectorRelationshipDiagnostic,
  TradingHorizon,
} from '../domain/types';
import {
  TRADING_HORIZON_DEFS,
  computeAllHorizonExpectations,
} from '../core/stockResearchHorizons';
import { StockSearchBar } from './StockSearchBar';
import { StockResearchAiTab } from './stock-research/StockResearchAiTab';
import { StockResearchFundamentalTab } from './stock-research/StockResearchFundamentalTab';
import { StockResearchMicroTab } from './stock-research/StockResearchMicroTab';
import { StockResearchRealtimeStateCard } from './stock-research/StockResearchRealtimeStateCard';
import { StockResearchSectorTab } from './stock-research/StockResearchSectorTab';
import { StockResearchTacticalTab } from './stock-research/StockResearchTacticalTab';

export type StockResearchSubTab = 'micro' | 'tactical' | 'sector' | 'synthesis';

const SUB_TABS: Array<{
  id: StockResearchSubTab;
  label: string;
  icon: typeof Activity;
}> = [
  { id: 'micro', label: '盘口分时与成交', icon: Activity },
  { id: 'tactical', label: '中短周期与场内外', icon: TrendingUp },
  { id: 'sector', label: '板块联动与同业', icon: Compass },
  { id: 'synthesis', label: '估值财报与AI研判', icon: Sparkles },
];

function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(2);
}

function fmtSignedPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtCnyShort(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(0)}万`;
  return `${sign}${abs.toFixed(0)}元`;
}

export interface StockResearchPanelProps {
  requestedSymbol: string;
  requestedSubTab?: StockResearchSubTab | null;
  requestNonce?: number;
  recentSymbols: string[];
  deepseekConfigured: boolean;
  deepseekModel: string;
  llmProviders?: LlmProvidersRuntimeMeta | null;
  onSelectSymbol: (symbol: string) => void;
  onNavigateToTerminal: (symbol: string) => void;
  onNavigateToMarketSector: (sector?: string | null) => void;
  onNavigateToQuant: (symbol: string) => void;
  onNavigateToIntelligence: (symbol: string) => void;
}

export const StockResearchPanel: React.FC<StockResearchPanelProps> = ({
  requestedSymbol,
  requestedSubTab,
  requestNonce = 0,
  recentSymbols,
  deepseekConfigured,
  deepseekModel,
  llmProviders,
  onSelectSymbol,
  onNavigateToTerminal,
  onNavigateToMarketSector,
  onNavigateToQuant,
  onNavigateToIntelligence,
}) => {
  const [subTab, setSubTab] = useState<StockResearchSubTab>(requestedSubTab ?? 'micro');
  const [bundle, setBundle] = useState<StockResearchWorkspaceBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Interactive belonging board -> peer relationship & tri-axis real-time state
  const [selectedBoardCode, setSelectedBoardCode] = useState<string | null>(null);
  const [selectedBoardName, setSelectedBoardName] = useState<string | null>(null);
  const [activeSectorRelation, setActiveSectorRelation] =
    useState<StockSectorRelationshipDiagnostic | null>(null);
  const [activeRealtimeState, setActiveRealtimeState] =
    useState<StockRealTimeStateDiagnosis | null>(null);
  const [refreshingRealtime, setRefreshingRealtime] = useState(false);
  const [peersLoading, setPeersLoading] = useState(false);
  const [aiExpandNonce, setAiExpandNonce] = useState(0);

  const [tradingHorizon, setTradingHorizon] = useState<TradingHorizon>(() => {
    try {
      const saved = window.localStorage.getItem('investment-os:stock-research-horizon');
      if (
        saved === 'ULTRA_SHORT' ||
        saved === 'SHORT' ||
        saved === 'MID_SHORT' ||
        saved === 'MEDIUM'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'MID_SHORT';
  });

  const handleChangeHorizon = useCallback((next: TradingHorizon) => {
    setTradingHorizon(next);
    try {
      window.localStorage.setItem('investment-os:stock-research-horizon', next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const allHorizonProfiles = useMemo(() => {
    if (!bundle) return [];
    return computeAllHorizonExpectations(
      bundle.diagnosis,
      bundle.tacticalProfile,
      bundle.micro,
    );
  }, [bundle]);

  const activeHorizonProfile = useMemo(
    () => allHorizonProfiles.find((p) => p.horizon === tradingHorizon) ?? allHorizonProfiles[2] ?? null,
    [allHorizonProfiles, tradingHorizon],
  );

  const aiSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab, requestNonce]);

  const applyWorkspacePayload = useCallback((ws: StockResearchWorkspaceBundle) => {
    setBundle(ws);
    setSelectedBoardCode(ws.realtimeState?.sectorRelationState?.boardCode ?? ws.micro?.primaryBoardCode ?? null);
    setSelectedBoardName(ws.realtimeState?.sectorRelationState?.boardName ?? ws.micro?.primaryBoardName ?? null);
    setActiveSectorRelation(ws.primarySectorRelation ?? null);
    setActiveRealtimeState(ws.realtimeState ?? null);
  }, []);

  const loadWorkspace = useCallback(
    async (symbol: string, autoSync = true) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/stock-research/workspace?symbol=${encodeURIComponent(symbol)}&autoSync=${autoSync ? '1' : '0'}`,
        );
        const json = (await res.json()) as StockResearchWorkspaceBundle & { error?: string };
        if (!res.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        applyWorkspacePayload(json);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '加载个股深度研究工作台失败');
      } finally {
        setLoading(false);
      }
    },
    [applyWorkspacePayload],
  );

  useEffect(() => {
    void loadWorkspace(requestedSymbol, true);
  }, [requestedSymbol, loadWorkspace]);

  const handleFullSync = useCallback(async () => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/stock-research/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: requestedSymbol,
          boardCode: selectedBoardCode,
          includeFundamentals: true,
        }),
      });
      const json = (await res.json()) as StockResearchWorkspaceBundle & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      applyWorkspacePayload(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '全维盘口与基本面同步失败');
    } finally {
      setSyncing(false);
    }
  }, [requestedSymbol, selectedBoardCode, applyWorkspacePayload]);

  const handleRefreshRealtime = useCallback(async () => {
    setRefreshingRealtime(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/stock-research/realtime-state/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: requestedSymbol,
          boardCode: selectedBoardCode,
        }),
      });
      const json = (await res.json()) as StockResearchWorkspaceBundle & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      applyWorkspacePayload(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '刷新实时状态失败');
    } finally {
      setRefreshingRealtime(false);
    }
  }, [requestedSymbol, selectedBoardCode, applyWorkspacePayload]);

  const handleSelectBoard = async (board: StockBelongingBoardItem) => {
    setSelectedBoardCode(board.boardCode);
    setSelectedBoardName(board.boardName);
    setPeersLoading(true);
    try {
      const res = await fetch(
        `/api/stock-research/board-peers?symbol=${encodeURIComponent(requestedSymbol)}&boardCode=${encodeURIComponent(board.boardCode)}`,
      );
      const json = (await res.json()) as {
        relationship?: StockSectorRelationshipDiagnostic | null;
        realtimeState?: StockRealTimeStateDiagnosis | null;
      };
      if (res.ok) {
        if (json.relationship !== undefined) {
          setActiveSectorRelation(json.relationship);
        }
        if (json.realtimeState) {
          setActiveRealtimeState(json.realtimeState);
        }
      }
    } finally {
      setPeersLoading(false);
    }
  };

  const book = bundle?.micro?.orderBook ?? null;
  const displayPrice = book?.lastPrice ?? bundle?.diagnosis.currentPrice ?? null;
  const changePct = book?.changePct ?? bundle?.diagnosis.technicals?.changePct ?? null;
  const up = (changePct ?? 0) > 0;
  const down = (changePct ?? 0) < 0;

  const liveMicroCount =
    bundle?.micro?.channelStatus.filter((c) => c.status === 'LIVE').length ?? 0;

  const triggeredTrapsCount =
    bundle?.tacticalProfile?.traps.filter((t) => t.triggered).length ?? 0;

  return (
    <div className="space-y-4">
      {/* Top Unified Individual Stock Hero Header */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3.5 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-xl">
                {bundle?.secName ?? requestedSymbol}
              </h1>
              <span className="font-mono text-sm font-medium text-slate-500 dark:text-slate-400">
                {bundle?.symbol ?? requestedSymbol}
              </span>
              {bundle?.board && (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {bundle.board}
                </span>
              )}
              {bundle?.stStatus && bundle.stStatus !== 'NORMAL' && (
                <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  {bundle.stStatus}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              交易日 {bundle?.asOfDate ?? '—'} · 实时通道 {liveMicroCount}/4 在线 ·{' '}
              {bundle?.tacticalProfile
                ? `中短周期：${bundle.tacticalProfile.cycleLabel} · 避坑预警 ${triggeredTrapsCount} 项`
                : '同步中'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="hidden md:block">
              <StockSearchBar
                compact
                clearOnSelect
                selectedSymbol={requestedSymbol}
                className="w-64"
                ariaLabel="切换个股研究标的"
                placeholder="搜代码 / 名称 / 拼音切换标的..."
                onSelectSymbol={onSelectSymbol}
              />
            </div>
            <button
              type="button"
              onClick={handleFullSync}
              disabled={syncing}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 sm:min-h-0 sm:w-auto sm:py-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? '全维同步中...' : '一键同步全维数据'}</span>
            </button>
          </div>
        </div>

        {/* Hero Price + Micro Quick Metrics */}
        <div className="mt-3.5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:flex lg:flex-wrap lg:items-end lg:justify-between lg:gap-x-5 lg:gap-y-2">
          <div className="col-span-2 flex items-baseline gap-2.5 sm:col-span-3 lg:col-span-1">
            <span
              className={`font-mono text-2xl font-bold tabular-nums whitespace-nowrap sm:text-3xl ${
                up
                  ? 'text-rose-600 dark:text-rose-400'
                  : down
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {fmtPrice(displayPrice)}
            </span>
            <span
              className={`font-mono text-sm font-semibold tabular-nums whitespace-nowrap ${
                up
                  ? 'text-rose-600 dark:text-rose-400'
                  : down
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {fmtSignedPct(changePct)}
            </span>
            {book?.changeAmt !== null && book?.changeAmt !== undefined && (
              <span className="font-mono text-xs tabular-nums whitespace-nowrap text-slate-500">
                ({book.changeAmt > 0 ? '+' : ''}
                {book.changeAmt.toFixed(2)})
              </span>
            )}
          </div>

          <div>
            <div className="text-[11px] whitespace-nowrap text-slate-500 dark:text-slate-400">日内均价 (VWAP)</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-amber-600 dark:text-amber-400">
              {fmtPrice(book?.avgPrice)}
            </div>
          </div>
          <div>
            <div className="text-[11px] whitespace-nowrap text-slate-500 dark:text-slate-400">成交额</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-100">
              {fmtCnyShort(book?.turnoverCny)}
            </div>
          </div>
          <div>
            <div className="text-[11px] whitespace-nowrap text-slate-500 dark:text-slate-400">换手 / 量比</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-100">
              {book?.turnoverRatePct !== null && book?.turnoverRatePct !== undefined
                ? `${book.turnoverRatePct.toFixed(2)}%`
                : '—'}{' '}
              / {book?.volumeRatio !== null && book?.volumeRatio !== undefined ? book.volumeRatio.toFixed(2) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] whitespace-nowrap text-slate-500 dark:text-slate-400">PE(动) / 流通市值</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-100">
              {book?.peDynamic !== null && book?.peDynamic !== undefined ? book.peDynamic.toFixed(1) : '—'} /{' '}
              {fmtCnyShort(book?.circMvCny)}
            </div>
          </div>
          <div>
            <div className="text-[11px] whitespace-nowrap text-slate-500 dark:text-slate-400">涨停 / 跌停</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-100">
              {fmtPrice(book?.limitUpPrice)} / {fmtPrice(book?.limitDownPrice)}
            </div>
          </div>
          <div>
            <div className="text-[11px] whitespace-nowrap text-slate-500 dark:text-slate-400">360° 综合评分</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-sky-700 dark:text-sky-300">
              {bundle?.diagnosis.compositeScore ?? '—'} / 100
            </div>
          </div>
        </div>

        {/* Portfolio Holding Context + Quick Switch Chips */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <Briefcase className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            {bundle?.portfolioHolding ? (
              <span className="font-mono tabular-nums">
                {bundle.portfolioHolding.portfolioName} 持仓{' '}
                <strong>{bundle.portfolioHolding.heldShares.toLocaleString('zh-CN')}</strong> 股（可卖{' '}
                {bundle.portfolioHolding.sellableShares.toLocaleString('zh-CN')} 股）· 成本{' '}
                {fmtPrice(bundle.portfolioHolding.avgCostCny)} · 占比{' '}
                {bundle.portfolioHolding.weightPct ?? '--'}% · 浮盈亏{' '}
                <strong
                  className={
                    (bundle.portfolioHolding.unrealizedPnlCny ?? 0) >= 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }
                >
                  {fmtCnyShort(bundle.portfolioHolding.unrealizedPnlCny)} (
                  {fmtSignedPct(bundle.portfolioHolding.unrealizedPnlPct)})
                </strong>
              </span>
            ) : (
              <span>当前个人实盘账簿暂未持有该标的（只读研判模式，严禁自动委托）</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {recentSymbols.slice(0, 5).map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => onSelectSymbol(sym)}
                className={`min-h-[30px] rounded border px-2 py-0.5 font-mono text-[11px] sm:min-h-0 ${
                  sym === requestedSymbol
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {sym}
              </button>
            ))}
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {bundle && activeRealtimeState && (
        <StockResearchRealtimeStateCard
          realtimeState={activeRealtimeState}
          belongingBoards={bundle.micro?.belongingBoards ?? []}
          selectedBoardCode={selectedBoardCode}
          llmProviders={llmProviders}
          refreshing={refreshingRealtime || syncing}
          peersLoading={peersLoading}
          onRefreshRealtime={() => void handleRefreshRealtime()}
          onSelectBoard={(b) => void handleSelectBoard(b)}
          onSelectSymbol={onSelectSymbol}
          onRealtimeStateUpdated={(updatedRt) => {
            setActiveRealtimeState(updatedRt);
            setBundle((prev) =>
              prev
                ? {
                    ...prev,
                    realtimeState: updatedRt,
                  }
                : prev,
            );
          }}
          onOpenMicroTab={() => setSubTab('micro')}
          onOpenTacticalTab={() => setSubTab('tactical')}
          onOpenSectorTab={() => setSubTab('sector')}
        />
      )}

      {/* Sub-Tab Strip + Trading Horizon Switcher + Cross-Module Deep Links */}
      <div className="space-y-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {SUB_TABS.map((t) => {
              const Icon = t.icon;
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div
            data-testid="trading-horizon-switcher"
            className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950"
          >
            {TRADING_HORIZON_DEFS.map((h) => {
              const active = tradingHorizon === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  data-testid={`horizon-btn-${h.id}`}
                  onClick={() => handleChangeHorizon(h.id)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-sky-600 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {h.shortLabel}
                  <span className="ml-1 font-mono text-[10px] opacity-70">{h.daysLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-500 dark:text-slate-400">
            当前研究视角：
            <strong className="ml-1 font-medium text-slate-800 dark:text-slate-200">
              {activeHorizonProfile?.label ?? '中短趋势（10–30日）'}
            </strong>
            <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
            <span>所有量价、资金与预期定价均随交易周期联动切换</span>
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigateToIntelligence(bundle?.symbol ?? requestedSymbol)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-200 bg-white px-2.5 py-1 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <FileSearch className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>DeepSeek 情报（8源/公告）</span>
              <ArrowRight className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateToTerminal(bundle?.symbol ?? requestedSymbol)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-200 bg-white px-2.5 py-1 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <CandlestickChart className="h-3.5 w-3.5 text-slate-500" />
              <span>K 线终端</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateToQuant(bundle?.symbol ?? requestedSymbol)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-200 bg-white px-2.5 py-1 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <Calculator className="h-3.5 w-3.5 text-slate-500" />
              <span>量化 DCF</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onNavigateToMarketSector(
                  bundle?.leaderContext.industryName ?? selectedBoardName ?? null,
                )
              }
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-200 bg-white px-2.5 py-1 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <Layers className="h-3.5 w-3.5 text-slate-500" />
              <span>大盘与板块</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {loading && !bundle ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white py-16 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
          <span>正在聚合 {requestedSymbol} 实盘盘口、中短周期、场内外资金与板块联动关系...</span>
        </div>
      ) : bundle ? (
        <>
          {subTab === 'micro' && (
            <StockResearchMicroTab
              symbol={bundle.symbol}
              micro={bundle.micro}
              capitalHorizons={bundle.capitalHorizons}
              primeCost20d={bundle.tacticalProfile.insideOutside.primeCost20d}
              tradingHorizon={tradingHorizon}
              syncing={syncing}
              onSync={handleFullSync}
            />
          )}
          {subTab === 'tactical' && (
            <StockResearchTacticalTab
              symbol={bundle.symbol}
              tactical={bundle.tacticalProfile}
              technicals={bundle.diagnosis.technicals}
              diagnosis={bundle.diagnosis}
              dailyBars={bundle.dailyBars}
              portfolioHolding={bundle.portfolioHolding}
              tradingHorizon={tradingHorizon}
              syncing={syncing}
              onSync={handleFullSync}
            />
          )}
          {subTab === 'sector' && (
            <StockResearchSectorTab
              symbol={bundle.symbol}
              micro={bundle.micro}
              leaderContext={bundle.leaderContext}
              selectedBoardCode={selectedBoardCode}
              selectedBoardName={selectedBoardName}
              sectorRelation={activeSectorRelation}
              realtimeState={activeRealtimeState}
              tradingHorizon={tradingHorizon}
              peersLoading={peersLoading}
              onSelectBoard={handleSelectBoard}
              onSelectSymbol={onSelectSymbol}
              onNavigateToMarketSector={onNavigateToMarketSector}
            />
          )}
          {subTab === 'synthesis' && (
            <div className="space-y-4">
              <div ref={aiSectionRef}>
                <StockResearchAiTab
                  symbol={bundle.symbol}
                  secName={bundle.secName}
                  forecasts={bundle.stockForecasts}
                  qaMessages={bundle.qaMessages}
                  deepseekConfigured={deepseekConfigured}
                  deepseekModel={deepseekModel}
                  llmProviders={llmProviders}
                  tradingHorizon={tradingHorizon}
                  expandNonce={aiExpandNonce}
                  onRefreshWorkspace={() => void loadWorkspace(bundle.symbol, false)}
                />
              </div>

              <StockResearchFundamentalTab
                symbol={bundle.symbol}
                diagnosis={bundle.diagnosis}
                midShortFactors={bundle.midShortFactors}
                financials={bundle.financials}
                tradingHorizon={tradingHorizon}
                horizonProfile={activeHorizonProfile}
                allHorizonProfiles={allHorizonProfiles}
                onChangeTradingHorizon={handleChangeHorizon}
                syncing={syncing}
                onSync={handleFullSync}
                onNavigateToTerminal={onNavigateToTerminal}
                onNavigateToQuant={onNavigateToQuant}
                onNavigateToMarketSector={onNavigateToMarketSector}
                onJumpToAiTab={() => {
                  setAiExpandNonce((n) => n + 1);
                  aiSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              />

              {/* External Intelligence Cross-Link Banner (intentionally delegates 8-source intel & announcements to DeepSeek 情报) */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="text-slate-600 dark:text-slate-300">
                  法定公告、巨潮 PDF 原文与 8 源异动情报已归口至一级功能「DeepSeek 情报」（当前本地已缓存{' '}
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    {bundle.announcements.length}
                  </strong>{' '}
                  份公告与{' '}
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    {bundle.intelligenceEvents.length}
                  </strong>{' '}
                  条情报）。
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateToIntelligence(bundle.symbol)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 sm:min-h-0"
                >
                  <FileSearch className="h-3.5 w-3.5" />
                  <span>前往 DeepSeek 情报核查公告与舆情</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
};
