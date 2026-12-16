import { digest, publicLink, shanghaiDate } from './intelligenceGatewaySources.ts';

export const feeds = {
  yicai: { label:'第一财经', url:'https://www.yicai.com/news/', limit:160, days:2, kind:'media' },
  sina: { label:'新浪财经 7×24', url:'https://zhibo.sina.com.cn/api/zhibo/feed?zhibo_id=152&page=1&page_size=40', limit:40, days:1, kind:'media' },
  eastmoney: { label:'东方财富资讯', url:'https://finance.eastmoney.com/a/cywjh.html', limit:40, days:2, kind:'media' },
  gov: { label:'中国政府网·政策', url:'https://www.gov.cn/zhengce/zuixin/ZUIXINZHENGCE.json', limit:30, days:45, kind:'official' },
  ndrc: { label:'国家发改委·通知', url:'https://www.ndrc.gov.cn/xxgk/zcfb/tz/', limit:30, days:30, kind:'official' },
  pbc: { label:'中国人民银行', url:'https://www.pbc.gov.cn/goutongjiaoliu/113456/113469/index.html', limit:20, days:7, kind:'official' },
  nbs: { label:'国家统计局·行业数据', url:'https://www.stats.gov.cn/sj/zxfb/rss.xml', limit:24, days:14, kind:'industry' },
  szse: { label:'深交所公告', url:'https://www.szse.cn/api/disc/announcement/annList', limit:50, days:2, kind:'exchange' },
  sse: { label:'上交所一般公告', url:'https://www.sse.com.cn/disclosure/announcement/general/', limit:40, days:2, kind:'exchange' },
} as const;
export type Feed = keyof typeof feeds;
export type Source = Feed | 'sinaStock' | 'cninfo' | 'exa' | 'searxng';
export const labels: Record<Source,string> = {sinaStock:'新浪个股资讯',cninfo:'巨潮资讯',exa:'Exa 检索',searxng:'网页检索',...Object.fromEntries(Object.entries(feeds).map(([k,v])=>[k,v.label]))} as Record<Source,string>;
export interface Headline {
  source:Source; title:string; url:string; published:string|null; excerpt?:string; articleHash?:string;
  issuer?:string; announcementId?:string; blocked?:boolean;
}
export type Evidence = Headline & { hash:string; first:string; available:string; version:number; snapshot:string };
const clean=(s:string)=>s.replace(/<[^>]+>/g,' ').replace(/&(?:nbsp|ensp|emsp);/g,' ').replaceAll('&amp;','&').replace(/\s+/g,' ').trim();

const htmlText=(s:string)=>clean(s.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<style[\s\S]*?<\/style>/gi,''));

export function parseFeed(source:Feed, body:string, now=Date.now()) {
  const rows = new Map<string,Headline>();
  let scanned=0;
  const accept=(text:string,href:string,date:string,summary='')=>{
    scanned++;
    if(!href||href.trim().length===0)return;
    let url:string|undefined;
    try{url=publicLink(new URL(href,feeds[source].url).href)}catch{return}
    const title=clean(text);
    if(!title || title.length>260 || !url) return;
    const actual=new URL(url).hostname, allowed=new URL(feeds[source].url).hostname;
    const publicOfficialDomain=(source==='szse'&&actual==='disc.static.szse.cn')||(source==='sina'&&actual==='finance.sina.com.cn');
    if(actual!==allowed&&!publicOfficialDomain)return;
    if(!date&&source==='eastmoney'){
      rows.set(url,{source,title,url,published:null});return;
    }
    const normalized=date.replace(' ','T');
    if(!/^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d)?)?(?:[+-]\d\d:\d\d)?$/.test(normalized))return;
    const published=normalized.length===10?normalized:normalized.includes('+')||/Z$/.test(normalized)?normalized:normalized.replace(' ','T')+'+08:00';
    const stamp=Date.parse(date.length===10?date+'T00:00:00+08:00':published);
    if(!Number.isFinite(stamp)||stamp>now||shanghaiDate(stamp)!==normalized.slice(0,10))return;
    rows.set(url,{source,title,url,published,excerpt:clean(summary).slice(0,180)||undefined});
  };
  if(source==='sina'){
    const parsed:unknown=JSON.parse(body)?.result?.data?.feed?.list??[];
    if(Array.isArray(parsed)) for(const row of parsed){
      if(typeof row?.rich_text!=='string'||typeof row.create_time!=='string')continue;
      if(Number(row.is_delete)||String(row.check_status)!=='1')continue;
      let href:string;
      try{href=(typeof row.ext==='string'?JSON.parse(row.ext):row.ext)?.docurl}catch{continue}
      if(typeof href!=='string'||!href.startsWith('https://finance.sina.com.cn/7x24/'))continue;
      const full=htmlText(row.rich_text);
      const title=full.match(/^【([^】]+)】/)?.[1]??full.slice(0,105);
      accept(title,href,row.create_time,full!==title?full.slice(0,170):'');
      if(rows.size>=feeds.sina.limit)break;
    }
  }else if(source==='eastmoney'){
    for(const m of body.matchAll(/<a[^>]+href="(https?:\/\/finance\.eastmoney\.com\/a\/\d+\.html)"[^>]*>([\s\S]*?)<\/a>/g)){
      accept(htmlText(m[2]),m[1],'');
      if(rows.size>=feeds.eastmoney.limit)break;
    }
  }else if(source==='szse'){
    const parsed=JSON.parse(body) as {data?:Array<{annId?:number;title?:string;publishTime?:string;attachPath?:string;secCode?:string[]}>};
    for(const row of parsed.data??[]){
      const code=row.secCode?.[0]??'';
      if(!row.title||!row.publishTime||!row.attachPath||!/^\/disc\/[\w/-]+\.pdf$/i.test(row.attachPath)||! /^(00|30)\d{4}$/.test(code)||row.secCode?.length!==1)continue;
      accept(row.title,`https://disc.static.szse.cn${row.attachPath}`,row.publishTime,code?`证券代码 ${code}`:'');
      const item=rows.get(`https://disc.static.szse.cn${row.attachPath}`); if(item){item.issuer=code?`${code}.SZ`:undefined;item.announcementId=row.annId?String(row.annId):undefined;}
      if(rows.size>=feeds.szse.limit)break;
    }
  }else if(source==='sse'){
    for(const m of body.matchAll(/<dd>\s*<span>\s*(20\d\d-\d\d-\d\d)\s*<\/span>\s*<a href="(\/disclosure\/announcement\/general\/[^"<>]+\.shtml)"[^>]*title="([^"]+)"/g)){
      accept(m[3],m[2],m[1]);
      if(rows.size>=feeds.sse.limit)break;
    }
  }else if(source==='nbs'){
    for(const m of body.matchAll(/<item>([\s\S]*?)<\/item>/g)){
      const field=(tag:string)=>m[1].split('<'+tag+'>')[1]?.split('</'+tag+'>')[0]?.trim().replace(/^<!\[CDATA\[|\]\]>$/g,'')??'';
      accept(field('title'),field('link'),field('pubDate'),field('description'));
      if(rows.size>=feeds.nbs.limit)break;
    }
  }else if(source==='gov'){
    const list=JSON.parse(body);
    if(Array.isArray(list))for(const item of list.slice(0,100)){
      if(typeof item?.TITLE==='string'&&typeof item.DOCRELPUBTIME==='string'&&/^https:\/\/www\.gov\.cn\/zhengce\/(?:content\/)?\d{6}\/content_\d+\.htm$/.test(item.URL))
        accept(item.TITLE,item.URL,item.DOCRELPUBTIME);
    }
  }else if(source==='ndrc'){
    for(const m of body.matchAll(/<li><a href="(\.\/\d{6}\/t\d{8}_\d+\.html)"[^>]*title="([^"]+)"[^>]*>(?:(?!<li><a href="\.\/\d)[\s\S])*?<span>(\d{4}\/\d\d\/\d\d)<\/span>/g)){
      accept(m[2],m[1],m[3].replaceAll('/','-'));
    }
  }else if(source==='pbc'){
    for(const m of body.matchAll(/<a href="(\/goutongjiaoliu\/113456\/113469\/\d+\/index.html)"[^>]*\stitle="([^"]+)"[^>]*>[^<]*<\/a>\s*<\/font>\s*<span[^>]*>(\d{4}-\d\d-\d\d)/g))accept(m[2],m[1],m[3]);
  }else{
    const raw=body.match(/\bvar\s+firstlist\s*=\s*(\[[\s\S]*?\])\s*;/)?.[1];
    const parsed:unknown=raw?JSON.parse(raw):[];
    if(Array.isArray(parsed))for(const row of parsed.slice(0,300)){
      if(typeof row?.NewsTitle==='string' && typeof row.CreateDate==='string' && /^\/news\/\d+\.html$/.test(row.url))accept(row.NewsTitle,row.url,row.CreateDate);
    }
  }
  const items=[...rows.values()].sort((a,b)=>(b.published??'').localeCompare(a.published??'')).slice(0,feeds[source].limit);
  if(!items.length)throw Error('未解析出合法标题与日期，请检查来源结构');
  return {items,scanned};
}
export function reportSummary(html:string,title:string){
  if(!html.includes(`<meta name="ArticleTitle" content="${title}">`))throw Error('报告标题不符');
  const entries=Array.from(html.matchAll(/<p><strong>([一二三四五六七八九十]+、[^<]{3,120})<\/strong><\/p>/g),m=>clean(m[1]));
  if(!entries.length)throw Error('未识别报告章节');
  return entries.slice(0,7).join('\n');
}
export async function download(url:string,signal:AbortSignal,init:RequestInit={}){
  const response=await fetch(url,{...init,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
  if(!response.ok||!response.body)throw Error('HTTP '+response.status);
  const reader=response.body.getReader(), chunks:Uint8Array[]=[];
  let size=0;
  for(;;){
    const {done,value}=await reader.read(); if(done)break;
    size+=value.length;
    if(size>8_000_000){await reader.cancel();throw Error('响应超过 8 MB')}
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
export async function fetchIndex(source:Feed,signal:AbortSignal){
  const init:RequestInit=source==='szse'?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({seDate:[shanghaiDate(Date.now()-5*86400000),shanghaiDate(Date.now())],channelCode:['listedNotice_disc'],pageSize:feeds.szse.limit,pageNum:1})}:{};
  const buf=await download(feeds[source].url,signal,init);
  const {items,scanned}=parseFeed(source,buf.toString('utf8'));
  const report=source==='pbc'&&items.find(r=>/^\d{4}年\d{1,2}月金融统计数据报告$/.test(r.title));
  let note='';
  if(source==='eastmoney'){
    // The index has no item timestamp. Read only the first three dated articles.
    await Promise.all(items.slice(0,3).map(async row=>{
      try{
        const article=await download(row.url,signal);
        const m=article.toString().match(/<div class="\s*item">(\d{4})年(\d\d)月(\d\d)日 (\d\d:\d\d)<\/div>/);
        if(m){
          const date=`${m[1]}-${m[2]}-${m[3]}T${m[4]}:00+08:00`;
          if(Date.parse(date)<=Date.now()&&shanghaiDate(Date.parse(date))===date.slice(0,10)){row.published=date;row.articleHash=digest(article)}
        }
      }catch{ /* preserve undated metadata */ }
    }));
    items.sort((a,b)=>(b.published??'').localeCompare(a.published??''));
    note=`${items.filter(e=>!e.published).length} 条仅有标题，发布时间未知`;
  }
  if(report){
    try{
      const content=await download(report.url,signal);
      report.excerpt=reportSummary(content.toString('utf8'),report.title);
      report.articleHash=digest(content);
    }catch{note='金融统计报告正文不可用，仅保留标题'}
  }
  const prices:PriceRelease[]=[];
  if(source==='nbs'){
    for(const r of items.filter(i=>i.title.includes('流通领域重要生产资料市场价格变动情况')).slice(0,3)){
      if(!/^https:\/\/www\.stats\.gov\.cn\/sj\/zxfb\/\d+\/t\d+_\d+\.html$/.test(r.url))continue;
      try{const html=await download(r.url,signal);prices.push({title:r.title,url:r.url,published:r.published!,hash:digest(html),points:parsePrices(html.toString(),r.title)})}
      catch{note='部分产业价格表不可用，保留已核验批次'}
    }
    if(!prices.length)note='本批未取得价格表';
  }
  return {prices,items,scanned,snapshot:digest(buf),size:buf.length,note};
}

export type PriceRelease={title:string;url:string;published:string;hash:string;points:ReturnType<typeof parsePrices>};
export function parsePrices(html:string,title:string){
  if(!html.includes(title))throw Error('价格表标题不符');
  const result:Array<{group:string;product:string;unit:string;price:number;delta:number;pct:number}>=[];
  let group='';
  for(const r of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
    const cells=Array.from(r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),m=>clean(m[1]).replace(/\s/g,''));
    if(/^注/.test(cells[0]))break;
    if(/^[一二三四五六七八九]、/.test(cells[0])){group=cells[0].slice(2);continue}
    if(!group||cells.length!==5||cells.slice(2).some(t=>!/^[-+]?\d+(\.\d+)?$/.test(t)))continue;
    const [price,delta,pct]=cells.slice(2).map(Number);
    if(price>0&&price>delta&&Math.abs(delta/(price-delta)*100-pct)<0.15)result.push({group,product:cells[0],unit:cells[1],price,delta,pct});
  }
  if(result.length<1)throw Error('无可用产业价格');
  return result;
}
