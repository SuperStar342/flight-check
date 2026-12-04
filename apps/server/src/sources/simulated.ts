import { queryKey, type FareResult, type FareSource, type FlightLeg, type Offer, type RouteQuery, type SourceDeclaration } from '@flightcheck/domain';

export type Step =
  | { readonly kind: 'price'; readonly amountMinor: number; readonly currency?: string; readonly ageMinutes?: number }
  | { readonly kind: 'empty' }
  | { readonly kind: 'error'; readonly retryable?: boolean }
  | { readonly kind: 'delay'; readonly ms: number; readonly then: Step };

export type Script = (query: RouteQuery, call: number) => Step;

export interface SimulatedOptions {
  readonly script: Script;
  readonly now: () => number;
  readonly kind?: 'live' | 'cached';
  readonly sleep?: (ms: number) => Promise<void>;
  /** Development only: offers link to this mock booking page, so D14's first group can be walked through. */
  readonly linkBase?: string;
}

// 虚构航司，航班号故意不用真实格式。
const CARRIERS = [
  { airline: '云岚航空', flightNumber: 'YUN-218', depart: '10:45', arrive: '14:20', minutes: 155, stops: 0, day: 0, extra: 0 },
  { airline: '沧海航空', flightNumber: 'CANG-506', depart: '13:20', arrive: '17:05', minutes: 165, stops: 0, day: 0, extra: 0.037 },
  { airline: '栖木航空', flightNumber: 'QIMU-73', depart: '22:10', arrive: '06:35', minutes: 445, stops: 1, day: 1, extra: 0.106 },
] as const;

export class SimulatedSource implements FareSource {
  readonly declaration: SourceDeclaration;
  readonly #options: SimulatedOptions;
  readonly #calls = new Map<string, number>();

  constructor(options: SimulatedOptions) {
    this.#options = options;
    this.declaration = {
      id: 'simulated',
      name: '示例数据源',
      kind: options.kind ?? 'live',
      currencies: ['CNY', 'USD', 'JPY', 'EUR', 'HKD', 'SGD'],
      cabins: ['economy', 'premium', 'business', 'first'],
      cityCodes: true,
      roundTrip: true,
      maxAdvanceDays: 330,
      limits: { perMinute: 600, perMonth: null },
      allows: { schedule: true, storeHistory: true, display: true, notify: true, link: true },
      terms: null,
    };
  }

  async search(query: RouteQuery): Promise<FareResult> {
    const key = queryKey(query);
    const call = this.#calls.get(key) ?? 0;
    this.#calls.set(key, call + 1);
    let step = this.#options.script(query, call);
    while (step.kind === 'delay') {
      await (this.#options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(step.ms);
      step = step.then;
    }
    if (step.kind === 'empty') return { kind: 'empty' };
    if (step.kind === 'error') return { kind: 'error', retryable: step.retryable ?? true, reason: 'simulated' };
    const { amountMinor, currency = query.currency, ageMinutes = 0 } = step;
    const priceTime = new Date(this.#options.now() - ageMinutes * 60_000).toISOString();
    return {
      kind: 'offers',
      offers: CARRIERS.map((c): Offer => {
        const out: FlightLeg = {
          airline: c.airline,
          flightNumber: c.flightNumber,
          from: query.origin,
          to: query.destination,
          departLocal: `${query.departDate}T${c.depart}`,
          arriveLocal: c.arrive,
          dayOffset: c.day,
          durationMinutes: c.minutes,
          stops: c.stops,
        };
        const back: FlightLeg[] = query.returnDate
          ? [{ ...out, from: query.destination, to: query.origin, departLocal: `${query.returnDate}T${c.depart}` }]
          : [];
        return {
          legs: [out, ...back],
          // Whole currency units, like real fares in CNY.
          amountMinor: Math.round((amountMinor * (1 + c.extra)) / 100) * 100,
          currency,
          perAdult: true,
          taxIncluded: true,
          priceTime,
          expiresAt: null,
          deepLink: this.#options.linkBase
            ? `${this.#options.linkBase}?${new URLSearchParams({ from: query.origin, to: query.destination, date: query.departDate, return: query.returnDate ?? '', cabin: query.cabin, adults: String(query.adults), flight: c.flightNumber }).toString()}`
            : null,
        };
      }),
    };
  }
}

const at = <T>(list: readonly T[], i: number): T => list[Math.min(i, list.length - 1)] as T;
const prices = (...list: number[]): Script => (_q, call) => ({ kind: 'price', amountMinor: at(list, call) * 100 });

export const scenarios = {
  drop: prices(2490, 2380, 2260, 2180, 1980),
  rise: prices(1980, 2050, 2180, 2320, 2490),
  flat: prices(2180, 2185, 2178, 2181),
  target: prices(2100, 1990, 1985, 1980, 1930, 2050, 1990),
  outlier: prices(2180, 2190, 870, 2185),
  none: () => ({ kind: 'empty' }),
  appears: (_q, call) => (call < 2 ? { kind: 'empty' } : { kind: 'price', amountMinor: 186_000 }),
  fails: (_q, call) => (call >= 1 && call <= 3 ? { kind: 'error' } : { kind: 'price', amountMinor: 218_000 }),
  mismatch: (_q, call) => (call === 1 ? { kind: 'price', amountMinor: 45_000, currency: 'JPY' } : { kind: 'price', amountMinor: 218_000 }),
  stale: () => ({ kind: 'price', amountMinor: 218_000, ageMinutes: 10 * 60 }),
  slow: () => ({ kind: 'delay', ms: 12_000, then: { kind: 'price', amountMinor: 218_000 } }),
  /** For local development: each route gets its own base price and drifts up and down; some routes have no offers. */
  walk: (q, call) => {
    let h = 2166136261;
    for (const ch of queryKey(q)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    if (h % 11 === 0) return { kind: 'empty' };
    const base = 80_000 + (h % 400_000);
    return { kind: 'price', amountMinor: Math.round((base * (1 + 0.08 * Math.sin(call * 1.3 + (h % 7)))) / 100) * 100 };
  },
} satisfies Record<string, Script>;
