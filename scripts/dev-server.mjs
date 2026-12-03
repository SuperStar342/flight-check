import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { devDatabaseUrl, startDevDatabase } from './lib/dev-db.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await startDevDatabase();

// 数据库不随服务端退出，用 npm run db:stop 停。
const child = spawn(process.execPath, ['--watch', 'src/main.ts'], {
  cwd: path.join(root, 'apps/server'),
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'development', DATABASE_URL: devDatabaseUrl },
});

child.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill());
