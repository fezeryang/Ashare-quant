import type {LabDay,LabListing,LabPrice} from '../server/strategyHistory.ts';

export const labRules=[
  {id:'ST-03',name:'板块超跌共振',filter:'行业至少 8 股，均跌 ≥ 2%，上涨不超过 20%。个股当日跌幅 ≥ 3%、近三日跌幅 ≥ 5%，成交额达到此前五日均值的 1.1 倍。按行业与个股当日合计跌幅排序。'},
  {id:'ST-04',name:'人气股超跌',filter:'前十日曾单日涨 ≥ 6%，近十日高点回撤 8% 至 25%，三日跌 ≥ 4%，成交额 ≥ 3 亿元。以此前最大涨幅加回撤幅度排序。人气仅取量价代理，公告风险未核。'},
  {id:'ST-01',name:'主流延续',filter:'行业至少 8 股，均涨 ≥ 1.5%，上涨占比 ≥ 70%。个股三日涨幅 3% 至 18%，今日上涨、成交额高于此前五日均值。按三日涨幅与行业涨幅之和排序。'},
  {id:'ST-02',name:'同行补涨',filter:'行业至少 8 股，均涨 ≥ 1.5%，上涨占比 ≥ 70%。个股三日涨幅在 −3% 至 1%，今日上涨但弱于行业。按今日落后行业幅度排序，仅作行业代理。'},
  {id:'ST-05',name:'弱转强确认',filter:'昨日跌 ≥ 3%，今日涨 ≥ 3%、收盘位于日内区间上四分之一，成交额达到此前五日均值的 1.2 倍。按两日涨跌幅之差排序。'},
] as const;
export type LabRule=typeof labRules[number]['id'];
export const labVersion='close-open-1.0';
export type LabConfig={hold:1|3|5;cost:number;sellExtra:number;window:60|130|260};
export type LabSignal={symbol:string;name:string;industry:string;move:number;three:number;peakDrop:number;volumeRatio:number;amount:number;sectorMove:number;advancing:number;priorMax:number;score:number};
export type SignalDay={date:string;eligible:number;listed:number;observed:number;missingLimit:number;advancing:number;
  signals:Record<LabRule,{count:number;picks:LabSignal[]}>};
type Momentum={returns:number[];amounts:number[];index:number};
const pct=(ratio:number)=>(ratio-1)*100;
const round=(v:number)=>Math.round(v*10000)/10000;
export function signalEngine(listings:LabListing[]){
  const directory=new Map(listings.map(x=>[x.symbol,x]));
  if(directory.size!==listings.length)throw Error('证券目录重复');
  const trails=new Map<string,Momentum>();
  let last='',index=0;
  return (day:LabDay):SignalDay=>{
    if(day.date<=last)throw Error('交易日顺序异常');
    last=day.date;index++;
    type Group={sum:number;n:number;up:number};
    const groups=new Map<string,Group>();
    const matched:LabPrice[]=[];
    let advancing=0,missingLimit=0,eligible=0;
    const seen=new Set<string>();
    for(const r of day.rows){
      if(seen.has(r.symbol))throw Error('同一证券存在重复日线');
      seen.add(r.symbol);
      const company=directory.get(r.symbol);
      if(!company?.listed||company.listed>day.date||!company.industry||company.industry==='未分类'||
        ![r.preClose,r.close,r.open,r.volumeLots,r.amountCny].every(v=>Number.isFinite(v)&&v>0))continue;
      const g=groups.get(company.industry)??{sum:0,n:0,up:0};
      g.sum+=pct(r.close/r.preClose);g.n++;
      if(r.close>r.preClose){g.up++;advancing++}
      if(!r.upper||!r.lower)missingLimit++;
      groups.set(company.industry,g);matched.push(r);
    }
    const candidates=Object.fromEntries(labRules.map(r=>[r.id,[] as LabSignal[]])) as Record<LabRule,LabSignal[]>;
    for(const r of matched){
      const {name,industry}=directory.get(r.symbol)!;
      const g=groups.get(industry)!;
      let history=trails.get(r.symbol);
      if(!history||history.index!==index-1)history={returns:[],amounts:[],index};
      const rs=history.returns,amounts=history.amounts;
      const ratio=r.close/r.preClose;
      if(rs.length===10&&r.amountCny>=1e8&&r.upper&&r.lower&&r.close<r.upper&&r.close>r.lower){
        eligible++;
        const sectorMove=g.sum/g.n,up=100*g.up/g.n;
        const move=pct(ratio),three=pct(ratio*rs[9]*rs[8]),priorMax=pct(Math.max(...rs));
        const volumeRatio=r.amountCny*5/(amounts[5]+amounts[6]+amounts[7]+amounts[8]+amounts[9]);
        let peak=1,x=1;
        for(const value of rs){x*=value;peak=Math.max(peak,x)}
        const peakDrop=pct(x*ratio/peak);
        function add(id:LabRule,score:number){
          candidates[id].push({symbol:r.symbol,name,industry,move:round(move),three:round(three),priorMax:round(priorMax),peakDrop:round(peakDrop),
            volumeRatio:round(volumeRatio),amount:r.amountCny,sectorMove:round(sectorMove),advancing:round(up),score:round(score)});
        }
        if(g.n>=8&&sectorMove<=-2&&up<=20&&move<=-3&&three<=-5&&volumeRatio>=1.1)add('ST-03',-sectorMove-move);
        if(priorMax>=6&&peakDrop<=-8&&peakDrop>=-25&&three<=-4&&r.amountCny>=3e8)add('ST-04',priorMax-peakDrop);
        if(g.n>=8&&sectorMove>=1.5&&up>=70&&move>0){
          if(three>=3&&three<=18&&volumeRatio>=1)add('ST-01',three+sectorMove);
          if(three>=-3&&three<=1&&move<sectorMove)add('ST-02',sectorMove-move);
        }
        if(pct(rs[9])<=-3&&move>=3&&r.high>r.low&&(r.close-r.low)/(r.high-r.low)>=.75&&volumeRatio>=1.2)add('ST-05',move-pct(rs[9]));
      }
      rs.push(ratio);amounts.push(r.amountCny);
      if(rs.length>10){rs.shift();amounts.shift()}
      history.index=index;trails.set(r.symbol,history);
    }
    const signals={} as SignalDay['signals'];
    for(const {id} of labRules){
      const rows=candidates[id].sort((a,b)=>b.score-a.score||b.amount-a.amount||a.symbol.localeCompare(b.symbol));
      signals[id]={count:rows.length,picks:rows.slice(0,5)};
    }
    return {date:day.date,signals,eligible,listed:listings.filter(l=>l.listed<=day.date).length,observed:matched.length,
      missingLimit,advancing:matched.length?round(advancing*100/matched.length):0};
  };
}

export type LabTxn={symbol:string;name:string;action:'买入'|'卖出'|'放弃'|'延后';reason:string;price:number|null;signal:string;
  value:number;fees:number;entry?:string;result?:number;days?:number};
export type LabPoint={date:string;nav:number;benchmark:number|null;drawdown:number;daily:number;cash:number;fees:number;
  signals:SignalDay['signals'][LabRule];positions:{symbol:string;name:string;value:number;weight:number;held:number;entry:string}[];
  trades:LabTxn[];stale:string[];eligible:number;observed:number;advancing:number;missingLimit:number};
type Lot={symbol:string;name:string;value:number;cost:number;entry:string;signal:string;index:number};
export function portfolioSimulation(id:LabRule,config:LabConfig){
  if(![1,3,5].includes(config.hold)||![config.cost,config.sellExtra].every(v=>Number.isFinite(v)&&v>=0&&v<=100))throw Error('参数无效');
  let prev:SignalDay|undefined,cash=1,nav=1,peak=1,benchmark:number|null=1;
  const book=new Map<string,Lot>(),points:LabPoint[]=[];
  const buyCost=config.cost/10000,sellCost=(config.cost+config.sellExtra)/10000;
  return {
    step(day:LabDay,signals:SignalDay,prices:Map<string,LabPrice>){
      const {date}=day,i=points.length;
      if(signals.date!==date||(prev&&prev.date>=date))throw Error('截面时点错误');
      const trades:LabTxn[]=[],stale:string[]=[];
      const old=nav;
      for(const [symbol,lot] of book){
        const r=prices.get(symbol);
        // Link the previous marked position through the exchange reference price.
        if(!r||!(r.open>0&&r.preClose>0&&r.close>0))stale.push(symbol);
        else lot.value*=r.open/r.preClose;
        if(i-lot.index<config.hold)continue;
        const reason=!r||stale.includes(symbol)?'缺开盘价':!r.volumeLots?'无成交':!r.lower?'缺跌停价':r.open<=r.lower?'开盘跌停':'';
        const fees=reason?0:lot.value*sellCost;
        const proceeds=lot.value-fees;
        trades.push({symbol,name:lot.name,action:reason?'延后':'卖出',reason:reason||'持有期满',price:r?.open??null,
          signal:lot.signal,entry:lot.entry,days:i-lot.index,value:reason?0:lot.value,fees,result:reason?undefined:pct(proceeds/lot.cost)});
        if(!reason){cash+=proceeds;book.delete(symbol)}
      }
      const opening=cash+[...book.values()].reduce((s,p)=>s+p.value,0);
      // One slot per selected symbol. A blocked entry is never replaced by a lower rank.
      for(const p of prev?.signals[id].picks??[]){
        const symbol=p.symbol,r=prices.get(symbol);
        const reason=book.has(symbol)?'已持仓':book.size>=5?'仓位已满':cash<1e-8?'现金不足':
          !r||!(r.open>0&&r.close>0)?'缺开盘价':!r.volumeLots?'无成交':!r.upper?'缺涨停价':r.open>=r.upper?'开盘涨停':'';
        const cost=reason?0:Math.min(cash,opening/5);
        const value=cost/(1+buyCost);
        trades.push({symbol,name:p.name,signal:prev!.date,action:reason?'放弃':'买入',reason:reason||'前收盘入选',price:r?.open??null,value,fees:cost-value});
        if(reason)continue;
        cash-=cost;
        book.set(symbol,{symbol,name:p.name,value,cost,entry:date,signal:prev!.date,index:i});
      }
      for(const [symbol,lot] of book){
        const r=prices.get(symbol);
        if(r&&!stale.includes(symbol))lot.value*=r.close/r.open;
      }
      nav=cash+[...book.values()].reduce((s,p)=>s+p.value,0);peak=Math.max(peak,nav);
      if(prev&&benchmark!=null){
        const b=day.benchmark;
        benchmark=b?benchmark*b.close/(i===1?b.open:b.preClose):null;
      }
      const positions=[...book.values()].map(l=>({symbol:l.symbol,name:l.name,value:l.value,entry:l.entry,held:i-l.index,weight:l.value*100/nav}));
      const fees=trades.reduce((s,t)=>s+t.fees,0);
      points.push({date,nav,benchmark,drawdown:pct(nav/peak),daily:pct(nav/old),cash,fees,signals:signals.signals[id],positions,trades,stale,
        eligible:signals.eligible,observed:signals.observed,advancing:signals.advancing,missingLimit:signals.missingLimit});
      prev=signals;
    },
    summary(){
      const transactions=points.flatMap(d=>d.trades);
      const closed=transactions.filter(t=>t.action==='卖出');
      const total=points.filter(d=>d.signals.count>0).length;
      return {id,points,net:pct(nav),benchmark:benchmark==null?null:pct(benchmark),drawdown:Math.min(...points.map(d=>d.drawdown),0),
        incomplete:points.filter(d=>d.stale.length>0).length,cost:100*points.reduce((s,d)=>s+d.fees,0),
        opened:transactions.filter(t=>t.action==='买入').length,closed:closed.length,positive:closed.filter(t=>t.result!>0).length,
        blocked:transactions.filter(t=>t.action==='放弃'||t.action==='延后').length,signalDays:total,quietDays:points.length-total,remaining:book.size};
    }
  };
}
export type LabCurve=ReturnType<ReturnType<typeof portfolioSimulation>['summary']>;
export type LabResult={config:LabConfig;version:string;fingerprint:string;at:string;received:string;calendar:string[];
  ranges:{name:string;curves:LabCurve[]}[];directory:number};
export function runStrategyStudy(listings:LabListing[],dates:string[],read:(date:string)=>LabDay,config:LabConfig){
  if(dates.length<30)throw Error('连续截面不足 30 日');
  const screen=signalEngine(listings);
  const first=Math.max(10,dates.length-config.window);
  const split=first+Math.floor((dates.length-first)*.7);
  const batches=[{name:'全段',start:first},{name:'前 70%',start:first},{name:'后 30% 留出',start:split}].map(b=>({
    ...b,books:labRules.map(r=>portfolioSimulation(r.id,config)),
  }));
  for(const [i,date] of dates.entries()){
    const day=read(date);
    if(day.date!==date)throw Error('读取日与信号日不符');
    const signals=screen(day);
    if(i<first)continue;
    const prices=new Map(day.rows.map(x=>[x.symbol,x]));
    for(const [j,b] of batches.entries()){
      if(i<b.start||(j===1&&i>=split))continue;
      for(const book of b.books)book.step(day,signals,prices);
    }
  }
  return batches.map(b=>({name:b.name,curves:b.books.map(v=>v.summary())}));
}
