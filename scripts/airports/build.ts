// 生成服务端用的机场表 apps/server/data/airports.json（docs/机场数据调研.md 第 4 节）。
// 输入：OurAirports 的 airports.csv、GeoNames 的 timeZones.txt，以及 coverage.ts 生成的 coverage.json。
// 用法：node scripts/airports/coverage.ts && node scripts/airports/build.ts [数据目录]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iataAirports, isOffered } from './ourairports.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.resolve(process.argv[2] ?? path.join(root, '.local', 'airport-data'));
const out = path.join(root, 'apps', 'server', 'data', 'airports.json');

// 人工确定的时区，覆盖自动匹配结果。原因写在这里，改动要能说清依据。
const OVERRIDES: Record<string, { tz: string; why: string }> = {
  KQA: { tz: 'America/Anchorage', why: 'GeoNames 没有记录；阿库坦在阿留申群岛东部，用阿拉斯加时间' },
  RJM: { tz: 'Asia/Jayapura', why: 'GeoNames 没有记录；西巴布亚省用东部印尼时间' },
  GIC: { tz: 'Australia/Brisbane', why: 'GeoNames 给的是巴布亚新几内亚时区；托雷斯海峡属昆士兰' },
  NLF: { tz: 'Australia/Brisbane', why: '同上' },
};
// 全国统一时区的国家：一律用该时区（中国新疆的机场也用北京时间）。
const COUNTRY_ZONE: Record<string, string> = { CN: 'Asia/Shanghai' };

interface Coverage { iata: string; tz: string }
const coverage = new Map((JSON.parse(readFileSync(path.join(dir, 'coverage.json'), 'utf8')) as Coverage[]).map((c) => [c.iata, c.tz]));
const zones = new Map<string, string[]>();
for (const line of readFileSync(path.join(dir, 'geonames', 'timeZones.txt'), 'utf8').split('\n').slice(1)) {
  const [cc, tz] = line.split('\t');
  if (cc && tz) zones.set(cc, [...(zones.get(cc) ?? []), tz]);
}

const fixes: string[] = [];
const airports = iataAirports(readFileSync(path.join(dir, 'ourairports', 'airports.csv'), 'utf8'))
  .filter(isOffered)
  .map((a) => {
    let tz = coverage.get(a.iata) ?? '';
    const own = zones.get(a.country) ?? [];
    const fixed = OVERRIDES[a.iata]?.tz ?? COUNTRY_ZONE[a.country] ?? (tz && !own.includes(tz) && own.length === 1 ? own[0] : undefined);
    if (fixed && fixed !== tz) {
      fixes.push(`${a.iata} ${tz || '（无）'} → ${fixed}`);
      tz = fixed;
    }
    if (!tz) throw new Error(`${a.iata} has no time zone`);
    return {
      iata: a.iata,
      icao: a.icao,
      name: a.name,
      city: a.city,
      country: a.country,
      size: a.type.replace('_airport', ''),
      tz,
      lat: Math.round(a.lat * 1e4) / 1e4,
      lon: Math.round(a.lon * 1e4) / 1e4,
    };
  })
  .sort((x, y) => x.iata.localeCompare(y.iata));

const meta = {
  generated: new Date().toISOString().slice(0, 10),
  sources: ['OurAirports (public domain)', 'GeoNames time zones (CC BY 4.0)'],
  count: airports.length,
};
writeFileSync(out, `${JSON.stringify({ meta, airports }, null, 0)}\n`);
console.log(`wrote ${airports.length} airports; time zone fixes: ${fixes.length}`);
for (const f of fixes) console.log(`  ${f}`);
