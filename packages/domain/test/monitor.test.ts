import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  checkWindow,
  DEFAULT_MONITOR_PARAMS,
  departWindow,
  expiresAt,
  localDate,
  startOfLocalDay,
  utcOffsetMinutes,
  minTarget,
  validateCondition,
} from '../src/index.ts';

const HOUR = 3_600_000;

describe('startOfLocalDay (M-04, T-06)', () => {
  it('is local midnight converted to UTC', () => {
    expect(new Date(startOfLocalDay('2027-03-10', 'Asia/Shanghai')).toISOString()).toBe('2027-03-09T16:00:00.000Z');
    expect(new Date(startOfLocalDay('2027-03-10', 'America/New_York')).toISOString()).toBe('2027-03-10T05:00:00.000Z');
    expect(new Date(startOfLocalDay('2027-03-10', 'Asia/Kathmandu')).toISOString()).toBe('2027-03-09T18:15:00.000Z');
    expect(new Date(startOfLocalDay('2027-03-10', 'Pacific/Kiritimati')).toISOString()).toBe('2027-03-09T10:00:00.000Z');
  });

  it('takes the first existing moment when 00:00 is skipped by DST', () => {
    // Chile moves clocks from 00:00 to 01:00 on the first Sunday of September.
    const start = startOfLocalDay('2027-09-05', 'America/Santiago');
    expect(localDate(start, 'America/Santiago')).toBe('2027-09-05');
    expect(localDate(start - 60_000, 'America/Santiago')).toBe('2027-09-04');
    expect(new Date(start).toISOString()).toBe('2027-09-05T04:00:00.000Z');
  });

  it('always lands on the first minute of the right local date', () => {
    const zones = ['Asia/Shanghai', 'America/Los_Angeles', 'Europe/London', 'Australia/Adelaide', 'America/Santiago', 'Pacific/Chatham', 'America/St_Johns'];
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 800 }), fc.constantFrom(...zones), (offset, zone) => {
        const date = addDays('2026-12-01', offset);
        const start = startOfLocalDay(date, zone);
        expect(localDate(start, zone)).toBe(date);
        expect(localDate(start - 60_000, zone)).toBe(addDays(date, -1));
      }),
    );
  });
});

describe('utcOffsetMinutes', () => {
  it('reads current offsets including half and quarter hours', () => {
    const jan = Date.parse('2027-01-15T12:00:00Z');
    expect(utcOffsetMinutes(jan, 'Asia/Shanghai')).toBe(480);
    expect(utcOffsetMinutes(jan, 'Asia/Kathmandu')).toBe(345);
    expect(utcOffsetMinutes(jan, 'America/St_Johns')).toBe(-210);
    expect(utcOffsetMinutes(jan, 'UTC')).toBe(0);
  });
});

describe('departure window (P-ADVANCE)', () => {
  const now = Date.parse('2026-12-03T10:00:00Z'); // 18:00 in Shanghai, 02:00 in Los Angeles

  it('counts days in the origin calendar', () => {
    expect(departWindow(now, 'Asia/Shanghai')).toEqual({ earliest: '2026-12-04', latest: addDays('2026-12-03', 330) });
    expect(departWindow(now, 'America/Los_Angeles').earliest).toBe('2026-12-04');
    expect(departWindow(Date.parse('2026-12-03T20:00:00Z'), 'Asia/Shanghai').earliest).toBe('2026-12-05');
  });

  it('rejects today, too far, and departures closer than one query interval', () => {
    expect(checkWindow('2026-12-03', null, 'Asia/Shanghai', now)).toEqual(['depart_too_soon']);
    expect(checkWindow('2026-12-04', null, 'Asia/Shanghai', now)).toEqual([]);
    // Tomorrow starts 6 h from now in Shanghai: exactly one interval is allowed, a minute less is not.
    expect(checkWindow('2026-12-04', null, 'Asia/Shanghai', Date.parse('2026-12-03T09:59:00Z'))).toEqual([]);
    expect(checkWindow('2026-12-04', null, 'Asia/Shanghai', Date.parse('2026-12-03T10:01:00Z'))).toEqual(['depart_too_soon']);
    expect(checkWindow(addDays('2026-12-03', 331), null, 'Asia/Shanghai', now)).toEqual(['depart_too_far']);
    expect(checkWindow('2026-12-10', addDays('2026-12-03', 331), 'Asia/Shanghai', now)).toEqual(['return_too_far']);
  });

  it('agrees with expiresAt', () => {
    const exp = expiresAt('2026-12-04', 'Asia/Shanghai');
    expect(exp - now).toBe(6 * HOUR);
    expect(exp - now >= DEFAULT_MONITOR_PARAMS.intervalMs).toBe(true);
  });
});

describe('P-TARGET-MIN', () => {
  it('allows a target down to half the start price, rounded up, and only once there is a start price', () => {
    expect(minTarget(438700)).toBe(219350);
    expect(minTarget(438701)).toBe(219351);
    expect(validateCondition({ type: 'target', targetMinor: 219350 }, undefined, 438700)).toEqual([]);
    expect(validateCondition({ type: 'target', targetMinor: 219349 }, undefined, 438700)).toEqual(['target_too_low']);
    expect(validateCondition({ type: 'target', targetMinor: 100 }, undefined, null)).toEqual([]);
    expect(validateCondition({ type: 'target', targetMinor: 0 }, undefined, 438700)).toEqual(['target_invalid']);
    // Drops are bounded by P-DROP already; the start price does not change them.
    expect(validateCondition({ type: 'drop', dropPercent: 50 }, undefined, 438700)).toEqual([]);
  });
});

describe('validateCondition (A-01)', () => {
  it('accepts positive whole targets and drops in range', () => {
    expect(validateCondition({ type: 'target', targetMinor: 200000 })).toEqual([]);
    expect(validateCondition({ type: 'drop', dropPercent: 10 })).toEqual([]);
    expect(validateCondition({ type: 'any' })).toEqual([]);
  });

  it('rejects zero, negative, fractional and out-of-range values', () => {
    for (const targetMinor of [0, -1, 1.5, Number.NaN, 2 ** 60]) expect(validateCondition({ type: 'target', targetMinor })).toEqual(['target_invalid']);
    for (const dropPercent of [0, 51, 2.5, -3]) expect(validateCondition({ type: 'drop', dropPercent })).toEqual(['drop_invalid']);
  });
});
