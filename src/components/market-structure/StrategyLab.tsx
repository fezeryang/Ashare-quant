import {useEffect,useRef,useState} from 'react';
import {Download,Play,RefreshCw,Square,X} from 'lucide-react';
import {labRules,type LabConfig,type LabResult} from '../../core/strategyLab';
import {LabChart} from './LabChart';
import {LabDetails} from './LabDetails';
import {pct,color,time} from './StrategyCharts';
import './lab.css';

type Status={days:string[];busy:boolean;phase:string;stopping:boolean;total:number;latest?:string;goal:number;done:number;
  failures:string[];missing:string[];benchmark:number};
const api='/api/strategy/';
async function fetchLab<T>(path:string,body?:unknown,signal?:AbortSignal){
  const res=await fetch(api+path,{cache:'no-store',signal,...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const payload=await res.json();
  if(!res.ok)throw Error(payload.error||'读取失败');
  return payload as T;
}
function download(result:LabResult){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(result)],{type:'application/json'}));
  link.download='独立回测-'+result.calendar.at(-1)+'-'+result.fingerprint.slice(0,8)+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
}
function LabResults({result,open}:{result:LabResult;open:(s:string)=>void}){
  const [range,view]=useState(0),[active,choose]=useState(0),[index,setIndex]=useState(-1);
  const curves=result.ranges[range].curves,curve=curves[active];
  const idx=index===-1?curve.points.length-1:index;
  const rule=labRules[active],cfg=result.config;
  const start=curve.points[0].date,end=curve.points.at(-1)!.date;
  return <>
    <div className="lab-row lab-section">
      {result.ranges.map((r,i)=><button key={r.name} aria-pressed={range===i} onClick={()=>{view(i);setIndex(-1)}}>{r.name}</button>)}
      <small>{start} 至 {end} · {curve.points.length} 日 · 持有 {cfg.hold} 日 · 买入 {cfg.cost} / 卖出 {cfg.cost+cfg.sellExtra} 基点</small>
      <span className="lab-flex"/><button title="导出全部策略、每日样本和参数" onClick={()=>download(result)}><Download size={15}/>导出 JSON</button>
    </div>
    <div className="lab-grid">
      <div>
        <h2>独立策略对照</h2>
        <div className="lab-rank"><div><span>规则</span><span>净收益</span><span>最大回撤</span><span>平仓</span></div>
          {curves.map((c,i)=><button key={c.id} aria-pressed={i===active} onClick={()=>choose(i)}>
            <span><small>{c.id}</small>{labRules[i].name}</span>
            <b style={{color:color(c.net)}}>{c.opened?pct(c.net):'未入场'}</b><span>{pct(c.drawdown)}</span><span>{c.closed}</span>
          </button>)}
        </div>
        <p>{rule.filter}</p>
        <div className="lab-counts"><span>信号日 <b>{curve.signalDays}</b></span><span>空白日 <b>{curve.quietDays}</b></span>
          <span>盈利平仓 <b>{curve.positive} / {curve.closed}</b></span><span>放弃或延后 <b>{curve.blocked}</b></span>
          <span>期末持有 <b>{curve.remaining}</b></span><span>成本 / 初始净值 <b>{curve.cost.toFixed(2)}%</b></span>
        </div>
      </div>
      <div>
        <div className="lab-row"><h2>{rule.name}</h2>
          <small>沪深 300 {pct(curve.benchmark)}　超额 {curve.benchmark==null?'未核验':(curve.net-curve.benchmark).toFixed(2)+' 个百分点'}</small>
        </div>
        <LabChart key={range} curve={curve} index={idx} select={setIndex}/>
      </div>
    </div>
    {curve.incomplete>0&&<p role="alert" className="st-warn">{curve.incomplete} 日持仓缺价，沿用上次估值，收益和回撤仅供排查。</p>}
    <LabDetails key={curve.id+range} curve={curve} index={idx} select={setIndex} open={open}/>
    <details><summary>数据与假设 · {result.version} · {result.fingerprint.slice(0,12)}</summary>
      <p>交易日 {result.calendar[0]} 至 {result.calendar.at(-1)}，前 10 日预热。Tushare daily、stk_limit、index_daily。当前目录 {result.directory} 股，有存续和行业回填偏差。最近采集 {time(result.received)}，运行 {time(result.at)}。</p>
      <p>近 11 个交易日连续有价、成交额至少 1 亿元，剔除当日收盘封板和缺限价证券。按排序值、成交额、证券代码依次选前五，收盘固定名单，次日开盘各最多投入期初资产的 20%，独立账户起算。开盘涨停放弃买入，跌停顺延卖出。期末持仓按收盘估值。</p>
      <p>可分割研究份额，按每日昨收衔接价格变化。单边基点含佣金与滑点，另计卖出成本。未模拟逐笔排队、整手、最低费用及真实分红到账。基准从首次可入场日开盘持有。后段独立起算，沿用历史热身数据，未完成前瞻验证。</p>
      <p>SHA-256　{result.fingerprint}</p>
    </details>
  </>;
}

export function StrategyLab({open}:{open:(s:string)=>void}){
  const [status,update]=useState<Status>();
  const [config,set]=useState<LabConfig>({hold:3,cost:8,sellExtra:5,window:130});
  const [error,warn]=useState('');
  const [running,busy]=useState(false);
  const [result,show]=useState<LabResult>();
  const pending=useRef<AbortController|undefined>(undefined);
  const [revision,revise]=useState(0);
  const [posting,post]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    let timer=0;
    async function load(){
      try{
        const s=await fetchLab<Status>('history',undefined,controller.signal);
        if(controller.signal.aborted)return;
        update(s);if(s.busy)timer=window.setTimeout(load,3500);
      }catch{if(!controller.signal.aborted)warn('历史状态读取失败')}
    }
    void load();return ()=>{controller.abort();clearTimeout(timer)};
  },[revision]);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function sync(stop=false){
    post(true);warn('');
    try{update(await fetchLab<Status>('history',stop?{action:'stop'}:{sessions:config.window}));revise(n=>n+1)}
    catch(e){warn(e instanceof Error?e.message:'同步失败')}
    finally{post(false)}
  }
  async function simulate(){
    const controller=new AbortController();pending.current=controller;
    busy(true);warn('');
    try{
      const r=await fetchLab<LabResult>('run',config,AbortSignal.any([controller.signal,AbortSignal.timeout(95000)]));
      if(!controller.signal.aborted)show(r);
    }catch(e){warn(controller.signal.aborted?'已取消计算':e instanceof Error?e.message:'回测失败')}
    finally{busy(false);pending.current=undefined}
  }
  const dirty=result&&Object.keys(config).some(k=>config[k as keyof LabConfig]!==result.config[k as keyof LabConfig]);
  const available=status?.days.length??0;
  return <section className="lab" aria-label="独立回测">
    <form className="lab-row" onSubmit={e=>{e.preventDefault();void simulate()}}>
      <label>历史<select disabled={running} value={config.window} onChange={e=>set({...config,window:+e.target.value as LabConfig['window']})}>
        {[60,130,260].map(x=><option value={x} key={x}>{x} 日</option>)}</select></label>
      <label>持有<select disabled={running} value={config.hold} onChange={e=>set({...config,hold:+e.target.value as LabConfig['hold']})}>
        {[1,3,5].map(x=><option value={x} key={x}>{x} 日</option>)}</select></label>
      <label>单边成本<input type="number" min="0" max="100" step="0.1" required disabled={running} value={config.cost} onChange={e=>set({...config,cost:+e.target.value})}/>基点</label>
      <label>卖出另计<input type="number" min="0" max="100" step="0.1" required disabled={running} value={config.sellExtra} onChange={e=>set({...config,sellExtra:+e.target.value})}/>基点</label>
      <span className="lab-flex"/>
      {running?<button type="button" onClick={()=>pending.current?.abort()}><X size={14}/>中止计算</button>:
        <button type="submit" className="st-primary" disabled={available<30}><Play size={14}/>运行五组回测</button>}
    </form>
    <div className="lab-row lab-status" role="status">
      {status?<><span>截至 {status.latest??'待核'} · 连续 {available} 日 · 累计 {status.total} 日</span>
        {status.busy?<><progress max={status.goal} value={status.done}/><small>{status.phase} · {status.done}/{status.goal}</small>
          <button disabled={posting||status.stopping} onClick={()=>void sync(true)}><Square size={12}/>{status.stopping?'正在中止':'中止补取'}</button></>:
          <button disabled={posting||available>=config.window} onClick={()=>void sync()}><RefreshCw size={14}/>补取历史</button>}
        {available<config.window&&<small>{available<30?'至少需 30 日':'按已有连续交易日计算'}</small>}
      </>:<span>读取截面…</span>}
      <button aria-label="刷新历史状态" title="刷新历史状态" onClick={()=>{warn('');revise(n=>n+1)}}><RefreshCw size={14}/></button>
      <small className="lab-flex">当前目录回溯 · 公告风险未核 · 研究试算</small>
    </div>
    {!!status?.failures.length&&<details className="st-warn"><summary>缺失 {status.failures.length} 日</summary>{status.failures.map(x=><p key={x}>{x}</p>)}</details>}
    {error&&<p className="st-warn" role="alert">{error}</p>}
    {running&&<p role="status">逐日计算五组独立持仓和沪深 300 基准…</p>}
    {dirty&&<p className="st-warn">参数已更改，当前仍为上次结果。</p>}
    {result?<LabResults key={result.at} result={result} open={open}/>:<div className="lab-rules">
      <h2>收盘信号与选股条件</h2>
      {labRules.map(r=><div key={r.id}><small>{r.id}</small><strong>{r.name}</strong><span>{r.filter}</span></div>)}
      <p>前 10 个交易日用于预热。收盘选出最多五只，次日开盘试算，受限时保留现金或持仓。每个时间段以空仓开始。</p>
    </div>}
  </section>;
}
