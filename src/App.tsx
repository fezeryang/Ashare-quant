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
  Moon,
  ShieldCheck,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { IntelligenceHubPanel, type HubSubTab } from './components/IntelligenceHubPanel';
import { MarketProbePanel } from './components/MarketProbePanel';
import { MarketSectorPanel, type MarketSectorSubTab } from './components/MarketSectorPanel';
import { MarketTerminalPanel } from './components/MarketTerminalPanel';
import { OverviewPanel, type SystemStatusPayload } from './components/OverviewPanel';
import { PortfolioLedgerPanel } from './components/PortfolioLedgerPanel';
import { QuantValuationPanel } from './components/QuantValuationPanel';
import { RiskSandboxPanel } from './components/RiskSandboxPanel';
import { StockSearchBar } from './components/StockSearchBar';
import type { TerminalResearchContext } from './domain/types';

export type WorkspaceTab =
  | 'overview'
  | 'terminal'
  | 'market-structure'
  | 'intelligence'
  | 'quant'
  | 'ledger'
  | 'probe'
  | 'risk-sandbox';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: '资产与总览', icon: LayoutDashboard },
  { id: 'terminal', label: '行情终端', icon: CandlestickChart },
  { id: 'market-structure', label: '大盘与板块', icon: Layers },
  { id: 'intelligence', label: 'DeepSeek 情报', icon: FileSearch },
  { id: 'quant', label: '量化与估值', icon: TrendingUp },
  { id: 'ledger', label: '组合账簿', icon: Briefcase },
  { id: 'probe', label: '接口探测', icon: Activity },
  { id: 'risk-sandbox', label: '事前风控与锁', icon: ShieldCheck },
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
  const [darkMode, setDarkMode] = useState(false);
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
    setQuantJumpNonce(0);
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
          <header className="flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
            <div className="flex min-w-0 items-center gap-2 text-sm shrink-0">
              <span className="font-display font-semibold text-slate-900 dark:text-slate-100 md:hidden whitespace-nowrap">
                Investment OS
              </span>
              <span className="text-slate-400 md:hidden" aria-hidden="true">/</span>
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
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

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setDarkMode((prev) => !prev)}
                aria-label={darkMode ? '切换为浅色主题' : '切换为深色主题'}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {darkMode ? (
                  <>
                    <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>浅色主题</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>深色主题</span>
                  </>
                )}
              </button>
            </div>
          </header>

          {/* Mobile Search Bar */}
          <div className="border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900 md:hidden">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <StockSearchBar
                  compact
                  clearOnSelect
                  selectedSymbol={activeSymbol}
                  ariaLabel="移动端全局搜股"
                  placeholder={`当前 ${activeSymbol} · 搜代码/名称/拼音切换...`}
                  onSelectSymbol={handleGlobalSearchStock}
                />
              </div>
              <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {activeSymbol}
              </span>
            </div>
          </div>

          {/* Mobile Tab Bar */}
          <nav
            aria-label="移动端工作区导航"
            className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900 md:hidden"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectWorkspaceTab(item.id)}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors shrink-0 ${
                    isActive
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Main Content Viewport */}
          <main className="mx-auto w-full max-w-[1380px] flex-1 p-4 sm:p-6 lg:p-8">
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
    </div>
  );
}
