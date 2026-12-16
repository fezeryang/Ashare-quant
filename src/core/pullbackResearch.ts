import type {SourceRow} from './strategyResearch';
export type PullbackView={report:PullbackReport|null;phase:string;error:string;resume?:boolean};
export type PullbackNote={
  symbol:string; state:string; reason:string; counter:string; confirm:string; invalidate:string; gap:string;
  refs:string[];
};
export type PullbackReport={
  id:string; snapshotId:string; tradeDate:string; inputAt:string; at:string; model:string; tokens:number;
  market:string; review:string; stocks:PullbackNote[]; sources:SourceRow[]; hash:string;
  paths:{symbol:string; attention:number|null; hotAt:string|null; net:number|null;
    days:{date:string;close:number;vol:number;amount:number;pct:number}[]}[];
};

/** Compare current claims only. Confirmation and invalidation describe future scenarios. */
export function auditPullback(note:PullbackNote, multiple:number|null, days:{vol:number}[]){
  const issues:{label:string;detail:string}[]=[];
  const last=days.at(-1)?.vol, prev=days.at(-2)?.vol;
  const ratio=last!=null&&prev!=null&&prev>0?last/prev:null;
  const direction=note.state.match(/放量|缩量/)?.[0];
  const conflicts=(n:number)=>direction==='放量'?n<1:n>1;
  if(direction&&(multiple==null||conflicts(multiple))){
    const comparison=multiple!=null&&ratio!=null&&conflicts(ratio)
      ?'两种口径均不支持':'需要核对比较基准，暂不能确认';
    issues.push({label:'量能口径待核',detail:
      `当日量为此前有效日均量的 ${multiple?.toFixed(2)??'—'} 倍，为上一有效日的 ${ratio?.toFixed(2)??'—'} 倍。${comparison}“${direction}”。`});
  }
  if(/(?:主动净额|净流出|净流入|净额负值)[^。；，]{0,12}(?:收窄|扩大|转正|转负|连续|持续)/.test([note.state,note.reason,note.counter].join('。'))){
    issues.push({label:'资金变化待核',detail:'入模材料只提供当日主动净额，无法核实相对前日的变化。'});
  }
  if(/(?:事件|公告|消息|政策).*(?:冲击|推动|驱动|引发|导致|带动)/.test(note.state)){
    issues.push({label:'事件归因待核',detail:'公告与行情的时间顺序不能单独证明因果，事件影响仍是假设。'});
  }
  return issues;
}
