/**
 * A-share Trading Calendar & Session State (Asia/Shanghai)
 */

export type TradingSessionPhase =
  | 'PRE_OPEN_CALL_AUCTION'
  | 'MORNING_CONTINUOUS'
  | 'LUNCH_BREAK'
  | 'AFTERNOON_CONTINUOUS'
  | 'CLOSE_CALL_AUCTION'
  | 'POST_CLOSE'
  | 'CLOSED_NON_TRADING_DAY';

// Official Chinese A-share market holidays (2026 baseline; extensible in SQLite)
const CN_MARKET_HOLIDAYS_2026 = new Set<string>([
  '2026-01-01',
  '2026-01-02',
  '2026-01-03',
  '2026-02-16',
  '2026-02-17',
  '2026-02-18',
  '2026-02-19',
  '2026-02-20',
  '2026-04-06',
  '2026-05-01',
  '2026-05-04',
  '2026-05-05',
  '2026-06-19',
  '2026-09-25',
  '2026-10-01',
  '2026-10-02',
  '2026-10-05',
  '2026-10-06',
  '2026-10-07',
]);

const shanghaiClock=new Intl.DateTimeFormat('en-CA',{
  timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,weekday:'short',
});

export function getShanghaiParts(date: Date): {
  dateStr: string;
  weekday: number; // 0 Sun .. 6 Sat
  hour: number;
  minute: number;
  second: number;
} {
  const fmt = shanghaiClock;
  const parts = fmt.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    weekday: weekdayMap[map.weekday] ?? 0,
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

export interface TradingCalendarOverride {
  isOpen: boolean;
  pretradeDate?: string | null;
}

export function isAShareTradingDay(
  dateStr: string,
  calendarOverride?: TradingCalendarOverride | null,
): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return false;
  if (calendarOverride !== undefined && calendarOverride !== null) {
    return calendarOverride.isOpen;
  }
  const d = new Date(`${dateStr}T12:00:00+08:00`);
  const day = d.getUTCDay();
  // Wait: 12:00+08:00 is 04:00 UTC on the same date
  if (day === 0 || day === 6) return false;
  if (CN_MARKET_HOLIDAYS_2026.has(dateStr)) return false;
  return true;
}

export function getAShareSessionState(
  now: Date = new Date(),
  calendarOverride?: TradingCalendarOverride | null,
): {
  shanghaiDate: string;
  shanghaiTime: string;
  isTradingDay: boolean;
  phase: TradingSessionPhase;
  phaseLabel: string;
} {
  const parts = getShanghaiParts(now);
  const isTradingDay = isAShareTradingDay(parts.dateStr, calendarOverride);
  const hhmm = parts.hour * 100 + parts.minute;
  const shanghaiTime = `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}:${String(parts.second).padStart(2, '0')}`;

  if (!isTradingDay) {
    return {
      shanghaiDate: parts.dateStr,
      shanghaiTime,
      isTradingDay: false,
      phase: 'CLOSED_NON_TRADING_DAY',
      phaseLabel: '休市（周末/节假日）',
    };
  }

  let phase: TradingSessionPhase = 'POST_CLOSE';
  let phaseLabel = '盘后已收盘';

  if (hhmm < 915) {
    phase = 'POST_CLOSE';
    phaseLabel = '盘前未开盘';
  } else if (hhmm < 925) {
    phase = 'PRE_OPEN_CALL_AUCTION';
    phaseLabel = '开盘集合竞价';
  } else if (hhmm < 930) {
    phase = 'PRE_OPEN_CALL_AUCTION';
    phaseLabel = '竞价撮合静默期';
  } else if (hhmm < 1130) {
    phase = 'MORNING_CONTINUOUS';
    phaseLabel = '上午连续竞价';
  } else if (hhmm < 1300) {
    phase = 'LUNCH_BREAK';
    phaseLabel = '午间休市';
  } else if (hhmm < 1457) {
    phase = 'AFTERNOON_CONTINUOUS';
    phaseLabel = '下午连续竞价';
  } else if (hhmm < 1500) {
    phase = 'CLOSE_CALL_AUCTION';
    phaseLabel = '收盘集合竞价';
  } else {
    phase = 'POST_CLOSE';
    phaseLabel = '盘后已收盘';
  }

  return {
    shanghaiDate: parts.dateStr,
    shanghaiTime,
    isTradingDay: true,
    phase,
    phaseLabel,
  };
}
