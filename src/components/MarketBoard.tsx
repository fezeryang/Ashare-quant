import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronRight, RefreshCw, Search, Star, ShieldCheck, CalendarClock, Radio, Radar, X } from 'lucide-react';
import type { BroadIndexSnapshot, MarketSectorStructureSnapshot as Snapshot, SectorStructureItem as Industry, IntelligenceEvent, WatchlistInstrument } from '../domain/types';
import { getShanghaiParts } from '../core/calendar';
import type { WorkspaceContext } from '../core/workspace';
import type { WithMarketStatus } from '../server/marketDailyTables';
import type { SystemStatusPayload } from './OverviewPanel';
import {useLiveMarket} from './useLiveMarket';
import type {LivePacket} from '../server/liveMarket';
import './board.css';
type LiveBoard=NonNullable<LivePacket['board']>;
type DisplaySector=Industry|LiveBoard['allSectors'][number];

export const pct=(x:number|null|undefined)=>x==null||!Number.isFinite(x)?'—':(x>0?'+':'')+x.toFixed(2)+'%';
const amount=(x:number|null|undefined)=>x==null||!Number.isFinite(x)?'—':(x/1e8).toLocaleString('zh-CN',{maximumFractionDigits:1});
const tone=(x:number|null|undefined)=>!x?'var(--muted)':x>0?'var(--up)':'var(--down)';
const stamp=(s:string)=>Number.isFinite(Date.parse(s)) ? new Date(s).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}) : '时间未知';
type BoardSnapshot=Snapshot & Partial<Pick<WithMarketStatus<Snapshot>, 'dataStatus' | 'dataIssues'>>;
export type Go=(next:Partial<WorkspaceContext>,replace?:boolean)=>void;

function validDay(day:string, today:string) {
  return /^\d{4}-\d\d-\d\d$/.test(day) && day <= today && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
}

function indexState(row:BroadIndexSnapshot, today:string, marketDay?:string) {
  if (row.origin==='SIMULATED') return {hidden:true, label:'仿真已隐藏'};
  if (row.origin==='UNAVAILABLE' || !Number.isFinite(row.lastPrice) || (row.lastPrice??0)<=0) return {hidden:true,label:'不可用'};
  if (!validDay(row.tradeDate,today)) return {hidden:true,label:'日期异常'};
  const issue = row.origin==='DELAYED' ? '延迟' : !Number.isFinite(row.changePct) ? '缺涨跌幅' : '';
  return {hidden:false,label:[issue,row.tradeDate!==marketDay ? row.tradeDate : ''].filter(Boolean).join(' ')};
}

function IndexQuote({row,state}:{row:BroadIndexSnapshot;state:ReturnType<typeof indexState>}){
  const points=state.hidden?[]:row.sparklineCloses, lo=Math.min(...points), hi=Math.max(...points);
  const color=tone(row.changePct);
  const line=points.map((v,i)=>(i*99/Math.max(1,points.length-1))+','+(32-(v-lo)*30/(hi-lo||1))).join(' ');
  const id='line'+row.symbol.replace('.','');
  return <div className="mb-index" title={[row.source,row.origin,row.tradeDate,`近 ${points.length} 根日线`].join(' · ')}>
    <div><span>{row.name}</span><strong>{state.hidden?'—':row.lastPrice?.toFixed(2)}</strong>
      {state.hidden ? <small>{state.label}</small> : <b style={{color}}>{pct(row.changePct)}</b>}</div>
    {state.label && !state.hidden && <small>{state.label}</small>}
    {points.length>1 && !state.label && <svg viewBox="0 0 100 40" role="img" aria-label={row.name+'近期收盘走势'} preserveAspectRatio="none">
      <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor={color} stopOpacity=".28"/><stop offset="1" stopColor={color} stopOpacity=".01"/></linearGradient></defs>
      <polygon fill={'url(#'+id+')'} points={'0,40 '+line+' 99,40'}/><polyline stroke={color} points={line} fill="none" strokeWidth="1.6" vectorEffect="non-scaling-stroke"/>
    </svg>}
  </div>
}

function tiles(rows:DisplaySector[],x=0,y=0,w=100,h=100): Array<{s:DisplaySector,x:number,y:number,w:number,h:number}> {
  if(!rows.length)return [];
  if(rows.length===1)return [{s:rows[0],x,y,w,h}];
  const total=rows.reduce((a,s)=>a+s.totalTurnoverCny,0);
  let sum=rows[0].totalTurnoverCny,i=1;
  while(i<rows.length-1 && sum+rows[i].totalTurnoverCny/2<total/2)sum+=rows[i++].totalTurnoverCny;
  const r=sum/total;
  return w*1.8>=h ? [...tiles(rows.slice(0,i),x,y,w*r,h),...tiles(rows.slice(i),x+w*r,y,w*(1-r),h)] :
    [...tiles(rows.slice(0,i),x,y,w,h*r),...tiles(rows.slice(i),x,y+h*r,w,h*(1-r))];
}
function Breadth({snapshot:s}:{snapshot:Snapshot|LiveBoard}){
  const b=s.marketBreadth, max=Math.max(1,...s.returnDistribution.map(x=>x.count));
  return <section className="mb-box mb-breadth">
    <header><h2>市场宽度</h2><span>上涨占比 <b style={{color:'var(--up)'}}>{b.advanceRatioPct==null?'—':b.advanceRatioPct.toFixed(1)+'%'}</b></span></header>
    <div className="mb-count"><span style={{color:'var(--up)'}}>上涨 <b>{b.advancingCount}</b></span><span>平 {b.flatCount}</span><span style={{color:'var(--down)'}}>下跌 <b>{b.decliningCount}</b></span></div>
    <div className="mb-share">{[b.advancingCount,b.flatCount,b.decliningCount].map((n,i)=><i key={i} style={{flex:n,background:tone(1-i)}}/>)}</div>
    <div className="mb-hist" aria-label="涨跌幅分布">{s.returnDistribution.map((d,i)=><div key={d.id} title={d.label+' · '+d.count+' 只'}>
      <i style={{height:d.count/max*73+'%',background:'var(--'+(d.tone==='flat'?'muted':d.tone)+')'}}><em>{d.count}</em></i>
      <span>{['≤−7','−5','−3','−1','<0','平','>0','+1','+3','+5','≥7%'][i]}</span>
    </div>)}</div>
    <div className="mb-summary"><div>成交额（亿）<b>{amount(b.totalTurnoverCny)}</b></div>{'first' in s?<div>下跌占比<b>{pct(b.decliningCount*100/b.universeCount)}</b></div>:<div>较上日<b style={{color:tone(b.turnoverDeltaPct)}}>{pct(b.turnoverDeltaPct)}</b></div>}
    {b.limitUpCount===null?<div>有效样本<b>{b.universeCount}</b></div>:<div title="根据日线和证券板块规则估算，非交易所官方统计">涨停 / 跌停 · 估算<b><span style={{color:'var(--up)'}}>{b.limitUpCount}</span> / <span style={{color:'var(--down)'}}>{b.limitDownCount}</span></b></div>}</div>
  </section>
}

export function MarketBoard({ctx,go,snapshot:s,busy,error,refresh,status,watch,toggle,events,openAI}:{
  ctx:WorkspaceContext;go:Go;snapshot?:BoardSnapshot;busy:boolean;error:string;refresh:()=>void;
  status?:SystemStatusPayload;watch:WatchlistInstrument[];toggle:(symbol:string)=>void;events:IntelEventList;openAI:()=>void;
}){
  const [sort,setSort]=useState('涨幅'), [term,setTerm]=useState(''), [period,setPeriod]=useState(false);
  const [side,setSide]=useState<{sector:string;mode:string}>();
  const [more,setMore]=useState(false);
  const rows=useRef<HTMLDivElement>(null);
  const movers=useRef<HTMLElement>(null);
  const [revision,check]=useState(0);
  const {packet,error:liveError,pending}=useLiveMarket('board',revision);
  const live=period?undefined:packet?.board;
  const today=packet?.session.day??getShanghaiParts(new Date()).dateStr;
  const dated=s && validDay(s.tradeDate,today);
  const full=s && dated && s.dataStatus!=='UNAVAILABLE' && s.dataScope==='FULL_MARKET_TUSHARE' && s.marketBreadth.universeCount>0;
  const list:DisplaySector[]=live?.allSectors??(full?s.allSectors:[]);
  const sorted=list.filter(v=>v.industry.includes(term.trim())).sort((a,b)=>sort==='成交额'?b.totalTurnoverCny-a.totalTurnoverCny:sort==='跌幅'?a.avgPctChg-b.avgPctChg:b.avgPctChg-a.avgPctChg);
  const selected=ctx.sector && !term ? list.find(x=>x.industry===ctx.sector) : sorted.find(x=>x.industry===ctx.sector) ?? sorted[0];
  const industry=selected?.industry;
  const defaultMode=selected && selected.topLosers.length && (!selected.topGainers.length || selected.avgPctChg<0) ? '领跌' : '领涨';
  const mode=side && side.sector===industry ? side.mode : defaultMode;
  const moves=(mode==='领涨'?selected?.topGainers:selected?.topLosers)??[];
  const heat=list.filter(x=>Number.isFinite(x.totalTurnoverCny) && x.totalTurnoverCny>0).sort((a,b)=>b.totalTurnoverCny-a.totalTurnoverCny).slice(0,20);
  const d=s?.dualFeedback, pf=status?.primaryPortfolio, known=status?.overviewMetrics.ledgerEntryCount && pf?.id===ctx.portfolio;
  const indices=(s?.indices??[]).map(row=>({row,state:indexState(row,today,dated?s.tradeDate:undefined)}));
  const indexIssue=indices.some(item=>item.state.label) || !indices.length;
  const sources=new Set(indices.map(({row})=>row.source?.startsWith('Tushare')?'Tushare':'来源待核'));
  const indexSource=sources.size===1 ? ([...sources][0]+' 指数').trim() : '多源指数';
  const available=indices.filter(item=>!item.state.hidden).length;
  const indexLabel=!indices.length ? '指数不可用'
    : available<indices.length ? `可用 ${available}/${indices.length}`
    : indices.some(item=>item.row.origin==='DELAYED') ? '含延迟'
    : !dated ? '见各指数日期'
    : indices.some(item=>item.row.tradeDate!==s.tradeDate) ? '交易日不一致' : '涨跌幅缺失';
  const stale=!!error || s?.dataStatus==='STALE';
  const incomplete=s?.dataStatus==='INCOMPLETE';
  const snapshotLabel=live?(liveError?'STALE · 上次行情':packet?.session.phase==='午间休市'?'午间休市':packet?.session.phase==='盘后已收盘'?'收盘核对':'盘中行情'):full ? (s.tradeDate<today?'历史收盘':'日线快照') : busy ? '正在读取' : '全市场行情不可用';
  const warning=stale?'已过期 · STALE':incomplete?'覆盖不全 · INCOMPLETE':s?.dataStatus==='EOD'?'EOD':'覆盖待核验';
  const issueCount=s?.dataIssues?.length??0;

  // Keep the chosen row in view without scrolling the workspace on desktop.
  useLayoutEffect(()=>{
    const parent=rows.current, row=parent?.querySelector<HTMLElement>('[aria-pressed=true]');
    if(!parent || !row || term) return;
    const offset=row.getBoundingClientRect().top-parent.getBoundingClientRect().top;
    if(offset<0 || offset+row.offsetHeight>parent.clientHeight) parent.scrollTop+=offset-parent.clientHeight/2+row.offsetHeight/2;
  },[industry,term]);
  function pick(sector:string,fromMap=false){
    if(fromMap) setTerm('');
    setSide(undefined);
    go({sector});
    if(movers.current && movers.current.getBoundingClientRect().top>window.innerHeight-120){
      movers.current.scrollIntoView({block:'start'});
      movers.current.focus({preventScroll:true});
    }
  }
  return <div className="mb">
    <div className="mb-bar"><h1>市场指挥台</h1>
      <span className="mb-date" data-warning={!!liveError||!live&&(stale || incomplete || (!full && !busy))}>{snapshotLabel} {live?
        <time dateTime={live.last} title="本批报价的最早和最晚源时间，上海时间">{today} {live.first.slice(11,19)}–{live.last.slice(11,19)}</time>:dated && <time dateTime={s.tradeDate}>{s.tradeDate}</time>}</span>
      {full && !live && <button className="mb-quality" data-warning={stale || incomplete || !s.dataStatus} onClick={()=>go({space:'settings'})} title="查看数据来源与覆盖情况">
        {warning}{issueCount>0 && ` · ${issueCount} 项`}<ChevronRight size={12}/></button>}
      <span>{packet?.session.phase??status?.marketSession?.phaseLabel??'时段未知'}</span>
      <div className="mb-push"/>
      {live&&<small className="mb-sources">Tushare · {liveError?'上次覆盖 ':''}{live.marketBreadth.universeCount.toLocaleString()}{liveError?' 只':' 只有效报价'} · 指数 {packet?.quotes.length??0} 项 · 自动更新</small>}
      {!live&&s && <small className="mb-sources">
        {full ? `Tushare · ${s.marketBreadth.universeCount.toLocaleString('zh-CN')} 只` : '截面不完整'}
        <span data-warning={indexIssue}>{indices.length?indexSource+(indexIssue?' · '+indexLabel:''):indexLabel}</span>
        {s.syncedAt && <span title={s.syncedAt}>同步于 {stamp(s.syncedAt)} (上海)</span>}
      </small>}
      {pending&&<span>核对盘中报价…</span>}
      <button disabled={busy} onClick={()=>{check(n=>n+1);if(!live)refresh()}}><RefreshCw size={13} className={busy?'animate-spin':''}/>{busy?'读取中':live?'刷新报价':'同步行情'}</button>
    </div>
    {(liveError||packet?.indexError)&&<div role="alert" className="mb-warn">
      {liveError?(live?'STALE':'UNAVAILABLE'):packet?.quotes.length?'PARTIAL':'UNAVAILABLE'} · {[liveError,packet?.indexError].filter(Boolean).join('，')} · 请核对源时间
    </div>}
    {error && <div role="alert" className="mb-warn">收盘截面 · {error} <button onClick={()=>go({space:'settings'})}>检查数据源 <ChevronRight size={13}/></button></div>}
    {!period&&packet?.session.active?<div className="mb-strip">
      {!packet.quotes.length&&<small>盘中指数不可用</small>}{packet.quotes.slice(more?-5:0,more?undefined:5).map(q=>
      <div key={q.symbol} className="mb-index" title={q.source+' · '+stamp(q.eventTime)}>
        <div><span>{q.name}</span><strong>{q.lastPrice.toFixed(2)}</strong><b style={{color:tone(q.changePct)}}>{pct(q.changePct)}</b></div>
        <time style={{fontSize:12,color:'var(--muted)'}} dateTime={q.eventTime}>{q.eventTime.slice(11,19)}</time>
      </div>)}
      {packet.quotes.length>5&&<button aria-label={more?'前一组指数':'更多指数'} onClick={()=>setMore(!more)}><ChevronRight size={16}/></button>}
    </div>:!!indices.length && <div className="mb-strip">{indices.slice(more?-5:0,more?undefined:5).map(item=><IndexQuote key={item.row.symbol} {...item}/>)}
      {indices.length>5 && <button aria-label={more?'前一组指数':'更多指数'} onClick={()=>setMore(!more)}><ChevronRight size={16} style={{transform:more?'rotate(180deg)':''}}/></button>}</div>}
    {!full&&!live ? <section className="mb-box mb-empty" role="status"><h2>{busy?'正在读取行情与行业快照…':s?.dataScope==='LOCAL_CACHE_PARTIAL' && s.marketBreadth.universeCount>0 && s.dataStatus!=='UNAVAILABLE'?`本地缓存 · ${s.marketBreadth.universeCount} 只，无法代表全市场`:'暂无可核实的全市场截面 · UNAVAILABLE'}</h2>
      {!busy && <span>市场宽度、行业排名与个股榜暂不可用，请检查数据源后重新同步。</span>}
      <button onClick={()=>go({space:'terminal'})}>查看个股行情 <ArrowUpRight size={14}/></button>{!error && <button onClick={()=>go({space:'settings'})}>检查数据源</button>}</section> :
    <>
      <div className="mb-top">
        <section className="mb-box mb-map"><header><h2>行业热力图</h2><span>{heat.length>0 && `成交额前 ${heat.length} · 面积按成交额`}</span>
          <div className="mb-push"/><button aria-pressed={!period} onClick={()=>setPeriod(false)}>{packet?.board?'盘中':'当日'}</button><button disabled={!full} aria-pressed={period} onClick={()=>setPeriod(true)}>近 3 日收盘</button>
        </header>
        <div className="mb-tiles">{!heat.length && <p>行业成交额不可用</p>}{tiles(heat).map(({s,x,y,w,h})=>{
          const change=period?s.threeDayAvgPctChg:s.avgPctChg;
          return <button key={s.industry} aria-pressed={selected?.industry===s.industry} aria-label={`${s.industry} ${pct(change)}，查看个股`} aria-controls="mb-movers" onClick={()=>pick(s.industry,true)}
            title={s.industry+' · '+pct(change)+' · 成交 '+amount(s.totalTurnoverCny)+' 亿 · '+s.stockCount+' 只'}
            style={{left:x+'%',top:y+'%',width:w+'%',height:h+'%',background:'color-mix(in srgb, '+tone(change)+' '+Math.min(63,19+Math.abs(change??0)*18)+'%, #121b26)'}}>
            <span>{s.industry}</span><b>{pct(change)}</b><small>{amount(s.totalTurnoverCny)} 亿</small></button>
        })}</div></section>
        <Breadth snapshot={live??s!}/>
      </div>
      <div className="mb-bottom">
        <section className="mb-box mb-rank"><header><h2>行业轮动</h2><span>{sorted.length}</span>
          <div className="mb-push"/>{['涨幅','跌幅','成交额'].map(v=><button key={v} aria-pressed={sort===v} onClick={()=>{setSort(v);rows.current?.scrollTo(0,0)}}>{v}</button>)}</header>
          <div className="mb-row mb-label"><div className="mb-search"><Search size={13}/>
            <input placeholder="搜行业" aria-label="搜行业" value={term} onChange={e=>{setTerm(e.target.value);rows.current?.scrollTo(0,0)}}
              onKeyDown={e=>{if(e.nativeEvent.isComposing)return; if(e.key==='Escape')setTerm(''); if(e.key==='Enter' && sorted[0])pick(sorted[0].industry)}}/>
            {term&&<button aria-label="清空行业搜索" onClick={()=>setTerm('')}><X size={13}/></button>}</div>
            <span>日涨跌幅</span><span>上涨/总数</span><span>成交(亿)</span></div>
          <div className="mb-rows" ref={rows}>{sorted.map(v=><button key={v.industry} className="mb-row" aria-controls="mb-movers" aria-pressed={selected===v} onClick={()=>pick(v.industry)}>
            <span>{v.industry}</span><b style={{color:tone(v.avgPctChg)}}>{pct(v.avgPctChg)}</b><span>{v.advancingCount}/{v.stockCount}</span><span>{amount(v.totalTurnoverCny)}</span></button>)}
            {!sorted.length&&<p>{list.length?'没有匹配行业':'暂无行业分类数据'}</p>}</div>
        </section>
        <section className="mb-box mb-move" id="mb-movers" ref={movers} tabIndex={-1} aria-labelledby="mb-industry">
          <header><h2 id="mb-industry" aria-live="polite">{industry??(ctx.sector && !term ? ctx.sector : '行业')} · 个股</h2>
            {selected && <b title="行业单日涨跌幅" style={{color:tone(selected.avgPctChg)}}>{pct(selected.avgPctChg)}</b>}
            <div className="mb-push"/>{['领涨','领跌'].map(v=><button aria-pressed={mode===v} disabled={!industry} key={v} onClick={()=>industry && setSide({sector:industry,mode:v})}>{v}</button>)}
            {industry && <button title="查看行业详情" onClick={()=>go({space:'strategy',sector:industry,view:'sector-detail'})}>详情 <ArrowUpRight size={13}/></button>}</header>
          <div className="mb-stock mb-label"><span>证券 · 打开行情</span><span>{live?'最新价':'收盘价'}</span><span>日涨跌幅</span><span>成交(亿)</span></div>
          <div className="mb-scroll" key={`${industry}-${mode}`}>{moves.map(v=><div key={v.symbol} className="mb-stock-row">
            <button className="mb-stock" title={`打开行情终端 · ${v.name} ${v.symbol}`+('eventTime' in v?' · '+stamp(String(v.eventTime)):'')} onClick={()=>go({space:'terminal',symbol:v.symbol,sector:v.industry})}>
              <span>{v.name} <small>{v.symbol.slice(0,6)}</small><ArrowUpRight size={12}/></span>
              <b>{Number.isFinite(v.close)?v.close.toFixed(2):'—'}</b><b style={{color:tone(v.pctChg)}}>{pct(v.pctChg)}</b><span>{amount(v.turnoverCny)}</span></button>
            <button onClick={()=>toggle(v.symbol)} aria-label={'切换自选 '+v.name} aria-pressed={watch.some(w=>w.symbol===v.symbol)}><Star size={13}/></button>
          </div>)}{!moves.length&&<p>{industry?`该行业暂无${mode}个股`:ctx.sector && !term?'当前截面未覆盖所选行业，请重新选择':'选择行业查看个股'}</p>}</div>
        </section>
        <ForwardWatch key={ctx.portfolio} portfolio={ctx.portfolio} watch={watch.map(x=>x.symbol)} go={go}>
          <div className="mb-focus-body"><h3><Radio size={14}/> 收盘研究 · {s?.tradeDate?.slice(5)??'暂无'} · 前日样本平均涨跌</h3>
          <div className="mb-pulse">{[['涨幅前 20',d?.prevTop20NextDayAvgPct],['涨停股',d?.prevLimitUpNextDayAvgPct],['跌幅前 20',d?.prevBottom20NextDayAvgPct]].map(([label,n])=><div key={label}>{label}<b style={{color:tone(n as number)}}>{pct(n as number)}</b></div>)}</div>
          <button onClick={openAI}>研究 {ctx.symbol} <ArrowUpRight size={13}/></button>
          <button onClick={()=>go({space:'strategy'})}><Radar size={15}/> 查看跨日样本与主线研究<ChevronRight size={13}/></button>
          <button onClick={()=>go({space:'ledger'})}><ShieldCheck size={15}/>{known?'组合持仓 '+pf?.positionsCount+' 只 · 检查风险':!status || pf?.id!==ctx.portfolio?'核对组合与持仓':'组合尚无可核对流水'}<ChevronRight size={13}/></button>
          <button onClick={()=>go({space:'intel',view:'events'})}><CalendarClock size={15}/>{events===null?'事件源暂不可用':events.length?'近期事件 · '+events.length+' 条':'暂无事件 · 查阅公司公告'}<ChevronRight size={13}/></button>
          {events?.slice(0,2).map(e=><button key={e.eventId} onClick={()=>go({space:'intel',symbol:e.symbol,view:'events',sector:''})}>{e.title}</button>)}
          <button onClick={()=>go({space:'review'})}>追踪预测与失效条件 <ChevronRight size={13}/></button></div>
        </ForwardWatch>
      </div>
    </>}
    {!full&&!live&&<ForwardWatch key={ctx.portfolio} portfolio={ctx.portfolio} watch={watch.map(x=>x.symbol)} go={go}>
      <div className="mb-focus-body"><button onClick={openAI}>研究 {ctx.symbol} <ArrowUpRight size={13}/></button></div>
    </ForwardWatch>}
    {(full||live) && <div className="mb-foot"><span>行业等权 · 至少 3 只成分股，未分类不计入行业</span><span>金额单位亿元 · 上海时间 · 只读研究</span></div>}
  </div>
}
type IntelEventList=IntelligenceEvent[]|null;
import {ForwardWatch} from './ForwardWatch';
