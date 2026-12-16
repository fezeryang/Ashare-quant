import { getShanghaiParts } from './calendar.ts';

export function validTradingDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

/** Provider clocks without an offset are exchange local time. */
export function marketTimestamp(value: string) {
  const raw = value.trim().replace(/ Asia\/Shanghai$/, '').replace(' ', 'T');
  if (!validTradingDate(raw.slice(0, 10)) || !/^\d{4}-\d{2}-\d{2}T\d\d:\d\d/.test(raw)) return NaN;
  return Date.parse(/[Zz]$|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : raw + '+08:00');
}

export interface PriceMark {
  price: number;
  name?: string;
  source: string;
  origin: string;
  eventTime: string;
  receivedAt: string;
}

export function usableMark(mark: PriceMark, day: string, now = Date.now(), maxAgeSec?: number) {
  if (!validTradingDate(day) || day > getShanghaiParts(new Date(now)).dateStr ||
      !Number.isFinite(mark.price) || mark.price <= 0 || !mark.source.trim() ||
      !['REAL_AUTHORIZED', 'REAL_PUBLIC_PROBE', 'DELAYED'].includes(mark.origin)) return false;
  const event = marketTimestamp(mark.eventTime);
  const received = marketTimestamp(mark.receivedAt);
  const close = Date.parse(day + 'T15:00:00+08:00');
  const cutoff = Math.min(now, Date.parse(day + 'T23:59:59.999+08:00'));
  if (!(event <= received && received <= cutoff) || getShanghaiParts(new Date(event)).dateStr !== day) return false;
  // The last closing snapshot is valid after the session for a non-executable plan.
  const reference = maxAgeSec === undefined ? Math.min(cutoff, close) : now;
  const maxAge = maxAgeSec === undefined ? 3600 : Math.min(3600, maxAgeSec);
  return Number.isFinite(maxAge) && maxAge >= 0 && reference - event <= maxAge * 1000;
}
