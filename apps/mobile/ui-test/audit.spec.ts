import { expect, test } from '@playwright/test';
import { audit } from './audit';

const page_ = (body: string) => `<!doctype html><html><body style="margin:0;background:#fff;font:14px sans-serif">${body}</body></html>`;

const defects: { key: 'overflow' | 'clipped' | 'overlap' | 'small' | 'contrast' | 'notMono' | 'unnamed'; html: string }[] = [
  { key: 'contrast', html: '<div style="color:#999">看不清的字</div>' },
  { key: 'contrast', html: '<svg width="24" height="24"><path d="M4 12h16" stroke="#ddd"/></svg>' },
  { key: 'overflow', html: '<div style="width:600px;white-space:nowrap">一行非常非常非常非常非常非常非常非常非常非常非常非常长的字</div>' },
  { key: 'clipped', html: '<div style="width:40px;overflow:hidden;white-space:nowrap">被截断的文字</div>' },
  { key: 'overlap', html: '<div style="position:relative"><div>第一行文字</div><div style="position:absolute;top:0;left:0">压在上面</div></div>' },
  { key: 'small', html: '<button aria-label="小" style="width:30px;height:30px;padding:0">小</button>' },
  { key: 'notMono', html: '<div>降到 ¥2,000 时提醒</div>' },
  { key: 'notMono', html: '<div>下跌 12.4%</div>' },
  { key: 'unnamed', html: '<button style="width:48px;height:48px"></button>' },
];

test.use({ viewport: { width: 320, height: 568 } });

for (const { key, html } of defects) {
  test(`the audit reports ${key}: ${html.slice(0, 30)}`, async ({ page }) => {
    await page.setContent(page_(html));
    expect((await audit(page))[key]).not.toEqual([]);
  });
}

test('the audit accepts a clean page', async ({ page }) => {
  await page.setContent(page_('<div style="color:#222">清楚的字 <span style="font-family:JetBrains Mono">¥2,000</span></div><button style="width:60px;height:48px">好</button>'));
  const r = await audit(page);
  for (const key of ['overflow', 'clipped', 'overlap', 'small', 'contrast', 'notMono', 'unnamed'] as const) expect(r[key]).toEqual([]);
});
