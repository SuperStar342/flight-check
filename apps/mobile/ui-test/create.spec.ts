// M2：新建监测（C1–C14）与首页列表（B1–B3、B9）。接口全部在浏览器里模拟。
import { expect, test, type Page, type Route } from '@playwright/test';
import { audit } from './audit';

const API = 'https://api.flightcheck.invalid';
const TOKEN = 'T'.repeat(43);

interface Call {
  method: string;
  path: string;
  query: string;
  key: string | undefined;
  body: unknown;
}
type Reply = { status: number; json: unknown } | 'abort';

const airport = (iata: string, city: string, name: string, countryName: string, utcOffsetMinutes: number) => ({
  iata,
  name,
  city,
  country: 'XX',
  countryName,
  timeZone: 'Asia/Shanghai',
  utcOffsetMinutes,
  draft: true,
});
const PVG = airport('PVG', '上海', '上海浦东国际机场', '中国', 480);
const NRT = airport('NRT', '东京', '成田国际机场', '日本', 540);
const HND = airport('HND', '东京', '羽田机场', '日本', 540);

const monitor = (over: Record<string, unknown> = {}) => ({
  id: 'm-1',
  status: 'active',
  endReason: null,
  query: { origin: 'PVG', destination: 'NRT', departDate: '2027-01-20', returnDate: null, cabin: 'economy', adults: 1, currency: 'CNY' },
  origin: PVG,
  destination: NRT,
  condition: { type: 'target', targetMinor: 200000 },
  expiresAt: '2027-01-19T16:00:00.000Z',
  createdAt: new Date().toISOString(),
  endedAt: null,
  startPriceMinor: null,
  price: null,
  health: { state: 'pending', failures: 0, lastCheckedAt: null, nextCheckAt: null },
  otherCurrency: null,
  source: { name: '示例数据源', kind: 'live', staleAfterMs: 9 * 3_600_000 },
  ...over,
});
const list = (monitors: unknown[], ended = 0) => ({ status: 200, json: { monitors, counts: { open: monitors.length - ended, ended }, max: 10 } });
const error = (status: number, payload: Record<string, unknown>): Reply => ({ status, json: { error: payload } });

async function mockApi(page: Page, reply: (call: Call) => Reply | undefined): Promise<Call[]> {
  const calls: Call[] = [];
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    const call: Call = { method: request.method(), path: url.pathname, query: url.searchParams.get('q') ?? '', key: request.headers()['idempotency-key'], body: request.postDataJSON() as unknown };
    calls.push(call);
    const r = call.path === '/v1/me' ? { status: 200, json: { accountId: 'a-1', kind: 'anonymous' } } : reply(call);
    if (!r || r === 'abort') return route.abort('internetdisconnected');
    return route.fulfill({ status: r.status, headers: cors, json: r.json });
  });
  return calls;
}

/** Signed in, onboarding done, and optionally a filled draft (M-08). */
const ready = (page: Page, draft?: Record<string, unknown>) =>
  page.addInitScript(
    ([token, value]) => {
      if (sessionStorage.getItem('seeded')) return;
      localStorage.setItem('onboarding.done', '1');
      localStorage.setItem('install.marker', '1');
      localStorage.setItem('session.token', token as string);
      if (value) localStorage.setItem('monitor.draft', value as string);
      sessionStorage.setItem('seeded', '1');
    },
    [TOKEN, draft ? JSON.stringify(draft) : null] as const,
  );

const filled = { from: PVG, to: NRT, departDate: '2027-01-20', target: '2000' };
const submits = (calls: Call[]) => calls.filter((c) => c.method === 'POST' && c.path === '/v1/monitors');

test.use({ viewport: { width: 390, height: 844 } });

test('empty list offers to create, and a new monitor shows up as waiting for its first price (B3, C1, C10, B1)', async ({ page }) => {
  let monitors: unknown[] = [];
  const calls = await mockApi(page, (c) => {
    if (c.path === '/v1/monitors' && c.method === 'GET') return list(monitors);
    if (c.path === '/v1/airports') return { status: 200, json: { results: c.query === '东京' ? [NRT, HND] : [PVG] } };
    if (c.path === '/v1/monitors') {
      monitors = [monitor()];
      return { status: 201, json: { monitor: monitors[0] } };
    }
    return undefined;
  });
  await ready(page, { departDate: '2027-01-20', target: '2000' });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '还没有监测' })).toBeVisible();
  await page.getByRole('button', { name: '新建监测' }).click();
  await expect(page.getByText('已带出上次没有完成的内容')).toBeVisible();

  await page.getByRole('button', { name: /，出发地$/ }).click();
  await page.getByLabel('搜索城市或机场').fill('上海');
  await page.getByRole('button', { name: /上海浦东国际机场/ }).click();
  await page.getByRole('button', { name: /，目的地$/ }).click();
  await page.getByLabel('搜索城市或机场').fill('东京');
  await expect(page.getByRole('button', { name: /羽田机场，HND · 日本 · UTC\+9/ })).toBeVisible();
  await page.getByRole('button', { name: /成田国际机场/ }).click();
  await expect(page.getByText('1月20日周三 00:00 自动到期')).toBeVisible();

  await page.getByRole('button', { name: '开始监测' }).click();
  await expect(page.getByText('正在查询第一次价格')).toBeVisible();
  const [post] = submits(calls);
  expect(post?.body).toEqual({
    origin: 'PVG',
    destination: 'NRT',
    departDate: '2027-01-20',
    returnDate: null,
    cabin: 'economy',
    adults: 1,
    currency: 'CNY',
    condition: { type: 'target', targetMinor: 200000 },
  });
  expect(post?.key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(await page.evaluate(() => localStorage.getItem('monitor.draft'))).toBeNull();

  await page.getByRole('button', { name: '先去监测列表' }).click();
  await expect(page.getByRole('button', { name: /上海 到 东京/ })).toBeVisible();
  await expect(page.getByText('等待第一次价格').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('降到 ¥2,000 时提醒').filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: '进行中 1' })).toBeVisible();
});

test('shows what is missing before sending anything (C8)', async ({ page }) => {
  const calls = await mockApi(page, (c) => (c.path === '/v1/monitors' ? list([]) : undefined));
  await ready(page);
  await page.goto('/create');
  await page.getByRole('button', { name: '开始监测' }).click();
  for (const text of ['请选择出发地', '请选择目的地', '请选择出发日期', '目标价需要大于 0']) await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
  expect(submits(calls)).toEqual([]);
});

test('names server-side problems next to the field', async ({ page }) => {
  await mockApi(page, (c) => (c.method === 'POST' ? error(400, { code: 'invalid_monitor', problems: ['depart_too_soon'] }) : list([])));
  await ready(page, filled);
  await page.goto('/create');
  await page.getByRole('button', { name: '开始监测' }).click();
  await expect(page.getByText('出发日期最早可选明天')).toBeVisible();
});

test('points at the existing monitor on a duplicate and keeps the form (C9)', async ({ page }) => {
  await mockApi(page, (c) => (c.method === 'POST' ? error(409, { code: 'monitor_duplicate', monitorId: 'm-9' }) : list([])));
  await ready(page, filled);
  await page.goto('/create');
  await page.getByRole('button', { name: '开始监测' }).click();
  await expect(page.getByText('已有相同的监测')).toBeVisible();
  await expect(page.getByRole('button', { name: /上海 · PVG/ })).toBeVisible();
});

test('keeps the draft when the limit is reached (C12, M-08)', async ({ page }) => {
  await mockApi(page, (c) => (c.method === 'POST' ? error(409, { code: 'monitor_limit', max: 10 }) : list([])));
  await ready(page, filled);
  await page.goto('/create');
  await page.getByRole('button', { name: '开始监测' }).click();
  await expect(page.getByText('已达到 10 个监测上限')).toBeVisible();
  await expect(page.getByRole('button', { name: '开始监测' })).toBeDisabled();
  await page.reload();
  await expect(page.getByText('已带出上次没有完成的内容')).toBeVisible();
  await expect(page.getByRole('button', { name: /东京 · NRT/ })).toBeVisible();
});

test('retries with the same key after no answer, and with a new key after editing (C13, C14, M-09)', async ({ page }) => {
  let mode: 'abort' | '500' | 'ok' = 'abort';
  const calls = await mockApi(page, (c) => {
    if (c.method !== 'POST') return list([]);
    if (mode === 'abort') return 'abort';
    if (mode === '500') return error(500, { code: 'internal' });
    return { status: 201, json: { monitor: monitor() } };
  });
  await ready(page, filled);
  await page.goto('/create');
  await page.getByRole('button', { name: '开始监测' }).click();
  await expect(page.getByText('没有网络连接')).toBeVisible();
  mode = '500';
  await page.getByRole('button', { name: '开始监测（需要网络）' }).click();
  await expect(page.getByText('没有确认创建结果')).toBeVisible();
  const keys = submits(calls).map((c) => c.key);
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);

  await page.getByRole('button', { name: /^舱位，/ }).click();
  await page.getByRole('radio', { name: '公务舱' }).click();
  await page.getByRole('button', { name: '确定', exact: true }).click();
  mode = 'ok';
  await page.getByRole('button', { name: '开始监测' }).click();
  await expect(page.getByText('正在查询第一次价格')).toBeVisible();
  const last = submits(calls).at(-1);
  expect(last?.key).not.toBe(keys[0]);
  expect((last?.body as { cabin: string }).cabin).toBe('business');
});

test('picks cabin and passengers in a sheet; closing it keeps the old values (C1b, G-04)', async ({ page }) => {
  const calls = await mockApi(page, (c) => (c.method === 'POST' ? { status: 201, json: { monitor: monitor() } } : list([])));
  await ready(page, filled);
  await page.goto('/create');
  await expect(page.getByRole('radio', { name: '公务舱' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '舱位，经济舱' })).toBeVisible();
  await expect(page.getByRole('button', { name: '乘客，1 位成人' })).toBeVisible();

  await page.getByRole('button', { name: '乘客，1 位成人' }).click();
  const sheet = page.getByRole('dialog', { name: '舱位和乘客' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: '乘客 -1' })).toBeDisabled();
  await sheet.getByRole('radio', { name: '头等舱' }).click();
  await sheet.getByRole('button', { name: '乘客 +1' }).click();
  await expect(sheet.getByText('2 位成人')).toBeVisible();
  await page.mouse.click(195, 80); // the scrim above the sheet
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: '舱位，经济舱' })).toBeVisible();
  await expect(page.getByRole('button', { name: '乘客，1 位成人' })).toBeVisible();

  await page.getByRole('button', { name: '舱位，经济舱' }).click();
  await expect(sheet.getByRole('radio', { name: '经济舱', exact: true })).toHaveAttribute('aria-checked', 'true');
  await sheet.getByRole('radio', { name: '公务舱' }).click();
  for (let i = 0; i < 2; i++) await sheet.getByRole('button', { name: '乘客 +1' }).click();
  await sheet.getByRole('button', { name: '确定', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: '舱位，公务舱' })).toBeVisible();
  await expect(page.getByRole('button', { name: '乘客，3 位成人' })).toBeVisible();

  await page.getByRole('button', { name: '开始监测' }).click();
  await expect(page.getByText('正在查询第一次价格')).toBeVisible();
  expect(submits(calls).at(-1)?.body).toMatchObject({ cabin: 'business', adults: 3 });
});

test('shows departure to return as one range when picking the return date (C7a, G-01)', async ({ page }) => {
  await mockApi(page, () => list([]));
  await ready(page, { ...filled, trip: 'round' });
  await page.goto('/create');
  await page.getByRole('button', { name: '返程日期，请选择' }).click();
  await expect(page.getByRole('heading', { name: '返程日期' })).toBeVisible();
  await expect(page.getByRole('button', { name: '1月19日周二' })).toBeDisabled();
  await page.getByRole('button', { name: '1月27日周三' }).click();
  await expect(page.getByText('出发 1月20日周三 · 返程 1月27日周三。返程日期不能早于出发日期。')).toBeVisible();
  const bg = (name: string) => page.getByRole('button', { name, exact: true }).evaluate((el) => getComputedStyle(el).backgroundColor);
  const [depart, inside, back, after] = await Promise.all(['1月20日周三', '1月23日周六', '1月27日周三', '1月28日周四'].map(bg));
  expect(depart).toBe(back);
  expect(inside).not.toBe(depart);
  expect(inside).not.toBe('rgba(0, 0, 0, 0)');
  expect(after).toBe('rgba(0, 0, 0, 0)');
  await page.getByRole('button', { name: '确定 1月20日周三 – 1月27日周三' }).click();
  await expect(page.getByRole('button', { name: '返程日期，1月27日周三' })).toBeVisible();
});

test('lists ended monitors separately (B9)', async ({ page }) => {
  await mockApi(page, () => list([monitor(), monitor({ id: 'm-2', status: 'ended', endReason: 'expired' })], 1));
  await ready(page);
  await page.goto('/');
  await expect(page.getByRole('radio', { name: '进行中 1' })).toBeVisible();
  await page.getByRole('radio', { name: '已结束 1' }).click();
  await expect(page.getByText('已到期')).toBeVisible();
  await expect(page.getByText('等待第一次价格')).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`M2 screens pass the visual checks in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await mockApi(page, (c) => (c.path === '/v1/airports' ? { status: 200, json: { results: [NRT, HND] } } : list([monitor()])));
    await ready(page, filled);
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
    await page.getByText('等待第一次价格').waitFor();
    await check('B1');
    await page.goto('/create');
    await page.getByText('已带出上次没有完成的内容').waitFor();
    await check('C1');
    await page.getByRole('button', { name: /^乘客，/ }).click();
    await page.getByRole('dialog', { name: '舱位和乘客' }).waitFor();
    await check('C1b');
    await page.getByRole('button', { name: '开始监测' }).waitFor();
    await page.goto('/airport?field=to');
    await page.getByLabel('搜索城市或机场').fill('东京');
    await page.getByRole('button', { name: /成田国际机场/ }).waitFor();
    await check('C2');
    await page.goto('/date?field=depart');
    await page.getByRole('button', { name: '下个月' }).waitFor();
    await check('C7');
    await page.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('monitor.draft') ?? '{}') as Record<string, unknown>;
      localStorage.setItem('monitor.draft', JSON.stringify({ ...d, trip: 'round', returnDate: '2027-01-27' }));
    });
    await page.goto('/date?field=return');
    await page.getByRole('button', { name: '确定 1月20日周三 – 1月27日周三' }).waitFor();
    await check('C7a');
  });
}
