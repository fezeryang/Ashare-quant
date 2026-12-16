import {useLayoutEffect,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,ZoomIn,ZoomOut,Scan} from 'lucide-react';
import {type LabCurve,type LabPoint} from '../../core/strategyLab';
import {pct} from './StrategyCharts';

export function LabChart({curve,index,select}:{curve:LabCurve;index:number;select:(i:number)=>void}){
  const el=useRef<HTMLDivElement>(null);
  const [w,resize]=useState(720),[windowSize,setSize]=useState(0),[hover,preview]=useState(-1);
  const [drawdown,setDrawdown]=useState(false);
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>resize(Math.max(310,entry.contentRect.width)));
    observer.observe(el.current!);return ()=>observer.disconnect();
  },[]);
  const n=curve.points.length;
  const count=windowSize?Math.min(windowSize,n):n;
  const start=Math.max(0,Math.min(n-count,index-Math.floor(count/2)));
  const points=curve.points.slice(start,start+count);
  const idx=hover>=start&&hover<start+count?hover:index,point=curve.points[idx];
  const x=(i:number)=>64+(i-start)*(w-101)/(count-1);
  const value=(p:LabPoint)=>drawdown?p.drawdown:(p.nav-1)*100;
  const bench=(p:LabPoint)=>p.benchmark==null?null:(p.benchmark-1)*100;
  const ys=points.flatMap(p=>drawdown?[p.drawdown]:[value(p),bench(p)??0]);
  const min=Math.min(...ys,0),max=Math.max(...ys,0);
  const pad=Math.max(.1,(max-min)/12);
  const y=(v:number)=>17+193*(max+pad-v)/(max-min+2*pad);
  const line=(f:(v:LabPoint)=>number|null)=>points.map((p,i)=>f(p)==null?'':(i>0&&f(points[i-1])!=null?'L':'M')+x(i+start)+','+y(f(p)!)).join(' ');
  function cursor(clientX:number){
    const local=clientX-(el.current?.getBoundingClientRect().left??0);
    return start+Math.min(count-1,Math.max(0,Math.round((local-64)/(w-101)*(count-1))));
  }
  const jump=(i:number)=>{preview(-1);select(Math.max(0,Math.min(n-1,i)))};
  const sections=Math.max(2,Math.min(count-1,Math.floor((w-75)/100)));
  return <div className="lab-chart">
    <div className="lab-row">
      <button aria-pressed={!drawdown} onClick={()=>setDrawdown(false)}>累计收益</button>
      <button aria-pressed={drawdown} onClick={()=>setDrawdown(true)}>回撤</button>
      <span className="lab-flex"/>
      <button aria-label="放大区间" title="放大区间" disabled={count<=12} onClick={()=>setSize(Math.max(12,Math.round(count/2)))}><ZoomIn size={15}/></button>
      <button aria-label="缩小区间" title="缩小区间" disabled={count===n} onClick={()=>setSize(count*2)}><ZoomOut size={15}/></button>
      <button aria-label="完整区间" title="完整区间" onClick={()=>setSize(0)}><Scan size={15}/></button>
    </div>
    <div className="lab-legend"><time>{point.date}</time><b>{drawdown?'回撤':'策略'} {pct(value(point))}</b>
      {!drawdown&&<span>沪深 300　{pct(bench(point))}</span>}<small>当日 {pct(point.daily)}　持有 {point.positions.length} 只</small>
    </div>
    <div ref={el} className="lab-plot" tabIndex={0} role="slider" aria-label="回测曲线日期" aria-valuemin={0} aria-valuemax={n-1} aria-valuenow={index} aria-valuetext={curve.points[index].date}
      onKeyDown={e=>{
        const move=({ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:n-1,PageUp:index-10,PageDown:index+10} as Record<string,number>)[e.key];
        if(move!=null){e.preventDefault();jump(move)}
      }}
      onMouseMove={e=>preview(cursor(e.clientX))} onMouseLeave={()=>preview(-1)}
      onClick={e=>jump(cursor(e.clientX))}>
      <svg width="100%" height="240" viewBox={'0 0 '+w+' 240'} aria-hidden="true">
        {[0,1,2,3,4].map(i=>{
          const v=min-pad+(max-min+pad*2)*i/4;
          return <g key={i}><path d={'M64 '+y(v)+'H'+(w-37)} stroke="var(--line)"/>
            <text x={55} y={y(v)+4} textAnchor="end">{v.toFixed(1)}%</text></g>;
        })}
        {Array.from({length:sections+1},(_,i)=>{
          const j=start+Math.round(i*(count-1)/sections);
          return <text key={i} x={x(j)} y={234} textAnchor="middle">{curve.points[j].date.slice(5)}</text>;
        })}
        <path d={'M64 '+y(0)+'H'+(w-37)} stroke="var(--muted)" opacity=".55"/>
        {points.map((p,i)=>p.stale.length>0&&<rect key={i} x={x(i+start)-2} width="4" y="17" height="193" fill="var(--warning)" opacity=".45"/>)}
        {!drawdown&&<path d={line(bench)} stroke="var(--lab-bench)" fill="none" strokeWidth={1.8} strokeDasharray="5 3"/>}
        <path d={line(value)} stroke="var(--accent)" fill="none" strokeWidth={2.2} strokeLinejoin="round"/>
        <path d={'M'+x(index)+' 17V210'} stroke="var(--accent)" opacity={hover>=0?.35:.85} strokeDasharray="3 3"/>
        {hover>=0&&<path d={'M'+x(idx)+' 17V210'} stroke="var(--muted)"/>}
        <circle cx={x(idx)} cy={y(value(point))} r={4} fill="var(--accent)" stroke="var(--panel)"/>
        {!drawdown&&point.benchmark!=null&&<circle cx={x(idx)} cy={y(bench(point)!)} r={3.5} fill="var(--lab-bench)" stroke="var(--panel)"/>}
      </svg>
    </div>
    <div className="lab-row lab-scrub">
      <button disabled={!index} title="上一交易日" aria-label="上一交易日" onClick={()=>jump(index-1)}><ChevronLeft size={15}/></button>
      <input type="range" aria-label="选中交易日" min={0} max={n-1} value={index} onChange={e=>jump(+e.target.value)}/>
      <button disabled={index===n-1} title="下一交易日" aria-label="下一交易日" onClick={()=>jump(index+1)}><ChevronRight size={15}/></button>
      <select aria-label="回测交易日" value={index} onChange={e=>jump(+e.target.value)}>{curve.points.map((p,i)=><option key={p.date} value={i}>{p.date}</option>)}</select>
    </div>
  </div>;
}
