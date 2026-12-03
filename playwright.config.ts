import { defineConfig } from '@playwright/test';

// 用本机已装的 Edge，不另下载浏览器。
export default defineConfig({
  testDir: 'apps/mobile/ui-test',
  outputDir: '.local/ui-test',
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  reporter: [['list']],
  use: { channel: 'msedge', baseURL: 'http://127.0.0.1:8090', locale: 'zh-CN', timezoneId: 'Asia/Shanghai' },
  webServer: {
    command: 'node scripts/serve-dist.mjs 8090',
    url: 'http://127.0.0.1:8090',
    reuseExistingServer: false,
  },
});
