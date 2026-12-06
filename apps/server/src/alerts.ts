// 提醒闭环（计划书 7.4–7.5；rules.md A-01 至 A-14）：抓价后判断、保留与复核、投递、首次确认、改条件。
import {
  DEFAULT_ALERT_PARAMS,
  DEFAULT_FETCH_PARAMS,
  judge,
  quietEndsAt,
  recheck,
  restoreAfterCancel,
  staleAfter,
  stateForNewCondition,
  type AlertParams,
  type ConditionInput,
  type ConditionState,
  type HealthState,
  type ObservationKind,
  type QuietHours,
  type SourceDeclaration,
} from '@flightcheck/domain';
import type { Pool, PoolClient } from 'pg';
import { HttpError } from './errors.ts';

/** source: F-15, one per account for each source stop; not tied to a notification setting. */
export type AlertType = 'price' | 'available' | 'expiring' | 'outage' | 'source';

export interface PushMessage {
  readonly deliveryId: string;
  readonly provider: 'local' | 'expo';
  readonly token: string;
  readonly alertId: string;
  readonly monitorId: string;
  readonly type: AlertType;
  /** When the delivery was created; a later send means it was held (quiet hours) or retried. */
  readonly createdAt: number;
}

/** ok: accepted; retry: temporary error (DS-09); invalid: the token is dead (DS-11). */
export type PushOutcome = 'ok' | 'retry' | 'invalid';

/** An accepted push may carry a ticket whose receipt is checked later (DS-10). */
export interface PushResult {
  readonly outcome: PushOutcome;
  readonly ticket?: string;
}

/** ok: handed to FCM/APNs; invalid: the token is dead (DS-11); error: any other failure. */
export type PushReceipt = 'ok' | 'invalid' | 'error';

export interface PushProvider {
  send(messages: readonly PushMessage[]): Promise<readonly (PushOutcome | PushResult)[]>;
  /** DS-10: receipts for tickets from send(). A ticket with no receipt yet is left out of the map. */
  receipts?(tickets: readonly string[]): Promise<ReadonlyMap<string, PushReceipt>>;
}

/**
 * Plan 甲 (docs/M4计划.md): no push service yet. The server still decides what would be pushed and
 * when; the app shows those alerts as local notifications when it fetches them.
 */
export class LocalPush implements PushProvider {
  readonly #log: (message: PushMessage) => void;
  constructor(log: (message: PushMessage) => void = () => undefined) {
    this.#log = log;
  }
  async send(messages: readonly PushMessage[]): Promise<PushOutcome[]> {
    for (const m of messages) this.#log(m);
    return messages.map(() => 'ok' as const);
  }
}

export interface ObservationEvent {
  readonly keyId: string;
  readonly observationId: string;
  readonly kind: ObservationKind;
  readonly amountMinor: number | null;
  readonly currency: string | null;
  readonly previousHealth: HealthState;
  readonly everPriced: boolean;
}

interface ConditionRow {
  version: number;
  type: ConditionInput['type'];
  target_minor: string | null;
  drop_percent: number | null;
  armed: boolean;
  last_price_minor: string | null;
  last_at: Date | null;
}

const toCondition = (c: ConditionRow): ConditionInput =>
  c.type === 'target' ? { type: 'target', targetMinor: Number(c.target_minor) } : c.type === 'drop' ? { type: 'drop', dropPercent: Number(c.drop_percent) } : { type: 'any' };

const toState = (c: ConditionRow): ConditionState => ({
  armed: c.armed,
  last: c.last_price_minor === null || c.last_at === null ? null : { priceMinor: Number(c.last_price_minor), at: c.last_at.getTime() },
});

const stateJson = (s: ConditionState) => JSON.stringify({ armed: s.armed, last: s.last });
const fromJson = (v: { armed: boolean; last: { priceMinor: number; at: number } | null }): ConditionState => ({ armed: v.armed, last: v.last });

async function saveState(client: PoolClient, monitorId: string, version: number, s: ConditionState) {
  await client.query(`update conditions set armed = $3, last_price_minor = $4, last_at = $5 where monitor_id = $1 and version = $2`, [
    monitorId,
    version,
    s.armed,
    s.last?.priceMinor ?? null,
    s.last ? new Date(s.last.at) : null,
  ]);
}

/**
 * A-08 with F-11: no single "no price for 24 h" alert while the source as a whole is down, or within
 * P-OUTAGE after it recovered ($2 is now − P-OUTAGE).
 */
const OUTAGE_DUE = `not m.outage_alerted and coalesce(q.last_valid_at, m.created_at) <= $2 and m.created_at <= $2
  and not exists (select 1 from source_outages s where s.ended_at is null or s.ended_at > $2)`;

const NOTIFY_SQL: Record<AlertType, string> = {
  price: 'acc.notify_price',
  available: 'acc.notify_available',
  expiring: 'acc.notify_expiring',
  outage: 'acc.notify_outage',
  source: 'true', // F-15: the user learns once that their monitors ended
};
const RETRY_BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000];
/** Expo: check receipts 15 minutes after sending; they are kept for 24 hours (docs.expo.dev, sending-notifications). */
const RECEIPT_DELAY_MS = 15 * 60_000;
const RECEIPT_KEEP_MS = 24 * 3_600_000;
const RECEIPT_BATCH = 1000;

export interface AlertsOptions {
  readonly pool: Pool;
  readonly now: () => number;
  readonly source: SourceDeclaration | null;
  readonly push?: PushProvider;
  readonly params?: AlertParams;
}

export class Alerts {
  readonly #pool: Pool;
  readonly #now: () => number;
  readonly #push: PushProvider;
  readonly #params: AlertParams;
  readonly #staleAfterMs: number;
  readonly #sourceId: string | null;

  constructor({ pool, now, source, push = new LocalPush(), params = DEFAULT_ALERT_PARAMS }: AlertsOptions) {
    this.#sourceId = source?.id ?? null;
    this.#pool = pool;
    this.#now = now;
    this.#push = push;
    this.#params = params;
    this.#staleAfterMs = staleAfter(source?.kind ?? 'live', null, DEFAULT_FETCH_PARAMS);
  }

  /**
   * Runs inside the fetcher's transaction, once per new observation (the attempt key makes a
   * replay insert nothing, so this is never repeated). Only valid prices alert (I-04).
   */
  async onObservation(client: PoolClient, e: ObservationEvent): Promise<void> {
    const now = this.#now();
    if (e.kind !== 'valid' || e.amountMinor === null) return;
    const price = e.amountMinor;
    await client.query(`update monitors set outage_alerted = false where query_key_id = $1 and outage_alerted`, [e.keyId]); // A-08 recovered
    const { rows } = await client.query<
      ConditionRow & { id: string; account_id: string; start_price_minor: string | null; available_alert_at: Date | null; checked_before: boolean }
    >(
      `select m.id, m.account_id, m.start_price_minor, m.available_alert_at,
              c.version, c.type, c.target_minor, c.drop_percent, c.armed, c.last_price_minor, c.last_at,
              exists (select 1 from observations o where o.query_key_id = m.query_key_id and o.checked_at >= m.created_at and o.id <> $2) as checked_before
         from monitors m
         join conditions c on c.monitor_id = m.id and c.is_current
        where m.query_key_id = $1 and m.status = 'active' and m.expires_at > $3
        order by m.id
        for update of m, c`,
      [e.keyId, e.observationId, new Date(now)],
    );
    for (const m of rows) {
      const start = m.start_price_minor === null ? price : Number(m.start_price_minor);
      const firstCheck = m.start_price_minor === null && !m.checked_before;
      const cond = toCondition(m);
      const verdict = judge(cond, toState(m), price, now, start, this.#params);
      const held = (
        await client.query<{ id: string }>(
          `select id from alerts where monitor_id = $1 and type = 'price' and condition_version = $2 and status = 'held' and not first_check for update`,
          [m.id, m.version],
        )
      ).rows[0];
      if (verdict.kind === 'alert') {
        if (held) {
          // DS-04: alerts held through the same quiet night merge into one; the state before the first stays.
          await client.query(`update alerts set observation_id = $2, price_minor = $3, merged = merged + 1 where id = $1`, [held.id, e.observationId, price]);
        } else {
          await this.#create(client, { monitorId: m.id, accountId: m.account_id, type: 'price', version: m.version, now, firstCheck, observationId: e.observationId, priceMinor: price, currency: e.currency, before: toState(m) });
        }
      } else if (verdict.kind === 'suppressed') {
        await client.query(`insert into suppressions (monitor_id, condition_version, reason, price_minor, at) values ($1, $2, $3, $4, $5)`, [m.id, m.version, verdict.reason, price, new Date(now)]);
      } else if (held && cond.type !== 'any') {
        await client.query(`update alerts set left_while_held = true where id = $1`, [held.id]);
      }
      await saveState(client, m.id, m.version, verdict.state);

      // A-07, A-03: offers appearing alert once per cooldown, and only when the price alert did not fire.
      const appeared = !firstCheck && (e.previousHealth === 'noresult' || !e.everPriced);
      const cooled = m.available_alert_at === null || now - m.available_alert_at.getTime() >= this.#params.cooldownMs;
      if (verdict.kind !== 'alert' && appeared && cooled) {
        await this.#create(client, { monitorId: m.id, accountId: m.account_id, type: 'available', version: m.version, now, firstCheck: false, observationId: null, priceMinor: price, currency: e.currency, before: null });
        await client.query(`update monitors set available_alert_at = $2 where id = $1`, [m.id, new Date(now)]);
      }
    }
  }

  /** Writes an alert and one delivery per device (A-06, A-09, A-12, DS-01 to DS-03). */
  async #create(
    client: PoolClient,
    a: {
      monitorId: string;
      accountId: string;
      type: AlertType;
      version: number;
      now: number;
      firstCheck: boolean;
      observationId: string | null;
      priceMinor: number | null;
      currency: string | null;
      before: ConditionState | null;
      /** F-15: how many monitors one source-stop alert stands for, and that stop. */
      merged?: number;
      sourceStopId?: string;
    },
  ): Promise<string> {
    const { rows: devices } = await client.query<{ id: string; enabled: boolean; timezone: string; quiet_start: number | null; quiet_end: number | null }>(
      `select d.id, d.timezone, d.quiet_start, d.quiet_end,
              (${NOTIFY_SQL[a.type]} and d.notifications = 'granted' and d.push_token is not null) as enabled
         from devices d join accounts acc on acc.id = d.account_id
        where d.account_id = $1 and exists (select 1 from sessions s where s.device_id = d.id and s.revoked_at is null)`,
      [a.accountId],
    );
    const base = a.firstCheck ? a.now + this.#params.firstAckMs : a.now;
    const plans = devices.map((d) => {
      if (!d.enabled) return { id: d.id, status: 'inapp' as const, release: null };
      const quiet: QuietHours | null = d.quiet_start === null || d.quiet_end === null ? null : { startMinute: d.quiet_start, endMinute: d.quiet_end };
      const release = quietEndsAt(base, d.timezone, quiet);
      return { id: d.id, status: release > a.now ? ('held' as const) : ('queued' as const), release };
    });
    const enabled = plans.filter((p) => p.status !== 'inapp');
    // Held only when no device gets it now; then the price alert is rechecked at release (A-05).
    const held = enabled.length > 0 && enabled.every((p) => p.status === 'held');
    const { rows } = await client.query<{ id: string }>(
      `insert into alerts (account_id, monitor_id, type, condition_version, seq, observation_id, price_minor, currency, status, first_check, before_state, created_at, settled_at, merged, source_stop_id)
       values ($1, $2, $3, $4,
               (select coalesce(max(seq), 0) + 1 from alerts where monitor_id = $2 and type = $3 and condition_version = $4),
               $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       returning id`,
      [
        a.accountId,
        a.monitorId,
        a.type,
        a.version,
        a.observationId,
        a.priceMinor,
        a.currency,
        held ? 'held' : 'done',
        a.firstCheck,
        held && !a.firstCheck && a.before ? stateJson(a.before) : null,
        new Date(a.now),
        held ? null : new Date(a.now),
        a.merged ?? 1,
        a.sourceStopId ?? null,
      ],
    );
    const alertId = rows[0]?.id as string;
    for (const p of plans) {
      await client.query(`insert into deliveries (alert_id, device_id, status, release_at, created_at) values ($1, $2, $3, $4, $5)`, [
        alertId,
        p.id,
        p.status,
        p.release === null ? null : new Date(p.release),
        new Date(a.now),
      ]);
    }
    return alertId;
  }

  /** One notifier round: time-based alerts, held releases, then sending. */
  async tick(limit = 100): Promise<{ ended: number; created: number; settled: number; sent: number; receipts: number }> {
    const ended = await this.#sourceStops();
    const created = await this.#timeAlerts();
    const settled = await this.#release(limit);
    const sent = await this.#send(limit);
    const receipts = await this.#receipts();
    return { ended, created, settled, sent, receipts };
  }

  /**
   * F-14, F-15: applies each recorded stop of our source once it takes effect. Monitors in its scope
   * that are running or paused end with reason 'source'; their scheduled checks and unsent alerts are
   * dropped; each affected account gets one 'source' alert. Records are kept (P-KEEP-ENDED).
   */
  async #sourceStops(): Promise<number> {
    if (this.#sourceId === null) return 0;
    const now = this.#now();
    const { rows: due } = await this.#pool.query<{ id: string }>(
      `select id from source_stops where source = $1 and processed_at is null and lifted_at is null and effective_at <= $2 order by effective_at`,
      [this.#sourceId, new Date(now)],
    );
    let total = 0;
    for (const { id } of due) {
      await this.#transaction(async (client) => {
        const stop = (
          await client.query<{ routes: string[] | null }>(`select routes from source_stops where id = $1 and processed_at is null and lifted_at is null for update`, [id])
        ).rows[0];
        if (!stop) return; // another worker got it, or it was lifted meanwhile
        const { rows: ended } = await client.query<{ id: string; account_id: string; query_key_id: string; created_at: Date; version: number }>(
          `update monitors m set status = 'ended', end_reason = 'source', ended_at = $1
             from query_keys q
            where q.id = m.query_key_id and m.status in ('active', 'paused')
              and ($2::text[] is null or (q.origin || '-' || q.destination) = any($2::text[]))
           returning m.id, m.account_id, m.query_key_id, m.created_at,
                     (select c.version from conditions c where c.monitor_id = m.id and c.is_current) as version`,
          [new Date(now), stop.routes],
        );
        const ids = ended.map((m) => m.id);
        await client.query(
          `update deliveries set status = 'cancelled', release_at = null
            where status in ('held', 'queued') and alert_id in (select id from alerts where monitor_id = any($1::uuid[]))`,
          [ids],
        );
        await client.query(`update alerts set status = 'cancelled', settled_at = $2 where monitor_id = any($1::uuid[]) and status = 'held'`, [ids, new Date(now)]);
        await client.query(
          `update query_keys q set next_check_at = null
            where q.id = any($1::uuid[]) and not exists (select 1 from monitors m where m.query_key_id = q.id and m.status = 'active')`,
          [[...new Set(ended.map((m) => m.query_key_id))]],
        );
        const byAccount = new Map<string, typeof ended>();
        for (const m of ended) byAccount.set(m.account_id, [...(byAccount.get(m.account_id) ?? []), m]);
        for (const [accountId, list] of byAccount) {
          const first = [...list].sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || a.id.localeCompare(b.id))[0];
          if (!first) continue;
          await this.#create(client, {
            monitorId: first.id,
            accountId,
            type: 'source',
            version: first.version,
            now,
            firstCheck: false,
            observationId: null,
            priceMinor: null,
            currency: null,
            before: null,
            merged: list.length,
            sourceStopId: id,
          });
        }
        await client.query(`update source_stops set processed_at = $2, ended = $3 where id = $1`, [id, new Date(now), ended.length]);
        total += ended.length;
      });
    }
    return total;
  }

  /** A-08 (no valid price for P-OUTAGE) and P-EXPIRY-NOTICE, once each. */
  async #timeAlerts(): Promise<number> {
    const now = this.#now();
    let n = 0;
    await this.#transaction(async (client) => {
      const { rows } = await client.query<{ id: string; account_id: string; version: number; kind: 'outage' | 'expiring' }>(
        `select m.id, m.account_id, c.version,
                case when ${OUTAGE_DUE} then 'outage' else 'expiring' end as kind
           from monitors m
           join query_keys q on q.id = m.query_key_id
           join conditions c on c.monitor_id = m.id and c.is_current
          where m.status = 'active' and m.expires_at > $1
            and ((${OUTAGE_DUE})
              or (not m.expiring_alerted and m.expires_at <= $3))
          for update of m skip locked`,
        [new Date(now), new Date(now - this.#params.outageMs), new Date(now + 24 * 3_600_000)],
      );
      for (const r of rows) {
        await this.#create(client, { monitorId: r.id, accountId: r.account_id, type: r.kind, version: r.version, now, firstCheck: false, observationId: null, priceMinor: null, currency: null, before: null });
        await client.query(`update monitors set ${r.kind === 'outage' ? 'outage_alerted' : 'expiring_alerted'} = true where id = $1`, [r.id]);
        n += 1;
      }
    });
    return n;
  }

  /** Releases held deliveries that are due: settles their alert first (A-05, A-12, A-14, DS-04 to DS-07). */
  async #release(limit: number): Promise<number> {
    const now = this.#now();
    const { rows } = await this.#pool.query<{ alert_id: string }>(
      `select distinct alert_id from deliveries where status = 'held' and release_at <= $1 limit $2`,
      [new Date(now), limit],
    );
    for (const { alert_id } of rows) {
      await this.#transaction(async (client) => {
        const a = (
          await client.query<{
            id: string;
            status: 'held' | 'done' | 'cancelled';
            type: AlertType;
            monitor_id: string;
            condition_version: number;
            first_check: boolean;
            before_state: { armed: boolean; last: { priceMinor: number; at: number } | null } | null;
            left_while_held: boolean;
            read_at: Date | null;
          }>(`select * from alerts where id = $1 for update`, [alert_id])
        ).rows[0];
        if (!a) return;
        if (a.status === 'held') await this.#settle(client, a, now);
        const status = (await client.query<{ status: string }>(`select status from alerts where id = $1`, [a.id])).rows[0]?.status;
        await client.query(
          `update deliveries set status = $3, release_at = case when $3 = 'queued' then $2::timestamptz else null end
            where alert_id = $1 and status = 'held' and release_at <= $2`,
          [a.id, new Date(now), status === 'done' ? 'queued' : 'cancelled'],
        );
      });
    }
    return rows.length;
  }

  async #settle(
    client: PoolClient,
    a: { id: string; type: AlertType; monitor_id: string; condition_version: number; first_check: boolean; before_state: { armed: boolean; last: { priceMinor: number; at: number } | null } | null; left_while_held: boolean; read_at: Date | null },
    now: number,
  ) {
    const m = (
      await client.query<
        ConditionRow & { status: string; expires_at: Date; start_price_minor: string | null; health: HealthState; last_valid_at: Date | null; created_at: Date; latest_minor: string | null; latest_time: Date | null }
      >(
        `select m.status, m.expires_at, m.start_price_minor, m.created_at, q.health, q.last_valid_at,
                c.version, c.type, c.target_minor, c.drop_percent, c.armed, c.last_price_minor, c.last_at,
                lv.amount_minor as latest_minor, lv.price_time as latest_time
           from monitors m
           join query_keys q on q.id = m.query_key_id
           join conditions c on c.monitor_id = m.id and c.is_current
           left join lateral (select amount_minor, price_time from observations o
                               where o.query_key_id = q.id and o.kind = 'valid' order by price_time desc, id desc limit 1) lv on true
          where m.id = $1
          for update of m, c`,
        [a.monitor_id],
      )
    ).rows[0];
    let outcome: 'done' | 'cancelled';
    let delivered: number | null = null;
    const active = m !== undefined && m.status === 'active' && m.expires_at.getTime() > now;
    if (a.type === 'source') outcome = 'done'; // F-15: it is about the monitors having ended
    else if (!m || !active) outcome = 'cancelled'; // DS-05, A-05: paused or ended monitors never push
    else if (a.first_check) outcome = 'done'; // A-12: nobody confirmed seeing it within a minute
    else if (a.type === 'price') {
      if (m.version !== a.condition_version || !a.before_state) outcome = 'cancelled'; // A-03: an old condition no longer alerts
      else {
        const latest = m.latest_minor === null || m.latest_time === null ? null : { priceMinor: Number(m.latest_minor), priceTime: m.latest_time.getTime() };
        const r = recheck(toCondition(m), fromJson(a.before_state), latest, now, m.start_price_minor === null ? null : Number(m.start_price_minor), this.#staleAfterMs, this.#params);
        if (r.push) {
          outcome = 'done';
          delivered = r.priceMinor;
          await saveState(client, a.monitor_id, m.version, r.state);
        } else outcome = 'cancelled';
      }
    } else if (a.type === 'available') outcome = m.health === 'ok' && m.latest_time !== null && now - m.latest_time.getTime() <= this.#staleAfterMs ? 'done' : 'cancelled';
    else if (a.type === 'outage') {
      const since = now - this.#params.outageMs;
      const sourceDown = (await client.query(`select 1 from source_outages where ended_at is null or ended_at > $1 limit 1`, [new Date(since)])).rowCount;
      outcome = (m.last_valid_at ?? m.created_at).getTime() <= since && !sourceDown ? 'done' : 'cancelled';
    }
    else outcome = 'done'; // expiring: still active and not yet expired

    // A-14: a cancelled price alert that nobody opened does not count; one that was opened does.
    if (outcome === 'cancelled' && a.read_at !== null && active) outcome = 'done';
    if (outcome === 'cancelled' && a.type === 'price' && a.before_state && m && m.version === a.condition_version && m.status !== 'ended' && a.read_at === null) {
      await saveState(client, a.monitor_id, m.version, restoreAfterCancel(fromJson(a.before_state), a.left_while_held));
    }
    await client.query(`update alerts set status = $2, delivered_price_minor = $3, settled_at = $4 where id = $1`, [a.id, outcome, delivered, new Date(now)]);
  }

  /** Sends queued deliveries (DS-08 to DS-11). Re-checks the monitor and the device at the last moment (I-02, A-09). */
  async #send(limit: number): Promise<number> {
    const now = this.#now();
    const { rows } = await this.#pool.query<{
      id: string;
      alert_id: string;
      monitor_id: string;
      type: AlertType;
      provider: 'local' | 'expo' | null;
      token: string | null;
      deliverable: boolean;
      monitor_active: boolean;
      attempts: number;
      created_at: Date;
      device_id: string;
    }>(
      `select d.id, d.alert_id, a.monitor_id, a.type, dv.push_provider as provider, dv.push_token as token, d.attempts, d.created_at, d.device_id,
              (dv.notifications = 'granted' and dv.push_token is not null and
               case a.type when 'price' then acc.notify_price when 'available' then acc.notify_available
                           when 'expiring' then acc.notify_expiring when 'outage' then acc.notify_outage else true end) as deliverable,
              (a.type = 'source' or (m.status = 'active' and m.expires_at > $1)) as monitor_active
         from deliveries d
         join alerts a on a.id = d.alert_id
         join devices dv on dv.id = d.device_id
         join accounts acc on acc.id = dv.account_id
         join monitors m on m.id = a.monitor_id
        where d.status = 'queued' and d.release_at <= $1
        order by d.release_at
        limit $2`,
      [new Date(now), limit],
    );
    const sendable = rows.filter((r) => r.monitor_active && r.deliverable);
    for (const r of rows.filter((x) => !sendable.includes(x))) {
      await this.#pool.query(`update deliveries set status = $2, release_at = null where id = $1`, [r.id, r.monitor_active ? 'inapp' : 'cancelled']);
    }
    if (!sendable.length) return 0;
    const outcomes = await this.#push.send(
      sendable.map((r) => ({
        deliveryId: r.id,
        provider: r.provider as 'local' | 'expo',
        token: r.token as string,
        alertId: r.alert_id,
        monitorId: r.monitor_id,
        type: r.type,
        createdAt: r.created_at.getTime(),
      })),
    );
    let sent = 0;
    for (const [i, r] of sendable.entries()) {
      const result = outcomes[i] ?? 'retry';
      const { outcome, ticket = null } = typeof result === 'string' ? { outcome: result } : result;
      if (outcome === 'ok') {
        sent += 1;
        await this.#pool.query(
          `update deliveries set status = 'sent', sent_at = $2, release_at = null, attempts = attempts + 1, push_ticket = $3, pushed_token = $4 where id = $1`,
          [r.id, new Date(now), ticket, ticket === null ? null : r.token],
        );
      } else if (outcome === 'invalid') {
        await this.#pool.query(`update deliveries set status = 'failed', release_at = null, last_error = 'invalid_token', attempts = attempts + 1 where id = $1`, [r.id]);
        await this.#pool.query(`update devices set push_provider = null, push_token = null where id = $1`, [r.device_id]);
      } else {
        const giveUp = r.attempts + 1 >= RETRY_BACKOFF_MS.length || now - r.created_at.getTime() >= this.#params.pushTtlMs;
        await this.#pool.query(
          `update deliveries set attempts = attempts + 1, last_error = 'retry', status = $2, release_at = $3 where id = $1`,
          [r.id, giveUp ? 'failed' : 'queued', giveUp ? null : new Date(now + (RETRY_BACKOFF_MS[r.attempts] ?? 0))],
        );
      }
    }
    return sent;
  }

  /** DS-10, DS-11: receipts 15 minutes after sending. A dead token stops pushes to that device until the app registers again. */
  async #receipts(): Promise<number> {
    const receipts = this.#push.receipts?.bind(this.#push);
    if (!receipts) return 0;
    const now = this.#now();
    await this.#pool.query(
      `update deliveries set receipt = 'missing', receipt_at = $1 where push_ticket is not null and receipt is null and sent_at <= $2`,
      [new Date(now), new Date(now - RECEIPT_KEEP_MS)],
    );
    const { rows } = await this.#pool.query<{ id: string; push_ticket: string; pushed_token: string; device_id: string }>(
      `select id, push_ticket, pushed_token, device_id from deliveries
        where push_ticket is not null and receipt is null and sent_at <= $1
        order by sent_at limit $2`,
      [new Date(now - RECEIPT_DELAY_MS), RECEIPT_BATCH],
    );
    if (!rows.length) return 0;
    const got = await receipts(rows.map((r) => r.push_ticket));
    let n = 0;
    for (const r of rows) {
      const receipt = got.get(r.push_ticket);
      if (!receipt) continue; // not ready yet; asked again next tick, marked missing after 24 hours
      n += 1;
      if (receipt === 'invalid') {
        await this.#pool.query(`update deliveries set receipt = 'invalid', receipt_at = $2, status = 'failed', last_error = 'invalid_token' where id = $1`, [r.id, new Date(now)]);
        await this.#pool.query(`update devices set push_provider = null, push_token = null where id = $1 and push_token = $2`, [r.device_id, r.pushed_token]);
      } else {
        await this.#pool.query(`update deliveries set receipt = $2, receipt_at = $3 where id = $1`, [r.id, receipt, new Date(now)]);
      }
    }
    return n;
  }

  /** A-12: the app showed the first price on C15, so the held "already met" alert is not pushed. */
  async firstSeen(accountId: string, monitorId: string): Promise<void> {
    await this.#transaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `update alerts set status = 'done', settled_at = $3
          where monitor_id = $1 and account_id = $2 and first_check and status = 'held'
          returning id`,
        [monitorId, accountId, new Date(this.#now())],
      );
      for (const r of rows) await client.query(`update deliveries set status = 'inapp', release_at = null where alert_id = $1 and status = 'held'`, [r.id]);
    });
  }

  /** A-13, CS-08: a new condition version; met already counts as alerted once, without a push. */
  async editCondition(accountId: string, monitorId: string, condition: ConditionInput): Promise<void> {
    const now = this.#now();
    await this.#transaction(async (client) => {
      const m = (
        await client.query<{ status: string; start_price_minor: string | null; version: number; latest_minor: string | null; latest_time: Date | null }>(
          `select m.status, m.start_price_minor, c.version, lv.amount_minor as latest_minor, lv.price_time as latest_time
             from monitors m
             join conditions c on c.monitor_id = m.id and c.is_current
             left join lateral (select amount_minor, price_time from observations o
                                 where o.query_key_id = m.query_key_id and o.kind = 'valid' order by price_time desc, id desc limit 1) lv on true
            where m.id = $1 and m.account_id = $2
            for update of m, c`,
          [monitorId, accountId],
        )
      ).rows[0];
      if (!m) throw new HttpError(404, 'not_found');
      if (m.status === 'ended') throw new HttpError(409, 'monitor_ended'); // MS-12
      const fresh = m.latest_minor !== null && m.latest_time !== null && now - m.latest_time.getTime() <= this.#staleAfterMs;
      const start = m.start_price_minor === null ? null : Number(m.start_price_minor);
      const { state, met } = stateForNewCondition(condition, fresh ? { priceMinor: Number(m.latest_minor) } : null, now, start);
      await client.query(`update conditions set is_current = false where monitor_id = $1 and is_current`, [monitorId]);
      await client.query(
        `insert into conditions (monitor_id, version, type, target_minor, drop_percent, armed, last_price_minor, last_at, met_on_edit)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          monitorId,
          m.version + 1,
          condition.type,
          condition.type === 'target' ? condition.targetMinor : null,
          condition.type === 'drop' ? condition.dropPercent : null,
          state.armed,
          state.last?.priceMinor ?? null,
          state.last ? new Date(state.last.at) : null,
          met,
        ],
      );
    });
  }

  async #transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.#pool.connect();
    try {
      await client.query('begin');
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
