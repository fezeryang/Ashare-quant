import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react';
import type {
  AiDeliberationCoverageStats,
  AiDeliberationJobRecord,
  AiDeliberationScope,
  LlmProvidersRuntimeMeta,
  ThinkingEffort,
} from '../../domain/types';
import {
  LlmModelSelect,
  LlmReasoningSummaryBox,
  ThinkingEffortSelect,
  formatThinkingEffortLabel,
  resolveDefaultComplexModel,
  resolveEffectiveLlmConfigured,
} from './LlmModelControls';
import { StreamingThinkingPanel } from './StreamingThinkingPanel';

export interface AiDeliberationStatusBarProps {
  scope: AiDeliberationScope;
  job: AiDeliberationJobRecord | null | undefined;
  coverage: AiDeliberationCoverageStats | null | undefined;
  deepseekConfigured: boolean;
  llmProviders?: LlmProvidersRuntimeMeta | null;
  syncKey?: string | null;
  onCompleted: () => void;
}

const RUNNING_STATUSES = new Set([
  'QUEUED',
  'COLLECTING_EVIDENCE',
  'DEEP_THINKING',
  'CROSS_CHECKING',
]);

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16);
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export const AiDeliberationStatusBar: React.FC<AiDeliberationStatusBarProps> = ({
  scope,
  job,
  coverage,
  deepseekConfigured,
  llmProviders,
  syncKey,
  onCompleted,
}) => {
  const [liveJob, setLiveJob] = useState<AiDeliberationJobRecord | null>(job ?? null);
  const [selectedModel, setSelectedModel] = useState<string>(() =>
    resolveDefaultComplexModel(llmProviders, 'deepseek-v4-pro'),
  );
  const [modelTouched, setModelTouched] = useState(false);
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>(
    llmProviders?.defaultThinkingEffort ?? 'high',
  );
  const [triggering, setTriggering] = useState(false);
  const [triggerError, setTriggerError] = useState<string | null>(null);
  const lastCompletedJobIdRef = useRef<string | null>(
    job?.status === 'COMPLETED' ? job.jobId : null,
  );

  // Sync default complex model from runtime provider availability before user manually changes it
  useEffect(() => {
    if (!modelTouched && llmProviders?.defaultComplexModel) {
      setSelectedModel(llmProviders.defaultComplexModel);
    }
  }, [llmProviders?.defaultComplexModel, modelTouched]);

  // Clear stale manual trigger error whenever parent snapshot syncs a fresh snapshotId
  useEffect(() => {
    if (!syncKey) return;
    setTriggerError(null);
  }, [syncKey]);

  // Sync from incoming snapshot job if newer, and clear stale trigger errors on valid job transition
  useEffect(() => {
    if (!job) return;
    if (job.status !== 'FAILED') {
      setTriggerError(null);
    }
    setLiveJob((prev) => {
      if (!prev) return job;
      if (job.jobId === prev.jobId && job.updatedAt >= prev.updatedAt) return job;
      if (job.createdAt > prev.createdAt) return job;
      if (prev.status === 'FAILED' && job.status !== 'FAILED') return job;
      return prev;
    });
  }, [job]);

  const isRunning = Boolean(liveJob && RUNNING_STATUSES.has(liveJob.status));
  const anyLlmConfigured = resolveEffectiveLlmConfigured(llmProviders, deepseekConfigured);

  // Poll active background deliberation job every 2s
  useEffect(() => {
    if (!isRunning || !liveJob?.jobId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/ai-deliberation/jobs/${encodeURIComponent(liveJob.jobId)}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as { job?: AiDeliberationJobRecord };
        if (cancelled || !data.job) return;
        setLiveJob(data.job);
        if (
          data.job.status === 'COMPLETED' &&
          lastCompletedJobIdRef.current !== data.job.jobId
        ) {
          lastCompletedJobIdRef.current = data.job.jobId;
          onCompleted();
        }
      } catch {
        // transient network hiccup; retry on next interval
      }
    };

    const timer = setInterval(() => {
      void poll();
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isRunning, liveJob?.jobId, onCompleted]);

  const handleTrigger = useCallback(async () => {
    setTriggering(true);
    setTriggerError(null);
    try {
      const res = await fetch('/api/ai-deliberation/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope,
          requestedModel: selectedModel,
          thinkingEffort,
        }),
      });
      const data = (await res.json()) as {
        job?: AiDeliberationJobRecord;
        error?: string;
      };
      if (!res.ok || !data.job) {
        throw new Error(data.error || `启动失败 (HTTP ${res.status})`);
      }
      setLiveJob(data.job);
    } catch (err) {
      setTriggerError(err instanceof Error ? err.message : '启动后台 AI 深度研判失败');
    } finally {
      setTriggering(false);
    }
  }, [scope, selectedModel, thinkingEffort]);

  const hasCoverage =
    (coverage?.deliberatedSectors ?? 0) > 0 || (coverage?.deliberatedStocks ?? 0) > 0;
  const scopeTitle =
    scope === 'MARKET_SECTOR_TAXONOMY'
      ? '后台 AI 板块状态与分层深度研判引擎'
      : '后台 AI 短线角色（真龙/中军/先手）深度核验引擎';
  const activeEngineModel = liveJob?.modelUsed ?? coverage?.modelUsed ?? selectedModel;
  const effortTag = formatThinkingEffortLabel(liveJob?.thinkingEffort ?? thinkingEffort);

  return (
    <div
      data-testid={`ai-deliberation-bar-${scope}`}
      className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:px-4 sm:py-3"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {isRunning ? (
              <Loader2
                className="h-4 w-4 shrink-0 animate-spin text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
            ) : liveJob?.status === 'FAILED' ? (
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
                aria-hidden="true"
              />
            ) : hasCoverage ? (
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
            ) : (
              <BrainCircuit
                className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
            )}

            <span className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 sm:text-xs">
              {scopeTitle}
            </span>

            <span className="font-mono text-xs font-medium text-sky-700 dark:text-sky-400 sm:text-[11px]">
              · 推理引擎：{activeEngineModel}
              {effortTag ? ` · ${effortTag}` : ''}
            </span>
          </div>

          {/* Concise status summary */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400 sm:mt-1 sm:text-[11px]">
            {isRunning && liveJob ? (
              <span className="font-medium text-sky-700 dark:text-sky-300">
                {liveJob.currentStageLabel}（进度 {liveJob.progressPct}% · 切换页面不中断，流式防超时守护运行中）
              </span>
            ) : hasCoverage && coverage ? (
              <>
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  已覆盖{' '}
                  {scope === 'MARKET_SECTOR_TAXONOMY'
                    ? `${coverage.deliberatedSectors}/${coverage.totalSectors} 核心板块 · ${coverage.deliberatedStocks} 代表股`
                    : `${coverage.deliberatedStocks}/${coverage.totalCandidateStocks} 候选标的`}
                </span>
                <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                  AI 纠偏量化初筛：{coverage.overrideCount} 处
                </span>
                <span className="font-mono text-slate-400">
                  更新：{formatShortTime(coverage.updatedAt)}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  · 点击带「AI」标识的状态标签可查看通俗白话推理依据与证伪条件
                </span>
              </>
            ) : (
              <span className="text-amber-700 dark:text-amber-400">
                当前标签仅为系统按量价规则做的初步筛选（尚未经过大模型深度推演），严禁直接当作结论；点击右侧启动后台 DeepSeek / MiniMax 多源研判
              </span>
            )}
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 lg:shrink-0">
          <LlmModelSelect
            ariaLabel="后台 AI 研判模型"
            value={selectedModel}
            llmProviders={llmProviders}
            disabled={isRunning || triggering}
            onChange={(m) => {
              setModelTouched(true);
              setSelectedModel(m);
            }}
          />

          <ThinkingEffortSelect
            ariaLabel="后台 AI 思考度"
            value={thinkingEffort}
            disabled={isRunning || triggering}
            compact
            onChange={setThinkingEffort}
          />

          <button
            type="button"
            data-testid={`ai-deliberation-trigger-${scope}`}
            disabled={!anyLlmConfigured || isRunning || triggering}
            onClick={() => void handleTrigger()}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 sm:min-h-0 sm:w-auto sm:px-3 sm:py-1.5"
          >
            {isRunning || triggering ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>后台推演中...</span>
              </>
            ) : hasCoverage ? (
              <>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>重跑深度研判</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>启动后台深度研判</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Live 4-stage progress bar + Streaming CoT while running */}
      {isRunning && liveJob && (
        <div className="mt-2.5 space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-sky-600 transition-all duration-500 dark:bg-sky-400"
              style={{ width: `${Math.max(5, Math.min(100, liveJob.progressPct))}%` }}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {liveJob.stages.map((st) => (
              <div
                key={st.stageId}
                className={`rounded-md border px-2.5 py-1.5 text-[10.5px] ${
                  st.status === 'DONE'
                    ? 'border-emerald-200 bg-emerald-50/50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-300'
                    : st.status === 'RUNNING'
                      ? 'border-sky-300 bg-sky-50/70 text-sky-900 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200'
                      : st.status === 'FAILED'
                        ? 'border-rose-300 bg-rose-50/70 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                        : 'border-slate-200 bg-slate-50/50 text-slate-400 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-500'
                }`}
              >
                <div className="font-semibold">{st.label}</div>
                <div className="mt-0.5 leading-relaxed whitespace-normal break-words">
                  {st.detail}
                </div>
              </div>
            ))}
          </div>

          {(liveJob.status === 'DEEP_THINKING' ||
            Boolean(liveJob.liveReasoningText) ||
            Boolean(liveJob.queuePosition) ||
            (liveJob.retryCount ?? 0) > 0) && (
            <StreamingThinkingPanel
              running
              compact
              thinkingText={liveJob.liveReasoningText ?? ''}
              thinkingChars={liveJob.liveReasoningText?.length ?? 0}
              contentChars={liveJob.liveContentChars ?? 0}
              phase={(liveJob.liveContentChars ?? 0) > 0 ? 'content' : 'thinking'}
              provider={liveJob.providerUsed}
              model={liveJob.modelUsed}
              thinkingEffort={liveJob.thinkingEffort}
              statusDetail={liveJob.resilienceNote ?? liveJob.currentStageLabel}
              resilience={{
                provider: liveJob.providerUsed ?? 'DEEPSEEK',
                model: liveJob.modelUsed,
                circuitState: liveJob.circuitState ?? 'CLOSED',
                queuePosition: liveJob.queuePosition ?? 0,
                attempt: (liveJob.retryCount ?? 0) > 0 ? (liveJob.retryCount ?? 0) + 1 : 1,
                maxAttempts: 3,
                phase:
                  (liveJob.queuePosition ?? 0) > 0
                    ? 'QUEUED'
                    : (liveJob.retryCount ?? 0) > 0 && !liveJob.liveReasoningText
                      ? 'RETRY_WAIT'
                      : 'DISPATCHING',
                message: liveJob.resilienceNote ?? undefined,
              }}
            />
          )}
        </div>
      )}

      {/* Collapsible Reasoning Summary when completed job produced thought process */}
      {!isRunning && liveJob?.reasoningSummary && (
        <LlmReasoningSummaryBox
          className="mt-2.5"
          reasoningSummary={liveJob.reasoningSummary}
          providerUsed={liveJob.providerUsed}
          modelUsed={liveJob.modelUsed}
          thinkingEffort={liveJob.thinkingEffort}
        />
      )}

      {/* Honest Failure Notice (Never fabricates conclusions) */}
      {(triggerError || (!isRunning && liveJob?.status === 'FAILED' && liveJob.errorMessage)) && (
        <div
          role="alert"
          className="mt-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-[11px] text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
        >
          <span className="font-semibold">后台 AI 研判异常：</span>
          {triggerError ?? liveJob?.errorMessage}
          <span className="ml-1 text-rose-700/80 dark:text-rose-300/80">
            （已保持量价初筛标注，严禁伪造 AI 结论）
          </span>
        </div>
      )}
    </div>
  );
};
