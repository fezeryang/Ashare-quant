import type {InvestmentStore} from './storage.ts';
import {evaluateClose,issueDay,type EvaluationRow} from '../core/predictionEvaluation.ts';
import {validTradingDate} from '../core/quoteTime.ts';
import {makeObservation, type CloseEvidence,type SavedObservation} from './evaluationArchive.ts';

export const atClose = (day:string) => Date.parse(day+'T15:00:00+08:00');
export const positive = (n:unknown): n is number => typeof n==='number' && Number.isFinite(n) && n>0;
export function eligibleBar(b:CloseEvidence,day:string,asOf:number){
  const received=Date.parse(b.receivedAt);
  return b.date===day && b.origin==='REAL_AUTHORIZED' && /^Tushare\b/i.test(b.source) &&
    [b.open,b.high,b.low,b.close,b.volumeLots].every(positive) &&
    b.low<=Math.min(b.open,b.close) && b.high>=Math.max(b.open,b.close) &&
    atClose(day)<=received && received<=asOf;
}

export function validSequence(row:EvaluationRow,sessions:string[]) {
  const issue=Date.parse(row.published);
  return sessions.length===row.n && sessions.every((day,i)=>validTradingDate(day) &&
    day>(i?sessions[i-1]:row.baseDate) && (row.source==='RADAR'
      ? day>issueDay(row.published) : Date.parse(day+'T09:15:00+08:00')>issue));
}

export function setDue(row:EvaluationRow,day:string){
  row.due=day;
  row.leadHours=(atClose(day)-Date.parse(row.published))/3600000;
}

export function fail(row:EvaluationRow,reason:string,missing=false) {
  row.status=missing?'MISSING':'INVALID';
  row.reason=reason;
  row.result=null;
  row.close=null;
  row.settled=null;
  row.quoteSource='';
  row.received=null;
}

export function applyObservation(row:EvaluationRow,obs:SavedObservation,now:number) {
  const last=obs.prices.at(-1);
  const at=Date.parse(obs.evaluatedAt);
  const expected=row.source==='RADAR'?obs.sessions:obs.sessions.slice(-1);
  if (!last || !row.rule || !positive(row.base) || !validSequence(row,obs.sessions) ||
      !(at<=now) || expected.length!==obs.prices.length ||
      !obs.prices.every((b,i)=>eligibleBar(b,expected[i],at))) {
    return fail(row,'历史结果与签发时点、收盘证据不符');
  }
  setDue(row,last.date);
  row.close=last.close;
  row.quoteSource=last.source;
  row.received=last.receivedAt;
  row.settled=obs.evaluatedAt;
  row.result=evaluateClose(row.rule,row.base,last.close);
  row.status=row.result.hit===null?'TIE':row.result.hit?'HIT':'MISS';
  row.reason=row.status==='TIE'?'最高方向权重并列，仅计入三类误差':'';
}

export class EvaluationMarket {
  private calendar: Map<string, number>;
  private bars=new Map<string,Map<string,CloseEvidence>>();
  constructor(private store:InvestmentStore, readonly now:number) {
    const rows=store.getForecastConnection().prepare(
      "SELECT cal_date,is_open,updated_at FROM trading_calendar WHERE exchange='SSE'"
    ).all();
    this.calendar=new Map(rows.filter(r=>Date.parse(String(r.updated_at))<=now)
      .map(r=>[String(r.cal_date), Number(r.is_open)]));
  }

  sessions(published:string,n:number,radar=false) {
    const issue=Date.parse(published);
    const list:string[]=[];
    for (let i=radar?1:0; i<=160 && list.length<n; i++) {
      const day=issueDay(new Date(issue+i*86400000).toISOString());
      if (Date.parse(day+'T09:15:00+08:00')<=issue) continue;
      const mark=this.calendar.get(day);
      if(mark!==0 && mark!==1) break;
      if(mark)list.push(day);
    }
    return list;
  }

  private price(symbol:string,date:string) {
    if(!this.bars.has(symbol)) {
      const bars=this.store.getDailyBarsKnown(symbol,new Date(this.now).toISOString());
      this.bars.set(symbol,new Map(bars.map(b=>[b.date,b])));
    }
    const bar=this.bars.get(symbol)!.get(date);
    return bar && eligibleBar(bar,date,this.now) ? bar : null;
  }

  prepare(row:EvaluationRow, sessions:string[], manual=false): SavedObservation|undefined {
    if (!row.rule || !positive(row.base)) {
      fail(row,'基准或判据无效');
      return;
    }
    if(sessions.length!==row.n){
      fail(row,'交易日历不完整，未跳过缺失日期',true);
      return;
    }
    if(!validSequence(row,sessions)){
      fail(row,'观察窗口与发布时间不符');
      return;
    }
    const due=sessions.at(-1)!;
    setDue(row,due);
    if(atClose(due)>this.now) {
      row.status='PENDING';
      row.reason='';
      return;
    }
    if (manual && this.calendar.get(due)!==1) {
      fail(row,'冻结到期日休市或日历待补',true);
      return;
    }
    // Radar's published contract requires all three observations. Other sources score the end close.
    const prices:CloseEvidence[]=[];
    for (const d of row.source==='RADAR'?sessions:[due]) {
      const bar=this.price(row.symbol,d);
      if(!bar) {
        fail(row,d+' 缺有效未复权收盘或无成交，补价后可重试',true);
        return;
      }
      prices.push(bar);
    }
    row.status='READY';
    row.reason='已到期，收盘证据可用';
    return makeObservation(row,sessions,prices,this.now);
  }
}
