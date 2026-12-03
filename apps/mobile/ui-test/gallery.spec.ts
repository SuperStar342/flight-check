import { expect, test } from '@playwright/test';
import { audit, scaleText, type AuditReport } from './audit';

const SECTIONS = [
  'NavBar', 'Button', 'Chip', 'Toggle', 'Field', 'ListRow', 'Banner', 'TrendBadge', 'SourceTag',
  'MonitorCard', 'FlightRow', 'AlertItem', 'StateBlock', 'SkeletonCard', 'Toast', 'TabBar', 'Icon',
];

function expectClean(r: AuditReport, label: string) {
  for (const key of ['overflow', 'clipped', 'overlap', 'small', 'contrast', 'notMono', 'unnamed'] as const) {
    expect.soft(r[key], `${label} ${key}`).toEqual([]);
  }
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [320, 360, 390, 430]) {
    test(`components in ${theme} at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/gallery?theme=${theme}`);
      await page.getByTestId(`gallery-${theme}`).waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const s of SECTIONS) await expect(page.getByTestId(`section-${s}`)).toBeAttached();
      const r = await audit(page);
      expect(r.texts).toBeGreaterThan(150);
      expect(r.icons).toBeGreaterThan(100);
      expect(r.controls).toBeGreaterThan(50);
      expectClean(r, `${theme} ${width}`);
      test.info().annotations.push({ type: 'measured', description: JSON.stringify({ texts: r.texts, icons: r.icons, controls: r.controls, minText: +r.minText.toFixed(2), minIcon: +r.minIcon.toFixed(2) }) });
    });
  }

  for (const scale of [1.3, 2]) {
    test(`components in ${theme} with text at ${scale}x on 320`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.goto(`/gallery?theme=${theme}`);
      await page.getByTestId(`gallery-${theme}`).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await scaleText(page, scale);
      const r = await audit(page);
      expectClean(r, `${theme} ${scale}x`);
    });
  }
}

test('keyboard focus shows the 2px ring and mouse focus does not', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/gallery?theme=light');
  const button = page.getByRole('button', { name: '重新加载' });
  await button.scrollIntoViewIfNeeded();
  await button.click();
  await expect(button).toHaveCSS('outline-width', '0px');
  await page.keyboard.press('Tab');
  const next = page.getByRole('button', { name: '返回列表' });
  await expect(next).toBeFocused();
  await expect(next).toHaveCSS('outline-width', '2px');
  await expect(next).toHaveCSS('outline-color', 'rgb(31, 79, 216)');
});

test('controls expose their state to assistive technology', async ({ page }) => {
  await page.goto('/gallery?theme=light');
  const target = page.getByRole('radio', { name: '目标价' });
  const drop = page.getByRole('radio', { name: '跌幅' });
  await expect(target).toHaveAttribute('aria-checked', 'true');
  await drop.click();
  await expect(drop).toHaveAttribute('aria-checked', 'true');
  await expect(target).toHaveAttribute('aria-checked', 'false');
  const toggle = page.getByRole('switch', { name: '价格达到条件' });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('button', { name: '去预订，离开 FlightCheck' })).toBeVisible();
  await expect(page.getByRole('button', { name: '正在发送…' })).toBeDisabled();
  await expect(
    page.getByRole('button', { name: '上海浦东 到 东京成田，12/18 周五 · 经济舱 · 1 人，每人 ¥2,180，下跌 12.4%，3 分钟前抓取，来源 示例数据源，降到 ¥2,000 时提醒 · 还差 ¥180' }),
  ).toBeVisible();
});
