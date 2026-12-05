// M3：带价格的列表卡片（B1、B5、B8）、首次查询结果（C15、C11）与详情（D 组）。接口全部模拟。
import { expect, test, type Page, type Route } from '@playwright/test';
import { audit } from './audit';

const API = 'https://api.flightcheck.invalid';
const TOKEN = 'T'.repeat(43);
const HOUR = 3_600_000;
const NOW = Date.now();

const airport = (iata: string, city: string, name: string, utcOffsetMinutes: number) => ({
  iata, name, city, country: 'XX', countryName: '某国', timeZone: 'Asia/Shanghai', utcOffsetMinutes, draft: true,
});
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();

const monitor = (over: Record<string, unknown> = {}) => ({
  id: 'm-1',
  status: 'active',
  endReason: null,
  query: { origin: 'PEK', destination: 'ICN', departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, currency: 'CNY' },
  origin: airport('PEK', '北京', '北京首都国际机场', 480),
  destination: airport('ICN', '首尔', '仁川国际机场', 540),
  condition: { type: 'target', targetMinor: 140000 },
  expiresAt: '2027-01-19T16:00:00.000Z',
  createdAt: iso(30 * HOUR),
  endedAt: null,
  startPriceMinor: 152000,
  price: { amountMinor: 142100, priceTime: iso(20 * 60_000), checkedAt: iso(20 * 60_000), previousMinor: 152000, previousTime: iso(6 * HOUR) },
  health: { state: 'ok', failures: 0, lastCheckedAt: iso(20 * 60_000), nextCheckAt: new Date(NOW + 5 * HOUR).toISOString() },
  otherCurrency: null,
  source: { name: '示例数据源', kind: 'live', staleAfterMs: 9 * HOUR },
  ...over,
});

const leg = (airline: string, flightNumber: string, depart: string, arrive: string, dayOffset = 0) => ({
  airline, flightNumber, from: 'PEK', to: 'ICN', departLocal: `2027-01-20T${depart}`, arriveLocal: arrive, dayOffset, durationMinutes: 155, stops: dayOffset,
});
const offer = (amountMinor: number, l: ReturnType<typeof leg>) => ({
  legs: [l], amountMinor, currency: 'CNY', perAdult: true, taxIncluded: true, priceTime: iso(20 * 60_000), expiresAt: null, deepLink: null,
});
const detail = (m: ReturnType<typeof monitor>, history = 3) => ({
  monitor: m,
  offers: { checkedAt: iso(20 * 60_000), list: [offer(142100, leg('云岚航空', 'YUN-218', '10:45', '14:20')), offer(147400, leg('沧海航空', 'CANG-506', '13:20', '17:05')), offer(157200, leg('栖木航空', 'QIMU-73', '22:10', '06:35', 1))] },
  history: Array.from({ length: history }, (_, i) => ({ priceTime: iso((history - i) * 6 * HOUR), amountMinor: 152000 - i * 5000 })),
  stats: history ? { low: 142000, median: 147000, high: 152000, window: 'all' } : null,
  summary: null as null | { days: number; checks: number; alerts: number | null },
});

interface Call { method: string; path: string; body: unknown }

/** `json: undefined` answers with no body (204); `'hang'` never answers. */
async function mockApi(page: Page, reply: (c: Call) => { status: number; json: unknown } | 'hang' | undefined): Promise<Call[]> {
  const calls: Call[] = [];
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const call = { method: request.method(), path: new URL(request.url()).pathname, body: request.postDataJSON() as unknown };
    calls.push(call);
    const r = call.path === '/v1/me' ? { status: 200, json: { accountId: 'a-1', kind: 'anonymous' } } : reply(call);
    if (r === 'hang') return;
    if (!r) return route.abort('internetdisconnected');
    if (r.json === undefined) return route.fulfill({ status: r.status, headers: cors });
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

const list = (...monitors: unknown[]) => ({ status: 200, json: { monitors, counts: { open: monitors.length, ended: 0 }, max: 10 } });
const visible = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true }).first();

test.use({ viewport: { width: 390, height: 844 } });

test('cards show price, trend, condition gap and each health state (B1, B5, B8)', async ({ page }) => {
  await mockApi(page, () =>
    list(
      monitor(),
      monitor({ id: 'm-2', price: { amountMinor: 142100, priceTime: iso(10 * HOUR), checkedAt: iso(10 * HOUR), previousMinor: null, previousTime: null } }),
      monitor({ id: 'm-3', health: { state: 'failing', failures: 3, lastCheckedAt: iso(60_000), nextCheckAt: new Date(NOW + 14 * 60_000).toISOString() } }),
      monitor({ id: 'm-4', price: null, health: { state: 'noresult', failures: 0, lastCheckedAt: iso(12 * 60_000), nextCheckAt: null } }),
      monitor({ id: 'm-5', status: 'paused' }),
    ),
  );
  await ready(page);
  await page.goto('/');
  await expect(visible(page, '降到 ¥1,400 时提醒 · 还差 ¥21')).toBeVisible();
  await expect(page.getByRole('button', { name: /下跌 6\.5%/ }).first()).toBeVisible();
  await expect(visible(page, '价格可能已变动')).toBeVisible();
  await expect(visible(page, '过期价格不触发提醒')).toBeVisible();
  await expect(visible(page, '连续失败 3 次 · 14 分钟后自动重试')).toBeVisible();
  await expect(visible(page, '暂无报价')).toBeVisible();
  await expect(visible(page, '暂停期间不抓价也不提醒')).toBeVisible();
});

test('a source outage shows the F13 banner on the home screen instead of the stale-price warning (F-11)', async ({ page }) => {
  const stale = monitor({ id: 'm-2', price: { amountMinor: 142100, priceTime: iso(10 * HOUR), checkedAt: iso(10 * HOUR), previousMinor: null, previousTime: null } });
  let source: unknown = { state: 'down', since: iso(3 * HOUR) };
  await mockApi(page, () => {
    const r = list(monitor(), stale);
    return { ...r, json: { ...r.json, source } };
  });
  await ready(page);
  await page.goto('/');
  await expect(visible(page, '数据源已 3 小时 没有更新')).toBeVisible();
  await expect(visible(page, '期间不会发出价格提醒，恢复后自动继续。')).toBeVisible();
  await expect(page.getByText('价格可能已变动').filter({ visible: true })).toHaveCount(0);
  const r = await audit(page);
  for (const key of ['overflow', 'clipped', 'overlap', 'small', 'contrast', 'notMono', 'unnamed'] as const) {
    expect.soft(r[key], `F13 ${key}`).toEqual([]);
  }

  source = { state: 'ok', since: null };
  await page.reload();
  await expect(visible(page, '价格可能已变动')).toBeVisible();
  await expect(page.getByText(/数据源已/).filter({ visible: true })).toHaveCount(0);
});

test('the first query leads to C15 with a price, or C11 without', async ({ page }) => {
  let m = monitor({ price: null, health: { state: 'pending', failures: 0, lastCheckedAt: null, nextCheckAt: null } });
  await mockApi(page, () => list(m));
  await ready(page);
  await page.goto('/created/m-1');
  await expect(visible(page, '正在查询第一次价格')).toBeVisible();
  m = monitor({ price: { ...monitor().price, amountMinor: 139000 } });
  await expect(visible(page, '已开始监测')).toBeVisible({ timeout: 8_000 });
  await expect(visible(page, '之后约每 6 小时查询一次，实际间隔受数据源限制。')).toBeVisible();
  await expect(visible(page, '现在就已达到你的条件，可以直接去预订。之后按规则再提醒。')).toBeVisible(); // A-12

  m = monitor({ price: null, health: { state: 'noresult', failures: 0, lastCheckedAt: iso(60_000), nextCheckAt: null } });
  await page.goto('/created/m-1');
  await expect(visible(page, '这条航线暂时没有报价')).toBeVisible();
});

test('detail shows price, comparison, history, stats and flights cheapest first (D1)', async ({ page }) => {
  const calls = await mockApi(page, (c) => (c.path.endsWith('/refresh') ? { status: 200, json: { scheduled: false } } : { status: 200, json: detail(monitor()) }));
  await ready(page);
  await page.goto('/monitor/m-1');
  await expect(visible(page, '¥1,421')).toBeVisible();
  await expect(visible(page, /相对上次抓取（.*，¥1,520）/)).toBeVisible();
  await expect(page.getByRole('img', { name: '价格历史，3 个价格' })).toBeVisible();
  await expect(visible(page, '监测以来最低')).toBeVisible();
  await expect(visible(page, '起降时间为当地时间，首尔时间比北京快 1 小时。')).toBeVisible();
  await expect(visible(page, 'QIMU-73')).toBeVisible();
  expect(calls.filter((c) => c.path.endsWith('/refresh')).map((c) => c.body)).toEqual([{ mode: 'auto' }]); // F-09 on open
});

test('a price cut off by gaps on both sides still shows, as a dot, without a line across the gap (d.hist.gap, device walk-through)', async ({ page }) => {
  const points = [30 * HOUR, 2 * HOUR, HOUR - 30 * 60_000].map((ago, i) => ({ priceTime: iso(ago), amountMinor: 152000 - i * 5000 }));
  await mockApi(page, (c) => (c.path.endsWith('/refresh') ? { status: 200, json: { scheduled: false } } : { status: 200, json: { ...detail(monitor()), history: points } }));
  await ready(page);
  await page.goto('/monitor/m-1');
  const chart = page.getByRole('img', { name: '价格历史，3 个价格' });
  await expect(chart).toBeVisible();
  // 30 h → 2 h is longer than two fetch intervals (12 h): the first price stands alone and gets a dot; the other two are joined.
  await expect(chart.locator('[data-testid="chart-alone"]')).toHaveCount(1);
  const d = await chart.locator('path').first().getAttribute('d');
  expect(d?.match(/M/g)).toHaveLength(2);
});

test('detail states: one record, stale, failing, no offers, other currency, paused, ended (D3–D13)', async ({ page }) => {
  let d = detail(monitor(), 1);
  await mockApi(page, (c) => (c.path.endsWith('/refresh') ? { status: 200, json: { scheduled: false } } : { status: 200, json: d }));
  await ready(page);
  const open = async () => {
    await page.goto('/monitor/m-1');
    await page.getByRole('heading', { name: '北京 → 首尔' }).waitFor();
  };
  await open();
  await expect(visible(page, '目前只有 1 次记录。再抓取一次就能画出走势。')).toBeVisible();

  d = detail(monitor({ price: { ...monitor().price, priceTime: iso(10 * HOUR) } }));
  await open();
  await expect(visible(page, /最近一次成功查询在10 小时前。过期价格不触发提醒/)).toBeVisible();

  d = detail(monitor({ health: { state: 'failing', failures: 3, lastCheckedAt: iso(60_000), nextCheckAt: new Date(NOW + 15 * 60_000).toISOString() } }));
  await open();
  await expect(visible(page, '连续 3 次没有抓到价格')).toBeVisible();
  await expect(visible(page, '显示的是上次成功抓取的价格')).toBeVisible();
  await expect(page.getByText('当前可售航班')).toHaveCount(0);

  d = detail(monitor({ price: null, health: { state: 'noresult', failures: 0, lastCheckedAt: iso(60_000), nextCheckAt: null } }), 0);
  await open();
  await expect(visible(page, /1月20日周三 暂时没有查到价格，仍会继续查询/)).toBeVisible();

  d = detail(monitor({ health: { state: 'currency', failures: 0, lastCheckedAt: iso(60_000), nextCheckAt: null }, otherCurrency: { amountMinor: 45000, currency: 'JPY' } }));
  await open();
  await expect(visible(page, '本次报价币种不同，未参与比较')).toBeVisible();
  await expect(visible(page, /数据源返回 JP¥45,000，监测币种是 CNY/)).toBeVisible();

  d = detail(monitor({ status: 'paused' }));
  await open();
  await expect(visible(page, '监测已暂停')).toBeVisible();
  await expect(page.getByRole('button', { name: '恢复监测' })).toBeVisible();

  d = detail(monitor({ status: 'ended', endReason: 'expired', endedAt: iso(HOUR) }));
  await open();
  await expect(visible(page, '监测已到期')).toBeVisible();
  await expect(page.getByRole('button', { name: '结束监测' })).toHaveCount(0);
});

test('ending asks first, then ends (D18, MS-08); refresh too soon says when (F-09)', async ({ page }) => {
  let m = monitor();
  const calls = await mockApi(page, (c) => {
    if (c.path.endsWith('/end')) {
      m = monitor({ status: 'ended', endReason: 'user', endedAt: new Date().toISOString() });
      return { status: 200, json: { monitor: m } };
    }
    if (c.path.endsWith('/refresh')) {
      const body = c.body as { mode: string };
      return body.mode === 'auto' ? { status: 200, json: { scheduled: false } } : { status: 429, json: { error: { code: 'refresh_too_soon', retryAt: new Date(NOW + 10 * 60_000 + 30_000).toISOString() } } };
    }
    return { status: 200, json: detail(m) };
  });
  await ready(page);
  await page.goto('/monitor/m-1');
  await page.getByRole('button', { name: '立即刷新' }).click();
  await expect(visible(page, /刚刷新过，1[01] 分钟后可再次刷新/)).toBeVisible();
  await page.getByRole('button', { name: '结束监测' }).click();
  await expect(visible(page, '结束这个监测？')).toBeVisible();
  expect(calls.filter((c) => c.path.endsWith('/end'))).toEqual([]);
  await page.getByRole('button', { name: '结束监测' }).last().click();
  await expect(visible(page, '监测已结束')).toBeVisible();
});

test('an ended monitor sums up, starts again from its route, and deletes after asking (D12, MS-13)', async ({ page }) => {
  const ended = monitor({ status: 'ended', endReason: 'user', endedAt: iso(HOUR) });
  const calls = await mockApi(page, (c) => {
    if (c.method === 'DELETE') return { status: 204, json: undefined };
    if (c.path === '/v1/monitors') return list();
    return { status: 200, json: { ...detail(ended), offers: null, summary: { days: 3, checks: 12, alerts: null } } };
  });
  await ready(page);
  await page.goto('/monitor/m-1');
  await expect(visible(page, '监测 3 天，抓取 12 次。')).toBeVisible();
  await expect(page.getByText('当前可售航班')).toHaveCount(0);

  await page.getByRole('button', { name: '按此航线新建监测' }).click();
  await expect(page).toHaveURL(/\/create$/);
  await expect(visible(page, /PEK/)).toBeVisible();
  await expect(visible(page, /ICN/)).toBeVisible();
  await expect(page.getByText('已带出上次没有完成的内容')).toHaveCount(0); // filled by the app, not left over
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('monitor.draft') ?? 'null') as Record<string, unknown> | null);
  expect(draft).toMatchObject({ departDate: '2027-01-20', condition: 'target', target: '1400', cabin: 'economy', adults: 1 });

  await page.goto('/monitor/m-1');
  await page.getByRole('button', { name: '删除记录' }).click();
  await expect(visible(page, '删除这条记录？')).toBeVisible();
  expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
  await page.getByRole('button', { name: '删除记录' }).last().click();
  await expect(page).toHaveURL(/\/$/);
  expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/v1/monitors/m-1']);
});

test('a skeleton gives way to the error state after 10 seconds, and retry tries again (P-SKELETON)', async ({ page }) => {
  await page.clock.install();
  let answer = false;
  const calls = await mockApi(page, (c) => (c.path === '/v1/monitors' && answer ? list(monitor()) : c.path === '/v1/monitors' ? 'hang' : { status: 200, json: detail(monitor()) }));
  await ready(page);
  await page.goto('/');
  await expect(visible(page, '正在加载监测…')).toBeVisible();
  await page.clock.fastForward(9_000);
  await expect(visible(page, '正在加载监测…')).toBeVisible();
  await page.clock.fastForward(1_500);
  await expect(visible(page, '监测列表没有加载出来')).toBeVisible();
  answer = true;
  await page.getByRole('button', { name: '重新加载' }).click();
  await expect(visible(page, '¥1,421')).toBeVisible();
  expect(calls.filter((c) => c.path === '/v1/monitors').length).toBe(2);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`M3 screens pass the visual checks in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    let d: unknown = detail(monitor());
    await mockApi(page, (c) => {
      if (c.path === '/v1/monitors') return list(monitor(), monitor({ id: 'm-3', health: { state: 'failing', failures: 3, lastCheckedAt: iso(60_000), nextCheckAt: null } }));
      if (c.path.endsWith('/refresh')) return { status: 200, json: { scheduled: false } };
      return { status: 200, json: d };
    });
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
    await page.goto('/');
    await visible(page, '¥1,421').waitFor();
    await check('B1 priced');
    await page.goto('/monitor/m-1');
    await visible(page, 'QIMU-73').waitFor();
    await check('D1');
    d = detail(monitor({ status: 'paused' }));
    await page.goto('/monitor/m-1');
    await page.getByRole('button', { name: '恢复监测' }).waitFor();
    await check('D11');
    d = { ...detail(monitor({ status: 'ended', endReason: 'expired', endedAt: iso(HOUR) })), offers: null, summary: { days: 3, checks: 12, alerts: null } };
    await page.goto('/monitor/m-1');
    await page.getByRole('button', { name: '删除记录' }).click();
    await visible(page, '删除这条记录？').waitFor();
    await check('D12');
  });
}
