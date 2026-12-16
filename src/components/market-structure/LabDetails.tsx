import {useState} from 'react';
import {ArrowUpRight} from 'lucide-react';
import type {LabCurve} from '../../core/strategyLab';
import {color,money,pct} from './StrategyCharts';

export function LabDetails({curve,index,select,open}:{curve:LabCurve;index:number;select:(i:number)=>void;open:(s:string)=>void}){
  const [mode,pick]=useState('当日成交');
  const p=curve.points[index];
  const list=curve.points.flatMap((q,i)=>q.trades.map(t=>({...t,date:q.date,i}))).filter(t=>mode==='亏损样本'?t.result!=null&&t.result<0:
    mode==='受阻记录'?['放弃','延后'].includes(t.action):t.i===index);
  const link=(code:string,name:string)=><button className="lab-stock" title={code+' · 行情终端'} onClick={()=>open(code)}>{name}<ArrowUpRight size={13}/></button>;
  return <section className="lab-detail">
    <div className="lab-row">
      <strong>{p.date}</strong>
      {['当日成交','收盘信号','持仓','亏损样本','受阻记录'].map(x=><button key={x} aria-pressed={mode===x} onClick={()=>pick(x)}>{x}</button>)}
      <small className="lab-flex">净值 {p.nav.toFixed(4)}　可用现金 {(p.cash/p.nav*100).toFixed(1)}%　当日净变化 {pct(p.daily)}</small>
    </div>
    <div className="lab-table">
      {mode==='收盘信号'?<><small>当日覆盖 {p.observed} 股，上涨 {p.advancing.toFixed(1)}%，缺限价 {p.missingLimit} 股。初筛 {p.eligible} 股，命中 {p.signals.count} 股，保留前五名。</small>
        {p.signals.picks.length?<table><thead><tr>{['入选证券','行业','当日','近三日','行业涨幅','行业上涨占比','前十日最大涨幅','相对高点','成交额 / 亿','相对成交额','排序值'].map(k=><th key={k}>{k}</th>)}</tr></thead>
          <tbody>{p.signals.picks.map(s=><tr key={s.symbol}><td>{link(s.symbol,s.name)}</td><td>{s.industry}</td><td>{pct(s.move)}</td>
            <td>{pct(s.three)}</td><td>{pct(s.sectorMove)}</td><td>{s.advancing.toFixed(1)}%</td><td>{pct(s.priorMax)}</td>
            <td>{pct(s.peakDrop)}</td><td>{money(s.amount)}</td><td>{s.volumeRatio.toFixed(2)} 倍</td><td>{s.score.toFixed(2)}</td></tr>)}</tbody></table>:
        <p>当日无信号</p>}</>:mode==='持仓'?p.positions.length?<table><thead><tr>{['证券','入场','已持交易日','净值贡献','权重'].map(k=><th key={k}>{k}</th>)}</tr></thead>
          <tbody>{p.positions.map(s=><tr key={s.symbol}><td>{link(s.symbol,s.name)}</td><td>{s.entry}</td><td>{s.held}</td><td>{s.value.toFixed(4)}</td><td>{s.weight.toFixed(2)}%</td></tr>)}</tbody></table>:<p>当日收盘空仓</p>:
        list.length?<table><thead><tr>{['日期','证券','动作','原因','信号日期','开盘价','成交额 / 初始资产','费用 / 初始资产','持有日','净收益'].map(k=><th key={k}>{k}</th>)}</tr></thead>
          <tbody>{list.map((s,j)=><tr key={j} data-focus={s.i===index}>
            <td><button onClick={()=>{select(s.i);pick('当日成交')}}>{s.date}</button></td><td>{link(s.symbol,s.name)}</td><td>{s.action}</td><td>{s.reason}</td>
            <td><button onClick={()=>{select(curve.points.findIndex(q=>q.date===s.signal));pick('收盘信号')}}>{s.signal}</button></td><td>{s.price?.toFixed(2)??'—'}</td>
            <td>{(s.value*100).toFixed(2)}%</td><td>{(s.fees*100).toFixed(4)}%</td><td>{s.days??'—'}</td><td style={{color:color(s.result)}}>{pct(s.result)}</td>
          </tr>)}</tbody></table>:<p>{mode==='当日成交'?'当日无成交或受阻记录':'本段没有'+mode}</p>}
    </div>
  </section>;
}
