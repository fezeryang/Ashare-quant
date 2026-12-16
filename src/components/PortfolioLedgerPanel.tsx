import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  PlusCircle,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  ComputedPortfolioState,
  DriftPositionRow,
  LedgerEntry,
  LedgerEntryType,
  PortfolioAlertRecord,
  PortfolioAttributionReport,
  PortfolioPolicy,
  PortfolioRecord,
  TargetWeightEntry,
  TradePlanRecord,
} from '../domain/types';
import {quoteStamp,useMarketFeed} from './MarketFeedStatus';
import { StockSearchBar } from './StockSearchBar';

type PortfolioSubTab = 'ledger' | 'drift' | 'rebalance' | 'attribution';

function StatementForm({snapshot, onSaved}: {snapshot:GovernanceSnapshotPayload; onSaved:(s:GovernanceSnapshotPayload)=>void}) {
  const [cash, setCash] = useState('');
  const [positions, setPositions] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const check = snapshot.external;
  const day = snapshot.computed.asOfDate;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!cash.trim()) throw new Error('请输入对账单中的现金');
      const rows = positions.split(/\r?\n/).filter(line => line.trim()).map((line, i) => {
        const fields = line.trim().split(/[,，\s]+/);
        if (fields.length !== 3 || !fields.slice(1).every(v=>/^\d+$/.test(v))) throw new Error('第 '+(i+1)+' 行应为证券代码、持股数、可卖数');
        return {symbol: fields[0], totalShares:Number(fields[1]), sellableShares:Number(fields[2])};
      });
      const response = await fetch('/api/m4/portfolio/'+encodeURIComponent(snapshot.portfolio.id)+'/statement', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({day, cashCny:Number(cash), positions:rows}),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '对账失败');
      onSaved(data);
    } catch (err) { setError(err instanceof Error ? err.message : '对账失败'); }
    finally { setBusy(false); }
  };
  return <details className="border-y border-slate-200 py-3 text-xs dark:border-slate-700">
    <summary className="cursor-pointer font-medium">
      外部对账 · {day} · {check?.status === 'MATCH' ? '现金与持仓一致' : check?.status === 'MISMATCH' ?
        check.differences.length+' 项差异' : '未提供对账单'}
      {check?.recordedAt && <span className="ml-3 text-slate-500">手工快照 #{check.id} · {new Date(check.recordedAt).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai'})}</span>}
    </summary>
    <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3">
      <label>对账单现金（元）<input className="mt-1 block rounded border bg-transparent px-2 py-2"
        required type="number" min="0" step="0.01" value={cash} onChange={e=>setCash(e.target.value)}/></label>
      <label className="min-w-64 flex-1">持仓清单（证券代码、持股数、可卖数）
        <textarea className="mt-1 block w-full rounded border bg-transparent px-2 py-1 font-mono" rows={2}
          placeholder="每行一只证券 · 空仓留空" value={positions} onChange={e=>setPositions(e.target.value)}/>
      </label>
      <button className="inline-flex items-center gap-2 rounded bg-teal-700 px-3 py-2 font-medium text-white disabled:opacity-50" disabled={busy}>
        <Scale size={15}/>{busy?'核对中':'保存快照并核对'}
      </button>
    </form>
    {error && <p role="alert" className="mt-2 text-rose-600">{error}</p>}
    {check?.status === 'MISMATCH' && <div role="alert" className="mt-2 max-h-36 overflow-auto text-rose-600 dark:text-rose-300">
      <strong>差额（本地账簿减对账单）</strong>
      {check.differences.map(d=><p className="mt-1 tabular-nums" key={d}>{d}</p>)}
    </div>}
  </details>;
}

interface GovernanceSnapshotPayload {
  quoteSyncReport?: Array<{symbol:string;ok:boolean;source:string;eventTime:string|null}>;
  portfolio: PortfolioRecord;
  policy: PortfolioPolicy;
  computed: ComputedPortfolioState;
  external?: TradePlanRecord['external'];
  drift: {
    reconciliationPassed: boolean;
    reconciliationDiffCny: number | null;
    cashPct: number | null;
    maxAbsDriftPct: number | null;
    maxSingleWeightPct: number | null;
    rows: DriftPositionRow[];
    alerts: PortfolioAlertRecord[];
  };
  alerts: PortfolioAlertRecord[];
  tradePlans: TradePlanRecord[];
}

export const PortfolioLedgerPanel = ({portfolioId='p-readonly-main', onPortfolio}:{portfolioId?:string;onPortfolio?:(id:string)=>void}) => {
  const [portfolios, setPortfolios] = useState<PortfolioRecord[]>([]);
  const [activePortfolioId, setActivePortfolioId] = useState(portfolioId);
  const [activeSubTab, setActiveSubTab] = useState<PortfolioSubTab>('ledger');

  const [activePortfolio, setActivePortfolio] = useState<PortfolioRecord | null>(null);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [reversals, setReversals] = useState<Array<{
    id: number; tradeDate: string; entryType: string; symbol: string | null;
    cashDeltaCny: number; reason: string; reversedAt: string;
  }>>([]);
  const [reversing, setReversing] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [computed, setComputed] = useState<ComputedPortfolioState | null>(null);
  const [monitor, setMonitor] = useState<GovernanceSnapshotPayload | null>(null);

  const [loading, setLoading] = useState(false);
  const [syncingQuotes, setSyncingQuotes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Ledger Entry Form state
  const [entryType, setEntryType] = useState<LedgerEntryType>('DEPOSIT');
  const [tradeDate, setTradeDate] = useState(() =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date()),
  );
  const [symbol, setSymbol] = useState('600519.SH');
  const [quantity, setQuantity] = useState(100);
  const [priceCny, setPriceCny] = useState('');
  const [amountCny, setAmountCny] = useState(500000);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Policy & Target Weights Editor state
  const [maxSingleCap, setMaxSingleCap] = useState(25);
  const [minCashBuffer, setMinCashBuffer] = useState(10);
  const [maxDrawdown, setMaxDrawdown] = useState(15);
  const [driftThreshold, setDriftThreshold] = useState(3);
  const [minTradeAmt, setMinTradeAmt] = useState(2000);
  const [slippageBps, setSlippageBps] = useState(10);
  const [targetWeights, setTargetWeights] = useState<TargetWeightEntry[]>([]);
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Rebalance TradePlan state
  const [syncBeforePlan, setSyncBeforePlan] = useState(true);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<TradePlanRecord | null>(null);

  // Portfolio Attribution (TWR / XIRR / Historical NAV / Counterfactuals)
  const [attrBenchmark, setAttrBenchmark] = useState('000001.SH');
  const [attrReport, setAttrReport] = useState<PortfolioAttributionReport | null>(null);
  const [attrLoading, setAttrLoading] = useState(false);

  const applyMonitorState = (gov: GovernanceSnapshotPayload) => {
    setMonitor(gov);
    setActivePortfolio(gov.portfolio);
    setComputed(gov.computed);
    setMaxSingleCap(gov.policy.maxSinglePositionWeightPct);
    setMinCashBuffer(gov.policy.minCashBufferPct);
    setMaxDrawdown(gov.policy.maxPortfolioDrawdownPct);
    setDriftThreshold(gov.policy.driftThresholdPct);
    setMinTradeAmt(gov.policy.minTradeAmountCny);
    setSlippageBps(gov.policy.slippageBps);
    setTargetWeights(gov.policy.targetWeights);
    if (gov.tradePlans.length > 0) {
      setSelectedPlan(gov.tradePlans[0]);
    } else {
      setSelectedPlan(null);
    }
  };

  const loadPortfolios = async () => {
    const res = await fetch('/api/portfolio/list');
    if (res.ok) {
      const data = (await res.json()) as { portfolios: PortfolioRecord[] };
      setPortfolios(data.portfolios);
    }
  };

  const loadAllForPortfolio = async (pid: string, syncQuotes = false) => {
    if (syncQuotes) {
      setSyncingQuotes(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const [stateRes, monitorRes] = await Promise.all([
        fetch(`/api/portfolio/${encodeURIComponent(pid)}/state`),
        fetch(
          `/api/m4/portfolio/${encodeURIComponent(pid)}/monitor${syncQuotes ? '?syncQuotes=1' : ''}`,
        ),
      ]);
      const stateData = await stateRes.json();
      if (!stateRes.ok) throw new Error(stateData.error || `HTTP ${stateRes.status}`);
      setEntries(stateData.entries as LedgerEntry[]);
      setReversals(stateData.reversals ?? []);
      setReversing(null);

      const monitorData = await monitorRes.json();
      if (!monitorRes.ok) throw new Error(monitorData.error || `HTTP ${monitorRes.status}`);
      applyMonitorState(monitorData as GovernanceSnapshotPayload);
      if (syncQuotes) {
        const missing = (monitorData as GovernanceSnapshotPayload).quoteSyncReport?.filter(row=>!row.ok);
        setNotice(missing?.length?'已重算组合。缺少有效报价的标的有 '+missing.map(row=>row.symbol).join('、'):'已核对持仓与目标报价。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载组合账簿状态失败');
    } finally {
      setLoading(false);
      setSyncingQuotes(false);
    }
  };

  const loadAttribution = async (pid: string, benchmark = attrBenchmark, syncBars = false) => {
    setAttrLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/m7/portfolio/${encodeURIComponent(pid)}/attribution?benchmark=${encodeURIComponent(benchmark)}${syncBars ? '&syncBars=1' : ''}`,
      );
      const data = (await res.json()) as { report?: PortfolioAttributionReport; error?: string };
      if (!res.ok || !data.report) throw new Error(data.error || `HTTP ${res.status}`);
      setAttrReport(data.report);
      if (syncBars) {
        setNotice(`已同步组合与基准 (${benchmark}) 历史日线并重算 TWR / XIRR 绩效归因。`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载组合绩效归因失败');
    } finally {
      setAttrLoading(false);
    }
  };

  useEffect(() => {
    void loadPortfolios();
    void loadAllForPortfolio(portfolioId);
  }, []);

  const {status:feed,offline}=useMarketFeed();
  const [refreshError,setRefreshError]=useState(false);
  const lastBatch=React.useRef('');
  const paused=loading||syncingQuotes||submitting||savingPolicy||generatingPlan||reversing!==null;
  useEffect(()=>{
    if(!feed||paused||!monitor||monitor.portfolio.id!==activePortfolioId||document.hidden)return;
    const batch=[activePortfolioId,feed.session.day,feed.state,feed.seq,feed.receivedAt,feed.valid,feed.closeDay].join('|');
    if(lastBatch.current===batch&&!refreshError)return;
    const controller=new AbortController();
    // Read-only recalculation. Keep unsaved policy edits, ledger forms and selected trade plans intact.
    const refresh=async()=>{
      try {
        const res=await fetch('/api/m4/portfolio/'+encodeURIComponent(activePortfolioId)+'/monitor?readOnly=1',{
          cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)]),
        });
        if(!res.ok)throw Error();
        const next:GovernanceSnapshotPayload=await res.json();
        if(next.portfolio.id!==activePortfolioId||!next.computed||!next.drift)throw Error();
        if(controller.signal.aborted)return;
        lastBatch.current=batch;
        setRefreshError(false);
        setComputed(next.computed);
        setMonitor(next);
      }catch{if(!controller.signal.aborted)setRefreshError(true)}
    };
    void refresh();
    return ()=>controller.abort();
  },[activePortfolioId,feed,monitor?.portfolio.id,paused,refreshError]);
  const staleMarks=offline||refreshError;
  const marks=new Map(monitor?.quoteSyncReport?.map(mark=>[mark.symbol,mark]));
  const priceTime=(id:string,eventTime?:string|null)=>{
    const mark=marks.get(id);
    return eventTime||mark?.ok?<small title={mark?.source} className="block text-xs text-slate-500 dark:text-slate-400">
      {quoteStamp(eventTime??mark?.eventTime)}
    </small>:null;
  };

  const handleSelectPortfolio = (pid: string) => {
    setActivePortfolioId(pid);
    onPortfolio?.(pid);
    setNotice(null);
    void loadAllForPortfolio(pid);
    if (activeSubTab === 'attribution') {
      void loadAttribution(pid, attrBenchmark, false);
    }
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const payload =
        entryType === 'BUY' || entryType === 'SELL'
          ? { entryType, symbol, tradeDate, quantity, priceCny:Number(priceCny), note }
          : {
              entryType,
              symbol: entryType === 'DIVIDEND' ? symbol : undefined,
              tradeDate,
              amountCny,
              note,
            };

      const res = await fetch(`/api/portfolio/${encodeURIComponent(activePortfolioId)}/entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setEntries(data.entries as LedgerEntry[]);
      setComputed(data.computed as ComputedPortfolioState);
      setNote('');
      setNotice('流水已记入账簿，正在同步更新偏离度与预警状态。');
      const mRes = await fetch(`/api/m4/portfolio/${encodeURIComponent(activePortfolioId)}/monitor`);
      if (mRes.ok) {
        applyMonitorState((await mRes.json()) as GovernanceSnapshotPayload);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '流水记录失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverseEntry = async (entryId: number) => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/portfolio/${encodeURIComponent(activePortfolioId)}/entries/${entryId}`,
        { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setEntries(data.entries as LedgerEntry[]);
      setReversals(data.reversals ?? []);
      setReversing(null);
      setReason('');
      setNotice('流水已冲销，原始记录已保留');
      setComputed(data.computed as ComputedPortfolioState);
      const mRes = await fetch(`/api/m4/portfolio/${encodeURIComponent(activePortfolioId)}/monitor`);
      if (mRes.ok) {
        applyMonitorState((await mRes.json()) as GovernanceSnapshotPayload);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '冲销流水失败');
    }
  };

  const handleAddTargetRow = () => {
    const candidates = ['600519.SH', '600036.SH', '000858.SZ', '300750.SZ', '601318.SH'];
    const unused = candidates.find((c) => !targetWeights.some((t) => t.symbol === c)) ?? '600900.SH';
    setTargetWeights((prev) => [
      ...prev,
      { symbol: unused, targetWeightPct: 10, rationale: '核心配置标的' },
    ]);
  };

  const handleRemoveTargetRow = (idx: number) => {
    setTargetWeights((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateTargetField = (
    idx: number,
    field: keyof TargetWeightEntry,
    value: string | number,
  ) => {
    setTargetWeights((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)),
    );
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/m4/portfolio/${encodeURIComponent(activePortfolioId)}/policy`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maxSinglePositionWeightPct: maxSingleCap,
          minCashBufferPct: minCashBuffer,
          maxPortfolioDrawdownPct: maxDrawdown,
          driftThresholdPct: driftThreshold,
          minTradeAmountCny: minTradeAmt,
          slippageBps,
          targetWeights,
          syncQuotes: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      applyMonitorState(data as GovernanceSnapshotPayload);
      setNotice('投资政策与目标权重已持久化至 SQLite，漂移监控及预警已重算。');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存投资政策失败');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleAckAlert = async (alertId: string) => {
    setError(null);
    try {
      const res = await fetch(
        `/api/m4/portfolio/${encodeURIComponent(activePortfolioId)}/alerts/${encodeURIComponent(alertId)}/ack`,
        { method: 'POST' },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setMonitor((prev) =>
        prev ? { ...prev, alerts: data.alerts as PortfolioAlertRecord[] } : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '确认预警失败');
    }
  };

  const handleGenerateTradePlan = async () => {
    setGeneratingPlan(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/m4/portfolio/${encodeURIComponent(activePortfolioId)}/trade-plan`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ syncQuotes: syncBeforePlan }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const payload = data as { plan: TradePlanRecord; snapshot: GovernanceSnapshotPayload };
      applyMonitorState(payload.snapshot);
      setSelectedPlan(payload.plan);
      setNotice(`已生成并审计再平衡方案 ${payload.plan.planId}（只生成方案，实盘通道物理锁定）。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成再平衡方案失败');
    } finally {
      setGeneratingPlan(false);
    }
  };

  const handleExportCsv = () => {
    const header =
      'id,trade_date,entry_type,symbol,quantity,price_cny,fee_cny,tax_cny,cash_delta_cny,note\n';
    const rows = entries
      .map(
        (e) =>
          `${e.id},${e.tradeDate},${e.entryType},${e.symbol ?? ''},${e.quantity},${e.priceCny},${e.feeCny},${e.taxCny},${e.cashDeltaCny},"${e.note.replace(/"/g, '""')}"`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledger-${activePortfolioId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const unackedAlertCount = (monitor?.alerts ?? []).filter((a) => !a.acknowledged).length;
  const totalTargetWeightPct = targetWeights.reduce((acc, t) => acc + (Number(t.targetWeightPct) || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header & Portfolio Account Switcher */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            持仓与资金流水 · 实盘委托已锁定
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            投资组合管理、漂移监控与再平衡方案台
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
            {portfolios.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPortfolio(p.id)}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activePortfolioId === p.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadAllForPortfolio(activePortfolioId, true)}
            disabled={syncingQuotes}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingQuotes ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{syncingQuotes ? '同步报价中...' : '核对组合报价'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={entries.length === 0}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>导出 CSV</span>
          </button>
        </div>
      </div>

      {/* Sub-tab Switcher */}
      <div
        role="tablist"
        aria-label="组合管理功能子页签"
        className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'ledger'}
          onClick={() => setActiveSubTab('ledger')}
          className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            activeSubTab === 'ledger'
              ? 'bg-slate-900 text-white dark:bg-sky-600'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Scale className="h-3.5 w-3.5" aria-hidden="true" />
          <span>账簿对账与流水</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'drift'}
          onClick={() => setActiveSubTab('drift')}
          className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            activeSubTab === 'drift'
              ? 'bg-slate-900 text-white dark:bg-sky-600'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            目标权重与漂移监控
            {unackedAlertCount > 0 ? ` (${unackedAlertCount} 预警)` : ''}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'rebalance'}
          onClick={() => setActiveSubTab('rebalance')}
          className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            activeSubTab === 'rebalance'
              ? 'bg-slate-900 text-white dark:bg-sky-600'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>再平衡 TradePlan 与风控门</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'attribution'}
          onClick={() => {
            setActiveSubTab('attribution');
            void loadAttribution(activePortfolioId, attrBenchmark, false);
          }}
          className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            activeSubTab === 'attribution'
              ? 'bg-slate-900 text-white dark:bg-sky-600'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
          <span>绩效归因与 TWR/XIRR</span>
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {staleMarks&&<p role="alert" style={{color:'var(--warning)'}}>STALE · 暂时无法核对组合，以下市值、净值和漂移数据仅供回看。</p>}
      {/* 4-column Accounting KPI Strip (Always visible across tabs) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            账面可用现金 (CNY)
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {loading || !computed
              ? (loading?'…':'—') : !entries.length ? '暂无流水'
              : `¥${computed.cashCny.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`}
          </div>
          <div className="mt-1.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            现金占比 {entries.length>0 && monitor?.drift.cashPct !== null && monitor?.drift.cashPct !== undefined ? `${monitor.drift.cashPct.toFixed(2)}%` : '-'} · {activePortfolio?.accountType ?? '-'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            持仓市值 (CNY)
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {loading || !computed
              ? (loading?'…':'—') : !entries.length ? '暂无流水'
              : computed.totalMarketValueCny !== null
                ? `¥${computed.totalMarketValueCny.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`
                : 'UNAVAILABLE'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {computed?.totalMarketValueCny === null
              ? '有持仓缺价，暂不汇总市值'
              : staleMarks?'STALE · 上次估值':feed?.session.active?'按后台有效报价估值':'按最近有效收盘估值'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            账簿总净值与对账
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {loading || !computed
              ? (loading?'…':'—') : !entries.length ? '暂无流水'
              : computed.totalEquityCny !== null
                ? `¥${computed.totalEquityCny.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`
                : 'UNAVAILABLE'}
          </div>
          <div
            className={`mt-1.5 font-mono text-xs tabular-nums ${
              monitor?.external?.status === 'MISMATCH' ? 'text-rose-700 dark:text-rose-300'
                : monitor?.drift.reconciliationPassed && monitor.external?.status === 'MATCH'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {!entries.length ? '尚未录入资金或交易' : monitor?.drift.reconciliationPassed
              ? `账内差额 ¥${(monitor.drift.reconciliationDiffCny ?? 0).toFixed(2)} · ${monitor.external?.status === 'MATCH' ? '已核对' : monitor.external?.status === 'MISMATCH' ? '外部差异待核' : '未核对外部记录'}`
              : '缺有效报价，账内差额待核'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            最大偏离 / 风险状态
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {loading || !computed ? '—' : !computed.positions.length ? '暂无持仓' : monitor?.drift.maxAbsDriftPct !== null && monitor?.drift.maxAbsDriftPct !== undefined
              ? `±${monitor.drift.maxAbsDriftPct.toFixed(2)}%`
              : 'UNAVAILABLE'}
          </div>
          <div className="mt-1.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            单票最大 {computed?.positions.length && computed.positions.length>0 && monitor?.drift.maxSingleWeightPct !== null && monitor?.drift.maxSingleWeightPct !== undefined ? `${monitor.drift.maxSingleWeightPct.toFixed(2)}%` : '-'} · 未确认预警 {unackedAlertCount}
          </div>
        </div>
      </div>

      {activeSubTab === 'ledger' && monitor && monitor.portfolio.id === activePortfolioId && (
        <StatementForm key={activePortfolioId} snapshot={monitor} onSaved={applyMonitorState} />
      )}
      {activeSubTab === 'ledger' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              录入真实资金与交割流水
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              自动校验 100 股整手、T+1 可卖股数与可用现金；按万2.5佣金(最低5元)+千0.5卖出印花税测算费用
            </p>

            <form onSubmit={handleSubmitEntry} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="ledger-type" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  流水类型
                </label>
                <select
                  id="ledger-type"
                  value={entryType}
                  onChange={(e) => setEntryType(e.target.value as LedgerEntryType)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="DEPOSIT">银证转入 / 入金 (DEPOSIT)</option>
                  <option value="BUY">证券买入 (BUY)</option>
                  <option value="SELL">证券卖出 (SELL)</option>
                  <option value="DIVIDEND">现金分红 (DIVIDEND)</option>
                  <option value="WITHDRAW">银证转出 / 出金 (WITHDRAW)</option>
                </select>
              </div>

              <div>
                <label htmlFor="ledger-date" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  发生日期 (Asia/Shanghai)
                </label>
                <input
                  id="ledger-date"
                  type="date"
                  value={tradeDate}
                  onChange={(e) => setTradeDate(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 dark:[color-scheme:dark] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {(entryType === 'BUY' || entryType === 'SELL' || entryType === 'DIVIDEND') && (
                <div>
                  <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    证券标的（代码 / 名称 / 拼音）
                  </span>
                  <StockSearchBar
                    compact
                    selectedSymbol={symbol}
                    allowWatchlistToggle={false}
                    ariaLabel="选择交易流水证券标的"
                    placeholder="搜代码 / 名称 / 拼音..."
                    onSelectSymbol={(sym) => { setSymbol(sym); setPriceCny(''); }}
                  />
                </div>
              )}

              {entryType === 'BUY' || entryType === 'SELL' ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ledger-qty" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      成交股数
                    </label>
                    <input
                      id="ledger-qty"
                      type="number"
                      min="1"
                      step="1"
                      value={quantity}
                      onChange={(e) => setQuantity(Number(e.target.value))}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="ledger-price" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      成交均价 (CNY)
                    </label>
                    <input
                      id="ledger-price"
                      type="number"
                      step="0.01"
                      value={priceCny}
                      required min="0.01" placeholder="按成交记录填写"
                      onChange={(e) => setPriceCny(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label htmlFor="ledger-amt" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    金额 (CNY)
                  </label>
                  <input
                    id="ledger-amt"
                    type="number"
                    step="0.01"
                    value={amountCny}
                    onChange={(e) => setAmountCny(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <label htmlFor="ledger-note" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  投资逻辑或对账备注
                </label>
                <input
                  id="ledger-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="例如：初始建仓 / 待补充买入逻辑"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>{submitting ? '核对并记账...' : '核对并记入账簿'}</span>
              </button>
            </form>
          </section>

          <div className="space-y-6 lg:col-span-8">
            <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  当前持仓明细（含 T+1 可卖股数）
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {computed?.positions.length ?? 0} 个持仓标的
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <tr className="whitespace-nowrap">
                      <th className="px-4 py-2.5 font-medium">标的</th>
                      <th className="px-4 py-2.5 font-medium text-right">总持仓</th>
                      <th className="px-4 py-2.5 font-medium text-right">T+1 可卖</th>
                      <th className="px-4 py-2.5 font-medium text-right">成本均价</th>
                      <th className="px-4 py-2.5 font-medium text-right">估值价 · 上海时间</th>
                      <th className="px-4 py-2.5 font-medium text-right">持仓市值</th>
                      <th className="px-4 py-2.5 font-medium text-right">浮动盈亏</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(computed?.positions ?? []).map((pos) => (
                      <tr key={pos.symbol}>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{pos.name}</div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{pos.symbol}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {pos.totalShares}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {pos.sellableShares}
                          {pos.t0FrozenShares > 0 && (
                            <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                              冻结 {pos.t0FrozenShares}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {pos.avgCostCny.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {pos.marketPriceCny !== null ? pos.marketPriceCny.toFixed(2) : 'UNAVAILABLE'}
                          {priceTime(pos.symbol,pos.marketPriceAsOf)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {pos.marketValueCny !== null
                            ? `¥${pos.marketValueCny.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`
                            : '-'}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums ${
                            pos.unrealizedPnlCny === null
                              ? 'text-slate-500'
                              : pos.unrealizedPnlCny >= 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {pos.unrealizedPnlCny !== null
                            ? `${pos.unrealizedPnlCny >= 0 ? '+' : ''}${pos.unrealizedPnlCny.toFixed(2)} (${pos.unrealizedPnlPct?.toFixed(2)}%)`
                            : '无行情估值'}
                        </td>
                      </tr>
                    ))}
                    {(!computed || computed.positions.length === 0) && (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                          当前账簿暂无持仓。可在左侧先录入入金（DEPOSIT），再录入买入流水进行对账核算。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  有效流水
                </h2>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {entries.length} 笔记录
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <tr className="whitespace-nowrap">
                      <th className="px-4 py-2.5 font-medium">日期</th>
                      <th className="px-4 py-2.5 font-medium">类型</th>
                      <th className="px-4 py-2.5 font-medium">标的</th>
                      <th className="px-4 py-2.5 font-medium text-right">股数</th>
                      <th className="px-4 py-2.5 font-medium text-right">单价</th>
                      <th className="px-4 py-2.5 font-medium text-right">税费</th>
                      <th className="px-4 py-2.5 font-medium text-right">现金变动</th>
                      <th className="px-4 py-2.5 font-medium">备注</th>
                      <th className="px-4 py-2.5 font-medium text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {entries
                      .slice()
                      .reverse()
                      .map((entry) => (
                        <tr key={entry.id}>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {entry.tradeDate}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                            {entry.entryType}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                            {entry.symbol ?? '-'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                            {entry.quantity > 0 ? entry.quantity : '-'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                            {entry.priceCny > 0 ? entry.priceCny.toFixed(2) : '-'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                            {(entry.feeCny + entry.taxCny).toFixed(2)}
                          </td>
                          <td
                            className={`whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium tabular-nums ${
                              entry.cashDeltaCny >= 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {entry.cashDeltaCny >= 0
                              ? `+${entry.cashDeltaCny.toFixed(2)}`
                              : entry.cashDeltaCny.toFixed(2)}
                          </td>
                          <td className="max-w-[160px] truncate px-4 py-2.5 text-slate-600 dark:text-slate-400">
                            {entry.note || '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => { setReversing(entry.id); setReason(''); }}
                              title="冲销并保留原流水"
                              aria-label={`冲销流水 #${entry.id}`}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                            >
                              <span className="text-xs">冲销</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    {entries.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                          暂无资金或成交流水记录。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {reversing !== null && (
                <form className="flex flex-wrap items-center gap-2 border-t p-3 text-xs" onSubmit={(event) => {
                  event.preventDefault();
                  void handleReverseEntry(reversing);
                }}>
                  <label htmlFor="reversal-reason">冲销 #{reversing}</label>
                  <input id="reversal-reason" className="min-w-40 flex-1 rounded border bg-transparent px-2 py-1.5"
                    autoFocus required maxLength={300} placeholder="冲销原因" value={reason}
                    onChange={(e) => setReason(e.target.value)} />
                  <button type="submit" disabled={!reason.trim()} className="rounded bg-rose-700 px-3 py-1.5 text-white disabled:opacity-50">确认冲销</button>
                  <button type="button" onClick={() => setReversing(null)}>取消</button>
                </form>
              )}
              {reversals.length > 0 && (
                <details className="border-t p-3 text-xs">
                  <summary className="cursor-pointer">冲销历史 · {reversals.length} 笔</summary>
                  {reversals.map((r) => (
                    <p key={r.id} className="mt-2 break-all tabular-nums">
                      #{r.id} · {r.tradeDate} · {r.symbol ?? r.entryType} · 原金额 ¥{r.cashDeltaCny.toFixed(2)}
                      {' · '}{r.reason} · {new Date(r.reversedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
                    </p>
                  ))}
                </details>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: Target Weight Policy, Drift Monitor & Deduplicated Alerts */}
      {activeSubTab === 'drift' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
            <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                投资政策与风控黑线参数 ({activePortfolio?.name ?? activePortfolioId})
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                所有阈值即时约束漂移预警与再平衡事前风控门，持久化于 SQLite。
              </p>
            </div>

            <form onSubmit={handleSavePolicy} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pol-single-cap" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    单票持仓黑线上限 (%)
                  </label>
                  <input
                    id="pol-single-cap"
                    type="number"
                    step="0.5"
                    value={maxSingleCap}
                    onChange={(e) => setMaxSingleCap(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="pol-cash-floor" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    最低现金缓冲下限 (%)
                  </label>
                  <input
                    id="pol-cash-floor"
                    type="number"
                    step="0.5"
                    value={minCashBuffer}
                    onChange={(e) => setMinCashBuffer(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="pol-drift-thresh" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    偏离触发阈值 (±%)
                  </label>
                  <input
                    id="pol-drift-thresh"
                    type="number"
                    step="0.5"
                    value={driftThreshold}
                    onChange={(e) => setDriftThreshold(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="pol-dd-limit" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    组合回撤预警 (%)
                  </label>
                  <input
                    id="pol-dd-limit"
                    type="number"
                    step="0.5"
                    value={maxDrawdown}
                    onChange={(e) => setMaxDrawdown(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="pol-min-trade" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    最小调仓门槛 (CNY)
                  </label>
                  <input
                    id="pol-min-trade"
                    type="number"
                    step="500"
                    value={minTradeAmt}
                    onChange={(e) => setMinTradeAmt(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="pol-slippage" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    预估冲击滑点 (bps)
                  </label>
                  <input
                    id="pol-slippage"
                    type="number"
                    step="1"
                    value={slippageBps}
                    onChange={(e) => setSlippageBps(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    目标权重分配方案
                  </span>
                  <button
                    type="button"
                    onClick={handleAddTargetRow}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>添加标的</span>
                  </button>
                </div>

                <div className="mt-2.5 space-y-2">
                  {targetWeights.map((row, idx) => (
                    <div
                      key={`${row.symbol}-${idx}`}
                      className="grid grid-cols-12 items-center gap-2 rounded border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950"
                    >
                      <input
                        aria-label={`目标标的 ${idx + 1} 代码`}
                        type="text"
                        value={row.symbol}
                        onChange={(e) => handleUpdateTargetField(idx, 'symbol', e.target.value)}
                        className="col-span-4 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <input
                        aria-label={`目标标的 ${idx + 1} 权重百分比`}
                        type="number"
                        step="0.5"
                        value={row.targetWeightPct}
                        onChange={(e) =>
                          handleUpdateTargetField(idx, 'targetWeightPct', Number(e.target.value))
                        }
                        className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <input
                        aria-label={`目标标的 ${idx + 1} 配置依据`}
                        type="text"
                        value={row.rationale}
                        onChange={(e) => handleUpdateTargetField(idx, 'rationale', e.target.value)}
                        placeholder="配置依据"
                        className="col-span-4 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveTargetRow(idx)}
                        aria-label={`删除目标权重 ${row.symbol}`}
                        className="col-span-1 flex justify-center rounded p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  {targetWeights.length === 0 && (
                    <div className="rounded border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      尚未设定目标权重。点击上方「添加标的」设定组合配置权重。
                    </div>
                  )}
                </div>

                <div className="mt-2.5 flex items-center justify-between font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                  <span>权益权重合计：{totalTargetWeightPct.toFixed(1)}%</span>
                  <span>
                    剩余现金目标：{(100 - totalTargetWeightPct).toFixed(1)}%（下限 {minCashBuffer.toFixed(1)}%）
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingPolicy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{savingPolicy ? '保存并重算中...' : '保存政策并重算漂移'}</span>
              </button>
            </form>
          </section>

          <div className="space-y-6 lg:col-span-7">
            {/* Drift Monitor Table */}
            <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  持仓目标权重与漂移监控矩阵
                </h2>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  触发阈值 ±{driftThreshold.toFixed(1)}% · 单票黑线 ≤{maxSingleCap.toFixed(1)}%
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <tr className="whitespace-nowrap">
                      <th className="px-4 py-2.5 font-medium">标的</th>
                      <th className="px-4 py-2.5 font-medium text-right">估值价 · 上海时间</th>
                      <th className="px-4 py-2.5 font-medium text-right">实际权重</th>
                      <th className="px-4 py-2.5 font-medium text-right">目标权重</th>
                      <th className="px-4 py-2.5 font-medium text-right">偏离</th>
                      <th className="px-4 py-2.5 font-medium text-right">T+1 冻结</th>
                      <th className="px-4 py-2.5 font-medium">风控判定</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(monitor?.drift.rows ?? []).map((row) => (
                      <tr
                        key={row.symbol}
                        className={row.breachesSingleCap ? 'bg-rose-50/50 dark:bg-rose-950/20' : ''}
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{row.name}</div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{row.symbol}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {row.marketPriceCny !== null ? row.marketPriceCny.toFixed(2) : 'UNAVAILABLE'}
                          {priceTime(row.symbol)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {row.actualWeightPct !== null ? `${row.actualWeightPct.toFixed(2)}%` : '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {row.targetWeightPct.toFixed(2)}%
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-medium ${
                            row.driftPct === null
                              ? 'text-slate-400'
                              : Math.abs(row.driftPct) >= driftThreshold
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {row.driftPct !== null
                            ? `${row.driftPct >= 0 ? '+' : ''}${row.driftPct.toFixed(2)}%`
                            : '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {row.t0FrozenShares > 0 ? `${row.t0FrozenShares} 股` : '0'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs font-medium">
                          {row.breachesSingleCap ? (
                            <span className="text-rose-700 dark:text-rose-400">突破单票黑线</span>
                          ) : row.needsRebalance ? (
                            <span className="text-amber-700 dark:text-amber-400">建议再平衡</span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400">正常区间</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {(!monitor || monitor.drift.rows.length === 0) && (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                          当前暂无持仓与目标权重标的。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Deduplicated Alerts Feed */}
            <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    去重组合风控预警台账
                  </h2>
                </div>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {monitor?.alerts.length ?? 0} 条记录
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(monitor?.alerts ?? []).map((al) => (
                  <div
                    key={al.alertId}
                    className={`flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center ${
                      al.acknowledged ? 'opacity-65' : ''
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-mono font-semibold ${
                            al.severity === 'CRITICAL'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          [{al.severity}] {al.alertType}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {al.tradeDate}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                        {al.message}
                      </p>
                    </div>
                    <div className="shrink-0">
                      {al.acknowledged ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-xs text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>已确认</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleAckAlert(al.alertId)}
                          className="whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          确认已知晓
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {(!monitor || monitor.alerts.length === 0) && (
                  <div className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    当前组合各项风控指标均满足黑线约束，暂无触发预警。
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 3: Rebalance TradePlan Comparison & Independent Pre-Trade Risk Gate */}
      {activeSubTab === 'rebalance' && (
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Lock className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>实盘执行通道物理锁定 (DISABLED_PLAN_ONLY)</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                再平衡引擎对比「维持现状 vs 调仓方案」，独立风控门强制拦截 T+1 冻结、零股、缺价与突破黑线行为。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={syncBeforePlan}
                  onChange={(e) => setSyncBeforePlan(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>生成前核对组合报价</span>
              </label>
              <button
                type="button"
                onClick={() => void handleGenerateTradePlan()}
                disabled={generatingPlan}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>
                  {generatingPlan
                    ? '正在演算风控与调仓方案...'
                    : '生成再平衡 TradePlan（含维持现状对照）'}
                </span>
              </button>
            </div>
          </div>

          {selectedPlan ? (
            <>
              {/* Independent Risk Gate Verdict */}
              <div
                className={`rounded-lg border p-5 ${
                  selectedPlan.riskStatus === 'RISK_APPROVED'
                    ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/30'
                    : 'border-rose-300 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30'
                }`}
              >
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2 text-base font-semibold">
                    {selectedPlan.riskStatus === 'RISK_APPROVED' ? (
                      <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="h-5 w-5 text-rose-700 dark:text-rose-400" aria-hidden="true" />
                    )}
                    <span
                      className={
                        selectedPlan.riskStatus === 'RISK_APPROVED'
                          ? 'text-emerald-900 dark:text-emerald-200'
                          : 'text-rose-900 dark:text-rose-200'
                      }
                    >
                      {selectedPlan.riskStatus === 'RISK_APPROVED' ? '组合试算通过 · 仅供研究' : '组合试算未通过'}
                      <small className="ml-2">{selectedPlan.external?.status === 'MATCH' ? '外部核对一致' :
                        selectedPlan.external?.status === 'MISMATCH' ? '外部差异待核' : '未核对外部记录'}</small>
                    </span>
                  </div>
                  <div className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                    方案 {selectedPlan.planId} · 基准日 {selectedPlan.asOfDate} · 通道 {selectedPlan.executionChannelStatus}
                  </div>
                </div>

                <p className="mt-2 text-xs font-medium text-slate-800 dark:text-slate-200">
                  换手必要性评估：{selectedPlan.worthTrading ? '建议调仓' : '低效换手观察'} —{' '}
                  {selectedPlan.worthTradingReason}
                </p>

                {selectedPlan.riskReasons.length > 0 && (
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-rose-800 dark:text-rose-300">
                    {selectedPlan.riskReasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Side-by-Side Comparison: HOLD_UNCHANGED vs REBALANCE_PROPOSED */}
              <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    维持现状 vs 再平衡调仓方案（全要素摩擦对比）
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <tr className="whitespace-nowrap">
                        <th className="px-4 py-2.5 font-medium">方案对比维度</th>
                        <th className="px-4 py-2.5 font-medium text-right">
                          {selectedPlan.holdBaseline.label}
                        </th>
                        <th className="px-4 py-2.5 font-medium text-right">
                          {selectedPlan.proposedPlan.label}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                      <tr>
                        <td className="px-4 py-2.5 font-sans text-slate-700 dark:text-slate-300">
                          计划委托笔数
                        </td>
                        <td className="px-4 py-2.5 text-right">{selectedPlan.holdBaseline.tradeCount}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{selectedPlan.proposedPlan.tradeCount}</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-sans text-slate-700 dark:text-slate-300">
                          双边换手率
                        </td>
                        <td className="px-4 py-2.5 text-right">{selectedPlan.holdBaseline.turnoverPct.toFixed(2)}%</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{selectedPlan.proposedPlan.turnoverPct.toFixed(2)}%</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-sans text-slate-700 dark:text-slate-300">
                          显性佣金 + 印花税 + 过户费
                        </td>
                        <td className="px-4 py-2.5 text-right">¥{selectedPlan.holdBaseline.totalFeeAndTaxCny.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">¥{selectedPlan.proposedPlan.totalFeeAndTaxCny.toFixed(2)}</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-sans text-slate-700 dark:text-slate-300">
                          预估滑点成本
                        </td>
                        <td className="px-4 py-2.5 text-right">¥{selectedPlan.holdBaseline.totalSlippageCny.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">¥{selectedPlan.proposedPlan.totalSlippageCny.toFixed(2)}</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-sans text-slate-700 dark:text-slate-300">
                          预计组合现金（比例）
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          ¥{selectedPlan.holdBaseline.projectedCashCny.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} (
                          {selectedPlan.holdBaseline.projectedCashPct?.toFixed(2) ?? '-'}%)
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold">
                          ¥{selectedPlan.proposedPlan.projectedCashCny.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} (
                          {selectedPlan.proposedPlan.projectedCashPct?.toFixed(2) ?? '-'}%)
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-sans text-slate-700 dark:text-slate-300">
                          组合最大权重偏离
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {selectedPlan.holdBaseline.maxAbsDriftPct !== null
                            ? `±${selectedPlan.holdBaseline.maxAbsDriftPct.toFixed(2)}%`
                            : 'UNAVAILABLE'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                          {selectedPlan.proposedPlan.maxAbsDriftPct !== null
                            ? `±${selectedPlan.proposedPlan.maxAbsDriftPct.toFixed(2)}%`
                            : 'UNAVAILABLE'}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-sans text-slate-700 dark:text-slate-300">
                          最大单票权重（上限 {maxSingleCap.toFixed(1)}%）
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {selectedPlan.holdBaseline.maxSingleWeightPct !== null
                            ? `${selectedPlan.holdBaseline.maxSingleWeightPct.toFixed(2)}%`
                            : 'UNAVAILABLE'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold">
                          {selectedPlan.proposedPlan.maxSingleWeightPct !== null
                            ? `${selectedPlan.proposedPlan.maxSingleWeightPct.toFixed(2)}%`
                            : 'UNAVAILABLE'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Proposed Order Legs */}
              <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    再平衡指令腿明细（仅作风控审计方案，禁止自动下单）
                  </h2>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {selectedPlan.legs.length} 条指令腿
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <tr className="whitespace-nowrap">
                        <th className="px-4 py-2.5 font-medium">标的</th>
                        <th className="px-4 py-2.5 font-medium">方向</th>
                        <th className="px-4 py-2.5 font-medium text-right">目标股数</th>
                        <th className="px-4 py-2.5 font-medium text-right">可执行股数</th>
                        <th className="px-4 py-2.5 font-medium text-right">T+1 拦截</th>
                        <th className="px-4 py-2.5 font-medium text-right">参考限价</th>
                        <th className="px-4 py-2.5 font-medium text-right">预计成交额</th>
                        <th className="px-4 py-2.5 font-medium text-right">总摩擦成本</th>
                        <th className="px-4 py-2.5 font-medium">调仓逻辑</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedPlan.legs.map((leg, i) => (
                        <tr key={`${leg.symbol}-${leg.side}-${i}`}>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{leg.name}</div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{leg.symbol}</div>
                          </td>
                          <td
                            className={`whitespace-nowrap px-4 py-3 font-mono font-semibold ${
                              leg.side === 'BUY'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {leg.side}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{leg.targetSharesDelta}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                            {leg.executableShares}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                            {leg.t1BlockedShares}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {leg.limitPriceCny.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            ¥{leg.estimatedAmountCny.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            ¥{leg.totalFrictionCostCny.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{leg.reason}</td>
                        </tr>
                      ))}
                      {selectedPlan.legs.length === 0 && (
                        <tr>
                          <td colSpan={9} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                            本次再平衡未产生可执行调仓指令（维持现状或被事前风控完全冻结拦截）。
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              尚未生成再平衡方案。请先在「目标权重与漂移监控」配置政策权重，再点击右上角生成 TradePlan。
            </div>
          )}

          {/* Historical TradePlans */}
          {(monitor?.tradePlans ?? []).length > 0 && (
            <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  历史再平衡与事前风控审计台账
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <tr className="whitespace-nowrap">
                      <th className="px-4 py-2.5 font-medium">方案 ID</th>
                      <th className="px-4 py-2.5 font-medium">基准日期</th>
                      <th className="px-4 py-2.5 font-medium">风控门判定</th>
                      <th className="px-4 py-2.5 font-medium text-right">指令数</th>
                      <th className="px-4 py-2.5 font-medium text-right">换手率</th>
                      <th className="px-4 py-2.5 font-medium">换手评估</th>
                      <th className="px-4 py-2.5 font-medium text-right">查看</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(monitor?.tradePlans ?? []).map((p) => (
                      <tr key={p.planId}>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                          {p.planId}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {p.asOfDate}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 font-mono font-semibold ${
                            p.riskStatus === 'RISK_APPROVED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {p.riskStatus}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                          {p.proposedPlan.tradeCount}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                          {p.proposedPlan.turnoverPct.toFixed(2)}%
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                          {p.worthTradingReason}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedPlan(p)}
                            className="whitespace-nowrap rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            载入对比
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 4: Portfolio Attribution (TWR / XIRR / Benchmark / Counterfactuals) */}
      {activeSubTab === 'attribution' && (
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                组合时间加权 (TWR) · 资金加权 (XIRR) 与反事实归因
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {attrReport?.coverageNote || '基于历史日线与真实交割流水重构每日净值，剔除大额出入金干扰并追踪建议方案超额贡献。'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="attr-benchmark-select" className="text-xs font-medium text-slate-600 dark:text-slate-400">
                比较基准
              </label>
              <select
                id="attr-benchmark-select"
                value={attrBenchmark}
                onChange={(e) => {
                  const next = e.target.value;
                  setAttrBenchmark(next);
                  void loadAttribution(activePortfolioId, next, false);
                }}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="000001.SH">000001.SH 上证指数</option>
                <option value="399001.SZ">399001.SZ 深证成指</option>
                <option value="000300.SH">000300.SH 沪深300</option>
              </select>
              <button
                type="button"
                disabled={attrLoading}
                onClick={() => void loadAttribution(activePortfolioId, attrBenchmark, true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${attrLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{attrLoading ? '同步并计算中...' : '同步历史日线并重算归因'}</span>
              </button>
            </div>
          </div>

          {attrReport && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    时间加权收益 (TWR 累计 / 年化)
                  </div>
                  <div
                    className={`mt-2 font-mono text-xl font-semibold tabular-nums ${
                      (attrReport.twrCumulativePct ?? 0) >= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {attrReport.twrCumulativePct !== null
                      ? `${attrReport.twrCumulativePct >= 0 ? '+' : ''}${attrReport.twrCumulativePct.toFixed(2)}%`
                      : 'UNAVAILABLE'}
                  </div>
                  <div className="mt-1.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    年化 {attrReport.twrAnnualizedPct !== null ? `${attrReport.twrAnnualizedPct.toFixed(2)}%` : '-'} · 起始 {attrReport.inceptionDate ?? '-'}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    资金加权年化收益 (MWR / XIRR)
                  </div>
                  <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {attrReport.mwrXirrPct !== null
                      ? `${attrReport.mwrXirrPct >= 0 ? '+' : ''}${attrReport.mwrXirrPct.toFixed(2)}%`
                      : '样本天数不足'}
                  </div>
                  <div className="mt-1.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    净投入 ¥{attrReport.netInvestedCny.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} · 盈亏{' '}
                    {attrReport.totalPnlCny !== null
                      ? `${attrReport.totalPnlCny >= 0 ? '+' : ''}¥${attrReport.totalPnlCny.toFixed(2)}`
                      : '-'}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    基准对比 ({attrReport.benchmarkSymbol}) 与超额
                  </div>
                  <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {attrReport.excessReturnPct !== null
                      ? `${attrReport.excessReturnPct >= 0 ? '+' : ''}${attrReport.excessReturnPct.toFixed(2)}%`
                      : 'UNAVAILABLE'}
                  </div>
                  <div className="mt-1.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    区间基准涨跌{' '}
                    {attrReport.benchmarkCumulativePct !== null
                      ? `${attrReport.benchmarkCumulativePct >= 0 ? '+' : ''}${attrReport.benchmarkCumulativePct.toFixed(2)}%`
                      : '暂无基准日线'}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    最大回撤 · 夏普 / 索提诺 · 税费
                  </div>
                  <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {attrReport.maxDrawdownPct !== null ? `-${attrReport.maxDrawdownPct.toFixed(2)}%` : '-'}
                  </div>
                  <div className="mt-1.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    Sharpe {attrReport.sharpeRatio ?? '-'} / Sortino {attrReport.sortinoRatio ?? '-'} · 费用 ¥{attrReport.totalFeesAndTaxCny.toFixed(2)}
                  </div>
                </div>
              </div>

              {/* Historical Daily NAV Curve vs Benchmark */}
              <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    组合日度时间加权净值 (TWR) vs {attrReport.benchmarkSymbol}（剔除出入金干扰）
                  </h3>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {attrReport.navSeries.length} 个观察日
                  </span>
                </div>
                <PortfolioNavSvg points={attrReport.navSeries} benchmarkSymbol={attrReport.benchmarkSymbol} />
              </section>

              {/* Position Attribution + Counterfactual TradePlans */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      分标的收益归因拆解（已实现 + 浮盈 + 分红）
                    </h3>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {attrReport.positionAttribution.length} 只标的
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                        <tr className="whitespace-nowrap">
                          <th className="px-4 py-2.5 font-medium">标的</th>
                          <th className="px-4 py-2.5 font-medium text-right">当前股数/权重</th>
                          <th className="px-4 py-2.5 font-medium text-right">已实现</th>
                          <th className="px-4 py-2.5 font-medium text-right">未实现</th>
                          <th className="px-4 py-2.5 font-medium text-right">分红</th>
                          <th className="px-4 py-2.5 font-medium text-right">显性税费</th>
                          <th className="px-4 py-2.5 font-medium text-right">净贡献 (CNY)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                        {attrReport.positionAttribution.map((row) => (
                          <tr key={row.symbol}>
                            <td className="px-4 py-2.5 font-sans">
                              <div className="font-medium text-slate-900 dark:text-slate-100">{row.name}</div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{row.symbol}</div>
                            </td>
                            <td className="px-4 py-2.5 text-right text-slate-700 dark:text-slate-300">
                              {row.currentShares} ({row.currentWeightPct !== null ? `${row.currentWeightPct.toFixed(1)}%` : '已清仓'})
                            </td>
                            <td className="px-4 py-2.5 text-right">{row.realizedPnlCny.toFixed(2)}</td>
                            <td className="px-4 py-2.5 text-right">{row.unrealizedPnlCny.toFixed(2)}</td>
                            <td className="px-4 py-2.5 text-right">{row.dividendsCny.toFixed(2)}</td>
                            <td className="px-4 py-2.5 text-right text-slate-500">{row.feesAndTaxCny.toFixed(2)}</td>
                            <td
                              className={`px-4 py-2.5 text-right font-semibold ${
                                row.netContributionCny >= 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {row.netContributionCny >= 0 ? '+' : ''}
                              {row.netContributionCny.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                        {attrReport.positionAttribution.length === 0 && (
                          <tr>
                            <td colSpan={7} className="px-4 py-6 text-center font-sans text-slate-500 dark:text-slate-400">
                              当前账簿暂无证券交易归因数据。
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      历史 TradePlan 前瞻反事实跟踪
                    </h3>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {attrReport.counterfactuals.length} 方案
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {attrReport.counterfactuals.map((cf) => (
                      <div key={cf.planId} className="space-y-1.5 px-5 py-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {cf.planId} ({cf.asOfDate})
                          </span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              cf.strategyAlphaCny === null
                                ? 'text-slate-500'
                                : cf.strategyAlphaCny >= 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {cf.strategyAlphaCny !== null
                              ? `vs HOLD ${cf.strategyAlphaCny >= 0 ? '+' : ''}¥${cf.strategyAlphaCny.toFixed(2)}`
                              : 'UNAVAILABLE'}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-400">{cf.evaluationNote}</p>
                      </div>
                    ))}
                    {attrReport.counterfactuals.length === 0 && (
                      <div className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        暂无已保存的再平衡 TradePlan。在「再平衡 TradePlan 与风控门」生成方案后将自动记录前瞻反事实比较。
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

const PortfolioNavSvg: React.FC<{
  points: PortfolioAttributionReport['navSeries'];
  benchmarkSymbol: string;
}> = ({ points, benchmarkSymbol }) => {
  if (points.length < 2) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        当前组合仅存在单日快照（{points[0]?.date ?? '-'}），点击右上角「同步历史日线并重算归因」或补充多日流水即可渲染净值走势。
      </div>
    );
  }
  const width = 720;
  const height = 220;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const vals: number[] = [];
  for (const p of points) {
    vals.push(p.twrNav);
    if (p.benchmarkNav !== null) vals.push(p.benchmarkNav);
  }
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const pad = Math.max(0.001, (rawMax - rawMin) * 0.08);
  const minVal = rawMin - pad;
  const maxVal = rawMax + pad;
  const span = Math.max(0.002, maxVal - minVal);

  const toX = (idx: number) => padL + (idx / Math.max(1, points.length - 1)) * innerW;
  const toY = (v: number) => padT + innerH - ((v - minVal) / span) * innerH;

  const twrPath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${toX(idx).toFixed(1)},${toY(p.twrNav).toFixed(1)}`)
    .join(' ');

  const benchSegments: string[] = [];
  let benchStarted = false;
  points.forEach((p, idx) => {
    if (p.benchmarkNav !== null) {
      benchSegments.push(`${!benchStarted ? 'M' : 'L'}${toX(idx).toFixed(1)},${toY(p.benchmarkNav).toFixed(1)}`);
      benchStarted = true;
    }
  });
  const benchPath = benchSegments.join(' ');
  const ticks = [minVal, (minVal + maxVal) / 2, maxVal];
  const last = points[points.length - 1];

  return (
    <div className="mt-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-56 w-full overflow-visible">
        {ticks.map((t, i) => {
          const y = toY(t);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
              >
                {t.toFixed(3)}
              </text>
            </g>
          );
        })}

        {benchPath && (
          <path
            d={benchPath}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeDasharray="5 4"
            className="text-slate-400 dark:text-slate-500"
          />
        )}
        <path
          d={twrPath}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.25}
          className="text-sky-600 dark:text-sky-400"
        />

        <text
          x={padL}
          y={height - 6}
          textAnchor="start"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {points[0].date}
        </text>
        <text
          x={width - padR}
          y={height - 6}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {last.date}
        </text>
      </svg>
      <div className="mt-1 flex flex-wrap items-center justify-end gap-5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-sky-600 dark:bg-sky-400" />
          组合 TWR 净值 ({last.twrNav.toFixed(4)})
        </span>
        {last.benchmarkNav !== null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-slate-400" />
            基准 {benchmarkSymbol} ({last.benchmarkNav.toFixed(4)})
          </span>
        )}
      </div>
    </div>
  );
};
