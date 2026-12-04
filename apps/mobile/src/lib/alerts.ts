// 提醒（E 组）、通知设置（F7）、本机设备登记与通知权限（A-09、T-04）。
import { t } from '@flightcheck/design';
import { DEFAULT_ALERT_PARAMS } from '@flightcheck/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCalendars } from 'expo-localization';
import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import { cached } from './cache';
import { absTime, formatDay, price } from './format';
import type { Airport } from './monitors';
import { permission, type Permission } from './notify';
import { prefs } from './prefs';
import { useSession } from './session';

export type AlertType = 'price' | 'available' | 'expiring' | 'outage';

export interface AlertView {
  readonly id: string;
  readonly type: AlertType;
  readonly monitorId: string;
  readonly route: { readonly origin: Airport; readonly destination: Airport; readonly departDate: string };
  readonly condition: { readonly type: 'target' | 'drop' | 'any'; readonly targetMinor: number | null; readonly dropPercent: number | null };
  /** held: waiting for quiet hours to end or for the first-check confirmation. cancelled: the price came back before it was sent. */
  readonly status: 'held' | 'done' | 'cancelled';
  readonly priceMinor: number | null;
  readonly deliveredPriceMinor: number | null;
  readonly currency: string | null;
  readonly startPriceMinor: number | null;
  readonly merged: number;
  readonly suppressed: number;
  readonly source: string;
  readonly createdAt: string;
  readonly settledAt: string | null;
  readonly readAt: string | null;
  readonly delivery: { readonly status: string; readonly sentAt: string | null; readonly delayed: boolean } | null;
}

export interface AlertList {
  readonly alerts: readonly AlertView[];
  readonly unread: number;
}

/** E1 and the tab badge. Asked again every minute while the app is open (甲: no push service yet). */
export function useAlerts() {
  const session = useSession();
  const token = session.data?.token;
  const query = useQuery({
    queryKey: ['alerts', token],
    ...cached('alerts', session.data?.accountId, () => api<AlertList>('/v1/alerts', { token: token ?? '' })),
    enabled: token !== undefined,
    refetchInterval: 60_000,
  });
  return { session, query };
}

export async function markRead(token: string, id: string | 'all'): Promise<void> {
  await api<null>(`/v1/alerts/${encodeURIComponent(id)}/read`, { method: 'POST', token, body: {} });
}

/** The price an alert is about: what was pushed after the quiet-hours recheck, else what triggered it. */
export const alertPrice = (a: AlertView) => a.deliveredPriceMinor ?? a.priceMinor;

/** When the alert reached (or will reach) this phone. */
export const alertTime = (a: AlertView) => Date.parse(a.delivery?.sentAt ?? a.createdAt);

export function alertTitle(a: AlertView): string {
  if (a.type === 'available') return t('e.type.available');
  if (a.type === 'outage') return t('e.type.outage');
  if (a.type === 'expiring') return t('e.type.expiring', { date: formatDay(a.route.departDate) });
  if (a.condition.type === 'drop') return t('e.type.drop', { pct: `${a.condition.dropPercent ?? 0}%` });
  return t(a.condition.type === 'target' ? 'e.type.target' : 'e.type.any');
}

const pct = (a: number, b: number) => `${(Math.round((Math.abs(a - b) / b) * 1000) / 10).toString()}%`;

/**
 * E9: the system notification. `previous` is the price of the alert before this one on the same
 * monitor, for "any change" (falls back to the start price).
 */
export function pushText(a: AlertView, previous: number | null): { title: string; body: string } {
  const fromCity = a.route.origin.city;
  const toCity = a.route.destination.city;
  const date = formatDay(a.route.departDate);
  const cur = a.currency ?? 'CNY';
  const source = a.source || t('common.source.placeholder');
  const amount = alertPrice(a);
  if (a.type === 'expiring') return { title: t('push.expiring.title', { fromCity, toCity, date }), body: t('push.expiring.body') };
  if (a.type === 'outage') return { title: t('push.outage.title', { fromCity, toCity }), body: t('push.outage.body') };
  const shown = amount === null ? '--' : price(amount, cur);
  if (a.type === 'available') return { title: t('push.available.title', { fromCity, toCity }), body: t('push.available.body', { date, price: shown, source }) };
  const at = absTime(Date.parse(a.settledAt ?? a.createdAt));
  if (a.condition.type === 'target') {
    return {
      title: t('push.target.title', { fromCity, toCity, price: shown }),
      body: t('push.target.body', { date, target: price(a.condition.targetMinor ?? 0, cur), absTime: at, source }),
    };
  }
  if (a.condition.type === 'drop') {
    const base = a.startPriceMinor;
    return {
      title: t('push.target.title', { fromCity, toCity, price: shown }),
      body: t('push.drop.body', { date, pct: amount !== null && base ? pct(amount, base) : `${a.condition.dropPercent ?? 0}%`, absTime: at, source }),
    };
  }
  const base = previous ?? a.startPriceMinor;
  const lower = amount !== null && base !== null && amount < base;
  return {
    title: t('push.any.title', { fromCity, toCity, price: shown }),
    body: t('push.any.body', { date, dir: t(lower ? 'e.dir.lower' : 'e.dir.higher'), pct: amount !== null && base ? pct(amount, base) : '--', absTime: at, source }),
  };
}

/** The price of the previous non-cancelled price alert on the same monitor, from a newest-first list. */
export function previousPrice(list: readonly AlertView[], a: AlertView): number | null {
  const i = list.indexOf(a);
  const before = list.slice(i + 1).find((x) => x.monitorId === a.monitorId && x.type === 'price' && x.status === 'done');
  return before ? alertPrice(before) : null;
}

// ---------- notification settings (F7) ----------

export interface NotifySettings {
  readonly notify: { readonly price: boolean; readonly available: boolean; readonly expiring: boolean; readonly outage: boolean };
}

export function useNotifySettings() {
  const session = useSession();
  const token = session.data?.token;
  const query = useQuery({
    queryKey: ['settings', token],
    ...cached('settings', session.data?.accountId, () => api<NotifySettings>('/v1/settings', { token: token ?? '' })),
    enabled: token !== undefined,
  });
  return { session, query };
}

export async function saveNotifySettings(token: string, body: NotifySettings): Promise<NotifySettings> {
  return api<NotifySettings>('/v1/settings', { method: 'PUT', token, body });
}

// ---------- permission ----------

/** Asked again whenever the app comes back to the front (the user may have changed it in system settings). */
export function useNotifyPermission() {
  return useQuery({ queryKey: ['notify-permission'], queryFn: permission, staleTime: 0, retry: false });
}

export function useNotifyStatus(): Permission | undefined {
  return useNotifyPermission().data?.status;
}

// ---------- quiet hours, kept on this phone and sent with the device (T-04) ----------

export interface Quiet {
  readonly startMinute: number;
  readonly endMinute: number;
}

const QUIET = 'notify.quiet';
const DEFAULT_QUIET: Quiet = { startMinute: DEFAULT_ALERT_PARAMS.quiet.startMinute, endMinute: DEFAULT_ALERT_PARAMS.quiet.endMinute };
const listeners = new Set<() => void>();

function readQuiet(): { readonly on: boolean; readonly range: Quiet } {
  try {
    const raw = prefs.get(QUIET);
    if (raw === null) return { on: true, range: DEFAULT_QUIET };
    return JSON.parse(raw) as { on: boolean; range: Quiet };
  } catch {
    return { on: true, range: DEFAULT_QUIET };
  }
}

let quietSnapshot = readQuiet();

export const quietStore = {
  get: () => quietSnapshot,
  set(next: { readonly on: boolean; readonly range: Quiet }) {
    prefs.set(QUIET, JSON.stringify(next));
    quietSnapshot = next;
    for (const l of listeners) l();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useQuiet = () => useSyncExternalStore(quietStore.subscribe, quietStore.get);

export const minuteText = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// ---------- device registration ----------

const INSTALL_ID = 'install.id';
const SYNCED = 'device.synced';

/** 甲: this install is its own "push receiver"; the server marks deliveries to it as sent and the app shows them. */
function installId(): string {
  let id = prefs.get(INSTALL_ID);
  if (id === null) {
    const random = () => Math.random().toString(36).slice(2, 10);
    id = `local-${random()}${random()}${random()}`;
    prefs.set(INSTALL_ID, id);
  }
  return id;
}

/** Tells the server this phone's notification state, quiet hours and time zone whenever one changes. */
export function useDeviceSync(): void {
  const session = useSession();
  const status = useNotifyStatus();
  const quiet = useQuiet();
  const client = useQueryClient();
  const token = session.data?.token;
  const timezone = getCalendars()[0]?.timeZone ?? 'UTC';
  useEffect(() => {
    if (!token || status === undefined) return;
    const body = {
      notifications: status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'unknown',
      push: status === 'granted' ? { provider: 'local', token: installId() } : null,
      quiet: quiet.on ? quiet.range : null,
      timezone,
    };
    const key = JSON.stringify([token.slice(0, 8), body]);
    if (prefs.get(SYNCED) === key) return;
    api('/v1/devices/current', { method: 'PUT', token, body })
      .then(() => {
        prefs.set(SYNCED, key);
        void client.invalidateQueries({ queryKey: ['alerts'] });
      })
      .catch(() => undefined); // tried again on the next change or launch
  }, [token, status, quiet, timezone, client]);
}
