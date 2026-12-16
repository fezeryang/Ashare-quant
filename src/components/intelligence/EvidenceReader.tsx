import React, {useMemo, useState} from 'react';
import type { ResearchEvidence, ResearchRun } from '../../domain/types';
import { ChevronLeft,ChevronRight,ExternalLink, Search } from 'lucide-react';

export function EvidenceReader({run}:{run:ResearchRun}){
  const evidence=run.evidence!;
  const [page,setPage]=useState<number|null>(null);
  const [query,search]=useState('');
  const [cited,setCited]=useState(false);
  const file=evidence.document;
  const rows=useMemo(()=>evidence.chunks.filter(c=>c.symbol===run.symbol&&(!file||c.announcementId===file.announcementId)),[file,evidence,run.symbol]);
  const verified=new Set(rows.filter(c=>run.citations.some(v=>v.verified&&v.chunkId===c.chunkId&&v.announcementId===c.announcementId&&v.pageNumber===c.pageNumber&&v.paragraphIndex===c.paragraphIndex)).map(c=>c.chunkId));
  const pages=new Set(rows.filter(c=>c.text.trim()).map(c=>c.pageNumber));
  const citedPages=new Set(rows.filter(c=>verified.has(c.chunkId)).map(c=>c.pageNumber));
  const hits=rows.filter(c=>(!page||c.pageNumber===page)&&(!cited||verified.has(c.chunkId))&&c.text.toLowerCase().includes(query.toLowerCase().trim()));
  const reset=()=>{search('');setCited(false);setPage(null)};
  return <div className="er-body">
    <div className="er-byline">证据截至 {new Date(evidence.asOf).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})} 上海时间 · {evidence.promptVersion}</div>
    {evidence.chart&&<FrozenChart chart={evidence.chart}/>}
    {file&&<><h4>{file.title} {/^https:\/\/static\.cninfo\.com\.cn\//i.test(file.adjunctUrl)&&<a href={file.adjunctUrl} rel="noreferrer" target="_blank">巨潮 PDF <ExternalLink size={14}/></a>}</h4>
      <div className="er-byline">有文本 {pages.size}/{file.pageCount} 页　已归档 {rows.length}/{file.chunkCount} 段　引用匹配 {citedPages.size}/{file.pageCount} 页</div>
      {(pages.size!==file.pageCount||rows.length!==file.chunkCount)&&<p role="alert">材料覆盖不完整，未检索到的内容仍需查阅原公告。</p>}
      <div className="er-pages" role="group" aria-label="公告页码">
        <button aria-pressed={page===null} onClick={()=>setPage(null)}>全部</button>
        {Array.from({length:file.pageCount},(_,i)=>i+1).map(n=><button key={n} data-hit={citedPages.has(n)} aria-pressed={page===n} onClick={()=>setPage(n)}>
          第 {n} 页{!pages.has(n)?' · 无文本':citedPages.has(n)?' · 引用':''}
        </button>)}
      </div>
    </>}
    {!file&&<div className="er-byline">局部检索 · 未记录整份文档的覆盖情况</div>}
    {rows.length>0&&<>
      <div className="er-tools"><label><Search size={16}/><input type="search" placeholder="检索当次原文" aria-label="检索当次原文" value={query} onChange={e=>search(e.target.value)}/></label>
        <label><input type="checkbox" checked={cited} onChange={e=>setCited(e.target.checked)}/>只看匹配引用</label>
        <small>{hits.length} 段</small>
      </div>
      <div className="er-text" key={String(page)+query+cited}>
        {hits.map(c=><div key={c.chunkId}><small>{!file&&c.announcementId+' · '}第 {c.pageNumber} 页 · 段 {c.paragraphIndex}　{verified.has(c.chunkId)?'引用匹配':''}</small><p>{c.text}</p></div>)}
        {!hits.length&&<>本次证据中没有匹配段落。 <button onClick={reset}>清空筛选</button></>}
      </div>
    </>}
    <details><summary>证据版本与指纹</summary><code>SHA-256 {evidence.hash}</code>
      {file&&<code>巨潮 {file.announcementId} · PDF {file.sha256}</code>}
    </details>
  </div>
}

export function FrozenChart({chart:c}:{chart:NonNullable<ResearchEvidence['chart']>}){
  const prices=c.bars.map(b=>b.close);
  const [pinned,set]=useState(prices.length-1);
  const [hover,preview]=useState<number|null>(null);
  if(!prices.length)return <p>该版本没有保留行情序列。</p>;
  const low=Math.min(...prices),high=Math.max(...prices);
  const point=hover??pinned,bar=c.bars[point];
  const x=(i:number)=>prices.length===1?390:12+i*756/(prices.length-1);
  const y=(v:number)=>high===low?92:166-(v-low)*148/(high-low);
  const index=(e:React.MouseEvent<SVGSVGElement>)=>{
    const rect=e.currentTarget.getBoundingClientRect();
    return Math.round(Math.max(0,Math.min(1,((e.clientX-rect.left)*780/rect.width-12)/756))*(prices.length-1));
  };
  return <div className="er-chart">
    <div><b>{c.symbol}</b>　{c.timeframe} / {c.adjustment} · {c.from} 至 {c.to} · {prices.length} 根 · 涨跌 {c.changePct.toFixed(2)}% · 回撤 {c.drawdownPct.toFixed(2)}%</div>
    <div className="er-close">{bar.date}　开 {bar.open}　高 {bar.high}　低 {bar.low}　收 {bar.close}　量 {bar.volumeLots?.toLocaleString()??'缺失'} 手</div>
    <svg aria-label="冻结收盘价走势" role="img" viewBox="0 0 780 184" preserveAspectRatio="none"
      onMouseMove={e=>preview(index(e))} onClick={e=>set(index(e))} onMouseLeave={()=>preview(null)}>
      {[18,92,166].map(t=><path key={t} d={'M12 '+t+'h756'} stroke="var(--line)"/>)}
      <polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={prices.map((v,i)=>x(i)+','+y(v)).join(' ')}/>
      <path d={'M'+x(point)+' 4v176'} stroke="var(--muted)" strokeDasharray="4 3"/>
      <circle cx={x(point)} cy={y(bar.close)} r="5" fill="var(--accent)"/>
    </svg>
    <div className="er-tools">
      <button title="上一根" aria-label="上一根" disabled={pinned===0} onClick={()=>set(pinned-1)}><ChevronLeft size={16}/></button>
      <input aria-label="核查行情日期" type="range" min="0" max={prices.length-1} value={pinned} aria-valuetext={c.bars[pinned].date} onChange={e=>set(+e.target.value)}/>
      <button title="下一根" aria-label="下一根" disabled={pinned===prices.length-1} onClick={()=>set(pinned+1)}><ChevronRight size={16}/></button>
    </div>
    <small>{bar.source} · 同步于 {new Date(c.syncedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</small>
    <details><summary>逐根核对</summary><code>序列 SHA-256 {c.seriesHash}</code><div className="er-text">
      {c.bars.map((b,i)=><button key={b.date} aria-pressed={pinned===i} onClick={()=>set(i)}>{b.date}　开 {b.open}　高 {b.high}　低 {b.low}　收 {b.close}　量 {b.volumeLots} 手</button>)}
    </div></details>
  </div>
}
