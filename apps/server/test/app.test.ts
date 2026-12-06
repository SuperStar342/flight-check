import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { migrate } from '../src/migrate.ts';
import { compareVersions } from '../src/version-gate.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';

const device = { platform: 'ios', appVersion: '0.1.0', timezone: 'Asia/Shanghai', locale: 'zh-CN' };

let db: TestDatabase;
let app: FastifyInstance;
let clock = 0;

const build = (env: 'test' | 'production' = 'test') =>
  buildApp({ config: loadConfig({ NODE_ENV: env, DATABASE_URL: db.url }), pool: db.pool, now: () => clock });

const signUp = (payload: unknown = device, instance = app) =>
  instance.inject({ method: 'POST', url: '/v1/sessions/anonymous', payload: payload as object });

const me = (authorization?: string) =>
  app.inject({ method: 'GET', url: '/v1/me', headers: authorization ? { authorization } : {} });

beforeAll(async () => {
  db = await createTestDatabase();
  await migrate(db.pool);
});
afterAll(() => db.drop());
beforeEach(async () => {
  clock += 3_600_000;
  app = build();
  await db.pool.query('truncate accounts cascade');
});

describe('health', () => {
  it('answers when the database is reachable', async () => {
    const res = await app.inject({ url: '/health' });
    expect([res.statusCode, res.json()]).toEqual([200, { status: 'ok' }]);
  });

  it('reports an unreachable database without leaking details', async () => {
    const dead = new pg.Pool({ connectionString: 'postgres://x:secret@127.0.0.1:1/none', connectionTimeoutMillis: 500 });
    const res = await buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'x' }), pool: dead }).inject({ url: '/health' });
    await dead.end();
    expect(res.statusCode).toBe(503);
    expect(res.body).not.toContain('secret');
  });
});

describe('anonymous accounts (U-01)', () => {
  it('creates account, device and session, and identifies it', async () => {
    const res = await signUp();
    expect(res.statusCode).toBe(201);
    const body = res.json<{ token: string; accountId: string; kind: string }>();
    expect(body.kind).toBe('anonymous');
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const who = await me(`Bearer ${body.token}`);
    expect([who.statusCode, who.json()]).toEqual([200, { accountId: body.accountId, kind: 'anonymous' }]);
    const { rows } = await db.pool.query('select platform, app_version, timezone, locale from devices');
    expect(rows).toEqual([{ platform: 'ios', app_version: '0.1.0', timezone: 'Asia/Shanghai', locale: 'zh-CN' }]);
  });

  it('never stores the token itself', async () => {
    const { token } = (await signUp()).json<{ token: string }>();
    const { rows } = await db.pool.query<{ dump: string }>(
      "select string_agg(t::text, ' ') as dump from (select s::text as t from sessions s union all select d::text from devices d union all select a::text from accounts a) x",
    );
    expect(rows[0]?.dump).toBeTruthy();
    expect(rows[0]?.dump).not.toContain(token);
    expect(rows[0]?.dump).not.toContain(Buffer.from(token.slice(0, 12)).toString('hex'));
    const stored = await db.pool.query<{ token_hash: Buffer }>('select token_hash from sessions');
    expect(stored.rows[0]?.token_hash).toEqual(createHash('sha256').update(token).digest());
  });

  it('gives every device its own account', async () => {
    const tokens = await Promise.all(Array.from({ length: 5 }, () => signUp()));
    expect(new Set(tokens.map((r) => r.json<{ accountId: string }>().accountId)).size).toBe(5);
  });

  it.each([
    ['unknown platform', { ...device, platform: 'desktop' }, 'platform'],
    ['made-up time zone', { ...device, timezone: 'Mars/Base' }, 'timezone'],
    ['bad locale', { ...device, locale: '<script>' }, 'locale'],
    ['oversized version', { ...device, appVersion: 'x'.repeat(33) }, 'appVersion'],
    ['extra personal field', { ...device, email: 'a@example.com' }, ''],
  ])('rejects %s', async (_name, payload, field) => {
    const res = await signUp(payload);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: { code: 'invalid_request', fields: [field] } });
    expect((await db.pool.query('select 1 from accounts')).rowCount).toBe(0);
  });

  it('rejects malformed JSON and oversized bodies', async () => {
    const bad = await app.inject({ method: 'POST', url: '/v1/sessions/anonymous', payload: '{', headers: { 'content-type': 'application/json' } });
    expect([bad.statusCode, bad.json()]).toEqual([400, { error: { code: 'invalid_request' } }]);
    const big = await signUp({ ...device, appVersion: 'x'.repeat(20_000) });
    expect(big.statusCode).toBe(413);
  });

  it('limits sign-ups per address and recovers', async () => {
    for (let i = 0; i < 10; i++) expect((await signUp()).statusCode).toBe(201);
    const blocked = await signUp();
    expect([blocked.statusCode, blocked.json()]).toEqual([429, { error: { code: 'too_many_requests' } }]);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    clock += 60_000;
    expect((await signUp()).statusCode).toBe(201);
  });
});

describe('sessions', () => {
  it.each([
    ['no header', undefined],
    ['wrong scheme', 'Basic abc'],
    ['short token', 'Bearer abc'],
    ['injection attempt', "Bearer ' or 1=1 --"],
  ])('refuses %s', async (_name, header) => {
    const res = await me(header);
    expect([res.statusCode, res.json()]).toEqual([401, { error: { code: 'session_missing' } }]);
  });

  it('refuses an unknown token', async () => {
    const res = await me(`Bearer ${'A'.repeat(43)}`);
    expect(res.json()).toEqual({ error: { code: 'session_unknown' } });
  });

  it('refuses a revoked session and a deleted account', async () => {
    const { token } = (await signUp()).json<{ token: string }>();
    await db.pool.query('update sessions set revoked_at = now()');
    expect((await me(`Bearer ${token}`)).json()).toEqual({ error: { code: 'session_ended' } });
    const second = (await signUp()).json<{ token: string }>();
    await db.pool.query("update accounts set status = 'deleting'");
    expect((await me(`Bearer ${second.token}`)).json()).toEqual({ error: { code: 'session_ended' } });
  });
});

describe('cross-origin access', () => {
  const preflight = (instance: FastifyInstance, origin: string) =>
    instance.inject({ method: 'OPTIONS', url: '/v1/me', headers: { origin, 'access-control-request-method': 'GET' } });

  it('is open to the local preview only', async () => {
    expect((await preflight(app, 'http://localhost:8081')).headers['access-control-allow-origin']).toBe('http://localhost:8081');
    expect((await preflight(app, 'https://evil.example')).headers['access-control-allow-origin']).toBeUndefined();
  });

  it('is closed in production', async () => {
    const res = await preflight(build('production'), 'http://localhost:8081');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('errors', () => {
  it('hides internals', async () => {
    const broken = buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: db.url }), pool: { query: () => Promise.reject(new Error('password=secret')) } as unknown as pg.Pool });
    const res = await signUp(device, broken);
    expect([res.statusCode, res.json()]).toEqual([500, { error: { code: 'internal' } }]);
  });

  it('answers unknown paths', async () => {
    const res = await app.inject({ url: '/nope' });
    expect([res.statusCode, res.json()]).toEqual([404, { error: { code: 'not_found' } }]);
  });
});

describe('minimum app version (V-01, V-06)', () => {
  const floors = {
    MIN_VERSION_ANDROID: '1.2.0',
    STORE_URL_ANDROID: 'https://play.google.com/store/apps/details?id=example.flightcheck',
  };
  const gated = () => buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: db.url, ...floors }), pool: db.pool, now: () => clock });
  const ask = (instance: FastifyInstance, headers: Record<string, string>, url = '/v1/version') => instance.inject({ method: 'GET', url, headers });

  it('compares dotted versions part by part', () => {
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('0.9', '1')).toBe(-1);
  });

  it('answers a too-old version with its own code and the store page, and does nothing else', async () => {
    const instance = gated();
    const old = await ask(instance, { 'x-app-platform': 'android', 'x-app-version': '1.1.9' });
    expect([old.statusCode, old.json()]).toEqual([426, { error: { code: 'app_too_old', minVersion: '1.2.0', storeUrl: floors.STORE_URL_ANDROID } }]);
    // No business processing: an old app cannot even sign up.
    const signup = await instance.inject({ method: 'POST', url: '/v1/sessions/anonymous', headers: { 'x-app-platform': 'android', 'x-app-version': '1.0.0' }, payload: device });
    expect(signup.statusCode).toBe(426);
    expect((await db.pool.query('select 1 from accounts')).rowCount).toBe(0);
  });

  it('lets through the floor and above, other platforms, and requests without a version', async () => {
    const instance = gated();
    for (const headers of [
      { 'x-app-platform': 'android', 'x-app-version': '1.2' },
      { 'x-app-platform': 'android', 'x-app-version': '2.0.0' },
      { 'x-app-platform': 'ios', 'x-app-version': '0.1.0' }, // no iOS floor set
      { 'x-app-platform': 'web', 'x-app-version': '0.1.0' },
      { 'x-app-platform': 'android', 'x-app-version': 'garbage' },
      {},
    ]) {
      expect((await ask(instance, headers)).statusCode).toBe(200);
    }
    expect((await ask(instance, { 'x-app-platform': 'android', 'x-app-version': '0.1.0' }, '/health')).statusCode).toBe(200);
  });

  it('refuses a floor without a store page', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'x', MIN_VERSION_IOS: '1.0.0' })).toThrow();
    expect(() => loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'x', MIN_VERSION_IOS: '1.0.0', STORE_URL_IOS: 'http://apps.apple.com/app/x' })).toThrow();
  });
});
