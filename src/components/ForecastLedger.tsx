import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, LockKeyhole, RefreshCw, RotateCcw } from 'lucide-react';
import type { Draft, LedgerView } from '../server/forecastLedger';
import type { AnnouncementItem } from '../domain/types';
import {summarizeInterval} from '../core/marketReading';
import { safeDisclosureLink, sameDisclosure, inspectDisclosures, chartLabel, type ResearchCandidate } from '../core/dockResearch';
import { isTushareSource } from '../core/terminalChart';
import './forecastLedger.css';

type Props = {symbol:string;sector:string;portfolio:string;onTerminal?:(id:string)=>void;candidate?:ResearchCandidate};
type Row = LedgerView['rows'][number];
const stamp = (at:string) => new Date(at).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
const signed = (value:number) => (value>0?'+':'')+value.toFixed(2)+'%';
const empty = {thesis:'',confirmation:'',invalidation:'',threshold:'',comparison:'GE' as Draft['comparison']};
const cmp = (op:Draft['comparison'])=>op==='GE'?'≥':'≤';
async function request<T>(url:string,signal:AbortSignal,body?:unknown):Promise<T>{
  const result=await fetch(url,{method:body?'POST':'GET',signal,
    ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  if (!result.headers.get('content-type')?.includes('application/json')) throw Error('预测账簿接口不可用。');
  const data=await result.json();
  signal.throwIfAborted();
  if(!result.ok)throw Error(data.error||'请求失败，请刷新');
  return data;
}
function Source({item}:{item:AnnouncementItem|null}){
  if(!item)return <small>暂无可核实公告，仅使用行情证据。</small>;
  const url=safeDisclosureLink(item.adjunctUrl);
  return <div className="fl-source">
    {url?<a href={url} target="_blank" rel="noreferrer">{item.title} ↗</a>:item.title}
    <small>巨潮资讯 · {item.announcementId} · 披露 {item.disclosedTime===item.receivedTime?'时间未知':stamp(item.disclosedTime)} · 采集 {stamp(item.receivedTime)}</small>
  </div>
}
function Proof({evidence:e}:{evidence:Row['evidence']}){
  return <div className="fl-source" style={{overflowWrap:'anywhere'}}>
    {e.chart && <details className="fl-chart">
      <summary>{chartLabel({...e.chart, range:{from:e.chart.from,to:e.chart.to}})} · {e.chart.count} 根</summary>
      <small>区间 {signed(e.chart.changePct)} · 最大回撤 {signed(e.chart.drawdownPct)}</small>
      <small>序列哈希 {e.chart.seriesHash}</small>
      <div style={{maxHeight:220,overflow:'auto'}}><table>
        <thead><tr>{['日期','开','高','低','收','成交量（手）'].map(t=><th key={t}>{t}</th>)}</tr></thead>
        <tbody>{e.chart.bars.map(b=><tr key={b.date}>{[b.date,b.open,b.high,b.low,b.close,b.volumeLots].map((v,i)=>
          <td key={i} style={{padding:'3px 6px',whiteSpace:'nowrap',textAlign:'right'}}>{v}</td>)}</tr>)}</tbody>
      </table></div>
    </details>}
    {e.proof?<>
      <small>公告版本 {e.proof.version??'本地'} · {e.proof.eventType} · {e.proof.eventId} · 可用 {stamp(e.proof.availableAt)}</small>
      <p>第 {e.proof.page} 页　{e.proof.excerpt}</p>
      <small>PDF SHA-256 {e.proof.pdfHash}</small>
      {e.proof.catalysts.map(c=><small key={c.date+c.label}>待核 · {c.date} {c.label} · 第 {c.page} 页　{c.quote}</small>)}
      {!e.proof.catalysts.length&&<small>未识别到待核未来日期</small>}
    </>:e.disclosure&&<small>仅公告元数据，未绑定原文和事件</small>}
    {e.research&&<><small>{e.research.id} · {e.research.model} · {e.research.promptVersion} · {stamp(e.research.asOf)}</small>
      <small>研究证据 {e.research.hash}</small>{e.research.chartHash&&<small>图表 {e.research.chartHash}</small>}</>}
  </div>;
}
function HistoryRow({row:r,latest,edit,evaluate,busy}:{
  row:Row;latest:boolean;edit:(r:Row)=>void;evaluate:(id:string)=>void;busy:boolean;
}){
  const {base,disclosure}=r.evidence;
  const o=r.outcome;
  return <article className="fl-record">
    <div className="fl-line"><strong>V{r.revision}　{r.horizon} 日　{cmp(r.comparison)} {signed(r.threshold)}</strong>
      <span className="fl-state">{o?(o.hit?'已达到':'未达到'):r.due?'到期待评价':'已冻结'}</span></div>
    <p>{r.thesis}</p>
    <small>{stamp(r.publishedAt)} → {r.dueDate} 收盘</small>
    {o&&<p>实际涨跌 <b style={{color:o.realizedPct===0?'var(--ink)':o.realizedPct>0?'var(--up)':'var(--down)'}}>{signed(o.realizedPct)}</b>　到期收盘 {o.finalBar.close.toFixed(2)} 元</p>}
    <details><summary>查看冻结证据与条件</summary>
      <dl>
        <dt>确认</dt><dd>{r.confirmation}</dd>
        <dt>失效</dt><dd>{r.invalidation}</dd>
        <dt>基准收盘</dt><dd>{base.date} · {base.close.toFixed(2)} 元 · {base.source}</dd>
        <dt>行情入库</dt><dd>{stamp(base.receivedAt)}</dd>
        <dt>交易日</dt><dd>{r.evidence.sessions.join('　')}</dd>
        <dt>关联</dt><dd>{r.symbol} · {r.sector||'未选行业'} · {r.portfolio}</dd>
        <dt>版本</dt><dd>{r.method} · {r.id}</dd>
        {r.parentId&&<><dt>上版</dt><dd>{r.parentId}</dd></>}
        <dt>证据哈希</dt><dd>{r.evidenceHash}</dd>
        <dt>冻结哈希</dt><dd>{r.forecastHash}</dd>
        {o&&<><dt>结算来源</dt><dd>{o.finalBar.source} · 获取 {stamp(o.finalBar.receivedAt)}</dd>
          <dt>结算时间</dt><dd>{stamp(o.evaluatedAt)}</dd>
          <dt>到期间隔</dt><dd>{o.leadHours.toFixed(1)} 小时</dd>
          <dt>结算哈希</dt><dd>{o.outcomeHash}</dd></>}
      </dl>
      <Source item={disclosure}/><Proof evidence={r.evidence}/>
    </details>
    {!o&&r.due&&<button type="button" disabled={busy} onClick={()=>evaluate(r.id)}>按到期日收盘评价</button>}
    {!r.due&&latest&&<button type="button" disabled={busy} onClick={()=>edit(r)}>修订为新版本</button>}
  </article>
}

export function ForecastLedger(props:Props) {
  return <LedgerPanel key={props.symbol+'|'+props.portfolio+'|'+props.candidate?.id} {...props}/>;
}
function LedgerPanel({symbol,sector,portfolio,onTerminal,candidate}:Props){
  const sessionKey='v4.forecast.source.'+symbol;
  const [announcementId,setAnnouncement]=useState(()=>{
    if(candidate)return candidate.disclosure?.announcementId || '';
    try {return sessionStorage.getItem(sessionKey)||''} catch {return ''}
  });
  function clearHandoff(){
    if(!candidate)try {sessionStorage.removeItem(sessionKey)} catch { /* optional cross-page handoff */ }
  }
  const [runs,setRuns]=useState<Array<{runId:string;announcementId:string|null;modelUsed:string;updatedAt:string}>>([]);
  const [runId,setRunId]=useState('');
  useEffect(()=>{
    const ctl=new AbortController();
    request<{runs:import('../domain/types').ResearchRun[]}>('/api/intelligence/runs?portfolioId='+encodeURIComponent(portfolio),ctl.signal)
      .then(data=>setRuns(data.runs.filter(r=>r.symbol===symbol && r.status==='COMPLETED' && r.evidence && r.reviewStatus!=='REJECTED' && r.modelUsed?.startsWith('deepseek')) as typeof runs))
      .catch(()=>{if(!ctl.signal.aborted)setNotice('研究历史读取失败，可刷新后重试')});
    return ()=>ctl.abort();
  },[symbol,portfolio]);
  const [horizon,setHorizon]=useState(3), [fields,setFields]=useState(empty);
  const [parent,setParent]=useState<Row>();
  const [reuseChart,setReuseChart]=useState(true);
  const [view,setView]=useState<LedgerView>(), [busy,setBusy]=useState(true);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [filter,setFilter]=useState('全部');
  const controller=useRef<AbortController|null>(null);
  const submitted=useRef<{key:string;id:string}|undefined>(undefined);
  const query=new URLSearchParams({symbol,portfolio,horizon:String(horizon),announcementId,runId});
  const endpoint='/api/forecast-ledger';
  const evidence=view?.preview?.evidence;
  const pinned=candidate?.disclosure;
  const changed=pinned && announcementId===pinned.announcementId && evidence && !sameDisclosure(pinned,evidence.disclosure);
  const invalid=evidence && (evidence.symbol!==symbol || evidence.portfolio!==portfolio || evidence.horizon!==horizon
    || (announcementId && evidence.disclosure?.announcementId!==announcementId)
    || (evidence.disclosure && (!inspectDisclosures([evidence.disclosure],symbol,Date.parse(view!.now)).length
      || !safeDisclosureLink(evidence.disclosure.adjunctUrl))));
  const preview=error||invalid||changed ? null : view?.preview;
  const inherited = !candidate && reuseChart ? parent?.evidence.chart : undefined;
  const chart = candidate ? {
    symbol: candidate.scope.symbol, timeframe: candidate.scope.timeframe, adjustment: candidate.scope.adjustment,
    syncedAt: candidate.metrics.syncedAt, bars: candidate.metrics.bars
  } : inherited ? {
    symbol: inherited.symbol, timeframe:inherited.timeframe, adjustment:inherited.adjustment,
    syncedAt:inherited.syncedAt, bars:inherited.bars
  } : undefined;
  async function load(action:'read'|'refresh'|'freeze'|'evaluate'|'settleDue', body?:Draft, id?:string){
    controller.current?.abort();
    const active=new AbortController();
    controller.current=active;
    const signal=active.signal;
    setBusy(true);setError('');setNotice('');
    const timer=window.setTimeout(()=>active.abort('timeout'),45000);
    try{
      if(action==='refresh'){
        const source=await request<{bars:{origin:string;source:string}[];adjustment:string;symbol:string}>('/api/terminal/sync?'+new URLSearchParams({symbol,timeframe:'day',adjustment:'NONE'}),signal);
        if(source.symbol!==symbol||source.adjustment!=='NONE'||!source.bars.length||source.bars.some(b=>b.origin!=='REAL_AUTHORIZED'||!isTushareSource(b.source)))
          setNotice('未取得新的不复权日线，以下按账簿现有证据核对。');
      }
      if(action==='freeze'){
        const frozen=await request<Row>(endpoint+'/freeze',signal,body);
        setNotice('已冻结 V'+frozen.revision+' · '+stamp(frozen.publishedAt));
        setFields(empty);setParent(undefined);setFilter('全部');
        clearHandoff();
      }
      if(action==='evaluate'){
        await request(endpoint+'/'+id+'/evaluate',signal,{portfolio});
        setNotice('已追加评价记录');setFilter('全部');
      }
      if (action==='settleDue') {
        const batch = await request<{settled:number; pending:number; errors:Array<{symbol:string; date:string; reason:string}>}>(
          endpoint + '/evaluate-due', signal, {portfolio});
        setNotice(`本组合新增评价 ${batch.settled} 条，未到期 ${batch.pending} 条，待核 ${batch.errors.length} 条` +
          batch.errors.slice(0,4).map(e=>' · '+e.symbol+' '+e.reason).join(''));
      }
      const data=chart
        ? await request<LedgerView>(endpoint+'/preview',signal,{symbol,portfolio,horizon,runId:runId||undefined,announcementId,chart})
        : await request<LedgerView>(endpoint+'?'+query,signal);
      if(!signal.aborted)setView(data);
    }catch(err){
      if(!signal.aborted || signal.reason==='timeout'){
        setView(undefined);
        const reason=signal.aborted?'等待超时':err instanceof Error?err.message:'账簿读取失败';
        setError(reason + (action==='freeze'||action==='evaluate'?'。请刷新账簿核对记录后再操作。':''));
      }
    }finally{
      clearTimeout(timer);
      if(controller.current===active)setBusy(false);
    }
  }
  useEffect(()=>{
    setView(undefined);void load('read');
    return ()=>controller.current?.abort();
  },[announcementId,horizon,runId,parent?.id,reuseChart]);

  function submit(e:FormEvent){
    e.preventDefault();
    if(!preview||busy||!fields.threshold||![fields.thesis,fields.confirmation,fields.invalidation].every(t=>t.trim()))return;
    const data={...fields,symbol,portfolio,horizon,sector,runId:runId||undefined,announcementId:announcementId||undefined,
      chart,parentId:parent?.id,threshold:Number(fields.threshold),evidenceHash:preview.hash};
    const key=JSON.stringify(data);
    if(submitted.current?.key!==key)submitted.current={key,id:crypto.randomUUID()};
    void load('freeze',{...data,requestId:submitted.current.id});
  }
  function edit(r:Row){
    setRunId(r.runId??'');setReuseChart(true);setParent(r);setHorizon(r.horizon);
    setFields({thesis:r.thesis,confirmation:r.confirmation,invalidation:r.invalidation,threshold:String(r.threshold),comparison:r.comparison});
    setAnnouncement(r.evidence.disclosure?.announcementId||'');
    setNotice('修订时会重新获取基准与到期日，原预测继续独立评价。');
  }
  const rows=view?.rows??[];
  const revised=new Set(rows.map(r=>r.parentId));
  const filtered=rows.filter(r=>filter==='全部'||(filter==='待评价'?!r.outcome:!!r.outcome));
  return <div className="fl" aria-label="预测账簿">
    <div className="fl-line fl-heading">
      <h1>预测账簿　{symbol}</h1>
      {onTerminal&&<button onClick={()=>onTerminal(symbol)}>行情 <ArrowUpRight size={13}/></button>}
      <button disabled={busy} onClick={()=>void load('refresh')}><RefreshCw size={13}/> 同步日线与公告</button>
      <button disabled={busy} aria-label="刷新预测账簿" title="刷新预测账簿" onClick={()=>void load('read')}><RotateCcw size={13}/></button>
    </div>
    <small className="fl-meta">{portfolio} · 上海时间{view&&` · 核对于 ${stamp(view.now)}`}</small>
    {candidate&&<div className="fl-reference">
      <b>本机候选 · {chartLabel(candidate.scope)}</b>
      <small>{candidate.metrics.from} 至 {candidate.metrics.to} · 首尾收盘 {signed(candidate.metrics.changePct)} · 最大回撤 {signed(candidate.metrics.drawdownPct)}</small>
      <small>{summarizeInterval(candidate.metrics,candidate.scope.timeframe==='day')}</small>
      {candidate.relative && <small>保存时行业截面 · {candidate.relative.note}</small>}
      <small>{candidate.metrics.sources} · {candidate.metrics.origin} · 接口响应 {stamp(candidate.metrics.syncedAt)}</small>
      <small>{preview?.evidence.chart ? '区间已与本地行情核对，将随预测冻结。' : '图表证据尚未核对。'}{pinned?'请核对公告版本。':'账簿会自动选取最新可用公告。'}</small>
    </div>}
    <div className="fl-split">
      <form onSubmit={submit}>
        <div className="fl-line"><strong>{parent?'修订 V'+parent.revision:'冻结价格假设'}</strong>
          {parent&&<button type="button" disabled={busy} onClick={()=>{setFields(empty);setParent(undefined)}}>取消修订</button>}</div>
        {!candidate && parent?.evidence.chart && <label>
          <input type="checkbox" checked={reuseChart} onChange={e=>setReuseChart(e.target.checked)}/>
          重新核对并沿用原图 · {parent.evidence.chart.count} 根
        </label>}
        <fieldset disabled={busy}>
          <div className="fl-line fl-inputs">
            <select aria-label="预测期限" value={horizon} onChange={e=>setHorizon(Number(e.target.value))}>
              {[1,3,5].map(n=><option key={n} value={n}>{n} 个交易日</option>)}
            </select>
            <span>涨跌幅</span>
            <select aria-label="方向" value={fields.comparison} onChange={e=>setFields({...fields,comparison:e.target.value as Draft['comparison']})}>
              <option value="GE">≥</option><option value="LE">≤</option>
            </select>
            <input type="number" aria-label="涨跌幅阈值" min="-99.99" max="1000" step=".01" required value={fields.threshold}
              onChange={e=>setFields({...fields,threshold:e.target.value})}/><span>%</span>
          </div>
          <div className="fl-preview">
            {preview&&<><b>{preview.evidence.base.date} 收盘 {preview.evidence.base.close.toFixed(2)} 元　→　{preview.evidence.sessions.at(-1)} 收盘</b>
              <small>{preview.evidence.base.source} · 获取 {stamp(preview.evidence.base.receivedAt)}</small></>}
            {changed&&<span role="alert">候选公告内容或采集时间已变化，请重新核对原文或更换公告。</span>}
            {invalid&&<span role="alert">标的、期限或公告来源与时点无法核实，已暂停冻结。</span>}
            {view?.warning&&<span>{view.warning}</span>}
            {busy&&<small>正在核对数据…</small>}
          </div>
          <label>公告证据<select value={announcementId} onChange={e=>{setRunId('');setAnnouncement(e.target.value);clearHandoff()}}>
            <option value="">自动选取最新可用公告</option>
            {announcementId&&!view?.disclosures.some(a=>a.announcementId===announcementId)&&<option value={announcementId}>所选公告 · {announcementId}</option>}
            {view?.disclosures.map(a=><option key={a.announcementId} value={a.announcementId}>{a.disclosedTime===a.receivedTime?'时间未知':stamp(a.disclosedTime).slice(0,10)} {a.title}</option>)}
          </select></label>
          <label>关联研究<select value={runId} onChange={e=>{
            setRunId(e.target.value);const run=runs.find(r=>r.runId===e.target.value);
            if(run?.announcementId)setAnnouncement(run.announcementId);
          }}><option value="">手动预测，不绑定模型</option>
          {runs.map(r=><option key={r.runId} value={r.runId}>{stamp(r.updatedAt)} · {r.modelUsed} · {r.runId.slice(0,12)}</option>)}
          {runId&&!runs.some(r=>r.runId===runId)&&<option value={runId}>{runId}</option>}</select></label>
          {preview&&<><Source item={preview.evidence.disclosure}/><Proof evidence={preview.evidence}/></>}
          <label>研究假设<textarea required maxLength={600} rows={2} value={fields.thesis} onChange={e=>setFields({...fields,thesis:e.target.value})}/></label>
          <label>确认条件<input required maxLength={600} value={fields.confirmation} onChange={e=>setFields({...fields,confirmation:e.target.value})}/></label>
          <label>反证与失效条件<input required maxLength={600} value={fields.invalidation} onChange={e=>setFields({...fields,invalidation:e.target.value})}/></label>
          <small>按沪市日历，从下一完整交易日开始计数。只比较不复权收盘价，除权除息会影响结果。文字条件由人工复核，不计算交易收益。</small>
          <button type="submit" className="fl-submit" disabled={!preview || ![fields.thesis,fields.confirmation,fields.invalidation].every(t=>t.trim()) || !fields.threshold}><LockKeyhole size={13}/>{parent?'冻结新版本':'确认冻结'} · 仅可追加</button>
        </fieldset>
        {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
      </form>
      <div className="fl-history">
        <div className="fl-line"><strong>历史版本 · {rows.length}</strong>
          <button type="button" disabled={busy} onClick={()=>void load('settleDue')} title="仅评价当前组合已到期的人工预测">评价组合到期项</button>
          {['全部','待评价','已评价'].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}</div>
        {!busy&&!filtered.length&&<p className="fl-empty">{error&&!view?'记录读取失败':'此组合与证券下暂无匹配记录'}</p>}
        {filtered.map(r=><HistoryRow key={r.id} row={r} latest={!revised.has(r.id)} edit={edit} busy={busy}
          evaluate={id=>void load('evaluate',undefined,id)}/>)}
      </div>
    </div>
  </div>
}

