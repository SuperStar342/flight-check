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

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value.length > 0;
  } catch {
    return false;
  }
}
