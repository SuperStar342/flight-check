import type { Cabin, ConditionInput, HealthState, Offer, RouteQuery } from '@flightcheck/domain';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, ApiError } from './api';
import { cached, forgetCache } from './cache';
import { prefs } from './prefs';
import { useSession } from './session';

export interface Airport {
  readonly iata: string;
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly countryName: string;
  readonly timeZone: string;
  readonly utcOffsetMinutes: number;
  readonly draft: boolean;
}

export interface Monitor {
  readonly id: string;
  readonly status: 'active' | 'paused' | 'ended';
  readonly endReason: string | null;
  readonly query: RouteQuery;
  readonly origin: Airport;
  readonly destination: Airport;
  readonly condition: ConditionInput;
  readonly expiresAt: string;
  readonly createdAt: string;
  readonly endedAt: string | null;
  readonly startPriceMinor: number | null;
  readonly price: { readonly amountMinor: number; readonly priceTime: string; readonly checkedAt: string; readonly previousMinor: number | null; readonly previousTime: string | null } | null;
  readonly health: { readonly state: HealthState; readonly failures: number; readonly lastCheckedAt: string | null; readonly nextCheckAt: string | null };
  readonly otherCurrency: { readonly amountMinor: number; readonly currency: string } | null;
  readonly source: { readonly name: string; readonly kind: 'live' | 'cached'; readonly staleAfterMs: number };
  /** The current condition version and the price of its last counted alert (A-13, E8). */
  readonly alerting?: { readonly version: number; readonly metOnEdit: boolean; readonly last: { readonly priceMinor: number; readonly at: string } | null };
  /** J-05: the price noted when it ended as booked; only for the user. */
  readonly bookedPriceMinor?: number | null;
  /** J-04: false once "don't ask again" was chosen on D17. */
  readonly askBooked?: boolean;
}

export interface MonitorDetail {
  readonly monitor: Monitor;
  readonly offers: { readonly checkedAt: string; readonly list: readonly Offer[] } | null;
  readonly history: readonly { readonly priceTime: string; readonly amountMinor: number }[];
  readonly stats: { readonly low: number; readonly median: number; readonly high: number; readonly window: '30d' | 'all' } | null;
  /** D12, ended monitors only. */
  readonly summary: { readonly days: number; readonly checks: number; readonly alerts: number | null } | null;
  /** E8: changes held back since the last alert, newest first (at most 5). */
  readonly suppressed?: readonly { readonly reason: 'not_rearmed' | 'cooldown'; readonly priceMinor: number; readonly at: string }[];
  /** D14 second group: licensed destinations for this route (J-01); null once ended. */
  readonly booking?: { readonly destinations: readonly { readonly id: string; readonly name: string; readonly url: string }[] } | null;
}

/** F-07: computed when shown, never stored. */
export const isPriceStale = (m: Monitor, now: number) => m.price !== null && now - Date.parse(m.price.priceTime) > m.source.staleAfterMs;

export function useMonitor(id: string) {
  const session = useSession();
  const token = session.data?.token;
  const query = useQuery({
    queryKey: ['monitor', id, token],
    ...cached(`monitor.${id}`, session.data?.accountId, () => api<MonitorDetail>(`/v1/monitors/${encodeURIComponent(id)}`, { token: token ?? '' })),
    enabled: token !== undefined && id !== '',
  });
  return { session, query };
}

export async function monitorAction(token: string, id: string, action: 'pause' | 'resume' | 'end'): Promise<Monitor> {
  return (await api<{ monitor: Monitor }>(`/v1/monitors/${encodeURIComponent(id)}/${action}`, { method: 'POST', token, body: {} })).monitor;
}

/** MS-13: deletes an ended monitor's record. */
export async function deleteMonitor(token: string, id: string): Promise<void> {
  await api<null>(`/v1/monitors/${encodeURIComponent(id)}`, { method: 'DELETE', token });
  forgetCache(`monitor.${id}`);
}

export type RefreshOutcome = { kind: 'scheduled' } | { kind: 'fresh' } | { kind: 'tooSoon'; retryAt: number };

export async function refreshMonitor(token: string, id: string, mode: 'manual' | 'auto'): Promise<RefreshOutcome> {
  try {
    const r = await api<{ scheduled: boolean }>(`/v1/monitors/${encodeURIComponent(id)}/refresh`, { method: 'POST', token, body: { mode } });
    return r.scheduled ? { kind: 'scheduled' } : { kind: 'fresh' };
  } catch (e) {
    if (e instanceof ApiError && e.code === 'refresh_too_soon') return { kind: 'tooSoon', retryAt: Date.parse(String(e.detail.retryAt)) };
    throw e;
  }
}

export interface MonitorList {
  readonly monitors: readonly Monitor[];
  readonly counts: { readonly open: number; readonly ended: number };
  readonly max: number;
  /** F-11: down while every recent request to the source failed; F-16: stopped once the whole source ended (B1a, C1c). */
  readonly source: { readonly state: 'ok' | 'down' | 'stopped'; readonly since: string | null; readonly name?: string };
}

export interface MonitorRequest extends RouteQuery {
  readonly cabin: Cabin;
  readonly condition: ConditionInput;
}

/** `poll` keeps asking every `ms` while a screen waits for a result (C10), and stops once `until` holds. */
export function useMonitors(poll?: { readonly ms: number; readonly until: (list: MonitorList) => boolean }) {
  const session = useSession();
  const token = session.data?.token;
  const query = useQuery({
    queryKey: ['monitors', token],
    ...cached('monitors', session.data?.accountId, () => api<MonitorList>('/v1/monitors', { token: token ?? '' })),
    enabled: token !== undefined,
    ...(poll ? { refetchInterval: (q: { state: { data?: MonitorList } }) => (q.state.data && poll.until(q.state.data) ? false : poll.ms) } : {}),
  });
  return { session, query };
}

/** C2: debounced server search. Latin needs two letters; one Chinese character is enough. */
export function useAirportSearch(text: string) {
  const session = useSession();
  const [q, setQ] = useState(text.trim());
  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(id);
  }, [text]);
  const searchable = /[㐀-鿿]/.test(q) || q.length >= 2;
  const token = session.data?.token;
  const query = useQuery({
    queryKey: ['airports', q],
    queryFn: () => api<{ results: Airport[] }>(`/v1/airports?q=${encodeURIComponent(q)}`, { token: token ?? '' }),
    enabled: searchable && token !== undefined,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return { query, searchable, settled: q === text.trim() };
}

export type SubmitOutcome =
  | { readonly kind: 'created'; readonly monitor: Monitor }
  | { readonly kind: 'duplicate'; readonly monitorId: string }
  | { readonly kind: 'limit'; readonly max: number }
  | { readonly kind: 'invalid'; readonly problems: readonly string[] }
  /** F-16: no usable source; C1c, the draft stays. */
  | { readonly kind: 'stopped' }
  | { readonly kind: 'refused'; readonly error: ApiError }
  /** No answer: the monitor may or may not exist. Retry with the same key (M-09, R-16). */
  | { readonly kind: 'unknown'; readonly error: ApiError };

export async function submitMonitor(token: string, key: string, body: MonitorRequest): Promise<SubmitOutcome> {
  try {
    const { monitor } = await api<{ monitor: Monitor }>('/v1/monitors', { method: 'POST', token, body, headers: { 'idempotency-key': key } });
    return { kind: 'created', monitor };
  } catch (e) {
    const error = e instanceof ApiError ? e : new ApiError(0, 'network');
    if (error.code === 'monitor_duplicate') return { kind: 'duplicate', monitorId: String(error.detail.monitorId) };
    if (error.code === 'monitor_limit') return { kind: 'limit', max: Number(error.detail.max) };
    if (error.code === 'source_stopped') return { kind: 'stopped' };
    if (error.code === 'invalid_monitor') return { kind: 'invalid', problems: (error.detail.problems as string[] | undefined) ?? [] };
    if (error.unanswered || error.status >= 500) return { kind: 'unknown', error };
    return { kind: 'refused', error };
  }
}

// ---------- recent airports (C5) ----------
const RECENT = 'airports.recent';

export function recentAirports(): Airport[] {
  try {
    return JSON.parse(prefs.get(RECENT) ?? '[]') as Airport[];
  } catch {
    return [];
  }
}

export function rememberAirport(a: Airport) {
  prefs.set(RECENT, JSON.stringify([a, ...recentAirports().filter((x) => x.iata !== a.iata)].slice(0, 8)));
}

/** Unique enough for an idempotency key (M-09); it only needs to be unique within one account. */
export function newSubmitKey(): string {
  const random = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${random()}${random()}${random()}`;
}

/** D19, C9: a new condition version (A-13). */
export async function changeCondition(token: string, id: string, condition: ConditionInput): Promise<Monitor> {
  return (await api<{ monitor: Monitor }>(`/v1/monitors/${encodeURIComponent(id)}/condition`, { method: 'POST', token, body: { condition } })).monitor;
}
