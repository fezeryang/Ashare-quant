import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  FileText,
  Newspaper,
  Radar,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type { BuySideCrossSignalItem, StockIntelDossier } from '../../domain/types';

export interface StockIntelDossierPanelProps {
  symbol: string;
  dossier: StockIntelDossier | null;
  loading: boolean;
  syncing: boolean;
  error?: string | null;
  onSync: () => void;
  compact?: boolean;
}

function fmtYi(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(0)}万`;
  return `${sign}${abs.toFixed(0)}元`;
}

function fmtYiUnsigned(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  if (abs >= 1e8) return `${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(abs / 1e4).toFixed(0)}万`;
  return `${abs.toFixed(0)}元`;
}

function signalTone(state: BuySideCrossSignalItem['signalState']): {
  border: string;
  label: string;
  text: string;
} {
  if (state === 'RESONANCE_BULL') {
    return {
      border: 'border-rose-200 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20',
      label: '多头共振',
      text: 'text-rose-700 dark:text-rose-300',
    };
  }
  if (state === 'DIVERGENCE_WARN') {
    return {
      border: 'border-amber-200 bg-amber-50/45 dark:border-amber-900/60 dark:bg-amber-950/20',
      label: '背离预警',
      text: 'text-amber-700 dark:text-amber-300',
    };
  }
  if (state === 'UNAVAILABLE') {
    return {
      border: 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/40',
      label: '数据待补',
      text: 'text-slate-500 dark:text-slate-400',
    };
  }
  return {
    border: 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
    label: '中性观察',
    text: 'text-slate-700 dark:text-slate-300',
  };
}

export const StockIntelDossierPanel: React.FC<StockIntelDossierPanelProps> = ({
  symbol,
  dossier,
  loading,
  syncing,
  error,
  onSync,
  compact = false,
}) => {
  const [flowMode, setFlowMode] = useState<'MAIN_VS_SMALL' | 'SUPER_VS_SMALL' | 'MARGIN'>(
    'MAIN_VS_SMALL',
  );
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [evidenceTab, setEvidenceTab] = useState<'CONSENSUS' | 'BLOCKS' | 'NEWS' | 'INDUSTRY'>(
    'CONSENSUS',
  );
  const [newsFilter, setNewsFilter] = useState<'ALL' | 'POSITIVE' | 'NEGATIVE'>('ALL');

  const flowDays = useMemo(() => (dossier?.capitalFlowDays ?? []).slice(-10), [dossier]);
  const marginDays = useMemo(() => (dossier?.marginDays ?? []).slice(-10), [dossier]);

  const activeFlowIndex = useMemo(() => {
    const len = flowMode === 'MARGIN' ? marginDays.length : flowDays.length;
    if (len === 0) return null;
    if (selectedDayIdx !== null && selectedDayIdx >= 0 && selectedDayIdx < len) {
      return selectedDayIdx;
    }
    return len - 1;
  }, [flowMode, marginDays.length, flowDays.length, selectedDayIdx]);

  const filteredNews = useMemo(() => {
    const list = dossier?.stockNews ?? [];
    if (newsFilter === 'ALL') return list;
    return list.filter((n) => n.sentimentHint === newsFilter);
  }, [dossier, newsFilter]);

  const activeSignal = useMemo(() => {
    const list = dossier?.crossSignalMatrix ?? [];
    if (list.length === 0) return null;
    if (selectedSignalId) {
      const hit = list.find((s) => s.id === selectedSignalId);
      if (hit) return hit;
    }
    return list[0];
  }, [dossier, selectedSignalId]);

  // SVG chart scale for interactive capital flow / margin bar chart
  const chartData = useMemo(() => {
    if (flowMode === 'MARGIN') {
      const maxAbs = Math.max(1e6, ...marginDays.map((d) => Math.abs(d.marginNetBuyCny)));
      return {
        items: marginDays.map((d) => ({
          date: d.date,
          primary: d.marginNetBuyCny,
          secondary: null as number | null,
          primaryLabel: '融资净买入',
          secondaryLabel: null as string | null,
          subtext: `融资余额 ${fmtYiUnsigned(d.marginBalanceCny)}`,
          pctChg: null as number | null,
          mainPct: null as number | null,
          smallPct: null as number | null,
          rawMargin: d,
          rawFlow: null,
        })),
        maxAbs,
      };
    }
    const items = flowDays.map((d) => {
      const primary = flowMode === 'SUPER_VS_SMALL' ? d.superLargeNetCny : d.mainNetCny;
      const secondary = d.smallNetCny;
      return {
        date: d.date,
        primary,
        secondary,
        primaryLabel: flowMode === 'SUPER_VS_SMALL' ? '超大单净额' : '主力净额',
        secondaryLabel: '小单(散户)净额',
        subtext: d.close !== null ? `收 ¥${d.close.toFixed(2)}` : '',
        pctChg: d.pctChg,
        mainPct: flowMode === 'SUPER_VS_SMALL' ? d.superLargeNetPct : d.mainNetPct,
        smallPct: d.smallNetPct,
        rawMargin: null,
        rawFlow: d,
      };
    });
    const maxAbs = Math.max(
      1e6,
      ...items.flatMap((it) => [Math.abs(it.primary), Math.abs(it.secondary ?? 0)]),
    );
    return { items, maxAbs };
  }, [flowMode, flowDays, marginDays]);

  const svgW = 580;
  const svgH = 168;
  const padL = 44;
  const padR = 14;
  const padT = 16;
  const padB = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const zeroY = padT + plotH / 2;

  return (
    <section
      aria-label="个股8源实时情报采集与买方交叉核验"
      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header & 1-click 8-source sync */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Radar className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              8 源实时情报档案与买方交叉背离核验
            </h3>
            {dossier && (
              <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                · 已连通 {dossier.liveChannelCount}/8 路实盘通道 · 截至 {dossier.asOfDate}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            同步采集主力/超大单/散户分档资金、两融杠杆、卖方券商3年EPS一致预期、大宗机构席位、个股实时舆情、机构调研、行业研报与巨潮公告，严禁虚构。
          </p>
        </div>

        <button
          type="button"
          disabled={syncing || loading}
          onClick={onSync}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{syncing ? '正在并发采集 8 路情报...' : dossier ? '刷新 8 源情报' : '采集 8 源全维情报'}</span>
        </button>
      </div>

      {error && (
        <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !dossier ? (
        <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
          正在读取 {symbol} 持久化情报档案...
        </div>
      ) : !dossier ? (
        <div className="mt-3 rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center dark:border-slate-800">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            尚未为 <span className="font-mono font-semibold">{symbol}</span> 采集 8 源实时情报档案。
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            点击右上角「采集 8 源全维情报」，即可获取真实主力资金流、两融杠杆、卖方一致预期 EPS、大宗机构席位与个股新闻，并生成买方交叉背离矩阵。
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {/* 1. 8-Channel Coverage Strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {dossier.channels.map((ch) => {
              const tone =
                ch.status === 'LIVE'
                  ? 'border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                  : ch.status === 'UNAVAILABLE'
                    ? 'border-rose-200/80 bg-rose-50/30 dark:border-rose-900/50 dark:bg-rose-950/20'
                    : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40';
              const statusTxt =
                ch.status === 'LIVE'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : ch.status === 'UNAVAILABLE'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-400 dark:text-slate-500';
              return (
                <div
                  key={ch.channelId}
                  title={`${ch.sourceName} · ${ch.note}`}
                  className={`rounded-lg border px-2.5 py-2 ${tone}`}
                >
                  <div className="truncate text-[11px] font-medium text-slate-800 dark:text-slate-200">
                    {ch.label}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-1 font-mono text-[10px] tabular-nums">
                    <span className={`font-semibold ${statusTxt}`}>
                      {ch.status === 'LIVE' ? `${ch.count}条` : ch.status === 'EMPTY' ? '无记录' : '不可达'}
                    </span>
                    <span className="truncate text-[9px] text-slate-400">
                      {ch.latestTimestamp ? ch.latestTimestamp.slice(5, 10) : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 2. Buy-Side Cross-Signal Verification Matrix (Interactive click-to-inspect) */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <ShieldAlert className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>买方多维交叉核验矩阵（自动暴露量价/资金/估值背离）</span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                点击任意核验项查看买方推演含义
              </span>
            </div>

            <p className="mt-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
              {dossier.buySideSummaryVerdict}
            </p>

            <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-5">
              {dossier.crossSignalMatrix.map((sig) => {
                const st = signalTone(sig.signalState);
                const isSelected = activeSignal?.id === sig.id;
                return (
                  <button
                    key={sig.id}
                    type="button"
                    onClick={() => setSelectedSignalId(sig.id)}
                    aria-pressed={isSelected}
                    className={`rounded-lg border p-2.5 text-left transition-colors ${st.border} ${
                      isSelected
                        ? 'ring-2 ring-sky-500/70 dark:ring-sky-400/70'
                        : 'hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="truncate text-slate-500 dark:text-slate-400">{sig.pairLabel}</span>
                      <span className={`shrink-0 font-semibold ${st.text}`}>{st.label}</span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[11px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                      {sig.headline}
                    </div>
                  </button>
                );
              })}
            </div>

            {activeSignal && (
              <div className="mt-2.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {activeSignal.pairLabel} · {activeSignal.headline}
                  </span>
                  <span className={`text-[11px] font-semibold ${signalTone(activeSignal.signalState).text}`}>
                    {signalTone(activeSignal.signalState).label}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  实测证据：{activeSignal.evidence}
                </p>
                <p className="mt-1 text-[11px] text-slate-700 dark:text-slate-200">
                  买方含义：{activeSignal.implication}
                </p>
              </div>
            )}
          </div>

          {/* 3. Interactive Multi-Day Capital Flow & Margin SVG Chart + Consensus Snapshot */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {/* Left: Interactive Capital Flow / Margin Grouped Bar Chart */}
            <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/30 xl:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <BarChart3 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    交互式资金博弈图（点击或悬停交易日拆解机构 vs 散户）
                  </h4>
                </div>
                <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 text-[11px] dark:bg-slate-900">
                  {[
                    { id: 'MAIN_VS_SMALL', label: '主力 vs 散户' },
                    { id: 'SUPER_VS_SMALL', label: '超大单 vs 散户' },
                    { id: 'MARGIN', label: '两融净买' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setFlowMode(m.id as typeof flowMode);
                        setSelectedDayIdx(null);
                      }}
                      className={`whitespace-nowrap rounded px-2 py-0.5 font-medium transition-colors ${
                        flowMode === m.id
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {chartData.items.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  当前通道暂无日频资金记录（UNAVAILABLE）
                </div>
              ) : (
                <>
                  <div className="mt-2.5 w-full">
                    <svg
                      viewBox={`0 0 ${svgW} ${svgH}`}
                      className="h-auto w-full select-none"
                      role="img"
                      aria-label="近10日主力与散户分档资金净流入交互柱图"
                    >
                      {/* Zero line */}
                      <line
                        x1={padL}
                        y1={zeroY}
                        x2={padL + plotW}
                        y2={zeroY}
                        className="stroke-slate-300 dark:stroke-slate-700"
                        strokeWidth="1"
                      />
                      {/* +Max / -Max ticks */}
                      <text
                        x={padL - 5}
                        y={padT + 4}
                        textAnchor="end"
                        className="fill-slate-400 font-mono text-[8.5px]"
                      >
                        {fmtYi(chartData.maxAbs)}
                      </text>
                      <text
                        x={padL - 5}
                        y={zeroY + 3}
                        textAnchor="end"
                        className="fill-slate-400 font-mono text-[8.5px]"
                      >
                        0
                      </text>
                      <text
                        x={padL - 5}
                        y={padT + plotH}
                        textAnchor="end"
                        className="fill-slate-400 font-mono text-[8.5px]"
                      >
                        {fmtYi(-chartData.maxAbs)}
                      </text>

                      {chartData.items.map((it, idx) => {
                        const slotW = plotW / chartData.items.length;
                        const centerX = padL + slotW * idx + slotW / 2;
                        const isSel = activeFlowIndex === idx;
                        const barW = Math.min(18, Math.max(7, slotW * (it.secondary !== null ? 0.34 : 0.5)));
                        const h1 = Math.max(2, (Math.abs(it.primary) / chartData.maxAbs) * (plotH / 2 - 4));
                        const y1 = it.primary >= 0 ? zeroY - h1 : zeroY;
                        const h2 =
                          it.secondary !== null
                            ? Math.max(2, (Math.abs(it.secondary) / chartData.maxAbs) * (plotH / 2 - 4))
                            : 0;
                        const y2 = it.secondary !== null && it.secondary >= 0 ? zeroY - h2 : zeroY;

                        return (
                          <g
                            key={it.date}
                            className="cursor-pointer"
                            onMouseEnter={() => setSelectedDayIdx(idx)}
                            onClick={() => setSelectedDayIdx(idx)}
                          >
                            {/* Interactive hit zone */}
                            <rect
                              x={padL + slotW * idx + 1}
                              y={padT}
                              width={Math.max(8, slotW - 2)}
                              height={plotH}
                              rx="3"
                              className={
                                isSel
                                  ? 'fill-sky-500/10 stroke-sky-500/40 dark:fill-sky-400/10 dark:stroke-sky-400/40'
                                  : 'fill-transparent hover:fill-slate-200/40 dark:hover:fill-slate-800/40'
                              }
                              strokeWidth="1"
                            />
                            {/* Primary bar: Main Force / SuperLarge / Margin */}
                            <rect
                              x={it.secondary !== null ? centerX - barW - 1 : centerX - barW / 2}
                              y={y1}
                              width={barW}
                              height={h1}
                              rx="1.5"
                              fill={it.primary >= 0 ? '#e11d48' : '#059669'}
                              fillOpacity={isSel ? 0.95 : 0.72}
                            />
                            {/* Secondary bar: Small retail order */}
                            {it.secondary !== null && (
                              <rect
                                x={centerX + 1}
                                y={y2}
                                width={barW}
                                height={h2}
                                rx="1.5"
                                fill={it.secondary >= 0 ? '#0284c7' : '#94a3b8'}
                                fillOpacity={isSel ? 0.9 : 0.55}
                              />
                            )}
                            <text
                              x={centerX}
                              y={svgH - 6}
                              textAnchor="middle"
                              className={`font-mono text-[8.5px] ${
                                isSel
                                  ? 'fill-sky-700 font-semibold dark:fill-sky-300'
                                  : 'fill-slate-400'
                              }`}
                            >
                              {it.date.slice(5)}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  {/* Interactive Selected Day Readout Bar */}
                  {activeFlowIndex !== null && chartData.items[activeFlowIndex] && (() => {
                    const sel = chartData.items[activeFlowIndex];
                    return (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-1.5 font-mono text-[11px] tabular-nums dark:border-slate-800 dark:bg-slate-900">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {sel.date} {sel.subtext}
                          {sel.pctChg !== null && (
                            <span
                              className={`ml-1.5 ${
                                sel.pctChg > 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : sel.pctChg < 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-500'
                              }`}
                            >
                              ({sel.pctChg > 0 ? '+' : ''}
                              {sel.pctChg.toFixed(2)}%)
                            </span>
                          )}
                        </span>
                        <div className="flex flex-wrap items-center gap-3">
                          <span>
                            {sel.primaryLabel}{' '}
                            <strong
                              className={
                                sel.primary > 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }
                            >
                              {fmtYi(sel.primary)}
                            </strong>
                            {sel.mainPct !== null && ` (${sel.mainPct.toFixed(1)}%)`}
                          </span>
                          {sel.secondary !== null && sel.secondaryLabel && (
                            <span>
                              {sel.secondaryLabel}{' '}
                              <strong className="text-sky-700 dark:text-sky-400">
                                {fmtYi(sel.secondary)}
                              </strong>
                              {sel.smallPct !== null && ` (${sel.smallPct.toFixed(1)}%)`}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                    <span>
                      5日主力累计 <strong className={ (dossier.fiveDayMainNetCny ?? 0) >= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>{fmtYi(dossier.fiveDayMainNetCny)}</strong>
                      {' · '}超大单 <strong>{fmtYi(dossier.fiveDaySuperLargeNetCny)}</strong>
                      {' · '}小单 <strong className="text-sky-700 dark:text-sky-400">{fmtYi(dossier.fiveDaySmallNetCny)}</strong>
                    </span>
                    <span>
                      5日两融净买 <strong>{fmtYi(dossier.fiveDayMarginNetBuyCny)}</strong>
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Right: Interactive Evidence Tabs (Consensus / Block Trades / News / Industry) */}
            {!compact && (
              <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/30 xl:col-span-5">
                <div>
                  <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 pb-2 dark:border-slate-800">
                    {[
                      { id: 'CONSENSUS', label: `卖方预期 (${dossier.brokerReports.length})`, icon: TrendingUp },
                      { id: 'BLOCKS', label: `大宗席位 (${dossier.blockTrades.length})`, icon: Building2 },
                      { id: 'NEWS', label: `个股舆情 (${dossier.stockNews.length})`, icon: Newspaper },
                      { id: 'INDUSTRY', label: `行业研报 (${dossier.industryReports.length})`, icon: FileText },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setEvidenceTab(t.id as typeof evidenceTab)}
                        className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                          evidenceTab === t.id
                            ? 'bg-slate-900 text-white dark:bg-sky-600'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {evidenceTab === 'CONSENSUS' && (
                    <div className="mt-2.5 space-y-2.5">
                      {dossier.sellSideConsensus ? (
                        <div className="grid grid-cols-4 gap-2 rounded-md border border-slate-200/80 bg-slate-50/70 p-2 text-center font-mono text-[11px] tabular-nums dark:border-slate-800 dark:bg-slate-900">
                          <div>
                            <div className="text-[10px] text-slate-500">当年EPS</div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {dossier.sellSideConsensus.avgThisYearEps?.toFixed(2) ?? '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500">明年EPS</div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {dossier.sellSideConsensus.avgNextYearEps?.toFixed(2) ?? '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500">后年EPS</div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {dossier.sellSideConsensus.avgNextTwoYearEps?.toFixed(2) ?? '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500">2Y CAGR</div>
                            <div className="font-semibold text-sky-700 dark:text-sky-400">
                              {dossier.sellSideConsensus.impliedEpsCagr2yPct !== null
                                ? `${dossier.sellSideConsensus.impliedEpsCagr2yPct >= 0 ? '+' : ''}${dossier.sellSideConsensus.impliedEpsCagr2yPct.toFixed(1)}%`
                                : '—'}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs text-slate-400">暂无标准化卖方盈利一致预期</div>
                      )}

                      <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                        {dossier.brokerReports.slice(0, 8).map((r) => (
                          <div
                            key={r.infoCode}
                            className="rounded border border-slate-100 px-2.5 py-1.5 text-[11px] dark:border-slate-800/80"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {r.orgSName} · {r.ratingName}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400">{r.publishDate}</span>
                            </div>
                            <div className="mt-0.5 truncate text-slate-600 dark:text-slate-300">
                              {r.title}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {evidenceTab === 'BLOCKS' && (
                    <div className="mt-2.5 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {dossier.blockTrades.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400">近期无大宗交易记录</div>
                      ) : (
                        dossier.blockTrades.slice(0, 8).map((b, idx) => (
                          <div
                            key={`${b.tradeDate}-${idx}`}
                            className="rounded border border-slate-100 px-2.5 py-1.5 text-[11px] dark:border-slate-800/80"
                          >
                            <div className="flex items-center justify-between font-mono tabular-nums">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {b.tradeDate} · ¥{b.dealPrice.toFixed(2)} · {fmtYiUnsigned(b.dealAmtCny)}
                              </span>
                              <span
                                className={
                                  b.premiumRatioPct < -2
                                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                    : b.premiumRatioPct > 0
                                      ? 'font-semibold text-rose-600 dark:text-rose-400'
                                      : 'text-slate-500'
                                }
                              >
                                折溢价 {b.premiumRatioPct >= 0 ? '+' : ''}
                                {b.premiumRatioPct.toFixed(2)}%
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                              买：{b.isInstBuyer ? '【机构专用】' : ''}
                              {b.buyerName} ｜ 卖：{b.isInstSeller ? '【机构专用】' : ''}
                              {b.sellerName}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {evidenceTab === 'NEWS' && (
                    <div className="mt-2 space-y-2">
                      <div className="flex items-center gap-1 text-[10px]">
                        {[
                          { id: 'ALL', label: '全部' },
                          { id: 'POSITIVE', label: '偏正面' },
                          { id: 'NEGATIVE', label: '风险/利空' },
                        ].map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setNewsFilter(f.id as typeof newsFilter)}
                            className={`rounded px-2 py-0.5 font-medium ${
                              newsFilter === f.id
                                ? 'bg-slate-200 text-slate-900 dark:bg-slate-700 dark:text-slate-100'
                                : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                        {filteredNews.length === 0 ? (
                          <div className="py-6 text-center text-xs text-slate-400">暂无匹配舆情</div>
                        ) : (
                          filteredNews.slice(0, 8).map((n) => (
                            <div
                              key={n.id}
                              className="rounded border border-slate-100 px-2.5 py-1.5 text-[11px] dark:border-slate-800/80"
                            >
                              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                                <span>
                                  {n.mediaName} · {n.publishedAt.slice(0, 16)}
                                </span>
                                <span
                                  className={
                                    n.sentimentHint === 'POSITIVE'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : n.sentimentHint === 'NEGATIVE'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-slate-400'
                                  }
                                >
                                  {n.sentimentHint === 'POSITIVE'
                                    ? '催化'
                                    : n.sentimentHint === 'NEGATIVE'
                                      ? '警示'
                                      : '中性'}
                                </span>
                              </div>
                              <div className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">
                                {n.title}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {evidenceTab === 'INDUSTRY' && (
                    <div className="mt-2.5 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {dossier.industryReports.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400">暂无近期行业研报</div>
                      ) : (
                        dossier.industryReports.map((r) => (
                          <div
                            key={r.infoCode}
                            className="rounded border border-slate-100 px-2.5 py-1.5 text-[11px] dark:border-slate-800/80"
                          >
                            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                              <span>
                                {r.orgSName} · {r.industryName}
                              </span>
                              <span className="font-mono">{r.publishDate}</span>
                            </div>
                            <div className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">
                              {r.title}
                            </div>
                          </div>
                        ))
                      )}
                      {dossier.orgSurveys.length > 0 && (
                        <div className="border-t border-slate-100 pt-2 text-[10px] text-slate-500 dark:border-slate-800">
                          近期机构调研 {dossier.orgSurveys.length} 次（最近：{dossier.orgSurveys[0].receiveDate}）
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5 text-[10px] text-slate-400 dark:border-slate-800">
                  <span className="inline-flex items-center gap-1">
                    {dossier.liveChannelCount >= 4 ? (
                      <CheckCircle2 className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="h-3 w-3 text-amber-500" aria-hidden="true" />
                    )}
                    所有外部新闻与研报送入 AI 时均执行 XML 非信任隔离
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
