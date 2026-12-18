import React from 'react';
import {
  Activity,
  Briefcase,
  CandlestickChart,
  Cpu,
  FileSearch,
  Layers,
  Lock,
  Microscope,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { WorkspaceTab } from '../App';
import type { LlmProbeResult, LlmProvidersRuntimeMeta } from '../domain/types';
import { StockSearchBar } from './StockSearchBar';

export interface SystemStatusPayload {
  projectName: string;
  operationMode: string;
  timezone: string;
  currency: string;
  storageStatus?: string;
  deepseekConfigured: boolean;
  deepseekModel: string;
  llmProviders?: LlmProvidersRuntimeMeta;
  tushareConfigured?: boolean;
  tushareStatus?: {
    configured: boolean;
    apiUrl: string;
    maxRequestsPerMinute: number;
    maxRetries: number;
    retryDelayMs: number;
    telemetry: {
      totalRequests: number;
      totalRetries: number;
      rateLimitWaits: number;
      lastSuccessAt: string | null;
      lastError: string | null;
    };
  };
  killSwitch: {
    active: boolean;
    reason: string;
    updatedAt: string;
    updatedBy: string;
  };
  overviewMetrics: {
    instrumentsCount: number;
    watchlistCount: number;
    dailyBarsCount: number;
    snapshotTicksCount: number;
    announcementsCount: number;
    ingestedDocumentsCount: number;
    financialStatementsCount: number;
    openAlertsCount: number;
    ledgerEntryCount: number;
  };
  primaryPortfolio: {
    id: string;
    name: string;
    cashCny: number;
    totalMarketValueCny: number | null;
    totalEquityCny: number | null;
    positionsCount: number;
    realizedPnlCny: number;
    unrealizedPnlCny: number | null;
  } | null;
  marketSession?: {
    shanghaiDate: string;
    shanghaiTime: string;
    isTradingDay: boolean;
    phase: string;
    phaseLabel: string;
  };
  tradingAuthorization: {
    status: string;
    executionChannel: string;
    brokerAdapter: string;
    reason: string;
  };
  serverTimeIso: string;
}

interface OverviewPanelProps {
  systemStatus: SystemStatusPayload | null;
  loading: boolean;
  error: string | null;
  activeSymbol: string;
  recentSymbols: string[];
  onSelectSymbol: (symbol: string) => void;
  onRefresh: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
  onNavigateToQuant?: (symbol: string) => void;
  onNavigateToIntelligence?: (symbol: string) => void;
  onNavigateToStockResearch?: (symbol: string) => void;
}

function fmtCny(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '¥0.00';
  return `¥${val.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const WORKSPACE_MODULES: Array<{
  tab: WorkspaceTab;
  title: string;
  summary: string;
  actionLabel: string;
  icon: typeof CandlestickChart;
}> = [
  {
    tab: 'terminal',
    title: 'A 股行情终端与异动扫描',
    summary: '多源公开行情实时核验、前复权/不复权 K 线图、逐帧回放及全市场量价异动扫描。',
    actionLabel: '进入行情终端',
    icon: CandlestickChart,
  },
  {
    tab: 'market-structure',
    title: '大盘指数与全板块领涨领跌分析',
    summary: '8 大宽基指数形态、109 行业轮动四象限、龙头周期切换及 DeepSeek / MiniMax 深度推演诊断。',
    actionLabel: '打开大盘与板块',
    icon: Layers,
  },
  {
    tab: 'stock-research',
    title: '个股全维深度研究工作台',
    summary: '实盘五档盘口/分时均价/分笔成交、1~10日分档资金、所属概念共振与同业身位、360°估值及 AI 研判。',
    actionLabel: '进入个股研究',
    icon: Microscope,
  },
  {
    tab: 'intelligence',
    title: 'AI 公告情报与深度反方核查',
    summary: '同步巨潮资讯公告 PDF 原文与页码偏移，结合财报与持仓调用 DeepSeek / MiniMax 进行正反方深度研判。',
    actionLabel: '打开情报分析',
    icon: FileSearch,
  },
  {
    tab: 'quant',
    title: '三表 DCF 估值与资产配置优化',
    summary: '东方财富 PIT 三表同步、WACC×g 两阶段估值、T+1 严格防泄漏因子回测及 HRP/CVaR 模型配置。',
    actionLabel: '打开量化估值',
    icon: TrendingUp,
  },
  {
    tab: 'ledger',
    title: '实盘账簿、偏离监控与再平衡',
    summary: '复式资金与交割流水、T+1 可卖数量核算、目标权重漂移告警与无模拟实价调仓方案。',
    actionLabel: '管理组合账簿',
    icon: Briefcase,
  },
  {
    tab: 'probe',
    title: '数据源可用性与多源交叉探测',
    summary: '实时检验腾讯、新浪、东方财富与巨潮资讯接口响应状态、编码规范及跨源价差对比。',
    actionLabel: '探测数据源',
    icon: Activity,
  },
  {
    tab: 'risk-sandbox',
    title: '事前风控试算与实盘急停锁',
    summary: '基于真实账户余额与实时行情校验证券价格笼子、T+1 与仓位上限，管理全局急停与本机券商接入手册。',
    actionLabel: '风控与安全锁',
    icon: ShieldCheck,
  },
];

export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  systemStatus,
  loading,
  error,
  activeSymbol,
  recentSymbols,
  onSelectSymbol,
  onRefresh,
  onNavigate,
  onNavigateToQuant,
  onNavigateToIntelligence,
  onNavigateToStockResearch,
}) => {
  const portfolio = systemStatus?.primaryPortfolio;
  const metrics = systemStatus?.overviewMetrics;
  const [probingModel, setProbingModel] = React.useState(false);
  const [probeTarget, setProbeTarget] = React.useState<'MINIMAX' | 'DEEPSEEK'>('MINIMAX');
  const [probeResult, setProbeResult] = React.useState<LlmProbeResult | null>(null);
  const [probeError, setProbeError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (systemStatus?.llmProviders) {
      if (systemStatus.llmProviders.minimax.configured) {
        setProbeTarget('MINIMAX');
      } else if (systemStatus.llmProviders.deepseek.configured) {
        setProbeTarget('DEEPSEEK');
      }
    }
  }, [
    systemStatus?.llmProviders?.minimax?.configured,
    systemStatus?.llmProviders?.deepseek?.configured,
  ]);

  const handleProbeLlm = async (targetProvider: 'MINIMAX' | 'DEEPSEEK') => {
    setProbingModel(true);
    setProbeError(null);
    try {
      const targetModel =
        targetProvider === 'MINIMAX'
          ? (systemStatus?.llmProviders?.minimax?.model ?? 'MiniMax-M2.7')
          : (systemStatus?.llmProviders?.deepseek?.model ?? 'deepseek-v4-pro');
      const res = await fetch('/api/system/llm-probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: targetProvider,
          model: targetModel,
          thinkingEffort: 'low',
        }),
      });
      const json = (await res.json()) as { probe?: LlmProbeResult; error?: string };
      if (!res.ok || !json.probe) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setProbeResult(json.probe);
      if (json.probe.ok) {
        onRefresh();
      }
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : '模型连通性验证请求失败');
    } finally {
      setProbingModel(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-8">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-800 sm:pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400">
            中国 A 股真实投研与组合风控工作台 · 全量实测数据 · CNY · Asia/Shanghai
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:mt-1.5 sm:text-2xl">
            Investment OS 资产与投研总览
          </h1>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:min-h-0 sm:px-3.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>刷新实时状态</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('market-structure')}
            className="inline-flex min-h-[42px] items-center justify-center whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:min-h-0 sm:px-4"
          >
            大盘与板块诊断
          </button>
          <button
            type="button"
            onClick={() => onNavigate('intelligence')}
            className="inline-flex min-h-[42px] items-center justify-center whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 sm:min-h-0 sm:px-4"
          >
            DeepSeek 投研分析
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ledger')}
            className="inline-flex min-h-[42px] items-center justify-center whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:min-h-0 sm:px-4"
          >
            记账与组合调仓
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          系统状态加载失败：{error}
        </div>
      )}

      {/* Global Active Stock Sync Strip: pick once on homepage, auto-carried across every tab */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <div className="text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400 sm:text-[11px]">
                当前全局联动标的（切换行情 / 情报 / 估值 / 账簿 / 风控自动同步，无需重复输入）
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 sm:mt-1">
                <span className="font-mono text-base font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {activeSymbol}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {recentSymbols.map((sym) => {
                    const selected = sym === activeSymbol;
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => onSelectSymbol(sym)}
                        className={`min-h-[36px] rounded-md border px-2.5 py-1 font-mono text-xs transition-colors sm:min-h-0 sm:rounded sm:px-2 sm:py-0.5 sm:text-[11px] ${
                          selected
                            ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StockSearchBar
              compact
              clearOnSelect
              selectedSymbol={activeSymbol}
              className="w-full sm:w-64"
              allowWatchlistToggle={false}
              ariaLabel="在总览页选择全局联动 A 股标的"
              placeholder="搜代码 / 名称锁定全局标的..."
              onSelectSymbol={onSelectSymbol}
            />
            <button
              type="button"
              onClick={() =>
                onNavigateToStockResearch
                  ? onNavigateToStockResearch(activeSymbol)
                  : onNavigate('stock-research')
              }
              className="min-h-[38px] whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:px-2.5"
            >
              个股深研 →
            </button>
            <button
              type="button"
              onClick={() => onNavigate('terminal')}
              className="min-h-[38px] whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:px-2.5"
            >
              行情 K 线 →
            </button>
            <button
              type="button"
              onClick={() =>
                onNavigateToQuant ? onNavigateToQuant(activeSymbol) : onNavigate('quant')
              }
              className="min-h-[38px] whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:px-2.5"
            >
              三表与估值带 →
            </button>
            <button
              type="button"
              onClick={() =>
                onNavigateToIntelligence
                  ? onNavigateToIntelligence(activeSymbol)
                  : onNavigate('intelligence')
              }
              className="min-h-[38px] whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 sm:min-h-0 sm:px-2.5"
            >
              DeepSeek 360° →
            </button>
          </div>
        </div>
      </section>

      {/* 4-column genuine production summary strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{portfolio?.name ?? '个人实盘主账簿'}</span>
            <Briefcase className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {loading
              ? '读取中...'
              : portfolio?.totalEquityCny !== null && portfolio?.totalEquityCny !== undefined
                ? fmtCny(portfolio.totalEquityCny)
                : fmtCny(portfolio?.cashCny)}
          </div>
          <div className="mt-2 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
            现金 {fmtCny(portfolio?.cashCny)} · 持仓 {portfolio?.positionsCount ?? 0} 只
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>A 股交易时段</span>
            <Server className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-xl font-semibold text-slate-900 dark:text-slate-100">
            {loading ? '检查中...' : systemStatus?.marketSession?.phaseLabel ?? 'N/A'}
          </div>
          <div className="mt-2 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
            {systemStatus?.marketSession
              ? `${systemStatus.marketSession.shanghaiDate} ${systemStatus.marketSession.shanghaiTime} CST`
              : 'Asia/Shanghai'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>AI 推理与分析引擎</span>
            <Cpu
              className={`h-4 w-4 ${
                (systemStatus?.llmProviders?.anyConfigured ?? systemStatus?.deepseekConfigured)
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
              aria-hidden="true"
            />
          </div>
          <div
            className={`mt-2 font-mono text-xl font-semibold ${
              (systemStatus?.llmProviders?.anyConfigured ?? systemStatus?.deepseekConfigured)
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {loading
              ? '检查中...'
              : (systemStatus?.llmProviders?.anyConfigured ?? systemStatus?.deepseekConfigured)
                ? '已就绪'
                : '待配置密钥'}
          </div>
          <div className="mt-2 space-y-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            <div>
              DeepSeek：
              {systemStatus?.deepseekConfigured ? (
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  {systemStatus.deepseekModel}
                </span>
              ) : (
                <span>未配 DEEPSEEK_API_KEY</span>
              )}
            </div>
            <div>
              MiniMax 套餐：
              {systemStatus?.llmProviders?.minimax?.configured ? (
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  {systemStatus.llmProviders.minimax.model}（支持思考度调节）
                </span>
              ) : (
                <span>未配 MINIMAX_API_KEY</span>
              )}
            </div>
          </div>
          <div className="mt-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400 sm:text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                Tushare 中转：
                {systemStatus?.tushareConfigured ? (
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    已就绪（{systemStatus.tushareStatus?.maxRequestsPerMinute ?? 95}次/分 ·{' '}
                    {systemStatus.tushareStatus?.maxRetries ?? 4}次重试）
                  </span>
                ) : (
                  <span>待配置 TUSHARE_TOKEN（已启用公开智能检索）</span>
                )}
              </div>
              {(systemStatus?.llmProviders?.anyConfigured ?? systemStatus?.deepseekConfigured) && (
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="选择待拉取验证的 AI 服务商"
                    value={probeTarget}
                    onChange={(e) => setProbeTarget(e.target.value === 'DEEPSEEK' ? 'DEEPSEEK' : 'MINIMAX')}
                    className="min-h-[36px] rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                  >
                    <option value="MINIMAX">MiniMax 套餐</option>
                    <option value="DEEPSEEK">DeepSeek</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleProbeLlm(probeTarget)}
                    disabled={probingModel}
                    className="min-h-[36px] rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:px-2 sm:py-0.5 sm:text-[11px]"
                  >
                    {probingModel ? '拉取验证中...' : '拉取并验证连通'}
                  </button>
                </div>
              )}
            </div>
            {probeError && (
              <div className="mt-1.5 rounded bg-rose-50 px-2 py-1 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 sm:text-[11px]">
                验证失败：{probeError}
              </div>
            )}
            {probeResult && (
              <div
                className={`mt-1.5 rounded border px-2.5 py-2 text-xs leading-relaxed sm:text-[11px] ${
                  probeResult.ok
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1 font-medium">
                  <span>
                    {probeResult.ok ? '实测可用' : '连通失败'} · {probeResult.modelTested}
                  </span>
                  <span className="font-mono text-[11px] sm:text-[10px]">
                    {probeResult.latencyMs}ms
                    {probeResult.verifiedProtocol ? ` · ${probeResult.verifiedProtocol}` : ''}
                  </span>
                </div>
                {probeResult.verifiedBaseUrl && (
                  <div className="mt-0.5 break-all font-mono text-[11px] opacity-80 sm:text-[10px]">
                    接入端点：{probeResult.verifiedBaseUrl}
                  </div>
                )}
                {probeResult.replyPreview && (
                  <div className="mt-0.5">
                    实测回复：{probeResult.replyPreview}
                  </div>
                )}
                <div className="mt-0.5 opacity-85">
                  可用模型（{probeResult.pulledModels.length}）：{probeResult.pulledModels.join('、')}
                </div>
                {!probeResult.ok && probeResult.error && (
                  <div className="mt-0.5 break-words text-rose-700 dark:text-rose-300">
                    原因：{probeResult.error}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>实盘安全与急停开关</span>
            <Lock
              className={`h-4 w-4 ${
                systemStatus?.killSwitch?.active
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
              aria-hidden="true"
            />
          </div>
          <div
            className={`mt-2 font-mono text-xl font-semibold ${
              systemStatus?.killSwitch?.active
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {systemStatus?.killSwitch?.active ? '急停已激活' : '只读复核模式'}
          </div>
          <div className="mt-2 truncate text-xs text-slate-600 dark:text-slate-400">
            {systemStatus?.killSwitch?.active
              ? systemStatus.killSwitch.reason
              : '未连接实盘自动委托，需人工复核确认'}
          </div>
        </div>
      </div>

      {/* Real Database Coverage & Workspace Matrix */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-6 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800 sm:pb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              本地真实数仓覆盖概况
            </h2>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              SQLite 持久化
            </span>
          </div>

          <div className="mt-3.5 grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:mt-4 sm:gap-3">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60 sm:p-3.5">
              <div className="font-sans text-slate-500 dark:text-slate-400">跟踪 / 自选标的</div>
              <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 sm:mt-1.5 sm:text-lg">
                {metrics?.watchlistCount ?? 0} / {metrics?.instrumentsCount ?? 0}
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60 sm:p-3.5">
              <div className="font-sans text-slate-500 dark:text-slate-400">复权 K 线记录</div>
              <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 sm:mt-1.5 sm:text-lg">
                {metrics?.dailyBarsCount ?? 0} 条
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60 sm:p-3.5">
              <div className="font-sans text-slate-500 dark:text-slate-400">巨潮公告 / 已解析 PDF</div>
              <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 sm:mt-1.5 sm:text-lg">
                {metrics?.announcementsCount ?? 0} / {metrics?.ingestedDocumentsCount ?? 0}
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60 sm:p-3.5">
              <div className="font-sans text-slate-500 dark:text-slate-400">东财财报期数</div>
              <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 sm:mt-1.5 sm:text-lg">
                {metrics?.financialStatementsCount ?? 0} 期
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60 sm:p-3.5">
              <div className="font-sans text-slate-500 dark:text-slate-400">主账簿交割流水</div>
              <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 sm:mt-1.5 sm:text-lg">
                {metrics?.ledgerEntryCount ?? 0} 笔
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60 sm:p-3.5">
              <div className="font-sans text-slate-500 dark:text-slate-400">待确认风控告警</div>
              <div
                className={`mt-1 text-base font-semibold sm:mt-1.5 sm:text-lg ${
                  (metrics?.openAlertsCount ?? 0) > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {metrics?.openAlertsCount ?? 0} 条
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60 sm:mt-5 sm:p-4">
            <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>实盘与真实数据使用原则</span>
            </div>
            <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-400">
              系统仅存储并计算真实公开行情、巨潮公告、东财财报与您手工录入的真实交割流水，绝不生成任何虚拟报价或模拟成交。
              {portfolio && metrics?.ledgerEntryCount === 0
                ? '当前主账簿暂无资金记录，请前往「组合账簿」录入真实初始资金或交割流水。'
                : ''}
            </p>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-6 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800 sm:pb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              投研与风控工作模块
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              点击卡片进入对应业务工作台
            </span>
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-3 sm:mt-4 sm:grid-cols-2 sm:gap-4">
            {WORKSPACE_MODULES.map((mod) => {
              const Icon = mod.icon;
              return (
                <div
                  key={mod.tab}
                  className="flex flex-col justify-between rounded-md border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50 sm:p-4"
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <Icon className="h-4 w-4 text-sky-700 dark:text-sky-400" aria-hidden="true" />
                      <span>{mod.title}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-slate-600 dark:text-slate-400 sm:mt-2 sm:text-xs">
                      {mod.summary}
                    </p>
                  </div>
                  <div className="mt-2.5 pt-1 sm:mt-3 sm:pt-2">
                    <button
                      type="button"
                      onClick={() => onNavigate(mod.tab)}
                      className="inline-flex min-h-[38px] items-center text-[13px] font-medium text-sky-700 hover:underline dark:text-sky-400 sm:min-h-0 sm:text-xs"
                    >
                      {mod.actionLabel} →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
