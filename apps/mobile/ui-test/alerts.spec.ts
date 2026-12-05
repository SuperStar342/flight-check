// M4-3：提醒列表与详情（E1–E8）、本机通知（E9，推送方案甲）、通知权限各状态（A3、B7、C16、D8、E6、F6、F8）、
// 通知设置（F7、F9）、改条件（D19、C9）、离线缓存（B6、D7、E5）。接口全部模拟。
import { expect, test, type Page, type Route } from '@playwright/test';
import { audit } from './audit';

const API = 'https://api.flightcheck.invalid';
const TOKEN = 'T'.repeat(43);
const HOUR = 3_600_000;
const NOW = Date.now();
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();

const airport = (iata: string, city: string, utcOffsetMinutes: number) => ({
  iata, name: `${city}机场`, city, country: 'XX', countryName: '某国', timeZone: 'Asia/Shanghai', utcOffsetMinutes, draft: true,
});
const PEK = airport('PEK', '北京', 480);
const ICN = airport('ICN', '首尔', 540);

const monitor = (over: Record<string, unknown> = {}) => ({
  id: 'm-1',
  status: 'active',
  endReason: null,
  query: { origin: 'PEK', destination: 'ICN', departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, currency: 'CNY' },
  origin: PEK,
  destination: ICN,
  condition: { type: 'target', targetMinor: 140000 },
  expiresAt: '2027-01-19T16:00:00.000Z',
  createdAt: iso(30 * HOUR),
  endedAt: null,
  startPriceMinor: 152000,
  price: { amountMinor: 145000, priceTime: iso(10 * 60_000), checkedAt: iso(10 * 60_000), previousMinor: 138000, previousTime: iso(6 * HOUR) },
  health: { state: 'ok', failures: 0, lastCheckedAt: iso(10 * 60_000), nextCheckAt: new Date(NOW + 5 * HOUR).toISOString() },
  otherCurrency: null,
  source: { name: '示例数据源', kind: 'live', staleAfterMs: 9 * HOUR },
  alerting: { version: 1, metOnEdit: false, last: { priceMinor: 138000, at: iso(2 * HOUR) } },
  ...over,
});
const detail = (m: ReturnType<typeof monitor>, suppressed: unknown[] = []) => ({
  monitor: m,
  offers: null,
  history: [
    { priceTime: iso(12 * HOUR), amountMinor: 152000 },
    { priceTime: iso(2 * HOUR), amountMinor: 138000 },
  ],
  stats: null,
  summary: null,
  suppressed,
});

const alert = (over: Record<string, unknown> = {}) => ({
  id: '00000000-0000-4000-8000-000000000001',
  type: 'price',
  monitorId: 'm-1',
  route: { origin: PEK, destination: ICN, departDate: '2027-01-20' },
  condition: { type: 'target', targetMinor: 140000, dropPercent: null },
  status: 'done',
  priceMinor: 138000,
  deliveredPriceMinor: 138000,
  currency: 'CNY',
  startPriceMinor: 152000,
  merged: 0,
  suppressed: 0,
  source: '示例数据源',
  createdAt: iso(2 * HOUR),
  settledAt: iso(2 * HOUR),
  readAt: null,
  delivery: { status: 'sent', sentAt: iso(2 * HOUR), delayed: false },
  ...over,
});
const alerts = (...list: ReturnType<typeof alert>[]) => ({ status: 200, json: { alerts: list, unread: list.filter((a) => a.readAt === null && a.status !== 'held').length } });
const monitors = (...list: unknown[]) => ({ status: 200, json: { monitors: list, counts: { open: list.length, ended: 0 }, max: 10 } });

interface Call { method: string; path: string; body: unknown }
type Reply = { status: number; json: unknown } | 'abort' | 'hang' | undefined;

/** Unanswered paths get a harmless default, so each test only says what it cares about. */
async function mockApi(page: Page, reply: (c: Call) => Reply): Promise<Call[]> {
  const calls: Call[] = [];
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const call = { method: request.method(), path: new URL(request.url()).pathname, body: request.postDataJSON() as unknown };
    calls.push(call);
    let r: Reply = call.path === '/v1/me' ? { status: 200, json: { accountId: 'a-1', kind: 'anonymous' } } : reply(call);
    if (r === undefined) {
      if (call.path === '/v1/alerts') r = alerts();
      else if (call.path === '/v1/monitors') r = monitors();
      else if (call.path === '/v1/devices/current' || call.method === 'POST') r = { status: 204, json: undefined };
      else if (call.path === '/v1/settings') r = { status: 200, json: { notify: { price: true, available: true, expiring: true, outage: true } } };
      else r = 'abort';
    }
    if (r === 'hang') return;
    if (r === 'abort') return route.abort('internetdisconnected');
    if (r.json === undefined) return route.fulfill({ status: r.status, headers: cors });
    return route.fulfill({ status: r.status, headers: cors, json: r.json });
  });
  return calls;
}

const ready = (page: Page, notifications?: 'granted' | 'denied' | 'undetermined', extra: Record<string, string> = {}) =>
  page.addInitScript(
    ({ token, notifications, extra }) => {
      if (sessionStorage.getItem('seeded')) return; // keep what the app saved across reloads
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('onboarding.done', '1');
      localStorage.setItem('install.marker', '1');
      localStorage.setItem('session.token', token);
      if (notifications) localStorage.setItem('dev.notifications', notifications);
      for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
    },
    { token: TOKEN, notifications, extra },
  );

const visible = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true }).first();
const shown = (page: Page) => page.evaluate(() => (window as unknown as { __notifications?: { title: string; body: string; alertId: string | null }[] }).__notifications ?? []);

test.use({ viewport: { width: 390, height: 844 } });

test('lists alerts by day with unread marks, a badge and the merged row that explains itself (E1, E8)', async ({ page }) => {
  const recent = alert({ suppressed: 2 });
  const older = alert({ id: '00000000-0000-4000-8000-000000000002', createdAt: iso(50 * HOUR), settledAt: iso(50 * HOUR), delivery: { status: 'sent', sentAt: iso(50 * HOUR), delayed: false }, readAt: iso(40 * HOUR), type: 'expiring', priceMinor: null, deliveredPriceMinor: null });
  await mockApi(page, (c) => {
    if (c.path === '/v1/alerts') return alerts(recent, older);
    if (c.path === '/v1/monitors/m-1')
      return { status: 200, json: detail(monitor(), [{ reason: 'not_rearmed', priceMinor: 137500, at: iso(HOUR) }, { reason: 'not_rearmed', priceMinor: 136000, at: iso(1.5 * HOUR) }]) };
    return undefined;
  });
  await ready(page);
  await page.goto('/alerts');
  await expect(page.getByRole('tab', { name: '提醒，1 条未读' })).toBeVisible();
  await expect(visible(page, '今天')).toBeVisible();
  await expect(visible(page, '达到目标价')).toBeVisible();
  await expect(visible(page, '未读')).toBeVisible();
  await expect(visible(page, '¥1,380')).toBeVisible();
  await expect(visible(page, /监测将在 1月20日周三 00:00 到期/)).toBeVisible();
  await page.getByRole('button', { name: /已合并 2 次相近变动/ }).click();
  await expect(visible(page, '为什么没有再提醒')).toBeVisible();
  await expect(visible(page, '比上次提醒低 0.4%，视为持平')).toBeVisible();
  await expect(visible(page, '只低 1.4%，未达到再低 3% 的要求')).toBeVisible();
  await page.getByRole('button', { name: '知道了' }).click();
  await expect(visible(page, '为什么没有再提醒')).toBeHidden();
});

test('opening an alert marks it read and says the price moved since (E7, A-10, A-11)', async ({ page }) => {
  const a = alert();
  const calls = await mockApi(page, (c) => {
    if (c.path === '/v1/alerts') return alerts(a);
    if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(monitor()) };
    return undefined;
  });
  await ready(page);
  await page.goto('/alerts');
  await visible(page, '达到目标价').click();
  await expect(visible(page, '提醒后价格又变了')).toBeVisible();
  await expect(visible(page, '提醒时 ¥1,380，现在 ¥1,450，已高于目标价。')).toBeVisible();
  await expect(visible(page, '现在的价格')).toBeVisible();
  await expect.poll(() => calls.some((c) => c.method === 'POST' && c.path === `/v1/alerts/${a.id}/read`)).toBe(true);
  await page.getByRole('button', { name: '查看航线详情' }).click();
  await expect(page).toHaveURL(/\/monitor\/m-1$/);
});

test('empty, failing, slow and offline states (E2–E5)', async ({ page }) => {
  let mode: 'empty' | 'fail' | 'list' | 'offline' = 'empty';
  await mockApi(page, (c) => {
    if (c.path !== '/v1/alerts') return undefined;
    if (mode === 'fail') return { status: 503, json: { error: { code: 'unavailable' } } };
    if (mode === 'offline') return 'abort';
    return mode === 'list' ? alerts(alert()) : alerts();
  });
  await ready(page);
  await page.goto('/alerts');
  await expect(visible(page, '还没有提醒')).toBeVisible();
  mode = 'fail';
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('cache.')) localStorage.removeItem(k);
  });
  await page.reload();
  await expect(visible(page, '提醒没有加载出来')).toBeVisible({ timeout: 20_000 });
  await expect(visible(page, /错误编号 AL-503/)).toBeVisible();
  mode = 'list';
  await page.getByRole('button', { name: '重试' }).click();
  await expect(visible(page, '达到目标价')).toBeVisible();
  // The list just loaded is kept; without a connection it is still shown, with when it was saved.
  mode = 'offline';
  await page.reload();
  await expect(visible(page, '没有网络连接')).toBeVisible({ timeout: 20_000 });
  await expect(visible(page, /显示的是.*前的提醒/)).toBeVisible();
  await expect(visible(page, '达到目标价')).toBeVisible();
});

test('without notifications every screen says so and points to system settings (B7, D8, E6, F6, F8, C16)', async ({ page }) => {
  await mockApi(page, (c) => {
    if (c.path === '/v1/monitors') return monitors(monitor());
    if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(monitor()) };
    return undefined;
  });
  await ready(page, 'denied');
  await page.goto('/');
  await expect(visible(page, '收不到价格提醒')).toBeVisible();
  await page.getByRole('button', { name: '去系统设置开启' }).click();
  expect(await page.evaluate(() => (window as unknown as { __openedSettings?: number }).__openedSettings)).toBe(1);
  // B7 can be closed and stays closed for a week.
  await page.getByRole('button', { name: '关闭' }).click();
  await expect(visible(page, '收不到价格提醒')).toBeHidden();
  await page.reload();
  await visible(page, '¥1,450').waitFor();
  await expect(visible(page, '收不到价格提醒')).toBeHidden();
  await page.goto('/monitor/m-1');
  await expect(visible(page, '系统通知已关闭，达到条件时只会记录在「提醒」页。')).toBeVisible();
  await page.goto('/alerts');
  await expect(visible(page, '提醒只会出现在这一页，不会弹出。')).toBeVisible();
  await page.goto('/settings');
  await expect(visible(page, '系统通知已关闭，需要在系统设置里开启。')).toBeVisible();
  await expect(visible(page, '系统已关闭')).toBeVisible();
  await page.getByRole('button', { name: /^通知/ }).click();
  await expect(visible(page, '下面的选项会保留，开启系统通知后才生效。')).toBeVisible();
  await expect(page.getByRole('switch', { name: '价格达到条件' })).toBeChecked();
  await page.goto('/created/m-1');
  await expect(visible(page, '现在收不到价格提醒')).toBeVisible();
});

test('notification types save to the account, roll back on failure, and quiet hours go to the device (F7, F9, T-04)', async ({ page }) => {
  let fail = false;
  const calls = await mockApi(page, (c) => {
    if (c.path === '/v1/settings' && c.method === 'PUT') return fail ? { status: 503, json: { error: { code: 'unavailable' } } } : { status: 200, json: c.body };
    return undefined;
  });
  await ready(page, 'granted');
  await page.goto('/notifications');
  const outage = page.getByRole('switch', { name: '连续抓取失败' });
  await outage.click();
  await expect(outage).not.toBeChecked();
  await expect.poll(() => calls.find((c) => c.method === 'PUT' && c.path === '/v1/settings')?.body).toEqual({ notify: { price: true, available: true, expiring: true, outage: false } });
  fail = true;
  const expiring = page.getByRole('switch', { name: '监测即将到期' });
  await expiring.click();
  await expect(visible(page, '没有保存成功')).toBeVisible();
  await expect(expiring).toBeChecked();
  fail = false;
  await page.getByRole('button', { name: '重试' }).click();
  await expect(expiring).not.toBeChecked();
  await expect(visible(page, '没有保存成功')).toBeHidden();

  await page.getByRole('button', { name: /时段/ }).click();
  await page.getByRole('radiogroup', { name: '开始' }).getByRole('radio', { name: '23:00' }).click();
  await page.getByRole('radiogroup', { name: '结束' }).getByRole('radio', { name: '07:00' }).click();
  await page.getByRole('button', { name: '保存' }).click();
  await expect(visible(page, '23:00–07:00')).toBeVisible();
  await expect
    .poll(() => (calls.filter((c) => c.path === '/v1/devices/current').at(-1)?.body as { quiet?: unknown } | undefined)?.quiet)
    .toEqual({ startMinute: 1380, endMinute: 420 });
  const device = calls.filter((c) => c.path === '/v1/devices/current').at(-1)?.body as { notifications: string; push: { provider: string } | null };
  expect(device.notifications).toBe('granted');
  expect(device.push?.provider).toBe('local');
});

test('changes the condition from the detail with the drop price worked out (D19, A-13)', async ({ page }) => {
  let m = monitor();
  const calls = await mockApi(page, (c) => {
    if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(m) };
    if (c.path === '/v1/monitors/m-1/condition') {
      m = monitor({ condition: (c.body as { condition: unknown }).condition });
      return { status: 200, json: { monitor: m } };
    }
    return undefined;
  });
  await ready(page);
  await page.goto('/monitor/m-1');
  await page.getByRole('button', { name: /提醒条件/ }).click();
  await page.getByRole('radio', { name: '跌幅' }).click();
  await page.getByLabel('相对监测起始价下跌').fill('10');
  await expect(visible(page, '起始价 ¥1,520，降到 ¥1,368 或更低时提醒。1% 以内视为持平。')).toBeVisible();
  await page.getByLabel('相对监测起始价下跌').fill('90');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(visible(page, '跌幅需在 1% 到 50% 之间')).toBeVisible();
  await page.getByLabel('相对监测起始价下跌').fill('10');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(visible(page, '已改为新条件，之后按新条件提醒')).toBeVisible();
  expect(calls.find((c) => c.path === '/v1/monitors/m-1/condition')?.body).toEqual({ condition: { type: 'drop', dropPercent: 10 } });
  await expect(visible(page, '跌幅达 10% 时提醒')).toBeVisible();
});

test('a duplicate offers to switch the existing monitor to the new condition (C9)', async ({ page }) => {
  const calls = await mockApi(page, (c) => {
    if (c.path === '/v1/monitors' && c.method === 'POST') return { status: 409, json: { error: { code: 'monitor_duplicate', monitorId: 'm-1' } } };
    if (c.path === '/v1/monitors') return monitors(monitor());
    if (c.path === '/v1/monitors/m-1/condition') return { status: 200, json: { monitor: monitor({ condition: { type: 'any' } }) } };
    if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(monitor({ condition: { type: 'any' } })) };
    return undefined;
  });
  await ready(page, undefined, {
    'monitor.draft': JSON.stringify({ trip: 'oneway', from: PEK, to: ICN, departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, condition: 'any', target: '', drop: '', submitKey: null, prefilled: true }),
  });
  await page.goto('/create');
  await page.getByRole('button', { name: '开始监测' }).click();
  await expect(visible(page, '已有相同的监测')).toBeVisible();
  await page.getByRole('button', { name: '改为 任何变动 时提醒' }).click();
  await expect(page).toHaveURL(/\/monitor\/m-1$/);
  expect(calls.find((c) => c.path === '/v1/monitors/m-1/condition')?.body).toEqual({ condition: { type: 'any' } });
});

test('a target below half the start price is refused with the lowest allowed, in D19 and C9 (P-TARGET-MIN)', async ({ page }) => {
  const calls = await mockApi(page, (c) => {
    if (c.path === '/v1/monitors' && c.method === 'POST') return { status: 409, json: { error: { code: 'monitor_duplicate', monitorId: 'm-1' } } };
    if (c.path === '/v1/monitors') return monitors(monitor());
    if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(monitor()) };
    if (c.path === '/v1/monitors/m-1/condition') return { status: 200, json: { monitor: monitor({ condition: { type: 'target', targetMinor: 76000 } }) } };
    return undefined;
  });
  await ready(page, undefined, {
    'monitor.draft': JSON.stringify({ trip: 'oneway', from: PEK, to: ICN, departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, condition: 'target', target: '700', drop: '', submitKey: null, prefilled: true }),
  });
  // C9: the existing monitor started at ¥1,520, so ¥700 cannot be offered.
  await page.goto('/create');
  await page.getByRole('button', { name: '开始监测' }).click();
  await expect(visible(page, '目标价不能低于 ¥760（起始价的 50%）')).toBeVisible();
  await expect(page.getByRole('button', { name: /^改为/ })).toHaveCount(0);
  // D19: the same floor on save; exactly half is allowed.
  await page.goto('/monitor/m-1');
  await page.getByRole('button', { name: /提醒条件/ }).click();
  await page.getByLabel('目标价（每位成人，含税）').fill('759');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(visible(page, '目标价不能低于 ¥760（起始价的 50%）')).toBeVisible();
  expect(calls.some((c) => c.path === '/v1/monitors/m-1/condition')).toBe(false);
  await page.getByLabel('目标价（每位成人，含税）').fill('760');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(visible(page, '已改为新条件，之后按新条件提醒')).toBeVisible();
  expect(calls.find((c) => c.path === '/v1/monitors/m-1/condition')?.body).toEqual({ condition: { type: 'target', targetMinor: 76000 } });
});

test('onboarding asks for notifications after explaining them, then reports the answer (A3, A-09)', async ({ page }) => {
  const calls = await mockApi(page, (c) => (c.path === '/v1/sessions/anonymous' ? { status: 201, json: { token: TOKEN, accountId: 'a-1', kind: 'anonymous' } } : undefined));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('dev.notifications', 'undetermined');
    localStorage.setItem('dev.notifications.answer', 'granted');
  });
  await page.goto('/');
  await page.getByRole('button', { name: '下一步' }).click();
  await page.getByRole('button', { name: '知道了' }).click();
  await expect(visible(page, '达到条件时通知你')).toBeVisible();
  await expect(visible(page, /22:00–08:00 默认静音/)).toBeVisible();
  expect(calls).toEqual([]); // U-05: nothing has left the phone yet
  await page.getByRole('button', { name: '开启通知' }).click();
  await expect(page.getByRole('tab', { name: '监测' })).toBeVisible();
  await expect.poll(() => (calls.find((c) => c.path === '/v1/devices/current')?.body as { notifications?: string } | undefined)?.notifications).toBe('granted');
});

test('shows each sent alert once as a notification, and merges what quiet hours released (E9, DS-04)', async ({ page }) => {
  const target = alert();
  const q1 = alert({ id: '00000000-0000-4000-8000-000000000003', monitorId: 'm-2', delivery: { status: 'sent', sentAt: iso(60_000), delayed: true } });
  const q2 = alert({ id: '00000000-0000-4000-8000-000000000004', monitorId: 'm-3', delivery: { status: 'sent', sentAt: iso(60_000), delayed: true } });
  const old = alert({ id: '00000000-0000-4000-8000-000000000005', delivery: { status: 'sent', sentAt: iso(8 * HOUR), delayed: false } });
  const inapp = alert({ id: '00000000-0000-4000-8000-000000000006', delivery: { status: 'inapp', sentAt: null, delayed: false } });
  let list = alerts(target);
  await mockApi(page, (c) => (c.path === '/v1/alerts' ? list : undefined));
  await ready(page, 'granted');
  await page.goto('/');
  await expect.poll(async () => (await shown(page)).length).toBe(1);
  expect((await shown(page))[0]).toEqual({ title: '北京 → 首尔 降到 ¥1,380', body: expect.stringContaining('低于目标价 ¥1,400') as unknown, alertId: target.id });
  list = alerts(q1, q2, old, inapp, target);
  await page.getByRole('tab', { name: /提醒/ }).click();
  await expect.poll(async () => (await shown(page)).length).toBe(2);
  expect((await shown(page))[1]).toMatchObject({ title: '静音期间有 2 条监测达到条件', alertId: null });
});

test('with an Expo push token the phone registers it and leaves showing alerts to the server push (乙, A-10)', async ({ page }) => {
  const token = 'ExponentPushToken[ui-test-token-0001]';
  const calls = await mockApi(page, (c) => (c.path === '/v1/alerts' ? alerts(alert()) : undefined));
  await ready(page, 'granted', { 'dev.pushToken': token });
  await page.goto('/');
  await expect
    .poll(() => (calls.filter((c) => c.path === '/v1/devices/current').at(-1)?.body as { push?: unknown } | undefined)?.push)
    .toEqual({ provider: 'expo', token });
  await expect(page.getByRole('tab', { name: '提醒，1 条未读' })).toBeVisible();
  await page.getByRole('tab', { name: /提醒/ }).click();
  await expect(visible(page, '达到目标价')).toBeVisible();
  expect(await shown(page)).toEqual([]);
});

test('a new alert refreshes the open detail, so it does not keep showing the old price (device walk-through)', async ({ page }) => {
  await page.clock.install();
  let m = monitor();
  let list = alerts();
  await mockApi(page, (c) => (c.path === '/v1/alerts' ? list : c.path === '/v1/monitors/m-1' ? { status: 200, json: detail(m) } : c.path === '/v1/monitors' ? monitors(m) : undefined));
  await ready(page, 'granted');
  await page.goto('/monitor/m-1');
  await expect(visible(page, '¥1,450')).toBeVisible();
  m = monitor({ price: { amountMinor: 136000, priceTime: iso(0), checkedAt: iso(0), previousMinor: 145000, previousTime: iso(10 * 60_000) } });
  list = alerts(alert({ priceMinor: 136000, deliveredPriceMinor: 136000, delivery: { status: 'sent', sentAt: iso(0), delayed: false } }));
  await page.clock.fastForward(61_000); // the next alerts poll
  await expect(visible(page, '¥1,360')).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`M4 screens pass the visual checks in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await mockApi(page, (c) => {
      if (c.path === '/v1/alerts') return alerts(alert({ suppressed: 1 }), alert({ id: '00000000-0000-4000-8000-000000000007', status: 'cancelled', deliveredPriceMinor: null, readAt: iso(HOUR) }));
      if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(monitor(), [{ reason: 'cooldown', priceMinor: 137000, at: iso(HOUR) }]) };
      return undefined;
    });
    await ready(page, 'denied');
    const check = async (label: string) => {
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        const r = await audit(page);
        for (const key of ['overflow', 'clipped', 'overlap', 'small', 'contrast', 'notMono', 'unnamed'] as const) {
          expect.soft(r[key], `${label} ${scheme} ${width} ${key}`).toEqual([]);
        }
      }
    };
    await page.goto('/alerts');
    await visible(page, '达到目标价').waitFor();
    await check('E1 E6');
    await page.getByRole('button', { name: /已合并 1 次相近变动/ }).click();
    await visible(page, '距上次提醒不足 24 小时').waitFor();
    await check('E8');
    await page.goto(`/alert/${alert().id}`);
    await visible(page, '现在的价格').waitFor();
    await check('E7');
    await page.goto('/notifications');
    await page.getByRole('switch', { name: '价格达到条件' }).waitFor();
    await check('F7 F8');
    await page.goto('/monitor/m-1');
    await page.getByRole('button', { name: /提醒条件/ }).click();
    await visible(page, '重复提醒会合并').waitFor();
    await check('D19');
  });
}
