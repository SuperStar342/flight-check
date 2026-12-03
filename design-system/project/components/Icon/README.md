线性图标，颜色跟随所在文字。

传入 `name`；`size` 默认 20，密集处用 16，图例用 24。

- 图标独立承担含义时传 `label`，否则它对读屏软件隐藏。
- 涨跌图标只在 `TrendBadge` 内使用。
- 新增图标写进 `components/src/icons.ts`，保持 24 画布与 1.5px 描边。
