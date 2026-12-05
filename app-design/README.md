# FlightCheck App 设计落地

Figma：https://www.figma.com/design/QIjl5A9nctZ01ZRylOZaqL

这里是把 Figma 设计落到本地的规格，不含任何 App 业务代码。设计依据是 `design-system/project`，本目录没有改动它。

## 当前状态（2026-12-05）

- 浅色、深色各 85 屏（12/5 补了 C1a、C1b、C7a、F16a，以及 G-10 的 B1a、C1c、A10）。浅色脚本检查通过；深色逐屏文字对比度通过；逐屏截图都只看了一部分。
- 审校的修改已在 12/5 同步到 Figma，例外和待你定的事见 `design-review.md` 第 6 节。
- 往返区间、合并超上限、人数加减已补画；App 已按 Figma 改了往返区间和舱位乘客面板（12/5）。

详情见 `design-review.md`。

## 文件

| 文件 | 内容 |
| --- | --- |
| `tokens/app-tokens.json` | 全部变量：颜色（浅、深）、字体、间距、圆角、阴影、App 尺寸 |
| `tokens/contrast-report.md` | 两套主题 44 组配对的对比度 |
| `icons/` | 新增的 11 枚图标与使用规则 |
| `components.md` | 17 个组件的变体、尺寸、无障碍要求 |
| `rules.md` | 产品规则与参数，唯一出处 |
| `flows.md` | 闭环、导航、通知入口 |
| `screens/index.md` | 78 屏索引，链接到每屏说明和 Figma 节点 |
| `screens/A-onboarding.md` 至 `F-settings.md` | 每屏说明 |
| `screens.json` | 屏幕的机器可读索引，供之后的截图测试使用 |
| `state-matrix.md` | 六类状态的覆盖情况 |
| `copy.zh-CN.json` | 490 条界面文案，标明与 Figma 是否一致 |
| `design-review.md` | 审校记录、差异、缺口、验证程度、待办 |

## 怎么用

1. 先看 `rules.md` 和 `flows.md`，再看具体屏幕。
2. 本地规格与 Figma 不一致时，以本地规格为准；`copy.zh-CN.json` 里 `figma` 不是 `same` 的条目就是不一致的地方。
3. 变量的数值只能在 `design-system/project/tokens.json` 里改，再重新生成这里的文件。
4. 示例航班都是虚构航司；「示例数据源」是占位名，数据源确定后替换。

## 节点编号

`screens.json` 里的 `figmaNode` 可直接拼成链接：
`https://www.figma.com/design/QIjl5A9nctZ01ZRylOZaqL?node-id=` 加上把冒号换成短横的编号。
