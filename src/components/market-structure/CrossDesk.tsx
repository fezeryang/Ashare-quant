import React,{useEffect,useState} from 'react';
import {RefreshCw,Sparkles} from 'lucide-react';
import {Fold,time,color,pct,Heat} from './StrategyCharts';
import type {CrossScan,CrossReport,CrossView,HeatStock,Topic,OffMarket} from '../../core/crossThemes';
import {matchText,rankOverlap,reviewFinding} from '../../core/crossThemes';
import './crossDesk.css';

const api='/api/market-structure/cross-themes';
const fmt=(x:number|null|undefined)=>x==null?'—':x.toFixed(2);
const signed=(n:number|null)=><span style={{color:color(n)}}>{n!=null&&n>0?'+':''}{fmt(n)}</span>;
const clock=(s:string|null)=>s?time(s).replace(/^\d+\//,''):'不可用';
const rank=(x:number|null)=>x?<i style={{background:'linear-gradient(90deg,color-mix(in srgb,var(--accent) 21%,transparent) '+(101-x)+'%,transparent 0)'}}>#{x}</i>:<i>—</i>;
type Open=(symbol:string)=>void;
function Funds({data,used}:{data:OffMarket;used:boolean}){
  const scale=Math.max(1,...data.funds.flatMap(f=>f.quarters.map(q=>Math.abs(q.net))));
  return <div className="cx-funds">
    <div className="st-tools"><strong>场外申赎 · 宽基联接基金</strong><small>天天基金 · {clock(data.at)} 取得 · {used?'已纳入本次研究':'当前报告未纳入此批'}</small></div>
    <small>单位为亿份。条形图按季度展示净申购，左侧为净赎回。场外样本有披露滞后，不能外推全市场当日入金。</small>
    <div className="cx-fundrow"><span>基金 / 来源</span><span>报告期末</span><span>申购</span><span>赎回</span><span>净申购</span><span>期末份额</span><span>近四季 · 从早到晚</span></div>
    {data.funds.map(f=>{
      const q=f.quarters[0];
      return <div key={f.code} className="cx-fundrow"><a href={f.url} target="_blank" rel="noreferrer">{f.name} ↗</a>
        <span>{q.end}</span><span>{fmt(q.buy)}</span><span>{fmt(q.redeem)}</span>{signed(q.net)}<span>{fmt(q.units)}</span>
        <div>{[...f.quarters].reverse().map(d=><div key={d.end} title={d.end+' 申购 '+d.buy+' 赎回 '+d.redeem+' 亿份'}>
          <i><i style={{left:50+50*Math.min(0,d.net)/scale+'%',width:Math.abs(d.net)*50/scale+'%',background:color(d.net)}}/></i>
          <small>{d.end.slice(2,4)}Q{Number(d.end.slice(5,7))/3}</small>{signed(d.net)}
        </div>)}</div>
      </div>;
    })}
    {data.issues.map(x=><small className="st-warn" key={x}>{x}</small>)}
  </div>;
}
function Popularity({scan:s,open,topic}:{scan:CrossScan;open:Open;topic?:Topic}){
  const [sort,order]=useState(topic?'成交额':'双榜优先'),[term,find]=useState('');
  const rows=s.hot.filter(x=>(topic?topic.members.includes(x.symbol):rankOverlap(x)>0)&&
    (x.name+x.symbol+x.industry).toLowerCase().includes(term.trim().toLowerCase()));
  const value=(x:HeatStock)=>sort==='东财'?-(x.east??999):sort==='同花顺'?-(x.ths??999):sort==='主动净额'?x.net??-Infinity:
    sort==='融资净买'?x.margin??-Infinity:sort==='成交额'?x.amount:sort==='涨幅'?x.pct:0;
  rows.sort((a,b)=>value(b)-value(a));
  const times=s.thsTime.split(' / ').sort();
  const matches=s.hot.filter(x=>x.east&&x.ths).length;
  return <div className="cx-list">
    <div className="st-tools">
      <strong>{topic?topic.name+' · '+topic.industries+' 个行业':'双榜重合 '+matches+' 只'}</strong>
      <small>东财 {clock(s.eastAt)}　同花顺 {s.thsTime?times[0]+'–'+times.at(-1)!.slice(-8):'不可用'}</small>
      <input aria-label="按股票或行业筛选" value={term} onChange={e=>find(e.target.value)} placeholder="股票 / 行业"/>
      <select aria-label="多平台排序" value={sort} onChange={e=>order(e.target.value)}>
        {['双榜优先','东财','同花顺','成交额','涨幅','主动净额','融资净买'].map(x=><option key={x}>{x}</option>)}
      </select>
    </div>
    <div className="cx-stocktable st-scroll">
      <div className="cx-stock st-label">{['个股 · '+rows.length,'东财','同花顺','热度值','收盘涨跌','成交亿','量万手','主动亿','融资净买亿','盘中涨跌'].map(x=><span key={x}>{x}</span>)}</div>
      {rows.map(x=><button className="cx-stock st-row" key={x.symbol} onClick={()=>open(x.symbol)} title={x.symbol+'　'+x.terms.join(' · ')+'　'+(s.intraday[x.symbol]?.at??'无同日盘中报价')}>
        <span><strong>{x.name}</strong> <small>{x.industry}</small></span>
        {x.east&&s.lastEast?.ranks[x.symbol]?<span title={clock(s.lastEast.at)+' 第'+s.lastEast.ranks[x.symbol]+'名'}>#{x.east} <b style={{color:color(s.lastEast.ranks[x.symbol]-x.east)}}>{s.lastEast.ranks[x.symbol]===x.east?'·':(s.lastEast.ranks[x.symbol]>x.east?'↑':'↓')+Math.abs(s.lastEast.ranks[x.symbol]-x.east)}</b></span>:rank(x.east)}{rank(x.ths)}
        <span>{x.heat?.toLocaleString()??'—'}</span><span style={{color:color(x.pct)}}>{pct(x.pct)}</span>
        <span>{fmt(x.amount)}</span><span>{fmt(x.volume)}</span>{signed(x.net)}{signed(x.margin)}
        <span style={{color:color(s.intraday[x.symbol]?.pct)}}>{pct(s.intraday[x.symbol]?.pct)}</span>
      </button>)}
      {!rows.length&&<small>未匹配到股票</small>}
    </div>
    <small>热度值来自同花顺。先按上榜数从多到少，再按名次和从小到大。{s.lastEast&&'箭头对比东财 '+clock(s.lastEast.at)+' 采样。'}横线表示未入榜或缺数据。点击个股查看行情。</small>
  </div>;
}

function SearchPanel({scan:s}:{scan:CrossScan}){
  return <div className="cx-search">
    <div className="st-tools"><a href="https://top.baidu.com/board?tab=finance" target="_blank" rel="noreferrer">百度财经热搜 ↗</a><small>{clock(s.searchAt)}</small></div>
    <small>话题指数，按标题匹配概念和榜内公司。未提及不代表没有关注。</small>
    <div className="cx-results st-scroll">{s.search.map((x,i)=>{
      const names=[...s.topics.filter(t=>t.search.some(r=>r.title===x.title)).map(t=>t.name),
        ...s.hot.filter(t=>t.name.length>=3&&matchText(x.title,[t.name])).map(t=>t.name)];
      return <div key={i}><span>{i+1}</span><div>{x.title}{names.length>0&&<b>　{names.join('、')}</b>}
        <i style={{width:100*x.index/Math.max(1,...s.search.map(x=>x.index))+'%'}}/></div><small>{(x.index/1e4).toFixed(1)}万</small></div>;
    })}{!s.search.length&&<small>热搜 UNAVAILABLE</small>}</div>
  </div>;
}
function Rotation({scan:s,topic:t,select,open}:{scan:CrossScan;topic:Topic;select:(id:string)=>void;open:Open}){
  const lookup=new Map(s.hot.map(x=>[x.symbol,x]));
  const max=Math.max(1,...t.days.map(d=>d.amount));
  const [mode,change]=useState('涨幅');
  return <>
    <div className="cx-pair">
      <div className="cx-shelf">
        <div className="st-tools"><strong>跨行业概念</strong>{['涨幅','上涨占比'].map(x=><button key={x} aria-label={'概念'+x} aria-pressed={mode===x} onClick={()=>change(x)}>{x}</button>)}</div>
        <div className="cx-tape st-scroll">
          <div className="cx-topic st-label"><span>样本 · {s.topics.length}</span>{t.days.map(d=><span key={d.date}>{d.date.slice(5)}</span>)}<span>双榜</span></div>
          {s.topics.map(x=><button key={x.id} className="cx-topic st-row" aria-pressed={t===x} onClick={()=>select(x.id)}>
            <strong>{x.name}</strong>{x.days.map(d=><span key={d.date} title={d.up+'/'+d.count+' 只上涨 · '+d.amount+' 亿'}>{mode==='涨幅'?<Heat n={d.avg}/>:<i style={{background:'color-mix(in srgb,var(--accent) '+d.up/d.count*38+'%,transparent)'}}>{Math.round(100*d.up/d.count)}%</i>}</span>)}<span>{x.overlap}</span>
          </button>)}
        </div>
        <small>末列为双榜重合家数。以本期成分回看五日等权表现，各概念可能重叠。</small>
      </div>
      <div className="cx-shelf">
        <div className="st-tools"><strong>{t.name}</strong><small>{t.origin} · {t.basis} · {t.members.length} 只</small></div>
        <div className="cx-industries">{[...new Set(t.members.map(c=>lookup.get(c)?.industry))].map(name=>({name,count:t.members.filter(c=>lookup.get(c)?.industry===name).length})).sort((a,b)=>b.count-a.count).slice(0,4).map(x=><span key={x.name}>{x.name} {x.count}</span>)}<small>共 {t.industries} 行业</small></div>
        <div className="cx-track">
          <div><small>交易日</small><small>成交亿</small><small>上涨占比</small><small>涨幅首位</small><small>成交首位</small></div>
          {t.days.map((d,i)=><div key={d.date}><small>{d.date.slice(5)}</small>
            <div><b>{d.amount.toFixed(1)}</b><i style={{height:54*d.amount/max+'px',background:color(d.avg)}}/></div>
            <span>{Math.round(100*d.up/d.count)}%</span>
            {(['price','cash'] as const).map(key=><button key={key} onClick={()=>open(d[key])} title={d[key]}
              className={i>0&&t.days[i-1][key]!==d[key]?'cx-shift':''}>{lookup.get(d[key])?.name}</button>)}
          </div>)}
        </div>
        <small>柱色随涨跌变化。高亮表示首位换人。{t.search.length?'百度关联 · '+t.search.map(x=>x.title).join(' / '):'本次财经热搜未直接提及该概念。'}</small>
        <div className="cx-events st-scroll">
          {t.events.map(e=><a key={e.id} href={e.url} target="_blank" rel="noreferrer" title={e.basis+' · '+e.source+' · 获取 '+clock(e.available)}>
            <b>{e.kind}</b><span>{e.title}</span><small>{e.published.slice(5,16).replace('T',' ')}</small></a>)}
          {!t.events.length&&<small>没有匹配到概念或首位公司的事件。</small>}
        </div>
      </div>
    </div>
    <details className="cx-more"><summary>{t.name} · 查看 {t.members.length} 只成分的人气与资金</summary>
      <Popularity key={t.id} topic={t} scan={s} open={open}/></details>
  </>;
}

function Research({report:r,scan:s,select,initial}:{report:CrossReport;scan:CrossScan;select?:(id:string)=>void;initial?:string}){
  const [choice,pick]=useState(r.findings.find(x=>x.id===initial)?.id??r.focus??r.findings[0].id);
  const f=r.findings.find(x=>x.id===choice)!;
  const current=s.topics.find(x=>x.id===choice)!;
  const check=reviewFinding(f,r.sources,current.days.at(-1)!);
  const [all,expand]=useState(false);
  const evidence=r.sources.filter(e=>all||f.refs.includes(e.id)||check.extra.includes(e.id));
  const max=Math.max(1,...current.days.map(d=>d.amount));
  const topic=(id:string)=>s.topics.find(t=>t.id===id)?.name;
  return <div className="cx-report">
    <div className="st-tools"><strong>V4 Pro · {r.focus?'主线假设　'+topic(r.focus):'暂未确认主线'}</strong><small>材料截至 {clock(s.at)} · 双轮完成 {clock(r.at)} · {r.tokens.toLocaleString()} tokens</small></div>
    <p>{r.market}</p>
    <div className="st-tools">{r.findings.map(x=><button key={x.id} aria-pressed={choice===x.id} onClick={()=>{pick(x.id);select?.(x.id)}}>{topic(x.id)} · {x.symbol?s.hot.find(v=>v.symbol===x.symbol)?.name:'龙头待定'}</button>)}</div>
    <div className="cx-trail">
      <div><b>{current.name}</b><small>{current.origin} · {current.members.length} 只</small><small>上涨家数 / 成交首位</small></div>
      {current.days.map(d=><div key={d.date}><small>{d.date.slice(5)}　{pct(d.avg)}</small>
        <i style={{background:color(d.avg),width:100*d.amount/max+'%'}}/>
        <span>{d.up}/{d.count}　{s.hot.find(v=>v.symbol===d.cash)?.name}</span>
        <small>成交 {d.amount.toFixed(1)} 亿</small></div>)}
    </div>
    <small>条长表示成交额，颜色随涨跌。{current.origin.includes('同花顺')?'只统计热榜标签股，不能代表完整概念。':''}主动净额与融资均为 {s.date} 收盘数据，不能当作盘中资金。财报数字以披露期为准，未核实单季口径。</small>
    {check.warning&&<div className="st-warn">条件待核　{check.warning}</div>}
    {!!check.missing.length&&<div className="st-warn">未找到正文所引材料　{check.missing.join('、')}</div>}
    {!!check.extra.length&&<div className="st-warn">正文另提及 {check.extra.join('、')}，未列入模型引用清单。已在下方单列供核对。</div>}
    <div className="cx-argument">
      <div><strong>{f.status}</strong><p>{f.evolution}</p><p><b>催化核查</b>　{f.driver}</p></div>
      <div><p><b>反证</b>　{f.counter}</p><p><b>后续验证</b>　{f.test}</p></div>
    </div>
    <details><summary>人气、场内外资金与模型复核</summary><p>{r.attention}</p><p>{r.funds}</p><p>{r.review}</p></details>
    <details><summary>{topic(f.id)} 引用 {f.refs.length} 组 · 全部入模材料 {r.sources.length} 组</summary>
      <label><input type="checkbox" checked={all} onChange={e=>expand(e.target.checked)}/> 同时显示未引用的材料</label>
      <div className="cx-sources st-scroll">{evidence.map(e=><div key={e.id}>
        <strong>{f.refs.includes(e.id)?'引用 ':check.extra.includes(e.id)?'正文提及 ':''}{e.id} </strong>{e.text} {e.url&&<a href={e.url} target="_blank" rel="noreferrer">原文 ↗</a>}</div>)}</div>
      <small>材料 SHA-256 {r.hash}</small>
    </details>
  </div>;
}export function CrossDesk({open,enabled,themes,snapshot}:{open:Open;enabled:boolean;themes:boolean;snapshot:string}){
  const [view,set]=useState<CrossView>(),[err,warn]=useState(''),[picked,pick]=useState('');
  const [tab,show]=useState(themes?'跨行业主线':'多平台人气');
  const [pending,wait]=useState(false);
  const s=view?.scan,r=view?.report,busy=!!view?.phase;
  const same=s&&r&&s.id===r.scanId;
  const t=s?.topics.find(x=>x.id===(picked||(same?r.focus:null)))??s?.topics[0];
  useEffect(()=>{
    const c=new AbortController();
    let running=false;
    async function read(){
      if(running)return;
      running=true;
      try{
        const res=await fetch(api,{signal:c.signal,cache:'no-store'});
        if(!res.ok)throw Error();
        const next=await res.json();
        if(!c.signal.aborted)set(next);
      }catch{if(!c.signal.aborted)warn('无法读取跨行业研究状态')}
      finally{running=false}
    }
    void read();
    const timer=setInterval(read,busy?4000:45000);
    return ()=>{clearInterval(timer);c.abort()};
  },[busy,snapshot]);
  async function run(action:string,focus?:string){
    wait(true);warn('');
    try{
      const res=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id:s?.id,focus})});
      const body=await res.json();
      if(!res.ok){warn(body.error||'未能发起任务');return}
      pick('');set({scan:s??null,report:r??null,prior:view?.prior,error:'',phase:body.phase});
    }catch{warn('没有收到任务响应，请等待下一次状态更新。')}
    finally{wait(false)}
  }
  const f=s?.funds;
  const stale=s&&(s.snapshot!==snapshot||Date.now()-Date.parse(s.at)>900000);
  const quotes=Object.values(s?.intraday??{}).map(x=>x.at).sort();
  return <div className="cx">
    <Fold id={themes?'crossThemes':'crossRanks'} title="跨行业主线与多平台人气" note={s?'采集 '+clock(s.at)+' · 收盘 '+s.date:'需采集公开数据'}>
      <div className="st-tools">
        {['多平台人气','跨行业主线','场外申赎','深度研究'].map(x=><button key={x} aria-pressed={tab===x} onClick={()=>show(x)}>{x}</button>)}
        {s&&<small className={stale?'st-warn':''}>{stale?'STALE · 历史截面，请更新数据':'最新快讯 '+clock(s.pulseAt)}</small>}
        <button className="cx-refresh" disabled={busy||pending} onClick={()=>void run('refresh')}><RefreshCw size={13}/>更新数据</button>
        <button className="st-primary" disabled={!enabled||!s||pending||busy||!!stale} onClick={()=>void run('research')}><Sparkles size={13}/>V4 Pro 全局双轮 · 计费</button>
      </div>
      {busy&&<small role="status">{view.phase}…　{r&&'以下保留原有报告'}</small>}
      {(err||view?.error)&&<small role="alert" className="st-warn">{err||view?.error}</small>}
      {!s&&<p>点击「更新数据」采集双榜、百度财经热搜、融资、ETF 份额、概念成分与实时情报。采集不调用模型。</p>}
      {s&&t&&f&&<>
        <div className="cx-kpis">
          <div><small>双榜重合 · 东财 / 同花顺</small><strong>{s.eastAt&&s.thsTime?s.hot.filter(x=>x.ths&&x.east).length:'—'} 只</strong><small>各匹配 {s.hot.filter(x=>x.east).length} / {s.hot.filter(x=>x.ths).length} 只</small></div>
          <div><small>财经热搜 · 百度</small><strong>{s.searchAt?s.search.length:'—'} 条</strong><small>{s.topics.filter(x=>x.search.length).length} 个概念标题匹配</small></div>
          <div><small>场内 · 三所融资净买入</small><strong>{signed(f.margin)} 亿元</strong><small>{s.date} 买入减偿还</small></div>
          <div><small>申赎线索 · ETF 份额变化</small><strong>{signed(f.shares)} 亿份</strong><small>{f.etfs} 只可比 · 增 {f.inc} / 减 {f.dec}</small></div>
          <button onClick={()=>show('深度研究')}><small>V4 Pro · {same?'双轮研究':'同批次'}</small><strong>{same?s.topics.find(x=>x.id===r.focus)?.name??'主线未确认':'待研究'}</strong><small>{r?'查看研究与证据 ↗':'暂无归档'}</small></button>
        </div>
        {tab==='场外申赎'?view?.off?<Funds data={view.off} used={!!(same&&s.off&&r.sources.some(x=>x.id.startsWith('O')))}/>:<small>场外样本 UNAVAILABLE · 请更新数据</small>:
        tab==='多平台人气'?<div className="cx-layout"><Popularity scan={s} open={open}/><SearchPanel scan={s}/></div>:
        tab==='跨行业主线'?<>
          <Rotation scan={s} topic={t} select={pick} open={open}/>
          <div className="st-tools"><small>{same?r.findings.find(x=>x.id===t.id)?.status??'本批未单独评述该概念':'仅展示数据，主线待研究'}</small>
            <button onClick={()=>show('深度研究')}>全局结论与反证</button>
            <button disabled={!enabled||pending||busy||!!stale} onClick={()=>void run('research',t.id)}>纳入{t.name}对照研究 · 计费</button></div>
        </>:r&&(same||view.prior)?<>
          {!same&&<small className="st-warn">历史报告 · 仅对应下列归档时点，与当前截面分开。</small>}
          <Research key={r.id} report={r} scan={same?s:view.prior!} select={same?pick:undefined} initial={same?picked:undefined}/>
        </>:<p>尚无归档。双轮研究对照全组样本，重点分析三组候选。可在跨行业主线中指定一组。</p>}
        <details className="cx-more">
          <summary>数据口径、时点与来源　{quotes.length?'盘中报价截至 '+clock(quotes.at(-1)!):'无可用盘中报价'}　{s.issues.length?'缺口 '+s.issues.length:''}</summary>
          <p>东财人气前百对照同花顺热股前百，按代码匹配。本期榜单分别有 {s.hot.filter(x=>x.east).length}、{s.hot.filter(x=>x.ths).length} 只匹配收盘行情。上榜与名次仅代表关注度。百度财经热搜反映话题综合热度，不提供个股搜索次数。{quotes.length?'盘中为独立采集快照 '+clock(quotes[0])+' 至 '+clock(quotes.at(-1)!)+'。':''}</p>
          <p>Tushare 收盘行情与主动净额取 {s.date}，融资为买入减偿还。ETF 份额较 {f.prev} 同代码差额汇总，包含不同资产类型，不能换算成外部净入金。场外可投资现金与账户实际入金不可见。</p>
          <p>东财概念按涨幅、事件提及或热股标签筛查，剔除无有效交易与 ST、新股标识样本，至少 3 只、2 个行业。同花顺标签只覆盖榜内样本。关联新闻、政策、公告均需核实，不能用盘后消息解释盘中交易。</p>
          <p>新闻自本机情报库按采集时点匹配，最近发布 {clock(s.pulseAt)}。点击更新重新采集，报告固定引用原始截面。仅模型按钮计费。</p>
          {s.issues.map((x,i)=><small className="st-warn" key={i}>{x}　</small>)}
        </details>
      </>}
    </Fold>
  </div>;
}
