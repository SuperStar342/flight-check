import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/migrate.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';

let db: TestDatabase;
beforeEach(async () => {
  db = await createTestDatabase();
});
afterEach(() => db.drop());

describe('migrate', () => {
  it('applies once and is safe to repeat', async () => {
    expect(await migrate(db.pool)).toEqual(['0001_accounts.sql']);
    expect(await migrate(db.pool)).toEqual([]);
  });

  it('is safe when several servers start together', async () => {
    const results = await Promise.all([migrate(db.pool), migrate(db.pool), migrate(db.pool)]);
    expect(results.flat()).toEqual(['0001_accounts.sql']);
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
