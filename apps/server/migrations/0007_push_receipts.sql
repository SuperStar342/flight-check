-- 推送乙（Expo）：发送后拿到回执编号，15 分钟后查回执（DS-10、DS-11）。
-- pushed_token 记下发送时用的令牌：回执说令牌失效时，只停用仍是这个令牌的设备（期间 App 可能已换了新令牌）。
alter table deliveries
  add column push_ticket text,
  add column pushed_token text,
  add column receipt text check (receipt in ('ok', 'invalid', 'error', 'missing')),
  add column receipt_at timestamptz;

create index deliveries_receipt_due on deliveries (sent_at) where push_ticket is not null and receipt is null;
