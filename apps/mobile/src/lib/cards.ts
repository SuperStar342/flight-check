// 监测卡的显示内容，首页（B 组）与成功页（C15）共用。
import { t } from '@flightcheck/design';
import { priceDelta } from '@flightcheck/domain';
import type { MonitorCardProps } from '@/components/MonitorCard';
import { absTime, cabinName, conditionNote, formatDay, price, relTime } from './format';
import { isPriceStale, type Monitor } from './monitors';

const ENDED_STATUS: Record<string, 'card.status.expired' | 'card.status.booked' | 'card.status.ended'> = {
  expired: 'card.status.expired',
  booked: 'card.status.booked',
};

/** The condition line under a priced card: how far from the target, or reached (card.note.*). */
function priceNote(m: Monitor): string {
  const c = m.condition;
  if (c.type === 'target' && m.price) {
    const target = price(c.targetMinor, m.query.currency);
    const gap = m.price.amountMinor - c.targetMinor;
    return gap <= 0 ? t('card.note.reached', { target }) : t('card.note.target', { target, gap: price(gap, m.query.currency) });
  }
  return conditionNote(c, m.query.currency);
}

/** `offline`: shown from the saved copy (B6), so an active price may have changed. */
export function cardProps(m: Monitor, now: number, onPress: () => void, offline = false): MonitorCardProps {
  const cur = m.query.currency;
  const current = m.price ? price(m.price.amountMinor, cur) : null;
  const priceAge = m.price ? relTime(Date.parse(m.price.priceTime), now) : '';
  const common = {
    from: { code: m.query.origin, city: m.origin.city },
    to: { code: m.query.destination, city: m.destination.city },
    meta: t('card.meta', { date: formatDay(m.query.departDate), cabin: cabinName(m.query.cabin), pax: t('c.pax.value', { n: m.query.adults }) }),
    price: current,
    source: m.source.name || t('common.source.placeholder'),
    onPress,
    ...(m.price ? { timeLabel: `${priceAge}，${absTime(Date.parse(m.price.priceTime))}` } : {}),
  };
  if (m.status === 'ended') {
    return {
      ...common,
      state: 'ended',
      status: t(ENDED_STATUS[m.endReason ?? ''] ?? 'card.status.ended'),
      ...(m.endReason === 'booked' && m.bookedPriceMinor ? { note: t('card.note.booked', { price: price(m.bookedPriceMinor, m.query.currency) }) } : {}),
      time:
        m.endReason === 'expired' || !m.endedAt
          ? t('card.time.expired', { date: formatDay(m.query.departDate) })
          : t('card.time.ended', { date: formatDay(m.endedAt.slice(0, 10)) }),
    };
  }
  if (m.status === 'paused') return { ...common, state: 'paused', status: t('card.status.paused'), time: current ? t('card.time.live', { relTime: priceAge }) : '', note: t('card.note.paused') };
  if (m.health.state === 'failing') {
    const since = m.price?.priceTime ?? m.health.lastCheckedAt ?? m.createdAt;
    const minutes = m.health.nextCheckAt ? Math.max(1, Math.round((Date.parse(m.health.nextCheckAt) - now) / 60_000)) : 15;
    return {
      ...common,
      state: 'error',
      status: t('card.status.error'),
      time: t('card.time.error', { relTime: relTime(Date.parse(since), now) }),
      note: t('card.note.error', { n: m.health.failures, minutes }),
    };
  }
  if (m.health.state === 'noresult') {
    return {
      ...common,
      price: null,
      state: 'noresult',
      status: t('card.status.noresult'),
      time: t('card.time.noresult', { relTime: relTime(Date.parse(m.health.lastCheckedAt ?? m.createdAt), now) }),
      note: t('card.note.noresult'),
    };
  }
  if (!m.price) {
    return {
      ...common,
      state: 'noresult',
      status: t('card.status.pending'),
      time: t('card.time.created', { relTime: relTime(Date.parse(m.createdAt), now) }),
      note: conditionNote(m.condition, cur),
    };
  }
  const delta = priceDelta({ minor: m.price.amountMinor, currency: cur }, m.price.previousMinor === null ? null : { minor: m.price.previousMinor, currency: cur });
  if (isPriceStale(m, now)) return { ...common, state: 'stale', delta, time: t('card.time.stale', { relTime: priceAge }), note: t('card.note.stale') };
  if (offline) return { ...common, state: 'stale', delta, time: t('card.time.stale', { relTime: priceAge }), note: priceNote(m) };
  return { ...common, state: 'ok', delta, time: t(m.source.kind === 'cached' ? 'card.time.cached' : 'card.time.live', { relTime: priceAge }), note: priceNote(m) };
}
