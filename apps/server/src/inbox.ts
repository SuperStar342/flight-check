// 提醒列表、已读、通知设置与设备通知状态（E 组、F7、A-09、A-10、T-04）。
import { pushText } from '@flightcheck/design';
import { isTimeZone, quietEndsAt, type SourceDeclaration } from '@flightcheck/domain';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { AlertType } from './alerts.ts';
import type { AirportDirectory, AirportView } from './airports.ts';
import { HttpError } from './errors.ts';

export const settingsBody = z.strictObject({
  notify: z.strictObject({ price: z.boolean(), available: z.boolean(), expiring: z.boolean(), outage: z.boolean() }),
});

const minute = z.number().int().min(0).max(1439);
export const deviceBody = z.strictObject({
  notifications: z.enum(['unknown', 'granted', 'denied']),
  // 乙: an Expo push token when the app has one; otherwise the app registers itself as a local receiver (甲).
  push: z
    .strictObject({ provider: z.enum(['local', 'expo']), token: z.string().min(8).max(200) })
    .refine((p) => p.provider !== 'expo' || /^Expo(nent)?PushToken\[[^\]]+\]$/.test(p.token), { message: 'not an Expo push token' })
    .nullable(),
  quiet: z.strictObject({ startMinute: minute, endMinute: minute }).nullable(),
  timezone: z.string().max(64).refine(isTimeZone),
});

export interface AlertView {
  readonly id: string;
  readonly type: AlertType;
  readonly monitorId: string;
  readonly route: { readonly origin: AirportView; readonly destination: AirportView; readonly departDate: string };
  readonly condition: { readonly type: 'target' | 'drop' | 'any'; readonly targetMinor: number | null; readonly dropPercent: number | null };
  readonly status: 'held' | 'done' | 'cancelled';
  readonly priceMinor: number | null;
  readonly deliveredPriceMinor: number | null;
  readonly currency: string | null;
  /** The monitor's first price, the base of drop conditions and of push text (E9). */
  readonly startPriceMinor: number | null;
  readonly merged: number;
  /** E1, E8: changes held back since this alert; only on the latest counted price alert of a monitor. */
  readonly suppressed: number;
  /** I-12: the fare source behind the price. */
  readonly source: string;
  readonly createdAt: string;
  readonly settledAt: string | null;
  readonly readAt: string | null;
  /** This device: whether it was (or will be) pushed, and whether quiet hours delayed it. */
  readonly delivery: { readonly status: string; readonly sentAt: string | null; readonly delayed: boolean } | null;
}

export class Inbox {
  readonly #pool: Pool;
  readonly #airports: AirportDirectory;
  readonly #now: () => number;
  readonly #source: string;

  constructor(pool: Pool, airports: AirportDirectory, now: () => number, source: SourceDeclaration | null = null) {
    this.#pool = pool;
    this.#airports = airports;
    this.#now = now;
    this.#source = source?.name ?? '';
  }

  /** E1: newest first; first-check alerts still waiting for the app's confirmation stay out (A-12). */
  async list(accountId: string, deviceId: string): Promise<{ alerts: AlertView[]; unread: number }> {
    const { rows } = await this.#pool.query<{
      id: string;
      type: AlertType;
      monitor_id: string;
      origin: string;
      destination: string;
      depart_date: string;
      ctype: 'target' | 'drop' | 'any';
      target_minor: string | null;
      drop_percent: number | null;
      status: AlertView['status'];
      price_minor: string | null;
      delivered_price_minor: string | null;
      currency: string | null;
      start_price_minor: string | null;
      merged: number;
      suppressed: string;
      created_at: Date;
      settled_at: Date | null;
      read_at: Date | null;
      d_status: string | null;
      d_sent_at: Date | null;
      d_created_at: Date | null;
    }>(
      `select a.id, a.type, a.monitor_id, q.origin, q.destination, to_char(q.depart_date, 'YYYY-MM-DD') as depart_date,
              c.type as ctype, c.target_minor, c.drop_percent, a.status, a.price_minor, a.delivered_price_minor, a.currency, m.start_price_minor,
              a.merged,
              case when a.type = 'price' and a.status = 'done'
                    and not exists (select 1 from alerts b where b.monitor_id = a.monitor_id and b.type = 'price' and b.status <> 'cancelled' and b.created_at > a.created_at)
                   then (select count(*) from suppressions s where s.monitor_id = a.monitor_id and s.condition_version = a.condition_version and s.at >= a.created_at)
                   else 0 end as suppressed,
              a.created_at, a.settled_at, a.read_at, d.status as d_status, d.sent_at as d_sent_at, d.created_at as d_created_at
         from alerts a
         join monitors m on m.id = a.monitor_id
         join query_keys q on q.id = m.query_key_id
         join conditions c on c.monitor_id = a.monitor_id and c.version = a.condition_version
         left join deliveries d on d.alert_id = a.id and d.device_id = $2
        where a.account_id = $1 and not (a.first_check and a.status = 'held')
        order by a.created_at desc, a.id
        limit 200`,
      [accountId, deviceId],
    );
    const now = this.#now();
    const alerts = rows.map(
      (r): AlertView => ({
        id: r.id,
        type: r.type,
        monitorId: r.monitor_id,
        route: { origin: this.#airports.view(r.origin, now) as AirportView, destination: this.#airports.view(r.destination, now) as AirportView, departDate: r.depart_date },
        condition: { type: r.ctype, targetMinor: r.target_minor === null ? null : Number(r.target_minor), dropPercent: r.drop_percent },
        status: r.status,
        priceMinor: r.price_minor === null ? null : Number(r.price_minor),
        deliveredPriceMinor: r.delivered_price_minor === null ? null : Number(r.delivered_price_minor),
        currency: r.currency,
        startPriceMinor: r.start_price_minor === null ? null : Number(r.start_price_minor),
        merged: r.merged,
        suppressed: Number(r.suppressed),
        source: this.#source,
        createdAt: r.created_at.toISOString(),
        settledAt: r.settled_at?.toISOString() ?? null,
        readAt: r.read_at?.toISOString() ?? null,
        delivery:
          r.d_status === null
            ? null
            : { status: r.d_status, sentAt: r.d_sent_at?.toISOString() ?? null, delayed: r.d_sent_at !== null && r.d_created_at !== null && r.d_sent_at.getTime() - r.d_created_at.getTime() > 5 * 60_000 },
      }),
    );
    return { alerts, unread: alerts.filter((a) => a.readAt === null && a.status !== 'held').length };
  }

  /** E9 for a push: the same words the app uses, in the receiving device's time zone. Keyed by delivery id. */
  async pushTexts(deliveryIds: readonly string[]): Promise<Map<string, { title: string; body: string }>> {
    const { rows } = await this.#pool.query<{
      delivery_id: string;
      type: AlertType;
      origin: string;
      destination: string;
      depart_date: string;
      ctype: 'target' | 'drop' | 'any';
      target_minor: string | null;
      drop_percent: number | null;
      amount_minor: string | null;
      currency: string | null;
      start_price_minor: string | null;
      previous_minor: string | null;
      merged: number;
      at: Date;
      timezone: string;
    }>(
      `select d.id as delivery_id, a.type, q.origin, q.destination, to_char(q.depart_date, 'YYYY-MM-DD') as depart_date,
              c.type as ctype, c.target_minor, c.drop_percent, coalesce(a.delivered_price_minor, a.price_minor) as amount_minor, a.currency,
              m.start_price_minor, a.merged, coalesce(a.settled_at, a.created_at) as at, dv.timezone,
              (select coalesce(b.delivered_price_minor, b.price_minor) from alerts b
                where b.monitor_id = a.monitor_id and b.type = 'price' and b.status = 'done' and b.created_at < a.created_at
                order by b.created_at desc limit 1) as previous_minor
         from deliveries d
         join alerts a on a.id = d.alert_id
         join devices dv on dv.id = d.device_id
         join monitors m on m.id = a.monitor_id
         join query_keys q on q.id = m.query_key_id
         join conditions c on c.monitor_id = a.monitor_id and c.version = a.condition_version
        where d.id = any($1::uuid[])`,
      [deliveryIds],
    );
    const now = this.#now();
    const num = (v: string | null) => (v === null ? null : Number(v));
    return new Map(
      rows.map((r) => [
        r.delivery_id,
        pushText({
          type: r.type,
          fromCity: this.#airports.view(r.origin, now)?.city ?? r.origin,
          toCity: this.#airports.view(r.destination, now)?.city ?? r.destination,
          departDate: r.depart_date,
          condition: { type: r.ctype, targetMinor: num(r.target_minor), dropPercent: r.drop_percent },
          currency: r.currency,
          amountMinor: num(r.amount_minor),
          startPriceMinor: num(r.start_price_minor),
          previousMinor: num(r.previous_minor),
          source: this.#source,
          atMs: r.at.getTime(),
          timeZone: r.timezone,
          merged: r.merged,
        }),
      ]),
    );
  }

  /** A-10: read state is per account, so it syncs across devices. Opening a held alert makes it count (A-14). */
  async read(accountId: string, id: string | 'all'): Promise<void> {
    if (id !== 'all' && !/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, 'not_found');
    const { rowCount } = await this.#pool.query(
      `update alerts set read_at = coalesce(read_at, $3) where account_id = $1 and ($2::uuid is null or id = $2::uuid) and not (first_check and status = 'held')`,
      [accountId, id === 'all' ? null : id, new Date(this.#now())],
    );
    if (id !== 'all' && rowCount === 0) throw new HttpError(404, 'not_found');
  }

  async settings(accountId: string) {
    const { rows } = await this.#pool.query<{ price: boolean; available: boolean; expiring: boolean; outage: boolean }>(
      `select notify_price as price, notify_available as available, notify_expiring as expiring, notify_outage as outage from accounts where id = $1`,
      [accountId],
    );
    return { notify: rows[0] ?? { price: true, available: true, expiring: true, outage: true } };
  }

  async saveSettings(accountId: string, body: z.infer<typeof settingsBody>) {
    const n = body.notify;
    await this.#pool.query(`update accounts set notify_price = $2, notify_available = $3, notify_expiring = $4, notify_outage = $5 where id = $1`, [
      accountId,
      n.price,
      n.available,
      n.expiring,
      n.outage,
    ]);
    return this.settings(accountId);
  }

  async device(deviceId: string) {
    const { rows } = await this.#pool.query<{ notifications: string; push_provider: string | null; timezone: string; quiet_start: number | null; quiet_end: number | null }>(
      `select notifications, push_provider, timezone, quiet_start, quiet_end from devices where id = $1`,
      [deviceId],
    );
    const d = rows[0];
    if (!d) throw new HttpError(404, 'not_found');
    return {
      notifications: d.notifications,
      push: d.push_provider,
      timezone: d.timezone,
      quiet: d.quiet_start === null || d.quiet_end === null ? null : { startMinute: d.quiet_start, endMinute: d.quiet_end },
    };
  }

  /** T-04: a new time zone or quiet window moves the release of alerts held for quiet hours on this device. */
  async saveDevice(deviceId: string, body: z.infer<typeof deviceBody>) {
    const client = await this.#pool.connect();
    try {
      await client.query('begin');
      // A token moves with the app: if another device row had it, that row loses it.
      if (body.push) {
        await client.query(`update devices set push_provider = null, push_token = null where push_provider = $1 and push_token = $2 and id <> $3`, [
          body.push.provider,
          body.push.token,
          deviceId,
        ]);
      }
      await client.query(
        `update devices set notifications = $2, push_provider = $3, push_token = $4, quiet_start = $5, quiet_end = $6, timezone = $7, last_seen_at = $8 where id = $1`,
        [deviceId, body.notifications, body.push?.provider ?? null, body.push?.token ?? null, body.quiet?.startMinute ?? null, body.quiet?.endMinute ?? null, body.timezone, new Date(this.#now())],
      );
      const now = this.#now();
      const held = await client.query<{ id: string }>(
        `select d.id from deliveries d join alerts a on a.id = d.alert_id where d.device_id = $1 and d.status = 'held' and not a.first_check`,
        [deviceId],
      );
      const release = quietEndsAt(now, body.timezone, body.quiet);
      for (const r of held.rows) await client.query(`update deliveries set release_at = $2 where id = $1`, [r.id, new Date(release)]);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return this.device(deviceId);
  }
}
