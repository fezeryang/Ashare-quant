import { detectPromptInjection } from '../core/harnessGuard.ts';
import type { FinancialStatementRecord } from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';
import { digest, shanghaiDate } from './intelligenceGatewaySources.ts';
import type { Evidence } from './radarSources.ts';
import { isHistoricalDate, validatedBars } from './marketDataQuality.ts';
import { readMarketStatus } from './marketDailyTables.ts';
import { researchValuation } from './aiHarnessService.ts';

type Directory = ReturnType<InvestmentStore['radarDirectory']>;
export const rulesVersion='r2.5.0';
const themes:[RegExp,string[]][]=[
  [/降准|降息|逆回购|存款利率|贷款利率|净息差|信贷|货币政策|社会融资|金融统计|大额存单/,['银行']],
  [/芯片|晶圆|光刻|存储器/,['半导体']], [/铜|电解铜/,['铜']], [/铝|铝锭/,['铝']], [/螺纹钢|钢铁|黑色金属/,['普钢']], [/天然橡胶/,['橡胶']], [/尿素|磷肥|钾肥|草甘膦|复合肥/,['农药化肥']], [/算力|数据中心|大模型|人工智能/,['IT设备','通信设备','软件服务']],
  [/新能源车|新能源汽车|汽车销量|车企|智能驾驶|造车/,['汽车整车','汽车配件']], [/锂电|储能|光伏|电网|虚拟电厂|电力市场/,['电气设备']],
  [/房地产|商品房|房贷|楼市/,['全国地产','区域地产','银行']], [/中医药|中药/,['中成药']], [/创新药|医保|集采/,['化学制药','生物制药']],
  [/粮食|农产品|生猪/,['农业综合','食品']], [/煤炭|煤价/,['煤炭开采','火力发电']],
  [/原油|油价/,['石油加工','空运']], [/酒企|茅台酒/,['白酒']], [/券商|两融/,['证券']],
];
const correction=/澄清|辟谣|更正|修订|取消|撤回|否认|不属实|终止|延期|未签署/;
const rumor=/传闻|网传|据传|或将|消息人士|有望|预计|据悉|传出/;
const recap=/涨停|跌停|连板|收盘[丨｜：]|涨幅居前|午评|早盘|龙虎榜|大涨|股价上涨/;
const routine=/法律意见书|议事规则|工作制度|会议资料|公司章程|授权委托书|履职报告|董事会决议|管理办法|议案汇编/;
const promo=/广告|黄金机会|潜力个股|稳赚|必涨|翻倍牛股|点金|研判主题机会|名单出炉/;
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s，。、“”「」！？【】|:：,!?()《》]/g,'');
const rank={核查:1,重点:0,待核:2,降噪:3,隔离:4};
type Tier=keyof typeof rank;
const dayMs=86400000;
const publicDay=(e:Evidence)=>e.published?.length===10?e.published:e.published?shanghaiDate(Date.parse(e.published)):'';
const grams=(s:string)=>new Set(Array.from(s.slice(1),(_,i)=>s.slice(i,i+2)));
function similarity(a:Set<string>,b:Set<string>){
  if(Math.min(a.size,b.size)<10 || Math.min(a.size,b.size)/Math.max(a.size,b.size)<.8)return 0;
  let common=0; for(const v of a)if(b.has(v))common++;
  return 2*common/(a.size+b.size);
}
const category=(title:string)=>correction.test(title)?'更正与反证':/股份回购|资本债|增持|减持|分红|分派|解禁|股权激励/.test(title)?'资本变动':
  /净利|营收|利润|业绩|年度报告|季度报告|半年度报告/.test(title)?'业绩披露':/处罚|立案|诉讼|违约|风险|监管函/.test(title)?'风险事件':
  /订单|签约|合同|中标|投产|扩产|产能/.test(title)?'订单与产能':/逆回购|降息|利率|货币|信贷|融资|存款|降准|金融统计/.test(title)?'货币与信贷':
  /价格|产量|消费|成本|涨价|降价/.test(title)?'供需与价格':recap.test(title)?'行情复述':'其他动态';

export function classifyEvidence(input:Evidence[],directory:Directory,now=Date.now()){
  const today=shanghaiDate(now), issuers=new Map(directory.map(r=>[r.symbol,r]));
  const industries=new Set(directory.map(r=>r.industry).filter(v=>v&&!['待分类','未分类','其他'].includes(v)));
  const unique=input.filter(e=>Date.parse(e.available)<=now && Date.parse(e.first)<=now && (!e.published||(e.published.length===10?e.published<=today:Date.parse(e.published)<=now)))
    .sort((a,b)=>Number(!!b.issuer)-Number(!!a.issuer)||a.first.localeCompare(b.first));
  const byName=new Map(directory.filter(r=>r.name.length>=3).map(r=>[r.name,r]));
  const byCode=new Map(directory.map(r=>[r.symbol.slice(0,6),r]));
  const lengths=[...new Set([...byName.keys()].map(s=>s.length))];
  function matchNames(text:string){
    const found=new Set<Directory[number]>();
    for(const n of lengths)for(let i=0;i<=text.length-n;i++){
      const item=byName.get(text.slice(i,i+n));if(item)found.add(item);
    }
    for(const m of text.matchAll(/(?:（(\d{6})）|(\d{6})\.(SH|SZ|BJ))/g)){
      const item=byCode.get(m[1]||m[2]);if(item&&(!m[3]||item.symbol===m[0]))found.add(item);
    }
    return [...found];
  }
  const mapped=unique.map(e=>{
    const text=e.title, day=publicDay(e), reasons:string[]=[];
    const named=e.issuer?[issuers.get(e.issuer)].filter(v=>!!v):matchNames(text);
    const direct=named.filter(r=>!day||r.listed<=day).map(({name,symbol,industry})=>({name,symbol,industry}));
    const edges=new Map<string,string>();
    if(!e.issuer){
      for(const industry of industries)if(industry.length>=2&&text.includes(industry)&&!(industry==='银行'&&text.includes('人民银行')))edges.set(industry,industry);
      for(const [re,list] of themes){const hit=(text+' '+(e.source==='nbs'?e.excerpt??'':'')).match(re)?.[0];if(hit)for(const s of list)if(industries.has(s))edges.set(s,hit)}
    }
    for(const r of direct)if(industries.has(r.industry))edges.set(r.industry,r.name);
    const sectors=Array.from(edges,([name,via])=>({name,via}));
    const age=day?(Date.parse(today)-Date.parse(day))/dayMs:null;
    const categoryName=['gov','ndrc'].includes(e.source)?'政策文件':category(text), corrected=correction.test(text);
    const blocked=e.blocked||detectPromptInjection(text+' '+(e.excerpt||'')).detected;
    const routineDoc=!!e.issuer&&routine.test(text)||e.source==='sse'&&/做市服务/.test(text);
    const weak=rumor.test(text), old=age!==null&&age>(['gov','ndrc'].includes(e.source)?30:7);
    if(e.issuer)reasons.push(e.source==='szse'?'深交所公告代码匹配':'巨潮发行人代码匹配');
    else reasons.push(['gov','ndrc','pbc','nbs','sse'].includes(e.source)?'官方发布':['sina','sinaStock','eastmoney','yicai'].includes(e.source)?'媒体标题，待查原始披露':'搜索摘要，待核出处');
    if(!direct.length)reasons.push(sectors.length?'仅行业词命中，业务敞口待证':'未定位到证券或行业');
    else if(!e.issuer)reasons.push('标题提及，需核对同名与实际主体');
    if(weak)reasons.push('含传闻或预期措辞');
    if(e.version>1)reasons.push('来源记录已更新，核查新增内容');
    if(corrected)reasons.push('存在修订或反证，先查原始结论');
    if(age===null)reasons.push('发布时间未知');
    if(old)reasons.push('距发布已过 '+age+' 天');
    if(recap.test(text))reasons.push('描述已有涨跌，不能作为领先证据');
    if(routineDoc)reasons.push('程序性文件，需核查是否有实质变动');
    if(promo.test(text))reasons.push('营销或荐股措辞');
    if(blocked)reasons.push('字段冲突或可疑指令，禁止推理');
    const tier:Tier=blocked?'隔离':corrected?'核查':old||routineDoc||recap.test(text)||promo.test(text)?'降噪':
      weak||!day?'待核':(e.issuer&&categoryName!=='其他动态')||(['gov','ndrc','nbs','pbc'].includes(e.source)&&sectors.length)?'重点':'待核';
    const key=norm(text), tokens=grams(key);
    return {e,day,category:categoryName,direct,sectors,tier,reasons,key,tokens,copies:[] as Evidence[],near:[] as string[]};
  });
  const groups: typeof mapped=[];
  for(const row of mapped){
    const same=groups.find(g=>!!row.day && g.day===row.day && g.key===row.key && g.e.issuer===row.e.issuer && g.tier===row.tier &&
      g.e.announcementId===row.e.announcementId && (g.e.excerpt??'')===(row.e.excerpt??''));
    if(same){same.copies.push(row.e);continue}
    for(const g of groups){
      if(row.e.issuer!==g.e.issuer || !row.day || !g.day || Math.abs(Date.parse(row.day)-Date.parse(g.day))>7*dayMs)continue;
      if(similarity(row.tokens,g.tokens)>=.82){g.near.push(row.e.hash);row.near.push(g.e.hash)}
    }
    groups.push(row);
  }
  return groups.map(({key,tokens,...g})=>{
    if(g.near.length)g.reasons.push('近似标题，核对数字与否定词，未计为独立印证');
    return g;
  }).sort((a,b)=>rank[a.tier]-rank[b.tier]||b.day.localeCompare(a.day)||b.e.first.localeCompare(a.e.first));
}
export type Signal = ReturnType<typeof classifyEvidence>[number];
export function financialView(records:FinancialStatementRecord[],today:string,asOf:string=today){
  const rows=records.filter(r=>['REAL_PUBLIC_PROBE','REAL_AUTHORIZED'].includes(r.origin)&&isHistoricalDate(r.disclosedDate,today)&&isHistoricalDate(r.reportDate,r.disclosedDate)&&(!r.revisedDate||isHistoricalDate(r.revisedDate,today)))
    .sort((a,b)=>b.reportDate.localeCompare(a.reportDate));
  const latest=rows[0]; if(!latest)return null;
  const previous=rows.find(r=>r.symbol===latest.symbol&&r.reportDate===(Number(latest.reportDate.slice(0,4))-1)+latest.reportDate.slice(4));
  const metrics=([['营业总收入','totalOperateIncomeCny'],['归母净利润','parentNetProfitCny'],['经营净现金流','operatingCashFlowCny']] as const).map(([name,k])=>{
    const current=latest[k],prior=previous?.[k]??null;
    return {name,current,prior,yoy:prior!==null&&prior>0&&current!==null?(current/prior-1)*100:null};
  });
  return {report:latest.reportDate,priorReport:previous?.reportDate,disclosed:latest.disclosedDate,revised:latest.revisedDate,source:latest.source,asOf,metrics};
}

// A day-only disclosure is bounded by the beginning of that Shanghai day.
export function eventCutoff(e:Evidence){
  if(!e.published)return null;
  const t=Date.parse(e.published.length===10?e.published+'T00:00:00+08:00':e.published);
  return Number.isFinite(t)&&t<=Date.parse(e.available)?new Date(t).toISOString():null;
}
export function connectSignal(store:InvestmentStore,row:Signal,requested:string,dir:Directory,now=Date.now(),frozen?:FinancialStatementRecord[]){
  const item=dir.find(d=>d.symbol===requested);
  const direct=row.direct.some(d=>d.symbol===requested);
  const peer=!!item&&row.sectors.some(s=>s.name===item.industry)&&(!row.day||item.listed<=row.day);
  if(!item||(!direct&&!peer)||row.tier==='隔离')throw Error('没有可验证的关联');
  const today=shanghaiDate(now), {industry,name,symbol}=item;
  const raw=store.getLatestMarketSectorSnapshot();
  const board=raw&&raw.dataScope==='FULL_MARKET_TUSHARE'&&isHistoricalDate(raw.tradeDate,today)&&
    Date.parse(raw.tradeDate+'T15:00:00+08:00')<=Date.parse(raw.syncedAt)&&Date.parse(raw.syncedAt)<=now
    ?readMarketStatus(store,'market-sector-structure',raw):null;
  const sector=board?.allSectors.find(s=>s.industry===industry);
  const day=board?.tradeDate;
  const aligned=!!day&&item.day===day&&item.received===board?.syncedAt&&!!item.previous&&item.previous>0&&!!item.close&&item.close>0;
  const stockPct=aligned?(item.close!/item.previous!-1)*100:null;
  const basic=researchValuation(store,symbol,now);
  const valid=aligned&&basic?.tradeDate===day&&basic?.origin==='REAL_AUTHORIZED'&&basic.source.startsWith('Tushare')?basic:null;
  const known=validatedBars(store.getDailyBarsKnown(symbol,new Date(now).toISOString()));
  const bars=known.filter(b=>!!day&&b.date<=day).slice(-10);
  const cutoff=eventCutoff(row.e);
  const financial=cutoff?financialView(frozen??store.getFinancialStatementsAsKnown(symbol,cutoff),shanghaiDate(Date.parse(cutoff)),cutoff):null;
  const last=bars.at(-1), prior=bars.at(-2);
  const volumeChange=aligned&&last&&last.date===day&&prior&&prior.date===board?.recentTradeDates.at(-2)&&prior.volumeLots>0?(last.volumeLots/prior.volumeLots-1)*100:null;
  const market=board?{day:board.tradeDate,status:board.dataStatus,issues:board.dataIssues,synced:board.syncedAt,market:board.marketBreadth.avgPctChg,
    volumeChange,marketGap:stockPct!==null&&board.marketBreadth.avgPctChg!==null?stockPct-board.marketBreadth.avgPctChg:null,sector:sector?.avgPctChg??null,up:sector?.advancingCount,total:sector?.stockCount,stock:stockPct,close:aligned?item.close:null,
    excess:stockPct!==null&&sector?stockPct-sector.avgPctChg:null,turnover:valid?.turnoverRatePct??null,pb:valid?.pb??null,pe:valid?.peTtm??null,
    bars:bars.map(b=>({day:b.date,close:b.close,volume:b.volumeLots})),
    timing:!row.day?'发布时间未知':board.tradeDate<row.day?'收盘早于发布，仅作基线':board.tradeDate===row.day?'同日顺序待核，不归因':board.tradeDate<=shanghaiDate(Date.parse(row.e.available))?'发布后、系统取证当日或之前，仅供回看':'系统取证日后的市场观察，未验证因果'}:null;
  const packet={event:row.e,category:row.category,tier:row.tier,reasons:row.reasons,link:direct?row.e.issuer?'发行人':'标题提及':'行业样本',industry,name,symbol,market,financial};
  return {...packet,key:digest(JSON.stringify([rulesVersion,packet]))};
}
export type Packet=ReturnType<typeof connectSignal>;

// Only the completed, unadjusted close that was in the model input may enter
// calibration. Today's session appears in the calendar even before 15:00.
export function radarForecastBase(store:InvestmentStore,symbol:string,event:Evidence,
  market:Pick<NonNullable<Packet['market']>,'status'|'close'|'day'|'synced'>|null,at:string){
  const published=eventCutoff(event),issued=Date.parse(at);
  if(!published || !(Date.parse(event.available)<=issued && issued-Date.parse(published)<86400000) ||
     !market || market.status!=='EOD' || !(market.close && market.close>0) ||
     !(Date.parse(market.day+'T15:00:00+08:00')<=Date.parse(market.synced)&&Date.parse(market.synced)<=issued) ||
     market.day!==store.expectedCloseDay(new Date(issued)))return null;
  const base=store.getDailyBarsKnown(symbol,at).at(-1);
  return base?.date===market.day && base.close===market.close && base.volumeLots>0 ? base:null;
}
