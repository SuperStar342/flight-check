-- M4-4：去预订与「订好了吗」（rules.md J-01 至 J-05、M-07）。
-- 跳转本身不入库：隐私说明里没有这一项，询问 D17 的时机由 App 在本机记住（J-04）。

alter table monitors
  -- 用户自愿填写的实付价，只给自己看（J-05）；只有因「已预订」结束的监测才有。
  add column booked_price_minor bigint check (booked_price_minor > 0),
  -- D17「不再询问」按监测记住（J-04）。
  add column ask_booked boolean not null default true,
  add check (booked_price_minor is null or end_reason = 'booked');
