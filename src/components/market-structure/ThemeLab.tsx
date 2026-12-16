import React,{useState,useEffect,useRef} from 'react';
import {RefreshCw,ArrowUpRight,Radio,Sparkles} from 'lucide-react';
import type {Accounts,Basket,Driver,ThemeStudy} from '../../core/strategyThemes';
import type {StrategyResearch} from '../../core/strategyResearch';
import {Fold,Heat,pct,time,color} from './StrategyCharts';
import {Section} from './ResearchFinding';
import {ThemeSignals} from './ThemeSignals';
import './themeLab.css';

import {IndustryEvidenceView} from './IndustryEvidenceView';
const api='/api/market-structure/themes';
const short=(date:string)=>date.length===10?date:time(date).replace(/^\d+\//,'');
const eventTime=(date:string)=>Date.parse(date.length===10?date+'T00:00:00+08:00':date);
const kinds=['全部','政策','公告','新闻','统计'];
const palette=['#dd9135','#328bd3','#ad7ecf','#22aa94','#cc617f'];
const cny=(n:number|null)=>n==null?'—':(n/1e8).toFixed(2);
const last=(b:Basket)=>b.days.at(-1)!;
function pathPoints(b:Basket,mode:'rank'|'cashRank'){
  return b.leaders.filter(x=>x.track.some(t=>t?.[mode]===1))
    .sort((a,b)=>(a.track.at(-1)?.[mode]??Infinity)-(b.track.at(-1)?.[mode]??Infinity));
}
function Rotation({study,chosen,pick}:{study:ThemeStudy;chosen:Basket;pick:(b:Basket)=>void}){
  const [mode,set]=useState('涨幅');
  const [order,sort]=useState('收盘排名');
  const score=(b:Basket)=>order==='五日前三天数'?b.days.filter(d=>d.rank<=3).length:
    order==='成交额'?last(b).amount:order==='上涨占比'?last(b).advance/last(b).count:-last(b).rank;
  const rows=[...study.baskets].sort((a,b)=>score(b)-score(a));
  return <Fold id="basket" title="题材轮动" note={rows.length+' 组 · 近五个交易日'}>
    <div className="st-tools">{['涨幅','排名','上涨占比'].map(x=><button key={x} aria-pressed={mode===x} onClick={()=>set(x)}>{x}</button>)}
      <select aria-label="题材排序" value={order} onChange={e=>sort(e.target.value)}>{['收盘排名','五日前三天数','成交额','上涨占比'].map(x=><option key={x}>{x}</option>)}</select>
    </div>
    <div className="th-table st-scroll">
      <div className="th-row st-label"><span>{mode==='涨幅'?'题材 · %':'题材'}</span>{chosen.days.map(d=><span key={d.date}>{d.date.slice(5)}</span>)}<span>前三天数</span></div>
      {rows.map(b=><button className="th-row st-row" key={b.id} aria-pressed={b===chosen} onClick={()=>pick(b)}>
        <strong>{b.name}</strong>{b.days.map(d=><span key={d.date} title={d.date+' · 排名 '+d.rank+' · 上涨 '+d.advance+'/'+d.count+' · 成交 '+d.amount+' 亿'}>
          {mode==='涨幅'?<Heat n={d.average}/>:<i style={{background:'color-mix(in srgb,var(--accent) '+(mode==='排名'?1-(d.rank-1)/rows.length:d.advance/d.count)*42+'%,transparent)'}}>{mode==='排名'?'#'+d.rank:Math.round(100*d.advance/d.count)+'%'}</i>}
        </span>)}<span>{b.days.filter(d=>d.rank<=3).length} / 5</span>
      </button>)}
    </div>
    <small>{chosen.name}近五日进入前三 {chosen.days.filter(d=>d.rank<=3).length} 天。按每日有效样本等权估算，排除名称带 ST、N、C 前缀及无成交样本。题材采用当前行业映射，无法证明个股实际业务归属。</small>
  </Fold>
}

function Evolution({b,open,link}:{b:Basket;open?:(s:string)=>void;link:(s:string)=>void}){
  const [mode,set]=useState<'rank'|'cashRank'>('rank'),[picked,select]=useState('');
  const leaders=pathPoints(b,mode);
  const selected=leaders.find(x=>x.symbol===picked)??leaders[0];
  const px=(i:number)=>49+118*i;
  const max=Math.max(...b.days.map(x=>x.count),2);
  const py=(n:number)=>17+129*Math.log(n)/Math.log(max);
  return <Fold id="evolution" title={b.name+' · 龙头演化'} note="每日第一名的排名轨迹">
    <div className="st-tools">{(['rank','cashRank'] as const).map(k=><button key={k} aria-pressed={mode===k} onClick={()=>{set(k);select('')}}>{k==='rank'?'涨幅领先':'成交领先'}</button>)}
      <small>首位更替 {b.days.slice(1).filter((d,i)=>mode==='rank'?d.top!==b.days[i].top:d.cash!==b.days[i].cash).length} 次</small>
    </div>
    <svg className="th-chart" viewBox="0 0 560 182" role="img" aria-label="五日名次轨迹">
      {[1,5,20,100,500].filter(n=>n<=max).map(n=><g key={n}>
        <text x="34" y={py(n)+4} textAnchor="end">{n}</text>
        <path d={'M42 '+py(n)+'H542'} stroke="var(--line)" strokeDasharray="4 3"/>
      </g>)}
      {b.days.map((x,i)=><g key={x.date}><text x={px(i)} y="173" textAnchor="middle">{x.date.slice(5)}</text><path d={'M'+px(i)+' 13V150'} stroke="var(--line)"/></g>)}
      {leaders.map((x,j)=><g key={x.symbol} onClick={()=>select(x.symbol)} opacity={x===selected?1:.6}>
        {x.track.map((t,i)=>{
          const prev=x.track[i-1];if(!t)return null;
          return <g key={i}>{prev&&<line x1={px(i-1)} x2={px(i)} y1={py(prev[mode])} y2={py(t[mode])} stroke={palette[j]} strokeWidth={x===selected?3:1.6}/>}
            <circle cx={px(i)} cy={py(t[mode])} r={t[mode]===1?6:4} fill={palette[j]} stroke="var(--panel)"/>
            <title>{b.days[i].date+' '+x.name+' · 第 '+t[mode]+' 名 · '+pct(t.pct)+' · '+t.amount+' 亿'}</title></g>
        })}
      </g>)}
    </svg>
    <div className="st-tools th-legend">{leaders.map((x,i)=><button key={x.symbol} onClick={()=>select(x.symbol)} aria-pressed={selected===x}><i style={{background:palette[i]}}/>{x.name}</button>)}</div>
    {selected&&<div className="th-stats">
      <div><strong>{selected.name}</strong>{selected.track.map((t,i)=><b key={i}>{t?'#'+t[mode]:'—'}</b>)}</div>
      <div><span>日涨幅</span>{selected.track.map((t,i)=><span key={i} style={{color:color(t?.pct)}}>{pct(t?.pct)}</span>)}</div>
      <div><span>成交亿</span>{selected.track.map((t,i)=><span key={i}>{t?.amount??'—'}</span>)}</div>
    </div>}
    <div className="st-tools"><small>纵轴为名次对数，越高越靠前。缺失处断线。</small>{selected&&<button onClick={()=>link(selected.symbol)}>核对{selected.name}材料 ↓</button>}{open&&selected&&<button onClick={()=>open(selected.symbol)}>行情 <ArrowUpRight size={12}/></button>}</div>
  </Fold>
}

function Financials({rows,id,open}:{rows:Accounts[];id:string;open?:(s:string)=>void}){
  const [q,search]=useState(''),[chosen,choose]=useState(''),[metric,set]=useState(1);
  const filtered=rows.filter(x=>(x.name+x.industry+x.symbol).includes(q.trim().toUpperCase()))
    .sort((a,b)=>(b.metrics[metric].yoy??-Infinity)-(a.metrics[metric].yoy??-Infinity));
  const active=filtered.find(x=>x.symbol===chosen)??filtered[0];
  return <Fold id={id} title="财报对照" note={filtered.length+' 家 · 金额单位为亿元'}>
    <div className="st-tools"><input aria-label="筛选财报" placeholder="公司、代码或行业" value={q} onChange={e=>search(e.target.value)}/>
      <select value={metric} onChange={e=>set(+e.target.value)} aria-label="财报同比排序">{['营收同比','归母净利同比','经营现金流同比'].map((x,i)=><option value={i} key={x}>{x}</option>)}</select></div>
    <div className="st-scroll th-fins">
      <div className="th-fin st-label"><span>公司</span><span>报告期</span><span>营收</span><span>归母净利</span><span>经营现金流</span><span>所选同比</span></div>
      {filtered.map(x=><button key={x.symbol} className="th-fin st-row" aria-pressed={active===x} onClick={()=>choose(x.symbol)}>
        <strong>{x.name}</strong><span>{x.report.slice(2)}</span>{x.metrics.map(v=><span key={v.name}>{cny(v.current)}</span>)}<Heat n={x.metrics[metric].yoy}/>
      </button>)}
    </div>
    {!active?<p>暂无匹配财报，不能判断基本面。</p>:<>
      <div className="st-tools"><b>{active.name} · {active.symbol}</b><small>披露 {active.disclosed}　{active.revised&&'修订 '+active.revised}</small>{open&&<button onClick={()=>open(active.symbol)}>行情 ↗</button>}</div>
      {active.metrics.map(m=>{
        const max=Math.max(Math.abs(m.current??0),Math.abs(m.prior??0),1);
        return <div key={m.name} className="th-pair"><span>{m.name}</span>
          <div>{[m.current,m.prior].map((v,i)=><div key={i}><i style={{width:(50*Math.abs(v??0)/max)+'%',left:50+Math.min(0,50*(v??0)/max)+'%',background:i?'var(--muted)':'var(--accent)'}}/></div>)}</div>
          <span>{cny(m.current)} / {cny(m.prior)}</span></div>
      })}
      <small>金色 {active.report} · 灰色 {active.priorReport??'同期缺失'}。每项独立刻度，负数向左。基期非正或缺失时不计算同比。{active.source} · 可用 {short(active.available)}</small>
    </>}
  </Fold>
}

const shDay=(ms:number)=>new Date(ms+8*3600000).toISOString().slice(0,10);
function Timeline({rows,close,id,asOf}:{rows:Driver[];close:string;id:string;asOf:string}){
  const [date,onDate]=useState(''),[flag,mark]=useState('');
  const [kind,change]=useState('全部'),[q,search]=useState(''),[later,toggle]=useState(false),[count,show]=useState(20);
  const after=(x:Driver)=>Date.parse(x.available)>Date.parse(close+'T15:00:00+08:00');
  const list=rows.filter(x=>(!flag||x.flag===flag)&&(!later||after(x))&&(x.title+x.source+(x.symbol??'')+x.basis+(x.excerpt??'')).toUpperCase().includes(q.trim().toUpperCase()));
  const tagged=list.filter(x=>kind==='全部'||x.kind===kind);
  const buckets=Array.from({length:7},(_,i)=>{
    const day=shDay(Date.parse(asOf)-(6-i)*86400000);
    const all=tagged.filter(x=>shDay(eventTime(x.published))===day);
    return {day,total:all.length,late:all.filter(after).length};
  });
  const max=Math.max(1,...buckets.map(x=>x.total));
  const selected=tagged.filter(x=>!date||date===shDay(eventTime(x.published))).sort((a,b)=>eventTime(b.published)-eventTime(a.published));
  return <Fold id={id} title="催化事件时间线" note="按发布时间排序 · 上海">
    <div className="st-tools">{kinds.map(k=><button key={k} aria-pressed={kind===k} onClick={()=>{change(k);onDate('');show(20)}}>{k} {k==='全部'?list.length:list.filter(x=>x.kind===k).length}</button>)}</div>
    <div className="st-tools"><input placeholder="查标题、来源或代码" aria-label="搜索催化事件" value={q} onChange={e=>search(e.target.value)}/><button aria-pressed={later} onClick={()=>toggle(!later)}>仅收盘后获知</button></div>
    <div className="st-tools"><select aria-label="筛选线索类型" value={flag} onChange={e=>{mark(e.target.value);onDate('')}}>
      <option value="">全部线索</option>{['反证待核','尚待确认','业务线索','行情复述','背景材料'].map(f=><option key={f}>{f}</option>)}
    </select><small>近七日发布量 · 金色为收盘后获知，点日期筛选</small></div>
    <div className="th-days">{buckets.map(({day,total,late})=><button key={day} aria-pressed={date===day}
      title={day+' 发布 '+total+' 条，收盘后获知 '+late+' 条'} onClick={()=>{onDate(day===date?'':day);show(20)}}>
      <span>{total}</span><i><i style={{height:100*late/max+'%'}}/><i style={{height:100*(total-late)/max+'%'}}/></i>
      <span>{day.slice(5)}</span></button>)}</div>
    {date&&<div className="st-tools"><button onClick={()=>onDate('')}>清除日期 · {date} ×</button></div>}
    <div className="th-events" key={kind+date+later+flag+q}>{selected.slice(0,count).map(x=><details key={x.id}>
      <summary><div><small>{short(x.published)}</small><b>{x.kind} · {x.source}</b><small>{x.flag}</small>{after(x)&&<small className="st-warn">收盘后获知</small>}</div>
        <strong>{x.symbol&&x.symbol+'　'}{x.title}</strong></summary>
      <p>{x.basis}　·　可用 {short(x.available)}</p>
      <p>{x.excerpt??'仅获取标题，需查原文核实。'}</p>
      <a target="_blank" rel="noopener noreferrer" href={x.url}>查看原文 ↗</a>
    </details>)}
    {selected.length>count&&<button onClick={()=>show(count+30)}>再显示 30 条</button>}
    {!selected.length&&<p>本范围无匹配材料，可切换至全部来源。</p>}</div>
    <small>标题标签仅作检索。行业关联和关键词命中均需复核，不能证明事件导致涨跌。</small>
  </Fold>
}

export function ThemeViews({study,initial,open,report,frozen=false,onPick,onLoad}:{study:ThemeStudy;initial?:string;open?:(x:string)=>void;report?:StrategyResearch;frozen?:boolean;onPick?:(id:string)=>void;onLoad?:()=>void}){
  const [id,pick]=useState(initial??''),[all,setAll]=useState(frozen);
  const b=study.baskets.find(x=>x.id===id)??study.baskets[0];
  const [symbol,setSymbol]=useState('');
  const linked=b?.leaders.find(x=>x.symbol===symbol);
  const scope=useRef<HTMLDivElement>(null);
  const archive=useRef<HTMLDetailsElement>(null);
  const accounts=linked?study.accounts.filter(a=>a.symbol===symbol):
    all||!b?study.accounts:study.accounts.filter(a=>b.sectors.includes(a.industry));
  const events=linked?study.events.filter(x=>x.symbol===symbol||(!x.symbol&&[linked.name,symbol.slice(0,6)].some(key=>
    key.length>=3&&(x.title+(x.excerpt??'')).includes(key)))):
    all||!b?study.events:study.events.filter(x=>x.themes.includes(b.id));
  const reset=(global:boolean)=>{setAll(global);setSymbol('')};
  const evolution=b&&<Evolution key={'evolution-'+b.id} b={b} open={open} link={s=>{
    setSymbol(s);setAll(false);
    if(archive.current)archive.current.open=true;
    scope.current?.scrollIntoView({behavior:'smooth'});
  }}/>;
  return <>
    {b&&<div className={frozen?'st-grid':'ts-pair'}><Rotation study={study} chosen={b} pick={x=>{pick(x.id);onPick?.(x.id);reset(false)}}/>
      {frozen?evolution:<ThemeSignals key={b.id} b={b} study={study} report={report}/>}
    </div>}
    {!frozen&&evolution}
    {b&&(!frozen||!!study.industryEvidence?.length)&&<IndustryEvidenceView key={'evidence-'+b.id} b={b} items={study.industryEvidence??[]} {...{open,frozen,onLoad}}/>}
    <details className="ts-archive" ref={archive} open={frozen||undefined}>
    <summary>基础资料 · 财报对照与事件时间线　<small>{linked?.name??(all||!b?'全部来源':b.name)} · 财报 {accounts.length} 家 · 事件 {events.length} 条</small></summary>
    <div ref={scope} className="st-tools th-scope">
      {linked&&<button aria-pressed onClick={()=>reset(false)}>{linked.name} · {linked.symbol} ×</button>}
      {b&&<><button aria-pressed={!all&&!linked} onClick={()=>reset(false)}>{b.name}</button>
        <small>{linked?'公司公告与名称或代码命中，需核对同名情况':b.sectors.join(' · ')}</small></>}
      <button aria-pressed={all} onClick={()=>reset(true)}>{frozen?'全部入模材料':'全部来源'}</button>
      <span>财报 {accounts.length} 家 · 事件 {events.length} 条</span>
    </div>
    <div className="st-grid st-equal">
      <Financials key={'f'+id+all+symbol} id="financials" rows={accounts} open={open}/>
      <Timeline key={'e'+id+all+symbol} id="timeline" rows={events} close={study.closeDate} asOf={study.asOf}/>
    </div>
    </details>
  </>
}

export function ThemeLab({snapshot,open,ask,reports}:{snapshot:string;open:(s:string)=>void;ask:(b:Basket)=>void;reports:StrategyResearch[]}){
  const [s,set]=useState<(ThemeStudy&{running:boolean})>(),[syncing,busy]=useState(false);
  const [error,fail]=useState(''),[notice,note]=useState(''),[stream,live]=useState(false);
  const [nonce,reload]=useState(0);
  const [selection,choose]=useState('');
  useEffect(()=>{
    const ctrl=new AbortController();
    let reading=false,last=0;
    async function refresh(){
      if(reading||Date.now()-last<12000||document.hidden)return;
      reading=true;
      try{
        const res=await fetch(api,{signal:ctrl.signal,cache:'no-store'});
        const data=await res.json();
        if(!res.ok||data.snapshotId!==snapshot)throw Error('材料与当前行情批次不一致，请重新载入。');
        set(data);fail('');last=Date.now();
      }catch(e){if(!ctrl.signal.aborted)fail('题材数据暂不可用或批次已变化，请刷新。')}
      finally{reading=false}
    }
    void refresh();
    const source=new EventSource('/api/discovery/radar/events');
    source.onmessage=()=>{live(true);void refresh()};
    source.onerror=()=>live(false);
    const timer=setInterval(refresh,30000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{ctrl.abort();clearInterval(timer);source.close();document.removeEventListener('visibilitychange',refresh)};
  },[snapshot,nonce]);
  const sync=async()=>{
    busy(true);note('');
    try{
      const response=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({snapshotId:snapshot,theme:selection})});
      const data=await response.json();
      note(response.ok?data.issues.join(' · ')||'本批材料已同步':data.error);
    }catch{note('未收到更新结果，请复核各项覆盖。')}
    finally{busy(false);reload(n=>n+1)}
  };
  const chosen=s?.baskets.find(b=>b.id===selection)??s?.baskets[0];
  const report=chosen&&reports.find(r=>r.theme===chosen.id&&r.snapshotId===snapshot&&r.study?.snapshotId===snapshot);
  const finding=report?.findings.find(x=>x.topic==='题材与催化');
  const summary=finding?.judgment.match(/(?:^|。)((?:综合看|综上|综合判断|整体看|总体而言|结论)[^。]*。?)$/)?.[1];
  const readable=(text:string)=>text.replace(/T\d+/g,id=>report?.study?.baskets.find(item=>item.id===id)?.name??id);
  return <>
    <div className="st-tools th-scope">
      <Radio size={16}/><strong>{stream?'情报推送已连接':'情报轮询'}</strong>
      <small>最新快讯 {s?.latestNews?short(s.latestNews):'—'}　采集成功 {s?.latestPoll?short(s.latestPoll):'—'}</small>
      <button className="st-primary" disabled={syncing||s?.running} onClick={()=>void sync()}><RefreshCw size={13}/>{syncing||s?.running?'正在补取…':'补取研究材料'}</button>
    </div>
    {[error,notice].filter(Boolean).map(v=><p key={v} className="st-notice">{v}</p>)}
    {!!s?.issues.length&&<small className="st-warn">{s.issues.join('　')}</small>}
    {!s&&!error&&<p>正在整理五日排名和公开材料…</p>}
    {chosen?<div className="ts-ai">
      <div className="st-tools"><strong>{chosen.name} · 主线检验</strong>
        {finding?<><small>V4 Pro 两轮研判 · 材料截至 {time(report!.asOf)}，后续更新未纳入</small><button onClick={()=>document.querySelector('.th-analysis')?.scrollIntoView()}>完整研究与反证 ↓</button></>:
          <small>尚无同批次专题研判。下方为行业组合的收盘对照，排名依据每日等权涨幅。</small>}
        <button className="st-primary" onClick={()=>ask(chosen)}><Sparkles size={14}/>研究{chosen.name}</button>
      </div>
      {finding&&<>
        <p><b>{summary?'模型结论摘录':'模型反证'}</b>　{readable(summary??finding.counter)}</p>
        <details key={chosen.id} className="ts-confirm"><summary>确认与失效条件 · {finding.evidence.length} 组引用</summary>
          <div><p><b>确认</b>　{readable(finding.confirm)}</p><p><b>失效</b>　{readable(finding.invalidate)}</p></div>
          <p><b>证据缺口</b>　{readable(finding.gap)}</p>
        </details>
      </>}
    </div>:s&&<div className="st-notice">{s.running||syncing?'正在校验五日行情与本批收盘数据…':'本批缺少五日序列。点击「补取研究材料」后可查看题材排名、龙头更替及催化验证。'}</div>}
    {s&&<ThemeViews study={s} open={open} report={report} onPick={choose} onLoad={()=>reload(n=>n+1)}/>}
    {report&&finding&&<div className="th-analysis"><Fold id="th-report" title={(report.study?.baskets.find(x=>x.id===report.theme)?.name??'全市场')+' · V4 Pro 题材研究'} note={'独立归档 · 材料截至 '+time(report.asOf)}>
      <Section finding={finding} packet={report}/>
    </Fold></div>}
    {s&&<div className="th-coverage">{[['财报覆盖',s.accounts.length+' / '+s.monitored.length+' 家'],['公司公告',s.events.filter(x=>x.symbol).length+' 条 · 节选 '+s.events.filter(x=>x.symbol&&x.excerpt).length+' 份'],['政策及统计',s.events.filter(x=>x.kind==='政策'||x.kind==='统计').length+' 条'],['新闻',s.events.filter(x=>x.kind==='新闻').length+' 条']].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>}
    <small>行情按收盘更新，快讯来自本机情报采集，可能延迟。补取每批最多 24 家财报及公告、5 份 PDF，按需读取五日 Tushare 日线，不调用模型。</small>
  </>
}
