import {useState,useRef} from 'react';
import {priceDomain,priceRange} from '../../core/scenarioPrice';
import type {EvidenceUse,StockPublicBrief,StockDeepSeekForecastRecord,EpistemicReportBreakdown} from '../../domain/types';
import './intelligenceCharts.css';

const cases={BULL:'乐观',BASE:'基准',BEAR:'悲观',NONE:'无关联情景'};
const time=(s:string)=>s.length===10?s:new Date(s).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
const decisions=['采纳','背景','排除','未说明'] as const;
export function EvidenceMap({brief,uses,forecast=false,initialId=""}:{brief:StockPublicBrief;uses?:EvidenceUse[];forecast?:boolean;initialId?:string}){
 const [filter,choose]=useState(''),[active,select]=useState(initialId);
 const o=brief.opinion;
 const records=[...brief.items.map((v,i)=>({id:'N'+(i+1),title:v.title,group:v.group,source:v.source,date:v.published,item:v})),
   ...(o?[{id:'O1',title:'讨论标题 · 偏积极 '+o.positive+' / 未判定 '+o.unknown+' / 偏消极 '+o.negative,group:'舆论样本',source:o.source,date:o.at,item:null}]:[])]
   .map(r=>({...r,use:uses?.find(u=>u.id===r.id),decision:uses?.find(u=>u.id===r.id)?.decision??'未说明'}));
 const visible=records.filter(r=>!filter||r.decision===filter);
 const row=visible.find(r=>r.id===active)??visible.find(r=>r.decision==='采纳')??visible.find(r=>r.item?.excerpt)??visible[0];
 return <section className="ix ix-evidence">
   <div className="ix-heading"><h3>公开情报如何进入{forecast?'情景':'研究'}</h3><small>冻结于 {time(brief.asOf)} · 上海</small></div>
   {!uses&&<p>旧记录只保存了输入，无法核对逐条采用情况。</p>}
   {records.length>0&&<div className="ix-decisions">{decisions.map(k=>{
     const n=records.filter(r=>r.decision===k).length;
     return <button key={k} data-use={k} disabled={!n} aria-pressed={filter===k} onClick={()=>{choose(filter===k?'':k);select('')}}>
       <span>{k} <b>{n}</b></span><i><u style={{width:n/records.length*100+'%'}}/></i>
     </button>;
   })}</div>}
   {row?<div className="ix-cols"><div className="ix-options" key={filter}>{visible.map(r=><button key={r.id} aria-pressed={r.id===row.id} onClick={()=>select(r.id)}>
     <b data-use={r.decision}>{r.id} · {r.decision}</b><span>{r.title}</span>
   </button>)}</div>
   <article aria-live="polite">
     <small>{row.id}　{row.group} · {row.source}　{time(row.date)}</small>
     {row.item?<a href={row.item.url} rel="noreferrer" target="_blank">{row.title} ↗</a>:<strong>{row.title}</strong>}
     {row.item?.excerpt&&<details><summary>查看收录摘要</summary>{row.item.excerpt}</details>}
     {row.use&&<><b>{row.use.decision}{row.use.scenario!=='NONE'?' · '+cases[row.use.scenario]+'情景':''}</b>
       <p>{row.id==='O1'&&row.use.decision!=='未说明'?'仅作抽样观察，不能代表市场共识或触发情景。':row.use.reason}</p>{row.use.verify&&<><b>下一步核查</b><p>{row.use.verify}</p>{row.use.condition&&<><b>附加条件</b><p>{row.use.condition}</p></>}</>}</>}
     {row.item&&<small>{row.item.basis} · 入库 {time(row.item.available)}</small>}
   </article></div>:<p>本次未取得可送入模型的增量情报。</p>}
   {o&&<small>股吧汇总已传入 · {o.positive+o.negative+o.unknown} 个去重标题，未判定 {o.unknown}。样本不能单独触发情景。</small>}
   <small>{forecast?'“采纳”表示模型指定了情景和条件，不代表价格或权重有变化。':'判断取自模型返回的分项说明。'}编号匹配不验证结论真伪。{brief.gaps.length?' 来源缺口 · '+brief.gaps.join('、'):''}</small>
 </section>;
}

export function Scenarios({record:r}:{record:StockDeepSeekForecastRecord}){
 const [reference,showReference]=useState(true);
 const [cursor,move]=useState<number|null>(null);
 const [linked,link]=useState({id:'',version:0});
 const evidence=useRef<HTMLDivElement>(null);
 const [selected,select]=useState('BASE'),[pct,relative]=useState(false);
 const options=r.scenarioMatrix.map(s=>({...s,range:priceRange(s.targetPriceRange)}));
 const base=r.basePrice&&r.basePrice>0?r.basePrice:null;
 const active=options.find(s=>s.scenarioType===selected)??options[0];
 const [session,setSession]=useState<number>();
 const seen=r.observations?.find(o=>o.n===session)??r.observations?.filter(o=>o.close!==null).at(-1);
 const checked=r.evidenceUse?.map(e=>{
   if(e.decision!=='采纳'||e.condition)return e;
   const refs=r.scenarioMatrix.filter(s=>s.triggerCondition.includes('['+e.id+']'));
   if(refs.length===1&&refs[0].scenarioType===e.scenario)return e;
   return {...e,decision:'未说明' as const,scenario:'NONE' as const,reason:'历史记录的采纳编号和触发条件不一致，无法确认对应情景。'};
 });
 const map=r.publicBrief&&<div ref={evidence} className="ix-linked" tabIndex={-1}><EvidenceMap forecast key={linked.version} initialId={linked.id} brief={r.publicBrief} uses={checked}/></div>;
 if(!active)return <><p>模型未提供有效的三情景权重。</p>{map}</>;
 const adopted=checked?.filter(e=>e.scenario===active.scenarioType&&e.decision==='采纳');
 const rule=r.ruleRanges?.find(v=>v.id.startsWith(active.scenarioType+'_'));
 const unchanged=rule&&active.range&&active.range[0].toFixed(2)===rule.targetPriceLow.toFixed(2)&&active.range[1].toFixed(2)===rule.targetPriceHigh.toFixed(2);
 const prices=options.flatMap(s=>s.range??[]).concat(base?[base]:[],r.observations?.flatMap(o=>o.close?[o.close]:[])??[]);
 const domain=priceDomain(prices.concat(r.ruleRanges?.flatMap(v=>[v.targetPriceLow,v.targetPriceHigh])??[]));
 const position=(n:number)=>domain?.position(n)??50;
 const format=(v:number)=>pct&&base?((v/base-1)*100).toFixed(2)+'%':v.toFixed(2);
 return <><section className="ix">
   <div className="ix-heading"><h3>情景区间与模型权重</h3>
   <div className="ix-chart-tools">{!!r.ruleRanges?.length&&<label><input type="checkbox" checked={reference} onChange={e=>showReference(e.target.checked)}/>规则区间</label>}
   {base&&<button aria-pressed={pct} className="ix-toggle" onClick={()=>relative(!pct)}>{pct?'显示元':'显示相对涨跌幅'}</button>}</div></div>
   <small>{r.tradeDate} 基准收盘 {base?'¥'+base.toFixed(2):'未保存'} · 模型权重未经校准{reference&&r.ruleRanges?.length?' · 虚线为规则区间':''}</small>
   <div className="ix-scenarios" onMouseLeave={()=>move(null)}>
    <div className="ix-axis"><b>情景</b>
      <div>{domain&&[0,.25,.5,.75,1].map(t=><span key={t}>{format(domain.at(t))}</span>)}</div>
      <span>{pct?'相对涨跌幅':'目标区间（元）'}</span><span>模型权重</span>
    </div>
    {options.map(s=>{
     const match=r.ruleRanges?.find(v=>v.id.startsWith(s.scenarioType+'_'));
     return <button key={s.scenarioType} aria-pressed={s===active} data-case={s.scenarioType} onClick={()=>select(s.scenarioType)}
       onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();
        const item=e.key==='ArrowDown'?e.currentTarget.nextElementSibling:e.currentTarget.previousElementSibling;
        if(item instanceof HTMLButtonElement){item.focus();item.click()}
       }}}>
     <b>{cases[s.scenarioType]}</b>
     <div className="ix-scale" onMouseMove={e=>{const box=e.currentTarget.getBoundingClientRect();if(domain&&box.width)move(domain.at((e.clientX-box.left)/box.width))}} onMouseLeave={()=>move(null)}>
      {s.range&&<i style={{left:position(s.range[0])+'%',width:(position(s.range[1])-position(s.range[0]))+'%'}}/>}
      {reference&&match&&<div className="ix-rule" style={{left:position(match.targetPriceLow)+'%',width:(position(match.targetPriceHigh)-position(match.targetPriceLow))+'%'}}/>}
      {base&&<u style={{left:position(base)+'%'}}/>}{seen?.close&&<em title={seen.date+' 收盘 '+seen.close.toFixed(2)} style={{left:position(seen.close)+'%'}}/>}
      {cursor!==null&&<div className="ix-probe" style={{left:position(cursor)+'%'}}><output>{format(cursor)}</output></div>}
     </div>
     <span>{s.range?s.range.map(format).join(' – '):s.targetPriceRange}</span>
     <div className="ix-weight"><i style={{width:s.probabilityPct+'%'}}/></div><b>{s.probabilityPct}%</b>
   </button>})}</div>
   {!!r.observations?.length&&<div className="ix-review">
     <div>{r.observations.map(o=><button key={o.n} disabled={!o.close} aria-pressed={o===seen} onClick={()=>setSession(o.n)}>
       <small>第 {o.n} 日　{o.date?.slice(5)}</small>
       {o.close?format(o.close):o.status}
     </button>)}</div>
     {seen?.close&&<p>{seen.date}　收盘 {seen.close.toFixed(2)} 元 · {active.range?(seen.close<active.range[0]?'低于':seen.close>active.range[1]?'高于':'落在')+cases[active.scenarioType]+'情景区间':'所选情景无法比较'}</p>}
     <small>从发布后首个完整交易日起算。圆点为 Tushare 未复权收盘。区间可能重叠，不能据此判断触发或胜率。</small>
   </div>}
   <div className="ix-explain" aria-live="polite"><h4>{active.title}</h4>
     {rule&&<div><b>规则</b>{format(rule.targetPriceLow)} – {format(rule.targetPriceHigh)} · {unchanged?'与规则区间一致':active.range?'模型区间有调整，原因需核查':'模型区间无法比较'}</div>}
     {!r.ruleRanges&&r.horizon==='SHORT_1_5D'&&<small>历史版本未保存规则对照，情报编号与触发条件可能不一致。</small>}
     <div><b>触发</b>{active.triggerCondition}</div><div><b>失效</b>{active.invalidationCondition}</div>
     <div><b>核查</b>{active.tacticalPlan}</div>
     {adopted&&<div><b>采纳</b>{adopted.length?adopted.map(e=><button key={e.id} className="ix-source" onClick={()=>{
       link(prev=>({id:e.id,version:prev.version+1}));
       evidence.current?.focus({preventScroll:true});
       evidence.current?.scrollIntoView({block:'center'});
     }}>{e.id} · {e.condition||e.reason}　查阅依据 ↓</button>):'没有通过编号核对的增量情报'}</div>}
   </div>
 </section>{map}</>;
}

export function ArgumentChart({data}: {data:EpistemicReportBreakdown}){
 const [at,set]=useState(0);
 const groups=[['事实',data.facts],['计算',data.calculations],['假设',data.assumptions],['推断',data.inferences],['缺口',data.unknowns],['失效条件',data.invalidationConditions]] as const;
 const max=Math.max(1,...groups.map(g=>g[1].length));
 return <section className="ix">
   <div className="ix-heading"><h3>逐层核查论证</h3><small>{groups[at][0]} · {groups[at][1].length} 条</small></div>
   <div className="ix-argument"><div>{groups.map(([key,lines],i)=><button key={key} aria-pressed={i===at} onClick={()=>set(i)}>
     <span>{key}</span><i><u style={{width:lines.length*100/max+'%'}}/></i><b>{lines.length}</b>
   </button>)}</div>
   <ol key={at}>{groups[at][1].map((s,i)=><li key={i}>{s}</li>)}{!groups[at][1].length&&<li>模型未返回此项。</li>}</ol></div>
 </section>;
}
