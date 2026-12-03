import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, '.local', 'tmp');
mkdirSync(tmp, { recursive: true });

const app = path.join(root, 'apps/mobile');
const cli = createRequire(path.join(app, 'package.json')).resolve('expo/bin/cli');
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: app,
  stdio: 'inherit',
  env: {
    ...process.env,
    EXPO_NO_TELEMETRY: '1',
    EXPO_OFFLINE: '1',
    EXPO_NO_DOTENV: '1',
    // 不让开发服务器在后台下载 React Native DevTools 独立调试器（约 138 MB，来自 GitHub），
    // 也不在局域网广播服务（Bonjour）。
    EXPO_UNSTABLE_HEADLESS: '1',
    // 万一还有别的工具经 DotSlash 下载，缓存也放 D 盘。
    DOTSLASH_CACHE: path.join(root, '.local', 'dotslash'),
    BROWSER: 'none',
    TEMP: tmp,
    TMP: tmp,
  },
});
child.on('exit', (code) => process.exit(code ?? 1));
