import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  FileBarChart2,
  MessageSquareText,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  EventCitation,
  IntelligenceQaMessage,
  IntelligenceQaMode,
  LlmProvidersRuntimeMeta,
  MidShortFactorDecomposition,
  MidShortFactorSignal,
  MidShortRegimeTag,
  ThinkingEffort,
} from '../../domain/types';
import {
  LlmModelSelect,
  LlmReasoningSummaryBox,
  ThinkingEffortSelect,
  buildMissingApiKeyNotice,
  formatProviderBadgeLabel,
  formatThinkingEffortLabel,
  resolveEffectiveLlmConfigured,
} from '../common/LlmModelControls';
import { SafeMarkdownProse } from './SafeMarkdownProse';

interface FactorSyncReportItem {
  source: string;
  ok: boolean;
  detail: string;
}

export interface MidShortFactorQaSubPanelProps {
  symbol: string;
  deepseekConfigured: boolean;
  deepseekModel: string;
  availableModels: string[];
  llmProviders?: LlmProvidersRuntimeMeta | null;
  selectedAnnouncementId: string;
  onInspectCitation: (citation: EventCitation) => void;
  onDataSynced?: () => void;
}

const SIGNAL_META: Record<MidShortFactorSignal, { label: string; colorClass: string }> = {
  BULLISH: { label: '偏多共振', colorClass: 'text-emerald-700 dark:text-emerald-400' },
  NEUTRAL: { label: '中性观察', colorClass: 'text-slate-700 dark:text-slate-300' },
  CAUTION: { label: '谨慎预警', colorClass: 'text-amber-700 dark:text-amber-400' },
  LANDMINE: { label: '排雷红线', colorClass: 'text-rose-700 dark:text-rose-400' },
  UNAVAILABLE: { label: '数据缺失', colorClass: 'text-slate-400 dark:text-slate-500' },
};

const REGIME_COLOR: Record<MidShortRegimeTag, string> = {
  右侧景气共振: 'text-emerald-700 dark:text-emerald-400',
  事件催化观察: 'text-sky-700 dark:text-sky-400',
  低估防御等待右侧: 'text-slate-800 dark:text-slate-200',
  高乖离防追高: 'text-amber-700 dark:text-amber-400',
  排雷规避: 'text-rose-700 dark:text-rose-400',
  数据不足待同步: 'text-slate-500 dark:text-slate-400',
};

const PRESET_PROMPTS: Array<{
  id: string;
  label: string;
  mode: IntelligenceQaMode;
  question: string;
}> = [
  {
    id: 'earnings-quality',
    label: '财报含金量与排雷',
    mode: 'QA',
    question:
      '基于近几期已落库 PIT 财报，拆解扣非净利占比、毛利率边际变化、经营现金流与归母净利匹配度及应收/存货风险，是否存在业绩粉饰或财务暴雷隐忧？',
  },
  {
    id: 'catalyst-reaction',
    label: '公告催化与量价校验',
    mode: 'QA',
    question:
      '结合近期巨潮公告原文切片与事件后真实量价反馈，评估当前催化处于什么时效窗口？市场资金是在真金白银确认，还是利好兑现派发？',
  },
  {
    id: 'devil-advocate',
    label: '中短线反方证伪',
    mode: 'QA',
    question:
      '站在 5–60 交易日中短线波段策略角度，列出最可能导致当前看多逻辑失效的 3 个硬核反方风险、估值/筹码压制点与明确证伪条件。',
  },
  {
    id: 'full-deep-report',
    label: '生成中短线深度研报',
    mode: 'DEEP_REPORT',
    question:
      '请综合 PIT 财报三表、巨潮官方公告原文、每日估值指标、前复权量价筹码结构与 ATR 波动约束，撰写一份完整的 A 股中短线（5–60 交易日）深度研报。',
  },
];

function formatShanghaiTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export const MidShortFactorQaSubPanel: React.FC<MidShortFactorQaSubPanelProps> = ({
  symbol,
  deepseekConfigured,
  deepseekModel,
  availableModels: _availableModels,
  llmProviders,
  selectedAnnouncementId,
  onInspectCitation,
  onDataSynced,
}) => {
  const llmConfigured = resolveEffectiveLlmConfigured(llmProviders, deepseekConfigured);
  const [analysis, setAnalysis] = useState<MidShortFactorDecomposition | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [syncingFactors, setSyncingFactors] = useState(false);
  const [syncReport, setSyncReport] = useState<FactorSyncReportItem[] | null>(null);

  const [messages, setMessages] = useState<IntelligenceQaMessage[]>([]);
  const [loadingQaList, setLoadingQaList] = useState(false);
  const [qaMode, setQaMode] = useState<IntelligenceQaMode>('QA');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>(
    llmProviders?.defaultThinkingEffort ?? 'high',
  );
  const [questionInput, setQuestionInput] = useState<string>('');
  const [asking, setAsking] = useState(false);
  const [promotingId, setPromotingId] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const loadFactorAndQa = useCallback(async (targetSymbol: string) => {
    setLoadingAnalysis(true);
    setLoadingQaList(true);
    setErrorMsg(null);
    setSyncReport(null);
    try {
      const [facRes, qaRes] = await Promise.all([
        fetch(`/api/intelligence/factor-analysis?symbol=${encodeURIComponent(targetSymbol)}`),
        fetch(`/api/intelligence/qa?symbol=${encodeURIComponent(targetSymbol)}`),
      ]);
      const facData = await facRes.json();
      const qaData = await qaRes.json();
      if (!facRes.ok) throw new Error(facData.error || '加载中短线因子拆解失败');
      if (!qaRes.ok) throw new Error(qaData.error || '加载智能问答历史失败');
      setAnalysis(facData.analysis ?? null);
      setMessages(qaData.messages ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载中短线因子与问答失败');
    } finally {
      setLoadingAnalysis(false);
      setLoadingQaList(false);
    }
  }, []);

  useEffect(() => {
    void loadFactorAndQa(symbol);
  }, [symbol, loadFactorAndQa]);

  const handleSyncFactors = async () => {
    setSyncingFactors(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch('/api/intelligence/factor-analysis/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '同步真实因子数据失败');
      setAnalysis(data.analysis ?? null);
      setSyncReport(data.syncReport ?? null);
      setNoticeMsg(`已完成 ${symbol} 真实 PIT 财报、前复权日线、每日估值与巨潮公告同步刷新。`);
      onDataSynced?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '同步真实因子数据失败');
    } finally {
      setSyncingFactors(false);
    }
  };

  const submitQuestion = async (overrideQuestion?: string, overrideMode?: IntelligenceQaMode) => {
    const q = (overrideQuestion ?? questionInput).trim();
    const activeMode = overrideMode ?? qaMode;
    if (q.length < 2) {
      setErrorMsg('请输入至少 2 个字符的研究问题或研报要求。');
      return;
    }
    setAsking(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch('/api/intelligence/qa/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          question: q,
          mode: activeMode,
          requestedModel: selectedModel && selectedModel !== 'default' ? selectedModel : null,
          thinkingEffort,
          announcementId: selectedAnnouncementId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI 智能问答执行失败');
      }
      const created = data.message as IntelligenceQaMessage;
      setMessages((prev) => [created, ...prev]);
      if (!overrideQuestion) {
        setQuestionInput('');
      }
      setNoticeMsg(
        activeMode === 'DEEP_REPORT'
          ? `已生成 ${symbol} 中短线深度研报（${formatProviderBadgeLabel(created.providerUsed, created.modelUsed)} · ${created.modelUsed ?? deepseekModel}）。`
          : `已完成 ${symbol} 财报与公告智能问答。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI 智能问答执行失败');
    } finally {
      setAsking(false);
    }
  };

  const handleClearHistory = async () => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/intelligence/qa?symbol=${encodeURIComponent(symbol)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '清空历史记录失败');
      setMessages([]);
      setNoticeMsg(`已清空 ${symbol} 的历史问答记录。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '清空历史记录失败');
    }
  };

  const handlePromoteQaThesis = async (messageId: string) => {
    setPromotingId(messageId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/intelligence/qa/${encodeURIComponent(messageId)}/promote-thesis`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '沉淀为机会研究假设失败');
      setMessages((prev) =>
        prev.map((m) => (m.messageId === messageId ? (data.message as IntelligenceQaMessage) : m)),
      );
      setNoticeMsg(`已沉淀至机会研究假设库（${data.thesis.thesisId}），严格仅作研究记录。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '沉淀为机会研究假设失败');
    } finally {
      setPromotingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Feedback Banners */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="leading-relaxed">{errorMsg}</span>
        </div>
      )}
      {noticeMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <span className="min-w-0 leading-relaxed">{noticeMsg}</span>
          <button
            type="button"
            onClick={() => setNoticeMsg(null)}
            className="shrink-0 whitespace-nowrap text-[11px] underline opacity-75 hover:opacity-100"
          >
            关闭
          </button>
        </div>
      )}

      {/* SECTION 1: A-Share Mid-Short Term (5-60 Trading Days) 6-Factor Decomposition */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                A 股中短线（5–60 交易日）6 因子深度拆解 · {analysis ? `${analysis.secName} ${analysis.symbol}` : symbol}
              </h2>
              {analysis && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className={`font-mono text-xs font-semibold ${REGIME_COLOR[analysis.regimeTag]}`}>
                    {analysis.regimeTag}
                  </span>
                </>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              全部指标由本地真实 PIT 财报（严格按当时实际公告披露时间统计，防止事后偷窥未来数据）、前复权日线、Tushare 每日估值与巨潮公告确定性核算；缺失维度如实标记 UNAVAILABLE，绝不编造预测。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {analysis && (
              <div className="flex items-center gap-4 text-right font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">综合共振分</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {analysis.compositeScore !== null ? `${analysis.compositeScore} / 100` : '数据不足'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">因子覆盖</div>
                  <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {analysis.availableDimensionCount}/{analysis.totalDimensionCount} 维（{analysis.dataCoveragePct}%）
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={syncingFactors || loadingAnalysis}
              onClick={() => void handleSyncFactors()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingFactors ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncingFactors ? '同步三表与行情中...' : '一键同步财报与行情补齐因子'}</span>
            </button>
          </div>
        </div>

        {/* Sync Report Breakdown (when triggered) */}
        {syncReport && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/50">
            {syncReport.map((item) => (
              <span key={item.source} className="inline-flex items-center gap-1.5 font-mono">
                <span className={item.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>
                  {item.ok ? '✓' : '✕'} {item.source}
                </span>
                <span className="text-slate-500 dark:text-slate-400">{item.detail}</span>
              </span>
            ))}
          </div>
        )}

        {/* Hard Landmine Warning Strip */}
        {analysis && analysis.landmineFlags.length > 0 && (
          <div className="border-b border-rose-200 bg-rose-50/80 px-5 py-3 dark:border-rose-900/50 dark:bg-rose-950/30">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-800 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>触发 {analysis.landmineFlags.length} 项中短线排雷红线（高危红线将自动压制综合得分上限）</span>
            </div>
            <ul className="mt-1.5 space-y-1 pl-6 text-xs text-rose-700 dark:text-rose-200">
              {analysis.landmineFlags.map((flag) => (
                <li key={flag.code} className="list-disc">
                  <span className="font-semibold">
                    [{flag.severity === 'HIGH' ? '高危' : '中危'}] {flag.title}：
                  </span>
                  <span>{flag.detail}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Data Freshness Audit Strip */}
        {analysis && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-5 py-2.5 font-mono text-[11px] text-slate-500 tabular-nums dark:border-slate-800 dark:text-slate-400">
            <span>最新价：{analysis.currentPriceCny !== null ? `¥${analysis.currentPriceCny.toFixed(2)}` : 'UNAVAILABLE'}</span>
            <span>·</span>
            <span>
              PIT 财报：{analysis.dataFreshness.latestFinancialReport ?? '未同步'}（共 {analysis.dataFreshness.financialPeriodCount} 期）
            </span>
            <span>·</span>
            <span>
              前复权日线：{analysis.dataFreshness.dailyBarCount} 根（最新 {analysis.dataFreshness.latestBarDate ?? '—'}）
            </span>
            <span>·</span>
            <span>每日估值：{analysis.dataFreshness.dailyBasicDate ?? 'UNAVAILABLE'}</span>
            <span>·</span>
            <span>结构化公告：{analysis.dataFreshness.recentEventCount} 条</span>
          </div>
        )}

        {/* 6-Dimension Factor Matrix (single-elevation hairline grid, zero nested cards) */}
        <div>
          {loadingAnalysis && !analysis ? (
            <p className="px-5 py-10 text-center text-xs text-slate-500">正在核算 6 维中短线因子拆解...</p>
          ) : analysis ? (
            <div className="grid grid-cols-1 gap-px bg-slate-200 md:grid-cols-2 xl:grid-cols-3 dark:bg-slate-800">
              {analysis.dimensions.map((dim) => {
                const sig = SIGNAL_META[dim.signal];
                return (
                  <div
                    key={dim.id}
                    className="flex flex-col justify-between bg-white p-5 dark:bg-slate-900"
                  >
                    <div className="space-y-3">
                      {/* Dimension Title & Score */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {dim.name}
                          </h3>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            权重 {dim.weightPct}% · <span className={`font-semibold ${sig.colorClass}`}>{sig.label}</span>
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                          {dim.score !== null ? `${dim.score}` : '—'}
                          <span className="text-[10px] font-normal text-slate-400">/100</span>
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {dim.summary}
                      </p>

                      {/* Key Metrics List */}
                      <div className="divide-y divide-slate-100 border-y border-slate-100 dark:divide-slate-800/80 dark:border-slate-800/80">
                        {dim.metrics.map((m) => (
                          <div key={m.label} className="flex items-center justify-between gap-2 py-1.5 text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400">{m.label}</span>
                            <span
                              className={`text-right font-mono font-medium tabular-nums ${
                                m.tone === 'positive'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : m.tone === 'negative'
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : m.tone === 'muted'
                                      ? 'text-slate-400 dark:text-slate-500'
                                      : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {m.value}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Evidence Points */}
                      {dim.evidencePoints.length > 0 && (
                        <ul className="space-y-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                          {dim.evidencePoints.slice(0, 3).map((pt, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <span className="mt-0.5 text-slate-400">·</span>
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {dim.dataGapNote && (
                      <div className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-amber-700 dark:border-slate-800 dark:text-amber-400">
                        数据缺口：{dim.dataGapNote}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* Mid-Short Playbook Summary Strip */}
          {analysis && (
            <div className="grid grid-cols-1 gap-5 border-t border-slate-200 px-5 py-5 lg:grid-cols-2 dark:border-slate-800">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  中短线实战推演框架（{analysis.playbook.horizonLabel}）
                </h3>
                <div className="space-y-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <p>
                    <span className="font-medium text-slate-800 dark:text-slate-200">催化时效：</span>
                    {analysis.playbook.catalystWindow}
                  </p>
                  <p>
                    <span className="font-medium text-slate-800 dark:text-slate-200">量价校验：</span>
                    {analysis.playbook.postEventReaction}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {analysis.playbook.consensusGapNotice}
                  </p>
                </div>
                <div className="pt-1">
                  <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">核心观察触发点</div>
                  <ul className="mt-1 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {analysis.playbook.observationTriggers.map((t, i) => (
                      <li key={i}>· {t}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  波动风险预算与逻辑失效条件（仅研究参考，非交易指令）
                </h3>
                <p className="font-mono text-xs leading-relaxed text-slate-700 tabular-nums dark:text-slate-200">
                  {analysis.playbook.statisticalStopBand}
                </p>
                <div className="pt-1">
                  <div className="text-[11px] font-medium text-rose-700 dark:text-rose-400">必须止损或证伪失效条件</div>
                  <ul className="mt-1 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {analysis.playbook.invalidationConditions.map((cond, i) => (
                      <li key={i}>· {cond}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 2: Multi-Provider Grounded Q&A & Deep Research Report Engine */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              AI 财报/公告智能问答与深度研报引擎（DeepSeek · MiniMax 套餐）· {symbol}
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              自动挂载上方 6 因子拆解、近 6 期实际披露口径财报三表与已解析巨潮 PDF 原文切片，用通俗中文直白讲透逻辑与风险；强制核验页码引用与注入拦截。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Mode Segmented Toggle */}
            <div className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setQaMode('QA')}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  qaMode === 'QA'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>精准问答</span>
              </button>
              <button
                type="button"
                onClick={() => setQaMode('DEEP_REPORT')}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  qaMode === 'DEEP_REPORT'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <FileBarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>深度研报</span>
              </button>
            </div>

            <LlmModelSelect
              ariaLabel="选择问答推理模型"
              value={selectedModel}
              llmProviders={llmProviders}
              allowAutoOption
              autoOptionLabel={`自动（研报→${llmProviders?.defaultComplexModel ?? 'deepseek-v4-pro'} / 问答→${deepseekModel}）`}
              disabled={asking}
              onChange={setSelectedModel}
            />

            <ThinkingEffortSelect
              ariaLabel="选择问答思考度"
              value={thinkingEffort}
              disabled={asking}
              onChange={setThinkingEffort}
            />

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearHistory()}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>清空记录</span>
              </button>
            )}
          </div>
        </div>

        {/* Prompt Presets & Question Input */}
        <div className="space-y-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">快捷投研指令：</span>
            {PRESET_PROMPTS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={asking}
                onClick={() => {
                  setQaMode(preset.mode);
                  setQuestionInput(preset.question);
                }}
                className="whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion();
            }}
            className="space-y-2.5"
          >
            <label htmlFor="midshort-qa-input" className="sr-only">
              输入关于财报、公告或中短线策略的深度问题
            </label>
            <textarea
              id="midshort-qa-input"
              rows={3}
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !asking) {
                  e.preventDefault();
                  void submitQuestion();
                }
              }}
              placeholder={
                qaMode === 'DEEP_REPORT'
                  ? `输入深度研报聚焦方向（如：结合 ${symbol} 三季报与最新公告，用大白话给出 5–60 日中短线催化、现金流排雷与反方证伪）...`
                  : `向 DeepSeek / MiniMax 提问关于 ${symbol} 的财报质量、公告细节、预期差量价反馈或中短线风险（Ctrl+Enter 发送）...`
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {llmConfigured
                  ? '服务端 AI 推理引擎已就绪 · 严格只读（禁止下单与改账）'
                  : buildMissingApiKeyNotice(llmProviders) ||
                    '未检测到服务端 AI 密钥（DEEPSEEK_API_KEY 或 MINIMAX_API_KEY），提交后将如实报错，绝不生成模拟回答'}
              </div>

              <button
                type="submit"
                disabled={asking || !questionInput.trim()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {asking
                    ? qaMode === 'DEEP_REPORT'
                      ? 'AI 深度研报生成中...'
                      : 'AI 证据推理中...'
                    : qaMode === 'DEEP_REPORT'
                      ? '生成中短线深度研报'
                      : '发送财报/公告提问'}
                </span>
              </button>
            </div>
          </form>
        </div>

        {/* Grounded Q&A & Deep Reports Stream */}
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {loadingQaList ? (
            <p className="px-5 py-10 text-center text-xs text-slate-500">正在加载历史问答与研报...</p>
          ) : messages.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                当前标的尚无财报/公告深度问答与研报记录
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                可先点击上方快捷投研指令，或直接输入你想核查的财报异常、公告条款与中短线波段逻辑。
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <article key={msg.messageId} className="space-y-4 px-5 py-5">
                {/* Question & Metadata Header */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      <span
                        className={
                          msg.mode === 'DEEP_REPORT'
                            ? 'font-semibold text-sky-700 dark:text-sky-400'
                            : 'font-semibold text-slate-700 dark:text-slate-300'
                        }
                      >
                        {msg.mode === 'DEEP_REPORT' ? '中短线深度研报' : '精准智能问答'}
                      </span>
                      <span>·</span>
                      <span>
                        {formatProviderBadgeLabel(msg.providerUsed, msg.modelUsed)} · {msg.modelUsed ?? 'DeepSeek'}
                      </span>
                      {msg.thinkingEffort && (
                        <>
                          <span>·</span>
                          <span>{formatThinkingEffortLabel(msg.thinkingEffort)}</span>
                        </>
                      )}
                      {msg.tokenUsage && (
                        <>
                          <span>·</span>
                          <span>{msg.tokenUsage.totalTokens.toLocaleString()} tokens</span>
                        </>
                      )}
                      <span>·</span>
                      <span>{formatShanghaiTime(msg.createdAt)}</span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      问：{msg.question}
                    </h3>
                  </div>

                  <div className="shrink-0">
                    {msg.linkedThesisId ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>已沉淀 {msg.linkedThesisId}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={promotingId === msg.messageId}
                        onClick={() => void handlePromoteQaThesis(msg.messageId)}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {promotingId === msg.messageId ? '沉淀中...' : '沉淀为机会研究假设'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Structured Mid-Short Verdict Strip (hairline grid, zero nested cards) */}
                {msg.verdict && (
                  <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 border-y border-slate-100 py-3 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-800">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">核心立场</div>
                      <div className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {msg.verdict.coreStance}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">催化窗口</div>
                      <div className="mt-0.5 text-xs text-slate-800 dark:text-slate-200">
                        {msg.verdict.catalystWindow}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400">看多核心事实</div>
                      <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                        {msg.verdict.bullCase}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-rose-700 dark:text-rose-400">关键反方与排雷风险</div>
                      <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                        {msg.verdict.bearRisk}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">中短线观察纪律</div>
                      <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                        {msg.verdict.tradingDiscipline}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-amber-700 dark:text-amber-400">逻辑失效条件</div>
                      <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                        {msg.verdict.invalidationCondition}
                      </div>
                    </div>
                  </div>
                )}

                <LlmReasoningSummaryBox
                  reasoningSummary={msg.reasoningSummary}
                  providerUsed={msg.providerUsed}
                  modelUsed={msg.modelUsed}
                  thinkingEffort={msg.thinkingEffort}
                />

                {/* Safe Rendered Answer Prose */}
                <SafeMarkdownProse content={msg.answerMarkdown} />

                {/* Verified PDF Page Citations */}
                {msg.citations.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">核验原文页码引用：</span>
                    {msg.citations.map((cit, idx) => (
                      <button
                        key={`${cit.chunkId}-${idx}`}
                        type="button"
                        title={cit.quoteExcerpt || `P${cit.pageNumber}·段${cit.paragraphIndex}`}
                        onClick={() => onInspectCitation(cit)}
                        className="font-mono text-sky-700 hover:underline dark:text-sky-400"
                      >
                        P{cit.pageNumber}·段{cit.paragraphIndex}
                        {cit.verified ? ' ✓' : ' ?'}
                      </button>
                    ))}
                  </div>
                )}

                {/* Epistemic 6-Part Breakdown Disclosure */}
                {msg.epistemicBreakdown && (
                  <details className="border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                    <summary className="cursor-pointer select-none font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200">
                      展开分层认知证据拆解（事实 / 计算 / 假设 / 推断 / 未知缺口 / 失效条件）
                    </summary>
                    <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {[
                        { title: '已核验事实', items: msg.epistemicBreakdown.facts },
                        { title: '数值计算推导', items: msg.epistemicBreakdown.calculations },
                        { title: '前提假设', items: msg.epistemicBreakdown.assumptions },
                        { title: '分析推断', items: msg.epistemicBreakdown.inferences },
                        { title: '未知与数据缺口', items: msg.epistemicBreakdown.unknowns },
                        { title: '失效条件', items: msg.epistemicBreakdown.invalidationConditions },
                      ].map((sec) => (
                        <div key={sec.title} className="space-y-1">
                          <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                            {sec.title}
                          </div>
                          <ul className="space-y-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                            {sec.items.map((line, i) => (
                              <li key={i}>· {line}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </article>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
