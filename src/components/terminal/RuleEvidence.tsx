import {useState} from 'react';
import type {DailyBar} from '../../domain/types';
import {signals,studyOutcomes,type RuleStudy,type Signal} from '../../core/ruleStudy';
import {signed,ratioText} from '../../core/marketReading';
import {tone} from './TerminalChart';

export function RuleEvidence({study,bars,locate,expand}:{study:RuleStudy;bars:DailyBar[];
  locate:(from:string,to:string)=>void;expand?:()=>void}){
  const {current,trends,trend,follow,divergent,high,low}=study;
  const [signal,choose]=useState<Signal>(current.signalTag);
  const {matches,done,pending,overlap,median,up}=studyOutcomes(study,bars,signal);
  const max=Math.max(0.01,...done.map(s=>Math.abs(s.result)));
  return <section className="tr-rules" aria-label="异动规则核对">
    <div className="tr-rule-head"><b>20 日扫描 · {signals[current.signalTag]}{current.breakout20d!=='NONE' && (current.breakout20d==='HIGH'?' · 上沿':' · 下沿')}</b>
      <span>异动分 <b>{current.anomalyScore.toFixed(1)}</b></span><span>量比 {ratioText(current.rvol20d)}</span>
      <span>年化波动 {current.annualVol20dPct?.toFixed(1)}%</span><span>前 20 日 {low.toFixed(2)} – {high.toFixed(2)}</span></div>
    <div className="tr-rule-head"><b style={{color:divergent?'var(--warning)':undefined}}>{trend}</b>
      {trends.map(t=><span key={t.days} title={t.base && '基准收盘 '+t.base}>{t.days} 日 <b style={{color:tone(t.change)}}>{t.change==null?'样本不足':signed(t.change)}</b></span>)}</div>
    <p>{follow}</p>
    <div className="tr-rule-head"><b>历史复核</b><select aria-label="复核异动标签" value={signal} onChange={e=>choose(e.target.value as Signal)}>
      {Object.entries(signals).map(([key,label])=><option value={key} key={key}>{label} · {study.samples.filter(s=>s.row.signalTag===key).length} 次</option>)}
    </select><span>{matches} 次 → 待满 5 日 {pending} · 剔除重叠 {overlap} → 可复核 {done.length}</span>
    {expand && <button onClick={expand}>扩展至此前全部</button>}</div>
    {done.length>0 && <><div className="tr-outcomes">{done.map(s=><button key={s.day} title={`${s.day} 至 ${s.end} 收盘 ${signed(s.result)} · 定位触发日`}
      aria-label={`定位 ${s.day} ${signals[signal]} 后五日 ${signed(s.result)}`} onClick={()=>locate(s.from,s.day)}>
      <i style={{height:Math.max(2,48*Math.abs(s.result)/max)+'%',background:tone(s.result)??'var(--muted)',[s.result>=0?'bottom':'top']:'50%'}}/>
    </button>)}</div>
    <div className="tr-rule-head"><span>{done[0].day} → {done.at(-1)!.day}</span><b>后 5 日上涨 {up}/{done.length}</b><span>涨跌中位数 {signed(median!)}</span><span>点柱形定位触发日</span></div></>}
    <small>{done.length<5?'样本稀少。':''}仅在选区内逐日使用此前 20 日和当日收盘，按首个命中标签分组。按时间保留互不重叠的 5 日收盘涨跌，未计交易成本，不能据此推断收益。</small>
  </section>;
}
