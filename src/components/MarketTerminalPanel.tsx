import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {useAfterClose} from './MarketFeedStatus';
import {
  BookmarkPlus, GitCompareArrows, PanelLeft, PanelRight, RefreshCw, Sparkles, Star, Trash2, X,
} from 'lucide-react';
import type {
  MarketTerminalBundle, TerminalStep, NormalizedCompareSeries, StockFullDiagnosisSnapshot, TerminalResearchContext,
  TerminalWorkspacePreset, Timeframe, WatchlistInstrument,
} from '../domain/types';
import { tryNormalizeAShareSymbol } from '../core/ashareRules';
import { authorizationDenied, lastCompletedSession, quoteStatus, selectBars, validateBundle, validateComparison, type TerminalRange, type TerminalView } from '../core/terminalChart';
import { StockPredictiveCockpit } from './terminal/StockPredictiveCockpit';
import { TerminalAudit } from './terminal/TerminalAudit';
import { TerminalChart, percent, tone } from './terminal/TerminalChart';
import {useLiveQuote} from './useLiveMarket';
import { Directory, TerminalDetails, localTime, number, request } from './terminal/TerminalSides';
import './terminal/terminal.css';
import {assessWindow, streamTerminal,type ClosingBoard} from '../core/marketReading';
import {SourceTrace, PathPanel, Evidence} from './terminal/MarketReading';
import {StockImpactPanel} from './StockImpact';
import {MinuteChart,modeLabel,modes} from './MinuteChart';

type Props = Partial<TerminalView> & {
  darkMode: boolean;
  closingBoard?:ClosingBoard;
  minute?:string;
  minuteDate?:string;
  onMinuteDate?:(date?:string)=>void;
  onMinute?:(v:string)=>void;
  sessionLabel?: string;
  requestedSymbol?: string;
  requestNonce?: number;
  tushareConfigured?: boolean;
  onSymbolChange?: (symbol: string) => void;
  onEvidence?:(hash:string)=>void;
  onDisclosure?:(id:string)=>void;
  onScanSelect?:(symbol:string,range?:TerminalRange)=>void;
  onNavigateToIntelligence?: (context: TerminalResearchContext) => void;
  onNavigateToStockForecast?: (symbol: string) => void;
  onNavigateToMarketSector?: (sector?: string) => void;
  onNavigateToQuant?: (symbol: string) => void;
  reverseColors?:boolean;
  watchlist?:string[];
  onToggleWatch?:(symbol:string)=>void;
  onViewChange?:(view:TerminalView)=>void;
  onOpenAI?:(ctx:TerminalResearchContext & {range?:TerminalRange},analysis?:ReturnType<typeof assessWindow>)=>void;
};
const panels = {chart:'行情', impact:'个股影响', diagnosis:'个股诊断', replay:'快照回放', scanner:'异动扫描'};
const frames = {day:'日线',week:'周线',month:'月线'};
const noComparison:NormalizedCompareSeries[] = [];

const errorText = (e:unknown) => e instanceof Error ? e.message : '暂时无法读取数据';

export function MarketTerminalPanel(props:Props) {
  const {
    darkMode,requestedSymbol:symbol='600519.SH',onSymbolChange,onToggleWatch,watchlist,
    onNavigateToMarketSector,onNavigateToStockForecast,onNavigateToQuant,
  } = props;
  const minute = modes.includes(props.minute??'') ? props.minute : undefined;
  const root = useRef<HTMLDivElement>(null);
  const [localView,setLocalView] = useState<TerminalView>({timeframe:'day',adjustment:'QFQ'});
  const {timeframe,adjustment,range} = props.onViewChange ? {
    timeframe:props.timeframe ?? 'day', adjustment:props.adjustment ?? 'QFQ', range:props.range,
  } : localView;
  const changeView = props.onViewChange ?? setLocalView;
  const [sub,setSub] = useState<keyof typeof panels>('chart');
  const [board,setBoard] = useState('ALL');
  const [listWidth,setListWidth] = useState(245);
  const [layout,setLayout] = useState<'wide'|'compact'|'narrow'>('wide');
  const [listOpen,setList] = useState(true);
  const [detailOpen,setDetails] = useState(true);
  const [listOverlay,setListOverlay] = useState(false);
  const [detailOverlay,setDetailOverlay] = useState(false);
  const narrow = layout==='narrow';
  const list = narrow ? listOverlay : listOpen;
  const details = layout==='wide' ? detailOpen : detailOverlay;
  const [widget,setWidget] = useState<'compare'|'save'|null>(null);
  const [input,setInput] = useState('');
  const [extra,setExtra] = useState<string[]>([]);
  const [compare,setCompare] = useState<{key:string; data:NormalizedCompareSeries[];error?:string}>();
  const [indicators,setIndicators] = useState({ma5:true,ma20:true,ma60:false,boll:false});
  const [workspaces,setWorkspaces] = useState<TerminalWorkspacePreset[]>([]);
  const [notice,setNotice] = useState('');
  const [refresh,setRefresh] = useState(0);
  useEffect(()=>{
    // Recheck the exchange calendar at the Shanghai close, including after sleep.
    const cutoff=()=>Math.floor((Date.now()-7*3600000)/86400000);
    let seen=cutoff();
    function check(){
      if(document.hidden || seen===cutoff())return;
      seen=cutoff();setRefresh(n=>n+1);
    }
    const timer=window.setInterval(check,30000);
    document.addEventListener('visibilitychange',check);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',check)};
  },[]);
  const [expanded,setExpanded] = useState<{key:string; limit:480|1200}>();
  const [response,setResponse] = useState<{key:string; data?:MarketTerminalBundle; error?:string}>();
  const cache = useRef(new Map<string,MarketTerminalBundle>());
  const [trace,setTrace] = useState<{key:string;steps:TerminalStep[]}>();
  const [pending,setPending] = useState(false);
  const [slow,setSlow] = useState(false);
  const presetSymbol = useRef('');
  const [diagnosis,setDiagnosis] = useState<StockFullDiagnosisSnapshot | null>(null);
  const [diagnosing,setDiagnosing] = useState(false);
  const [diagnosisRun,setDiagnosisRun] = useState('');
  const key = [symbol,timeframe,adjustment].join(':');
  const bundle = response?.key===key ? response.data ?? null : cache.current.get(key) ?? null;
  const error = response?.key===key ? response.error : undefined;
  const loading = pending || key!==response?.key;
  const actual = bundle?.adjustment ?? adjustment;
  useAfterClose(bundle?.calendar?.lastClose,loading,()=>setRefresh(n=>n+1));
  // Closing data can be published after the session ends. Recheck until today's bar arrives.
  useEffect(()=>{
    const check=()=>{
      const now=new Date(Date.now()+8*3600000);
      const minute=now.getUTCHours()*60+now.getUTCMinutes();
      if(!document.hidden&&!loading&&minute>=902&&minute<=990&&now.getUTCDay()%6!==0&&
         bundle?.bars.at(-1)?.date!==now.toISOString().slice(0,10))setRefresh(n=>n+1);
    };
    const timer=window.setInterval(check,300000);
    return ()=>window.clearInterval(timer);
  },[bundle,loading]);
  const live=useLiveQuote(symbol,refresh);
  const snap=live.quote??live.closing??bundle?.snapshot;
  const name = snap?.name || bundle?.instrument?.name;
  const watched = watchlist?.includes(symbol) ?? bundle?.instrument?.inWatchlist ?? false;
  const requestedHistory=expanded?.key===key?expanded.limit:undefined;
  const historyLimit=requestedHistory??((bundle?.bars.length??0)>480?1200:
    (bundle?.bars.length??0)>120 || (range && (!bundle || range.from < (bundle.bars[0]?.date??range.from)))?480:120);
  const history=historyLimit>120;
  const compareKey = [key,bundle?.syncedAt,...extra].join(':');
  const comparing = extra.length>0;

  useLayoutEffect(() => {
    const host = root.current!;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setLayout(width<760?'narrow':width<1110?'compact':'wide');
    });
    observer.observe(host);
    return ()=>observer.disconnect();
  },[]);

  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams({symbol,timeframe,adjustment,limit:String(historyLimit)});
    setPending(true);
    setSlow(false);
    const timer = window.setTimeout(()=>setSlow(true),4000);
    setNotice('');
    setTrace({key,steps:[]});
    const signal = AbortSignal.any([abort.signal,AbortSignal.timeout(150000)]);
    streamTerminal(params,signal,step=>{
      if(!signal.aborted)setTrace(prev=>({key,steps:[...(prev?.steps??[]).filter(t=>t.id!==step.id),step]}));
    })
      .then(data => validateBundle(data,symbol,timeframe))
      .then(data => {
        if (abort.signal.aborted) return;
        if (!data.bars.length) {
          const reason = [data.failoverReason,data.trace?.find(t=>t.id==='bars')?.detail].join(' ');
          if (authorizationDenied(reason)) throw new Error('Tushare 未授权');
          if (cache.current.has(key)) throw new Error('未返回有效 K 线');
        } else {
          cache.current.delete(key);
          cache.current.set(key,data);
          if (cache.current.size>8) cache.current.delete(cache.current.keys().next().value!);
        }
        if (historyLimit!==120) setExpanded({key,limit:historyLimit});
        setResponse({key,data});
        if(data.trace)setTrace({key,steps:data.trace});
        if (history && data.bars.length>0 && data.bars.length<=120) setNotice('数据源未提供更早记录');
      })
      .catch(e=>{
        if (abort.signal.aborted) return;
        const message = signal.aborted ? '行情请求超时' : errorText(e);
        if (authorizationDenied(message)) cache.current.delete(key);
        setResponse({key,data:cache.current.get(key),error:message});
      })
      .finally(()=>{window.clearTimeout(timer);if(!abort.signal.aborted)setPending(false)});
    return ()=>{window.clearTimeout(timer);abort.abort()};
  },[key,historyLimit,refresh]);

  useEffect(() => {
    if (!bundle?.bars.length || !comparing || loading || error) return;
    const abort = new AbortController();
    const symbols = [symbol,...extra];
    const query = new URLSearchParams({symbols:symbols.join(','),timeframe,adjustment:actual});
    request<{series:NormalizedCompareSeries[]}>('/api/terminal/compare?'+query,{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(150000)])})
      .then(data=>validateComparison(data.series,symbols,actual))
      .then(data=>{if(!abort.signal.aborted)setCompare({key:compareKey,data})})
      .catch(e=>{if(!abort.signal.aborted)setCompare({key:compareKey,data:[],error:errorText(e)})});
    return ()=>abort.abort();
  },[compareKey,loading,error]);

  useLayoutEffect(() => {
    setDiagnosis(null);
    if (sub!=='diagnosis' || loading) return;
    const abort = new AbortController();
    setDiagnosing(true);
    request<{diagnosis:StockFullDiagnosisSnapshot}>('/api/terminal/stock-diagnosis?symbol='+encodeURIComponent(symbol)+(diagnosisRun.startsWith(symbol)?'&sync=1':''),{signal:abort.signal})
      .then(data=>{ if(data.diagnosis.symbol!==symbol)throw Error('诊断标的不匹配');if(!abort.signal.aborted) setDiagnosis(data.diagnosis) })
      .catch(e=>{ if(!abort.signal.aborted) setNotice(errorText(e)) })
      .finally(()=>{ if(!abort.signal.aborted) setDiagnosing(false) });
    return ()=>abort.abort();
  },[symbol,sub,diagnosisRun,loading]);

  useLayoutEffect(()=>{
    setSub(current=>current==='impact'?current:'chart');
    if (presetSymbol.current!==symbol) setExtra([]);
    presetSymbol.current='';
    setWidget(null);
    setNotice('');
  },[symbol]);
  function select(next:string) {
    if (narrow) setListOverlay(false);
    setSub(current=>current==='impact'?current:'chart');
    if (next!==symbol) onSymbolChange?.(next);
  }
  async function toggle(item:Pick<WatchlistInstrument,'symbol'|'name'|'inWatchlist'>) {
    if (onToggleWatch) return onToggleWatch(item.symbol);
    try {
      await request('/api/terminal/watchlist',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({symbol:item.symbol,name:item.name,inWatchlist:!item.inWatchlist})});
      setRefresh(n=>n+1);
    } catch(e) {setNotice(errorText(e))}
  }
  async function preset(method:'POST'|'GET'|'DELETE',id='') {
    try {
      const data = await request<{workspaces:TerminalWorkspacePreset[]}>('/api/terminal/workspaces'+(id?'/'+encodeURIComponent(id):''),{
        method,headers:{'Content-Type':'application/json'},body:method==='POST'?JSON.stringify({
          name:input.trim() || (name || symbol)+' '+frames[timeframe],symbol,timeframe,adjustment:actual,boardFilter:board,compareSymbols:extra,indicators,
        }):undefined,
      });
      setWorkspaces(data.workspaces);
      if (method==='POST') setInput('');
    } catch(e) {setNotice(errorText(e))}
  }
  function open(mode:'compare'|'save') {
    setWidget(widget===mode?null:mode);
    setInput('');
    setNotice('');
    if(mode==='save') void preset('GET');
  }
  function saveOrCompare() {
    if(widget==='save') return void preset('POST');
    const next = tryNormalizeAShareSymbol(input);
    if(!next || next===symbol || extra.includes(next)) return setNotice('请输入其他有效的 A 股证券代码');
    setExtra([...extra,next]);
    setInput('');
    setNotice('');
  }
  function ai() {
    if(!analysis || blocked)return;
    (props.onOpenAI ?? props.onNavigateToIntelligence)?.({
      symbol,name,timeframe,adjustment:actual,range,dataTimestamp:analysis.metrics.to,
      lastPrice:analysis.metrics.close,changePct:analysis.metrics.changePct,peTtm:analysis.basic?.peTtm,pb:analysis.basic?.pb,
      turnoverRatePct:analysis.basic?.turnoverRatePct,barCount:analysis.metrics.count,
    },analysis);
  }
  function resize(width:number) {setListWidth(Math.max(220,Math.min(356,width)))}
  const quoteTime = localTime(snap?.eventTime);
  const session = (bundle?.calendar?.verified && bundle.calendar.lastClose) || lastCompletedSession();
  const lastBar = bundle?.bars.at(-1);
  const denied = authorizationDenied(error) || props.tushareConfigured===false;
  const quality = bundle && quoteStatus(bundle,session);
  const stale = !!bundle && (!!error || denied || quality?.stale);
  const quoteState = live.label ?? (live.closing&&!live.error?'收盘 · 非实时':live.error?(snap?'盘中不可用 · 收盘':'UNAVAILABLE'):live.pending?'核对报价…':loading ? (bundle?'缓存 · 更新中':'正在取数…') : denied ? '未授权 / 未配置'
    : stale ? 'STALE · 已过期' : snap ? (quality?.delayed?'收盘 · 非实时':'行情快照') : lastBar?'K 线收盘':'UNAVAILABLE');
  const showBars = bundle && bundle.bars.length>0;
  const validCompare = comparing && compare?.key===compareKey && !error;
  const staleCompare = validCompare && compare.data.some(s=>s.origin==='DELAYED' || s.points.at(-1)!.time<session);
  const {analysis,reason}=useMemo(()=>{
    if(!bundle || !showBars || minute || loading || error || denied)return {};
    try{return {analysis:assessWindow(bundle,{symbol,timeframe,adjustment,range},Date.now(),props.closingBoard)}}
    catch(e){return {reason:errorText(e)}}
  },[bundle,minute,loading,error,denied,symbol,timeframe,adjustment,range,props.closingBoard]);
  const blocked = comparing || sub!=='chart' || !analysis || analysis.issues.length>0 || !!minute || denied || stale || staleCompare || loading || !showBars || (range && !selectBars(bundle.bars,range)) || actual!==adjustment;
  const retry = ()=>setRefresh(n=>n+1);
  return <div className="tc-terminal" ref={root} style={{'--list-width':listWidth+'px'} as React.CSSProperties}
    data-list={list} data-details={details} data-chart={sub==='chart'}>
    <header className="tc-head tc-tools">
      <button aria-label={list?'收起证券列表':'展开证券列表'} title="证券列表" onClick={()=>{if(narrow){setListOverlay(!list);setDetailOverlay(false)}else setList(!list)}} aria-pressed={list}><PanelLeft size={17}/></button>
      <div><strong>{name || symbol}</strong><small>{name?symbol:'A 股'}</small></div>
      <button className="tc-star" aria-label={watched?'移出自选':'加入自选'} aria-pressed={watched} onClick={()=>toggle({symbol,name:name||symbol,inWatchlist:watched})}><Star size={16} fill={watched?'currentColor':'none'}/></button>
      <div className="tc-price" style={{color:tone(snap?.changePct)}}>{number(snap?.lastPrice ?? lastBar?.close)} {snap && <b>{percent(snap.changePct)}</b>}</div>
      <div className="tc-time" title={live.error||[snap?.source,'上海时间 · 行情源提供','接收 '+localTime(snap?.receivedTime)].join(' · ')} data-stale={!!live.error||(!live.quote&&(stale||denied))} role="status">Tushare · {quoteState}<small>{snap?quoteTime:lastBar?lastBar.date+' '+frames[timeframe]+'收盘':symbol}</small></div>
      <span className="tc-spacer"/>
      {Object.entries(panels).map(([id,label])=><button key={id} aria-pressed={sub===id} onClick={()=>setSub(id as keyof typeof panels)}>{label}</button>)}
      <button aria-label="刷新行情" title="刷新行情" disabled={loading} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={15} className={loading?'animate-spin':''}/></button>
      <button className="tc-ai" disabled={blocked} title={comparing?'请退出对比后研究单只证券':sub!=='chart'?'请返回行情图选择研究区间':minute?'分钟线仅供回看，区间研究请切回日、周或月线':blocked?'请先确认行情、复权与区间有效':'使用当前行情研判'} onClick={ai}><Sparkles size={14}/>AI 研判</button>
      <button aria-label={details?'收起行情详情':'展开行情详情'} title="行情详情" onClick={()=>{if(layout==='wide')setDetails(!details);else{setDetailOverlay(!details);setListOverlay(false)}}} aria-pressed={details}><PanelRight size={17}/></button>
    </header>
    <div className="tc-body">
      <div className="tc-listwrap">
        <Directory live={live.error?undefined:live.quote} board={board} setBoard={setBoard} selected={symbol} watchlist={watchlist}
          onToggle={toggle} onSelect={select} syncedAt={response?.data?.syncedAt} tushare={props.tushareConfigured}/>
        <div className="tc-divider" role="separator" aria-orientation="vertical" aria-label="调整证券列表宽度" tabIndex={0}
          aria-valuemin={220} aria-valuemax={356} aria-valuenow={listWidth}
          onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)) resize(e.clientX-root.current!.getBoundingClientRect().left)}}
          onKeyDown={e=>{if(e.key==='ArrowLeft')resize(listWidth-12);if(e.key==='ArrowRight')resize(listWidth+12)}}/>
      </div>
      <section className="tc-center" aria-busy={loading} aria-label="行情与研究">
        {sub==='chart' && <div className="tc-tools tc-horizontal tc-periods">
          {Object.entries(frames).map(([id,label])=><button key={id} aria-pressed={!minute && timeframe===id} onClick={()=>{if(minute)props.onMinute?.('');if(timeframe!==id) changeView({timeframe:id as Timeframe,adjustment})}}>{label}</button>)}
          <select disabled={!!minute} aria-label="复权方式" value={minute?"NONE":adjustment} onChange={e=>changeView({timeframe,adjustment:e.target.value==='QFQ'?'QFQ':'NONE',range})}>
            <option value="QFQ">前复权</option><option value="NONE">不复权</option>
          </select>
          <select aria-label="分时与分钟周期" value={minute||''} onChange={e=>{setWidget(null);setExtra([]);props.onMinute?.(e.target.value)}}>
            <option value="">分时 / 分钟</option>{modes.map(v=><option key={v} value={v}>{modeLabel(v)}</option>)}
          </select>
          <span className="tc-spacer"/>
          <button disabled={!!minute} aria-pressed={widget==='compare'||comparing} onClick={()=>open('compare')}><GitCompareArrows size={14}/>对比</button>
          <button disabled={!!minute} aria-pressed={widget==='save'} onClick={()=>open('save')}><BookmarkPlus size={14}/>方案</button>
        </div>}
        {sub==='chart' && widget && <form className="tc-tools tc-widget" onSubmit={e=>{e.preventDefault();saveOrCompare()}}>
          <input aria-label={widget==='compare'?'对比代码':'方案名称'} placeholder={widget==='compare'?'输入对比代码':'输入方案名称'} value={input} onChange={e=>setInput(e.target.value)}/>
          <button disabled={widget==='compare'&&extra.length>=3}>{widget==='compare'?'添加':'保存方案'}</button>
          {widget==='save' && workspaces.map(ws=><span key={ws.id}>
            <button type="button" onClick={()=>{
              if(ws.symbol!==symbol) presetSymbol.current=ws.symbol;
              select(ws.symbol);setBoard(ws.boardFilter);setIndicators(ws.indicators);setExtra(ws.compareSymbols);
              changeView({timeframe:ws.timeframe,adjustment:ws.adjustment});setWidget(null);
            }}>{ws.name}</button>
            <button type="button" aria-label={'删除'+ws.name} onClick={()=>preset('DELETE',ws.id)}><Trash2 size={13}/></button>
          </span>)}
          <button type="button" aria-label="关闭工具" onClick={()=>setWidget(null)}><X size={14}/></button>
        </form>}
        {sub==='chart' && comparing && <div className="tc-tools tc-widget">
          {extra.map(item=><button key={item} onClick={()=>setExtra(extra.filter(q=>q!==item))}>{item}<X size={12}/></button>)}
          {validCompare ? compare.error || (staleCompare?'STALE · 延迟对比':'') : !loading && (!showBars || error) ? '对比不可用' : '对比取数中…'}
        </div>}
        {live.error&&<div role="alert" className="tc-warning">{live.quote?'STALE':'UNAVAILABLE'} · {live.error} · {live.quote?'保留上次报价':'历史行情仅供回看'}</div>}
        {sub==='chart' && !minute && <SourceTrace steps={trace?.key===key?trace.steps:[]} adjusted={adjustment==='QFQ'} loading={loading} error={error}/>}
        {(notice || (error && bundle) || actual!==adjustment || (showBars && (stale || (loading && slow)))) && <div className="tc-warning" role="alert">
          {stale && <span>STALE · {denied?'Tushare 未授权或未配置':error?'刷新失败，保留同标的历史':'行情已过期或来自缓存'} · 仅供回看</span>}
          {loading && slow && <span>正在读取 {history?'更早历史':'行情'}…</span>}
          {actual!==adjustment && <span>实际口径为{actual==='NONE'?'不复权':'前复权'}，与请求不符</span>}
          {notice}
          {notice && <button onClick={()=>setNotice('')}><X size={14}/></button>}
        </div>}
        {sub==='chart' ? minute ? <MinuteChart key={[symbol,minute,refresh,props.minuteDate].join(':')} date={props.minuteDate} onDate={props.onMinuteDate}
          lastClose={bundle?.calendar?.verified?bundle.calendar.lastClose:undefined} {...{symbol,mode:minute,dark:darkMode,reverse:props.reverseColors}}/> : showBars ? <TerminalChart key={key} live={live.error?undefined:live.quote} bundle={bundle} darkMode={darkMode} reverseColors={props.reverseColors}
          indicators={indicators} onIndicator={k=>setIndicators({...indicators,[k]:!indicators[k]})}
          comparison={validCompare?compare.data:noComparison} range={range}
          onRange={next=>changeView({timeframe,adjustment,range:next})}
          onHistory={!history && !loading ? ()=>setExpanded({key,limit:480}) : undefined}/>
          : <div className="tc-empty tc-missing" role="status">
              <strong>{symbol} · {frames[timeframe]} · {adjustment==='NONE'?'不复权':'前复权'}</strong>
              {loading ? <span>正在读取 Tushare {history?'历史数据':'行情'}…{slow && ' 可切换证券或周期'}</span> : <>
                <span>{denied?'Tushare 未授权或未配置，请检查数据源权限':'Tushare · UNAVAILABLE · '+(error || '暂无可核验 K 线')}</span>
                <button onClick={retry}><RefreshCw size={14}/>重试</button>
              </>}
            </div>
          : <div className="tc-legacy">
            {sub==='impact'?<StockImpactPanel key={symbol} symbol={symbol} onEvidence={hash=>props.onEvidence?.(hash)} onChart={()=>setSub('chart')}/>:
             sub==='diagnosis' ? <StockPredictiveCockpit diagnosis={diagnosis} loading={diagnosing || loading} expectedDate={session}
              onRefresh={()=>setDiagnosisRun(symbol+Date.now())} onNavigateToStockForecast={onNavigateToStockForecast}
              onNavigateToQuant={onNavigateToQuant} onNavigateToMarketSector={onNavigateToMarketSector}/>
              : <TerminalAudit key={symbol} bundle={bundle} selectedSymbol={symbol} subView={sub} onSelect={(id,window)=>{
                setExtra([]);setWidget(null);setSub('chart');
                if(props.onScanSelect)props.onScanSelect(id,window);
                else {select(id);props.onMinute?.('');changeView({timeframe:'day',adjustment:'QFQ',range:window})}
                if(id===symbol && timeframe==='day' && adjustment==='QFQ')retry();
              }}/>}
          </div>}
        {sub==='chart' && !minute && !comparing && (analysis ? <PathPanel analysis={analysis} r={analysis.reading} issues={analysis.issues}
          label={(analysis.history?'历史 · ':'')+(range?'选区':'最近')+frames[timeframe]} onResearch={blocked?undefined:ai}
          onRange={(from,to)=>changeView({timeframe,adjustment,range:{from,to}})}>
          <Evidence analysis={analysis} bundle={bundle!} locate={(from,to)=>changeView({timeframe,adjustment,range:{from,to}})}/>
        </PathPanel> : reason && <div className="tc-warning">暂停判断 · {reason}</div>)}
      </section>
      {details && <div className="tc-right">
        <div className="tc-tools tc-links">
          <button onClick={()=>onNavigateToStockForecast?.(symbol)}>个股前瞻 ↗</button>
          <button onClick={()=>onNavigateToQuant?.(symbol)}>量化研究 ↗</button>
        </div>
        {bundle ? <TerminalDetails stale={!!live.error} live={live.quote} bundle={bundle} onDisclosure={props.onDisclosure} onSector={onNavigateToMarketSector}
          historyLimit={historyLimit} loading={loading} onRefresh={retry} onExpand={limit=>setExpanded({key,limit})}
          onEvent={!loading && !stale && !minute && !comparing && timeframe==='day' && actual===adjustment ? (from,to)=>{
            setSub('chart');setDetailOverlay(false);changeView({timeframe,adjustment,range:{from,to}});
          }:undefined}/> : <div className="tc-empty">{loading?'读取中…':'未获取详情'}</div>}
      </div>}
    </div>
  </div>;
}
