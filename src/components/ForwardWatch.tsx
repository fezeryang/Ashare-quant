import React,{useEffect,useState} from 'react';
import {ArrowUpRight,CalendarDays,ShieldAlert,Radio,RefreshCw} from 'lucide-react';
import type {ForwardBook} from '../server/forwardBook';
import type {Go} from './MarketBoard';
import './forwardWatch.css';

export function ForwardWatch({portfolio,watch,go,children}:{portfolio:string;watch:string[];go:Go;children:React.ReactNode}){
 const [data,set]=useState<ForwardBook>(),[error,fail]=useState(false),[refresh,load]=useState(0);
 const [view,show]=useState(0),[filter,scope]=useState('全部');
 const [days,span]=useState(90);
 useEffect(()=>{
   const req=new AbortController();
   let active=false;
   const read=async()=>{
     if(active||document.hidden)return;
     active=true;
     try{
       const res=await fetch('/api/market/forward-book?portfolio='+encodeURIComponent(portfolio),{signal:req.signal});
       if(!res.ok)throw Error();
       const info=await res.json();
       if(!req.signal.aborted){set(info);fail(false)}
     }catch{if(!req.signal.aborted)fail(true)}finally{active=false}
   };
   void read();
   const id=setInterval(read,60000);
   document.addEventListener('visibilitychange',read);
   return ()=>{clearInterval(id);document.removeEventListener('visibilitychange',read);req.abort()};
 },[portfolio,refresh]);
 const held=new Map(data?.positions.map(x=>[x.symbol,x]));
 const items=data?.candidates.filter(c=>(!days||Date.parse(c.date)-Date.parse(data.day)<=days*86400000)&&
   (filter==='全部'||(filter==='持仓'?held.has(c.symbol):watch.includes(c.symbol))))??[];
 const pct=(v:number|null)=>v===null?'待核':v.toFixed(1)+'%';
 const tabs=[['未来催化',CalendarDays],['持仓风险',ShieldAlert],['研究焦点',Radio]] as const;
 return <section className="mb-box mb-focus fw">
   <header>{tabs.map(([label,Icon],i)=><button key={label} aria-pressed={view===i} onClick={()=>show(i)}><Icon size={14}/>{label}</button>)}
     <button aria-label="刷新研究焦点" title="刷新事件与持仓" onClick={()=>load(refresh+1)}><RefreshCw size={14}/></button></header>
   {view===2?children:<div className="fw-body" key={view}>
     {error&&<p role="alert">本次核对失败{data?' · 以下为上次记录':''}</p>}
     {!data?!error&&'正在核对本地公告与当前组合…':view===0?<>
       <div className="fw-tabs">{['全部','自选','持仓'].map(k=><button key={k} aria-pressed={filter===k} onClick={()=>scope(k)}>{k}</button>)}
         <select aria-label="催化时间窗" value={days} onChange={e=>span(+e.target.value)}>{[7,30,90,0].map(n=><option key={n} value={n}>{n?'未来 '+n+' 天':'全部未来日期'}</option>)}</select>
       </div>
       <p>巨潮公告 · {data.documents-data.excluded} 份可核对 · {items.length} 项日期待核</p>
       {!!(data.excluded+data.conflicts)&&<p>材料不完整 {data.excluded} 份 · 变更待核 {data.conflicts} 项</p>}
       {items.map(item=>{
         const pos=held.get(item.symbol);
         return <details key={item.announcementId+item.hash+item.date+item.label}>
           <summary><time dateTime={item.date}>{item.date.slice(5)}</time>　{item.name}　{item.label}{pos?' · 持仓':watch.includes(item.symbol)?' · 自选':''}</summary>
           <b>{item.title}</b>
           <p>{item.date} · 第 {item.page} 页 · {item.symbol}</p>
           <blockquote>{item.quote}</blockquote>
           {pos&&<p>持仓权重 {pct(pos.weight)} · 当日冻结 {pos.frozen} 股</p>}
           <div className="fw-tabs"><a href={item.url+'#page='+item.page} target="_blank" rel="noreferrer">巨潮原文 <ArrowUpRight size={13}/></a>
             <button onClick={()=>go({space:'intel',symbol:item.symbol,sector:'',view:'',disclosure:item.announcementId})}>核查公告</button>
             <button onClick={()=>go({space:'intel',symbol:item.symbol,sector:'',view:'impact'})}>个股影响</button></div>
         </details>
       })}
       {!items.length&&<p>当前范围内的归档公告没有可核实的未来日期。</p>}
       <button className="fw-link" onClick={()=>go({space:'intel',view:'sources'})}>公告与检索 <ArrowUpRight size={14}/></button>
     </>:<>
       <div className="fw-tabs"><b>{data.portfolio} · {data.accountType==='SHADOW_SIM'?'模拟':'只读'}</b><button onClick={()=>go({space:'ledger'})}>核对账簿 <ArrowUpRight size={14}/></button></div>
       {!data.hasEntries?<p>尚无可核对流水，持仓风险未知。</p>:<>
         <p data-alert={data.belowCash}>现金占比 {pct(data.cashPct)}　现金下限 {pct(data.minCash)}　单股上限 {pct(data.maxWeight)}</p>
         {data.positions.length===0&&<p>当前账簿未记录持股。</p>}
         {data.positions.map(p=><details key={p.symbol}>
           <summary data-alert={!!p.overLimit||!!p.riskCount}><b>{p.name||p.symbol}</b>　{pct(p.weight)}{p.overLimit?' · 超限':''}　风险线索 {p.riskCount}　催化 {p.upcoming}</summary>
           <p>{p.symbol} · 持有 {p.shares} 股 · 当日冻结 {p.frozen} 股</p>
           <p>{p.mark?p.source+' · '+p.mark:'缺少有效估值报价'}</p>
           {p.events.map(e=><button className="fw-event" key={e.announcementId}
             onClick={()=>go({space:'intel',symbol:p.symbol,view:'',sector:'',disclosure:e.announcementId})}>{e.disclosedTime.slice(0,10)}　{e.title}</button>)}
           {!p.events.length&&<p>近 30 天暂无已归档的公司事件。</p>}
           <div className="fw-tabs"><button onClick={()=>go({space:'intel',symbol:p.symbol,sector:'',view:'impact'})}>核查影响</button>
             <button onClick={()=>go({space:'terminal',symbol:p.symbol,sector:''})}>行情 <ArrowUpRight size={13}/></button></div>
         </details>)}
         <p>截至 {data.day} · 近 30 日公告分类，缺价时不计算组合权重。</p>
       </>}
     </>}
   </div>}
 </section>
}
