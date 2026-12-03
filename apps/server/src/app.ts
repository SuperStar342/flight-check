import { isTimeZone } from '@flightcheck/domain';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Config } from './config.ts';
import { HttpError } from './errors.ts';
import { RateLimiter } from './rate-limit.ts';
import { createAnonymous, identify } from './sessions.ts';

export interface AppDeps {
  readonly config: Config;
  readonly pool: Pool;
  readonly now?: () => number;
  readonly logger?: boolean;
}

const deviceBody = z.strictObject({
  platform: z.enum(['ios', 'android', 'web']),
  appVersion: z.string().min(1).max(32),
  timezone: z.string().max(64).refine(isTimeZone),
  locale: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).max(35),
});

export function buildApp({ config, pool, now = Date.now, logger = false }: AppDeps): FastifyInstance {
  // 请求日志只记方法和路径，不记 IP 与请求头。
  const serializers = { req: (r: { method: string; url: string }) => ({ method: r.method, url: r.url }) };
  const app = Fastify({ logger: logger ? { serializers } : false, bodyLimit: 16 * 1024 });
  const signups = new RateLimiter(10, 60_000, now);

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && config.devOrigins.includes(origin)) {
      reply.header('access-control-allow-origin', origin);
      reply.header('access-control-allow-headers', 'authorization, content-type');
      reply.header('access-control-allow-methods', 'GET, POST, OPTIONS');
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

  return app;
}
