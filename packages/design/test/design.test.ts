import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colors, copyZhCN, icons, radius, sizes, space, t, typeStyles } from '../src/index.ts';

const source = JSON.parse(readFileSync(new URL('../../../design-system/project/tokens.json', import.meta.url), 'utf8')) as {
  color: { tokens: { name: string; value: { light: string; dark: string } }[] };
  spacing: { tokens: { name: string; value: string }[] };
  radius: { tokens: { name: string; value: string }[] };
  type: { groups: { styles: { name: string; fontSize: string }[] }[] };
};

describe('tokens', () => {
  it('equal the design system values', () => {
    for (const { name, value } of source.color.tokens) {
      expect(colors.light[name as keyof typeof colors.light]).toBe(value.light);
      expect(colors.dark[name as keyof typeof colors.dark]).toBe(value.dark);
    }
    for (const { name, value } of source.spacing.tokens) {
      expect(`${space[name.replace('space-', '') as unknown as keyof typeof space]}px`).toBe(value);
    }
    for (const { name, value } of source.radius.tokens) {
      expect(`${radius[name.replace('radius-', '') as keyof typeof radius]}px`).toBe(value);
    }
    for (const s of source.type.groups.flatMap((g) => g.styles)) {
      expect(`${typeStyles[s.name as keyof typeof typeStyles].fontSize}px`).toBe(s.fontSize);
    }
  });

  it('only add scrim on top of the design system', () => {
    const known = new Set(source.color.tokens.map((x) => x.name));
    expect(Object.keys(colors.light).filter((k) => !known.has(k))).toEqual(['scrim']);
  });

  it('keep every control at or above the touch minimum', () => {
    for (const k of ['buttonLg', 'buttonMd', 'field', 'listRow', 'navRoot', 'navSub', 'tabItem', 'otpCell', 'calendarCell'] as const) {
      expect(sizes[k]).toBeGreaterThanOrEqual(sizes.touchMin);
    }
  });
});

describe('contrast', () => {
  const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (hex: string) => {
    const n = Number.parseInt(hex.slice(1), 16);
    return 0.2126 * channel((n >> 16) / 255) + 0.7152 * channel(((n >> 8) & 255) / 255) + 0.0722 * channel((n & 255) / 255);
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const pairs = (
    JSON.parse(readFileSync(new URL('../../../app-design/tokens/contrast.json', import.meta.url), 'utf8')) as {
      pairs: { fg: keyof typeof colors.light; bg: keyof typeof colors.light; need: number }[];
    }
  ).pairs;

  it.each(['light', 'dark'] as const)('meets every documented pair in %s', (theme) => {
    expect(pairs.length).toBeGreaterThan(40);
    for (const { fg, bg, need } of pairs) {
      expect([fg, bg, ratio(colors[theme][fg], colors[theme][bg]) >= need]).toEqual([fg, bg, true]);
    }
  });
});

describe('icons', () => {
  it('contain 40 from the design system plus 11 for the app', () => {
    expect(Object.keys(icons)).toHaveLength(51);
    for (const d of Object.values(icons)) expect(d).toMatch(/^M/);
  });
});

describe('copy', () => {
  it('fills variables', () => {
    expect(t('b.seg.active', { n: 5 })).toBe('进行中 5');
    expect(t('c12.title', { limit: 10 })).toBe('已达到 10 个监测上限');
    expect(t('a1.title')).toBe('记下航线，替你看着价格');
  });

  it('has no empty strings and no platform logos or emoji', () => {
    for (const [k, v] of Object.entries(copyZhCN)) {
      expect([k, v.trim().length > 0]).toEqual([k, true]);
      expect([k, /\p{Extended_Pictographic}/u.test(v)]).toEqual([k, false]);
    }
  });

  it('never promises what the product must not promise', () => {
    for (const [k, v] of Object.entries(copyZhCN)) {
      expect([k, /全网最低|第一时间|最低价保证/.test(v)]).toEqual([k, false]);
      if (v.includes('全平台比价')) expect([k, v.includes('不是全平台比价')]).toEqual([k, true]);
    }
  });
});
