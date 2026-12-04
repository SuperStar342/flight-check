import type { Page } from '@playwright/test';

export interface AuditReport {
  texts: number;
  icons: number;
  controls: number;
  minText: number;
  minIcon: number;
  overflow: string[];
  clipped: string[];
  overlap: string[];
  small: string[];
  contrast: string[];
  notMono: string[];
  unnamed: string[];
}

export async function scaleText(page: Page, factor: number): Promise<void> {
  await page.evaluate((k) => {
    const targets = [...document.querySelectorAll<HTMLElement>('[dir="auto"], input')].map((el) => {
      const s = getComputedStyle(el);
      return { el, size: Number.parseFloat(s.fontSize) * k, line: Number.parseFloat(s.lineHeight) * k };
    });
    for (const { el, size, line } of targets) {
      el.style.fontSize = `${size}px`;
      el.style.lineHeight = `${line}px`;
    }
  }, factor);
}

export function audit(page: Page): Promise<AuditReport> {
  return page.evaluate(() => {
    type Rgb = [number, number, number, number];
    const parse = (v: string): Rgb | null => {
      const m = /rgba?\(([^)]+)\)/.exec(v);
      if (!m?.[1]) return null;
      const p = m[1].split(/[ ,/]+/).map(Number);
      return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p[3] ?? 1];
    };
    const channel = (v: number) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    const lum = (c: Rgb) => 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
    const ratio = (a: Rgb, b: Rgb) => {
      const [x, y] = [lum(a), lum(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    const background = (el: Element): Rgb => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c[3] > 0.9) return c;
      }
      return [255, 255, 255, 1];
    };
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const where = (el: Element) => {
      const section = el.closest('[data-testid^="section-"]')?.getAttribute('data-testid')?.slice(8) ?? '';
      return `${section}:${(el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).trim().slice(0, 24)}`;
    };

    const report: AuditReport = {
      texts: 0, icons: 0, controls: 0, minText: 99, minIcon: 99,
      overflow: [], clipped: [], overlap: [], small: [], contrast: [], notMono: [], unnamed: [],
    };
    const width = document.documentElement.clientWidth;
    const amount = /(?:[A-Z]{2})?[¥$€]\d[\d,]*(?:\.\d+)?|\d+(?:\.\d+)?%/;
    const boxes: { label: string; l: number; t: number; r: number; b: number }[] = [];
    // With a sheet open, what lies under its scrim is not readable: check the sheet only.
    const dialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter(shown);
    const root = dialogs[dialogs.length - 1] ?? document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      const value = node.textContent?.trim();
      if (!el || !value || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TITLE'].includes(el.tagName) || !shown(el)) continue;
      report.texts++;
      const style = getComputedStyle(el);
      const color = parse(style.color);
      if (color) {
        const r = ratio(color, background(el));
        report.minText = Math.min(report.minText, r);
        if (r < 4.5) report.contrast.push(`${where(el)} ${r.toFixed(2)}`);
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      // Text scrolled out of a scroll area is hidden by it; only the visible part can overlap anything.
      let view = { t: -Infinity, b: Infinity };
      for (let e: Element | null = el.parentElement; e; e = e.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(e).overflowY)) {
          const r = e.getBoundingClientRect();
          view = { t: Math.max(view.t, r.top), b: Math.min(view.b, r.bottom) };
        }
      }
      for (const box of range.getClientRects()) {
        if (box.left < -0.5 || box.right > width + 0.5) report.overflow.push(where(el));
        const t = Math.max(box.top + box.height * 0.2, view.t);
        const b = Math.min(box.bottom - box.height * 0.2, view.b);
        if (b > t) boxes.push({ label: where(el), l: box.left, t, r: box.right, b });
      }
      if (style.overflow !== 'visible' && el.scrollWidth > el.clientWidth + 1) report.clipped.push(where(el));
      if (amount.test(value) && !style.fontFamily.includes('JetBrains Mono')) report.notMono.push(`${where(el)} «${value}»`);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (!a || !b) continue;
        if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1.5) {
          report.overlap.push(`${a.label} × ${b.label}`);
        }
      }
    }
    for (const path of root.querySelectorAll('svg path[stroke]')) {
      if (!shown(path.closest('svg') ?? path) || path.getAttribute('d')?.includes('H358')) continue;
      const color = parse(getComputedStyle(path).stroke);
      if (!color) continue;
      report.icons++;
      const r = ratio(color, background(path));
      report.minIcon = Math.min(report.minIcon, r);
      if (r < 3) report.contrast.push(`icon ${where(path)} ${r.toFixed(2)}`);
    }
    for (const el of root.querySelectorAll('button, a[href], input, [role="button"], [role="link"], [role="switch"], [role="radio"], [role="tab"]')) {
      if (!shown(el)) continue;
      report.controls++;
      const r = el.getBoundingClientRect();
      if (r.width < 43.9 || r.height < 43.9) report.small.push(`${where(el)} ${r.width.toFixed(0)}x${r.height.toFixed(0)}`);
      if (r.left < -0.5 || r.right > width + 0.5) report.overflow.push(`control ${where(el)}`);
      const name = el.getAttribute('aria-label') ?? el.textContent ?? '';
      if (!name.trim()) report.unnamed.push(where(el));
    }
    return report;
  });
}
