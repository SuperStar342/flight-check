// M3 通过标准：模拟 1,000 个查询键 24 小时，按时率 ≥ 95%（计划书第 10 节）。
// 用真实的 PostgreSQL 和真实的调度代码，只把时钟换成虚拟时钟：每虚拟分钟跑一轮，配额 600 次/分钟。
// 数据源：5% 失败、3% 无结果、偶尔异常价。按时 = 实际查询时间比计划时间晚不超过 15 分钟。
// 用法：node scripts/simulate-schedule.ts [查询键数，默认 1000]
import { rm, writeFile } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { Fetcher } from '../apps/server/src/fetcher.ts';
import { migrate } from '../apps/server/src/migrate.ts';
import { SimulatedSource, type Script } from '../apps/server/src/sources/simulated.ts';
import { startPostgres, stopPostgres } from './lib/postgres.ts';

const KEYS = Number(process.argv[2] ?? 1000);
const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.parse('2026-12-04T00:00:00Z');
const ON_TIME_MS = 15 * MIN;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Deterministic pseudo-random numbers, so the run can be repeated.
let seed = 20261204;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

const dir = path.join(root, '.local', `pgsim-${process.pid}`);
const port = await freePort();
await startPostgres({ dir, port, user: 'sim', password: 'sim' });
const pool = new pg.Pool({ connectionString: `postgres://sim:sim@127.0.0.1:${port}/postgres`, max: 12 });
try {
  await migrate(pool);
  let clock = T0;
  const script: Script = (_q, call) => {
    const r = random();
    if (r < 0.05) return { kind: 'error' };
    if (r < 0.08) return { kind: 'empty' };
    if (r < 0.085 && call > 3) return { kind: 'price', amountMinor: 80_000 }; // outlier, will be re-checked
    return { kind: 'price', amountMinor: 200_000 + Math.round(random() * 20_000) };
  };
  const source = new SimulatedSource({ script, now: () => clock });
  const fetcher = new Fetcher({ pool, source, now: () => clock, random });

  // 100 accounts x 10 monitors; departures 1 to 300 days out (2% leave tomorrow and expire in the run);
  // monitors were created over the 6 hours before the run, so their first checks are spread out.
  const routes = ['PVG', 'PEK', 'CAN', 'SZX', 'CTU', 'HKG', 'NRT', 'ICN', 'SIN', 'BKK', 'LHR', 'CDG', 'JFK', 'LAX', 'SYD'];
  await pool.query(`insert into accounts (kind) select 'anonymous' from generate_series(1, ${Math.ceil(KEYS / 10)})`);
  const accounts = (await pool.query<{ id: string }>('select id from accounts')).rows.map((r) => r.id);
  const seen = new Set<string>();
  for (let i = 0; seen.size < KEYS; i++) {
    const origin = routes[Math.floor(random() * routes.length)] as string;
    const destination = routes[Math.floor(random() * routes.length)] as string;
    const days = random() < 0.02 ? 1 : 2 + Math.floor(random() * 298);
    const depart = new Date(T0 + days * 24 * HOUR).toISOString().slice(0, 10);
    const key = `${origin}|${destination}|${depart}||economy|${1 + (i % 3)}|CNY`;
    if (origin === destination || seen.has(key)) continue;
    seen.add(key);
    const due = new Date(T0 + Math.floor(random() * 6 * HOUR));
    const qk = await pool.query<{ id: string }>(
      `insert into query_keys (key, origin, destination, depart_date, cabin, adults, currency, next_check_at)
       values ($1, $2, $3, $4, 'economy', $5, 'CNY', $6) on conflict (key) do update set key = excluded.key returning id`,
      [key, origin, destination, depart, 1 + (i % 3), due],
    );
    const m = await pool.query<{ id: string }>(
      `insert into monitors (account_id, query_key_id, origin_tz, expires_at) values ($1, $2, 'UTC', $3) returning id`,
      // Departures tomorrow expire during the run, at different hours as origin time zones differ.
      [accounts[i % accounts.length], qk.rows[0]?.id, new Date(days === 1 ? T0 + (1 + random() * 22) * HOUR : Date.parse(`${depart}T00:00:00Z`))],
    );
    await pool.query(`insert into conditions (monitor_id, version, type) values ($1, 1, 'any')`, [m.rows[0]?.id]);
  }
  const keys = (await pool.query<{ n: number }>('select count(*)::int as n from query_keys')).rows[0]?.n ?? 0;

  const lateness: number[] = [];
  let expired = 0;
  const started = Date.now();
  for (; clock < T0 + 24 * HOUR; clock += MIN) {
    const due = await pool.query<{ id: string; next_check_at: Date }>(
      `select id, next_check_at from query_keys where next_check_at <= $1`,
      [new Date(clock)],
    );
    const r = await fetcher.tick(600);
    expired += r.expired;
    const checked = await pool.query<{ id: string }>(`select id from query_keys where last_checked_at = $1`, [new Date(clock)]);
    const done = new Set(checked.rows.map((x) => x.id));
    for (const d of due.rows) if (done.has(d.id)) lateness.push(clock - d.next_check_at.getTime());
  }
  const wallSeconds = (Date.now() - started) / 1000;
  const counts = (await pool.query<{ kind: string; n: number }>('select kind, count(*)::int as n from observations group by kind order by kind')).rows;
  const health = (await pool.query<{ health: string; n: number }>('select health, count(*)::int as n from query_keys group by health order by health')).rows;
  const ended = (await pool.query<{ n: number }>(`select count(*)::int as n from monitors where status = 'ended'`)).rows[0]?.n ?? 0;
  const afterExpiry = (await pool.query<{ n: number }>(
    `select count(*)::int as n from observations o join monitors m on m.query_key_id = o.query_key_id
      where m.status = 'ended' and o.checked_at >= m.expires_at`,
  )).rows[0]?.n ?? 0;
  const onTime = lateness.filter((l) => l <= ON_TIME_MS).length;
  const sorted = [...lateness].sort((a, b) => a - b);
  const pct = (q: number) => (sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0) / MIN;
  const report = {
    keys,
    virtualHours: 24,
    checks: lateness.length,
    onTimeRate: lateness.length ? onTime / lateness.length : 0,
    latenessMinutes: { p50: pct(0.5), p95: pct(0.95), max: pct(1) },
    observations: Object.fromEntries(counts.map((c) => [c.kind, c.n])),
    health: Object.fromEntries(health.map((h) => [h.health, h.n])),
    expiredMonitors: ended,
    expiredReportedByTicks: expired,
    checksAfterExpiry: afterExpiry,
    wallSeconds: Math.round(wallSeconds),
    checksPerWallSecond: Math.round((lateness.length / wallSeconds) * 10) / 10,
  };
  await writeFile(path.join(root, '.local', 'schedule-sim.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (report.onTimeRate < 0.95 || afterExpiry > 0) process.exitCode = 1;
} finally {
  await pool.end();
  await stopPostgres(dir);
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  await rm(`${dir}.log`, { force: true });
}
