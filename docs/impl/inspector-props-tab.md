# 检查器「属性」页签（properties 与 styles 分家）

对应 GrapesJS 的 Style / Settings 两块面板。此前「属性（HTML 标签属性）」是「元素设置」页签里的第 4 个折叠段：
改个颜色要先滚过类名、样式、属性三张表，属性段还默认折叠，等于藏起来。

本轮把 properties 拆成独立页签，与「元素设置」并列排在它右边；styles 留在元素设置里。

## 分工（这就是两者唯一的区别）

| 概念 | 页签 | 数据落在哪 | 出口 |
| --- | --- | --- | --- |
| styles | 元素设置 | `node.classList`（Tailwind）+ 页面/全局 `StyleRule` + 老工程 `inlineStyle` | `<style>` 里的 CSS 规则 / `css/site.css` |
| properties | 属性 | `node.attrs` | 元素的 HTML 属性（`href` / `alt` / `data-*` / `aria-*`） |

判据：影响「长什么样」的写 styles，影响「这个标签是什么、指向哪、带什么数据」的写 properties。
把 `display: flex` 往属性页签里塞不会生效——属性只进 DOM 属性表。

## 改动

- `ui/inspector.ts`
  - `inspectorTabsHtml()` 增加 `props` 页签，顺序是 元素设置 → 属性 → 插件页签；未选中节点时与元素页同样禁用。
  - 新增 `elementPropsInspectorHtml()`：头部沿用 `<tag>` + 片段来源副标题，正文只放属性表。
  - `elementInspectorHtml()` 去掉 `attrsPanel`，元素页现在是：图层 → 片段参数 → 类名 → 样式 · CSS → 文字。
- `ui/inspector-sections/attrs.ts`：`AttrsHost` 增加可选 `open`，独立页签里默认展开（`<details open>`），嵌回元素页时仍旧折叠。
- `ui/inspector-sections/attrsWrite.ts`（新）：属性写回口径从 `app.ts` 搬出来——布尔属性写空串、URL 属性清空时保留空值、节点字段空串 / `false` 视为删除、新增属性校验。宿主只注入 `update` / `toast` / `rerender` 三个端口。
- `app.ts`：`renderInspector()` 增加 `props` 分支（只绑属性表，不绑样式与类名）；`inspector:tab` 命令接受 `'props'`，未选中返回 `false`；选中丢失时 `props` 与 `element` 一起回落到 `theme`。
- i18n：`tabs.props` / `tabHints.props` 中英各一条；`tabHints.element` 去掉“属性”二字。

## 为什么不是并排两栏

右栏默认 320–380px，两栏各 160px 放不下样式控件（一行 label + 控件已经吃满）。
页签是同一份宽度的时间切分，比并排的空间切分更抗窄屏；插件页签再多也不会把属性页挤掉——页签条是 `auto-fit` 等分。

## 验证

`tests/view-inspector.test.ts` 14 例、`tests/inspector-sections.test.ts` 27 例、`tests/inspector-props-tab.test.ts` 3 例（真实挂 EditorApp 的接线烟测）、`tests/architecture-rules.test.ts` 8 例、`tests/i18n.test.ts` 8 例全绿；`npx vite build` 通过。

新增用例覆盖：属性页签与元素页签的相邻顺序与禁用态、元素页不再含属性段、`AttrsHost.open` 的展开分支、布尔属性 / URL 属性 / 节点字段 / 非法新增四条写回口径。

`app.ts` 因拆出 `attrsWrite.ts` 净减约 50 行，仍在 5150 行预算内（无需改 `LINE_BUDGET`）。