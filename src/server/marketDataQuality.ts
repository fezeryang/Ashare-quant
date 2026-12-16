import { getShanghaiParts } from '../core/calendar.ts';
import type { DailyBar, MarketSnapshot } from '../domain/types.ts';

export function isHistoricalDate(day: string, today = getShanghaiParts(new Date()).dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '1990-01-01' || day > today) return false;
  const t = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day;
}

export function isUsableQuote(quote: MarketSnapshot | null): quote is MarketSnapshot {
  if (!quote || !(Number(quote.lastPrice) > 0)) return false;
  const eventMs = Date.parse(quote.eventTime.replace(' Asia/Shanghai', '+08:00').replace(' ', 'T'));
  return Number.isFinite(eventMs) && eventMs >= Date.UTC(1990, 0) && eventMs <= Date.now() + 60_000;
}

export function validatedBars(bars: DailyBar[]) {
  const today = getShanghaiParts(new Date()).dateStr;
  const byDate = new Map<string, DailyBar>();
  for (const bar of bars) {
    if (!isHistoricalDate(bar.date, today) ||
      ![bar.low, bar.high, bar.open, bar.close, bar.volumeLots].every(Number.isFinite) ||
      bar.low <= 0 || bar.volumeLots < 0 ||
      bar.low > Math.min(bar.open, bar.close) || bar.high < Math.max(bar.open, bar.close)) continue;
    byDate.set(bar.date, bar);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
