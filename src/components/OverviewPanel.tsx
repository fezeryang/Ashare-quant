import React from 'react';
import {
  Activity,
  Briefcase,
  CandlestickChart,
  Cpu,
  FileSearch,
  Layers,
  Lock,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { WorkspaceTab } from '../App';

export interface SystemStatusPayload {
  projectName: string;
  operationMode: string;
  timezone: string;
  currency: string;
  storageStatus?: string;
  deepseekConfigured: boolean;
  deepseekModel: string;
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
  onRefresh: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
}

function fmtCny(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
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
    summary: '8 大宽基指数形态、109 行业 12 态轮动四象限、板块内领涨/领跌股气泡与柱状图及 DeepSeek AI 深度诊断。',
    actionLabel: '打开大盘与板块',
    icon: Layers,
  },
  {
    tab: 'intelligence',
    title: 'DeepSeek 公告情报与反方核查',
    summary: '同步巨潮资讯公告 PDF 原文与页码偏移，结合财报与持仓调用 DeepSeek 进行正反方深度研判。',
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
    summary: '检查 Tushare 中转、收盘时间及巨潮公告。',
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
  onRefresh,
  onNavigate,
}) => {
  const portfolio = systemStatus?.primaryPortfolio;
  const metrics = systemStatus?.overviewMetrics;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-6 dark:border-slate-800 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            中国 A 股真实投研与组合风控工作台 · 全量实测数据 · CNY · Asia/Shanghai
          </p>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Investment OS 资产与投研总览
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>刷新实时状态</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('market-structure')}
            className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            大盘与板块诊断
          </button>
          <button
            type="button"
            onClick={() => onNavigate('intelligence')}
            className="whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
          >
            DeepSeek 投研分析
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ledger')}
            className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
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

      {/* 4-column genuine production summary strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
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

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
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

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>DeepSeek AI 分析引擎</span>
            <Cpu
              className={`h-4 w-4 ${
                systemStatus?.deepseekConfigured
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
              aria-hidden="true"
            />
          </div>
          <div
            className={`mt-2 font-mono text-xl font-semibold ${
              systemStatus?.deepseekConfigured
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {loading
              ? '检查中...'
              : systemStatus?.deepseekConfigured
                ? '已就绪'
                : '待配置密钥'}
          </div>
          <div className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {systemStatus?.deepseekConfigured
              ? `模型：${systemStatus.deepseekModel}（严格只读分析）`
              : '请在环境变量配置 DEEPSEEK_API_KEY'}
          </div>
          <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Tushare 中转：
            {systemStatus?.tushareConfigured ? (
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                已就绪（{systemStatus.tushareStatus?.maxRequestsPerMinute ?? 95}次/分 ·{' '}
                {systemStatus.tushareStatus?.maxRetries ?? 4}次重试）
              </span>
            ) : (
              <span>待配置 TUSHARE_TOKEN（仅可检索本地目录）</span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              本地真实数仓覆盖概况
            </h2>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              SQLite 持久化
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 font-mono text-xs tabular-nums">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-sans text-slate-500 dark:text-slate-400">跟踪 / 自选标的</div>
              <div className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {metrics?.watchlistCount ?? 0} / {metrics?.instrumentsCount ?? 0}
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-sans text-slate-500 dark:text-slate-400">复权 K 线记录</div>
              <div className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {metrics?.dailyBarsCount ?? 0} 条
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-sans text-slate-500 dark:text-slate-400">巨潮公告 / 已解析 PDF</div>
              <div className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {metrics?.announcementsCount ?? 0} / {metrics?.ingestedDocumentsCount ?? 0}
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-sans text-slate-500 dark:text-slate-400">东财财报期数</div>
              <div className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {metrics?.financialStatementsCount ?? 0} 期
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-sans text-slate-500 dark:text-slate-400">主账簿交割流水</div>
              <div className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {metrics?.ledgerEntryCount ?? 0} 笔
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-sans text-slate-500 dark:text-slate-400">待确认风控告警</div>
              <div
                className={`mt-1.5 text-lg font-semibold ${
                  (metrics?.openAlertsCount ?? 0) > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {metrics?.openAlertsCount ?? 0} 条
              </div>
            </div>
          </div>

          <div className="mt-5 rounded-md border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60">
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

        <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              投研与风控工作模块
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              点击卡片进入对应业务工作台
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {WORKSPACE_MODULES.map((mod) => {
              const Icon = mod.icon;
              return (
                <div
                  key={mod.tab}
                  className="flex flex-col justify-between rounded-md border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50"
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <Icon className="h-4 w-4 text-sky-700 dark:text-sky-400" aria-hidden="true" />
                      <span>{mod.title}</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {mod.summary}
                    </p>
                  </div>
                  <div className="mt-3 pt-2">
                    <button
                      type="button"
                      onClick={() => onNavigate(mod.tab)}
                      className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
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
