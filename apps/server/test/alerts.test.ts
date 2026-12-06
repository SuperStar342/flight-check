import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AirportDirectory } from '../src/airports.ts';
import { Alerts, LocalPush, type PushMessage, type PushOutcome, type PushProvider, type PushReceipt } from '../src/alerts.ts';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { Fetcher } from '../src/fetcher.ts';
import { Inbox } from '../src/inbox.ts';
import { migrate } from '../src/migrate.ts';
import { SourceStatus } from '../src/source-status.ts';
import { SimulatedSource, type Step } from '../src/sources/simulated.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** 10:00 on 3 December in Shanghai. */
const START = Date.parse('2026-12-03T02:00:00Z');
const shanghai = (dayHour: number) => Date.parse('2026-12-02T16:00:00Z') + dayHour * HOUR; // hours after 3 Dec 00:00 local
const airports = AirportDirectory.load(true);

let db: TestDatabase;
let app: FastifyInstance;
let clock = START;
const now = () => clock;
let step: Step = { kind: 'price', amountMinor: 210_000 };
/** Per destination, overriding `step`. */
let byDestination: Record<string, Step> = {};
let status: SourceStatus;
let pushed: PushMessage[] = [];
let outcomes: PushOutcome[] = [];
/** 乙: receipts the fake Expo service has ready, by ticket. */
let receiptFor = new Map<string, PushReceipt>();
let inbox: Inbox;
let alerts: Alerts;
let fetcher: Fetcher;

beforeAll(async () => {
  db = await createTestDatabase();
  await migrate(db.pool);
});
afterAll(() => db.drop());
beforeEach(async () => {
  clock = START;
  step = { kind: 'price', amountMinor: 210_000 };
  byDestination = {};
  pushed = [];
  outcomes = [];
  receiptFor = new Map();
  const source = new SimulatedSource({ script: (q) => byDestination[q.destination] ?? step, now });
  status = new SourceStatus(db.pool, now, source.declaration.id);
  const push: PushProvider = {
    send: async (messages) => {
      const local = await new LocalPush((m) => pushed.push(m)).send(messages);
      return messages.map((m, i) => {
        const outcome = outcomes.shift() ?? local[i] ?? 'ok';
        // Like Expo: an accepted push carries a ticket for the receipt (DS-10).
        return m.provider === 'expo' && outcome === 'ok' ? { outcome, ticket: `ticket-${m.deliveryId}` } : outcome;
      });
    },
    receipts: async (tickets) => new Map(tickets.flatMap((t) => (receiptFor.has(t) ? [[t, receiptFor.get(t) as PushReceipt] as const] : []))),
  };
  inbox = new Inbox(db.pool, airports, now, source.declaration);
  alerts = new Alerts({ pool: db.pool, now, source: source.declaration, push });
  fetcher = new Fetcher({ pool: db.pool, source, now, random: () => 0.5, alerts });
  app = buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: db.url }), pool: db.pool, now, airports, source: source.declaration, alerts, sourceStatus: status });
  await db.pool.query('truncate accounts, query_keys, source_outages cascade');
});

const inject = (auth: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  app.inject({ method, url, headers: { authorization: auth }, ...(payload ? { payload } : {}) });

/** A device that allowed notifications, with default quiet hours 22:00–08:00. */
async function device(auth?: string, over: Record<string, unknown> = {}) {
  let a = auth;
  if (!a) {
    const res = await app.inject({ method: 'POST', url: '/v1/sessions/anonymous', payload: { platform: 'android', appVersion: '0.1.0', timezone: 'Asia/Shanghai', locale: 'zh-CN' } });
    a = `Bearer ${res.json<{ token: string }>().token}`;
  }
  const put = await inject(a, 'PUT', '/v1/devices/current', {
    notifications: 'granted',
    push: { provider: 'local', token: randomUUID() },
    quiet: { startMinute: 1320, endMinute: 480 },
    timezone: 'Asia/Shanghai',
    ...over,
  });
  expect(put.statusCode).toBe(200);
  return a;
}

async function monitor(auth: string, condition: object = { type: 'target', targetMinor: 200_000 }, over: object = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/monitors',
    headers: { authorization: auth, 'idempotency-key': randomUUID() },
    payload: { origin: 'PVG', destination: 'NRT', departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, currency: 'CNY', condition, ...over },
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ monitor: { id: string } }>().monitor.id;
}

/** Moves the clock, lets the route be checked at that moment with `price`, then runs the notifier. */
async function check(at: number, price: number | Step) {
  clock = at;
  step = typeof price === 'number' ? { kind: 'price', amountMinor: price } : price;
  await db.pool.query('update query_keys set next_check_at = $1', [new Date(at)]);
  await fetcher.tick();
  await status.tick(); // as in main.ts: F-11 before alerts
  await alerts.tick();
}

async function tickAt(at: number) {
  clock = at;
  await alerts.tick();
}

type AlertRow = { type: string; status: string; priceMinor: number | null; deliveredPriceMinor: number | null; readAt: string | null; delivery: { status: string } | null; merged: number; suppressed: number };
const list = async (auth: string) => (await inject(auth, 'GET', '/v1/alerts')).json<{ alerts: AlertRow[]; unread: number }>();
const brief = async (auth: string) => (await list(auth)).alerts.map((a) => `${a.type}:${a.status}:${a.deliveredPriceMinor ?? a.priceMinor}:${a.delivery?.status}`);

describe('price alerts through the scheduler (A-02, DS-01, DS-08)', () => {
  it('alerts once when the target is met, suppresses, then alerts 3% lower (TC-01 to TC-03)', async () => {
    const auth = await device();
    await monitor(auth);
    await check(START, 210_000);
    await check(START + 1 * HOUR, 199_000);
    await check(START + 2 * HOUR, 198_500);
    await check(START + 3 * HOUR, 193_000);
    expect(await brief(auth)).toEqual(['price:done:193000:sent', 'price:done:199000:sent']);
    expect(pushed).toHaveLength(2);
    const { rows } = await db.pool.query('select reason from suppressions');
    expect(rows).toEqual([{ reason: 'not_rearmed' }]);
    // E1: only the latest counted alert carries the changes held back after it.
    expect((await list(auth)).alerts.map((a) => a.suppressed)).toEqual([0, 0]);
    await check(START + 4 * HOUR, 192_500);
    expect((await list(auth)).alerts.map((a) => a.suppressed)).toEqual([1, 0]);
  });

  it('stops for paused and ended monitors (CS-09, I-02)', async () => {
    const auth = await device();
    const id = await monitor(auth);
    await check(START, 210_000);
    await inject(auth, 'POST', `/v1/monitors/${id}/pause`, {});
    await check(START + HOUR, 190_000);
    await inject(auth, 'POST', `/v1/monitors/${id}/end`, {});
    await check(START + 2 * HOUR, 180_000);
    expect(await brief(auth)).toEqual([]);
  });

  it('records in the list only when notifications are refused or the type is off (A-09, DS-03)', async () => {
    const auth = await device(undefined, { notifications: 'denied' });
    await monitor(auth);
    await check(START, 210_000);
    await check(START + HOUR, 199_000);
    expect(await brief(auth)).toEqual(['price:done:199000:inapp']);
    expect(pushed).toEqual([]);

    await device(auth);
    await inject(auth, 'PUT', '/v1/settings', { notify: { price: false, available: true, expiring: true, outage: true } });
    await check(START + 2 * HOUR, 192_000);
    expect((await brief(auth))[0]).toBe('price:done:192000:inapp');
  });

  it('reaches every device of the account and syncs read state (A-10, TC-17)', async () => {
    const phone = await device();
    await monitor(phone);
    const { rows } = await db.pool.query<{ account_id: string }>('select account_id from devices');
    // a second device of the same account
    const tablet = await app.inject({ method: 'POST', url: '/v1/sessions/anonymous', payload: { platform: 'ios', appVersion: '0.1.0', timezone: 'Asia/Shanghai', locale: 'zh-CN' } });
    const tabletAuth = `Bearer ${tablet.json<{ token: string }>().token}`;
    await db.pool.query(`update devices set account_id = $1 where account_id <> $1`, [rows[0]?.account_id]);
    await device(tabletAuth);
    await check(START, 199_000);
    await check(START + 5 * MIN, 199_000);
    expect(pushed).toHaveLength(2 * 1);
    expect(new Set(pushed.map((p) => p.token)).size).toBe(2);
    const [a] = (await list(phone)).alerts as [AlertRow & { id: string }];
    expect((await inject(tabletAuth, 'POST', `/v1/alerts/${(a as unknown as { id: string }).id}/read`)).statusCode).toBe(204);
    expect((await list(phone)).unread).toBe(0);
  });

  it('retries temporary push errors and drops dead tokens (DS-09, DS-11)', async () => {
    const auth = await device();
    await monitor(auth);
    await check(START, 210_000);
    outcomes = ['retry'];
    await check(START + HOUR, 199_000);
    expect((await brief(auth))[0]).toBe('price:done:199000:queued');
    await tickAt(START + HOUR + 2 * MIN);
    expect((await brief(auth))[0]).toBe('price:done:199000:sent');
    outcomes = ['invalid'];
    await check(START + 2 * HOUR, 190_000);
    expect((await brief(auth))[0]).toBe('price:done:190000:failed');
    expect((await inject(auth, 'GET', '/v1/devices/current')).json()).toMatchObject({ push: null });
  });
});

describe('first price already met (A-12, DS-12, TC-06)', () => {
  it('does not push when the app confirms it showed the price', async () => {
    const auth = await device();
    const id = await monitor(auth);
    await check(START, 195_000);
    expect(await brief(auth)).toEqual([]); // held for the app
    expect((await inject(auth, 'POST', `/v1/monitors/${id}/first-seen`)).statusCode).toBe(204);
    await tickAt(START + 2 * MIN);
    expect(await brief(auth)).toEqual(['price:done:195000:inapp']);
    expect(pushed).toEqual([]);
    await check(START + HOUR, 194_000); // it counted as alerted once
    expect(pushed).toEqual([]);
  });

  it('pushes after a minute when nobody confirmed', async () => {
    const auth = await device();
    await monitor(auth);
    await check(START, 195_000);
    await tickAt(START + 30_000);
    expect(pushed).toEqual([]);
    await tickAt(START + 61_000);
    expect(await brief(auth)).toEqual(['price:done:195000:sent']);
  });
});

describe('quiet hours (A-04, A-05, A-14, I-06)', () => {
  it('TC-08: met at 23:00 and still met at 08:00 → delivered at 08:00 with the latest price', async () => {
    const auth = await device();
    await monitor(auth);
    await check(shanghai(20), 210_000);
    await check(shanghai(23), 199_000);
    expect(pushed).toEqual([]);
    expect((await brief(auth))[0]).toBe('price:held:199000:held');
    await check(shanghai(31), 198_000);
    expect(pushed).toEqual([]);
    await tickAt(shanghai(32));
    expect(await brief(auth)).toEqual(['price:done:198000:sent']);
  });

  it('TC-31: back above target at 03:00 → nothing at 08:00, alert at 10:00 not blocked by cooldown', async () => {
    const auth = await device();
    await monitor(auth);
    await check(shanghai(20), 210_000);
    await check(shanghai(23), 199_000);
    await check(shanghai(27), 205_000);
    await tickAt(shanghai(32));
    expect(await brief(auth)).toEqual(['price:cancelled:199000:cancelled']);
    await check(shanghai(34), 199_000);
    expect(await brief(auth)).toEqual(['price:done:199000:sent', 'price:cancelled:199000:cancelled']);
  });

  it('merges alerts held through one night into one (DS-04)', async () => {
    const auth = await device();
    await monitor(auth);
    await check(shanghai(20), 210_000);
    await check(shanghai(23), 199_000);
    await check(shanghai(26), 190_000);
    await tickAt(shanghai(32));
    const [a] = (await list(auth)).alerts;
    expect(a).toMatchObject({ status: 'done', priceMinor: 190_000, deliveredPriceMinor: 190_000, merged: 2 });
    expect(pushed).toHaveLength(1);
  });

  it('cancels a held alert when the monitor is paused meanwhile (DS-05, TC-09)', async () => {
    const auth = await device();
    const id = await monitor(auth);
    await check(shanghai(20), 210_000);
    await check(shanghai(23), 199_000);
    await inject(auth, 'POST', `/v1/monitors/${id}/pause`, {});
    await tickAt(shanghai(32));
    expect(await brief(auth)).toEqual(['price:cancelled:199000:cancelled']);
    expect(pushed).toEqual([]);
  });

  it('follows a new time zone for held alerts (T-04)', async () => {
    const auth = await device();
    await monitor(auth);
    await check(shanghai(20), 210_000);
    await check(shanghai(23), 199_000);
    // now in London, where it is 15:00: outside quiet hours, so it is released at once
    await device(auth, { timezone: 'Europe/London' });
    await tickAt(shanghai(23) + MIN);
    expect(await brief(auth)).toEqual(['price:done:199000:sent']);
  });
});

describe('other alert types (A-07, A-08, P-EXPIRY-NOTICE)', () => {
  it('alerts once when a route without offers gets one, and not when the price alert fires (A-03, A-07)', async () => {
    const auth = await device();
    await monitor(auth, { type: 'target', targetMinor: 100_000 });
    await check(START, { kind: 'empty' });
    await check(START + HOUR, 210_000);
    expect(await brief(auth)).toEqual(['available:done:210000:sent']);
    await check(START + 2 * HOUR, { kind: 'empty' });
    await check(START + 3 * HOUR, { kind: 'empty' });
    await check(START + 4 * HOUR, 210_000);
    expect((await list(auth)).alerts).toHaveLength(1); // cooldown
  });

  it('alerts once after 24 h without a valid price, and again only after recovering (A-08)', async () => {
    const auth = await device();
    await monitor(auth);
    await check(START, 210_000);
    await check(START + 12 * HOUR, { kind: 'error' });
    await check(START + 24 * HOUR + MIN, { kind: 'error' });
    await check(START + 30 * HOUR, { kind: 'error' });
    expect((await brief(auth)).filter((a) => a.startsWith('outage'))).toEqual(['outage:done:null:sent']);
    await check(START + 31 * HOUR, 210_000);
    await check(START + 56 * HOUR, { kind: 'error' });
    expect((await brief(auth)).filter((a) => a.startsWith('outage'))).toHaveLength(2);
  });

  it('holds single outage alerts while the whole source is down, and for P-OUTAGE after it recovers (F-11)', async () => {
    const auth = await device();
    const a = await monitor(auth);
    const b = await monitor(auth, undefined, { destination: 'ICN' });
    await check(START, 210_000);
    await check(START + 12 * HOUR, { kind: 'error' });
    const sourceOf = async () => {
      const { name: _name, ...rest } = (await inject(auth, 'GET', '/v1/monitors')).json<{ source: { name: string } }>().source;
      return rest;
    };
    expect(await sourceOf()).toEqual({ state: 'ok', since: null }); // 2 requests: under the threshold
    await check(START + 12 * HOUR + 30 * MIN, { kind: 'error' });
    expect(await sourceOf()).toEqual({ state: 'down', since: new Date(START + 12 * HOUR).toISOString() });
    await check(START + 24 * HOUR + MIN, { kind: 'error' });
    await check(START + 30 * HOUR, { kind: 'error' });
    expect(await brief(auth)).toEqual([]); // no "24 h without a price" for each monitor
    byDestination = { ICN: { kind: 'error' } };
    await check(START + 31 * HOUR, 210_000); // NRT answers again: the source is back
    expect(await sourceOf()).toEqual({ state: 'ok', since: null });
    await check(START + 50 * HOUR, 210_000);
    expect(await brief(auth)).toEqual([]); // ICN still failing, but within 24 h of the recovery
    await check(START + 56 * HOUR, 210_000);
    const outages = (await list(auth)).alerts.filter((x) => x.type === 'outage') as (AlertRow & { monitorId: string })[];
    expect(outages.map((x) => x.monitorId)).toEqual([b]);
    expect(outages.map((x) => x.monitorId)).not.toContain(a);
  });

  it('does not call one broken route a source outage (P-SOURCE-DOWN needs 2 routes)', async () => {
    const auth = await device();
    await monitor(auth);
    for (let i = 0; i < 4; i += 1) await check(START + i * 20 * MIN, { kind: 'error' });
    expect((await inject(auth, 'GET', '/v1/monitors')).json<{ source: unknown }>().source).toEqual({ state: 'ok', since: null, name: '示例数据源' });
  });

  it('warns 24 h before expiry, once', async () => {
    const auth = await device();
    await monitor(auth, { type: 'any' }, { departDate: '2026-12-06' });
    await check(START, 210_000);
    await tickAt(Date.parse('2026-12-04T16:00:00Z') + MIN); // 00:01 on 5 Dec, 24 h before 00:00 on 6 Dec: quiet hours
    await tickAt(Date.parse('2026-12-04T17:00:00Z'));
    expect((await brief(auth)).filter((a) => a.startsWith('expiring'))).toEqual(['expiring:held:null:held']);
    await tickAt(Date.parse('2026-12-05T00:00:00Z')); // 08:00
    expect((await brief(auth)).filter((a) => a.startsWith('expiring'))).toEqual(['expiring:done:null:sent']);
  });
});

describe('editing the condition (A-13, CS-08, TC-07)', () => {
  it('a new condition already met counts as alerted once and says so, without a push', async () => {
    const auth = await device();
    const id = await monitor(auth, { type: 'target', targetMinor: 200_000 });
    await check(START, 218_000);
    const res = await inject(auth, 'POST', `/v1/monitors/${id}/condition`, { condition: { type: 'target', targetMinor: 220_000 } });
    expect(res.json<{ monitor: { condition: unknown; alerting: unknown } }>().monitor).toMatchObject({
      condition: { type: 'target', targetMinor: 220_000 },
      alerting: { version: 2, metOnEdit: true, last: { priceMinor: 218_000 } },
    });
    await check(START + HOUR, 217_000);
    expect(pushed).toEqual([]);
    expect((await inject(auth, 'POST', `/v1/monitors/${id}/condition`, { condition: { type: 'drop', dropPercent: 0 } })).statusCode).toBe(400);
    await inject(auth, 'POST', `/v1/monitors/${id}/end`, {});
    expect((await inject(auth, 'POST', `/v1/monitors/${id}/condition`, { condition: { type: 'any' } })).json()).toEqual({ error: { code: 'monitor_ended' } });
  });

  it('a target below half the start price is refused once there is a start price (P-TARGET-MIN)', async () => {
    const auth = await device();
    const id = await monitor(auth, { type: 'target', targetMinor: 50_000 }); // no start price yet: not checked
    await check(START, 218_000);
    const low = await inject(auth, 'POST', `/v1/monitors/${id}/condition`, { condition: { type: 'target', targetMinor: 108_999 } });
    expect(low.statusCode).toBe(400);
    expect(low.json()).toEqual({ error: { code: 'invalid_monitor', problems: ['target_too_low'] } });
    const floor = await inject(auth, 'POST', `/v1/monitors/${id}/condition`, { condition: { type: 'target', targetMinor: 109_000 } });
    expect(floor.json<{ monitor: { condition: unknown } }>().monitor.condition).toEqual({ type: 'target', targetMinor: 109_000 });
  });

  it('an alert held under the old condition is not delivered (A-03)', async () => {
    const auth = await device();
    const id = await monitor(auth);
    await check(shanghai(20), 210_000);
    await check(shanghai(23), 199_000);
    await inject(auth, 'POST', `/v1/monitors/${id}/condition`, { condition: { type: 'target', targetMinor: 150_000 } });
    await tickAt(shanghai(32));
    expect(pushed).toEqual([]);
  });

  it('counts alerts in the ended summary and explains suppressions (D12, E8)', async () => {
    const auth = await device();
    const id = await monitor(auth);
    await check(START, 199_000);
    await inject(auth, 'POST', `/v1/monitors/${id}/first-seen`);
    await check(START + HOUR, 198_000);
    const d = (await inject(auth, 'GET', `/v1/monitors/${id}`)).json<{ suppressed: unknown[] }>();
    expect(d.suppressed).toEqual([{ reason: 'not_rearmed', priceMinor: 198_000, at: new Date(START + HOUR).toISOString() }]);
    await inject(auth, 'POST', `/v1/monitors/${id}/end`, {});
    expect((await inject(auth, 'GET', `/v1/monitors/${id}`)).json<{ summary: { alerts: number } }>().summary.alerts).toBe(1);
  });
});

describe('Expo push (乙, DS-10, DS-11, E9)', () => {
  const expoToken = (n: string) => `ExponentPushToken[${n}xxxxxxxxxxxxxxxxxx]`;
  const delivery = async () =>
    (await db.pool.query<{ id: string; status: string; push_ticket: string | null; receipt: string | null }>('select id, status, push_ticket, receipt from deliveries order by created_at desc limit 1')).rows[0];
  const pushedToken = async (auth: string) => (await inject(auth, 'GET', '/v1/devices/current')).json<{ push: string | null }>().push;

  it('refuses something that is not an Expo token', async () => {
    const auth = await device();
    const bad = await inject(auth, 'PUT', '/v1/devices/current', { notifications: 'granted', push: { provider: 'expo', token: 'not-a-token-at-all' }, quiet: null, timezone: 'Asia/Shanghai' });
    expect(bad.statusCode).toBe(400);
  });

  it('keeps the ticket and confirms the receipt 15 minutes later (DS-10)', async () => {
    const auth = await device(undefined, { push: { provider: 'expo', token: expoToken('a') }, quiet: null });
    await monitor(auth);
    await check(START, 210_000);
    await check(START + HOUR, 199_000);
    expect(pushed.at(-1)).toMatchObject({ provider: 'expo', token: expoToken('a'), type: 'price' });
    const d = await delivery();
    expect(d).toMatchObject({ status: 'sent', push_ticket: `ticket-${d?.id}`, receipt: null });
    receiptFor.set(`ticket-${d?.id}`, 'ok');
    await tickAt(START + HOUR + 10 * MIN);
    expect((await delivery())?.receipt).toBeNull(); // too early to ask
    await tickAt(START + HOUR + 16 * MIN);
    expect(await delivery()).toMatchObject({ status: 'sent', receipt: 'ok' });
  });

  it('a dead token in the receipt stops pushes to that device, unless the app already sent a new one (DS-11)', async () => {
    const auth = await device(undefined, { push: { provider: 'expo', token: expoToken('b') }, quiet: null });
    await monitor(auth);
    await check(START, 210_000);
    await check(START + HOUR, 199_000);
    const first = await delivery();
    receiptFor.set(`ticket-${first?.id}`, 'invalid');
    await tickAt(START + HOUR + 16 * MIN);
    expect(await delivery()).toMatchObject({ status: 'failed', receipt: 'invalid' });
    expect(await pushedToken(auth)).toBeNull();
    expect((await brief(auth))[0]).toBe('price:done:199000:failed');

    // The app registers a new token; a late receipt for an older push must not remove it.
    await device(auth, { push: { provider: 'expo', token: expoToken('c') }, quiet: null });
    await check(START + 2 * HOUR, 190_000);
    const second = await delivery();
    await device(auth, { push: { provider: 'expo', token: expoToken('d') }, quiet: null });
    receiptFor.set(`ticket-${second?.id}`, 'invalid');
    await tickAt(START + 2 * HOUR + 16 * MIN);
    expect(await pushedToken(auth)).toBe('expo');
  });

  it('marks a receipt that never comes as missing after 24 hours', async () => {
    const auth = await device(undefined, { push: { provider: 'expo', token: expoToken('e') }, quiet: null });
    await monitor(auth);
    await check(START, 210_000);
    await check(START + HOUR, 199_000);
    const d = await delivery();
    await tickAt(START + 26 * HOUR);
    const { rows } = await db.pool.query('select receipt from deliveries where id = $1', [d?.id]);
    expect(rows).toEqual([{ receipt: 'missing' }]);
  });

  it("words the push like the app, in the receiving phone's time zone (E9)", async () => {
    const auth = await device(undefined, { push: { provider: 'expo', token: expoToken('f') }, quiet: null, timezone: 'Asia/Tokyo' });
    await monitor(auth);
    await check(START, 210_000);
    await check(START + HOUR, 199_000);
    const d = await delivery();
    const text = (await inbox.pushTexts([d?.id as string])).get(d?.id as string);
    // 11:00 in Shanghai is 12:00 in Tokyo.
    expect(text).toEqual({ title: '上海 → 东京 降到 ¥1,990', body: '1月20日周三 出发，每人含税，低于目标价 ¥2,000。12/3 12:00 的价格，来源：示例数据源' });
  });
});
