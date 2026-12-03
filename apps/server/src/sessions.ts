import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { HttpError } from './errors.ts';

export interface DeviceInfo {
  readonly platform: 'ios' | 'android' | 'web';
  readonly appVersion: string;
  readonly timezone: string;
  readonly locale: string;
}

export interface Identity {
  readonly accountId: string;
  readonly deviceId: string;
  readonly kind: 'anonymous' | 'email';
}

const hash = (token: string) => createHash('sha256').update(token).digest();

export async function createAnonymous(pool: Pool, device: DeviceInfo): Promise<{ token: string; identity: Identity }> {
  const token = randomBytes(32).toString('base64url');
  const { rows } = await pool.query<{ account_id: string; device_id: string }>(
    `with a as (insert into accounts (kind) values ('anonymous') returning id),
          d as (insert into devices (account_id, platform, app_version, timezone, locale)
                select id, $1, $2, $3, $4 from a returning id, account_id),
          s as (insert into sessions (device_id, token_hash) select id, $5 from d)
     select account_id, id as device_id from d`,
    [device.platform, device.appVersion, device.timezone, device.locale, hash(token)],
  );
  const row = rows[0];
  if (!row) throw new Error('anonymous account was not created');
  return { token, identity: { accountId: row.account_id, deviceId: row.device_id, kind: 'anonymous' } };
}

export async function identify(pool: Pool, authorization: string | undefined): Promise<Identity> {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? '')?.[1];
  if (!token) throw new HttpError(401, 'session_missing');
  const { rows } = await pool.query<{
    account_id: string;
    device_id: string;
    kind: 'anonymous' | 'email';
    ended: boolean;
  }>(
    `select a.id as account_id, d.id as device_id, a.kind,
            (s.revoked_at is not null or a.status <> 'active') as ended
       from sessions s
       join devices d on d.id = s.device_id
       join accounts a on a.id = d.account_id
      where s.token_hash = $1`,
    [hash(token)],
  );
  const row = rows[0];
  if (!row) throw new HttpError(401, 'session_unknown');
  if (row.ended) throw new HttpError(401, 'session_ended');
  return { accountId: row.account_id, deviceId: row.device_id, kind: row.kind };
}
