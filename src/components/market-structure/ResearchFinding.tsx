import React,{useState} from 'react';
import {auditFinding,type StrategyResearch,type Finding,type SourceRow} from '../../core/strategyResearch';
import {ExternalLink, X} from 'lucide-react';
import {time} from './StrategyCharts';

const fieldNames:Record<string,string>={
  universeCount:'覆盖家数',advancingCount:'上涨',decliningCount:'下跌',flatCount:'平盘',advanceRatioPct:'上涨率 %',
  limitUpCount:'涨停估算',limitDownCount:'跌停估算',brokenLimitUpCount:'触及涨停未封',bigRiseCount:'涨幅 ≥ 5%',bigDropCount:'跌幅 ≥ 5%',
  medianPctChg:'中位涨跌 %',avgPctChg:'平均涨跌 %',totalTurnoverCny:'成交额（元）',turnoverDeltaPct:'成交额变化 %',
  prevTop20SampleCount:'前日涨幅前 20 样本',prevTop20NextDayAvgPct:'次日平均涨跌 %',prevTop20PositiveRatePct:'次日收涨比例 %',
  prevLimitUpCount:'前日涨停样本',prevLimitUpNextDayAvgPct:'次日平均涨跌 %',prevLimitUpPromotionRatePct:'次日再涨停比例 %',
  prevBottom20SampleCount:'前日跌幅前 20 样本',prevBottom20NextDayAvgPct:'次日平均涨跌 %',prevBottom20StabilizeRatePct:'次日止跌比例 %',
  prevLaggingSectorsNextDayAvgPct:'前日后五行业次日均值 %',tailDropP05Pct:'涨跌幅第 5 百分位 %',bigDropRatioPct:'大跌占比 %',
  marketVolumeRatioVs5d:'相对成交额（倍）',indexMa5BiasPct:'指数偏离 5 日均线 %',
};
function displayDetails(id:string,details:string){
  if(id!=='M'&&id!=='D')return details;
  return details.split('\n').map(line=>{
    if(!line.startsWith('{'))return line;
    try{return Object.entries(JSON.parse(line)).map(([k,v])=>(fieldNames[k]??k)+'　'+(v??'—')).join('\n')}
    catch{return line}
  }).join('\n');
}
export function SourceDetail({entry,close}:{entry:SourceRow;close?:()=>void}){
  return <div key={entry.id} className="st-source" tabIndex={-1}>
    <div className="st-tools"><b>{entry.id} · {entry.label}</b>
      {close&&<button className="sr-dismiss" aria-label="关闭材料" title="关闭材料" onClick={close}><X size={16}/></button>}
    </div>
    <p>{entry.source}　{entry.url&&/^https?:\/\//i.test(entry.url)&&<a href={entry.url} target="_blank" rel="noreferrer">查看原文 <ExternalLink size={13}/></a>}</p>
    {(entry.published||entry.available)&&<small>发布 {entry.published?(entry.published.length===10?entry.published:time(entry.published)):'未标明'}　可用 {entry.available?time(entry.available):'未标明'}</small>}
    <pre>{displayDetails(entry.id,entry.details)}</pre>
    {entry.hash&&<details><summary>材料指纹</summary><small>{entry.hash}</small></details>}
  </div>
}

type Inspector={inspect?:(id:string)=>void;selected?:string};
export function Citations({packet,ids,inspect,selected}:{packet:StrategyResearch;ids:string[]}&Inspector){
  const [id,set]=useState('');
  const entry=packet.sources.find(x=>x.id===id);
  return <><div className="st-tools">{ids.map(key=>{
    const r=packet.sources.find(x=>x.id===key);
    return r?<button aria-pressed={(inspect?selected:id)===key} key={key} onClick={()=>inspect?inspect(key):set(id===key?'':key)}>{key} · {r.label}</button>:<span className="st-warn" key={key}>{key} 未找到</span>;
  })}</div>
  {entry&&<SourceDetail entry={entry} close={()=>set('')}/>}</>
}

// Break only at sentence or clause boundaries. Keep qualifiers, signs and decimals intact.
export function readingParagraphs(text:string){
  const rows:string[]=[];
  for(const block of text.split(/\n+/)){
    let row='';
    for(const sentence of block.split(/(?<=[。！？；])/u)){
      if(row&&(row.length+sentence.length>110||/^[\u4e00-\u9fff]{2,9}[：:]/.test(sentence))){
        rows.push(row); row='';
      }
      row+=sentence;
    }
    if(row)rows.push(row);
  }
  return rows;
}

export function Section({finding:f,packet,inspect,selected}:{finding:Finding;packet:StrategyResearch}&Inspector){
  const {notes,extra}=auditFinding(f,packet);
  const parts=readingParagraphs(f.judgment);
  const link=(text:string)=>inspect?text.split(/((?<![a-zA-Z0-9])[（(【\[]?[A-Z]\d*(?![a-zA-Z0-9])[）)】\]]?[，。；、]?|[+\-−]?\d{1,10}(?:\.\d{1,6})?(?:%|％|亿元|万亿元|万元|亿|元|只|倍|家|个百分点))/u).map((v,i)=>{
    if(!(i%2))return v;
    const id=v.match(/[A-Z]\d*/)?.[0];
    const item=id&&packet.sources.find(x=>x.id===id);
    if(!item||!id)return <span key={i} className="sr-unit">{v}</span>;
    const [before,after]=v.split(id);
    return <span key={i} className="sr-unit">{before}<button className="sr-ref" aria-pressed={selected===id} data-extra={!f.evidence.includes(id)}
      title={(f.evidence.includes(id)?'正式引用':'正文提及')+' · '+item.label} onClick={()=>inspect(id)}>{id}</button>{after}</span>;
  }):text;
  return <div className="st-finding">
    {notes.length>0&&<details className="st-notice" open={notes.some(x=>/有误|找不到/.test(x))}>
      <summary>需核查 {notes.length} 项 · {notes[0].split('。')[0]}</summary>
      {notes.map(note=><p key={note}>{note}</p>)}
    </details>}
    {parts.map((s,i)=>{
      const head=s.match(/^([\u4e00-\u9fff]{2,8})[：:]/);
      return head?<p key={i}><strong className="th-subtitle">{head[1]}</strong>{link(s.slice(head[0].length))}</p>:<p key={i}>{link(s)}</p>;
    })}
    <div className="st-pair">{[['确认条件',f.confirm],['失效条件',f.invalidate],['反证',f.counter],['尚待核实',f.gap]].map(([label,v])=>
      <div key={label}><strong>{label}</strong>{link(v)}</div>)}</div>
    <small>正式引用 · 编号匹配不代表结论已核实</small>
    <Citations packet={packet} ids={f.evidence} inspect={inspect} selected={selected}/>
    {extra.length>0&&<><small>正文另提及 · 不计入本项正式引用</small><Citations packet={packet} ids={extra} inspect={inspect} selected={selected}/></>}
  </div>
}

