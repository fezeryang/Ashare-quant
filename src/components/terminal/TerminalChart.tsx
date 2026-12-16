import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries, ColorType, HistogramSeries, LineSeries, createChart, createSeriesMarkers,
  type IChartApi, type ISeriesApi, type SeriesMarker, type Time,
} from 'lightweight-charts';
import { CalendarRange, History, Maximize, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { MarketTerminalBundle, NormalizedCompareSeries, TerminalWorkspacePreset } from '../../domain/types';
import {shanghaiDay} from '../../core/dockResearch';
import { computeBollingerBands } from '../../core/marketTerminalMath';
import { compareRisk, rebaseComparison, comparisonRange, selectBars, terminalSma, type TerminalRange } from '../../core/terminalChart';

const palette = ['#4e9af9','#e69136','#a981ed','#11a38f'];
function dateString(time?: Time): string {
  if (!time) return '';
  if (typeof time === 'string') return time;
  if (typeof time === 'number') return new Date(time * 1000).toISOString().slice(0,10);
  return [time.year, String(time.month).padStart(2,'0'), String(time.day).padStart(2,'0')].join('-');
}
export function percent(n?: number | null) {
  return n == null || !Number.isFinite(n) ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + '%';
}
export function tone(n?: number | null) {
  return !n ? undefined : n > 0 ? 'var(--up)' : 'var(--down)';
}
export function compact(n?: number | null, suffix = '') {
  if (n == null || !Number.isFinite(n)) return '—';
  return (Math.abs(n) >= 1e8 ? (n / 1e8).toFixed(2) + '亿'
    : Math.abs(n) >= 1e4 ? (n / 1e4).toFixed(2) + '万' : n.toLocaleString('zh-CN')) + suffix;
}
type Indicators = TerminalWorkspacePreset['indicators'];
type Props = {
  bundle: MarketTerminalBundle;
  live?: MarketTerminalBundle['snapshot'];
  darkMode: boolean;
  reverseColors?: boolean;
  indicators: Indicators;
  onIndicator: (key: keyof Indicators) => void;
  comparison: NormalizedCompareSeries[];
  range?: TerminalRange;
  onRange: (range?: TerminalRange) => void;
  onHistory?: () => void;
};

export function TerminalChart({live,bundle,darkMode,reverseColors,indicators,onIndicator,comparison:rawComparison,range,onRange,onHistory}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const lines = useRef<{series:ISeriesApi<'Line'>; key:keyof Indicators}[]>([]);
  const { bars } = bundle;
  // Only the chart layer receives the open session. Selection, indicators and research use completed bars.
  const lastClosed=bars.at(-1);
  const preview=live&&live.symbol===bundle.symbol&&bundle.timeframe==='day'&&!rawComparison.length&&lastClosed&&
    live.eventTime.slice(0,10)>lastClosed.date&&live.openPrice&&live.highPrice&&live.lowPrice&&live.lastPrice&&live.volumeLots&&
    (bundle.adjustment==='NONE'||(live.prevClose&&Math.abs(live.prevClose-lastClosed.close)<0.005))
    ?{date:live.eventTime.slice(0,10),open:live.openPrice,high:live.highPrice,low:live.lowPrice,close:live.lastPrice,volumeLots:live.volumeLots}:undefined;
  const updateLive=useRef<((bar:NonNullable<typeof preview>)=>void)|null>(null);
  const [hover, setHover] = useState('');
  const [choosing,setChoosing] = useState(false);
  const [start,setStart] = useState('');
  const [visible,setVisible] = useState<TerminalRange>();
  const pointer = useRef<{x:number;y:number} | null>(null);
  const comparison=useMemo(()=>rebaseComparison(rawComparison,range),[rawComparison,range?.from,range?.to]);
  const risk=useMemo(()=>compareRisk(comparison,range),[comparison,range]);
  const comparing = comparison.length > 0;
  const dates = useMemo(()=>comparing ? comparison[0].points.map(p=>p.time) : bars.map(b=>b.date),[bars,comparison]);
  const selected = useMemo(()=>range && (comparing ? comparisonRange(comparison,range) : selectBars(bars,range)),[bars,comparison,range]);
  const viewport = useRef<TerminalRange | undefined>(undefined);
  const series = useMemo(() => {
    const boll = computeBollingerBands(bars,20,2);
    return [
      { key:'ma5', title:'MA5', color:darkMode ? '#e9b34e' : '#ab6709', points:terminalSma(bars,5) },
      { key:'ma20', title:'MA20', color:darkMode ? '#65abff' : '#2277ce', points:terminalSma(bars,20) },
      { key:'ma60', title:'MA60', color:darkMode?'#bf9dff':'#7946bd', points:terminalSma(bars,60) },
      ...(['upper','middle','lower'] as const).map((field) => ({key:'boll' as const,title:'BOLL',color:darkMode ? '#a4bccd' : '#517385',points:boll.map(p => ({ time:p.time,value:p[field] }))})),
    ] as const;
  },[bars,darkMode]);

  useLayoutEffect(() => {
    const host = container.current;
    if (!host || !bars.length) return;
    const read = (token: string) => getComputedStyle(host).getPropertyValue(token).trim();
    const up = read('--up'), down = read('--down');
    const borderColor = read('--line');
    const api = createChart(host,{
      autoSize:true,
      layout:{background:{type:ColorType.Solid,color:read('--panel')},textColor:read('--muted'),fontSize:11},
      grid:{vertLines:{color:borderColor,style:2},horzLines:{color:borderColor,style:2}},
      rightPriceScale:{borderColor,minimumWidth:64},
      timeScale:{borderColor,rightOffset:3,fixLeftEdge:true,fixRightEdge:true,minBarSpacing:0.4},
      crosshair:{mode:0},
      localization:{locale:'zh-CN', dateFormat:'yyyy-MM-dd'},
    });
    setHover('');
    setChoosing(false);
    setStart('');
    chart.current = api;
    lines.current = [];
    if (comparing) {
      comparison.forEach((s,i) => {
        const line = api.addSeries(LineSeries,{ color:palette[i], lineWidth:2,
          priceFormat:{type:'custom',minMove:0.01,formatter:percent},priceLineVisible:false });
        line.setData(s.points.map(({time,value}) => ({time,value})));
      });
    } else {
      const candles = api.addSeries(CandlestickSeries,{
        upColor:up, downColor:down, wickUpColor:up, wickDownColor:down, borderVisible:false,
      });
      candles.priceScale().applyOptions({scaleMargins:{ top:0.09,bottom:0.27 }});
      candles.setData(bars.map(({date,open,high,low,close}) => ({ time:date,open,high,low,close })));
      const volume = api.addSeries(HistogramSeries,{ priceFormat:{type:'volume'},priceScaleId:'volume',lastValueVisible:false,priceLineVisible:false });
      volume.priceScale().applyOptions({scaleMargins:{top:0.8,bottom:0.01}});
      volume.setData(bars.map(b => ({time:b.date,value:b.volumeLots,color:b.close >= b.open ? up : down})));
      updateLive.current=bar=>{
        const {date:time,open,high,low,close,volumeLots}=bar;
        candles.update({time,open,high,low,close});
        volume.update({time,value:volumeLots,color:close>=open?up:down});
      };
      lines.current = series.map(({key,color,points}) => {
        const line = api.addSeries(LineSeries,{
          color,lineWidth:1,lineStyle:key === 'boll' ? 2 : 0,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,
        });
        line.setData(points);
        return {key,series:line};
      });
      if (bundle.timeframe === 'day') {
        const dates = new Set(bundle.announcements.map(ann => shanghaiDay(ann.disclosedTime)));
        const markers: SeriesMarker<Time>[] = bars.filter(b => dates.has(b.date)).map(b => ({
          time:b.date,position:'aboveBar',shape:'circle',color:'#478ddd',size:0.55,
        }));
        createSeriesMarkers(candles,markers);
      }
    }
    api.subscribeCrosshairMove(({time}) => setHover(dateString(time)));
    api.timeScale().subscribeVisibleTimeRangeChange((r) => {
      if (!r || chart.current !== api) return;
      const to=dateString(r.to);
      const next = {from:dateString(r.from),to:to>dates.at(-1)!?dates.at(-1)!:to};
      viewport.current = next;
      setVisible(next);
    });
    return () => {
      chart.current = null;
      updateLive.current=null;
      lines.current = [];
      api.remove();
    };
  }, [bundle,series,comparison,reverseColors,preview?.date]);
  useLayoutEffect(()=>{
    if(preview)updateLive.current?.(preview);
  },[bundle,series,comparison,reverseColors,live]);
  useLayoutEffect(() => {
    lines.current.forEach(({key,series:line}) => line.applyOptions({visible:indicators[key]}));
  },[bundle,series,comparison,reverseColors,indicators]);

  // Handle selection on the plot itself. The library suppresses consecutive
  // distant clicks within its double-click window. Ignore pans and axis drags.
  function pick(event: React.PointerEvent<HTMLDivElement>) {
    const down = pointer.current;
    pointer.current = null;
    const axis = chart.current?.timeScale();
    if (!axis || !choosing || !down || Math.hypot(event.clientX-down.x,event.clientY-down.y)>5) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX-box.left;
    if (x<0 || x>=axis.width() || event.clientY-box.top>=box.height-axis.height()) return;
    const date = dateString(axis.coordinateToTime(x) ?? undefined);
    if (!date || start===date || !dates.includes(date)) return;
    if (!start) { setStart(date); return; }
    const [from,to] = [start,date].sort();
    setChoosing(false);
    setStart('');
    onRange({from,to});
  }

  function reset() {
    const api = chart.current;
    if (!api) return;
    api.priceScale('right').applyOptions({autoScale:true});
    api.timeScale().setVisibleLogicalRange({from:Math.max(0,dates.length-96),to:dates.length-1+(preview?1:0)});
  }
  const previous = useRef({dates,comparing,range});
  useLayoutEffect(() => {
    const api = chart.current;
    if (!api) return;
    const old = previous.current;
    previous.current = {dates,comparing,range};
    const sameRange = old.range?.from===range?.from && old.range?.to===range?.to;
    const shown = viewport.current;
    const axis = api.timeScale();
    if (sameRange && comparing===old.comparing && shown && dates.includes(shown.from) && dates.includes(shown.to)) {
      // Reveal the newly fetched history, but preserve a manual zoom on refresh or theme changes.
      if(!range&&preview&&shown.to===dates.at(-1))axis.setVisibleRange({...shown,to:preview.date});
      else if (!range && dates[0]<old.dates[0]) axis.fitContent();
      else axis.setVisibleRange(shown);
    } else if (range && selected) axis.setVisibleRange(range);
    else reset();
  },[bundle,series,comparison,reverseColors,range?.from,range?.to,preview?.date]);

  function zoom(scale:number) {
    const axis = chart.current?.timeScale();
    const shown = axis?.getVisibleLogicalRange();
    if (!shown || !axis) return;
    const count = Math.min(dates.length,Math.max(3,Math.round((shown.to-shown.from+1)*scale)));
    const to = Math.min(dates.length-1+(preview?1:0),Math.max(count-1,shown.to));
    axis.setVisibleLogicalRange({from:to-count+1,to});
  }
  function chooseRecent(count:number) {
    const from = dates[Math.max(0,dates.length-count)];
    const to = dates[dates.length-1];
    if (from && from !== to) {
      chart.current?.timeScale().setVisibleRange({from,to});
      onRange({from,to});
    }
    setChoosing(false);
    setStart('');
  }

  const focusDate = hover || selected?.to || preview?.date || dates.at(-1);
  const cursor = preview&&focusDate===preview.date?preview:bars.find(b => b.date === focusDate) ?? bars.at(-1);
  const forming=!!preview&&cursor===preview;
  const indicatorDate=forming?lastClosed?.date:cursor?.date;
  const last = bars.at(-1)!;
  const disclose = bundle.timeframe==='day' && bundle.announcements.some(a=>dates.includes(shanghaiDay(a.disclosedTime)));
  const bollValues = series.slice(3).map(s=>s.points.find(p=>p.time===indicatorDate)?.value.toFixed(2) ?? '—');
  const cursorColor = cursor ? tone(cursor.close - cursor.open) : undefined;
  return <>
    <div className="tc-horizontal tc-ohlc" data-testid="terminal-ohlc">
      {comparing ? <>
        <span>基日 {comparison[0].baseDate}</span><b>{focusDate}</b>
        {comparison.map((item,i) => <b key={item.symbol} style={{color:palette[i]}}>{item.name} {percent(item.points.find(p=>p.time===focusDate)?.value)}</b>)}
      </> : cursor && <>
        <b>{!hover && selected && '选区末日 '}{cursor.date}{forming?' 盘中 · '+live?.eventTime.slice(11,19):''}</b>
        {(['open','high','low','close'] as const).map((key,i) => <span key={key}>{(forming?'开高低现':'开高低收')[i]} <b style={{color:cursorColor}}>{cursor[key].toFixed(2)}</b></span>)}
        <span>量 <b>{compact(cursor.volumeLots,'手')}</b></span>
      </>}
    </div>
    {!comparing && <div className="tc-horizontal tc-indicators">
      {series.slice(0,4).map(({key,color,title,points}) => <button type="button" key={key}
        disabled={!points.length} title={!points.length ? `历史不足，至少需要 ${key==='boll'?20:key.slice(2)} 根` : title}
        aria-pressed={!!points.length && indicators[key]} onClick={()=>onIndicator(key)}
        style={{color:indicators[key]?color:undefined}}>
        {title}{key==='boll'?'(20,2)':''}{!points.length?' 样本不足':indicators[key] && key!=='boll'?' '+(points.find(p => p.time===indicatorDate)?.value.toFixed(2) ?? '—'):''}
      </button>)}
      {indicators.boll && series[3].points.length>0 && <span className="tc-bands">上 {bollValues[0]} · 中 {bollValues[1]} · 下 {bollValues[2]}</span>}
      {preview&&<span>盘中柱仅展示 · 指标和选区截至 {lastClosed?.date}</span>}
      {disclose && <span title="仅以公告自然披露日标记，不代表开盘前已知">● 披露日</span>}
    </div>}
    <div className="tc-chart" data-choosing={choosing}
      onPointerDownCapture={e=>{pointer.current=choosing && e.isPrimary && e.button===0 ? {x:e.clientX,y:e.clientY} : null}}
      onPointerCancel={()=>{pointer.current=null}} onPointerUpCapture={pick} ref={container} data-testid="terminal-chart" role="img" aria-label={bundle.symbol + (comparing?'归一化收益对比图':'价格与成交量 K 线图')} />
    <div className="tc-horizontal tc-tools tc-ranges">
      <button disabled={dates.length<2} aria-pressed={choosing} onClick={()=>{setChoosing(!choosing);setStart('')}}><CalendarRange size={14}/>{choosing?'取消':'选区间'}</button>
      {[20,60,120].map(count => <button key={count} disabled={dates.length<count} aria-pressed={selected?.count===count && selected?.to===dates.at(-1)} onClick={()=>chooseRecent(count)}>{count} 根</button>)}
      <button disabled={dates.length<2} title="显示全部并选择区间" onClick={()=>chooseRecent(Infinity)}><Maximize size={13}/>全部</button>
      {onHistory && !comparing && <button onClick={onHistory}><History size={14}/>更早历史</button>}
      <span className="tc-spacer" />
      <button aria-label="放大图表" onClick={()=>zoom(0.72)}><ZoomIn size={15}/></button>
      <button aria-label="缩小图表" onClick={()=>zoom(1.4)}><ZoomOut size={15}/></button>
      <button title="恢复视图" onClick={()=>{setChoosing(false);setStart('');onRange(undefined);reset()}}><RotateCcw size={14}/>恢复</button>
    </div>
    <div className="tc-horizontal tc-status" role="status">
      {choosing ? <strong>{start ? start + ' 已选，请点另一根 K 线' : '在图中依次点选区间起点与终点'}</strong> :
        selected ? <><strong>{selected.from} 至 {selected.to}</strong><span>{selected.count} 根</span>{'returns' in selected ? selected.returns.map((item,i)=><b key={item.symbol} style={{color:palette[i]}}>{item.name} {percent(item.change)}</b>) : <><span>首尾收盘 <b style={{color:tone(selected.change)}}>{percent(selected.change)}</b></span><span>高 {selected.high.toFixed(2)} · 低 {selected.low.toFixed(2)}</span></>}</> :
        range ? <strong>所选区间内数据不足</strong> :
        <>{visible && <span>{visible.from} 至 {visible.to}</span>}<span>{comparing?'共同交易日':'已载入'} {dates.length} 根</span></>}
      <span className="tc-origin" title={comparing?comparison.map(s=>s.source).join(' / '):last.source}>Tushare · 已收盘至 {dates.at(-1)}</span>
      {visible && visible.from !== visible.to && <button onClick={()=>{setChoosing(false);setStart('');onRange(visible)}}>选取可视区间</button>}
    </div>
    {comparing && risk && <section className="tr-compare" aria-label="共同交易日对比">
      <header>共同交易日 · {risk.count} 根　{risk.from} → {risk.to}　相对 {risk.rows[0].name}（百分点）</header>
      <table><thead><tr><th>证券</th><th>收盘涨跌</th><th>最大回撤</th><th>相对差值</th></tr></thead>
        <tbody>{risk.rows.map((row,i)=><tr key={row.symbol}>
          <th><i style={{background:palette[i]}}/>{row.name}</th>
          <td style={{color:tone(row.change)}}>{percent(row.change)}</td><td>{percent(row.drawdown)}</td>
          <td style={{color:tone(row.spread)}}>{i===0?'基准':(row.spread>0?'+':'')+row.spread.toFixed(2)}</td>
        </tr>)}</tbody></table>
    </section>}
  </>;
}

