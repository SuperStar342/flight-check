// 机场数据覆盖率测试（docs/机场数据调研.md 第 6 节，M2-1）。
// 把 OurAirports 的机场清单和 GeoNames 的时区、中文名对上，统计能用多少，并抽查典型机场。
// 用法：node scripts/airports/coverage.ts [数据目录，默认 .local/airport-data]
// 数据目录里应有 ourairports/airports.csv 与 geonames/{allCountries,alternateNamesV2}.zip、timeZones.txt。
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './ourairports.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.resolve(process.argv[2] ?? path.join(root, '.local', 'airport-data'));
const oa = (f: string) => path.join(dir, 'ourairports', f);
const gn = (f: string) => path.join(dir, 'geonames', f);

const SPOT = (
  'PEK PKX PVG SHA CAN SZX CTU URC KHG LXA HKG MFM TPE NRT HND KIX ICN SIN BKK DXB IST LHR CDG FRA AMS ' +
  'JFK LAX ORD PHX HNL ANC IND YVR YYZ SYD ADL PER DRW AKL KTM DEL LPA PDL GRU MEX SVO VVO'
).split(' ');
const AIRPORT_TYPES = new Set(['large_airport', 'medium_airport', 'small_airport']);
const AIRPORT_CODES = new Set(['AIRP', 'AIRF', 'AIRB']);
const ZH = new Set(['zh', 'zh-CN', 'zh-Hans', 'zh-SG', 'zh-TW', 'zh-Hant', 'zh-HK', 'zh-MO']);
const SIMPLIFIED = new Set(['zh-CN', 'zh-Hans', 'zh-SG']);
const MATCH_KM = 30;
const NEAREST_KM = 10;

// ---------- helpers ----------
function km(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

function unzip(zip: string, txt: string): string {
  const out = gn(txt);
  if (!existsSync(out)) {
    const r = spawnSync('tar', ['-xf', gn(zip), '-C', gn('.'), txt], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`could not extract ${txt} from ${zip}`);
  }
  return out;
}

async function eachLine(file: string, fn: (cols: string[]) => void) {
  const rl = readline.createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) if (line && !line.startsWith('#')) fn(line.split('\t'));
}

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—');

// ---------- 1. OurAirports ----------
interface Airport { iata: string; icao: string; name: string; type: string; country: string; city: string; lat: number; lon: number }
const csv = parseCsv(readFileSync(oa('airports.csv'), 'utf8'));
const head = csv[0] ?? [];
const col = (name: string) => head.indexOf(name);
const all = csv.slice(1).filter((r) => r.length >= head.length);
const withIata = all.filter((r) => /^[A-Z]{3}$/.test(r[col('iata_code')] ?? ''));
const picked: Airport[] = withIata
  .filter((r) => r[col('scheduled_service')] === 'yes' && AIRPORT_TYPES.has(r[col('type')] ?? ''))
  .map((r) => ({
    iata: r[col('iata_code')] ?? '',
    icao: r[col('icao_code')] ?? '',
    name: r[col('name')] ?? '',
    type: r[col('type')] ?? '',
    country: r[col('iso_country')] ?? '',
    city: r[col('municipality')] ?? '',
    lat: Number(r[col('latitude_deg')]),
    lon: Number(r[col('longitude_deg')]),
  }));
const dupes = [...picked.reduce((m, a) => m.set(a.iata, (m.get(a.iata) ?? 0) + 1), new Map<string, number>())].filter(([, n]) => n > 1);
const byType = picked.reduce<Record<string, number>>((m, a) => ({ ...m, [a.type]: (m[a.type] ?? 0) + 1 }), {});

// ---------- 2. GeoNames ----------
const altFile = unzip('alternateNamesV2.zip', 'alternateNamesV2.txt');
const allFile = unzip('allCountries.zip', 'allCountries.txt');

const iataIds = new Map<string, string[]>();
const icaoIds = new Map<string, string[]>();
await eachLine(altFile, (c) => {
  const [, id, lang, name, , , , historic] = c;
  if (!id || !name || historic === '1') return;
  const map = lang === 'iata' ? iataIds : lang === 'icao' ? icaoIds : null;
  if (map) map.set(name, [...(map.get(name) ?? []), id]);
});

interface Place { id: string; lat: number; lon: number; code: string; country: string; tz: string }
const places = new Map<string, Place>();
const airportPlaces: Place[] = [];
const wanted = new Set([...iataIds.values(), ...icaoIds.values()].flat());
await eachLine(allFile, (c) => {
  const id = c[0] ?? '';
  const code = c[7] ?? '';
  const isAirport = c[6] === 'S' && AIRPORT_CODES.has(code);
  if (!isAirport && !wanted.has(id)) return;
  const p: Place = { id, lat: Number(c[4]), lon: Number(c[5]), code, country: c[8] ?? '', tz: c[17] ?? '' };
  places.set(id, p);
  if (isAirport) airportPlaces.push(p);
});

const countryZones = new Map<string, Set<string>>();
await eachLine(gn('timeZones.txt'), (c) => {
  const [cc, tz] = c;
  if (!cc || !tz || cc === 'CountryCode') return;
  countryZones.set(cc, (countryZones.get(cc) ?? new Set()).add(tz));
});

// ---------- 3. match ----------
type Method = 'iata' | 'icao' | 'nearest' | 'country' | 'none';
interface Result { a: Airport; method: Method; place?: Place; distance?: number; tz: string; flags: string[]; zh: { lang: string; name: string; preferred: boolean }[] }

function closest(ids: string[] | undefined, a: Airport) {
  let best: { p: Place; d: number } | undefined;
  for (const id of ids ?? []) {
    const p = places.get(id);
    if (!p || !AIRPORT_CODES.has(p.code)) continue;
    const d = km(a.lat, a.lon, p.lat, p.lon);
    if (!best || d < best.d) best = { p, d };
  }
  return best;
}

const results: Result[] = picked.map((a) => {
  const flags: string[] = [];
  let method: Method = 'none';
  let hit = closest(iataIds.get(a.iata), a);
  if (hit && hit.d <= MATCH_KM) method = 'iata';
  else {
    if (hit) flags.push(`IATA 对上的记录相距 ${hit.d.toFixed(0)} km，未采用`);
    hit = a.icao ? closest(icaoIds.get(a.icao), a) : undefined;
    if (hit && hit.d <= MATCH_KM) method = 'icao';
    else {
      hit = undefined;
      for (const p of airportPlaces) {
        if (Math.abs(p.lat - a.lat) > 0.2) continue;
        const d = km(a.lat, a.lon, p.lat, p.lon);
        if (d <= NEAREST_KM && (!hit || d < hit.d)) hit = { p, d };
      }
      if (hit) method = 'nearest';
    }
  }
  let tz = hit?.p.tz ?? '';
  const zones = countryZones.get(a.country);
  if (!tz && zones?.size === 1) { tz = [...zones][0] ?? ''; method = 'country'; }
  if (tz && zones && !zones.has(tz)) flags.push(`时区 ${tz} 不在 ${a.country} 的时区表里`);
  if (tz && zones?.size === 1 && !zones.has(tz)) flags.push('单时区国家但不一致');
  return { a, method, ...(hit ? { place: hit.p, distance: hit.d } : {}), tz, flags, zh: [] };
});

// ---------- 4. Chinese names ----------
const resultById = new Map(results.filter((r) => r.place).map((r) => [r.place?.id ?? '', r]));
await eachLine(altFile, (c) => {
  const [, id, lang, name, preferred, , , historic] = c;
  if (!id || !lang || !name || historic === '1' || !ZH.has(lang)) return;
  resultById.get(id)?.zh.push({ lang, name, preferred: preferred === '1' });
});

// ---------- 5. report ----------
const n = results.length;
const count = (f: (r: Result) => boolean) => results.filter(f).length;
const withTz = count((r) => !!r.tz);
const zhAny = count((r) => r.zh.length > 0);
const zhSimp = count((r) => r.zh.some((z) => SIMPLIFIED.has(z.lang)));
const zhPlain = count((r) => r.zh.some((z) => z.lang === 'zh'));
const large = results.filter((r) => r.a.type === 'large_airport');
const zhName = (r: Result) =>
  (r.zh.find((z) => SIMPLIFIED.has(z.lang) && z.preferred) ?? r.zh.find((z) => SIMPLIFIED.has(z.lang)) ?? r.zh.find((z) => z.lang === 'zh') ?? r.zh[0])?.name ?? '';

const lines: string[] = [];
const say = (s = '') => { lines.push(s); console.log(s); };
say(`# 机场数据覆盖率（${new Date().toISOString().slice(0, 10)}）`);
say();
say(`OurAirports 记录 ${all.length}；有三字代码 ${withIata.length}；有定期航班且为大中小机场 ${n}（大 ${byType.large_airport ?? 0}、中 ${byType.medium_airport ?? 0}、小 ${byType.small_airport ?? 0}）；三字代码重复 ${dupes.length} 组${dupes.length ? `：${dupes.map(([c, k]) => `${c}×${k}`).join('、')}` : ''}`);
say(`GeoNames：三字代码别名 ${iataIds.size} 个，四字代码 ${icaoIds.size} 个，机场类地点 ${airportPlaces.length} 个`);
say();
say('| 指标 | 数量 | 比例 |');
say('| --- | --- | --- |');
for (const m of ['iata', 'icao', 'nearest', 'country', 'none'] as const) say(`| 匹配方式：${m} | ${count((r) => r.method === m)} | ${pct(count((r) => r.method === m), n)} |`);
say(`| 有时区 | ${withTz} | ${pct(withTz, n)} |`);
say(`| 时区有疑点 | ${count((r) => r.flags.some((f) => f.includes('时区')))} | ${pct(count((r) => r.flags.some((f) => f.includes('时区'))), n)} |`);
say(`| 有中文名（任一写法） | ${zhAny} | ${pct(zhAny, n)} |`);
say(`| 有明确简体中文名 | ${zhSimp} | ${pct(zhSimp, n)} |`);
say(`| 只能确定是「zh」 | ${zhPlain} | ${pct(zhPlain, n)} |`);
say(`| 大型机场有中文名 | ${large.filter((r) => r.zh.length).length} / ${large.length} | ${pct(large.filter((r) => r.zh.length).length, large.length)} |`);
say();
say('## 抽查');
say();
say('| 代码 | OurAirports 名称 | 国家 | 匹配 | 距离 km | 时区 | GeoNames 中文名 | 疑点 |');
say('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const code of SPOT) {
  const r = results.find((x) => x.a.iata === code);
  if (!r) { say(`| ${code} | 不在筛选后的清单里 | | | | | | |`); continue; }
  say(`| ${code} | ${r.a.name} | ${r.a.country} | ${r.method} | ${r.distance?.toFixed(1) ?? ''} | ${r.tz} | ${zhName(r)} | ${r.flags.join('；')} |`);
}
say();
say('## 有疑点或没对上的（前 40 条）');
say();
for (const r of results.filter((x) => x.method === 'none' || x.flags.length).slice(0, 40)) {
  say(`- ${r.a.iata} ${r.a.name}（${r.a.country}）：${r.method}${r.flags.length ? `；${r.flags.join('；')}` : ''}`);
}
writeFileSync(path.join(dir, 'coverage.md'), `${lines.join('\n')}\n`);
writeFileSync(
  path.join(dir, 'coverage.json'),
  JSON.stringify(results.map((r) => ({ iata: r.a.iata, method: r.method, tz: r.tz, distance: r.distance, geonameid: r.place?.id, zh: r.zh, flags: r.flags }))),
);
