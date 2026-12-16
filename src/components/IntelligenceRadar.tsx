import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Bell, BrainCircuit, ChevronRight, ExternalLink, GitBranch, Radio, RefreshCw, Search } from 'lucide-react';
import type { RadarState, Detail } from '../server/radarService';
import type { Signal, Packet } from '../server/radarEngine';
import type { Analysis } from '../server/radarResearch';
import {useRadarUpdates} from './StockImpact';
import './IntelligenceRadar.css';

type Props={initialId?:string;symbol:string;sector:string;onTerminal:(s:string)=>void;onSector:(s:string,symbol:string)=>void;onSources:(disclosure?:string)=>void};
const names:Record<string,string>={gov:'中国政府网·政策',ndrc:'国家发改委·通知',sinaStock:'新浪个股资讯',yicai:'第一财经',sina:'新浪财经 7×24',eastmoney:'东方财富资讯',pbc:'中国人民银行',nbs:'国家统计局',szse:'深交所公告',sse:'上交所公告',cninfo:'巨潮资讯',exa:'Exa',searxng:'网页检索'};
const time=(v?:string|null)=>!v?'未知':v.length===10?v:new Date(v).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,19);
const num=(v?:number|null)=>v==null?'—':v.toFixed(2);
const signed=(v?:number|null,unit='%')=>v==null?'—':(v>0?'+':'')+num(v)+unit;
const money=(v:number|null)=>v===null?'—':num(v/1e8);
const colour=(v:number|null)=>v? v>0?'up':'down':'';
const base='/api/discovery/radar';
async function request<T>(path:string,body?:object,signal?:AbortSignal):Promise<T>{
 const r=await fetch(path,{signal,...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 if(!r.headers.get('content-type')?.includes('application/json'))throw Error('情报服务未响应');
 const j=await r.json();if(!r.ok)throw Error(j.error||'未取得有效结果');return j;
}
const problem=(e:unknown)=>e instanceof Error?e.message:'请求失败';
function relevant(r:Signal,state:RadarState){return r.direct.some(d=>d.symbol===state.symbol)||r.sectors.some(s=>s.name===state.industry)}
function Process({state:s}:{state:RadarState}){
 const [step,select]=useState(-1);
 const kept=s.rows.filter(r=>r.tier!=='降噪'&&r.tier!=='隔离');
 const mapped=kept.filter(r=>r.sectors.length||r.direct.length);
 const nodes=[['汇入',s.count],['合并后',s.rows.length],['保留',kept.length],['已关联',mapped.length]] as const;
 return <div className="ir-process">
  <div className="ir-flow">{nodes.map(([label,n],i)=><button key={label} aria-pressed={step===i} onClick={()=>select(step===i?-1:i)}><span>{label} <b>{n}</b></span><i style={{width:`${s.count?n/s.count*100:0}%`}}/></button>)}
   <button className="ir-diagnostics" aria-pressed={step===4} onClick={()=>select(step===4?-1:4)}><Radio size={14}/>来源与耗时 {s.health.some(h=>['UNAVAILABLE','STALE','未采集'].includes(h.status))&&' · 异常'}</button>
  </div>
  {step>=0&&step<4&&<div className="ir-process-note">{[
    `公开索引、当前证券的巨潮缓存与历史检索。只取最新版本，非全市场公告。${s.rows.filter(r=>r.e.source==='cninfo').length} 条本股公告。`,
    `同日同标题且摘要和发行人一致才合并；共折叠 ${s.count-s.rows.length} 条。近似标题保留核查，不作独立印证。`,
    `降噪 ${s.rows.filter(r=>r.tier==='降噪').length} 条，隔离 ${s.rows.filter(r=>r.tier==='隔离').length} 条。超 7 天（政府网、发改委 30 天）、营销、价格复述、程序性公告等降权；更正优先复核。不是真假判定。`,
    `保留的线索中，${mapped.filter(r=>r.direct.length).length} 条关联发行人或提及公司，其余仅匹配行业。未映射 ${kept.length-mapped.length} 条。`
  ][step]} · {s.version} · 本地整理 {s.duration} ms · {time(s.at)}</div>}
  {(step===4)&&<div className="ir-health">{s.health.map(h=><div key={h.source}>
    <b>{h.label} · {h.status} · {h.seconds}s</b><p>{h.stage?.error||h.stage?.note||`索引 ${h.stage?.scanned??'—'} → 收录 ${h.stage?.count??'—'} · 新版本 ${h.stage?.added??'—'}`} · {h.stage?.ms??'—'} ms</p>
    <small>最新发布 {time(h.stage?.latest)}<br/>上次成功 {time(h.success)} {h.stage?.lagSeconds!=null&&' · 首见滞后 '+h.stage.lagSeconds+' 秒'}{h.stage?.error?' · 以下可能含旧缓存':''}</small></div>)}</div>}
 </div>
}
export function IntelligenceRadar(props:Props){
 const {symbol}=props;
 const [state,setState]=useState<RadarState>();const [id,choose]=useState(props.initialId||'');
 const [filter,setFilter]=useState(props.initialId?'全部':'关注');const [query,setQuery]=useState('');const [source,setSource]=useState('');
 const [message,error]=useState('');const [busy,setBusy]=useState(false);const [cool,setCool]=useState(0);
 const ctl=useRef<AbortController|null>(null);
 async function load(path?:string,body?:object){
  ctl.current?.abort(); const c=ctl.current=new AbortController();
  try{if(path){setBusy(true);await request(base+path,body,c.signal)}
   const next=await request<RadarState>(base+'?symbol='+symbol,undefined,c.signal);
   if(!c.signal.aborted&&next.symbol===symbol){setState(next);setCool(next.cooldown);error('')}
  }catch(e){if(!c.signal.aborted)error(problem(e))}finally{if(!c.signal.aborted)setBusy(false)}
 }
 useEffect(()=>{void load();return()=>ctl.current?.abort()},[]);
 useRadarUpdates(()=>{if(!busy)void load()});
 useEffect(()=>{if(cool){const t=setTimeout(()=>setCool(cool-1),1000);return()=>clearTimeout(t)}},[cool]);
 if(!state)return <div className="ir">{message||'读取本地公开证据…'}{message&&<button onClick={()=>load()}>重试</button>}</div>;
 const match=state.rows.filter(r=>(!source||[r.e,...r.copies].some(e=>e.source===source))&&[r.e.title,r.e.excerpt,r.category,...r.sectors.map(s=>s.name),...r.direct.flatMap(d=>[d.symbol,d.name])].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const filters:Record<string,(r:Signal)=>boolean>={最新:r=>!!r.day&&r.tier!=='隔离',政策与数据:r=>['gov','ndrc','pbc','nbs'].includes(r.e.source),关注:r=>!['降噪','隔离'].includes(r.tier),本股与行业:r=>relevant(r,state),重点:r=>r.tier==='重点',核查:r=>r.tier==='核查',待核:r=>r.tier==='待核',降噪:r=>r.tier==='降噪',隔离:r=>r.tier==='隔离',全部:()=>true};
 const visible=match.filter(filters[filter]).sort((a,b)=>filter==='最新'||filter==='政策与数据'?b.day.localeCompare(a.day)||Date.parse(b.e.published!)-Date.parse(a.e.published!):Number(relevant(b,state))-Number(relevant(a,state)));
 const row=id?visible.find(r=>r.e.hash===id):visible[0];
 return <section className="ir" aria-label="前沿情报雷达">
  <div className="ir-head"><h1><Radio size={18}/>前沿情报雷达</h1><button onClick={()=>props.onTerminal(symbol)}>{state.name} {symbol} · {state.industry}<ArrowUpRight size={13}/></button>
    <span className="ir-grow"/><small>{state.next?'监测中 · 快讯每 15 秒':'公开源按需更新'} · 最近成功 {time(state.health.find(h=>h.source==='sina')?.success).slice(11)||'—'}</small>
    <button className="ir-border" onClick={()=>load('/watch',{enabled:!state.next})} disabled={busy}><Bell size={14}/>{state.next?'暂停监测':'开启监测'}</button>
    <button className="ir-primary" onClick={()=>load('/collect',{})} disabled={busy||state.busy||!!cool}><RefreshCw size={14}/>{state.busy?'采集中':cool?`${cool}s 后可更新`:'更新 '+state.health.length+' 源'}</button></div>
  {message&&<p role="alert">{message} · 旧数据仅供回看 <button onClick={()=>load()}>重试</button></p>}
  <Process state={state}/>
  <div className="ir-grid"><div className="ir-side">
   <div className="ir-query"><label><Search size={14}/><input aria-label="过滤情报" placeholder="标题、公司、代码或行业" value={query} onChange={e=>{setQuery(e.target.value);setFilter('全部');choose('')}}/></label>
    <select aria-label="筛选来源" value={source} onChange={e=>{setSource(e.target.value);setFilter('全部');choose('')}}><option value="">所有来源</option>{Object.entries(names).map(([key,n])=><option key={key} value={key}>{n} · {state.rows.filter(r=>r.e.source===key).length}</option>)}</select></div>
   <div className="ir-filters">{Object.entries(filters).map(([k,fn])=><button key={k} aria-pressed={filter===k} onClick={()=>{setFilter(k);choose('')}}>{k} {match.filter(fn).length}</button>)}</div>
   <div className="ir-list" key={filter+source+query}>{visible.map(r=><button key={r.e.hash} aria-pressed={row===r} onClick={()=>choose(r.e.hash)}>
    <small><b data-tier={r.tier}>{r.tier}</b> {names[r.e.source]} · {time(r.e.published).slice(5)||'未知'} {r.e.version>1&&' · v'+r.e.version}</small>
    <strong>{r.e.title}</strong><small>{['gov','ndrc','pbc','nbs'].includes(r.e.source)&&r.category==='其他动态'?'官方发布':r.category}　{r.sectors.map(s=>s.name).join(' / ')||'暂无映射'} {r.copies.length>0&&` · 合并 ${r.copies.length}`}</small>
   </button>)}{!visible.length&&<p>没有匹配记录。可切换“全部”、清空筛选或采集公开源。</p>}</div>
  </div>
  {row?<EvidenceView key={row.e.hash} {...{row,state,props}} jump={hash=>{setSource('');setQuery('');setFilter('全部');choose(hash)}}/>:<div className="ir-box">{id?'这条证据已更新或离开当前索引，请重新选择。':'选择线索查看原文与证据。'}<button onClick={()=>props.onSources()}>查询巨潮公告或检索网页 ↗</button></div>}
  </div>
 </section>
}
function EvidenceView({state,row:r,props,jump}:{state:RadarState;row:Signal;props:Props;jump:(hash:string)=>void}){
 const {e}=r;
 const options=state.members.filter(m=>r.sectors.some(s=>s.name===m.industry)&&(!r.day||m.listed<=r.day));
 const [focus,pick]=useState(options.find(m=>m.symbol===state.symbol)?.symbol??r.direct[0]?.symbol??options[0]?.symbol??'');
 const industry=options.find(m=>m.symbol===focus)?.industry;
 const [revision,refresh]=useState(0);
 return <div className="ir-detail">
  <article className="ir-box" id="ir-E"><div className="ir-line"><b>E　{names[e.source]} · {r.category}</b><span className="ir-grow"/>{r.tier!=='隔离'&&<a href={e.url} target="_blank" rel="noreferrer">查看原文 <ExternalLink size={13}/></a>}</div>
    <h2>{e.title}</h2><small>发布 {time(e.published)}　首次发现 {time(e.first)}　此版可用 {time(e.available)} · 上海</small>
    <p className="ir-reasons"><b data-tier={r.tier}>{r.tier}</b>　{r.reasons.join(' · ')}</p>
    {e.excerpt&&<details><summary>{e.articleHash?'报告章节与数据':'查看收录摘要'}</summary><blockquote>{e.excerpt}</blockquote></details>}
    <details><summary>来源与重复核对 · v{e.version} · 合并 {r.copies.length} · 近似 {r.near.length}</summary>
      <small>条目 SHA-256 {e.hash}<br/>索引快照 {e.snapshot||'本地公告，未存原响应'}{e.articleHash&&<><br/>正文 SHA-256 {e.articleHash}</>}</small>
      {r.copies.map(c=><a key={c.url} href={c.url} target="_blank" rel="noreferrer">同题 · {names[c.source]} · {c.title}</a>)}
      {r.near.map(k=><button key={k} onClick={()=>jump(k)}>核对近似标题 · {state.rows.find(r=>r.e.hash===k)?.e.title}</button>)}
    </details>
    {e.source==='cninfo'&&e.announcementId&&<button className="ir-border" onClick={()=>props.onSources(e.announcementId)}>打开公告与 PDF 取证 ↗</button>}
  </article>
  {r.tier==='隔离'?<div className="ir-box">已隔离，不送模型。</div>:!focus?<div className="ir-box">没有可靠的 A 股映射，未绑定当前证券。<button onClick={()=>props.onSources()}>继续检索 ↗</button></div>:<>
   <div className="ir-path"><GitBranch size={15}/><span>命中「{r.sectors.find(s=>s.name===industry)?.via}」</span><ChevronRight size={14}/>
    <button onClick={()=>industry&&props.onSector(industry,focus)}>{industry} <ArrowUpRight size={13}/></button><ChevronRight size={14}/>
    <select aria-label="关联证券" value={focus} onChange={ev=>pick(ev.target.value)}>{options.map(o=><option key={o.symbol} value={o.symbol}>{o.name} {o.symbol} · {o.industry}</option>)}</select>
    <button onClick={()=>props.onTerminal(focus)}>打开行情 <ArrowUpRight size={13}/></button></div>
   <Inspection key={focus+':'+revision} {...{focus,r,props,state}} refresh={()=>refresh(n=>n+1)}/>
  </>}
 </div>
}
function Inspection({focus,r,props,state,refresh}:{focus:string;r:Signal;props:Props;state:RadarState;refresh:()=>void}){
 const params={symbol:props.symbol,focus,hash:r.e.hash};
 const [data,show]=useState<Detail>(); const [msg,error]=useState('');const [task,setTask]=useState('');
 const current=useRef<AbortController|null>(null);
 useEffect(()=>{const c=current.current=new AbortController();request<Detail>(base+'/detail?'+new URLSearchParams(params),undefined,c.signal).then(d=>{
  if(d.packet.symbol!==focus||d.packet.event.hash!==r.e.hash)throw Error('证据与当前标的不符');show(d);
 }).catch(e=>{if(!c.signal.aborted)error(problem(e))});return()=>current.current?.abort()},[]);
 async function run(kind:'财报'|'AI'){
  if(!data||task)return;
  const c=current.current=new AbortController();setTask(kind);error('');
  try{
   if(kind==='财报'){await request('/api/m3/financials/sync',{symbol:focus},c.signal);refresh()}
   else{const report=await request<Analysis>(base+'/analyze',{...params,key:data.packet.key},c.signal);if(report.key!==data.packet.key)throw Error('分析已过期');show({...data,report})}
  }catch(e){error(c.signal.aborted?'已取消等待，未展示新结果':problem(e))}finally{setTask('')}
 }
 if(!data)return <p>{msg||'核对关联关系与收盘批次…'} {msg&&<button onClick={refresh}>重试</button>}</p>;
 const {packet:p,report}=data;const f=p.financial;
 return <><div className="ir-bar"><b>{p.name} · {p.link}</b><small>{p.link==='行业样本'?'同业比较，非已证实受益者。':''}关联计算 {data.duration} ms</small><span className="ir-grow"/><button onClick={refresh}>重读快照</button></div>
 <div className="ir-results"><Market p={p}/><div className="ir-box" id="ir-F"><div className="ir-line"><b>F　财务对照</b><span className="ir-grow"/><button disabled={!!task} onClick={()=>run('财报')}>{task==='财报'?'同步中…':'同步三表'}</button></div>
  {f?<><small>{f.report} 累计 · 披露 {f.disclosed}</small><table><thead><tr><th>亿元</th><th>本期</th><th>上年同期</th><th>同比</th></tr></thead><tbody>{f.metrics.map(m=><tr key={m.name}><td>{m.name}</td><td>{money(m.current)}</td><td>{money(m.prior)}</td><td>{signed(m.yoy)}</td></tr>)}</tbody></table>
    <small>{f.source} · {f.priorReport??'无同期'}<br/>{data.frozen?'已冻结事件时点财报。':'按事件时点回查，未冻结。'}负基数或缺项不计算增速。</small></>:<p>UNAVAILABLE · 事件时点无可核实三表。同步后的新资料不会回填冻结快照。不会用估值替代财报。</p>}</div></div>
 {msg&&<p role="alert">{msg}</p>}
 <div className="ir-box ir-ai"><div className="ir-line"><BrainCircuit size={16}/><b>AI 深度分析</b><small>{report?.model??(state.ai.configured?state.ai.model:'未配置')}</small><span className="ir-grow"/>
  {report?<small>{time(report.at)} · {report.ms} ms · {report.tokens??'未知'} tokens</small>:task==='AI'?<button onClick={()=>current.current?.abort()}>分析中 · 取消</button>:<button className="ir-primary" disabled={!state.ai.configured||!!task||r.tier==='降噪'} onClick={()=>run('AI')}>生成六项分析</button>}</div>
  {report?<>{report.parts.map(part=><div key={part.title} className="ir-part"><b>{part.title}</b>{part.refs.map(id=><button key={id} onClick={()=>document.getElementById('ir-'+id)?.scrollIntoView({block:'center'})}>{id}</button>)}<p>{part.text}</p></div>)}
  <small>引用按钮定位输入，非逐句事实认证。快照 {p.key.slice(0,16)} · 假设待核，非交易信号。</small></>:<small>{r.tier==='降噪'?'降噪区仅供人工复查，不自动送模。':!state.ai.configured?'DeepSeek 未配置，未调用模型。':'按需发送本条公开证据、关联标的、收盘与已同步财报。可能产生模型费用。'} 未生成报告时只展示规则与实测数据。</small>}
 </div></>
}
function Market({p}:{p:Packet}){
 const m=p.market;const bars=m?.bars??[];const max=Math.max(.01,...[m?.market,m?.sector,m?.stock].map(x=>Math.abs(x??0)));
 const hi=Math.max(...bars.map(x=>x.close)),lo=Math.min(...bars.map(x=>x.close));
 return <div className="ir-box" id="ir-M"><div className="ir-line"><b>M　收盘截面对比</b><span className="ir-grow"/><small>{m?.day} · {m?.status??'UNAVAILABLE'}</small></div>
 {m?<>{[['市场等权',m.market],[p.industry,m.sector],[p.name,m.stock]].map(([label,val])=>{const v=val as number|null;return <div className="ir-plot" key={label}><span>{label}</span><div>{v!=null&&<i className={colour(v)} style={{left:v>=0?'50%':`${50+v/max*50}%`,width:`${Math.abs(v)/max*50}%`}}/>}</div><b className={colour(v)}>{signed(v)}</b></div>})}
  <small>相对行业 {signed(m.excess,' 个百分点')} · 换手 {m.turnover==null?'—':num(m.turnover)+'%'}<br/>量变化 {signed(m.volumeChange)} · PE {num(m.pe)} · PB {num(m.pb)}</small>
  <div className="ir-line">{bars.length>1&&<svg viewBox="0 0 130 30" aria-label="不复权收盘走势" role="img"><polyline points={bars.map((b,i)=>`${2+i*126/(bars.length-1)},${27-(b.close-lo)/Math.max(hi-lo,.001)*24}`).join(' ')}/></svg>}<small>Tushare · {bars.length} 日不复权<br/>收盘 {num(m.close)} 元</small></div>
  <small>{m.timing}。{m.issues.join('；')}</small></>:<p>UNAVAILABLE · 缺少已验证的市场收盘快照。</p>}</div>
}
