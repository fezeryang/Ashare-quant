import type {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {getShanghaiParts} from '../core/calendar.ts';
import {round,trend,termsOf,matchText,crossSort,type Topic,type CrossScan,type HeatStock} from '../core/crossThemes.ts';
import type {InvestmentStore} from './storage.ts';
import {history,auxiliary,attention,liveRow} from './leaderPulse.ts';
import {baidu,dayTable,candidates,capital,readThs} from './crossData.ts';
import {latestDrivers,announcements} from './strategyThemes.ts';
import {syncCninfoAnnouncements} from './marketService.ts';
import {syncEastmoneyFinancialStatements} from './quantValuationService.ts';
import {completedSessions} from './marketDailyTables.ts';
import {getOffMarket} from './crossOffMarket.ts';

const stamp=()=>new Date().toISOString();
export async function collectCross(store:InvestmentStore,db:DatabaseSync,phase:(s:string)=>void):Promise<CrossScan>{
  const s=store.getLatestMarketSectorSnapshot();
  const cal=completedSessions(store);
  if(!s||!cal.verified||s.recentTradeDates.join()!==cal.dates.join()||s.tradeDate!==cal.dates.at(-1)||
    (s as {dataStatus?:string}).dataStatus!=='EOD')throw Error('需要同步当前完整收盘行情');
  const date=s.tradeDate,prev=cal.dates.at(-2)!;
  const directory=new Map(store.radarDirectory().map(x=>[x.symbol,x]));
  const issues:string[]=[];
  phase('读取五日收盘、融资与 ETF 份额');
  const read=(api:string,params:Record<string,string>={},d=date)=>dayTable(db,api,d,params).catch(e=>{
    issues.push(api+' '+(params.ts_code??d)+' UNAVAILABLE · '+(/429/.test(String(e))?'接口限流':/日期|错配|完整/.test(String(e))?'覆盖或时间未通过校验':'缺失或请求失败'));return [];
  });
  const histories=await Promise.all(cal.dates.map(d=>history(db,d)));
  const prices=histories.map(rows=>new Map(rows.filter(x=>x.amountCny>0&&x.volumeLots>0).map(x=>[x.symbol,x])));
  const latest=prices.at(-1)!;
  if(histories.at(-1)?.length!==s.marketBreadth.universeCount)throw Error('收盘覆盖与快照不一致');
  const [m,md,off]=await Promise.all([read('margin'),read('margin_detail'),getOffMarket(db)]);
  const [curr,old]=await Promise.all([read('fund_share'),read('fund_share',{},prev)]);
  const {funds,stocks}=capital(m,md,curr,old,issues);
  const [index,hotRows,flows,search]=await Promise.all([read('dc_index'),read('ths_hot',{market:'热股'}),
    auxiliary(db,date,'moneyflow').catch(()=>null),baidu().catch(()=>null)]);
  if(!search)issues.push('百度财经热搜 UNAVAILABLE');
  if(!flows)issues.push('主动成交净额 UNAVAILABLE');
  const ths=readThs(hotRows);
  const news=latestDrivers(db,stamp());
  const {items,tags}=candidates(index,ths,news,search?.rows.map(t=>t.title)??[]);
  const topics:Topic[]=[];
  const valid=(code:string)=>{
    const d=directory.get(code);
    return !!d&&!!d.industry&&latest.has(code)&&d.listed<=date&&!/^S?\*?ST|^[NC]/i.test(d.name);
  };
  function add(name:string,origin:string,basis:string,raw:string[]){
    const members=[...new Set(raw.filter(valid))].sort((a,b)=>latest.get(b)!.amountCny-latest.get(a)!.amountCny);
    const industries=new Set(members.map(c=>directory.get(c)!.industry)).size;
    if(industries<2||members.length<3||topics.some(t=>t.name===name))return;
    const series=prices.map(p=>members.flatMap(c=>p.has(c)?[p.get(c)!]:[]));
    if(series.some(r=>!r.length))return;
    const days=series.map((r,i)=>trend(cal.dates[i],r));
    const hits=search?.rows.filter(q=>matchText(q.title,termsOf(name)))??[];
    topics.push({id:'C'+(topics.length+1),name,origin,basis,members,industries,days,events:[],search:hits,overlap:0});
  }
  phase('交叉核对概念成分与热股标签');
  for(let i=0;i<items.length;i+=3){
    const chunk=items.slice(i,i+3);
    const data=await Promise.all(chunk.map(x=>read('dc_member',{ts_code:x.code})));
    chunk.forEach((x,j)=>add(x.name,'东财 '+x.code,x.basis,data[j].map(r=>String(r.con_code))));
  }
  for(const [name,set] of [...tags].sort((a,b)=>b[1].size-a[1].size)){
    if(topics.length>=16)break;
    add(name,'同花顺热股标签','热榜内样本',[...set]);
  }
  if(!topics.length)throw Error('概念成分或跨行业样本不足');
  phase('更新领涨与成交首位公司的公开披露');
  const targets=[...new Set(topics.flatMap(t=>[t.days.at(-1)!.price,t.days.at(-1)!.cash]))].slice(0,18);
  for(let i=0;i<targets.length;i+=3)await Promise.all(targets.slice(i,i+3).map(async symbol=>{
    const last=store.getAnnouncements(symbol,1)[0];
    const promises=await Promise.allSettled([
      !(Date.parse(last?.receivedTime??'')>Date.now()-3600000)?syncCninfoAnnouncements(store,symbol,{strict:true}):undefined,
      !store.getFinancialStatementsAsKnown(symbol,stamp()).length?syncEastmoneyFinancialStatements(store,symbol):undefined]);
    if(promises.some(r=>r.status==='rejected'))issues.push(symbol+' 披露补取不全，仅使用已有材料');
  }));
  phase('匹配东财人气、盘中报价与最新事件');
  const east=await attention().catch(()=>null);
  if(!east)issues.push('东财人气 UNAVAILABLE');
  const symbols=new Set([...ths.keys(),...east?.ranks.keys()??[],...topics.flatMap(t=>t.members)]);
  const hot:HeatStock[]=[],intraday:CrossScan['intraday']={};
  const market=store.getCurrentMarket(),today=getShanghaiParts(new Date()).dateStr;
  for(const symbol of symbols){
    const row=latest.get(symbol),info=directory.get(symbol),h=ths.get(symbol);
    if(!row||!info)continue;
    const q=market?.get(symbol);
    const live=today>date&&q&&liveRow({ts_code:symbol,trade_time:q.eventTime.slice(0,19).replace('T',' '),open:q.openPrice,
      high:q.highPrice,low:q.lowPrice,close:q.lastPrice,pre_close:q.prevClose,vol:Number(q.volumeLots)*100,amount:q.turnoverCny},today,Date.now());
    if(live)intraday[symbol]={pct:round(live.pctChg),amount:round(live.amountCny/1e8),at:live.at};
    const net=flows?.get(symbol),margin=stocks.get(symbol);
    hot.push({symbol,name:info.name,industry:info.industry,east:east?.ranks.get(symbol)??null,ths:h?.rank??null,
      heat:h?.heat??null,terms:h?.terms??[],pct:round(row.pctChg),amount:round(row.amountCny/1e8),volume:round(row.volumeLots/1e4),
      net:net==null?null:round(net),margin:margin==null?null:round(margin)});
  }
  hot.sort(crossSort);
  const prevRow=db.prepare("SELECT body FROM cross_scans WHERE json_extract(body,'$.eastAt') IS NOT NULL ORDER BY at DESC LIMIT 1").get();
  const last:CrossScan|null=prevRow?JSON.parse(String(prevRow.body)):null;
  const at=stamp(),events=latestDrivers(db,at);
  for(const t of topics){
    const names=termsOf(t.name);
    const top=t.days.at(-1)!;
    const leads=[...new Set([top.price,top.cash])];
    const terms=[...names,...leads.map(c=>directory.get(c)!.name).filter(n=>n.length>=3)];
    t.overlap=t.members.filter(c=>east?.ranks.has(c)&&ths.has(c)).length;
    const selected=events.filter(r=>matchText(r.title,terms)||matchText(r.excerpt??'',names));
    t.events=[...selected.filter(e=>e.kind==='新闻').slice(0,6),...selected.filter(e=>e.kind==='政策').slice(0,3),
      ...leads.flatMap(c=>announcements(store,c,[],Date.parse(at)).slice(0,2))].map((e,i)=>({...e,id:t.id+'E'+(i+1),
        themes:[t.id],basis:e.symbol?'公司披露 · '+e.symbol:'词面关联 · 待核'}));
  }
  const policy=events.filter(x=>x.kind==='政策').slice(0,6);
  const recent=events.filter(x=>x.kind==='新闻').slice(0,15);
  const scan:CrossScan={id:randomUUID(),snapshot:s.snapshotId,date,at,issues,funds:{...funds,prev},hot,topics,
    thsTime:[...new Set([...ths.values()].map(t=>t.time))].join(' / '),eastAt:east?.at??null,
    searchAt:search?.at??null,search:search?.rows??[],news:[...policy,...recent].map((e,i)=>({...e,id:'N'+(i+1)})),
    pulseAt:recent[0]?.published??null,intraday,off,
    lastEast:last?.eastAt?{at:last.eastAt,ranks:Object.fromEntries(last.hot.flatMap(x=>x.east?[[x.symbol,x.east]]:[]))}:undefined};
  db.prepare('INSERT INTO cross_scans VALUES (?,?,?)').run(scan.id,at,JSON.stringify(scan));
  db.exec('DELETE FROM cross_scans WHERE id NOT IN (SELECT id FROM cross_scans ORDER BY at DESC LIMIT 8) AND id NOT IN (SELECT scan FROM cross_reports)');
  return scan;
}
