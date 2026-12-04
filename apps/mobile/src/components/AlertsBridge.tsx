// 推送方案甲：服务端决定哪条提醒推给这台手机（投递记为已发送），App 取到后用本机通知弹出（E9）。
// 每条只弹一次；超过 P-PUSH-TTL（6 小时）的不再弹。静音后同时放出的多条合并成一条（push.merged）。
// 也负责把权限、静音时段和时区报给服务端，以及点通知打开提醒。
import { t } from '@flightcheck/design';
import { DEFAULT_ALERT_PARAMS } from '@flightcheck/domain';
import { useRouter } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { previousPrice, pushText, useAlerts, useDeviceSync, useNotifyStatus } from '@/lib/alerts';
import { present, useNotificationTaps } from '@/lib/notify';
import { prefs } from '@/lib/prefs';

const SHOWN = 'notify.shown';
const KEEP = 200;

function shownIds(): string[] {
  try {
    return JSON.parse(prefs.get(SHOWN) ?? '[]') as string[];
  } catch {
    return [];
  }
}

export function AlertsBridge() {
  const router = useRouter();
  const status = useNotifyStatus();
  const { query } = useAlerts();
  useDeviceSync();

  const open = useCallback(
    (id: string | null) => {
      if (id) router.push({ pathname: '/alert/[id]', params: { id } });
      else router.navigate('/alerts');
    },
    [router],
  );
  useNotificationTaps(open);

  const list = query.data?.alerts;
  useEffect(() => {
    if (!list || status !== 'granted') return;
    const shown = shownIds();
    const now = Date.now();
    const fresh = list.filter(
      (a) =>
        a.delivery?.status === 'sent' &&
        a.delivery.sentAt !== null &&
        now - Date.parse(a.delivery.sentAt) < DEFAULT_ALERT_PARAMS.pushTtlMs &&
        a.readAt === null &&
        !shown.includes(a.id),
    );
    if (!fresh.length) return;
    prefs.set(SHOWN, JSON.stringify([...shown, ...fresh.map((a) => a.id)].slice(-KEEP)));
    const released = fresh.filter((a) => a.delivery?.delayed && a.type === 'price');
    const single = released.length > 1 ? fresh.filter((a) => !released.includes(a)) : fresh;
    if (released.length > 1) void present({ title: t('push.merged.title', { n: released.length }), body: '', alertId: null });
    for (const a of single) void present({ ...pushText(a, previousPrice(list, a)), alertId: a.id });
  }, [list, status]);

  return null;
}
