// M4-4：去预订的去处（J-01、J-02）、来源链接、「订好了吗」（J-04、J-05、M-07）和开发用模拟预订页。
import { randomUUID } from 'node:crypto';
import type { SourceDeclaration } from '@flightcheck/domain';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AirportDirectory } from '../src/airports.ts';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { Destinations, problemOf } from '../src/destinations.ts';
import { migrate } from '../src/migrate.ts';
import { SimulatedSource, scenarios } from '../src/sources/simulated.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';

const device = { platform: 'android', appVersion: '0.1.0', timezone: 'Asia/Shanghai', locale: 'zh-CN' };
const NOW = Date.parse('2026-12-03T10:00:00Z');
const airports = AirportDirectory.load(true);
const license = { source: '某平台联盟计划', basis: '联盟协议第 3 条', date: '2026-12-01' };
const partner = { id: 'partner', name: '某平台', url: 'https://example.com/search?o={origin}&d={destination}&dt={departDate}&rt={returnDate}&c={cabin}&n={adults}&aff=fc', license };
const declaration = new SimulatedSource({ script: scenarios.flat, now: () => NOW }).declaration;

let db: TestDatabase;
let app: FastifyInstance;

const build = (opts: { env?: 'test' | 'production'; destinations?: Destinations; source?: SourceDeclaration } = {}) =>
  buildApp({
    config: loadConfig({ NODE_ENV: opts.env ?? 'test', DATABASE_URL: db.url }),
    pool: db.pool,
    now: () => NOW,
    airports,
    source: opts.source ?? declaration,
    ...(opts.destinations ? { destinations: opts.destinations } : {}),
  });

async function account(instance = app) {
  const res = await instance.inject({ method: 'POST', url: '/v1/sessions/anonymous', payload: device });
  return `Bearer ${res.json<{ token: string }>().token}`;
}

async function monitor(auth: string, over: Record<string, unknown> = {}, instance = app): Promise<string> {
  const res = await instance.inject({
    method: 'POST',
    url: '/v1/monitors',
    headers: { authorization: auth, 'idempotency-key': randomUUID() },
    payload: { origin: 'PVG', destination: 'NRT', departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 2, currency: 'CNY', condition: { type: 'any' }, ...over },
  });
  return res.json<{ monitor: { id: string } }>().monitor.id;
}

const detail = (auth: string, id: string, instance = app) => instance.inject({ url: `/v1/monitors/${id}`, headers: { authorization: auth } });
const post = (auth: string, url: string, payload: unknown, instance = app) => instance.inject({ method: 'POST', url, headers: { authorization: auth }, payload: payload as object });

beforeAll(async () => {
  db = await createTestDatabase();
  await migrate(db.pool);
});
afterAll(() => db.drop());
beforeEach(async () => {
  app = build({ destinations: Destinations.load({ destinations: [partner] }, { env: 'test', devBookUrl: null }).destinations });
  await db.pool.query('truncate accounts, query_keys cascade');
});

describe('destinations (J-01, J-02)', () => {
  it('leaves out entries without a licence record, with plain http, or with any parameter beyond the route', () => {
    expect(problemOf(partner, false)).toBeNull();
    expect(problemOf({ ...partner, license: undefined }, false)).toBe('license');
    expect(problemOf({ ...partner, license: { ...license, basis: ' ' } }, false)).toBe('license');
    expect(problemOf({ ...partner, url: 'http://example.com/?o={origin}' }, false)).toBe('scheme');
    expect(problemOf({ ...partner, url: 'http://localhost:3333/dev/book' }, false)).toBe('scheme');
    expect(problemOf({ ...partner, url: 'http://localhost:3333/dev/book' }, true)).toBeNull();
    expect(problemOf({ ...partner, url: 'https://example.com/?u={accountId}' }, false)).toBe('placeholder');
    expect(problemOf({ ...partner, url: 'https://example.com/?o={origin' }, false)).toBe('placeholder');
    expect(problemOf({ ...partner, logo: 'x.png' }, false)).toBe('invalid');
  });

  it('reports what it dropped and adds the mock page only outside production', () => {
    const raw = { destinations: [partner, { ...partner, id: 'nolicence', license: undefined }] };
    const dev = Destinations.load(raw, { env: 'development', devBookUrl: 'http://localhost:3333/dev/book' });
    expect(dev.dropped).toEqual([{ id: 'nolicence', reason: 'license' }]);
    expect(dev.destinations.for(route()).map((d) => d.id)).toEqual(['partner', 'dev-mock']);
    const prod = Destinations.load(raw, { env: 'production', devBookUrl: 'http://localhost:3333/dev/book' });
    expect(prod.destinations.for(route()).map((d) => d.id)).toEqual(['partner']);
  });

  it('fills only route, dates, cabin and adults into the link, encoded', () => {
    const [d] = Destinations.load({ destinations: [partner] }, { env: 'production', devBookUrl: null }).destinations.for(route());
    expect(d).toEqual({ id: 'partner', name: '某平台', url: 'https://example.com/search?o=PVG&d=NRT&dt=2027-01-20&rt=&c=economy&n=2&aff=fc' });
  });

  it('ships with no licensed destination yet', async () => {
    const { readFile } = await import('node:fs/promises');
    const file = JSON.parse(await readFile(new URL('../data/destinations.json', import.meta.url), 'utf8')) as { destinations: unknown[] };
    expect(file.destinations).toEqual([]);
  });
});

function route() {
  return { origin: 'PVG', destination: 'NRT', departDate: '2027-01-20', returnDate: null, cabin: 'economy' as const, adults: 2, currency: 'CNY' };
}

describe('booking in the detail (D14)', () => {
  it('lists the destinations for an open monitor and none once it ended', async () => {
    const auth = await account();
    const id = await monitor(auth);
    const open = (await detail(auth, id)).json<{ booking: { destinations: { url: string }[] } }>();
    expect(open.booking.destinations).toEqual([{ id: 'partner', name: '某平台', url: expect.stringContaining('o=PVG&d=NRT&dt=2027-01-20') as unknown }]);
    expect(JSON.stringify(open.booking)).not.toMatch(/Bearer|account|device/i);
    await post(auth, `/v1/monitors/${id}/end`, {});
    expect((await detail(auth, id)).json<{ booking: unknown }>().booking).toBeNull();
  });

  it('passes on the source booking link only when its terms allow linking', async () => {
    const auth = await account();
    const id = await monitor(auth);
    const { rows } = await db.pool.query<{ query_key_id: string }>('select query_key_id from monitors where id = $1', [id]);
    const offer = { legs: [], amountMinor: 180000, currency: 'CNY', perAdult: true, taxIncluded: true, priceTime: new Date(NOW).toISOString(), expiresAt: null, deepLink: 'https://source.example/book/1' };
    await db.pool.query(`insert into offers (query_key_id, source, checked_at, offers) values ($1, 'simulated', $2, $3)`, [rows[0]?.query_key_id, new Date(NOW), JSON.stringify([offer])]);
    const links = async (instance: FastifyInstance) => (await detail(auth, id, instance)).json<{ offers: { list: { deepLink: string | null }[] } }>().offers.list.map((o) => o.deepLink);
    expect(await links(app)).toEqual(['https://source.example/book/1']);
    const noLinks = build({ source: { ...declaration, allows: { ...declaration.allows, link: false } } });
    expect(await links(noLinks)).toEqual([null]);
  });
});

describe('booked, end it (D17, J-05, M-07)', () => {
  it('ends the monitor as booked with the price the user chose to note', async () => {
    const auth = await account();
    const id = await monitor(auth);
    const res = await post(auth, `/v1/monitors/${id}/booked`, { paidMinor: 192000 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ monitor: { id, status: 'ended', endReason: 'booked', bookedPriceMinor: 192000, endedAt: new Date(NOW).toISOString() } });
    const list = (await app.inject({ url: '/v1/monitors', headers: { authorization: auth } })).json<{ monitors: { bookedPriceMinor: number | null }[]; counts: unknown }>();
    expect(list.monitors[0]?.bookedPriceMinor).toBe(192000);
    expect(list.counts).toEqual({ open: 0, ended: 1 });
  });

  it('leaves the price empty when not given, and refuses odd amounts', async () => {
    const auth = await account();
    const id = await monitor(auth);
    for (const paidMinor of [0, -100, 12.5, '100']) expect((await post(auth, `/v1/monitors/${id}/booked`, { paidMinor })).statusCode).toBe(400);
    expect((await post(auth, `/v1/monitors/${id}/booked`, {})).statusCode).toBe(400);
    const res = await post(auth, `/v1/monitors/${id}/booked`, { paidMinor: null });
    expect(res.json()).toMatchObject({ monitor: { endReason: 'booked', bookedPriceMinor: null } });
  });

  it('works from paused, but not twice or on another account', async () => {
    const auth = await account();
    const other = await account();
    const id = await monitor(auth);
    await post(auth, `/v1/monitors/${id}/pause`, {});
    expect((await post(other, `/v1/monitors/${id}/booked`, { paidMinor: null })).statusCode).toBe(404);
    expect((await post(auth, `/v1/monitors/${id}/booked`, { paidMinor: null })).statusCode).toBe(200);
    expect((await post(auth, `/v1/monitors/${id}/booked`, { paidMinor: null })).json()).toEqual({ error: { code: 'monitor_ended' } });
  });

  it('a user-ended monitor carries no booked price', async () => {
    const auth = await account();
    const id = await monitor(auth);
    const res = await post(auth, `/v1/monitors/${id}/end`, {});
    expect(res.json()).toMatchObject({ monitor: { endReason: 'user', bookedPriceMinor: null } });
  });
});

describe("don't ask again (D17, J-04)", () => {
  it('is remembered per monitor', async () => {
    const auth = await account();
    const a = await monitor(auth);
    const b = await monitor(auth, { departDate: '2027-01-21' });
    expect((await detail(auth, a)).json<{ monitor: { askBooked: boolean } }>().monitor.askBooked).toBe(true);
    expect((await post(auth, `/v1/monitors/${a}/booking-ask`, { ask: false })).json()).toMatchObject({ monitor: { askBooked: false } });
    expect((await detail(auth, a)).json<{ monitor: { askBooked: boolean } }>().monitor.askBooked).toBe(false);
    expect((await detail(auth, b)).json<{ monitor: { askBooked: boolean } }>().monitor.askBooked).toBe(true);
    expect((await post(auth, `/v1/monitors/${a}/booking-ask`, { ask: 'no' })).statusCode).toBe(400);
  });
});

describe('mock booking page (development only)', () => {
  it('shows the route it was given, escaped, and nothing else', async () => {
    const res = await app.inject({ url: '/dev/book?from=PVG&to=NRT&date=2027-01-20&flight=%3Cb%3EX%3C%2Fb%3E&email=a%40b.c' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('开发用模拟预订页');
    expect(res.body).toContain('&#60;b&#62;X&#60;/b&#62;');
    expect(res.body).not.toContain('<b>X');
    expect(res.body).not.toContain('a@b.c');
  });

  it('does not exist in production', async () => {
    const prod = build({ env: 'production' });
    expect((await prod.inject({ url: '/dev/book?from=PVG' })).statusCode).toBe(404);
  });
});
