import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { utcOffsetMinutes } from '@flightcheck/domain';

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');

export interface Airport {
  readonly iata: string;
  readonly icao: string;
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly size: 'large' | 'medium' | 'small';
  readonly tz: string;
}

interface ChineseName {
  readonly city: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly verified: boolean;
}

export interface AirportView {
  readonly iata: string;
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly countryName: string;
  readonly timeZone: string;
  readonly utcOffsetMinutes: number;
  /** The Chinese name has not been reviewed yet (only served outside production). */
  readonly draft: boolean;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const row: string[] = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted && ch === '"' && line[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = !quoted;
      else if (ch === ',' && !quoted) { row.push(field); field = ''; }
      else field += ch;
    }
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const SIZE_RANK = { large: 0, medium: 1, small: 2 } as const;
const HAS_CJK = /[㐀-鿿]/;

export class AirportDirectory {
  private readonly byCode = new Map<string, Airport>();
  private readonly zh = new Map<string, ChineseName>();
  private readonly countries = new Intl.DisplayNames(['zh-CN'], { type: 'region' });

  constructor(airports: readonly Airport[], names: ReadonlyMap<string, ChineseName>, drafts: boolean) {
    for (const a of airports) this.byCode.set(a.iata, a);
    for (const [code, n] of names) if (this.byCode.has(code) && (n.verified || drafts)) this.zh.set(code, n);
  }

  /** Loads apps/server/data. Drafted Chinese names are only used when `drafts` is true. */
  static load(drafts: boolean): AirportDirectory {
    const { airports } = JSON.parse(readFileSync(path.join(dataDir, 'airports.json'), 'utf8')) as { airports: Airport[] };
    const [head = [], ...rows] = parseCsv(readFileSync(path.join(dataDir, 'airport-names.zh-CN.csv'), 'utf8'));
    const col = (row: string[], name: string) => row[head.indexOf(name)] ?? '';
    const names = new Map<string, ChineseName>();
    for (const r of rows) {
      names.set(col(r, 'iata'), {
        city: col(r, 'city'),
        name: col(r, 'name'),
        aliases: col(r, 'aliases').split('|').filter(Boolean),
        verified: col(r, 'status') === '已核对',
      });
    }
    return new AirportDirectory(airports, names, drafts);
  }

  get size() {
    return this.byCode.size;
  }

  get(code: string): Airport | undefined {
    return this.byCode.get(code);
  }

  view(code: string, nowMs: number): AirportView | undefined {
    const a = this.byCode.get(code);
    if (!a) return undefined;
    const zh = this.zh.get(code);
    return {
      iata: a.iata,
      name: zh?.name ?? a.name,
      city: zh?.city ?? a.city,
      country: a.country,
      countryName: this.countries.of(a.country) ?? a.country,
      timeZone: a.tz,
      utcOffsetMinutes: utcOffsetMinutes(nowMs, a.tz),
      draft: zh !== undefined && !zh.verified,
    };
  }

  /**
   * C2 search by code, Chinese city/alias/name, or English name/city.
   * Latin queries need two letters; one Chinese character is enough.
   */
  search(query: string, nowMs: number, limit = 20): AirportView[] {
    const q = query.trim();
    const cjk = HAS_CJK.test(q);
    if (!q || (!cjk && q.length < 2)) return [];
    const lower = q.toLowerCase();
    const upper = q.toUpperCase();
    const scored: { a: Airport; score: number }[] = [];
    for (const a of this.byCode.values()) {
      const zh = this.zh.get(a.iata);
      let score = 0;
      if (a.iata === upper) score = 100;
      else if (cjk && zh) {
        const words = [zh.city, ...zh.aliases];
        if (words.includes(q)) score = 90;
        else if (zh.name.startsWith(q) || words.some((w) => w.startsWith(q))) score = 80;
        else if (zh.name.includes(q)) score = 60;
      } else if (!cjk) {
        const city = a.city.toLowerCase();
        const name = a.name.toLowerCase();
        if (city === lower) score = 70;
        else if (city.startsWith(lower)) score = 55;
        else if (name.startsWith(lower)) score = 50;
        else if (name.includes(lower) || city.includes(lower)) score = 30;
        else if (/^[A-Z]{2}$/.test(upper) && a.iata.startsWith(upper)) score = 20;
      }
      if (score > 0) scored.push({ a, score });
    }
    scored.sort((x, y) => y.score - x.score || SIZE_RANK[x.a.size] - SIZE_RANK[y.a.size] || x.a.iata.localeCompare(y.a.iata));
    return scored.slice(0, limit).map(({ a }) => this.view(a.iata, nowMs) as AirportView);
  }
}
