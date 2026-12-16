import React, { useState } from 'react';
import { ArrowUpRight, Expand, FileSearch } from 'lucide-react';
import type { Finding, StrategyResearch } from '../../core/strategyResearch';
import { pct, color } from './StrategyCharts';

type Props={
  packet:StrategyResearch;finding?:Finding;inspect:(id:string)=>void;openStock:(code:string)=>void;expand?:()=>void;
};
const metrics={day:'当日',three:'3 日',five:'5 日',breadth:'上涨率'} as const;
const labels=['题材','行业','个股'] as const;
type Group=typeof labels[number];

export function ReportCharts({packet:r,finding:f,inspect,openStock,expand}:Props){
  const baskets=r.study?.baskets.filter(b=>b.days.length)??[];
  const hasThemes=baskets.length>0;
  const [mode,change]=useState<Group>(hasThemes&&f?.topic==='题材与催化'?'题材':f&&['领涨榜','领跌榜','龙头与梯队'].includes(f.topic)?'个股':'行业');
  const [metric,set]=useState<keyof typeof metrics>('day');
  const [id,select]=useState('');
  const [day,focusDay]=useState(-1);
  const [rank,showRank]=useState(false);
  const [risers,showRisers]=useState(f?.topic!=='领跌榜');
  const [only,restrict]=useState(false);
  const ids=new Set(f?.evidence??[]);
  const choices=baskets.filter(b=>!only||ids.has(b.id)).sort((a,b)=>Number(ids.has(b.id))-Number(ids.has(a.id)));
  const theme=choices.find(x=>x.id===id)??choices.find(x=>x.id===(r.theme||f?.evidence.find(x=>x[0]==='T')))??choices[0];
  const tick=theme?.days[day]??theme?.days.at(-1);
  const rows=r.industries.filter(s=>!only||ids.has(s.id)).sort((a,b)=>(b[metric]??-Infinity)-(a[metric]??-Infinity));
  const moves=r.movers.filter(s=>risers?s.day>0:s.day<0).sort((a,b)=>Math.abs(b.day)-Math.abs(a.day));
  const selected=rows.find(x=>x.id===id)??rows.find(x=>ids.has(x.id))??rows[0];
  const move=moves.find(x=>x.symbol===id)??moves[0];
  const values=mode==='行业'?rows.map(x=>x[metric]):mode==='个股'?r.movers.map(x=>x.day):choices.map(x=>x.days.at(-1)?.average);
  const max=Math.max(1,...values.map(v=>Math.abs(v??0)));
  const source=mode==='行业'?selected?.id:mode==='题材'?theme?.id:r.sources.find(s=>move&&['G','L'].includes(s.id)&&s.details.includes(move.symbol))?.id;
  const bar=(v?:number|null)=><><span className="sr-bar"><i style={{width:100*Math.abs(v??0)/max+'%',background:color(v)}}/></span>
    <span className="sr-num" style={{color:color(v)}}>{pct(v)}</span></>;
  return <div className="sr-graph">
    <header><h3>研究时点图表</h3>
      {labels.map(x=>(x!=='题材'||hasThemes)&&<button key={x} aria-pressed={mode===x} onClick={()=>{change(x);select('');focusDay(-1);restrict(false)}}>{x}</button>)}
      {expand&&<button title="展开图表对照" aria-label="展开图表对照" onClick={expand}><Expand size={15}/></button>}
    </header>
    <div className="sr-settings">
      {mode==='题材'&&<><button aria-pressed={!rank} onClick={()=>showRank(false)}>涨幅</button><button aria-pressed={rank} onClick={()=>showRank(true)}>名次</button></>}
      {mode==='个股'&&<><button aria-pressed={risers} onClick={()=>{showRisers(true);select('')}}>领涨</button>
        <button aria-pressed={!risers} onClick={()=>{showRisers(false);select('')}}>领跌</button></>}
      {mode==='行业'&&(Object.keys(metrics) as (keyof typeof metrics)[]).map(k=><button key={k} aria-pressed={metric===k} onClick={()=>set(k)}>{metrics[k]}</button>)}
      {mode!=='个股'&&<label><input type="checkbox" checked={only} onChange={e=>{restrict(e.target.checked);focusDay(-1)}}/>本节引用</label>}
    </div>
    <div className="sr-graph-body">
      <div className="sr-chart-readout" aria-live="polite">
        {mode==='题材'&&theme&&tick?<><h4>{theme.name}<span>{tick.date} · 第 {tick.rank} 名</span></h4>
          <div className="sr-columns" role="group" aria-label="题材逐日数据">
            {theme.days.map((x,i)=>{
              const high=Math.max(.01,...theme.days.map(d=>Math.abs(d.average)));
              const h=rank?100*(baskets.length-x.rank+1)/baskets.length:Math.abs(x.average)*49/high;
              return <button key={x.date} aria-label={x.date+' '+theme.name+' '+pct(x.average)+' 第'+x.rank+'名'}
                aria-pressed={x===tick} onClick={()=>focusDay(i)}
                onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault(); const next=e.key==='ArrowLeft'?e.currentTarget.previousElementSibling:e.currentTarget.nextElementSibling;if(next instanceof HTMLButtonElement){next.focus();next.click()}}}}>
                <b style={{color:rank?'var(--accent)':color(x.average)}}>{rank?'#'+x.rank:pct(x.average)}</b>
                <span className="sr-column" data-rank={rank}><i style={{height:h+'%',bottom:rank?'0':x.average<0?50-h+'%':'50%',background:rank?'var(--accent)':color(x.average)}}/></span>
                {x.date.slice(5)}
              </button>
            })}
          </div>
          <p>上涨 {tick.advance} / {tick.count} 家　成交 {tick.amount.toFixed(2)} 亿</p>
        </>:mode==='行业'&&selected?<><h4>{selected.name}<span>上涨率 {selected.breadth}%</span></h4>
          <div className="sr-snapshot">{(['day','three','five'] as const).map(k=><div key={k}>{metrics[k]}<b style={{color:color(selected[k])}}>{pct(selected[k])}</b></div>)}</div>
        </>:mode==='个股'&&move?<><h4>{move.name}<span>{move.symbol}</span></h4>
          <p>收盘涨跌 <b style={{color:color(move.day)}}>{pct(move.day)}</b>　成交 {move.amount.toFixed(2)} 亿</p>
          <button onClick={()=>openStock(move.symbol)}>打开当前行情 <ArrowUpRight size={15}/></button>
        </>:only?<p>本节没有直接引用的{mode}样本。 <button onClick={()=>restrict(false)}>查看全部{mode}</button></p>:<p>当前范围没有可对照的样本。</p>}
        {source&&r.sources.some(x=>x.id===source)&&<button onClick={()=>inspect(source)}><FileSearch size={15}/>{source} · 核对原始材料</button>}
      </div>
      <div>
        <div className="sr-list-caption">{mode==='题材'?'题材代理 · 末日涨幅':mode==='行业'?'行业 · '+metrics[metric]:'双榜 · 同一涨跌幅尺度'}</div>
        <div className="sr-bars" key={mode+metric+risers+only}>
          {mode==='题材'?choices.map(x=><button key={x.id} aria-pressed={theme===x} onClick={()=>{select(x.id);focusDay(-1)}}><span>{x.name}</span>{bar(x.days.at(-1)?.average)}</button>):
          mode==='行业'?rows.map(x=><button key={x.id} aria-pressed={selected===x} onClick={()=>select(x.id)}><span>{x.name}</span>{bar(x[metric])}</button>):
          moves.map(x=><button key={x.symbol} aria-pressed={move===x} onClick={()=>select(x.symbol)}><span>{x.name}</span>{bar(x.day)}</button>)}
        </div>
      </div>
    </div>
  </div>;
}
