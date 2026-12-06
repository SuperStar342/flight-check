// E9 的系统通知文字。App（本机通知）和服务端（Expo 推送）共用，免得两边说法不一致。
import { formatMoney } from '@flightcheck/domain';
import { t } from './copy.ts';

const dayFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC' });
/** A calendar date as "1月20日周三". Dates carry no time zone, so format them in UTC. */
export const formatDay = (date: string) => dayFormat.format(Date.parse(`${date}T00:00:00Z`));

const timeFormats = new Map<string, Intl.DateTimeFormat>();
/**
 * Absolute time, e.g. "12/3 18:05" (T-03). Without a zone it uses the running device's zone (the
 * phone); the server passes the receiving device's zone.
 */
export function absTime(ms: number, timeZone?: string): string {
  const key = timeZone ?? '';
  let f = timeFormats.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, ...(timeZone ? { timeZone } : {}) });
    timeFormats.set(key, f);
  }
  return f.format(ms);
}

export interface PushTextInput {
  readonly type: 'price' | 'available' | 'expiring' | 'outage' | 'source';
  readonly fromCity: string;
  readonly toCity: string;
  readonly departDate: string;
  readonly condition: { readonly type: 'target' | 'drop' | 'any'; readonly targetMinor: number | null; readonly dropPercent: number | null };
  readonly currency: string | null;
  /** What was pushed after the quiet-hours recheck, else what triggered it. */
  readonly amountMinor: number | null;
  readonly startPriceMinor: number | null;
  /** The previous price alert on the same monitor, for "any change" (falls back to the start price). */
  readonly previousMinor: number | null;
  /** Source name in plain text; empty when none is set. */
  readonly source: string;
  /** When the alert settled (or was created). */
  readonly atMs: number;
  readonly timeZone?: string;
  /** source (F-15): how many monitors this stop ended for the account; 2 or more get one combined text. */
  readonly merged?: number;
}

const pct = (a: number, b: number) => `${(Math.round((Math.abs(a - b) / b) * 1000) / 10).toString()}%`;

export function pushText(a: PushTextInput): { title: string; body: string } {
  const { fromCity, toCity } = a;
  const date = formatDay(a.departDate);
  const cur = a.currency ?? 'CNY';
  const source = a.source || t('common.source.placeholder');
  const amount = a.amountMinor;
  if (a.type === 'expiring') return { title: t('push.expiring.title', { fromCity, toCity, date }), body: t('push.expiring.body') };
  if (a.type === 'outage') return { title: t('push.outage.title', { fromCity, toCity }), body: t('push.outage.body') };
  if (a.type === 'source') {
    const n = a.merged ?? 1;
    return n >= 2
      ? { title: t('push.sourceStopped.title'), body: t('push.sourceStopped.body', { n }) }
      : { title: t('push.sourceEnded.title', { fromCity, toCity }), body: t('push.sourceEnded.body', { source }) };
  }
  const shown = amount === null ? '--' : formatMoney({ minor: amount, currency: cur });
  if (a.type === 'available') return { title: t('push.available.title', { fromCity, toCity }), body: t('push.available.body', { date, price: shown, source }) };
  const at = absTime(a.atMs, a.timeZone);
  if (a.condition.type === 'target') {
    return {
      title: t('push.target.title', { fromCity, toCity, price: shown }),
      body: t('push.target.body', { date, target: formatMoney({ minor: a.condition.targetMinor ?? 0, currency: cur }), absTime: at, source }),
    };
  }
  if (a.condition.type === 'drop') {
    const base = a.startPriceMinor;
    return {
      title: t('push.target.title', { fromCity, toCity, price: shown }),
      body: t('push.drop.body', { date, pct: amount !== null && base ? pct(amount, base) : `${a.condition.dropPercent ?? 0}%`, absTime: at, source }),
    };
  }
  const base = a.previousMinor ?? a.startPriceMinor;
  const lower = amount !== null && base !== null && amount < base;
  return {
    title: t('push.any.title', { fromCity, toCity, price: shown }),
    body: t('push.any.body', { date, dir: t(lower ? 'e.dir.lower' : 'e.dir.higher'), pct: amount !== null && base ? pct(amount, base) : '--', absTime: at, source }),
  };
}

/** Several price alerts released together after quiet hours become one notification (DS-04, E9). */
export const mergedPushText = (n: number) => ({ title: t('push.merged.title', { n }), body: '' });
