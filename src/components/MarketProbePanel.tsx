import React, { useEffect, useState } from 'react';
import { RefreshCw, ExternalLink, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { MarketProbeBundle } from '../domain/types';
import { StockSearchBar } from './StockSearchBar';

const PRESET_SYMBOLS = [
  { symbol: '600519.SH', label: '贵州茅台' },
  { symbol: '000001.SZ', label: '平安银行' },
  { symbol: '300750.SZ', label: '宁德时代' },
  { symbol: '688981.SH', label: '中芯国际' },
  { symbol: '920799.BJ', label: '艾融软件' },
];

interface TushareStatusResponse {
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
}

interface MarketProbePanelProps {
  requestedSymbol?: string;
  onSymbolChange?: (symbol: string) => void;
}

export const MarketProbePanel: React.FC<MarketProbePanelProps> = ({
  requestedSymbol,
  onSymbolChange,
}) => {
  const initialSym = requestedSymbol || '600519.SH';
  const [symbolInput, setSymbolInput] = useState(initialSym);
  const [activeSymbol, setActiveSymbol] = useState(initialSym);
  const [bundle, setBundle] = useState<MarketProbeBundle | null>(null);
  const [tushareStatus, setTushareStatus] = useState<TushareStatusResponse | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncingCal, setSyncingCal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTushareStatus = async () => {
    try {
      const res = await fetch('/api/tushare/status');
      if (res.ok) {
        setTushareStatus((await res.json()) as TushareStatusResponse);
      }
    } catch {
      // Non-fatal
    }
  };

  const runProbe = async (targetSymbol: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/market/probe?symbol=${encodeURIComponent(targetSymbol)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setBundle(data as MarketProbeBundle);
      const upper = targetSymbol.toUpperCase();
      setActiveSymbol(upper);
      onSymbolChange?.(upper);
      void loadTushareStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : '探测请求失败');
    } finally {
      setLoading(false);
    }
  };

  const handleSyncCalendar = async () => {
    setSyncingCal(true);
    setSyncMessage(null);
    try {
      const res = await fetch('/api/tushare/sync-calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setSyncMessage(`已同步上交所交易日历 ${data.savedCount ?? 0} 条（尝试 ${data.attempts ?? 1} 次）`);
      void loadTushareStatus();
    } catch (err) {
      setSyncMessage(err instanceof Error ? `日历同步失败：${err.message}` : '日历同步失败');
    } finally {
      setSyncingCal(false);
    }
  };

  useEffect(() => {
    void loadTushareStatus();
  }, []);

  useEffect(() => {
    const nextSym = (requestedSymbol || '600519.SH').toUpperCase();
    setSymbolInput(nextSym);
    void runProbe(nextSym);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedSymbol]);

  const snap = bundle?.primarySnapshot;

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3.5 border-b border-slate-200 pb-4 dark:border-slate-800 sm:gap-4 sm:pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400">
            真实性标签：REAL_PUBLIC_PROBE · 公开只读探测 + Tushare 中转代理 · 故障显式报错不造假
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            A 股真实行情与公告接口探测台
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StockSearchBar
            compact
            className="w-full sm:w-72"
            selectedSymbol={symbolInput}
            allowWatchlistToggle={false}
            ariaLabel="搜索 A 股代码、名称或拼音进行接口探活"
            placeholder="搜代码 / 名称 / 拼音探活..."
            onSelectSymbol={(sym) => {
              setSymbolInput(sym);
              void runProbe(sym);
            }}
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void runProbe(symbolInput.trim().toUpperCase())}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500 sm:min-h-0 sm:w-auto"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{loading ? '正在真实探测...' : '执行真实探测'}</span>
          </button>
        </div>
      </div>

      {/* Preset Symbol Segmented Buttons */}
      <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
        <span className="shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400">快速标的：</span>
        {PRESET_SYMBOLS.map((item) => {
          const isActive = activeSymbol === item.symbol;
          return (
            <button
              key={item.symbol}
              type="button"
              onClick={() => {
                setSymbolInput(item.symbol);
                void runProbe(item.symbol);
              }}
              className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0 ${
                isActive
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <span className="font-mono">{item.symbol}</span> {item.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 p-3.5 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200 sm:p-4">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>探测错误：{error}</span>
        </div>
      )}

      {/* Primary Snapshot Card */}
      <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        {loading && !bundle ? (
          <div className="space-y-3">
            <div className="h-6 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-10 w-64 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          </div>
        ) : snap ? (
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                  {snap.symbol}
                </span>
                <span aria-hidden="true">·</span>
                <span>{snap.source}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{snap.origin}</span>
                <span aria-hidden="true">·</span>
                <span>行情时间 {snap.eventTime}</span>
              </div>
              <div className="mt-2 flex items-baseline gap-4">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {snap.name}
                </h2>
                <span className="font-mono text-3xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {snap.lastPrice !== null ? `¥${snap.lastPrice.toFixed(2)}` : 'UNAVAILABLE'}
                </span>
                {snap.changePct !== null && (
                  <span
                    className={`font-mono text-base font-semibold tabular-nums ${
                      snap.changePct >= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {snap.changePct >= 0 ? `涨 +${snap.changePct.toFixed(2)}%` : `跌 ${snap.changePct.toFixed(2)}%`}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-4">
              <div>
                <div className="text-slate-500 dark:text-slate-400">今开 / 昨收</div>
                <div className="mt-1 whitespace-nowrap font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {snap.openPrice?.toFixed(2) ?? '-'} / {snap.prevClose?.toFixed(2) ?? '-'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">最高 / 最低</div>
                <div className="mt-1 whitespace-nowrap font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {snap.highPrice?.toFixed(2) ?? '-'} / {snap.lowPrice?.toFixed(2) ?? '-'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">买一 / 卖一</div>
                <div className="mt-1 whitespace-nowrap font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {snap.bid1?.toFixed(2) ?? '-'} / {snap.ask1?.toFixed(2) ?? '-'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">成交额 ({snap.latencyMs}ms)</div>
                <div className="mt-1 whitespace-nowrap font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {snap.turnoverCny !== null ? `${(snap.turnoverCny / 1e8).toFixed(2)} 亿` : '-'}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-sm text-slate-600 dark:text-slate-400">
            主行情快照当前不可用（UNAVAILABLE），请检查下方上游接口探活状态。
          </div>
        )}
      </div>

      {/* Tushare Proxy Rate-Limit & Retry Status Strip */}
      {tushareStatus && (
        <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white px-5 py-3.5 text-xs dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Tushare 中转代理策略
            </span>
            <span
              className={`font-mono font-medium ${
                tushareStatus.configured
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {tushareStatus.configured ? '已配置令牌' : '待配置 TUSHARE_TOKEN'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{tushareStatus.apiUrl}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              流控 {tushareStatus.maxRequestsPerMinute} 次/分 · 重试 {tushareStatus.maxRetries} 次 ×{' '}
              {Math.round(tushareStatus.retryDelayMs / 1000)} 秒
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              累计请求 {tushareStatus.telemetry.totalRequests} / 重试 {tushareStatus.telemetry.totalRetries}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {syncMessage && (
              <span className="text-slate-600 dark:text-slate-300">{syncMessage}</span>
            )}
            {tushareStatus.configured && (
              <button
                type="button"
                disabled={syncingCal}
                onClick={() => void handleSyncCalendar()}
                className="whitespace-nowrap rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {syncingCal ? '同步日历中...' : '同步上交所交易日历'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Endpoint Connectivity Table */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            多源实时探活与故障透明日志
          </h3>
          {bundle && (
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              探测时间：{bundle.probedAt}
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
              <tr>
                <th className="whitespace-nowrap px-4 py-3 font-medium">数据源通道</th>
                <th className="whitespace-nowrap px-4 py-3 font-medium">状态</th>
                <th className="whitespace-nowrap px-4 py-3 font-medium text-right">HTTP</th>
                <th className="whitespace-nowrap px-4 py-3 font-medium text-right">延迟 (ms)</th>
                <th className="whitespace-nowrap px-4 py-3 font-medium">真实性标签</th>
                <th className="whitespace-nowrap px-4 py-3 font-medium">说明 / 错误详情</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(bundle?.endpoints ?? []).map((ep) => (
                <tr key={ep.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                    {ep.name}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 whitespace-nowrap font-medium ${
                        ep.status === 'OK'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {ep.status === 'OK' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{ep.status === 'OK' ? '可用' : '异常'}</span>
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {ep.httpStatus ?? 'ERR'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {ep.latencyMs}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                    {ep.origin}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                    {ep.errorMessage
                      ? ep.errorMessage
                      : `${ep.encoding ?? ''} · ${ep.byteLength ?? 0} bytes`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Two-column: Daily OHLCV + CNINFO Real Announcements */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              近期真实日线 K 线样本（前复权 QFQ）
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {bundle?.dailyBars.length ?? 0} 个交易日
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">交易日</th>
                  <th className="px-4 py-2.5 font-medium text-right">开盘</th>
                  <th className="px-4 py-2.5 font-medium text-right">收盘</th>
                  <th className="px-4 py-2.5 font-medium text-right">最高</th>
                  <th className="px-4 py-2.5 font-medium text-right">最低</th>
                  <th className="px-4 py-2.5 font-medium text-right">成交(手)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(bundle?.dailyBars ?? [])
                  .slice()
                  .reverse()
                  .slice(0, 10)
                  .map((bar) => (
                    <tr key={bar.date}>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {bar.date}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {bar.open.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {bar.close.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {bar.high.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {bar.low.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {Math.round(bar.volumeLots).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                {(!bundle || bundle.dailyBars.length === 0) && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                      暂无日线数据返回（如为北交所或新股可能暂未被腾讯前复权接口收录）
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              巨潮资讯（CNINFO）真实上市公司公告
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              公告披露信源
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(bundle?.announcements ?? []).map((ann) => (
              <div key={ann.announcementId} className="flex items-start justify-between gap-4 px-6 py-3.5">
                <div className="space-y-1">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {ann.title}
                  </div>
                  <div className="flex items-center gap-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                    <span>{ann.secCode} {ann.secName}</span>
                    <span aria-hidden="true">·</span>
                    <span>披露 {ann.disclosedTime.slice(0, 10)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{ann.source}</span>
                  </div>
                </div>
                {ann.adjunctUrl && (
                  <a
                    href={ann.adjunctUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
                  >
                    <span>PDF 原文</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            ))}
            {(!bundle || bundle.announcements.length === 0) && (
              <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                当前标的暂未返回巨潮资讯公告条目（如北交所或刚探测失败）。
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
