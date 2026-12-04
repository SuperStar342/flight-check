// 去预订的「其他平台」（D14 第二组）。由服务端配置，没有授权记录的不出现（J-01）。
// 链接只能带航线、日期、舱位、人数和写死在模板里的联盟参数，不带任何用户标识（J-02）。
import { readFileSync } from 'node:fs';
import type { RouteQuery } from '@flightcheck/domain';
import { z } from 'zod';

const PLACEHOLDERS = ['origin', 'destination', 'departDate', 'returnDate', 'cabin', 'adults'] as const;
type Placeholder = (typeof PLACEHOLDERS)[number];

const entry = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]{1,32}$/),
  // 纯文字名称，不放 Logo。
  name: z.string().trim().min(1).max(20),
  url: z.string().max(500),
  license: z.strictObject({
    source: z.string().trim().min(1),
    basis: z.string().trim().min(1),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
});
export type DestinationEntry = z.infer<typeof entry>;

export interface DestinationView {
  readonly id: string;
  readonly name: string;
  readonly url: string;
}

/** Why an entry is left out; null when it can be shown. */
export function problemOf(raw: unknown, allowLocalHttp: boolean): string | null {
  const parsed = entry.safeParse(raw);
  if (!parsed.success) return parsed.error.issues.some((i) => i.path[0] === 'license') ? 'license' : 'invalid';
  const { url } = parsed.data;
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
  if (!url.startsWith('https://') && !(allowLocalHttp && local)) return 'scheme';
  const names = [...url.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1] ?? '');
  if (names.some((n) => !(PLACEHOLDERS as readonly string[]).includes(n))) return 'placeholder';
  if (url.replace(/\{[^{}]*\}/g, '').match(/[{}]/)) return 'placeholder';
  try {
    new URL(url.replace(/\{[^{}]*\}/g, 'x'));
  } catch {
    return 'invalid';
  }
  return null;
}

export class Destinations {
  readonly #list: readonly DestinationEntry[];

  constructor(list: readonly DestinationEntry[]) {
    this.#list = list;
  }

  /**
   * Reads the configured list; entries without a licence record, with a non-https link or with any
   * parameter beyond route, dates, cabin and adults are dropped and reported.
   */
  static load(raw: unknown, options: { readonly env: 'development' | 'test' | 'production'; readonly devBookUrl: string | null }) {
    const items = z.object({ destinations: z.array(z.unknown()) }).parse(raw).destinations;
    const allowLocal = options.env !== 'production';
    const kept: DestinationEntry[] = [];
    const dropped: { id: string; reason: string }[] = [];
    for (const item of items) {
      const reason = problemOf(item, allowLocal);
      if (reason) dropped.push({ id: String((item as { id?: unknown } | null)?.id ?? '?'), reason });
      else kept.push(entry.parse(item));
    }
    // 开发环境放一个模拟去处，只为走通跳转和「订好了吗」（M4-4）。
    if (options.env !== 'production' && options.devBookUrl) kept.push(devDestination(options.devBookUrl));
    return { destinations: new Destinations(kept), dropped };
  }

  static fromFile(path: URL, options: Parameters<typeof Destinations.load>[1]) {
    return Destinations.load(JSON.parse(readFileSync(path, 'utf8')), options);
  }

  /** The links for one route. */
  for(query: RouteQuery): DestinationView[] {
    const values: Record<Placeholder, string> = {
      origin: query.origin,
      destination: query.destination,
      departDate: query.departDate,
      returnDate: query.returnDate ?? '',
      cabin: query.cabin,
      adults: String(query.adults),
    };
    return this.#list.map((d) => ({
      id: d.id,
      name: d.name,
      url: d.url.replace(/\{([^{}]*)\}/g, (_m, name: string) => encodeURIComponent(values[name as Placeholder])),
    }));
  }
}

export function devDestination(base: string): DestinationEntry {
  return {
    id: 'dev-mock',
    name: '开发用模拟平台',
    url: `${base}?from={origin}&to={destination}&date={departDate}&return={returnDate}&cabin={cabin}&adults={adults}`,
    license: { source: 'FlightCheck 开发环境', basis: '只在开发环境出现，不是真实平台', date: '2026-12-04' },
  };
}
