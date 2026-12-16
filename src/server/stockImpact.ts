import {detectPromptInjection} from '../core/harnessGuard.ts';
import type {StockPublicBrief} from '../domain/types.ts';
import type {StockImpact} from './radarService.ts';
import { shanghaiDate } from './intelligenceGatewaySources.ts';
import { labels, type Evidence } from './radarSources.ts';
import type { Signal } from './radarEngine.ts';
import type { InvestmentStore } from './storage.ts';
import { validatedBars } from './marketDataQuality.ts';

type Company=Pick<ReturnType<InvestmentStore['radarDirectory']>[number],'symbol'|'industry'|'listed'|'name'>;
const official=new Set(['gov','ndrc','pbc','nbs','sse']);
const dayMs=86400000;

// A review question only. The matcher cannot establish exposure, earnings or direction.
function mechanism(row:Signal,industry:string){
  const title=row.e.title;
  if(row.tier==='核查')return '逐项对比更正前后的数字、条件与日期。原结论需重新核实。';
  if(row.category==='风险事件')return '核实涉事主体、潜在赔付与已计提金额，再对照净资产和现金余额。';
  if(row.category==='资本变动')return /分红|分派/.test(title)?'核对每股派息、登记日和除权日。未复权价格可能出现机械跳变。':'核对股数占总股本比例、实际执行量与完成期限。计划金额不代表已执行。';
  if(row.category==='业绩披露')return '对照上年同期、非经常性损益和业绩预告区间，核实利润变化能否延续。';
  if(row.category==='订单与产能')return '核对合同是否生效、交付周期、收入占比和回款约束。签约金额不能直接计入利润。';
  if(industry==='银行'){
    if(/房地产|房贷|楼市/.test(title))return '核对按揭和开发贷占比、逾期率及拨备变化，区分新增需求与存量风险。';
    if(/信贷|社融|贷款|金融统计/.test(title))return '信贷需求可能改变生息资产规模。对照本行贷款增速、净息差和不良率，核实量价是否抵消。';
    if(/利率|降息|存款|降准|逆回购|货币政策/.test(title))return '资产收益和负债成本可能同时变动。核对存贷款重定价周期与净息差。';
  }
  if(/集采|医保/.test(title))return '查公司产品是否纳入、约定采购量与中选价格，核对销量能否抵消降价。';
  if(/电力市场|虚拟电厂|电网|储能/.test(title))return '先查适用地区、准入条件及公司项目，再核实结算价格、装机和合同规模。';
  if(row.category==='供需与价格'||/煤价|油价|铜价|原油|锂价/.test(title))return '先区分公司是采购方还是销售方，核对库存周期、长协定价和成本转嫁能力。';
  if(official.has(row.e.source))return '查原文适用范围、执行时间与公司对应业务占比。仅凭行业匹配无法判断影响方向。';
  return '核对原始披露、实际业务主体和金额占比。缺少可量化敞口时保留为线索。';
}
export function related(row:Signal,stock:Company,now:number){
  const {e,day,tier}=row;
  if(!day||day<stock.listed||tier==='隔离'||tier==='降噪'||!(Date.parse(e.available)<=now)||!(Date.parse(e.first)<=now))return;
  const age=(Date.parse(shanghaiDate(now))-Date.parse(day))/dayMs;
  if(age<0||age>(['gov','ndrc'].includes(e.source)?30:7))return;
  const direct=row.direct.some(d=>d.symbol===stock.symbol);
  const via=row.sectors.find(s=>s.name===stock.industry)?.via;
  // Peer announcements and mentions are not evidence of exposure for this issuer.
  if(!direct&&(!via||row.direct.length||e.issuer))return;
  if(!direct&&!official.has(e.source)&&/校招|招聘|重考|捐赠|停电|供水|网红|股暴跌|美股跳水|科技股抛售|暴泻/.test(e.title))return;
  if(!direct&&stock.industry==='银行'&&/韩国|美股|日本|欧洲|KOSPI/i.test(e.title)&&!/中国|A股|内地|境内/.test(e.title))return;
  if(!direct&&via==='银行'&&!/银行业|银行板块|银行股|商业银行|上市银行|银行间|多家银行|银行理财|银行存款|银行贷款/.test(e.title))return;
  const group=direct?'公司':official.has(e.source)?'政策与数据':'行业新闻';
  return {group,basis:e.issuer?'发行人代码':direct?'标题提及':stock.industry+' · '+via,
    category:row.category,check:mechanism(row,stock.industry),tier,source:labels[e.source],provider:e.source,
    title:e.title,excerpt:e.excerpt?.split(/\n/).filter(l=>l.trim()).join(' ').replace(/[^。；]*\.{3}$/, '').slice(0,360)||undefined,url:e.url,published:e.published!,available:e.available,hash:e.hash,version:e.version,day};
}

type Price={date:string;close:number;volumeLots:number};
export function observed(e:Pick<Evidence,'available'>,calendar:string[],prices:Map<string,Price>,now:number){
  // Use the first close at or after local availability. Measure only complete subsequent sessions.
  const index=calendar.findIndex(d=>Date.parse(d+'T15:00:00+08:00')>=Date.parse(e.available));
  const start=calendar[index];
  if(!start||Date.parse(start+'T15:00:00+08:00')>now)return null;
  const base=prices.get(start);
  if(!base||!(base.volumeLots>0&&base.close>0))return null;
  const observations=[1,3,5].map(n=>{
    const end=calendar[index+n],last=prices.get(end);
    if(!end||Date.parse(end+'T15:00:00+08:00')>now||!last||!(last.close>0&&last.volumeLots>0))return {n,pct:null,end};
    return {n,end,pct:(last.close/base.close-1)*100};
  });
  return {start,close:base.close,observations};
}
export function impactRows(store:InvestmentStore,rows:Signal[],stock:Company,ignored:Set<string>,now:number){
  const today=shanghaiDate(now);
  const calendar=(store.getForecastConnection().prepare("SELECT cal_date FROM trading_calendar WHERE exchange='SSE' AND is_open=1 AND cal_date BETWEEN ? AND ? ORDER BY cal_date")
    .all(shanghaiDate(now-35*dayMs),today)).map(v=>String(v.cal_date));
  const prices=new Map(validatedBars(store.getDailyBarsKnown(stock.symbol,new Date(now).toISOString())).map(b=>[b.date,b]));
  return rows.flatMap(row=>{
    if(ignored.has(row.e.hash))return [];
    const item=related(row,stock,now);
    if(!item)return [];
    return [{...item,market:observed(row.e,calendar,prices,now)}];
  }).sort((a,b)=>b.day.localeCompare(a.day)||Date.parse(b.published)-Date.parse(a.published)||b.available.localeCompare(a.available));
}

// Freeze only public observations. No raw forum content, account or unrelated stock data.
export function publicBrief(d:StockImpact):StockPublicBrief{
  const cutoff=Date.parse(d.at);
  const gaps:string[]=d.health.filter(h=>!h.success||h.error||h.status==='STALE'||h.status==='时间未知').map(h=>h.label);
  if(d.news.status!=='REAL_PUBLIC_PROBE')gaps.push('新浪个股资讯');
  const f=d.forum, sample=f.sample;
  const opinion=sample?.rows.length&&f.status==='REAL_PUBLIC_PROBE'&&f.success&&Date.parse(f.success)<=cutoff?
    {source:'东方财富股吧首页 · 近24小时标题词匹配',at:f.success,positive:sample.positive,negative:sample.negative,unknown:sample.unknown}:null;
  if(!opinion)gaps.push('股吧有效讨论');
  const eligible=d.items.filter(i=>!gaps.includes(i.source)&&!['exa','searxng','cninfo'].includes(i.provider)&&
    !detectPromptInjection(i.title+' '+(i.excerpt??'')).detected&&Date.parse(i.available)<=cutoff&&
    Date.parse(i.published.length===10?i.published+'T00:00:00+08:00':i.published)<=Date.parse(i.available));
  // Avoid giving duplicate coverage extra weight. Preserve all source rows in the timeline.
  const seen=new Set<string>();
  const unique=eligible.filter(i=>{
    if(!/捐赠|捐款/.test(i.title))return true;
    const amount=i.title.match(/\d+(?:\.\d+)?(?:亿|万)元/)?.[0];
    if(!amount||!/抗震|地震|救灾/.test(i.title))return true;
    const key=[i.day,i.group,amount,'relief'].join('|');
    if(seen.has(key))return false;
    seen.add(key);return true;
  });
  const items=['公司','政策与数据','行业新闻'].flatMap(group=>unique.filter(i=>i.group===group).slice(0,group==='公司'?3:2))
    .map(({hash,title,excerpt,group,basis,source,published,available,check,url,tier})=>({hash,title,excerpt,group,basis,source,published,available,check,url,tier}));
  return {symbol:d.symbol,asOf:d.at,items,opinion,gaps};
}
