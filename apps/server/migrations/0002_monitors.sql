-- M2：监测、查询键、提醒条件、幂等键（计划书第 6 节；rules.md M-01、M-03、M-09、A-01）。

create table query_keys (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  origin char(3) not null,
  destination char(3) not null,
  depart_date date not null,
  return_date date,
  cabin text not null check (cabin in ('economy', 'premium', 'business', 'first')),
  adults smallint not null check (adults between 1 and 9),
  currency char(3) not null,
  next_check_at timestamptz,
  consecutive_failures integer not null default 0,
  consecutive_empty integer not null default 0,
  created_at timestamptz not null default now(),
  check (origin <> destination),
  check (return_date is null or return_date >= depart_date)
);

create table monitors (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts (id) on delete cascade,
  query_key_id uuid not null references query_keys (id),
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  end_reason text check (end_reason in ('expired', 'user', 'booked', 'source', 'merge', 'account_deleted')),
  origin_tz text not null,
  expires_at timestamptz not null,
  start_price_minor bigint,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check ((status = 'ended') = (end_reason is not null)),
  check ((status = 'ended') = (ended_at is not null))
);

-- M-01：同一账号内，未结束的监测按查询键唯一。
create unique index monitors_open_key on monitors (account_id, query_key_id) where status <> 'ended';
create index monitors_account on monitors (account_id, status, expires_at);

create table conditions (
  monitor_id uuid not null references monitors (id) on delete cascade,
  version integer not null check (version >= 1),
  type text not null check (type in ('target', 'drop', 'any')),
  target_minor bigint,
  drop_percent smallint,
  armed boolean not null default true,
  last_price_minor bigint,
  last_at timestamptz,
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (monitor_id, version),
  check ((type = 'target') = (target_minor is not null and target_minor > 0)),
  check ((type = 'drop') = (drop_percent is not null and drop_percent between 1 and 50))
);

create unique index conditions_current on conditions (monitor_id) where is_current;

-- M-09：同一账号、同一幂等键在有效期内返回同一结果。
create table idempotency_keys (
  account_id uuid not null references accounts (id) on delete cascade,
  key text not null,
  request_hash bytea not null,
  status_code integer not null,
  response jsonb not null,
  expires_at timestamptz not null,
  primary key (account_id, key)
);
