import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.local/shots');
const base = process.argv[2] ?? 'http://127.0.0.1:8090';
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge' });
for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  await page.goto(`${base}/gallery?theme=${theme}`);
  await page.getByTestId(`gallery-${theme}`).waitFor();
  await page.evaluate(() => document.fonts.ready);
  const height = await page.evaluate(() => document.querySelector('[data-testid^="gallery-"]').scrollHeight);
  await page.setViewportSize({ width: 390, height });
  const parts = Math.ceil(height / 1100);
  for (let i = 0; i < parts; i++) {
    const y = i * 1100;
    await page.screenshot({ path: path.join(out, `${theme}-${i + 1}.png`), clip: { x: 0, y, width: 390, height: Math.min(1100, height - y) } });
  }
  await page.close();
}
await browser.close();
console.log(out);
