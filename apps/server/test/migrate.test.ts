import { readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/migrate.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';

const ALL = readdirSync(path.join(import.meta.dirname, '..', 'migrations')).filter((f) => f.endsWith('.sql')).sort();

let db: TestDatabase;
beforeEach(async () => {
  db = await createTestDatabase();
});
afterEach(() => db.drop());

describe('migrate', () => {
  it('applies once and is safe to repeat', async () => {
    expect(ALL.slice(0, 2)).toEqual(['0001_accounts.sql', '0002_monitors.sql']);
    expect(await migrate(db.pool)).toEqual(ALL);
    expect(await migrate(db.pool)).toEqual([]);
  });

  it('is safe when several servers start together', async () => {
    const results = await Promise.all([migrate(db.pool), migrate(db.pool), migrate(db.pool)]);
    expect(results.flat()).toEqual(ALL);
  });

  it('enforces monitor rules in the database itself (M-01, A-01)', async () => {
    await migrate(db.pool);
    const { rows } = await db.pool.query<{ id: string }>("insert into accounts (kind) values ('anonymous') returning id");
    const account = rows[0]?.id;
    const qk = await db.pool.query<{ id: string }>(
      "insert into query_keys (key, origin, destination, depart_date, cabin, adults, currency) values ('k', 'PVG', 'NRT', '2027-01-20', 'economy', 1, 'CNY') returning id",
    );
    const insert = () =>
      db.pool.query("insert into monitors (account_id, query_key_id, origin_tz, expires_at) values ($1, $2, 'Asia/Shanghai', now()) returning id", [account, qk.rows[0]?.id]);
    const m = (await insert()).rows[0]?.id;
    await expect(insert()).rejects.toThrow();
    await expect(db.pool.query("update monitors set status = 'ended'")).rejects.toThrow();
    await expect(db.pool.query("insert into conditions (monitor_id, version, type) values ($1, 1, 'target')", [m])).rejects.toThrow();
    await expect(db.pool.query("insert into conditions (monitor_id, version, type, drop_percent) values ($1, 1, 'drop', 60)", [m])).rejects.toThrow();
    await expect(db.pool.query("insert into query_keys (key, origin, destination, depart_date, cabin, adults, currency) values ('x', 'PVG', 'PVG', '2027-01-20', 'economy', 1, 'CNY')")).rejects.toThrow();
  });

  it('refuses an edited migration', async () => {
    await migrate(db.pool);
    await db.pool.query("update schema_migrations set checksum = 'x'");
    await expect(migrate(db.pool)).rejects.toThrow('edited after it had been applied');
  });

  it('enforces account rules in the database itself', async () => {
    await migrate(db.pool);
    await expect(db.pool.query("insert into accounts (kind, email) values ('anonymous', 'a@example.com')")).rejects.toThrow();
    await expect(db.pool.query("insert into accounts (kind) values ('email')")).rejects.toThrow();
    await db.pool.query("insert into accounts (kind, email) values ('email', 'a@example.com')");
    await expect(db.pool.query("insert into accounts (kind, email) values ('email', 'a@example.com')")).rejects.toThrow();
  });
});
