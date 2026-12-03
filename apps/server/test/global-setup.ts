import { rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
import { startPostgres, stopPostgres } from '../../../scripts/lib/postgres.ts';

declare module 'vitest' {
  interface ProvidedContext {
    pgAdminUrl: string;
  }
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

export default async function setup(project: TestProject) {
  const dir = path.resolve(import.meta.dirname, `../../../.local/pgtest-${process.pid}`);
  const port = await freePort();
  await startPostgres({ dir, port, user: 'test', password: 'test' });
  project.provide('pgAdminUrl', `postgres://test:test@127.0.0.1:${port}/postgres`);
  return async () => {
    await stopPostgres(dir);
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    await rm(`${dir}.log`, { force: true });
  };
}
