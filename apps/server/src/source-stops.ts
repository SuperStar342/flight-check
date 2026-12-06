// F-13：数据源终止的登记。只由我们手工登记（npm run source:stop），程序不根据失败或 F-11 自行判定。
import type { Pool } from 'pg';

export const ROUTE = /^[A-Z]{3}-[A-Z]{3}$/;

export interface SourceStopRecord {
  readonly id: string;
  readonly source: string;
  /** null: the whole source. */
  readonly routes: readonly string[] | null;
  readonly effectiveAt: string;
  readonly note: string;
  readonly processedAt: string | null;
  readonly ended: number | null;
  readonly liftedAt: string | null;
}

interface Row {
  id: string;
  source: string;
  routes: string[] | null;
  effective_at: Date;
  note: string;
  processed_at: Date | null;
  ended: number | null;
  lifted_at: Date | null;
}

const view = (r: Row): SourceStopRecord => ({
  id: r.id,
  source: r.source,
  routes: r.routes,
  effectiveAt: r.effective_at.toISOString(),
  note: r.note,
  processedAt: r.processed_at?.toISOString() ?? null,
  ended: r.ended,
  liftedAt: r.lifted_at?.toISOString() ?? null,
});

export async function recordStop(pool: Pool, s: { source: string; routes: readonly string[] | null; effectiveAt: number; note: string }): Promise<SourceStopRecord> {
  if (!/^[a-z0-9-]{2,40}$/.test(s.source)) throw new Error('source must be the source id, e.g. travelpayouts');
  if (s.routes !== null && (s.routes.length === 0 || !s.routes.every((r) => ROUTE.test(r)))) throw new Error('routes must look like PEK-SHA');
  if (!Number.isFinite(s.effectiveAt)) throw new Error('effective time is not a valid time');
  const { rows } = await pool.query<Row>(
    `insert into source_stops (source, routes, effective_at, note) values ($1, $2, $3, $4) returning *`,
    [s.source, s.routes === null ? null : [...new Set(s.routes)], new Date(s.effectiveAt), s.note],
  );
  return view(rows[0] as Row);
}

export async function listStops(pool: Pool): Promise<SourceStopRecord[]> {
  const { rows } = await pool.query<Row>(`select * from source_stops order by effective_at desc, recorded_at desc`);
  return rows.map(view);
}

/** Withdraws a stop recorded by mistake, only while it has not been applied. */
export async function cancelStop(pool: Pool, id: string): Promise<boolean> {
  const { rowCount } = await pool.query(`delete from source_stops where id = $1 and processed_at is null`, [id]);
  return rowCount === 1;
}

/** F-16: the same source supplies prices again. New monitors are allowed; ended ones stay ended (M-07). */
export async function liftStop(pool: Pool, id: string, at: number): Promise<boolean> {
  const { rowCount } = await pool.query(`update source_stops set lifted_at = $2 where id = $1 and routes is null and lifted_at is null`, [id, new Date(at)]);
  return rowCount === 1;
}
