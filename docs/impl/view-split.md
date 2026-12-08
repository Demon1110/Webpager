# 视图拆分：`HeaderView` / `PagesView`

P2 的第一次视图搬迁。目标不是"把行数挪走"，而是**让视图不再认识 `EditorApp`**：视图只依赖一个窄端口，因此能脱离整个编辑器单测，也让 `app.ts` 从"渲染 + 绑定 + 业务"三合一退回到"只做组装"。

## 为什么是窄端口，而不是报告里写的 `EditorPort`

报告第五节设想的是一个大 `EditorPort`（编辑器对外能力的全部接口）。落地时改成**每个视图一个窄端口**：`HeaderHost`（11 个成员）、`PagesHost`（7 个成员）。

理由很实际：一个大端口会把"所有视图需要的全部能力"写进一个接口，等于把 `EditorApp` 的 API 面原样抄一遍——视图依然能调到不该调的东西，只是绕了一层。窄端口天然做接口隔离：`HeaderView` 拿不到 `project`，`PagesView` 拿不到 `history`，想加依赖就必须改接口，改接口就得在评审里说明理由。

这是同一思路（依赖倒置）的更精确版本，报告的 `EditorPort` 概念在 P3 搬 `InspectorView` 时再评估是否需要一个聚合层。

## 两个视图

| 文件 | 行数 | 职责 | 端口 |
| --- | --- | --- | --- |
| `ui/icons.ts` | 17 | 7 个内联 SVG 常量 + `IconName` 类型 | — |
| `ui/header.ts` | 158 | 顶栏骨架、撤销/重做可用态、状态文本、按语言重挂文案、工程名同步 | `HeaderHost` |
| `ui/pages.ts` | 171 | 页面页签、导航编辑器 HTML、导航交互绑定、`countNav` | `PagesHost` |

`HeaderView` 的公开方法：`html()` / `mount(root)` / `updateHistory()` / `setStatus(text, tone?)` / `relabel()` / `remount()` / `syncName(name)`。
`PagesView` 的公开方法：`renderTabs(root)` / `navEditorHtml()` / `bindNav(inspector)`。

## DOM 契约（未变）

顶栏 id 全部原样保留：`#wp-project-name` `#wp-status` `#wp-undo` `#wp-redo` `#wp-paste` `#wp-import` `#wp-save-json` `#wp-fingerprint` `#wp-export` `#wp-header-slot`。
页面栏：`#wp-pages` `#wp-add-page` `#wp-nav-list` `#wp-nav-add`。

插件与测试都按 id 找元素，所以这次搬动对它们零影响——`i18n.test.ts` 里"切换语言后 `#wp-export` 文案变化"这条断言仍然直接跑过。

## `app.ts` 的接线变化

- 构造函数里 `this.root.innerHTML = this.shell()` **之前**先 `new HeaderView({...})` / `new PagesView({...})`，因为 `shell()` 要拼 `this.header.html()`。端口成员全是惰性箭头函数，所以此时 `this.Pages` 尚未赋值也不会出事。
- `innerHTML` 之后 `this.header.mount(this.root)`：查一次元素、绑一次事件，之后不再 `querySelector`。
- 旧方法保留为一行委托（`setStatus` / `renderHistoryButtons` / `renderPages` / `navEditorHtml` / `bindNavEditor`），避免去改 20 多个调用点。
- `bindChrome()` 里顶栏那 8 组绑定删除，只留 `#wp-rail-paste`、`#wp-file-json` 的 change 监听、文件输入、画布事件、窗口事件。
- `renderCanvas()` 里手写 `undoBtn.disabled = ...` 改为 `this.header.updateHistory()`。
- `setLocale()` 改为 `this.header.relabel()` + `setStatus` + `render()`。

**留在 app 里的**：`iconOf(group)`（片段库渲染用，属 P3）、真实的 `<input type=file>`（视图只发意图，文件输入归宿主）。

## 测试

`tests/view-header.test.ts`，11 例，全部用假 host，不需要 `EditorApp`：

- 顶栏 6 例：id 契约齐全、mount 后按 host 置灰、点击只走回调、`setStatus` 的 tone 不留脏属性、`relabel` 重写文案但不动工程名且不重建骨架、骨架缺元素时 `mount` 立刻抛错。
- 页面栏 5 例：`countNav` 递归计数、页签选中态与点击、删除导航项时**原地改数组**（宿主拿到的引用不变）、超过 8 条只提示不写入、空态提示。

## 验收

- `npx tsc --noEmit` 干净；`npx vitest run` 38 文件 373 例全绿；`npx vite build` 通过（84 modules / 346.41 kB / gzip 118.56 kB）。
- `LINE_BUDGET['editor/app.ts']`：5416 → 5335。

行数只降了 81，原因写在明处：同期工作区里还有一份**组件库 / 拖动能力**的改动在并行推进（`model/defaultComponents.ts` 等），它往 `app.ts` 里加了行。P2 自身净减去约 130 行（顶栏骨架 + 绑定 + 图标常量 + `countNav` + `addPage`），被新增部分抵掉了。行数不是这步的目标，视图不再认识 `EditorApp` 才是。

顺带一个信号：P0 新增的架构守门测试在 P2 期间真的抓到过一次新增的 `editor/model/defaultComponents.ts → editor/fragments/expand.ts` 反向依赖。规则不是装饰。