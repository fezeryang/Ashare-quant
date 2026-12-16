import React, { useEffect, useState } from 'react';
import {quoteStamp} from '../MarketFeedStatus';
import {useLiveMarket} from '../useLiveMarket';
import {
  Activity,
  ArrowUpRight,
  Calculator,
  CheckSquare,
  Compass,
  Layers,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
  TrendingUp,
} from 'lucide-react';
import type {
  FactorId,
  QuantLiveScreenerMode,
  QuantLiveScreenerReport,
} from '../../domain/types';

const MODE_OPTIONS: Array<{
  id: QuantLiveScreenerMode;
  label: string;
  desc: string;
  defaultFactor: FactorId;
}> = [
  {
    id: 'MAINSTREAM_MOMENTUM',
    label: '主流真龙动量',
    desc: '主流/次主流板块放量换手真龙，剔除一字通道陷阱(R-X9)',
    defaultFactor: 'VOL_PRICE_BREAKOUT',
  },
  {
    id: 'LOW_POS_ARBITRAGE',
    label: '同板块低位套利',
    desc: '锚定真龙溢价，潜伏同板块低位放量补涨标的(R-C5)',
    defaultFactor: 'MOM_20D',
  },
  {
    id: 'OVERSOLD_BOUNCE',
    label: '人气超跌反抽',
    desc: '5日深调+活跃流动性+剔除巨量跌停压顶(A-B8)，严守3–5日时间止损',
    defaultFactor: 'OVERSOLD_LIQ_BOUNCE',
  },
  {
    id: 'VALUE_QUALITY_LOWVOL',
    label: '低估防御质量',
    desc: 'PE/PB安全边际+低波稳健底仓，适配弱势防守与轮动期',
    defaultFactor: 'LOW_VOL_20D',
  },
];

function fmtPct(v: number | null, decimals = 2): string {
  if (v === null || !Number.isFinite(v)) return '--';
  return `${v >= 0 ? '+' : ''}${v.toFixed(decimals)}%`;
}

function fmtTurnoverYi(cny: number): string {
  if (!Number.isFinite(cny) || cny <= 0) return '--';
  return `${(cny / 1e8).toFixed(2)}亿`;
}

interface QuantLiveScreenerSubPanelProps {
  report: QuantLiveScreenerReport | null;
  loading: boolean;
  error: string | null;
  activeMode: QuantLiveScreenerMode | null;
  onChangeMode: (mode: QuantLiveScreenerMode) => void;
  onRefresh: () => void;
  onImportToBacktest: (symbols: string[], factorId?: FactorId, poolLabel?: string) => void;
  onImportToOptimizer: (symbols: string[], applyRegimeCaps: boolean, poolLabel?: string) => void;
  onOpenValuation: (symbol: string) => void;
  onNavigateToTerminal?: (symbol: string) => void;
  onNavigateToIntelligence?: (symbol: string) => void;
  onNavigateToMarketSector?: () => void;
}

export const QuantLiveScreenerSubPanel: React.FC<QuantLiveScreenerSubPanelProps> = ({
  report,
  loading,
  error,
  activeMode,
  onChangeMode,
  onRefresh,
  onImportToBacktest,
  onImportToOptimizer,
  onOpenValuation,
  onNavigateToTerminal,
  onNavigateToIntelligence,
  onNavigateToMarketSector,
}) => {
  const [selectedSymbols, setSelectedSymbols] = useState<string[]>([]);
  const {packet,error:quoteError}=useLiveMarket(report?.candidates.map(c=>c.symbol).join(',')??'');
  const quotes=new Map(quoteError?[]:packet?.quotes.map(q=>[q.symbol,q]));
  const showIntraday=packet?.session.active||!!quoteError;

  const effectiveMode = activeMode ?? report?.activeMode ?? 'MAINSTREAM_MOMENTUM';
  const activeModeMeta = MODE_OPTIONS.find((m) => m.id === effectiveMode) ?? MODE_OPTIONS[0];

  useEffect(() => {
    if (!report || report.candidates.length === 0) {
      setSelectedSymbols([]);
      return;
    }
    setSelectedSymbols(report.candidates.slice(0, Math.min(6, report.candidates.length)).map((c) => c.symbol));
  }, [report?.activeMode, report?.tradeDate, report?.candidates.length]);

  const toggleSymbol = (sym: string) => {
    setSelectedSymbols((prev) =>
      prev.includes(sym) ? prev.filter((s) => s !== sym) : [...prev, sym].slice(0, 12),
    );
  };

  const toggleAllVisible = () => {
    if (!report) return;
    const allTop = report.candidates.slice(0, 12).map((c) => c.symbol);
    if (selectedSymbols.length >= Math.min(allTop.length, 6) && allTop.every((s) => selectedSymbols.includes(s))) {
      setSelectedSymbols([]);
    } else {
      setSelectedSymbols(allTop);
    }
  };

  return (
    <div className="space-y-5">
      {/* 2026 Dual-Feedback × Quant Regime Routing Banner */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Compass className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>全市场收盘选股</span>
              {report?.tradeDate && report.tradeDate !== 'UNAVAILABLE' && (
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  · 截面日期 {report.tradeDate} · 覆盖 {report.universeCount.toLocaleString()} 只 A 股
                </span>
              )}
            </div>
            <h2 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
              当前大盘阶段：{report?.marketStage ?? '加载中...'}
              {report?.recommendedStrategyMode && report.recommendedStrategyMode !== '数据待同步' && (
                <span className="ml-2 text-sm font-medium text-sky-700 dark:text-sky-400">
                  建议主策略：{report.recommendedStrategyMode}
                </span>
              )}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {report?.regimeGuidance ?? '正在读取最新全市场双环结构与 Tushare 估值横截面...'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateToMarketSector && (
              <button
                type="button"
                onClick={onNavigateToMarketSector}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>大盘与板块全景</span>
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{loading ? '刷新选股中...' : '刷新收盘选股'}</span>
            </button>
          </div>
        </div>

        {/* Regime Hard Constraints KPI Strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">双环建议总仓位带</div>
            <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {report ? `${report.suggestedPositionBandPct[0]}% – ${report.suggestedPositionBandPct[1]}%` : '--'}
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">建议现金安全垫下限</div>
            <div className="mt-1 font-mono text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {report ? `≥ ${report.recommendedCashFloorPct}%` : '--'}
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">现代风控单票上限</div>
            <div className="mt-1 font-mono text-base font-semibold tabular-nums text-amber-700 dark:text-amber-400">
              {report ? `≤ ${report.singleStockCapPct}%` : '--'}
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">当前模式筛选命中</div>
            <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {report ? `${report.candidates.length} 只` : '--'}
            </div>
          </div>
        </div>

        {/* 4 Actionable Modes */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {MODE_OPTIONS.map((m) => {
            const active = effectiveMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeMode(m.id)}
                className={`rounded-md border p-3 text-left transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600/20 dark:text-slate-100'
                    : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">{m.label}</span>
                  {active && (
                    <span className="font-mono text-[10px] opacity-80">ACTIVE</span>
                  )}
                </div>
                <p
                  className={`mt-1 text-[11px] leading-snug ${
                    active ? 'text-slate-200 dark:text-sky-200/90' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m.desc}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Dynamic Real-Market Pool Presets */}
      {report && report.poolPresets.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              策略池 · 按所示交易日收盘截面生成
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              导入后自动匹配对应量化因子或今日双环风控上限
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {report.poolPresets.map((preset) => (
              <div
                key={preset.id}
                className="flex flex-col justify-between rounded-md border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {preset.label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {preset.symbols.length} 只
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                    {preset.description}
                  </p>
                  <div className="mt-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {preset.symbols.slice(0, 5).join(', ')}
                    {preset.symbols.length > 5 ? ` +${preset.symbols.length - 5}` : ''}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={preset.symbols.length < 3}
                    onClick={() =>
                      onImportToBacktest(preset.symbols, preset.recommendedFactorId, preset.label)
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <TrendingUp className="h-3 w-3" aria-hidden="true" />
                    <span>导入因子回测</span>
                  </button>
                  <button
                    type="button"
                    disabled={preset.symbols.length < 2}
                    onClick={() => onImportToOptimizer(preset.symbols, true, preset.label)}
                    className="inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded border border-sky-300 bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-40 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/50"
                  >
                    <Layers className="h-3 w-3" aria-hidden="true" />
                    <span>导入 HRP 优化</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Candidate Table + Batch Action Bar */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {activeModeMeta.label} · 收盘候选池 ({report?.candidates.length ?? 0})
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              勾选标的即可直接送入 PIT 因子回测或 HRP/CVaR 组合优化；单票可一键直达三表 DCF、K 线前瞻或 DeepSeek 360° 预测
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={selectedSymbols.length < 3}
              onClick={() =>
                onImportToBacktest(
                  selectedSymbols,
                  activeModeMeta.defaultFactor,
                  `${activeModeMeta.label} 自选 ${selectedSymbols.length} 只`,
                )
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>已选 {selectedSymbols.length} 只跑因子回测</span>
            </button>
            <button
              type="button"
              disabled={selectedSymbols.length < 2}
              onClick={() =>
                onImportToOptimizer(
                  selectedSymbols,
                  true,
                  `${activeModeMeta.label} 自选 ${selectedSymbols.length} 只`,
                )
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>已选 {selectedSymbols.length} 只跑 HRP 优化</span>
            </button>
          </div>
        </div>

        {!report || report.candidates.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            {report?.tradeDate === 'UNAVAILABLE'
              ? '本地尚未同步全市场截面快照，请先前往「大盘与板块」同步收盘数据。'
              : '当前策略模式下暂无满足流动性和风控门槛的候选标的，可切换其他模式查看。'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <th className="w-9 px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={toggleAllVisible}
                      aria-label="全选或取消前12只候选标的"
                      className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    >
                      {selectedSymbols.length > 0 ? (
                        <CheckSquare className="h-4 w-4" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5">标的 / 行业层级</th>
                  {showIntraday&&<th className="whitespace-nowrap px-3 py-2.5 text-right" title={quoteError||'仅作对照，收盘评分不随报价变动'}>盘中 / 时间</th>}
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">收盘 / 涨跌</th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">3日 / 5日</th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">成交 / 量比</th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">PE / PB</th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">综合分</th>
                  <th className="min-w-[200px] px-3 py-2.5">策略角色与观察触发</th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">一键联动</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {report.candidates.map((c) => {
                  const checked = selectedSymbols.includes(c.symbol);
                  const up = c.pctChg >= 0;
                  const quote=quotes.get(c.symbol);
                  return (
                    <tr
                      key={c.symbol}
                      className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                        checked ? 'bg-sky-50/40 dark:bg-sky-950/15' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSymbol(c.symbol)}
                          aria-label={`选择 ${c.name}`}
                          className="h-3.5 w-3.5 rounded border-slate-300"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {c.name}{' '}
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {c.symbol}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {c.industry} ·{' '}
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {c.sectorTier}
                          </span>{' '}
                          · {c.sectorRegimeState}
                        </div>
                      </td>
                      {showIntraday&&<td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums">
                        {quote?<><div>¥{quote.lastPrice.toFixed(2)}</div><small>{quoteStamp(quote.eventTime).slice(-8)}</small></>:'UNAVAILABLE'}
                      </td>}
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          ¥{c.close.toFixed(2)}
                        </div>
                        <div
                          className={
                            up
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          {fmtPct(c.pctChg)}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-[11px]">
                        <div className="text-slate-700 dark:text-slate-300">
                          3D {fmtPct(c.threeDayPctChg, 1)}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          5D {fmtPct(c.fiveDayPctChg, 1)}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-[11px]">
                        <div className="text-slate-800 dark:text-slate-200">
                          {fmtTurnoverYi(c.turnoverCny)}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          量扩 {c.volExpansionRatio !== null ? `${c.volExpansionRatio.toFixed(2)}x` : '--'}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300">
                        <div>PE {c.peTtm !== null ? c.peTtm.toFixed(1) : '--'}</div>
                        <div className="text-slate-500 dark:text-slate-400">
                          PB {c.pb !== null ? c.pb.toFixed(2) : '--'}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-xs font-semibold ${
                            c.compositeScore >= 75
                              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : c.compositeScore >= 60
                                ? 'bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {c.compositeScore}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {c.strategyFitTag}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                          {c.actionTrigger}
                        </div>
                        {c.riskTag && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{c.riskTag}</span>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenValuation(c.symbol)}
                            title="三表与 Reverse DCF 估值"
                            className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Calculator className="h-3 w-3" aria-hidden="true" />
                            <span>估值</span>
                          </button>
                          {onNavigateToTerminal && (
                            <button
                              type="button"
                              onClick={() => onNavigateToTerminal(c.symbol)}
                              title="行情终端 K 线与全维前瞻"
                              className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Activity className="h-3 w-3" aria-hidden="true" />
                              <span>K线</span>
                            </button>
                          )}
                          {onNavigateToIntelligence && (
                            <button
                              type="button"
                              onClick={() => onNavigateToIntelligence(c.symbol)}
                              title="DeepSeek 个股 360° 前瞻预测"
                              className="inline-flex items-center gap-0.5 rounded border border-sky-300 bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60"
                            >
                              <Sparkles className="h-3 w-3" aria-hidden="true" />
                              <span>360°</span>
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
