import { randomUUID } from 'node:crypto';
import type { FareResult, FareSource, RouteQuery } from '@flightcheck/domain';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AirportDirectory } from '../src/airports.ts';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { Fetcher } from '../src/fetcher.ts';
import { migrate } from '../src/migrate.ts';
import { scenarios, SimulatedSource, type Script } from '../src/sources/simulated.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const START = Date.parse('2026-12-03T10:00:00Z');
const device = { platform: 'android', appVersion: '0.1.0', timezone: 'Asia/Shanghai', locale: 'zh-CN' };
const airports = AirportDirectory.load(true);

let db: TestDatabase;
let app: FastifyInstance;
let clock = START;
const now = () => clock;

beforeAll(async () => {
  db = await createTestDatabase();
  await migrate(db.pool);
});
afterAll(() => db.drop());
beforeEach(async () => {
  clock = START;
  app = buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: db.url }), pool: db.pool, now, airports });
  await db.pool.query('truncate accounts, query_keys cascade');
});

async function account() {
  const res = await app.inject({ method: 'POST', url: '/v1/sessions/anonymous', payload: device });
  return `Bearer ${res.json<{ token: string }>().token}`;
}

async function monitor(auth: string, over: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/monitors',
    headers: { authorization: auth, 'idempotency-key': randomUUID() },
    payload: { origin: 'PVG', destination: 'NRT', departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, currency: 'CNY', condition: { type: 'any' }, ...over },
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ monitor: { id: string } }>().monitor.id;
}

/** A simulated source that counts calls; random is fixed so the interval is exactly 6 h. */
function fetcher(script: Script, kind: 'live' | 'cached' = 'live') {
  const source = new SimulatedSource({ script, now, kind });
  let calls = 0;
  const counting: FareSource = { declaration: source.declaration, search: (q: RouteQuery) => ((calls += 1), source.search(q)) };
  return { f: new Fetcher({ pool: db.pool, source: counting, now, random: () => 0.5 }), calls: () => calls };
}

const key = async () =>
  (
    await db.pool.query<{ health: string; next: Date | null; failures: number; empty: number; ever: boolean }>(
      'select health, next_check_at as next, consecutive_failures as failures, consecutive_empty as empty, ever_priced as ever from query_keys',
    )
  ).rows[0];
const kinds = async () => (await db.pool.query<{ kind: string }>('select kind from observations order by id')).rows.map((r) => r.kind);
const startPrice = async () => (await db.pool.query<{ p: string | null }>('select start_price_minor as p from monitors')).rows.map((r) => r.p);

describe('scheduling (F-01, 7.3)', () => {
  it('checks a new monitor at once, records the price and schedules the next check', async () => {
    const { f } = fetcher(scenarios.drop);
    await monitor(await account());
    expect(await f.tick()).toEqual({ expired: 0, checked: 1 });
    expect(await kinds()).toEqual(['valid']);
    expect(await startPrice()).toEqual(['249000']);
    expect(await key()).toMatchObject({ health: 'ok', ever: true, next: new Date(START + 6 * HOUR) });
    expect((await f.tick()).checked).toBe(0); // not due yet
    clock += 6 * HOUR;
    expect((await f.tick()).checked).toBe(1);
    expect(await startPrice()).toEqual(['249000']); // the start price never moves
  });

  it('queries a route once however many people monitor it, sharing no user data (F-01)', async () => {
    const { f, calls } = fetcher(scenarios.flat);
    await monitor(await account());
    await monitor(await account());
    await monitor(await account(), { cabin: 'business' });
    await f.tick();
    expect(calls()).toBe(2);
  });

  it('never queries for ended or only-paused monitors (I-02)', async () => {
    const { f, calls } = fetcher(scenarios.flat);
    const auth = await account();
    await monitor(auth);
    await db.pool.query(`update monitors set status = 'paused'`);
    await f.tick();
    await db.pool.query(`update monitors set status = 'ended', end_reason = 'user', ended_at = now()`);
    await f.tick();
    expect(calls()).toBe(0);
    expect((await key())?.next).toBeNull();
  });

  it('ends monitors at their expiry and stops querying (MS-07)', async () => {
    const { f, calls } = fetcher(scenarios.flat);
    await monitor(await account(), { departDate: '2026-12-05' });
    await f.tick();
    clock = Date.parse('2026-12-04T16:00:00Z'); // 00:00 on 5 December in Shanghai
    expect(await f.tick()).toEqual({ expired: 1, checked: 0 });
    const { rows } = await db.pool.query<{ status: string; end_reason: string }>('select status, end_reason from monitors');
    expect(rows).toEqual([{ status: 'ended', end_reason: 'expired' }]);
    expect(calls()).toBe(1);
  });

  it('lets only one worker check a key at a time, and frees it if the worker dies', async () => {
    const { f, calls } = fetcher(scenarios.flat);
    await monitor(await account());
    const [a, b] = await Promise.all([f.claim(10), f.claim(10)]);
    expect([a.length + b.length]).toEqual([1]);
    expect(await f.claim(10)).toEqual([]);
    clock += 31_000; // lease ran out without a result
    const again = await f.claim(10);
    expect(again).toHaveLength(1);
    await f.check(again[0] as never);
    await f.check(again[0] as never); // a duplicate write of the same attempt is ignored
    expect(await kinds()).toEqual(['valid']);
    expect(calls()).toBe(2);
  });

  it('gives up on a source that hangs and retries later', async () => {
    const hanging: FareSource = { declaration: new SimulatedSource({ script: scenarios.flat, now }).declaration, search: () => new Promise<FareResult>(() => undefined) };
    const f = new Fetcher({ pool: db.pool, source: hanging, now, random: () => 0.5, searchTimeoutMs: 50 });
    await monitor(await account());
    await f.tick();
    expect(await kinds()).toEqual(['error']);
    expect((await key())?.next).toEqual(new Date(START + 15 * MIN));
  });

  it('serves nearest departures first when the quota is short (F-10)', async () => {
    const { f } = fetcher(scenarios.flat);
    const auth = await account();
    await monitor(auth, { departDate: '2027-03-01' });
    await monitor(auth, { departDate: '2027-01-05' });
    await monitor(auth, { departDate: '2027-02-01' });
    await f.tick(1);
    const { rows } = await db.pool.query<{ d: string }>(`select to_char(depart_date, 'YYYY-MM-DD') as d from query_keys where last_checked_at is not null`);
    expect(rows).toEqual([{ d: '2027-01-05' }]);
  });
});

describe('monitor API with prices (B1, D1, MS-05 to MS-12, F-09)', () => {
  const get = (auth: string, url: string) => app.inject({ url, headers: { authorization: auth } });
  const post = (auth: string, url: string, payload?: object) => app.inject({ method: 'POST', url, headers: { authorization: auth }, ...(payload ? { payload } : {}) });

  it('lists the latest valid price, the one before it, health and source', async () => {
    app = buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: db.url }), pool: db.pool, now, airports, source: new SimulatedSource({ script: scenarios.drop, now }).declaration });
    const { f } = fetcher(scenarios.drop);
    const auth = await account();
    await monitor(auth);
    await f.tick();
    clock += 6 * HOUR;
    await f.tick();
    const [m] = (await get(auth, '/v1/monitors')).json<{ monitors: Record<string, unknown>[] }>().monitors;
    expect(m).toMatchObject({
      startPriceMinor: 249000,
      price: { amountMinor: 238000, previousMinor: 249000, priceTime: new Date(clock).toISOString() },
      health: { state: 'ok', failures: 0, nextCheckAt: new Date(clock + 6 * HOUR).toISOString() },
      source: { name: '示例数据源', kind: 'live', staleAfterMs: 9 * HOUR },
      otherCurrency: null,
    });
  });

  it('shows the price from another currency only while that is the state (D13)', async () => {
    const { f } = fetcher(() => ({ kind: 'price', amountMinor: 45_000, currency: 'JPY' }));
    const auth = await account();
    await monitor(auth);
    await f.tick();
    const [m] = (await get(auth, '/v1/monitors')).json<{ monitors: Record<string, unknown>[] }>().monitors;
    expect(m).toMatchObject({ price: null, health: { state: 'currency' }, otherCurrency: { amountMinor: 45000, currency: 'JPY' } });
  });

  it('returns flights cheapest first, history since the start, and stats', async () => {
    const { f } = fetcher(scenarios.drop);
    const auth = await account();
    const id = await monitor(auth);
    for (let i = 0; i < 3; i++) {
      await f.tick();
      clock += 6 * HOUR;
    }
    const d = (await get(auth, `/v1/monitors/${id}`)).json<{ offers: { list: { amountMinor: number; legs: { airline: string }[] }[] }; history: unknown[]; stats: unknown }>();
    expect(d.offers.list.map((o) => o.amountMinor)).toEqual([226000, 234400, 250000]);
    expect(d.offers.list[0]?.legs[0]?.airline).toBe('云岚航空');
    expect(d.history).toHaveLength(3);
    expect(d.stats).toEqual({ low: 226000, median: 238000, high: 249000, window: 'all' });
    expect((await get(await account(), `/v1/monitors/${id}`)).statusCode).toBe(404);
    expect((await get(auth, '/v1/monitors/not-an-id')).statusCode).toBe(404);
  });

  it('pauses, resumes and ends, and refuses anything after the end', async () => {
    const auth = await account();
    const id = await monitor(auth);
    const status = async (action: string) => {
      const res = await post(auth, `/v1/monitors/${id}/${action}`);
      return res.statusCode === 200 ? res.json<{ monitor: { status: string } }>().monitor.status : res.json<{ error: { code: string } }>().error.code;
    };
    expect(await status('resume')).toBe('monitor_state');
    expect(await status('pause')).toBe('paused');
    await db.pool.query('update query_keys set next_check_at = null');
    expect(await status('resume')).toBe('active');
    expect((await key())?.next).toEqual(new Date(clock)); // MS-06 queries again at once
    expect(await status('end')).toBe('ended');
    for (const a of ['pause', 'resume', 'end']) expect(await status(a)).toBe('monitor_ended');
  });

  it('freezes an ended monitor at its end, sums it up, and deletes only ended records (D12, MS-13)', async () => {
    const { f } = fetcher(scenarios.drop);
    const auth = await account();
    const id = await monitor(auth);
    await monitor(await account()); // someone else keeps the route alive
    await f.tick();
    clock += 6 * HOUR;
    await f.tick();
    const del = () => app.inject({ method: 'DELETE', url: `/v1/monitors/${id}`, headers: { authorization: auth } });
    expect((await del()).json()).toEqual({ error: { code: 'monitor_state' } });
    clock += 2 * HOUR;
    await post(auth, `/v1/monitors/${id}/end`);
    clock += 4 * HOUR;
    await f.tick(); // the route goes on for the other account
    type Detail = { monitor: { price: { amountMinor: number } }; history: unknown[]; offers: unknown; summary: unknown };
    const d = (await get(auth, `/v1/monitors/${id}`)).json<Detail>();
    expect(d.monitor.price.amountMinor).toBe(238000);
    expect(d.history).toHaveLength(2);
    expect(d.offers).toBeNull();
    expect(d.summary).toEqual({ days: 1, checks: 2, alerts: null });
    expect((await del()).statusCode).toBe(204);
    expect((await get(auth, `/v1/monitors/${id}`)).statusCode).toBe(404);
    expect((await del()).statusCode).toBe(404);
    expect((await db.pool.query('select count(*)::int as n from observations')).rows[0]).toEqual({ n: 3 }); // shared prices stay
  });

  it('limits refreshes (F-09)', async () => {
    const { f } = fetcher(scenarios.flat);
    const auth = await account();
    const id = await monitor(auth);
    await f.tick();
    clock += 5 * MIN;
    const early = await post(auth, `/v1/monitors/${id}/refresh`, { mode: 'manual' });
    expect([early.statusCode, early.json()]).toEqual([429, { error: { code: 'refresh_too_soon', retryAt: new Date(START + 15 * MIN).toISOString() } }]);
    clock += 15 * MIN;
    expect((await post(auth, `/v1/monitors/${id}/refresh`, { mode: 'auto' })).json()).toEqual({ scheduled: false }); // price is only 20 minutes old
    expect((await post(auth, `/v1/monitors/${id}/refresh`, { mode: 'manual' })).statusCode).toBe(202);
    expect((await f.tick()).checked).toBe(1);
  });
});

describe('health and validity through the scheduler (HS, F-02 to F-07)', () => {
  it('retries failures 15 minutes apart, marks the key failing after three, and recovers (HS-03, HS-08)', async () => {
    const { f } = fetcher((_q, call) => (call < 3 ? { kind: 'error' } : { kind: 'price', amountMinor: 218_000 }));
    await monitor(await account());
    await f.tick();
    expect(await key()).toMatchObject({ health: 'pending', failures: 1, next: new Date(START + 15 * MIN) });
    clock += 15 * MIN;
    await f.tick();
    clock += 15 * MIN;
    await f.tick();
    expect(await key()).toMatchObject({ health: 'failing', failures: 3, next: new Date(clock + 6 * HOUR) });
    clock += 6 * HOUR;
    await f.tick();
    expect(await key()).toMatchObject({ health: 'ok', failures: 0 });
    expect(await kinds()).toEqual(['error', 'error', 'error', 'valid']);
  });

  it('marks no offers at once for a new route, and after two empties for a priced one (HS-02, HS-04, HS-05)', async () => {
    const { f } = fetcher((_q, call) => (call === 0 ? { kind: 'price', amountMinor: 200_000 } : { kind: 'empty' }));
    await monitor(await account());
    await f.tick();
    clock += 6 * HOUR;
    await f.tick();
    expect(await key()).toMatchObject({ health: 'ok', empty: 1 });
    clock += 6 * HOUR;
    await f.tick();
    expect((await key())?.health).toBe('noresult');

    await db.pool.query('truncate query_keys cascade');
    const { f: g } = fetcher(scenarios.none);
    await monitor(await account(), { departDate: '2027-02-02' });
    await g.tick();
    expect((await key())?.health).toBe('noresult');
  });

  it('records other currencies without setting a start price (HS-09, F-05)', async () => {
    const { f } = fetcher(() => ({ kind: 'price', amountMinor: 45_000, currency: 'JPY' }));
    await monitor(await account());
    await f.tick();
    expect([(await key())?.health, await kinds(), await startPrice()]).toEqual(['currency', ['currency'], [null]]);
  });

  it('keeps stale prices out of the start price (F-07)', async () => {
    const { f } = fetcher(scenarios.stale);
    await monitor(await account());
    await f.tick();
    expect([await kinds(), await startPrice(), (await key())?.health]).toEqual([['stale'], [null], 'pending']);
  });

  it('re-checks an outlier within 10 minutes and accepts it once confirmed (F-06, HS-11)', async () => {
    const { f } = fetcher((_q, call) => ({ kind: 'price', amountMinor: call < 3 ? 218_000 : 87_000 }));
    await monitor(await account());
    for (let i = 0; i < 3; i++) {
      await f.tick();
      clock += 6 * HOUR;
    }
    await f.tick();
    expect(await kinds()).toEqual(['valid', 'valid', 'valid', 'suspect']);
    const next = (await key())?.next?.getTime() ?? 0;
    expect(next - clock).toBeGreaterThanOrEqual(5 * MIN);
    expect(next - clock).toBeLessThanOrEqual(10 * MIN);
    clock = next;
    await f.tick();
    expect((await kinds()).at(-1)).toBe('valid');
  });
});
