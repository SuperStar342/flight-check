create table accounts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('anonymous', 'email')),
  email text unique,
  status text not null default 'active' check (status in ('active', 'deleting', 'purged')),
  created_at timestamptz not null default now(),
  check ((kind = 'email') = (email is not null))
);

create table devices (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android', 'web')),
  app_version text not null,
  timezone text not null,
  locale text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index devices_account on devices (account_id);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references devices (id) on delete cascade,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index sessions_device on sessions (device_id);
