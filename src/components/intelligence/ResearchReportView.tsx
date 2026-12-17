import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FileSearch,
  Pause,
  Play,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { EventCitation, ResearchReviewStatus, ResearchRun } from '../../domain/types';
import {
  LlmReasoningSummaryBox,
  formatProviderBadgeLabel,
  formatThinkingEffortLabel,
} from '../common/LlmModelControls';
import { SafeInlineMarkdown, SafeMarkdownProse } from './SafeMarkdownProse';

interface ResearchReportViewProps {
  activeRun: ResearchRun;
  runningHarness: boolean;
  reviewSaving: boolean;
  promotingThesis: boolean;
  onResume: (runId: string) => Promise<void>;
  onPause: (runId: string) => Promise<void>;
  onCancel: (runId: string) => Promise<void>;
  onSubmitReview: (runId: string, status: ResearchReviewStatus, note: string) => Promise<void>;
  onPromoteThesis: (runId: string) => Promise<void>;
  onInspectCitation: (citation: EventCitation) => void;
}

const RUN_STATUS_META: Record<
  ResearchRun['status'],
  { label: string; colorClass: string }
> = {
  PENDING: { label: '排队中', colorClass: 'text-slate-500' },
  RUNNING: { label: '执行中', colorClass: 'text-sky-600 dark:text-sky-400' },
  PAUSED: { label: '已暂停（断点已存）', colorClass: 'text-amber-700 dark:text-amber-400' },
  CANCELLED: { label: '已取消', colorClass: 'text-slate-500 dark:text-slate-400' },
  AWAITING_MODEL_KEY: { label: '待配置模型密钥', colorClass: 'text-amber-700 dark:text-amber-400' },
  COMPLETED: { label: '已完成', colorClass: 'text-emerald-700 dark:text-emerald-400' },
  FAILED: { label: '执行失败', colorClass: 'text-rose-700 dark:text-rose-400' },
  BLOCKED_INJECTION: { label: '注入拦截已熔断', colorClass: 'text-rose-700 dark:text-rose-400' },
};

const REVIEW_STATUS_LABEL: Record<ResearchReviewStatus, { label: string; colorClass: string }> = {
  PENDING_REVIEW: { label: '待人工复核', colorClass: 'text-amber-700 dark:text-amber-400' },
  APPROVED: { label: '人工已采纳', colorClass: 'text-emerald-700 dark:text-emerald-400' },
  REJECTED: { label: '人工已驳回', colorClass: 'text-rose-700 dark:text-rose-400' },
};

export const ResearchReportView: React.FC<ResearchReportViewProps> = ({
  activeRun,
  runningHarness,
  reviewSaving,
  promotingThesis,
  onResume,
  onPause,
  onCancel,
  onSubmitReview,
  onPromoteThesis,
  onInspectCitation,
}) => {
  const [reviewNote, setReviewNote] = useState(activeRun.reviewNote ?? '');

  useEffect(() => {
    setReviewNote(activeRun.reviewNote ?? '');
  }, [activeRun.runId, activeRun.reviewNote]);

  const statusMeta = RUN_STATUS_META[activeRun.status];
  const reviewMeta = REVIEW_STATUS_LABEL[activeRun.reviewStatus ?? 'PENDING_REVIEW'];
  const canResume =
    activeRun.status === 'PAUSED' ||
    activeRun.status === 'AWAITING_MODEL_KEY' ||
    activeRun.status === 'FAILED';
  const canPause = activeRun.status === 'RUNNING';
  const canCancel =
    activeRun.status === 'PAUSED' ||
    activeRun.status === 'AWAITING_MODEL_KEY' ||
    activeRun.status === 'FAILED' ||
    activeRun.status === 'PENDING' ||
    activeRun.status === 'RUNNING';

  return (
    <div className="space-y-5">
      {/* Run header + lifecycle actions */}
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
              {activeRun.symbol}
            </span>
            <span className="font-mono text-xs text-slate-500">
              {activeRun.skillId} {activeRun.skillVersion ?? 'v1.1.0'}
            </span>
            <span className={`font-mono text-xs font-semibold ${statusMeta.colorClass}`}>
              {statusMeta.label}
            </span>
            {activeRun.status === 'COMPLETED' && (
              <span className={`font-mono text-xs font-medium ${reviewMeta.colorClass}`}>
                · {reviewMeta.label}
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            <span>任务 {activeRun.runId}</span>
            <span>
              模型 {formatProviderBadgeLabel(activeRun.providerUsed, activeRun.modelUsed ?? activeRun.requestedModel)} ·{' '}
              {activeRun.modelUsed ?? activeRun.requestedModel ?? '未执行'}
            </span>
            {activeRun.thinkingEffort && (
              <span>{formatThinkingEffortLabel(activeRun.thinkingEffort)}</span>
            )}
            <span>工具轮次上限 {activeRun.maxToolTurns ?? 3}</span>
            {activeRun.tokenUsage && (
              <span>
                Token {activeRun.tokenUsage.totalTokens.toLocaleString()}（入 {activeRun.tokenUsage.promptTokens} / 出{' '}
                {activeRun.tokenUsage.completionTokens}）
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canResume && (
            <button
              type="button"
              disabled={runningHarness}
              onClick={() => void onResume(activeRun.runId)}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{activeRun.status === 'FAILED' ? '重试执行' : '恢复继续执行'}</span>
            </button>
          )}
          {canPause && (
            <button
              type="button"
              disabled={runningHarness}
              onClick={() => void onPause(activeRun.runId)}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              <span>暂停</span>
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              disabled={runningHarness}
              onClick={() => void onCancel(activeRun.runId)}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-rose-300 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>取消任务</span>
            </button>
          )}
        </div>
      </div>

      {/* Durable Step Checkpoints */}
      <ol className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-slate-50/50 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/40">
        {activeRun.steps.map((step) => (
          <li key={step.stepIndex} className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] font-semibold text-slate-400">
                  S{step.stepIndex + 1}
                </span>
                <span className="font-medium text-slate-900 dark:text-slate-100">{step.name}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  ·{' '}
                  {step.engine === 'DEEPSEEK_MODEL'
                    ? formatProviderBadgeLabel(activeRun.providerUsed, activeRun.modelUsed ?? activeRun.requestedModel)
                    : '确定性规则'}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                {step.detail}
              </p>
            </div>
            <span
              className={`shrink-0 font-mono text-[11px] font-semibold ${
                step.status === 'DONE'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : step.status === 'BLOCKED' || step.status === 'FAILED'
                    ? 'text-rose-700 dark:text-rose-400'
                    : step.status === 'PAUSED'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-400'
              }`}
            >
              {step.status}
            </span>
          </li>
        ))}
      </ol>

      {/* Error / Injection / Key Notice */}
      {activeRun.errorMessage && (
        <div
          className={`flex items-start gap-2 rounded-md border px-4 py-3 text-xs ${
            activeRun.status === 'BLOCKED_INJECTION' || activeRun.status === 'FAILED'
              ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
              : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
          }`}
        >
          {activeRun.status === 'BLOCKED_INJECTION' ? (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <div className="leading-relaxed">{activeRun.errorMessage}</div>
        </div>
      )}

      <LlmReasoningSummaryBox
        reasoningSummary={activeRun.reasoningSummary}
        providerUsed={activeRun.providerUsed}
        modelUsed={activeRun.modelUsed ?? activeRun.requestedModel}
        thinkingEffort={activeRun.thinkingEffort}
      />

      {/* Executive Summary */}
      {activeRun.outputSummary && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">核心研判摘要（通俗结论）</h3>
          <SafeMarkdownProse content={activeRun.outputSummary} />
        </div>
      )}

      {/* PRD FR-05 Epistemic 6-Part Separation */}
      {activeRun.epistemicBreakdown && (
        <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              认知分层拆解（事实 / 计算 / 假设 / 推断 / 未知缺口 / 失效条件）
            </h3>
            <span className="font-mono text-[11px] text-slate-500">
              严格区分可验证事实与主观推断
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                1. 已核验事实（FACTS）
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {activeRun.epistemicBreakdown.facts.map((item, idx) => (
                  <li key={idx}>· <SafeInlineMarkdown text={item} /></li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div className="font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                2. 确定性计算结果（CALCULATIONS）
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {activeRun.epistemicBreakdown.calculations.map((item, idx) => (
                  <li key={idx}>· <SafeInlineMarkdown text={item} /></li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                3. 关键前置假设（ASSUMPTIONS）
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {activeRun.epistemicBreakdown.assumptions.map((item, idx) => (
                  <li key={idx}>· <SafeInlineMarkdown text={item} /></li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                4. 分析推断（INFERENCES）
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {activeRun.epistemicBreakdown.inferences.map((item, idx) => (
                  <li key={idx}>· <SafeInlineMarkdown text={item} /></li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5 border-t border-amber-200 pt-2.5 dark:border-amber-900/50">
              <div className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                5. 未知与信息缺口（UNKNOWNS / UNAVAILABLE）
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {activeRun.epistemicBreakdown.unknowns.map((item, idx) => (
                  <li key={idx}>· <SafeInlineMarkdown text={item} /></li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5 border-t border-rose-200 pt-2.5 dark:border-rose-900/50">
              <div className="font-mono text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                6. 逻辑失效条件（INVALIDATION CONDITIONS）
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {activeRun.epistemicBreakdown.invalidationConditions.map((item, idx) => (
                  <li key={idx}>· <SafeInlineMarkdown text={item} /></li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Independent Devil's Advocate Counter-Thesis */}
      {activeRun.counterThesis && (
        <div className="space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              独立反方证伪核查 · {activeRun.counterThesis.headline}
            </h3>
            <span className="font-mono text-[11px] text-slate-500">
              {activeRun.counterThesis.verificationScoreNote}
            </span>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeRun.counterThesis.counterThesisPoints.map((pt, idx) => (
              <li key={idx} className="flex flex-col gap-1 py-2.5 text-xs sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-2">
                  <span
                    className={`mt-0.5 shrink-0 font-mono text-[11px] font-semibold ${
                      pt.severity === 'HIGH'
                        ? 'text-rose-700 dark:text-rose-400'
                        : pt.severity === 'MEDIUM'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-500'
                    }`}
                  >
                    [{pt.severity}]
                  </span>
                  <span className="leading-relaxed text-slate-800 dark:text-slate-200">{pt.claim}</span>
                </div>
                {pt.evidenceCitation && (
                  <button
                    type="button"
                    onClick={() => onInspectCitation(pt.evidenceCitation!)}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-[11px] text-sky-700 hover:underline dark:text-sky-400"
                  >
                    <FileSearch className="h-3 w-3" aria-hidden="true" />
                    <span>
                      P{pt.evidenceCitation.pageNumber} · 段{pt.evidenceCitation.paragraphIndex}
                    </span>
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            风险边界：{activeRun.counterThesis.portfolioRiskNotice}
          </p>
        </div>
      )}

      {/* Bound PDF Citations */}
      {activeRun.citations.length > 0 && (
        <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              原文页码溯源引用 ({activeRun.citations.length})
            </h3>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              已核验 {activeRun.citations.filter((c) => c.verified).length}/{activeRun.citations.length}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeRun.citations.map((c) => (
              <div key={c.chunkId} className="flex flex-col gap-1 py-2 text-xs sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500 tabular-nums">
                    <span>
                      P{c.pageNumber} · 段{c.paragraphIndex}
                    </span>
                    <span
                      className={
                        c.verified
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }
                    >
                      {c.verified ? '原文核验一致' : '未匹配原文'}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-slate-700 dark:text-slate-300">
                    {c.quoteExcerpt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectCitation(c)}
                  className="shrink-0 whitespace-nowrap font-mono text-[11px] text-sky-700 hover:underline dark:text-sky-400"
                >
                  定位原文
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Human Review & Promote to OpportunityThesis (FR-05 -> FR-08, Research-Only) */}
      {activeRun.status === 'COMPLETED' && (
        <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <CheckCircle2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <span>人工复核签认与研究沉淀（仅限研究结论，不触发任何交易）</span>
            </h3>
            <span className={`font-mono text-xs font-semibold ${reviewMeta.colorClass}`}>
              {reviewMeta.label}
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="输入人工复核批注（例如：已核对巨潮原件第 3 页分红比例，关注下季现金流）"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={reviewSaving}
                onClick={() => void onSubmitReview(activeRun.runId, 'APPROVED', reviewNote)}
                className="whitespace-nowrap rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                采纳结论
              </button>
              <button
                type="button"
                disabled={reviewSaving}
                onClick={() => void onSubmitReview(activeRun.runId, 'REJECTED', reviewNote)}
                className="whitespace-nowrap rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/40"
              >
                驳回
              </button>
              <button
                type="button"
                disabled={promotingThesis}
                onClick={() => void onPromoteThesis(activeRun.runId)}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <span>{activeRun.linkedThesisId ? '同步更新机会假设' : '沉淀为机会研究假设'}</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {activeRun.linkedThesisId && (
            <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
              已关联机会研究假设卡片：{activeRun.linkedThesisId}（可在「量化研究」机会假设库中继续完善估值与反方记录）
            </div>
          )}
        </div>
      )}
    </div>
  );
};
