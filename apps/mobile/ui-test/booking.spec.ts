// M4-4：去预订 D14、价格已过期 D15、打不开 D16、订好了吗 D17、复制航线信息（J-01 至 J-05、F-08、R-22、R-24）。接口全部模拟。
import { expect, test, type Page, type Route } from '@playwright/test';
import { audit } from './audit';

const API = 'https://api.flightcheck.invalid';
const TOKEN = 'T'.repeat(43);
const HOUR = 3_600_000;
const NOW = Date.now();
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const SOURCE_LINK = 'https://source.example/book?flight=YUN-218';
const PARTNER = { id: 'partner', name: '某平台', url: 'https://partner.example/s?o=PEK&d=ICN&dt=2027-01-20&rt=&c=economy&n=1' };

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
  alerting: { version: 1, metOnEdit: false, last: null },
  bookedPriceMinor: null,
  askBooked: true,
  ...over,
});
const offer = (deepLink: string | null) => ({
  legs: [{ airline: '云岚航空', flightNumber: 'YUN-218', from: 'PEK', to: 'ICN', departLocal: '2027-01-20T10:45', arriveLocal: '14:20', dayOffset: 0, durationMinutes: 155, stops: 0 }],
  amountMinor: 145000, currency: 'CNY', perAdult: true, taxIncluded: true, priceTime: iso(10 * 60_000), expiresAt: null, deepLink,
});
const detail = (m: ReturnType<typeof monitor>, opts: { link?: string | null; places?: unknown[] } = {}) => ({
  monitor: m,
  offers: m.status === 'ended' ? null : { checkedAt: iso(10 * 60_000), list: [offer(opts.link === undefined ? SOURCE_LINK : opts.link)] },
  history: [{ priceTime: iso(12 * HOUR), amountMinor: 152000 }, { priceTime: iso(10 * 60_000), amountMinor: 145000 }],
  stats: null,
  summary: m.status === 'ended' ? { days: 2, checks: 8, alerts: 1 } : null,
  suppressed: [],
  booking: m.status === 'ended' ? null : { destinations: opts.places ?? [PARTNER] },
});

interface Call { method: string; path: string; body: unknown }
type Reply = { status: number; json: unknown } | 'abort' | undefined;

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
      if (call.path === '/v1/alerts') r = { status: 200, json: { alerts: [], unread: 0 } };
      else if (call.path === '/v1/monitors') r = { status: 200, json: { monitors: [monitor()], counts: { open: 1, ended: 0 }, max: 10 } };
      else if (call.path === '/v1/devices/current' || call.method === 'POST') r = { status: 204, json: undefined };
      else r = 'abort';
    }
    if (r === 'abort') return route.abort('internetdisconnected');
    if (r.json === undefined) return route.fulfill({ status: r.status, headers: cors });
    return route.fulfill({ status: r.status, headers: cors, json: r.json });
  });
  return calls;
}

const ready = (page: Page, extra: Record<string, string> = {}) =>
  page.addInitScript(
    ({ token, extra }) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('onboarding.done', '1');
      localStorage.setItem('install.marker', '1');
      localStorage.setItem('session.token', token);
      localStorage.setItem('dev.notifications', 'granted');
      localStorage.setItem('dev.handoff.record', '1');
      for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
    },
    { token: TOKEN, extra },
  );

const visible = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true }).first();
const opened = (page: Page) => page.evaluate(() => (window as unknown as { __opened?: string[] }).__opened ?? []);
const copied = (page: Page) => page.evaluate(() => (window as unknown as { __copied?: string[] }).__copied ?? []);
const posts = (calls: Call[], suffix: string) => calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));

/** The app went to the booking page and came back: what the OS does when the user switches back. */
async function leaveAndReturn(page: Page) {
  for (const state of ['hidden', 'visible'] as const) {
    await page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
      Object.defineProperty(document, 'hidden', { value: s === 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  }
}

test.use({ viewport: { width: 390, height: 844 } });

test('books through the source, then asks once on return and ends the monitor as booked (D14, D17, J-04, M-07)', async ({ page }) => {
  let m = monitor();
  const calls = await mockApi(page, (c) => {
    if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(m) };
    if (c.path === '/v1/monitors/m-1/booked') {
      m = monitor({ status: 'ended', endReason: 'booked', endedAt: iso(0), bookedPriceMinor: (c.body as { paidMinor: number | null }).paidMinor });
      return { status: 200, json: { monitor: m } };
    }
    if (c.path === '/v1/monitors') return { status: 200, json: { monitors: [m], counts: { open: m.status === 'ended' ? 0 : 1, ended: m.status === 'ended' ? 1 : 0 }, max: 10 } };
    return undefined;
  });
  await ready(page);
  await page.goto('/monitor/m-1');
  await page.getByRole('button', { name: '去预订，离开 FlightCheck' }).click();
  const sheet = page.getByRole('dialog', { name: '离开 FlightCheck 去预订' });
  await expect(sheet.getByText('对方价格可能与 ¥1,450 不同')).toBeVisible();
  // R-24: rows that leave the app say so; the other platform shows no price (J-01).
  await expect(sheet.getByRole('button', { name: /^示例数据源，打开这个航班的预订页 · 10 分钟前，离开 FlightCheck$/ })).toBeVisible();
  await expect(sheet.getByRole('button', { name: '某平台，打开其他平台自行查看（不含价格），离开 FlightCheck' })).toBeVisible();
  await sheet.getByRole('button', { name: /^示例数据源/ }).click();
  expect(await opened(page)).toEqual([SOURCE_LINK]);
  await expect(sheet).toBeHidden();

  await leaveAndReturn(page);
  const ask = page.getByRole('dialog', { name: '订好了吗？' });
  await expect(ask).toBeVisible();
  // R-22: the paid price starts empty.
  await expect(ask.getByRole('textbox')).toHaveValue('');
  await ask.getByRole('textbox').fill('abc');
  await ask.getByRole('button', { name: '订好了，结束监测' }).click();
  await expect(ask.getByText('请填写大于 0 的金额，或留空')).toBeVisible();
  expect(posts(calls, '/booked')).toEqual([]);
  await ask.getByRole('textbox').fill('1380');
  await ask.getByRole('button', { name: '订好了，结束监测' }).click();
  await expect(page).toHaveURL(/\/\?tab=ended$|\/$/);
  expect(posts(calls, '/booked').map((c) => c.body)).toEqual([{ paidMinor: 138000 }]);
  // B9: the ended tab is chosen and the card shows the noted price.
  await expect(page.getByRole('radio', { name: '已结束 1' })).toHaveAttribute('aria-checked', 'true');
  await expect(visible(page, '记录的预订价 ¥1,380')).toBeVisible();

  // Asked once per hand-off: coming back again does not ask.
  await leaveAndReturn(page);
  await expect(page.getByRole('dialog', { name: '订好了吗？' })).toBeHidden();
});

test("not yet, don't ask again, failures, and a hand-off older than 24 hours (D17, J-04)", async ({ page }) => {
  let failNever = true;
  const calls = await mockApi(page, (c) => {
    if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(monitor()) };
    if (c.path === '/v1/monitors/m-1/booking-ask') {
      if (failNever) return { status: 503, json: { error: { code: 'internal' } } };
      return { status: 200, json: { monitor: monitor({ askBooked: false }) } };
    }
    return undefined;
  });
  await ready(page, { 'book.pending': JSON.stringify({ monitorId: 'm-1', at: NOW - 25 * HOUR }) });
  await page.goto('/');
  await visible(page, '¥1,450').waitFor();
  await expect(page.getByRole('dialog', { name: '订好了吗？' })).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('book.pending'))).toBeNull();

  await page.evaluate((at) => localStorage.setItem('book.pending', JSON.stringify({ monitorId: 'm-1', at })), Date.now() - HOUR);
  await leaveAndReturn(page);
  const ask = page.getByRole('dialog', { name: '订好了吗？' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: '不再询问' }).click();
  await expect(ask.getByText('没有保存成功，请重试')).toBeVisible();
  failNever = false;
  await ask.getByRole('button', { name: '不再询问' }).click();
  await expect(ask).toBeHidden();
  expect(posts(calls, '/booking-ask').map((c) => c.body)).toEqual([{ ask: false }, { ask: false }]);
  expect(posts(calls, '/booked')).toEqual([]);
  // Still active: "not yet" and "don't ask" keep the monitor going.
  await expect(page.getByRole('button', { name: '去预订，离开 FlightCheck' })).toBeVisible();
});

test("a monitor marked don't-ask is not asked about (J-04)", async ({ page }) => {
  await mockApi(page, (c) => (c.path === '/v1/monitors/m-1' ? { status: 200, json: detail(monitor({ askBooked: false })) } : undefined));
  await ready(page, { 'book.pending': JSON.stringify({ monitorId: 'm-1', at: NOW - 60_000 }) });
  await page.goto('/');
  await expect(page).toHaveURL(/monitor\/m-1/);
  await visible(page, '¥1,450').waitFor();
  await expect(page.getByRole('dialog', { name: '订好了吗？' })).toBeHidden();
});

test('a live price older than an hour asks to refresh first; a cached one says when it was found (D15, F-08)', async ({ page }) => {
  let m = monitor({ price: { amountMinor: 145000, priceTime: iso(2 * HOUR), checkedAt: iso(2 * HOUR), previousMinor: null, previousTime: null } });
  const calls = await mockApi(page, (c) => {
    if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(m) };
    if (c.path === '/v1/monitors/m-1/refresh') return { status: 202, json: { scheduled: true } };
    return undefined;
  });
  await ready(page);
  await page.goto('/monitor/m-1');
  await visible(page, '¥1,450').waitFor();
  const callsBefore = posts(calls, '/refresh').length; // F-09 may refresh once on open
  await page.getByRole('button', { name: '去预订，离开 FlightCheck' }).click();
  const stale = page.getByRole('dialog', { name: '这个价格是 2 小时前的' });
  await expect(stale).toBeVisible();
  await stale.getByRole('button', { name: '仍然前往' }).click();
  await expect(page.getByRole('dialog', { name: '离开 FlightCheck 去预订' })).toBeVisible();
  await page.getByRole('button', { name: '关闭' }).first().click();
  await page.getByRole('button', { name: '去预订，离开 FlightCheck' }).click();
  await page.getByRole('dialog', { name: '这个价格是 2 小时前的' }).getByRole('button', { name: '刷新价格' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(posts(calls, '/refresh').slice(callsBefore).map((c) => c.body)).toEqual([{ mode: 'manual' }]);

  m = monitor({
    price: { amountMinor: 145000, priceTime: iso(3 * HOUR), checkedAt: iso(3 * HOUR), previousMinor: null, previousTime: null },
    source: { name: '示例数据源', kind: 'cached', staleAfterMs: 24 * HOUR },
  });
  await page.reload();
  await visible(page, '¥1,450').waitFor();
  await page.getByRole('button', { name: '去预订，离开 FlightCheck' }).click();
  const choose = page.getByRole('dialog', { name: '离开 FlightCheck 去预订' });
  await expect(choose.getByText('¥1,450 是3 小时前有人查到的价格，以对方页面为准。')).toBeVisible();
});

test('with nowhere to go, the button copies the route instead (J-01)', async ({ page }) => {
  await mockApi(page, (c) => (c.path === '/v1/monitors/m-1' ? { status: 200, json: detail(monitor({ query: { ...monitor().query, returnDate: '2027-01-27', adults: 2 } }), { link: null, places: [] }) } : undefined));
  await ready(page);
  await page.goto('/monitor/m-1');
  const button = page.getByRole('button', { name: '复制航线信息' });
  await button.click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(visible(page, '已复制航线信息')).toBeVisible();
  expect(await copied(page)).toEqual(['北京（PEK）→ 首尔（ICN），1月20日周三 出发，1月27日周三 返回，经济舱，2 位成人']);
  expect(await opened(page)).toEqual([]);
});

test('only other platforms: no source link means "go to other platforms" (D9, J-01)', async ({ page }) => {
  await mockApi(page, (c) => (c.path === '/v1/monitors/m-1' ? { status: 200, json: detail(monitor(), { link: null }) } : undefined));
  await ready(page);
  await page.goto('/monitor/m-1');
  await page.getByRole('button', { name: '去其他平台查看，离开 FlightCheck' }).click();
  const sheet = page.getByRole('dialog', { name: '离开 FlightCheck 去预订' });
  await expect(sheet.getByRole('button', { name: /^示例数据源/ })).toHaveCount(0);
  await sheet.getByRole('button', { name: /^某平台/ }).click();
  expect(await opened(page)).toEqual([PARTNER.url]);
});

test('a link that cannot open offers to copy or pick another (D16, J-03)', async ({ page }) => {
  await mockApi(page, (c) => (c.path === '/v1/monitors/m-1' ? { status: 200, json: detail(monitor()) } : undefined));
  await ready(page, { 'dev.handoff.fail': '1' });
  await page.goto('/monitor/m-1');
  await page.getByRole('button', { name: '去预订，离开 FlightCheck' }).click();
  await page.getByRole('dialog', { name: '离开 FlightCheck 去预订' }).getByRole('button', { name: /^某平台/ }).click();
  const failed = page.getByRole('dialog', { name: '没能打开预订页面' });
  await expect(failed).toBeVisible();
  await failed.getByRole('button', { name: '换一个去处' }).click();
  await expect(page.getByRole('dialog', { name: '离开 FlightCheck 去预订' })).toBeVisible();
  await page.getByRole('dialog', { name: '离开 FlightCheck 去预订' }).getByRole('button', { name: /^示例数据源/ }).click();
  await page.getByRole('dialog', { name: '没能打开预订页面' }).getByRole('button', { name: '复制航线信息' }).click();
  await expect(visible(page, '已复制航线信息')).toBeVisible();
  expect(await copied(page)).toHaveLength(1);
  // Nothing opened, so nothing to ask about later.
  expect(await page.evaluate(() => localStorage.getItem('book.pending'))).toBeNull();
});

test('booking from an alert opens D14 on the route; an ended monitor cannot book (E7, D12)', async ({ page }) => {
  const alertId = '00000000-0000-4000-8000-000000000001';
  let m = monitor();
  await mockApi(page, (c) => {
    if (c.path === '/v1/monitors/m-1') return { status: 200, json: detail(m) };
    if (c.path === '/v1/alerts') {
      return {
        status: 200,
        json: {
          alerts: [{
            id: alertId, type: 'price', monitorId: 'm-1', route: { origin: PEK, destination: ICN, departDate: '2027-01-20' },
            condition: { type: 'target', targetMinor: 140000, dropPercent: null }, status: 'done', priceMinor: 138000, deliveredPriceMinor: 138000,
            currency: 'CNY', startPriceMinor: 152000, merged: 0, suppressed: 0, source: '示例数据源', createdAt: iso(HOUR), settledAt: iso(HOUR),
            readAt: iso(HOUR), delivery: { status: 'sent', sentAt: iso(HOUR), delayed: false },
          }],
          unread: 0,
        },
      };
    }
    return undefined;
  });
  await ready(page);
  await page.goto(`/alert/${alertId}`);
  await page.getByRole('button', { name: '去预订，离开 FlightCheck' }).click();
  await expect(page).toHaveURL(/monitor\/m-1/);
  await expect(page.getByRole('dialog', { name: '离开 FlightCheck 去预订' })).toBeVisible();

  m = monitor({ status: 'ended', endReason: 'booked', endedAt: iso(HOUR), bookedPriceMinor: 139000 });
  await page.goto('/monitor/m-1');
  await expect(visible(page, '监测已结束')).toBeVisible();
  await expect(visible(page, '记录的预订价 ¥1,390')).toBeVisible();
  await expect(page.getByRole('button', { name: /去预订|复制航线信息/ })).toHaveCount(0);
  await page.goto(`/alert/${alertId}`);
  await visible(page, '现在的价格').waitFor();
  await expect(page.getByRole('button', { name: /去预订/ })).toHaveCount(0);
});

test('offline, the cached detail shows booking as needing a network (D7)', async ({ page }) => {
  let online = true;
  await mockApi(page, (c) => (c.path === '/v1/monitors/m-1' ? (online ? { status: 200, json: detail(monitor()) } : 'abort') : undefined));
  await ready(page);
  await page.goto('/monitor/m-1');
  await expect(page.getByRole('button', { name: '去预订，离开 FlightCheck' })).toBeEnabled();
  online = false;
  await page.reload();
  await expect(visible(page, '没有网络连接')).toBeVisible({ timeout: 20_000 }); // after React Query's retries
  const button = page.getByRole('button', { name: '去预订（需要网络）' });
  await expect(button).toBeDisabled();
  expect(await opened(page)).toEqual([]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`M4-4 sheets pass the visual checks in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    let m = monitor();
    await mockApi(page, (c) => (c.path === '/v1/monitors/m-1' ? { status: 200, json: detail(m) } : undefined));
    await ready(page);
    const check = async (label: string) => {
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        const r = await audit(page);
        for (const key of ['overflow', 'clipped', 'overlap', 'small', 'contrast', 'notMono', 'unnamed'] as const) {
          expect.soft(r[key], `${label} ${scheme} ${width} ${key}`).toEqual([]);
        }
      }
    };
    await page.goto('/monitor/m-1');
    await page.getByRole('button', { name: '去预订，离开 FlightCheck' }).click();
    await page.getByRole('dialog', { name: '离开 FlightCheck 去预订' }).waitFor();
    await check('D14');
    await page.evaluate(() => localStorage.setItem('dev.handoff.fail', '1'));
    await page.getByRole('dialog').getByRole('button', { name: /^某平台/ }).click();
    await page.getByRole('dialog', { name: '没能打开预订页面' }).waitFor();
    await check('D16');
    m = monitor({ price: { amountMinor: 145000, priceTime: iso(2 * HOUR), checkedAt: iso(2 * HOUR), previousMinor: null, previousTime: null } });
    await page.evaluate((at) => localStorage.setItem('book.pending', JSON.stringify({ monitorId: 'm-1', at })), Date.now());
    await page.reload();
    await page.getByRole('dialog', { name: '订好了吗？' }).waitFor();
    await check('D17');
    await page.getByRole('button', { name: '还没有，继续监测' }).click();
    await page.getByRole('button', { name: '去预订，离开 FlightCheck' }).click();
    await page.getByRole('dialog', { name: '这个价格是 2 小时前的' }).waitFor();
    await check('D15');
  });
}
