import pg from 'pg';
import { mergedPushText } from '@flightcheck/design';
import { DEFAULT_ALERT_PARAMS } from '@flightcheck/domain';
import { Alerts } from './alerts.ts';
import { AirportDirectory } from './airports.ts';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { Fetcher } from './fetcher.ts';
import { Inbox } from './inbox.ts';
import { migrate } from './migrate.ts';
import { ExpoPush } from './push-expo.ts';
import { SourceStatus } from './source-status.ts';
import { assertLicensed, createSource } from './sources/index.ts';

const TICK_MS = 5_000;

const config = loadConfig(process.env);
const source = createSource(config.env, config.devBookUrl);
assertLicensed(config.env, source);
const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
const applied = await migrate(pool);
const airports = AirportDirectory.load(config.env !== 'production');
// 乙（docs/M4计划.md 第 9 节）：有 Expo 令牌的设备经 Expo 推送；没有的（甲）只记为已发送，App 取到提醒后自己弹出。
const inbox = new Inbox(pool, airports, Date.now, source.declaration);
const push = new ExpoPush({
  texts: (ids) => inbox.pushTexts(ids),
  accessToken: config.expoAccessToken,
  now: Date.now,
  ttlMs: DEFAULT_ALERT_PARAMS.pushTtlMs,
  mergedText: mergedPushText,
  log: (event, detail) => app.log.warn(detail, event),
});
const alerts = new Alerts({ pool, now: Date.now, source: source.declaration, push });
const sourceStatus = new SourceStatus(pool, Date.now, source.declaration.id);
const app = buildApp({ config, pool, logger: true, airports, source: source.declaration, alerts, sourceStatus });
const fetcher = new Fetcher({ pool, source, now: Date.now, alerts });

app.log.info({ applied, source: source.declaration.id }, 'ready to listen');

// 一轮没跑完不开始下一轮；出错只记日志，下一轮照常。
let running = false;
const timer = setInterval(() => {
  if (running) return;
  running = true;
  fetcher
    .tick(Math.ceil((source.declaration.limits.perMinute * TICK_MS) / 60_000))
    .then(async (r) => {
      if (r.checked || r.expired) app.log.info(r, 'fetch tick');
      // F-11 before alerts, so A-08 sees an outage that just started.
      const was = (await sourceStatus.current()).state;
      const now = await sourceStatus.tick();
      if (now.state !== was) app.log.warn({ source: source.declaration.id, ...now }, 'source status changed');
      const a = await alerts.tick();
      if (a.created || a.settled || a.sent || a.receipts) app.log.info(a, 'alert tick');
    })
    .catch((error: unknown) => app.log.error(error, 'fetch tick failed'))
    .finally(() => {
      running = false;
    });
}, TICK_MS);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    clearInterval(timer);
    void app.close().then(() => pool.end());
  });
}

await app.listen({ host: config.host, port: config.port });
