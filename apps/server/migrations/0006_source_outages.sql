-- F-11：数据源整体异常的时段。A-08 据此不逐个发「24 小时没抓到价格」，首页据此显示 F13 横幅。

create table source_outages (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  check (ended_at is null or ended_at >= started_at)
);

-- 同一数据源同一时间只有一段进行中的异常。
create unique index source_outages_open on source_outages (source) where ended_at is null;
create index source_outages_ended on source_outages (ended_at);

-- P-SOURCE-DOWN 按查询时间看最近 2 小时的全部请求。
create index observations_checked on observations (checked_at);
