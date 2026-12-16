import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,Bell,BellRing,BookmarkPlus,Check,ExternalLink,FileText,Globe2,Inbox,RefreshCw,Search,Square} from 'lucide-react';
import type {SearchResult,Hit,TrackingSummary} from '../server/eventResearch';
import type {DiscoveryState,DiscoveryTask} from '../server/intelligenceGatewayTypes';
import {searchScopes,splitTerms,verificationStages,windows,type Stage,type MatchMode,type SearchScope} from '../core/intelQuery';
import type {Go} from './MarketBoard';
import {api,problem,runSource,sources,stamp} from './intelRequests';
import './eventResearch.css';

type Track=SearchResult['topicTracks'][number];
type Query={query:string;days:number;scope:SearchScope;mode:MatchMode};
const filters=['检索结果','反证候选','跟踪中','已归档'] as const;
type Filter=typeof filters[number];
const origin={local:'本地归档',cninfo:'巨潮公告',searxng:'网页关键词',exa:'Exa 语义'} as const;
type Provider=keyof typeof origin;
function initial(symbol:string):Query{
  const fallback:Query={query:'',days:90,scope:'all',mode:'any'};
  try{
    const x=JSON.parse(sessionStorage.getItem('intel.query.'+symbol)??'null');
    if(typeof x?.query==='string'&&windows.includes(x.days)&&Object.hasOwn(searchScopes,x.scope)&&['any','all'].includes(x.mode))return x;
  }catch{}
  return fallback;
}
function same(a:Query,b:Query){
  return a.scope===b.scope&&a.mode===b.mode&&a.days===b.days&&
    splitTerms(a.query.toLowerCase()).sort().join(' ')===splitTerms(b.query.toLowerCase()).sort().join(' ');
}
const taskLine=(r:DiscoveryTask)=>origin[r.provider as Provider]+' · '+(r.query||'最新公告')+'　'+
  (r.status==='completed'?(r.page?'来源 '+(r.page.total??'未知')+' 条，首批 '+r.page.fetched+' 条，':'')+'可追溯 '+r.results.length+' 条':r.status==='running'?'检索中':r.error||'已取消');
export function EventResearch({symbol,go,trackId}:{symbol:string;go:Go;trackId?:string}){
  const [query,apply]=useState(()=>initial(symbol)),[draft,edit]=useState(query);
  const [provider,change]=useState<Provider>('local');
  const [data,set]=useState<SearchResult>(),[gateway,setup]=useState<DiscoveryState>(),[inbox,count]=useState<TrackingSummary>();
  const [filter,choose]=useState<Filter>(trackId?'跟踪中':'检索结果');
  const [error,fail]=useState(''),[current,pick]=useState(''),[rev,reload]=useState(0);
  const [loading,wait]=useState(true),[running,run]=useState(false),[saving,save]=useState(false);
  const [tasks,log]=useState<DiscoveryTask[]>([]),[message,report]=useState('');
  const active=useRef<AbortController|null>(null);
  const refresh=()=>reload(i=>i+1);
  const {days,mode,scope}=query;
  const enabled=provider==='local'||provider==='cninfo'||gateway?.enabled[provider];
  useEffect(()=>()=>{
    active.current?.abort();
  },[]);
  useEffect(()=>{
    if(trackId){pick(trackId);choose('跟踪中')}
  },[trackId]);
  useEffect(()=>{
    const req=new AbortController();
    let pending=false;
    wait(true);fail('');
    const read=async()=>{
      if(pending)return;
      pending=true;
      try{
        const d=await api<SearchResult>('search?'+new URLSearchParams({symbol,q:query.query,days:String(days),mode,scope}),undefined,req.signal);
        if(d.symbol!==symbol||!d.topicTracks)throw Error('服务版本已变化，等待工作站更新');
        if(!req.signal.aborted){set(d);fail('');sessionStorage.setItem('intel.query.'+symbol,JSON.stringify(query))}
        const [state,summary]=await Promise.all([sources(symbol,req.signal),api<TrackingSummary>('tracking',undefined,req.signal)]);
        if(!req.signal.aborted){setup(state);count(summary)}
      }catch(e){if(!req.signal.aborted)fail(problem(e))}
      finally{pending=false;if(!req.signal.aborted)wait(false)}
    };
    void read();
    const timer=setInterval(()=>{if(!document.hidden)void read()},30000);
    return ()=>{req.abort();clearInterval(timer)};
  },[symbol,query,rev]);
  function select(f:Filter,id=''){
    choose(f);pick(id);report('');
    const next=f==='跟踪中'&&id?id:undefined;
    if(trackId!==next)go({track:next},true);
  }
  function lookup(q:Query){
    edit(q);apply({...q});select('检索结果');log([]);wait(true);
  }
  async function submit(){
    if(running||!enabled)return;
    const q={...draft,query:draft.query.trim()};
    const terms=splitTerms(q.query);
    if(terms.length>5||terms.some(k=>k.length>28)){report('最多 5 个关键词，每词不超过 28 字');return}
    if(provider==='local'){lookup(q);return}
    const job=active.current=new AbortController();
    run(true);log([]);report('');
    const source=provider;
    const online={...q,scope:source==='cninfo'?'notice' as const:'all' as const};
    edit(online);
    try{
      // Query every keyword independently. The local filter applies the saved any/all rule.
      const inputs=source==='cninfo'&&terms.length?terms:[q.query];
      for(const term of inputs){
        await runSource(symbol,source,term,job.signal,t=>log(old=>[...old.filter(it=>it.id!==t.id),t]));
      }
    }catch(e){report(job.signal.aborted?'已停止检索，保留已完成批次':problem(e))}
    finally{
      active.current=null;run(false);apply({...online});choose('检索结果');pick('');wait(true);
      if(trackId)go({track:undefined},true);
    }
  }
  const groups=[...data?.topicTracks??[],...data?.tracks??[]].sort((a,b)=>b.newCount-a.newCount||b.history.at(-1)!.at.localeCompare(a.history.at(-1)!.at));
  const open=groups.filter(t=>t.stage!=='已归档'),closed=groups.filter(t=>t.stage==='已归档');
  const tracked=filter==='跟踪中'?open:closed;
  const tracking=filter==='跟踪中'||filter==='已归档';
  const hits=data?.items??[],counter=hits.filter(h=>h.counter.length);
  const list=filter==='反证候选'?counter:hits;
  const hit=tracking?undefined:list.find(h=>h.hash===current)??list[0];
  const selected=tracking?(current?tracked.find(t=>t.id===current):tracked[0]):groups.find(t=>t.hit?.hash===hit?.hash);
  const topic=groups.find(t=>!t.hit&&same(t,query));
  const canSave=!saving&&!running&&!loading&&!error&&!!data&&same(query,data);
  const unread=open.reduce((n,t)=>n+t.newCount,0);
  async function write(stage:Stage,note:string,hash?:string,t?:Track){
    if(!canSave)return;
    save(true);report('');
    const v=t??query;
    try{
      const record=await api<Track>('track',{symbol,id:t?.id,hash,stage,note,query:v.query,days:v.days,scope:v.scope,mode:v.mode});
      select(stage==='已归档'?'已归档':'跟踪中',record.id);
      refresh();
    }catch(e){report(problem(e))}finally{save(false)}
  }
  async function seen(t:Track){
    save(true);
    try{await api('seen',{symbol,id:t.id,hashes:t.updates.filter(x=>x.unread).map(x=>x.hash)});refresh()}
    catch(e){report(problem(e))}finally{save(false)}
  }
  async function watch(){
    save(true);
    try{setup(await api<DiscoveryState>('watch',{symbol,enabled:!gateway?.watch}));refresh()}
    catch(e){report(problem(e))}finally{save(false)}
  }
  const name=gateway?.name||data?.name||symbol;
  const foreign=inbox?.rows.filter(t=>t.symbol!==symbol)??[];
  const skipSend=provider!=='local'&&provider!=='cninfo'&&!draft.query.trim();
  return <section className="es" aria-label="搜索与跟踪">
    <div className="es-top">
      <h2><Search size={17}/>{name} <small>{symbol}</small></h2>
      <span className="es-gap"/>
      <small>{gateway?.watch?'巨潮下次检查 '+stamp(gateway.watch.next).slice(11):'巨潮按需获取'}</small>
      <button disabled={!gateway||saving} aria-pressed={!!gateway?.watch} onClick={watch}><Bell size={14}/>{gateway?.watch?'取消公告订阅':'订阅本股公告'}</button>
      <button onClick={()=>go({view:'events'})}><FileText size={14}/>事件与证据</button>
    </div>
    <form onSubmit={e=>{e.preventDefault();void submit()}}>
      <select aria-label="检索来源" value={provider} disabled={running} onChange={e=>{change(e.target.value as Provider);report('');log([])}}>
        {Object.entries(origin).map(([v,label])=><option key={v} value={v}>{label}{v==='exa'&&!gateway?.enabled.exa?' · 未启用':v==='searxng'&&!gateway?.enabled.searxng?' · 未配置':''}</option>)}
      </select>
      <label className="es-field"><Search size={16}/><input type="search" aria-label="检索公开事件" placeholder={provider==='cninfo'?'本股公告关键词，留空同步最新批次':'公司、产品、政策或事件关键词'} maxLength={60} value={draft.query} disabled={running} onChange={e=>edit({...draft,query:e.target.value})}/></label>
      {provider==='local'&&<select aria-label="检索范围" value={draft.scope} disabled={running} onChange={e=>edit({...draft,scope:e.target.value as SearchScope})}>
        {Object.entries(searchScopes).map(([v,label])=><option key={v} value={v}>{label}</option>)}
      </select>}
      <select aria-label="匹配方式" disabled={running} value={draft.mode} onChange={e=>edit({...draft,mode:e.target.value as MatchMode})}>
        <option value="any">任一词</option><option value="all">所有词</option>
      </select>
      <select aria-label="检索时间窗" disabled={running} value={draft.days} onChange={e=>edit({...draft,days:+e.target.value})}>
        {windows.map(d=><option key={d} value={d}>近 {d} 天</option>)}
      </select>
      {running?<button type="button" onClick={()=>active.current?.abort()}><Square size={14}/>停止检索</button>:
        <button className="es-primary" disabled={!enabled||skipSend} type="submit">{provider==='local'?<Search size={15}/>:<Globe2 size={15}/>}{provider==='local'?'检索归档':provider==='cninfo'?'主动查巨潮':'检索网页'}</button>}
    </form>
    {(provider==='exa'||provider==='searxng')&&<p className="es-status">{!enabled?'该来源未启用。可查本地归档或巨潮公告。':'仅向第三方发送公开检索词。'+(provider==='exa'?'该调用可能计费。':'')}</p>}
    {!!tasks.length&&<div className="es-status" role="status">{tasks.map(t=><div key={t.id}>{taskLine(t)} {t.finishedAt&&' · '+(Date.parse(t.finishedAt)-Date.parse(t.startedAt))+' ms'}</div>)}</div>}
    {(error||message)&&<div role="alert">{message||error} {error&&<button onClick={refresh}>重新读取</button>}</div>}
    {!data&&!error&&<p>正在核对归档…</p>}
    {data&&<>
      <div className="es-modes">{filters.map((v,i)=><button key={v} aria-pressed={filter===v} onClick={()=>select(v)}>{v} <b>{[hits.length,counter.length,open.length,closed.length][i]}</b>{i===2&&unread>0&&<em>{unread} 新</em>}</button>)}
        <span className="es-gap"/>
        {foreign.length>0&&<select aria-label="其他证券的跟踪" value="" onChange={e=>{
          const row=foreign.find(t=>t.id===e.target.value);
          if(row)go({symbol:row.symbol,sector:'',track:row.id});
        }}><option value="">其他证券 · {foreign.length} 项</option>{foreign.map(t=><option key={t.id} value={t.id}>{t.symbol} · {t.label.slice(0,16)} · {t.unread} 新</option>)}</select>}
        <button onClick={refresh} aria-label="刷新检索" title="刷新检索" disabled={running||loading}><RefreshCw size={15}/></button>
      </div>
      <div className="es-scope">
        <div>
          {tracking?<><Inbox size={15}/>{filter} · {tracked.length} 项　{data.lastChecked?'检查于 '+stamp(data.lastChecked):'尚无检查记录'}</>:
            <>{data.terms.length?data.terms.join(data.mode==='all'?' + ':' / '):data.scope==='policy'?'政策与数据':'本股直接材料'}　·　{searchScopes[data.scope]}　·　近 {data.days} 天　·　{data.total} 条{data.total>300?'，仅列最近 300 条':''}{error?' · 上次查询':loading?' · 查询中':''}</>}
        </div>
        {!tracking&&!!data.terms.length&&<button className="es-online" disabled={!canSave||!same(draft,query)} onClick={()=>topic&&topic.stage!=='已归档'?select('跟踪中',topic.id):write('跟踪中','',undefined,topic)}>
          <BellRing size={15}/>{topic?.stage==='已归档'?'恢复专题':topic?'查看已跟踪专题':'跟踪该主题'}</button>}
      </div>
      <details className="es-health">
        <summary>来源状态　公开源{data.coverage.monitoring?'监测中':'已暂停'} · 归档 {data.coverage.radar} 条 · 本股资讯 {data.coverage.news} 条 · 公告 {data.coverage.notices} 份 · 已取证 {data.coverage.parsed} 份</summary>
        <p>近 5,000 条公开源归档、本股 600 份公告和 600 个检索版本。无效或隔离 {data.excluded} 条。专题检查新入库材料，不自动发起网页搜索。巨潮每词取首批 12 条。</p>
        <div>{data.coverage.health.map(h=><span key={h.source}>{h.label} · {h.status} · 成功于 {stamp(h.success)} {h.stage?.error}</span>)}<span>个股资讯 · {data.coverage.newsStatus}</span></div>
      </details>
      {tracking&&<p className="es-note">专题检查新入库材料。单条线索跟踪同一原文的修订{open.some(v=>v.hit&&v.query)?'，另列符合检索词的相关材料':''}。{!gateway?.watch?'本股巨潮未订阅。':''}{!data.coverage.monitoring?'公开源自动采集已暂停。':''}</p>}
      {filter==='反证候选'&&<p className="es-note">仅列命中澄清、延期、终止等词的材料，原文含义和影响待核。</p>}
      <div className="es-layout">
        <div className="es-list" key={filter+query.query+days+scope}>
          {tracking?tracked.map(t=><button key={t.id} aria-pressed={t.id===selected?.id} onClick={()=>select(filter,t.id)}>
            <small>{t.hit?'线索':'专题'} · {t.stage}　{t.newCount>0?<em>{t.newCount} 新</em>:stamp(t.at).slice(5,16)}</small>
            <strong>{t.hit?.title??t.query}</strong><small>{t.hit?.source??searchScopes[t.scope]} · 后续 {t.total} 条</small>
          </button>):list.map(x=><button key={x.hash} aria-pressed={x===hit} onClick={()=>{pick(x.hash);report('')}}>
            <small>{x.source} · {x.published?'发布 ':'入库 '}{stamp(x.published??x.available).slice(0,16)}　{groups.find(t=>t.hit?.hash===x.hash)?.stage}</small>
            <strong>{x.title}</strong>
            <small>{x.direct?'本股':x.issuer??'主题关联'}{x.page?' · 第 '+x.page+' 页':''} {!!x.counter.length&&<em>{x.counter.join(' · ')}</em>}</small>
          </button>)}
          {!(tracking?tracked:list).length&&<div className="es-empty">{loading?'正在核对归档…':tracking?'本股暂无'+filter+'记录。':error?'读取失败，命中情况未知。':'当前归档范围内没有匹配材料。'}</div>}
        </div>
        <div className="es-inspect">
          {tracking?selected?<Tracking key={selected.id+selected.history.length} track={selected} go={go} save={(stage,note)=>write(stage,note,selected.hit?.hash,selected)} saving={!canSave} seen={()=>seen(selected)} back={()=>{change('local');lookup({query:selected.query,days:selected.days,mode:selected.mode,scope:selected.scope})}}/>:
            <div className="es-empty">{current?'未找到此跟踪记录。':'暂无待核对的材料。'} <button onClick={()=>select('检索结果')}>返回结果</button></div>:
            hit?<><Source hit={hit} go={go} symbol={symbol}/>
              {selected?<button disabled={!canSave} onClick={()=>select(selected.stage==='已归档'?'已归档':'跟踪中',selected.id)}>查看跟踪记录 <ArrowUpRight size={14}/></button>:
                <button className="es-online" disabled={!canSave} onClick={()=>write('跟踪中','',hit.hash)}><BookmarkPlus size={15}/>跟踪这条线索</button>}</>:
              <div className="es-empty">{data.terms.length?'已查 '+data.terms.join('、')+'，仅限当前归档。':'当前证券暂无匹配证据。'}
                <button onClick={()=>{change('cninfo');edit({...query,scope:'notice'})}}>切到巨潮公告 <ArrowUpRight size={14}/></button>
              </div>}
        </div>
      </div>
    </>}
  </section>;
}

function Source({hit:x,go,symbol}:{hit:Hit;go:Go;symbol:string}){
  const issuer=x.issuer&&/^\d{6}\.(SH|SZ|BJ)$/.test(x.issuer)?x.issuer:undefined;
  return <article>
    <small>{x.source} · {x.direct?'证券直接匹配':issuer?'其他发行人 '+issuer:'主题关联待核'} · 版本 {x.version}{x.page?' · 第 '+x.page+' 页':''}</small>
    <h3><a href={x.url+(x.page?'#page='+x.page:'')} rel="noreferrer" target="_blank">{x.title} <ExternalLink size={15}/></a></h3>
    {x.excerpt&&<blockquote>{x.excerpt}</blockquote>}
    {!!x.counter.length&&<p className="es-status">反证候选 · {x.counter.join('、')}　语义及影响待核</p>}
    <div className="es-timeline">{[['发布',x.published],['首次发现',x.first],['本版可用',x.available]].map(([k,v])=><div key={k}>{k}<b>{stamp(v)}</b></div>)}</div>
    <div className="es-actions">
      {x.announcementId&&<button onClick={()=>go({space:'intel',view:'events',symbol,disclosure:x.announcementId,page:x.page})}>核对公告原文 <ArrowUpRight size={14}/></button>}
      {issuer&&<button onClick={()=>go({space:'stock',view:'impact',symbol:issuer})}>个股影响 <ArrowUpRight size={14}/></button>}
      <a href={x.url+(x.page?'#page='+x.page:'')} target="_blank" rel="noreferrer">查看来源 <ExternalLink size={13}/></a>
    </div>
    <details><summary>溯源与版本</summary><small>条目 SHA-256　{x.hash}<br/>快照 SHA-256　{x.snapshot||'未归档'}<br/>{x.url}</small></details>
  </article>;
}
function Tracking({track:t,go,save,saving,seen,back}:{track:Track;go:Go;save:(stage:Stage,note:string)=>void;saving:boolean;seen:()=>void;back:()=>void}){
  const [note,write]=useState(''),[stage,pick]=useState(t.stage);
  return <div className="es-tracking">
    {t.hit?<Source hit={t.hit} go={go} symbol={t.symbol}/>:<><h3>{t.query}</h3>
      <p>{searchScopes[t.scope]} · {t.mode==='all'?'所有词':'任一词'} · 近 {t.days} 天　建立于 {stamp(t.at)}</p></>}
    <div className="es-actions">
      {t.query&&<button onClick={back}><Search size={14}/>重查归档</button>}
      {t.newCount>0&&<button onClick={seen} disabled={saving}><Check size={14}/>本批标为已读</button>}
      <button disabled={saving} onClick={()=>save(t.stage==='已归档'?'跟踪中':'已归档','')}>{t.stage==='已归档'?'恢复跟踪':'归档'}</button>
    </div>
    <h4>后续材料　{t.total} 条 · {t.newCount} 未读 {t.total>30?' · 优先展示未读的 30 条':''}</h4>
    {t.updates.map(x=><details key={x.hash}><summary>{x.unread?'未读 · ':''}{x.url===t.hit?.url?'原文修订':'相关线索'}　{x.title}</summary><Source hit={x} symbol={t.symbol} go={go}/></details>)}
    <h4>核查记录 · {t.stage}</h4>
    <div className="es-notes">
      <select aria-label="人工核查状态" value={stage} onChange={e=>pick(e.target.value as Stage)}>
        {verificationStages.map(s=><option key={s}>{s}</option>)}
      </select>
      <input aria-label="核查依据" placeholder="原文依据、反证或下次核查条件" value={note} onChange={e=>write(e.target.value)} maxLength={280}/>
      <button disabled={saving||(!note.trim()&&(stage===t.stage||['已确认','已失效'].includes(stage)))} onClick={()=>save(stage,note.trim())}><Check size={15}/>记录</button>
    </div>
    {t.history.slice().reverse().map((v,i)=><p key={i}><small>{stamp(v.at)} · 人工标记</small>　{v.stage}　{v.note}</p>)}
  </div>;
}
