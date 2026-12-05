import type { Cabin, RouteQuery } from './query.ts';

export interface SourceDeclaration {
  readonly id: string;
  readonly name: string;
  readonly kind: 'live' | 'cached';
  readonly currencies: readonly string[];
  readonly cabins: readonly Cabin[];
  readonly cityCodes: boolean;
  readonly roundTrip: boolean;
  readonly maxAdvanceDays: number;
  readonly limits: { readonly perMinute: number; readonly perMonth: number | null };
  readonly allows: {
    readonly schedule: boolean;
    readonly storeHistory: boolean;
    readonly display: boolean;
    readonly notify: boolean;
    readonly link: boolean;
  };
  readonly terms: { readonly reference: string; readonly confirmedOn: string } | null;
}

export interface FlightLeg {
  readonly airline: string;
  readonly flightNumber: string;
  readonly from: string;
  readonly to: string;
  readonly departLocal: string;
  readonly arriveLocal: string;
  readonly dayOffset: number;
  readonly durationMinutes: number;
  readonly stops: number;
}

export interface Offer {
  readonly legs: readonly FlightLeg[];
  readonly amountMinor: number;
  readonly currency: string;
  readonly perAdult: boolean;
  readonly taxIncluded: boolean;
  readonly priceTime: string;
  readonly expiresAt: string | null;
  readonly deepLink: string | null;
}

export type FareResult =
  | { readonly kind: 'offers'; readonly offers: readonly Offer[] }
  | { readonly kind: 'empty' }
  | { readonly kind: 'error'; readonly retryable: boolean; readonly reason: string };

export interface FareSource {
  readonly declaration: SourceDeclaration;
  search(query: RouteQuery): Promise<FareResult>;
}

export function cheapest(offers: readonly Offer[]): Offer | null {
  return offers.reduce<Offer | null>((best, o) => (best === null || o.amountMinor < best.amountMinor ? o : best), null);
}

export type LicenceProblem = 'no_terms' | 'schedule' | 'storeHistory' | 'display' | 'notify';

/**
 * G0 (docs/开发计划书.md 8.2): what stops a source from serving users. A production source needs a
 * written-terms record and permission to query on a schedule, keep history, show and notify.
 * Links are optional: without them the app offers "copy route" (J-03).
 */
export function licenceProblems(d: SourceDeclaration): LicenceProblem[] {
  const problems: LicenceProblem[] = d.terms ? [] : ['no_terms'];
  for (const k of ['schedule', 'storeHistory', 'display', 'notify'] as const) if (!d.allows[k]) problems.push(k);
  return problems;
}

/** P-SOURCE-DOWN (F-11). */
export interface SourceHealthParams {
  readonly windowMs: number;
  readonly minRequests: number;
  readonly minKeys: number;
}

export const DEFAULT_SOURCE_HEALTH: SourceHealthParams = { windowMs: 2 * 3_600_000, minRequests: 3, minKeys: 2 };

/** The requests made in the last P-SOURCE-DOWN window. Only request errors count as failures. */
export interface SourceWindow {
  readonly requests: number;
  readonly failures: number;
  readonly keys: number;
}

/**
 * F-11: every request in the window failed, with enough of them across enough routes, means the
 * source is down; any request that did not fail means it is up; anything else keeps the old verdict.
 */
export function sourceVerdict(w: SourceWindow, p = DEFAULT_SOURCE_HEALTH): 'down' | 'up' | 'unchanged' {
  if (w.requests === 0) return 'unchanged';
  if (w.failures < w.requests) return 'up';
  return w.requests >= p.minRequests && w.keys >= p.minKeys ? 'down' : 'unchanged';
}
