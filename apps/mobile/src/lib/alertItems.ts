// 提醒条目的显示内容：E1 列表与 E7 详情共用。
import { t, type IconName } from '@flightcheck/design';
import type { AlertItemProps } from '@/components/AlertItem';
import { alertPrice, alertTime, alertTitle, type AlertView } from './alerts';
import { absTime, conditionNote, formatDay, price } from './format';

const ICONS: Record<AlertView['type'], IconName> = { price: 'trend-down', available: 'price', expiring: 'calendar', outage: 'warning', source: 'source' };

export function alertItemProps(a: AlertView, onPress?: () => void): AlertItemProps {
  const cur = a.currency ?? 'CNY';
  const amount = alertPrice(a);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const when = absTime(alertTime(a));
  const cond =
    a.condition.type === 'target'
      ? { type: 'target' as const, targetMinor: a.condition.targetMinor ?? 0 }
      : a.condition.type === 'drop'
        ? { type: 'drop' as const, dropPercent: a.condition.dropPercent ?? 0 }
        : { type: 'any' as const };
  const date = formatDay(a.route.departDate);
  // A-05: checked again after quiet hours and the price had come back up.
  const cancelled = a.status === 'cancelled';
  // F-15: one alert for several monitors names none of their routes.
  const several = a.type === 'source' && a.merged >= 2;
  return {
    unread: a.readAt === null && a.status !== 'held' && !cancelled,
    icon: cancelled ? 'alert-off' : ICONS[a.type],
    title: alertTitle(a),
    ...(several ? {} : { from: a.route.origin.iata, to: a.route.destination.iata }),
    body: several
      ? t('push.sourceStopped.body', { n: a.merged })
      : cancelled && a.priceMinor !== null ? t('e.quiet.expired', { price: price(a.priceMinor, cur) }) : a.type === 'price' ? `${date} · ${conditionNote(cond, cur)}` : date,
    ...(amount !== null && !cancelled ? { price: price(amount, cur) } : {}),
    time: a.delivery?.delayed ? t('e.time.quiet', { absTime: when }) : t('e.time', { absTime: when, tz }),
    source: a.source || t('common.source.placeholder'),
    ...(onPress ? { onPress } : {}),
  };
}

const dayKey = (ms: number) => new Date(ms).toDateString();
const dayFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' });

/** E1: alerts grouped by the phone's calendar day, newest first. */
export function groupByDay(list: readonly AlertView[], now: number): { label: string; alerts: AlertView[] }[] {
  const groups: { key: string; label: string; alerts: AlertView[] }[] = [];
  const today = dayKey(now);
  const yesterday = dayKey(now - 86_400_000);
  for (const a of [...list].sort((x, y) => alertTime(y) - alertTime(x))) {
    const ms = alertTime(a);
    const key = dayKey(ms);
    let group = groups.find((g) => g.key === key);
    if (!group) {
      group = { key, label: key === today ? t('e.today') : key === yesterday ? t('e.yesterday') : dayFormat.format(ms), alerts: [] };
      groups.push(group);
    }
    group.alerts.push(a);
  }
  return groups;
}
