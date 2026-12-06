// F-11 数据源整体状态：按最近 P-SOURCE-DOWN 内的请求判定异常与恢复，记下异常时段。
// F-16：整个来源已登记终止（F-13）时状态为 stopped，优先于异常。
import { DEFAULT_SOURCE_HEALTH, sourceVerdict, type SourceHealthParams } from '@flightcheck/domain';
import type { Pool } from 'pg';

export interface SourceState {
  readonly state: 'ok' | 'down' | 'stopped';
  /** When the current outage started, or when the stop took effect; null while ok. */
  readonly since: string | null;
}

export class SourceStatus {
  readonly #pool: Pool;
  readonly #now: () => number;
  readonly #source: string;
  readonly #params: SourceHealthParams;

  constructor(pool: Pool, now: () => number, sourceId: string, params = DEFAULT_SOURCE_HEALTH) {
    this.#pool = pool;
    this.#now = now;
    this.#source = sourceId;
    this.#params = params;
  }

  /** Re-judges the source from the last window of requests; opens or closes an outage. */
  async tick(): Promise<SourceState> {
    const now = this.#now();
    const from = new Date(now - this.#params.windowMs);
    const { rows } = await this.#pool.query<{ requests: number; failures: number; keys: number; first_failure: Date | null; first_success: Date | null }>(
      `select count(*)::int as requests,
              count(*) filter (where kind = 'error')::int as failures,
              count(distinct query_key_id)::int as keys,
              min(checked_at) filter (where kind = 'error') as first_failure,
              min(checked_at) filter (where kind <> 'error') as first_success
         from observations where source = $1 and checked_at > $2 and checked_at <= $3`,
      [this.#source, from, new Date(now)],
    );
    const w = rows[0] ?? { requests: 0, failures: 0, keys: 0, first_failure: null, first_success: null };
    const verdict = sourceVerdict(w, this.#params);
    if (verdict === 'down') {
      await this.#pool.query(
        `insert into source_outages (source, started_at) values ($1, $2) on conflict (source) where ended_at is null do nothing`,
        [this.#source, w.first_failure ?? new Date(now)],
      );
    } else if (verdict === 'up') {
      await this.#pool.query(`update source_outages set ended_at = greatest(started_at, $2) where source = $1 and ended_at is null`, [
        this.#source,
        w.first_success ?? new Date(now),
      ]);
    }
    return this.current();
  }

  async current(): Promise<SourceState> {
    // F-16: a whole-source stop in effect and not lifted. Another source connected means another id, so it no longer applies.
    const stop = (
      await this.#pool.query<{ effective_at: Date }>(
        `select effective_at from source_stops where source = $1 and routes is null and lifted_at is null and effective_at <= $2 order by effective_at limit 1`,
        [this.#source, new Date(this.#now())],
      )
    ).rows[0];
    if (stop) return { state: 'stopped', since: stop.effective_at.toISOString() };
    const { rows } = await this.#pool.query<{ started_at: Date }>(`select started_at from source_outages where source = $1 and ended_at is null`, [this.#source]);
    const open = rows[0];
    return open ? { state: 'down', since: open.started_at.toISOString() } : { state: 'ok', since: null };
  }
}
