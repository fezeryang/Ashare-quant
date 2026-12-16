import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChartNoAxesCombined, FileText, History, RefreshCw, ShieldCheck, Star } from 'lucide-react';
import type { WorkspaceContext } from '../core/workspace';
import { chartKey, chartLabel, inspectInterval, inspectDisclosures, safeDisclosureLink, shanghaiDay, saveCandidate, readCandidates, type ResearchCandidate } from '../core/dockResearch';
import type { AnnouncementItem, ResearchRun, ToolAuditLog } from '../domain/types';
import { validateBundle, lastCompletedSession } from '../core/terminalChart';
import {assessWindow,summarizeInterval} from '../core/marketReading';
import './ResearchDock.css';

const ForecastLedger = lazy(() => import('./ForecastLedger').then(m => ({ default:m.ForecastLedger })));

type Props = {
  transfer?:{id:string;analysis:ReturnType<typeof assessWindow>};
  ctx: WorkspaceContext;
  configured: boolean;
  watched: boolean;
  onToggleWatch: () => void;
  onTask: (id: string) => void;
  onDeep: (prompt: string, chart?:import('../domain/types').ChartInput) => void;
};

const tools = {
  interval: { label: '计算区间', icon: ChartNoAxesCombined, path: '/api/terminal/sync' },
  announcements: { label: '核对公告', icon: FileText, path: '/api/intelligence/announcements' },
  audit: { label: '数据巡检', icon: ShieldCheck, path: '/api/intelligence/runs/start' },
};
type Tool = keyof typeof tools;
type Result = {
  metrics?: ReturnType<typeof inspectInterval>;
  summary?:string;
  relative?:ResearchCandidate['relative'];
  fromChart?:boolean;
  news?: AnnouncementItem[];
  audit?: { run: ResearchRun; auditLogs: ToolAuditLog[] };
};
type Job = {
  id: string;
  tool: Tool;
  key: string;
  started: number;
  ms?: number;
  error?: string;
  result?: Result;
};
const historyKey = 'v4.research.log.3';
function loadHistory(): Job[] {
  try {
    const rows = JSON.parse(localStorage.getItem(historyKey) || '[]');
    return Array.isArray(rows) ? rows.filter(row => row && Number.isFinite(row.ms) && Object.hasOwn(tools, row.tool)) : [];
  } catch { return []; }
}

async function query(tool: Tool, ctx: WorkspaceContext, signal: AbortSignal): Promise<Result> {
  const { symbol, timeframe, adjustment } = ctx;
  const suffix = tool === 'interval' ? '?' + new URLSearchParams({ symbol, timeframe, adjustment, limit: '480' })
    : tool === 'announcements' ? '?symbol=' + encodeURIComponent(symbol) + '&refresh=1' : '';
  const response = await fetch(tools[tool].path + suffix, {
    signal,
    ...(tool === 'audit' ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, portfolioId:ctx.portfolio, skillId: 'skill-data-quality' }),
    } : {}),
  });
  if (!response.ok) throw Error('研究接口返回 HTTP ' + response.status + '，请检查连接或工具权限。');
  const data = await response.json();
  if (tool === 'interval') {
    const bundle = validateBundle(data, symbol, timeframe);
    if (!bundle.bars.length) throw Error('Tushare K 线不可用，请检查授权、复权因子及数据覆盖。');
    const result=assessWindow(bundle,ctx);
    if(result.issues.length)throw Error(result.issues.join(' · '));
    return {metrics:result.metrics,news:result.news,summary:summarizeInterval(result.metrics,timeframe==='day')};
  }
  if (tool === 'announcements') return { news: inspectDisclosures(data.announcements, symbol, Date.now()) };
  if (data.run?.symbol !== symbol || data.run.skillId !== 'skill-data-quality' || data.run.status !== 'COMPLETED')
    throw Error('未取得已完成的巡检报告，请查看研究任务。');
  return { audit: data };
}

const stamp = (at: number | string) => new Date(at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
const pct = (value: number) => (value > 0 ? '+' : '') + value.toFixed(2) + '%';
function Disclosure({ item: a }: {item: AnnouncementItem}) {
  const url = safeDisclosureLink(a.adjunctUrl);
  return <article>
    {url ? <a href={url} target="_blank" rel="noreferrer">{a.title} ↗</a> : <span>{a.title} · 原文链接不可核验</span>}
    <small>巨潮资讯 · {a.announcementId} {a.origin === 'DELAYED' && ' · 延迟'}</small>
    <small>披露 {a.disclosedTime === a.receivedTime ? '时间未知' : stamp(a.disclosedTime)} · 采集 {stamp(a.receivedTime)}</small>
  </article>;
}

function Output({ result }: {result: Result}) {
  const { metrics: m, news, audit } = result;
  if (m) return <>
    {result.summary && <p><b>{result.fromChart?'图表选区':'量价复核'} · </b>{result.summary}</p>}
    <p>{m.from} 至 {m.to} · {m.count} 根</p>
    <dl>
      <dt>区间涨跌</dt><dd style={{ color: m.changePct === 0 ? undefined : m.changePct > 0 ? 'var(--up)' : 'var(--down)' }}>{pct(m.changePct)}</dd>
      <dt>最大回撤</dt><dd>{pct(m.drawdownPct)}</dd>
    </dl>
    <div className="rd-prices">{([['开',m.open],['高',m.high],['低',m.low],['收',m.close]] as const)
      .map(([label,price]) => <div key={label}>{label}<b>{price.toFixed(2)}</b></div>)}</div>
    <small>基期收盘 {m.base.toFixed(2)} 元，涨跌按首尾收盘价计算。回撤按区间各收盘价相对其历史峰值计算。</small>
    {m.peakAt && <small>最大回撤路径 {m.peakAt} → {m.troughAt}</small>}
    <small>{m.sources} · {m.origin}</small>
    <small>末根日期 {m.to} · 接口响应 {stamp(m.syncedAt)}</small>
    {m.to < lastCompletedSession() && <small><strong>历史区间 · 早于最近收盘日</strong></small>}
    {m.delayed && <small><strong>延迟缓存 · 原始采集时刻未知</strong></small>}
    <details><summary>核对原始 K 线 · {m.count} 根</summary>
      <small>按返回序列计算，未核验停牌及缺口，当前周期可能尚未收盘。</small>
      <div className="rd-bars"><table><thead><tr>{['日期','开','高','低','收'].map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>{m.bars.map(b=><tr key={b.date}><td>{b.date}</td><td>{b.open}</td><td>{b.high}</td><td>{b.low}</td><td>{b.close}</td></tr>)}</tbody>
      </table></div>
    </details>
  </>;
  if (news) return <>
    <small>巨潮资讯 · 当前可得的最近公告，可能来自缓存。与选区历史时点分开。</small>
    {!news.length && <p>暂未取得可核实公告，无法判断是否有新披露。</p>}
    {news.map(a => <Disclosure key={a.announcementId} item={a}/>)}
  </>;
  if (audit) return <>
    <small>本地日线与最新快照 · {audit.run.skillVersion} · {audit.run.runId}</small>
    {audit.run.epistemicBreakdown?.facts.map(f => <p key={f}>{f}</p>)}
    {audit.run.epistemicBreakdown?.unknowns.map(f => <small key={f}>{f}</small>)}
    <details><summary>只读工具轨迹 · {audit.auditLogs.length}</summary>
      {audit.auditLogs.map(a => <small key={a.id}>{a.toolName} · {a.durationMs} ms · {a.allowed ? a.resultSummary : '已拦截'}</small>)}
    </details>
  </>;
  return null;
}

function CandidateLedger({ctx, row, close}: {ctx:WorkspaceContext;row:ResearchCandidate;close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal()},[]);
  return <dialog ref={ref} className="rd-ledger" aria-label="候选核对与预测" onClose={close}
    onKeyDown={e=>e.stopPropagation()}>
    <button type="button" className="rd-dismiss" onClick={()=>ref.current?.close()}>关闭账簿</button>
    <Suspense fallback={<p>正在载入预测账簿…</p>}>
      <ForecastLedger symbol={ctx.symbol} sector={ctx.sector} portfolio={ctx.portfolio} candidate={row}/>
    </Suspense>
  </dialog>;
}

function Candidates({ctx,job}: {ctx:WorkspaceContext;job?:Job}) {
  const {symbol, portfolio, timeframe, adjustment, range} = ctx;
  const [rows,setRows] = useState<ResearchCandidate[]>([]);
  const [error,setError] = useState('');
  const [pin,setPin] = useState('');
  const [review,setReview] = useState<ResearchCandidate>();
  const metrics = job?.result?.metrics;
  const choices = job?.result?.news?.filter(a => safeDisclosureLink(a.adjunctUrl)) ?? [];
  const disclosure = choices.find(a => a.announcementId === pin);
  const id = `${job?.id}:${pin}`;
  const saved = rows.some(row => row.id === id);
  useEffect(() => {
    function refresh() {
      try { setRows(readCandidates(localStorage,symbol,portfolio)); setError(''); }
      catch { setRows([]); setError('无法读取本地候选，请检查浏览器存储或证据完整性。'); }
    }
    refresh();
    window.addEventListener('storage',refresh);
    return () => window.removeEventListener('storage',refresh);
  },[symbol,portfolio]);
  function save() {
    if (!metrics || (pin && !disclosure)) return;
    try {
      setRows(saveCandidate(localStorage,{id,savedAt:Date.now(),portfolio,scope:{symbol,timeframe,adjustment,range},metrics,disclosure,relative:job?.result?.relative}));
      setError('');
    } catch { setError('候选未保存，请核查浏览器存储空间与证据时间。'); }
  }
  return <div className="rd-candidates">
    {metrics && <>
      {choices.length > 0 ? <label>附加公告 · 当前可得，可能来自缓存
        <select aria-label="候选公告" value={pin} onChange={e=>setPin(e.target.value)}>
          <option value="">仅保存区间行情</option>
          {choices.map(a=><option key={a.announcementId} value={a.announcementId}>{a.disclosedTime===a.receivedTime?'时间未知':shanghaiDay(a.disclosedTime)} {a.title}</option>)}
        </select>
      </label> : <small>未取得可核实的公告原文，可单独保存区间。</small>}
      {disclosure && <>
        <Disclosure item={disclosure}/>
        {shanghaiDay(disclosure.receivedTime)>metrics.to && <small><strong>区间结束后采集，仅作后续线索。</strong></small>}
      </>}
      <button className="rd-deep" disabled={saved} onClick={save}>{saved?'已保存候选':'保存候选'}</button>
      <small role="status">{saved?'已存入本机候选，可在下方复核。':'仅存此浏览器，未冻结预测。'}</small>
    </>}
    {saved && <button onClick={()=>setReview(rows.find(row=>row.id===id))}>核对并准备预测 <ArrowUpRight size={13}/></button>}
    {review && <CandidateLedger ctx={ctx} row={review} close={()=>setReview(undefined)}/>}
    {error && <p role="alert">{error}</p>}
    {rows.length>0 && <details><summary>本机候选 · {symbol} · {rows.length}</summary>
      {rows.map(row=><details key={row.id}>
        <summary>{row.metrics.from} → {row.metrics.to}　{pct(row.metrics.changePct)}{row.disclosure?' · 公告':''}</summary>
        <small>{chartLabel(row.scope)} · 保存 {stamp(row.savedAt)}</small>
        <button onClick={()=>setReview(row)}>核对并准备预测 <ArrowUpRight size={13}/></button>
        <Output result={{metrics:row.metrics,summary:summarizeInterval(row.metrics,row.scope.timeframe==='day')+(row.relative?.note??'')}}/>
        {row.disclosure && <><small>补充公告 · 不代表区间内可得</small><Disclosure item={row.disclosure}/></>}
      </details>)}
    </details>}
  </div>;
}

export function ResearchDock({ ctx, transfer, configured, watched, onToggleWatch, onTask, onDeep }: Props) {
  const [jobs, setJobs] = useState<Job[]>(loadHistory);
  const [question, setQuestion] = useState('');
  const [memoryOnly, setMemoryOnly] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const minute = ctx.space==='terminal' && /^m-(intraday|1|5|15|30|60)$/.test(ctx.view) ? ctx.view.slice(2) : '';
  const label = minute ? (minute==='intraday'?'分时':minute+' 分钟')+' · '+(ctx.minuteDate||'默认交易日')+' · 不复权 · Tushare stk_mins' : chartLabel(ctx);
  const key = chartKey(ctx) + '|' + ctx.portfolio + (minute?'|m-'+minute+'|'+(ctx.minuteDate??''):'');
  const received=useRef('');
  useEffect(()=>{
    if(!transfer || received.current===transfer.id || transfer.id!==ctx.task)return;
    received.current=transfer.id;
    const {metrics,news,relative}=transfer.analysis;
    const job:Job={key,id:transfer.id,tool:'interval',started:Date.now(),ms:0,
      result:{metrics,news,relative:relative??undefined,summary:summarizeInterval(metrics,ctx.timeframe==='day')+(relative?.note??''),fromChart:true}};
    setJobs(list=>[job,...list].slice(0,60));
  },[key,transfer,ctx.task]);
  const scoped = jobs.filter(j => j.key === key);
  const current = scoped.find(j => j.id === ctx.task) ?? scoped[0];
  const busy = jobs.some(j => j.ms === undefined);
  useEffect(() => {
    setQuestion('');
    return () => controller.current?.abort();
  }, [key]);
  useEffect(() => {
    try { localStorage.setItem(historyKey, JSON.stringify(jobs.filter(j => j.ms !== undefined))); }
    catch { setMemoryOnly(true); }
  }, [jobs]);

  async function execute(tool: Tool) {
    if (controller.current || (minute && tool==='interval')) return;
    const request = new AbortController();
    controller.current = request;
    const job: Job = { key, tool, id: crypto.randomUUID(), started: Date.now() };
    setJobs(list => [{ ...job }, ...list].slice(0, 60));
    onTask(job.id);
    const timeout = window.setTimeout(() => request.abort('timeout'), tool==='interval'?150000:45000);
    try {
      job.result = await query(tool, ctx, request.signal);
      request.signal.throwIfAborted();
    } catch (e) {
      job.result = undefined;
      job.error = request.signal.aborted
        ? request.signal.reason === 'timeout' ? '等待超时，请稍后重试。' : '已停止等待本次查询。'
        : e instanceof Error ? e.message : '查询失败，请重试。';
    } finally {
      clearTimeout(timeout);
      controller.current = null;
      const finished = { ...job, ms: Date.now() - job.started };
      setJobs(list => list.map(j => j.id === job.id ? finished : j));
    }
  }

  const deepResearch = () => {
    const m = current?.result?.metrics;
    const basis = m
      ? [m.from + ' 至 ' + m.to, m.count + ' 根，收盘涨跌 ' + pct(m.changePct), '收盘最大回撤 ' + pct(m.drawdownPct),
        current?.result?.summary, m.sources, m.delayed ? '延迟数据' : '', '接口响应 ' + stamp(m.syncedAt) + ' 上海时间'].filter(Boolean).join('，')
      : current?.result?.news?.filter(a=>/^\d{4,32}$/.test(a.announcementId)).map(a => `巨潮公告编号 ${a.announcementId} · 采集 ${stamp(a.receivedTime)} 上海时间`).join('\n') || '';
    onDeep([ctx.symbol, label, ctx.sector, minute?'仅提供分钟周期上下文，未传入分钟数据。':'', basis,
      question.trim() || '请核对最新公告与区间行情，列出支持证据、反例和数据缺口。'].filter(Boolean).join('\n'),
      m&&!minute?{symbol:ctx.symbol,timeframe:ctx.timeframe,adjustment:ctx.adjustment,syncedAt:m.syncedAt,bars:m.bars}:undefined);
  };

  return <section className="rd" aria-label="上下文研究">
    <header>
      <div className="rd-line"><b>研究工具 · 上海时间</b><button onClick={onToggleWatch} aria-pressed={watched}>
        <Star size={14} fill={watched ? 'currentColor' : 'none'} />{watched ? '已加入自选' : '加入自选'}</button></div>
      <h2>{ctx.symbol} <span>{ctx.sector}</span></h2>
      <small>{label}</small>
      {minute && <small>分钟图仅供回看，区间研究请切回日、周或月线。</small>}
      {ctx.asOf && <small>工作区时点 {ctx.asOf}</small>}
      {ctx.portfolio && <small>组合 {ctx.portfolio}</small>}
    </header>
    <div className="rd-tools">{(Object.keys(tools) as Tool[]).map(id => {
      const Icon = tools[id].icon;
      return <button key={id} disabled={busy || (!!minute && id==='interval')} onClick={() => void execute(id)}>
        <Icon size={15}/>{tools[id].label}</button>;
    })}</div>
    <div className="rd-body" key={key + current?.id}>
      {current ? <div aria-live="polite">
        <div className="rd-line"><b>{tools[current.tool].label}</b>
          {busy ? <button onClick={() => controller.current?.abort()}>取消查询</button> :
            <button onClick={() => void execute(current.tool)}><RefreshCw size={12}/>{current.error ? '重试' : '重新运行'}</button>}</div>
        <small>{stamp(current.started)} · {current.result?.fromChart?'沿用图表数据':current.ms === undefined ? '查询中…' : current.ms + ' ms'}</small>
        {current.error && <p role="alert">{current.error}</p>}
        {current.result && <Output result={current.result} />}
        <small className="rd-path">{tools[current.tool].path} · {current.result?.audit?.run.modelUsed ?? '未调用模型'}</small>
      </div> : <div>
        <b>只读研究工具</b>
        <p>计算所选 K 线的涨跌和最大回撤，或核对最近公告的披露时间与原文。</p>
        <small>数据巡检会读取本地最新快照、估值与前复权日线。三项工具均可独立于模型运行。</small>
      </div>}
      <Candidates ctx={ctx} job={current}/>
      {scoped.length > 1 && <details><summary><History size={13}/> 当前区间记录 · {scoped.length}</summary>
        {scoped.map(j => <button key={j.id} disabled={busy} onClick={() => onTask(j.id)} aria-pressed={j.id === current?.id}>
          {tools[j.tool].label} · {stamp(j.started)} {j.error ? '未完成' : ''}</button>)}</details>}
      {memoryOnly && <small>浏览器存储不可用，任务仅保留在本次会话。</small>}
    </div>
    <footer>
      <textarea aria-label="研究问题" value={question} onChange={e => setQuestion(e.target.value)} rows={2}
        maxLength={600} placeholder="输入问题，带入深度研究…" />
      <div className="rd-line"><small>{configured ? '模型已配置 · 手动运行' : '模型未就绪 · 仅准备问题'}</small>
        <button className="rd-deep" onClick={deepResearch}>带入深度研究 <ArrowUpRight size={14}/></button></div>
    </footer>
  </section>;
}
