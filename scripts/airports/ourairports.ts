// OurAirports 的 CSV 读取与筛选，供 coverage.ts、review-zh.ts 共用。

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** CSV rows as objects keyed by the header line. */
export function records(text: string): Record<string, string>[] {
  const [head = [], ...rest] = parseCsv(text);
  return rest.filter((r) => r.length >= head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export interface Airport {
  iata: string;
  icao: string;
  name: string;
  type: string;
  country: string;
  city: string;
  scheduled: boolean;
  lat: number;
  lon: number;
}

export const AIRPORT_TYPES = new Set(['large_airport', 'medium_airport', 'small_airport']);

/** Every OurAirports record that has a three-letter IATA code. */
export function iataAirports(text: string): Airport[] {
  return records(text)
    .filter((r) => /^[A-Z]{3}$/.test(r.iata_code ?? ''))
    .map((r) => ({
      iata: r.iata_code ?? '',
      icao: r.icao_code ?? '',
      name: r.name ?? '',
      type: r.type ?? '',
      country: r.iso_country ?? '',
      city: r.municipality ?? '',
      scheduled: r.scheduled_service === 'yes',
      lat: Number(r.latitude_deg),
      lon: Number(r.longitude_deg),
    }));
}

/** The airports FlightCheck offers: scheduled passenger service at a large, medium or small airport. */
export const isOffered = (a: Airport) => a.scheduled && AIRPORT_TYPES.has(a.type);
