import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, RefreshCw, Search, Star } from 'lucide-react';
import type { MarketTerminalBundle, WatchlistInstrument } from '../../domain/types';
import {calculatePriceLimits} from '../../core/ashareRules';
import {useLiveMarket} from '../useLiveMarket';
import {useDirectoryScope} from '../MarketFeedStatus';
import {safeDisclosureLink,shanghaiDay} from '../../core/dockResearch';
import {EVENT_TYPE_LABELS} from '../../core/eventLabels';
import {disclosureWindow} from '../../core/marketReading';
import { authorizationDenied } from '../../core/terminalChart';
import { compact, percent, tone } from './TerminalChart';
import {HistoryCoverage,TerminalDepth,type HistoryControls} from './TerminalCoverage';

const boards = { ALL:'全市场', WATCHLIST:'自选', SH_MAIN:'沪主板', SZ_MAIN:'深主板', CHINEXT:'创业板', STAR:'科创板', BSE:'北交所' };
export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url,init);
  if (!response.ok) {
    const detail = await response.json().catch(()=>null);
    if ([401,403].includes(response.status) || authorizationDenied(detail?.error)) throw new Error('数据源未授权');
    throw new Error('请求失败 HTTP ' + response.status);
  }
  return response.json();
}

type DirectoryProps = {
  board:string;
  live?:MarketTerminalBundle['snapshot'];
  setBoard:(id:string)=>void;
  watchlist?:string[];
  onToggle:(item:WatchlistInstrument)=>void;
  selected:string;
  onSelect:(symbol:string)=>void;
  syncedAt?:string;
  tushare?:boolean;
};

export function Directory({ live,board,setBoard,watchlist,onToggle,selected,onSelect,syncedAt,tushare }:DirectoryProps) {
  const [items,setItems] = useState<WatchlistInstrument[]>([]);
  const [query,setQuery] = useState('');
  const [resultsFor,setResultsFor] = useState('');
  const [searching,setSearching] = useState(false);
  const [syncing,setSyncing] = useState(false);
  const [error,setError] = useState('');
  const [total,setTotal] = useState<number>();
  const [revision,setRevision] = useState(0);
  const q = query.trim();
  const key = watchlist?.join(',');
  const scope=useDirectoryScope();
  const closed=scope.startsWith('close/');
  const filter=scope+'|'+(q?'search:'+q:board);
  const results = filter===resultsFor ? items : [];
  const [offset,scroll]=useState(0);
  const start=Math.max(0,Math.min(offset,results.length-1)-5);
  const feed=useLiveMarket(closed?'':results.slice(start,start+50).map(i=>i.symbol).filter(id=>id!==selected).join(','));
  const prices=new Map(feed.error?[]:feed.packet?.quotes.map(q=>[q.symbol,q]));
  useEffect(() => {
    const abort = new AbortController();
    const suffix = board==='WATCHLIST' ? '?watchlistOnly=1' : '?board='+encodeURIComponent(board);
    const url = q ? '/api/terminal/search?limit=40&q='+encodeURIComponent(q) : '/api/terminal/instruments'+suffix;
    setSearching(true);
    setError('');
    const timer = setTimeout(() => {
      request<{instruments?:WatchlistInstrument[];results?:WatchlistInstrument[];totalCount?:number;totalCachedInstruments?:number}>(url,{signal:abort.signal})
        .then((data)=>{
          if (abort.signal.aborted) return;
          setResultsFor(filter);
          setItems(data.results ?? data.instruments ?? []);
          setTotal(data.totalCachedInstruments ?? data.totalCount);
        })
        .catch(()=>{if (!abort.signal.aborted) {setItems([]);setError('无法读取证券目录')} })
        .finally(()=>{if (!abort.signal.aborted) setSearching(false)});
    }, q ? 220 : 0);
    return () => {abort.abort();clearTimeout(timer)};
  },[q,board,syncedAt,key,revision,filter]);

  async function sync() {
    setSyncing(true);
    try {
      await request('/api/tushare/sync-directory',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({backgroundRetry:false})});
      setRevision(n=>n+1);
    } catch { setError('证券目录同步失败，请检查数据源') }
    finally { setSyncing(false) }
  }

  return <aside className="tc-list" aria-label="证券列表">
    <div className="tc-tools tc-filter">
      <button aria-pressed={board==='WATCHLIST'} onClick={()=>{setQuery('');setBoard('WATCHLIST')}}>自选</button>
      <button aria-pressed={board==='ALL'} onClick={()=>{setQuery('');setBoard('ALL')}}>全市场</button>
      <select aria-label="筛选板块" value={board==='ALL'||board==='WATCHLIST'?'':board} onChange={e=>{setQuery('');setBoard(e.target.value)}}>
        <option value="" disabled>板块</option>
        {Object.entries(boards).slice(2).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
    </div>
    <label className="tc-search"><Search size={14}/><input aria-label="列表搜索证券" type="search" value={query}
      placeholder="代码、名称、拼音" onChange={e=>setQuery(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter' && results[0] && !searching && !e.nativeEvent.isComposing) onSelect(results[0].symbol)}}/></label>
    <div className="tc-columns tc-small"><span>证券</span><span>{closed?'收盘价':'报价'}</span><span>涨跌幅</span></div>
    <div className="tc-scroll" onScroll={e=>scroll(Math.floor(e.currentTarget.scrollTop/(e.currentTarget.querySelector('.tc-row')?.clientHeight||43)/10)*10)} aria-busy={searching}>
      {(error || (!results.length && !searching && filter===resultsFor)) && <div className="tc-empty">{error || (board==='WATCHLIST' && !q?'点击星标加入自选':'未检索到证券')}</div>}
      {searching && !results.length && <div role="status" className="tc-empty">正在检索证券…</div>}
      {results.map(original => {
        const tick=closed?undefined:original.symbol===selected?live:prices.get(original.symbol);
        const item=tick?{...original,latestPrice:tick.lastPrice,changePct:tick.changePct,latestUpdatedAt:tick.eventTime}:closed?original:{...original,latestPrice:null,changePct:null,latestUpdatedAt:null};
        const watched = watchlist?.includes(item.symbol) ?? item.inWatchlist;
        return <div key={item.symbol} className="tc-row" data-active={selected===item.symbol}>
          <button className="tc-star" aria-label={(watched?'移出自选 ':'加入自选 ')+item.name} aria-pressed={watched} onClick={()=>onToggle(item)}>
            <Star size={13} fill={watched?'currentColor':'none'}/>
          </button>
          <button className="tc-columns" onClick={()=>onSelect(item.symbol)} aria-current={selected===item.symbol}
            title={item.name + (!item.latestUpdatedAt?' · 暂无有效报价':(tick?' · 盘中报价 ':' · 收盘报价 ') + (item.latestUpdatedAt.length===10?item.latestUpdatedAt:localTime(item.latestUpdatedAt)))}>
            <span><b>{item.name}</b><small>{item.symbol}</small></span>
            <span style={{color:tone(item.changePct)}}>{number(item.latestPrice)}</span>
            <span style={{color:tone(item.changePct)}}>{percent(item.changePct)}</span>
          </button>
        </div>;
      })}
    </div>
    <div className="tc-tools tc-listfoot">
      <span>{searching?'检索中…':(q?'全市场匹配 ': '显示 ')+items.length} · 目录 {total?.toLocaleString() ?? '—'}</span>
      {tushare && <button aria-label="同步证券目录" title="同步证券目录" onClick={sync} disabled={syncing}><RefreshCw size={13} className={syncing?'animate-spin':''}/></button>}
    </div>
  </aside>;
}

export function number(n?:number|null) { return n==null || !Number.isFinite(n) ? '—' : n.toFixed(2) }
export function localTime(value?:string|null) {
  if (!value) return '—';
  if (value.includes('Asia/Shanghai')) return value.replace(' Asia/Shanghai','');
  const dt = new Date(value);
  return Number.isFinite(+dt) ? dt.toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}) : '—';
}

function Metrics({rows}:{rows:[string, ReactNode][]}) {
  return <dl className="tc-metrics">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

export function TerminalDetails({stale,live,bundle,onSector,onEvent,onDisclosure,...history}: HistoryControls & {stale?:boolean;live?:MarketTerminalBundle['snapshot'];bundle:MarketTerminalBundle;onDisclosure?:(id:string)=>void;onEvent?:(from:string,to:string)=>void;onSector?:(sector?:string)=>void}) {
  const { dailyBasic:d,instrument,announcements } = bundle;
  const s=live??bundle.snapshot;
  const l=live?(live.prevClose&&instrument?calculatePriceLimits(live.prevClose,instrument.board,instrument.stStatus):null):bundle.priceLimits;
  const industry = instrument?.industry;
  const quote = (price?:number|null) => <span style={{color:price && s?.prevClose?tone(price-s.prevClose):undefined}}>{number(price)}</span>;
  return <aside className="tc-details" aria-label="行情详情">
    <h3>行情快照 <small>{stale&&live?'STALE · 上次报价':s?.origin==='REAL_AUTHORIZED'?'授权源':s?.origin==='DELAYED'?'延迟 · 非实时':'暂无报价'}</small></h3>
    {s ? <><Metrics rows={[
      ['开盘',quote(s?.openPrice)],['昨收',number(s?.prevClose)],['最高',quote(s?.highPrice)],['最低',quote(s?.lowPrice)],
      ['成交量',compact(s?.volumeLots,'手')],['成交额',compact(s?.turnoverCny,'元')],
      ['估算涨停',quote(l?.upperLimitPrice)],['估算跌停',quote(l?.lowerLimitPrice)],
    ]}/>
    <div className="tc-note">
      <span>{s?.source ?? '—'}</span>
      <span>行情 {localTime(s?.eventTime)}</span><span>接收 {localTime(s?.receivedTime)}</span>
    </div></> : <div className="tc-empty">Tushare 快照不可用<br/>K 线与估值按各自时点展示</div>}
    <TerminalDepth key={bundle.symbol} symbol={bundle.symbol} quote={live} stale={stale}/>
    <HistoryCoverage {...history} bundle={bundle}/>
    <h3>估值与流动性 <small>{d?.origin==='DELAYED' && '缓存 · '}{d?.tradeDate ?? '暂无数据'}</small></h3>
    <Metrics rows={[
      ['市盈率 TTM',number(d?.peTtm)],['市净率',number(d?.pb)],['换手率',d?.turnoverRatePct==null?'—':number(d.turnoverRatePct)+'%'],['量比',number(d?.volumeRatio)],
      ['总市值',compact(d?.totalMvCny)],['流通市值',compact(d?.circMvCny)],
    ]}/>
    <div className="tc-note">{d?.source && <span>{d.source}</span>}<button onClick={()=>onSector?.(industry)}>{industry || '板块分析'} ↗</button></div>
    <h3>公司公告 <small>{bundle.trace?.some(s=>s.id==='news' && s.state==='cached') && '缓存 · '}巨潮资讯</small></h3>
    {onEvent && <div className="tc-note">披露日前一交易日至后一交易日收盘对照。仅供回看，不推断因果。</div>}
    {announcements.length ? announcements.map(a=>{
      const event=onEvent && disclosureWindow(bundle,a);
      const link=safeDisclosureLink(a.adjunctUrl);
      const proof=bundle.disclosureEvidence?.find(p=>p.announcementId===a.announcementId);
      return <div className="tc-news" key={a.announcementId} data-id={a.announcementId}>
        <a href={link} target="_blank" rel="noopener noreferrer">
          <small title={'采集 '+localTime(a.receivedTime)}>{a.disclosedTime===a.receivedTime?'披露日期未知':shanghaiDay(a.disclosedTime)} {link && <ExternalLink size={11}/>}</small>{a.title}
        </a>
        {proof && link && <details className="tr-citation">
          <summary>规则分类 · {EVENT_TYPE_LABELS[proof.eventType]} · 第 {proof.page} 页</summary>
          <p>{proof.excerpt}</p><a href={link+'#page='+proof.page} target="_blank" rel="noopener noreferrer">定位原文 ↗</a>
          <small title={'PDF SHA-256 '+proof.hash}>提取 {localTime(proof.availableTime)} · 仅供核对</small>
        </details>}
        <div className="tr-news-actions">{event && <button onClick={()=>onEvent?.(event.from,event.to)}>
          图上对照 {event.from.slice(5)} → {event.to.slice(5)} <b style={{color:tone(event.change)}}>{percent(event.change)}</b>
        </button>}
        {link && onDisclosure && /^\d{4,32}$/.test(a.announcementId) && a.secCode===bundle.symbol.split('.')[0] &&
          <button onClick={()=>onDisclosure(a.announcementId)}>核对原文 ↗</button>}</div>
      </div>;
    }) : <div className="tc-empty">暂无可核验公告</div>}
  </aside>;
}

