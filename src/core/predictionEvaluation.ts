export const sources = ['MANUAL', 'AI', 'RADAR'] as const;
export type Source = typeof sources[number];
export const sourceLabel = { MANUAL: '人工预测', AI: 'AI 情景', RADAR: '事件雷达' };
export const metricLabel = { MANUAL: '阈值命中率', AI: '基准区间覆盖率', RADAR: '方向准确率' };
export const directions = ['跌', '平', '涨'];
export const statusLabel = {
  HIT: '命中', MISS: '未命中', TIE: '方向并列', READY: '待评价',
  PENDING: '未到期', MISSING: '缺数据', INVALID: '待核实',
};
export type Status = keyof typeof statusLabel;
export type Distribution = [number, number, number];
export type Range = [number, number];
export type Rule =
  | { source: 'MANUAL'; comparison: 'GE' | 'LE'; threshold: number }
  | { source: 'AI'; range: Range; reference: Range | null }
  | { source: 'RADAR'; weights: Distribution };

export type Result = {
  hit: boolean | null;
  actualPct: number;
  brier?: number;
  actualClass?: number;
  errorPct?: number;
  referenceErrorPct?: number;
  unchangedErrorPct?: number;
};

export type EvaluationRow = {
  key: string; id: string; source: Source; symbol: string; name: string; published: string;
  baseDate: string; base: number | null; n: number; primary: boolean; due: string | null;
  model: string; version: string; hash: string; rule: Rule | null;
  status: Status; reason: string; detail: string; repeat: string | null;
  result: Result | null; settled: string | null; close: number | null;
  quoteSource: string; received: string | null; leadHours: number | null;
  eventHash?: string; parentId?: string;
};
export type EvaluationReport = {
  asOf: string; portfolio: string; portfolioName: string; rows: EvaluationRow[];
  batch?: { saved: Record<Source, number>; errors: number };
};
export const evaluationVersion = 'prediction-evaluation-v1';

export function topClass(weights: Distribution) {
  const max = Math.max(...weights);
  return weights.indexOf(max) === weights.lastIndexOf(max) ? weights.indexOf(max) : null;
}

export function validWeights(v: unknown): v is Distribution {
  return Array.isArray(v) && v.length === 3 &&
    v.every(x => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1) &&
    Math.abs(v[0] + v[1] + v[2] - 1) <= 1e-6;
}

export function evaluateClose(rule: Rule, base: number, final: number): Result {
  if (![base, final].every(n => Number.isFinite(n) && n > 0)) throw Error('收盘价无效');
  const actualPct = (final / base - 1) * 100;
  if (rule.source === 'MANUAL') {
    // Compare in basis points. A close on the declared limit counts in either direction.
    const margin = final * 10000 - base * (10000 + Math.round(rule.threshold * 100));
    return {actualPct, hit: rule.comparison === 'GE' ? margin >= -1e-8 : margin <= 1e-8};
  }
  if (rule.source === 'AI') {
    const error = ([a,b]: Range) => 100 * Math.abs((a+b)/2 - final) / base;
    return {actualPct, hit: final >= rule.range[0] && final <= rule.range[1],
      errorPct: error(rule.range), unchangedErrorPct: Math.abs(actualPct),
      referenceErrorPct: rule.reference ? error(rule.reference) : undefined};
  }
  if (!validWeights(rule.weights)) throw Error('方向权重无效');
  const pct = Number(actualPct.toFixed(9));
  const actualClass = pct < -0.5 ? 0 : pct > 0.5 ? 2 : 1;
  const prediction = topClass(rule.weights);
  const brier = rule.weights.reduce((s,w,i) => s + (w - Number(i === actualClass)) ** 2, 0) / 3;
  return {actualPct:pct, hit:prediction === null ? null : prediction === actualClass, actualClass, brier};
}

export function issueDay(iso: string) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t + 28800000).toISOString().slice(0,10) : '';
}

const avg = (values:number[]) => values.length ? values.reduce((x,y) => x+y, 0) / values.length : null;
export function summarize(rows: EvaluationRow[], source: Source) {
  const group = rows.filter(r => r.source === source);
  const first = group.filter(r => !r.repeat);
  const count = (status: Status) => first.filter(r => r.status === status).length;
  const hits = count('HIT'), misses = count('MISS'), scored = hits + misses;
  const ready = count('READY'), pending = count('PENDING'), tied = count('TIE');
  const missing = count('MISSING'), invalid = count('INVALID');
  const judged = first.filter(r => r.status === 'HIT' || r.status === 'MISS');
  const paired = judged.filter(r => r.result?.referenceErrorPct != null);
  const distributions = first.filter(r => r.result?.brier != null);
  return {source, total:group.length, unique:first.length, repeats:group.length-first.length,
    hits, misses, scored, accuracy:scored ? hits / scored : null, ready, pending, missing, invalid, tied,
    leadHours:avg(judged.map(r=>r.leadHours!)), error:avg(judged.flatMap(r=>r.result?.errorPct ?? [])),
    unchanged:avg(judged.flatMap(r=>r.result?.unchangedErrorPct ?? [])),
    paired:paired.length, pairedError:avg(paired.map(r=>r.result!.errorPct!)),
    ruleError:avg(paired.map(r=>r.result!.referenceErrorPct!)),
    brier:avg(distributions.map(r=>r.result!.brier!)), distributions:distributions.length};
}

export type EvaluationFilter = {
  source: Source | ''; symbol: string; model: string; n: number; from: string; to: string;
};
export const modelKey = (r: EvaluationRow) => r.model + ' · ' + r.version;

export function selectEvaluations(rows: EvaluationRow[], filter: EvaluationFilter) {
  // Model and date filters never recompute the first issue. A rerun stays a rerun.
  return rows.filter(r => (!filter.source || r.source === filter.source) &&
    (!filter.symbol || r.symbol === filter.symbol) && (!filter.model || modelKey(r) === filter.model) &&
    (filter.n ? r.n === filter.n : r.primary) &&
    (!filter.from || issueDay(r.published) >= filter.from) &&
    (!filter.to || (issueDay(r.published) && issueDay(r.published) <= filter.to)));
}

export function breakdown(rows: EvaluationRow[], by: 'MODEL' | 'MONTH' | 'SESSION') {
  const groups = new Map<string, EvaluationRow[]>();
  for (const r of rows) {
    const label = by === 'MODEL' ? modelKey(r) : by === 'MONTH' ? issueDay(r.published).slice(0,7) || '日期待核' : r.n + ' 日';
    const key = r.source + '|' + label;
    const group = groups.get(key) ?? [];
    group.push(r);
    groups.set(key, group);
  }
  return Array.from(groups, ([key, group]) => ({
    ...summarize(group, group[0].source), label: key.slice(key.indexOf('|')+1),
  }));
}
