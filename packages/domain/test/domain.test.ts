import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  cheapest,
  formatMoney,
  formatPercent,
  isCalendarDate,
  isStale,
  isTimeZone,
  majorAmount,
  minorDigits,
  money,
  priceDelta,
  queryKey,
  relativeTime,
  trendDirection,
  validateQuery,
  type Offer,
  type RouteQuery,
} from '../src/index.ts';

const query: RouteQuery = {
  origin: 'PVG',
  destination: 'NRT',
  departDate: '2026-12-18',
  returnDate: null,
  cabin: 'economy',
  adults: 1,
  currency: 'CNY',
};

describe('money', () => {
  it('matches the ISO minor units the runtime knows', () => {
    for (const c of ['CNY', 'USD', 'JPY', 'EUR', 'HKD', 'SGD', 'KWD', 'KRW', 'VND']) {
      const digits = new Intl.NumberFormat('en', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits;
      expect([c, minorDigits(c)]).toEqual([c, digits]);
    }
  });

  it('stores zero and three decimal currencies exactly (TC-27)', () => {
    expect(money(1234, 'JPY')).toEqual({ minor: 1234, currency: 'JPY' });
    expect(money(12.345, 'KWD')).toEqual({ minor: 12345, currency: 'KWD' });
    expect(majorAmount(money(12.345, 'KWD'))).toBe(12.345);
  });

  it('shows whole amounts without decimals and keeps real fractions', () => {
    expect(formatMoney(money(2180, 'CNY'))).toBe('¥2,180');
    expect(formatMoney(money(123.45, 'USD'))).toBe('US$123.45');
    expect(formatMoney(money(123, 'USD'))).toBe('US$123');
  });

  it('never prints two currencies with the same symbol', () => {
    const shown = ['CNY', 'JPY', 'USD', 'HKD', 'EUR', 'SGD'].map((c) => formatMoney(money(1, c)));
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('round-trips any minor amount', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e9 }), fc.constantFrom('CNY', 'JPY', 'KWD', 'USD'), (minor, currency) => {
        expect(money(majorAmount({ minor, currency }), currency).minor).toBe(minor);
      }),
    );
  });
});

describe('trend', () => {
  it('compares with the previous valid price', () => {
    const d = priceDelta(money(2180, 'CNY'), money(2490, 'CNY'));
    expect(d).toBeCloseTo(-0.1245, 4);
    expect(trendDirection(d)).toBe('down');
    expect(formatPercent(d ?? 0)).toBe('12.4%');
  });

  it('treats changes below 1% as flat and no history as new', () => {
    expect(trendDirection(0.0099)).toBe('flat');
    expect(trendDirection(0.01)).toBe('up');
    expect(trendDirection(-0.01)).toBe('down');
    expect(trendDirection(null)).toBe('new');
  });

  it('refuses to compare different currencies', () => {
    expect(priceDelta(money(100, 'CNY'), money(100, 'JPY'))).toBeNull();
  });
});

describe('time', () => {
  const now = Date.UTC(2026, 11, 1, 1, 41);
  it('follows the design wording boundaries', () => {
    expect(relativeTime(now - 59_000, now)).toEqual({ unit: 'now' });
    expect(relativeTime(now - 60_000, now)).toEqual({ unit: 'minute', value: 1 });
    expect(relativeTime(now - 59 * 60_000, now)).toEqual({ unit: 'minute', value: 59 });
    expect(relativeTime(now - 60 * 60_000, now)).toEqual({ unit: 'hour', value: 1 });
    expect(relativeTime(now - 24 * 3_600_000, now)).toEqual({ unit: 'day', value: 1 });
  });

  it('never goes negative when clocks disagree', () => {
    expect(relativeTime(now + 5 * 60_000, now)).toEqual({ unit: 'now' });
  });

  it('is stale only after the limit', () => {
    const nine = 9 * 3_600_000;
    expect(isStale(now - nine, now, nine)).toBe(false);
    expect(isStale(now - nine - 1, now, nine)).toBe(true);
  });

  it('checks IANA zones', () => {
    expect(isTimeZone('Asia/Shanghai')).toBe(true);
    expect(isTimeZone('Mars/Base')).toBe(false);
    expect(isTimeZone('')).toBe(false);
  });
});

describe('query', () => {
  it('accepts a valid query and builds a stable key', () => {
    expect(validateQuery(query)).toEqual([]);
    expect(queryKey(query)).toBe('PVG|NRT|2026-12-18||economy|1|CNY');
  });

  it('reports each problem', () => {
    expect(validateQuery({ ...query, destination: 'PVG' })).toEqual(['same_airport']);
    expect(validateQuery({ ...query, departDate: '2026-02-30' })).toEqual(['depart_invalid']);
    expect(validateQuery({ ...query, returnDate: '2026-12-17' })).toEqual(['return_before_depart']);
    expect(validateQuery({ ...query, adults: 10 })).toEqual(['adults_invalid']);
    expect(validateQuery({ ...query, adults: 1.5 })).toEqual(['adults_invalid']);
    expect(validateQuery({ ...query, currency: 'cny' })).toEqual(['currency_invalid']);
  });

  it('separates queries that differ in any part', () => {
    const variants: RouteQuery[] = [
      query,
      { ...query, returnDate: '2026-12-20' },
      { ...query, cabin: 'business' },
      { ...query, adults: 2 },
      { ...query, currency: 'USD' },
      { ...query, origin: 'NRT', destination: 'PVG' },
    ];
    expect(new Set(variants.map(queryKey)).size).toBe(variants.length);
  });

  it('knows real calendar dates', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2027-02-29')).toBe(false);
    expect(isCalendarDate('2027-13-01')).toBe(false);
    expect(isCalendarDate('27-01-01')).toBe(false);
  });
});

describe('offers', () => {
  it('picks the cheapest', () => {
    const offer = (amountMinor: number): Offer => ({
      legs: [],
      amountMinor,
      currency: 'CNY',
      perAdult: true,
      taxIncluded: true,
      priceTime: '2026-12-01T01:41:00Z',
      expiresAt: null,
      deepLink: null,
    });
    expect(cheapest([offer(300), offer(100), offer(200)])?.amountMinor).toBe(100);
    expect(cheapest([])).toBeNull();
  });
});
