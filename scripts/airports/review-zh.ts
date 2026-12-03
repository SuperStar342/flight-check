// 机场中文名核对表：把人工起草的中文名（apps/server/data/airport-names.zh-CN.csv）
// 与 OurAirports 的英文名、GeoNames 的中文名放在一起，并检查代码、繁体字、重复等问题。
// 用法：node scripts/airports/review-zh.ts [数据目录，默认 .local/airport-data]
// 需要先跑过 coverage.ts（读取它生成的 coverage.json）。输出 docs/机场中文名核对表.md。
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iataAirports, isOffered, records } from './ourairports.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.resolve(process.argv[2] ?? path.join(root, '.local', 'airport-data'));
const namesFile = path.join(root, 'apps', 'server', 'data', 'airport-names.zh-CN.csv');
const outFile = path.join(root, 'docs', '机场中文名核对表.md');

// 常见的只用于繁体的字。出现即提示，不代表一定写错。
const TRADITIONAL = new Set([...'機場國際東灣門臺陽龍鳳廣華蘭蘇羅亞爾區島橋鄉維語馬達頓倫歐麥萊衛約紐雙濟漢進運鐵聖奧蓋']);
const SIMPLIFIED_TAGS = new Set(['zh-CN', 'zh-Hans', 'zh-SG']);

interface Row { iata: string; region: string; city: string; name: string; aliases: string; status: string; note: string }
interface Coverage { iata: string; zh: { lang: string; name: string; preferred: boolean }[] }

const rows = records(readFileSync(namesFile, 'utf8')) as unknown as Row[];
const airports = new Map(iataAirports(readFileSync(path.join(dir, 'ourairports', 'airports.csv'), 'utf8')).map((a) => [a.iata, a]));
const coverage = new Map((JSON.parse(readFileSync(path.join(dir, 'coverage.json'), 'utf8')) as Coverage[]).map((c) => [c.iata, c]));

const reference = (code: string) => {
  const zh = coverage.get(code)?.zh ?? [];
  return (zh.find((z) => SIMPLIFIED_TAGS.has(z.lang) && z.preferred) ?? zh.find((z) => SIMPLIFIED_TAGS.has(z.lang)) ?? zh.find((z) => z.lang === 'zh') ?? zh[0])?.name ?? '';
};

const problems = new Map<string, string[]>();
const flag = (code: string, text: string) => problems.set(code, [...(problems.get(code) ?? []), text]);
const seen = new Set<string>();
for (const r of rows) {
  const a = airports.get(r.iata);
  if (!/^[A-Z]{3}$/.test(r.iata)) flag(r.iata, '代码格式不对');
  if (seen.has(r.iata)) flag(r.iata, '代码重复');
  seen.add(r.iata);
  if (!a) flag(r.iata, 'OurAirports 里没有这个代码');
  else if (!isOffered(a)) flag(r.iata, `OurAirports 显示${a.scheduled ? '' : '没有定期航班、'}类型为 ${a.type}，不在可选清单里`);
  if (!r.city || !r.name) flag(r.iata, '城市或名称为空');
  const trad = [...`${r.city}${r.name}${r.aliases}`].filter((ch) => TRADITIONAL.has(ch));
  if (trad.length) flag(r.iata, `含繁体字：${[...new Set(trad)].join('')}`);
}

const cities = rows.reduce((m, r) => m.set(r.city, [...(m.get(r.city) ?? []), r.iata]), new Map<string, string[]>());
const multi = [...cities].filter(([, codes]) => codes.length > 1);
const regions = [...new Set(rows.map((r) => r.region))];
const statusCount = rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
const cell = (s: string) => s.replace(/\|/g, '、');

const out: string[] = [];
out.push('# 机场中文名核对表');
out.push('');
out.push(`由 \`scripts/airports/review-zh.ts\` 生成，${new Date().toISOString().slice(0, 10)}。数据：[airport-names.zh-CN.csv](../apps/server/data/airport-names.zh-CN.csv)。`);
out.push('');
out.push('**中文名由 Claude 起草，全部待核对。** 核对时请看「中文名」「城市」两列；英文名来自 OurAirports，GeoNames 一列只作参考（常为繁体或港台译名）。改动请直接改 CSV，核对过的把状态改成「已核对」。');
out.push('');
out.push(`共 ${rows.length} 个机场，${cities.size} 个城市；状态：${Object.entries(statusCount).map(([k, v]) => `${k} ${v}`).join('，')}；有问题 ${problems.size} 个。`);
out.push('');
out.push('## 需要先处理的问题');
out.push('');
if (problems.size === 0) out.push('没有。');
for (const [code, list] of problems) out.push(`- ${code}：${list.join('；')}`);
out.push('');
out.push('## 一个城市对应多个机场（搜城市名时一起出现）');
out.push('');
out.push(multi.map(([c, codes]) => `${c}：${codes.join('、')}`).join('；'));
for (const region of regions) {
  out.push('');
  out.push(`## ${region}`);
  out.push('');
  out.push('| 代码 | 城市 | 中文名（起草） | 别名 | 英文名（OurAirports） | GeoNames 参考 | 备注 |');
  out.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rows.filter((x) => x.region === region)) {
    const notes = [r.note, ...(problems.get(r.iata) ?? [])].filter(Boolean).join('；');
    out.push(`| ${r.iata} | ${cell(r.city)} | ${cell(r.name)} | ${cell(r.aliases)} | ${cell(airports.get(r.iata)?.name ?? '—')} | ${cell(reference(r.iata))} | ${cell(notes)} |`);
  }
}
writeFileSync(outFile, `${out.join('\n')}\n`);
console.log(`rows ${rows.length}, cities ${cities.size}, problems ${problems.size}`);
for (const [code, list] of problems) console.log(`  ${code}: ${list.join('; ')}`);
