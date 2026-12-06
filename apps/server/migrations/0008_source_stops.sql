-- F-13 至 F-16：数据源终止。由我们在服务端手工登记（npm run source:stop），不由程序根据失败自动判定。

create table source_stops (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  -- null 表示整个来源；否则只停这些航线，每项写作「出发-到达」三字代码，如 'PEK-SHA'（有方向）。
  routes text[] check (routes is null or cardinality(routes) > 0),
  effective_at timestamptz not null,
  note text not null default '',
  recorded_at timestamptz not null default now(),
  -- F-14 只处理一次：之后再新建的同航线监测按普通航线处理（F-16）。
  processed_at timestamptz,
  ended integer check (ended is null or ended >= 0),
  -- 同一来源恢复供价时解除整个来源的终止（F-16）；已结束的监测不恢复（M-07）。
  lifted_at timestamptz,
  check ((processed_at is null) = (ended is null)),
  check (lifted_at is null or routes is null)
);

create index source_stops_due on source_stops (source, effective_at) where processed_at is null and lifted_at is null;

-- F-15：每个账号每次终止一条通知；merged 记这次结束了几个监测，monitor_id 是其中最早建的那个。
alter table alerts drop constraint alerts_type_check;
alter table alerts add constraint alerts_type_check check (type in ('price', 'available', 'expiring', 'outage', 'source'));
alter table alerts add column source_stop_id uuid references source_stops (id);
alter table alerts add constraint alerts_source_stop check ((type = 'source') = (source_stop_id is not null));
