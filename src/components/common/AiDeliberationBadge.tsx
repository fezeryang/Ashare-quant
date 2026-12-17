import React, { useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  GitCompareArrows,
  ShieldAlert,
} from 'lucide-react';
import type {
  AiDeliberatedSectorVerdict,
  AiDeliberatedStockRoleVerdict,
  AiTacticalStockRole,
  SectorStructureItem,
} from '../../domain/types';

function regimeTone(cat: SectorStructureItem['regimeCategory']): string {
  if (cat === 'LEADING_RISE') return 'text-rose-700 dark:text-rose-400';
  if (cat === 'LEADING_FALL') return 'text-emerald-700 dark:text-emerald-400';
  return 'text-slate-700 dark:text-slate-300';
}

function tierTone(tier: string): string {
  if (tier === '主流') return 'text-rose-600 dark:text-rose-400';
  if (tier === '次主流') return 'text-amber-600 dark:text-amber-400';
  if (tier === '退潮观察') return 'text-emerald-600 dark:text-emerald-400';
  if (tier === '支流') return 'text-sky-600 dark:text-sky-400';
  return 'text-slate-500 dark:text-slate-400';
}

function stockRoleTone(role: AiTacticalStockRole): string {
  if (role === '真龙核心')
    return 'border-rose-300 bg-rose-50/80 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300';
  if (role === '趋势中军')
    return 'border-sky-300 bg-sky-50/80 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300';
  if (role === '先手潜伏' || role === '低位套利')
    return 'border-amber-300 bg-amber-50/80 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300';
  if (role === '高位陷阱·剔除')
    return 'border-rose-400 bg-rose-100/90 text-rose-900 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200';
  return 'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';
}

const EVIDENCE_KEY_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bthreeDayPct\s*=\s*/g, '3日均涨 '],
  [/\bfiveDayPct\s*=\s*/g, '5日均涨 '],
  [/\bturnoverDeltaPct\s*=\s*/g, '量能变化 '],
  [/\bturnoverSharePct\s*=\s*/g, '成交占比 '],
  [/\bturnoverYi\s*=\s*/g, '成交额(亿) '],
  [/\bavgPct\s*=\s*/g, '当日均涨 '],
  [/\bmedianPct\s*=\s*/g, '中位涨跌 '],
  [/\bweightedPct\s*=\s*/g, '加权涨跌 '],
  [/\bweightVsEqualSpread\s*=\s*/g, '加权等权差 '],
  [/\badvPct\s*=\s*/g, '上涨占比 '],
  [/\bdispersionPct\s*=\s*/g, '分化离散度 '],
  [/\blimitUps\s*=\s*/g, '涨停家数 '],
  [/\blimitDowns\s*=\s*/g, '跌停家数 '],
  [/\bbrokenLimitUps\s*=\s*/g, '炸板家数 '],
  [/\bvolExp\s*=\s*/g, '量比 '],
  [/\bclosePos\s*=\s*/g, '收盘位置 '],
];

function formatEvidencePoint(raw: string): string {
  let out = raw;
  for (const [pattern, label] of EVIDENCE_KEY_MAP) {
    out = out.replace(pattern, label);
  }
  return out;
}

/**
 * Interactive verdict card for a Sector's AI-deliberated Regime & Tier vs Quant Pre-Screen.
 * Clearly distinguishes AI-verified reasoning from unverified threshold pre-screening.
 */
export const SectorDeliberationCard: React.FC<{
  sector: SectorStructureItem;
}> = ({ sector }) => {
  const verdict: AiDeliberatedSectorVerdict | null = sector.aiDeliberation ?? null;
  const [expanded, setExpanded] = useState(true);

  if (!verdict) {
    return (
      <div className="rounded-lg border border-amber-200/80 bg-amber-50/40 px-3 py-2 text-[11px] dark:border-amber-900/50 dark:bg-amber-950/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              当前状态「{sector.regimeState}」与分层「{sector.tierLevel ?? '非主流'}」仅为客观量价初筛（待后台大模型深度研判）
            </span>
          </div>
        </div>
        <p className="mt-1 text-slate-600 dark:text-slate-400">
          初筛依据：{sector.regimeRationale}。请在顶部选择 DeepSeek 或 MiniMax 模型并点击「启动后台深度研判」获取白话因果解释与证伪红线。
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid={`sector-ai-verdict-card-${sector.industry}`}
      className="rounded-lg border border-sky-200 bg-sky-50/40 px-3 py-2.5 text-xs dark:border-sky-900/60 dark:bg-sky-950/20"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold text-sky-800 dark:text-sky-300">
            <BrainCircuit className="h-3.5 w-3.5" aria-hidden="true" />
            <span>AI 深度定性</span>
          </span>
          <span className={`font-bold ${regimeTone(verdict.aiRegimeCategory)}`}>
            {verdict.aiRegimeState}
          </span>
          <span className={`font-semibold ${tierTone(verdict.aiTierLevel)}`}>
            [{verdict.aiTierLevel}]
          </span>
          <span className="font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
            置信度 {verdict.confidence}% · {verdict.modelUsed}
          </span>
          {verdict.overrodeQuantPreScreen && (
            <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <GitCompareArrows className="h-3 w-3" aria-hidden="true" />
              <span>AI 纠偏初筛</span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-0.5 text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
        >
          <span>{expanded ? '收起依据' : '展开推理依据'}</span>
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {expanded && (
        <div className="mt-2 space-y-1.5 border-t border-sky-200/70 pt-2 text-[11px] leading-relaxed dark:border-sky-900/50">
          {verdict.overrodeQuantPreScreen && (
            <div className="rounded border border-amber-200/80 bg-white/80 px-2.5 py-1.5 text-amber-900 dark:border-amber-900/50 dark:bg-slate-900/70 dark:text-amber-200">
              <span className="font-semibold">初筛对照纠偏：</span>
              <span className="line-through opacity-70">
                量价初筛 {verdict.quantPreScreenRegime} [{verdict.quantPreScreenTier}]
              </span>
              <span className="mx-1.5 font-mono">→</span>
              <span className="font-semibold">
                AI 深度定性 {verdict.aiRegimeState} [{verdict.aiTierLevel}]
              </span>
              {verdict.overrideReason && (
                <div className="mt-0.5 text-[10px] text-amber-800/90 dark:text-amber-300/90">
                  纠偏逻辑：{verdict.overrideReason}
                </div>
              )}
            </div>
          )}

          <p className="text-slate-800 dark:text-slate-200">
            <span className="font-semibold">多源推演：</span>
            {verdict.deliberationSummary}
          </p>

          {verdict.evidencePoints.length > 0 && (
            <div className="text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-700 dark:text-slate-200">交叉佐证：</span>
              {verdict.evidencePoints.map(formatEvidencePoint).join(' · ')}
            </div>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
            <span>
              <span className="font-semibold text-rose-700 dark:text-rose-400">证伪红线：</span>
              {verdict.falsificationCondition}
            </span>
            {verdict.keyRiskFlag && (
              <span className="text-amber-700 dark:text-amber-400">
                <span className="font-semibold">风险提示：</span>
                {verdict.keyRiskFlag}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Interactive stock role badge showing AI-deliberated role vs quant pre-screen.
 * Clicking toggles an inline reasoning drawer with override diff, catalyst, invalidation & trap alert.
 */
export const StockRoleDeliberationBadge: React.FC<{
  verdict: AiDeliberatedStockRoleVerdict | null | undefined;
  quantPreScreenRole: string;
  compact?: boolean;
}> = ({ verdict, quantPreScreenRole, compact = false }) => {
  const [open, setOpen] = useState(false);

  if (!verdict) {
    return (
      <span
        title="当前仅为规则初筛标签，尚未经过后台 DeepSeek / MiniMax 大模型多源研判"
        className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400"
      >
        <span>初筛：{quantPreScreenRole}</span>
        {!compact && <span className="text-amber-600 dark:text-amber-400">(待AI复核)</span>}
      </span>
    );
  }

  return (
    <div className="inline-flex flex-col items-start">
      <button
        type="button"
        data-testid={`stock-ai-role-badge-${verdict.symbol}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-85 ${stockRoleTone(
          verdict.aiTacticalRole,
        )}`}
      >
        {verdict.aiTacticalRole === '高位陷阱·剔除' ? (
          <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
        ) : (
          <BrainCircuit className="h-3 w-3 shrink-0" aria-hidden="true" />
        )}
        <span>AI·{verdict.aiTacticalRole}</span>
        <span className="font-mono opacity-75">{verdict.confidence}%</span>
        {verdict.overrodeQuantPreScreen && (
          <span className="rounded bg-amber-500/20 px-1 text-[9px] font-bold">纠偏</span>
        )}
        {open ? (
          <ChevronUp className="h-2.5 w-2.5 opacity-70" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-2.5 w-2.5 opacity-70" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="mt-1.5 w-full min-w-[260px] max-w-[420px] rounded-lg border border-slate-200 bg-white p-2.5 text-left text-[11px] leading-relaxed text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-100 pb-1 dark:border-slate-800">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {verdict.modelUsed} 深度研判 · {verdict.aiTacticalRole}
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              置信度 {verdict.confidence}%
            </span>
          </div>

          {verdict.overrodeQuantPreScreen && (
            <div className="mt-1.5 rounded bg-amber-50/80 px-2 py-1 text-[10px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <span className="font-semibold">纠偏初筛：</span>
              {verdict.quantPreScreenRole} → {verdict.aiTacticalRole}
              {verdict.overrideReason ? `（${verdict.overrideReason}）` : ''}
            </div>
          )}

          <p className="mt-1.5">{verdict.deliberationSummary}</p>

          <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">核心驱动：</span>
            {verdict.keyCatalystOrChip}
          </div>
          <div className="mt-0.5 text-[10px] text-rose-700 dark:text-rose-400">
            <span className="font-medium">失效信号：</span>
            {verdict.invalidationSignal}
          </div>
          {verdict.trapWarning && (
            <div className="mt-1 rounded border border-rose-200 bg-rose-50/70 px-2 py-1 text-[10px] font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
              排雷警示：{verdict.trapWarning}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
