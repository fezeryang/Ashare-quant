import {useRef,useState,type ReactNode} from 'react';
import {ChevronDown, Activity, ArrowUpRight, Check, CircleAlert, LoaderCircle} from 'lucide-react';
import {ratioText,signed,reviewAfter,type Reading, type assessWindow} from '../../core/marketReading';
import type {MarketTerminalBundle,TerminalStep} from '../../domain/types';
import {compact,tone} from './TerminalChart';
import {RuleEvidence} from './RuleEvidence';
import './reading.css';

const feeds={quote:['收盘','Tushare daily'],bars:['K 线','Tushare daily'],basic:['估值','Tushare daily_basic'],news:['公告','巨潮资讯'],calendar:['日历','Tushare trade_cal']};
const states={running:'读取中',ready:'已取回',failed:'不可用',cached:'仅缓存',empty:'空结果'};
export function SourceTrace({steps,loading,error,adjusted}:{steps:TerminalStep[];loading:boolean;error?:string;adjusted:boolean}){
  const [open,setOpen]=useState(false);
  const entries=(Object.keys(feeds) as TerminalStep['id'][]).filter(id=>id!=='calendar'||steps.some(s=>s.id===id)).map(id=>{
    const step=steps.find(s=>s.id===id);
    const state=step?.state==='running' && !loading?'failed':step?.state;
    return {id,state,detail:step?.state==='running' && !loading?'同步中断':step?.detail,ms:step?.elapsedMs};
  });
  const finished=entries.filter(e=>e.state && e.state!=='running').length;
  return <div className="tr-feeds">
    <button aria-label="数据来源与处理过程" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <b><Activity size={14}/> {loading?`取数 ${finished}/${entries.length}`:error?'同步失败':'数据来源'}</b>
      {entries.map(({id,state})=>{
        const Icon=state==='ready'?Check:state==='running'?LoaderCircle:CircleAlert;
        return <span key={id} data-state={state} title={state?states[state]:'未接收'}>
          {state && <Icon size={12} className={state==='running'?'animate-spin':''}/>}{feeds[id][0]}
          {state && state!=='ready' && state!=='running' && ' · '+states[state]}</span>;
      })}<ChevronDown size={13}/>
    </button>
    {open && <div className="tr-log" aria-live="polite">{entries.map(({id,state,detail,ms})=><div key={id} data-state={state}>
      <b>{feeds[id][1]}{id==='bars' && (adjusted?' + adj_factor':' · 不复权')}</b>
      <span>{state?states[state]:'未接收'} · {detail||'—'}</span><code>{state && state!=='running' && ms!=null && !(!ms && state==='failed')?ms+' ms':'—'}</code>
    </div>)}{error && <p>{error}</p>}</div>}
  </div>;
}

function Drawdown({r}:{r:Reading}) {
  const xy=r.path.map((v,i)=>`${i*120/(r.count-1)},${2+v*25/(r.drawdown||-1)}`).join(' ');
  return <svg viewBox="0 0 120 30" preserveAspectRatio="none" role="img" aria-label={`收盘回撤曲线，最大回撤 ${signed(r.drawdown)}`}>
    <polygon points={'0,2 '+xy+' 120,2'} fill="currentColor" opacity=".13"/>
    <polyline points={xy} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth="1.5"/>
  </svg>;
}
export function PathPanel({r,issues=[],label,children,onResearch,onRange,analysis}: {
  analysis?:ReturnType<typeof assessWindow>;r:Reading;issues?:string[];label:string;children?:ReactNode;onResearch?:()=>void;onRange?:(from:string,to:string)=>void;
}){
  const [open,setOpen]=useState(false);
  const limited=issues.length>0;
  const body=useRef<HTMLDivElement>(null);
  function jump(selector:string){
    const panel=body.current;
    const section=panel?.querySelector(selector);
    if(panel && section){
      const offset=section.getBoundingClientRect().top-panel.getBoundingClientRect().top;
      panel.scrollTop+=offset-(panel.querySelector('header')?.clientHeight??0)-4;
    }
  }
  return <section className="tr-result" aria-label="量价判断">
    <button className="tr-summary" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <span><small>{label} · {r.count} 根</small><b data-limited={limited}>{limited?'数据待核 · 暂停判断':r.title}</b></span>
      <span><small>首尾收盘</small><b style={{color:tone(r.change)}}>{signed(r.change)}</b></span>
      <span><small>最大回撤</small><b>{signed(r.drawdown)}</b></span><Drawdown r={r}/>
      <span><small>末量 / 前 5 均量</small><b>{ratioText(r.volume)}</b></span>
      <strong>{open?'收起':'查看依据'}<ChevronDown size={14}/></strong>
    </button>
    {limited && <p className="tr-warn">{issues.join(' · ')}</p>}
    {open && <div className="tr-body" ref={body} key={r.from+r.to}>
      <header><b>{r.from} → {r.to}</b>
        {analysis && !limited && <nav aria-label="判断依据导航">
          <button onClick={()=>jump('.tr-evidence')}>量价</button>
          {analysis.study && <button onClick={()=>jump('.tr-rules')}>异动复核</button>}
          {analysis.relative && <button onClick={()=>jump('.tr-relative')}>行业对照</button>}
          {analysis.history && onRange && label.includes('日线') && <button onClick={()=>jump('.tr-review')}>后续表现</button>}
          <button onClick={()=>jump('.tr-context>p:last-child')}>口径</button>
        </nav>}
        {!limited && onResearch && <button onClick={onResearch}>带入研究 <ArrowUpRight size={13}/></button>}
      </header>
      <div className="tr-evidence">
        <div><small>末收在区间的位置 · 涨 {r.up} 平 {r.flat} 跌 {r.down}</small>
          <div className="tr-scale">{r.position!=null && <i style={{left:r.position+'%'}}/>}</div>
          <div className="tr-values">{r.low.toFixed(2)}<b>{r.close.toFixed(2)} · {r.position==null?'无价差':r.position.toFixed(1)+'%'}</b>{r.high.toFixed(2)}</div>
          {!limited && <p>{r.location}{r.count>=6 && `（${r.previousLow.toFixed(2)} – ${r.previousHigh.toFixed(2)}）`}</p>}</div>
        <div><small>区间成交 {compact(r.total,'手')}</small>
          <p>前 5 根均量 {compact(r.mean,'手')} · 末量比值 {ratioText(r.volume)}</p>
          <small>{r.volume==null?'样本不足、均量为零或周期不可比，跳过量能判断。':'观察规则　≥ 1.50× 放量，≤ 0.70× 缩量。'}</small></div>
        <div><small>最大回撤 · 相对此前最高收盘</small>
          <p>{r.peakAt?`${r.peakAt} → ${r.troughAt}`:'区间内收盘未回落'}</p>
          {r.peakAt && onRange && (r.peakAt!==r.from || r.troughAt!==r.to) && <button onClick={()=>onRange(r.peakAt,r.troughAt)}>图上定位回撤 <ArrowUpRight size={12}/></button>}</div>
      </div>
      {children}
      {!limited && <footer><span><b>后续核对　</b>{r.follow}</span></footer>}
    </div>}
  </section>;
}

export function Evidence({analysis:a,bundle,locate}:{analysis:ReturnType<typeof assessWindow>;bundle:MarketTerminalBundle;locate:(from:string,to:string)=>void}){
  const weekly=bundle.timeframe!=='day';
  const review=a.issues.length?[]:reviewAfter(bundle,a.reading);
  const {basic:b,missing,unknown,session,relative}=a;
  const value=(n?:number|null)=>n!=null && Number.isFinite(n)?n.toFixed(2):'—';
  return <div className="tr-context">
    {a.study ? <RuleEvidence key={bundle.symbol+a.metrics.from+a.metrics.to+bundle.syncedAt} study={a.study} bars={a.metrics.bars} locate={locate}
      expand={bundle.bars[0].date<a.metrics.from?()=>locate(bundle.bars[0].date,a.metrics.to):undefined}/>
      : !weekly && !a.issues.length && <p>20 日异动核对需要连续、有效且有成交的 21 根前复权日线。
        {bundle.adjustment==='QFQ' && bundle.bars[0].date<a.metrics.from && <button onClick={()=>locate(bundle.bars[0].date,a.metrics.to)}>扩展至此前全部</button>}</p>}
    {relative ? <div className="tr-relative">
      <div><b>{relative.day} · 单日对照</b><p>个股 {signed(relative.stock)} · {relative.divergence}</p>{relative.lead}</div>
      {[{title:relative.name,data:relative.group,avg:relative.industry},{title:'全市场',data:relative.market,avg:relative.overall}].map(({title,data,avg})=><div key={title}>
        <b>{title}均涨跌 {signed(avg)}</b>　涨 {data.share.toFixed(1)}%
        <div className="tr-share">{[data.up,data.flat,data.down].map((n,i)=><i key={i} style={{flex:n,background:tone(1-i)??'var(--muted)'}}/>)}</div>
        涨 {data.up}　平 {data.flat}　跌 {data.down}</div>)}
    </div> : <p>缺少同日完整行情截面，未判断行业相对强弱。</p>}
    {review.length>0 && <div className="tr-review"><b>事后复核</b>　相对选区末收 · 不参与原判断
      <div>{review.map(item=><span key={item.days}>第 {item.days} 个交易日<br/>
        {item.change!=null && <><b style={{color:tone(item.change)}}>{signed(item.change)}</b>　{item.date} · {item.close?.toFixed(2)}<br/></>}
        {item.status}</span>)}</div>
    </div>}
    <p>{weekly?'日线聚合 · 首尾周期可能不完整，未核对周期内缺口':`交易日历 · ${missing.length} 个缺口，${unknown.length} 天待核`}　最近收盘 {session} · {a.metrics.sources}</p>
    {!!(missing.length+unknown.length) && <details><summary>查看待核日期</summary>{[...missing,...unknown].sort().join('　')}</details>}
    <p>{b?`同日估值 · PE TTM ${value(b.peTtm)}　PB ${value(b.pb)}　换手率 ${b.turnoverRatePct==null?'—':value(b.turnoverRatePct)+'%'}。${b.peTtm!=null && b.peTtm<=0?'盈利非正，市盈率不适合直接比较。':''}`:'没有匹配末日的本次估值。'} 估值仅供对照。</p>
    <p>公告按当前可得记录展示，未用于历史判断。区间计算基于本次价格口径，未作预测。</p>
  </div>;
}
