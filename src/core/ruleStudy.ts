import type {DailyBar, MarketAnomalyItem} from '../domain/types.ts';
import {scanMarketAnomalies} from './advancedPortfolio.ts';
import {isTushareSource} from './terminalChart.ts';

export const signals = {
  VOLUME_SURGE:'放量', PRICE_JUMP:'价格跳变', BREAKOUT_20D:'触及边界', HIGH_VOL:'高波动', NORMAL:'未触发',
};
export type Signal = MarketAnomalyItem['signalTag'];
export type RuleStudy = NonNullable<ReturnType<typeof studyRules>>;

// The caller checks the trading calendar. No information outside this interval is used.
export function studyRules(bars:DailyBar[]) {
  if(bars.length<21 || !isTushareSource(bars[0].source) || bars.some((b,i)=>
    b.adjustment!=='QFQ' || b.origin!=='REAL_AUTHORIZED' || b.source!==bars[0].source ||
    (i && bars[i-1].date>=b.date) || ![b.open,b.high,b.low,b.close,b.volumeLots].every(Number.isFinite) ||
    b.volumeLots<=0 || b.low<=0 || b.low>Math.min(b.close,b.open) || b.high<Math.max(b.close,b.open)))return null;
  const samples=bars.slice(20).map((bar,i)=>{
    const window=bars.slice(i,i+21);
    const [row]=scanMarketAnomalies({symbols:['current'],barsBySymbol:{current:window},latestQuotes:{},namesMap:{},updatedAtMap:{}});
    return {index:i+20,from:window[0].date,day:bar.date,row};
  });
  const last=bars.at(-1)!;
  const current=samples.at(-1)!.row;
  const prior=bars.slice(-21,-1);
  const high=Math.max(...prior.map(b=>b.high)),low=Math.min(...prior.map(b=>b.low));
  const trends=[5,20,60].map(days=>{
    const base=bars.at(-1-days);
    return {days,base:base?.date,change:base?(last.close/base.close-1)*100:null};
  });
  const short=trends[0].change!, medium=trends[1].change!;
  const divergent=short*medium<0;
  const trend=divergent?'5 日与 20 日走势分歧':short*medium===0?'5 日或 20 日持平':`5 日与 20 日同步${short>0?'上涨':'下跌'}`;
  const follow=current.breakout20d!=='NONE'
    ? `复核下一收盘是否回到前 20 日${current.breakout20d==='HIGH'?'上沿 '+high.toFixed(2)+' 下方':'下沿 '+low.toFixed(2)+' 上方'}。`
    : divergent?'优先核对短期反向走势是否延续。':current.signalTag==='VOLUME_SURGE'?'复核放量后的价格方向。':
      current.signalTag==='HIGH_VOL'?'优先复核波动与区间回撤。':current.signalTag==='PRICE_JUMP'?'优先核对跳变当日的披露和价格口径。':'跟踪 20 日高低区间。';
  return {samples,current,high,low,trends,trend,divergent,follow};
}

export function studyOutcomes(study:RuleStudy,bars:DailyBar[],signal:Signal) {
  const matches=study.samples.filter(s=>s.row.signalTag===signal);
  let next=0,overlap=0,pending=0;
  const done=matches.flatMap(s=>{
    const end=bars[s.index+5];
    if(!end){pending++;return []}
    if(s.index<next){overlap++;return []}
    next=s.index+5;
    const result=(end.close/bars[s.index].close-1)*100;
    return [{...s,result,end:end.date}];
  });
  const sorted=done.map(r=>r.result).sort((a,b)=>a-b);
  const n=done.length;
  const median=n?(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2:null;
  return {matches:matches.length,done,pending,overlap,median,up:sorted.filter(n=>n>0).length};
}

export function summarizeRules(bars:DailyBar[]) {
  const study=studyRules(bars);
  if(!study)return '';
  const {current,trend,follow}=study;
  const outcome=studyOutcomes(study,bars,current.signalTag);
  const n=outcome.done.length;
  const context=current.signalTag==='NORMAL'?'':`选区内同标签有 ${n} 次独立观察期已结束，${outcome.up} 次上涨。${n<5?'样本稀少。':''}`;
  return `${trend}。20 日扫描${signals[current.signalTag]}，异动分 ${current.anomalyScore.toFixed(1)}。${follow}${context}`;
}
