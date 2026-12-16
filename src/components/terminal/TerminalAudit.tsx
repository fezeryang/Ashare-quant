import {signals} from '../../core/ruleStudy';
import {localTime} from './TerminalSides';
import {tone,percent} from './TerminalChart';
import { isTushareSource } from '../../core/terminalChart';
import { useEffect, useState } from 'react';
import { Activity, Pause, Play, RefreshCw, SkipBack, SkipForward } from 'lucide-react';
import type { MarketTerminalBundle, LatencyBenchmarkReport, MarketAnomalyItem } from '../../domain/types';

export function TerminalAudit({bundle, subView, selectedSymbol, onSelect}: {
  bundle: MarketTerminalBundle | null;
  subView:'replay'|'scanner';
  selectedSymbol:string;
  onSelect:(symbol:string,range?:{from:string;to:string})=>void;
}) {
  // Replay state
  const [replayIndex, setReplayIndex] = useState(0);
  const [replaying, setReplaying] = useState(false);

  // Anomaly scanner & local latency benchmark state
  const [scannerLoading, setScannerLoading] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<{
    tradeDate:string|null;
    windowStart:string|null;
    refreshedSymbols:string[];
    excluded:{symbol:string;name:string;reason:string}[];
    scannedAt: string;
    symbols: string[];
    anomalies: MarketAnomalyItem[];
    benchmark: LatencyBenchmarkReport;
    syncSummary: { requestedSync: boolean; syncedQuotes: number; syncedBars: number };
  } | null>(null);
  const runAnomalyScan = async (withSync = false) => {
    setScanResult(null);
    setScannerLoading(true);
    setScannerError(null);
    try {
      const res = await fetch('/api/m7/anomalies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          focus:selectedSymbol,
          syncSnapshots: withSync,
          syncBars: withSync,
          iterations: 40,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      const anomalies = json.anomalies.filter((row:MarketAnomalyItem)=>isTushareSource(row.source));
      if (json.anomalies.length && !anomalies.length) setScannerError('没有可验证的 Tushare 异动记录');
      setScanResult({...json,anomalies});
    } catch (err) {
      setScannerError(err instanceof Error ? err.message : '异动扫描失败');
    } finally {
      setScannerLoading(false);
    }
  };

  // Replay timer
  useEffect(() => {
    if (!replaying || !bundle || bundle.replayTicks.length === 0) return;
    const timer = setInterval(() => {
      setReplayIndex((prev) => {
        if (prev + 1 >= bundle.replayTicks.length) {
          setReplaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 800);
    return () => clearInterval(timer);
  }, [replaying, bundle]);

  const activeReplayTick =
    bundle && bundle.replayTicks.length > 0
      ? bundle.replayTicks[Math.min(replayIndex, bundle.replayTicks.length - 1)]
      : null;

  return subView === 'replay' ? (
            <div className="space-y-6">
              {/* Latency Telemetry & Deterministic Market Replay */}
              <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center">
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <Activity className="h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
                      <span>已录制快照回放与采集延迟基线（{selectedSymbol}）</span>
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      仅回放已落盘的 Tushare 收盘快照 · 上海时间 · 网络耗时由服务端统计
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 whitespace-nowrap font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    <span>样本数 {bundle?.latencyStats.sampleCount ?? '—'}</span>
                    <span aria-hidden="true">·</span>
                    <span>P50 {bundle?.latencyStats.p50Ms ?? '-'}ms</span>
                    <span aria-hidden="true">·</span>
                    <span>P95 {bundle?.latencyStats.p95Ms ?? '-'}ms</span>
                    <span aria-hidden="true">·</span>
                    <span>P99 {bundle?.latencyStats.p99Ms ?? '-'}ms</span>
                  </div>
                </div>

                {bundle && bundle.replayTicks.length > 0 && activeReplayTick ? (
                  <div className="mt-4 space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setReplayIndex((i) => Math.max(0, i - 1))}
                        aria-label="上一帧快照" disabled={replayIndex===0}
                        className="rounded border border-slate-300 p-2 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <SkipBack className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { if (replayIndex >= bundle.replayTicks.length - 1) setReplayIndex(0); setReplaying((r) => !r); }}
                        disabled={bundle.replayTicks.length<2} aria-label={replaying ? '暂停回放' : '开始回放'}
                        className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
                      >
                        {replaying ? (
                          <>
                            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>暂停</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>顺序回放</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setReplayIndex((i) => Math.min(bundle.replayTicks.length - 1, i + 1))
                        }
                        aria-label="下一帧快照" disabled={replayIndex>=bundle.replayTicks.length-1}
                        className="rounded border border-slate-300 p-2 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <SkipForward className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <label htmlFor="replay-scrubber" className="sr-only">
                        快照回放进度
                      </label>
                      <input
                        id="replay-scrubber" disabled={bundle.replayTicks.length<2}
                        type="range"
                        min={0}
                        max={bundle.replayTicks.length - 1}
                        value={replayIndex}
                        onChange={(e) => {
                          setReplaying(false);
                          setReplayIndex(Number(e.target.value));
                        }}
                        className="min-w-[160px] flex-1"
                      />
                      <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                        帧 {replayIndex + 1} / {bundle.replayTicks.length}
                      </span>
                    </div>

                    {bundle.replayTicks.length===1 ? <p className="text-xs">仅有一帧，等待下一条不同的收盘快照。</p> :
                      <div className="tr-frames" aria-label="已录制快照时间线">{bundle.replayTicks.map((tick,i)=><button key={tick.id} aria-pressed={replayIndex===i}
                        onClick={()=>{setReplaying(false);setReplayIndex(i)}}>
                        <small>{localTime(tick.eventTime).slice(0,10)}</small><b>{tick.lastPrice?.toFixed(2)??'—'}</b><small>{tick.latencyMs} ms</small>
                      </button>)}</div>}
                    <div className="grid grid-cols-1 gap-4 rounded-md border border-slate-200 bg-slate-50 p-4 font-mono text-xs tabular-nums dark:border-slate-800 dark:bg-slate-950 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">回放价格</div>
                        <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                          {activeReplayTick.lastPrice !== null
                            ? `¥${activeReplayTick.lastPrice.toFixed(2)}`
                            : 'UNAVAILABLE'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">网络耗时</div>
                        <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                          {activeReplayTick.latencyMs} ms
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">源行情时间</div>
                        <div className="mt-1 break-all text-slate-800 dark:text-slate-200">
                          {localTime(activeReplayTick.eventTime)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">本地落盘时间</div>
                        <div className="mt-1 break-all text-slate-800 dark:text-slate-200">
                          {localTime(activeReplayTick.receivedAt)}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                    尚未录制该标的历史快照，点击“刷新行情”即可开始采集。
                  </div>
                )}
              </section>

              {/* Data Quality Audit Events */}
              <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    数据质量、容错切换与异常审计日志
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <tr className="whitespace-nowrap">
                        <th className="px-4 py-2.5 font-medium">记录时间</th>
                        <th className="px-4 py-2.5 font-medium">通道</th>
                        <th className="px-4 py-2.5 font-medium">状态</th>
                        <th className="px-4 py-2.5 font-medium text-right">HTTP</th>
                        <th className="px-4 py-2.5 font-medium text-right">延迟(ms)</th>
                        <th className="px-4 py-2.5 font-medium">详情</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(bundle?.qualityEvents ?? []).map((ev) => (
                        <tr key={ev.id}>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {localTime(ev.recordedAt)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                            {ev.sourceId}
                          </td>
                          <td
                            className={`px-4 py-2.5 font-medium ${
                              ev.status === 'OK'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : ev.status === 'FAILOVER'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {ev.status}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {ev.httpStatus ?? 'ERR'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {ev.latencyMs}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                            {ev.message}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : (
    <section className="tr-scan" aria-label="异动扫描结果">
      <header className="tc-tools"><b>收盘异动</b><span className="tc-spacer"/>
        <button disabled={scannerLoading} onClick={()=>void runAnomalyScan(false)}>本地缓存扫描</button>
        <button className="tc-ai" disabled={scannerLoading} onClick={()=>void runAnomalyScan(true)}><RefreshCw size={13}/>同步后重算</button>
      </header>
      <p>当前证券、自选与核心池，最多 18 只。需最近连续 21 个交易日的 Tushare 前复权日线。点击证券可在图上核对这 21 根。</p>
      {scannerError && <p className="tc-warning" role="alert">{scannerError}</p>}
      {scannerLoading && <p role="status">正在核对日线、交易日历和量价…</p>}
      {scanResult && <>
        <div className="tr-stages"><span>{scanResult.tradeDate??'日历未核实'} 收盘</span>→<span>读取 {scanResult.symbols.length} 只</span>→
          <span>符合 {scanResult.anomalies.length} 只</span>→<b>触发 {scanResult.anomalies.filter(row=>row.signalTag!=='NORMAL').length} 只</b></div>
        {scanResult.syncSummary.requestedSync && <p>本次取回 {scanResult.syncSummary.syncedQuotes} 份快照、{scanResult.syncSummary.syncedBars} 组当期日线。满足日期和覆盖要求的本地日线也会参与。</p>}
        <details><summary>查看触发顺序与评分公式</summary>
          <p>按未四舍五入的数据判定，显示首个命中标签。末量 / 前 20 日均量 ≥ 1.8 倍，单日绝对涨跌 ≥ 3.5%，末收触及前 20 日最高或最低价，20 日年化波动率 ≥ 45%。</p>
          <p>异动分 = |单日涨跌百分数| × 10 + 超出 1 的量比部分 × 18 + 触及通道边界加 15。波动率仅用于标签。分数用于排序，不表示方向或概率。</p>
        </details>
        {scanResult.anomalies.length>0 ? <div className="tr-scan-table"><table><thead><tr>
          {['证券','收盘','日涨跌','20 日量比','年化波动','触发条件','异动分'].map(label=><th key={label}>{label}</th>)}
        </tr></thead><tbody>{scanResult.anomalies.map(row=><tr key={row.symbol} title={row.source+' · '+row.tradeDate}>
          <td><button onClick={()=>onSelect(row.symbol,scanResult.windowStart ? {from:scanResult.windowStart,to:row.tradeDate}:undefined)}>
            {row.name}<small>{row.symbol} · {scanResult.refreshedSymbols?.includes(row.symbol)?'本次取回':'本地日线'}</small></button></td>
          <td>{row.lastPrice?.toFixed(2)??'—'}</td><td style={{color:tone(row.changePct1d)}}>{percent(row.changePct1d)}</td>
          <td>{row.rvol20d?.toFixed(2)??'—'}×</td><td>{row.annualVol20dPct?.toFixed(1)??'—'}%</td>
          <td>{signals[row.signalTag]}
            {row.breakout20d!=='NONE' && (row.breakout20d==='HIGH'?' · 上沿':' · 下沿')}</td>
          <td>{row.anomalyScore.toFixed(1)}<i style={{width:100*row.anomalyScore/(scanResult.anomalies[0].anomalyScore||1)+'%'}}/></td>
        </tr>)}</tbody></table></div>:<p>无符合条件的日线样本，暂不排名。</p>}
        {scanResult.excluded.length>0 && <details open><summary>未入榜 · {scanResult.excluded.length} 只</summary>
          <div className="tr-excluded">{scanResult.excluded.map(row=><button key={row.symbol} onClick={()=>onSelect(row.symbol)}>{row.name} · {row.symbol}<small>{row.reason}</small></button>)}</div>
        </details>}
        <details><summary>本地计算耗时 · {localTime(scanResult.scannedAt)} 上海时间</summary>
          <p>{scanResult.benchmark.symbolCount} 只有效样本 · {scanResult.benchmark.iterations} 轮 · P50 / P95 / P99 为 {scanResult.benchmark.p50Ms} / {scanResult.benchmark.p95Ms} / {scanResult.benchmark.p99Ms} ms。仅含本地计算。{scanResult.benchmark.symbolCount>0 && (scanResult.benchmark.withinPrdBudget?'符合本地耗时预算':'超出本地耗时预算')}</p>
        </details>
      </>}
    </section>
  );
}
