单条航线、单一来源的最低价卡片。

传入 `from`、`to`、`date`、`price`、`delta`、`source`、`fetchedAt`；给了 `href` 则整卡是链接。

- 航线、日期、价格、变动、抓取时间、来源缺一不可。
- 抓取超过 `staleAfter`（默认 60 分钟）自动转为 `warn` 色并提示"可能已变动"。
- 卡内不放按钮，不用装饰图或渐变。
- 多来源比价用 `FlightRow`。
