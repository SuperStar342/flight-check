// G-10 边界：A10 强制升级（V-01 至 V-06）、B1a 与 C1c 数据源停止（F-16）、结束原因的标签与 D12 横幅、合并的停止通知（F-15）。接口全部模拟。
import { expect, test, type Page, type Route } from '@playwright/test';
import { audit } from './audit';

const API = 'https://api.flightcheck.invalid';
const TOKEN = 'T'.repeat(43);
const HOUR = 3_600_000;
const NOW = Date.now();
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const STORE = 'https://play.google.com/store/apps/details?id=example.flightcheck';

const airport = (iata: string, city: string, utcOffsetMinutes: number) => ({
  iata, name: `${city}机场`, city, country: 'XX', countryName: '某国', timeZone: 'Asia/Shanghai', utcOffsetMinutes, draft: true,
});
const PEK = airport('PEK', '北京', 480);
const ICN = airport('ICN', '首尔', 540);

const monitor = (over: Record<string, unknown> = {}) => ({
  id: 'm-1',
  status: 'ended',
  endReason: 'source',
  query: { origin: 'PEK', destination: 'ICN', departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, currency: 'CNY' },
  origin: PEK,
  destination: ICN,
  condition: { type: 'target', targetMinor: 140000 },
  expiresAt: '2027-01-19T16:00:00.000Z',
  createdAt: iso(30 * HOUR),
  endedAt: iso(2 * HOUR),
  startPriceMinor: 152000,
  price: { amountMinor: 142100, priceTime: iso(3 * HOUR), checkedAt: iso(3 * HOUR), previousMinor: 152000, previousTime: iso(9 * HOUR) },
  health: { state: 'ok', failures: 0, lastCheckedAt: iso(3 * HOUR), nextCheckAt: null },
  otherCurrency: null,
  source: { name: '示例数据源', kind: 'live', staleAfterMs: 9 * HOUR },
  ...over,
});
const stopped = { state: 'stopped', since: iso(2 * HOUR), name: '示例数据源' };
const list = (source: unknown, ...monitors: ReturnType<typeof monitor>[]) => {
  const open = monitors.filter((m) => m.status !== 'ended').length;
  return { status: 200, json: { monitors, counts: { open, ended: monitors.length - open }, max: 10, source } };
};
const detail = (m: ReturnType<typeof monitor>) => ({
  status: 200,
  json: { monitor: m, offers: null, booking: null, history: [{ priceTime: iso(3 * HOUR), amountMinor: 142100 }], stats: null, summary: { days: 2, checks: 5, alerts: 0 }, suppressed: [] },
});

interface Call { method: string; path: string; headers: Record<string, string> }
type Reply = { status: number; json: unknown } | 'abort' | undefined;

/** Unanswered paths get a harmless default, so each test only says what it cares about. */
async function mockApi(page: Page, reply: (c: Call) => Reply): Promise<Call[]> {
  const calls: Call[] = [];
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const call = { method: request.method(), path: new URL(request.url()).pathname, headers: request.headers() };
    calls.push(call);
    const defaults: Record<string, { status: number; json: unknown }> = {
      '/v1/me': { status: 200, json: { accountId: 'a-1', kind: 'anonymous' } },
      '/v1/version': { status: 200, json: { status: 'ok' } },
      '/v1/alerts': { status: 200, json: { alerts: [], unread: 0 } },
      '/v1/settings': { status: 200, json: { notify: { price: true, available: true, expiring: true, outage: true } } },
      '/v1/devices/current': { status: 200, json: { notifications: 'unknown', push: null, timezone: 'Asia/Shanghai', quiet: null } },
    };
    const r = reply(call) ?? defaults[call.path] ?? 'abort';
    if (r === 'abort') return route.abort('internetdisconnected');
    return route.fulfill({ status: r.status, headers: cors, json: r.json });
  });
  return calls;
}

const ready = (page: Page) =>
  page.addInitScript((token) => {
    localStorage.setItem('onboarding.done', '1');
    localStorage.setItem('install.marker', '1');
    localStorage.setItem('session.token', token);
  }, TOKEN);
const visible = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true }).first();
const clean = async (page: Page, name: string) => {
  const r = await audit(page);
  for (const key of ['overflow', 'clipped', 'overlap', 'small', 'contrast', 'notMono', 'unnamed'] as const) expect.soft(r[key], `${name} ${key}`).toEqual([]);
};

test.use({ viewport: { width: 390, height: 844 } });

test('A10 covers the app once the server says the version is too old, and stays until the app version changes (V-01, V-03, V-06)', async ({ page }) => {
  let tooOld = true;
  const calls = await mockApi(page, (c) =>
    c.path === '/v1/version' && tooOld ? { status: 426, json: { error: { code: 'app_too_old', minVersion: '9.0.0', storeUrl: STORE } } } : c.path === '/v1/monitors' ? list({ state: 'ok', since: null, name: '示例数据源' }) : undefined,
  );
  await ready(page);
  await page.goto('/');
  await expect(visible(page, '需要更新才能继续使用')).toBeVisible();
  await expect(visible(page, '这个版本已停止支持。监测和提醒在服务器上照常进行，更新后即可查看。')).toBeVisible();
  await expect(visible(page, /^当前版本 \d+\.\d+\.\d+，需要 9\.0\.0 或更高$/)).toBeVisible();
  const update = page.getByRole('button', { name: '前往应用商店更新，离开 FlightCheck' });
  await expect(update).toBeVisible();
  await expect(page.getByRole('button', { name: /关闭|返回/ }).filter({ visible: true })).toHaveCount(0);
  // V-01: every request says which app it is.
  expect(calls.find((c) => c.path === '/v1/version')?.headers).toMatchObject({ 'x-app-platform': 'web', 'x-app-version': expect.stringMatching(/^\d+\.\d+\.\d+$/) });
  await clean(page, 'A10');

  // V-03: remembered on the device, even when the server cannot be reached.
  tooOld = false;
  await page.route(`${API}/**`, (route) => route.abort('internetdisconnected'));
  await page.reload();
  await expect(visible(page, '需要更新才能继续使用')).toBeVisible();

  // A new app version clears it and asks again.
  await page.unrouteAll();
  await mockApi(page, (c) => (c.path === '/v1/monitors' ? list({ state: 'ok', since: null, name: '示例数据源' }) : undefined));
  await page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem('version.tooOld') ?? '{}') as Record<string, string>;
    localStorage.setItem('version.tooOld', JSON.stringify({ ...v, appVersion: '0.0.0-old' }));
  });
  await page.reload();
  await expect(visible(page, '还没有监测')).toBeVisible();
  await expect(page.getByText('需要更新才能继续使用').filter({ visible: true })).toHaveCount(0);
});

test('offline with nothing remembered does not block (V-04)', async ({ page }) => {
  await mockApi(page, () => 'abort');
  await ready(page);
  await page.goto('/');
  await expect(visible(page, '监测列表没有加载出来')).toBeVisible();
  await expect(page.getByText('需要更新才能继续使用').filter({ visible: true })).toHaveCount(0);
});

test('a too-old answer to any request opens A10 and is not retried (V-03)', async ({ page }) => {
  const calls = await mockApi(page, (c) =>
    c.path === '/v1/monitors' && c.method === 'GET' ? { status: 426, json: { error: { code: 'app_too_old', minVersion: '9.0.0', storeUrl: STORE } } } : undefined,
  );
  await ready(page);
  await page.goto('/');
  await expect(visible(page, '需要更新才能继续使用')).toBeVisible();
  await page.waitForTimeout(1_500);
  expect(calls.filter((c) => c.path === '/v1/monitors').length).toBe(1);
});

test('B1a: the source stopped; the warning stays, nothing new can be started, ended monitors say why (F-16, M-07)', async ({ page }) => {
  await mockApi(page, (c) =>
    c.path === '/v1/monitors'
      ? list(stopped, monitor(), monitor({ id: 'm-2', destination: ICN, endReason: 'merge' }), monitor({ id: 'm-3', endReason: 'account_deleted' }))
      : undefined,
  );
  await ready(page);
  await page.goto('/');
  await expect(visible(page, '数据源已停止提供价格')).toBeVisible();
  await expect(visible(page, /^示例数据源 在 .+ 停止服务，进行中的监测都已结束。接入新的数据源之前，不能新建监测。$/)).toBeVisible();
  await expect(page.getByRole('button', { name: /关闭提示/ }).filter({ visible: true })).toHaveCount(0);
  await expect(visible(page, '没有进行中的监测')).toBeVisible();
  await expect(page.getByRole('button', { name: '新建监测' })).toBeDisabled();
  await clean(page, 'B1a');

  await page.getByRole('button', { name: '查看已结束 3' }).click();
  await expect(visible(page, '数据源停止')).toBeVisible();
  await expect(visible(page, /数据源停止$/)).toBeVisible();
  await expect(visible(page, '合并未保留')).toBeVisible();
  await expect(visible(page, /合并时结束$/)).toBeVisible();
  await expect(visible(page, '账号已删除')).toBeVisible();
  await expect(visible(page, /删除账号时结束$/)).toBeVisible();
  await expect(page.getByText('数据源已停止提供价格').filter({ visible: true })).toHaveCount(1); // stays on the ended tab too
});

test('C1c: no form while the source is stopped; a refused submit leads there and keeps the draft (F-16, M-08)', async ({ page }) => {
  let source: unknown = stopped;
  await mockApi(page, (c) => (c.path === '/v1/monitors' && c.method === 'GET' ? list(source) : c.path === '/v1/monitors' ? { status: 409, json: { error: { code: 'source_stopped' } } } : undefined));
  await ready(page);
  await page.goto('/create');
  await expect(visible(page, '暂时不能新建监测')).toBeVisible();
  await expect(visible(page, '示例数据源 已停止提供价格，接入新的数据源后才能新建。')).toBeVisible();
  await expect(page.getByRole('button', { name: '开始监测' }).filter({ visible: true })).toHaveCount(0);
  await clean(page, 'C1c');

  // The home list still said ok, but the server refuses: same screen, draft kept.
  source = { state: 'ok', since: null, name: '示例数据源' };
  await page.addInitScript(
    (d) => localStorage.setItem('monitor.draft', d),
    JSON.stringify({ trip: 'oneway', from: PEK, to: ICN, departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, condition: 'any', target: '', drop: '10', submitKey: null, prefilled: true }),
  );
  await page.goto('/create');
  const submit = page.getByRole('button', { name: '开始监测' });
  await expect(submit).toBeVisible();
  await submit.click();
  await expect(visible(page, '暂时不能新建监测')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('monitor.draft'))).toContain('PEK');
});

test('D12 says why it ended: source and merge (F-14, U-02)', async ({ page }) => {
  let m = monitor();
  await mockApi(page, (c) => (c.path === '/v1/monitors/m-1' ? detail(m) : c.path.endsWith('/refresh') ? { status: 409, json: { error: { code: 'monitor_state' } } } : undefined));
  await ready(page);
  await page.goto('/monitor/m-1');
  await expect(visible(page, /^数据源 示例数据源 在 .+ 停止提供价格，监测随之结束。之前的走势和记录仍保留。$/)).toBeVisible();
  m = monitor({ endReason: 'merge' });
  await page.goto('/monitor/m-1');
  await expect(visible(page, /^.+ 登录合并时没有选择保留。不会再抓价和提醒。$/)).toBeVisible();
});

test('one stop notice for several monitors names no route and leads to the ended list (F-15)', async ({ page }) => {
  const notice = {
    id: '00000000-0000-4000-8000-000000000009', type: 'source', monitorId: 'm-1', route: { origin: PEK, destination: ICN, departDate: '2027-01-20' },
    condition: { type: 'target', targetMinor: 140000, dropPercent: null }, status: 'done', priceMinor: null, deliveredPriceMinor: null, currency: null, startPriceMinor: 152000,
    merged: 3, suppressed: 0, source: '示例数据源', createdAt: iso(HOUR), settledAt: iso(HOUR), readAt: null, delivery: { status: 'sent', sentAt: iso(HOUR), delayed: false },
  };
  await mockApi(page, (c) =>
    c.path === '/v1/alerts' ? { status: 200, json: { alerts: [notice], unread: 1 } } : c.path === '/v1/monitors/m-1' ? detail(monitor()) : c.path === '/v1/monitors' ? list(stopped, monitor()) : c.path.endsWith('/read') ? { status: 204, json: null } : undefined,
  );
  await ready(page);
  await page.goto('/alerts');
  await expect(visible(page, '3 个监测已结束，走势和记录仍保留。')).toBeVisible();
  await expect(page.getByText('PEK → ICN').filter({ visible: true })).toHaveCount(0);
  await page.goto(`/alert/${notice.id}`);
  await page.getByRole('button', { name: '查看已结束 3' }).click();
  await expect(visible(page, '数据源停止')).toBeVisible();
});
