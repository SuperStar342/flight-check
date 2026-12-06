// 开发库上登记数据源终止（F-13）：npm run source:stop -- list | record ... | cancel <id> | lift <id>
// 正式环境直接在服务端目录用 DATABASE_URL 跑 node src/cli/source-stop.ts。
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { devDatabaseUrl, startDevDatabase } from './lib/dev-db.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await startDevDatabase();
const child = spawn(process.execPath, ['src/cli/source-stop.ts', ...process.argv.slice(2)], {
  cwd: path.join(root, 'apps/server'),
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: devDatabaseUrl },
});
child.on('exit', (code) => process.exit(code ?? 1));
