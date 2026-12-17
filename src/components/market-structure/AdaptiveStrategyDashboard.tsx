import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Gauge,
  Layers,
  Scale,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  MarketSectorAiAnalysisRecord,
  MarketSectorStructureSnapshot,
  SectorStructureItem,
  SectorTierLevel,
} from '../../domain/types';
import { computeDualFeedbackCoordinates } from '../../core/marketSectorVisuals';

function formatSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function feedbackTone(state: string): string {
  if (state === '赚钱效应扩散' || state === '超跌止跌企稳') {
    return 'text-rose-700 dark:text-rose-400';
  }
  if (state === '温和正溢价' || state === '弱势震荡消化') {
    return 'text-amber-700 dark:text-amber-400';
  }
  if (state === '追涨亏钱效应' || state === '抄底亏钱·警惕补跌' || state === '无抵抗崩溃') {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  return 'text-slate-500 dark:text-slate-400';
}

function stageTone(stage: string): string {
  if (stage === '主升共振进攻期') return 'text-rose-700 dark:text-rose-400';
  if (stage === '弱势末段·收敛转强') return 'text-sky-700 dark:text-sky-400';
  if (stage === '弱势初段·防补跌' || stage === '弱势中段·恐慌崩溃') {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  return 'text-amber-700 dark:text-amber-400';
}

const PHASE_QUADRANTS = [
  {
    id: 'ICE_CLEARANCE' as const,
    short: '恐慌出清 · 试错区',
    rule: '昨跌停/领跌股开始止跌企稳但追高仍无溢价：严禁追板，仅可结合 AI 排雷小仓位观察前期主线人气超跌反抽。',
    tone: 'text-sky-700 dark:text-sky-400',
  },
  {
    id: 'RESONANCE_ATTACK' as const,
    short: '双环正反馈 · 主升区',
    rule: '追涨正溢价与抄底止跌共振：可围绕换手真龙与主流容量趋势核心顺势博弈，依然严守一字通道慎追与单票风控上限。',
    tone: 'text-rose-700 dark:text-rose-400',
  },
  {
    id: 'CATCH_DOWN_RISK' as const,
    short: '双杀退潮 · 防守区',
    rule: '追高亏钱且弱势股继续新低（R-O4 高危）：强势股随时面临补跌传导，优先收缩总仓位、空仓等待恐慌出清。',
    tone: 'text-emerald-700 dark:text-emerald-400',
  },
  {
    id: 'CHOPPY_DIVERGENCE' as const,
    short: '抱团分化 · 防补跌区',
    rule: '前排仍有局部溢价但后排亏钱效应扩大：切忌追高杂毛与后排跟风，防范高位核按钮与高低切换。',
    tone: 'text-amber-700 dark:text-amber-400',
  },
];

export interface AdaptiveStrategyDashboardProps {
  snapshot: MarketSectorStructureSnapshot;
  latestAiAnalysis?: MarketSectorAiAnalysisRecord | null;
  onSelectSector: (industry: string) => void;
  onOpenAiDiagnosis?: () => void;
}

export const AdaptiveStrategyDashboard: React.FC<AdaptiveStrategyDashboardProps> = ({
  snapshot,
  latestAiAnalysis,
  onSelectSector,
  onOpenAiDiagnosis,
}) => {
  const [showAdaptations, setShowAdaptations] = useState(false);

  const df = snapshot.dualFeedback;
  const strategy = snapshot.adaptiveStrategy;

  const phasePoint = useMemo(
    () => (df ? computeDualFeedbackCoordinates(df) : null),
    [df],
  );
  const [inspectQuadrantId, setInspectQuadrantId] = useState<
    'RESONANCE_ATTACK' | 'CHOPPY_DIVERGENCE' | 'CATCH_DOWN_RISK' | 'ICE_CLEARANCE' | null
  >(null);

  const tierGroups = useMemo(() => {
    const groups: Record<SectorTierLevel, SectorStructureItem[]> = {
      主流: [],
      次主流: [],
      支流: [],
      非主流: [],
      退潮观察: [],
    };
    for (const sec of snapshot.allSectors) {
      const t = sec.aiDeliberation?.aiTierLevel ?? sec.tierLevel ?? '非主流';
      groups[t].push(sec);
    }
    // Sort AI-deliberated sectors to the front within each tier
    for (const key of Object.keys(groups) as SectorTierLevel[]) {
      groups[key].sort((a, b) => {
        const aAi = a.aiDeliberation ? 1 : 0;
        const bAi = b.aiDeliberation ? 1 : 0;
        if (bAi !== aAi) return bAi - aAi;
        return Math.abs(b.avgPctChg) - Math.abs(a.avgPctChg);
      });
    }
    return groups;
  }, [snapshot.allSectors]);

  const deliberatedSectorCount = useMemo(
    () => snapshot.allSectors.filter((s) => Boolean(s.aiDeliberation)).length,
    [snapshot.allSectors],
  );

  if (!df || !strategy || !phasePoint) {
    return null;
  }

  const activeQuadrantId =
    inspectQuadrantId ??
    (phasePoint.quadrantId !== 'INSUFFICIENT_DATA' ? phasePoint.quadrantId : 'CHOPPY_DIVERGENCE');
  const activeQuadrantInfo =
    PHASE_QUADRANTS.find((q) => q.id === activeQuadrantId) ?? PHASE_QUADRANTS[0];

  const edgePct = strategy.objectiveEdgePct ?? 0;
  const [posMin, posMax] = strategy.suggestedPositionBandPct;

  // Map normalized coordinates to SVG plot box (x: 34..310, y: 128..18) only when live coordinates exist
  const dotX =
    phasePoint.hasLiveCoordinates && phasePoint.xNormalized !== null
      ? 34 + (phasePoint.xNormalized / 100) * 276
      : null;
  const dotY =
    phasePoint.hasLiveCoordinates && phasePoint.yNormalized !== null
      ? 128 - (phasePoint.yNormalized / 100) * 110
      : null;
  // Threshold lines: chasingPct = +0.5% -> xNorm = 50%; stabilizePct = 55% -> yNorm = 55%
  const midX = 34 + 0.5 * 276;
  const midY = 128 - 0.55 * 110;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      {/* Header Row: Explicit Objective Baseline vs AI Deep Diagnosis */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="min-w-[260px] flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Gauge className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>双环量价客观观测基线</span>
            </div>
            <span className={`text-xs font-bold ${stageTone(strategy.stage)}`}>
              {strategy.stage}
            </span>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              纯统计规则校准 · 深度研判请结合 DeepSeek / MiniMax AI 图谱
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {strategy.stageSummary}
          </p>
        </div>

        {/* Compact Risk-Capped Position & AI Jump */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="grid shrink-0 grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-right dark:border-slate-800 dark:bg-slate-950/50">
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">量价客观读数</div>
              <div className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {strategy.objectiveEdgePct !== null ? `${edgePct}/100` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">规则仓位带</div>
              <div className="font-mono text-sm font-bold text-sky-700 tabular-nums dark:text-sky-400">
                {posMin}–{posMax}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">单票上限</div>
              <div className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                ≤{strategy.singleStockCapPct}%
              </div>
            </div>
          </div>

          {onOpenAiDiagnosis && (
            <button
              type="button"
              onClick={onOpenAiDiagnosis}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {latestAiAnalysis?.visualBoard ? '查看 AI 研判图谱' : '发起 AI 深度研判'}
              </span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Strong-Stock Catch-Down Risk Alert (R-O4) */}
      {df.strongStockCatchDownRisk && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/25 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          <div>
            <span className="font-semibold">高位补跌传导预警（昨日领跌今日续跌）：</span>
            昨日领跌品种未能止跌企稳（抄底承接偏弱「{df.dipBuyingLoopState}」），历史统计显示弱势品种继续新低时，高位强势股补跌概率显著上升，需优先执行「看大盘天气先减仓」。
          </div>
        </div>
      )}

      {/* Interactive 2D Dual-Feedback Phase Map */}
      <div
        data-testid="dual-feedback-phase-map"
        className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/35 p-3 dark:border-slate-800 dark:bg-slate-950/35 lg:grid-cols-12"
      >
        <div className="lg:col-span-6">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
              <Compass className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>双环情绪二维周期坐标图</span>
            </span>
            <span className="font-mono text-[10px] text-slate-500 tabular-nums">
              {phasePoint.hasLiveCoordinates
                ? `今日坐标：追涨 ${formatSignedPct(phasePoint.chasingPct, 1)} / 止跌 ${phasePoint.stabilizePct?.toFixed(0) ?? '—'}%`
                : '今日坐标：缺前一日历史（暂不落点）'}
            </span>
          </div>

          <svg
            viewBox="0 0 330 148"
            className="h-36 w-full"
            role="img"
            aria-label="追涨环溢价与抄底环止跌率二维情绪周期象限图"
          >
            {/* 4 interactive quadrant backgrounds */}
            <rect
              x={34}
              y={18}
              width={midX - 34}
              height={midY - 18}
              onMouseEnter={() => setInspectQuadrantId('ICE_CLEARANCE')}
              onClick={() => setInspectQuadrantId('ICE_CLEARANCE')}
              className={`cursor-pointer transition-opacity ${
                activeQuadrantId === 'ICE_CLEARANCE'
                  ? 'fill-sky-100/80 dark:fill-sky-950/45'
                  : 'fill-sky-50/40 dark:fill-sky-950/15'
              }`}
            />
            <rect
              x={midX}
              y={18}
              width={310 - midX}
              height={midY - 18}
              onMouseEnter={() => setInspectQuadrantId('RESONANCE_ATTACK')}
              onClick={() => setInspectQuadrantId('RESONANCE_ATTACK')}
              className={`cursor-pointer transition-opacity ${
                activeQuadrantId === 'RESONANCE_ATTACK'
                  ? 'fill-rose-100/80 dark:fill-rose-950/45'
                  : 'fill-rose-50/40 dark:fill-rose-950/15'
              }`}
            />
            <rect
              x={34}
              y={midY}
              width={midX - 34}
              height={128 - midY}
              onMouseEnter={() => setInspectQuadrantId('CATCH_DOWN_RISK')}
              onClick={() => setInspectQuadrantId('CATCH_DOWN_RISK')}
              className={`cursor-pointer transition-opacity ${
                activeQuadrantId === 'CATCH_DOWN_RISK'
                  ? 'fill-emerald-100/80 dark:fill-emerald-950/45'
                  : 'fill-emerald-50/40 dark:fill-emerald-950/15'
              }`}
            />
            <rect
              x={midX}
              y={midY}
              width={310 - midX}
              height={128 - midY}
              onMouseEnter={() => setInspectQuadrantId('CHOPPY_DIVERGENCE')}
              onClick={() => setInspectQuadrantId('CHOPPY_DIVERGENCE')}
              className={`cursor-pointer transition-opacity ${
                activeQuadrantId === 'CHOPPY_DIVERGENCE'
                  ? 'fill-amber-100/80 dark:fill-amber-950/40'
                  : 'fill-amber-50/35 dark:fill-amber-950/15'
              }`}
            />

            {/* Outer border & threshold crosshairs */}
            <rect
              x={34}
              y={18}
              width={276}
              height={110}
              fill="none"
              stroke="currentColor"
              className="text-slate-300 dark:text-slate-700"
            />
            <line
              x1={midX}
              y1={18}
              x2={midX}
              y2={128}
              stroke="currentColor"
              strokeDasharray="3 3"
              className="text-slate-400 dark:text-slate-600"
            />
            <line
              x1={34}
              y1={midY}
              x2={310}
              y2={midY}
              stroke="currentColor"
              strokeDasharray="3 3"
              className="text-slate-400 dark:text-slate-600"
            />

            {/* Quadrant corner labels */}
            <text x={40} y={30} className="pointer-events-none fill-sky-700 text-[8.5px] font-semibold dark:fill-sky-400">
              恐慌出清·试错
            </text>
            <text x={304} y={30} textAnchor="end" className="pointer-events-none fill-rose-700 text-[8.5px] font-semibold dark:fill-rose-400">
              双环正反馈·主升
            </text>
            <text x={40} y={122} className="pointer-events-none fill-emerald-700 text-[8.5px] font-semibold dark:fill-emerald-400">
              双杀退潮·防守
            </text>
            <text x={304} y={122} textAnchor="end" className="pointer-events-none fill-amber-700 text-[8.5px] font-semibold dark:fill-amber-400">
              抱团分化·防补跌
            </text>

            {/* Live Market Position Coordinate Dot (strictly omitted when prior-day history is unavailable) */}
            {dotX !== null && dotY !== null ? (
              <>
                <circle
                  cx={dotX}
                  cy={dotY}
                  r={10}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  className="text-sky-500/70 dark:text-sky-400/70"
                />
                <circle
                  cx={dotX}
                  cy={dotY}
                  r={5.5}
                  className="fill-slate-900 stroke-white dark:fill-sky-400 dark:stroke-slate-950"
                  strokeWidth={1.5}
                />
                <text
                  x={dotY > 98 ? Math.min(280, Math.max(64, dotX)) : dotX > 220 ? dotX - 10 : dotX + 10}
                  y={dotY > 98 ? dotY - 12 : dotY + 3}
                  textAnchor={dotY > 98 ? 'middle' : dotX > 220 ? 'end' : 'start'}
                  className="fill-slate-900 font-mono text-[9px] font-bold dark:fill-slate-100"
                >
                  今日实盘
                </text>
              </>
            ) : (
              <g>
                <rect
                  x={78}
                  y={58}
                  width={188}
                  height={28}
                  rx={6}
                  className="fill-white/95 stroke-slate-300 dark:fill-slate-900/95 dark:stroke-slate-700"
                />
                <text
                  x={172}
                  y={75}
                  textAnchor="middle"
                  className="fill-slate-600 text-[9px] font-medium dark:fill-slate-300"
                >
                  缺少前一日全市场截面，暂不绘制实盘落点
                </text>
              </g>
            )}

            {/* Axis labels */}
            <text x={172} y={142} textAnchor="middle" className="fill-slate-500 text-[8.5px] dark:fill-slate-400">
              追涨环次日溢价 (-4% → +5%) →
            </text>
            <text
              x={13}
              y={73}
              textAnchor="middle"
              transform="rotate(-90 13 73)"
              className="fill-slate-500 text-[8.5px] dark:fill-slate-400"
            >
              抄底环止跌率 ↑
            </text>
          </svg>
        </div>

        {/* Interactive Quadrant Discipline Inspector */}
        <div className="flex flex-col justify-between gap-2 lg:col-span-6">
          <div className="flex flex-wrap gap-1.5">
            {PHASE_QUADRANTS.map((q) => {
              const isCurrent = q.id === phasePoint.quadrantId;
              const isSelected = q.id === activeQuadrantId;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setInspectQuadrantId(q.id)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    isSelected
                      ? 'border-sky-500 bg-white text-slate-900 dark:border-sky-500 dark:bg-slate-900 dark:text-slate-100'
                      : 'border-slate-200 bg-transparent text-slate-600 hover:bg-white/70 dark:border-slate-800 dark:text-slate-400'
                  }`}
                >
                  <span className={q.tone}>{q.short}</span>
                  {isCurrent && (
                    <span className="ml-1 font-mono text-[9px] text-sky-600 dark:text-sky-400">
                      (当前)
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="rounded-md border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <span className={`font-semibold ${activeQuadrantInfo.tone}`}>
                {activeQuadrantInfo.short}
                {activeQuadrantInfo.id === phasePoint.quadrantId ? ' · 今日实盘所处象限' : ' · 象限推演对照'}
              </span>
              {inspectQuadrantId && inspectQuadrantId !== phasePoint.quadrantId && (
                <button
                  type="button"
                  onClick={() => setInspectQuadrantId(null)}
                  className="text-[10px] text-sky-700 hover:underline dark:text-sky-400"
                >
                  回到今日实盘
                </button>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
              {activeQuadrantInfo.rule}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              路由基线：<strong className="text-slate-800 dark:text-slate-200">{strategy.recommendedMode}</strong>
            </span>
            <span>
              {latestAiAnalysis?.visualBoard
                ? `最新 AI 结论：${latestAiAnalysis.visualBoard.marketRegimeLabel} (仓位上限 ${latestAiAnalysis.visualBoard.marketExposureCapPct}%)`
                : '注：客观量价坐标不含消息面与领涨/领跌筹码深拆'}
            </span>
          </div>
        </div>
      </div>

      {/* Dual-Feedback Loop Comparison Grid (Chasing Loop vs Dip-Buying Loop + Modern Converged Stats) */}
      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
        {/* 1. Chasing Loop (追涨环 O-1) */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/35 p-3 dark:border-slate-800 dark:bg-slate-950/35">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              追涨赚钱效应（昨涨停/前排今日溢价）
            </span>
            <span className={`text-[11px] font-semibold ${feedbackTone(df.chasingLoopState)}`}>
              {df.chasingLoopState}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                昨涨停今均 ({df.prevLimitUpCount}只)
              </div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.prevLimitUpNextDayAvgPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.prevLimitUpNextDayAvgPct)}
              </div>
              <div className="text-[10px] text-slate-400">
                晋级率 {df.prevLimitUpPromotionRatePct !== null ? `${df.prevLimitUpPromotionRatePct.toFixed(1)}%` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                昨涨幅Top20今均
              </div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.prevTop20NextDayAvgPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.prevTop20NextDayAvgPct)}
              </div>
              <div className="text-[10px] text-slate-400">
                正溢价胜率 {df.prevTop20PositiveRatePct !== null ? `${df.prevTop20PositiveRatePct.toFixed(0)}%` : '—'}
              </div>
            </div>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className={`h-full rounded-full ${
                (df.prevTop20PositiveRatePct ?? 0) >= 50 ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.max(6, Math.min(100, df.prevTop20PositiveRatePct ?? 0))}%` }}
            />
          </div>
        </div>

        {/* 2. Dip-Buying Loop (抄底环 O-2) */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/35 p-3 dark:border-slate-800 dark:bg-slate-950/35">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              抄底止跌承接（昨大跌股今日企稳度）
            </span>
            <span className={`text-[11px] font-semibold ${feedbackTone(df.dipBuyingLoopState)}`}>
              {df.dipBuyingLoopState}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                昨领跌Top20今均
              </div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.prevBottom20NextDayAvgPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.prevBottom20NextDayAvgPct)}
              </div>
              <div className="text-[10px] text-slate-400">
                止跌率(≥-1.5%){' '}
                {df.prevBottom20StabilizeRatePct !== null
                  ? `${df.prevBottom20StabilizeRatePct.toFixed(0)}%`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                昨领跌5板块今日
              </div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.prevLaggingSectorsNextDayAvgPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.prevLaggingSectorsNextDayAvgPct)}
              </div>
              <div className="text-[10px] text-slate-400">
                超跌共振 {df.oversoldFourConditionsMetCount}/4 项
              </div>
            </div>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className={`h-full rounded-full ${
                (df.prevBottom20StabilizeRatePct ?? 0) >= 60
                  ? 'bg-sky-500'
                  : (df.prevBottom20StabilizeRatePct ?? 0) >= 45
                    ? 'bg-amber-500'
                    : 'bg-emerald-600'
              }`}
              style={{
                width: `${Math.max(6, Math.min(100, df.prevBottom20StabilizeRatePct ?? 0))}%`,
              }}
            />
          </div>
        </div>

        {/* 3. Modern 2026 Calibrated Convergence & Volume Telemetry */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/35 p-3 dark:border-slate-800 dark:bg-slate-950/35">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              现代多板宽收敛与量能比
            </span>
            <span className="font-mono text-[10px] text-slate-400">2026 实情校准</span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400" title="全市场跌幅最深的 5% 分位，用来判断尾部恐慌有没有收窄">
                全市场最弱5%跌幅
              </div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.tailDropP05Pct ?? -5) >= -3.6
                    ? 'text-sky-700 dark:text-sky-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.tailDropP05Pct)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">相对5日量比</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {df.marketVolumeRatioVs5d !== null ? `${df.marketVolumeRatioVs5d.toFixed(2)}x` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">上证5日偏离</div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.indexMa5BiasPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.indexMa5BiasPct)}
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed whitespace-normal text-slate-600 dark:text-slate-400">
            {strategy.modeExclusionRule}
          </p>
        </div>
      </div>

      {/* 4-Tier Dynamic Hotspot Hierarchy (主流 / 次主流 / 支流 / 退潮观察) */}
      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/30 p-3 dark:border-slate-800 dark:bg-slate-950/30">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Layers className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>
              热点四层动态分级矩阵（
              {deliberatedSectorCount > 0
                ? `已融合 ${deliberatedSectorCount} 个板块 AI 深度定性`
                : '当前为量价初筛 · 待后台 AI 深度复核'}
              ）
            </span>
          </div>
          <span className="text-[10px] text-slate-400">
            {deliberatedSectorCount > 0
              ? '带「AI」标识为大模型多源思考后分层，点击直达白话推理依据与证伪红线'
              : '未运行后台 AI 前仅展示量化初筛占位，点击顶部「启动后台深度研判」完成分层核验'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
          {(
            [
              {
                key: '主流' as const,
                title: '主流方向',
                hint: '大资金反复波段',
                tone: 'text-rose-700 dark:text-rose-400',
              },
              {
                key: '次主流' as const,
                title: '次主流',
                hint: '连板龙头带队',
                tone: 'text-amber-700 dark:text-amber-400',
              },
              {
                key: '支流' as const,
                title: '轮动支流',
                hint: '主线外溢/防一日游',
                tone: 'text-sky-700 dark:text-sky-400',
              },
              {
                key: '退潮观察' as const,
                title: '退潮领跌',
                hint: '防守/超跌排雷',
                tone: 'text-emerald-700 dark:text-emerald-400',
              },
            ] as const
          ).map((col) => {
            const list = tierGroups[col.key];
            return (
              <div
                key={col.key}
                className="rounded-md border border-slate-200/80 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-baseline justify-between gap-1 border-b border-slate-100 pb-1 dark:border-slate-800">
                  <span className={`text-[11px] font-semibold ${col.tone}`}>
                    {col.title} ({list.length})
                  </span>
                  <span className="text-[10px] text-slate-400">{col.hint}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {list.slice(0, 6).map((sec) => (
                    <button
                      key={sec.industry}
                      type="button"
                      title={
                        sec.aiDeliberation
                          ? `AI 深度定性 (${sec.aiDeliberation.modelUsed})：${sec.aiDeliberation.aiRegimeState} · ${sec.aiDeliberation.deliberationSummary}`
                          : `量价初筛（待AI复核）：${sec.regimeState}`
                      }
                      onClick={() => onSelectSector(sec.industry)}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] transition-colors ${
                        sec.aiDeliberation
                          ? 'border-sky-300 bg-sky-50/70 text-slate-900 hover:border-sky-500 dark:border-sky-800 dark:bg-sky-950/30 dark:text-slate-100'
                          : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-sky-500'
                      }`}
                    >
                      {sec.aiDeliberation && (
                        <span className="font-mono text-[9px] font-bold text-sky-700 dark:text-sky-400">
                          AI
                        </span>
                      )}
                      <span className="font-medium">{sec.industry}</span>
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          sec.avgPctChg >= 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {formatSignedPct(sec.avgPctChg, 1)}
                      </span>
                    </button>
                  ))}
                  {list.length === 0 && (
                    <span className="text-[11px] text-slate-400">今日暂无达标板块</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Collapsible Anti-Dogmatic 2026 Strategy Calibration Table */}
      <div className="mt-3 rounded-lg border border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setShowAdaptations((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/40"
        >
          <span className="inline-flex items-center gap-1.5">
            <Scale className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>反教条校准：经典游资策略（养家 / asking）→ 2026 实情动态修正与退出纪律</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-normal text-slate-500">
            <span>{showAdaptations ? '收起' : `展开 ${strategy.modernAdaptations.length} 项修正`}</span>
            {showAdaptations ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </span>
        </button>

        {showAdaptations && (
          <div className="space-y-2.5 border-t border-slate-200 p-3 dark:border-slate-800">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">校准维度</th>
                    <th className="px-3 py-1.5 font-medium">2009–2013 传统原口径</th>
                    <th className="px-3 py-1.5 font-medium">2026 当下 A 股实情修正</th>
                    <th className="py-1.5 pl-3 font-medium">今日实盘读数</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {strategy.modernAdaptations.map((item) => (
                    <tr key={item.topic} className="align-top">
                      <td className="whitespace-nowrap py-2 pr-3 font-semibold text-slate-900 dark:text-slate-100">
                        {item.topic}
                      </td>
                      <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                        {item.classicPrinciple}
                      </td>
                      <td className="px-3 py-2 text-slate-800 dark:text-slate-200">
                        {item.modernAdjustment}
                      </td>
                      <td className="py-2 pl-3 font-mono text-[11px] text-sky-700 tabular-nums dark:text-sky-400">
                        {item.currentReading}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>{strategy.exitDisciplineReminder}</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
