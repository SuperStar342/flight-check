// 推送乙：经 Expo 推送服务发到手机（Android 走 FCM）。接口与字段按 docs.expo.dev 的 sending-notifications 页（核实记录 V85）。
// 只是提示：送达没有保证，App 回到前台仍以提醒列表为准（计划书 5.4）。
import type { PushMessage, PushOutcome, PushProvider, PushReceipt, PushResult } from './alerts.ts';

const SEND_URL = 'https://exp.host/--/api/v2/push/send';
const RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
const SEND_BATCH = 100;
const RECEIPT_BATCH = 1000;
/** Same channel the app creates (notify.ts); Android drops a push whose channel does not exist. */
const CHANNEL = 'alerts';
/** A delivery sent this long after it was created was held for quiet hours (or retried): see `delayed` in inbox.ts. */
const DELAYED_MS = 5 * 60_000;

export type PushTexts = (deliveryIds: readonly string[]) => Promise<ReadonlyMap<string, { title: string; body: string }>>;

export interface ExpoPushOptions {
  /** The words of each push (Inbox.pushTexts). */
  readonly texts: PushTexts;
  /** Only needed when "enhanced push security" is on for the Expo project. */
  readonly accessToken?: string | undefined;
  readonly now: () => number;
  /** P-PUSH-TTL: a push that cannot be delivered within this time is dropped by FCM/APNs. */
  readonly ttlMs: number;
  readonly mergedText: (n: number) => { title: string; body: string };
  readonly fetch?: typeof fetch;
  readonly log?: (event: string, detail: Record<string, unknown>) => void;
}

interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
  channelId: string;
  priority: 'high';
  sound: 'default';
  ttl: number;
  /** A-10: a newer push for the same monitor replaces the one on screen (Android `tag`, iOS `collapseId`). */
  tag?: string;
  collapseId?: string;
}

type Ticket = { status: 'ok'; id: string } | { status: 'error'; message?: string; details?: { error?: string } };

export class ExpoPush implements PushProvider {
  readonly #o: ExpoPushOptions;
  readonly #fetch: typeof fetch;

  constructor(options: ExpoPushOptions) {
    this.#o = options;
    this.#fetch = options.fetch ?? fetch;
  }

  async send(messages: readonly PushMessage[]): Promise<readonly (PushOutcome | PushResult)[]> {
    const results: (PushOutcome | PushResult)[] = messages.map(() => 'retry');
    const expo = messages.map((m, i) => ({ m, i })).filter(({ m }) => m.provider === 'expo');
    // Deliveries to local receivers (甲) are only logged; the app shows them itself.
    for (const [i, m] of messages.entries()) if (m.provider === 'local') results[i] = 'ok';
    if (!expo.length) return results;

    const texts = await this.#o.texts(expo.map(({ m }) => m.deliveryId));
    const now = this.#o.now();
    const ttl = Math.max(60, Math.floor(this.#o.ttlMs / 1000));

    // One push per message, except price alerts released together to one phone after quiet hours: those become one (E9 push.merged).
    const groups: { indexes: number[]; message: ExpoMessage }[] = [];
    const released = new Map<string, number[]>();
    for (const { m, i } of expo) {
      if (m.type === 'price' && now - m.createdAt > DELAYED_MS) released.set(m.token, [...(released.get(m.token) ?? []), i]);
    }
    const merged = new Set<number>();
    for (const [token, indexes] of released) {
      if (indexes.length < 2) continue;
      for (const i of indexes) merged.add(i);
      const text = this.#o.mergedText(indexes.length);
      groups.push({ indexes, message: { to: token, ...text, data: {}, channelId: CHANNEL, priority: 'high', sound: 'default', ttl } });
    }
    for (const { m, i } of expo) {
      if (merged.has(i)) continue;
      const text = texts.get(m.deliveryId);
      if (!text) continue; // the alert vanished (account deleted); stays 'retry' and gives up after P-PUSH-TTL
      groups.push({
        indexes: [i],
        message: {
          to: m.token,
          ...text,
          data: { alertId: m.alertId, monitorId: m.monitorId },
          channelId: CHANNEL,
          priority: 'high',
          sound: 'default',
          ttl: Math.max(60, Math.floor((this.#o.ttlMs - (now - m.createdAt)) / 1000)),
          tag: m.monitorId,
          collapseId: m.monitorId,
        },
      });
    }

    for (let start = 0; start < groups.length; start += SEND_BATCH) {
      const batch = groups.slice(start, start + SEND_BATCH);
      const tickets = await this.#post<Ticket[]>(SEND_URL, batch.map((g) => g.message));
      for (const [k, g] of batch.entries()) {
        const ticket = tickets?.[k];
        const result: PushOutcome | PushResult = !ticket
          ? 'retry'
          : ticket.status === 'ok'
            ? { outcome: 'ok', ticket: ticket.id }
            : ticket.details?.error === 'DeviceNotRegistered'
              ? 'invalid'
              : 'retry';
        if (ticket?.status === 'error') this.#o.log?.('expo ticket error', { error: ticket.details?.error ?? ticket.message ?? 'unknown' });
        for (const i of g.indexes) results[i] = result;
      }
    }
    return results;
  }

  async receipts(tickets: readonly string[]): Promise<ReadonlyMap<string, PushReceipt>> {
    const out = new Map<string, PushReceipt>();
    for (let start = 0; start < tickets.length; start += RECEIPT_BATCH) {
      const ids = [...new Set(tickets.slice(start, start + RECEIPT_BATCH))];
      const data = await this.#post<Record<string, { status: 'ok' | 'error'; message?: string; details?: { error?: string } }>>(RECEIPTS_URL, { ids });
      for (const [id, r] of Object.entries(data ?? {})) {
        if (r.status === 'ok') out.set(id, 'ok');
        else {
          const error = r.details?.error ?? 'unknown';
          // MismatchSenderId and InvalidCredentials mean our FCM/APNs credentials are wrong: every push fails until fixed.
          this.#o.log?.('expo receipt error', { error });
          out.set(id, error === 'DeviceNotRegistered' ? 'invalid' : 'error');
        }
      }
    }
    return out;
  }

  /** null on any HTTP or network failure: the caller retries later (429 and 5xx with backoff, DS-09). */
  async #post<T>(url: string, body: unknown): Promise<T | null> {
    try {
      const res = await this.#fetch(url, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(this.#o.accessToken ? { authorization: `Bearer ${this.#o.accessToken}` } : {}),
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as { data?: T; errors?: { code?: string }[] } | null;
      if (!res.ok) {
        this.#o.log?.('expo request failed', { status: res.status, code: json?.errors?.[0]?.code ?? null });
        return null;
      }
      return json?.data ?? null;
    } catch (error) {
      this.#o.log?.('expo request failed', { error: String(error) });
      return null;
    }
  }
}
