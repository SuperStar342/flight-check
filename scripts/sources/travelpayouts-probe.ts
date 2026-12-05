// 数据源覆盖测试：Travelpayouts 数据接口（缓存价）。见 docs/数据源接入.md。
// 用法：npm run probe:travelpayouts [航线文件，默认 .local/coverage-routes.txt]
// 令牌只从环境变量 TRAVELPAYOUTS_TOKEN 读（.local/travelpayouts.env），不打印，也不写进结果文件。
// 每条航线查两次（当天、整月），请求之间隔 1.1 秒；原始回应存 .local/travelpayouts/，汇总写 report.md。
// 接口地址和参数来自记忆，公开文档没能核实（docs/核实记录.md V84）；这个脚本就是用真实回应来核实。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, '.local', 'travelpayouts');
const routesFile = path.resolve(process.argv[2] ?? path.join(root, '.local', 'coverage-routes.txt'));
const base = process.env.TRAVELPAYOUTS_BASE ?? 'https://api.travelpayouts.com';
const token = process.env.TRAVELPAYOUTS_TOKEN?.trim();
const MAX_ROUTES = 40;
const GAP_MS = 1100;

interface Route {
  readonly line: number;
  readonly from: string;
  readonly to: string;
  readonly depart: string;
  readonly ret: string | null;
}

export function parseRoutes(text: string): { routes: Route[]; errors: string[] } {
  const routes: Route[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const s = raw.replace(/#.*/, '').trim();
    if (!s) return;
    const [from, to, depart, ret, extra] = s.split(/\s+/);
    const code = /^[A-Z]{3}$/;
    const date = /^\d{4}-\d{2}-\d{2}$/;
    if (extra !== undefined || !from || !to || !depart || !code.test(from) || !code.test(to) || !date.test(depart) || (ret !== undefined && !date.test(ret))) {
      errors.push(`第 ${i + 1} 行看不懂：${raw}`);
    } else routes.push({ line: i + 1, from, to, depart, ret: ret ?? null });
  });
  return { routes, errors };
}

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

async function ask(r: Route, departAt: string): Promise<Answer> {
  const q = new URLSearchParams({
    origin: r.from,
    destination: r.to,
    departure_at: departAt,
    one_way: r.ret ? 'false' : 'true',
    direct: 'false',
    currency: 'cny',
    sorting: 'price',
    unique: 'false',
    limit: '30',
    page: '1',
  });
  if (r.ret) q.set('return_at', departAt.length === 7 ? r.ret.slice(0, 7) : r.ret);
  const res = await fetch(`${base}/aviasales/v3/prices_for_dates?${q}`, {
    headers: { 'X-Access-Token': token ?? '', 'Accept-Encoding': 'gzip, deflate' },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // keep the text: an HTML error page tells us something too
  }
  return { status: res.status, body };
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const items = (a: Answer): Record<string, unknown>[] => (Array.isArray(obj(a.body).data) ? (obj(a.body).data as unknown[]).map(obj) : []);
const amount = (it: Record<string, unknown>) => (typeof it.price === 'number' ? it.price : typeof it.value === 'number' ? it.value : null);
const departOf = (it: Record<string, unknown>) => String(it.departure_at ?? it.depart_date ?? '');

function cheapestOf(list: Record<string, unknown>[]): number | null {
  const prices = list.map(amount).filter((p): p is number => p !== null);
  return prices.length ? Math.min(...prices) : null;
}

function cell(a: Answer, exactDate: string | null): string {
  if (a.status !== 200 || obj(a.body).success === false) return `出错 ${a.status}${obj(a.body).error ? ` ${String(obj(a.body).error)}` : ''}`;
  const list = exactDate ? items(a).filter((it) => departOf(it).startsWith(exactDate)) : items(a);
  const low = cheapestOf(list);
  return list.length ? `${list.length} 条，最低 ${low ?? '?'}` : '无';
}

async function main() {
  if (!token) {
    console.error('没有令牌：请把 TRAVELPAYOUTS_TOKEN=你的令牌 写进 .local/travelpayouts.env（这个文件不进 git）。');
    process.exit(1);
  }
  let text: string;
  try {
    text = readFileSync(routesFile, 'utf8');
  } catch {
    console.error(`找不到航线文件 ${routesFile}。可以复制 scripts/sources/coverage-routes.example.txt 改。`);
    process.exit(1);
  }
  const { routes, errors } = parseRoutes(text);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  if (routes.length === 0 || routes.length > MAX_ROUTES) {
    console.error(`航线数 ${routes.length}：需要 1 到 ${MAX_ROUTES} 条。`);
    process.exit(1);
  }
  mkdirSync(out, { recursive: true });
  const rows: string[] = [];
  const keys = new Set<string>();
  const currencies = new Set<string>();
  const now = new Date().toISOString();
  let first = true;
  for (const r of routes) {
    const answers: Answer[] = [];
    for (const departAt of [r.depart, r.depart.slice(0, 7)]) {
      if (!first) await new Promise((ok) => setTimeout(ok, GAP_MS));
      first = false;
      const a = await ask(r, departAt);
      answers.push(a);
      writeFileSync(path.join(out, `${String(r.line).padStart(2, '0')}-${r.from}-${r.to}-${departAt}.json`), JSON.stringify({ status: a.status, body: a.body }, null, 2));
      if (a.status === 401 || a.status === 403) {
        console.error(`对方拒绝（HTTP ${a.status}）：令牌无效或没有这个接口的权限。原始回应在 ${out}。`);
        process.exit(1);
      }
      for (const it of items(a)) Object.keys(it).forEach((k) => keys.add(k));
      if (typeof obj(a.body).currency === 'string') currencies.add(String(obj(a.body).currency));
    }
    const [day, month] = answers as [Answer, Answer];
    rows.push(`| ${r.from}→${r.to} | ${r.depart}${r.ret ? ` / ${r.ret}` : ''} | ${cell(day, r.depart)} | ${cell(month, null)} |`);
    console.log(rows.at(-1));
  }
  const report = [
    `# Travelpayouts 覆盖测试（${now}）`,
    '',
    `航线 ${routes.length} 条，币种参数 cny。「当天」只算出发日期正好相同的价格。价格单位以回应为准，还没核实是否含税、是否每位成人。`,
    '',
    '| 航线 | 日期 | 当天 | 整月 |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    `回应里的币种：${[...currencies].join('、') || '（没有 currency 字段）'}`,
    '',
    `价格条目出现过的字段：${[...keys].sort().join('、') || '（没有条目）'}`,
    '',
  ].join('\n');
  writeFileSync(path.join(out, 'report.md'), report);
  console.log(`\n汇总：${path.join(out, 'report.md')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
