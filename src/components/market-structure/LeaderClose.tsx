import React from 'react';
import {compareClose,type LeaderReport,type Pulse} from '../../core/leaderPulse';
import {Fold,color,pct,time} from './StrategyCharts';

export function LeaderClose({intraday,close,review,show}:{intraday:LeaderReport;close:Pulse;review?:LeaderReport;show:(s:string)=>void}){
  const items=compareClose(intraday,close);
  if(!items.length)return null;
  const peak=Math.max(...items.map(i=>i.extra??0),.01);
  const lead=items.find(i=>i.prior.id===intraday.verdict.leader);
  const sector=intraday.board.groups.find(g=>g.id===intraday.verdict.sector);
  const then=sector&&close.groups.find(g=>g.industry===sector.industry);
  const beforeClose=Date.parse(intraday.at)<Date.parse(close.quoteAt);
  return <Fold id="afterClose" title="盘中观察与收盘对照" note={'盘面 '+time(intraday.board.quoteAt)+' · 报告生成 '+time(intraday.at)}>
    <div className="ld-line">
      {lead&&<b>{beforeClose?'盘中首要观察':'盘后回看盘中快照'}　{lead.prior.name} · {lead.note.state}</b>}
      {sector&&then&&<span>{sector.industry} 上涨家数　{sector.up}/{sector.count} → {then.up}/{then.count}</span>}
      <button onClick={()=>show(lead?.prior.symbol??'')}>回到盘中研究</button>
    </div>
    <div className="ld-close">
      <div className="ld-final ld-label">{['个股',beforeClose?'盘中判断':'盘后回看','快照价 → 收盘','快照后涨跌','快照后成交亿','全天主动净额亿','价格位置','收盘后 V4 Pro'].map(x=><span key={x}>{x}</span>)}</div>
      {items.map(({prior,last,note,then,end,extra,change})=>{
        const final=review?.board.date===close.date&&review.board.source==='daily'?review.verdict.stocks.find(s=>s.id===prior.id):undefined;
        return <button className="ld-final st-row" key={prior.id} onClick={()=>show(prior.symbol)}>
          <strong>{prior.name}</strong><span>{note.state}</span><span>{prior.price.toFixed(2)} → {last?.price.toFixed(2)??'—'}</span>
          <b style={{color:color(change)}}>{pct(change)}</b>
          <span>{extra?.toFixed(2)??'—'}<i className="ld-meter"><i style={{background:'var(--accent)',width:100*(extra??0)/peak+'%'}}/></i></span>
          <span style={{color:color(last?.net)}}>{last?.net?.toFixed(2)??'—'}</span>
          <span>{then} → {end}</span>
          <span>{final?.state??'未单独评述'}</span>
        </button>
      })}
    </div>
    <small>按同日证券代码对照。涨跌与成交增量从各股行情快照算到收盘，起点早于报告生成时间。限价按当日 stk_limit 补查，仅核对两个时点。横线表示缺样或累计数据不一致。此对照无法验证盘中开板次数、下单动机或交易收益。</small>
  </Fold>;
}
