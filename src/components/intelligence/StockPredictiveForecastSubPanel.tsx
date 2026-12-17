import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookmarkPlus,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  Compass,
  Loader2,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  ForecastPipelineStep,
  LlmProvidersRuntimeMeta,
  StockDeepSeekForecastRecord,
  StockForecastHorizon,
  StockFullDiagnosisSnapshot,
  StockIntelDossier,
  ThinkingEffort,
} from '../../domain/types';
import {
  LlmModelSelect,
  LlmReasoningSummaryBox,
  ThinkingEffortSelect,
  buildMissingApiKeyNotice,
  formatProviderBadgeLabel,
  formatThinkingEffortLabel,
  resolveDefaultComplexModel,
  resolveEffectiveLlmConfigured,
} from '../common/LlmModelControls';
import { SafeMarkdownProse } from './SafeMarkdownProse';
import { StockIntelDossierPanel } from './StockIntelDossierPanel';

const HORIZON_OPTIONS: Array<{
  id: StockForecastHorizon;
  label: string;
  hint: string;
}> = [
  { id: 'SHORT_1_5D', label: '1–5 日超短博弈', hint: '筹码承接、主力资金真相与双环情绪共振' },
  { id: 'SWING_5_20D', label: '5–20 日波段主升', hint: 'MA20/VWAP成本支撑、卖方共识催化与板块轮动' },
  { id: 'MEDIUM_20_60D', label: '20–60 日中线预期差', hint: 'Reverse DCF 隐含增速 vs 卖方 EPS 一致预期' },
];

const QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: '买方投委会(IC)全景立项',
    prompt:
      '请以顶级买方投委会视角，综合 8 源实时情报（主力/散户资金流、两融、卖方 EPS 共识、大宗交易、机构调研、行业研报、实时新闻与公告）、买方交叉验证矩阵、2026 大盘双环天气与 Reverse DCF，输出投资评级、概率加权期望收益 E[R]、非共识预期差、资金真相、催化时间轴与事前验尸。',
  },
  {
    label: '主力出货 vs 机构吸筹核查',
    prompt:
      '重点交叉核验近 10 日主力/超大单/散户资金流向、大宗交易机构席位折溢价、两融净买入与 VWAP20 成本偏离，判断当前是机构吸筹锁仓、主力借利好拉高派发还是散户接盘陷阱？给出次日资金与量价证伪红线。',
  },
  {
    label: 'Reverse DCF vs 卖方 EPS 预期差',
    prompt:
      '拆解现价 Reverse DCF 隐含 5 年增速与卖方最新 3 年 EPS 盈利预测的剪刀差：市场隐含预期是否显著低于/高于真实盈利动能？催化验证节点与估值重估路径是什么？',
  },
  {
    label: '空头事前验尸与排雷',
    prompt:
      '请执行严格“事前验尸（Pre-Mortem）”：假设 30 天后该标的暴跌 20%，最可能由哪 3 条资金背离、筹码松动、业绩证伪或板块补跌链条引发？给出无条件止损纪律。',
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

function icRatingBadgeClass(rating: StockDeepSeekForecastRecord['icDecisionRating']): string {
  switch (rating) {
    case '高胜率高赔率·重点跟踪':
      return 'border-rose-400 bg-rose-600 text-white dark:border-rose-500 dark:bg-rose-600';
    case '赔率充足待右侧确认':
      return 'border-sky-400 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-600';
    case '资金估值背离·谨慎回避':
      return 'border-amber-400 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-600';
    case '逻辑证伪·严格规避':
      return 'border-emerald-400 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-700';
    default:
      return 'border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200';
  }
}

interface StockPredictiveForecastSubPanelProps {
  symbol: string;
  deepseekConfigured: boolean;
  deepseekModel: string;
  availableModels: string[];
  llmProviders?: LlmProvidersRuntimeMeta | null;
  onNavigateToTerminal?: (symbol: string) => void;
}

export const StockPredictiveForecastSubPanel: React.FC<StockPredictiveForecastSubPanelProps> = ({
  symbol,
  deepseekConfigured,
  deepseekModel,
  availableModels: _availableModels,
  llmProviders,
  onNavigateToTerminal,
}) => {
  const llmConfigured = resolveEffectiveLlmConfigured(llmProviders, deepseekConfigured);
  const [diagnosis, setDiagnosis] = useState<StockFullDiagnosisSnapshot | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);

  const [dossier, setDossier] = useState<StockIntelDossier | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierSyncing, setDossierSyncing] = useState(false);
  const [dossierError, setDossierError] = useState<string | null>(null);

  const [forecasts, setForecasts] = useState<StockDeepSeekForecastRecord[]>([]);
  const [activeForecastId, setActiveForecastId] = useState<string | null>(null);
  const [activeCatalystIdx, setActiveCatalystIdx] = useState<number>(0);

  const [horizon, setHorizon] = useState<StockForecastHorizon>('SHORT_1_5D');
  const [selectedModel, setSelectedModel] = useState<string>(() =>
    resolveDefaultComplexModel(llmProviders, deepseekModel || 'deepseek-v4-pro'),
  );
  const [modelTouched, setModelTouched] = useState(false);
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>(
    llmProviders?.defaultThinkingEffort ?? 'high',
  );
  const [question, setQuestion] = useState<string>(QUICK_PROMPTS[0].prompt);

  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<ForecastPipelineStep[]>([]);
  const [liveDetail, setLiveDetail] = useState<string>('');
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(0);

  const [promoting, setPromoting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!modelTouched && (llmProviders?.defaultComplexModel || deepseekModel)) {
      setSelectedModel(resolveDefaultComplexModel(llmProviders, deepseekModel || 'deepseek-v4-pro'));
    }
  }, [deepseekModel, llmProviders, modelTouched]);

  const loadGroundTruthAndHistory = useCallback(async (sym: string, autoSync = false) => {
    setDiagLoading(true);
    setDossierLoading(true);
    setErrorMsg(null);
    setDossierError(null);
    try {
      const [diagRes, histRes, dosRes] = await Promise.all([
        fetch(`/api/terminal/stock-diagnosis?symbol=${encodeURIComponent(sym)}${autoSync ? '&sync=1' : ''}`),
        fetch(`/api/intelligence/stock-forecasts?symbol=${encodeURIComponent(sym)}&limit=10`),
        fetch(`/api/intelligence/stock-dossier?symbol=${encodeURIComponent(sym)}`),
      ]);
      if (diagRes.ok) {
        const dJson = (await diagRes.json()) as { diagnosis?: StockFullDiagnosisSnapshot };
        if (dJson.diagnosis) setDiagnosis(dJson.diagnosis);
      }
      if (histRes.ok) {
        const hJson = (await histRes.json()) as { forecasts?: StockDeepSeekForecastRecord[] };
        const list = hJson.forecasts ?? [];
        setForecasts(list);
        setActiveForecastId(list[0]?.forecastId ?? null);
        setActiveCatalystIdx(0);
      }
      if (dosRes.ok) {
        const dosJson = (await dosRes.json()) as { dossier?: StockIntelDossier | null };
        setDossier(dosJson.dossier ?? null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载个股前瞻底盘失败');
    } finally {
      setDiagLoading(false);
      setDossierLoading(false);
    }
  }, []);

  const handleSyncDossier = useCallback(async () => {
    setDossierSyncing(true);
    setDossierError(null);
    try {
      const resp = await fetch('/api/intelligence/stock-dossier/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol }),
      });
      const json = (await resp.json()) as { dossier?: StockIntelDossier; error?: string };
      if (!resp.ok || !json.dossier) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      setDossier(json.dossier);
      setNoticeMsg(
        `已完成 ${json.dossier.secName} (${json.dossier.symbol}) 8 源实时情报同步（${json.dossier.liveChannelCount}/${json.dossier.channels.length} 通道命中）。`,
      );
    } catch (err) {
      setDossierError(err instanceof Error ? err.message : '8 源情报实时采集失败');
    } finally {
      setDossierSyncing(false);
    }
  }, [symbol]);

  useEffect(() => {
    void loadGroundTruthAndHistory(symbol, false);
  }, [symbol, loadGroundTruthAndHistory]);

  const activeForecast =
    forecasts.find((f) => f.forecastId === activeForecastId) ?? forecasts[0] ?? null;

  const handleRunStreamForecast = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!llmConfigured) {
      setErrorMsg(
        buildMissingApiKeyNotice(llmProviders) ||
          '服务端尚未配置 AI 模型密钥（DEEPSEEK_API_KEY 或 MINIMAX_API_KEY），无法调用个股前瞻引擎。',
      );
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
          thinkingEffort,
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
              setActiveForecastId(fc.forecastId);
              setActiveCatalystIdx(0);
              setNoticeMsg(`已完成 ${fc.secName} (${fc.symbol}) 的 ${fc.horizonLabel} 买方投委会 360° 推演并落盘。`);
              // Refresh persisted 8-channel dossier if backend auto-synced it
              fetch(`/api/intelligence/stock-dossier?symbol=${encodeURIComponent(symbol)}`)
                .then((r) => (r.ok ? r.json() : null))
                .then((j: { dossier?: StockIntelDossier | null } | null) => {
                  if (j?.dossier) setDossier(j.dossier);
                })
                .catch(() => {});
            }
          } else if (eventName === 'error') {
            throw new Error(
              typeof payload.error === 'string' ? payload.error : 'AI 个股前瞻推演失败',
            );
          }
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI 个股前瞻推演失败');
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
    <div className="space-y-5">
      {/* 1. Compact 360° Ground-Truth Chassis Fed Into DeepSeek */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Compass className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>AI 推理前置 360° 实盘事实底盘（所见即所喂，杜绝脱离盘面的空泛猜测）</span>
            </div>
            <h2 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {diagnosis ? `${diagnosis.secName} (${diagnosis.symbol})` : symbol}{' '}
              {diagnosis?.currentPrice !== null && diagnosis?.currentPrice !== undefined && (
                <span className="ml-2 font-mono text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  ¥{diagnosis.currentPrice.toFixed(2)}
                </span>
              )}
              {diagnosis?.compositeScore !== null && diagnosis?.compositeScore !== undefined && (
                <span className="ml-2 font-mono text-xs font-medium text-sky-700 dark:text-sky-400">
                  五维底盘分 {diagnosis.compositeScore}/100 · {diagnosis.overallRegimeLabel}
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
                <span>打开 K 线与全维前瞻舱</span>
              </button>
            )}
            <button
              type="button"
              disabled={diagLoading}
              onClick={() => void loadGroundTruthAndHistory(symbol, true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${diagLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>补齐最新日K与底盘</span>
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
              <div className="text-[11px] text-slate-500 dark:text-slate-400">确定性 1–5D 走廊</div>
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

      {/* 1.5 Interactive 8-Channel Real Intelligence Dossier & Buy-Side Cross-Signal Matrix */}
      <StockIntelDossierPanel
        symbol={symbol}
        dossier={dossier}
        loading={dossierLoading}
        syncing={dossierSyncing}
        error={dossierError}
        onSync={() => void handleSyncDossier()}
      />

      {/* 2. Multi-Provider 360° Buy-Side IC Forecast Command Console */}
      <form
        onSubmit={handleRunStreamForecast}
        className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              AI 买方投委会 (IC) 360° 前瞻推演工作台（DeepSeek · MiniMax 套餐）
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              融合 8 源实时情报（主力/散户资金流、两融、卖方 EPS 一致预期、大宗交易、调研、新闻、公告）、买方交叉背离核验与当前股价隐含预期测算（Reverse DCF），用通俗中文给出评级、概率加权期望收益 E[R] 与事前风险排雷
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <LlmModelSelect
              ariaLabel="选择 360 前瞻推演模型"
              value={selectedModel}
              llmProviders={llmProviders}
              disabled={running}
              onChange={(m) => {
                setModelTouched(true);
                setSelectedModel(m);
              }}
            />

            <ThinkingEffortSelect
              ariaLabel="选择 360 前瞻推演思考度"
              value={thinkingEffort}
              disabled={running}
              onChange={setThinkingEffort}
            />

            <button
              type="submit"
              disabled={running || !llmConfigured}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{running ? `${selectedModel} 推演中...` : '启动 360° 前瞻推演'}</span>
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
        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {activeForecast.icDecisionRating && (
                  <span
                    className={`rounded border px-2 py-0.5 text-xs font-semibold ${icRatingBadgeClass(
                      activeForecast.icDecisionRating,
                    )}`}
                  >
                    IC 评级：{activeForecast.icDecisionRating}
                  </span>
                )}
                <span
                  className={`rounded border px-2 py-0.5 text-xs font-semibold ${biasBadgeClass(
                    activeForecast.predictionBias,
                  )}`}
                >
                  {activeForecast.predictionBias}
                </span>
                {activeForecast.expectedValuePct !== null &&
                  activeForecast.expectedValuePct !== undefined && (
                    <span
                      className={`rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-bold tabular-nums dark:border-slate-700 dark:bg-slate-950 ${
                        activeForecast.expectedValuePct >= 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      E[R] {fmtSignedPct(activeForecast.expectedValuePct, 1)}
                    </span>
                  )}
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {activeForecast.secName} ({activeForecast.symbol})
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  · {activeForecast.horizonLabel} · 基准日 {activeForecast.tradeDate}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>{activeForecast.createdAt.slice(0, 19).replace('T', ' ')}</span>
                <span>
                  · 模型 {formatProviderBadgeLabel(activeForecast.providerUsed, activeForecast.modelUsed)} ·{' '}
                  {activeForecast.modelUsed ?? 'DeepSeek'}
                </span>
                {activeForecast.thinkingEffort && (
                  <span>· {formatThinkingEffortLabel(activeForecast.thinkingEffort)}</span>
                )}
                {activeForecast.tokenUsage && (
                  <span>· Tokens {activeForecast.tokenUsage.totalTokens.toLocaleString()}</span>
                )}
                {typeof activeForecast.intelChannelsUsed === 'number' && activeForecast.intelChannelsUsed > 0 && (
                  <span>· 实证通道 {activeForecast.intelChannelsUsed} 路</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {forecasts.length > 1 && (
                <select
                  aria-label="切换历史个股前瞻记录"
                  value={activeForecast.forecastId}
                  onChange={(e) => {
                    setActiveForecastId(e.target.value);
                    setActiveCatalystIdx(0);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  {forecasts.map((fc) => (
                    <option key={fc.forecastId} value={fc.forecastId}>
                      {fc.createdAt.slice(5, 16).replace('T', ' ')} · {fc.horizonLabel} · {fc.predictionBias}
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
                  <span>{promoting ? '沉淀中...' : '沉淀至量化机会假设'}</span>
                </button>
              )}
            </div>
          </div>

          <LlmReasoningSummaryBox
            reasoningSummary={activeForecast.reasoningSummary}
            providerUsed={activeForecast.providerUsed}
            modelUsed={activeForecast.modelUsed}
            thinkingEffort={activeForecast.thinkingEffort}
          />

          {/* Core Verdict */}
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5 text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
            <span className="font-semibold text-slate-900 dark:text-slate-100">投委会总判定：</span>
            {activeForecast.overallVerdict}
          </div>

          {/* Buy-Side Institutional Highlight: Variant Perception × Capital Truth */}
          {(activeForecast.variantPerception || activeForecast.capitalTruth) && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeForecast.variantPerception && (
                <div className="rounded-md border border-sky-200/90 bg-sky-50/40 p-3.5 text-xs dark:border-sky-900/60 dark:bg-sky-950/20">
                  <div className="flex items-center gap-1.5 font-semibold text-sky-900 dark:text-sky-300">
                    <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>非共识预期差（市场还没看懂的逻辑差）</span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-700 dark:text-slate-300">
                    {activeForecast.variantPerception}
                  </p>
                </div>
              )}
              {activeForecast.capitalTruth && (
                <div className="rounded-md border border-rose-200/90 bg-rose-50/40 p-3.5 text-xs dark:border-rose-900/60 dark:bg-rose-950/20">
                  <div className="flex items-center gap-1.5 font-semibold text-rose-900 dark:text-rose-300">
                    <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>资金真相核验（主力 / 机构 / 两融 vs 散户）</span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-700 dark:text-slate-300">
                    {activeForecast.capitalTruth}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 3-Scenario Probability & Tactical Matrix */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Target className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>三情景概率分布与价位战术矩阵</span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {activeForecast.scenarioMatrix.map((sc, idx) => {
                const borderTone =
                  sc.scenarioType === 'BULL'
                    ? 'border-rose-200 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20'
                    : sc.scenarioType === 'BEAR'
                      ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                      : 'border-sky-200 bg-sky-50/40 dark:border-sky-900/50 dark:bg-sky-950/20';
                const barTone =
                  sc.scenarioType === 'BULL'
                    ? 'bg-rose-600 dark:bg-rose-500'
                    : sc.scenarioType === 'BEAR'
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : 'bg-sky-600 dark:bg-sky-500';
                return (
                  <div key={`${sc.scenarioType}-${idx}`} className={`rounded-md border p-3.5 text-xs ${borderTone}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {sc.title}
                      </span>
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {sc.probabilityPct}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                      <div className={`h-full rounded-full ${barTone}`} style={{ width: `${sc.probabilityPct}%` }} />
                    </div>
                    <div className="mt-2 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      目标区间：{sc.targetPriceRange}
                    </div>
                    <div className="mt-2 space-y-1 text-[11px] leading-snug text-slate-700 dark:text-slate-300">
                      <div>
                        <span className="font-semibold">触发信号：</span>
                        {sc.triggerCondition}
                      </div>
                      <div>
                        <span className="font-semibold">失效边界：</span>
                        {sc.invalidationCondition}
                      </div>
                      <div>
                        <span className="font-semibold">战术预案：</span>
                        {sc.tacticalPlan}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4 Pillar Synthesis Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">领先一步核心论点</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.leadEdgeThesis}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">资金与 20 日平均成交成本（VWAP）拆解</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.capitalAndChipRead}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">板块与大盘追涨/抄底风向匹配</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.sectorAndDualFeedbackFit}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">估值与当前股价隐含增长预期差（Reverse DCF）</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.valuationAndExpectationGap}
              </p>
            </div>
          </div>

          {/* Interactive Catalyst Timeline (Verify vs Falsify Rules) */}
          {activeForecast.catalystTimeline && activeForecast.catalystTimeline.length > 0 && (
            <div className="rounded-md border border-slate-200 bg-slate-50/40 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <CalendarClock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>可证伪催化时间轴（点击时间窗核验验证/证伪标准）</span>
                </div>
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  共 {activeForecast.catalystTimeline.length} 个观察节点
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeForecast.catalystTimeline.map((item, idx) => {
                  const selected = idx === activeCatalystIdx;
                  return (
                    <button
                      key={`${item.windowLabel}-${idx}`}
                      type="button"
                      onClick={() => setActiveCatalystIdx(idx)}
                      className={`rounded border px-2.5 py-1 text-left text-[11px] font-medium transition-colors ${
                        selected
                          ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-600'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      <span className="font-mono font-semibold">{item.windowLabel}</span> · {item.event}
                    </button>
                  );
                })}
              </div>
              {activeForecast.catalystTimeline[activeCatalystIdx] && (
                <div className="mt-2.5 grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-2">
                  <div className="rounded border border-rose-200/80 bg-white p-2.5 dark:border-rose-900/50 dark:bg-slate-900">
                    <div className="font-semibold text-rose-700 dark:text-rose-400">多头验证标准 (Verify)</div>
                    <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                      {activeForecast.catalystTimeline[activeCatalystIdx].verifyRule}
                    </p>
                  </div>
                  <div className="rounded border border-emerald-200/80 bg-white p-2.5 dark:border-emerald-900/50 dark:bg-slate-900">
                    <div className="font-semibold text-emerald-700 dark:text-emerald-400">逻辑证伪红线 (Falsify)</div>
                    <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                      {activeForecast.catalystTimeline[activeCatalystIdx].falsifyRule}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Devil's Advocate Traps + Pre-Mortem */}
          <div className="rounded-md border border-amber-300/80 bg-amber-50/50 p-3.5 text-xs dark:border-amber-900/60 dark:bg-amber-950/20">
            <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>独立反方泼冷水、事前验尸 (Pre-Mortem) 与防接盘排雷</span>
            </div>
            {activeForecast.preMortemRisk && (
              <div className="mt-2 rounded border border-amber-300/70 bg-white/75 px-3 py-2 text-[11px] leading-relaxed text-amber-950 dark:border-amber-800/60 dark:bg-slate-950/60 dark:text-amber-200">
                <span className="font-semibold">事前验尸推演：</span>
                {activeForecast.preMortemRisk}
              </div>
            )}
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-amber-950/90 dark:text-amber-200/90">
              {activeForecast.contrarianTraps.map((trap, i) => (
                <li key={i}>{trap}</li>
              ))}
            </ul>
          </div>

          {/* Collapsible Full AI Markdown Report */}
          <details className="group rounded-md border border-slate-200 dark:border-slate-800">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <span>展开完整 AI 推演研报正文（通俗因果解析）</span>
              <ChevronDown
                className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="border-t border-slate-100 p-4 dark:border-slate-800">
              <SafeMarkdownProse content={activeForecast.answerMarkdown} />
            </div>
          </details>

          {/* Collapsible Epistemic 6-Layer Audit */}
          {activeForecast.epistemicBreakdown && (
            <details className="group rounded-md border border-slate-200 dark:border-slate-800">
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>展开 6 层认识论证据边界（事实 / 计算 / 假设 / 推断 / 未知 / 证伪）</span>
                <ChevronDown
                  className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 p-4 text-[11px] dark:border-slate-800 md:grid-cols-2 lg:grid-cols-3">
                {[
                  { label: '已验证事实 (Facts)', items: activeForecast.epistemicBreakdown.facts },
                  { label: '确定性计算 (Calculations)', items: activeForecast.epistemicBreakdown.calculations },
                  { label: '推演前提假设 (Assumptions)', items: activeForecast.epistemicBreakdown.assumptions },
                  { label: '前瞻推断 (Inferences)', items: activeForecast.epistemicBreakdown.inferences },
                  { label: '数据缺口与未知 (Unknowns)', items: activeForecast.epistemicBreakdown.unknowns },
                  {
                    label: '明确证伪条件 (Invalidation)',
                    items: activeForecast.epistemicBreakdown.invalidationConditions,
                  },
                ].map((sec) => (
                  <div key={sec.label} className="rounded border border-slate-200/80 p-2.5 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">{sec.label}</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600 dark:text-slate-400">
                      {sec.items.length > 0 ? (
                        sec.items.map((it, idx) => <li key={idx}>{it}</li>)
                      ) : (
                        <li>—</li>
                      )}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      ) : (
        <section className="rounded-lg border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          尚未针对 <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{symbol}</span> 生成 360° 前瞻推演记录。选择上方周期与推演视角后，点击「启动 360° 前瞻推演」即可实时流式生成并自动落盘。
        </section>
      )}
    </div>
  );
};
