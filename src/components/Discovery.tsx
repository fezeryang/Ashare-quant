import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpenText, CalendarClock, Check, FileSearch, History, Link2, Radio, RefreshCw, Search, Square, X } from 'lucide-react';
import type { Catalyst, DiscoveryState, DiscoveryTask, Provider, SourceItem } from '../server/intelligenceGatewayTypes';
import type { AnnouncementDocument,DocumentChunk,IntelligenceEvent } from '../domain/types';
import type { Go } from './MarketBoard';
import {EVENT_TYPE_LABELS} from '../core/eventLabels';
import {sources as getSources,problem,runSource,stamp} from './intelRequests';
import './Discovery.css';
type Props = {symbol:string;disclosure?:string;portfolio:string;page?:number;go:Go};
type Bundle = {document:AnnouncementDocument;chunks:DocumentChunk[]};
const sources:Record<Provider,string>={cninfo:'巨潮公告',local:'本地全文',exa:'Exa 语义',searxng:'网页关键词',pdf:'PDF 取证'};
const labels={running:'执行中',completed:'已完成',failed:'失败',cancelled:'已取消'};
const date=(s?:string|null)=>s?new Date(s).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,16):'未知';
function Calendar({items,onSelect}:{items:Catalyst[];onSelect:(c:Catalyst)=>void}){
  return <section className="dg-calendar">
    <div><CalendarClock size={15}/>未来日期<small>待核对</small></div>
    {items.length?items.map(c=><button key={c.announcementId+c.date+c.label} title={c.quote} onClick={()=>onSelect(c)}>
      <b>{c.date}</b>{c.label}<small>第 {c.page} 页</small></button>):
      <p>已取证原文中暂无可核对的未来日期。</p>}
  </section>
}
function Trace({run}:{run?:DiscoveryTask}){
  const [active,setActive]=useState(-1);
  if(!run)return <div className="dg-hint">执行检索后，可在这里查看采集与取证过程。</div>;
  const i=active<0?run.stages.length-1:active;
  const step=run.stages[i];
  return <section className="dg-trace">
    <header><Radio size={14}/>{run.trigger==='monitor'?'订阅采集':'处理过程'}<span>{labels[run.status]}</span>
      <small>{run.finishedAt?(Date.parse(run.finishedAt)-Date.parse(run.startedAt))+' ms':'运行中'} · {run.costUsd===null?'费用未知':'无计费调用'}</small></header>
    <div className="dg-flow">{run.stages.map((s,j)=><button key={j} onClick={()=>setActive(j)} aria-pressed={j===i}>
      {j===run.stages.length-1&&['failed','cancelled'].includes(run.status)?<X size={13}/>:s.end?<Check size={13}/>:<Radio size={13}/>}
      {s.name}<small>{s.ms!=null?s.ms+' ms':'…'}</small>
    </button>)}</div>
    {step&&<div className="dg-stage"><time>{date(step.start)}</time><span>{step.detail||run.error||'等待来源响应'}</span>
      <small title={run.id}>任务 {run.id.slice(0,8)} · {run.query||run.symbol}</small></div>}
  </section>
}


function DocumentReader({item,symbol,page,event,onPage}:{item:SourceItem;symbol:string;page?:number;event?:IntelligenceEvent;onPage:(page:number)=>void}){
  const [bundle,show]=useState<Bundle>(),[error,warn]=useState(''),[rev,reload]=useState(0);
  const [keyword,filter]=useState('');
  const meta=item.document!;
  useEffect(()=>{
    const controller=new AbortController();
    warn('');
    void fetch('/api/intelligence/document/'+item.announcementId,{signal:controller.signal}).then(async res=>{
      if(!res.ok)throw Error('原件读取失败');
      const b:Bundle=await res.json();
      const d=b.document;
      if(d.status!=='INGESTED'||d.symbol!==symbol||d.announcementId!==item.announcementId||d.sha256!==meta.sha256||
        d.adjunctUrl!==item.url||d.disclosedTime!==item.publishedAt||b.chunks.some(c=>c.symbol!==symbol||c.announcementId!==d.announcementId))throw Error('原件已变化或证券不符，暂停引用');
      if(!controller.signal.aborted)show(b);
    }).catch(e=>{if(!controller.signal.aborted)warn(problem(e))});
    return ()=>controller.abort();
  },[rev,item.announcementId,meta.sha256,symbol]);
  if(error)return <p role="alert">{error} <button onClick={()=>reload(x=>x+1)}>重试</button></p>;
  if(!bundle)return <p>正在核对正文版本…</p>;
  const {chunks,document:d}=bundle;
  const quotes=new Set(event?.citations.filter(c=>c.verified&&c.announcementId===item.announcementId).map(c=>c.chunkId));
  const matches=chunks.filter(c=>c.text.toLowerCase().includes(keyword.trim().toLowerCase()));
  const pages=[...new Set(matches.map(c=>c.pageNumber))];
  const current=keyword.trim()&&!pages.includes(page??1)?pages[0]:page??1;
  const visible=matches.filter(c=>c.pageNumber===current);
  const missing=d.pageCount-new Set(chunks.map(c=>c.pageNumber)).size;
  return <section className="dg-reader">
    <div className="dg-actions">
      <b>原文 · {d.pageCount} 页 / {chunks.length} 段</b>
      <label><Search size={14}/><input type="search" value={keyword} placeholder="在本文查找" aria-label="在本文查找" onChange={e=>filter(e.target.value)}/></label>
      <select aria-label="原文页码" value={current??''} onChange={e=>onPage(+e.target.value)}>
        {!pages.includes(current)&&<option value={current??''}>{current?'第 '+current+' 页':'未命中'}</option>}
        {pages.map(p=><option key={p} value={p}>第 {p} 页</option>)}
      </select>
      <a href={item.url+'#page='+(current??1)} target="_blank" rel="noreferrer">打开 PDF <ArrowUpRight size={13}/></a>
    </div>
    {(!!missing||d.chunkCount!==chunks.length)&&<p role="alert">正文覆盖不完整，{missing} 页没有可核对文本。请复核原件。</p>}
    <div className="dg-pages" key={String(current)+keyword}>
      {visible.length?visible.map(c=><div key={c.chunkId} data-cited={quotes.has(c.chunkId)}>
        <small>第 {c.pageNumber} 页 · 段 {c.paragraphIndex} {quotes.has(c.chunkId)?' · 事件引用':''}</small>
        <p>{c.text}</p>
      </div>):<p>{keyword?'未命中已解析正文。':'此页暂无可核对文本。'}</p>}
    </div>
  </section>;
}

export function Discovery({symbol,portfolio,disclosure,page,go}:Props){
  const [state,set]=useState<DiscoveryState>(),[events,list]=useState<IntelligenceEvent[]>([]);
  const [rev,reload]=useState(0),[error,warn]=useState(''),[notice,report]=useState('');
  const [tab,filter]=useState('全部'),[kind,choose]=useState(''),[held,watch]=useState(false);
  const [job,select]=useState(''),[pending,run]=useState<DiscoveryTask>(),[busy,mark]=useState(false);
  const action=useRef<AbortController|null>(null);
  const refresh=()=>reload(i=>i+1);
  useEffect(()=>{
    const ctl=new AbortController();
    Promise.all([getSources(symbol,ctl.signal,disclosure),fetch('/api/intelligence/events?'+new URLSearchParams({symbol,portfolioId:portfolio}),{signal:ctl.signal}).then(async r=>{
      if(!r.ok)throw Error('事件读取失败');
      return (await r.json()).events as IntelligenceEvent[];
    })]).then(([s,e])=>{
      if(s.symbol!==symbol||e.some(row=>row.symbol!==symbol))throw Error('证据与证券不匹配');
      if(!ctl.signal.aborted){set(s);list(e);warn('')}
    }).catch(e=>{if(!ctl.signal.aborted)warn(problem(e))});
    return ()=>ctl.abort();
  },[symbol,portfolio,rev,disclosure]);
  useEffect(()=>()=>action.current?.abort(),[]);
  useEffect(()=>{
    if(!state?.watch&&!state?.runs.some(r=>r.status==='running'))return;
    const timer=setInterval(()=>{if(!document.hidden&&!busy)refresh()},state.runs.some(r=>r.status==='running')?1500:30000);
    return ()=>clearInterval(timer);
  },[state?.watch,state?.runs,busy]);
  const all=state?.cached??[];
  const index=new Map(events.map(e=>[e.announcementId,e]));
  const allowed=all.filter(a=>{
    const e=index.get(a.announcementId!);
    if(held&&!e?.holdingsMatch?.inWatchlist&&!(e?.holdingsMatch?.totalSharesHeld!>0))return false;
    if(kind&&e?.eventType!==kind)return false;
    if(tab==='已取证')return a.document?.status==='INGESTED';
    if(tab==='待取证')return !a.document||a.document.status!=='INGESTED';
    if(tab==='已提取事件')return !!e;
    return true;
  });
  const item=disclosure?all.find(a=>a.announcementId===disclosure):allowed[0];
  const id=item?.announcementId;
  const event=id?index.get(id):undefined;
  const doc=item?.document;
  const task=pending??state?.runs.find(r=>r.id===job)??state?.runs.find(r=>r.provider==='pdf'&&r.query===id);
  const link=(id?:string,page?:number,replace=false)=>go({view:'events',disclosure:id,page},replace);
  function reset(){link(undefined,undefined,true);select('');report('')}
  async function sync(provider:'cninfo'|'pdf'){
    if(busy)return;
    mark(true);report('');
    const req=action.current=new AbortController();
    const q=provider==='pdf'?id!:''; 
    try{
      const result=await runSource(symbol,provider,q,req.signal,run);
      select(result.id);
      if(result.status!=='completed')report(result.error||'未完成取证');
      if(provider==='pdf'&&result.status==='completed')link(q,1,true);
    }catch(e){report(req.signal.aborted?'已停止等待，任务状态见处理过程':problem(e))}
    finally{action.current=null;mark(false);run(undefined);refresh()}
  }
  const dates=state?.catalysts.filter(c=>all.some(a=>a.announcementId===c.announcementId&&!a.blocked&&a.document?.sha256===c.hash))??[];
  const pick=dates.find(c=>c.announcementId===id&&c.page===page);
  const parsed=doc?.status==='INGESTED'&&!item?.blocked;
  return <section className="dg" aria-label="事件与证据">
    <div className="dg-title"><h1><BookOpenText size={18}/>事件与证据</h1>
      <button onClick={()=>go({space:'stock'})}>{state?.name} {symbol} <ArrowUpRight size={13}/></button>
      <span className="dg-space"/>
      <small>巨潮最近成功 {date(state?.lastSync)} · {state?.watch?'订阅中':'按需同步'}</small>
      <button className="dg-border" onClick={()=>go({view:'search'})}><Search size={14}/>搜索与跟踪</button>
      <button className="dg-border" disabled={busy} onClick={()=>sync('cninfo')}><RefreshCw size={14}/>同步最新公告</button>
      {busy&&<button onClick={()=>action.current?.abort()}><Square size={13}/>停止</button>}
    </div>
    {error&&<p role="alert">{error} {state?'保留上次记录':''}<button onClick={refresh}>重试</button></p>}
    {notice&&<p role="status">{notice}</p>}
    <Calendar items={dates} onSelect={c=>{filter('全部');choose('');watch(false);link(c.announcementId,c.page);select('')}}/>
    <div className="dg-grid">
      <section className="dg-list">
        <header><b>公告 {allowed.length}</b><span className="dg-space"/>
          <select aria-label="取证进度" value={tab} onChange={e=>{filter(e.target.value);reset()}}>
            {['全部','待取证','已取证','已提取事件'].map(x=><option key={x}>{x}</option>)}
          </select>
          <select aria-label="事件分类" value={kind} onChange={e=>{choose(e.target.value);reset()}}>
            <option value="">全部分类</option>{Object.entries(EVENT_TYPE_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>
        </header>
        <label className="dg-hold"><input type="checkbox" checked={held} onChange={e=>{watch(e.target.checked);reset()}}/> 仅自选或当前组合持仓的事件</label>
        <div className="dg-scroll">{!state&&!error&&<p>正在核对公告版本…</p>}
          {!allowed.length&&state&&<p>当前范围没有可用公告。</p>}
          {allowed.map(a=><button key={a.announcementId} disabled={busy} aria-pressed={a.announcementId===id}
            onClick={()=>{link(a.announcementId);select('');report('')}}>
            <small>{date(a.publishedAt).slice(0,10)}　{a.blocked?'版本冲突':a.document?.status==='INGESTED'?'已取证 · '+a.document.pageCount+' 页':'待取证'}　{EVENT_TYPE_LABELS[index.get(a.announcementId!)?.eventType!]}</small>
            <span>{a.title}</span>
          </button>)}
        </div>
      </section>
      <div className="dg-column">
        {item&&id?<article>
          <header><b>巨潮资讯 · {id}</b><span className="dg-space"/>
            <a href={item.url} target="_blank" rel="noreferrer"><Link2 size={13}/>来源原文 <ArrowUpRight size={13}/></a></header>
          <div className="dg-detail" data-id={id}>
            <h2>{item.title}</h2>
            <div className="dg-times"><span>披露 {date(item.publishedAt)}</span><span>首见 {date(item.firstSeenAt)}</span><span>本版可用 {date(item.availableAt)}</span></div>
            {item.blocked&&<p role="alert">与已有公告字段冲突，暂停取证与研究引用。</p>}
            {event&&parsed&&<section className="dg-event"><b>{EVENT_TYPE_LABELS[event.eventType]} · {event.extractionEngine==='DETERMINISTIC_PARSER'?'规则提取':'模型提取'}</b>
              <small>　事件可用 {stamp(event.availableTime)} · {event.confidenceStatus??'待核'}</small>
              <p>{event.summary}</p>
              {!!event.keyMetrics.length&&<p>{event.keyMetrics.join('　')}</p>}
              <div className="dg-actions">{event.citations.filter(c=>c.announcementId===id).map(c=><button className="dg-border" key={c.chunkId} title={c.quoteExcerpt} onClick={()=>link(id,c.pageNumber,true)}>
                第 {c.pageNumber} 页 · 段 {c.paragraphIndex} {c.verified?'已核对':'待核'}</button>)}</div>
            </section>}
            {pick&&<blockquote>{pick.quote}<small>第 {pick.page} 页 · {pick.label} · 候选日期待核</small></blockquote>}
            <details><summary>溯源 · v{item.version} · {item.hash.slice(0,14)}</summary>
              <p>索引 SHA-256　{item.hash}<br/>来源快照　{item.sourceHash||'未存原响应'}<br/>PDF　{doc?.sha256||'未取证'}<br/>取证时间　{stamp(doc?.ingestedAt)}</p>
            </details>
            <div className="dg-actions">
              <button className={parsed?'dg-border':'dg-primary'} disabled={busy||item.blocked||!!error} onClick={()=>sync('pdf')}><FileSearch size={14}/>{busy?'执行中…':parsed?'重新取证':'提取 PDF 与事件'}</button>
              {parsed&&<>
                <button className="dg-primary" onClick={()=>go({space:'stock',view:'harness',disclosure:id})}>带入深度研究 <ArrowUpRight size={14}/></button>
                <button className="dg-border" onClick={()=>{sessionStorage.setItem('v4.forecast.source.'+symbol,id);go({space:'review'})}}>带入预测账簿 <ArrowUpRight size={14}/></button>
              </>}
              <button className="dg-border" onClick={()=>go({space:'stock',view:'impact'})}>查看个股影响 <ArrowUpRight size={14}/></button>
            </div>
            {parsed&&<DocumentReader key={id+doc.sha256} item={item} event={event} page={page} symbol={symbol} onPage={n=>link(id,n,true)}/>}
          </div>
        </article>:<div className="dg-hint">{disclosure?'当前证券未找到所选公告 '+disclosure:'暂无可展示的原件'}</div>}
        <div className="dg-actions"><History size={14}/><select aria-label="历史任务" value={task?.id??''} onChange={e=>select(e.target.value)}>
          <option value="">取证和检索历史</option>
          {state?.runs.map(r=><option key={r.id} value={r.id}>{date(r.startedAt).slice(5)} · {sources[r.provider]} {r.query.slice(0,16)} · {labels[r.status]}</option>)}
        </select></div>
        {task&&<Trace key={task.id} run={task}/>}
      </div>
    </div>
  </section>;
}
