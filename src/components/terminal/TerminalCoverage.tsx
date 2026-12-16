import {useEffect,useState} from 'react';
import {History,RefreshCw} from 'lucide-react';
import type {MarketTerminalBundle,MarketSnapshot} from '../../domain/types';
import type {DepthResult,Level} from '../../server/terminalDepth';
import {tone} from './TerminalChart';
import './coverage.css';

export type HistoryControls={historyLimit:number;loading:boolean;onExpand:(limit:480|1200)=>void;onRefresh:()=>void};
export function HistoryCoverage({bundle,historyLimit,loading,onExpand,onRefresh}:HistoryControls&{bundle:MarketTerminalBundle}){
  const {bars,calendar:c,timeframe}=bundle;
  const daily=timeframe==='day';
  const known=daily&&c?.verified&&!c.unknown.length&&bars.length>0;
  const count=bars.length,expected=known?count+c.missing.length:0;
  const next=historyLimit<480?480:daily&&historyLimit<1200?1200:null;
  return <section className="tc-coverage" aria-label="历史覆盖">
    <h3>历史覆盖<small>{count} / {historyLimit} 根{daily?'日线':timeframe==='week'?'周线':'月线'}</small></h3>
    <div>
      {count>0&&<p>{bars[0].date} 至 {bars.at(-1)!.date}</p>}
      {known?<><p>已收盘交易日 <b>{count} / {expected}</b>　{(count*100/expected).toFixed(1)}%</p>
        <progress aria-label="已收盘交易日覆盖率" max={expected} value={count}/>
        {c.lastClose&&bars.at(-1)!.date<c.lastClose&&<p className="gap">最近应收盘 {c.lastClose}，末端待核</p>}</>:
        <p>{daily?'交易日覆盖暂不可核验':'按已有日线聚合，未核实整期完整性'}</p>}
      {daily&&c&&([['交易日缺记录',c.missing],['日历待核',c.unknown]] as const).map(([label,dates])=>!!dates.length&&
        <details key={label}><summary>{label} · {dates.length} 天</summary>
          <div>{dates.join('　')}</div><p>可能包含停牌或暂未发布的日期。</p></details>)}
      <footer>{next&&<button type="button" disabled={loading} onClick={()=>onExpand(next)}><History size={14}/>扩至 {next} 根</button>}
        <button type="button" disabled={loading} onClick={onRefresh}><RefreshCw size={13}/>重新取数</button></footer>
    </div>
  </section>;
}
function DepthRows({bids,asks,base}:{bids:Level[];asks:Level[];base?:number|null}){
  const maximum=Math.max(1,...bids.concat(asks).map(v=>v.shares));
  const rows=(side:string,values:Level[])=>values.map((v,i)=>
    <div key={side+i}><span>{side}{i+1}</span>
      <b style={{color:base?tone(v.price-base):undefined}}>{v.price.toFixed(2)}</b>
      <span><i style={{width:(v.shares/maximum*100)+'%'}}/>{v.shares.toLocaleString('zh-CN')}</span>
    </div>);
  return <div className="tc-ladder">
    <div><span>档位</span><span>价格</span><span>委托量 / 股</span></div>
    {rows('卖',asks).reverse()}{rows('买',bids)}
  </div>;
}
export function TerminalDepth({symbol,quote,stale}:{symbol:string;quote?:MarketSnapshot|null;stale?:boolean}){
  const [depth,set]=useState<DepthResult>();
  const [focus,select]=useState<'L1'|'L2'>('L1');
  const [nonce,refresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number|undefined,busy=false;
    const read=async()=>{
      if(controller.signal.aborted||document.hidden||busy)return;
      busy=true;
      window.clearTimeout(timer);
      let delay=3000;
      try{
        const res=await fetch('/api/terminal/depth?symbol='+encodeURIComponent(symbol),{
          cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4500)])});
        if(!res.ok)throw Error();
        const next:DepthResult=await res.json();
        if(next.state==='READY'&&next.symbol!==symbol)throw Error();
        if(next.state==='CLOSED')delay=15000;
        if(next.state==='UNCONFIGURED')delay=0;
        if(!controller.signal.aborted)set(next);
      }catch{
        if(!controller.signal.aborted)set({state:'UNAVAILABLE',reason:'深度快照读取失败'});
      }finally{
        busy=false;
        if(!controller.signal.aborted&&focus==='L2'&&delay)timer=window.setTimeout(read,delay);
      }
    };
    function visible(){if(!document.hidden){set(undefined);void read()}}
    set(undefined);void read();
    document.addEventListener('visibilitychange',visible);
    return ()=>{controller.abort();window.clearTimeout(timer);document.removeEventListener('visibilitychange',visible)};
  },[symbol,nonce,focus]);
  const bids=quote?.bid1&&quote.bidShares?[{price:quote.bid1,shares:quote.bidShares}]:[];
  const asks=quote?.ask1&&quote.askShares?[{price:quote.ask1,shares:quote.askShares}]:[];
  return <section aria-label="盘口深度" className="tc-coverage">
    <h3>买卖盘口 <small>{depth?.state==='UNCONFIGURED'?'L2 未配置':focus==='L2'?'只读快照':'Tushare · 一档'}</small></h3>
    <div>
      <footer><button onClick={()=>select('L1')} aria-pressed={focus==='L1'}>买卖一档</button>
        <button onClick={()=>select('L2')} aria-pressed={focus==='L2'}>L2 深度</button>
        {focus==='L2'&&<button aria-label="刷新深度" title="刷新深度" onClick={()=>refresh(n=>n+1)}><RefreshCw size={13}/></button>}</footer>
      {focus==='L1'?bids.length||asks.length?<><DepthRows base={quote?.prevClose} {...{bids,asks}}/>
        <p>{stale?'已过期 · ':''}{quote?.eventTime.slice(11,19)} {bids.length&&asks.length?'价差 '+(asks[0].price-bids[0].price).toFixed(2):'仅一侧有效'}</p></>:<p>暂无有效一档委托</p>:
        depth?.state==='READY'?<><DepthRows base={quote?.prevClose} bids={depth.bids} asks={depth.asks}/>
          <p>{depth.source} · {depth.eventTime.slice(11,19)} · 序号 {depth.sequence}</p></>:<p role="status">{depth?'L2 · '+depth.reason:'核对快照…'}</p>}
    </div>
  </section>;
}
