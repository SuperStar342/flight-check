-- M3：抓价调度、价格记录、健康度（计划书 6、7.2、7.3；rules.md F-01 至 F-12）。

alter table query_keys
  add column health text not null default 'pending' check (health in ('pending', 'ok', 'noresult', 'failing', 'currency')),
  add column ever_priced boolean not null default false,
  add column lease_until timestamptz,
  add column last_checked_at timestamptz,
  add column last_valid_at timestamptz,
  -- 疑似异常价等待复查时记下金额（F-06）。
  add column confirming_minor bigint;

create index query_keys_due on query_keys (next_check_at) where next_check_at is not null;

-- 只增不改；attempt 是领取任务时的令牌，同一次执行重复写入只算一条（7.3 进程崩溃）。
create table observations (
  id bigint generated always as identity primary key,
  query_key_id uuid not null references query_keys (id) on delete cascade,
  attempt uuid not null,
  source text not null,
  kind text not null check (kind in ('valid', 'empty', 'error', 'currency', 'suspect', 'stale', 'invalid')),
  amount_minor bigint check (amount_minor is null or amount_minor > 0),
  currency char(3),
  price_time timestamptz,
  checked_at timestamptz not null,
  unique (query_key_id, attempt),
  check ((kind in ('valid', 'currency', 'suspect', 'stale')) = (amount_minor is not null and price_time is not null))
);

create index observations_key_time on observations (query_key_id, checked_at desc);
create index observations_valid on observations (query_key_id, price_time desc) where kind = 'valid';

-- 每个查询键只留最近一次的航班列表。
create table offers (
  query_key_id uuid primary key references query_keys (id) on delete cascade,
  source text not null,
  checked_at timestamptz not null,
  offers jsonb not null
);
