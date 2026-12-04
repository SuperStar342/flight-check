// 去预订与回来确认（rules.md J-01 至 J-05、F-08）。
import { DEFAULT_FETCH_PARAMS } from './fetch.ts';

const HOUR = 3_600_000;

export interface BookingParams {
  /** P-RETURN: back in the app within this long after a hand-off, ask "did you book?" once (J-04). */
  readonly returnMs: number;
  /** P-BOOK-FRESH: a live price older than this is checked again before booking (F-08). */
  readonly bookFreshMs: number;
}

export const DEFAULT_BOOKING_PARAMS: BookingParams = { returnMs: 24 * HOUR, bookFreshMs: DEFAULT_FETCH_PARAMS.bookFreshMs };

/** F-08: only a live source's price is worth refreshing first (D15); a cached one says when it was found instead. */
export function staleForBooking(kind: 'live' | 'cached', priceTime: number | null, now: number, p: BookingParams = DEFAULT_BOOKING_PARAMS): boolean {
  return kind === 'live' && priceTime !== null && now - priceTime > p.bookFreshMs;
}

export interface Handoff {
  readonly monitorId: string;
  readonly at: number;
}

/**
 * J-04: what to do with a remembered hand-off when the app comes back. Each hand-off is asked about at
 * most once, so the caller forgets it either way; past P-RETURN it is dropped without asking.
 */
export function onReturn(h: Handoff | null, now: number, p: BookingParams = DEFAULT_BOOKING_PARAMS): { readonly ask: string | null; readonly forget: boolean } {
  if (!h) return { ask: null, forget: false };
  if (now < h.at || now - h.at > p.returnMs) return { ask: null, forget: true };
  return { ask: h.monitorId, forget: true };
}
