import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AirportDirectory } from '../src/airports.ts';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { migrate } from '../src/migrate.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';

const device = { platform: 'android', appVersion: '0.1.0', timezone: 'Asia/Shanghai', locale: 'zh-CN' };
const NOW = Date.parse('2026-12-03T10:00:00Z'); // 18:00 in Shanghai

let db: TestDatabase;
let app: FastifyInstance;
let clock = NOW;
const airports = AirportDirectory.load(true);

const build = (env: 'test' | 'production' = 'test', dir = airports) =>
  buildApp({ config: loadConfig({ NODE_ENV: env, DATABASE_URL: db.url }), pool: db.pool, now: () => clock, airports: dir });

async function account(instance = app) {
  const res = await instance.inject({ method: 'POST', url: '/v1/sessions/anonymous', payload: device });
  return `Bearer ${res.json<{ token: string }>().token}`;
}

const draft = (over: Record<string, unknown> = {}) => ({
  origin: 'PVG',
  destination: 'NRT',
  departDate: '2027-01-20',
  returnDate: null,
  cabin: 'economy',
  adults: 1,
  currency: 'CNY',
  condition: { type: 'target', targetMinor: 200000 },
  ...over,
});

const create = (auth: string, body: unknown = draft(), key: string = randomUUID()) =>
  app.inject({ method: 'POST', url: '/v1/monitors', headers: { authorization: auth, 'idempotency-key': key }, payload: body as object });

const search = (auth: string, q: string, instance = app) =>
  instance.inject({ url: `/v1/airports?q=${encodeURIComponent(q)}`, headers: { authorization: auth } });

const count = async (sql: string) => (await db.pool.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0]?.n;

beforeAll(async () => {
  db = await createTestDatabase();
  await migrate(db.pool);
});
afterAll(() => db.drop());
beforeEach(async () => {
  clock = NOW;
  app = build();
  await db.pool.query('truncate accounts, query_keys cascade');
});

describe('airport data', () => {
  it('has every offered airport with a time zone', () => {
    expect(airports.size).toBeGreaterThan(4000);
    expect(airports.get('PVG')?.tz).toBe('Asia/Shanghai');
    expect(airports.get('URC')?.tz).toBe('Asia/Shanghai');
    expect(airports.get('PHX')?.tz).toBe('America/Phoenix');
    expect(airports.get('BSZ')?.tz).toBe('Asia/Bishkek');
  });
});

describe('airport search (C2)', () => {
  it('needs a session', async () => {
    expect((await app.inject({ url: '/v1/airports?q=PVG' })).statusCode).toBe(401);
  });

  it('finds by code, Chinese city, alias and English name', async () => {
    const auth = await account();
    const codes = async (q: string) => (await search(auth, q)).json<{ results: { iata: string }[] }>().results.map((r) => r.iata);
    expect((await codes('pvg'))[0]).toBe('PVG');
    expect((await codes('东京')).slice(0, 2).sort()).toEqual(['HND', 'NRT']);
    expect((await codes('上海')).slice(0, 2).sort()).toEqual(['PVG', 'SHA']);
    expect((await codes('海参崴'))[0]).toBe('VVO');
    expect(await codes('heathrow')).toContain('LHR');
    expect(await codes('l')).toEqual([]);
  });

  it('returns names, country and the current UTC offset', async () => {
    const auth = await account();
    const [first] = (await search(auth, 'KTM')).json<{ results: Record<string, unknown>[] }>().results;
    expect(first).toMatchObject({ iata: 'KTM', city: '加德满都', countryName: '尼泊尔', timeZone: 'Asia/Kathmandu', utcOffsetMinutes: 345, draft: true });
  });

  it('keeps unreviewed Chinese names out of production', async () => {
    const prod = build('production', AirportDirectory.load(false));
    const auth = await account(prod);
    const [first] = (await search(auth, 'NRT', prod)).json<{ results: { name: string; draft: boolean }[] }>().results;
    expect(first).toMatchObject({ name: 'Narita International Airport', draft: false });
    expect((await search(auth, '东京', prod)).json<{ results: unknown[] }>().results).toEqual([]);
  });
});

describe('create monitor (MS-01)', () => {
  it('creates the monitor, its condition and the query key, expiring at origin midnight (M-04)', async () => {
    const auth = await account();
    const res = await create(auth);
    expect(res.statusCode).toBe(201);
    const { monitor } = res.json<{ monitor: Record<string, unknown> }>();
    expect(monitor).toMatchObject({
      status: 'active',
      query: { origin: 'PVG', destination: 'NRT', departDate: '2027-01-20', returnDate: null },
      condition: { type: 'target', targetMinor: 200000 },
      expiresAt: '2027-01-19T16:00:00.000Z',
    });
    expect(await count('query_keys where next_check_at is not null')).toBe(1);
  });

  it('shares one query key between accounts (F-01)', async () => {
    await create(await account());
    await create(await account());
    expect([await count('monitors'), await count('query_keys')]).toEqual([2, 1]);
  });

  it('rejects invalid drafts with every problem named (C8)', async () => {
    const auth = await account();
    const res = await create(auth, draft({ destination: 'PVG', condition: { type: 'target', targetMinor: 0 } }));
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { problems: string[] } }>().error.problems).toEqual(['same_airport', 'target_invalid']);
    const more = await create(auth, draft({ origin: 'ZZZ', departDate: '2026-12-03', condition: { type: 'drop', dropPercent: 51 } }));
    expect(more.json<{ error: { problems: string[] } }>().error.problems).toEqual(['origin_unknown', 'drop_invalid']);
    const far = await create(auth, draft({ departDate: '2027-11-01' }));
    expect(far.json<{ error: { problems: string[] } }>().error.problems).toEqual(['depart_too_far']);
    const soon = await create(auth, draft({ departDate: '2026-12-03' }));
    expect(soon.json<{ error: { problems: string[] } }>().error.problems).toEqual(['depart_too_soon']);
    expect(await count('monitors')).toBe(0);
  });

  it('requires an idempotency key', async () => {
    const auth = await account();
    const res = await app.inject({ method: 'POST', url: '/v1/monitors', headers: { authorization: auth }, payload: draft() });
    expect([res.statusCode, res.json<{ error: { code: string } }>().error.code]).toEqual([400, 'idempotency_key_missing']);
  });
});

describe('duplicates (MS-02, M-01)', () => {
  it('refuses a second open monitor with the same query key and points at the first', async () => {
    const auth = await account();
    const first = (await create(auth)).json<{ monitor: { id: string } }>().monitor.id;
    const res = await create(auth, draft({ condition: { type: 'any' } }));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: { code: 'monitor_duplicate', monitorId: first } });
  });

  it('allows the same route again once the old monitor has ended', async () => {
    const auth = await account();
    await create(auth);
    await db.pool.query(`update monitors set status = 'ended', end_reason = 'user', ended_at = now()`);
    expect((await create(auth)).statusCode).toBe(201);
  });

  it('treats a different date, cabin or currency as a different monitor', async () => {
    const auth = await account();
    for (const over of [{}, { departDate: '2027-01-21' }, { cabin: 'business' }, { currency: 'USD' }, { returnDate: '2027-01-25' }]) {
      expect((await create(auth, draft(over))).statusCode).toBe(201);
    }
  });
});

describe('limit (MS-03, M-03)', () => {
  const days = (n: number) => `2027-02-${String(n).padStart(2, '0')}`;

  it('counts active and paused monitors, not ended ones', async () => {
    const auth = await account();
    for (let i = 1; i <= 10; i++) expect((await create(auth, draft({ departDate: days(i) }))).statusCode).toBe(201);
    const full = await create(auth, draft({ departDate: days(11) }));
    expect([full.statusCode, full.json()]).toEqual([409, { error: { code: 'monitor_limit', max: 10 } }]);
    await db.pool.query(`update monitors set status = 'paused' where id in (select id from monitors limit 3)`);
    expect((await create(auth, draft({ departDate: days(11) }))).statusCode).toBe(409);
    await db.pool.query(`update monitors set status = 'ended', end_reason = 'user', ended_at = now() where id in (select id from monitors limit 1)`);
    expect((await create(auth, draft({ departDate: days(11) }))).statusCode).toBe(201);
    expect(await count('query_keys')).toBe(11);
  });

  it('holds under parallel submissions', async () => {
    const auth = await account();
    const results = await Promise.all(Array.from({ length: 14 }, (_, i) => create(auth, draft({ departDate: days(i + 1) }))));
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(10);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(4);
    expect(await count(`monitors where status = 'active'`)).toBe(10);
  });
});

describe('idempotency (MS-04, M-09)', () => {
  it('returns the same result for a retried key and creates once', async () => {
    const auth = await account();
    const key = randomUUID();
    const first = await create(auth, draft(), key);
    clock += 60_000;
    const again = await create(auth, draft(), key);
    expect(again.statusCode).toBe(201);
    expect(again.json()).toEqual(first.json());
    expect(await count('monitors')).toBe(1);
  });

  it('creates once when the same key arrives in parallel', async () => {
    const auth = await account();
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 5 }, () => create(auth, draft(), key)));
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(results.map((r) => r.json<{ monitor: { id: string } }>().monitor.id)).size).toBe(1);
    expect(await count('monitors')).toBe(1);
  });

  it('replays refusals too, so a retry after a timeout learns the real outcome', async () => {
    const auth = await account();
    await create(auth);
    const key = randomUUID();
    const dup = await create(auth, draft(), key);
    await db.pool.query(`update monitors set status = 'ended', end_reason = 'user', ended_at = now()`);
    const replay = await create(auth, draft(), key);
    expect([dup.statusCode, replay.statusCode]).toEqual([409, 409]);
  });

  it('refuses the same key with a different body', async () => {
    const auth = await account();
    const key = randomUUID();
    await create(auth, draft(), key);
    const res = await create(auth, draft({ adults: 2 }), key);
    expect([res.statusCode, res.json<{ error: { code: string } }>().error.code]).toEqual([422, 'idempotency_key_reused']);
  });

  it('does not store validation errors, and keys expire after 24 hours', async () => {
    const auth = await account();
    const key = randomUUID();
    expect((await create(auth, draft({ departDate: '2026-12-03' }), key)).statusCode).toBe(400);
    expect((await create(auth, draft(), key)).statusCode).toBe(201);
    clock += 24 * 3_600_000 + 1;
    expect((await create(auth, draft(), key)).statusCode).toBe(409);
  });

  it('keeps keys per account', async () => {
    const key = randomUUID();
    expect((await create(await account(), draft(), key)).statusCode).toBe(201);
    expect((await create(await account(), draft(), key)).statusCode).toBe(201);
  });
});

describe('list (B1, B9)', () => {
  it('lists open monitors by nearest departure, then ended ones, with counts', async () => {
    const auth = await account();
    await create(auth, draft({ departDate: '2027-03-01' }));
    await create(auth, draft({ departDate: '2027-01-10' }));
    await create(auth, draft({ departDate: '2027-02-01' }));
    await db.pool.query(`update monitors m set status = 'ended', end_reason = 'booked', ended_at = now()
                          from query_keys q where q.id = m.query_key_id and q.depart_date = '2027-01-10'`);
    const res = await app.inject({ url: '/v1/monitors', headers: { authorization: auth } });
    const body = res.json<{ monitors: { query: { departDate: string }; status: string }[]; counts: unknown; max: number }>();
    expect(body.monitors.map((m) => [m.query.departDate, m.status])).toEqual([
      ['2027-02-01', 'active'],
      ['2027-03-01', 'active'],
      ['2027-01-10', 'ended'],
    ]);
    expect([body.counts, body.max]).toEqual([{ open: 2, ended: 1 }, 10]);
  });

  it('only shows the caller their own monitors', async () => {
    await create(await account());
    const res = await app.inject({ url: '/v1/monitors', headers: { authorization: await account() } });
    expect(res.json<{ monitors: unknown[] }>().monitors).toEqual([]);
  });
});
