import expo from 'eslint-config-expo/flat.js';
import { defineConfig, globalIgnores } from 'eslint/config';

// 需要解析模块的 import 规则交给 TypeScript：npm 提升后解析器会错配到 typescript 包本身。
const resolvedByTypeScript = Object.fromEntries(
  ['namespace', 'export', 'no-unresolved', 'no-duplicates', 'no-named-as-default', 'no-named-as-default-member'].map((r) => [`import/${r}`, 'off']),
);

export default defineConfig([
  globalIgnores([
    '**/node_modules/**',
    '.local/**',
    '**/dist/**',
    '**/.expo/**',
    'design-system/**',
    'app-design/**',
    'packages/design/src/generated/**',
  ]),
  ...expo,
  { rules: { ...resolvedByTypeScript, eqeqeq: ['error', 'always'] } },
  {
    files: ['apps/mobile/src/**', 'packages/*/src/**', 'apps/server/src/**'],
    rules: { 'no-console': 'error' },
  },
]);
