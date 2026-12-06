// F-13 至 F-16：数据源终止的登记、结束监测、一次性通知、首页状态与拒绝新建。
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AirportDirectory } from '../src/airports.ts';
import { Alerts, LocalPush, type PushMessage } from '../src/alerts.ts';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { Fetcher } from '../src/fetcher.ts';
import { Inbox } from '../src/inbox.ts';
import { migrate } from '../src/migrate.ts';
import { SourceStatus } from '../src/source-status.ts';
import { cancelStop, liftStop, listStops, recordStop } from '../src/source-stops.ts';
import { SimulatedSource, type Step } from '../src/sources/simulated.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';

const HOUR = 3_600_000;
/** 10:00 on 3 December in Shanghai. */
const START = Date.parse('2026-12-03T02:00:00Z');
const shanghai = (dayHour: number) => Date.parse('2026-12-02T16:00:00Z') + dayHour * HOUR;
const airports = AirportDirectory.load(true);

let db: TestDatabase;
let app: FastifyInstance;
let clock = START;
const now = () => clock;
let step: Step = { kind: 'price', amountMinor: 210_000 };
let pushed: PushMessage[] = [];
let alerts: Alerts;
let inbox: Inbox;
let fetcher: Fetcher;
let status: SourceStatus;
let sourceId = '';

beforeAll(async () => {
  db = await createTestDatabase();
  await migrate(db.pool);
});
afterAll(() => db.drop());
beforeEach(async () => {
  clock = START;
  step = { kind: 'price', amountMinor: 210_000 };
  pushed = [];
  const source = new SimulatedSource({ script: () => step, now });
  sourceId = source.declaration.id;
  status = new SourceStatus(db.pool, now, sourceId);
  inbox = new Inbox(db.pool, airports, now, source.declaration);
  alerts = new Alerts({ pool: db.pool, now, source: source.declaration, push: new LocalPush((m) => pushed.push(m)) });
  fetcher = new Fetcher({ pool: db.pool, source, now, random: () => 0.5, alerts });
  app = buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: db.url }), pool: db.pool, now, airports, source: source.declaration, alerts, sourceStatus: status });
  await db.pool.query('truncate accounts, query_keys, source_outages, source_stops cascade');
});

const inject = (auth: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  app.inject({ method, url, headers: { authorization: auth }, ...(payload ? { payload } : {}) });

async function device(over: Record<string, unknown> = {}) {
  const res = await app.inject({ method: 'POST', url: '/v1/sessions/anonymous', payload: { platform: 'android', appVersion: '0.1.0', timezone: 'Asia/Shanghai', locale: 'zh-CN' } });
  const auth = `Bearer ${res.json<{ token: string }>().token}`;
  const put = await inject(auth, 'PUT', '/v1/devices/current', {
    notifications: 'granted',
    push: { provider: 'local', token: randomUUID() },
    quiet: { startMinute: 1320, endMinute: 480 },
    timezone: 'Asia/Shanghai',
    ...over,
  });
  expect(put.statusCode).toBe(200);
  return auth;
}

const create = (auth: string, over: object = {}) =>
  app.inject({
    method: 'POST',
    url: '/v1/monitors',
    headers: { authorization: auth, 'idempotency-key': randomUUID() },
    payload: { origin: 'PVG', destination: 'NRT', departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, currency: 'CNY', condition: { type: 'target', targetMinor: 200_000 }, ...over },
  });

async function monitor(auth: string, over: object = {}) {
  const res = await create(auth, over);
  expect(res.statusCode).toBe(201);
  return res.json<{ monitor: { id: string } }>().monitor.id;
}

async function check(at: number, price: number) {
  clock = at;
  step = { kind: 'price', amountMinor: price };
  await db.pool.query('update query_keys set next_check_at = $1 where next_check_at is not null', [new Date(at)]);
  await fetcher.tick();
  await alerts.tick();
}

type ListBody = { monitors: { id: string; status: string; endReason: string | null }[]; source: { state: string; since: string | null; name: string } };
const home = async (auth: string) => (await inject(auth, 'GET', '/v1/monitors')).json<ListBody>();
type AlertBody = { alerts: { id: string; type: string; status: string; merged: number; monitorId: string; delivery: { status: string } | null }[] };
const alertList = async (auth: string) => (await inject(auth, 'GET', '/v1/alerts')).json<AlertBody>();

describe('whole-source stop (F-13 to F-16)', () => {
  it('ends running and paused monitors once, notifies each account once, and blocks new monitors', async () => {
    const a = await device();
    const b = await device();
    const a1 = await monitor(a);
    clock += 1_000;
    const a2 = await monitor(a, { destination: 'HND' });
    const b1 = await monitor(b);
    expect((await inject(a, 'POST', `/v1/monitors/${a2}/pause`)).statusCode).toBe(200);
    await check(START + HOUR, 210_000); // prices recorded, no alert (above target)

    const at = START + 2 * HOUR;
    await recordStop(db.pool, { source: sourceId, routes: null, effectiveAt: at, note: 'partner ended' });
    expect((await home(a)).source.state).toBe('ok'); // not in effect yet

    clock = at;
    const r = await alerts.tick();
    expect(r.ended).toBe(3);
    const listA = await home(a);
    expect(listA.monitors.map((m) => `${m.status}:${m.endReason}`)).toEqual(['ended:source', 'ended:source']);
    expect(listA.source).toEqual({ state: 'stopped', since: new Date(at).toISOString(), name: expect.any(String) });
    const { rows: keys } = await db.pool.query<{ next_check_at: Date | null }>('select next_check_at from query_keys');
    expect(keys.every((k) => k.next_check_at === null)).toBe(true);

    // F-15: one alert per account; the one with two monitors gets the combined text.
    const alertsA = (await alertList(a)).alerts;
    expect(alertsA.map((x) => `${x.type}:${x.status}:${x.merged}:${x.delivery?.status}`)).toEqual(['source:done:2:sent']);
    expect(alertsA[0]?.monitorId).toBe(a1); // the oldest of the two
    expect((await alertList(b)).alerts.map((x) => `${x.type}:${x.merged}`)).toEqual(['source:1']);
    expect(pushed).toHaveLength(2);
    const texts = await inbox.pushTexts(pushed.map((p) => p.deliveryId));
    const byMonitor = new Map(pushed.map((p) => [p.monitorId, texts.get(p.deliveryId)]));
    expect(byMonitor.get(a1)).toEqual({ title: '数据源已停止提供价格', body: '2 个监测已结束，走势和记录仍保留。' });
    expect(byMonitor.get(b1)?.title).toMatch(/已停止监测$/);
    expect(byMonitor.get(b1)?.body).toMatch(/^数据源 .+ 停止提供价格，监测已结束。/);

    // Applied only once.
    clock = at + HOUR;
    expect((await alerts.tick()).ended).toBe(0);
    expect((await alertList(a)).alerts).toHaveLength(1);

    // F-16: the server refuses new monitors with its own code.
    const refused = await create(a, { destination: 'KIX' });
    expect([refused.statusCode, refused.json()]).toEqual([409, { error: { code: 'source_stopped' } }]);
    // Records stay: detail of an ended monitor still answers.
    expect((await inject(a, 'GET', `/v1/monitors/${a1}`)).statusCode).toBe(200);
  });

  it('keeps quiet hours, shows it only in the app without permission, and drops held alerts of ended monitors', async () => {
    const quiet = await device();
    const denied = await device({ notifications: 'denied', push: null });
    const m = await monitor(quiet);
    await monitor(denied);
    await check(START + HOUR, 210_000);
    await check(shanghai(23), 190_000); // below target at 23:00: held for quiet hours
    expect((await alertList(quiet)).alerts.map((x) => `${x.type}:${x.status}:${x.delivery?.status}`)).toEqual(['price:held:held']);

    await recordStop(db.pool, { source: sourceId, routes: null, effectiveAt: shanghai(23.5), note: '' });
    clock = shanghai(23.5);
    await alerts.tick();
    const during = (await alertList(quiet)).alerts.map((x) => `${x.type}:${x.status}:${x.delivery?.status}`);
    expect(during).toEqual(['source:held:held', 'price:cancelled:cancelled']);
    expect((await alertList(denied)).alerts.map((x) => `${x.type}:${x.status}:${x.delivery?.status}`)).toEqual(['source:done:inapp', 'price:done:inapp']);
    expect(pushed).toHaveLength(0);

    clock = shanghai(32); // 08:00 next day
    await alerts.tick();
    expect((await alertList(quiet)).alerts.map((x) => `${x.type}:${x.status}:${x.delivery?.status}`)).toEqual(['source:done:sent', 'price:cancelled:cancelled']);
    expect(pushed.map((p) => `${p.type}:${p.monitorId === m}`)).toEqual(['source:true']);
  });

  it('lifts when the source supplies prices again; ended monitors stay ended', async () => {
    const a = await device();
    const id = await monitor(a);
    const stop = await recordStop(db.pool, { source: sourceId, routes: null, effectiveAt: START + HOUR, note: '' });
    clock = START + HOUR;
    await alerts.tick();
    expect((await home(a)).source.state).toBe('stopped');
    expect(await liftStop(db.pool, stop.id, clock)).toBe(true);
    expect((await home(a)).source.state).toBe('ok');
    expect((await create(a)).statusCode).toBe(201);
    const after = await home(a);
    expect(after.monitors.find((x) => x.id === id)?.status).toBe('ended');
  });

  it('applies only to our source; a stop of another source changes nothing', async () => {
    const a = await device();
    await monitor(a);
    await recordStop(db.pool, { source: 'another-source', routes: null, effectiveAt: START, note: '' });
    expect((await alerts.tick()).ended).toBe(0);
    expect((await home(a)).source.state).toBe('ok');
  });
});

describe('route stop (F-16 partial)', () => {
  it('ends only those routes, shows no B1a, and later monitors on them run normally', async () => {
    const a = await device();
    const nrt = await monitor(a);
    const hnd = await monitor(a, { destination: 'HND' });
    await recordStop(db.pool, { source: sourceId, routes: ['PVG-NRT'], effectiveAt: START + HOUR, note: '' });
    clock = START + HOUR;
    await alerts.tick();
    const list = await home(a);
    expect(list.source.state).toBe('ok');
    expect(Object.fromEntries(list.monitors.map((m) => [m.id, m.status]))).toEqual({ [nrt]: 'ended', [hnd]: 'active' });
    expect((await alertList(a)).alerts.map((x) => `${x.type}:${x.merged}:${x.monitorId === nrt}`)).toEqual(['source:1:true']);
    const again = await monitor(a);
    clock = START + 2 * HOUR;
    await alerts.tick();
    expect((await home(a)).monitors.find((m) => m.id === again)?.status).toBe('active');
  });
});

describe('recording (F-13)', () => {
  it('checks input, withdraws only unapplied stops, lifts only whole-source ones', async () => {
    await expect(recordStop(db.pool, { source: sourceId, routes: ['pvg-nrt'], effectiveAt: START, note: '' })).rejects.toThrow(/routes/);
    await expect(recordStop(db.pool, { source: sourceId, routes: null, effectiveAt: Number.NaN, note: '' })).rejects.toThrow(/time/);
    const later = await recordStop(db.pool, { source: sourceId, routes: null, effectiveAt: START + HOUR, note: '' });
    const route = await recordStop(db.pool, { source: sourceId, routes: ['PVG-NRT'], effectiveAt: START, note: '' });
    expect(await liftStop(db.pool, route.id, START)).toBe(false);
    await alerts.tick(); // applies the route stop
    expect(await cancelStop(db.pool, route.id)).toBe(false);
    expect(await cancelStop(db.pool, later.id)).toBe(true);
    expect((await listStops(db.pool)).map((s) => [s.routes, s.ended])).toEqual([[['PVG-NRT'], 0]]);
  });
});
