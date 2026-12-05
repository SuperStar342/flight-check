// 推送乙：Expo 发送与回执，用假的 HTTP 接口（不连 exp.host）。
import { describe, expect, it } from 'vitest';
import type { PushMessage } from '../src/alerts.ts';
import { ExpoPush } from '../src/push-expo.ts';

const NOW = Date.parse('2026-12-05T02:00:00Z');
const HOUR = 3_600_000;

interface Call {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeExpo(answer: (url: string, body: unknown) => { status: number; json: unknown }) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    const body = JSON.parse(init.body) as unknown;
    calls.push({ url, headers: init.headers, body });
    const r = answer(url, body);
    return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

const message = (n: number, over: Partial<PushMessage> = {}): PushMessage => ({
  deliveryId: `d-${n}`,
  provider: 'expo',
  token: `ExponentPushToken[t${n}]`,
  alertId: `a-${n}`,
  monitorId: `m-${n}`,
  type: 'price',
  createdAt: NOW - 60_000,
  ...over,
});

function expo(fetchFn: typeof fetch, accessToken?: string) {
  return new ExpoPush({
    texts: async (ids) => new Map(ids.map((id) => [id, { title: `title ${id}`, body: `body ${id}` }])),
    accessToken,
    now: () => NOW,
    ttlMs: 6 * HOUR,
    mergedText: (n) => ({ title: `${n} merged`, body: '' }),
    fetch: fetchFn,
  });
}

const okTickets = (body: unknown) => ({ status: 200, json: { data: (body as unknown[]).map((_, i) => ({ status: 'ok', id: `r-${i}` })) } });

describe('ExpoPush.send', () => {
  it('sends the words, the alert to open, the Android channel and a per-monitor tag; local receivers need no call', async () => {
    const { calls, fetchFn } = fakeExpo((_, body) => okTickets(body));
    const out = await expo(fetchFn).send([message(1), message(2, { provider: 'local', token: 'local-abc' })]);
    expect(out).toEqual([{ outcome: 'ok', ticket: 'r-0' }, 'ok']);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://exp.host/--/api/v2/push/send');
    expect(calls[0]?.headers.authorization).toBeUndefined();
    expect(calls[0]?.body).toEqual([
      {
        to: 'ExponentPushToken[t1]',
        title: 'title d-1',
        body: 'body d-1',
        data: { alertId: 'a-1', monitorId: 'm-1' },
        channelId: 'alerts',
        priority: 'high',
        sound: 'default',
        ttl: 6 * 3600 - 60,
        tag: 'm-1',
        collapseId: 'm-1',
      },
    ]);
  });

  it('maps ticket errors: a dead token is invalid (DS-11), anything else is retried (DS-09)', async () => {
    const { fetchFn } = fakeExpo(() => ({
      status: 200,
      json: {
        data: [
          { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
          { status: 'error', message: 'too big', details: { error: 'MessageTooBig' } },
        ],
      },
    }));
    expect(await expo(fetchFn).send([message(1), message(2)])).toEqual(['invalid', 'retry']);
  });

  it('retries everything when the request itself fails (429, 5xx, network)', async () => {
    const { fetchFn } = fakeExpo(() => ({ status: 429, json: { errors: [{ code: 'TOO_MANY_REQUESTS' }] } }));
    expect(await expo(fetchFn).send([message(1), message(2)])).toEqual(['retry', 'retry']);
    const broken = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await expo(broken).send([message(3)])).toEqual(['retry']);
  });

  it('merges price alerts released together to one phone after quiet hours into one push', async () => {
    const { calls, fetchFn } = fakeExpo((_, body) => okTickets(body));
    const held = NOW - 9 * HOUR;
    const token = 'ExponentPushToken[same]';
    const out = await expo(fetchFn).send([
      message(1, { token, createdAt: held }),
      message(2, { token, createdAt: held }),
      message(3, { token, createdAt: held, type: 'expiring' }),
    ]);
    const sent = calls[0]?.body as { title: string; data: object }[];
    expect(sent.map((m) => m.title)).toEqual(['2 merged', 'title d-3']);
    expect(sent[0]?.data).toEqual({});
    expect(out).toEqual([
      { outcome: 'ok', ticket: 'r-0' },
      { outcome: 'ok', ticket: 'r-0' },
      { outcome: 'ok', ticket: 'r-1' },
    ]);
  });

  it('sends at most 100 messages per request and adds the access token when set', async () => {
    const { calls, fetchFn } = fakeExpo((_, body) => okTickets(body));
    const out = await expo(fetchFn, 'secret-token').send(Array.from({ length: 150 }, (_, i) => message(i)));
    expect(calls.map((c) => (c.body as unknown[]).length)).toEqual([100, 50]);
    expect(calls[0]?.headers.authorization).toBe('Bearer secret-token');
    expect(out.every((r) => typeof r === 'object' && r.outcome === 'ok')).toBe(true);
  });
});

describe('ExpoPush.receipts', () => {
  it('reads receipts: ok, dead token, other errors; tickets without a receipt yet are left out (DS-10, DS-11)', async () => {
    const { calls, fetchFn } = fakeExpo(() => ({
      status: 200,
      json: {
        data: {
          r1: { status: 'ok' },
          r2: { status: 'error', details: { error: 'DeviceNotRegistered' } },
          r3: { status: 'error', details: { error: 'MismatchSenderId' } },
        },
      },
    }));
    const got = await expo(fetchFn).receipts(['r1', 'r2', 'r3', 'r4']);
    expect(calls[0]?.url).toBe('https://exp.host/--/api/v2/push/getReceipts');
    expect(calls[0]?.body).toEqual({ ids: ['r1', 'r2', 'r3', 'r4'] });
    expect([...got]).toEqual([
      ['r1', 'ok'],
      ['r2', 'invalid'],
      ['r3', 'error'],
    ]);
  });
});
