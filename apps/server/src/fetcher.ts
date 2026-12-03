// 抓价调度（计划书 5.3、7.3）：到点领取查询键，向数据源查询，归类、记录、更新健康度和下次时间。
import {
  classify,
  DEFAULT_FETCH_PARAMS,
  nextCheckAt,
  nextHealth,
  type FareResult,
  type FareSource,
  type FetchParams,
  type HealthState,
  type RouteQuery,
} from '@flightcheck/domain';
import type { Pool } from 'pg';
import type { Alerts } from './alerts.ts';

const LEASE_MS = 30_000;
const SEARCH_TIMEOUT_MS = 25_000; // under the lease, so a slow source cannot outlive it

interface ClaimedRow {
  id: string;
  attempt: string;
  origin: string;
  destination: string;
  depart_date: string;
  return_date: string | null;
  cabin: RouteQuery['cabin'];
  adults: number;
  currency: string;
  health: HealthState;
  ever_priced: boolean;
  consecutive_empty: number;
  consecutive_failures: number;
  confirming_minor: string | null;
}

export interface FetcherOptions {
  readonly pool: Pool;
  readonly source: FareSource;
  readonly now: () => number;
  readonly random?: () => number;
  readonly params?: FetchParams;
  readonly searchTimeoutMs?: number;
  /** Judges each new valid price in the same transaction (7.4). */
  readonly alerts?: Alerts;
}

export interface TickResult {
  readonly expired: number;
  readonly checked: number;
}

export class Fetcher {
  readonly #pool: Pool;
  readonly #source: FareSource;
  readonly #now: () => number;
  readonly #random: () => number;
  readonly #params: FetchParams;
  readonly #timeoutMs: number;
  readonly #alerts: Alerts | null;

  constructor({ pool, source, now, random = Math.random, params = DEFAULT_FETCH_PARAMS, searchTimeoutMs = SEARCH_TIMEOUT_MS, alerts }: FetcherOptions) {
    this.#alerts = alerts ?? null;
    this.#pool = pool;
    this.#source = source;
    this.#now = now;
    this.#random = random;
    this.#params = params;
    this.#timeoutMs = searchTimeoutMs;
  }

  /** MS-07: monitors whose expiry has passed end; query keys nobody monitors stop being scheduled (7.3 skip). */
  async expire(): Promise<number> {
    const now = new Date(this.#now());
    const { rowCount } = await this.#pool.query(
      `update monitors set status = 'ended', end_reason = 'expired', ended_at = $1
        where status in ('active', 'paused') and expires_at <= $1`,
      [now],
    );
    await this.#pool.query(
      `update query_keys q set next_check_at = null
        where next_check_at is not null
          and not exists (select 1 from monitors m where m.query_key_id = q.id and m.status = 'active')`,
    );
    return rowCount ?? 0;
  }

  /**
   * Claims due query keys. A key is claimed by one worker at a time (lease); a crashed worker's
   * lease runs out and the key becomes due again. Order follows F-10: nearest departure first,
   * then the longest without a valid price.
   */
  async claim(limit: number): Promise<ClaimedRow[]> {
    const now = new Date(this.#now());
    const { rows } = await this.#pool.query<ClaimedRow>(
      `with due as (
         select q.id from query_keys q
          where q.next_check_at <= $1
            and (q.lease_until is null or q.lease_until < $1)
            and exists (select 1 from monitors m where m.query_key_id = q.id and m.status = 'active' and m.expires_at > $1)
          order by q.depart_date, q.last_valid_at nulls first, q.next_check_at
          limit $2
          for update skip locked)
       update query_keys q set lease_until = $3
         from due where q.id = due.id
       returning q.id, gen_random_uuid() as attempt, q.origin, q.destination,
                 to_char(q.depart_date, 'YYYY-MM-DD') as depart_date, to_char(q.return_date, 'YYYY-MM-DD') as return_date,
                 q.cabin, q.adults, q.currency, q.health, q.ever_priced, q.consecutive_empty, q.consecutive_failures, q.confirming_minor`,
      [now, limit, new Date(this.#now() + LEASE_MS)],
    );
    return rows;
  }

  async #search(query: RouteQuery): Promise<FareResult> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<FareResult>((resolve) => {
      timer = setTimeout(() => resolve({ kind: 'error', retryable: true, reason: 'timeout' }), this.#timeoutMs);
    });
    try {
      return await Promise.race([this.#source.search(query).catch((): FareResult => ({ kind: 'error', retryable: true, reason: 'exception' })), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Runs one claimed query and records the outcome in a single transaction. */
  async check(row: ClaimedRow): Promise<void> {
    const query: RouteQuery = {
      origin: row.origin,
      destination: row.destination,
      departDate: row.depart_date,
      returnDate: row.return_date,
      cabin: row.cabin,
      adults: row.adults,
      currency: row.currency,
    };
    const result = await this.#search(query);
    const now = this.#now();
    const recent = await this.#pool.query<{ amount_minor: string }>(
      `select amount_minor from observations where query_key_id = $1 and kind = 'valid' order by price_time desc limit $2`,
      [row.id, this.#params.outlierWindow],
    );
    const obs = classify(result, query, {
      now,
      sourceKind: this.#source.declaration.kind,
      recentValid: recent.rows.map((r) => Number(r.amount_minor)),
      confirming: row.confirming_minor === null ? null : Number(row.confirming_minor),
      params: this.#params,
    });
    const health = nextHealth(
      { state: row.health, everPriced: row.ever_priced, emptyStreak: row.consecutive_empty, failStreak: row.consecutive_failures },
      obs.kind,
      this.#params,
    );
    const next = nextCheckAt(obs.kind, health.failStreak, now, this.#random(), this.#params);
    const client = await this.#pool.connect();
    try {
      await client.query('begin');
      const inserted = await client.query<{ id: string }>(
        `insert into observations (query_key_id, attempt, source, kind, amount_minor, currency, price_time, checked_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict (query_key_id, attempt) do nothing
         returning id`,
        [row.id, row.attempt, this.#source.declaration.id, obs.kind, obs.amountMinor, obs.currency, obs.priceTime === null ? null : new Date(obs.priceTime), new Date(now)],
      );
      if (inserted.rowCount === 1) {
        await client.query(
          `update query_keys set health = $2, ever_priced = $3, consecutive_empty = $4, consecutive_failures = $5,
                  next_check_at = $6, lease_until = null, last_checked_at = $7,
                  last_valid_at = case when $8 then $7 else last_valid_at end,
                  confirming_minor = $9
            where id = $1`,
          [row.id, health.state, health.everPriced, health.emptyStreak, health.failStreak, new Date(next), new Date(now), obs.kind === 'valid', obs.kind === 'suspect' ? obs.amountMinor : null],
        );
        if (result.kind === 'offers' && (obs.kind === 'valid' || obs.kind === 'stale')) {
          await client.query(
            `insert into offers (query_key_id, source, checked_at, offers) values ($1, $2, $3, $4)
             on conflict (query_key_id) do update set source = excluded.source, checked_at = excluded.checked_at, offers = excluded.offers`,
            [row.id, this.#source.declaration.id, new Date(now), JSON.stringify(result.offers.filter((o) => o.currency === query.currency))],
          );
        }
        // Before the start price is set: a monitor without one is on its first price (A-12).
        await this.#alerts?.onObservation(client, {
          keyId: row.id,
          observationId: inserted.rows[0]?.id as string,
          kind: obs.kind,
          amountMinor: obs.amountMinor,
          currency: obs.currency,
          previousHealth: row.health,
          everPriced: row.ever_priced,
        });
        if (obs.kind === 'valid') {
          // HS-01: the first valid price after a monitor starts is its start price (A-01).
          await client.query(
            `update monitors set start_price_minor = $2 where query_key_id = $1 and start_price_minor is null and status <> 'ended'`,
            [row.id, obs.amountMinor],
          );
        }
      }
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** One scheduler round: expire, then check up to `limit` due keys, `concurrency` at a time. */
  async tick(limit = this.#source.declaration.limits.perMinute, concurrency = 8): Promise<TickResult> {
    const expired = await this.expire();
    const claimed = await this.claim(limit);
    let index = 0;
    const worker = async () => {
      while (index < claimed.length) {
        const row = claimed[index++] as ClaimedRow;
        await this.check(row);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, claimed.length) }, worker));
    return { expired, checked: claimed.length };
  }

  /** Makes a query key due now (F-09 refresh, MS-06 resume). */
  async dueNow(queryKeyId: string): Promise<void> {
    await this.#pool.query(`update query_keys set next_check_at = $2 where id = $1`, [queryKeyId, new Date(this.#now())]);
  }
}
