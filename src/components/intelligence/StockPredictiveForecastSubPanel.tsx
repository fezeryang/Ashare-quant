import React, { useCallback, useEffect, useState } from 'react';
import {CurrentQuote} from '../MarketFeedStatus';
import {
  Activity,
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  Clock,
  Compass,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  ForecastPipelineStep,
  StockDeepSeekForecastRecord,
  StockForecastHorizon,
  StockFullDiagnosisSnapshot,
} from '../../domain/types';
import {Scenarios,ArgumentChart} from './IntelligenceCharts';
import {useReadingSize} from '../ReadingTools';
import {PublicBrief} from '../PublicBrief';
import { SafeMarkdownProse } from './SafeMarkdownProse';

const HORIZON_OPTIONS: Array<{
  id: StockForecastHorizon;
  label: string;
  hint: string;
}> = [
  { id: 'SHORT_1_5D', label: '1–5 日短期情景', hint: '筹码承接、量价变盘与双环情绪共振' },
  { id: 'SWING_5_20D', label: '5–20 日波段情景', hint: 'MA20/VWAP成本支撑、板块轮动与事件催化' },
  { id: 'MEDIUM_20_60D', label: '20–60 日中线预期差', hint: 'Reverse DCF 隐含增速预期差与财报重估' },
];

const QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: '三情景走势与价位推演',
    prompt:
      '请结合行情、行业、财报和公告，逐条核查新闻、政策和讨论样本。给出三种情景的条件、权重和反证，区分已经确认的公司影响与待验证的行业传导。',
  },
  {
    label: '筹码承接与变盘点预判',
    prompt:
      '聚焦上方套牢压力与下方 20/60 日均筹成本支撑，判断当前是蓄势洗盘、主升加速还是高位派发？给出次日放量确认或缩量破位的具体量价阈值。',
  },
  {
    label: '业绩预期差与估值重估',
    prompt:
      '结合所在行业和已披露财报，说明估值假设和可能推翻它的证据。金融企业核对净资产、盈利能力和资本约束。',
  },
  {
    label: '反方证据与风险',
    prompt:
      '从反方角度核对业务传导、板块风险与隔夜风险。指出哪些数据变化会推翻基准情景。',
  },
];

function fmtSignedPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '--';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function biasBadgeClass(bias: StockDeepSeekForecastRecord['predictionBias']): string {
  switch (bias) {
    case '看多蓄势':
      return 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300';
    case '排雷规避':
      return 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300';
    case '谨慎防守':
      return 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300';
    default:
      return 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300';
  }
}

interface StockPredictiveForecastSubPanelProps {
  requestedId?:string;
  onSelect?:(id:string)=>void;
  symbol: string;
  deepseekConfigured: boolean;
  deepseekModel: string;
  availableModels: string[];
  onNavigateToTerminal?: (symbol: string) => void;
}

export const StockPredictiveForecastSubPanel: React.FC<StockPredictiveForecastSubPanelProps> = ({
  requestedId,onSelect,
  symbol,
  deepseekConfigured,
  deepseekModel,
  availableModels,
  onNavigateToTerminal,
}) => {
  const [diagnosis, setDiagnosis] = useState<StockFullDiagnosisSnapshot | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);

  const [forecasts, setForecasts] = useState<StockDeepSeekForecastRecord[]>([]);
  const [activeForecastId, setActiveForecastId] = useState<string | null>(requestedId??null);
  const {style,tools}=useReadingSize();
  const pending=React.useRef<AbortController | null>(null);

  const [horizon, setHorizon] = useState<StockForecastHorizon>('SHORT_1_5D');
  const [selectedModel, setSelectedModel] = useState<string>(deepseekModel || 'deepseek-flash');
  const [question, setQuestion] = useState<string>(QUICK_PROMPTS[0].prompt);

  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<ForecastPipelineStep[]>([]);
  const [liveDetail, setLiveDetail] = useState<string>('');
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(0);

  const [promoting, setPromoting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    if (deepseekModel) setSelectedModel(deepseekModel);
  }, [deepseekModel]);

  const loadGroundTruthAndHistory = useCallback(async (sym: string, autoSync = false) => {
    pending.current?.abort();
    const task=pending.current=new AbortController();
    const signal=task.signal;
    setDiagLoading(true);
    setErrorMsg(null);
    const results=await Promise.allSettled([
      fetch(`/api/terminal/stock-diagnosis?symbol=${encodeURIComponent(sym)}${autoSync ? '&sync=1' : ''}`,{signal}).then(async res=>{
        const data=await res.json();
        if(!res.ok||data.diagnosis?.symbol!==sym)throw Error('行情与指标读取失败');
        if(!signal.aborted)setDiagnosis(data.diagnosis);
      }),
      fetch(`/api/intelligence/stock-forecasts?symbol=${encodeURIComponent(sym)}&limit=25`+(requestedId?'&include='+encodeURIComponent(requestedId):''),{signal}).then(async res=>{
        const data=await res.json();
        if(!res.ok||!Array.isArray(data.forecasts))throw Error('推演档案读取失败');
        if(signal.aborted)return;
        const list=(data.forecasts as StockDeepSeekForecastRecord[]).filter(f=>f.symbol===sym);
        setForecasts(list);
        setActiveForecastId(prev=>requestedId??(list.some(f=>f.forecastId===prev)?prev:list[0]?.forecastId??null));
      })
    ]);
    if(signal.aborted)return;
    if(results.some(x=>x.status==='rejected'))setErrorMsg(results.flatMap((x,i)=>x.status==='rejected'?[i?'未能更新推演档案':'未能更新行情与指标']:[]).join(' · ')+'。已有数据仅供回看。');
    setDiagLoading(false);
  }, [requestedId]);

  useEffect(() => {
    void loadGroundTruthAndHistory(symbol, false);
    return ()=>pending.current?.abort();
  }, [symbol, loadGroundTruthAndHistory]);

  const activeForecast =
    forecasts.find((f) => f.forecastId === activeForecastId) ?? (!requestedId?forecasts[0]:null);

  const handleRunStreamForecast = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!deepseekConfigured) {
      setErrorMsg('服务端尚未配置 DEEPSEEK_API_KEY，无法调用 DeepSeek 个股前瞻引擎。');
      return;
    }
    setRunning(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setLiveSteps([]);
    setLiveDetail('正在建立流式推演通道...');
    setLiveElapsedMs(0);

    try {
      const resp = await fetch('/api/intelligence/stock-forecast-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          horizon,
          question,
          requestedModel: selectedModel,
        }),
      });

      if (!resp.ok) {
        const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${resp.status}`);
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error('浏览器不支持流式读取响应体');

      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          const payload = JSON.parse(dataStr) as Record<string, unknown>;
          if (eventName === 'progress') {
            if (Array.isArray(payload.steps)) {
              setLiveSteps(payload.steps as ForecastPipelineStep[]);
            }
            if (typeof payload.detail === 'string') setLiveDetail(payload.detail);
            if (typeof payload.elapsedMs === 'number') setLiveElapsedMs(payload.elapsedMs);
          } else if (eventName === 'complete') {
            const fc = payload.forecast as StockDeepSeekForecastRecord | undefined;
            if (fc) {
              setForecasts((prev) => [fc, ...prev.filter((x) => x.forecastId !== fc.forecastId)]);
              setActiveForecastId(fc.forecastId);onSelect?.(fc.forecastId);
              setNoticeMsg(`已完成 ${fc.secName} (${fc.symbol}) 的 ${fc.horizonLabel} 360° 前瞻推演并落盘。`);
            }
          } else if (eventName === 'error') {
            throw new Error(
              typeof payload.error === 'string' ? payload.error : 'DeepSeek 个股前瞻推演失败',
            );
          }
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'DeepSeek 个股前瞻推演失败');
    } finally {
      setRunning(false);
    }
  };

  const handlePromoteThesis = async (forecastId: string) => {
    setPromoting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/intelligence/stock-forecasts/${encodeURIComponent(forecastId)}/promote-thesis`,
        { method: 'POST' },
      );
      const json = (await res.json()) as {
        forecast?: StockDeepSeekForecastRecord;
        thesis?: { thesisId: string };
        error?: string;
      };
      if (!res.ok || !json.forecast) throw new Error(json.error || '沉淀投资假设失败');
      setForecasts((prev) =>
        prev.map((f) => (f.forecastId === json.forecast!.forecastId ? json.forecast! : f)),
      );
      setNoticeMsg(
        `已将本次 360° 前瞻沉淀至「量化与估值 → 投资假设生命周期」(${json.thesis?.thesisId ?? ''})，严格只读。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '沉淀投资假设失败');
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div className="ix-forecasts" style={style}>
      <CurrentQuote symbol={symbol}/>
      <details className="ix-current">
        <summary>行情与财报快照　{diagnosis?.asOfDate??(diagLoading?'读取中':'暂无资料')}</summary>
      {/* 1. Compact 360° Ground-Truth Chassis Fed Into DeepSeek */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Compass className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>个股情景 · 行情与财报基准</span>
            </div>
            <h2 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {diagnosis ? `${diagnosis.secName} (${diagnosis.symbol})` : symbol}{' '}
              {diagnosis?.currentPrice !== null && diagnosis?.currentPrice !== undefined && (
                <span className="ml-2 font-mono text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  基准收盘 ¥{diagnosis.currentPrice.toFixed(2)}
                </span>
              )}
              {diagnosis?.compositeScore !== null && diagnosis?.compositeScore !== undefined && (
                <span className="ml-2 font-mono text-xs font-medium text-sky-700 dark:text-sky-400">
                  五维评分 {diagnosis.compositeScore}/100 · {diagnosis.overallRegimeLabel}
                </span>
              )}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateToTerminal && (
              <button
                type="button"
                onClick={() => onNavigateToTerminal(symbol)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                <span>查看 K 线</span>
              </button>
            )}
            <button
              type="button"
              disabled={diagLoading}
              onClick={() => void loadGroundTruthAndHistory(symbol, true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${diagLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>更新日线与指标</span>
            </button>
          </div>
        </div>

        {diagnosis && (
          <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">技术与均筹成本</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {diagnosis.technicals?.trendRegime ?? 'K线样本不足'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                MACD {diagnosis.technicals?.macdSignal ?? '--'} · 较VWAP20{' '}
                {fmtSignedPct(diagnosis.technicals?.priceVsVwap20Pct, 1)}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">大盘双环与板块层级</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {diagnosis.sectorStanding.industry} · {diagnosis.sectorStanding.sectorTier}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                {diagnosis.sectorStanding.marketStage}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">估值与隐含预期</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                PE {diagnosis.valuationAnchor.peTtm !== null ? `${diagnosis.valuationAnchor.peTtm.toFixed(1)}x` : '--'} · PB{' '}
                {diagnosis.valuationAnchor.pb !== null ? `${diagnosis.valuationAnchor.pb.toFixed(2)}x` : '--'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                隐含FCF增速 {fmtSignedPct(diagnosis.valuationAnchor.impliedFcfGrowthPct, 1)}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">1–5 日波动参考</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {diagnosis.predictiveScenarios.length > 0
                  ? `¥${diagnosis.predictiveScenarios[2]?.targetPriceLow.toFixed(2) ?? '--'} ~ ¥${diagnosis.predictiveScenarios[0]?.targetPriceHigh.toFixed(2) ?? '--'}`
                  : '待补齐日K'}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                支撑 {diagnosis.technicals?.supportLevels[0]?.price.toFixed(2) ?? '--'} / 压力{' '}
                {diagnosis.technicals?.resistanceLevels[0]?.price.toFixed(2) ?? '--'}
              </div>
            </div>
          </div>
        )}
      </section>

      {diagnosis?.symbol===symbol&&<PublicBrief data={diagnosis.publicBrief}/>}
      </details>
      <details className="ix-form" key={forecasts.length?'history':'initial'} open={!forecasts.length||running}>
        <summary>{running?'推演中':'新建情景推演'} · 选择周期、模型与核查问题</summary>
      <form
        onSubmit={handleRunStreamForecast}
        className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              设置推演条件
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              按启动时的行情、财报、公告与公开情报重新生成。此操作会消耗模型额度。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="选择 DeepSeek 推演模型"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {(availableModels.length > 0
                ? availableModels
                : ['deepseek-flash', 'deepseek-v4-pro']
              ).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={running || !deepseekConfigured}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{running ? 'DeepSeek 推演中...' : '生成情景'}</span>
            </button>
          </div>
        </div>

        {/* Horizon Selector */}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {HORIZON_OPTIONS.map((h) => {
            const active = horizon === h.id;
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => setHorizon(h.id)}
                className={`rounded-md border p-2.5 text-left transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600/20 dark:text-slate-100'
                    : 'border-slate-200 bg-slate-50/50 text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="text-xs font-semibold">{h.label}</div>
                <div
                  className={`mt-0.5 text-[11px] ${
                    active ? 'text-slate-200 dark:text-sky-200/90' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {h.hint}
                </div>
              </button>
            );
          })}
        </div>

        {/* Quick Prompts + Custom Input */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp.label}
              type="button"
              onClick={() => setQuestion(qp.prompt)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {qp.label}
            </button>
          ))}
        </div>

        <textarea
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="输入针对该标的的前瞻推演问题（严禁越权自动下单，仅作只读投研推演）..."
          className="mt-2.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />

        {/* Live 4-Stage SSE Pipeline Progress */}
        {(running || liveSteps.length > 0) && (
          <div className="mt-3 rounded-md border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
              <span className="font-medium text-slate-800 dark:text-slate-200">{liveDetail}</span>
              <span className="font-mono tabular-nums">{(liveElapsedMs / 1000).toFixed(1)}s</span>
            </div>
            {liveSteps.length > 0 && (
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {liveSteps.map((st) => (
                  <div
                    key={st.stepId}
                    className="rounded border border-slate-200 bg-white p-2 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between gap-1 font-semibold text-slate-800 dark:text-slate-200">
                      <span className="truncate">{st.title}</span>
                      <span
                        className={`font-mono text-[10px] ${
                          st.status === 'DONE'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : st.status === 'RUNNING'
                              ? 'text-sky-600 dark:text-sky-400'
                              : st.status === 'BLOCKED'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-400'
                        }`}
                      >
                        {st.status}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[10px] text-slate-500 dark:text-slate-400">
                      {st.summary}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </form>
      </details>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}
      {noticeMsg && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{noticeMsg}</span>
          <button
            type="button"
            onClick={() => setNoticeMsg(null)}
            className="text-[11px] underline opacity-75 hover:opacity-100"
          >
            关闭
          </button>
        </div>
      )}

      {/* 3. Active Persisted 360° Forecast Result */}
      {activeForecast ? (
        <section className="ix-result space-y-4">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded border px-2 py-0.5 text-xs font-semibold ${biasBadgeClass(
                    activeForecast.predictionBias,
                  )}`}
                >
                  {activeForecast.predictionBias}
                </span>
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {activeForecast.secName} ({activeForecast.symbol})
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  · {activeForecast.horizonLabel} · 基准日 {activeForecast.tradeDate}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>{new Date(activeForecast.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})} 上海</span>
                <span aria-label="推演档案编号">{activeForecast.forecastId}</span>
                <span>· 模型 {activeForecast.modelUsed ?? 'deepseek'}</span>
                {activeForecast.tokenUsage && (
                  <span>· Tokens {activeForecast.tokenUsage.totalTokens.toLocaleString()}</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {tools}
              {forecasts.length > 1 && (
                <select
                  aria-label="切换历史个股前瞻记录"
                  value={activeForecast.forecastId}
                  onChange={(e) => {setActiveForecastId(e.target.value);onSelect?.(e.target.value)}}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  {forecasts.map((fc) => (
                    <option key={fc.forecastId} value={fc.forecastId}>
                      {new Date(fc.createdAt).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(5)}  · {fc.horizonLabel} · {fc.predictionBias}
                    </option>
                  ))}
                </select>
              )}

              {activeForecast.promotedThesisId ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>已沉淀假设 {activeForecast.promotedThesisId}</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={promoting}
                  onClick={() => void handlePromoteThesis(activeForecast.forecastId)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{promoting ? '沉淀中...' : '保存为研究假设'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Core Verdict */}
          <div className="ix-verdict">
            <span className="font-semibold text-slate-900 dark:text-slate-100">模型判断　</span>
            {activeForecast.overallVerdict}
          </div>

          <Scenarios key={activeForecast.forecastId} record={activeForecast}/>
          {activeForecast.requestHash&&<details className="text-xs"><summary>核对请求版本</summary>{activeForecast.promptVersion} · SHA-256 {activeForecast.requestHash}</details>}
          {/* 4 Pillar Synthesis Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">核心假设</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.leadEdgeThesis}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">资金与 VWAP 筹码拆解</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.capitalAndChipRead}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">行业与市场环境</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.sectorAndDualFeedbackFit}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">估值依据与局限</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.valuationAndExpectationGap}
              </p>
            </div>
          </div>

          {/* Devil's Advocate Traps */}
          <div className="rounded-md border border-amber-300/80 bg-amber-50/50 p-3.5 text-xs dark:border-amber-900/60 dark:bg-amber-950/20">
            <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>反向证据与主要风险</span>
            </div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-amber-950/90 dark:text-amber-200/90">
              {activeForecast.contrarianTraps.map((trap, i) => (
                <li key={i}>{trap}</li>
              ))}
            </ul>
          </div>

          {/* Collapsible Full DeepSeek Markdown Report */}
          <details className="group rounded-md border border-slate-200 dark:border-slate-800">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <span>展开完整 DeepSeek 推演研报正文</span>
              <ChevronDown
                className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="border-t border-slate-100 p-4 dark:border-slate-800">
              <SafeMarkdownProse content={activeForecast.answerMarkdown} />
            </div>
          </details>

          {activeForecast.epistemicBreakdown&&<ArgumentChart key={activeForecast.forecastId+'facts'} data={activeForecast.epistemicBreakdown}/>}
        </section>
      ) : (
        <section className="rounded-lg border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          {diagLoading?'正在读取推演档案…':errorMsg?'暂时无法确认推演档案。':requestedId?'指定推演与证券不匹配或已不可用。':symbol+' 暂无推演记录。'}
          {!diagLoading&&!activeForecast&&forecasts[0]&&<button onClick={()=>onSelect?.(forecasts[0].forecastId)}>查看最新推演</button>}
          {errorMsg&&<button disabled={diagLoading} onClick={()=>void loadGroundTruthAndHistory(symbol)}>重试</button>}
        </section>
      )}
    </div>
  );
};
