// 去预订（D14–D16）与回来确认（D17）。规则 J-01 至 J-05、F-08。
// 跳转只记在本机（隐私说明里没有「跳转记录」），用来在回到 App 时问一次「订好了吗」。
import { t } from '@flightcheck/design';
import { onReturn, staleForBooking, type Handoff } from '@flightcheck/domain';
import { api } from './api';
import { cabinName, formatDay } from './format';
import type { Monitor, MonitorDetail } from './monitors';
import { prefs } from './prefs';

const PENDING = 'book.pending';

export interface BookingPlace {
  readonly id: string;
  readonly name: string;
  readonly url: string;
}

export interface BookingChoices {
  /** D14 first group: the source's own booking page for the cheapest flight, when it gives one. */
  readonly source: (BookingPlace & { readonly priceTime: number | null }) | null;
  /** D14 second group: other platforms, plain text names, no prices (J-01). */
  readonly others: readonly BookingPlace[];
}

export function bookingChoices(detail: MonitorDetail): BookingChoices {
  const m = detail.monitor;
  const priced = m.health.state !== 'noresult' && m.health.state !== 'failing';
  const link = priced ? detail.offers?.list.find((o) => o.deepLink)?.deepLink : null;
  return {
    source: link ? { id: 'source', name: m.source.name || t('common.source.placeholder'), url: link, priceTime: m.price ? Date.parse(m.price.priceTime) : null } : null,
    others: detail.booking?.destinations ?? [],
  };
}

/** The D1 / E7 button: book (D14), other platforms only (D9 or no source link), or copy the route when there is nowhere to go (J-01). */
export function bookButton(detail: MonitorDetail, offline: boolean): { readonly label: 'd.book' | 'd.book.others' | 'd.book.copy' | 'd.book.offline'; readonly external: boolean } {
  const { source, others } = bookingChoices(detail);
  if (offline) return { label: 'd.book.offline', external: false };
  if (!source && !others.length) return { label: 'd.book.copy', external: false };
  return { label: source ? 'd.book' : 'd.book.others', external: true };
}

/** F-08: D15 comes first when a live price is older than P-BOOK-FRESH. */
export const needsRefreshFirst = (m: Monitor, now: number) => staleForBooking(m.source.kind, m.price ? Date.parse(m.price.priceTime) : null, now);

/** J-01, J-03: what "copy route" puts on the clipboard; nothing about the user. */
export function routeText(m: Monitor): string {
  return t('d.copy.text', {
    fromCity: m.origin.city,
    from: m.query.origin,
    toCity: m.destination.city,
    to: m.query.destination,
    date: formatDay(m.query.departDate),
    back: m.query.returnDate ? t('d.copy.back', { date: formatDay(m.query.returnDate) }) : '',
    cabin: cabinName(m.query.cabin),
    pax: t('c.pax.value', { n: m.query.adults }),
  });
}

/** Remembered on this phone right after a hand-off opened. */
export function rememberHandoff(monitorId: string, at = Date.now()): void {
  prefs.set(PENDING, JSON.stringify({ monitorId, at } satisfies Handoff));
}

function pending(): Handoff | null {
  try {
    const v = JSON.parse(prefs.get(PENDING) ?? 'null') as Handoff | null;
    return v && typeof v.monitorId === 'string' && typeof v.at === 'number' ? v : null;
  } catch {
    return null;
  }
}

/** J-04: the monitor to ask about now that the app is back, at most once per hand-off. */
export function takeReturn(now = Date.now()): string | null {
  const r = onReturn(pending(), now);
  if (r.forget) prefs.remove(PENDING);
  return r.ask;
}

export async function markBooked(token: string, id: string, paidMinor: number | null): Promise<Monitor> {
  return (await api<{ monitor: Monitor }>(`/v1/monitors/${encodeURIComponent(id)}/booked`, { method: 'POST', token, body: { paidMinor } })).monitor;
}

export async function stopAsking(token: string, id: string): Promise<Monitor> {
  return (await api<{ monitor: Monitor }>(`/v1/monitors/${encodeURIComponent(id)}/booking-ask`, { method: 'POST', token, body: { ask: false } })).monitor;
}
