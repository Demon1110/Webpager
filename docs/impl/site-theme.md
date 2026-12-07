# 站点主题（Global Styles）

一套“整站公共外观”的配置：色彩、正文、H1–H6、按钮、链接、边框。参考 GrapesJS Studio 的 Global Styles 面板字段，但落在本项目的两层样式模型里——**主题只是元素默认值，节点自己的类名与样式永远优先**。

## 1. 目标与边界

要解决的是“改一处、整站生效”的重复劳动：主色改了，按钮、链接、表单焦点都要跟着变；正文改成 18px，所有没写死字号的段落一起变。

不解决的是“接管所有元素”。三条硬边界：

- **类名优先**：主题生成的选择器一律 `:where()`，特异性压到元素级。任何一个 `.text-3xl`、`.wp-n-<id>` 覆盖类都能压过主题。所以主题不会破坏已有设计稿。
- **只作用在 `.wp-page` 下**：`:root` 变量除外。否则导出站点没事，编辑器自己的按钮、链接会被一起染成站点配色。
- **不接管用户内容**：片段本身只提供结构与排版，配色已改成语义类（§3.1），所以片段会跟随主题；但用户手工粘进来的 HTML、或自己写死的类名，仍按类名优先。基础组件的按钮、链接、表单控件用 `.wp-t-btn` / `.wp-t-link` / `.wp-t-field`，同样跟随主题。

## 2. 数据模型

`src/editor/model/theme.ts` 定义 `SiteTheme`，挂在 `Project.theme?: SiteTheme` 上（可选字段，老工程不用迁移）。

```
scheme   light / dark / auto（跟随系统）/ switch（页内切换）
colors   primary / secondary / accent / success / warning / error
body     background / color / fontSize / lineHeight / fontFamily
dark     background / color / border（深色模式的三项，语义色深浅共用）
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

### 3.1 语义色层（片段靠它跟随主题）

光有 `--wp-color-bg / text / border` 不够拼页面：卡片要“比底色浅一点的表面”、弱化文字要“介于文字与底色之间”、标签底色要“主色的淡染”。这些都做成派生变量，全部由 `color-mix()` 从三个基础色混出来，深浅两套各算一遍：

| 变量 | 浅色 | 深色 |
| --- | --- | --- |
| `--wp-surface` | `#fff` 92% + 底色 | `#fff` 8% + 底色（卡片比底亮一档） |
| `--wp-surface-soft` | 主色 7% + 底色 | 主色 15% + 底色 |
| `--wp-surface-strong` | 主色 58% + `#0b1220`（深色带） | 主色 24% + 底色（同色系深一档） |
| `--wp-ink-muted` | 文字 62% + 底色 | 文字 58% + 底色 |
| `--wp-tint` | 主色 13% + 表面 | 主色 20% + 底色 |
| `--wp-tint-ink` | 主色 72% + 文字 | 主色 40% + 文字（深底上要亮） |
| `--wp-on-accent` | `#fff` | 底色 88% + 黑（亮主色上用暗字） |
| `--wp-on-strong` | `#fff` | 文字色 |

片段模板只写语义类，不再写 `bg-teal-50` / `text-slate-600` 这类调色板类：

- `.wp-t-surface` / `.wp-t-surface-soft` / `.wp-t-surface-strong`：三层表面。
- `.wp-t-card`：表面 + 1px 边 + 主题圆角，hover 边框向主色靠。
- `.wp-t-ink` / `.wp-t-ink-muted` / `.wp-t-dim`：正文、弱化正文、当前色降透明度。
- `.wp-t-tint`：标签 / 徽标底色（主色淡染 + 可读文字色）。
- `.wp-t-accent`：主色实底（轮播屏、强调块）。
- `.wp-t-line`：边框色（配 `border` / `border-b` 这类宽度类）。
- 按钮继续用 `.wp-t-btn` / `.wp-t-btn--ghost`，跟随按钮四项配置。

好处是**一处换肤、两套深浅同时成立**：换方案只改变量，模板一个字都不用动。代价与限制写在 §10。

深色模式只覆盖三个变量：`--wp-color-bg` → `dark.background`、`--wp-color-text` → `dark.color`、`--wp-border-color` → `dark.border`。主色、强调、标题字号这些一律沿用浅色那一套——所以选深色方案时要选本身够亮的语义色，而不是让引擎去反推对比度。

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

## 7. 色彩模式与配色方案

### 7.1 四种色彩模式

`scheme` 有四个值，语义明确写死在 `SCHEMES` 里：

- `light`：站点固定浅色，导出后与用户系统设置无关。
- `dark`：站点固定深色，`--wp-color-bg / text / border` 直接取 `dark` 三项。
- `auto`：跟随系统，导出后由 `prefers-color-scheme` 决定。
- `switch`：页内切换——页面上放一个按钮，访问者自己点，选过就记住（见 7.4）。

CSS 产出顺序（`themeToCss`，顺序即优先级）：

```
:root { 浅色（scheme=dark 时换成深色值） }
@media (prefers-color-scheme: dark) { :root:not(.light) { 深色 } }   ← 仅 scheme=auto 时生成
.light { 浅色 }
.dark { 深色 }
```

深色走的是 **Tailwind 的 class 策略**（`darkMode: 'class'`）：`.dark` 挂在 `<html>` 上就行，`.light` / `.dark` 类选择器与 `:root` 同为 0-1-0，靠先后顺序取胜，所以手动切换能压过系统偏好，画布也能用同一条规则强制预览（`applyCanvasScheme()` 只改 `#wp-canvas` 的 `.light` / `.dark` 类）。

这里踩过一次坑：这两块最初写成 `:where(.light)` / `:where(.dark)`，语法上“特异性归零更安全”，但公开的 `:root` 是 0-1-0，`:where()` 永远压不过它——画布切深浅就静默失效（文字变了、底色不变）。变量块必须用类选择器，元素级默认值那批规则才继续用 `:where()`。

`themeVariables(theme, mode)` 第二参只切换那三个变量，用于面板色卡预览与导出核对。

### 7.2 内置 16 套方案

`THEME_PRESETS: ThemePreset[]`，每项 `{ id, name, note, scheme, patch }`：

| 类型 | 方案 |
| --- | --- |
| 浅色 | 青瓷 teal（即默认）· 深海 ocean · 靛蓝 indigo · 森林 forest · 落日 sunset · 玫瑰 rose · 咖啡 coffee · 极简黑白 mono · 暖砂 sand · 北欧灰 nord · 紫罗兰 violet |
| 深色 | 石墨黑 graphite · 午夜紫 midnight · 科技青 cyber · 翡翠深色 emerald |
| 跟随系统 | 昼夜双色 daynight |

两条纪律：

- **只换色，不换排版**：`applyThemePatch(base, patch)` 只覆盖 `patch` 里出现的字段，字号 / 行高 / 字体 / 圆角 / 标题排版保留用户当前值。这样用户在调过字号之后换方案不会被打回默认。
- **方案自带 mode**：`scheme` 挂在 preset 上而不是 `patch` 里，`applyPreset(base, preset)` 一次把配色与模式都写进去，避免出现“套了深色方案但仍是浅色模式”的半截状态。

`matchPreset(theme)` 用「配色字段 + scheme 全等」判定当前落在哪套方案上（点亮卡片）；用户微调过任意配色就会变回未匹配（不高亮），这是有意的：卡片代表“整套方案”，不是“大致同系”。

### 7.3 面板

检查器「站点主题」页签最上面两个分组：

- **配色方案 16 套**：两列网格，每张卡 = 4 个色点（主色 / 强调 / 底色 / 文字）+ 名称 + `浅色·深色·跟随 + 说明`。点击 = 一次 `commitTheme`，可撤销。
- **色彩模式**：四档分段控件（`.wp-scheme-seg`，2×2 排布），带随模式变化的说明文案。切模式只改 `scheme`，不动配色。选「页内切换」时若页面上还没有切换按钮，会自动放一个（并给一次撤销点）；已有则只显示「重新放置切换按钮」入口。

下面才是原先的 色彩 / 正文 / 深色模式 / 标题 / 按钮 / 链接 / 边框 / 恢复默认。新增的「深色模式」分组就是 `dark` 三项的可视化编辑入口。

### 7.4 页内切换（Tailwind class 策略）

「页内切换」不是特效，就是 Tailwind 官方的 `darkMode: 'class'`：

1. **开关本体**：根元素上的 `.dark` 类。主题变量块 `:where(.dark)` 与工具类 `dark:bg-slate-900` 编译出的 `:is(.dark *)` 同时认这个类，所以按钮按一下，底色、文字、边框和所有 `dark:` 工具类一起翻。
2. **按钮是一个普通节点**：基础组件「明暗切换」（`theme-toggle`）展开成 `<button class="wp-theme-toggle">☀/☾ + 文案</button>`，可以选中、拖走、改文案、删掉。太阳/月亮不是两套图片，靠 `:where(.dark) .wp-theme-toggle-sun { display:none }` 互斥。
3. **首屏不闪**：`renderDocument()` 在 `<head>` 里内联一段 `themeBootScript()`，在 body 渲染前就按「已存偏好 → 站点默认 → 系统偏好」的顺序决定是否加 `.dark`。
4. **记住选择**：`js/theme.js` 绑定 `.wp-theme-toggle` 的点击，切类名 + 写 `localStorage['wp-theme']`；`auto` 模式下没有手动选择时还会跟随 `prefers-color-scheme` 变化。
5. **只在需要时注入**：`themeNeedsRuntime(scheme, hasToggle)` —— 页面上有按钮，或主题是 `switch`，才产出 `js/theme.js`；固定深色直接写进 `<html class="dark">`，连脚本都不用跑。
6. **画布同构**：画布不跑脚本，`applyCanvasScheme()` 直接把 `.dark` / `.light` 打在 `#wp-canvas` 上；在画布上点这个按钮只切预览（不入撤销栈、不改工程主题），方便检查两套配色。

产物里就是这三件：`<html class="dark">`（可选）、`<script defer src="js/theme.js">`、`.wp-theme-toggle` 的样式与节点。没有任何框架依赖，`file://` 打开也能点。

## 8. 撤销

`HistoryEntry` 增加 `{ kind: 'theme', before, after }`，整份主题快照入栈。`commitTheme()` 里前后用 `JSON.stringify` 比较，值没变就不入栈（取色器拖动结束回到原色时不产生空记录）。

撤销 / 重做走 `applyHistory` → `render()` → `renderCanvas()` → `applyBaseCss()`，画布与变量同步回滚。

## 9. 安全

主题值会进 CSS，来源包括面板输入和导入的工程 JSON，所以逐个字段过滤：

- `safeColor`：hex / `rgb()` / `hsl()` / 命名色（纯字母）/ `var(--…)`。
- `safeLength`：数字带单位 / `0` / `var(--…)`。
- `safeWeight`：100–900 或 `normal|bold|bolder|lighter`。
- `safeFontFamily`：只允许字母、数字、空格、逗号、引号、连字符、中文。
- 统一前置拦截 `<>{};` `url(` `expression` `@import` `javascript:`。

非法值回落到该字段的默认值，不会把 `}` 或 `<script>` 带进 CSS。

## 10. 已知限制

- **已有节点不跟随**：主题只影响“没有类名覆盖的元素”。在本轮之前插进页面的片段已经展开成带 `bg-teal-50` 的普通节点，改主题它们不会变——这是“类名优先”的必然结果，也是不破坏既有设计稿的代价。**新插入的片段已改成语义类，会跟随主题与深浅切换**；老页面想跟上，把旧片段删掉重新插入即可（或手工把类名换成 §3.1 那批）。
- **内置片段不再自带品牌色**：hero、feature-cards 等现在只提供结构与排版，配色全交主题——所以“换方案片段不变色”这个旧限制已经消失，反过来“片段不再有独立品牌感”是新代价。
- **深色模式下自带底色的老片段仍会“半截”**：仍带 `bg-teal-50` / `text-teal-900` 的老节点不随 `scheme=dark` 反转。要彻底一致只能重插。
- **`dark:` 只在有 `.dark` 祖先时生效**：这是 class 策略的代价——`auto` 模式靠首屏脚本补类，禁用 JS 时 `dark:` 工具类不生效（主题变量仍按媒体查询正常切换）。
- **页内切换按钮不会自己同步选中态**：画布上点它只切预览，不走 `commitTheme`，所以撤销栈里没有这一步；要改按钮文案 / 位置，直接从元素设置面板改。
- **深色只覆盖三项**：`dark` 只有底色 / 文字 / 边框，主色与强调色深浅共用。需要“深色下按钮更亮”就要给 `dark` 加 `primary` 覆盖字段（尚未做）。
- **方案只换色不换排版**：字体、字号比例、圆角、间距都不在 `patch` 里。
- **标题颜色为空才继承**：一旦给 H2 设了颜色，它就不再跟正文色走。
- **表单控件的浏览器原生部分**（checkbox / radio 的勾选样式）不受主题控制。

## 11. 验证记录

- `npx tsc --noEmit` 通过；`npx vitest run` **19 文件 / 209 例全绿**（新增 `tests/fragments-theme.test.ts` 7 例：片段模板无写死调色板类、有外观的片段都引语义类、base.css 含全部语义类规则、表面色深浅两套不同、深色块声明语义色、变量块用类选择器而非 `:where()`、深色方案下模板引用不变）。
- `npx vite build`：CSS 26.27KB / gzip 5.21KB，JS 216.96KB / gzip 69.81KB。
- 浏览器实测（`127.0.0.1:4317`）：新插的 hero / feature-cards / footer 在「青瓷·浅色」下是淡青 hero + 白卡 + 墨绿页脚；切「深色」后同一批节点整体翻成深底、卡片 `#1f2532`、边框 `#243044`、按钮保持主色实底、页脚比底深一档，无一节点停留在浅色。
- 浏览器实测（`127.0.0.1:4317`）：
  - 主题页签渲染 16 张方案卡、3 个模式按钮，默认高亮「青瓷」，模式高亮「浅色」。
  - 点「石墨黑」→ 卡片高亮、模式高亮「深色」、画布 `data-wp-scheme=dark`、画布背景 `rgb(11,15,22)`（`#0b0f16`）、正文色 `rgb(230,237,243)`（`#e6edf3`）、`--wp-color-primary` 变 `#22d3ee`。
  - 点「深海」→ 模式回「浅色」、`data-wp-scheme=light`、背景 `rgb(248,250,252)`、主色 `#2563eb`。
  - 点「昼夜双色」→ `data-wp-scheme` 被移除、背景为当前系统浅色 `#fff`，媒体查询接管。
  - 手动把模式切到「浅色」后方案卡全部取消高亮（配色仍是昼夜双色的值、但 mode 不符，`matchPreset` 判为未匹配）。
  - 撤销一次：回到上一套方案，画布背景与 `data-wp-scheme` 同步回滚。
  - 重新加载页面（等满 600ms 存档节流）：仍是「午夜紫」+ 深色，画布背景 `rgb(18,14,31)`、主色 `#a78bfa`，模式段高亮「深色」——`scheme` 与 `dark` 三项随工程一起持久化。
  - 模式切到「页内切换」：分段控件变 2×2 四档；画布 `#wp-canvas` 类名从 `… dark` 变 `… light`，「明暗切换」组件自动插进 header 的 flex 行内（`offsetTop=16`，没有另起一行）；面板出现「重新放置切换按钮 / 已放置 1 个」。
  - 点画布里的切换按钮：`#wp-canvas` 类名 `light → dark`，太阳图标 `display:block → none`、月亮 `none → block`，正文色跟到 `rgb(232,227,247)`；再点回浅色。这次点击不产生撤销记录（只切预览）。
  - 既有能力回归：主色联动按钮、裸 `h2` 取主题字号、画布背景变化不污染编辑器自身 `body`，均与上一轮一致。
- 本轮（片段语义化）实测细节：hero 浅色 `rgb(0.934, 0.971, 0.967)`（主色 7% 染底）、深色 `rgb(0.044, 0.147, 0.187)`；卡片浅色纯白、深色 `srgb(0.12, 0.145, 0.195)`；卡片边框浅 `#e5e7eb`、深 `#243044`；弱化正文深色 `srgb(0.557, 0.539, 0.613)`（对底色对比 ≥ 4.5:1）；徽标底色深色 `srgb(0.045, 0.173, 0.207)`、文字 `srgb(0.562, 0.790, 0.785)`（改前是深青压深底、几乎看不见，本轮把深色 `--wp-tint-ink` 从“主色 85%”调成“主色 40% + 文字”）。
