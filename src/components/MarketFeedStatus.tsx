import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {ChevronDown} from 'lucide-react';
import {useLiveQuote} from './useLiveMarket';
import './market-feed.css';

const statusText = {
  LIVE:'盘中', PARTIAL:'部分行情', STALE:'行情过期', UNAVAILABLE:'行情不可用', CLOSED:'休市', BREAK:'午休',
};
type FeedStatus = {
  state:keyof typeof statusText;
  session:{day:string;phase:string;active:boolean;quiet:boolean};
  latest:string|null; oldest:string|null; receivedAt:string|null;
  valid:number; total:number; indices:number; expectedIndices:number;
  medianLag?:number|null; p95Lag?:number|null; lagSeconds:number|null; seq:number; intervalMs:number;
  sources?:Record<'rt_k'|'rt_idx_k',{medianLag:number|null;p95Lag:number|null;requestMs?:number;receivedAt?:string}>;
  error?:string; indexError?:string; maintenanceError?:string; closeDay?:string;
  maintenance?:Array<{task:string;day:string;at:string;rows:number;status:string}>;
};
type FeedState = {status?:FeedStatus; offline?:boolean};
const Feed = createContext<FeedState>({});
const CloseDay=createContext<string|undefined>(undefined);
const DirectoryScope=createContext('');
export const useDirectoryScope=()=>useContext(DirectoryScope);

// Reload once when the backend has published a newer verified close. Don't replace in-progress work.
export function useAfterClose(day:string|undefined,busy:boolean,read:()=>void){
  const close=useContext(CloseDay),requested=useRef('');
  useEffect(()=>{
    if(!close||busy||!day||day===close||day>close&&day!=='UNAVAILABLE'||requested.current===close)return;
    requested.current=close;
    read();
  },[close,busy,day,read]);
}
export const useMarketFeed = () => useContext(Feed);

export function MarketFeedProvider({children}:{children:ReactNode}) {
  const [state,setState] = useState<FeedState>({});
  useEffect(()=>{
    let active:AbortController|undefined;
    const read=async()=>{
      if(document.hidden||active)return;
      const controller=active=new AbortController();
      try{
        const res=await fetch('/api/market/feed/status',{cache:'no-store',
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4500)])});
        if(!res.ok)throw Error();
        const next:FeedStatus=await res.json();
        if(!next?.session || !Object.hasOwn(statusText,next.state))throw Error();
        if(!controller.signal.aborted)setState({status:next});
      }catch{
        if(!controller.signal.aborted)setState({offline:true});
      }finally{if(active===controller)active=undefined}
    };
    const resume=()=>{
      active?.abort();active=undefined;
      if(!document.hidden){setState({});void read()}
    };
    void read();
    const timer=window.setInterval(read,5000);
    document.addEventListener('visibilitychange',resume);
    return ()=>{active?.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',resume)};
  },[]);
  const s=state.status;
  const scope=s?.state==='CLOSED'?'close/'+s.session.day+'/'+s.closeDay:s?.session.active?'live/'+s.session.day:'';
  return <Feed.Provider value={state}>
    <CloseDay.Provider value={s?.closeDay}>
      <DirectoryScope.Provider value={scope}>{children}</DirectoryScope.Provider>
    </CloseDay.Provider>
  </Feed.Provider>;
}

const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export function quoteStamp(iso?:string|null){
  if(!iso||!Number.isFinite(Date.parse(iso)))return '—';
  return iso.length===10?iso+' 收盘':local.format(new Date(iso));
}
const clock=(iso?:string|null)=>iso?quoteStamp(iso).slice(-8):'—';
const percentiles=(source?:{medianLag?:number|null;p95Lag?:number|null})=>
  source?.medianLag==null||source.p95Lag==null?'—':source.medianLag+' 秒 / '+source.p95Lag+' 秒';
const duration=(ms?:number)=>ms==null?'—':(ms/1000).toFixed(2)+' 秒';

export function MarketFeedStatus(){
  const {status:s,offline}=useMarketFeed();
  const [open,toggle]=useState(false);
  const root=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!open)return;
    const outside=(e:Event)=>{if(!root.current?.contains(e.target as Node))toggle(false)};
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){toggle(false);button.current?.focus()}};
    document.addEventListener('keydown',close);
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    return ()=>{
      document.removeEventListener('keydown',close);
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
    };
  },[open]);
  const name=offline?'行情断连':s?statusText[s.state]:'核对行情';
  const errors=offline?['本机行情服务未响应，正在重试。']:[s?.error,s?.indexError,s?.maintenanceError].filter(Boolean);
  const warning=errors.length>0||s&&['PARTIAL','STALE','UNAVAILABLE'].includes(s.state);
  const trading=s?.session.active;
  const daily=s?.maintenance?.find(m=>m.task==='daily');
  const directory=s?.maintenance?.find(m=>m.task==='stock_basic');
  return <div className="mf-status" ref={root} data-warning={!!warning} data-state={s?.state}>
    <button type="button" ref={button} aria-controls="mf-detail" aria-expanded={open} onClick={()=>toggle(!open)}
      title="后台行情 · 查看源时间、覆盖和延迟" aria-label={'后台行情 · '+name}>
      <i/>{name}{trading&&s.latest&&<time>{clock(s.latest)}</time>}<ChevronDown size={13}/>
    </button>
    {open&&<section id="mf-detail" aria-label="后台行情详情">
      <header><b>后台行情</b><span>{s?s.session.phase+' · '+s.state:name}</span></header>
      {s&&<>
        <dl>
          <dt>行情源</dt><dd>Tushare · {trading?'rt_k / rt_idx_k':'daily / stock_basic'}</dd>
          <dt>上海日期</dt><dd>{s.session.day}</dd>
          {trading&&<>
            <dt>有效个股</dt><dd>{s.valid.toLocaleString('zh-CN')} / {s.total.toLocaleString('zh-CN')}</dd>
            <dt>有效指数</dt><dd>{s.indices} / {s.expectedIndices}</dd>
            <dt>{s.valid?'个股源时间':'上次个股源时间'}</dt><dd>{s.latest?s.oldest?clock(s.oldest)+' – '+clock(s.latest):clock(s.latest):'—'}</dd>
            <dt>个股延迟 P50 / P95</dt><dd>{percentiles(s)}</dd>
            <dt>指数延迟 P50 / P95</dt><dd>{percentiles(s.sources?.rt_idx_k)}</dd>
            <dt>请求耗时 股 / 指</dt><dd>{duration(s.sources?.rt_k.requestMs)} / {duration(s.sources?.rt_idx_k.requestMs)}</dd>
            <dt>最新个股延迟</dt><dd>{!s.valid||s.lagSeconds==null?'—':s.lagSeconds+' 秒'}</dd>
          </>}
          {!trading&&s.latest&&<><dt>末笔源时间</dt><dd>{quoteStamp(s.latest)}</dd></>}
          {!trading&&daily&&<>
            <dt>收盘覆盖</dt><dd>{daily.rows.toLocaleString('zh-CN')} / {directory?.rows.toLocaleString('zh-CN')??'—'}</dd>
            <dt>收盘核验</dt><dd>{quoteStamp(daily.at)} · {daily.status}</dd>
          </>}
          {trading&&<><dt>接收时间 股 / 指</dt><dd>{clock(s.sources?.rt_k.receivedAt)} / {clock(s.sources?.rt_idx_k.receivedAt)}</dd></>}
          <dt>收盘截面</dt><dd>{s.closeDay||'—'}</dd>
          {trading&&<><dt>后台批次</dt><dd>#{s.seq}{!s.session.quiet&&s.intervalMs>0?' · 目标每 '+s.intervalMs/1000+' 秒':''}</dd></>}
        </dl>
        <p>{trading?'各证券报价时间可能不同。过期或缺失报价不参与实时估值。':'休市期间暂停盘中采集，历史研究使用注明日期的收盘数据。'}</p>
      </>}
      {errors.map((message,i)=><p key={i} role="alert">{message}</p>)}
    </section>}
  </div>;
}

// Keep a moving quote separate from the immutable prices in a saved analysis.
export function CurrentQuote({symbol}:{symbol:string}){
  const {quote,label,error,pending}=useLiveQuote(symbol);
  if(error)return <span className="mf-quote" data-warning="true">盘中报价 UNAVAILABLE · {error}</span>;
  if(!quote)return pending?<span className="mf-quote">核对报价…</span>:null;
  return <span className="mf-quote" title={quote.source+' · '+quoteStamp(quote.eventTime)}>
    {label} <b>¥{quote.lastPrice.toFixed(2)}</b>
    <b style={{color:quote.changePct>0?'var(--up)':quote.changePct<0?'var(--down)':undefined}}>
      {quote.changePct>0?'+':''}{quote.changePct.toFixed(2)}%
    </b> · {clock(quote.eventTime)}
  </span>;
}
