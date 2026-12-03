# App 图标

App 共用 44 枚图标：33 枚来自设计系统 `design-system/project/components/src/icons.ts`，11 枚是这里新增的。

新增图标与设计系统同规格：24×24 画布、1.5px 描边、圆头圆角、单色线性、固定墨色 `#64748b`。界面里颜色跟随文字。

| 新增 | 用途 |
| --- | --- |
| `chevron-left` | 返回 |
| `plus` `minus` | 新建；人数加减 |
| `pause` | 暂停监测 |
| `user` | 账号、乘客 |
| `mail` | 邮箱 |
| `globe` | 城市（全部机场） |
| `trash` | 删除 |
| `info` | 信息提示 |
| `wifi-off` | 无网络 |
| `eye` | 隐私与数据 |

没有写进 `icons.ts`：那是设计系统的源文件，你确认后再合并。

使用规则沿用设计系统：

- 图标旁边有同义文字时不加朗读标签；单独出现时必须给标签。
- `trend-down`、`trend-up`、`trend-flat` 只在涨跌徽标里用。
- 离开 App 的操作必须带 `external`，朗读标签为「离开 FlightCheck」。
- 不放任何平台 Logo，来源一律用纯文字名称。
