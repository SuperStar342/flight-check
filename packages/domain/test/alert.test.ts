import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALERT_PARAMS,
  inQuiet,
  INITIAL_CONDITION_STATE,
  judge,
  quietEndsAt,
  recheck,
  restoreAfterCancel,
  stateForNewCondition,
  type ConditionInput,
  type ConditionState,
} from '../src/index.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const SH = 'Asia/Shanghai';
const STALE = 9 * HOUR;
const q = DEFAULT_ALERT_PARAMS.quiet;
/** 2026-12-03 00:00 in Shanghai. */
const DAY0 = Date.parse('2026-12-02T16:00:00Z');
const at = (hour: number) => DAY0 + hour * HOUR;
const target: ConditionInput = { type: 'target', targetMinor: 200_000 };

/** Runs prices through judge(), returning which checks alerted (no quiet hours). */
function run(cond: ConditionInput, steps: readonly [number, number][], start: number | null = null) {
  let s: ConditionState = INITIAL_CONDITION_STATE;
  return steps.map(([hour, price]) => {
    const v = judge(cond, s, price * 100, at(hour), start ?? steps[0]![1] * 100);
    s = v.state;
    return v.kind === 'suppressed' ? `suppressed:${v.reason}` : v.kind;
  });
}

describe('judge (rules.md section 7, CS-01 to CS-07)', () => {
  it('TC-01 to TC-03: alerts once, suppresses, alerts again 3% lower', () => {
    expect(run(target, [[0, 2100], [6, 1990], [12, 1985], [18, 1980], [24, 1930]])).toEqual([
      'none',
      'alert',
      'suppressed:not_rearmed',
      'suppressed:not_rearmed',
      'alert', // 1,930 is 3.02% under 1,990
    ]);
  });

  it('TC-04: leaving and coming back within 24 h waits for the cooldown', () => {
    expect(run(target, [[0, 1990], [3, 2050], [6, 1990], [24, 1990]])).toEqual(['alert', 'none', 'suppressed:cooldown', 'alert']);
  });

  it('TC-05: coming back after 25 h alerts at once', () => {
    expect(run(target, [[0, 1990], [3, 2050], [25, 1990]])).toEqual(['alert', 'none', 'alert']);
  });

  it('a 3% deeper price alerts even inside the cooldown (CS-06)', () => {
    expect(run(target, [[0, 1990], [3, 2050], [6, 1930]])).toEqual(['alert', 'none', 'alert']);
  });

  it('drop is measured from the start price, which never moves', () => {
    const drop: ConditionInput = { type: 'drop', dropPercent: 10 };
    expect(run(drop, [[0, 3000], [6, 2750], [12, 2700], [18, 2690]], 300_000)).toEqual(['none', 'none', 'alert', 'suppressed:not_rearmed']);
    expect(judge(drop, INITIAL_CONDITION_STATE, 1, at(0), null).kind).toBe('none'); // no start price yet
  });

  it('any change ignores moves under 1% and cools down 24 h unless 3% lower', () => {
    const any: ConditionInput = { type: 'any' };
    expect(run(any, [[0, 2000], [6, 2015], [12, 2100], [18, 2200], [24, 2030], [37, 2060], [49, 2060]], 200_000)).toEqual([
      'none', // the start price itself
      'none', // 0.75%
      'alert', // +5%
      'suppressed:cooldown', // +4.8% from 2,100 within 24 h
      'alert', // 3.3% under 2,100
      'suppressed:cooldown', // 37 h: +1.5% from 2,030, only 13 h later
      'alert', // 49 h: cooled down
    ]);
  });
});

describe('quiet hours (A-04, I-06)', () => {
  it('knows the window and when it ends, across midnight', () => {
    expect(inQuiet(at(21.99), SH, q)).toBe(false);
    expect(inQuiet(at(22), SH, q)).toBe(true);
    expect(inQuiet(at(31.99), SH, q)).toBe(true); // 07:59 next day
    expect(quietEndsAt(at(23), SH, q)).toBe(at(32)); // 08:00 next day
    expect(quietEndsAt(at(3), SH, q)).toBe(at(8));
    expect(quietEndsAt(at(12), SH, q)).toBe(at(12));
    expect(inQuiet(at(23), SH, null)).toBe(false);
  });

  it('ends at local 08:00 across a DST change (T-04)', () => {
    const ny = 'America/New_York';
    const night = Date.parse('2026-03-08T04:00:00Z'); // 23:00 EST, clocks go forward at 02:00
    expect(new Date(quietEndsAt(night, ny, q)).toISOString()).toBe('2026-03-08T12:00:00.000Z'); // 08:00 EDT
  });
});

/** One monitor, one device: alerts in quiet hours are held and rechecked at 08:00 (A-04, A-05, A-14). */
function simulate(cond: ConditionInput, checks: readonly { t: number; price: number }[], start: number) {
  let s: ConditionState = INITIAL_CONDITION_STATE;
  let held: { before: ConditionState; left: boolean; release: number } | null = null;
  let latest: { priceMinor: number; priceTime: number } | null = null;
  const pushed: { price: number; at: number }[] = [];
  const release = (t: number) => {
    if (!held) return;
    const r = recheck(cond, held.before, latest, t, start, STALE);
    if (r.push) {
      pushed.push({ price: r.priceMinor, at: t });
      s = r.state;
    } else s = restoreAfterCancel(held.before, held.left);
    held = null;
  };
  for (const { t, price } of checks) {
    if (held && t >= held.release) release(held.release);
    latest = { priceMinor: price, priceTime: t };
    const v = judge(cond, s, price, t, start);
    if (v.kind === 'alert') {
      if (inQuiet(t, SH, q)) held ??= { before: s, left: false, release: quietEndsAt(t, SH, q) };
      else pushed.push({ price, at: t });
    } else if (held && v.kind === 'none' && cond.type !== 'any') held.left = true;
    s = v.state;
  }
  return pushed;
}

describe('held alerts (A-05, A-14, TC-08, TC-31 to TC-33)', () => {
  const sim = (steps: [number, number][]) => simulate(target, steps.map(([h, p]) => ({ t: at(h), price: p * 100 })), steps[0]![1] * 100);

  it('TC-08: met at 23:00, still met at 08:00 → delivered at 08:00 with the latest price', () => {
    expect(sim([[20, 2100], [23, 1990], [31, 1985], [33, 1985]])).toEqual([{ price: 198_500, at: at(32) }]);
  });

  it('TC-31: met at 23:00, back up at 03:00, met again at 10:00 → nothing at 08:00, alert at 10:00', () => {
    expect(sim([[20, 2100], [23, 1990], [27, 2050], [34, 1990]])).toEqual([{ price: 199_000, at: at(34) }]);
  });

  it('TC-32: 1,950 at 08:00 is delivered, then only 1,891.50 or lower alerts within 24 h', () => {
    const pushed = sim([[20, 2100], [23, 1990], [31.5, 1950], [38, 1900], [44, 1891.5]]);
    expect(pushed).toEqual([{ price: 195_000, at: at(32) }, { price: 189_150, at: at(44) }]);
  });

  it('TC-33: alerted 1,990 at 10:00; 1,920 at 23:30; 1,985 at 08:00 → no push (not 3% lower)', () => {
    expect(sim([[9, 2100], [10, 1990], [23.5, 1920], [31.5, 1985], [33, 1985]])).toEqual([{ price: 199_000, at: at(10) }]);
  });

  it('a stale latest price is never delivered (I-04)', () => {
    expect(recheck(target, INITIAL_CONDITION_STATE, { priceMinor: 190_000, priceTime: at(20) }, at(32), null, STALE)).toEqual({ push: false });
  });
});

describe('editing the condition (A-13, TC-07)', () => {
  it('a new condition already met counts as alerted once, without a push', () => {
    const r = stateForNewCondition({ type: 'target', targetMinor: 220_000 }, { priceMinor: 218_000 }, at(5), 250_000);
    expect(r).toEqual({ met: true, state: { armed: false, last: { priceMinor: 218_000, at: at(5) } } });
    expect(judge({ type: 'target', targetMinor: 220_000 }, r.state, 218_000, at(11), 250_000).kind).toBe('suppressed');
    expect(stateForNewCondition(target, { priceMinor: 218_000 }, at(5), 250_000)).toEqual({ met: false, state: INITIAL_CONDITION_STATE });
    expect(stateForNewCondition(target, null, at(5), 250_000).met).toBe(false);
  });
});

describe('random price series (I-05, I-06)', () => {
  const series = fc.record({
    cond: fc.oneof(
      fc.integer({ min: 150_000, max: 250_000 }).map((targetMinor): ConditionInput => ({ type: 'target', targetMinor })),
      fc.integer({ min: 1, max: 30 }).map((dropPercent): ConditionInput => ({ type: 'drop', dropPercent })),
      fc.constant<ConditionInput>({ type: 'any' }),
    ),
    start: fc.integer({ min: 0, max: 23 }),
    steps: fc.array(fc.record({ gapMin: fc.integer({ min: 15, max: 7 * 60 }), move: fc.integer({ min: -60, max: 60 }) }), { minLength: 5, maxLength: 120 }),
  });

  it('never alerts twice within 24 h unless 3% lower, and never in quiet hours', () => {
    fc.assert(
      fc.property(series, ({ cond, start, steps }) => {
        let t = at(start);
        let price = 200_000;
        const checks = steps.map(({ gapMin, move }) => {
          t += gapMin * MIN;
          price = Math.max(1_000, Math.round(price * (1 + move / 1000)));
          return { t, price };
        });
        const pushed = simulate(cond, checks, 200_000);
        for (const a of pushed) expect(inQuiet(a.at, SH, q)).toBe(false);
        for (let i = 1; i < pushed.length; i++) {
          const [a, b] = [pushed[i - 1]!, pushed[i]!];
          if (b.at - a.at < DEFAULT_ALERT_PARAMS.cooldownMs) expect(b.price * 100).toBeLessThanOrEqual(a.price * 97);
        }
      }),
      { numRuns: 20_000 },
    );
  });
});
