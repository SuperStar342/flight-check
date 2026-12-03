import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  classify,
  DEFAULT_FETCH_PARAMS as P,
  INITIAL_HEALTH,
  median,
  nextCheckAt,
  nextHealth,
  refreshAllowed,
  staleAfter,
  type FareResult,
  type Health,
  type ObservationKind,
  type Offer,
  type RouteQuery,
} from '../src/index.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.parse('2026-12-03T10:00:00Z');
const query: RouteQuery = { origin: 'PVG', destination: 'NRT', departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, currency: 'CNY' };

const offer = (amountMinor: number, over: Partial<Offer> = {}): Offer => ({
  legs: [],
  amountMinor,
  currency: 'CNY',
  perAdult: true,
  taxIncluded: true,
  priceTime: new Date(NOW).toISOString(),
  expiresAt: null,
  deepLink: null,
  ...over,
});
const offers = (...list: Offer[]): FareResult => ({ kind: 'offers', offers: list });
const ctx = (over: Partial<Parameters<typeof classify>[2]> = {}) => ({ now: NOW, sourceKind: 'live' as const, recentValid: [], confirming: null, ...over });

describe('classify (F-04 to F-07, F-12)', () => {
  it('takes the cheapest eligible offer in the monitor currency', () => {
    const o = classify(offers(offer(220000), offer(198000), offer(150000, { perAdult: false }), offer(100000, { taxIncluded: false })), query, ctx());
    expect([o.kind, o.amountMinor, o.priceTime]).toEqual(['valid', 198000, NOW]);
  });

  it('keeps empty, error and invalid results apart', () => {
    expect(classify({ kind: 'empty' }, query, ctx()).kind).toBe('empty');
    expect(classify({ kind: 'error', retryable: true, reason: 'x' }, query, ctx())).toMatchObject({ kind: 'error', retryable: true });
    expect(classify(offers(offer(0), offer(-5), offer(10, { priceTime: 'nope' })), query, ctx()).kind).toBe('invalid');
  });

  it('reports other currencies without converting (F-05)', () => {
    const o = classify(offers(offer(45000, { currency: 'JPY' })), query, ctx());
    expect([o.kind, o.amountMinor, o.currency]).toEqual(['currency', 45000, 'JPY']);
  });

  it('uses the price time, not the query time, for staleness (F-07, F-12)', () => {
    const old = new Date(NOW - 10 * HOUR).toISOString();
    expect(classify(offers(offer(200000, { priceTime: old })), query, ctx()).kind).toBe('stale');
    expect(classify(offers(offer(200000, { priceTime: new Date(NOW - 8 * HOUR).toISOString() })), query, ctx()).kind).toBe('valid');
    // Cached sources: their own expiry, else 24 hours.
    expect(classify(offers(offer(200000, { priceTime: old })), query, ctx({ sourceKind: 'cached' })).kind).toBe('valid');
    expect(staleAfter('cached', { priceTime: old, expiresAt: new Date(NOW - 9 * HOUR).toISOString() })).toBe(HOUR);
  });

  it('holds back a price far from the recent median until a re-check confirms it (F-06)', () => {
    const recent = [218000, 219000, 218500, 217000];
    expect(classify(offers(offer(87000)), query, ctx({ recentValid: recent })).kind).toBe('suspect');
    expect(classify(offers(offer(90000)), query, ctx({ recentValid: recent, confirming: 87000 })).kind).toBe('valid');
    expect(classify(offers(offer(150000)), query, ctx({ recentValid: recent, confirming: 87000 })).kind).toBe('valid');
    expect(classify(offers(offer(100000)), query, ctx({ recentValid: recent, confirming: 87000 })).kind).toBe('suspect');
    expect(classify(offers(offer(330000)), query, ctx({ recentValid: recent })).kind).toBe('suspect');
    expect(classify(offers(offer(87000)), query, ctx()).kind).toBe('valid'); // nothing to compare with yet
  });

  it('computes medians', () => {
    expect([median([]), median([3, 1, 2]), median([4, 1, 3, 2])]).toEqual([null, 2, 2.5]);
  });
});

describe('health (plan 7.2)', () => {
  const run = (h: Health, ...kinds: ObservationKind[]) => kinds.reduce((s, k) => nextHealth(s, k), h);
  const priced = run(INITIAL_HEALTH, 'valid');

  it('HS-01 first valid price', () => expect(priced).toEqual({ state: 'ok', everPriced: true, emptyStreak: 0, failStreak: 0 }));
  it('HS-02 never priced, no result', () => expect(run(INITIAL_HEALTH, 'error', 'empty')).toMatchObject({ state: 'noresult', failStreak: 0 }));
  it('HS-03 never priced, three failures', () => {
    expect(run(INITIAL_HEALTH, 'error', 'error').state).toBe('pending');
    expect(run(INITIAL_HEALTH, 'error', 'error', 'error').state).toBe('failing');
  });
  it('HS-04 first empty after prices stays normal', () => expect(run(priced, 'empty')).toMatchObject({ state: 'ok', emptyStreak: 1 }));
  it('HS-05 second empty in a row', () => expect(run(priced, 'empty', 'empty').state).toBe('noresult'));
  it('HS-06 offers come back', () => expect(run(priced, 'empty', 'empty', 'valid').state).toBe('ok'));
  it('HS-07 priced, three failures', () => expect(run(priced, 'error', 'error', 'error')).toMatchObject({ state: 'failing', everPriced: true }));
  it('HS-08 recovers from failing', () => expect(run(priced, 'error', 'error', 'error', 'valid')).toMatchObject({ state: 'ok', failStreak: 0 }));
  it('HS-09 other currency', () => expect(run(priced, 'currency').state).toBe('currency'));
  it('HS-10 same currency again', () => expect(run(priced, 'currency', 'valid').state).toBe('ok'));
  it('HS-11 suspect changes nothing', () => {
    for (const h of [INITIAL_HEALTH, priced, run(priced, 'empty', 'empty')]) expect(nextHealth(h, 'suspect').state).toBe(h.state);
  });
  it('HS-12 no result stays no result', () => expect(run(priced, 'empty', 'empty', 'empty').state).toBe('noresult'));
  it('HS-13 normal stays normal and clears counters', () => expect(run(priced, 'empty', 'valid')).toEqual(priced));

  it('holds for any sequence: valid always ends normal; failing needs three failures in a row', () => {
    const kinds: ObservationKind[] = ['valid', 'empty', 'error', 'currency', 'suspect', 'stale', 'invalid'];
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...kinds), { maxLength: 40 }), (seq) => {
        let h = INITIAL_HEALTH;
        let errors = 0;
        let sawValid = false;
        for (const k of seq) {
          const before = h;
          h = nextHealth(h, k);
          errors = k === 'error' ? errors + 1 : 0;
          sawValid ||= k === 'valid';
          if (k === 'valid') expect(h.state).toBe('ok');
          if (h.state === 'failing' && before.state !== 'failing') expect(errors).toBeGreaterThanOrEqual(3);
          expect(h.everPriced).toBe(sawValid);
        }
      }),
    );
  });
});

describe('schedule (F-01, F-02, F-06)', () => {
  it('spreads regular checks over the interval ± jitter', () => {
    expect(nextCheckAt('valid', 0, NOW, 0)).toBe(NOW + 0.9 * P.intervalMs);
    expect(nextCheckAt('valid', 0, NOW, 0.5)).toBe(NOW + P.intervalMs);
    expect(nextCheckAt('empty', 0, NOW, 0.999999)).toBeLessThanOrEqual(NOW + 1.1 * P.intervalMs);
  });

  it('retries twice 15 minutes apart, then waits for the next slot', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => nextCheckAt('error', n, NOW, 0.5) - NOW)).toEqual([
      15 * MIN, 15 * MIN, P.intervalMs, 15 * MIN, 15 * MIN, P.intervalMs,
    ]);
  });

  it('re-checks a suspect price after 5 to 10 minutes', () => {
    expect(nextCheckAt('suspect', 0, NOW, 0) - NOW).toBe(5 * MIN);
    expect(nextCheckAt('suspect', 0, NOW, 0.999) - NOW).toBeLessThanOrEqual(10 * MIN);
  });
});

describe('refresh (F-09)', () => {
  it('limits refreshes to one per 15 minutes', () => {
    expect(refreshAllowed('manual', NOW - HOUR, NOW - 5 * MIN, NOW)).toEqual({ ok: false, retryAt: NOW + 10 * MIN });
    expect(refreshAllowed('manual', NOW - 5 * MIN, NOW - 20 * MIN, NOW).ok).toBe(true);
  });

  it('refreshes automatically only when the price is older than an hour', () => {
    expect(refreshAllowed('auto', NOW - 30 * MIN, NOW - 30 * MIN, NOW)).toEqual({ ok: false, retryAt: null });
    expect(refreshAllowed('auto', NOW - 2 * HOUR, NOW - 30 * MIN, NOW).ok).toBe(true);
    expect(refreshAllowed('auto', null, null, NOW).ok).toBe(true);
    // just checked: an automatic refresh is quietly skipped, never "too soon"
    expect(refreshAllowed('auto', NOW - 20_000, NOW - 20_000, NOW)).toEqual({ ok: false, retryAt: null });
    expect(refreshAllowed('auto', NOW - 2 * HOUR, NOW - 5 * MIN, NOW)).toEqual({ ok: false, retryAt: null });
  });
});
