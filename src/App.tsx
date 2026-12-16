import {Component,type ReactNode,lazy,Suspense,useState,useRef,useEffect,useLayoutEffect,useCallback} from 'react';
import {LayoutDashboard,CandlestickChart,Radio,ScanSearch,ChartSpline,BriefcaseBusiness,History,Settings2,Star,LockKeyhole} from 'lucide-react';
import {MarketFeedProvider,useAfterClose} from './components/MarketFeedStatus';
import {WorkstationShell} from './components/WorkstationShell';
import type {assessWindow} from './core/marketReading';
import {ResearchDock} from './components/ResearchDock';
import {MarketBoard,type Go} from './components/MarketBoard';
import {StockSearchBar} from './components/StockSearchBar';
import type {SystemStatusPayload} from './components/OverviewPanel';
import type {MarketSectorSubTab} from './components/MarketSectorPanel';
import type {HubSubTab} from './components/IntelligenceHubPanel';
import type {MarketSectorStructureSnapshot,WatchlistInstrument,IntelligenceEvent} from './domain/types';
import {parseWorkspace,workspaceURL,updateWorkspace,type Space,type WorkspaceContext} from './core/workspace';
const StockImpactPanel=lazy(()=>import('./components/StockImpact').then(m=>({default:m.StockImpactPanel})));
const IntelligenceRadar=lazy(()=>import('./components/IntelligenceRadar').then(m=>({default:m.IntelligenceRadar})));
const EventResearch=lazy(()=>import('./components/EventResearch').then(m=>({default:m.EventResearch})));
const Discovery=lazy(()=>import('./components/Discovery').then(m=>({default:m.Discovery})));
const Forecast=lazy(()=>import('./components/ForecastLedger').then(m=>({default:m.ForecastLedger})));
const Terminal=lazy(()=>import('./components/MarketTerminalPanel').then(m=>({default:m.MarketTerminalPanel})));
const Strategy=lazy(()=>import('./components/MarketSectorPanel').then(m=>({default:m.MarketSectorPanel})));
const Intel=lazy(()=>import('./components/IntelligenceHubPanel').then(m=>({default:m.IntelligenceHubPanel})));
const Quant=lazy(()=>import('./components/QuantValuationPanel').then(m=>({default:m.QuantValuationPanel})));
const Portfolio=lazy(()=>import('./components/PortfolioLedgerPanel').then(m=>({default:m.PortfolioLedgerPanel})));
const Probe=lazy(()=>import('./components/MarketProbePanel').then(m=>({default:m.MarketProbePanel})));
const Risk=lazy(()=>import('./components/RiskSandboxPanel').then(m=>({default:m.RiskSandboxPanel})));
export type WorkspaceTab='overview'|'terminal'|'market-structure'|'intelligence'|'quant'|'ledger'|'probe'|'risk-sandbox';
const spaces=[
  {id:'market',label:'市场指挥台',icon:LayoutDashboard},
  {id:'terminal',label:'行情终端',icon:CandlestickChart},
  {id:'intel',label:'前瞻情报',icon:Radio},
  {id:'strategy',label:'机会策略',icon:ScanSearch},
  {id:'quant',label:'量化建模',icon:ChartSpline},
  {id:'ledger',label:'组合管理',icon:BriefcaseBusiness},
  {id:'review',label:'预测复盘',icon:History},
  {id:'settings',label:'系统设置',icon:Settings2}
] as const;
async function json(path:string,init?:RequestInit){
  const res=await fetch('/api/'+path,init);
  if(!res.ok)throw Error('请求失败 HTTP '+res.status);
  return res.json();
}
const ForecastReview=lazy(()=>import('./components/ForecastReview').then(m=>({default:m.ForecastReview})));
class WorkspaceBoundary extends Component<{children: ReactNode}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  render(){
    if(!this.state.failed)return this.props.children;
    return <div className="v4-inset"><section className="v4-slab" role="alert"><h1>工作区载入失败</h1>
      <p>请检查本机服务和网络连接，当前研究位置已保留。</p>
      <button className="v4-cta" onClick={()=>location.reload()}>重新载入</button></section></div>;
  }
}
function useWorkspace(){
  const [ctx,setCtx]=useState(()=>parseWorkspace(location.search||localStorage.getItem('v4.workspace')||''));
  const current=useRef(ctx),scroll=useRef(new Map<string,number>()),restore=useRef(0);
  const remember=()=>scroll.current.set(workspaceURL(current.current),document.querySelector('.v4-main')?.scrollTop??0);
  const go:Go=useCallback((patch,replace=false)=>{
    const next=updateWorkspace(current.current,patch);
    const url=workspaceURL(next);
    if(url===workspaceURL(current.current))return;
    remember();
    restore.current=next.space===current.current.space?document.querySelector('.v4-main')?.scrollTop??0:scroll.current.get(url)??0;
    history[replace?'replaceState':'pushState'](null,'',url);
    current.current=next;setCtx(next);
  },[]);
  useLayoutEffect(()=>{
    const url=workspaceURL(ctx);
    localStorage.setItem('v4.workspace',url);
    if(location.search!==url)history.replaceState(null,'',url);
    document.querySelector('.v4-main')?.scrollTo(0,restore.current);
  },[ctx]);
  useEffect(()=>{
    const pop=()=>{remember();const next=parseWorkspace(location.search);
      restore.current=scroll.current.get(workspaceURL(next))??0;current.current=next;setCtx(next)};
    addEventListener('popstate',pop);return ()=>removeEventListener('popstate',pop);
  },[]);
  return {ctx,go};
}
export default function App(){
  return <MarketFeedProvider><Workspace/></MarketFeedProvider>;
}
function Workspace(){
  const {ctx,go}=useWorkspace();
  const [light,setLight]=useState(localStorage.getItem('v4.theme')==='light');
  const [reverse,setReverse]=useState(localStorage.getItem('v4.reverse')==='1');
  const [ai,setAI]=useState(false),[prompt,setPrompt]=useState<{key:string;text:string;chart?:import('./domain/types').ChartInput}>();
  const [status,setStatus]=useState<SystemStatusPayload>();
  const [snapshot,setSnapshot]=useState<MarketSectorStructureSnapshot>();
  const [events,setEvents]=useState<IntelligenceEvent[]|null>([]);
  const [watch,setWatch]=useState<WatchlistInstrument[]>([]);
  const [busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [stamp,setStamp]=useState<{key:string;at:string}>();
  const {symbol,space,sector,timeframe,adjustment,range,view,portfolio}=ctx;
  const watchIds=watch.map(w=>w.symbol),watched=watchIds.includes(symbol), configured=!!status?.deepseekConfigured;
  const minute=space==='terminal' && /^m-(intraday|1|5|15|30|60)$/.test(view)?view.slice(2):'';
  const timeKey=[symbol,timeframe,adjustment,range?.from,range?.to,portfolio].join('|');
  const [transfer,setTransfer]=useState<{id:string;key:string;analysis:ReturnType<typeof assessWindow>}>();
  const refreshStatus=()=>json('system/status').then(setStatus).catch(()=>setStatus(undefined));
  const loadWatch=()=>json('terminal/instruments?watchlistOnly=1').then(d=>setWatch(d.instruments)).catch(()=>setNotice('自选读取失败'));
  const toggling=useRef(new Set<string>());
  async function toggle(id:string){
    if(toggling.current.has(id))return;
    toggling.current.add(id);
    try{
      const active=watchIds.includes(id);
      await json('terminal/watchlist',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({symbol:id,inWatchlist:!active})});
      await loadWatch();setNotice(id+(active?' 已移出自选':' 已加入自选'));
    }catch{setNotice('未能保存自选，请检查服务连接')}finally{toggling.current.delete(id)}
  }
  async function load(sync=false){
    setBusy(true);setError('');
    try{
      const next=await json('market-structure/'+(sync?'sync':'snapshot'),sync?{method:'POST'}:undefined);
      if(sync && (next.snapshot.snapshotId===snapshot?.snapshotId || next.snapshot.dataScope!=='FULL_MARKET_TUSHARE')){
        setError('同步未取得新的完整行情，保留上次快照。请检查数据源与授权。');
        return;
      }
      setSnapshot(next.snapshot);
    }catch{setError('无法连接市场数据服务，已载入的数据仅供历史查阅。')}
    finally{setBusy(false)}
  }
  useLayoutEffect(()=>{
    document.documentElement.classList.toggle('dark',!light);
    localStorage.setItem('v4.theme',light?'light':'dark');localStorage.setItem('v4.reverse',reverse?'1':'0');
  },[light,reverse]);
  useAfterClose(snapshot?.tradeDate,busy,()=>{void load();void loadWatch();void refreshStatus()});
  useEffect(()=>{void load();void loadWatch();const timer=setInterval(refreshStatus,60000);return ()=>clearInterval(timer)},[]);
  useEffect(()=>{void refreshStatus();if(space==='market'){
    json('intelligence/events').then(d=>setEvents(d.events)).catch(()=>setEvents(null));
  }},[space]);
  useEffect(()=>{const handle=setTimeout(()=>setNotice(''),3000);return ()=>clearTimeout(handle)},[notice]);
  const terminal=(id:string)=>go({space:'terminal',symbol:id,sector:id===symbol?sector:''});
  const intel=(id:string,tab:HubSubTab='stock-forecast')=>go({space:'intel',symbol:id,view:tab});
  const select=(id:string)=>go({symbol:id,sector:''});
  const eventId=space==='intel'&&/^event-[a-f0-9]{64}$/.test(view)?view.slice(6):'';
  const inspectEvent=(hash:string)=>go({space:'intel',view:'event-'+hash});
  const tabs=(items:string[][])=><div className="v4-tabs">{items.map(([id,name])=>
    <button key={id} aria-pressed={(space==='intel'&&ctx.disclosure?'sources':eventId?'':view)===id} onClick={()=>go({view:id,disclosure:undefined})}>{name}</button>)}</div>;
  const deep=(text:string,chart?:import('./domain/types').ChartInput)=>{setAI(false);setPrompt({key:timeKey,text,chart});intel(symbol,'harness')};
  const hubViews=['short-term','stock-forecast','events','skills','factor-qa','harness','security'];
  const hub=<Intel key={timeKey} onTab={tab=>intel(symbol,tab)} portfolioId={portfolio} chart={view==='harness'&&prompt?.key===timeKey?prompt.chart:undefined} requestedSymbol={symbol} requestedSubTab={hubViews.includes(view)?view as HubSubTab:'events'}
    forecast={ctx.forecast} onForecast={forecast=>go({forecast},true)}
    requestedContext={view==='harness'&&prompt?.key===timeKey?prompt.text:null} onSelection={select} onNavigateToTerminal={terminal}/>;
  const strategyView=['market-movers','ai-diagnosis','sector-detail','themes','backtest'].includes(view)?view as MarketSectorSubTab:'overview';
  return <WorkstationShell active={space} spaces={spaces} onNavigate={id=>go({space:id as Space,view:''})}
    light={light} reverse={reverse} onTheme={()=>setLight(!light)} onReverse={()=>setReverse(!reverse)}
    search={<StockSearchBar compact clearOnSelect placeholder="搜索股票代码、名称或拼音" ariaLabel="全市场搜股" onWatchlistChanged={loadWatch} onSelectSymbol={(id,v)=>go({space:'terminal',symbol:id,sector:v?.industry??''})}/>}
    context={<><button onClick={()=>terminal(symbol)}>{symbol} · {minute?(minute==='intraday'?'分时':minute+' 分钟'):({day:'日',week:'周',month:'月'}[timeframe]+'线')}</button>
      <button title={watched?'移出自选':'加入自选'} onClick={()=>toggle(symbol)}><Star size={14} fill={watched?'currentColor':'none'}/></button>
      {sector&&<button onClick={()=>go({space:'market'})}>{sector}</button>}
      <button onClick={()=>go({space:'settings'})}><LockKeyhole size={12}/>{status?.killSwitch.active?'已急停':'实盘锁定'}</button></>}
    aiOpen={ai} onAI={()=>setAI(!ai)} ai={<ResearchDock transfer={space==='terminal' && !minute && transfer?.key===timeKey?transfer:undefined} ctx={{...ctx,asOf:space==='market'?snapshot?.tradeDate:!minute && stamp?.key===timeKey?stamp.at:undefined}}
      configured={configured} watched={watched} onToggleWatch={()=>toggle(symbol)} onTask={task=>go({task},true)} onDeep={deep}/>}>
    {notice&&<div role="status" className="v4-notice">{notice}</div>}
    <WorkspaceBoundary key={space}><Suspense fallback={<div className="v4-inset">正在载入工作区…</div>}>
    {space==='market'?<MarketBoard {...{ctx,go,snapshot,status,events,busy,error,watch,toggle}} openAI={()=>setAI(true)} refresh={()=>{void refreshStatus();void load(true)}}/>:
    space==='terminal'?<Terminal onEvidence={inspectEvent} closingBoard={error?undefined:snapshot} darkMode={!light} reverseColors={reverse} requestedSymbol={symbol}
      minute={minute} minuteDate={ctx.minuteDate} onMinuteDate={minuteDate=>go({minuteDate,task:''})} onMinute={v=>go({view:v?'m-'+v:'',range:undefined,task:''})} timeframe={timeframe} adjustment={adjustment} range={range} onViewChange={v=>go({...v,range:v.range})}
      onDisclosure={disclosure=>go({space:'intel',view:'',disclosure})}
      onScanSelect={(symbol,range)=>go({symbol,range,sector:'',view:'',task:'',timeframe:'day',adjustment:'QFQ'})}
      onSymbolChange={id=>go({symbol:id,sector:''})} watchlist={watchIds} onToggleWatch={toggle}
      sessionLabel={status?.marketSession?.phaseLabel} tushareConfigured={status?.tushareConfigured}
      onOpenAI={(v,analysis)=>{
        if(v.dataTimestamp)setStamp({key:timeKey,at:v.dataTimestamp});
        if(analysis){const id=crypto.randomUUID();setTransfer({key:timeKey,analysis,id});go({task:id},true)}
        setAI(true);
      }}
      onNavigateToIntelligence={v=>intel(v.symbol,'harness')} onNavigateToQuant={id=>go({space:'quant',symbol:id,view:'valuation'})}
      onNavigateToMarketSector={s=>go({space:'strategy',sector:s||sector,view:s||sector?'sector-detail':'overview'})}
      onNavigateToStockForecast={id=>intel(id)}/>:
    <div className="v4-inset"><div className="v4-legacy">
      {space==='intel'&&<>{tabs([['','情报发现'],['search','搜索与跟踪'],['impact','个股影响'],['sources','公告与检索'],['events','事件与证据'],['harness','深度研究'],['stock-forecast','个股情景']])}
        {view==='search'?<EventResearch key={symbol} symbol={symbol} go={go}/>:
        view==='impact'?<StockImpactPanel key={symbol} symbol={symbol} onEvidence={inspectEvent} onChart={()=>terminal(symbol)} onResearch={view=>intel(symbol,view)}/>:
        (!view||eventId)&&!ctx.disclosure?<IntelligenceRadar initialId={eventId} key={symbol+eventId} symbol={symbol} sector={sector} onTerminal={terminal}
          onSector={(sector,symbol)=>go({space:'strategy',view:'sector-detail',sector,symbol})}
          onSources={(disclosure)=>go({view:disclosure?'':'sources',disclosure})}/>:view&&view!=='sources'?hub:<Discovery disclosure={ctx.disclosure} {...{symbol,portfolio,go}}/>}</>}
      {space==='strategy'&&<Strategy requestedSector={sector} requestedSubTab={strategyView}
        deepseekConfigured={configured} navigate={(view,sector)=>go({view,sector})}
        actions={{open:terminal,watch:watchIds,toggle}}/>}
      {space==='quant'&&<Quant requestedSymbol={symbol} onSelection={select} requestNonce={view==='valuation'?1:0}
        onNavigateToTerminal={terminal} onNavigateToIntelligence={id=>intel(id)} onNavigateToMarketSector={()=>go({space:'strategy'})}/>}
      {space==='ledger'&&<>{tabs([['','组合账簿'],['risk','事前风控与急停']])}{view==='risk'?<Risk/>:<Portfolio key={portfolio} portfolioId={portfolio} onPortfolio={id=>go({portfolio:id})}/>}</>}
      {space==='review'&&<>{tabs([['','预测账簿'],['legacy','AI 情景复核']])}
        {view==='legacy'?<ForecastReview key={symbol} symbol={symbol} go={go}/>:<Forecast key={symbol+portfolio+sector} {...{symbol,portfolio,sector}} onTerminal={terminal}/>}</>}
      {space==='settings'&&<>{tabs([['','数据与模型'],['probe','接口诊断'],['skills','工具与技能'],['security','安全检查']])}
        {view==='probe'?<Probe/>:view==='skills'||view==='security'?hub:
          <div className="v4-slab"><h1>数据服务与模型</h1>
            {!status?<p>服务状态不可用</p>:<>
            <section><b>Tushare · {status.tushareConfigured?'已配置':'未配置在线凭据'}</b>
              <p>本地证券 {status.overviewMetrics.instrumentsCount} 条　·　日线 {status.overviewMetrics.dailyBarsCount} 条　·　自选 {watch.length} 只</p>
              <p>{snapshot?.coverageNote}</p>
              <p>研究用收盘快照 {snapshot?.tradeDate||'暂无'}　·　{snapshot?.syncedAt?new Date(snapshot.syncedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'尚未同步'}</p>
              <p className="v4-subtle">服务端环境变量 TUSHARE_TOKEN · HTTPS 中转 · 常规上限 {status.tushareStatus?.maxRequestsPerMinute??80} 次 / 分钟</p>
            </section>
            <section><b>DeepSeek · {configured?status.deepseekModel:'未配置'}</b><p>在服务端配置 DEEPSEEK_API_KEY 后重启。未配置时仍可计算区间、查公告和执行数据巡检。</p></section>
            <section><b>执行权限 · 实盘委托已锁定</b><p>{status.tradingAuthorization.reason}</p></section></>}
            <button className="v4-cta" onClick={refreshStatus}>刷新状态</button>
          </div>}
      </>}
    </div></div>}
    </Suspense></WorkspaceBoundary>
  </WorkstationShell>
}
