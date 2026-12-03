-- M4：提醒与投递（计划书 6、7.4、7.5；rules.md A-01 至 A-14）。

-- 提醒类型开关按账号，静音按设备（A-09）。
alter table accounts
  add column notify_price boolean not null default true,
  add column notify_available boolean not null default true,
  add column notify_expiring boolean not null default true,
  add column notify_outage boolean not null default true;

alter table devices
  add column notifications text not null default 'unknown' check (notifications in ('unknown', 'granted', 'denied')),
  add column push_provider text check (push_provider in ('local', 'expo')),
  add column push_token text,
  -- 分钟数，从当地 0 点算；两者都为空表示不静音。
  add column quiet_start smallint check (quiet_start between 0 and 1439),
  add column quiet_end smallint check (quiet_end between 0 and 1439),
  add check ((quiet_start is null) = (quiet_end is null)),
  add check ((push_provider is null) = (push_token is null));

update devices set quiet_start = 1320, quiet_end = 480;
alter table devices alter column quiet_start set default 1320, alter column quiet_end set default 480;

create unique index devices_push_token on devices (push_provider, push_token) where push_token is not null;

-- 改条件时最新价已满足：界面显示「已达到条件」（A-13）。
alter table conditions add column met_on_edit boolean not null default false;

alter table monitors
  add column available_alert_at timestamptz,          -- A-07 的冷却
  add column outage_alerted boolean not null default false, -- A-08 恢复前只提醒一次
  add column expiring_alerted boolean not null default false; -- P-EXPIRY-NOTICE 只提醒一次

create table alerts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts (id) on delete cascade,
  monitor_id uuid not null references monitors (id) on delete cascade,
  type text not null check (type in ('price', 'available', 'expiring', 'outage')),
  condition_version integer not null,
  seq integer not null check (seq >= 1),
  -- I-03：价格提醒引用一条有效价格记录。
  observation_id bigint references observations (id),
  price_minor bigint,
  delivered_price_minor bigint,
  currency char(3),
  -- held：等首次确认或静音结束；done：已算作提醒；cancelled：复核取消（A-14）。
  status text not null check (status in ('held', 'done', 'cancelled')),
  first_check boolean not null default false,
  -- 静音保留时触发前的条件状态与期间是否离开过条件（A-05、A-14）。
  before_state jsonb,
  left_while_held boolean not null default false,
  merged integer not null default 1 check (merged >= 1),
  created_at timestamptz not null,
  settled_at timestamptz,
  read_at timestamptz,
  unique (monitor_id, type, condition_version, seq),
  check ((type = 'price') = (observation_id is not null))
);

create index alerts_account on alerts (account_id, created_at desc);
create index alerts_held on alerts (monitor_id) where status = 'held';

create table deliveries (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references alerts (id) on delete cascade,
  device_id uuid not null references devices (id) on delete cascade,
  status text not null check (status in ('held', 'queued', 'sent', 'inapp', 'cancelled', 'failed')),
  release_at timestamptz,
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null,
  unique (alert_id, device_id),
  check ((status in ('held', 'queued')) = (release_at is not null))
);

create index deliveries_due on deliveries (release_at) where status in ('held', 'queued');

-- 抑制记录：说明「为什么没有再提醒」（E8）和监控里的抑制数。
create table suppressions (
  id bigint generated always as identity primary key,
  monitor_id uuid not null references monitors (id) on delete cascade,
  condition_version integer not null,
  reason text not null check (reason in ('not_rearmed', 'cooldown')),
  price_minor bigint not null,
  at timestamptz not null
);

create index suppressions_monitor on suppressions (monitor_id, at desc);
