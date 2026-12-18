import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  MessageSquare,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  ForecastPipelineStep,
  IntelligenceQaMessage,
  LlmProvider,
  LlmProvidersRuntimeMeta,
  LlmResilienceTelemetry,
  StockDeepSeekForecastRecord,
  StockForecastHorizon,
  ThinkingEffort,
  TradingHorizon,
} from '../../domain/types';
import {
  LlmModelSelect,
  LlmReasoningSummaryBox,
  ThinkingEffortSelect,
  buildMissingApiKeyNotice,
  formatProviderBadgeLabel,
  resolveDefaultComplexModel,
  resolveEffectiveLlmConfigured,
} from '../common/LlmModelControls';
import { StreamingThinkingPanel } from '../common/StreamingThinkingPanel';
import { SafeMarkdownProse } from '../intelligence/SafeMarkdownProse';

const HORIZON_OPTIONS: Array<{
  id: StockForecastHorizon;
  label: string;
  hint: string;
}> = [
  { id: 'SHORT_1_5D', label: '1–5日超短/短线', hint: '五档筹码、主力流向与双环情绪' },
  { id: 'SWING_5_20D', label: '5–20日中短趋势', hint: 'VWAP成本支撑、题材身位与波段' },
  { id: 'MEDIUM_20_60D', label: '20–60日中线预期差', hint: 'Reverse DCF 隐含增速与盈利预期' },
];

const QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: '买方投委会(IC)立项',
    prompt:
      '请结合实时盘口量价、近10日分档资金与两融、所属题材与龙头周期定位、大盘双环天气、Reverse DCF估值及最新公告，输出通俗清晰的买方投委会结论、三情景价位触发点与事前验尸。',
  },
  {
    label: '吸筹 vs 出货核查',
    prompt:
      '重点交叉核验近10日主力/超大单/小单净流向、委比与外内盘、VWAP20偏离与大宗交易，用通俗语言说明当前资金真实意图与次日量价证伪红线。',
  },
  {
    label: '题材身位与预期差',
    prompt:
      '评估该标的在所属热门概念与行业中的核心身位（领涨核心/中军/跟风/补跌风险），结合Reverse DCF与卖方盈利共识判断后续预期差空间。',
  },
];

function mapTradingToForecastHorizon(th?: TradingHorizon): StockForecastHorizon {
  if (th === 'MEDIUM') return 'MEDIUM_20_60D';
  if (th === 'MID_SHORT') return 'SWING_5_20D';
  return 'SHORT_1_5D';
}

function biasTone(bias: StockDeepSeekForecastRecord['predictionBias']): string {
  switch (bias) {
    case '看多蓄势':
      return 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300';
    case '排雷规避':
      return 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300';
    case '谨慎防守':
      return 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300';
    default:
      return 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300';
  }
}

export interface StockResearchAiTabProps {
  symbol: string;
  secName: string;
  forecasts: StockDeepSeekForecastRecord[];
  qaMessages: IntelligenceQaMessage[];
  deepseekConfigured: boolean;
  deepseekModel: string;
  llmProviders?: LlmProvidersRuntimeMeta | null;
  tradingHorizon?: TradingHorizon;
  expandNonce?: number;
  onRefreshWorkspace: () => void;
}

export const StockResearchAiTab: React.FC<StockResearchAiTabProps> = ({
  symbol,
  secName,
  forecasts: initialForecasts,
  qaMessages: initialQaMessages,
  deepseekConfigured,
  deepseekModel,
  llmProviders,
  tradingHorizon,
  expandNonce = 0,
  onRefreshWorkspace,
}) => {
  const llmConfigured = resolveEffectiveLlmConfigured(llmProviders, deepseekConfigured);
  const [forecasts, setForecasts] = useState<StockDeepSeekForecastRecord[]>(initialForecasts);
  const [qaMessages, setQaMessages] = useState<IntelligenceQaMessage[]>(initialQaMessages);
  const [panelExpanded, setPanelExpanded] = useState(false);
  const [panelMode, setPanelMode] = useState<'forecast' | 'qa'>('forecast');

  const [horizon, setHorizon] = useState<StockForecastHorizon>(() =>
    mapTradingToForecastHorizon(tradingHorizon),
  );
  const [selectedModel, setSelectedModel] = useState<string>(() =>
    resolveDefaultComplexModel(llmProviders, deepseekModel || 'MiniMax-M4'),
  );
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>('medium');
  const [question, setQuestion] = useState(QUICK_PROMPTS[0].prompt);

  const [running, setRunning] = useState(false);
  const [liveDetail, setLiveDetail] = useState('');
  const [liveElapsedMs, setLiveElapsedMs] = useState(0);
  const [liveThinkingText, setLiveThinkingText] = useState('');
  const [liveThinkingChars, setLiveThinkingChars] = useState(0);
  const [liveContentChars, setLiveContentChars] = useState(0);
  const [livePhase, setLivePhase] = useState<'thinking' | 'content' | null>(null);
  const [liveProvider, setLiveProvider] = useState<LlmProvider | null>(null);
  const [liveModelUsed, setLiveModelUsed] = useState<string | null>(null);
  const [liveResilience, setLiveResilience] = useState<LlmResilienceTelemetry | null>(null);
  const [liveIdleDeltaMs, setLiveIdleDeltaMs] = useState<number | null>(null);
  const [liveSteps, setLiveSteps] = useState<ForecastPipelineStep[]>([]);

  const [activeForecastId, setActiveForecastId] = useState<string | null>(
    initialForecasts[0]?.forecastId ?? null,
  );
  const [verdictOpen, setVerdictOpen] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Instant Stock Q&A
  const [qaInput, setQaInput] = useState('');
  const [askingQa, setAskingQa] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setForecasts(initialForecasts);
    setActiveForecastId(initialForecasts[0]?.forecastId ?? null);
    setQaMessages(initialQaMessages);
  }, [symbol, initialForecasts, initialQaMessages]);

  useEffect(() => {
    if (tradingHorizon) {
      setHorizon(mapTradingToForecastHorizon(tradingHorizon));
    }
  }, [tradingHorizon]);

  useEffect(() => {
    if (expandNonce > 0) {
      setPanelExpanded(true);
      setPanelMode('forecast');
    }
  }, [expandNonce]);

  const activeForecast =
    forecasts.find((f) => f.forecastId === activeForecastId) ?? forecasts[0] ?? null;

  const handleRunForecast = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!llmConfigured) {
      setPanelExpanded(true);
      setErrorMsg(
        buildMissingApiKeyNotice(llmProviders) ||
          '服务端尚未配置 DeepSeek 或 MiniMax API 密钥，无法运行 AI 个股深度推演。',
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setPanelExpanded(true);
    setPanelMode('forecast');
    setRunning(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setLiveSteps([]);
    setLiveThinkingText('');
    setLiveThinkingChars(0);
    setLiveContentChars(0);
    setLivePhase('thinking');
    setLiveResilience(null);
    setLiveIdleDeltaMs(0);
    setLiveProvider(null);
    setLiveModelUsed(selectedModel);
    setLiveDetail(`正在连接 ${selectedModel}（思考度 ${thinkingEffort}）发起流式推演...`);
    setLiveElapsedMs(0);

    try {
      const resp = await fetch('/api/intelligence/stock-forecast-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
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
      if (!reader) throw new Error('浏览器不支持流式响应读取');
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
            if (payload.phase === 'thinking' || payload.phase === 'content') {
              setLivePhase(payload.phase);
            }
            if (typeof payload.thinkingText === 'string') {
              setLiveThinkingText(payload.thinkingText);
            }
            if (typeof payload.thinkingChars === 'number') {
              setLiveThinkingChars(payload.thinkingChars);
            }
            if (typeof payload.contentChars === 'number') {
              setLiveContentChars(payload.contentChars);
            }
            if (payload.provider === 'DEEPSEEK' || payload.provider === 'MINIMAX') {
              setLiveProvider(payload.provider);
            }
            if (typeof payload.model === 'string') setLiveModelUsed(payload.model);
            if (payload.resilience && typeof payload.resilience === 'object') {
              setLiveResilience(payload.resilience as LlmResilienceTelemetry);
            }
            if (typeof payload.idleSinceDeltaMs === 'number') {
              setLiveIdleDeltaMs(payload.idleSinceDeltaMs);
            }
          } else if (eventName === 'complete') {
            const fc = payload.forecast as StockDeepSeekForecastRecord | undefined;
            if (fc) {
              setForecasts((prev) => [fc, ...prev.filter((x) => x.forecastId !== fc.forecastId)]);
              setActiveForecastId(fc.forecastId);
              setVerdictOpen(true);
              setNoticeMsg(`已完成 ${fc.secName} (${fc.symbol}) 买方 360° 深度研判并落盘。`);
              onRefreshWorkspace();
            }
          } else if (eventName === 'error') {
            throw new Error(typeof payload.error === 'string' ? payload.error : '推演失败');
          }
        }
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : '个股 AI 360° 推演失败');
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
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
        thesis?: { thesisId: string };
        forecast?: StockDeepSeekForecastRecord;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      if (json.forecast) {
        setForecasts((prev) =>
          prev.map((f) => (f.forecastId === json.forecast!.forecastId ? json.forecast! : f)),
        );
      }
      setNoticeMsg(`已沉淀至备选研究假设池 (${json.thesis?.thesisId ?? 'OK'})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '沉淀研究假设失败');
    } finally {
      setPromoting(false);
    }
  };

  const handleAskQa = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = qaInput.trim();
    if (!q || !llmConfigured) return;
    setAskingQa(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/intelligence/qa/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          question: q,
          mode: 'QA',
          requestedModel: selectedModel,
          thinkingEffort,
        }),
      });
      const json = (await res.json()) as {
        message?: IntelligenceQaMessage;
        error?: string;
      };
      if (!res.ok || !json.message) throw new Error(json.error || `HTTP ${res.status}`);
      setQaMessages((prev) => [json.message!, ...prev]);
      setQaInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '个股智能问答失败');
    } finally {
      setAskingQa(false);
    }
  };

  const effectiveThinkingStream =
    liveThinkingText ||
    (liveSteps.length > 0
      ? liveSteps.map((s) => `[${s.status}] ${s.title}: ${s.summary}`).join('\n')
      : '');

  return (
    <section
      aria-label="AI 深度研判任务栏"
      data-testid="compact-ai-workbench"
      className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Compact Single-Row Launcher Bar (Always slim until expanded or running) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span className="whitespace-nowrap">AI 深度研判任务</span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {secName} · {HORIZON_OPTIONS.find((h) => h.id === horizon)?.label}
            {activeForecast ? ` · 已有 ${forecasts.length} 份历史推演` : ' · 暂无历史报告'}
          </span>
          {activeForecast && (
            <button
              type="button"
              onClick={() => setVerdictOpen((v) => !v)}
              className="whitespace-nowrap text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-400"
            >
              {verdictOpen ? '收起结论' : `查看最近结论（${activeForecast.predictionBias}）`}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <LlmModelSelect
            ariaLabel="选择 AI 研判模型"
            value={selectedModel}
            onChange={setSelectedModel}
            llmProviders={llmProviders}
            disabled={running || askingQa}
            className="h-8 rounded sm:max-w-[235px]"
          />
          <ThinkingEffortSelect
            ariaLabel="选择 AI 研判思考强度"
            value={thinkingEffort}
            onChange={setThinkingEffort}
            disabled={running || askingQa}
            compact
            className="h-8 rounded"
          />
          <button
            type="button"
            disabled={running || !llmConfigured}
            onClick={() => void handleRunForecast()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
          >
            {running ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>推演中 ({Math.round(liveElapsedMs / 1000)}s)</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>一键推演</span>
              </>
            )}
          </button>
          <button
            type="button"
            data-testid="toggle-ai-workbench-btn"
            aria-expanded={panelExpanded}
            onClick={() => setPanelExpanded((v) => !v)}
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <span>{panelExpanded ? '收起任务台' : '展开配置/问答'}</span>
            {panelExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Live Streaming Thinking Chain (Visible immediately when running) */}
      {(running || (panelExpanded && (liveThinkingText || liveSteps.length > 0))) && (
        <div className="border-t border-slate-100 px-4 py-3 dark:border-slate-800">
          <StreamingThinkingPanel
            running={running}
            thinkingText={effectiveThinkingStream}
            thinkingChars={liveThinkingChars}
            contentChars={liveContentChars}
            phase={livePhase}
            elapsedMs={liveElapsedMs}
            idleSinceDeltaMs={liveIdleDeltaMs}
            provider={liveProvider ?? liveResilience?.provider}
            model={liveModelUsed ?? selectedModel}
            thinkingEffort={thinkingEffort}
            resilience={liveResilience}
            statusDetail={liveDetail}
            compact
            onCancel={running ? () => abortRef.current?.abort() : undefined}
          />
        </div>
      )}

      {/* Expandable Task Configurator & Q&A Drawer */}
      {panelExpanded && (
        <div className="space-y-3 border-t border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setPanelMode('forecast')}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  panelMode === 'forecast'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                深度推演任务
              </button>
              <button
                type="button"
                onClick={() => setPanelMode('qa')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  panelMode === 'qa'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                <MessageSquare className="h-3 w-3" />
                <span>快速追问 ({qaMessages.length})</span>
              </button>
            </div>
            <span className="text-[11px] text-slate-400">
              支持 DeepSeek 与 MiniMax 共 {(llmProviders?.modelOptions?.length ?? 14)} 个模型 · 流式思维链防超时保活
            </span>
          </div>

          {panelMode === 'forecast' ? (
            <form onSubmit={handleRunForecast} className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                {HORIZON_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setHorizon(opt.id)}
                    className={`rounded-md border px-3 py-2 text-left transition-colors ${
                      horizon === opt.id
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                        : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div
                      className={`mt-0.5 text-[11px] ${
                        horizon === opt.id ? 'text-slate-200' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {opt.hint}
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_PROMPTS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setQuestion(p.prompt)}
                    className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex items-stretch gap-2">
                <textarea
                  rows={2}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  placeholder="输入具体的个股深度研判要求..."
                />
                <button
                  type="submit"
                  disabled={running || !llmConfigured}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  <span>{running ? '推演中...' : '启动流式推演'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-2.5">
              <form onSubmit={handleAskQa} className="flex items-center gap-2">
                <input
                  type="text"
                  value={qaInput}
                  onChange={(e) => setQaInput(e.target.value)}
                  placeholder={`向 ${selectedModel} 追问关于 ${secName} (${symbol}) 的财报、筹码或风险点...`}
                  className="h-8 flex-1 rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                />
                <button
                  type="submit"
                  disabled={askingQa || !qaInput.trim() || !llmConfigured}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  {askingQa ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  <span>提问</span>
                </button>
              </form>

              {qaMessages.length > 0 ? (
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {qaMessages.slice(0, 4).map((m) => (
                    <div
                      key={m.messageId}
                      className="rounded-md border border-slate-200 bg-slate-50/60 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        问：{m.question}
                      </div>
                      <div className="mt-1.5 text-slate-700 dark:text-slate-300">
                        <SafeMarkdownProse content={m.answerMarkdown} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-4 text-center text-xs text-slate-400">
                  暂无历史追问记录，输入问题即可结合本地 PIT 财报与量价快速核查。
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200">
              {errorMsg}
            </div>
          )}
          {noticeMsg && (
            <div className="flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{noticeMsg}</span>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Active Forecast Verdict */}
      {verdictOpen && activeForecast && (
        <div className="border-t border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded border px-2 py-0.5 font-semibold ${biasTone(activeForecast.predictionBias)}`}>
                {activeForecast.predictionBias}
              </span>
              {activeForecast.icDecisionRating && (
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {activeForecast.icDecisionRating}
                </span>
              )}
              <span className="font-mono text-[11px] text-slate-500">
                {formatProviderBadgeLabel(activeForecast.providerUsed, activeForecast.modelUsed)} ·{' '}
                {activeForecast.modelUsed ?? '默认模型'} · {activeForecast.createdAt.slice(0, 16).replace('T', ' ')}
              </span>
            </div>
            <button
              type="button"
              disabled={promoting || Boolean(activeForecast.promotedThesisId)}
              onClick={() => handlePromoteThesis(activeForecast.forecastId)}
              className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-55 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <BookmarkPlus className="h-3 w-3" />
              <span>{activeForecast.promotedThesisId ? '已沉淀至假设池' : '沉淀为研究假设'}</span>
            </button>
          </div>

          <p className="text-xs font-medium leading-relaxed text-slate-900 dark:text-slate-100">
            {activeForecast.overallVerdict}
          </p>

          <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            <div className="rounded border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-semibold text-slate-800 dark:text-slate-200">核心预期差与先手优势</div>
              <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.leadEdgeThesis}
              </p>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="font-semibold text-slate-800 dark:text-slate-200">资金与筹码真相</div>
              <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.capitalAndChipRead}
              </p>
            </div>
          </div>

          {activeForecast.scenarioMatrix.length > 0 && (
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
              {activeForecast.scenarioMatrix.map((sc) => (
                <div
                  key={`${sc.scenarioType}-${sc.title}`}
                  className="rounded border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                >
                  <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-slate-100">
                    <span>{sc.title}</span>
                    <span className="font-mono text-sky-600 dark:text-sky-400">
                      {sc.probabilityPct}%
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    区间：{sc.targetPriceRange}
                  </div>
                  <div className="mt-1 text-slate-600 dark:text-slate-300">
                    触发：{sc.triggerCondition}
                  </div>
                  <div className="mt-0.5 text-rose-700 dark:text-rose-400">
                    失效：{sc.invalidationCondition}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeForecast.contrarianTraps.length > 0 && (
            <div className="mt-2.5 rounded border border-amber-200 bg-amber-50/60 p-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>反方陷阱与排雷清单</span>
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {activeForecast.contrarianTraps.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          )}

          {activeForecast.reasoningSummary && (
            <LlmReasoningSummaryBox
              reasoningSummary={activeForecast.reasoningSummary}
              providerUsed={activeForecast.providerUsed}
              modelUsed={activeForecast.modelUsed}
              thinkingEffort={activeForecast.thinkingEffort}
              className="mt-2.5"
            />
          )}

          {activeForecast.answerMarkdown && (
            <details className="mt-2.5 rounded border border-slate-200 p-2.5 dark:border-slate-800">
              <summary className="cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-200">
                展开完整买方深度研报正文
              </summary>
              <div className="mt-2.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                <SafeMarkdownProse content={activeForecast.answerMarkdown} />
              </div>
            </details>
          )}
        </div>
      )}
    </section>
  );
};
