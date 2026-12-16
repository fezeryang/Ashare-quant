import { isTushareSource } from './terminalChart.ts';
import type { AnnouncementItem, MarketTerminalBundle, TerminalResearchContext } from '../domain/types';

export type ChartScope = Pick<TerminalResearchContext, 'symbol' | 'timeframe' | 'adjustment'> &
  { range?: { from: string; to: string } };

export const chartKey = (c: ChartScope) =>
  [c.symbol, c.timeframe, c.adjustment, c.range?.from, c.range?.to].join('|');

export function chartLabel(scope: ChartScope) {
  const period = { day: '日线', week: '周线', month: '月线' }[scope.timeframe];
  const adj = { QFQ: '前复权', NONE: '不复权', HFQ: '后复权' }[scope.adjustment];
  return [period, adj, scope.range ? scope.range.from + ' 至 ' + scope.range.to : '最近 20 根'].join(' · ');
}

export function shanghaiDay(iso: string) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms + 8 * 3600000).toISOString().slice(0, 10) : '';
}

function timeOf(value: string) {
  // Never interpret an unzoned input in the browser's local timezone.
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    || shanghaiDay(value.slice(0,10)) !== value.slice(0,10)) return NaN;
  return Date.parse(value);
}

export function inspectInterval(data: Pick<MarketTerminalBundle, 'bars' | 'symbol' | 'timeframe' | 'adjustment' | 'syncedAt'>, scope: ChartScope, now = Date.now()) {
  if (data.symbol !== scope.symbol || data.timeframe !== scope.timeframe || data.adjustment !== scope.adjustment)
    throw Error('标的、周期或复权口径与选择不符，请刷新行情。');
  if (!(timeOf(data.syncedAt) <= now)) throw Error('行情响应时间无效或晚于本机时间，请检查时钟。');
  if (!Array.isArray(data.bars)) throw Error('未取得有效行情序列。');
  const { range } = scope;
  const bars = range
    ? data.bars.filter(b => b.date >= range.from && b.date <= range.to)
    : data.bars.slice(-20);
  if (bars.length < 2) throw Error('区间至少需要两根有效 K 线。');
  const first = bars[0], last = bars[bars.length - 1];
  if (range && (first.date !== range.from || last.date !== range.to))
    throw Error('未覆盖所选区间的首尾 K 线，请缩小区间。');
  const today = shanghaiDay(data.syncedAt);
  let peak = first.close, drawdown = 0, high = first.high, low = first.low;
  let peakDate = first.date, peakAt = '', troughAt = '';
  for (const [i, b] of bars.entries()) {
    if (!['REAL_PUBLIC_PROBE','REAL_AUTHORIZED','DELAYED'].includes(b.origin)
      || b.adjustment !== scope.adjustment || typeof b.source !== 'string' || !b.source.trim() || !today || b.date > today
      || b.source !== first.source || b.origin !== first.origin
      || !Number.isFinite(b.volumeLots) || b.volumeLots < 0
      || !/^\d{4}-\d{2}-\d{2}$/.test(b.date) || shanghaiDay(b.date) !== b.date
      || (i > 0 && b.date <= bars[i - 1].date)
      || ![b.open, b.close, b.high, b.low].every(v => Number.isFinite(v) && v > 0)
      || b.high < Math.max(b.open,b.close) || b.low > Math.min(b.open,b.close))
      throw Error('K 线来源、日期、价格或复权口径异常，已停止计算。');
    high = Math.max(high, b.high);
    low = Math.min(low, b.low);
    if (b.close >= peak) { peak = b.close; peakDate = b.date; }
    const decline = b.close / peak - 1;
    if (decline < drawdown) { drawdown = decline; peakAt = peakDate; troughAt = b.date; }
  }
  const changePct = 100 * (last.close / first.close - 1);
  if (!Number.isFinite(changePct)) throw Error('区间价格比例异常。');
  return {
    from: first.date, to: last.date, count: bars.length,
    open: first.open, base: first.close, high, low, close: last.close,
    changePct, drawdownPct: 100 * drawdown, peakAt, troughAt,
    sources: first.source, origin: first.origin, bars,
    delayed: first.origin === 'DELAYED', syncedAt: data.syncedAt,
  };
}

// Show recent disclosures separately from chart calculations. This is a present-day
// lookup, never a reconstruction of what was known during a historical interval.
export function inspectDisclosures(items: AnnouncementItem[], symbol: string, now: number) {
  const seen = new Set<string>();
  return items.filter(a => {
    const published = timeOf(a.disclosedTime), received = timeOf(a.receivedTime);
    if (a.secCode !== symbol.split('.')[0] || a.source !== 'CNINFO' || !a.announcementId?.trim()
      || !a.title?.trim() || ('symbol' in a && a.symbol !== symbol) || published > received
      || !['REAL_PUBLIC_PROBE', 'REAL_AUTHORIZED', 'DELAYED'].includes(a.origin)
      || !Number.isFinite(published) || published > now || !Number.isFinite(received) || received > now
      || seen.has(a.announcementId)) return false;
    seen.add(a.announcementId);
    return true;
  }).sort((a,b) => Date.parse(b.disclosedTime) - Date.parse(a.disclosedTime)).slice(0,5);
}

export function safeDisclosureLink(url: string) {
  try {
    const link = new URL(url);
    if (link.protocol === 'https:' && ['www.cninfo.com.cn','static.cninfo.com.cn'].includes(link.host)
      && !link.username && !link.password && !link.search && !link.hash && /\.pdf$/i.test(link.pathname)) return link.href;
  } catch { /* Missing/invalid sources have no clickable link. */ }
  return undefined;
}

type BreadthCounts={up:number;flat:number;down:number;total:number};
export type BreadthEvidence={symbol:string;day:string;name:string;stock:number;industry:number;overall:number;
  group:BreadthCounts;market:BreadthCounts};

// Rebuild the comparison from counts. Never trust saved shares or narrative text.
export function readBreadth(raw:BreadthEvidence,symbol:string,day:string){
  const {name,stock,industry,overall}=raw;
  if(raw.symbol!==symbol || raw.day!==day || typeof name!=='string' || !name.trim() || name.length>64 ||
      ![stock,industry,overall].every(Number.isFinite))return null;
  function breadth(c:BreadthCounts){
    if(!c)return null;
    const {up,flat,down,total}=c;
    if(![up,flat,down,total].every(n=>Number.isSafeInteger(n) && n>=0) || total<2 || up+flat+down!==total)return null;
    return {up,flat,down,total,share:up/total*100};
  }
  const group=breadth(raw.group),market=breadth(raw.market);
  if(!market || !group || group.up>market.up || group.flat>market.flat || group.down>market.down)return null;
  const gap=Number((stock-industry).toFixed(2));
  const lead=gap===0?'与行业持平':`${gap>0?'强于':'弱于'}行业 ${Math.abs(gap).toFixed(2)} 个百分点`;
  const divergence=stock*industry<0?'个股与行业反向':stock*industry>0?'个股与行业同向':'个股或行业持平';
  const note=`${day} 单日${divergence}，${lead}。${name}上涨占比 ${group.share.toFixed(1)}%，全市场 ${market.share.toFixed(1)}%。`+
    (stock*industry<0?'优先核对个股独立事件。':'');
  return {symbol,day,name,group,market,note,lead,divergence,stock,industry,overall};
}

// A local research snapshot is never submitted as the ledger's server-side evidence.
export type ResearchCandidate = {
  id: string; savedAt: number; portfolio: string; scope: ChartScope;
  metrics: ReturnType<typeof inspectInterval>; disclosure?: AnnouncementItem;
  relative?:NonNullable<ReturnType<typeof readBreadth>>;
};
export const candidateKey = (symbol: string, portfolio: string) => `v4.candidates.1.${portfolio}.${symbol}`;

export function checkCandidate(row: ResearchCandidate, symbol: string, portfolio: string, now: number): ResearchCandidate {
  const { id, savedAt, scope, metrics, disclosure } = row;
  if (!id || typeof id !== 'string' || !Number.isFinite(savedAt) || savedAt > now || scope.symbol !== symbol
    || row.portfolio !== portfolio || !['day','week','month'].includes(scope.timeframe)
    || !['QFQ','NONE'].includes(scope.adjustment)) throw Error('候选标的、组合或保存时间异常。');
  const checked = inspectInterval({ ...scope, bars: metrics.bars, syncedAt: metrics.syncedAt }, scope, savedAt);
  if (!isTushareSource(checked.sources) || checked.origin === 'REAL_PUBLIC_PROBE') throw Error('候选来源与行情终端不符。');
  if (checked.count !== metrics.count || checked.from !== metrics.from || checked.to !== metrics.to)
    throw Error('候选行情范围不完整。');
  if (disclosure && (!inspectDisclosures([disclosure], symbol, savedAt).length || !safeDisclosureLink(disclosure.adjunctUrl)))
    throw Error('候选公告缺少可核实的来源或时间。');
  const relative=row.relative && readBreadth(row.relative,symbol,checked.to);
  if(row.relative && !relative)throw Error('候选市场截面与选区不符。');
  return { id, savedAt, scope, portfolio, metrics: checked, disclosure, ...(relative?{relative}:{}) };
}

export function readCandidates(storage: Pick<Storage,'getItem'>, symbol: string, portfolio: string) {
  const rows: ResearchCandidate[] = JSON.parse(storage.getItem(candidateKey(symbol,portfolio)) ?? '[]');
  if (!Array.isArray(rows)) throw Error('候选记录格式异常。');
  const now = Date.now();
  return rows.map(row => checkCandidate(row,symbol,portfolio,now));
}

export function saveCandidate(storage: Pick<Storage,'getItem'|'setItem'>, candidate: ResearchCandidate) {
  const { scope: { symbol }, portfolio } = candidate;
  const next = checkCandidate(candidate,symbol,portfolio,Date.now());
  const list = readCandidates(storage,symbol,portfolio);
  if (list.some(item => item.id === next.id)) return list;
  const rows = [next, ...list];
  storage.setItem(candidateKey(symbol,portfolio),JSON.stringify(rows));
  return rows;
}

export function sameDisclosure(a: AnnouncementItem, b: AnnouncementItem | null) {
  return !!b && a.announcementId === b.announcementId && a.secCode === b.secCode && a.source === b.source
    && a.title === b.title && a.adjunctUrl === b.adjunctUrl && a.disclosedTime === b.disclosedTime
    && a.receivedTime === b.receivedTime && a.origin === b.origin;
}
