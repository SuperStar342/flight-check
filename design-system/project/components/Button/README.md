触发操作的按钮，分主、次、幽灵、危险四种。

传入 `children`，可选 `icon`、`external`，其余属性与原生 button 相同。

- `primary` 一屏最多一个，如"订阅价格监控"。
- `danger` 用于"取消监控"等破坏性操作，颜色是 `danger` 而不是 `signal-up`。
- 跳往来源平台的按钮必须加 `external`，提示用户将离开 FlightCheck。
- 高度 32 / 40 / 48，圆角 `radius-md`，焦点环 `focus-ring`。
