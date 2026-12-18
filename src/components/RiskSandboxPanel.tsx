import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  XCircle,
} from 'lucide-react';
import type {
  KillSwitchState,
  OrderSide,
  PortfolioRecord,
  RiskCheckDecision,
  StStatus,
} from '../domain/types';
import { StockSearchBar } from './StockSearchBar';

type RiskSubTab = 'compliance' | 'kill-switch';

interface RealRiskCheckResponse {
  symbol: string;
  secName: string;
  board: string;
  stStatus: StStatus;
  quote: {
    lastPrice: number | null;
    prevClose: number | null;
    source: string;
    eventTime: string;
    receivedAt: string;
    latencyMs: number;
  } | null;
  limits?: {
    upperLimit: number;
    lowerLimit: number;
    pct: number;
  };
  killSwitch: KillSwitchState;
  portfolioSummary: {
    portfolioId: string;
    portfolioName: string;
    cashCny: number;
    totalEquityCny: number | null;
    sellableShares: number;
    totalShares: number;
    existingValueCny: number;
    maxSinglePositionWeightPct: number;
  };
  decision: RiskCheckDecision;
}

interface SidecarReadinessResponse {
  executionChannel: 'DISABLED_PLAN_ONLY';
  liveBrokerUnlocked: boolean;
  sidecarContractMode: 'READ_ONLY_ONLY';
  blockerReason: string;
  sidecarTemplatePath: string;
  sidecarTemplateExists: boolean;
  sidecarTemplateLines: number;
  sidecarTemplatePreview: string;
  killSwitch: KillSwitchState;
}

function fmtCny(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '¥0.00';
  return `¥${val.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface RiskSandboxPanelProps {
  requestedSymbol?: string;
  onSymbolChange?: (symbol: string) => void;
}

export const RiskSandboxPanel: React.FC<RiskSandboxPanelProps> = ({
  requestedSymbol,
  onSymbolChange,
}) => {
  const [subTab, setSubTab] = useState<RiskSubTab>('compliance');

  // Tab 1: Real Pre-Trade Compliance Check against real portfolio & real quotes
  const [portfolios, setPortfolios] = useState<PortfolioRecord[]>([]);
  const [portfolioId, setPortfolioId] = useState('p-readonly-main');
  const [symbol, setSymbol] = useState(requestedSymbol || '600519.SH');
  const [side, setSide] = useState<OrderSide>('BUY');
  const [limitPrice, setLimitPrice] = useState('');
  const [quantity, setQuantity] = useState('100');
  const [maxQuoteAgeSec, setMaxQuoteAgeSec] = useState('3600');
  const [syncQuote, setSyncQuote] = useState(true);

  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<RealRiskCheckResponse | null>(null);

  // Tab 2: Global Kill Switch & Broker Channel Lock
  const [sidecarInfo, setSidecarInfo] = useState<SidecarReadinessResponse | null>(null);
  const [killReasonInput, setKillReasonInput] = useState('人工风控审查触发全局暂停');
  const [togglingKill, setTogglingKill] = useState(false);
  const [killNotice, setKillNotice] = useState<string | null>(null);
  const [killError, setKillError] = useState<string | null>(null);
  const [showSidecarCode, setShowSidecarCode] = useState(false);

  const loadPortfoliosAndLock = useCallback(async () => {
    try {
      const [pRes, sRes] = await Promise.all([
        fetch('/api/portfolio/list'),
        fetch('/api/m6/readiness'),
      ]);
      if (pRes.ok) {
        const pData = (await pRes.json()) as { portfolios: PortfolioRecord[] };
        setPortfolios(pData.portfolios);
        if (pData.portfolios.length > 0 && !pData.portfolios.some((p) => p.id === portfolioId)) {
          setPortfolioId(pData.portfolios[0].id);
        }
      }
      if (sRes.ok) {
        setSidecarInfo((await sRes.json()) as SidecarReadinessResponse);
      }
    } catch {
      // handled when triggering interactive checks
    }
  }, [portfolioId]);

  const runRealRiskCheck = useCallback(
    async (withSync = syncQuote) => {
      setChecking(true);
      setCheckError(null);
      try {
        const res = await fetch('/api/risk/check-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            portfolioId,
            symbol,
            side,
            limitPriceCny: limitPrice.trim() ? Number(limitPrice) : undefined,
            quantity: Number(quantity) || 100,
            syncQuote: withSync,
            maxQuoteAgeSeconds: Number(maxQuoteAgeSec) || 3600,
          }),
        });
        const data = (await res.json()) as RealRiskCheckResponse & { error?: string };
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setCheckResult(data);
        if (!limitPrice.trim() && data.quote?.lastPrice) {
          setLimitPrice(data.quote.lastPrice.toFixed(2));
        }
      } catch (err) {
        setCheckError(err instanceof Error ? err.message : '事前合规核验失败');
      } finally {
        setChecking(false);
      }
    },
    [portfolioId, symbol, side, limitPrice, quantity, syncQuote, maxQuoteAgeSec],
  );

  useEffect(() => {
    void loadPortfoliosAndLock();
    void runRealRiskCheck(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (requestedSymbol && requestedSymbol !== symbol) {
      setSymbol(requestedSymbol);
      setLimitPrice('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedSymbol]);

  const handleToggleKillSwitch = async (nextActive: boolean) => {
    setTogglingKill(true);
    setKillError(null);
    setKillNotice(null);
    try {
      const res = await fetch('/api/risk/kill-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          active: nextActive,
          reason: killReasonInput,
        }),
      });
      const data = (await res.json()) as { killSwitch?: KillSwitchState; error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setKillNotice(
        nextActive
          ? '全局急停锁已激活，所有计划合规核查将强制拦截新委单。'
          : '全局急停锁已解除，恢复只读合规复核状态。',
      );
      await loadPortfoliosAndLock();
      await runRealRiskCheck(false);
    } catch (err) {
      setKillError(err instanceof Error ? err.message : '切换全局急停锁失败');
    } finally {
      setTogglingKill(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3.5 border-b border-slate-200 pb-4 dark:border-slate-800 sm:gap-4 sm:pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400">
            独立事前合规门禁 · 严格校验实盘账簿余额、T+1 可卖股数、A 股价格笼子与单票仓位上限
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            事前风控核查与实盘安全锁
          </h1>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300 sm:px-3.5">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>实盘委托通道物理锁定 (DISABLED_PLAN_ONLY)</span>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800" role="tablist">
        {[
          { id: 'compliance' as const, label: '实盘事前合规核查', icon: ShieldCheck },
          { id: 'kill-switch' as const, label: '全局急停锁与本机券商接入', icon: Lock },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-[13px] font-medium transition-colors sm:min-h-0 sm:px-4 sm:text-xs ${
                active
                  ? 'border-slate-900 text-slate-900 dark:border-sky-400 dark:text-sky-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'compliance' ? (
        <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
          {/* Left Form: Real Inputs Bound to Real Portfolio & Market Quotes */}
          <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-6 lg:col-span-6">
            <h2 className="border-b border-slate-100 pb-3 text-base font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              计划委托合规参数（联动真实账簿与最新行情）
            </h2>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runRealRiskCheck(syncQuote);
              }}
              className="mt-4 space-y-4 text-xs"
            >
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4">
                <label className="block space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300">核查账簿</span>
                  <select
                    value={portfolioId}
                    onChange={(e) => setPortfolioId(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:min-h-0 sm:text-xs"
                  >
                    {(portfolios.length > 0
                      ? portfolios
                      : [{ id: 'p-readonly-main', name: '个人实盘主账簿', accountType: 'REAL_READONLY', createdAt: '' }]
                    ).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="block space-y-1.5">
                  <span className="block font-medium text-slate-700 dark:text-slate-300">
                    证券标的（代码 / 名称 / 拼音）
                  </span>
                  <StockSearchBar
                    compact
                    selectedSymbol={symbol}
                    allowWatchlistToggle={false}
                    ariaLabel="搜索事前风控核查证券标的"
                    placeholder="搜代码 / 名称 / 拼音..."
                    onSelectSymbol={(sym) => {
                      setSymbol(sym);
                      setLimitPrice('');
                      onSymbolChange?.(sym);
                    }}
                  />
                </div>

                <label className="block space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300">买卖方向</span>
                  <select
                    value={side}
                    onChange={(e) => setSide(e.target.value as OrderSide)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="BUY">BUY（买入）</option>
                    <option value="SELL">SELL（卖出）</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    计划限价 (CNY，留空取现价)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={limitPrice}
                    onChange={(e) => setLimitPrice(e.target.value)}
                    placeholder="留空自动使用最新真实价"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300">计划数量（股）</span>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300">行情最大容忍陈旧度 (秒)</span>
                  <input
                    type="number"
                    min="5"
                    value={maxQuoteAgeSec}
                    onChange={(e) => setMaxQuoteAgeSec(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={syncQuote}
                  onChange={(e) => setSyncQuote(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>核验前先从实测公开源拉取该标的最新实时快照</span>
              </label>

              {checkError && (
                <div className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {checkError}
                </div>
              )}

              <button
                type="submit"
                disabled={checking}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{checking ? '正在同步行情并校验风控规则...' : '执行实盘事前风控核查'}</span>
              </button>
            </form>
          </section>

          {/* Right Result: Deterministic Real Verdict */}
          <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
            <h2 className="border-b border-slate-100 pb-3 text-base font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              独立风控核查裁决
            </h2>

            {!checkResult ? (
              <p className="py-10 text-center text-xs text-slate-500">正在读取账簿与实时行情...</p>
            ) : (
              <div className="mt-4 space-y-5">
                <div
                  className={`flex items-start gap-3 rounded-lg border p-4 ${
                    checkResult.decision.approved
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                  }`}
                >
                  {checkResult.decision.approved ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  ) : (
                    <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">
                      {checkResult.decision.approved
                        ? '事前风控校验通过（允许纳入人工复核计划）'
                        : '事前风控校验拦截（不符合实盘交易规则或资金约束）'}
                    </div>
                    {checkResult.decision.reasons.length > 0 && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
                        {checkResult.decision.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Real Quote & Account Context */}
                <div className="grid grid-cols-2 gap-3 font-mono text-xs tabular-nums sm:grid-cols-3">
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="font-sans text-slate-500 dark:text-slate-400">最新真实价 / 昨收</div>
                    <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                      {checkResult.quote?.lastPrice != null
                        ? `¥${checkResult.quote.lastPrice.toFixed(2)} / ¥${checkResult.quote.prevClose?.toFixed(2) ?? '--'}`
                        : 'UNAVAILABLE'}
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="font-sans text-slate-500 dark:text-slate-400">A 股涨跌停价格笼子</div>
                    <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                      {checkResult.decision.upperLimitPrice > 0
                        ? `¥${checkResult.decision.lowerLimitPrice.toFixed(2)} ~ ¥${checkResult.decision.upperLimitPrice.toFixed(2)}`
                        : '--'}
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="font-sans text-slate-500 dark:text-slate-400">账簿可用现金</div>
                    <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                      {fmtCny(checkResult.portfolioSummary.cashCny)}
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="font-sans text-slate-500 dark:text-slate-400">持有 / T+1 可卖</div>
                    <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                      {checkResult.portfolioSummary.totalShares} / {checkResult.portfolioSummary.sellableShares} 股
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="font-sans text-slate-500 dark:text-slate-400">预计交易金额</div>
                    <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                      {fmtCny(checkResult.decision.estimatedOrderValueCny)}
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="font-sans text-slate-500 dark:text-slate-400">预计单票仓位 / 上限</div>
                    <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                      {(checkResult.decision.projectedWeight * 100).toFixed(1)}% /{' '}
                      {checkResult.portfolioSummary.maxSinglePositionWeightPct}%
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Global Kill Switch Control */}
          <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                全局急停开关 (Kill Switch)
              </h2>
              <span
                className={`font-mono text-xs font-semibold ${
                  sidecarInfo?.killSwitch.active
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {sidecarInfo?.killSwitch.active ? '已激活阻断' : '正常待命'}
              </span>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <p className="leading-relaxed text-slate-600 dark:text-slate-400">
                一旦开启全局急停锁，所有风控门禁核查与再平衡方案生成将强制拦截买入/调仓建议，直至人工解除。
              </p>

              <label className="block space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">操作原因备注</span>
                <input
                  type="text"
                  value={killReasonInput}
                  onChange={(e) => setKillReasonInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              {killError && (
                <div className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {killError}
                </div>
              )}
              {killNotice && (
                <div className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                  {killNotice}
                </div>
              )}

              <div className="flex flex-wrap gap-2.5">
                {sidecarInfo?.killSwitch.active ? (
                  <button
                    type="button"
                    disabled={togglingKill}
                    onClick={() => void handleToggleKillSwitch(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>解除全局急停</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={togglingKill}
                    onClick={() => void handleToggleKillSwitch(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-4 py-2 font-medium text-white hover:bg-rose-600 disabled:opacity-50"
                  >
                    <AlertOctagon className="h-4 w-4" aria-hidden="true" />
                    <span>立即激活全局急停锁</span>
                  </button>
                )}
              </div>

              {sidecarInfo?.killSwitch && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  当前备注：{sidecarInfo.killSwitch.reason} · 更新人：{sidecarInfo.killSwitch.updatedBy}
                </div>
              )}
            </div>
          </section>

          {/* Local Broker Read-Only Sidecar Guide */}
          <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  本机券商只读同步与实盘授权边界
                </h2>
              </div>
              <span className="font-mono text-xs text-amber-700 dark:text-amber-400">
                {sidecarInfo?.executionChannel ?? 'DISABLED_PLAN_ONLY'}
              </span>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50/70 p-4 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
                <ShieldX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p className="leading-relaxed">
                  {sidecarInfo?.blockerReason ??
                    '实盘券商自动委托通道当前物理锁定，所有调仓决策均须人工在券商端核对确认执行。'}
                </p>
              </div>

              {sidecarInfo?.sidecarTemplateExists && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Windows 本机 MiniQMT / XtQuant 只读持仓同步脚本 ({sidecarInfo.sidecarContractMode})
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        本地模板共 {sidecarInfo.sidecarTemplateLines} 行 · 仅查询资金与持仓并导出只读 JSON，不包含下单函数
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSidecarCode((v) => !v)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {showSidecarCode ? '收起脚本内容' : '查看只读同步脚本'}
                    </button>
                  </div>

                  {showSidecarCode && (
                    <pre className="mt-3 max-h-72 overflow-auto rounded border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                      {sidecarInfo.sidecarTemplatePreview}
                    </pre>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
