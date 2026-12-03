import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'packages/design/src/generated');
const check = process.argv.includes('--check');
const read = (p) => readFile(path.join(root, p), 'utf8');

const header = '// 由 scripts/generate-design.mjs 生成，勿手改。来源：app-design 与 design-system。\n\n';
const px = (v) => Number(String(v).replace('px', ''));
const json = (v) => JSON.stringify(v, null, 2);

async function buildTokens() {
  const t = JSON.parse(await read('app-design/tokens/app-tokens.json'));
  const pick = (theme) => Object.fromEntries(Object.entries(t.color).map(([k, v]) => [k, v[theme]]));
  const typeStyles = Object.fromEntries(
    Object.entries(t.type.styles).map(([name, s]) => {
      const fontSize = px(s.fontSize);
      const em = s.letterSpacing.endsWith('em') ? Number(s.letterSpacing.slice(0, -2)) : 0;
      return [
        name,
        {
          family: s.family,
          fontSize,
          lineHeight: px(s.lineHeight),
          fontWeight: String(s.fontWeight),
          letterSpacing: Math.round(fontSize * em * 1000) / 1000,
        },
      ];
    }),
  );
  const strip = (group, prefix, f) =>
    Object.fromEntries(Object.entries(t[group]).map(([k, v]) => [k.replace(prefix, ''), f(v.value)]));
  const size = (k) => px(t.size[k].value);
  const [toggleW, toggleH] = t.size.toggle.value.replace('px', '').split('x').map(Number);
  const sizes = {
    touchMin: size('touch-min'),
    buttonLg: size('button-lg'),
    buttonMd: size('button-md'),
    field: size('field-height'),
    listRow: size('list-row-min'),
    chip: size('chip-visual'),
    toggleWidth: toggleW,
    toggleHeight: toggleH,
    navRoot: size('nav-root'),
    navSub: size('nav-sub'),
    tabItem: size('tab-item'),
    otpCell: size('otp-cell'),
    calendarCell: size('calendar-cell'),
    gutter: size('gutter'),
  };
  return (
    header +
    `export const colors = ${json({ light: pick('light'), dark: pick('dark') })} as const;\n\n` +
    'export type ThemeName = keyof typeof colors;\n' +
    "export type ColorToken = keyof (typeof colors)['light'];\n\n" +
    `export const space = ${json(strip('spacing', 'space-', px))} as const;\n\n` +
    `export const radius = ${json(strip('radius', 'radius-', px))} as const;\n\n` +
    `export const shadows = ${json(strip('shadow', 'shadow-', (v) => v))} as const;\n\n` +
    `export const typeStyles = ${json(typeStyles)} as const;\n\n` +
    'export type TypeStyle = keyof typeof typeStyles;\n\n' +
    `export const sizes = ${json(sizes)} as const;\n`
  );
}

async function buildIcons() {
  const icons = {};
  const ts = await read('design-system/project/components/src/icons.ts');
  for (const m of ts.matchAll(/^\s*'?([a-z][a-z-]*)'?:\s*'([^']+)',$/gm)) icons[m[1]] = m[2];
  const dir = 'app-design/icons';
  for (const file of (await readdir(path.join(root, dir))).filter((f) => f.endsWith('.svg')).sort()) {
    const d = (await read(`${dir}/${file}`)).match(/<path d="([^"]+)"/)?.[1];
    const name = file.replace('.svg', '');
    if (!d) throw new Error(`no path in ${file}`);
    if (icons[name]) throw new Error(`icon ${name} already exists in the design system`);
    icons[name] = d;
  }
  return header + `export const icons = ${json(icons)} as const;\n\nexport type IconName = keyof typeof icons;\n`;
}

async function buildCopy() {
  const { strings } = JSON.parse(await read('app-design/copy.zh-CN.json'));
  const flat = Object.fromEntries(Object.entries(strings).map(([k, v]) => [k, v.text]));
  return header + `export const copyZhCN = ${json(flat)} as const;\n\nexport type CopyKey = keyof typeof copyZhCN;\n`;
}

const files = { 'tokens.ts': await buildTokens(), 'icons.ts': await buildIcons(), 'copy.ts': await buildCopy() };
await mkdir(outDir, { recursive: true });
let stale = 0;
for (const [name, content] of Object.entries(files)) {
  const target = path.join(outDir, name);
  if (check) {
    const current = await readFile(target, 'utf8').catch(() => '');
    if (current !== content) {
      stale++;
      console.error(`outdated: packages/design/src/generated/${name}`);
    }
  } else {
    await writeFile(target, content);
  }
}
if (stale) {
  console.error('run: npm run gen:design');
  process.exit(1);
}
console.log(check ? 'design package is up to date' : `wrote ${Object.keys(files).join(', ')}`);
