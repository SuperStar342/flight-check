import { absTime as sharedAbsTime, formatDay, t } from '@flightcheck/design';
import { formatMoney, relativeTime, type Cabin, type ConditionInput } from '@flightcheck/domain';

export function relTime(thenMs: number, nowMs: number): string {
  const r = relativeTime(thenMs, nowMs);
  if (r.unit === 'now') return t('time.justNow');
  return t(r.unit === 'minute' ? 'time.minutes' : r.unit === 'hour' ? 'time.hours' : 'time.days', { n: r.value });
}

/** "3 小时" for how long something has lasted (F13); under a minute counts as 1 minute. */
export function relDuration(sinceMs: number, nowMs: number): string {
  const r = relativeTime(sinceMs, nowMs);
  if (r.unit === 'now') return t('duration.minutes', { n: 1 });
  return t(r.unit === 'minute' ? 'duration.minutes' : r.unit === 'hour' ? 'duration.hours' : 'duration.days', { n: r.value });
}

/** "UTC+8", "UTC+5:45", "UTC-3:30" for the airport row (C2). */
export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

const fullFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });

/** "1月20日周三"; shared with the server's push text. */
export { formatDay } from '@flightcheck/design';
const pad = (n: number) => String(n).padStart(2, '0');
/** The phone's calendar day of a moment (an ISO time), shown like formatDay. */
export function dayOf(iso: string): string {
  const d = new Date(iso);
  return formatDay(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
}
export const formatFullDate = (date: string) => fullFormat.format(Date.parse(`${date}T00:00:00Z`));
const monthFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', timeZone: 'UTC' });
/** "2026年12月" for a YYYY-MM month. */
export const formatMonth = (month: string) => monthFormat.format(Date.parse(`${month}-01T00:00:00Z`));

export const cabinName = (cabin: Cabin) => t(`cabin.${cabin}`);

export const price = (minor: number, currency: string) => formatMoney({ minor, currency });

/** Absolute time in the phone's zone, e.g. "12/3 18:05", for screen readers and detail lines (T-03). */
export const absTime = (ms: number) => sharedAbsTime(ms);

export function conditionNote(c: ConditionInput, currency: string): string {
  if (c.type === 'target') return t('card.note.targetOnly', { target: formatMoney({ minor: c.targetMinor, currency }) });
  if (c.type === 'drop') return t('card.note.drop', { pct: `${c.dropPercent}%` });
  return t('card.note.any');
}
