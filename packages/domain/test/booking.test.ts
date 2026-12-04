import { describe, expect, it } from 'vitest';
import { DEFAULT_BOOKING_PARAMS as P, onReturn, staleForBooking } from '../src/booking.ts';

const NOW = Date.parse('2026-12-04T10:00:00Z');
const MIN = 60_000;

describe('F-08 freshness before booking', () => {
  it('asks to refresh a live price older than P-BOOK-FRESH, never a cached one', () => {
    expect(P.bookFreshMs).toBe(60 * MIN);
    expect(staleForBooking('live', NOW - 60 * MIN, NOW)).toBe(false);
    expect(staleForBooking('live', NOW - 61 * MIN, NOW)).toBe(true);
    expect(staleForBooking('cached', NOW - 10 * 60 * MIN, NOW)).toBe(false);
    expect(staleForBooking('live', null, NOW)).toBe(false);
  });
});

describe('J-04 asking once on return', () => {
  it('asks within P-RETURN and forgets the hand-off so it is asked at most once', () => {
    expect(onReturn({ monitorId: 'm', at: NOW - 5 * MIN }, NOW)).toEqual({ ask: 'm', forget: true });
    expect(onReturn({ monitorId: 'm', at: NOW - P.returnMs }, NOW)).toEqual({ ask: 'm', forget: true });
  });

  it('drops a hand-off past P-RETURN, or one from the future (clock changed), without asking', () => {
    expect(onReturn({ monitorId: 'm', at: NOW - P.returnMs - 1 }, NOW)).toEqual({ ask: null, forget: true });
    expect(onReturn({ monitorId: 'm', at: NOW + MIN }, NOW)).toEqual({ ask: null, forget: true });
  });

  it('does nothing without a hand-off', () => {
    expect(onReturn(null, NOW)).toEqual({ ask: null, forget: false });
  });
});
