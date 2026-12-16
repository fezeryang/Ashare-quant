import type { DatabaseSync } from 'node:sqlite';
import { detectPromptInjection } from '../core/harnessGuard.ts';
import { digest, publicLink, shanghaiDate } from './intelligenceGatewaySources.ts';
import { download, type Evidence } from './radarSources.ts';

const minute=60000;
const day=1440*minute;
const clean=(s:string)=>s.replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
function published(raw:string,now:number){
  if(!/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(raw))return;
  const value=raw.replace(' ','T')+(raw.length===16?':00':'')+'+08:00';
  const ms=Date.parse(value);
  if(ms<=now && shanghaiDate(ms)===raw.slice(0,10))return value;
}

// Only the post title is classified. Questions, negation and conflicting terms abstain.
export function toneOf(text:string){
  const up=text.match(/看好|看多|加仓|低吸|买入|走强|拉升|上涨|涨停|反弹|突破|翻红|起飞|利好/)?.[0];
  const down=text.match(/看空|看跌|减仓|卖出|下跌|割肉|破位|跌停|走弱|大跌|阴跌|套牢|被套|利空|垃圾|出逃|清仓/)?.[0];
  if(/不|没|别|未|莫|[?？]|能否|是否|怎么|吗|难道|如果|假如/.test(text)||!!up===!!down)
    return {tone:'未判定',word:''} as const;
  return up?{tone:'偏积极',word:up} as const:{tone:'偏消极',word:down!} as const;
}
type Post={title:string;url:string;at:string}&ReturnType<typeof toneOf>;
export function parseForum(html:string,code:string,now=Date.now()){
  const raw=html.match(/var\s+article_list\s*=\s*(\{[\s\S]*?\})\s*;\s*(?:var\s+other_list|<\/script>)/)?.[1];
  const page=raw?JSON.parse(raw):null;
  if(page?.bar_code!==code||!Array.isArray(page.re)||!page.re.length)throw Error('讨论区结构或证券不符');
  const seen=new Set<string>(),posts:Post[]=[];
  for(const p of page.re.slice(0,150)){
    if(p?.post_type!==0||p.post_state!==0||p.stockbar_code!==code||!Number.isSafeInteger(p.post_id)||p.post_id<=0||typeof p.post_title!=='string')continue;
    const at=published(p.post_publish_time,now);
    const title=clean(p.post_title),key=title.normalize('NFKC').replace(/\s/g,'');
    if(!at||!key||title.length>240||seen.has(key)||seen.has(String(p.post_id))||detectPromptInjection(title).detected||/https?:|加群|稳赚|必涨|荐股/.test(title))continue;
    seen.add(key);seen.add(String(p.post_id));
    posts.push({at,title,url:'https://guba.eastmoney.com/news,'+code+','+p.post_id+'.html',...toneOf(title)});
  }
  return {posts:posts.sort((a,b)=>b.at.localeCompare(a.at)),scanned:page.re.length};
}
export function opinion(posts:Post[],now:number){
  const rows=posts.filter(p=>Date.parse(p.at)>now-day&&Date.parse(p.at)<=now);
  const positive=rows.filter(p=>p.tone==='偏积极').length,negative=rows.filter(p=>p.tone==='偏消极').length;
  return {rows,positive,negative,unknown:rows.length-positive-negative};
}

type Stock={symbol:string;name:string};
export function parseStockNews(html:string,{symbol,name}:Stock,now=Date.now()){
  const code=symbol.slice(0,6);
  if(!html.includes('('+code+')个股资讯'))throw Error('个股页证券不符');
  const found=new Map<string,{title:string;url:string;published:string}>();
  let scanned=0;
  for(const m of html.matchAll(/(\d{4}-\d\d-\d\d)&nbsp;(\d\d:\d\d)&nbsp;&nbsp;<a [^>]*href=['"](https:\/\/finance\.sina\.com\.cn\/[^'"]+)['"]>([^<]+)<\/a>/gi)){
    scanned++;
    const at=published(m[1]+' '+m[2],now),title=clean(m[4]),url=publicLink(m[3]);
    if(!at||!title||title.length>260||!url||new URL(url).hostname!=='finance.sina.com.cn')continue;
    if(!(name.length>=3&&title.includes(name))&&!title.includes('（'+code+'）')&&!title.includes(symbol))continue;
    found.set(url,{title,url,published:at});
  }
  if(!scanned)throw Error('个股资讯格式变化');
  return {articles:[...found.values()],scanned};
}

type Forum=ReturnType<typeof parseForum>;
type News={items:Evidence[];scanned:number};
type Batch<T>={success?:string;error?:string;next:string;data?:T;snapshot?:string};
type State={forum?:Batch<Forum>;news?:Batch<News>};
export class StockPublic {
  private active=new Map<string,Promise<void>>();
  private controller=new AbortController();
  private recent:number[]=[];
  constructor(private db:DatabaseSync,private fetchPage=download){
    db.exec('CREATE TABLE IF NOT EXISTS radar_stock_sources(symbol TEXT PRIMARY KEY,state TEXT NOT NULL)');
  }
  close(){this.controller.abort()}
  read(symbol:string):State{
    const row=this.db.prepare('SELECT state FROM radar_stock_sources WHERE symbol=?').get(symbol);
    return row?JSON.parse(String(row.state)):{};
  }
  async sync(stock:Stock){
    const {symbol}=stock,old=this.read(symbol);
    if(!/^\d{6}\.(SH|SZ|BJ)$/.test(symbol))throw Error();
    if(this.active.has(symbol))return this.active.get(symbol);
    const now=Date.now();
    const due=(v?:Batch<unknown>)=>!v||Date.parse(v.next)<=now;
    if(!due(old.news)&&!due(old.forum))return;
    this.recent=this.recent.filter(t=>now-t<minute);
    if(this.active.size>=4||this.recent.length>=12)throw Error('访问过于频繁');
    this.recent.push(now);
    const code=symbol.slice(0,6),prefix=symbol.slice(-2).toLowerCase();
    const signal=this.controller.signal;
    const load=async<T>(prior:Batch<T>|undefined,url:string,parse:(b:Buffer,at:string,hash:string)=>T):Promise<Batch<T>>=>{
      if(prior&&!due(prior))return prior;
      try{
        const buf=await this.fetchPage(url,signal);
        const at=new Date().toISOString(),snapshot=digest(buf);
        return {data:parse(buf,at,snapshot),success:at,snapshot,next:new Date(Date.now()+minute).toISOString()};
      }catch(e){
        const msg=e instanceof Error&&/^HTTP \d+$/.test(e.message)?e.message:'连接失败或来源结构变化';
        return {...prior,error:msg,next:new Date(Date.now()+(/403|429/.test(msg)?15:2)*minute).toISOString()};
      }
    };
    const job=Promise.all([
      load<Forum>(old.forum,'https://guba.eastmoney.com/list,'+code+'.html',b=>parseForum(b.toString(),code)),
      load<News>(old.news,'https://vip.stock.finance.sina.com.cn/corp/go.php/vCB_AllNewsStock/symbol/'+prefix+code+'.phtml',(b,at,snapshot)=>{
        const {articles,scanned}=parseStockNews(new TextDecoder('gbk').decode(b),stock);
        const items=articles.map(a=>{
          const prior=old.news?.data?.items.find(i=>i.url===a.url),hash=digest(JSON.stringify([symbol,a]));
          return prior?.hash===hash?prior:{...a,hash,source:'sinaStock' as const,first:prior?.first??at,available:at,snapshot,version:(prior?.version??0)+1};
        });
        return {scanned,items};
      })
    ]).then(([forum,news])=>{
      if(!signal.aborted)this.db.prepare('INSERT OR REPLACE INTO radar_stock_sources VALUES(?,?)').run(symbol,JSON.stringify({forum,news}));
    }).finally(()=>this.active.delete(symbol));
    this.active.set(symbol,job);
    return job;
  }
}
export function stockCoverage(state:State,now:number){
  function status(batch?:Batch<Forum|News>){
    return {success:batch?.success,error:batch?.error,scanned:batch?.data?.scanned,next:batch?.next,
      status:!batch?.success?'UNAVAILABLE':batch.error||now-Date.parse(batch.success)>2*minute?'DELAYED':'REAL_PUBLIC_PROBE'};
  }
  const forum=state.forum,news=state.news;
  return {forum:{...status(forum),sample:forum?.data?opinion(forum.data.posts,now):null},
    news:{...status(news),matched:news?.data?.items.length}};
}
