import {useEffect,useState} from 'react';
import {ArrowUpRight, Download, RefreshCw} from 'lucide-react';
import {forecastAudit,forecastStats,forecastWindows,type ReviewInput} from '../core/forecastReview';
import type {Go} from './MarketBoard';
import './forecastReview.css';

type Archive={forecasts:ReviewInput[];at:number;rejected:number};
const windows=Object.keys(forecastWindows) as ReviewInput['horizon'][];
const names=['短期 · 1 至 5 日','波段 · 5 至 20 日','中期 · 20 至 60 日'];
const scenarios={BASE:'基准',BULL:'乐观',BEAR:'悲观'};
const percent=(n:number|null)=>n==null?'—':n.toFixed(2)+'%';
const stamp=(date:string|number)=>new Date(date).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
const price=(p:number|null)=>p==null?'—':p.toFixed(2);

export function ForecastReview({go,symbol}:{go:Go;symbol:string}){
 const [data,set]=useState<Archive>();
 const [failure,fail]=useState(false),[key,reload]=useState(0),[busy,wait]=useState(false);
 const [horizon,choose]=useState(windows[0]),[session,pick]=useState(0);
 const [scenario,assume]=useState<keyof typeof scenarios>('BASE');
 const [stock,select]=useState(''),[filter,scope]=useState('全部'),[focus,inspect]=useState('');
 useEffect(()=>{
   const req=new AbortController();
   wait(true);
   fetch('/api/intelligence/forecast-review',{signal:req.signal}).then(async res=>{
     if(!res.ok)throw Error();
     const next=await res.json();
     if(!req.signal.aborted){set(next);fail(false)}
   }).catch(()=>{if(!req.signal.aborted)fail(true)}).finally(()=>{if(!req.signal.aborted)wait(false)});
   return ()=>req.abort();
 },[key]);
 const targets=forecastWindows[horizon],n=targets[session];
 const all=data?forecastAudit(data.forecasts,scenario,data.at).filter(r=>r.horizon===horizon&&r.n===n&&(!stock||stock===r.symbol)):[];
 const stats=forecastStats(all);
 const groups=['全部','可评','未覆盖','待观察','缺失或异常','重复版本'];
 const rows=all.filter(r=>filter==='全部'||(r.duplicate?filter==='重复版本':
   filter==='可评'?r.status==='有效':filter==='未覆盖'?r.inRange===false:
   filter==='待观察'?r.status==='待观察':filter==='缺失或异常'&&!['有效','待观察'].includes(r.status)));
 const row=rows.find(r=>r.id===focus)??rows[0];
 const max=Math.max(.01,stats.naive??0,stats.error??0,stats.pairedModel??0,stats.rule??0);
 const exportRows=()=>{
   const url=URL.createObjectURL(new Blob([JSON.stringify({version:'range-audit-v1',asOf:data?.at,horizon,n,scenario,symbol:stock,stats,all},null,2)],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='forecast-review-'+n+'d.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const stocks=new Map(data?.forecasts.map(f=>[f.symbol,f.secName]));
 return <div className="fr-view">
   <header><h2>AI 情景复核</h2>
     <select aria-label="复核标的" value={stock} onChange={e=>{select(e.target.value);scope('全部')}}>
       <option value="">全部标的</option>
       {!stocks.has(symbol)&&<option value={symbol}>{symbol}</option>}
       {Array.from(stocks,([s,name])=><option key={s} value={s}>{name} · {s}</option>)}
     </select>
     <select aria-label="推演周期" value={horizon} onChange={e=>{choose(e.target.value as typeof horizon);scope('全部')}}>
       {windows.map((w,i)=><option key={w} value={w}>{names[i]}</option>)}
     </select>
     <div>{targets.map((t,i)=><button key={t} aria-pressed={i===session} onClick={()=>{pick(i);scope('全部')}}>第 {t} 日</button>)}</div>
     <select value={scenario} aria-label="核对情景" onChange={e=>assume(e.target.value as typeof scenario)}>
       {Object.entries(scenarios).map(([k,v])=><option key={k} value={k}>{v}情景</option>)}
     </select>
     <button title="重新核对本地收盘记录" aria-label="刷新复核" disabled={busy} onClick={()=>reload(k=>k+1)}><RefreshCw size={16}/></button>
     <button title="导出所选窗口的全部记录" aria-label="导出复核" disabled={!all.length} onClick={exportRows}><Download size={16}/></button>
   </header>
   {failure&&<p role="alert">档案或日历读取失败。{data?'保留上次结果。':''}</p>}
   {data?<><small>截至 {stamp(data.at)} 上海　共 {data.forecasts.length} 份推演　无法解析 {data.rejected} 份　·　{data.rejected?'以下仅含可读档案':'按同股同日同周期首次发布统计'}</small>
     <div className="fr-counts">
       {['首发样本','已评分','待观察','缺失或异常','重复版本','区间覆盖'].map((name,i)=><div key={name}>{name}
         <strong>{[stats.unique,stats.scored,stats.pending,stats.unique-stats.scored-stats.pending,stats.total-stats.unique,stats.scored?stats.hit+' / '+stats.scored:'—'][i]}</strong>
       </div>)}
     </div>
     <section className="fr-compare">
       <div><h3>平均绝对误差 · 占基准价</h3><p>可比样本 {stats.scored} 份 · 其中有规则区间 {stats.paired} 份</p></div>
       <div>{([['模型中点',stats.error],['价格不变',stats.naive],['配对模型',stats.pairedModel],['配对规则',stats.rule]] as const).map(([label,value])=><div key={label}>
         <span>{label}</span><i>{value!=null&&<i style={{width:100*value/max+'%'}}/>}</i><b>{percent(value)}</b></div>)}</div>
     </section>
     <details><summary>统计口径与限制</summary>
       <p>从发布后首个完整交易日计数，使用 Tushare 未复权收盘。缺日历、缺成交或未来行情不计分。按上海自然日排除后发版本，失败首版保留。区间覆盖含两端，区间重叠可同时覆盖。误差取区间中点与收盘价的绝对差除以基准价。配对模型与规则使用同一子样本。</p>
       <p>价格不变以档案基准收盘为准，未计分红送转和交易费用。情景条件未逐条判定。权重未经校准，重叠观察期与重复标的存在相关性。限于已归档的个股推演，不包含未生成结果的请求。</p>
     </details>
     <div className="fr-filter">{groups.map(g=><button key={g} aria-pressed={filter===g} onClick={()=>scope(g)}>{g}</button>)}</div>
     {row?<div className="fr-main">
       <div className="fr-rows">
         <div className="fr-row"><span>证券</span><span>发布时间</span><span>观察日</span><span>收盘</span><span>模型误差</span><span>结果</span></div>
         {rows.map(x=><button key={x.id} aria-pressed={x===row} className="fr-row" onClick={()=>inspect(x.id)}>
           <b>{x.secName}</b><span>{stamp(x.createdAt).slice(5,16)}</span><span>{x.date?.slice(5)??'—'}</span><span>{price(x.close)}</span>
           <span>{percent(x.error)}</span><span>{x.duplicate?'重复版本':x.inRange===null?x.status:x.inRange?'区间内':'区间外'}</span>
         </button>)}
       </div>
       <article aria-live="polite">
         <h3>{row.secName} · {row.bias}</h3>
         <small>{stamp(row.createdAt)}　{row.model} · {row.prompt}</small>
         <p>基准 {row.tradeDate}　{price(row.base)} 元<br/>模型 {row.range?.map(price).join(' 至 ')??'待核'}　规则 {row.ruleRange?.map(price).join(' 至 ')??'未记录'}</p>
         <p>{row.date??'观察日未知'}　{row.status==='有效'?price(row.close)+' 元 · '+(row.inRange?'区间内':'区间外'):row.status}{row.duplicate?' · 重复版本不计入汇总':''}</p>
         <p>{row.note}</p>
         <small>{row.forecastId}</small>
         <button onClick={()=>go({space:'intel',view:'stock-forecast',symbol:row.symbol,sector:'',forecast:row.forecastId})}>查看个股情景 <ArrowUpRight size={14}/></button>
         <button onClick={()=>go({space:'terminal',symbol:row.symbol})}>对照行情 <ArrowUpRight size={14}/></button>
       </article>
     </div>:<p>该窗口和筛选下没有匹配记录。</p>}
   </>:busy?'正在核对交易日历与收盘…':null}
 </div>
}
