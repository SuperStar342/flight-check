const MINUTE = 60_000;

export type RelativeTime =
  | { unit: 'now' }
  | { unit: 'minute' | 'hour' | 'day'; value: number };

export function relativeTime(thenMs: number, nowMs: number): RelativeTime {
  const minutes = Math.max(0, Math.floor((nowMs - thenMs) / MINUTE));
  if (minutes < 1) return { unit: 'now' };
  if (minutes < 60) return { unit: 'minute', value: minutes };
  if (minutes < 1440) return { unit: 'hour', value: Math.floor(minutes / 60) };
  return { unit: 'day', value: Math.floor(minutes / 1440) };
}

export function isStale(priceTimeMs: number, nowMs: number, staleAfterMs: number): boolean {
  return nowMs - priceTimeMs > staleAfterMs;
}

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Local calendar date (YYYY-MM-DD) of an instant in an IANA time zone. */
export function localDate(ms: number, timeZone: string): string {
  let f = dateFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    dateFormats.set(timeZone, f);
  }
  return f.format(ms);
}

/** Calendar date plus n days (n may be negative). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) + n)).toISOString().slice(0, 10);
}

/**
 * First instant of a local calendar day (M-04, T-06). Where 00:00 does not exist because of a
 * DST jump, this is the first moment that does. Local date only moves forward as time does,
 * so a binary search over minutes around UTC midnight finds it.
 */
export function startOfLocalDay(date: string, timeZone: string): number {
  const utcMidnight = Date.parse(`${date}T00:00:00Z`);
  let lo = utcMidnight - 15 * 3_600_000;
  let hi = utcMidnight + 15 * 3_600_000;
  while (hi - lo > MINUTE) {
    const mid = lo + Math.floor((hi - lo) / 2 / MINUTE) * MINUTE;
    if (localDate(mid, timeZone) >= date) hi = mid;
    else lo = mid;
  }
  return localDate(lo, timeZone) >= date ? lo : hi;
}

/** Current UTC offset of a time zone in minutes, e.g. 480 for Asia/Shanghai. */
export function utcOffsetMinutes(ms: number, timeZone: string): number {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(ms)
    .find((p) => p.type === 'timeZoneName')?.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(part ?? '');
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value.length > 0;
  } catch {
    return false;
  }
}
