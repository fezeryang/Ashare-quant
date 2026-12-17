import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookmarkPlus,
  CheckCircle2,
  Flame,
  LineChart,
  Newspaper,
  Radar,
  RefreshCw,
  Send,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type {
  ForecastEvidenceManifest,
  ForecastPipelineStep,
  LlmProvidersRuntimeMeta,
  MarketNewsSentiment,
  ShortTermAiForecastRecord,
  ShortTermCandidateStock,
  ShortTermRadarSnapshot,
  ShortTermStockRole,
  ThinkingEffort,
} from '../../domain/types';
import {
  EvidenceAuditPanel,
  ForecastPipelineStepper,
  PickTacticalRuler,
  RadarVisualAnalyticsStrip,
  SecondOrderEdgeBoard,
} from './ShortTermVisualBoard';
import { SafeInlineMarkdown, SafeMarkdownProse } from './SafeMarkdownProse';
import { AiDeliberationStatusBar } from '../common/AiDeliberationStatusBar';
import { StockRoleDeliberationBadge } from '../common/AiDeliberationBadge';
import {
  LlmModelSelect,
  LlmReasoningSummaryBox,
  ThinkingEffortSelect,
  buildMissingApiKeyNotice,
  formatProviderBadgeLabel,
  formatThinkingEffortLabel,
  resolveEffectiveLlmConfigured,
} from '../common/LlmModelControls';

export interface ShortTermRadarSubPanelProps {
  symbol: string;
  deepseekConfigured: boolean;
  deepseekModel: string;
  availableModels: string[];
  llmProviders?: LlmProvidersRuntimeMeta | null;
  onSelectSymbol: (symbol: string) => void;
  onInspectFactorDeepDive: (symbol: string) => void;
  onNavigateToTerminal?: (symbol: string) => void;
  onOpenLeaderCycle?: () => void;
}

const SHORT_TERM_PRESETS: Array<{ id: string; label: string; prompt: string }> = [
  {
    id: 'pre-breakout',
    label: '比竞争者多走一步 · 二阶传导与明日先手',
    prompt:
      '严禁事后复盘！请仅基于今日最新量价结构、24小时内新鲜快讯与未涨停先手候选池，推演「市场明牌共识 -> 比竞争者多走一步的二阶传导方向」，筛选 3 只市场尚未拥挤、明日具备放量突破潜力的先手标的，逐一给出竞争者盲区、精确触发价与 T+1 失效止损价。',
  },
  {
    id: 'leader-divergence',
    label: '真龙分歧与高低切换研判',
    prompt:
      '请拆解当前空间高标连板龙头、趋势容量中军与后排跟风的强弱格局，判断明天主线是分歧转一致还是高位兑现退潮，给出汰弱留强与高低切换方向。',
  },
  {
    id: 'news-catalyst',
    label: '7×24 快讯情绪与催化发酵方向',
    prompt:
      '请交叉核验最新 7×24 实时市场快讯与盘面真实资金流向，区分哪些消息已获盘面真金白银验证（可持续发酵），哪些属于无资金承接的一日游消息陷阱。',
  },
  {
    id: 'focus-diagnosis',
    label: '当前聚焦标的身位与短线承接诊断',
    prompt:
      '请结合全市场情绪周期与所属行业强度，深度诊断当前聚焦标的在板块中的身位（龙一/中军/先手位/跟风），判断其量价走势是否具备短线爆发潜力以及反方风险。',
  },
];

function formatCnyCompact(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return 'UNAVAILABLE';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}万亿`;
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(1)}万`;
  return `${sign}${abs.toFixed(0)}元`;
}

function formatPct(val: number | null, withPlus = true): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const sign = withPlus && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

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

function pctColorClass(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return 'text-slate-500 dark:text-slate-400';
  if (val > 0.01) return 'text-rose-600 dark:text-rose-400';
  if (val < -0.01) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-700 dark:text-slate-300';
}

function cyclePhaseStyle(phase: string): string {
  if (phase === '主升共振期') return 'text-rose-700 dark:text-rose-400';
  if (phase === '启动发酵期') return 'text-amber-700 dark:text-amber-400';
  if (phase === '高位分歧期') return 'text-orange-700 dark:text-orange-400';
  if (phase === '退潮防核期') return 'text-emerald-700 dark:text-emerald-400';
  if (phase === '冰点试错期') return 'text-sky-700 dark:text-sky-400';
  return 'text-slate-500 dark:text-slate-400';
}

export const ShortTermRadarSubPanel: React.FC<ShortTermRadarSubPanelProps> = ({
  symbol,
  deepseekConfigured,
  deepseekModel: _deepseekModel,
  availableModels: _availableModels,
  llmProviders,
  onSelectSymbol,
  onInspectFactorDeepDive,
  onNavigateToTerminal,
  onOpenLeaderCycle,
}) => {
  const llmConfigured = resolveEffectiveLlmConfigured(llmProviders, deepseekConfigured);
  const [snapshot, setSnapshot] = useState<ShortTermRadarSnapshot | null>(null);
  const [forecasts, setForecasts] = useState<ShortTermAiForecastRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [roleTab, setRoleTab] = useState<ShortTermStockRole>('PRE_BREAKOUT');
  const [newsSentimentFilter, setNewsSentimentFilter] = useState<'ALL' | MarketNewsSentiment>('ALL');

  const [focusQuestion, setFocusQuestion] = useState<string>(SHORT_TERM_PRESETS[0].prompt);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>(
    llmProviders?.defaultThinkingEffort ?? 'high',
  );
  const [forecasting, setForecasting] = useState(false);
  const [livePipelineSteps, setLivePipelineSteps] = useState<ForecastPipelineStep[]>([]);
  const [liveManifest, setLiveManifest] = useState<ForecastEvidenceManifest | null>(null);
  const [liveElapsedMs, setLiveElapsedMs] = useState<number | null>(null);
  const [liveStatusDetail, setLiveStatusDetail] = useState<string | null>(null);
  const [promotingKey, setPromotingKey] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const loadRadar = useCallback(async (sym: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/intelligence/short-term-radar?symbol=${encodeURIComponent(sym)}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '加载短线情绪与龙头雷达失败');
      setSnapshot(data.snapshot ?? null);
      setForecasts(data.forecasts ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载短线雷达失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRadar(symbol);
  }, [symbol, loadRadar]);

  const handleSyncFullMarket = async () => {
    setSyncing(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch('/api/intelligence/short-term-radar/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '全市场行情与 7×24 快讯同步失败');
      setSnapshot(data.snapshot);
      if (Array.isArray(data.forecasts)) setForecasts(data.forecasts);
      const snap = data.snapshot as ShortTermRadarSnapshot;
      setNoticeMsg(
        `已完成全市场短线扫描（交易日 ${snap.tradeDate}，覆盖 ${snap.sentiment.universeCount} 只 A 股，筛选 ${snap.leaders.length} 只龙头、${snap.preBreakoutCandidates.length} 只先手潜伏候选，${snap.newsFlashes.length} 条 7×24 快讯）。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '全市场同步失败');
    } finally {
      setSyncing(false);
    }
  };

  const handleRunAiForecast = async () => {
    const q = focusQuestion.trim();
    if (!q) return;
    setForecasting(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setLiveManifest(null);
    setLiveElapsedMs(0);
    setLiveStatusDetail('建立实时推演流水线连接...');
    setLivePipelineSteps([
      {
        stepId: 'guard',
        title: '安全护栏与只读边界核验',
        status: 'RUNNING',
        summary: '检测提示词注入与越权交易指令，锁定只读预研边界',
        metrics: [],
        durationMs: null,
        completedAt: null,
      },
      {
        stepId: 'freshness',
        title: '信息新鲜度门禁与过期剔除',
        status: 'PENDING',
        summary: '自动过滤超过时效窗口的旧公告与事后盘面复盘，仅保留增量信号',
        metrics: [],
        durationMs: null,
        completedAt: null,
      },
      {
        stepId: 'features',
        title: '全市场量价·主线·先手特征提取',
        status: 'PENDING',
        summary: '提取全市场情绪周期、主线资金共振、龙虎榜与未涨停先手池',
        metrics: [],
        durationMs: null,
        completedAt: null,
      },
      {
        stepId: 'deepseek',
        title: '二阶预期差与先手路径推演',
        status: 'PENDING',
        summary: '调用 AI 模型（DeepSeek / MiniMax）推演比市场共识更早一步的先手预案与盲区',
        metrics: [],
        durationMs: null,
        completedAt: null,
      },
      {
        stepId: 'verify',
        title: '实盘价位锚定与结构化落盘',
        status: 'PENDING',
        summary: '用真实收盘价校准触发位/止损位/盈亏比并持久化至 SQLite',
        metrics: [],
        durationMs: null,
        completedAt: null,
      },
    ]);

    try {
      const res = await fetch('/api/intelligence/short-term-radar/ai-forecast-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          focusQuestion: q,
          requestedModel: selectedModel || 'default',
          thinkingEffort,
        }),
      });

      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(
          (errPayload as { error?: string }).error || 'AI 短线情绪与龙头预判执行失败',
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completedForecast: ShortTermAiForecastRecord | null = null;
      let streamError: string | null = null;

      const processFrame = (rawFrame: string) => {
        const lines = rawFrame.split(/\r?\n/);
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) return;
        const rawJson = dataLines.join('\n');
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(rawJson) as Record<string, unknown>;
        } catch {
          return;
        }

        if (eventName === 'progress') {
          if (Array.isArray(parsed.steps)) {
            setLivePipelineSteps(parsed.steps as ForecastPipelineStep[]);
          }
          if (parsed.manifest && typeof parsed.manifest === 'object') {
            setLiveManifest(parsed.manifest as ForecastEvidenceManifest);
          }
          if (typeof parsed.elapsedMs === 'number') {
            setLiveElapsedMs(parsed.elapsedMs);
          }
          if (typeof parsed.detail === 'string') {
            setLiveStatusDetail(parsed.detail);
          }
        } else if (eventName === 'complete') {
          if (parsed.forecast && typeof parsed.forecast === 'object') {
            completedForecast = parsed.forecast as ShortTermAiForecastRecord;
          }
        } else if (eventName === 'error') {
          streamError =
            typeof parsed.error === 'string'
              ? parsed.error
              : 'AI 短线情绪与龙头预判执行失败';
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          if (frame.trim()) processFrame(frame);
        }
      }
      if (buffer.trim()) {
        processFrame(buffer);
      }

      if (streamError) {
        throw new Error(streamError);
      }
      if (!completedForecast) {
        throw new Error('推演流意外中断，未收到完整结构化结果，请重试。');
      }

      setForecasts((prev) => [completedForecast!, ...prev]);
      setLivePipelineSteps([]);
      setLiveManifest(null);
      setLiveStatusDetail(null);
      setNoticeMsg(
        'AI 二阶预期差与短线先手推演已生成并落盘（已过滤过期与事后复盘，严格只读不含自动下单）。',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '短线预判生成失败');
    } finally {
      setForecasting(false);
    }
  };

  const handlePromotePick = async (forecastId: string, pickSymbol?: string) => {
    const key = `${forecastId}:${pickSymbol ?? 'main'}`;
    setPromotingKey(key);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/intelligence/short-term-radar/forecasts/${encodeURIComponent(forecastId)}/promote-thesis`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pickSymbol }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '沉淀短线先手假设失败');
      setForecasts((prev) =>
        prev.map((f) => (f.forecastId === forecastId ? (data.forecast as ShortTermAiForecastRecord) : f)),
      );
      setNoticeMsg(
        `已将 ${data.thesis.secName}（${data.thesis.symbol}）沉淀至「量化估值 → 机会假设」台账（${data.thesis.thesisId}），仅用于盘中跟踪与复核，不触碰下单。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '沉淀研究假设失败');
    } finally {
      setPromotingKey(null);
    }
  };

  const activeCandidates: ShortTermCandidateStock[] = useMemo(() => {
    if (!snapshot) return [];
    if (roleTab === 'MARKET_LEADER') return snapshot.leaders;
    if (roleTab === 'CAPACITY_CORE') return snapshot.capacityCores;
    return snapshot.preBreakoutCandidates;
  }, [snapshot, roleTab]);

  const filteredNews = useMemo(() => {
    const all = snapshot?.newsFlashes ?? [];
    if (newsSentimentFilter === 'ALL') return all;
    return all.filter((n) => n.sentiment === newsSentimentFilter);
  }, [snapshot, newsSentimentFilter]);

  const sentiment = snapshot?.sentiment;

  return (
    <div className="space-y-6">
      {/* Error & Notice Banners */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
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

      {snapshot && (
        <AiDeliberationStatusBar
          scope="SHORT_TERM_ROLES"
          job={snapshot.aiDeliberationJob}
          coverage={snapshot.aiDeliberatedCoverage}
          deepseekConfigured={deepseekConfigured}
          llmProviders={llmProviders}
          syncKey={snapshot.snapshotId}
          onCompleted={() => void loadRadar(symbol)}
        />
      )}

      {/* SECTION 1: Full-Market Short-Term Sentiment Cycle & Focus Stock Tactical Standing */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                全市场短线情绪周期与赚钱效应基本盘
              </h2>
              {snapshot && (
                <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  {snapshot.tradeDate} ·{' '}
                  {snapshot.dataScope === 'FULL_MARKET_TUSHARE'
                    ? `全市场 ${snapshot.sentiment.universeCount} 只 A 股实测`
                    : snapshot.dataScope === 'FULL_MARKET_EASTMONEY_PUBLIC'
                      ? `全市场公开实测 ${snapshot.sentiment.universeCount} 只 A 股`
                      : `本地缓存 ${snapshot.sentiment.universeCount} 只样本`}
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {snapshot?.coverageNote ??
                '结合全市场 5 日真实涨跌停梯队、封板率、昨涨停今溢价、两市放缩量与 7×24 实时快讯，先定情绪周期与仓位，再抓主线真龙与未涨停先手潜伏。'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenLeaderCycle && (
              <button
                type="button"
                data-testid="jump-to-leader-cycle-btn"
                onClick={onOpenLeaderCycle}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Flame className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                <span>龙头周期与新旧切换</span>
                <ArrowUpRight className="h-3 w-3 opacity-70" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              disabled={syncing || loading}
              onClick={() => void handleSyncFullMarket()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncing ? '全市场 5 日行情与快讯同步中...' : '同步全市场行情与快讯'}</span>
            </button>
          </div>
        </div>

        {/* 6-Column Hairline Sentiment KPI Matrix */}
        {loading && !snapshot ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500">
            正在读取短线情绪周期与龙头梯队...
          </div>
        ) : sentiment ? (
          <>
            <div className="grid grid-cols-2 gap-px bg-slate-200 sm:grid-cols-3 lg:grid-cols-6 dark:bg-slate-800">
              <div className="bg-white px-4 py-3.5 dark:bg-slate-900">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">短线情绪周期</div>
                <div
                  className={`mt-1 text-sm font-semibold ${cyclePhaseStyle(sentiment.cyclePhase)}`}
                >
                  {sentiment.cyclePhase}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  温度 {sentiment.sentimentScore !== null ? `${sentiment.sentimentScore}/100` : '—'}
                </div>
              </div>

              <div className="bg-white px-4 py-3.5 dark:bg-slate-900">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">涨停 / 跌停家数</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                  <span className="text-rose-600 dark:text-rose-400">{sentiment.limitUpCount}</span>
                  <span className="mx-1 text-slate-400">/</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {sentiment.limitDownCount}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  20cm 涨停 {sentiment.chinextStarLimitUpCount} 家
                </div>
              </div>

              <div className="bg-white px-4 py-3.5 dark:bg-slate-900">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">封板率 / 炸板</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {sentiment.sealRatePct !== null ? `${sentiment.sealRatePct.toFixed(1)}%` : '—'}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  炸板 {sentiment.brokenLimitUpCount} 家
                </div>
              </div>

              <div className="bg-white px-4 py-3.5 dark:bg-slate-900">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">连板高度 / 晋级率</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {sentiment.maxConsecutiveBoards} 连板
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  晋级率 {sentiment.promotionRatePct !== null ? `${sentiment.promotionRatePct.toFixed(1)}%` : '—'}
                </div>
              </div>

              <div className="bg-white px-4 py-3.5 dark:bg-slate-900">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">昨涨停今日溢价</div>
                <div
                  className={`mt-1 font-mono text-sm font-semibold tabular-nums ${pctColorClass(sentiment.prevLimitUpAvgNextDayPct)}`}
                >
                  {formatPct(sentiment.prevLimitUpAvgNextDayPct)}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  上涨占比 {sentiment.advanceRatioPct !== null ? `${sentiment.advanceRatioPct.toFixed(1)}%` : '—'}
                </div>
              </div>

              <div className="bg-white px-4 py-3.5 dark:bg-slate-900">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">两市成交额</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatCnyCompact(sentiment.totalTurnoverCny)}
                </div>
                <div
                  className={`mt-0.5 font-mono text-[11px] tabular-nums ${pctColorClass(sentiment.turnoverDeltaPct)}`}
                >
                  较前日 {formatPct(sentiment.turnoverDeltaPct)}
                </div>
              </div>
            </div>

            {/* Modernized Dual-Feedback Strip (追涨环 O-1 · 抄底环 O-2 · P05 尾端收敛 · 2026 实情校准) */}
            {(sentiment.prevTop20NextDayAvgPct !== undefined ||
              sentiment.prevBottom20StabilizeRatePct !== undefined ||
              sentiment.tailDropP05Pct !== undefined ||
              sentiment.modernDisciplineNote) && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-slate-200 bg-slate-50/70 px-5 py-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/40">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  双环反馈（2026 校准）
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  追涨环(昨涨Top20今均){' '}
                  <strong
                    className={`font-mono font-semibold tabular-nums ${pctColorClass(sentiment.prevTop20NextDayAvgPct ?? null)}`}
                  >
                    {formatPct(sentiment.prevTop20NextDayAvgPct ?? null)}
                  </strong>
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  抄底环(昨领跌企稳率){' '}
                  <strong className="font-mono font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                    {sentiment.prevBottom20StabilizeRatePct !== null &&
                    sentiment.prevBottom20StabilizeRatePct !== undefined
                      ? `${sentiment.prevBottom20StabilizeRatePct.toFixed(0)}%`
                      : '—'}
                  </strong>
                  {sentiment.prevBottom20NextDayAvgPct !== null &&
                    sentiment.prevBottom20NextDayAvgPct !== undefined && (
                      <span
                        className={`ml-1 font-mono tabular-nums ${pctColorClass(sentiment.prevBottom20NextDayAvgPct)}`}
                      >
                        ({formatPct(sentiment.prevBottom20NextDayAvgPct)})
                      </span>
                    )}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  P05 尾端跌幅{' '}
                  <strong
                    className={`font-mono font-semibold tabular-nums ${pctColorClass(sentiment.tailDropP05Pct ?? null)}`}
                  >
                    {formatPct(sentiment.tailDropP05Pct ?? null)}
                  </strong>
                </span>
                {sentiment.modernDisciplineNote && (
                  <span className="min-w-0 text-slate-600 dark:text-slate-400">
                    · {sentiment.modernDisciplineNote}
                  </span>
                )}
              </div>
            )}

            {/* Posture + Board Ladder + Focus Stock Diagnosis */}
            <div className="grid grid-cols-1 gap-5 border-t border-slate-200 px-5 py-4 lg:grid-cols-12 dark:border-slate-800">
              <div className="space-y-2 lg:col-span-6">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  周期判据与仓位纪律
                </div>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {sentiment.positionPosture}
                </p>
                <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {sentiment.cycleRationale}
                </p>
                {sentiment.consecutiveBoardLadder.length > 0 && (
                  <div className="pt-1 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="font-medium text-slate-800 dark:text-slate-200">连板梯队：</span>
                    {sentiment.consecutiveBoardLadder.map((tier, idx) => (
                      <span key={tier.boards} className="font-mono">
                        {idx > 0 ? ' · ' : ''}
                        {tier.boards}板({tier.count}家: {tier.samples.join('、')})
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 border-t border-slate-100 pt-3 lg:col-span-6 lg:border-t-0 lg:border-l lg:pl-5 lg:pt-0 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    当前聚焦标的短线身位 ·{' '}
                    {snapshot.focusStockDiagnosis
                      ? `${snapshot.focusStockDiagnosis.name}（${snapshot.focusStockDiagnosis.symbol}）`
                      : symbol}
                  </span>
                  {snapshot.focusStockDiagnosis && (
                    <span className="font-mono text-[11px] font-medium text-sky-700 dark:text-sky-400">
                      {snapshot.focusStockDiagnosis.tacticalRole}
                    </span>
                  )}
                </div>
                {snapshot.focusStockDiagnosis ? (
                  <>
                    <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                      {snapshot.focusStockDiagnosis.sectorStanding}
                    </p>
                    <p className="font-mono text-[11px] leading-relaxed text-slate-600 tabular-nums dark:text-slate-400">
                      {snapshot.focusStockDiagnosis.priceActionSummary}
                    </p>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      <span className="font-medium text-slate-800 dark:text-slate-200">盯盘观察：</span>
                      {snapshot.focusStockDiagnosis.actionableObservation}
                    </p>
                    {snapshot.focusStockDiagnosis.riskAlert && (
                      <p className="text-[11px] text-rose-700 dark:text-rose-400">
                        风险提示：{snapshot.focusStockDiagnosis.riskAlert}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    点击「同步全市场行情与快讯」后即可定位当前标的在板块中的身位与量价强弱。
                  </p>
                )}
              </div>
            </div>
          </>
        ) : null}
      </section>

      {/* SECTION 1.5: Visual Analytics Board (Sentiment Gauge + Mainline Bars + Pre-Breakout Quadrant Map) */}
      {snapshot && (
        <RadarVisualAnalyticsStrip
          snapshot={snapshot}
          onSelectSymbol={onSelectSymbol}
          onInspectFactorDeepDive={onInspectFactorDeepDive}
          onNavigateToTerminal={onNavigateToTerminal}
        />
      )}

      {/* SECTION 2: Mainline Sector Resonance + 3-Role Leader & Pre-Breakout Scanner */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left 5 cols: Top Mainline Sectors Table */}
        <section className="rounded-lg border border-slate-200 bg-white xl:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                主线题材板块资金共振排行
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                按涨停家数、上涨一致性、3 日动量与成交额放大综合排序
              </p>
            </div>
            <Flame className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>

          {!snapshot || snapshot.mainlineSectors.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              暂无主线板块统计，请点击上方「同步全市场行情与快讯」。
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-4 py-2.5 font-medium">行业主线</th>
                    <th className="px-2 py-2.5 text-right font-medium">涨停/占比</th>
                    <th className="px-2 py-2.5 text-right font-medium">均涨 / 3日</th>
                    <th className="px-2 py-2.5 text-right font-medium">成交额</th>
                    <th className="px-4 py-2.5 text-right font-medium">板块龙一</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {snapshot.mainlineSectors.map((sec, idx) => (
                    <tr
                      key={sec.industry}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {sec.industry}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                          {sec.statusTag} · 共振 {sec.resonanceScore}
                          {sec.matchedNewsCount > 0 ? ` · 快讯 ${sec.matchedNewsCount}` : ''}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        <div className="font-semibold text-rose-600 dark:text-rose-400">
                          {sec.limitUpCount} 停
                        </div>
                        <div className="text-[10px] text-slate-500">
                          涨 {sec.advancingPct.toFixed(0)}%
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        <div className={pctColorClass(sec.avgPctChg)}>
                          {formatPct(sec.avgPctChg)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          3日 {formatPct(sec.threeDayAvgPctChg)}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        <div>{formatCnyCompact(sec.totalTurnoverCny)}</div>
                        <div className={`text-[10px] ${pctColorClass(sec.turnoverDeltaPct)}`}>
                          {formatPct(sec.turnoverDeltaPct)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {sec.topLeaderSymbol ? (
                          <button
                            type="button"
                            onClick={() => onSelectSymbol(sec.topLeaderSymbol!)}
                            className="inline-flex flex-col items-end text-right hover:underline"
                          >
                            <span className="font-medium text-sky-700 dark:text-sky-400">
                              {sec.topLeaderName}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">
                              {sec.topLeaderSymbol.slice(0, 6)}
                              {sec.topLeaderBoards >= 2 ? ` · ${sec.topLeaderBoards}连板` : ''}
                            </span>
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right 7 cols: 3-Role Leader / Capacity Core / Pre-Breakout Scanner */}
        <section className="rounded-lg border border-slate-200 bg-white xl:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                龙头梯队识别与「未涨停先手潜伏」候选池
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                基于真实量价、换手、收盘承接与主线共振筛选；先手池严禁包含一字板或长上影骗炮
              </p>
            </div>

            <div className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 shrink-0 dark:border-slate-700 dark:bg-slate-950">
              {[
                {
                  id: 'PRE_BREAKOUT' as const,
                  label: `先手潜伏 (${snapshot?.preBreakoutCandidates.length ?? 0})`,
                },
                {
                  id: 'MARKET_LEADER' as const,
                  label: `真龙梯队 (${snapshot?.leaders.length ?? 0})`,
                },
                {
                  id: 'CAPACITY_CORE' as const,
                  label: `趋势中军 (${snapshot?.capacityCores.length ?? 0})`,
                },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRoleTab(t.id)}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    roleTab === t.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {activeCandidates.length === 0 ? (
              <div className="px-5 py-12 text-center text-xs text-slate-500">
                当前分组暂无满足严格真实量价条件的标的；可切换分组或点击上方「同步全市场行情与快讯」。
              </div>
            ) : (
              activeCandidates.map((item) => (
                <div key={`${item.role}-${item.symbol}`} className="px-5 py-3.5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.name}
                        </span>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          {item.symbol}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          · {item.industry}
                        </span>
                        <StockRoleDeliberationBadge
                          verdict={item.aiRoleVerdict}
                          quantPreScreenRole={item.roleLabel}
                        />
                        <span className="font-mono text-[11px] font-semibold text-sky-700 tabular-nums dark:text-sky-400">
                          初筛分 {item.compositeScore}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          ¥{item.close.toFixed(2)}
                        </span>
                        <span className={`font-semibold ${pctColorClass(item.pctChg)}`}>
                          当日 {formatPct(item.pctChg)}
                        </span>
                        <span className={pctColorClass(item.fiveDayPctChg)}>
                          5日 {formatPct(item.fiveDayPctChg)}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          成交 {formatCnyCompact(item.turnoverCny)}
                        </span>
                        {item.volExpansionRatio !== null && (
                          <span className="text-slate-600 dark:text-slate-300">
                            放量 {item.volExpansionRatio.toFixed(2)}x
                          </span>
                        )}
                        {item.turnoverRatePct !== null && (
                          <span className="text-slate-600 dark:text-slate-300">
                            换手 {item.turnoverRatePct.toFixed(1)}%
                          </span>
                        )}
                        <span className="text-slate-500 dark:text-slate-400">
                          收盘强度 {Math.round(item.closePositionInRange * 100)}%
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onNavigateToTerminal && (
                        <button
                          type="button"
                          onClick={() => onNavigateToTerminal(item.symbol)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <LineChart className="h-3 w-3" aria-hidden="true" />
                          <span>看 K 线</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onInspectFactorDeepDive(item.symbol)}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        <span>财报因子</span>
                      </button>
                    </div>
                  </div>

                  {/* Anticipation Signals & Next-Day Trigger */}
                  <div className="mt-2 space-y-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    <div>
                      <span className="font-medium text-slate-800 dark:text-slate-200">信号依据：</span>
                      {item.anticipationSignals.join('；')}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5">
                      <span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">次日触发：</span>
                        {item.nextDayWatchTrigger}
                      </span>
                      <span className="font-mono text-rose-700 tabular-nums dark:text-rose-400">
                        T+1 失效参考 ¥{item.invalidationPriceCny.toFixed(2)}
                      </span>
                    </div>
                    {item.riskWarning && (
                      <div className="text-amber-700 dark:text-amber-400">
                        警示：{item.riskWarning}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* SECTION 3: 7x24 Live Market Flash News + DeepSeek Short-Term Anticipation Engine */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left 4 cols (sticky on desktop): 7x24 Real-Time Market Flash News & Hot Themes */}
        <section className="rounded-lg border border-slate-200 bg-white xl:sticky xl:top-20 xl:col-span-4 xl:self-start dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Newspaper className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                7×24 全市场实时快讯与事件情绪
              </h2>
            </div>

            <div className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 shrink-0 dark:border-slate-700 dark:bg-slate-950">
              {[
                { id: 'ALL' as const, label: '全部' },
                { id: 'POSITIVE' as const, label: '催化' },
                { id: 'NEGATIVE' as const, label: '警报' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setNewsSentimentFilter(f.id)}
                  className={`whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    newsSentimentFilter === f.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Hot Themes Summary Strip */}
          {snapshot && snapshot.hotThemes.length > 0 && (
            <div className="border-b border-slate-100 px-5 py-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300">
              <span className="font-medium text-slate-800 dark:text-slate-200">高频题材脉搏：</span>
              {snapshot.hotThemes.map((th, idx) => (
                <span key={th.theme} className="font-mono">
                  {idx > 0 ? ' · ' : ''}
                  {th.theme}({th.newsCount})
                </span>
              ))}
            </div>
          )}

          <div className="max-h-[620px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {filteredNews.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-500">
                暂无实时快讯，点击上方「同步全市场行情与快讯」立即拉取东方财富与新浪 7×24 快讯。
              </div>
            ) : (
              filteredNews.map((item, idx) => (
                <div key={`${item.newsId}-${idx}`} className="space-y-1 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                    <span>{item.publishedAt}</span>
                    <span>·</span>
                    <span>{item.source === 'EASTMONEY_7X24' ? '东方财富7×24' : '新浪财经7×24'}</span>
                    <span>·</span>
                    <span
                      className={
                        item.sentiment === 'POSITIVE'
                          ? 'font-semibold text-rose-600 dark:text-rose-400'
                          : item.sentiment === 'NEGATIVE'
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }
                    >
                      {item.sentiment === 'POSITIVE'
                        ? '偏多催化'
                        : item.sentiment === 'NEGATIVE'
                          ? '风险警报'
                          : '中性资讯'}
                    </span>
                    {item.matchedThemes.length > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-sky-700 dark:text-sky-400">
                          {item.matchedThemes.join('/')}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-xs font-medium leading-snug text-slate-900 dark:text-slate-100">
                    {item.title}
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.summary}
                  </p>
                  {item.relatedSymbols.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 font-mono text-[10px]">
                      <span className="text-slate-400">关联代码：</span>
                      {item.relatedSymbols.map((rel) => (
                        <button
                          key={rel}
                          type="button"
                          onClick={() => onSelectSymbol(rel)}
                          className="text-sky-700 hover:underline dark:text-sky-400"
                        >
                          {rel}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        {/* Right 8 cols: Multi-Provider Short-Term Anticipation & Pre-Breakout Strategist */}
        <section className="rounded-lg border border-slate-200 bg-white xl:col-span-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Radar className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  AI 短线情绪·龙头·提前预判推演引擎（DeepSeek · MiniMax）
                </h2>
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                融合全市场 5 日量价、连板梯队、主线资金共振、7×24 实时快讯与个股走势，用通俗清晰的因果中文推演次日先手潜伏与防接盘纪律；严格只读，绝不自动下单。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <LlmModelSelect
                ariaLabel="选择短线推演模型"
                value={selectedModel}
                llmProviders={llmProviders}
                allowAutoOption
                autoOptionLabel={`自动路由：${llmProviders?.defaultComplexModel ?? 'deepseek-v4-pro'} (推荐)`}
                disabled={forecasting}
                onChange={setSelectedModel}
              />
              <ThinkingEffortSelect
                ariaLabel="选择短线推演思考度"
                value={thinkingEffort}
                disabled={forecasting}
                onChange={setThinkingEffort}
              />
            </div>
          </div>

          {/* Preset Prompts + Input Form */}
          <div className="space-y-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">实战推演指令：</span>
              {SHORT_TERM_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={forecasting}
                  onClick={() => setFocusQuestion(p.prompt)}
                  className="whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleRunAiForecast();
              }}
              className="space-y-2.5"
            >
              <label htmlFor="short-term-forecast-input" className="sr-only">
                输入短线情绪、龙头识别与先手预判问题
              </label>
              <textarea
                id="short-term-forecast-input"
                rows={3}
                value={focusQuestion}
                onChange={(e) => setFocusQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !forecasting) {
                    e.preventDefault();
                    void handleRunAiForecast();
                  }
                }}
                placeholder="输入你的短线推演重点（例如：结合当前主线与 7×24 快讯，提前预判明日具备放量突破潜力的龙二/补涨标的及防接盘风险）..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {llmConfigured
                    ? 'AI 推理引擎已就绪 · 仅限条件化先手观察计划（严禁自动下单）'
                    : buildMissingApiKeyNotice(llmProviders) ||
                      '未配置服务端 DEEPSEEK_API_KEY 或 MINIMAX_API_KEY（提交后将如实报错，绝不虚构预判）'}
                </span>
                <button
                  type="submit"
                  disabled={forecasting || !focusQuestion.trim()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{forecasting ? 'AI 融合情绪与量价推演中...' : '生成 AI 短线预判'}</span>
                </button>
              </div>
            </form>

            {/* Live SSE Execution Pipeline + Live Freshness Audit Preview */}
            {(forecasting || livePipelineSteps.some((s) => s.status === 'BLOCKED')) && (
              <div className="space-y-3 pt-1">
                <ForecastPipelineStepper
                  steps={livePipelineSteps}
                  liveRunning={forecasting}
                  elapsedMs={liveElapsedMs}
                  statusDetail={liveStatusDetail}
                />
                {liveManifest && (
                  <EvidenceAuditPanel
                    manifest={liveManifest}
                    defaultOpen={true}
                    onSelectSymbol={onSelectSymbol}
                  />
                )}
              </div>
            )}
          </div>

          {/* Persisted Forecasts Stream */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {forecasts.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  尚未生成短线情绪与龙头先手预判
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  建议先点击顶部「同步全市场行情与快讯」，再点击「生成 AI 短线预判」实时查看 5 阶段流水线、新鲜度门禁过滤与通俗因果研判结果。
                </p>
              </div>
            ) : (
              forecasts.map((fc, fcIdx) => (
                <article key={fc.forecastId} className="space-y-4 px-5 py-5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        <span className="font-semibold text-sky-700 dark:text-sky-400">
                          短线龙头与情绪先手预判
                        </span>
                        <span>·</span>
                        <span>基准交易日 {fc.tradeDate}</span>
                        <span>·</span>
                        <span>
                          {formatProviderBadgeLabel(fc.providerUsed, fc.modelUsed)} · {fc.modelUsed ?? 'DeepSeek'}
                        </span>
                        {fc.thinkingEffort && (
                          <>
                            <span>·</span>
                            <span>{formatThinkingEffortLabel(fc.thinkingEffort)}</span>
                          </>
                        )}
                        {fc.tokenUsage && (
                          <>
                            <span>·</span>
                            <span>{fc.tokenUsage.totalTokens.toLocaleString()} tokens</span>
                          </>
                        )}
                        <span>·</span>
                        <span>{formatShanghaiTime(fc.createdAt)}</span>
                      </div>
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        推演指令：{fc.focusQuestion}
                      </h3>
                    </div>

                    <div className="shrink-0">
                      {fc.linkedThesisId ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>已沉淀 {fc.linkedThesisId}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={promotingKey === `${fc.forecastId}:main`}
                          onClick={() => void handlePromotePick(fc.forecastId)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {promotingKey === `${fc.forecastId}:main` ? '沉淀中...' : '沉淀为研究假设'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Persisted 5-Stage Pipeline Trace + Evidence Audit Manifest */}
                  {fc.pipelineSteps && fc.pipelineSteps.length > 0 && (
                    <ForecastPipelineStepper steps={fc.pipelineSteps} compact={true} />
                  )}

                  {fc.evidenceManifest && (
                    <EvidenceAuditPanel
                      manifest={fc.evidenceManifest}
                      defaultOpen={fcIdx === 0}
                      onSelectSymbol={onSelectSymbol}
                    />
                  )}

                  {/* 4-Quadrant Tactical Summary */}
                  <div className="grid grid-cols-1 gap-x-6 gap-y-3 border-y border-slate-100 py-3 sm:grid-cols-2 dark:border-slate-800">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">情绪周期定调</div>
                      <div className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                        <SafeInlineMarkdown text={fc.sentimentVerdict} />
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">短线仓位与 T+1 纪律</div>
                      <div className="mt-0.5 text-xs text-slate-800 dark:text-slate-200">
                        <SafeInlineMarkdown text={fc.positionDiscipline} />
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">主线与事件催化共振</div>
                      <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                        <SafeInlineMarkdown text={fc.mainlineSummary} />
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">真龙与中军梯队评估</div>
                      <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                        <SafeInlineMarkdown text={fc.leaderTierAssessment} />
                      </div>
                    </div>
                  </div>

                  {/* Second-Order Transmission Chains ("比竞争者多走一步") */}
                  {fc.secondOrderChains && fc.secondOrderChains.length > 0 && (
                    <SecondOrderEdgeBoard
                      chains={fc.secondOrderChains}
                      onSelectSymbol={onSelectSymbol}
                    />
                  )}

                  {/* Anticipation Picks List */}
                  {fc.anticipationPicks.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <TrendingUp className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                        <span>AI 筛选先手潜伏与重点观察标的（条件触发，非自动买单）</span>
                      </div>
                      <div className="divide-y divide-slate-100 border-y border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                        {fc.anticipationPicks.map((pick, idx) => (
                          <div key={`${pick.symbol}-${idx}`} className="space-y-1 py-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-baseline gap-x-2">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {pick.name}
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {pick.symbol}
                                </span>
                                <span className="text-[11px] font-medium text-sky-700 dark:text-sky-400">
                                  · {pick.role}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {onNavigateToTerminal && /^[03689]\d{5}\.(SH|SZ|BJ)$/.test(pick.symbol) && (
                                  <button
                                    type="button"
                                    onClick={() => onNavigateToTerminal(pick.symbol)}
                                    className="font-mono text-[11px] text-sky-700 hover:underline dark:text-sky-400"
                                  >
                                    看 K 线
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={promotingKey === `${fc.forecastId}:${pick.symbol}`}
                                  onClick={() => void handlePromotePick(fc.forecastId, pick.symbol)}
                                  className="font-mono text-[11px] text-slate-600 hover:text-slate-900 hover:underline dark:text-slate-300 dark:hover:text-white"
                                >
                                  沉淀假设
                                </button>
                              </div>
                            </div>
                            <PickTacticalRuler pick={pick} />
                            <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                              <span className="font-medium text-slate-800 dark:text-slate-200">预判逻辑：</span>
                              <SafeInlineMarkdown text={pick.anticipationThesis} />
                            </p>
                            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                              <span className="font-medium text-emerald-700 dark:text-emerald-400">早盘观察触发：</span>
                              <SafeInlineMarkdown text={pick.entryObservationTrigger} />
                            </p>
                            <p className="text-[11px] leading-relaxed text-rose-700 dark:text-rose-400">
                              <span className="font-medium">T+1 失效止损：</span>
                              <SafeInlineMarkdown text={pick.invalidationStopRule} />
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Contrarian Anti-Bagholding Warnings */}
                  {fc.contrarianTraps.length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-rose-200/70 bg-rose-50/40 px-4 py-3 dark:border-rose-900/50 dark:bg-rose-950/20">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>独立反方泼冷水与防接盘陷阱</span>
                      </div>
                      <ul className="space-y-1.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                        {fc.contrarianTraps.map((trap, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-0.5 shrink-0 text-rose-500/80" aria-hidden="true">
                              ·
                            </span>
                            <span className="min-w-0 flex-1">
                              <SafeInlineMarkdown text={trap} />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <LlmReasoningSummaryBox
                    reasoningSummary={fc.reasoningSummary}
                    providerUsed={fc.providerUsed}
                    modelUsed={fc.modelUsed}
                    thinkingEffort={fc.thinkingEffort}
                  />

                  {/* Full Safe GFM Markdown Playbook */}
                  {fc.answerMarkdown.trim() && (
                    <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                        AI 完整短线推演与次日盯盘预案（通俗因果详解）
                      </div>
                      <SafeMarkdownProse content={fc.answerMarkdown} />
                    </div>
                  )}

                  {/* Collapsible Epistemic 6-Part Disclosure */}
                  {fc.epistemicBreakdown && (
                    <details className="border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                      <summary className="cursor-pointer select-none font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200">
                        展开分层认知证据拆解（事实 / 计算 / 假设 / 推断 / 未知缺口 / 失效条件）
                      </summary>
                      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                        {[
                          { title: '已核验盘面与快讯事实', items: fc.epistemicBreakdown.facts },
                          { title: '量价与情绪数值推导', items: fc.epistemicBreakdown.calculations },
                          { title: '短线延续前提假设', items: fc.epistemicBreakdown.assumptions },
                          { title: '前瞻性演判推断', items: fc.epistemicBreakdown.inferences },
                          { title: '未知与盘前缺口', items: fc.epistemicBreakdown.unknowns },
                          { title: '逻辑证伪失效条件', items: fc.epistemicBreakdown.invalidationConditions },
                        ].map((sec) => (
                          <div key={sec.title} className="space-y-1">
                            <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                              {sec.title}
                            </div>
                            <ul className="space-y-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                              {sec.items.map((line, i) => (
                                <li key={i} className="flex items-start gap-1.5">
                                  <span className="shrink-0 text-slate-400" aria-hidden="true">·</span>
                                  <span className="min-w-0 flex-1">
                                    <SafeInlineMarkdown text={line} />
                                  </span>
                                </li>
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
    </div>
  );
};
