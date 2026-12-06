import { expect, test, type Page, type Route } from '@playwright/test';
import { audit } from './audit';

const API = 'https://api.flightcheck.invalid';
const TOKEN = 'T'.repeat(43);

interface Call {
  method: string;
  path: string;
  auth: string | undefined;
  body: unknown;
}

type Reply = { status: number; json: unknown } | 'abort';

async function mockApi(page: Page, reply: (call: Call, n: number) => Reply): Promise<Call[] & { versionAsks: number }> {
  const calls = Object.assign([] as Call[], { versionAsks: 0 });
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    // M2 起首页会取监测列表；这些 M1 用例只关心账号与会话，统一回空列表，不计入调用记录。
    if (new URL(request.url()).pathname === '/v1/monitors') {
      return route.fulfill({ status: 200, headers: cors, json: { monitors: [], counts: { open: 0, ended: 0 }, max: 10 } });
    }
    // M4 起 App 会取提醒、登记本机通知状态；同样回空，不计入调用记录。
    if (new URL(request.url()).pathname === '/v1/alerts') return route.fulfill({ status: 200, headers: cors, json: { alerts: [], unread: 0 } });
    // V-01：看过隐私告知后启动时问一次版本，单独计数（TC-28 要求告知之前一次都没有）。
    if (new URL(request.url()).pathname === '/v1/version') {
      calls.versionAsks += 1;
      return route.fulfill({ status: 200, headers: cors, json: { status: 'ok' } });
    }
    if (new URL(request.url()).pathname === '/v1/devices/current') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-methods': '*' } });
    const call = { method: request.method(), path: new URL(request.url()).pathname, auth: request.headers().authorization, body: request.postDataJSON() as unknown };
    calls.push(call);
    const r = reply(call, calls.length);
    if (r === 'abort') return route.abort('internetdisconnected');
    return route.fulfill({ status: r.status, headers: cors, json: r.json });
  });
  return calls;
}

const created: Reply = { status: 201, json: { token: TOKEN, accountId: 'a-1', kind: 'anonymous' } };
const known: Reply = { status: 200, json: { accountId: 'a-1', kind: 'anonymous' } };
const error = (status: number, code: string): Reply => ({ status, json: { error: { code } } });

const onboarded = (page: Page, token?: string) =>
  page.addInitScript((value) => {
    localStorage.setItem('onboarding.done', '1');
    if (value && !sessionStorage.getItem('seeded')) {
      localStorage.setItem('install.marker', '1');
      localStorage.setItem('session.token', value);
      sessionStorage.setItem('seeded', '1');
    }
  }, token);

test.use({ viewport: { width: 390, height: 844 } });

test('nothing leaves the device before the privacy notice (TC-28)', async ({ page }) => {
  const calls = await mockApi(page, () => created);
  const other: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://127.0.0.1:8090') && !r.url().startsWith('data:')) other.push(r.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '记下航线，替你看着价格' })).toBeVisible();
  const privacy = page.getByRole('link', { name: '继续即表示你已阅读《隐私政策》' });
  await expect(privacy).toBeInViewport();
  await page.waitForTimeout(800);
  expect(calls).toHaveLength(0);
  expect(calls.versionAsks).toBe(0);
  expect(other).toEqual([]);
  await privacy.click();
  await expect(page.getByText('这是草稿')).toBeVisible();
  expect(calls).toHaveLength(0);
  expect(calls.versionAsks).toBe(0);
  await page.getByRole('button', { name: '关闭' }).click();
  await page.getByRole('button', { name: '跳过' }).click();
  await expect(page.getByText('还没有监测')).toBeVisible();
  expect(calls).toHaveLength(1);
});

test('onboarding can be read step by step and is shown once', async ({ page }) => {
  await mockApi(page, (c) => (c.path === '/v1/me' ? known : created));
  await page.goto('/');
  await page.getByRole('button', { name: '下一步' }).click();
  await expect(page.getByRole('heading', { name: '价格从哪来，先说清楚' })).toBeVisible();
  await page.getByRole('button', { name: '返回' }).click();
  await expect(page.getByRole('heading', { name: '记下航线，替你看着价格' })).toBeVisible();
  await page.getByRole('button', { name: '下一步' }).click();
  await page.getByRole('button', { name: '知道了' }).click();
  await expect(page.getByText('还没有监测')).toBeVisible();
  await page.reload();
  await expect(page.getByText('还没有监测')).toBeVisible();
  await expect(page.getByText('记下航线，替你看着价格')).toHaveCount(0);
});

test('deep links cannot skip onboarding', async ({ page }) => {
  const calls = await mockApi(page, () => created);
  for (const path of ['/settings', '/alerts', '/appearance']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: '记下航线，替你看着价格' })).toBeVisible();
  }
  expect(calls).toHaveLength(0);
});

test('creates one anonymous account with only the declared fields', async ({ page }) => {
  await onboarded(page);
  const calls = await mockApi(page, () => created);
  await page.goto('/');
  await expect(page.getByText('还没有监测')).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ method: 'POST', path: '/v1/sessions/anonymous', auth: undefined });
  expect(Object.keys(calls[0]?.body as object).sort()).toEqual(['appVersion', 'locale', 'platform', 'timezone']);
  expect(calls[0]?.body).toMatchObject({ platform: 'web', timezone: 'Asia/Shanghai', locale: 'zh-CN' });
});

test('reuses the saved session', async ({ page }) => {
  await onboarded(page, TOKEN);
  const calls = await mockApi(page, () => known);
  await page.goto('/');
  await expect(page.getByText('还没有监测')).toBeVisible();
  expect(calls.map((c) => [c.path, c.auth])).toEqual([['/v1/me', `Bearer ${TOKEN}`]]);
});

test('starts over only when the server says the session has ended', async ({ page }) => {
  await onboarded(page, 'O'.repeat(43));
  const calls = await mockApi(page, (c) => (c.path === '/v1/me' ? error(401, 'session_ended') : created));
  await page.goto('/');
  await expect(page.getByText('还没有监测')).toBeVisible();
  expect(calls.map((c) => c.path)).toEqual(['/v1/me', '/v1/sessions/anonymous']);
  expect(await page.evaluate(() => localStorage.getItem('session.token'))).toBe(TOKEN);
});

test('keeps the token when the server does not recognise it', async ({ page }) => {
  await onboarded(page, TOKEN);
  const calls = await mockApi(page, () => error(401, 'session_unknown'));
  await page.goto('/');
  await expect(page.getByText('错误编号 HM-401')).toBeVisible({ timeout: 10_000 });
  expect(calls.every((c) => c.path === '/v1/me')).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('session.token'))).toBe(TOKEN);
});

test('shows loading, then an error with a number, and recovers on retry', async ({ page }) => {
  await onboarded(page);
  let healthy = false;
  await mockApi(page, () => (healthy ? created : error(503, 'unavailable')));
  await page.goto('/');
  await expect(page.getByText('正在加载监测…')).toBeVisible();
  await expect(page.getByText('错误编号 HM-503')).toBeVisible({ timeout: 10_000 });
  healthy = true;
  await page.getByRole('button', { name: '重新加载' }).click();
  await expect(page.getByText('还没有监测')).toBeVisible();
});

test('reports a lost connection', async ({ page }) => {
  await onboarded(page);
  await mockApi(page, () => 'abort');
  await page.goto('/');
  await expect(page.getByText('错误编号 HM-NET')).toBeVisible({ timeout: 10_000 });
});

test('tabs, appearance and theme persistence', async ({ page }) => {
  await onboarded(page, TOKEN);
  await mockApi(page, () => known);
  await page.goto('/');
  await page.getByRole('tab', { name: '提醒' }).click();
  await expect(page.getByText('还没有提醒')).toBeVisible();
  await expect(page.getByRole('tab', { name: '提醒' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: '查看监测' }).click();
  await expect(page.getByText('还没有监测')).toBeVisible();
  await page.getByRole('tab', { name: '设置' }).click();
  await page.getByRole('button', { name: /外观/ }).click();
  await page.getByRole('radio', { name: '深色' }).click();
  const bg = () =>
    page.evaluate(() => {
      const el = document.querySelector('[role="radiogroup"]');
      return el ? getComputedStyle(el).backgroundColor : null;
    });
  await expect.poll(bg).toBe('rgb(18, 26, 43)');
  await page.reload();
  await expect.poll(bg).toBe('rgb(18, 26, 43)');
  await page.getByRole('radio', { name: '跟随系统' }).click();
  await expect.poll(bg).toBe('rgb(255, 255, 255)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(bg).toBe('rgb(18, 26, 43)');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`every M1 screen passes the visual checks in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    let state: Reply = known;
    await mockApi(page, () => state);
    const check = async (label: string) => {
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        const r = await audit(page);
        for (const key of ['overflow', 'clipped', 'overlap', 'small', 'contrast', 'notMono', 'unnamed'] as const) {
          expect.soft(r[key], `${label} ${scheme} ${width} ${key}`).toEqual([]);
        }
      }
    };
    await page.goto('/');
    await page.getByRole('button', { name: '下一步' }).waitFor();
    await check('A1');
    await page.getByRole('button', { name: '下一步' }).click();
    await page.getByRole('button', { name: '知道了' }).waitFor();
    await check('A2');
    await page.goto('/privacy');
    await page.getByText('这是草稿').waitFor();
    await check('privacy');
    await page.evaluate((token) => {
      localStorage.setItem('onboarding.done', '1');
      localStorage.setItem('install.marker', '1');
      localStorage.setItem('session.token', token);
    }, TOKEN);
    await page.goto('/');
    await page.getByText('还没有监测').waitFor();
    await check('B3');
    await page.goto('/alerts');
    await page.getByText('还没有提醒').waitFor();
    await check('E3');
    await page.goto('/settings');
    await page.getByRole('button', { name: /外观/ }).waitFor();
    await check('settings');
    await page.goto('/appearance');
    await page.getByRole('radio', { name: '深色' }).waitFor();
    await check('appearance');
    state = error(503, 'unavailable');
    await page.goto('/');
    await page.getByText('正在加载监测…').waitFor();
    await check('B2');
    await page.getByText('错误编号 HM-503').waitFor({ timeout: 10_000 });
    await check('B4');
  });
}
