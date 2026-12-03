import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, '.local', 'tmp');
mkdirSync(tmp, { recursive: true });
const env = { ...process.env, TEMP: tmp, TMP: tmp };
const web = { EXPO_PUBLIC_API_URL: 'https://api.flightcheck.invalid', EXPO_PUBLIC_GALLERY: '1' };

const npm = (script) => ({ name: script, command: `npm run --silent ${script}` });
const steps = [
  npm('check:design'),
  npm('typecheck'),
  npm('lint'),
  npm('test'),
  { ...npm('export:web'), env: web },
  npm('test:ui'),
  { name: 'bundle native', command: 'node scripts/expo.mjs export --platform android --platform ios --output-dir ../../.local/native-bundle', env: { EXPO_PUBLIC_API_URL: web.EXPO_PUBLIC_API_URL } },
];

rmSync(path.join(root, 'apps/mobile/dist'), { recursive: true, force: true });
const results = [];
for (const step of steps) {
  const started = Date.now();
  console.log(`\n== ${step.name}`);
  const { status } = spawnSync(step.command, { cwd: root, stdio: 'inherit', shell: true, env: { ...env, ...step.env } });
  results.push(`${status === 0 ? 'pass' : 'FAIL'}  ${step.name}  ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (status !== 0) break;
}
console.log(`\n${results.join('\n')}`);
process.exit(results.length === steps.length && results.every((r) => r.startsWith('pass')) ? 0 : 1);
