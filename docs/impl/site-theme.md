# 站点主题（Global Styles）

一套“整站公共外观”的配置：色彩、正文、H1–H6、按钮、链接、边框。参考 GrapesJS Studio 的 Global Styles 面板字段，但落在本项目的两层样式模型里——**主题只是元素默认值，节点自己的类名与样式永远优先**。

## 1. 目标与边界

要解决的是“改一处、整站生效”的重复劳动：主色改了，按钮、链接、表单焦点都要跟着变；正文改成 18px，所有没写死字号的段落一起变。

不解决的是“接管所有元素”。三条硬边界：

- **类名优先**：主题生成的选择器一律 `:where()`，特异性压到元素级。任何一个 `.text-3xl`、`.wp-n-<id>` 覆盖类都能压过主题。所以主题不会破坏已有设计稿。
- **只作用在 `.wp-page` 下**：`:root` 变量除外。否则导出站点没事，编辑器自己的按钮、链接会被一起染成站点配色。
- **不接管片段**：内置片段（hero、feature-cards 等）自带设计，写死不跟随主题；基础组件中的按钮、链接、表单控件特意改成 `.wp-t-btn` / `.wp-t-link` / `.wp-t-field`，它们跟随主题。

## 2. 数据模型

`src/editor/model/theme.ts` 定义 `SiteTheme`，挂在 `Project.theme?: SiteTheme` 上（可选字段，老工程不用迁移）。

```
colors   primary / secondary / accent / success / warning / error
body     background / color / fontSize / lineHeight / fontFamily
headings h1–h6 各 { color?, fontSize, lineHeight, fontWeight }
button   background / color / radius / fontWeight
link     color / decoration(none|underline)
border   color / radius
```

`normalizeTheme()` 逐字段回落到默认值：缺字段补默认、空字符串当“没设”、非法类型忽略。`DEFAULT_THEME` 是唯一基线，面板的 ↺ 与「恢复默认主题」都回它。

面板读写用扁平路径（`colors.primary` / `headings.h2.fontSize`）走 `getThemeValue` / `setThemeValue`；写回是不可变的，撤销栈才能拿到干净快照。

## 3. 变量表

所有取值先落成 `--wp-*` 变量，再被元素规则引用。片段与用户自写样式可直接引用同一批变量，导出后名字不变。

| 变量 | 来源 |
| --- | --- |
| `--wp-color-primary` `-secondary` `-accent` `-success` `-warning` `-error` | colors |
| `--wp-color-bg` `--wp-color-text` `--wp-font-body` `--wp-body-size` `--wp-body-leading` | body |
| `--wp-h1-size` `--wp-h1-leading` `--wp-h1-weight` `--wp-h1-color`（h2–h6 同构） | headings |
| `--wp-btn-bg` `--wp-btn-color` `--wp-btn-radius` `--wp-btn-weight` | button |
| `--wp-link-color` `--wp-link-decoration` | link |
| `--wp-border-color` `--wp-border-radius` | border |

“按钮背景默认 `var(--wp-color-primary)`”“链接颜色默认 `var(--wp-color-primary)`”是刻意的：改主色等于整站换肤，不需要用户再单独改按钮和链接。

## 4. 层序与特异性

`buildBaseCss(theme)` 的拼接顺序是 **preflight → 主题 → 动效**。

- 主题必须在 preflight 之后。preflight 里 `h1–h6 { font-size: inherit }` 与主题的 `:where(.wp-page) h1` 同特异性（`:where()` 贡献 0），只能靠“后写”取胜。顺序反了标题字号会被吃掉。
- 主题必须对所有类名让位，所以整块规则包 `:where(.wp-page)`：

```css
:where(.wp-page) h1 { font-size: var(--wp-h1-size); … }
```

整条规则特异性 = `h1` 的元素级 0,0,1，低于任何 `.text-3xl`（0,1,0），也低于覆盖类 `.wp-page .wp-n-<id>`（0,2,0）。

## 5. 三处同源

主题只有一个真源：`buildBaseCss(this.project.theme)`。

- 编辑器：`injectBaseCss(document, css)` 写进 `<style data-wp-base>`（head 最前，editor.css 在它之后，所以编辑器自身外观不受影响）。
- 导出：`buildExport()` 把同一份文本写进 `css/base.css`。
- 几何指纹：`measureAllPages()` 用同一份文本喂 iframe，指纹与产物不漂移。

画布 `#wp-canvas` / `.wp-canvas-frame` 的背景、字体、字号、颜色改成引用 `--wp-color-bg` / `--wp-font-body` / `--wp-body-size` / `--wp-body-leading`（带兜底值），所以改主题时画布立刻跟着变，是所见即所得。

## 6. 面板交互

检查器现在是三个页签：**页面设置 / 站点主题 / 元素设置**（插件页签排在其后）。`inspectorTab` 增加 `'theme'`，`inspector:tab` 命令也接受它。

- 色彩 6 个色块：色卡 + 色值输入 + 取色器，两列网格。
- 正文 5 行、按钮 4 行、链接 2 行、边框 2 行，复用元素样式面板的 `.wp-css-row` 骨架。
- 标题 H1–H6 各一个折叠组（颜色 / 字号 / 行高 / 字重），颜色留空表示继承正文颜色。

事件分两种：

- 文本输入监听 `change`（失焦或回车），避免每敲一个字符就入一次撤销栈。
- 取色器监听 `input`（拖动实时跟手）。

改动**不重建面板**：`commitTheme()` 只更新 `<style data-wp-base>` 的文本，然后 `syncThemeRow()` 把同行控件、色卡颜色、`is-set` 标记对齐到过滤后的值。否则每改一项都会丢焦点。

在主题页签时选中别的节点，页签不会被弹回“元素设置”——自动切页签只在当前是 `page` / `element` 时发生。

## 7. 撤销

`HistoryEntry` 增加 `{ kind: 'theme', before, after }`，整份主题快照入栈。`commitTheme()` 里前后用 `JSON.stringify` 比较，值没变就不入栈（取色器拖动结束回到原色时不产生空记录）。

撤销 / 重做走 `applyHistory` → `render()` → `renderCanvas()` → `applyBaseCss()`，画布与变量同步回滚。

## 8. 安全

主题值会进 CSS，来源包括面板输入和导入的工程 JSON，所以逐个字段过滤：

- `safeColor`：hex / `rgb()` / `hsl()` / 命名色（纯字母）/ `var(--…)`。
- `safeLength`：数字带单位 / `0` / `var(--…)`。
- `safeWeight`：100–900 或 `normal|bold|bolder|lighter`。
- `safeFontFamily`：只允许字母、数字、空格、逗号、引号、连字符、中文。
- 统一前置拦截 `<>{};` `url(` `expression` `@import` `javascript:`。

非法值回落到该字段的默认值，不会把 `}` 或 `<script>` 带进 CSS。

## 9. 已知限制

- **已有节点不跟随**：主题只影响“没有类名覆盖的元素”。之前插入的片段已展开成带 Tailwind 类的普通节点，改主题它们不会变——这是“类名优先”的必然结果，也是不破坏既有设计稿的代价。
- **内置片段不跟随**：hero、feature-cards 等自带品牌色与字号，改主题不生效。
- **深色背景要自己配正文色**：背景改深色后，正文颜色仍是原来的深灰，需要同时把“正文 · 文字颜色”改成浅色。不做自动对比度推导。
- **标题颜色为空才继承**：一旦给 H2 设了颜色，它就不再跟正文色走。
- **表单控件的浏览器原生部分**（checkbox / radio 的勾选样式）不受主题控制。

## 10. 验证记录

- `npx tsc --noEmit` 通过；`npx vitest run` **17 文件 / 187 例全绿**（新增 `tests/theme.test.ts` 10 例）。
- `npx vite build`：CSS 24.92KB / gzip 5.01KB，JS 200.62KB / gzip 64.28KB。
- 浏览器实测（`127.0.0.1:4317`）：
  - 检查器出现四个页签：页面设置 / 站点主题 / 元素设置 / 结构（插件）。
  - 主题面板 6 个色卡、43 个 `[data-theme]` 控件全部渲染。
  - 主色改 `#2563eb` → `--wp-color-primary` 与 `--wp-btn-bg` 同步变蓝；插入主按钮，计算样式 `background: rgb(37, 99, 235)`、`border-radius: 8px`、`font-weight: 600`，全部来自主题。
  - 插入裸 `<h2>`：32px / 38.4px / 700 / 正文色 `#111827`，与 `--wp-h2-*` 一致；插入自带 `text-3xl` 的标题片段仍是 30px，验证“类名优先”。
  - 背景改 `#0f172a` → 画布与画布容器背景同步变深，编辑器自身 `body` 仍是 `#f0fdfa`（浅色），验证不污染 UI。
  - 连续撤销 6 次：主色回 `#0d9488`、背景回 `#ffffff`、H1 字号回 40px；重做一次回到蓝，再撤销又回青。
  - 「恢复默认主题」一键回默认；撤销栈与画布同步。
  - 刷新页面后主题仍在（存进 `.wp.json` 同一份工程，`Project.theme` 跟着 `localStorage` 走）。
