// 提醒（E 组）、通知设置（F7）、本机设备登记与通知权限（A-09、T-04）。
import { pushText as sharedPushText, t } from '@flightcheck/design';
import { DEFAULT_ALERT_PARAMS } from '@flightcheck/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCalendars } from 'expo-localization';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from './api';
import { cached } from './cache';
import { formatDay } from './format';
import type { Airport } from './monitors';
import { expoPushToken, permission, type Permission } from './notify';
import { prefs } from './prefs';
import { useSession } from './session';

/** source: F-15, the source stopped and ended `merged` monitors at once. */
export type AlertType = 'price' | 'available' | 'expiring' | 'outage' | 'source';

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
  if (a.type === 'source') return t('push.sourceStopped.title');
  if (a.type === 'expiring') return t('e.type.expiring', { date: formatDay(a.route.departDate) });
  if (a.condition.type === 'drop') return t('e.type.drop', { pct: `${a.condition.dropPercent ?? 0}%` });
  return t(a.condition.type === 'target' ? 'e.type.target' : 'e.type.any');
}

/**
 * E9: the system notification, worded as the server words a push (shared in @flightcheck/design).
 * `previous` is the price of the alert before this one on the same monitor, for "any change".
 */
export function pushText(a: AlertView, previous: number | null): { title: string; body: string } {
  return sharedPushText({
    type: a.type,
    fromCity: a.route.origin.city,
    toCity: a.route.destination.city,
    departDate: a.route.departDate,
    condition: a.condition,
    currency: a.currency,
    amountMinor: alertPrice(a),
    startPriceMinor: a.startPriceMinor,
    previousMinor: previous,
    source: a.source,
    atMs: Date.parse(a.settledAt ?? a.createdAt),
    merged: a.merged,
  });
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

/** 甲: without a push token this install is its own "push receiver"; the server marks deliveries to it as sent and the app shows them. */
function installId(): string {
  let id = prefs.get(INSTALL_ID);
  if (id === null) {
    const random = () => Math.random().toString(36).slice(2, 10);
    id = `local-${random()}${random()}${random()}`;
    prefs.set(INSTALL_ID, id);
  }
  return id;
}

/** 乙: the Expo push token once notifications are allowed; undefined while it is being asked for. */
function usePushToken(status: Permission | undefined): string | null | undefined {
  const [pushToken, setPushToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (status !== 'granted') return;
    let live = true;
    void expoPushToken().then((t) => {
      if (live) setPushToken(t);
    });
    return () => {
      live = false;
    };
  }, [status]);
  return status === 'granted' ? pushToken : null;
}

/**
 * Tells the server this phone's notification state, push receiver, quiet hours and time zone whenever
 * one changes, and at least once a day (a receipt may have dropped a dead token, DS-11). Returns how
 * pushes reach this phone: 'expo' (乙), 'local' (甲: the app shows them itself), or null.
 */
export function useDeviceSync(): 'expo' | 'local' | null | undefined {
  const session = useSession();
  const status = useNotifyStatus();
  const pushToken = usePushToken(status);
  const quiet = useQuiet();
  const client = useQueryClient();
  const token = session.data?.token;
  const timezone = getCalendars()[0]?.timeZone ?? 'UTC';
  const provider = status === undefined || pushToken === undefined ? undefined : status !== 'granted' ? null : pushToken ? 'expo' : 'local';
  useEffect(() => {
    if (!token || provider === undefined) return;
    const body = {
      notifications: status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'unknown',
      push: provider === 'expo' ? { provider, token: pushToken } : provider === 'local' ? { provider, token: installId() } : null,
      quiet: quiet.on ? quiet.range : null,
      timezone,
    };
    const key = JSON.stringify([token.slice(0, 8), body, new Date().toDateString()]);
    if (prefs.get(SYNCED) === key) return;
    api('/v1/devices/current', { method: 'PUT', token, body })
      .then(() => {
        prefs.set(SYNCED, key);
        void client.invalidateQueries({ queryKey: ['alerts'] });
      })
      .catch(() => undefined); // tried again on the next change or launch
  }, [token, status, provider, pushToken, quiet, timezone, client]);
  return provider;
}
