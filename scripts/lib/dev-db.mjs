import { connect } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startPostgres, stopPostgres } from './postgres.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, '.local', 'pgdata');
const PORT = 54329;
const NAME = 'flightcheck_dev';
const url = (database) => `postgres://flightcheck:flightcheck@127.0.0.1:${PORT}/${database}`;

export const devDatabaseUrl = url(NAME);

const running = () =>
  new Promise((resolve) => {
    const s = connect({ host: '127.0.0.1', port: PORT });
    s.once('connect', () => s.end(() => resolve(true)));
    s.once('error', () => resolve(false));
  });

// 已经在跑就直接复用。返回是否由这次调用启动。
export async function startDevDatabase() {
  if (await running()) return false;
  await startPostgres({ dir, port: PORT, user: 'flightcheck', password: 'flightcheck' });
  const client = new pg.Client({ connectionString: url('postgres') });
  await client.connect();
  const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [NAME]);
  if (!rowCount) await client.query(`create database ${NAME}`);
  await client.end();
  return true;
}

export async function stopDevDatabase() {
  if (!(await running())) return false;
  await stopPostgres(dir);
  return true;
}
