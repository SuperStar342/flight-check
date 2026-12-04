import { DEFAULT_MONITOR_PARAMS, isTimeZone, validateCondition, type SourceDeclaration } from '@flightcheck/domain';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { Alerts } from './alerts.ts';
import { AirportDirectory } from './airports.ts';
import type { Config } from './config.ts';
import { HttpError } from './errors.ts';
import { deviceBody as deviceSettingsBody, Inbox, settingsBody } from './inbox.ts';
import { IDEMPOTENCY_KEY, monitorBody, Monitors } from './monitors.ts';
import { RateLimiter } from './rate-limit.ts';
import { createAnonymous, identify } from './sessions.ts';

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
}

const searchQuery = z.strictObject({ q: z.string().max(40) });
const refreshBody = z.strictObject({ mode: z.enum(['manual', 'auto']) });
const conditionBody = z.strictObject({ condition: monitorBody.shape.condition });

const deviceBody = z.strictObject({
  platform: z.enum(['ios', 'android', 'web']),
  appVersion: z.string().min(1).max(32),
  timezone: z.string().max(64).refine(isTimeZone),
  locale: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).max(35),
});

export function buildApp({ config, pool, now = Date.now, logger = false, airports, source = null, alerts }: AppDeps): FastifyInstance {
  // 请求日志只记方法和路径（不含查询参数），不记 IP 与请求头。
  const serializers = { req: (r: { method: string; url: string }) => ({ method: r.method, url: r.url.split('?')[0] ?? '' }) };
  const app = Fastify({ logger: logger ? { serializers } : false, bodyLimit: 16 * 1024 });
  const signups = new RateLimiter(10, 60_000, now);
  // 起草的中文名没核对前不进正式环境（M2-5）。
  const directory = airports ?? AirportDirectory.load(config.env !== 'production');
  const monitors = new Monitors(pool, directory, now, source);
  const engine = alerts ?? new Alerts({ pool, now, source });
  const inbox = new Inbox(pool, directory, now, source);

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && config.devOrigins.includes(origin)) {
      reply.header('access-control-allow-origin', origin);
      reply.header('access-control-allow-headers', 'authorization, content-type, idempotency-key');
      reply.header('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS');
      reply.header('vary', 'origin');
      if (request.method === 'OPTIONS') return reply.code(204).send();
    }
    reply.header('cache-control', 'no-store');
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
    return monitors.list(identity.accountId);
  });

  app.post('/v1/monitors', async (request, reply) => {
    const identity = await identify(pool, request.headers.authorization);
    const key = request.headers['idempotency-key'];
    if (typeof key !== 'string' || !IDEMPOTENCY_KEY.test(key)) throw new HttpError(400, 'idempotency_key_missing');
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
    const problems = validateCondition(condition, DEFAULT_MONITOR_PARAMS);
    if (problems.length) return reply.code(400).send({ error: { code: 'invalid_monitor', problems } });
    await monitors.detail(identity.accountId, request.params.id); // 404 for other accounts' monitors
    await engine.editCondition(identity.accountId, request.params.id, condition);
    return { monitor: (await monitors.detail(identity.accountId, request.params.id)).monitor };
  });

  // A-12: C15 showed the first price, so its "already met" alert is not pushed.
  app.post<{ Params: { id: string } }>('/v1/monitors/:id/first-seen', async (request, reply) => {
    const identity = await identify(pool, request.headers.authorization);
    await engine.firstSeen(identity.accountId, request.params.id);
    return reply.code(204).send();
  });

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
