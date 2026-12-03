价格的数据来源标签，任何价格旁都必须出现。

传入 `source`：`trip`、`google-flights`、`ctrip`、`fliggy`、`qunar`。

默认显示纯文字名称。拿到授权文件后，在应用根部包一层 `SourceLogoProvider`，把 `logos={{ ctrip: "…/ctrip.svg" }}` 传进去，所有 `SourceTag` 会在名称前显示该 Logo；没传的来源仍是纯文字。

- 不用单字色块、字母或相近图形代替 Logo。
- 浅色与深色主题需要不同版本时，按当前主题传对应文件。
- 标签本身不可点击，点击由外层卡片承担。
