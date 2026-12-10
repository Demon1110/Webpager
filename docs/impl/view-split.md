# 视图拆分：`HeaderView` / `PagesView` / `RailView`

P2 的第一次视图搬迁。目标不是"把行数挪走"，而是**让视图不再认识 `EditorApp`**：视图只依赖一个窄端口，因此能脱离整个编辑器单测，也让 `app.ts` 从"渲染 + 绑定 + 业务"三合一退回到"只做组装"。

## 为什么是窄端口，而不是报告里写的 `EditorPort`

报告第五节设想的是一个大 `EditorPort`（编辑器对外能力的全部接口）。落地时改成**每个视图一个窄端口**：`HeaderHost`（11 个成员）、`PagesHost`（7 个成员）。

理由很实际：一个大端口会把"所有视图需要的全部能力"写进一个接口，等于把 `EditorApp` 的 API 面原样抄一遍——视图依然能调到不该调的东西，只是绕了一层。窄端口天然做接口隔离：`HeaderView` 拿不到 `project`，`PagesView` 拿不到 `history`，想加依赖就必须改接口，改接口就得在评审里说明理由。

这是同一思路（依赖倒置）的更精确版本，报告的 `EditorPort` 概念在 P3 搬 `InspectorView` 时再评估是否需要一个聚合层。

## 三个视图

| 文件 | 行数 | 职责 | 端口 |
| --- | --- | --- | --- |
| `ui/icons.ts` | 17 | 7 个内联 SVG 常量 + `IconName` 类型 | — |
| `ui/header.ts` | 158 | 顶栏骨架、撤销/重做可用态、状态文本、按语言重挂文案、工程名同步 | `HeaderHost` |
| `ui/pages.ts` | 171 | 页面页签、导航编辑器 HTML、导航交互绑定、`countNav` | `PagesHost` |
| `ui/rail.ts` | 308 | 左栏图标条、片段库分类与卡片、素材库、元素栅格、搜索过滤、`iconOf` | `RailHost`（15 成员） |
| `ui/canvas.ts` | 168 | 画布：HTML 落 DOM、样式注入、明暗预览、断点标记、选中态滚动、统计文案 | `CanvasHost`（12 成员 + 一次 `payload()`） |
| `ui/inspector.ts` | 409 | 检查器外壳（四种模式）+ 页签条 + 元素面板整块模板 + 两个只服务检查器的常量表 | 纯函数（数据全由入参给） |

`HeaderView` 的公开方法：`html()` / `actionsHtml()` / `mount(root)` / `updateHistory()` / `setStatus(text, tone?)` / `setActionVisible(id, visible)` / `relabel()` / `remount()` / `syncName(name)`。
`PagesView` 的公开方法：`renderTabs(root)` / `navEditorHtml()` / `bindNav(inspector)`。
`RailView` 的公开方法：`render()` / `filter(keyword)`。
`CanvasView` 的公开方法：`render()` / `applyScheme()` / `applyBreakpoint()` / `applyFrameSize()`。
`ui/inspector.ts` 的导出：`inspectorTabsHtml()` / `inspectorHeadHtml()` / `elementInspectorHtml()` / `elementPropsInspectorHtml()` / `pageInspectorHtml()` / `themeInspectorHtml()` / `pluginInspectorHtml()`。

`RailView` 的端口偏宽（15 个成员），是因为左栏本来就是"四份数据的汇总视图"：片段库、素材、面板注册表、插槽。这里刻意**不做**"把数据整理也搬进视图"——`libraryItemsByCategory` / `assetUsage` / `customPanelHtml` 都留在宿主，视图只接收算好的数据。这样组件库那条线（`model/defaultComponents.ts`、`fragments/registry.ts`）继续调整时，改的是宿主一侧，不会撞进视图。

## DOM 契约（未变）

顶栏 id 全部原样保留：`#wp-project-name` `#wp-status` `#wp-undo` `#wp-redo` `#wp-paste` `#wp-import` `#wp-save-json` `#wp-fingerprint` `#wp-export` `#wp-header-slot`。
页面与导航：`#wp-nav-list` `#wp-nav-add`；画布顶栏不再渲染 `#wp-pages` 页面页签。

插件与测试都按 id 找元素，所以这次搬动对它们零影响——`i18n.test.ts` 里"切换语言后 `#wp-export` 文案变化"这条断言仍然直接跑过。

## `app.ts` 的接线变化

- 构造函数里 `this.root.innerHTML = this.shell()` **之前**先 `new HeaderView({...})` / `new PagesView({...})`，因为 `shell()` 要拼 `this.header.html()`。端口成员全是惰性箭头函数，所以此时 `this.Pages` 尚未赋值也不会出事。
- `innerHTML` 之后 `this.header.mount(this.root)`：查一次元素、绑一次事件，之后不再 `querySelector`。
- 旧方法保留为一行委托（`setStatus` / `renderHistoryButtons` / `renderPages` / `navEditorHtml` / `bindNavEditor`），避免去改 20 多个调用点。
- `bindChrome()` 里顶栏那 8 组绑定删除，只留 `#wp-rail-paste`、`#wp-file-json` 的 change 监听、文件输入、画布事件、窗口事件。
- `renderCanvas()` 里手写 `undoBtn.disabled = ...` 改为 `this.header.updateHistory()`。
- `setLocale()` 改为 `this.header.relabel()` + `setStatus` + `render()`。

**留在 app 里的**：真实的 `<input type=file>`（视图只发意图，文件输入归宿主）、`customPanelHtml`（要构造带 `editor: this` 的 `PanelRenderContext`）、`libraryItemsByCategory` / `assetUsage`（数据口径归宿主）。

### P3 批 1：左栏

- 构造顺序同上：`new RailView({...})` 也在 `shell()` 之前，因为左栏骨架里有 `#wp-frag-list` / `#wp-rail-tabs` 这些容器，但要等 `innerHTML` 之后才能查。
- `renderRail()` 收成三行：`destroyed` 守卫 + `this.rail.render()`；`applyFragFilter(raw)` 收成一行 `this.rail.filter(raw)`——两个方法名保留，19 个调用点一处未改。
- `iconOf` 与 `ELEMENT_TAGS` 一起搬进 `ui/rail.ts`（都是纯展示常量，放 app 里没有理由）。
- 顺带把"插件自定义面板返回 DOM 节点"的挂载留在宿主：视图只负责把 `data-panel-custom` 占位渲染出来，节点由宿主 append。

### P3 批 2：画布

- 画布视图的端口用了**一次 `payload()` 拉全部数据**，而不是 `pageHtml()` / `classNames()` / `overrideCss()` / `pageCss()` / `stats()` 五个 getter。原因很实：这五样都由同一次 `renderNode` + 同一份 `overrides` Map 派生，拆成五个方法等于让宿主在同一帧里重复构造渲染上下文。`CanvasPayload` 一起交出去，视图一次用完。
- 原 `renderCanvas()` 里 ~70 行 DOM 细节（`innerHTML`、两个 `<style>` 的按需建与去重写、`wp-selected` 与滚动定位、两个 meta 文案）全部搬进 `ui/canvas.ts`。
- 留在 `app.ts` 的只剩 `canvasPayload()`：搭 `RenderContext`、算 `buildOverrideCss` / `genericRulesCss` / `countNodes` / 运行时统计。这些是"懂节点树"和"懂 Tailwind 运行时"的活，不该进视图。
- `applyCanvasScheme` / `applyViewportBreakpoint` / `applyViewportSize` 三个方法保留为一行动词委托——它们各有 2–4 个调用点，改调用点没有收益。
- 顺手修掉一处隐性重复：原来 `renderCanvas` 先 `applyViewportBreakpoint`、而 `selectViewport` 又调 `applyViewportSize` + `applyViewportBreakpoint`，两条路径各自补一遍；现在 `applyBreakpoint()` 内部统一带上 `applyFrameSize()`，只有一条路。
- P4 给这一层补了结构签名缓存：`render()` 记住上次写进画布的 HTML，结构相同就只换 `.wp-selected` 与样式标签。视图内部的事，端口不用改。细节见 `docs/impl/commit-pipeline.md`。

### P3 批 3：检查器（外壳 + 元素面板）

- 这一批**没有端口对象**：`ui/inspector.ts` 全是一组纯函数（数据进、字符串出）。原因：检查器模板只依赖"节点 + 片段定义 + 素材 + 断点 + 四段子面板 HTML"，没有一处需要读编辑器内部状态或调它的方法，硬造一个 host 只会多一层转发。
- 四个子面板（类名 / CSS 属性 / 属性表 / 文字）仍留在 `app.ts`，并且**以字符串形式**注入模板。这不是偷懒，是分批策略：这四个面板各自还有 `bindClassPanel` / `bindInspector` 里一整套事件绑定与 patch 生成，连同绑定一起搬会让这一刀从"可验证"变成"只能整体相信"。下一批（3b）再把面板与绑定成对搬走，端口成员也随之减少。
- `inspectorTabsHtml` 在 `app.ts` 保留同名方法，但方法体只剩一次委托——它有 6 个调用点，改调用点没收益。
- `SPACING_OPTIONS` / `SWATCHES` 两个常量表搬进视图（只服务检查器）。
- `bpLabel` / `classHiddenBps` 留在 app：它们要查设备表与类名 token，属于"数据口径"，视图只接收算好的 `breakpoints` 与 `classHiddenBpIds`。

### P3 批 3b：类名 / 属性 / 文字三段（连同绑定）

批 3 只搬了外壳，四个子面板还以字符串形式注入。批 3b 把其中**三段连同绑定**一起搬到
`ui/inspector-sections/`，每段一个文件、一个窄端口：

| 文件 | 行数 | 内容 | 端口 |
| --- | --- | --- | --- |
| `classes.ts` | 120 | token 面板 + 增删、同组替换提示 | `ClassesHost`：`t` / `node` / `restricted` / `isPageRoot` / `applyClasses` / `toast` |
| `attrs.ts` | 130 | 分组 trait 表、其他属性、新增表单 | `AttrsHost`：`t` / `node` / `setAttr` / `setField` / `addAttr` |
| `text.ts` | 40 | 唯一文本子节点的就地编辑 | `TextHost`：`t` / `node` / `previewText` / `commitText` |

三段的分法遵循同一条边界：**视图决定"什么时候调哪个回调"，数据口径留在宿主**。

- `attrs.ts` 不知道「布尔属性用空串、URL 属性清空时保留空值」——那是 `writeAttr()` 在 `app.ts` 里的事。
  所以 `setAttr(key, 'true', true)` 这种调用从视图传出去，落成 `checked=""` 还是 `checked="true"` 由宿主定。
- `text.ts` 的 `previewText` / `commitText` 分开：输入只改内存 + 重绘画布，`change` 才入撤销栈。
  这个语义原来埋在 `bindInspector` 的两个监听器里，现在成了端口的一部分，看名字就知道。
- `classes.ts` 自己保留 `classifyToken` 判断——"运行时认不认这个类"是这一段的展示逻辑，
  但它调用 `applyClasses(nodeId, tokens)`，写哪个节点、走不走 `keepInspector` 全在宿主。

**CSS 属性面板没有跟着搬**，这是刻意的：它的每一行都来自 `styleControls.forField(field).render({ editor: this, ... })`
——控件注册表直接吃 `EditorApp` 实例。要搬它，先得把控件 API 从"传编辑器"改成"传一组回调"，
那是 P5 拆注册表时的活。现在硬搬只会让 `ui/` 反向依赖 `app.ts`，正好违反 P0 立的规则。

检查器相关的其余方法留在 `app.ts`：`cssPanelHtml` / `cssRowHtml` / `cssValueOf` / `commitCssValue` /
`previewCssValue` / `bindStyleEditor`，以及 `bindInspector` 里的 `data-hidden`、`data-prop`、`data-anim`、
`data-intent` 与 alt 段。它们要么依赖样式控件注册表，要么依赖片段参数表，都不属于"排版"。

### P5 批 3：CSS 段（终于搬完了）

`ui/inspector-sections/css.ts`（223 行）：`cssPanelHtml` / `cssRowHtml` / `bindCssPanel` + 端口 `CssHost`。

批 3b 时这里留了一段说明：CSS 面板搬不动，因为每一行都来自 `styleControls.forField(field).render({ editor: this, ... })`，注册表直接吃 `EditorApp`。这一批换了个办法——**不把编辑器交给视图，把控件本身交给视图**：

```ts
controlBody(field, ask): { id: string; html: string }   // 宿主内部调 registry.render({ editor: this, ... })
controlBind(row, field, ask): boolean                   // 宿主内部调 registry.bind(...)，返回是否接管
```

视图只认识"一段 HTML + 一个 id + 一个布尔"。`CssControlAsk` 里带 `value / set / placeholder` 和 `hooks`（`commit / preview / rerender` 三个回调），宿主把 `editor: this` 拼进上下文再转交。注册表的签名一个字没改——插件注册的 `spacing` / `shadow` 控件照旧工作。

`CommitOptions` 原本定义在 `app.ts` 里，视图不能 import 它，所以 `css.ts` 里放了结构完全一致的 `CssCommitOptions`。这不是重复定义偷懒：两者若真分叉，编译器会在宿主那侧报错，而不是让 `ui/` 悄悄依赖上 `app.ts`。

**顺手修掉的一处口径不一致**：自定义控件 bind 时读的是 `node.inlineStyle?.[prop]`，而渲染该行时读的是 `cssValueOf()`（样式规则优先）。结果老工程里值存在样式规则时，控件打开是空的、行上却标着"已设置"。现在两边都走 `host.valueOf(prop)`。

`app.ts` 保留：`cssValueOf` / `commitCssValue` / `previewCssValue` / `dropInlineDecl` / `commitStyles` / `computedStyleOf`（数据口径），以及 `bindStyleEditor` 里图层改名 / 锁定 / 可见性三段（不属于 CSS）。`cssRowHtml` 整段删除。

测试补在 `tests/inspector-sections.test.ts`，14 → 21 例，新增「CSS 段」7 例：

- 分组：自定义属性单列一组、chip 计数、有值的组默认展开；
- 可继承属性没设值时占位显示画布计算值（`继承 computed-line-height`）；
- 通用输入框：`input` 只预览、`change` 才提交；
- 非法取值（`javascript:alert(1)`）：不写入、标 `is-invalid`、提示一次；
- 清空按钮：`commit(prop, null)` + 重绘；
- 自定义控件接管后行打 `data-css-bound="1"`，通用绑定跳过该行；
- 添加属性：白名单外的属性名只提示不写入。

用假 host 就够——这条链路的契约是"视图在什么时候调哪个回调"，值从哪儿读在宿主侧，由 `app.ts` 的既有测试覆盖。

验收：`tsc` 干净、45 文件 455 例全绿、`vite build` 通过；`app.ts` 4897 → 4779，新增 223 行，净减 118 行。

## 测试

`tests/inspector-sections.test.ts`，21 例（四段各一组，全部用假 host + 真 DOM 事件）：

- 类名 7 例：token 与未知标黄、页面根不给输入框、受限模式禁用、回车合并写回、同组冲突提示、✕ 移除、重复添加只提示不写回。
- 属性 5 例：分组与「其他属性」、布尔 trait 渲染成 checkbox、改值走 `setAttr(…, true)`、重置用 `null` 表示删除、新增属性名转小写交给宿主校验。
- 文字 2 例：`soleTextChild` 的"恰好一个"判定（两个文本子节点不出这一段）、`input` 只预览 / `change` 才提交。
- CSS 7 例：见上一节。

`tests/view-header.test.ts`，11 例，全部用假 host，不需要 `EditorApp`：

- 顶栏 6 例：id 契约齐全、mount 后按 host 置灰、点击只走回调、`setStatus` 的 tone 不留脏属性、`relabel` 重写文案但不动工程名且不重建骨架、骨架缺元素时 `mount` 立刻抛错。
- 页面栏 5 例：`countNav` 递归计数、页签选中态与点击、删除导航项时**原地改数组**（宿主拿到的引用不变）、超过 8 条只提示不写入、空态提示。

`tests/view-rail.test.ts`，9 例：

- 片段库面板：磁贴 / 详细卡 / 删除按钮 / 空分类不输出 / 收起态带 `hidden` / 插槽被挂载一次。
- 非片段库面板隐藏搜索与粘贴按钮，计数位换成 `HTML`。
- 元素面板标签齐全、素材面板空态与"800×600 · 2 KB"元信息。
- 插件面板内容节点按 `panelId` 落位，图标条过滤掉不可见面板。
- 无激活面板时不出空面板壳，且不挂 `rail-group` 插槽。
- 搜索三态：命中（分类段展开）、全不命中（整段隐藏）、清空（恢复工程里的收起态）。
- 骨架缺容器抛错、`iconOf` 未知分组回退。

`tests/view-canvas.test.ts`，8 例：HTML 落 DOM、空页占位、样式标签只建一次、选中态加类且同一次选中不重复滚动、统计与未解析类名进 `title`、三种固定配色模式、档位标记与画布框宽高、骨架缺失抛错。

`tests/view-inspector.test.ts`，12 例：页签条（插件页、未选中禁用两个）、头部只有标题与副标题（无节点操作按钮）且排在页签条之下、页面与主题外壳、插件插槽原样落位、元素面板四段顺序、片段实例多出参数与插槽且不出响应式段、响应式断点勾选与类名冲突提示、更换图片按钮的三种触发条件、另存为片段随特性开关、图片节点 alt 面板、动效段有/无两态。

## 页面左栏与图层插件

- `pages` 面板由 `ui/panels.ts` 注册为内置面板（`order: -10`，不可删除），内容不像片段库那样走 `RailView` 专用分支，而是复用 `customPanelHtml` 的宿主渲染路径：`app.ts` 的 `pagePanelHtml()` 直接拼字符串，`RailView` 只负责外层壳。
- `site` 面板同样走 `customPanelHtml`（`order: -5`），`sitePanelHtml()` 承载站点名称 / 描述 / 语言、站点主题摘要、站点导航和全局样式集；本页样式集已移进页面设置抽屉，不再占用 `pages` 面板正文。
- 页面管理直接走已有的 `Pages API`：`add / duplicate / remove / select / update`。列表行点击切换页面，`⋯` 菜单提供重命名（打开页面设置抽屉并聚焦名称）、复制、删除（最后一页禁用）。画布顶栏的 `#wp-pages` 页签已移除，`.wp-stage-bar` 只保留视口宽度分段、节点/类名统计与操作按钮。
- 图层树**不在左栏**：2026-12 起归插件 `src/editor/plugins/layers`，唯一入口是检查器「图层」页签（排在「属性」之后）。左栏 `pages` 面板只管页面列表，插件关掉也不影响页面管理。
- 图层树的模板是纯函数（`plugins/layers/tree.ts`）：从 `page.root` 递归生成，`children` 与 `slots` 都展开，文本节点跳过；折叠状态归插件自己（按节点 id 存内存），只影响展示，不写工程。
- 插件只通过公开口写模型：`editor.moveNodeTo(nodeId, { parentPath, index, slot })`（与画布拖拽同一套下标语义）与 `editor.canContain(nodeId)`（组件类型是否 `droppable`，页面根恒真）；排序算法仍复用 `ui/layerDrag.ts`，插件里只有 port 适配层（`plugins/layers/port.ts`）。
- 页面设置改成行内齿轮 + 左侧抽屉：页面行悬停显示 `data-page-settings`，点击后 `openPageSettingsDrawer()` 动态挂 `.wp-page-drawer-layer`，字段对齐 GrapesJS Page settings（页面路径 / 名称 / 标题 / 描述 / 网站图标 / 关键词 / 社交标题 / 社交图片 / 社交描述 / 自定义 HTML Head / 自定义 HTML Body / 本页样式集），底部「更新」一次 `commitSnapshot('pages')` 写入。首页路径锁定为 `/`，其他页可改站内路径；抽屉内直接编辑样式规则时，提交后会自动重新打开抽屉并恢复滚动位置。抽屉宽度取 `var(--wp-rail-w)`（即 `config.layout.rail.width`，缺省 380px），与左侧栏等宽并跟着分栏拖动一起变，无变量时退回 330px。
- 页面设置、样式集、站点导航都从右检查器搬到左栏：本页样式集在页面设置抽屉里 `bindStyleSet(layer,'page')`、全局样式集 `bindStyleSet(container,'global')`、导航 `bindNavEditor(container)`，`renderRail()` 重绘后按激活面板重新绑定；右检查器只保留 `element` / 属性 / 插件页签，`inspectorTabsHtml` 增加 `showPage?: false` 与 `showTheme?: false`。
- 站点主题从右检查器迁出：`site` 面板顶部显示配色名、色彩模式与色板摘要，点「打开主题设置」由 `ui/siteTheme.ts` 挂出右侧 620px `wp-site-theme-drawer`，完整主题分组在抽屉里编辑；关闭抽屉后左栏摘要按新主题重绘。未选中元素时右检查器渲染 `emptyInspectorHtml` 空态，不再常驻全局主题。
- 右检查器页签默认 `element`；未手动点过页签时跟随选中落到 `element`。`pageInspectorHtml` / `themeInspectorHtml` 仍作为纯函数保留（测试与潜在插件外壳用），但 `app.ts` 不再渲染它们。
- 左栏滚动的 `#wp-frag-list` 在每次重绘前记录 `scrollTop`，重绘后还原，避免点深层图层时整栏跳回顶部。
- 图层行排序（`ui/layerDrag.ts`，2026-12）：选中的那一行行尾出现「上移 / 下移 / 拖拽把手」三个按钮。上移下移只动同级一档，到头不动也不产生空提交；拖拽把手可以把节点拖到**任意一行**，不受父子同级限制——行上 30% 是「插到它前面」、下 30% 是「插到它后面」（都跟随目标行的父级，可能换层），中间 30% 是「放进它里面」（目标必须是能收子节点的容器，片段有空的 slot 就先落 slot），指向自己的子孙或被拖节点本身时该行标红放不了。落点算完交给 `app.drop({kind:'node'})` 提交，所以撤销、协作广播、几何校验都还走原来那一条路；拖拽期间按住行尾会跟随一个 `.wp-layer-ghost` 名字气泡，靠近滚动区上下沿自动滚动。

## 验收

- `npx tsc --noEmit` 干净；`npx vitest run` 48 文件 485 例全绿；`npx vite build` 通过。
- `LINE_BUDGET['editor/app.ts']`：5416 → 5335（P2 后）→ 5133（P3 批 1）→ 5130（批 2）→ 4929（批 3）→ 4980（P4 加 batch）→ 4840（批 3b 后）→ 4897（P5 注册表三批）→ 4780（P5 批 3 下沉 CSS 段）→ 4920（页面与图层左栏）。

P2 只降了 81 行，原因写在明处：同期工作区里还有一份**组件库 / 拖动能力**的改动在并行推进（`model/defaultComponents.ts` 等），它往 `app.ts` 里加了行。P2 自身净减去约 130 行（顶栏骨架 + 绑定 + 图标常量 + `countNav` + `addPage`），被新增部分抵掉了。行数不是这步的目标，视图不再认识 `EditorApp` 才是。P3 批 1 则实打实减掉 202 行。

顺带一个信号：P0 新增的架构守门测试在 P2 期间真的抓到过一次新增的 `editor/model/defaultComponents.ts → editor/fragments/expand.ts` 反向依赖。规则不是装饰。
