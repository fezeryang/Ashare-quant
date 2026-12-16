import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  ForecastPipelineStep,
  MarketSectorAiAnalysisRecord,
  SectorStructureItem,
} from '../../domain/types';
import { SafeInlineMarkdown, SafeMarkdownProse } from '../intelligence/SafeMarkdownProse';
import { ForecastPipelineStepper } from '../intelligence/ShortTermVisualBoard';

export interface MarketSectorAiWorkbenchProps {
  selectedSector: SectorStructureItem | null;
  analyses: MarketSectorAiAnalysisRecord[];
  activeAnalysis: MarketSectorAiAnalysisRecord | null;
  onSelectAnalysis: (record: MarketSectorAiAnalysisRecord) => void;
  question: string;
  onQuestionChange: (q: string) => void;
  focusSectorName: string | null;
  onClearFocusSector: () => void;
  requestedModel: string;
  onRequestedModelChange: (model: string) => void;
  running: boolean;
  liveSteps: ForecastPipelineStep[];
  liveElapsedMs: number | null;
  liveDetail: string | null;
  error: string | null;
  blockedSignals: string[];
  deepseekConfigured: boolean;
  deepseekDefaultModel: string;
  onRunAnalysis: (overrideQuestion?: string, overrideFocusSector?: string | null) => void;
  onNavigateToTerminal: (symbol: string) => void;
  onSelectSectorByName: (sectorName: string) => void;
}

export const MarketSectorAiWorkbench: React.FC<MarketSectorAiWorkbenchProps> = ({
  selectedSector,
  analyses,
  activeAnalysis,
  onSelectAnalysis,
  question,
  onQuestionChange,
  focusSectorName,
  onClearFocusSector,
  requestedModel,
  onRequestedModelChange,
  running,
  liveSteps,
  liveElapsedMs,
  liveDetail,
  error,
  blockedSignals,
  deepseekConfigured,
  deepseekDefaultModel,
  onRunAnalysis,
  onNavigateToTerminal,
  onSelectSectorByName,
}) => {
  const [showEpistemic, setShowEpistemic] = useState(false);
  const [showFullReport, setShowFullReport] = useState(true);

  const presets = [
    {
      label: '大盘与全板块状态总研判',
      focus: null as string | null,
      prompt:
        '请结合今日 8 大指数形态、大小盘剪刀差、领涨与领跌板块状态，拆解当前资金流向，区分真主线主升与权重护盘假强，同时识别领跌板块究竟是恐慌杀跌还是高位退潮核按钮，给出明日仓位与轮动观察边界。',
    },
    {
      label: '领涨板块真伪与龙头承接',
      focus: null as string | null,
      prompt:
        '重点分析今日领涨前排板块及其领涨股状态：哪些属于换手连板真龙/趋势主升且具备板块宽度支撑？哪些是一字缩量顶板或权重硬拉导致的虚强？次日防追高与低吸观察条件是什么？',
    },
    {
      label: '领跌板块排雷与核按钮预警',
      focus: null as string | null,
      prompt:
        '重点解剖今日领跌前排板块及其领跌股状态：哪些属于高位退潮核按钮/炸板大面回落（绝对不可盲目抄底）？哪些属于缩量阴跌寻底或局部个股爆雷拖累？请给出反方风险提示与止跌企稳信号。',
    },
    {
      label: '养家双环 + asking超跌 · 2026实情校准',
      focus: null as string | null,
      prompt:
        '请结合今日实测追涨环（昨涨停/涨幅前20溢价）与抄底环（昨领跌企稳率、P05尾端跌幅、相对5日量能比），动态判定市场阶段与模式二选一（热点进攻 vs 防御/超跌反抽），说明哪些传统游资规则在当下量化与20cm生态下必须修正，并评估主流板块低位套利链与人气超跌候选的风险边界。',
    },
    ...(selectedSector
      ? [
          {
            label: `深拆当前板块：${selectedSector.industry}`,
            focus: selectedSector.industry,
            prompt: `请围绕「${selectedSector.industry}」（分层：${selectedSector.tierLevel ?? '观察'}，当前状态：${selectedSector.regimeState}）展开深度结构拆解：结合双环情绪与2026量化实情，分析其领涨股与领跌股分化原因、龙头溢价与低位套利链、是否触发一字通道/巨量跌停压顶陷阱，以及次日观察触发与3-5日退出纪律。`,
          },
        ]
      : []),
  ];

  return (
    <section
      id="market-sector-ai-workbench"
      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              DeepSeek 大盘 · 板块 · 领涨领跌状态 AI 深度研判台
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            自动注入实时 8 大指数、全行业领涨/领跌状态与前排后排代表个股；严格只读研究，内置提示词注入拦截
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="sr-only" htmlFor="msa-model-select">
            选择 DeepSeek 模型
          </label>
          <select
            id="msa-model-select"
            value={requestedModel}
            onChange={(e) => onRequestedModelChange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="">默认 ({deepseekDefaultModel})</option>
            <option value="deepseek-flash">deepseek-flash</option>
            <option value="deepseek-v4-pro">deepseek-v4-pro</option>
          </select>
          <span
            className={`font-mono text-[11px] ${
              deepseekConfigured
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {deepseekConfigured ? 'DeepSeek 已就绪' : '未检测到 DEEPSEEK_API_KEY'}
          </span>
        </div>
      </div>

      {/* Presets */}
      <div className="mt-3 flex flex-wrap gap-2">
        {presets.map((p) => (
          <button
            key={p.label}
            type="button"
            disabled={running}
            onClick={() => {
              onQuestionChange(p.prompt);
              onRunAnalysis(p.prompt, p.focus);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-400 hover:bg-sky-50/60 hover:text-sky-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-sky-600 dark:hover:bg-sky-950/40"
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Input Area */}
      <div className="mt-3 space-y-2">
        {focusSectorName && (
          <div className="flex items-center justify-between rounded-md border border-sky-200 bg-sky-50/60 px-3 py-1.5 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
            <span>
              已聚焦注入板块：<strong className="font-semibold">{focusSectorName}</strong>（含其 Top 5 领涨股与 Top 5 领跌股完整量价状态）
            </span>
            <button
              type="button"
              onClick={onClearFocusSector}
              className="text-[11px] underline hover:no-underline"
            >
              取消聚焦
            </button>
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <textarea
            value={question}
            onChange={(e) => onQuestionChange(e.target.value)}
            rows={2}
            placeholder="输入您想让 DeepSeek 研判的大盘、板块或领涨/领跌状态问题..."
            className="min-h-[60px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={running || !question.trim()}
            onClick={() => onRunAnalysis()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 sm:w-36"
          >
            {running ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>推演中...</span>
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>发起 AI 研判</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Error / Prompt Injection Alert */}
      {error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <div className="min-w-0">
              <div className="font-semibold">{error}</div>
              {blockedSignals.length > 0 && (
                <div className="mt-1 font-mono text-[11px] text-rose-700 dark:text-rose-300">
                  命中拦截特征：{blockedSignals.join(' | ')}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Live SSE Pipeline Stepper */}
      {(running || liveSteps.length > 0) && (
        <div className="mt-3">
          <ForecastPipelineStepper
            steps={running ? liveSteps : activeAnalysis?.pipelineSteps ?? liveSteps}
            liveRunning={running}
            elapsedMs={liveElapsedMs}
            statusDetail={liveDetail}
            compact
          />
        </div>
      )}

      {/* History Selector */}
      {analyses.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>历史研判记录 ({analyses.length})</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {analyses.slice(0, 6).map((item) => {
              const isSelected = activeAnalysis?.analysisId === item.analysisId;
              return (
                <button
                  key={item.analysisId}
                  type="button"
                  onClick={() => onSelectAnalysis(item)}
                  className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                    isSelected
                      ? 'border-sky-500 bg-sky-50 text-sky-800 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.focusSector ? `[${item.focusSector}] ` : ''}
                  {item.tradeDate} · {item.createdAt.slice(11, 16)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Analysis Result */}
      {activeAnalysis ? (
        <div className="mt-4 space-y-4">
          {/* 5 Structured Verdict Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                大盘总定性
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-900 dark:text-slate-100">
                <SafeInlineMarkdown text={activeAnalysis.broadMarketVerdict} />
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                大小盘风格与流动性诊断
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-900 dark:text-slate-100">
                <SafeInlineMarkdown text={activeAnalysis.styleAndLiquidityDiagnosis} />
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                仓位与轮动纪律
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-900 dark:text-slate-100">
                <SafeInlineMarkdown text={activeAnalysis.positionAndRotationDiscipline} />
              </p>
            </div>

            <div className="rounded-lg border border-rose-200/80 bg-rose-50/30 p-3 dark:border-rose-900/50 dark:bg-rose-950/15 md:col-span-1 lg:col-span-1">
              <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                领涨板块状态总结
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                <SafeInlineMarkdown text={activeAnalysis.leadingRiseStateSummary} />
              </p>
            </div>

            <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/30 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/15 md:col-span-1 lg:col-span-2">
              <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                领跌板块状态与排雷总结
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                <SafeInlineMarkdown text={activeAnalysis.leadingFallStateSummary} />
              </p>
            </div>

            {activeAnalysis.dualFeedbackDiagnosis && (
              <div className="rounded-lg border border-sky-200/80 bg-sky-50/30 p-3 dark:border-sky-900/50 dark:bg-sky-950/15 md:col-span-2 lg:col-span-3">
                <div className="text-[11px] font-semibold text-sky-800 dark:text-sky-300">
                  双环群体博弈诊断（追涨环 vs 抄底环 · P05收敛与补跌风险）
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                  <SafeInlineMarkdown text={activeAnalysis.dualFeedbackDiagnosis} />
                </p>
                {activeAnalysis.modernAdaptationNotes &&
                  activeAnalysis.modernAdaptationNotes.length > 0 && (
                    <ul className="mt-2 space-y-1 border-t border-sky-200/60 pt-2 text-[11px] text-slate-700 dark:border-sky-900/50 dark:text-slate-300">
                      {activeAnalysis.modernAdaptationNotes.map((note, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="mt-0.5 shrink-0 text-sky-600 dark:text-sky-400">·</span>
                          <span className="min-w-0 flex-1">
                            <SafeInlineMarkdown text={note} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            )}
          </div>

          {/* Sector Tactical Cards */}
          {activeAnalysis.sectorTacticalCards.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                重点板块结构拆解卡片（领涨 / 领跌 / 轮动观察）
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {activeAnalysis.sectorTacticalCards.map((card, idx) => {
                  const sideLabel =
                    card.side === 'LEADING_RISE'
                      ? '领涨拆解'
                      : card.side === 'LEADING_FALL'
                        ? '领跌排雷'
                        : '轮动观察';
                  const sideTone =
                    card.side === 'LEADING_RISE'
                      ? 'text-rose-700 dark:text-rose-400'
                      : card.side === 'LEADING_FALL'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-sky-700 dark:text-sky-400';

                  return (
                    <div
                      key={`${card.sector}-${idx}`}
                      className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => onSelectSectorByName(card.sector)}
                          className="text-xs font-bold text-slate-900 hover:text-sky-600 dark:text-slate-100 dark:hover:text-sky-400"
                        >
                          {card.sector}
                        </button>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className={`font-semibold ${sideTone}`}>{sideLabel}</span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600 dark:text-slate-300">
                            {card.regimeState}
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        <p>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            资金结构：
                          </span>
                          <SafeInlineMarkdown text={card.capitalStructureVerdict} />
                        </p>
                        <p>
                          <span className="font-semibold text-rose-700 dark:text-rose-400">
                            领涨表现：
                          </span>
                          <SafeInlineMarkdown text={card.leaderBehaviorNote} />
                        </p>
                        <p>
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            领跌警示：
                          </span>
                          <SafeInlineMarkdown text={card.laggardWarningNote} />
                        </p>
                        <p>
                          <span className="font-semibold text-sky-700 dark:text-sky-400">
                            观察触发：
                          </span>
                          <SafeInlineMarkdown text={card.actionableWatchTrigger} />
                        </p>
                      </div>

                      {card.keySymbols.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                          <span className="text-[10px] text-slate-400">关联标的：</span>
                          {card.keySymbols.map((sym) => (
                            <button
                              key={sym}
                              type="button"
                              onClick={() => onNavigateToTerminal(sym)}
                              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              {sym}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Contrarian Warnings (crisp 1px rose border, SafeInlineMarkdown) */}
          {activeAnalysis.contrarianWarnings.length > 0 && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-3 dark:border-rose-900/60 dark:bg-rose-950/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>独立反方泼冷水与防接盘 / 防接飞刀警示</span>
              </div>
              <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-rose-900/90 dark:text-rose-200/90">
                {activeAnalysis.contrarianWarnings.map((warn, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-0.5 shrink-0 text-rose-500" aria-hidden="true">
                      ·
                    </span>
                    <span className="min-w-0 flex-1">
                      <SafeInlineMarkdown text={warn} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Full Markdown Report (Collapsible) */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/30 dark:border-slate-800 dark:bg-slate-950/30">
            <button
              type="button"
              onClick={() => setShowFullReport((v) => !v)}
              className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
            >
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                DeepSeek 完整结构研判报告
              </span>
              <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                <span>
                  模型 {activeAnalysis.modelUsed ?? '—'}
                  {activeAnalysis.tokenUsage?.totalTokens
                    ? ` · ${activeAnalysis.tokenUsage.totalTokens} tokens`
                    : ''}
                  {' · '}
                  {activeAnalysis.createdAt.replace('T', ' ').slice(0, 19)}
                </span>
                {showFullReport ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </div>
            </button>
            {showFullReport && (
              <div className="border-t border-slate-200 p-4 dark:border-slate-800">
                <SafeMarkdownProse content={activeAnalysis.answerMarkdown} />
              </div>
            )}
          </div>

          {/* Collapsible Epistemic Breakdown */}
          {activeAnalysis.epistemicBreakdown && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowEpistemic((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/40"
              >
                <span>认识论分层审计（事实 / 模型推断 / 反方证伪）</span>
                {showEpistemic ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
              {showEpistemic && (
                <div className="grid grid-cols-1 gap-3 border-t border-slate-200 p-3 text-xs dark:border-slate-800 md:grid-cols-3">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      数据事实 (Facts)
                    </div>
                    <ul className="mt-1 space-y-1 text-slate-600 dark:text-slate-400">
                      {activeAnalysis.epistemicBreakdown.facts.map((f, i) => (
                        <li key={i}>· <SafeInlineMarkdown text={f} /></li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      结构推断 (Inferences)
                    </div>
                    <ul className="mt-1 space-y-1 text-slate-600 dark:text-slate-400">
                      {activeAnalysis.epistemicBreakdown.inferences.map((f, i) => (
                        <li key={i}>· <SafeInlineMarkdown text={f} /></li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      未知与证伪 (Unknowns & Falsification)
                    </div>
                    <ul className="mt-1 space-y-1 text-slate-600 dark:text-slate-400">
                      {activeAnalysis.epistemicBreakdown.unknowns.map((f, i) => (
                        <li key={i}>· <SafeInlineMarkdown text={f} /></li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          点击上方任意预设指令或输入自定义问题，即可让 DeepSeek 基于实时 8 大指数与全板块领涨/领跌状态生成结构化研判。
        </div>
      )}
    </section>
  );
};
