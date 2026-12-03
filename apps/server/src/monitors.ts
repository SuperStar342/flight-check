import { createHash } from 'node:crypto';
import {
  checkWindow,
  DEFAULT_MONITOR_PARAMS,
  expiresAt,
  queryKey,
  validateCondition,
  validateQuery,
  type ConditionInput,
  type MonitorParams,
  type RouteQuery,
} from '@flightcheck/domain';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { AirportDirectory, AirportView } from './airports.ts';
import { HttpError } from './errors.ts';

export const monitorBody = z.strictObject({
  origin: z.string(),
  destination: z.string(),
  departDate: z.string(),
  returnDate: z.string().nullable(),
  cabin: z.enum(['economy', 'premium', 'business', 'first']),
  adults: z.number().int(),
  currency: z.string(),
  condition: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('target'), targetMinor: z.number() }),
    z.strictObject({ type: z.literal('drop'), dropPercent: z.number() }),
    z.strictObject({ type: z.literal('any') }),
  ]),
});
export type MonitorBody = z.infer<typeof monitorBody>;

export const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,64}$/;
const IDEMPOTENCY_TTL_MS = 24 * 3_600_000;

export interface MonitorView {
  readonly id: string;
  readonly status: 'active' | 'paused' | 'ended';
  readonly endReason: string | null;
  readonly query: RouteQuery;
  readonly origin: AirportView;
  readonly destination: AirportView;
  readonly condition: ConditionInput;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface Outcome {
  readonly status: number;
  readonly body: unknown;
}

interface MonitorRow {
  id: string;
  status: MonitorView['status'];
  end_reason: string | null;
  origin: string;
  destination: string;
  depart_date: string;
  return_date: string | null;
  cabin: RouteQuery['cabin'];
  adults: number;
  currency: string;
  type: ConditionInput['type'];
  target_minor: string | null;
  drop_percent: number | null;
  expires_at: Date;
  created_at: Date;
}

const SELECT = `
  select m.id, m.status, m.end_reason, q.origin, q.destination,
         to_char(q.depart_date, 'YYYY-MM-DD') as depart_date,
         to_char(q.return_date, 'YYYY-MM-DD') as return_date,
         q.cabin, q.adults, q.currency, c.type, c.target_minor, c.drop_percent, m.expires_at, m.created_at
    from monitors m
    join query_keys q on q.id = m.query_key_id
    join conditions c on c.monitor_id = m.id and c.is_current`;

export class Monitors {
  private readonly pool: Pool;
  private readonly airports: AirportDirectory;
  private readonly now: () => number;
  private readonly params: MonitorParams;

  constructor(pool: Pool, airports: AirportDirectory, now: () => number, params: MonitorParams = DEFAULT_MONITOR_PARAMS) {
    this.pool = pool;
    this.airports = airports;
    this.now = now;
    this.params = params;
  }

  private view(r: MonitorRow): MonitorView {
    const nowMs = this.now();
    const condition: ConditionInput =
      r.type === 'target' ? { type: 'target', targetMinor: Number(r.target_minor) } : r.type === 'drop' ? { type: 'drop', dropPercent: Number(r.drop_percent) } : { type: 'any' };
    return {
      id: r.id,
      status: r.status,
      endReason: r.end_reason,
      query: {
        origin: r.origin,
        destination: r.destination,
        departDate: r.depart_date,
        returnDate: r.return_date,
        cabin: r.cabin,
        adults: r.adults,
        currency: r.currency,
      },
      origin: this.airports.view(r.origin, nowMs) as AirportView,
      destination: this.airports.view(r.destination, nowMs) as AirportView,
      condition,
      expiresAt: r.expires_at.toISOString(),
      createdAt: r.created_at.toISOString(),
    };
  }

  async list(accountId: string): Promise<{ monitors: MonitorView[]; counts: { open: number; ended: number }; max: number }> {
    const { rows } = await this.pool.query<MonitorRow>(
      `${SELECT} where m.account_id = $1 order by (m.status = 'ended'), m.expires_at, m.created_at`,
      [accountId],
    );
    const monitors = rows.map((r) => this.view(r));
    const open = monitors.filter((m) => m.status !== 'ended').length;
    return { monitors, counts: { open, ended: monitors.length - open }, max: this.params.maxOpen };
  }

  /** Problems that make the request invalid regardless of the account's state (C8). */
  validate(body: MonitorBody): string[] {
    const query: RouteQuery = { ...body, currency: body.currency };
    const problems: string[] = validateQuery(query);
    const origin = this.airports.get(body.origin);
    if (!problems.includes('origin_invalid') && !origin) problems.push('origin_unknown');
    if (!problems.includes('destination_invalid') && !this.airports.get(body.destination)) problems.push('destination_unknown');
    if (origin && !problems.includes('depart_invalid') && !problems.includes('return_invalid')) {
      problems.push(...checkWindow(body.departDate, body.returnDate, origin.tz, this.now(), this.params));
    }
    problems.push(...validateCondition(body.condition, this.params));
    return problems;
  }

  /**
   * MS-01 to MS-04. The account row is locked for the whole decision, so the limit (M-03),
   * the duplicate check (M-01) and the idempotency record (M-09) cannot race each other.
   */
  async create(accountId: string, key: string, body: MonitorBody): Promise<Outcome> {
    const hash = createHash('sha256').update(JSON.stringify(body)).digest();
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      await client.query('select 1 from accounts where id = $1 for update', [accountId]);
      const nowMs = this.now();
      const seen = await client.query<{ request_hash: Buffer; status_code: number; response: unknown }>(
        'select request_hash, status_code, response from idempotency_keys where account_id = $1 and key = $2 and expires_at > $3',
        [accountId, key, new Date(nowMs)],
      );
      const prior = seen.rows[0];
      if (prior) {
        await client.query('commit');
        if (!prior.request_hash.equals(hash)) throw new HttpError(422, 'idempotency_key_reused');
        return { status: prior.status_code, body: prior.response };
      }
      const problems = this.validate(body);
      if (problems.length) {
        await client.query('rollback');
        return { status: 400, body: { error: { code: 'invalid_monitor', problems } } };
      }
      const outcome = await this.decide(client, accountId, body, nowMs);
      await client.query(
        `insert into idempotency_keys (account_id, key, request_hash, status_code, response, expires_at)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (account_id, key) do update
           set request_hash = excluded.request_hash, status_code = excluded.status_code,
               response = excluded.response, expires_at = excluded.expires_at`,
        [accountId, key, hash, outcome.status, JSON.stringify(outcome.body), new Date(nowMs + IDEMPOTENCY_TTL_MS)],
      );
      await client.query('commit');
      return outcome;
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async decide(client: PoolClient, accountId: string, body: MonitorBody, nowMs: number): Promise<Outcome> {
    const origin = this.airports.get(body.origin);
    if (!origin) throw new Error('origin vanished after validation');
    const key = queryKey(body);
    // Duplicate and limit come before the query key is stored, so a refused request
    // never leaves a query key behind for the scheduler.
    const existing = await client.query<{ id: string }>(
      `select m.id from monitors m join query_keys q on q.id = m.query_key_id
        where m.account_id = $1 and q.key = $2 and m.status <> 'ended'`,
      [accountId, key],
    );
    if (existing.rows[0]) return { status: 409, body: { error: { code: 'monitor_duplicate', monitorId: existing.rows[0].id } } };
    const open = await client.query<{ n: number }>(
      `select count(*)::int as n from monitors where account_id = $1 and status in ('active', 'paused')`,
      [accountId],
    );
    if ((open.rows[0]?.n ?? 0) >= this.params.maxOpen) {
      return { status: 409, body: { error: { code: 'monitor_limit', max: this.params.maxOpen } } };
    }
    // F-01: a new query key is due at once; an existing one keeps its schedule.
    const qk = await client.query<{ id: string }>(
      `insert into query_keys (key, origin, destination, depart_date, return_date, cabin, adults, currency, next_check_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (key) do update set key = excluded.key
       returning id`,
      [key, body.origin, body.destination, body.departDate, body.returnDate, body.cabin, body.adults, body.currency, new Date(nowMs)],
    );
    const queryKeyId = qk.rows[0]?.id;
    const m = await client.query<{ id: string }>(
      `insert into monitors (account_id, query_key_id, origin_tz, expires_at, created_at)
       values ($1, $2, $3, $4, $5) returning id`,
      [accountId, queryKeyId, origin.tz, new Date(expiresAt(body.departDate, origin.tz)), new Date(nowMs)],
    );
    const id = m.rows[0]?.id;
    const c = body.condition;
    await client.query(
      `insert into conditions (monitor_id, version, type, target_minor, drop_percent) values ($1, 1, $2, $3, $4)`,
      [id, c.type, c.type === 'target' ? c.targetMinor : null, c.type === 'drop' ? c.dropPercent : null],
    );
    const row = await client.query<MonitorRow>(`${SELECT} where m.id = $1`, [id]);
    return { status: 201, body: { monitor: this.view(row.rows[0] as MonitorRow) } };
  }
}
