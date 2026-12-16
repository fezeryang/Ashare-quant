import {useState} from 'react';
import {ArrowUpRight,FileSearch} from 'lucide-react';
import {time} from './StrategyCharts';
import {tryNormalizeAShareSymbol} from '../../core/ashareRules';
import type {Basket,IndustryEvidence} from '../../core/strategyThemes';

type Report={symbol:string;period:string;name:string;items:{name:string;sales:number}[];at:string};
const format=(n:number)=>n>=1e8?(n/1e8).toFixed(2)+' 亿元':n.toLocaleString('zh-CN',{maximumFractionDigits:2})+' 元';
export function IndustryEvidenceView({b,items,open,onLoad,frozen}:{
  b:Basket;items:IndustryEvidence[];open?:(s:string)=>void;onLoad?:()=>void;frozen?:boolean;
}){
  const [code,type]=useState(b.days.at(-1)?.top??''),[filter,show]=useState('全部');
  const [busy,reading]=useState(false),[error,fail]=useState(''),[report,view]=useState<Report>();
  const matches=items.filter(x=>x.theme===b.id),rows=matches.filter(x=>filter==='全部'||x.kind===filter);
  const symbol=tryNormalizeAShareSymbol(code.trim());
  async function read(){
    if(!symbol||busy)return;
    reading(true);fail('');view(undefined);
    try{
      const res=await fetch('/api/market-structure/industry',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({symbol}),signal:AbortSignal.timeout(40000)});
      const data=await res.json();
      if(!res.ok||data.symbol!==symbol)throw Error(data.error||'返回证券不匹配');
      view(data);onLoad?.();
    }catch(e){fail(e instanceof Error?e.message:'主营数据请求失败')}
    finally{reading(false)}
  }
  return <section className="ts-industry" aria-label="产业关联核对">
    <div className="st-tools"><strong>{b.name} · 产业关联</strong>
      {['全部','产品收入','业务线索','反证待核'].map(k=><button key={k} aria-pressed={filter===k} onClick={()=>show(k)}>
        {k} {matches.filter(e=>k==='全部'||e.kind===k).length}</button>)}
      <small>行业代理 {b.sectors.join('、')}</small>
    </div>
    {!frozen&&<form className="st-tools" onSubmit={e=>{e.preventDefault();void read()}}>
      <input aria-label="主营业务证券代码" placeholder="证券代码" value={code} list={'sector-list-'+b.id} disabled={busy}
        onChange={e=>{type(e.target.value);fail('');view(undefined)}}/>
      <datalist id={'sector-list-'+b.id}>{b.leaders.map(x=><option value={x.symbol} key={x.symbol}>{x.name}</option>)}</datalist>
      <button disabled={busy||!symbol}><FileSearch size={15}/>{busy?'核对中…':'核对产品收入'}</button>
      <small>产品名称按题材词匹配，收入按财报分项列示，未认定题材收入占比。</small>
    </form>}
    {error&&<p role="alert" className="st-warn">{error}</p>}
    {report&&report.symbol===symbol&&<details open><summary>{report.name} · {report.period} · 产品分项 {report.items.length} 项</summary>
      <p>{report.items.map(x=>x.name+' '+format(x.sales)).join('　')}</p>
      <small>Tushare fina_mainbz · 采集 {time(report.at)} · 历史披露时点待核</small></details>}
    {!rows.length?<small>当前范围暂无匹配证据，业务关联待核。</small>:<div className="ts-business">
      {rows.map((e,i)=><article key={e.hash+i}>
        <div><b className={e.kind==='反证待核'?'st-warn':''}>{e.kind}</b>
          {open?<button onClick={()=>open(e.symbol)}>{e.name}<ArrowUpRight size={13}/></button>:e.name}<small>{e.symbol}</small></div>
        <div><strong>{e.title}</strong>　{e.sales&&<b>{format(e.sales)}</b>}{e.excerpt&&<p>{e.excerpt}</p>}
          <small title={'SHA-256 '+e.hash}>匹配「{e.term}」　{e.period?'报告期 '+e.period+' · Tushare 产品分项':e.published&&'披露 '+time(e.published)}
           　可见 {time(e.available)}　{e.hash.slice(0,12)}</small></div>
        {e.url&&e.page&&<a target="_blank" rel="noopener noreferrer" href={e.url.split('#')[0]+'#page='+e.page}>原文第 {e.page} 页 ↗</a>}
      </article>)}
    </div>}
  </section>;
}
