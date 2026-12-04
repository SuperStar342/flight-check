import { createHash } from 'node:crypto';
import {
  checkWindow,
  DEFAULT_FETCH_PARAMS,
  DEFAULT_MONITOR_PARAMS,
  expiresAt,
  median,
  queryKey,
  refreshAllowed,
  staleAfter,
  validateCondition,
  validateQuery,
  type ConditionInput,
  type HealthState,
  type MonitorParams,
  type Offer,
  type RouteQuery,
  type SourceDeclaration,
} from '@flightcheck/domain';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { AirportDirectory, AirportView } from './airports.ts';
import { Destinations, type DestinationView } from './destinations.ts';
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
  readonly endedAt: string | null;
  readonly startPriceMinor: number | null;
  /** Latest valid price of the route (F-04), with the one before it for the trend badge. */
  readonly price: { readonly amountMinor: number; readonly priceTime: string; readonly checkedAt: string; readonly previousMinor: number | null; readonly previousTime: string | null } | null;
  readonly health: { readonly state: HealthState; readonly failures: number; readonly lastCheckedAt: string | null; readonly nextCheckAt: string | null };
  /** Last price in another currency, shown when health is 'currency' (F-05, D13). */
  readonly otherCurrency: { readonly amountMinor: number; readonly currency: string } | null;
  readonly source: { readonly name: string; readonly kind: 'live' | 'cached'; readonly staleAfterMs: number };
  /** The current condition's last counted alert, and whether a new condition was already met when set (A-13). */
  readonly alerting: { readonly version: number; readonly metOnEdit: boolean; readonly last: { readonly priceMinor: number; readonly at: string } | null };
  /** J-05: the price the user chose to note when ending it as booked; only shown to them. */
  readonly bookedPriceMinor: number | null;
  /** J-04: false once the user said "don't ask again" on D17. */
  readonly askBooked: boolean;
}

export const bookedBody = z.strictObject({ paidMinor: z.number().int().positive().max(10_000_000_000).nullable() });
export const askBookedBody = z.strictObject({ ask: z.boolean() });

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
  version: number;
  met_on_edit: boolean;
  last_price_minor: string | null;
  last_at: Date | null;
  expires_at: Date;
  created_at: Date;
  ended_at: Date | null;
  start_price_minor: string | null;
  query_key_id: string;
  health: HealthState;
  consecutive_failures: number;
  last_checked_at: Date | null;
  next_check_at: Date | null;
  price_minor: string | null;
  price_time: Date | null;
  price_checked_at: Date | null;
  prev_minor: string | null;
  prev_time: Date | null;
  other_minor: string | null;
  other_currency: string | null;
  booked_price_minor: string | null;
  ask_booked: boolean;
}

// The route stays shared after a monitor ends (F-01); an ended monitor shows only what was checked while it ran (M-07, D12).
const UNTIL_END = `(m.ended_at is null or o.checked_at <= m.ended_at)`;

const SELECT = `
  select m.id, m.status, m.end_reason, q.origin, q.destination,
         to_char(q.depart_date, 'YYYY-MM-DD') as depart_date,
         to_char(q.return_date, 'YYYY-MM-DD') as return_date,
         q.cabin, q.adults, q.currency, c.type, c.target_minor, c.drop_percent, c.version, c.met_on_edit, c.last_price_minor, c.last_at, m.expires_at, m.created_at,
         m.ended_at, m.start_price_minor, m.query_key_id, q.health, q.consecutive_failures, q.last_checked_at, q.next_check_at,
         lv.amount_minor as price_minor, lv.price_time, lv.checked_at as price_checked_at, pv.amount_minor as prev_minor, pv.price_time as prev_time,
         lc.amount_minor as other_minor, lc.currency as other_currency, m.booked_price_minor, m.ask_booked
    from monitors m
    join query_keys q on q.id = m.query_key_id
    join conditions c on c.monitor_id = m.id and c.is_current
    left join lateral (select amount_minor, price_time, checked_at from observations o
                        where o.query_key_id = q.id and o.kind = 'valid' and ${UNTIL_END}
                        order by price_time desc, id desc limit 1) lv on true
    left join lateral (select amount_minor, price_time from observations o
                        where o.query_key_id = q.id and o.kind = 'valid' and ${UNTIL_END}
                        order by price_time desc, id desc offset 1 limit 1) pv on true
    left join lateral (select amount_minor, currency from observations o
                        where o.query_key_id = q.id and o.kind = 'currency' and ${UNTIL_END}
                        order by checked_at desc limit 1) lc on true`;

export class Monitors {
  private readonly pool: Pool;
  private readonly airports: AirportDirectory;
  private readonly now: () => number;
  private readonly params: MonitorParams;
  private readonly sourceInfo: MonitorView['source'];
  private readonly destinations: Destinations;
  /** The source's terms allow linking to its booking pages (D14 first group). */
  private readonly sourceLinks: boolean;

  constructor(
    pool: Pool,
    airports: AirportDirectory,
    now: () => number,
    source: SourceDeclaration | null,
    destinations: Destinations = new Destinations([]),
    params: MonitorParams = DEFAULT_MONITOR_PARAMS,
  ) {
    this.pool = pool;
    this.airports = airports;
    this.now = now;
    this.params = params;
    this.destinations = destinations;
    this.sourceLinks = source?.allows.link ?? false;
    const kind = source?.kind ?? 'live';
    this.sourceInfo = { name: source?.name ?? '', kind, staleAfterMs: staleAfter(kind, null) };
  }

  private async own(accountId: string, id: string): Promise<MonitorRow> {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, 'not_found');
    const { rows } = await this.pool.query<MonitorRow>(`${SELECT} where m.id = $1 and m.account_id = $2`, [id, accountId]);
    const row = rows[0];
    if (!row) throw new HttpError(404, 'not_found');
    return row;
  }

  /** D1: the monitor, the latest flights, and its price history since it started. */
  async detail(accountId: string, id: string) {
    const row = await this.own(accountId, id);
    const ended = row.ended_at;
    const [offers, history, checks] = await Promise.all([
      // Flights are a live list; an ended monitor has none to book (D12).
      ended ? null : this.pool.query<{ offers: Offer[]; checked_at: Date }>(`select offers, checked_at from offers where query_key_id = $1`, [row.query_key_id]),
      this.pool.query<{ amount_minor: string; price_time: Date }>(
        `select amount_minor, price_time from observations
          where query_key_id = $1 and kind = 'valid' and price_time >= $2 and ($3::timestamptz is null or checked_at <= $3)
          order by price_time limit 500`,
        [row.query_key_id, row.created_at, ended],
      ),
      ended
        ? this.pool.query<{ n: string; alerts: string }>(
            `select (select count(*) from observations where query_key_id = $1 and checked_at >= $2 and checked_at <= $3) as n,
                    (select count(*) from alerts where monitor_id = $4 and status = 'done') as alerts`,
            [row.query_key_id, row.created_at, ended, row.id],
          )
        : null,
    ]);
    // E8: what was held back since the last counted alert of the current condition.
    const suppressed = await this.pool.query<{ reason: 'not_rearmed' | 'cooldown'; price_minor: string; at: Date }>(
      `select reason, price_minor, at from suppressions
        where monitor_id = $1 and condition_version = $2 and ($3::timestamptz is null or at >= $3)
        order by at desc limit 5`,
      [row.id, row.version, row.last_at],
    );
    const points = history.rows.map((h) => ({ priceTime: h.price_time.toISOString(), amountMinor: Number(h.amount_minor) }));
    const amounts = points.map((p) => p.amountMinor);
    const span = points.length ? (ended?.getTime() ?? this.now()) - Date.parse(points[0]?.priceTime ?? '') : 0;
    const offerRow = offers?.rows[0];
    return {
      monitor: this.view(row),
      offers: offerRow
        ? {
            checkedAt: offerRow.checked_at.toISOString(),
            list: [...offerRow.offers].map((o) => (this.sourceLinks ? o : { ...o, deepLink: null })).sort((a, b) => a.amountMinor - b.amountMinor),
          }
        : null,
      // D14 second group (J-01); an ended monitor has nothing to book.
      booking: ended ? null : { destinations: this.destinations.for(this.view(row).query) satisfies DestinationView[] },
      history: points,
      // D12: days started, every check made while it ran (failures included), alerts that counted.
      summary:
        ended && checks
          ? {
              days: Math.max(1, Math.ceil((ended.getTime() - row.created_at.getTime()) / 86_400_000)),
              checks: Number(checks.rows[0]?.n ?? 0),
              alerts: Number(checks.rows[0]?.alerts ?? 0),
            }
          : null,
      suppressed: suppressed.rows.map((s) => ({ reason: s.reason, priceMinor: Number(s.price_minor), at: s.at.toISOString() })),
      stats: amounts.length
        ? {
            low: Math.min(...amounts),
            median: median(amounts),
            high: Math.max(...amounts),
            // P-STATS: call it "30 days" only with 30 days and 20 valid prices behind it.
            window: span >= 30 * 86_400_000 && amounts.length >= 20 ? '30d' : 'all',
          }
        : null,
    };
  }

  /** MS-05, MS-06, MS-08, MS-12. */
  async transition(accountId: string, id: string, action: 'pause' | 'resume' | 'end'): Promise<MonitorView> {
    const row = await this.own(accountId, id);
    const nowMs = this.now();
    if (row.status === 'ended') throw new HttpError(409, 'monitor_ended');
    if (action === 'resume' && row.expires_at.getTime() <= nowMs) throw new HttpError(409, 'monitor_expired');
    const from = action === 'pause' ? 'active' : action === 'resume' ? 'paused' : row.status;
    if (row.status !== from) throw new HttpError(409, 'monitor_state');
    if (action === 'end') {
      await this.pool.query(`update monitors set status = 'ended', end_reason = 'user', ended_at = $2 where id = $1`, [id, new Date(nowMs)]);
    } else {
      await this.pool.query(`update monitors set status = $2 where id = $1`, [id, action === 'pause' ? 'paused' : 'active']);
      // MS-06: resuming schedules a query at once (the scheduler skipped this key while paused).
      if (action === 'resume') await this.pool.query(`update query_keys set next_check_at = $2 where id = $1`, [row.query_key_id, new Date(nowMs)]);
    }
    return this.view(await this.own(accountId, id));
  }

  /** D17 "booked, end it" (M-07): ends the monitor as booked, with the price the user chose to note (J-05). */
  async booked(accountId: string, id: string, paidMinor: number | null): Promise<MonitorView> {
    const row = await this.own(accountId, id);
    if (row.status === 'ended') throw new HttpError(409, 'monitor_ended');
    await this.pool.query(
      `update monitors set status = 'ended', end_reason = 'booked', ended_at = $2, booked_price_minor = $3 where id = $1 and status <> 'ended'`,
      [id, new Date(this.now()), paidMinor],
    );
    return this.view(await this.own(accountId, id));
  }

  /** D17 "don't ask again", remembered per monitor (J-04). */
  async setAskBooked(accountId: string, id: string, ask: boolean): Promise<MonitorView> {
    await this.own(accountId, id);
    await this.pool.query(`update monitors set ask_booked = $2 where id = $1`, [id, ask]);
    return this.view(await this.own(accountId, id));
  }

  /** MS-13: only an ended monitor's record can be deleted; its conditions go with it. Shared prices hold no user data and stay (F-01). */
  async remove(accountId: string, id: string): Promise<void> {
    const row = await this.own(accountId, id);
    if (row.status !== 'ended') throw new HttpError(409, 'monitor_state');
    await this.pool.query(`delete from monitors where id = $1 and account_id = $2 and status = 'ended'`, [id, accountId]);
  }

  /** F-09: manual refreshes at most every P-REFRESH-MIN; automatic ones only for prices older than P-BOOK-FRESH. */
  async refresh(accountId: string, id: string, mode: 'manual' | 'auto'): Promise<Outcome> {
    const row = await this.own(accountId, id);
    if (row.status !== 'active') throw new HttpError(409, 'monitor_state');
    const nowMs = this.now();
    const verdict = refreshAllowed(mode, row.price_time?.getTime() ?? null, row.last_checked_at?.getTime() ?? null, nowMs, DEFAULT_FETCH_PARAMS);
    if (!verdict.ok) {
      return verdict.retryAt === null
        ? { status: 200, body: { scheduled: false } }
        : { status: 429, body: { error: { code: 'refresh_too_soon', retryAt: new Date(verdict.retryAt).toISOString() } } };
    }
    await this.pool.query(`update query_keys set next_check_at = $2 where id = $1`, [row.query_key_id, new Date(nowMs)]);
    return { status: 202, body: { scheduled: true } };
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
      endedAt: r.ended_at?.toISOString() ?? null,
      startPriceMinor: r.start_price_minor === null ? null : Number(r.start_price_minor),
      price:
        r.price_minor === null || r.price_time === null || r.price_checked_at === null
          ? null
          : {
              amountMinor: Number(r.price_minor),
              priceTime: r.price_time.toISOString(),
              checkedAt: r.price_checked_at.toISOString(),
              previousMinor: r.prev_minor === null ? null : Number(r.prev_minor),
              previousTime: r.prev_time?.toISOString() ?? null,
            },
      health: {
        state: r.health,
        failures: r.consecutive_failures,
        lastCheckedAt: r.last_checked_at?.toISOString() ?? null,
        nextCheckAt: r.next_check_at?.toISOString() ?? null,
      },
      otherCurrency: r.health === 'currency' && r.other_minor !== null && r.other_currency !== null ? { amountMinor: Number(r.other_minor), currency: r.other_currency } : null,
      source: this.sourceInfo,
      alerting: {
        version: r.version,
        metOnEdit: r.met_on_edit,
        last: r.last_price_minor === null || r.last_at === null ? null : { priceMinor: Number(r.last_price_minor), at: r.last_at.toISOString() },
      },
      bookedPriceMinor: r.booked_price_minor === null ? null : Number(r.booked_price_minor),
      askBooked: r.ask_booked,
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
