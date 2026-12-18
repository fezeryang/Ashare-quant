import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
  ShieldAlert,
  Square,
} from 'lucide-react';
import type {
  LlmCircuitState,
  LlmProvider,
  LlmResilienceTelemetry,
  ThinkingEffort,
} from '../../domain/types';
import { formatProviderBadgeLabel, formatThinkingEffortLabel } from './LlmModelControls';

export interface StreamingThinkingPanelProps {
  running: boolean;
  thinkingText: string;
  thinkingChars?: number;
  contentChars?: number;
  phase?: 'thinking' | 'content' | null;
  elapsedMs?: number | null;
  idleSinceDeltaMs?: number | null;
  provider?: LlmProvider | null;
  model?: string | null;
  thinkingEffort?: ThinkingEffort | null;
  resilience?: LlmResilienceTelemetry | null;
  statusDetail?: string | null;
  compact?: boolean;
  defaultOpen?: boolean;
  onCancel?: () => void;
  className?: string;
}

function circuitBadgeMeta(state: LlmCircuitState | undefined | null): {
  label: string;
  tone: string;
} {
  switch (state) {
    case 'OPEN':
      return {
        label: '熔断开启 OPEN',
        tone: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300',
      };
    case 'HALF_OPEN':
      return {
        label: '半开探测 HALF_OPEN',
        tone: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
      };
    default:
      return {
        label: '链路正常 CLOSED',
        tone: 'border-emerald-300/80 bg-emerald-50/70 text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/30 dark:text-emerald-300',
      };
  }
}

export const StreamingThinkingPanel: React.FC<StreamingThinkingPanelProps> = ({
  running,
  thinkingText,
  thinkingChars = 0,
  contentChars = 0,
  phase = null,
  elapsedMs = null,
  idleSinceDeltaMs = null,
  provider,
  model,
  thinkingEffort,
  resilience,
  statusDetail,
  compact = false,
  defaultOpen = true,
  onCancel,
  className = '',
}) => {
  const [expanded, setExpanded] = useState(defaultOpen);
  const [autoScroll, setAutoScroll] = useState(true);
  const [liveTickMs, setLiveTickMs] = useState(0);
  const startedRef = useRef<number>(Date.now());
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!running) return;
    startedRef.current = Date.now() - (elapsedMs ?? 0);
    const id = window.setInterval(() => {
      setLiveTickMs(Date.now() - startedRef.current);
    }, 500);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const effectiveElapsedMs = running
    ? Math.max(elapsedMs ?? 0, liveTickMs)
    : elapsedMs ?? 0;
  const elapsedSec = effectiveElapsedMs / 1000;

  const effectiveChars = Math.max(thinkingChars, thinkingText.length);
  const totalOutChars = effectiveChars + contentChars;
  const charsPerSec = elapsedSec >= 2 && totalOutChars > 0 ? Math.round(totalOutChars / elapsedSec) : 0;

  const providerLabel = formatProviderBadgeLabel(provider ?? resilience?.provider, model ?? resilience?.model);
  const effortLabel = formatThinkingEffortLabel(thinkingEffort);
  const circuitMeta = circuitBadgeMeta(resilience?.circuitState);
  const attempt = resilience?.attempt ?? 1;
  const maxAttempts = resilience?.maxAttempts ?? 3;
  const queuePos = resilience?.queuePosition ?? 0;

  const stageIndex = !running && totalOutChars > 0
    ? 3
    : phase === 'content' || contentChars > 0
      ? 2
      : effectiveChars > 0
        ? 1
        : 0;

  const longThinkingHint =
    !running
      ? null
      : elapsedSec >= 90
        ? '已持续深度思考超过 90 秒：推理模型正在执行多轮反证校验，SSE 心跳正常保活（上限 240s–320s），可随时点击中止'
        : elapsedSec >= 45
          ? '正在进行深度推理链展开（45s+）：复杂多源研判通常需 60–120 秒，请保持窗口打开'
          : elapsedSec >= 15 && effectiveChars === 0
            ? '等待模型首批思维链分片（15s+）：高思考强度下模型会先在云端规划推理结构，首包超时会自动重试'
            : null;

  useEffect(() => {
    if (!autoScroll || !expanded || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [thinkingText, autoScroll, expanded]);

  return (
    <div
      data-testid="streaming-thinking-panel"
      className={`rounded-lg border border-indigo-200/90 bg-indigo-50/35 dark:border-indigo-900/60 dark:bg-indigo-950/20 ${className}`}
    >
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <BrainCircuit
            className={`h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400 ${
              running ? 'animate-pulse' : ''
            }`}
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-indigo-950 dark:text-indigo-100">
            {running ? '实时流式思维链' : '思维链推演快照'}
          </span>
          <span className="font-mono text-[10.5px] text-indigo-700/85 dark:text-indigo-300/85">
            {providerLabel}
            {model ? ` · ${model}` : ''}
            {effortLabel ? ` · ${effortLabel}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-[10.5px]">
          {queuePos > 0 && (
            <span className="inline-flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-1.5 py-0.5 font-mono text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
              <Clock className="h-3 w-3" aria-hidden="true" />
              排队 #{queuePos}
            </span>
          )}

          {attempt > 1 && (
            <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              重试 {attempt}/{maxAttempts}
            </span>
          )}

          {resilience?.circuitState && (
            <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono ${circuitMeta.tone}`}>
              <Activity className="h-3 w-3" aria-hidden="true" />
              {circuitMeta.label}
            </span>
          )}

          <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
            思考 {effectiveChars.toLocaleString()} 字
            {contentChars > 0 ? ` · 正文 ${contentChars.toLocaleString()} 字` : ''}
            {charsPerSec > 0 ? ` · ${charsPerSec} 字/s` : ''}
            {effectiveElapsedMs > 0 ? ` · ${elapsedSec.toFixed(1)}s` : ''}
          </span>

          {running && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 rounded border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              <Square className="h-2.5 w-2.5" aria-hidden="true" />
              <span>中止</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-0.5 rounded border border-indigo-200 bg-white/80 px-2 py-0.5 text-[11px] font-medium text-indigo-800 hover:bg-white dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-200"
          >
            <span>{expanded ? '收起' : '展开'}</span>
            {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>
      </div>

      {/* Stage Stepper + Indeterminate Shimmer Bar during long thinking */}
      {running && (
        <div className="border-t border-indigo-200/60 px-3 py-1.5 dark:border-indigo-900/40">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
            <div className="flex items-center gap-2 font-mono">
              {(['建立连接', '深度思考', '生成结论', '落盘校验'] as const).map((label, idx) => {
                const done = idx < stageIndex;
                const active = idx === stageIndex;
                return (
                  <span
                    key={label}
                    className={`inline-flex items-center gap-1 ${
                      active
                        ? 'font-semibold text-indigo-700 dark:text-indigo-300'
                        : done
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    <span>{done ? '✓' : active ? '●' : '○'}</span>
                    <span>{label}</span>
                  </span>
                );
              })}
            </div>
            {idleSinceDeltaMs !== null && idleSinceDeltaMs >= 4000 && (
              <span className="font-mono text-[10px] tabular-nums text-amber-700 dark:text-amber-300">
                心跳保活 · 距上分片 {(idleSinceDeltaMs / 1000).toFixed(0)}s
              </span>
            )}
          </div>
          {longThinkingHint && (
            <div className="mt-1 text-[10.5px] text-indigo-800/85 dark:text-indigo-200/85">
              {longThinkingHint}
            </div>
          )}
        </div>
      )}

      {/* Queue / Retry / Circuit Resilience Notice */}
      {resilience &&
        (resilience.phase === 'QUEUED' ||
          resilience.phase === 'RETRY_WAIT' ||
          resilience.phase === 'CIRCUIT_OPEN') && (
          <div
            className={`mx-3 mb-2 flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-[11px] ${
              resilience.phase === 'CIRCUIT_OPEN'
                ? 'border-rose-300 bg-rose-50/80 text-rose-800 dark:border-rose-800 dark:bg-rose-950/35 dark:text-rose-200'
                : 'border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-amber-950/35 dark:text-amber-200'
            }`}
          >
            {resilience.phase === 'CIRCUIT_OPEN' ? (
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{resilience.message || statusDetail}</span>
          </div>
        )}

      {/* Streaming CoT Body */}
      {expanded && (
        <div className="border-t border-indigo-200/70 dark:border-indigo-900/50">
          <div className="flex items-center justify-between gap-2 px-3 py-1 text-[10.5px] text-slate-500 dark:text-slate-400">
            <span className="truncate">
              {phase === 'content'
                ? '思维链推演已收敛，正在流式输出结构化研判结论...'
                : statusDetail || '正在实时接收模型思维链推理分片...'}
            </span>
            <button
              type="button"
              onClick={() => setAutoScroll((v) => !v)}
              className={`shrink-0 px-1 font-mono text-[10px] underline-offset-2 hover:underline ${
                autoScroll ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-400'
              }`}
            >
              {autoScroll ? '自动滚屏: 开' : '自动滚屏: 关'}
            </button>
          </div>

          <div
            ref={scrollRef}
            data-testid="streaming-thinking-body"
            className={`overflow-y-auto border-t border-indigo-100/80 bg-white/75 px-3 py-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-slate-700 dark:border-indigo-900/40 dark:bg-slate-950/60 dark:text-slate-300 ${
              compact ? 'max-h-44' : 'max-h-64'
            }`}
          >
            {thinkingText ? (
              <>
                {thinkingText}
                {running && phase !== 'content' && (
                  <span
                    aria-hidden="true"
                    className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-indigo-600 align-middle dark:bg-indigo-400"
                  />
                )}
              </>
            ) : (
              <span className="text-slate-400 dark:text-slate-500">
                {running
                  ? '已启动防超时流式守护（首包超时自动重试 · 断流守护 · 熔断切换），正在等待模型返回首批思维链分片...'
                  : '本次推理未返回可展示的思维链分片。'}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
