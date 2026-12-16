import React, {useState} from 'react';
import type {MarketSectorStructureSnapshot as Snapshot, SectorConstituentMove as Move, SectorStructureItem as Sector} from '../../domain/types';
import {comparisonSet} from '../../core/strategyResearch';
import {ChevronDown, Star} from 'lucide-react';

export const pct=(n?:number|null)=> n==null?'—':(n>0?'+':'')+n.toFixed(2)+'%';
export const color=(n?:number|null)=> n?'var(--'+(n>0?'up':'down')+')':'var(--muted)';
export const money=(n:number)=> (n/1e8).toFixed(1);
export const time=(iso:string)=>new Date(iso).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});

export function Fold({id,title,note,children,closed=false}:{id:string;title:string;note?:string;children:React.ReactNode;closed?:boolean}){
  const key='strategy.fold.'+id;
  const [open,set]=useState(()=>localStorage.getItem(key)==null?!closed:localStorage.getItem(key)==='1');
  return <section className="st-box">
    <button className="st-h" aria-expanded={open} onClick={()=>{localStorage.setItem(key,open?'0':'1');set(!open)}}>
      <ChevronDown size={15}/><strong>{title}</strong><small>{note}</small>
    </button>
    <div hidden={!open} className="st-body">{children}</div>
  </section>
}
export function Heat({n}:{n?:number|null}){
  return <span style={{color:color(n),background:n?'color-mix(in srgb, '+color(n)+' '+Math.min(26,5+Math.abs(n)*2.6)+'%, transparent)':''}}>{pct(n)}</span>
}
export function Bar({n,max=100}:{n:number;max?:number}){
  return <i className="st-track"><i style={{width:Math.min(100,100*Math.abs(n)/(max||1))+'%',background:color(n)}}/></i>
}

const sorts={avgPctChg:'当日',threeDayAvgPctChg:'3 日',fiveDayAvgPctChg:'5 日',advancingPct:'上涨率',totalTurnoverCny:'成交额',limitUpCount:'涨停数',dispersionPct:'极差'};
type Sort=keyof typeof sorts;
export function Matrix({rows,selected,pick,all}:{rows:Sector[];selected?:Sector;pick:(s:Sector)=>void;all:boolean}){
  const [ladder,showLadder]=useState(false);
  const [sort,change]=useState<Sort>('avgPctChg'),[asc,reverse]=useState(false);
  const [q,search]=useState(''),[full,expand]=useState(all);
  const term=q.trim().toUpperCase();
  const list=(full||term?rows:comparisonSet(rows)).filter(s=>!term||s.industry.includes(term)||[...s.topGainers,...s.topLosers].some(x=>(x.name+x.symbol).toUpperCase().includes(term)))
    .sort((a,b)=>a[sort]==null?b[sort]==null?0:1:b[sort]==null?-1:(a[sort]!-b[sort]!)*(asc?1:-1));
  const max=Math.max(1,...list.map(s=>s.totalTurnoverCny));
  return <Fold id={all?'directory':'matrix'} title={all?'行业目录':'主线候选 · 行业对照'} note={list.length+' / '+rows.length+' 个行业'}>
    <div className="st-tools">
      <input placeholder="搜索行业、前排或后排股" aria-label="搜索行业或样本股" value={q} onChange={e=>search(e.target.value)}/>
      <select aria-label="行业排序" value={sort} onChange={e=>change(e.target.value as Sort)}>{Object.entries(sorts).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
      <button onClick={()=>reverse(!asc)}>{asc?'升序 ↑':'降序 ↓'}</button>
      <button aria-pressed={ladder} onClick={()=>showLadder(!ladder)}>{ladder?'返回强度矩阵':'比较龙头梯队'}</button>
      <button onClick={()=>{expand(!full);search('')}}>{full?'仅看候选':'全部行业'}</button>
    </div>
    <div className="st-scroll">
       {ladder?<><div className="st-ladder st-label"><span>行业</span><span>前排首位</span><span>连板</span><span>前排成交最高</span><span>成交亿</span><span>涨停 / 炸板</span></div>
      {list.map(s=>{
        const lead=s.topGainers[0],cap=[...s.topGainers].sort((a,b)=>b.turnoverCny-a.turnoverCny)[0];
        return <button key={s.industry} className="st-ladder st-row" aria-pressed={selected?.industry===s.industry} onClick={()=>pick(s)}>
          <strong>{s.industry}</strong><span>{lead?.name??'—'}</span><span>{lead?.consecutiveLimitUps??'—'}{lead&&<Bar n={lead.consecutiveLimitUps} max={5}/>}</span>
          <span>{cap?.name??'—'}</span><span>{cap?money(cap.turnoverCny):'—'}</span><span>{s.limitUpCount} / {s.brokenLimitUpCount}</span>
        </button>
      })}</>:<><div className="st-matrix st-label"><span>行业</span><span>当日</span><span>3 日</span><span>5 日</span><span>上涨率</span><span>成交亿</span><span>{sort==='dispersionPct'?'极差':'涨停'}</span></div>
      {list.map(s=><button key={s.industry} aria-pressed={s.industry===selected?.industry} className="st-matrix st-row" onClick={()=>pick(s)}>
        <strong>{s.industry}</strong>{[s.avgPctChg,s.threeDayAvgPctChg,s.fiveDayAvgPctChg].map((n,i)=><Heat key={i} n={n}/>)}
        <span>{s.advancingPct.toFixed(1)}%<Bar n={s.advancingPct}/></span><span>{money(s.totalTurnoverCny)}<Bar n={s.totalTurnoverCny} max={max}/></span>
        <span>{sort==='dispersionPct'?s.dispersionPct+'%':s.limitUpCount}</span>
      </button>)}
      </>}
      {!list.length&&<p>没有匹配行业或样本股。</p>}
    </div>
    <small>{ladder?'每个行业前排最多 8 只，按连板数、涨幅和成交额依次排序。连板按最近 5 日估算。':''}候选取当日、3 日、5 日等权涨幅及成交额各前五的并集。涨停按规则估算。选择行业查看内部差异。</small>
  </Fold>
}

export type StockActions={open:(id:string)=>void; watch:string[]; toggle:(id:string)=>void};
export function Stocks({rows,actions,max,select,active}:{rows:Move[];actions:StockActions;max?:number;select?:(m:Move)=>void;active?:Move}){
  const scale=max??Math.max(1,...rows.map(x=>Math.abs(x.pctChg)));
  return <div className="st-stocks">
    <div className="st-stock st-label"><span>名称 / 代码</span><span>日涨跌幅</span><span>3 日</span><span>成交亿</span><span>量比</span></div>
    {!rows.length&&<p>无符合条件的样本</p>}
    {rows.map(x=><div className="st-line" key={x.symbol}>
      <button className="st-stock st-row" aria-pressed={active?.symbol===x.symbol} onClick={()=>select?select(x):actions.open(x.symbol)} title={x.industry+' · 5日 '+pct(x.fiveDayPctChg)}>
        <span><strong>{x.name}</strong><small>{x.symbol.slice(0,6)} · {x.industry}</small></span>
        <span style={{color:color(x.pctChg)}}>{pct(x.pctChg)}<Bar n={x.pctChg} max={scale}/></span>
        <Heat n={x.threeDayPctChg}/><span>{money(x.turnoverCny)}</span><span>{x.volExpansionRatio==null?'—':x.volExpansionRatio+'×'}</span>
      </button>
      <button className="st-star" aria-label={(actions.watch.includes(x.symbol)?'移出自选 ':'加入自选 ')+x.name} onClick={()=>actions.toggle(x.symbol)}><Star size={14} fill={actions.watch.includes(x.symbol)?'var(--accent)':'none'}/></button>
    </div>)}
  </div>
}

export function Scatter({rows,active,pick}:{rows:Move[];active?:Move;pick:(m:Move)=>void}){
  const [linear,setLinear]=useState(false);
  const valid=rows.filter(x=>x.volExpansionRatio!=null);
  if(!valid.length)return <p>缺少相对成交量，暂无可绘制样本。</p>;
  const ymax=Math.ceil(Math.max(1,...valid.map(x=>Math.abs(x.pctChg)))/5)*5;
  const xmax=Math.ceil(Math.max(1,...valid.map(x=>x.volExpansionRatio!)));
  const amount=Math.max(1,...valid.map(x=>x.turnoverCny));
  const transform=(x:number)=>linear?x:Math.log1p(x);
  const inverse=(x:number)=>linear?x:Math.expm1(x);
  return <><div className="st-tools"><button aria-pressed={!linear} onClick={()=>setLinear(!linear)}>{linear?'线性轴':'对数轴'} · 切换</button><small>横轴 · 相对成交量{linear?'':'（logₑ(1+x)）'}　纵轴 · 日涨跌幅</small></div><svg viewBox="0 0 750 242"  className="st-scatter" aria-label="量价气泡图">
    {[-1,-.5,0,.5,1].map(t=><g key={t}><text x="45" y={119-t*94} textAnchor="end">{+(t*ymax).toFixed(1)}%</text>
      <path d={'M54 '+(115-t*94)+'h674'} stroke={t?'var(--line)':'var(--muted)'}/></g>)}
    {[0,1,2,3,4].map(i=><g key={i}><text x={68+i*161} y="234" textAnchor="middle">{+inverse(i*transform(xmax)/4).toFixed(2)}×</text>
      <path d={'M'+(68+i*161)+' 18v195'} stroke="var(--line)" strokeDasharray="3 4"/></g>)}
    {[...valid].sort((a,b)=>a.symbol===active?.symbol?1:b.symbol===active?.symbol?-1:b.turnoverCny-a.turnoverCny).map(x=>{
      const cx=68+644*transform(x.volExpansionRatio!)/transform(xmax),cy=115-94*x.pctChg/ymax;
      const chosen=x.symbol===active?.symbol;
      return <g key={x.symbol} role="button" tabIndex={0} aria-label={x.name+' '+pct(x.pctChg)} onClick={()=>pick(x)} onKeyDown={e=>{if(e.key==='Enter')pick(x)}}>
        <title>{x.name+' · '+pct(x.pctChg)+' · '+money(x.turnoverCny)+' 亿'}</title>
        <circle cx={cx} cy={cy} r={3+14*Math.sqrt(x.turnoverCny/amount)} fill={color(x.pctChg)} fillOpacity={chosen?1:.48} stroke={chosen?'var(--ink)':color(x.pctChg)} strokeWidth={chosen?2:1}/>

      </g>
    })}
  </svg><small>气泡越大，成交额越高。已绘制 {valid.length}/{rows.length} 只。</small></>
}

export function Feedback({snap}:{snap:Snapshot}){
  const d=snap.dualFeedback;
  if(!d)return <p>无跨日对照样本</p>;
  const groups=[
    ['前日涨停',d.prevLimitUpCount,d.prevLimitUpNextDayAvgPct,'再次涨停',d.prevLimitUpPromotionRatePct],
    ['前日涨幅前 20',d.prevTop20SampleCount,d.prevTop20NextDayAvgPct,'收涨',d.prevTop20PositiveRatePct],
    ['前日跌幅前 20',d.prevBottom20SampleCount,d.prevBottom20NextDayAvgPct,'涨跌幅 ≥ −1.5%',d.prevBottom20StabilizeRatePct]
  ] as const;
  return <Fold id="feedback" title="追涨与抄底 · 跨日样本" note={snap.recentTradeDates.slice(-2).join(' → ')}>
    {groups.map(([n,count,v,k,r])=><div className="st-feedback" key={n}><span>{n}（{count} 只）</span><span style={{color:color(v)}}>次日均值 {pct(v)}</span><span>{k}　{r==null?'—':r+'%'}</span>{r!=null&&<Bar n={r}/>}</div>)}
    <p>前日后五行业本日平均 {pct(d.prevLaggingSectorsNextDayAvgPct)}　全市场 5% 分位 {pct(d.tailDropP05Pct)}　相对成交额 {d.marketVolumeRatioVs5d??'—'}×　上证偏离 5 日线 {pct(d.indexMa5BiasPct)}</p>
    <small>前日强势组可能重叠。比例只描述这一对交易日的样本，不代表未来胜率。</small>
  </Fold>
}

export function Benchmarks({snap}:{snap:Snapshot}){
  return <Fold id="index" title="宽基指数" note="当日及近 20 个收盘" closed>
    <div className="st-indices">{snap.indices.map(x=>{
      const a=x.sparklineCloses??[],lo=Math.min(...a),hi=Math.max(...a);
      return <div key={x.symbol}>{x.name}　<b style={{color:color(x.changePct)}}>{pct(x.changePct)}</b>
        {a.length>1&&<svg viewBox="0 0 160 40"><polyline strokeWidth="2" fill="none" stroke={color(a.at(-1)!-a[0])} points={a.map((n,i)=>i*158/(a.length-1)+','+(38-(n-lo)*35/(hi-lo||1))).join(' ')}/></svg>}
        <small>5 日 {pct(x.fiveDayPctChg)}　20 日 {pct(x.twentyDayPctChg)}</small></div>
    })}</div>
  </Fold>
}
