import React,{useState} from 'react';
import type {Basket,Driver,Session,ThemeStudy} from '../../core/strategyThemes';
import type {StrategyResearch} from '../../core/strategyResearch';
import {color,pct,time} from './StrategyCharts';

const breadth=(d:Session)=>100*d.advance/d.count;
const delta=(x:number|null,unit='')=>x===null?'—':(x>0?'+':'')+x.toFixed(2)+unit;
const closeAt=(d:Session)=>Date.parse(d.date+'T15:00:00+08:00');
const local=(s:string)=>s.length===10?s:time(s).replace(/^\d+\//,'');
const sourceDate=(e:Driver)=>e.published.length===10||time(e.published).endsWith('00:00:00')?
  local(e.published).split(' ')[0]+'（仅日期）':local(e.published);
function compare(study:ThemeStudy,b:Basket,i:number){
  const d=b.days[i],prev=b.days[i-1];
  const others=study.baskets.filter(x=>x.id!==b.id).flatMap(x=>x.days.filter(day=>day.date===d.date));
  const mid=(fn:(x:Session)=>number)=>{
    const values=others.map(fn).sort((a,b)=>a-b);
    return values.length?(values[Math.floor(values.length/2)]+values[Math.floor((values.length-1)/2)])/2:null;
  };
  const p=mid(x=>x.average),q=mid(breadth);
  return {d,prev,relative:p==null?null:d.average-p,wide:q==null?null:breadth(d)-q,
    cash:prev?.amount?100*(d.amount/prev.amount-1):null,
    lead:b.leaders.find(x=>x.symbol===d.top)?.track[i],
    yesterday:prev&&b.leaders.find(x=>x.symbol===prev.top)?.track[i]};
}

export function ThemeSignals({study,b,report}:{study:ThemeStudy;b:Basket;report?:StrategyResearch}){
  const [date,setDate]=useState(''),[id,setId]=useState(''),[kind,setKind]=useState('可对照');
  const days=b.days;
  const last=days.length-1;
  const i=date?days.findIndex(x=>x.date===date):last;
  const now=compare(study,b,i<0?last:i);
  const max=Math.max(...days.map(d=>d.amount),1);
  const refs=report?.findings.find(f=>f.topic==='题材与催化')?.evidence??[];
  const cited=report?.study?.events.filter(e=>refs.includes(e.id))??[];
  const start=Date.parse(days[0].date+'T00:00:00+08:00');
  const events=study.events.filter(x=>x.themes.includes(b.id)).map(e=>{
    const t=Date.parse(e.available);
    const j=days.findIndex(d=>t<closeAt(d));
    const pub=Date.parse(e.published.length===10?e.published+'T00:00:00+08:00':e.published);
    const ref=cited.find(row=>row.url===e.url&&row.title===e.title&&row.published===e.published&&row.hash===e.hash&&row.available===e.available)?.id;
    return {e,j,old:pub<start||t<start,ref};
  });
  const options=['可对照','待收盘','反证线索','全部关联',...(report?['AI 引用']:[])];
  const subset=(s:string)=>events.filter(({e,j,old,ref})=>s===options[0]?j>=0&&!old:
    s===options[1]?j<0&&!old:s===options[2]?e.flag==='反证待核':s==='AI 引用'?!!ref:true);
  const choices=subset(kind);
  const active=choices.find(x=>x.e.id===id)??choices[0];
  const e=active?.e;
  const reaction=active&&!active.old&&active.j>=0?compare(study,b,active.j):null;
  return <div className="ts-study">
    <div className="ts-heading"><strong>{b.name}</strong><small>{b.sectors.join(' · ')}</small>
      <span>涨幅排名 <b>#{now.d.rank}</b> / {study.baskets.length}</span>
    </div>
    <div className="ts-strip">
      <div>等权涨幅<strong style={{color:color(now.d.average)}}>{pct(now.d.average)}</strong><small>较其他组中位 {delta(now.relative)} 点</small></div>
      <div>上涨 {now.d.advance}/{now.d.count}<strong>{breadth(now.d).toFixed(1)}%</strong><small>较其他组中位 {delta(now.wide)} 点</small></div>
      <div>成交额 · 亿<strong>{now.d.amount.toFixed(2)}</strong><small>日变化 {pct(now.cash)}</small></div>
    </div>
    <div className="ts-days">
      <div><span>交易日</span><span>涨幅排名</span><span>成交额</span><span>上涨占比</span><span>涨幅首位</span><span>成交首位</span></div>
      {days.map((d,k)=><button key={d.date} aria-label={'查看题材 '+d.date} aria-pressed={d===now.d} onClick={()=>setDate(d.date)}>
        <span>{d.date.slice(5)}</span>
        <b style={{color:color(d.average)}} title={pct(d.average)}>#{d.rank}</b>
        <i title={d.amount+' 亿元'}><i style={{height:100*d.amount/max+'%',background:color(d.average)}}/></i>
        <span title={d.advance+'/'+d.count}>{Math.round(breadth(d))}%<i style={{width:breadth(d)+'%'}}/></span>
        <span>{d.lead}</span><span>{d.cash}</span>
      </button>)}
    </div>
    <small>点日期切换数据。柱高为成交额，颜色随涨跌。横条为上涨占比。</small>
    <div className="ts-day-note">
      {now.d.date.slice(5)}　{now.d.lead} <b style={{color:color(now.lead?.pct)}}>{pct(now.lead?.pct)}</b>
      {now.prev&&<>　前日首位 {now.prev.lead} → {now.yesterday?'第 '+now.yesterday.rank+' 名 · '+pct(now.yesterday.pct):'缺少当日报价'}</>}
    </div>
    <div className="ts-events">
      <div className="st-tools"><strong>催化验证</strong>{options.map(s=><button key={s} aria-pressed={kind===s} onClick={()=>{setKind(s);setId('')}}>{s} {subset(s).length}</button>)}</div>
      {e?<><select aria-label="选择催化线索" value={e.id} onChange={ev=>setId(ev.target.value)}>
        {choices.map(({e:x,ref})=><option key={x.id} value={x.id}>{ref&&'['+ref+'] '}{x.kind} · {x.title}</option>)}
      </select>
      <div className="ts-route"><span>发布 {sourceDate(e)}</span><span>获取 {local(e.available)}</span><span>{active.old?'窗口前已发布':reaction?'首个收盘 '+reaction.d.date.slice(5):'等待下一收盘'}</span></div>
      <a className="ts-link" target="_blank" rel="noreferrer" href={e.url}>{e.title} ↗</a>
      <small>{e.source}　{e.basis}　{e.flag} · 标题检索</small>
      {active.ref&&<small>专题引用 {active.ref} · 已核对标题、原文链接和材料版本。引用可能用于反证。</small>}
      {reaction?<><button className="ts-reaction" onClick={()=>setDate(reaction.d.date)}>
        <span>较其他组涨幅中位 <b>{delta(reaction.relative)} 点</b></span>
        <span>成交额日变化 <b>{pct(reaction.cash)}</b></span>
        <span>上涨率差 <b>{delta(reaction.wide)} 点</b></span>
        <span>涨幅首位 <b>{reaction.d.lead} {pct(reaction.lead?.pct)}</b></span>
      </button>
      <div className="ts-path" aria-label="事件前后相对涨幅">
        {[-1,0,1,2].map(k=>{
          const index=active.j+k,at=days[index];
          const value=at?compare(study,b,index).relative:null;
          const axis=Math.max(.01,...days.map((_,j)=>Math.abs(compare(study,b,j).relative??0)));
          return <button key={k} disabled={!at} aria-pressed={at===now.d} onClick={()=>at&&setDate(at.date)}>
            <span>{['前一收盘','首个收盘','后 1 日','后 2 日'][k+1]}　{at?.date.slice(5)}</span>
            <i>{value!=null&&<i style={{left:50+Math.min(value,0)*50/axis+'%',width:Math.abs(value)*50/axis+'%',background:color(value)}}/>}</i>
            <b style={{color:color(value)}}>{at?delta(value,' 点'):index<0?'窗口外':'待更新'}</b>
          </button>})}
      </div>
      <small>各日涨幅减去其他组中位数，单位为百分点。以本机获取后的首个收盘对齐。全天数据可能包含事件前交易，关联不能证明因果。</small></>:
        <small>{active.old?'五日窗口无法确定最早的行情反应。':'本机获知后尚无收盘样本，不用此前行情验证。'}</small>}
      </>:<small>{kind==='可对照'?'本窗口暂无可做收盘对照的线索，可查看待收盘及全部关联。':'此类暂无匹配线索。'}</small>}
    </div>
  </div>;
}
