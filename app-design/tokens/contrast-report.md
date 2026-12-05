# 配色对比度

由脚本直接读取 `design-system/project/tokens.json` 计算，公式为 WCAG 2.x 相对亮度。
这里验证的是**变量配对**，不等于逐屏验证：逐屏结果见 `../design-review.md` 第 4 节（深色 2026-12-05 换色完成并逐屏查过文字对比度）。

| 主题 | 文字最低（要求 4.5） | 非文字最低（要求 3.0） |
| --- | --- | --- |
| 浅色 Daylight | 4.98（signal-up / signal-up-tint） | 3.37（border-control / surface-300） |
| 深色 Night flight | 4.69（brand-primary / brand-tint） | 3.64（border-control / surface-300） |

不达标配对：无

## 全部配对

| 前景 | 背景 | 用途 | 要求 | 浅色 | 深色 |
| --- | --- | --- | --- | --- | --- |
| ink-900 | surface-100 | 正文、标题 | 4.5 | 16.78 | 17.32 |
| ink-700 | surface-100 | 次要文字 | 4.5 | 9.73 | 12.69 |
| ink-500 | surface-100 | 辅助文字、时间 | 4.5 | 5.65 | 7.57 |
| ink-900 | surface-200 | 正文、标题 | 4.5 | 17.85 | 16.07 |
| ink-700 | surface-200 | 次要文字 | 4.5 | 10.35 | 11.78 |
| ink-500 | surface-200 | 辅助文字、时间 | 4.5 | 6.01 | 7.03 |
| ink-900 | surface-300 | 正文、标题 | 4.5 | 15.88 | 14.48 |
| ink-700 | surface-300 | 次要文字 | 4.5 | 9.21 | 10.61 |
| ink-500 | surface-300 | 辅助文字、时间 | 4.5 | 5.35 | 6.33 |
| brand-primary | surface-100 | 文字按钮 | 4.5 | 6.23 | 5.62 |
| brand-primary | surface-200 | 文字按钮、选中项、走势线 | 4.5 | 6.63 | 5.21 |
| brand-primary | brand-tint | 选中胶囊、信息提示标题 | 4.5 | 5.66 | 4.69 |
| ink-900 | brand-tint | 未读提醒正文 | 4.5 | 15.24 | 14.47 |
| ink-700 | brand-tint | 未读提醒说明 | 4.5 | 8.84 | 10.60 |
| ink-500 | brand-tint | 未读提醒时间 | 4.5 | 5.13 | 6.33 |
| ink-inverse | brand-primary | 主按钮、未读标、角标 | 4.5 | 6.63 | 5.62 |
| ink-inverse | brand-primary-hover | 主按钮按下 | 4.5 | 8.13 | 7.16 |
| ink-inverse | danger | 破坏性主按钮 | 4.5 | 6.54 | 8.19 |
| danger | surface-100 | 错误文字 | 4.5 | 6.14 | 8.19 |
| danger | surface-200 | 破坏性按钮、错误提示条 | 4.5 | 6.54 | 7.60 |
| signal-down | signal-down-tint | 涨跌徽标 | 4.5 | 5.41 | 5.61 |
| signal-down | surface-200 | 涨跌文字在卡片上 | 4.5 | 6.14 | 7.77 |
| signal-up | signal-up-tint | 涨跌徽标 | 4.5 | 4.98 | 6.36 |
| signal-up | surface-200 | 涨跌文字在卡片上 | 4.5 | 5.92 | 7.24 |
| signal-flat | signal-flat-tint | 涨跌徽标 | 4.5 | 5.35 | 5.64 |
| signal-flat | surface-200 | 涨跌文字在卡片上 | 4.5 | 6.01 | 7.03 |
| warn | warn-tint | 过期与抓取警告标题 | 4.5 | 5.81 | 7.34 |
| warn | surface-200 | 卡片内过期时间 | 4.5 | 6.40 | 9.41 |
| warn | surface-100 | 页面上的过期文字 | 4.5 | 6.02 | 10.14 |
| ink-700 | warn-tint | 警告说明 | 4.5 | 9.40 | 9.19 |
| ink-500 | surface-300 | 禁用按钮文字 | 4.5 | 5.35 | 6.33 |
| surface-200 | ink-900 | 短提示条（Toast） | 4.5 | 17.85 | 16.07 |
| border-control | surface-100 | 控件描边 | 3.0 | 3.56 | 4.36 |
| border-control | surface-200 | 控件描边、航迹线、关闭的开关 | 3.0 | 3.79 | 4.05 |
| border-control | surface-300 | 关闭的开关旋钮 | 3.0 | 3.37 | 3.64 |
| focus-ring | surface-100 | 焦点环 | 3.0 | 6.23 | 7.16 |
| focus-ring | surface-200 | 焦点环 | 3.0 | 6.63 | 6.64 |
| focus-ring | surface-300 | 焦点环 | 3.0 | 5.90 | 5.98 |
| ink-inverse | brand-primary | 打开的开关旋钮 | 3.0 | 6.63 | 5.62 |
| brand-primary | surface-200 | 走势线 | 3.0 | 6.63 | 5.21 |
| ink-500 | surface-200 | 目标线、次要图标 | 3.0 | 6.01 | 7.03 |
| ink-700 | surface-300 | 空态图标 | 3.0 | 9.21 | 10.61 |
| brand-primary | surface-100 | 页签选中图标 | 3.0 | 6.23 | 5.62 |
| danger | surface-200 | 错误输入框描边 | 3.0 | 6.54 | 7.60 |
