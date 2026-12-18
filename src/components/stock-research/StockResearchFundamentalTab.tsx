import React, { useState } from 'react';
import { ArrowRight, Calculator, CandlestickChart, Layers } from 'lucide-react';
import type {
  FinancialStatementRecord,
  HorizonExpectationProfile,
  MidShortFactorDecomposition,
  StockFullDiagnosisSnapshot,
  TradingHorizon,
} from '../../domain/types';
import { StockPredictiveCockpit } from '../terminal/StockPredictiveCockpit';
import { FactorRadarChart, FinancialTrendChart } from './StockResearchCharts';

function fmtYi(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(0)}万`;
  return `${sign}${abs.toFixed(0)}`;
}

function fmtPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val.toFixed(2)}%`;
}

export interface StockResearchFundamentalTabProps {
  symbol: string;
  diagnosis: StockFullDiagnosisSnapshot;
  midShortFactors: MidShortFactorDecomposition | null;
  financials: FinancialStatementRecord[];
  tradingHorizon?: TradingHorizon;
  horizonProfile?: HorizonExpectationProfile | null;
  allHorizonProfiles?: HorizonExpectationProfile[];
  onChangeTradingHorizon?: (horizon: TradingHorizon) => void;
  syncing: boolean;
  onSync: () => void;
  onNavigateToTerminal: (symbol: string) => void;
  onNavigateToQuant: (symbol: string) => void;
  onNavigateToMarketSector: (sector?: string | null) => void;
  onJumpToAiTab: () => void;
}

export const StockResearchFundamentalTab: React.FC<StockResearchFundamentalTabProps> = ({
  symbol,
  diagnosis,
  midShortFactors,
  financials,
  tradingHorizon,
  horizonProfile = null,
  allHorizonProfiles,
  onChangeTradingHorizon,
  syncing,
  onSync,
  onNavigateToTerminal,
  onNavigateToQuant,
  onNavigateToMarketSector,
  onJumpToAiTab,
}) => {
  const [activeFactorId, setActiveFactorId] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      {/* Quick cross-workspace deep-dive toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="text-xs text-slate-600 dark:text-slate-300">
          全维量化体检、PIT 财报三表与 Reverse DCF 估值锚点（严格 Point-in-Time 防未来函数）
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateToTerminal(symbol)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0"
          >
            <CandlestickChart className="h-3.5 w-3.5" />
            <span>打开 K 线复盘终端</span>
            <ArrowRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateToQuant(symbol)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0"
          >
            <Calculator className="h-3.5 w-3.5" />
            <span>进入 5×5 DCF 矩阵</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* 5-Dim Synthesis, Technical Ladder & 1-5D Price Corridors */}
      <StockPredictiveCockpit
        diagnosis={diagnosis}
        loading={syncing}
        tradingHorizon={tradingHorizon}
        horizonProfile={horizonProfile}
        allHorizonProfiles={allHorizonProfiles}
        onChangeTradingHorizon={onChangeTradingHorizon}
        onRefresh={onSync}
        onNavigateToStockForecast={onJumpToAiTab}
        onNavigateToQuant={onNavigateToQuant}
        onNavigateToMarketSector={onNavigateToMarketSector}
      />

      {/* 6-Dim Mid-Short Quant Factor Decomposition */}
      {midShortFactors && (
        <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Layers className="h-4 w-4 text-slate-500" />
                <span>6 维中短线量价因子拆解 ({midShortFactors.asOfDate})</span>
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                综合标签：{midShortFactors.regimeTag} · 综合评分{' '}
                <strong className="font-mono">{midShortFactors.compositeScore ?? '—'}</strong> / 100
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="flex flex-col items-center justify-center rounded-md border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40 lg:col-span-4">
              <div className="mb-1 text-[11px] text-slate-500 dark:text-slate-400">
                6 维雷达画像（点击维度高亮）
              </div>
              <FactorRadarChart
                dimensions={midShortFactors.dimensions}
                activeId={activeFactorId}
                onSelect={(id) => setActiveFactorId((prev) => (prev === id ? null : id))}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-8">
              {midShortFactors.dimensions.map((f) => {
                const isActive = activeFactorId === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActiveFactorId((prev) => (prev === f.id ? null : f.id))}
                    className={`rounded-md border p-3 text-left transition-colors ${
                      isActive
                        ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/35'
                        : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{f.name}</span>
                      <span className="font-mono font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                        {f.score !== null ? `${f.score.toFixed(0)}分` : '—'}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          (f.score ?? 0) >= 65
                            ? 'bg-emerald-500'
                            : (f.score ?? 0) >= 45
                              ? 'bg-sky-500'
                              : 'bg-amber-500'
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, f.score ?? 0))}%` }}
                      />
                    </div>
                    <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                      {f.summary}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* PIT Financial Statements Table */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              东财 PIT 三表核心财务序列 ({financials.length} 期)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              严格按法定公告日 (NOTICE_DATE) 排序，杜绝财报未来函数
            </p>
          </div>
        </div>

        {financials.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            本地尚无该标的财务三表记录，点击「一键同步全维数据」即可自动拉取东方财富三表数据。
          </div>
        ) : (
          <div>
            <FinancialTrendChart financials={financials} />
            <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-slate-200 text-[11px] text-slate-400 dark:border-slate-800">
                <tr>
                  <th className="py-2 font-sans font-medium">报告期</th>
                  <th className="py-2 font-medium">公告披露日</th>
                  <th className="py-2 text-right font-medium">营业收入</th>
                  <th className="py-2 text-right font-medium">归母净利</th>
                  <th className="py-2 text-right font-medium">扣非净利</th>
                  <th className="py-2 text-right font-medium">毛利率</th>
                  <th className="py-2 text-right font-medium">ROE</th>
                  <th className="py-2 text-right font-medium">经营现金流</th>
                  <th className="py-2 text-right font-medium">自由现金流</th>
                  <th className="py-2 text-right font-medium">资产负债率</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {financials.slice(0, 8).map((fin) => (
                  <tr key={`${fin.reportDate}-${fin.disclosedDate}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 font-sans font-medium text-slate-800 dark:text-slate-200">
                      {fin.reportName}
                    </td>
                    <td className="py-2 text-slate-500">{fin.disclosedDate}</td>
                    <td className="py-2 text-right text-slate-800 dark:text-slate-200">
                      {fmtYi(fin.totalOperateIncomeCny)}
                    </td>
                    <td className="py-2 text-right text-slate-800 dark:text-slate-200">
                      {fmtYi(fin.parentNetProfitCny)}
                    </td>
                    <td className="py-2 text-right text-slate-600 dark:text-slate-300">
                      {fmtYi(fin.deductNetProfitCny)}
                    </td>
                    <td className="py-2 text-right text-slate-700 dark:text-slate-200">
                      {fmtPct(fin.grossMarginPct)}
                    </td>
                    <td className="py-2 text-right font-semibold text-sky-700 dark:text-sky-300">
                      {fmtPct(fin.roePct)}
                    </td>
                    <td className="py-2 text-right text-slate-700 dark:text-slate-200">
                      {fmtYi(fin.operatingCashFlowCny)}
                    </td>
                    <td
                      className={`py-2 text-right ${
                        (fin.freeCashFlowCny ?? 0) >= 0
                          ? 'text-slate-800 dark:text-slate-100'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {fmtYi(fin.freeCashFlowCny)}
                    </td>
                    <td className="py-2 text-right text-slate-600 dark:text-slate-300">
                      {fmtPct(fin.debtToAssetPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
