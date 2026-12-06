import { DEFAULT_MONITOR_PARAMS, isTimeZone, validateCondition, type SourceDeclaration } from '@flightcheck/domain';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { Alerts } from './alerts.ts';
import { AirportDirectory } from './airports.ts';
import type { Config } from './config.ts';
import { Destinations } from './destinations.ts';
import { HttpError } from './errors.ts';
import { deviceBody as deviceSettingsBody, Inbox, settingsBody } from './inbox.ts';
import { askBookedBody, bookedBody, IDEMPOTENCY_KEY, monitorBody, Monitors } from './monitors.ts';
import { RateLimiter } from './rate-limit.ts';
import { createAnonymous, identify } from './sessions.ts';
import { SourceStatus } from './source-status.ts';
import { belowFloor } from './version-gate.ts';

export interface AppDeps {
  readonly config: Config;
  readonly pool: Pool;
  readonly now?: () => number;
  readonly logger?: boolean;
  readonly airports?: AirportDirectory;
  /** The fare source in use; shown with every price (I-12). */
  readonly source?: SourceDeclaration | null;
  /** The alert engine shared with the fetcher; one is made here when absent. */
  readonly alerts?: Alerts;
  /** D14 second group (J-01); read from data/destinations.json when absent. */
  readonly destinations?: Destinations;
  /** F-11; one reading the same database is made here when absent. */
  readonly sourceStatus?: SourceStatus;
}

const DESTINATIONS_FILE = new URL('../data/destinations.json', import.meta.url);
const DEV_BOOK_PARAMS = ['from', 'to', 'date', 'return', 'cabin', 'adults', 'flight'] as const;
function loadDestinations(config: Config, app: FastifyInstance): Destinations {
  const { destinations, dropped } = Destinations.fromFile(DESTINATIONS_FILE, { env: config.env, devBookUrl: config.devBookUrl });
  // J-01: an entry without a licence record, or with a link that could carry more than the route, never shows.
  for (const d of dropped) app.log.warn({ destination: d.id, reason: d.reason }, 'destination left out');
  return destinations;
}

const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const searchQuery = z.strictObject({ q: z.string().max(40) });
const refreshBody = z.strictObject({ mode: z.enum(['manual', 'auto']) });
const conditionBody = z.strictObject({ condition: monitorBody.shape.condition });

const deviceBody = z.strictObject({
  platform: z.enum(['ios', 'android', 'web']),
  appVersion: z.string().min(1).max(32),
  timezone: z.string().max(64).refine(isTimeZone),
  locale: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).max(35),
});

export function buildApp({ config, pool, now = Date.now, logger = false, airports, source = null, alerts, destinations, sourceStatus }: AppDeps): FastifyInstance {
  // 请求日志只记方法和路径（不含查询参数），不记 IP 与请求头。
  const serializers = { req: (r: { method: string; url: string }) => ({ method: r.method, url: r.url.split('?')[0] ?? '' }) };
  const app = Fastify({ logger: logger ? { serializers } : false, bodyLimit: 16 * 1024 });
  const signups = new RateLimiter(10, 60_000, now);
  // 起草的中文名没核对前不进正式环境（M2-5）。
  const directory = airports ?? AirportDirectory.load(config.env !== 'production');
  const places = destinations ?? loadDestinations(config, app);
  const monitors = new Monitors(pool, directory, now, source, places);
  const engine = alerts ?? new Alerts({ pool, now, source });
  const inbox = new Inbox(pool, directory, now, source);
  const status = sourceStatus ?? (source ? new SourceStatus(pool, now, source.id) : null);

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && config.devOrigins.includes(origin)) {
      reply.header('access-control-allow-origin', origin);
      reply.header('access-control-allow-headers', 'authorization, content-type, idempotency-key, x-app-platform, x-app-version');
      reply.header('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS');
      reply.header('vary', 'origin');
      if (request.method === 'OPTIONS') return reply.code(204).send();
    }
    reply.header('cache-control', 'no-store');
    // V-01: a version below the platform's floor gets only this answer, never business processing.
    if (request.url === '/health' || request.url.startsWith('/dev/')) return;
    const floor = belowFloor(config.versionFloors, request.headers['x-app-platform'], request.headers['x-app-version']);
    if (floor) return reply.code(426).send({ error: { code: 'app_too_old', minVersion: floor.minVersion, storeUrl: floor.storeUrl } });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) return reply.code(error.status).send({ error: { code: error.code } });
    if (error instanceof z.ZodError) {
      const fields = [...new Set(error.issues.map((i) => i.path.join('.')))];
      return reply.code(400).send({ error: { code: 'invalid_request', fields } });
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 400 && status < 500) return reply.code(status).send({ error: { code: 'invalid_request' } });
    request.log.error(error);
    return reply.code(500).send({ error: { code: 'internal' } });
  });

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: { code: 'not_found' } }));

  app.get('/health', async (_request, reply) => {
    try {
      await pool.query('select 1');
      return { status: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'database_unavailable' });
    }
  });

  // V-01: asked once at launch, before any session exists; the version gate above does the work.
  app.get('/v1/version', async () => ({ status: 'ok' }));

  app.post('/v1/sessions/anonymous', async (request, reply) => {
    const wait = signups.take(request.ip);
    if (wait > 0) {
      reply.header('retry-after', wait);
      throw new HttpError(429, 'too_many_requests');
    }
    const { token, identity } = await createAnonymous(pool, deviceBody.parse(request.body));
    return reply.code(201).send({ token, accountId: identity.accountId, kind: identity.kind });
  });

  app.get('/v1/me', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    return { accountId: identity.accountId, kind: identity.kind };
  });

  app.get('/v1/airports', async (request) => {
    await identify(pool, request.headers.authorization);
    const { q } = searchQuery.parse(request.query);
    return { results: directory.search(q, now()) };
  });

  app.get('/v1/monitors', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    // F-11: the home screen shows F13 while the source is down; F-16: B1a once it has stopped.
    const state = status ? await status.current() : { state: 'ok', since: null };
    return { ...(await monitors.list(identity.accountId)), source: { ...state, name: source?.name ?? '' } };
  });

  app.post('/v1/monitors', async (request, reply) => {
    const identity = await identify(pool, request.headers.authorization);
    const key = request.headers['idempotency-key'];
    if (typeof key !== 'string' || !IDEMPOTENCY_KEY.test(key)) throw new HttpError(400, 'idempotency_key_missing');
    // F-16: no usable source, so nothing new can be monitored (C1c).
    if (status && (await status.current()).state === 'stopped') throw new HttpError(409, 'source_stopped');
    const outcome = await monitors.create(identity.accountId, key, monitorBody.parse(request.body));
    return reply.code(outcome.status).send(outcome.body);
  });

  app.get<{ Params: { id: string } }>('/v1/monitors/:id', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    return monitors.detail(identity.accountId, request.params.id);
  });

  app.delete<{ Params: { id: string } }>('/v1/monitors/:id', async (request, reply) => {
    const identity = await identify(pool, request.headers.authorization);
    await monitors.remove(identity.accountId, request.params.id);
    return reply.code(204).send();
  });

  for (const action of ['pause', 'resume', 'end'] as const) {
    app.post<{ Params: { id: string } }>(`/v1/monitors/:id/${action}`, async (request) => {
      const identity = await identify(pool, request.headers.authorization);
      return { monitor: await monitors.transition(identity.accountId, request.params.id, action) };
    });
  }

  // A-13, D19, C9: a new condition version.
  app.post<{ Params: { id: string } }>('/v1/monitors/:id/condition', async (request, reply) => {
    const identity = await identify(pool, request.headers.authorization);
    const { condition } = conditionBody.parse(request.body);
    const { monitor } = await monitors.detail(identity.accountId, request.params.id); // 404 for other accounts' monitors
    // P-TARGET-MIN is measured against the start price, once there is one.
    const problems = validateCondition(condition, DEFAULT_MONITOR_PARAMS, monitor.startPriceMinor);
    if (problems.length) return reply.code(400).send({ error: { code: 'invalid_monitor', problems } });
    await engine.editCondition(identity.accountId, request.params.id, condition);
    return { monitor: (await monitors.detail(identity.accountId, request.params.id)).monitor };
  });

  // A-12: C15 showed the first price, so its "already met" alert is not pushed.
  app.post<{ Params: { id: string } }>('/v1/monitors/:id/first-seen', async (request, reply) => {
    const identity = await identify(pool, request.headers.authorization);
    await engine.firstSeen(identity.accountId, request.params.id);
    return reply.code(204).send();
  });

  // D17 (J-04, J-05, M-07).
  app.post<{ Params: { id: string } }>('/v1/monitors/:id/booked', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    const { paidMinor } = bookedBody.parse(request.body);
    return { monitor: await monitors.booked(identity.accountId, request.params.id, paidMinor) };
  });

  app.post<{ Params: { id: string } }>('/v1/monitors/:id/booking-ask', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    const { ask } = askBookedBody.parse(request.body);
    return { monitor: await monitors.setAskBooked(identity.accountId, request.params.id, ask) };
  });

  // M4-4: a stand-in booking page for development, so the hand-off and D17 can be walked through. Never in production.
  if (config.devBookUrl) {
    app.get('/dev/book', async (request, reply) => {
      const q = request.query as Record<string, unknown>;
      const rows = DEV_BOOK_PARAMS.filter((k) => typeof q[k] === 'string' && q[k] !== '')
        .map((k) => `<tr><th>${k}</th><td>${escapeHtml(String(q[k]))}</td></tr>`)
        .join('');
      return reply
        .type('text/html; charset=utf-8')
        .send(
          `<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><title>开发用模拟预订页</title>` +
            `<body style="font-family:sans-serif;padding:24px;line-height:1.6"><h1>开发用模拟预订页</h1><p>这不是真实平台，只用来走通「去预订」和「订好了吗」。这里不能下单。</p>` +
            `<table>${rows}</table><p>看完后切回 FlightCheck。</p></body></html>`,
        );
    });
  }

  app.get('/v1/alerts', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    return inbox.list(identity.accountId, identity.deviceId);
  });

  app.post<{ Params: { id: string } }>('/v1/alerts/:id/read', async (request, reply) => {
    const identity = await identify(pool, request.headers.authorization);
    await inbox.read(identity.accountId, request.params.id === 'all' ? 'all' : request.params.id);
    return reply.code(204).send();
  });

  app.get('/v1/settings', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    return inbox.settings(identity.accountId);
  });

  app.put('/v1/settings', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    return inbox.saveSettings(identity.accountId, settingsBody.parse(request.body));
  });

  app.get('/v1/devices/current', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    return inbox.device(identity.deviceId);
  });

  app.put('/v1/devices/current', async (request) => {
    const identity = await identify(pool, request.headers.authorization);
    return inbox.saveDevice(identity.deviceId, deviceSettingsBody.parse(request.body));
  });

  app.post<{ Params: { id: string } }>('/v1/monitors/:id/refresh', async (request, reply) => {
    const identity = await identify(pool, request.headers.authorization);
    const { mode } = refreshBody.parse(request.body ?? {});
    const outcome = await monitors.refresh(identity.accountId, request.params.id, mode);
    return reply.code(outcome.status).send(outcome.body);
  });

  return app;
}
