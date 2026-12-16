import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import type { AnnouncementItem, DocumentChunk } from '../domain/types.ts';
import { validateSafeCninfoPdfUrl } from '../core/harnessGuard.ts';
import type { Catalyst, SourceItem } from './intelligenceGatewayTypes.ts';

export const digest = (body: string | Buffer) => createHash('sha256').update(body).digest('hex');
export const shanghaiDate = (time: number) => new Date(time + 8 * 3600000).toISOString().slice(0,10);

export function publicLink(value:unknown, official = false):string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return;
  try {
    const url = official ? validateSafeCninfoPdfUrl(value) : new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !url.hostname.includes('.') || isIP(url.hostname) || url.hostname.includes(':') ||
        /(?:^|\.)(?:local|localhost|internal|lan)\.?$/i.test(url.hostname)) return;
    url.hash = '';
    for (const k of Array.from(url.searchParams.keys())) {
      if (/^(?:token|api_?key|access_token|password|secret|authorization|signature)$/i.test(k)) return;
      if (/^(utm_|fbclid|gclid)/i.test(k)) url.searchParams.delete(k);
    }
    url.searchParams.sort();
    return url.href;
  } catch { return; }
}

function normalizeDate(raw:string) {
  const parts = raw.match(/\d+/g);
  if (!parts || parts.length!==3) return '';
  const day = parts.map(p=>p.padStart(2,'0')).join('-');
  return Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day+'T') ? day : '';
}

// Only accept dates with an explicit adjacent action or a known four-column A-share cash dividend row.
export function findCatalysts(meta:AnnouncementItem & {symbol:string}, hash:string, chunks:DocumentChunk[], now=Date.now()):Catalyst[] {
  const found = new Map<string,Catalyst>();
  const url = publicLink(meta.adjunctUrl,true);
  if (!url || !(Date.parse(meta.disclosedTime)<=now) || /撤回|取消|延期|终止|暂缓/.test(meta.title)) return [];
  const today=shanghaiDate(now);
  const candidates = new Map<number,string[]>();
  for (const c of chunks) {
    if(c.announcementId!==meta.announcementId || c.symbol!==meta.symbol)continue;
    if(!candidates.has(c.pageNumber))candidates.set(c.pageNumber,[]);
    candidates.get(c.pageNumber)!.push(c.text);
  }
  for(const [page,lines] of candidates) {
    const text=lines.join('\n');
    function add(label:string,raw:string,quote:string) {
      const date=normalizeDate(raw);
      const key=date+label;
      if(date<=today || found.has(key) || found.size>=10)return;
      found.set(key,{symbol:meta.symbol,date,label,quote,page,url:url!,announcementId:meta.announcementId,hash,title:meta.title});
    }
    for(const row of text.matchAll(/股权登记日\s*最后交易日\s*除权[（(]息[）)]日\s*现金红利发放日\s*[ＡA]\s*股\s*(20\d{2}[\/-]\d{1,2}[\/-]\d{1,2})\s*[-—－]+\s*(20\d{2}[\/-]\d{1,2}[\/-]\d{1,2})\s+(20\d{2}[\/-]\d{1,2}[\/-]\d{1,2})/g)){
      add('股权登记日',row[1],row[0]);
      add('除权除息日',row[2],row[0]);
      add('现金红利发放日',row[3],row[0]);
    }
    for(const m of text.matchAll(/(股权登记日|除权除息日|除息日|现金红利发放日|股东大会召开日期|股东会召开日期|会议召开时间|上市流通日期|解禁日期|申购日|回售登记日|业绩说明会召开时间)\s*(?:为|是|[:：])\s*(20\d{2}\s*[年\/-]\s*\d{1,2}\s*[月\/-]\s*\d{1,2}\s*日?)/g)){
      if(!/原定|原计划|取消|暂缓|延期|变更前/.test(text.slice(Math.max(0,m.index!-12),m.index)))add(m[1],m[2],m[0]);
    }
  }
  return [...found.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export type Draft=Omit<SourceItem,'version'|'firstSeenAt'|'availableAt'|'sourceHash'>;
export function fromAnnouncement(item:AnnouncementItem,symbol:string,now=Date.now()):Draft|undefined {
  const url=publicLink(item.adjunctUrl,true);
  if(!url || item.secCode!==symbol.split('.')[0] || !(Date.parse(item.disclosedTime)<=now) ||
     !(Date.parse(item.receivedTime)<=now) || !item.title.trim() || !/^\d{4,32}$/.test(item.announcementId))return;
  const hash=digest(JSON.stringify([item.announcementId,item.secCode,item.secName,item.title,item.disclosedTime,url]));
  return {provider:'cninfo',title:item.title,publishedAt:item.disclosedTime,announcementId:item.announcementId,url,hash};
}

function searxngUrl(){
  try {
    const url = new URL(process.env.SEARXNG_URL || '');
    if(url.username || url.password || url.search || url.hash) return;
    if(url.protocol!=='https:' && !(url.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname)))return;
    url.pathname=url.pathname.replace(/\/$/, '').replace(/\/search$/, '')+'/search';
    return url;
  } catch { return; }
}
export function enabledSources() {
  return {
    searxng:!!searxngUrl(),
    exa:process.env.ENABLE_EXA_SEARCH==='true' && !!process.env.EXA_API_KEY?.trim(),
  };
}

export function parseWebResults(raw:unknown,provider:'exa'|'searxng',now=Date.now()):Draft[] {
  if(!raw || typeof raw!=='object' || !('results' in raw) || !Array.isArray(raw.results))
    throw Error('搜索源未返回结果列表');
  const results:Draft[]=[];
  const seen=new Set<string>();
  for(const r of raw.results.slice(0,40)){
    const url=publicLink(r?.url);
    if(!url || seen.has(url) || typeof r.title!=='string' || !r.title.trim())continue;
    const title=r.title.trim().slice(0,260);
    const description=Array.isArray(r.highlights) ? r.highlights[0] : r.content;
    const excerpt=typeof description==='string'?description.slice(0,420):'';
    const value=typeof r.publishedDate==='string'?Date.parse(r.publishedDate):NaN;
    if(value>now)continue;
    const publishedAt=Number.isFinite(value)?new Date(value).toISOString():null;
    const hash=digest(JSON.stringify([url,title,excerpt,publishedAt]));
    results.push({provider,title,url,excerpt,publishedAt,hash});
    seen.add(url);
    if(results.length===8)break;
  }
  return results;
}

export async function webSearch(provider:'exa'|'searxng',keyword:string,signal:AbortSignal){
  if(!enabledSources()[provider])throw Error('该搜索源未获启用');
  const target=provider==='exa'?new URL('https://api.exa.ai/search'):searxngUrl()!;
  if(provider==='searxng')target.search=new URLSearchParams({q:keyword,format:'json',language:'zh-CN'}).toString();
  const response=await fetch(target,{
    redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),
    ...(provider==='exa'?{
      method:'POST',headers:{'Content-Type':'application/json','x-api-key':process.env.EXA_API_KEY!},
      body:JSON.stringify({query:keyword,type:'auto',numResults:8,contents:{highlights:true}}),
    }:{})
  });
  if(!response.ok || !response.body)throw Error('搜索服务 HTTP '+response.status);
  const reader=response.body.getReader();
  const buffers:Uint8Array[]=[];
  let length=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    length+=value.length;
    if(length>2_000_000){await reader.cancel();throw Error('搜索响应超限')}
    buffers.push(value);
  }
  const body=Buffer.concat(buffers);
  return {body,rows:parseWebResults(JSON.parse(body.toString('utf8')),provider)};
}
