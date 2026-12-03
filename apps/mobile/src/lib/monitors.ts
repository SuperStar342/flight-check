import type { Cabin, ConditionInput, RouteQuery } from '@flightcheck/domain';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, ApiError } from './api';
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
}

export interface MonitorList {
  readonly monitors: readonly Monitor[];
  readonly counts: { readonly open: number; readonly ended: number };
  readonly max: number;
}

export interface MonitorRequest extends RouteQuery {
  readonly cabin: Cabin;
  readonly condition: ConditionInput;
}

export function useMonitors() {
  const session = useSession();
  const token = session.data?.token;
  const query = useQuery({
    queryKey: ['monitors', token],
    queryFn: () => api<MonitorList>('/v1/monitors', { token: token ?? '' }),
    enabled: token !== undefined,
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
