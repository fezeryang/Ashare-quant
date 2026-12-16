import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createChart,ColorType,LineSeries,CandlestickSeries,HistogramSeries,type UTCTimestamp,type Time} from 'lightweight-charts';
import {PathPanel} from './terminal/MarketReading';
import {localTime} from './terminal/TerminalSides';
import {shanghaiDay} from '../core/dockResearch';
import {readPricePath} from '../core/marketReading';
import type {MinuteSeries} from '../server/minuteMarket';

const clock=(t:Time)=>new Date(Number(t)*1000+8*3600000).toISOString().slice(11,16);
export const modes=['intraday','1','5','15','30','60'];
export const modeLabel=(v:string)=>v==='intraday'?'分时':v+' 分';
type Props={symbol:string;mode:string;dark:boolean;reverse?:boolean;date?:string;lastClose?:string;onDate?:(date?:string)=>void};
export function MinuteChart(props:Props){
  const {date,lastClose,onDate}=props;
  const today=shanghaiDay(new Date().toISOString());
  const [draft,setDraft]=useState(date??'');
  return <>
    <form className="tc-tools tc-horizontal tr-date" onSubmit={e=>{e.preventDefault();if(draft)onDate?.(draft)}}>
      <b>{date?'指定日回看':'默认交易日'}</b>
      <input type="date" aria-label="分钟回看日期" min="1990-01-01" max={today} value={draft} onChange={e=>setDraft(e.target.value)}/>
      <button disabled={!draft || draft===date}>查看</button>
      {lastClose && lastClose!==date && <button type="button" onClick={()=>onDate?.(lastClose)}>回看最近收盘 {lastClose}</button>}
      {date && <button type="button" onClick={()=>onDate?.()}>返回默认交易日</button>}
    </form>
    <MinuteResult {...props}/>
  </>;
}
function MinuteResult({symbol,mode,dark,reverse,date}:Props){
  const host=useRef<HTMLDivElement>(null);
  const [series,setSeries]=useState<MinuteSeries>();
  const [error,setError]=useState('');
  const [elapsed,setElapsed]=useState(0);
  const [attempt,retry]=useState(0);
  const [index,setIndex]=useState(-1);
  useEffect(()=>{
    const abort=new AbortController();
    let timer:number|undefined;
    const load=async()=>{
      const start=performance.now();
      try{
      const res=await fetch('/api/terminal/minutes?'+new URLSearchParams(date?{symbol,mode,date}:{symbol,mode}),{
        signal:AbortSignal.any([abort.signal,AbortSignal.timeout(150000)])});
      const data=await res.json();
      if(!res.ok)throw Error(data.error||'分钟数据请求失败');
      if((date && data.tradeDate!==date)||data.symbol!==symbol||data.mode!==mode||!['Tushare stk_mins','Tushare rt_min'].includes(data.source)||data.adjustment!=='NONE'||
         data.origin!=='REAL_AUTHORIZED'||!data.bars?.length)throw Error('无法核对分钟行情的来源或口径');
      if(!abort.signal.aborted){setError('');setElapsed(Math.round(performance.now()-start));
        setSeries(prev=>prev&&prev.tradeDate===data.tradeDate&&prev.bars.at(-1)?.date===data.bars.at(-1)?.date&&
          JSON.stringify(prev.bars)===JSON.stringify(data.bars)&&prev.expectedMinutes===data.expectedMinutes?prev:data)}
      }catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'无法载入分钟行情')}
    };
    let pending=false;
    async function check(){
      if(pending||document.hidden||abort.signal.aborted)return;
      window.clearTimeout(timer);
      pending=true;
      try{await load()}finally{pending=false}
      const now=new Date(Date.now()+8*3600000);
      const today=now.toISOString().slice(0,10);
      const minutes=now.getUTCHours()*60+now.getUTCMinutes();
      if(!abort.signal.aborted&&(!date||date===today)){
        const trading=(minutes>=570&&minutes<693)||(minutes>=780&&minutes<905);
        timer=window.setTimeout(check,trading?20000:60000);
      }
    }
    void check();
    document.addEventListener('visibilitychange',check);
    return ()=>{abort.abort();window.clearTimeout(timer);document.removeEventListener('visibilitychange',check)};
  },[symbol,mode,attempt,date]);
  useLayoutEffect(()=>{
    if(!series||!host.current)return;
    setIndex(-1);
    const styles=getComputedStyle(host.current);
    const color=(key:string)=>styles.getPropertyValue('--'+key).trim();
    const up=color('up'), down=color('down');
    const chart=createChart(host.current,{autoSize:true,
      layout:{background:{type:ColorType.Solid,color:color('panel')},textColor:color('muted')},
      grid:{vertLines:{color:color('line')},horzLines:{color:color('line')}},
      timeScale:{timeVisible:true,secondsVisible:false,tickMarkFormatter:clock},localization:{timeFormatter:clock}});
    const bars=series.bars.map(r=>({...r,time:Date.parse(r.date.replace(' ','T')+':00+08:00')/1000 as UTCTimestamp}));
    if(mode==='intraday')chart.addSeries(LineSeries,{color:dark?'#63b4ff':'#1567cf',lineWidth:2}).setData(bars.map(b=>({time:b.time,value:b.close})));
    else chart.addSeries(CandlestickSeries,{upColor:up,downColor:down,wickUpColor:up,wickDownColor:down,borderVisible:false}).setData(bars);
    chart.priceScale('right').applyOptions({scaleMargins:{top:.1,bottom:.3}});
    const hist=chart.addSeries(HistogramSeries,{priceScaleId:'vol',priceFormat:{type:'volume'},priceLineVisible:false,lastValueVisible:false});
    hist.priceScale().applyOptions({scaleMargins:{top:.78,bottom:0}});
    hist.setData(bars.map(b=>({time:b.time,value:b.volumeLots,color:b.close>=b.open?up:down})));
    chart.subscribeCrosshairMove(p=>setIndex(bars.findIndex(b=>b.time===p.time)));
    chart.timeScale().fitContent();
    return ()=>chart.remove();
  },[series,dark,reverse,mode]);
  if(error&&!series)return <div className="tc-empty tc-missing" role="alert">Tushare · {date||'默认交易日'} · UNAVAILABLE · {error}<button onClick={()=>retry(n=>n+1)}>重试</button></div>;
  if(!series)return <div className="tc-empty" role="status">Tushare · 正在读取 {symbol} · {modeLabel(mode)}…</div>;
  const issues=series.missing.length?[`缺 ${series.missing.length} 分钟 · 仅展示完整分组`]:[];
  const b=series.bars.at(index)??series.bars.at(-1)!;
  return <>
    {error&&<div className="tc-warning" role="alert">STALE · {error} · 保留上次分钟数据</div>}
    <div className="tr-minute">{series.tradeDate} · {series.source==='Tushare rt_min'?'当日已闭合 · 截至 '+series.bars.at(-1)?.date.slice(11):'历史回看'} · {series.source} · {series.delivery==='cache'?'服务缓存':series.delivery==='shared'?'共享请求':'本次请求'} · 采集 {localTime(series.syncedAt)} · 响应 {elapsed} ms → {series.coveredMinutes}/{series.expectedMinutes} 分钟 → {series.bars.length} 根</div>
    <div className="tc-tools tc-ohlc"><b>{b.date}</b>开 {b.open}　高 {b.high}　低 {b.low}　收 {b.close}　量 {b.volumeLots.toLocaleString('zh-CN')} 手</div>
    <div className="tc-chart" aria-label="分钟量价图" ref={host}/>
    <div className="tc-tools tc-status"><strong>{series.tradeDate}</strong>不复权 · 北京时间 · 仅闭合分组 · 排除 {series.excluded} 行
      {series.missing.length>0&&<b title={series.missing.join(' ')}>缺 {series.missing.length} 分钟，缺口未补齐</b>}
      {series.partialMinutes>0&&<span>未闭合 {series.partialMinutes} 分钟不计入</span>}</div>
    {series.bars.length>=2 ? <PathPanel label={modeLabel(mode)+' · '+series.tradeDate.slice(5)} r={readPricePath(series.bars,!issues.length)} issues={issues}>
      <div className="tr-context">{series.source} · 已闭合 {series.coveredMinutes}/{series.expectedMinutes} 分钟 · 排除 {series.excluded} 行 · 不复权 · 日内量能未校正时段差异。</div>
    </PathPanel> : <div className="tc-warning">已闭合 K 线不足两根，暂不判断</div>}
  </>;
}
