import { cheapest, type FareResult, type RouteQuery } from '@flightcheck/domain';
import { describe, expect, it } from 'vitest';
import { createSource } from '../src/sources/index.ts';
import { scenarios, SimulatedSource, type Script } from '../src/sources/simulated.ts';

const now = Date.UTC(2026, 11, 2, 1, 41);
const query: RouteQuery = { origin: 'PVG', destination: 'NRT', departDate: '2026-12-18', returnDate: null, cabin: 'economy', adults: 1, currency: 'CNY' };
const make = (script: Script) => new SimulatedSource({ script, now: () => now, sleep: () => Promise.resolve() });
const low = (r: FareResult) => (r.kind === 'offers' ? (cheapest(r.offers)?.amountMinor ?? null) : r.kind);

async function run(script: Script, times: number) {
  const source = make(script);
  const out: (number | string | null)[] = [];
  for (let i = 0; i < times; i++) out.push(low(await source.search(query)));
  return out;
}

describe('simulated source', () => {
  it('plays each scenario in order and then holds the last value', async () => {
    expect(await run(scenarios.drop, 6)).toEqual([249_000, 238_000, 226_000, 218_000, 198_000, 198_000]);
    expect(await run(scenarios.none, 2)).toEqual(['empty', 'empty']);
    expect(await run(scenarios.appears, 3)).toEqual(['empty', 'empty', 186_000]);
    expect(await run(scenarios.fails, 5)).toEqual([218_000, 'error', 'error', 'error', 218_000]);
    expect(await run(scenarios.slow, 1)).toEqual([218_000]);
  });

  it('counts calls per route, not globally', async () => {
    const source = make(scenarios.drop);
    await source.search(query);
    await source.search(query);
    expect(low(await source.search({ ...query, destination: 'KIX' }))).toBe(249_000);
    expect(low(await source.search(query))).toBe(226_000);
  });

  it('can return another currency and an old price time', async () => {
    const source = make(scenarios.mismatch);
    await source.search(query);
    const r = await source.search(query);
    expect(r.kind === 'offers' && r.offers[0]?.currency).toBe('JPY');
    const old = await make(scenarios.stale).search(query);
    expect(old.kind === 'offers' && old.offers[0]?.priceTime).toBe('2026-12-01T15:41:00.000Z');
  });

  it('adds the way back for round trips', async () => {
    const r = await make(scenarios.flat).search({ ...query, returnDate: '2026-12-24' });
    expect(r.kind === 'offers' && r.offers[0]?.legs.map((l) => `${l.from}-${l.to}`)).toEqual(['PVG-NRT', 'NRT-PVG']);
  });

  it('uses fictional carriers with numbers no real airline uses', async () => {
    const r = await make(scenarios.flat).search(query);
    for (const o of r.kind === 'offers' ? r.offers : []) for (const l of o.legs) expect(l.flightNumber).toMatch(/^[A-Z]{3,4}-\d+$/);
  });

  it('cannot run in production (I-10)', () => {
    expect(() => createSource('production')).toThrow('must not run in production');
    expect(createSource('development').declaration.id).toBe('simulated');
  });
});
