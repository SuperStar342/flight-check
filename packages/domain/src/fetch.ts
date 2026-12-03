// M3：一次查询结果怎么归类（F-04 至 F-07、F-12），健康度怎么变（计划书 7.2），下次什么时候查（F-01、F-02、F-06）。
// 纯函数，不碰网络、数据库和时钟。
import type { RouteQuery } from './query.ts';
import { cheapest, type FareResult, type Offer } from './source.ts';

export interface FetchParams {
  readonly intervalMs: number; // P-INTERVAL
  readonly jitter: number; // P-JITTER
  readonly retryMs: number; // P-RETRY interval
  readonly retries: number; // P-RETRY count
  readonly staleLiveMs: number; // P-STALE for live sources
  readonly staleCachedMs: number; // P-STALE fallback for cached sources
  readonly outlier: number; // P-OUTLIER
  readonly outlierWindow: number;
  readonly confirmMinMs: number; // P-CONFIRM
  readonly confirmMaxMs: number;
  readonly confirmTolerance: number;
  readonly bookFreshMs: number; // P-BOOK-FRESH
  readonly refreshMinMs: number; // P-REFRESH-MIN
}

const MIN = 60_000;
const HOUR = 60 * MIN;

export const DEFAULT_FETCH_PARAMS: FetchParams = {
  intervalMs: 6 * HOUR,
  jitter: 0.1,
  retryMs: 15 * MIN,
  retries: 3,
  staleLiveMs: 9 * HOUR,
  staleCachedMs: 24 * HOUR,
  outlier: 0.5,
  outlierWindow: 7,
  confirmMinMs: 5 * MIN,
  confirmMaxMs: 10 * MIN,
  confirmTolerance: 0.1,
  bookFreshMs: 60 * MIN,
  refreshMinMs: 15 * MIN,
};

/**
 * valid: may be compared and alerted on. Every other kind is stored but never alerts (I-04).
 * stale: older than P-STALE. currency: only other currencies came back (F-05).
 * suspect: far from recent prices, waiting for a confirming re-check (F-06).
 * invalid: no offer is per adult, tax included and above zero (F-04).
 */
export type ObservationKind = 'valid' | 'empty' | 'error' | 'currency' | 'suspect' | 'stale' | 'invalid';

export interface Observation {
  readonly kind: ObservationKind;
  readonly amountMinor: number | null;
  readonly currency: string | null;
  readonly priceTime: number | null;
  readonly offer: Offer | null;
  readonly retryable: boolean;
}

export interface ClassifyContext {
  readonly now: number;
  readonly sourceKind: 'live' | 'cached';
  /** Amounts of recent valid prices, newest first. */
  readonly recentValid: readonly number[];
  /** Amount of a suspect price waiting for confirmation, if any. */
  readonly confirming: number | null;
  readonly params?: FetchParams;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

const none = (kind: ObservationKind, retryable = false): Observation => ({ kind, amountMinor: null, currency: null, priceTime: null, offer: null, retryable });

export function classify(result: FareResult, query: RouteQuery, ctx: ClassifyContext): Observation {
  const p = ctx.params ?? DEFAULT_FETCH_PARAMS;
  if (result.kind === 'error') return none('error', result.retryable);
  if (result.kind === 'empty') return none('empty');
  const eligible = result.offers.filter(
    (o) => o.perAdult && o.taxIncluded && Number.isSafeInteger(o.amountMinor) && o.amountMinor > 0 && Number.isFinite(Date.parse(o.priceTime)),
  );
  if (eligible.length === 0) return none('invalid');
  const same = eligible.filter((o) => o.currency === query.currency);
  if (same.length === 0) {
    const other = cheapest(eligible) as Offer;
    return { kind: 'currency', amountMinor: other.amountMinor, currency: other.currency, priceTime: Date.parse(other.priceTime), offer: other, retryable: false };
  }
  const best = cheapest(same) as Offer;
  const priceTime = Date.parse(best.priceTime);
  const base = { amountMinor: best.amountMinor, currency: best.currency, priceTime, offer: best, retryable: false };
  if (ctx.now - priceTime > staleAfter(ctx.sourceKind, best, p)) return { ...base, kind: 'stale' };
  const m = median(ctx.recentValid.slice(0, p.outlierWindow));
  if (m !== null && Math.abs(best.amountMinor - m) / m >= p.outlier) {
    const confirmed = ctx.confirming !== null && Math.abs(best.amountMinor - ctx.confirming) / ctx.confirming <= p.confirmTolerance;
    return { ...base, kind: confirmed ? 'valid' : 'suspect' };
  }
  return { ...base, kind: 'valid' };
}

/** P-STALE: live sources 1.5 intervals; cached sources the source's own expiry, else 24 h. */
export function staleAfter(sourceKind: 'live' | 'cached', offer: Pick<Offer, 'priceTime' | 'expiresAt'> | null, p = DEFAULT_FETCH_PARAMS): number {
  if (sourceKind === 'live') return p.staleLiveMs;
  const expires = offer?.expiresAt ? Date.parse(offer.expiresAt) - Date.parse(offer.priceTime) : NaN;
  return Number.isFinite(expires) && expires > 0 ? expires : p.staleCachedMs;
}

// ---------- health (plan 7.2) ----------

export type HealthState = 'pending' | 'ok' | 'noresult' | 'failing' | 'currency';

export interface Health {
  readonly state: HealthState;
  /** A valid price has been seen at least once. */
  readonly everPriced: boolean;
  readonly emptyStreak: number;
  readonly failStreak: number;
}

export const INITIAL_HEALTH: Health = { state: 'pending', everPriced: false, emptyStreak: 0, failStreak: 0 };

export function nextHealth(h: Health, kind: ObservationKind, p = DEFAULT_FETCH_PARAMS): Health {
  switch (kind) {
    case 'valid': // HS-01, HS-06, HS-08, HS-10, HS-13
      return { state: 'ok', everPriced: true, emptyStreak: 0, failStreak: 0 };
    case 'empty': {
      const emptyStreak = h.emptyStreak + 1;
      // HS-02 never priced; HS-12 already without offers; HS-05 second empty in a row;
      // HS-04 a first empty after prices keeps the monitor normal and shows the last price.
      const state = !h.everPriced || h.state === 'noresult' || emptyStreak >= 2 ? 'noresult' : 'ok';
      return { ...h, state, emptyStreak, failStreak: 0 };
    }
    case 'error': {
      const failStreak = h.failStreak + 1;
      return { ...h, failStreak, state: failStreak >= p.retries ? 'failing' : h.state }; // HS-03, HS-07
    }
    case 'currency': // HS-09
      return { ...h, state: 'currency', failStreak: 0 };
    case 'suspect': // HS-11: unchanged until confirmed
      return { ...h, failStreak: 0 };
    case 'stale':
    case 'invalid':
      return { ...h, failStreak: 0 };
  }
}

// ---------- schedule (F-01, F-02, F-06) ----------

/** When to query again after an observation. `random` is in [0, 1). */
export function nextCheckAt(kind: ObservationKind, failStreak: number, now: number, random: number, p = DEFAULT_FETCH_PARAMS): number {
  if (kind === 'error' && failStreak % p.retries !== 0) return now + p.retryMs; // retry 15 min apart, three tries per slot
  if (kind === 'suspect') return now + p.confirmMinMs + Math.round(random * (p.confirmMaxMs - p.confirmMinMs));
  return now + Math.round(p.intervalMs * (1 + p.jitter * (2 * random - 1)));
}

/**
 * F-09: a refresh may run once P-REFRESH-MIN has passed since the last query. Opening the
 * detail page refreshes automatically only when the price is also older than P-BOOK-FRESH.
 */
export function refreshAllowed(
  mode: 'manual' | 'auto',
  priceTime: number | null,
  lastCheckedAt: number | null,
  now: number,
  p = DEFAULT_FETCH_PARAMS,
): { ok: boolean; retryAt: number | null } {
  // Only a person waits for a retry time; an automatic refresh just doesn't happen.
  if (lastCheckedAt !== null && now - lastCheckedAt < p.refreshMinMs) return { ok: false, retryAt: mode === 'manual' ? lastCheckedAt + p.refreshMinMs : null };
  if (mode === 'auto' && priceTime !== null && now - priceTime < p.bookFreshMs) return { ok: false, retryAt: null };
  return { ok: true, retryAt: null };
}
