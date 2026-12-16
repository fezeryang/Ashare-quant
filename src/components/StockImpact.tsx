import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,RefreshCw} from 'lucide-react';
import type {StockImpact} from '../server/radarService';
import {CurrentQuote} from './MarketFeedStatus';
import './StockImpact.css';

const base='/api/discovery/radar';
const clock=(v?:string)=>!v?'未知':v.length===10?v.slice(5):new Date(v).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(5,19);
const stamp=(v:string)=>v.length===10?v.slice(5):clock(v).slice(0,11).replace(/ 00:00$/,'');
type Item=StockImpact['items'][number];
type Props={symbol:string;onEvidence:(hash:string)=>void;onChart?:()=>void;onResearch?:(view:'stock-forecast'|'harness')=>void};

export function useRadarUpdates(refresh:()=>void){
  const action=useRef(refresh);
  action.current=refresh;
  useEffect(()=>{
    let timer:number|undefined;
    const update=()=>{if(!document.hidden)action.current()};
    const stream=new EventSource(base+'/events');
    stream.onmessage=()=>{window.clearTimeout(timer);timer=window.setTimeout(update,450)};
    const fallback=window.setInterval(update,30000);
    document.addEventListener('visibilitychange',update);
    return ()=>{stream.close();window.clearTimeout(timer);window.clearInterval(fallback);document.removeEventListener('visibilitychange',update)};
  },[]);
}

function Discussion({forum:f}:Pick<StockImpact,'forum'>){
  const [tone,setTone]=useState('');
  const sample=f.sample,n=sample?.rows.length??0;
  const entries=sample?.rows.filter(r=>!tone||r.tone===tone)??[];
  return <section className="si-discussion">
    <h3>股吧讨论 <small>近 24 小时 · 东方财富</small></h3>
    {f.error&&<p role="alert">{f.error} · {sample?'保留上次样本':'暂无样本'}</p>}
    {!sample?<p>暂无可核验的帖子。</p>:!n?<p>首页未筛出近 24 小时的本股讨论。</p>:<>
      <div className="si-key"><strong>{n} 条</strong> 去重标题 · {sample.positive+sample.negative} 条命中倾向词</div>
      <div className="si-stack" role="img" aria-label={`偏积极 ${sample.positive}，未判定 ${sample.unknown}，偏消极 ${sample.negative}`}>
        {[sample.positive,sample.unknown,sample.negative].map((v,i)=><i key={i} style={{width:v/n*100+'%'}}/>)}
      </div>
      <div className="si-legend">{(['偏积极','未判定','偏消极'] as const).map((t,i)=><button key={t} aria-pressed={tone===t} onClick={()=>setTone(t===tone?'':t)}><i/>{t} {[sample.positive,sample.unknown,sample.negative][i]}</button>)}</div>
      <p>仅统计首页本股普通帖。疑问、否定、词义冲突及未命中均不判定。点击图例筛选，样本不代表全体投资者。</p>
      <div className="si-posts">{entries.map(post=><a key={post.url} href={post.url} rel="noreferrer" target="_blank">
        <small>{stamp(post.at)}　{post.tone}{post.word&&' · '+post.word}</small>{post.title} ↗</a>)}
        {!entries.length&&<p>当前分类没有样本。</p>}
      </div>
    </>}
  </section>;
}

function Observation({item}:{item:Item}){
  const market=item.market;
  const values=market?.observations??[];
  const scale=Math.max(.01,...values.map(r=>Math.abs(r.pct??0)));
  return <section className="si-observed">
    <h3>取证后表现 <small>不复权 · Tushare</small></h3>
    {!market?<p>待观察 · 缺少取证后首个收盘价或交易日历。</p>:<>
      <small>基准 {market.start} 收盘 {market.close.toFixed(2)} 元</small>
      {values.map(({n,pct,end})=><div className="si-return" key={n} title={end}><span>+{n} 日</span><div>{pct!=null&&<i style={{background:pct>0?'var(--up)':'var(--down)',width:50*Math.abs(pct)/scale+'%',left:50+50*Math.min(0,pct)/scale+'%'}}/>}</div>
        <b>{pct==null?'待观察':(pct>0?'+':'')+pct.toFixed(2)+'%'}</b></div>)}
    </>}
    <p>以本版入库后的首个收盘为基准，对照后续 1、3、5 个交易日。缺失不补值，价格变化不能证明事件因果。</p>
  </section>;
}

const categories=['公司','政策与数据','行业新闻'];
function PublicationDays({items,day,select}:{items:Item[];day:string;select:(date:string)=>void}){
  const [hover,focus]=useState('');
  const dates=Array.from(new Set(items.map(i=>i.day))).sort();
  const chart=dates.map(date=>{
    const list=items.filter(i=>i.day===date);
    return {date,count:list.length,values:categories.map(k=>list.filter(i=>i.group===k).length)};
  });
  if(!chart.length)return null;
  const max=Math.max(...chart.map(d=>d.count));
  const active=chart.find(d=>d.date===(hover||day))??chart.at(-1)!;
  return <div className="si-days">
    <div><b>发布日分布</b><small>{active.date.slice(5)} · {active.count} 条</small>
      {categories.map((name,i)=><small key={name}><i data-group={i}/>{name} {active.values[i]}</small>)}
      {day&&<button onClick={()=>select('')}>清除日期</button>}
    </div>
    <div className="si-columns" onMouseLeave={()=>focus('')}>{chart.map(d=>
      <button key={d.date} aria-label={d.date+' 发布 '+d.count+' 条'} aria-pressed={day===d.date}
        onFocus={()=>focus(d.date)} onBlur={()=>focus('')} onMouseEnter={()=>focus(d.date)} onClick={()=>select(day===d.date?'':d.date)}>
        <span>{d.values.map((n,i)=><i key={i} data-group={i} style={{height:n/max*100+'%'}}/>)}</span>{d.date.slice(5)}
      </button>)}
    </div>
    <small>仅列有记录的发布日，按索引条数统计。点击日期筛选下方原文。</small>
  </div>;
}

function Results({data:d,onEvidence}:Pick<Props,'onEvidence'>&{data:StockImpact}){
  const [group,choose]=useState('全部');
  const [picked,pick]=useState('');
  const [day,setDay]=useState('');
  const grouped=d.items.filter(i=>group==='全部'||i.group===group);
  const chosenDay=grouped.some(i=>i.day===day)?day:'';
  const rows=grouped.filter(i=>!chosenDay||i.day===chosenDay);
  const item=rows.find(i=>i.hash===picked)??rows[0];
  const stale=d.health.filter(h=>['UNAVAILABLE','STALE','未采集','时间未知'].includes(h.status));
  const delayed=[d.forum,d.news].some(v=>v.status!=='REAL_PUBLIC_PROBE');
  return <>
    <details className="si-sources">
      <summary>来源与时效　{d.watching?'快讯每 15 秒轮询':'全市场监测已暂停'} · 个股页每分钟检查
        {!!stale.length&&<em> · {stale.length} 个公开源异常</em>}{delayed&&<em> · 个股源延迟或不可用</em>}
        <span>最近成功　资讯 {clock(d.news.success)}　股吧 {clock(d.forum.success)}</span></summary>
      <p>上海时间。轮询间隔不代表发布延迟。新闻及公告取近 7 天，中国政府网与发改委取近 30 天。仅限所采索引及本地巨潮公告，排除时间未知、降噪和隔离项。</p>
      <p>新浪个股页 {d.news.status} · {d.news.error||'检查 '+(d.news.scanned??'—')+' 条，标题命中 '+(d.news.matched??'—')+' 条'}　股吧 {d.forum.status} · {d.forum.error||'检查 '+(d.forum.scanned??'—')+' 条'}</p>
      {d.health.map(h=><div key={h.source}>{h.label} · {h.seconds}s　{h.error||h.status}　最近成功 {clock(h.success)}　最新发布 {clock(h.latest)}</div>)}
    </details>
    <div className="si-layout"><section className="si-timeline">
      <nav>{['全部',...categories].map(t=><button key={t} aria-pressed={group===t} onClick={()=>{choose(t);pick('');setDay('')}}>{t} {d.items.filter(i=>t==='全部'||i.group===t).length}</button>)}</nav>
      <PublicationDays items={grouped} day={chosenDay} select={v=>{setDay(v);pick('')}}/>
      {item?<><article>
        <small>{item.source} · {item.group==='政策与数据'&&item.category==='其他动态'?'官方发布':item.category}　{item.tier}　{item.basis}</small>
        <h2>{item.title}</h2>
        <p>发布 {stamp(item.published)}　入库 {clock(item.available)}　上海时间</p>
        {item.excerpt&&<details><summary>查看收录摘要</summary>{item.excerpt}</details>}
        <div className="si-check"><b>{item.group==='公司'?'公司核查':'行业传导待核'}</b>{item.check}</div>
        <div className="si-actions"><a href={item.url} rel="noreferrer" target="_blank">查看原文 ↗</a><button onClick={()=>onEvidence(item.hash)}>核对行情与财报 <ArrowUpRight size={14}/></button></div>
      </article>
      <div className="si-events" key={group+chosenDay}>{rows.map(r=><button key={r.hash} aria-pressed={item===r} onClick={()=>pick(r.hash)}>
        <time>{stamp(r.published)}</time><span><small>{r.group} · {r.source} · {r.basis}</small>{r.title}</span>
      </button>)}</div></>:<p>当前索引没有匹配记录。可在情报发现中检查来源，或从公告与检索补充巨潮披露。</p>}
    </section>
    <aside>{item&&<Observation item={item}/>}<Discussion forum={d.forum}/></aside></div>
  </>;
}

export function StockImpactPanel({symbol,onEvidence,onChart,onResearch}:Props){
  const [data,set]=useState<StockImpact>();
  const [error,warn]=useState(''),[loading,mark]=useState(false);
  const active=useRef<AbortController|null>(null);
  async function read(sync=false){
    if(active.current||document.hidden)return;
    const controller=active.current=new AbortController();
    if(sync)mark(true);
    try{
      const response=await fetch(base+'/stock'+(sync?'':'?symbol='+symbol),{signal:controller.signal,...sync?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({symbol})}:{}});
      if(!response.ok)throw Error();
      const next:StockImpact=await response.json();
      if(next.symbol!==symbol)throw Error();
      if(!controller.signal.aborted){set(next);warn('')}
    }catch{if(!controller.signal.aborted)warn('未能更新本股情报，已有记录仅供回看。')}
    finally{if(active.current===controller){active.current=null;mark(false)}}
  }
  useEffect(()=>{
    void read(true);
    const timer=window.setInterval(()=>void read(true),62000);
    return ()=>{window.clearInterval(timer);active.current?.abort();active.current=null};
  },[symbol]);
  useRadarUpdates(()=>void read(!data||!!data.news.next&&Date.parse(data.news.next)<=Date.now()||!!data.forum.next&&Date.parse(data.forum.next)<=Date.now()));
  return <div className="si" aria-label="个股影响">
    <header><h2>{data?.name} {symbol} · 个股影响</h2><small>{data?.industry}</small> <CurrentQuote symbol={symbol}/>
      {onResearch&&<><button onClick={()=>onResearch('stock-forecast')}>看情景与触发条件 ↗</button><button onClick={()=>onResearch('harness')}>查研究依据 ↗</button></>}
      {onChart&&<button onClick={onChart}>打开行情 ↗</button>}
      <button disabled={loading} onClick={()=>void read(true)}><RefreshCw size={14}/>{loading?'核对中':'检查更新'}</button>
    </header>
    {error&&<p role="alert">{error}</p>}
    {data?.symbol===symbol?<Results data={data} onEvidence={onEvidence}/>:!error&&<p>核对公开资讯与讨论样本…</p>}
  </div>;
}
