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
