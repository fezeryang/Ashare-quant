/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import {
  Activity,
  Briefcase,
  CandlestickChart,
  FileSearch,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Microscope,
  Moon,
  ShieldCheck,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import { IntelligenceHubPanel, type HubSubTab } from './components/IntelligenceHubPanel';
import { MarketProbePanel } from './components/MarketProbePanel';
import { MarketSectorPanel, type MarketSectorSubTab } from './components/MarketSectorPanel';
import { MarketTerminalPanel } from './components/MarketTerminalPanel';
import { OverviewPanel, type SystemStatusPayload } from './components/OverviewPanel';
import { PortfolioLedgerPanel } from './components/PortfolioLedgerPanel';
import { QuantValuationPanel } from './components/QuantValuationPanel';
import { RiskSandboxPanel } from './components/RiskSandboxPanel';
import {
  StockResearchPanel,
  type StockResearchSubTab,
} from './components/StockResearchPanel';
import { StockSearchBar } from './components/StockSearchBar';
import type { TerminalResearchContext } from './domain/types';

export type WorkspaceTab =
  | 'overview'
  | 'terminal'
  | 'market-structure'
  | 'stock-research'
  | 'intelligence'
  | 'quant'
  | 'ledger'
  | 'probe'
  | 'risk-sandbox';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: '资产与总览', shortLabel: '总览', icon: LayoutDashboard },
  { id: 'terminal', label: '行情终端', shortLabel: '终端', icon: CandlestickChart },
  { id: 'market-structure', label: '大盘与板块', shortLabel: '板块', icon: Layers },
  { id: 'stock-research', label: '个股研究', shortLabel: '个股', icon: Microscope },
  { id: 'intelligence', label: 'DeepSeek 情报', shortLabel: '情报', icon: FileSearch },
  { id: 'quant', label: '量化与估值', shortLabel: '估值', icon: TrendingUp },
  { id: 'ledger', label: '组合账簿', shortLabel: '账簿', icon: Briefcase },
  { id: 'probe', label: '接口探测', shortLabel: '探测', icon: Activity },
  { id: 'risk-sandbox', label: '事前风控与锁', shortLabel: '风控', icon: ShieldCheck },
];

const MOBILE_PRIMARY_TABS: WorkspaceTab[] = [
  'overview',
  'terminal',
  'market-structure',
  'stock-research',
];

const ACTIVE_SYMBOL_STORAGE_KEY = 'investment-os:active-symbol';
const RECENT_SYMBOLS_STORAGE_KEY = 'investment-os:recent-symbols';
const DEFAULT_RECENT_SYMBOLS = ['600519.SH', '600036.SH', '300750.SZ', '002594.SZ'];

function readInitialActiveSymbol(): string {
  try {
    const saved = window.localStorage.getItem(ACTIVE_SYMBOL_STORAGE_KEY);
    if (saved && /^[0-9]{6}\.(SH|SZ|BJ)$/i.test(saved.trim())) {
      return saved.trim().toUpperCase();
    }
  } catch {
    // ignore storage errors
  }
  return '600519.SH';
}

function readInitialRecentSymbols(active: string): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SYMBOLS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .filter((x): x is string => typeof x === 'string' && /^[0-9]{6}\.(SH|SZ|BJ)$/i.test(x.trim()))
          .map((x) => x.trim().toUpperCase());
        return Array.from(new Set([active, ...cleaned])).slice(0, 6);
      }
    }
  } catch {
    // ignore storage errors
  }
  return Array.from(new Set([active, ...DEFAULT_RECENT_SYMBOLS])).slice(0, 6);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [activeSymbol, setActiveSymbol] = useState<string>(() => readInitialActiveSymbol());
  const [recentSymbols, setRecentSymbols] = useState<string[]>(() =>
    readInitialRecentSymbols(readInitialActiveSymbol()),
  );
  const [symbolSyncNonce, setSymbolSyncNonce] = useState(0);
  const [intelligenceTarget, setIntelligenceTarget] = useState<{
    subTab: HubSubTab | null;
    sourceLabel: string | null;
    context: TerminalResearchContext | null;
    nonce: number;
  }>({
    subTab: null,
    sourceLabel: null,
    context: null,
    nonce: 0,
  });
  const [marketSectorTarget, setMarketSectorTarget] = useState<{
    subTab: MarketSectorSubTab | null;
    sector: string | null;
    nonce: number;
  }>({
    subTab: null,
    sector: null,
    nonce: 0,
  });
  const [quantJumpNonce, setQuantJumpNonce] = useState(0);
  const [stockResearchTarget, setStockResearchTarget] = useState<{
    subTab: StockResearchSubTab | null;
    nonce: number;
  }>({ subTab: null, nonce: 0 });
  const [darkMode, setDarkMode] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [systemStatus, setSystemStatus] = useState<SystemStatusPayload | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const commitActiveSymbol = (rawSymbol: string, bumpNonce = false) => {
    const cleaned = rawSymbol.trim().toUpperCase();
    if (!cleaned) return;
    setActiveSymbol(cleaned);
    setRecentSymbols((prev) => {
      const next = [cleaned, ...prev.filter((s) => s !== cleaned)].slice(0, 6);
      try {
        window.localStorage.setItem(ACTIVE_SYMBOL_STORAGE_KEY, cleaned);
        window.localStorage.setItem(RECENT_SYMBOLS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
    if (bumpNonce) {
      setSymbolSyncNonce((n) => n + 1);
    }
  };

  // Always reset scroll position cleanly on top-level workspace switches
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeTab]);

  // Direct top-level tab click clears one-shot redirect nonces so sidebar navigation never replays stale jumps
  const handleSelectWorkspaceTab = (tab: WorkspaceTab) => {
    setIntelligenceTarget((prev) =>
      prev.nonce > 0 ? { ...prev, subTab: null, sourceLabel: null, context: null, nonce: 0 } : prev,
    );
    setMarketSectorTarget((prev) =>
      prev.nonce > 0 ? { ...prev, subTab: null, sector: null, nonce: 0 } : prev,
    );
    setStockResearchTarget((prev) =>
      prev.nonce > 0 ? { ...prev, subTab: null, nonce: 0 } : prev,
    );
    setQuantJumpNonce(0);
    setMobileDrawerOpen(false);
    setActiveTab(tab);
  };

  // Global top search bar: updates activeSymbol across ALL tabs; if on overview/market-structure jumps to terminal, otherwise updates current tab in place
  const handleGlobalSearchStock = (symbol: string) => {
    commitActiveSymbol(symbol, true);
    if (activeTab === 'overview' || activeTab === 'market-structure') {
      setActiveTab('terminal');
    }
  };

  // Explicit navigation to Market Terminal with a specific stock
  const handleNavigateToTerminal = (symbol: string) => {
    commitActiveSymbol(symbol, true);
    setActiveTab('terminal');
  };

  const handleNavigateToIntelligence = (
    ctxOrSymbol: string | TerminalResearchContext,
    options?: { subTab?: HubSubTab; sourceLabel?: string },
  ) => {
    if (typeof ctxOrSymbol === 'string') {
      commitActiveSymbol(ctxOrSymbol, true);
      setIntelligenceTarget((prev) => ({
        subTab: options?.subTab ?? 'factor-qa',
        sourceLabel: options?.sourceLabel ?? '大盘与板块',
        context: null,
        nonce: prev.nonce + 1,
      }));
    } else {
      commitActiveSymbol(ctxOrSymbol.symbol, true);
      setIntelligenceTarget((prev) => ({
        subTab: options?.subTab ?? 'harness',
        sourceLabel: options?.sourceLabel ?? '行情终端',
        context: ctxOrSymbol,
        nonce: prev.nonce + 1,
      }));
    }
    setActiveTab('intelligence');
  };

  const handleNavigateToMarketSector = (options?: {
    subTab?: MarketSectorSubTab;
    sector?: string;
  }) => {
    setMarketSectorTarget((prev) => ({
      subTab: options?.subTab ?? (options?.sector ? 'sector-detail' : 'overview'),
      sector: options?.sector ?? null,
      nonce: prev.nonce + 1,
    }));
    setActiveTab('market-structure');
  };

  const handleNavigateToQuant = (symbol: string) => {
    commitActiveSymbol(symbol, true);
    setQuantJumpNonce((n) => n + 1);
    setActiveTab('quant');
  };

  const handleNavigateToStockResearch = (
    symbol?: string,
    subTab?: StockResearchSubTab,
  ) => {
    if (symbol) commitActiveSymbol(symbol, true);
    setStockResearchTarget((prev) => ({
      subTab: subTab ?? null,
      nonce: prev.nonce + 1,
    }));
    setActiveTab('stock-research');
  };

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const refreshSystemStatus = () => {
    setStatusLoading(true);
    fetch('/api/system/status')
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        setSystemStatus(data as SystemStatusPayload);
        setStatusError(null);
      })
      .catch((err) => {
        setStatusError(err instanceof Error ? err.message : '无法连接服务端状态接口');
      })
      .finally(() => {
        setStatusLoading(false);
      });
  };

  useEffect(() => {
    refreshSystemStatus();
  }, []);

  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar (240px) */}
        <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:sticky md:top-0 md:flex md:h-screen">
          <div className="flex h-14 items-center border-b border-slate-200 px-5 dark:border-slate-800">
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Investment OS
            </span>
          </div>

          {/* Unified Global Active Symbol Context Card */}
          <div
            data-testid="global-active-symbol-card"
            className="border-b border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>当前联动标的</span>
              <span className="font-mono text-[10px] text-sky-700 dark:text-sky-400">跨模块同步</span>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span
                data-testid="global-active-symbol-value"
                className="font-mono text-sm font-semibold tracking-tight text-slate-900 tabular-nums dark:text-slate-100"
              >
                {activeSymbol}
              </span>
              {activeTab !== 'terminal' && (
                <button
                  type="button"
                  onClick={() => handleNavigateToTerminal(activeSymbol)}
                  className="text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-400"
                >
                  看K线 →
                </button>
              )}
            </div>
            {recentSymbols.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-1" aria-label="最近切换标的">
                {recentSymbols
                  .filter((s) => s !== activeSymbol)
                  .slice(0, 3)
                  .map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => commitActiveSymbol(sym, true)}
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 transition-colors hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-sky-600 dark:hover:text-sky-300"
                    >
                      {sym.slice(0, 6)}
                    </button>
                  ))}
              </div>
            )}
          </div>

          <nav aria-label="主工作区导航" className="flex-1 space-y-1 p-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectWorkspaceTab(item.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-slate-200 p-4 text-xs dark:border-slate-800">
            <div className="flex items-center justify-between gap-2 font-medium text-slate-700 dark:text-slate-300">
              <span>AI 引擎</span>
              <span
                className={`truncate font-mono text-[11px] ${
                  (systemStatus?.llmProviders?.anyConfigured ?? systemStatus?.deepseekConfigured)
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {systemStatus?.llmProviders?.anyConfigured
                  ? [
                      systemStatus.llmProviders.deepseek.configured ? 'DeepSeek' : null,
                      systemStatus.llmProviders.minimax.configured ? 'MiniMax' : null,
                    ]
                      .filter(Boolean)
                      .join(' / ')
                  : systemStatus?.deepseekConfigured
                    ? systemStatus.deepseekModel
                    : '待配置密钥'}
              </span>
            </div>
            <div className="mt-1.5 text-slate-500 dark:text-slate-400">
              {systemStatus?.killSwitch?.active
                ? '全局急停锁：已激活'
                : '实盘委托：只读复核模式'}
            </div>
          </div>
        </aside>

        {/* Main Shell */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="flex h-13 items-center justify-between gap-2.5 border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900 sm:h-14 sm:gap-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-1.5 text-sm sm:gap-2">
              <span className="font-display text-[15px] font-bold tracking-tight text-slate-900 dark:text-slate-100 md:hidden whitespace-nowrap">
                Investment OS
              </span>
              <span className="text-slate-400 md:hidden" aria-hidden="true">/</span>
              <span className="truncate text-[13px] font-medium text-slate-700 dark:text-slate-200 sm:text-sm">
                {currentNav.label}
              </span>
            </div>

            <div className="hidden flex-1 max-w-md md:block">
              <StockSearchBar
                compact
                clearOnSelect
                selectedSymbol={activeSymbol}
                ariaLabel="全局搜股并跨模块同步当前标的"
                placeholder={`全局切换标的（当前 ${activeSymbol}）：代码 / 名称 / 拼音`}
                onSelectSymbol={handleGlobalSearchStock}
              />
            </div>

            <div className="hidden items-center gap-2 text-xs text-slate-500 dark:text-slate-400 xl:flex shrink-0">
              <span>{systemStatus?.marketSession?.phaseLabel ?? '中国 A 股'}</span>
              <span aria-hidden="true">·</span>
              <span>CNY</span>
              <span aria-hidden="true">·</span>
              <span>Asia/Shanghai</span>
            </div>

            <div className="flex items-center gap-2 shrink-0 sm:gap-3">
              <button
                type="button"
                onClick={() => setDarkMode((prev) => !prev)}
                aria-label={darkMode ? '切换为浅色主题' : '切换为深色主题'}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:gap-2"
              >
                {darkMode ? (
                  <>
                    <Sun className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                    <span>浅色<span className="hidden sm:inline">主题</span></span>
                  </>
                ) : (
                  <>
                    <Moon className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                    <span>深色<span className="hidden sm:inline">主题</span></span>
                  </>
                )}
              </button>
            </div>
          </header>

          {/* Mobile Search & Active Symbol Strip */}
          <div className="border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900 md:hidden">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <StockSearchBar
                  compact
                  clearOnSelect
                  selectedSymbol={activeSymbol}
                  ariaLabel="移动端全局搜股"
                  placeholder={`搜代码/名称/拼音切换（当前 ${activeSymbol}）`}
                  onSelectSymbol={handleGlobalSearchStock}
                />
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label={`当前标的 ${activeSymbol}，打开工作区与标的快捷切换`}
                className="inline-flex min-h-[42px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-700 transition-colors active:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <span>{activeSymbol.slice(0, 6)}</span>
              </button>
            </div>
          </div>

          {/* Main Content Viewport */}
          <main className="mx-auto w-full max-w-[1380px] flex-1 px-3 pt-3 pb-24 sm:p-6 md:pb-8 lg:p-8">
            {activeTab === 'overview' && (
              <OverviewPanel
                systemStatus={systemStatus}
                loading={statusLoading}
                error={statusError}
                activeSymbol={activeSymbol}
                recentSymbols={recentSymbols}
                onSelectSymbol={(sym) => commitActiveSymbol(sym, true)}
                onRefresh={refreshSystemStatus}
                onNavigate={handleSelectWorkspaceTab}
                onNavigateToQuant={handleNavigateToQuant}
                onNavigateToStockResearch={handleNavigateToStockResearch}
                onNavigateToIntelligence={(sym) =>
                  handleNavigateToIntelligence(sym, {
                    subTab: 'stock-forecast',
                    sourceLabel: '资产与总览',
                  })
                }
              />
            )}
            {activeTab === 'terminal' && (
              <MarketTerminalPanel
                darkMode={darkMode}
                requestedSymbol={activeSymbol}
                requestNonce={symbolSyncNonce}
                tushareConfigured={Boolean(systemStatus?.tushareConfigured)}
                onSymbolChange={(sym) => commitActiveSymbol(sym, false)}
                onNavigateToStockResearch={(sym) => handleNavigateToStockResearch(sym, 'micro')}
                onNavigateToIntelligence={(ctx) =>
                  handleNavigateToIntelligence(ctx, { subTab: 'harness', sourceLabel: '行情终端' })
                }
                onNavigateToStockForecast={(sym) =>
                  handleNavigateToIntelligence(sym, {
                    subTab: 'stock-forecast',
                    sourceLabel: '行情终端前瞻舱',
                  })
                }
                onNavigateToMarketSector={(sector) =>
                  handleNavigateToMarketSector({
                    subTab: sector ? 'sector-detail' : 'overview',
                    sector,
                  })
                }
                onNavigateToQuant={handleNavigateToQuant}
                sessionLabel={
                  systemStatus?.marketSession
                    ? `${systemStatus.marketSession.shanghaiDate} ${systemStatus.marketSession.phaseLabel}`
                    : undefined
                }
              />
            )}
            {activeTab === 'market-structure' && (
              <MarketSectorPanel
                deepseekConfigured={Boolean(systemStatus?.deepseekConfigured)}
                deepseekModel={systemStatus?.deepseekModel ?? 'deepseek-chat'}
                llmProviders={systemStatus?.llmProviders}
                requestedSubTab={marketSectorTarget.subTab}
                requestedSector={marketSectorTarget.sector}
                requestNonce={marketSectorTarget.nonce}
                onNavigateToTerminal={handleNavigateToTerminal}
                onNavigateToIntelligence={(sym, subTab) =>
                  handleNavigateToIntelligence(sym, {
                    subTab: subTab ?? 'stock-forecast',
                    sourceLabel: '大盘与板块',
                  })
                }
              />
            )}
            {activeTab === 'stock-research' && (
              <StockResearchPanel
                requestedSymbol={activeSymbol}
                requestedSubTab={stockResearchTarget.subTab}
                requestNonce={stockResearchTarget.nonce}
                recentSymbols={recentSymbols}
                deepseekConfigured={Boolean(systemStatus?.deepseekConfigured)}
                deepseekModel={systemStatus?.deepseekModel ?? 'deepseek-chat'}
                llmProviders={systemStatus?.llmProviders}
                onSelectSymbol={(sym) => commitActiveSymbol(sym, true)}
                onNavigateToTerminal={handleNavigateToTerminal}
                onNavigateToMarketSector={(sector) =>
                  handleNavigateToMarketSector({
                    subTab: sector ? 'sector-detail' : 'overview',
                    sector: sector ?? undefined,
                  })
                }
                onNavigateToQuant={handleNavigateToQuant}
                onNavigateToIntelligence={(sym) =>
                  handleNavigateToIntelligence(sym, {
                    subTab: 'events',
                    sourceLabel: '个股研究',
                  })
                }
              />
            )}
            {activeTab === 'intelligence' && (
              <IntelligenceHubPanel
                requestedSymbol={activeSymbol}
                requestedSubTab={intelligenceTarget.subTab}
                requestedSourceLabel={intelligenceTarget.sourceLabel}
                requestedContext={intelligenceTarget.context}
                requestNonce={intelligenceTarget.nonce}
                onSymbolChange={(sym) => commitActiveSymbol(sym, false)}
                onNavigateToTerminal={handleNavigateToTerminal}
                onOpenLeaderCycle={() =>
                  handleNavigateToMarketSector({ subTab: 'leader-cycle' })
                }
              />
            )}
            {activeTab === 'quant' && (
              <QuantValuationPanel
                requestedSymbol={activeSymbol}
                requestNonce={quantJumpNonce}
                onSymbolChange={(sym) => commitActiveSymbol(sym, false)}
                onNavigateToTerminal={handleNavigateToTerminal}
                onNavigateToIntelligence={(sym) =>
                  handleNavigateToIntelligence(sym, {
                    subTab: 'stock-forecast',
                    sourceLabel: '量化与估值',
                  })
                }
                onNavigateToMarketSector={() =>
                  handleNavigateToMarketSector({ subTab: 'overview' })
                }
              />
            )}
            {activeTab === 'ledger' && (
              <PortfolioLedgerPanel
                activeSymbol={activeSymbol}
                onSymbolChange={(sym) => commitActiveSymbol(sym, false)}
              />
            )}
            {activeTab === 'probe' && (
              <MarketProbePanel
                requestedSymbol={activeSymbol}
                onSymbolChange={(sym) => commitActiveSymbol(sym, false)}
              />
            )}
            {activeTab === 'risk-sandbox' && (
              <RiskSandboxPanel
                requestedSymbol={activeSymbol}
                onSymbolChange={(sym) => commitActiveSymbol(sym, false)}
              />
            )}
          </main>
        </div>
      </div>

      {/* Mobile Fixed Bottom Thumb Navigation Bar (<= 15% sticky viewport budget) */}
      <nav
        aria-label="移动端主工作区底部导航"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 md:hidden"
      >
        <div className="grid h-[62px] grid-cols-5">
          {MOBILE_PRIMARY_TABS.map((tabId) => {
            const item = NAV_ITEMS.find((n) => n.id === tabId)!;
            const Icon = item.icon;
            const isActive = activeTab === item.id && !mobileDrawerOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectWorkspaceTab(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 px-1 transition-colors ${
                  isActive
                    ? 'text-sky-700 dark:text-sky-400'
                    : 'text-slate-500 active:bg-slate-100 dark:text-slate-400 dark:active:bg-slate-800'
                }`}
              >
                <Icon className={`h-5 w-5 ${isActive ? 'stroke-[2.25]' : ''}`} aria-hidden="true" />
                <span className={`text-[11px] leading-none ${isActive ? 'font-semibold' : 'font-medium'}`}>
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
          {(() => {
            const isSecondaryActive = !MOBILE_PRIMARY_TABS.includes(activeTab);
            return (
              <button
                type="button"
                data-testid="mobile-nav-more-btn"
                aria-expanded={mobileDrawerOpen}
                onClick={() => setMobileDrawerOpen((prev) => !prev)}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 px-1 transition-colors ${
                  mobileDrawerOpen || isSecondaryActive
                    ? 'text-sky-700 dark:text-sky-400'
                    : 'text-slate-500 active:bg-slate-100 dark:text-slate-400 dark:active:bg-slate-800'
                }`}
              >
                {isSecondaryActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-[28%] h-1.5 w-1.5 rounded-full bg-sky-600 dark:bg-sky-400"
                  />
                )}
                <LayoutGrid className="h-5 w-5" aria-hidden="true" />
                <span className={`text-[11px] leading-none ${isSecondaryActive ? 'font-semibold' : 'font-medium'}`}>
                  全部
                </span>
              </button>
            );
          })()}
        </div>
      </nav>

      {/* Mobile Bottom Sheet Drawer: All 8 Workspaces + Quick Symbol Switcher */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="全部工作台与快捷切换"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 max-h-[85vh] w-full overflow-y-auto rounded-t-2xl border-t border-slate-200 bg-white px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />

            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  全部工作台模块
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {systemStatus?.marketSession?.phaseLabel ?? '中国 A 股'} · CNY · Asia/Shanghai
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="关闭导航抽屉"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 active:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Global Active Symbol Quick Context */}
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">当前全局联动标的</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {activeSymbol}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    handleNavigateToTerminal(activeSymbol);
                  }}
                  className="min-h-[40px] rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white dark:bg-sky-600"
                >
                  查看 K 线 →
                </button>
              </div>
              {recentSymbols.length > 1 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {recentSymbols
                    .filter((s) => s !== activeSymbol)
                    .slice(0, 4)
                    .map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => commitActiveSymbol(sym, true)}
                        className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs font-medium text-slate-700 active:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {sym}
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* All 8 Workspaces in 2-col Touch Grid */}
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectWorkspaceTab(item.id)}
                    className={`flex min-h-[54px] items-center gap-2.5 rounded-xl border px-3.5 py-3 text-left text-[13px] font-medium transition-colors ${
                      isActive
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600 dark:text-white'
                        : 'border-slate-200 bg-white text-slate-700 active:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="leading-snug">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* System AI & Safety Footer */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>
                AI 引擎：
                <strong
                  className={
                    (systemStatus?.llmProviders?.anyConfigured ?? systemStatus?.deepseekConfigured)
                      ? 'font-mono text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }
                >
                  {systemStatus?.llmProviders?.anyConfigured
                    ? [
                        systemStatus.llmProviders.deepseek.configured ? 'DeepSeek' : null,
                        systemStatus.llmProviders.minimax.configured ? 'MiniMax' : null,
                      ]
                        .filter(Boolean)
                        .join(' / ')
                    : systemStatus?.deepseekConfigured
                      ? systemStatus.deepseekModel
                      : '待配置密钥'}
                </strong>
              </span>
              <span>
                {systemStatus?.killSwitch?.active ? '全局急停锁：已激活' : '实盘委托：只读复核模式'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
