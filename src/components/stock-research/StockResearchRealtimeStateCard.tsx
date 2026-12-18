import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Globe,
  Loader2,
  MessageSquareText,
  Radar,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import type {
  LlmProvidersRuntimeMeta,
  LlmResilienceTelemetry,
  RealTimeQuantCheckStatus,
  RealTimeTone,
  StockBelongingBoardItem,
  StockRealTimeAiDeliberationRecord,
  StockRealTimeStateDiagnosis,
  ThinkingEffort,
} from '../../domain/types';
import {
  formatThinkingEffortLabel,
  LlmModelSelect,
  LlmReasoningSummaryBox,
  resolveEffectiveLlmConfigured,
  ThinkingEffortSelect,
} from '../common/LlmModelControls';
import { StreamingThinkingPanel } from '../common/StreamingThinkingPanel';

function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(2);
}

function fmtSignedPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtYiWan(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = signed ? (v > 0 ? '+' : v < 0 ? '-' : '') : v < 0 ? '-' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(0)}万`;
  return `${sign}${abs.toFixed(0)}`;
}

function pctTone(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) {
    return 'text-slate-600 dark:text-slate-300';
  }
  if (v > 0) return 'text-rose-600 dark:text-rose-400';
  if (v < 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-600 dark:text-slate-300';
}

function toneBadgeClass(tone: RealTimeTone): string {
  switch (tone) {
    case 'STRONG':
      return 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300';
    case 'POSITIVE':
      return 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300';
    case 'CAUTION':
      return 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300';
    case 'WEAK':
      return 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300';
    case 'NEUTRAL':
      return 'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200';
    default:
      return 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400';
  }
}

function checkStatusBadge(status: RealTimeQuantCheckStatus): string {
  switch (status) {
    case 'PASS':
      return 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300';
    case 'WARN':
      return 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300';
    default:
      return 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300';
  }
}

function qualityGradeTone(grade: 'HIGH' | 'MEDIUM' | 'LOW'): string {
  if (grade === 'HIGH') {
    return 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300';
  }
  if (grade === 'MEDIUM') {
    return 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300';
  }
  return 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300';
}

const FOCUSED_QUESTION_PRESETS: string[] = [
  '当前拉升是真强还是诱多派发？',
  '大盘偏弱下是否具备独立行情？',
  '资金双口径分歧该信哪个？',
  '高位/涨停承接与炸板风险如何？',
  '结合双环情绪与板块地位给出防守参照',
];

function fmtTurnoverYiSmart(yi: number | null | undefined): string {
  if (yi === null || yi === undefined || !Number.isFinite(yi)) return '—';
  if (Math.abs(yi) >= 10000) return `${(yi / 10000).toFixed(2)}万亿`;
  return `${yi.toFixed(0)}亿`;
}

function parseSseChunks(
  buffer: string,
  onEvent: (eventName: string, dataJson: string) => void,
): string {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const remainder = blocks.pop() ?? '';
  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      onEvent(eventName, dataLines.join('\n'));
    }
  }
  return remainder;
}

export interface StockResearchRealtimeStateCardProps {
  realtimeState: StockRealTimeStateDiagnosis;
  belongingBoards: StockBelongingBoardItem[];
  selectedBoardCode: string | null;
  llmProviders?: LlmProvidersRuntimeMeta | null;
  refreshing: boolean;
  peersLoading: boolean;
  onRefreshRealtime: () => void;
  onSelectBoard: (board: StockBelongingBoardItem) => void;
  onSelectSymbol: (symbol: string) => void;
  onRealtimeStateUpdated?: (nextState: StockRealTimeStateDiagnosis) => void;
  onOpenMicroTab: () => void;
  onOpenTacticalTab: () => void;
  onOpenSectorTab: () => void;
}

export const StockResearchRealtimeStateCard: React.FC<StockResearchRealtimeStateCardProps> = ({
  realtimeState,
  belongingBoards,
  selectedBoardCode,
  llmProviders,
  refreshing,
  peersLoading,
  onRefreshRealtime,
  onSelectBoard,
  onSelectSymbol,
  onRealtimeStateUpdated,
  onOpenMicroTab,
  onOpenTacticalTab,
  onOpenSectorTab,
}) => {
  const {
    selfState,
    sectorRelationState,
    peerCompetitionState,
    quantQuality,
    crossDateContext,
    aiDeliberation,
    verdictSource,
    aiFreshness,
  } = realtimeState;
  const activeBoardCode = selectedBoardCode ?? sectorRelationState.boardCode ?? '';

  // Strict AI deliberation defaults: MiniMax-M4 + medium thinking effort
  const [requestedModel, setRequestedModel] = useState<string>('MiniMax-M4');
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>('medium');
  const [customFocusOpen, setCustomFocusOpen] = useState(false);
  const [customFocusText, setCustomFocusText] = useState('');
  const [auditOpen, setAuditOpen] = useState(false);
  const [tapeDetailOpen, setTapeDetailOpen] = useState(false);

  const [aiRunning, setAiRunning] = useState(false);
  const [aiThinkingText, setAiThinkingText] = useState('');
  const [aiThinkingChars, setAiThinkingChars] = useState(0);
  const [aiContentChars, setAiContentChars] = useState(0);
  const [aiPhase, setAiPhase] = useState<'thinking' | 'content' | null>(null);
  const [aiElapsedMs, setAiElapsedMs] = useState(0);
  const [aiIdleSinceDeltaMs, setAiIdleSinceDeltaMs] = useState<number | null>(null);
  const [aiResilience, setAiResilience] = useState<LlmResilienceTelemetry | null>(null);
  const [aiStatusDetail, setAiStatusDetail] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiLastRunSymbol, setAiLastRunSymbol] = useState<string | null>(null);
  const lastDeltaAtRef = useRef<number>(0);

  const abortRef = useRef<AbortController | null>(null);
  const anyLlmConfigured = resolveEffectiveLlmConfigured(llmProviders, true);

  // Abort in-flight SSE stream if symbol changes
  useEffect(() => {
    setAiError(null);
    if (aiLastRunSymbol && aiLastRunSymbol !== realtimeState.symbol) {
      abortRef.current?.abort();
      setAiRunning(false);
      setAiThinkingText('');
      setAiThinkingChars(0);
      setAiContentChars(0);
      setAiPhase(null);
      setAiResilience(null);
      setAiStatusDetail('');
    }
  }, [realtimeState.symbol, aiLastRunSymbol]);

  const handleCancelAi = () => {
    abortRef.current?.abort();
    setAiRunning(false);
    setAiStatusDetail('已手动中止实时状态 AI 研判');
  };

  const handleRunAiDeliberation = async (questionOverride?: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const targetSymbol = realtimeState.symbol;
    const effectiveQuestion = (questionOverride ?? customFocusText).trim();
    const startedAt = Date.now();
    setAiLastRunSymbol(targetSymbol);
    setAiRunning(true);
    setAiError(null);
    setAiThinkingText('');
    setAiThinkingChars(0);
    setAiContentChars(0);
    setAiPhase('thinking');
    setAiElapsedMs(0);
    setAiIdleSinceDeltaMs(0);
    lastDeltaAtRef.current = startedAt;
    setAiResilience(null);
    setAiStatusDetail(
      effectiveQuestion
        ? `正在初始化 ${requestedModel}（思考度 ${thinkingEffort}）并定向回答：「${effectiveQuestion.slice(0, 36)}${effectiveQuestion.length > 36 ? '…' : ''}」`
        : `正在初始化 ${requestedModel}（思考度 ${thinkingEffort}）严格状态审计...`,
    );

    try {
      const res = await fetch('/api/stock-research/realtime-state/ai-deliberate-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          symbol: targetSymbol,
          boardCode: activeBoardCode || null,
          requestedModel,
          thinkingEffort,
          customQuestion: effectiveQuestion || null,
        }),
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('浏览器不支持流式 SSE 读取');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let streamErr: string | null = null;
      let updatedState: StockRealTimeStateDiagnosis | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        setAiElapsedMs(Date.now() - startedAt);
        buffer += decoder.decode(value, { stream: true });
        buffer = parseSseChunks(buffer, (eventName, dataJson) => {
          try {
            const payload = JSON.parse(dataJson) as Record<string, unknown>;
            if (eventName === 'progress') {
              if (typeof payload.message === 'string') {
                setAiStatusDetail(payload.message);
              }
              if (payload.phase === 'thinking' || payload.phase === 'content') {
                setAiPhase(payload.phase);
              }
              if (typeof payload.thinkingText === 'string') {
                setAiThinkingText(payload.thinkingText);
                lastDeltaAtRef.current = Date.now();
                setAiIdleSinceDeltaMs(0);
              }
              if (typeof payload.thinkingChars === 'number') {
                setAiThinkingChars(payload.thinkingChars);
              }
              if (typeof payload.contentChars === 'number') {
                setAiContentChars(payload.contentChars);
              }
              if (payload.resilience && typeof payload.resilience === 'object') {
                setAiResilience(payload.resilience as LlmResilienceTelemetry);
              }
              if (lastDeltaAtRef.current > 0) {
                setAiIdleSinceDeltaMs(Math.max(0, Date.now() - lastDeltaAtRef.current));
              }
            } else if (eventName === 'complete') {
              const completeData = payload as {
                aiDeliberation?: StockRealTimeAiDeliberationRecord;
                realtimeState?: StockRealTimeStateDiagnosis;
              };
              if (completeData.realtimeState) {
                updatedState = completeData.realtimeState;
              }
            } else if (eventName === 'error') {
              streamErr =
                typeof payload.error === 'string'
                  ? payload.error
                  : 'AI 实时状态严格研判失败';
            }
          } catch {
            // ignore partial JSON event
          }
        });
      }

      if (streamErr) {
        throw new Error(streamErr);
      }
      if (updatedState) {
        onRealtimeStateUpdated?.(updatedState);
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setAiError(err instanceof Error ? err.message : 'AI 严格状态研判失败');
      }
    } finally {
      setAiElapsedMs(Date.now() - startedAt);
      setAiRunning(false);
    }
  };

  const handleBoardSelectChange = (code: string) => {
    const matched = belongingBoards.find((b) => b.boardCode === code);
    if (matched) onSelectBoard(matched);
  };

  const trySwitchToBoardRef = (code: string | null | undefined) => {
    if (!code) return;
    const matched = belongingBoards.find((b) => b.boardCode === code);
    if (matched) onSelectBoard(matched);
  };

  const rangeSpanReady =
    selfState.highPrice !== null &&
    selfState.lowPrice !== null &&
    selfState.highPrice > selfState.lowPrice;

  const boardsTotal = Math.max(1, sectorRelationState.belongingBoardsCount);
  const upBoardsPct = Math.round((sectorRelationState.upBoardsCount / boardsTotal) * 100);
  const downBoardsPct = Math.round((sectorRelationState.downBoardsCount / boardsTotal) * 100);

  const isAiVerdict = verdictSource === 'AI_DELIBERATED' && aiDeliberation !== null;
  const marketTape = crossDateContext.marketTape ?? null;
  const hasDraftQuestion = customFocusText.trim().length > 0;

  return (
    <section
      aria-label="当前实时三元状态中枢"
      className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Top Synthesis & AI Strict Deliberation Control Strip */}
      <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <div className="flex flex-col gap-2.5">
          <div className="min-w-0 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                <Radar className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>当前实时状态中枢</span>
              </span>

              <span
                data-testid="realtime-composite-verdict"
                className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-bold ${toneBadgeClass(
                  realtimeState.compositeTone,
                )}`}
              >
                {realtimeState.compositeStateLabel}
              </span>

              {isAiVerdict ? (
                <span className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
                  <BrainCircuit className="h-3 w-3" />
                  <span>
                    AI 严格裁决 · {aiDeliberation.modelUsed} ·{' '}
                    {formatThinkingEffortLabel(aiDeliberation.thinkingEffort) || '均衡思考'} ·
                    置信度 {aiDeliberation.confidencePct}%
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <Clock className="h-3 w-3 text-slate-500" />
                  <span>量价量化初筛 · 待 MiniMax-M4 严格复核</span>
                </span>
              )}

              <span
                className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${qualityGradeTone(
                  quantQuality.qualityGrade,
                )}`}
              >
                量化质量 {quantQuality.overallScorePct}/100 ({quantQuality.qualityGrade})
              </span>

              {isAiVerdict && aiDeliberation.overrodeQuantPreScreen && (
                <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  AI 已纠偏量化初筛（原：{quantQuality.preScreenCompositeLabel}）
                </span>
              )}
              {isAiVerdict && !aiDeliberation.overrodeQuantPreScreen && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>AI 复核确认量化初筛</span>
                </span>
              )}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                {realtimeState.tradingStatusLabel} · 盘口 {realtimeState.eventTime ?? '未获取时间戳'} ·{' '}
                {realtimeState.dataOrigin}
              </span>
              <span>· 跨日状态：{quantQuality.freshnessLabel}</span>
              {isAiVerdict && aiFreshness === 'BOARD_CHANGED' && (
                <span className="font-sans font-semibold text-amber-700 dark:text-amber-400">
                  · 对标板块已切换（原AI基准：{aiDeliberation.boardName ?? '默认'}），建议重新研判
                </span>
              )}
              {isAiVerdict && aiFreshness === 'QUOTE_UPDATED' && (
                <span className="font-sans font-semibold text-amber-700 dark:text-amber-400">
                  · 最新盘口时间已更新，建议点击重新研判
                </span>
              )}
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                {realtimeState.summary}
              </strong>{' '}
              <span className="text-slate-600 dark:text-slate-300">
                操作参考：{realtimeState.actionPosture}
              </span>
            </p>
            {isAiVerdict && aiDeliberation.overrideSummary && aiDeliberation.overrodeQuantPreScreen && (
              <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                纠偏依据：{aiDeliberation.overrideSummary}
              </p>
            )}
          </div>

          {/* Controls Toolbar: Board + MiniMax-M4 + Medium + AI Trigger + Fast Refresh */}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
            {belongingBoards.length > 0 && (
              <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                <span className="whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">
                  对标板块
                </span>
                <select
                  aria-label="切换实时状态对标板块"
                  value={activeBoardCode}
                  disabled={peersLoading || aiRunning}
                  onChange={(e) => handleBoardSelectChange(e.target.value)}
                  className="h-8 max-w-[235px] rounded border border-slate-300 bg-white px-2 font-mono text-xs text-slate-800 focus:border-sky-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {belongingBoards.map((b) => (
                    <option key={b.boardCode} value={b.boardCode}>
                      [{b.boardType === 'INDUSTRY' ? '行业' : b.boardType === 'CONCEPT' ? '概念' : '风格'}]{' '}
                      {b.boardName} ({fmtSignedPct(b.pctChg)})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <LlmModelSelect
              ariaLabel="选择实时状态 AI 模型"
              value={requestedModel}
              onChange={setRequestedModel}
              llmProviders={llmProviders}
              disabled={aiRunning}
              className="h-8 rounded sm:max-w-[220px]"
            />
            <ThinkingEffortSelect
              ariaLabel="选择实时状态 AI 思考强度"
              value={thinkingEffort}
              onChange={setThinkingEffort}
              disabled={aiRunning}
              compact
              className="h-8 rounded"
            />

            <button
              type="button"
              data-testid="run-realtime-ai-btn"
              onClick={() => void handleRunAiDeliberation()}
              disabled={aiRunning || !anyLlmConfigured}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              {aiRunning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{hasDraftQuestion ? '定向研判中...' : 'AI 审计中...'}</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{hasDraftQuestion ? '带提问重新研判' : 'AI 严格状态研判'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="toggle-focused-question-btn"
              onClick={() => setCustomFocusOpen((v) => !v)}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border px-2.5 text-[11px] font-medium transition-colors ${
                customFocusOpen || hasDraftQuestion
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>{hasDraftQuestion ? '聚焦提问（已填）' : '聚焦提问'}</span>
            </button>

            <button
              type="button"
              onClick={onRefreshRealtime}
              disabled={refreshing || aiRunning}
              className="ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-slate-300 bg-slate-50 px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? '刷新中...' : '刷新实时状态'}</span>
            </button>
          </div>
        </div>

        {/* Focused Audit Question Bar with Quick Templates, Enter Submit & Dedicated CTA */}
        {customFocusOpen && (
          <div
            data-testid="focused-question-bar"
            className="mt-2.5 space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                data-testid="focused-question-input"
                value={customFocusText}
                disabled={aiRunning}
                onChange={(e) => setCustomFocusText(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.nativeEvent.isComposing &&
                    hasDraftQuestion &&
                    !aiRunning &&
                    anyLlmConfigured
                  ) {
                    e.preventDefault();
                    void handleRunAiDeliberation(customFocusText);
                  }
                }}
                placeholder="输入具体交易疑问，按 Enter 或点击右侧按钮让 AI 基于实盘数据定向回答..."
                className="h-8 flex-1 rounded border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                data-testid="submit-focused-question-btn"
                disabled={!hasDraftQuestion || aiRunning || !anyLlmConfigured}
                onClick={() => void handleRunAiDeliberation(customFocusText)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                {aiRunning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>带问题立即研判</span>
              </button>
              {hasDraftQuestion && (
                <button
                  type="button"
                  disabled={aiRunning}
                  onClick={() => setCustomFocusText('')}
                  className="h-8 shrink-0 rounded border border-slate-200 px-2.5 text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  清空
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-400">快捷聚焦：</span>
              {FOCUSED_QUESTION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={aiRunning}
                  onClick={() => setCustomFocusText(preset)}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-200"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* AI Error Alert */}
        {aiError && (
          <div
            role="alert"
            className="mt-2.5 flex items-start gap-2 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200"
          >
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{aiError}</span>
          </div>
        )}

        {/* Live SSE Streaming Thinking Chain */}
        {(aiRunning || (aiError && aiThinkingText)) && (
          <div className="mt-3">
            <StreamingThinkingPanel
              running={aiRunning}
              thinkingText={aiThinkingText}
              thinkingChars={aiThinkingChars}
              contentChars={aiContentChars}
              phase={aiPhase}
              elapsedMs={aiElapsedMs}
              idleSinceDeltaMs={aiIdleSinceDeltaMs}
              provider={aiResilience?.provider}
              model={aiResilience?.model ?? requestedModel}
              thinkingEffort={thinkingEffort}
              resilience={aiResilience}
              statusDetail={aiStatusDetail}
              compact
              onCancel={aiRunning ? handleCancelAi : undefined}
            />
          </div>
        )}
      </div>

      {/* Quantitative Quality & Cross-Date Audit Summary Bar + Expandable Inspector */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-2 dark:border-slate-800 dark:bg-slate-950/40">
        <div className="flex items-start justify-between gap-4 text-[11px]">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums text-slate-600 dark:text-slate-300">
            <span>
              时点核验：<strong className="text-slate-900 dark:text-slate-100">{crossDateContext.shanghaiToday}</strong>{' '}
              ({crossDateContext.sessionPhaseLabel} · 交易进度 {(crossDateContext.intradayProgressRatio * 100).toFixed(0)}%)
            </span>
            <span>
              日线基准：
              <strong className="text-slate-900 dark:text-slate-100">
                {crossDateContext.dailyBarLatestDate ?? '无'}
              </strong>{' '}
              (
              {crossDateContext.dailyBarLagTradingDays === 0
                ? '当日同步'
                : crossDateContext.dailyBarLagTradingDays !== null
                  ? `T-${crossDateContext.dailyBarLagTradingDays}`
                  : '未对齐'}
              )
            </span>
            <span>
              ATR(14)：
              <strong className="text-slate-900 dark:text-slate-100">
                {crossDateContext.atr14Pct !== null ? `${crossDateContext.atr14Pct.toFixed(2)}%` : '—'}
              </strong>
              {crossDateContext.todayAtrMultiple !== null
                ? ` · 今日 ${crossDateContext.todayAtrMultiple >= 0 ? '+' : ''}${crossDateContext.todayAtrMultiple.toFixed(2)}×ATR`
                : ''}
            </span>
            <span>
              折算量比(5D)：
              <strong className="text-slate-900 dark:text-slate-100">
                {crossDateContext.volVs5dAvgRatio !== null ? `${crossDateContext.volVs5dAvgRatio.toFixed(2)}x` : '—'}
              </strong>
            </span>
            <span>
              多日趋势：3D{' '}
              <strong className={pctTone(crossDateContext.ret3dPct)}>
                {fmtSignedPct(crossDateContext.ret3dPct)}
              </strong>{' '}
              / 5D{' '}
              <strong className={pctTone(crossDateContext.ret5dPct)}>
                {fmtSignedPct(crossDateContext.ret5dPct)}
              </strong>{' '}
              / 20D{' '}
              <strong className={pctTone(crossDateContext.ret20dPct)}>
                {fmtSignedPct(crossDateContext.ret20dPct)}
              </strong>
            </span>
          </div>

          <button
            type="button"
            data-testid="toggle-quant-audit-btn"
            onClick={() => setAuditOpen((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-sky-700 hover:underline dark:text-sky-400"
          >
            <span>{auditOpen ? '收起量化审计明细' : '量化逻辑与跨日审计明细'}</span>
            {auditOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {auditOpen && (
          <div
            data-testid="quant-quality-audit-panel"
            className="mt-2.5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-3 lg:grid-cols-12 dark:border-slate-800"
          >
            {/* 5-Dimension Quantitative Quality Checks */}
            <div className="lg:col-span-7">
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100">
                <span>5 维定量输入质量审计（总分 {quantQuality.overallScorePct}/100）</span>
                <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400">
                  置信上限：{quantQuality.qualityGrade === 'LOW' ? '≤68%' : quantQuality.qualityGrade === 'MEDIUM' ? '≤84%' : '≤95%'}
                </span>
              </div>
              <table className="w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-1 font-medium">核验维度</th>
                    <th className="py-1 font-medium">状态</th>
                    <th className="py-1 text-right font-medium">权重/分</th>
                    <th className="py-1 pl-3 font-medium">审计说明</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                  {quantQuality.checks.map((chk) => (
                    <tr key={chk.id}>
                      <td className="py-1.5 pr-2 font-medium whitespace-nowrap text-slate-800 dark:text-slate-200">
                        {chk.label}
                      </td>
                      <td className="py-1.5 pr-2">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${checkStatusBadge(
                            chk.status,
                          )}`}
                        >
                          {chk.status}
                        </span>
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {chk.weightPct}% / {chk.scorePct}
                      </td>
                      <td className="py-1.5 pl-3 text-slate-600 dark:text-slate-300">
                        {chk.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Cross-Date Matrix + Quant Pre-Screen vs AI Comparison */}
            <div className="space-y-2.5 lg:col-span-5">
              <div>
                <div className="mb-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  跨日期校准与定量初筛对照
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono text-[11px] tabular-nums">
                  <div>
                    <dt className="font-sans text-slate-500 dark:text-slate-400">资金流水 / 题材锚定日</dt>
                    <dd className="text-slate-800 dark:text-slate-200">
                      {crossDateContext.capitalFlowLatestDate ?? '—'} /{' '}
                      {crossDateContext.boardQuoteTradeDate ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-slate-500 dark:text-slate-400">板块快照日 / 领涨周期日</dt>
                    <dd className="text-slate-800 dark:text-slate-200">
                      {crossDateContext.marketSectorTradeDate ?? '待同步'} /{' '}
                      {crossDateContext.leaderCycleTradeDate ?? '待同步'}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-slate-500 dark:text-slate-400">MA5 / MA20 乖离与连涨跌</dt>
                    <dd className="text-slate-800 dark:text-slate-200">
                      {fmtSignedPct(crossDateContext.ma5DevPct)} / {fmtSignedPct(crossDateContext.ma20DevPct)} (
                      {crossDateContext.consecutiveUpDownDays !== null
                        ? `${crossDateContext.consecutiveUpDownDays > 0 ? `+${crossDateContext.consecutiveUpDownDays}连阳` : `${crossDateContext.consecutiveUpDownDays}连阴`}`
                        : '—'}
                      )
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-slate-500 dark:text-slate-400">1D / 5D 主力净额 vs 5D中小单</dt>
                    <dd className="text-slate-800 dark:text-slate-200">
                      {fmtYiWan(crossDateContext.mainNet1dCny, true)} / {fmtYiWan(crossDateContext.mainNet5dCny, true)} vs{' '}
                      {fmtYiWan(crossDateContext.retailNet5dCny, true)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-slate-500 dark:text-slate-400">大盘阶段 / 领涨周期</dt>
                    <dd className="font-sans text-slate-800 dark:text-slate-200">
                      {crossDateContext.marketStage ?? '待同步'} ·{' '}
                      {crossDateContext.leaderCycleStage ?? '待同步'}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-slate-500 dark:text-slate-400">行业排名 / 量化初筛</dt>
                    <dd className="font-sans text-slate-800 dark:text-slate-200">
                      {crossDateContext.industryRankLabel ?? '待同步'} · 初筛「{quantQuality.preScreenCompositeLabel}」
                    </dd>
                  </div>
                  {crossDateContext.matchedIndexBenchmark && (
                    <div className="col-span-2">
                      <dt className="font-sans text-slate-500 dark:text-slate-400">宽基指数锚点 / 逆大盘判定</dt>
                      <dd className="text-slate-800 dark:text-slate-200">
                        {crossDateContext.matchedIndexBenchmark.name}{' '}
                        <span className={pctTone(crossDateContext.matchedIndexBenchmark.changePct)}>
                          {fmtSignedPct(crossDateContext.matchedIndexBenchmark.changePct)}
                        </span>{' '}
                        · 相对大盘 α{' '}
                        <span className={pctTone(crossDateContext.alphaVsIndexPct)}>
                          {fmtSignedPct(crossDateContext.alphaVsIndexPct)}
                        </span>{' '}
                        · <span className="font-sans font-medium">{crossDateContext.counterMarketLabel ?? '—'}</span>
                        {crossDateContext.matchedIndexBenchmark.tradeDate
                          ? ` (${crossDateContext.matchedIndexBenchmark.tradeDate})`
                          : ''}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {crossDateContext.crossDateWarnings.length > 0 && (
                <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
                  <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>跨日提示与样本缺口 ({crossDateContext.crossDateWarnings.length})</span>
                  </div>
                  <ul className="space-y-1 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                    {crossDateContext.crossDateWarnings.map((w, idx) => (
                      <li key={idx}>· {w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Whole-Market Tape Panorama Strip (全市场盘面全景维度) */}
      <div
        data-testid="realtime-market-tape-strip"
        className="border-b border-slate-200 bg-white px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/70"
      >
        {!marketTape ? (
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <Globe className="h-3.5 w-3.5 text-slate-400" />
            <span>全市场盘面全景快照待同步（同步「板块全景」或「龙头周期」后将自动呈现广度、风格、双环与仓位纪律）。</span>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-100">
                  <Globe className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  <span>全市场盘面全景</span>
                </span>
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {marketTape.tapeVerdictLabel}
                </span>
                <span className="font-mono tabular-nums text-slate-400">
                  ({marketTape.tradeDate ?? '—'}
                  {marketTape.leaderCycleTradeDate && marketTape.leaderCycleTradeDate !== marketTape.tradeDate
                    ? ` / 周期 ${marketTape.leaderCycleTradeDate}`
                    : ''}
                  )
                </span>
                {marketTape.strongStockCatchDownRisk && (
                  <span className="font-semibold text-rose-700 dark:text-rose-400">
                    · 警惕强势补跌
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="toggle-market-tape-detail-btn"
                onClick={() => setTapeDetailOpen((v) => !v)}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-400"
              >
                <span>{tapeDetailOpen ? '收起宽基与行业' : '8大宽基与前排行业'}</span>
                {tapeDetailOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <div className="mt-2 grid grid-cols-5 divide-x divide-slate-200 rounded border border-slate-200 bg-slate-50/60 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/40">
              {/* Col 1: Full-A Breadth & Volume */}
              <div className="px-3 py-2">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  全A广度与量能
                </div>
                <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  <span className="text-rose-600 dark:text-rose-400">
                    {marketTape.advancingCount ?? '—'}
                  </span>
                  <span className="text-slate-400"> / </span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {marketTape.decliningCount ?? '—'}
                  </span>
                  {marketTape.advanceRatioPct !== null && (
                    <span className="ml-1 text-[10px] font-normal text-slate-500">
                      ({marketTape.advanceRatioPct.toFixed(0)}%)
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                  中位{' '}
                  <strong className={pctTone(marketTape.medianPctChg)}>
                    {fmtSignedPct(marketTape.medianPctChg)}
                  </strong>
                  {' · '}
                  {fmtTurnoverYiSmart(marketTape.totalTurnoverYi)}
                  {marketTape.marketVolumeRatioVs5d !== null
                    ? ` (${marketTape.marketVolumeRatioVs5d.toFixed(2)}x)`
                    : ''}
                </div>
              </div>

              {/* Col 2: Style & Size Divergence */}
              <div className="px-3 py-2">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  风格与大小盘分化
                </div>
                <div className="mt-0.5 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {marketTape.indexVsBreadthStatus ?? '待同步'}
                </div>
                <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                  大/小{' '}
                  <strong className={pctTone(marketTape.largeVsSmallSpreadPct)}>
                    {fmtSignedPct(marketTape.largeVsSmallSpreadPct)}
                  </strong>
                  {' · 创/沪 '}
                  <strong className={pctTone(marketTape.growthVsMainSpreadPct)}>
                    {fmtSignedPct(marketTape.growthVsMainSpreadPct)}
                  </strong>
                </div>
              </div>

              {/* Col 3: Dual Feedback (赚钱/亏钱双环) */}
              <div className="px-3 py-2">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  赚钱 / 亏钱双环
                </div>
                <div className="mt-0.5 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  追: {marketTape.chasingLoopState ?? '—'}
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                  抄: {marketTape.dipBuyingLoopState ?? '—'}
                  {marketTape.tailDropP05Pct !== null
                    ? ` · P05 ${fmtSignedPct(marketTape.tailDropP05Pct)}`
                    : ''}
                </div>
              </div>

              {/* Col 4: Limit-up Sentiment & Leader Cycle */}
              <div className="px-3 py-2">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  连板情绪与封板率
                </div>
                <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  <span className="text-rose-600 dark:text-rose-400">
                    涨{marketTape.limitUpCount ?? '—'}
                  </span>
                  <span className="text-slate-400">/</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    跌{marketTape.limitDownCount ?? '—'}
                  </span>
                  <span className="text-slate-400">/</span>
                  <span className="text-amber-600 dark:text-amber-400">
                    炸{marketTape.brokenLimitUpCount ?? '—'}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                  封板{' '}
                  {marketTape.sealRatePct !== null ? `${marketTape.sealRatePct.toFixed(0)}%` : '—'}
                  {' · 晋级 '}
                  {marketTape.promotionRatePct !== null
                    ? `${marketTape.promotionRatePct.toFixed(0)}%`
                    : '—'}
                  {marketTape.todayMaxBoards !== null ? ` · 高${marketTape.todayMaxBoards}板` : ''}
                </div>
              </div>

              {/* Col 5: Adaptive Position Discipline */}
              <div className="px-3 py-2">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  仓位与模式纪律
                </div>
                <div className="mt-0.5 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {marketTape.recommendedMode ?? marketTape.marketStage ?? '待同步'}
                </div>
                <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                  仓位{' '}
                  {marketTape.suggestedPositionBandPct
                    ? `${marketTape.suggestedPositionBandPct[0]}-${marketTape.suggestedPositionBandPct[1]}%`
                    : '—'}
                  {marketTape.singleStockCapPct !== null
                    ? ` · 单票≤${marketTape.singleStockCapPct}%`
                    : ''}
                  {marketTape.objectiveEdgePct !== null
                    ? ` · 赢面${marketTape.objectiveEdgePct}%`
                    : ''}
                </div>
              </div>
            </div>

            {tapeDetailOpen && (
              <div
                data-testid="realtime-market-tape-detail"
                className="mt-2.5 grid grid-cols-12 gap-4 border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800/80"
              >
                {/* 8 Broad Indices */}
                <div className="col-span-7">
                  <div className="mb-1.5 flex items-center justify-between text-slate-700 dark:text-slate-200">
                    <span className="font-semibold">
                      宽基指数均线结构 ({marketTape.totalIndicesCount} 只)
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                      站上MA5: {marketTape.aboveMa5Count ?? '—'}/{marketTape.totalIndicesCount} ·
                      站上MA20: {marketTape.aboveMa20Count ?? '—'}/{marketTape.totalIndicesCount}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 font-mono text-[10px] tabular-nums">
                    {marketTape.broadIndices.map((idx) => (
                      <div
                        key={idx.symbol}
                        className="rounded border border-slate-200 bg-slate-50/70 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-950/40"
                      >
                        <div className="flex items-center justify-between gap-1 font-sans">
                          <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                            {idx.name}
                          </span>
                          <span className={`font-mono font-semibold ${pctTone(idx.changePct)}`}>
                            {fmtSignedPct(idx.changePct)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                          <span>
                            5日{idx.aboveMa5 === true ? '↑' : idx.aboveMa5 === false ? '↓' : '—'}{' '}
                            20日{idx.aboveMa20 === true ? '↑' : idx.aboveMa20 === false ? '↓' : '—'}
                          </span>
                          <span className="font-sans">{idx.regimeTag ?? '—'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Leading/Lagging Sectors + Capital + Discipline */}
                <div className="col-span-5 space-y-2">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="mb-1 font-semibold text-rose-700 dark:text-rose-400">
                        领涨前排行业
                      </div>
                      <ul className="space-y-0.5 font-mono text-[10px] tabular-nums">
                        {marketTape.topRisingSectors.length === 0 ? (
                          <li className="text-slate-400">待同步</li>
                        ) : (
                          marketTape.topRisingSectors.map((sec) => (
                            <li key={sec.industry} className="flex items-center justify-between gap-2">
                              <span className="truncate font-sans text-slate-700 dark:text-slate-300">
                                {sec.industry}
                                {sec.limitUpCount > 0 ? ` (${sec.limitUpCount}板)` : ''}
                              </span>
                              <span className={pctTone(sec.avgPctChg)}>
                                {fmtSignedPct(sec.avgPctChg)}
                              </span>
                            </li>
                          ))
                        )}
                      </ul>
                    </div>
                    <div>
                      <div className="mb-1 font-semibold text-emerald-700 dark:text-emerald-400">
                        领跌承压行业
                      </div>
                      <ul className="space-y-0.5 font-mono text-[10px] tabular-nums">
                        {marketTape.topFallingSectors.length === 0 ? (
                          <li className="text-slate-400">待同步</li>
                        ) : (
                          marketTape.topFallingSectors.map((sec) => (
                            <li key={sec.industry} className="flex items-center justify-between gap-2">
                              <span className="truncate font-sans text-slate-700 dark:text-slate-300">
                                {sec.industry}
                                {sec.limitDownCount > 0 ? ` (${sec.limitDownCount}跌停)` : ''}
                              </span>
                              <span className={pctTone(sec.avgPctChg)}>
                                {fmtSignedPct(sec.avgPctChg)}
                              </span>
                            </li>
                          ))
                        )}
                      </ul>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-slate-100 pt-1.5 font-mono text-[10px] tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <span>
                      两市主力{' '}
                      <strong className={pctTone(marketTape.marketMainFlowYi)}>
                        {marketTape.marketMainFlowYi !== null
                          ? `${marketTape.marketMainFlowYi > 0 ? '+' : ''}${marketTape.marketMainFlowYi.toFixed(0)}亿`
                          : '—'}
                      </strong>
                    </span>
                    <span>
                      两融净买{' '}
                      <strong className={pctTone(marketTape.marketMarginNetYi)}>
                        {marketTape.marketMarginNetYi !== null
                          ? `${marketTape.marketMarginNetYi > 0 ? '+' : ''}${marketTape.marketMarginNetYi.toFixed(1)}亿`
                          : '—'}
                      </strong>
                    </span>
                    <span>龙虎榜 {marketTape.dragonTigerCount ?? '—'} 只</span>
                    {marketTape.hotThemes.length > 0 && (
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        主线：{marketTape.hotThemes.join(' / ')}
                      </span>
                    )}
                  </div>
                  {marketTape.modeExclusionRule && (
                    <div className="text-[10px] leading-snug text-amber-800 dark:text-amber-300">
                      模式红线：{marketTape.modeExclusionRule}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Strict AI Deliberation Structured Verdict Band */}
      {isAiVerdict && (
        <div
          data-testid="realtime-ai-verdict-band"
          className="border-b border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-slate-900"
        >
          {(aiDeliberation.focusedQuestion || aiDeliberation.focusedAnswer) && (
            <div
              data-testid="realtime-focused-qa-box"
              className="mb-3 rounded border border-indigo-200 bg-indigo-50/50 px-3.5 py-2.5 dark:border-indigo-900/70 dark:bg-indigo-950/30"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-800 dark:text-indigo-300">
                <MessageSquareText className="h-3.5 w-3.5" />
                <span>聚焦提问定向回答</span>
                {aiDeliberation.focusedQuestion && (
                  <span className="font-normal text-indigo-700 dark:text-indigo-200">
                    · 问：{aiDeliberation.focusedQuestion}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-100">
                {aiDeliberation.focusedAnswer ??
                  '模型本次未单独输出聚焦回答字段，请参考下方三元裁决或提高思考强度后重新提交该问题。'}
              </p>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                AI 盘口微观与 ATR 量价裁决
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                {aiDeliberation.intradayMicroJudgment}
              </p>
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                AI 板块联动与同业身位裁决
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                {aiDeliberation.sectorAndPeerJudgment}
              </p>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                关键观测触发点 & 风险/数据质量提示
              </div>
              {aiDeliberation.keyTriggers.length > 0 && (
                <div className="text-[11px] text-slate-700 dark:text-slate-300">
                  <strong className="text-sky-700 dark:text-sky-400">触发锚：</strong>
                  {aiDeliberation.keyTriggers.join('；')}
                </div>
              )}
              {aiDeliberation.riskWarnings.length > 0 && (
                <div className="text-[11px] text-rose-700 dark:text-rose-300">
                  <strong>红线警示：</strong>
                  {aiDeliberation.riskWarnings.join('；')}
                </div>
              )}
              {aiDeliberation.dataQualityCaveats.length > 0 && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                  <strong>跨日/样本提示：</strong>
                  {aiDeliberation.dataQualityCaveats.join('；')}
                </div>
              )}
            </div>
          </div>

          {aiDeliberation.reasoningSummary && (
            <div className="mt-2.5">
              <LlmReasoningSummaryBox
                reasoningSummary={aiDeliberation.reasoningSummary}
                providerUsed={aiDeliberation.providerUsed}
                modelUsed={aiDeliberation.modelUsed}
                thinkingEffort={aiDeliberation.thinkingEffort}
              />
            </div>
          )}
        </div>
      )}

      {/* Tri-Axis Synchronized Diagnostic Columns */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 dark:divide-slate-800 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        {/* Pillar 1: Stock Self Intraday State */}
        <div className="flex flex-col justify-between p-4 sm:px-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Activity className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>1. 个股自身实时状态</span>
              </div>
              <span
                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${toneBadgeClass(
                  selfState.tone,
                )}`}
              >
                {selfState.statusLabel}
              </span>
            </div>

            {/* Intraday Price Range & VWAP Bar */}
            <div className="mt-3">
              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                <span>低 {fmtPrice(selfState.lowPrice)}</span>
                <span className="text-amber-600 dark:text-amber-400">
                  均价 {fmtPrice(selfState.avgPrice)}
                </span>
                <span>高 {fmtPrice(selfState.highPrice)}</span>
              </div>
              <div className="relative mt-1.5 h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800">
                {rangeSpanReady && selfState.intradayRangePosPct !== null && (
                  <div
                    className="absolute top-0 bottom-0 left-0 rounded-l bg-sky-500/25 dark:bg-sky-400/25"
                    style={{ width: `${selfState.intradayRangePosPct}%` }}
                  />
                )}
                {rangeSpanReady && selfState.vwapRangePosPct !== null && (
                  <div
                    title={`日内均价 VWAP: ${fmtPrice(selfState.avgPrice)}`}
                    className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-amber-500"
                    style={{ left: `${selfState.vwapRangePosPct}%` }}
                  />
                )}
                {rangeSpanReady && selfState.intradayRangePosPct !== null && (
                  <div
                    title={`最新价: ${fmtPrice(selfState.lastPrice)}`}
                    className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white dark:border-slate-900 ${
                      (selfState.pctChg ?? 0) >= 0 ? 'bg-rose-600' : 'bg-emerald-600'
                    }`}
                    style={{ left: `${selfState.intradayRangePosPct}%` }}
                  />
                )}
              </div>
              <div className="mt-1 flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  现价{' '}
                  <strong className={pctTone(selfState.pctChg)}>
                    {fmtPrice(selfState.lastPrice)} ({fmtSignedPct(selfState.pctChg)})
                  </strong>
                </span>
                <span>
                  高位回撤{' '}
                  {selfState.pullbackFromHighPct !== null
                    ? `-${selfState.pullbackFromHighPct.toFixed(2)}%`
                    : '—'}
                </span>
              </div>
            </div>

            {/* 4 Key Intraday Telemetry Metrics */}
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800/80">
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">偏离分时均价 (VWAP)</dt>
                <dd
                  className={`mt-0.5 font-mono font-semibold tabular-nums ${pctTone(
                    selfState.vwapDevPct,
                  )}`}
                >
                  {fmtSignedPct(selfState.vwapDevPct)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">外盘主动买比</dt>
                <dd
                  className={`mt-0.5 font-mono font-semibold tabular-nums ${
                    (selfState.outerBuyRatioPct ?? 50) >= 52
                      ? 'text-rose-600 dark:text-rose-400'
                      : (selfState.outerBuyRatioPct ?? 50) <= 46
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-800 dark:text-slate-100'
                  }`}
                >
                  {selfState.outerBuyRatioPct !== null
                    ? `${selfState.outerBuyRatioPct.toFixed(1)}%`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">量比 / 换手率</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                  {selfState.volumeRatio !== null ? `${selfState.volumeRatio.toFixed(2)}x` : '—'} /{' '}
                  {selfState.turnoverRatePct !== null
                    ? `${selfState.turnoverRatePct.toFixed(2)}%`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">五档委比 / 大单笔净量</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                  <span className={pctTone(selfState.entrustRatioPct)}>
                    {fmtSignedPct(selfState.entrustRatioPct)}
                  </span>{' '}
                  /{' '}
                  <span className={pctTone(selfState.largeTickNetLots)}>
                    {selfState.largeTickNetLots !== null
                      ? `${selfState.largeTickNetLots > 0 ? '+' : ''}${selfState.largeTickNetLots}手`
                      : '—'}
                  </span>
                </dd>
              </div>
            </dl>

            {/* Limit-Up/Down Seal Thickness, Tick Sell Structure & Capital Caliber Reconciliation */}
            {selfState.sealMetrics && selfState.sealMetrics.limitState !== 'NORMAL' && (
              <div
                data-testid="realtime-seal-metrics"
                className="mt-2.5 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800/80"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    涨跌停封单厚度 · {selfState.sealMetrics.sealStrengthLabel}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                    {selfState.sealMetrics.sealAmountCny !== null
                      ? fmtYiWan(selfState.sealMetrics.sealAmountCny)
                      : '—'}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                  <span>
                    封单 {selfState.sealMetrics.sealLots ?? '—'}手
                  </span>
                  <span>
                    封成比{' '}
                    {selfState.sealMetrics.sealToTurnoverPct !== null
                      ? `${selfState.sealMetrics.sealToTurnoverPct.toFixed(1)}%`
                      : '—'}
                  </span>
                  <span>
                    封流比{' '}
                    {selfState.sealMetrics.sealToCircMvPct !== null
                      ? `${selfState.sealMetrics.sealToCircMvPct.toFixed(2)}%`
                      : '—'}
                  </span>
                </div>
              </div>
            )}

            {selfState.tickStructure && selfState.tickStructure.sampleCount > 0 && (
              <div
                data-testid="realtime-tick-structure"
                className="mt-2 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800/80"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    逐笔拆档 ({selfState.tickStructure.sampleCount}笔)
                  </span>
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {selfState.tickStructure.dominantSignature}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-2.5 font-mono text-[10px] tabular-nums text-slate-600 dark:text-slate-300">
                  <span>
                    超大{' '}
                    <strong className={pctTone(selfState.tickStructure.superLarge.netLots)}>
                      {selfState.tickStructure.superLarge.netLots >= 0 ? '+' : ''}
                      {selfState.tickStructure.superLarge.netLots}
                    </strong>
                  </span>
                  <span>
                    大单{' '}
                    <strong className={pctTone(selfState.tickStructure.large.netLots)}>
                      {selfState.tickStructure.large.netLots >= 0 ? '+' : ''}
                      {selfState.tickStructure.large.netLots}
                    </strong>
                  </span>
                  <span>
                    中小{' '}
                    <strong className={pctTone(selfState.tickStructure.smallMid.netLots)}>
                      {selfState.tickStructure.smallMid.netLots >= 0 ? '+' : ''}
                      {selfState.tickStructure.smallMid.netLots}
                    </strong>
                  </span>
                  {selfState.tickStructure.lateWindowSellSharePct !== null && (
                    <span className="text-slate-500 dark:text-slate-400">
                      尾窗卖比 {selfState.tickStructure.lateWindowSellSharePct.toFixed(0)}%
                    </span>
                  )}
                  {selfState.tickStructure.atLimitUpTradeLots > 0 &&
                    selfState.tickStructure.atLimitUpSellSharePct !== null && (
                      <span className="text-amber-700 dark:text-amber-400">
                        板卖 {selfState.tickStructure.atLimitUpSellSharePct.toFixed(0)}%
                      </span>
                    )}
                </div>
              </div>
            )}

            {selfState.capitalCaliber && (
              <div
                data-testid="realtime-capital-caliber"
                className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[10px] dark:border-slate-800/80"
                title={selfState.capitalCaliber.cognitionNote}
              >
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  双口径：日{' '}
                  <strong className={pctTone(selfState.capitalCaliber.dailyMainNetCny)}>
                    {fmtYiWan(selfState.capitalCaliber.dailyMainNetCny, true)}
                  </strong>{' '}
                  vs 采样{' '}
                  <strong className={pctTone(selfState.capitalCaliber.tickLargeNetLots)}>
                    {selfState.capitalCaliber.tickLargeNetLots !== null
                      ? `${selfState.capitalCaliber.tickLargeNetLots >= 0 ? '+' : ''}${selfState.capitalCaliber.tickLargeNetLots}手`
                      : '—'}
                  </strong>
                </span>
                <span
                  className={`shrink-0 font-medium ${
                    selfState.capitalCaliber.isDivergent
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {selfState.capitalCaliber.reconciliationLabel}
                </span>
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
            <span className="truncate font-mono tabular-nums">
              {selfState.cycleLabel ? `周期: ${selfState.cycleLabel}` : '中短周期已对齐'}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onOpenMicroTab}
                className="font-medium text-sky-700 hover:underline dark:text-sky-400"
              >
                盘口明细
              </button>
              <button
                type="button"
                onClick={onOpenTacticalTab}
                className="font-medium text-sky-700 hover:underline dark:text-sky-400"
              >
                避坑与周期
              </button>
            </div>
          </div>
        </div>

        {/* Pillar 2: Stock <-> Belonging Sector/Theme Resonance */}
        <div className="flex flex-col justify-between p-4 sm:px-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Compass className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>2. 与板块/题材联动状态</span>
              </div>
              <span
                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${toneBadgeClass(
                  sectorRelationState.tone,
                )}`}
              >
                {sectorRelationState.relationLabel}
              </span>
            </div>

            {/* Target vs Sector Alpha Strip */}
            <div className="mt-3 grid grid-cols-3 gap-2 font-mono tabular-nums">
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  对标：{sectorRelationState.boardName ?? '未选'}
                </div>
                <div
                  className={`mt-0.5 text-sm font-bold ${pctTone(sectorRelationState.boardPctChg)}`}
                >
                  {fmtSignedPct(sectorRelationState.boardPctChg)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  相对超额 Alpha
                </div>
                <div
                  className={`mt-0.5 text-sm font-bold ${pctTone(
                    sectorRelationState.excessAlphaPct,
                  )}`}
                >
                  {fmtSignedPct(sectorRelationState.excessAlphaPct)}
                </div>
              </div>
              <div className="text-right">
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  板块主力净额
                </div>
                <div
                  className={`mt-0.5 text-sm font-semibold ${pctTone(
                    sectorRelationState.boardMainNetCny,
                  )}`}
                >
                  {fmtYiWan(sectorRelationState.boardMainNetCny, true)}
                </div>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
              <span>板块天气：{sectorRelationState.boardWeatherLabel ?? '—'}</span>
              {crossDateContext.matchedIndexBenchmark ? (
                <span
                  data-testid="realtime-broad-index-alpha"
                  className="font-mono tabular-nums"
                >
                  {crossDateContext.matchedIndexBenchmark.name}{' '}
                  <strong className={pctTone(crossDateContext.matchedIndexBenchmark.changePct)}>
                    {fmtSignedPct(crossDateContext.matchedIndexBenchmark.changePct)}
                  </strong>{' '}
                  · α{' '}
                  <strong className={pctTone(crossDateContext.alphaVsIndexPct)}>
                    {fmtSignedPct(crossDateContext.alphaVsIndexPct)}
                  </strong>{' '}
                  <span className="font-sans text-slate-700 dark:text-slate-200">
                    ({crossDateContext.counterMarketLabel ?? '—'})
                  </span>
                </span>
              ) : (
                <span className="text-slate-400">宽基指数待同步</span>
              )}
            </div>

            {/* Multi-Theme Resonance Breadth */}
            <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  全关联题材广度 ({sectorRelationState.belongingBoardsCount} 个)
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {sectorRelationState.multiBoardResonanceLabel}
                </span>
              </div>
              <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                <div
                  className="bg-rose-500"
                  style={{ width: `${upBoardsPct}%` }}
                  title={`翻红 ${sectorRelationState.upBoardsCount}`}
                />
                <div
                  className="bg-slate-300 dark:bg-slate-600"
                  style={{ width: `${Math.max(0, 100 - upBoardsPct - downBoardsPct)}%` }}
                />
                <div
                  className="bg-emerald-500"
                  style={{ width: `${downBoardsPct}%` }}
                  title={`下跌 ${sectorRelationState.downBoardsCount}`}
                />
              </div>

              {/* Strongest / Weakest Quick Switch Links */}
              <div className="mt-2.5 space-y-1.5 text-xs">
                {sectorRelationState.strongestBoard && (
                  <button
                    type="button"
                    onClick={() => trySwitchToBoardRef(sectorRelationState.strongestBoard?.boardCode)}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    <span className="truncate text-slate-600 dark:text-slate-300">
                      最强题材：
                      <strong className="text-slate-900 dark:text-slate-100">
                        {sectorRelationState.strongestBoard.boardName}
                      </strong>
                      {sectorRelationState.strongestBoard.leadStockName
                        ? ` (领涨 ${sectorRelationState.strongestBoard.leadStockName})`
                        : ''}
                    </span>
                    <span
                      className={`ml-2 shrink-0 font-mono font-semibold tabular-nums ${pctTone(
                        sectorRelationState.strongestBoard.pctChg,
                      )}`}
                    >
                      {fmtSignedPct(sectorRelationState.strongestBoard.pctChg)}
                    </span>
                  </button>
                )}
                {sectorRelationState.weakestBoard &&
                  sectorRelationState.weakestBoard.boardCode !==
                    sectorRelationState.strongestBoard?.boardCode && (
                    <button
                      type="button"
                      onClick={() =>
                        trySwitchToBoardRef(sectorRelationState.weakestBoard?.boardCode)
                      }
                      className="flex w-full items-center justify-between rounded px-2 py-1 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <span className="truncate text-slate-600 dark:text-slate-300">
                        最弱/拖累：
                        <strong className="text-slate-900 dark:text-slate-100">
                          {sectorRelationState.weakestBoard.boardName}
                        </strong>
                      </span>
                      <span
                        className={`ml-2 shrink-0 font-mono font-semibold tabular-nums ${pctTone(
                          sectorRelationState.weakestBoard.pctChg,
                        )}`}
                      >
                        {fmtSignedPct(sectorRelationState.weakestBoard.pctChg)}
                      </span>
                    </button>
                  )}
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
            <span>点击最强/最弱题材可即时重算对比</span>
            <button
              type="button"
              onClick={onOpenSectorTab}
              className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-400"
            >
              <span>完整概念矩阵</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Pillar 3: Same-Sector Peer Competition */}
        <div className="flex flex-col justify-between p-4 sm:px-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Users className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>3. 同板块个股竞争状态</span>
              </div>
              <span
                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${toneBadgeClass(
                  peerCompetitionState.tone,
                )}`}
              >
                {peerCompetitionState.competitionRoleLabel}
              </span>
            </div>

            {/* 4-Dim Rank & Head-to-Head Breadth */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
              <span>
                涨幅#{peerCompetitionState.targetRankByPct ?? '—'} · 主力#
                {peerCompetitionState.targetRankByMainNet ?? '—'} · 换手#
                {peerCompetitionState.targetRankByTurnoverRate ?? '—'} · 市值#
                {peerCompetitionState.targetRankByCircMv ?? '—'}
              </span>
              <span>
                红盘 {peerCompetitionState.peersUpCount}/{peerCompetitionState.peerSampleCount}
                {peerCompetitionState.peersLimitUpCount > 0
                  ? ` · 涨停 ${peerCompetitionState.peersLimitUpCount}只`
                  : ''}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                较龙一差值：
                <strong className={pctTone(peerCompetitionState.gapToPctLeaderPct)}>
                  {fmtSignedPct(peerCompetitionState.gapToPctLeaderPct)}
                </strong>
              </span>
              <span>
                较同业均线：
                <strong className={pctTone(peerCompetitionState.gapToBoardAvgPct)}>
                  {fmtSignedPct(peerCompetitionState.gapToBoardAvgPct)}
                </strong>
              </span>
            </div>

            {/* Live Competitor Head-to-Head Table */}
            <div className="mt-2.5 border-t border-slate-100 pt-2 dark:border-slate-800/80">
              {peersLoading ? (
                <div className="flex items-center justify-center gap-1.5 py-6 text-xs text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" />
                  <span>正在比对同板块最新对手盘...</span>
                </div>
              ) : peerCompetitionState.keyCompetitors.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  暂缺同板块实时对手盘列表。
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="text-[10px] text-slate-400">
                      <th className="py-1 font-medium">同业对手</th>
                      <th className="py-1 font-medium">定位</th>
                      <th className="py-1 text-right font-medium">涨幅</th>
                      <th className="py-1 text-right font-medium">本股差</th>
                      <th className="py-1 text-right font-medium">主力</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800/60">
                    {peerCompetitionState.keyCompetitors.map((peer) => (
                      <tr
                        key={peer.symbol}
                        className={
                          peer.isTarget
                            ? 'bg-sky-50/75 font-semibold dark:bg-sky-950/35'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }
                      >
                        <td className="py-1.5 pr-1 font-sans">
                          {peer.isTarget ? (
                            <>
                              <span className="font-medium text-slate-900 dark:text-slate-100">
                                {peer.name}
                              </span>
                              <span className="ml-1 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                                (本股)
                              </span>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSelectSymbol(peer.symbol)}
                              aria-label={`切换到同业对手 ${peer.name} (${peer.symbol})`}
                              className="font-medium text-slate-900 hover:text-sky-700 hover:underline dark:text-slate-100 dark:hover:text-sky-400"
                            >
                              {peer.name}
                            </button>
                          )}
                        </td>
                        <td className="py-1.5 pr-1 font-sans text-[11px] text-slate-500 dark:text-slate-400">
                          {peer.peerRole}
                        </td>
                        <td className={`py-1.5 text-right font-semibold ${pctTone(peer.pctChg)}`}>
                          {fmtSignedPct(peer.pctChg)}
                        </td>
                        <td className={`py-1.5 text-right text-[11px] ${pctTone(peer.spreadVsTargetPct)}`}>
                          {peer.isTarget ? '基准' : fmtSignedPct(peer.spreadVsTargetPct)}
                        </td>
                        <td className={`py-1.5 text-right text-[11px] ${pctTone(peer.mainNetCny)}`}>
                          {fmtYiWan(peer.mainNetCny, true)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
            <span>点击任意同业对手直接切换研究</span>
            <button
              type="button"
              onClick={onOpenSectorTab}
              className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-400"
            >
              <TrendingUp className="h-3 w-3" />
              <span>看散点象限图</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
