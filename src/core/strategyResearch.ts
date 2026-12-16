import type { SectorStructureItem, SectorConstituentMove } from '../domain/types';

export const strategyModel = 'deepseek-v4-pro';
export const topics = ['市场与双环','行业主线','龙头与梯队','领涨榜','领跌榜'] as const;
export type Topic = typeof topics[number] | '题材与催化';
export interface Finding {
  topic: Topic;
  judgment: string;
  evidence: string[];
  counter: string;
  confirm: string;
  invalidate: string;
  gap: string;
}
export interface SourceRow {
  id: string;
  label: string;
  source: string;
  details: string;
  url?: string;
  published?: string;
  available?: string;
  hash?: string;
}
export interface StrategyResearch {
  version: 2;
  study?: import('./strategyThemes').ThemeStudy;
  theme?:string;
  coverage?:{financial:number;monitored:number;events:number;notices:number;pdf:number};
  marketAsOf?:string;
  review: string;
  snapshotId: string;
  status: string;
  asOf: string;
  digest: string;
  findings: Finding[];
  sources: SourceRow[];
  gaps: string[];
  // Frozen chart coordinates, never rederived from the current market.
  industries: {id:string; name:string; day:number; three:number|null; five:number|null; breadth:number}[];
  movers: {name:string; symbol:string; day:number; amount:number}[];
}

// Equal eligibility in each window. The union is a sampling rule, not a leadership score.
export function comparisonSet(sectors: SectorStructureItem[], count=5) {
  const selected=new Set<SectorStructureItem>();
  for(const field of ['avgPctChg','threeDayAvgPctChg','fiveDayAvgPctChg','totalTurnoverCny'] as const) {
    sectors.filter(s=>s[field]!=null).sort((a,b)=>b[field]!-a[field]!).slice(0,count).forEach(s=>selected.add(s));
  }
  return [...selected];
}
export function frontRow(s:SectorStructureItem) {
  const rows=s.topGainers.filter(x=>x.pctChg>0);
  const largest=(field:'turnoverCny'|'threeDayPctChg'|'consecutiveLimitUps')=>
    rows.filter(x=>x[field]!=null).sort((a,b)=>b[field]!-a[field]!)[0];
  return [...new Set([rows[0],largest('turnoverCny'),largest('threeDayPctChg'),largest('consecutiveLimitUps'),rows[1]])]
    .filter((x):x is SectorConstituentMove=>!!x);
}

// Keep the model response intact. These checks travel with the exported report.
export function auditFinding(f:Finding,packet:StrategyResearch){
  const text=[f.judgment,f.counter,f.confirm,f.invalidate,f.gap].join('\n');
  const notes:string[]=[];
  const ids=[...new Set(text.match(/(?<![a-zA-Z\d])[TSFANPBXR]\d+(?!\d)/g)??[])];
  const extra=ids.filter(id=>!f.evidence.includes(id)&&packet.sources.some(x=>x.id===id));
  if(extra.length)notes.push('正文提及 '+extra.join('、')+'，未列入本项引用。下方可另查原始输入。');
  const unknown=ids.filter(id=>!packet.sources.some(x=>x.id===id));
  if(unknown.length)notes.push('输入中找不到 '+unknown.join('、')+'，相关表述无法核实。');
  if(f.topic==='市场与双环'&&/(?:5|五)\s*(?:个)?(?:有效)?日均量/.test(text))
    notes.push('下文均量口径有误。相对成交额的分母为五日窗口内本日之前的有效日平均成交额，最多四天。');
  if(/无(?:匹配|公司|相关)*公告|与行情无关/.test(text))
    notes.push('公告只覆盖入选样本。未匹配无法证明没有公告，标题不足以判断与行情无关。');
  const midnight=packet.study?.events.filter(x=>x.symbol&&f.evidence.includes(x.id)&&/T16:00:00(?:\.000)?Z$/.test(x.published));
  if(midnight?.length)notes.push('按上海时间，'+midnight.map(x=>x.id+' 记录于 '+new Date(Date.parse(x.published)+28800000).toISOString().slice(0,10)+' 零点').join('，')+'。无法据此确定前晚发布的具体时刻。');
  return {topic:f.topic,notes,extra};
}
