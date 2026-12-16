import type {AdjustmentType,Timeframe} from '../domain/types';

export const workspaces = ['market','terminal','intel','stock','strategy','quant','ledger','review','settings'] as const;
export type Space = typeof workspaces[number];
export interface WorkspaceContext {
  space: Space;
  symbol: string;
  sector: string;
  portfolio: string;
  timeframe: Timeframe;
  adjustment: AdjustmentType;
  range?: {from:string;to:string};
  task:string;
  view:string;
  asOf?:string;
  minuteDate?:string;
  disclosure?:string;
  forecast?:string;
  track?:string;
  page?:number;
}
const stockViews=['stock-forecast','harness','impact','factor-qa'];
function canonical(c:WorkspaceContext){
  if(c.space==='intel'){
    if(stockViews.includes(c.view))c.space='stock';
    else if(['skills','security'].includes(c.view))c.space='settings';
    else if(c.view==='sources'||(!c.view&&c.disclosure))c.view='events';
    else if(!['','search','events','short-term'].includes(c.view)&&!/^event-[a-f0-9]{64}$/.test(c.view))c.view='';
  }
  if(c.space==='stock'&&!stockViews.includes(c.view))c.view='';
  if(c.space!=='stock'||c.view!=='stock-forecast')c.forecast=undefined;
  if(!(c.space==='intel'&&c.view==='events'||c.space==='stock'&&c.view==='harness'))c.disclosure=undefined;
  if(!c.disclosure||c.view!=='events')c.page=undefined;
  if(c.space!=='intel'||c.view!=='search')c.track=undefined;
  return c;
}
export const validSymbol = (s:string) => /^\d{6}\.(SH|SZ|BJ)$/.test(s);
function validDate(s:string) {
  return /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
}

export function parseWorkspace(search:string): WorkspaceContext {
  const params=new URLSearchParams(search);
  const get=(key:string)=>params.get(key)?.trim().slice(0,96) || '';
  const symbol=get('symbol').toUpperCase(), space=get('space') as Space;
  const from=get('from'), to=get('to'), tf=get('tf');
  return canonical({
    space:workspaces.includes(space)?space:'market',symbol:validSymbol(symbol)?symbol:'600519.SH',
    sector:get('sector'),portfolio:/^[\w-]+$/.test(get('portfolio'))?get('portfolio'):'p-readonly-main',
    timeframe:tf==='month'||tf==='week'?tf:'day', adjustment:get('adj')==='NONE'?'NONE':'QFQ',
    range:validDate(from)&&validDate(to)&&from<=to?{from,to}:undefined,
    forecast:/^stkf-[a-f0-9]{8}$/.test(get('forecast'))?get('forecast'):undefined,
    track:/^[a-f0-9]{64}$/.test(get('track'))?get('track'):undefined,
    page:/^[1-9]\d{0,4}$/.test(get('page'))?Number(get('page')):undefined,
    task:get('task'), view:get('view'),
    disclosure:/^\d{4,32}$/.test(get('disclosure'))?get('disclosure'):undefined,
    minuteDate:space==='terminal' && get('view').startsWith('m-') && validDate(get('date'))?get('date'):undefined
  });
}
export function workspaceURL(c:WorkspaceContext) {
  const q=new URLSearchParams({space:c.space,symbol:c.symbol,tf:c.timeframe,adj:c.adjustment});
  if(c.portfolio!=='p-readonly-main')q.set('portfolio',c.portfolio);
  if(c.forecast)q.set('forecast',c.forecast);
  if(c.track)q.set('track',c.track);
  if(c.page)q.set('page',String(c.page));
  if(c.disclosure)q.set('disclosure',c.disclosure);
  if(c.minuteDate)q.set('date',c.minuteDate);
  if(c.range){q.set('from',c.range.from);q.set('to',c.range.to)}
  for(const k of ['sector','task','view'] as const) if(c[k])q.set(k,c[k]);
  return '?'+q;
}
export function updateWorkspace(prev:WorkspaceContext, patch:Partial<WorkspaceContext>) {
  const next={...prev,...patch};
  if(!validSymbol(next.symbol)) return prev;
  if(prev.space!==next.space && !('view' in patch))next.view='';
  if((next.symbol!==prev.symbol || next.timeframe!==prev.timeframe)&&!('range' in patch)) next.range=undefined;
  if(!('task' in patch) && (next.symbol!==prev.symbol || next.timeframe!==prev.timeframe || next.adjustment!==prev.adjustment ||
      next.range?.from!==prev.range?.from || next.range?.to!==prev.range?.to || next.portfolio!==prev.portfolio)) next.task='';
  if(next.symbol!==prev.symbol){
    if(!('forecast' in patch))next.forecast=undefined;
    if(!('disclosure' in patch))next.disclosure=undefined;
    if(!('track' in patch))next.track=undefined;
    if(!('sector' in patch))next.sector='';
    if(!('view' in patch)&&next.view.startsWith('event-'))next.view='';
  }
  if((next.view!==prev.view||next.space!==prev.space)&&!('disclosure' in patch))next.disclosure=undefined;
  if((next.disclosure!==prev.disclosure||next.symbol!==prev.symbol)&&!('page' in patch))next.page=undefined;
  if(next.space!=='terminal' || !next.view.startsWith('m-'))next.minuteDate=undefined;
  return canonical(next);
}
