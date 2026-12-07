# 参考 GrapesJS：还值得借鉴的架构设计清单

> 目的：为"编辑器生命周期 + 插件机制要能后期灵活配置、动态扩展"这件事，找出下一阶段该补的扩展面。
> 取材：`D:\java\git\grapesjs\packages\core\src`（只借鉴思想，不引 Backbone / underscore / 任何依赖）。
> 结论先行：**已经对齐的不用再动，真正缺的是「扩展点」而不是「功能」**——插件能加按钮，但加不了属性控件、加不了库条目、加不了导出产物、存不了自己的状态。

---

## 一、现状对照（先划清已对齐的部分）

这些 grapesjs 做法 webpager 已经等价具备，**不建议再改**：

| GrapesJS | webpager 现状 |
| --- | --- |
| 组件定义是纯 JSON，渲染器无状态 | `model/types.ts` 的 Node 树 + `render/renderNode.ts` 的 `ctx.mode` 双模式（预览/导出同一渲染器） |
| 模块按 `deps` 顺序装配、逆序销毁 | `core/plugins.ts` 的阶段机 + `requires` / `optionalRequires` |
| `plugins` + `pluginsOpts` 配置驱动 | `config.plugins` 接受对象 / id / `() => import()` loader，`defaults` 与选项深合并 |
| `keymaps` 命令 id 绑定 | 已有撤销/重做等快捷键（写死在 app 内） |
| `canvas:frame` / 多设备框 | 硬编码四档断点 375/768/1024/1280 + 画布缩放 |
| `addGenerator` 输出 html/css | `export/exportProject.ts` 生成 html + 4 层 css + report |

---

## 二、推荐借鉴清单（18 项，按收益/成本分四档）

### 第一梯队 · 补齐"可插拔内核"（建议下一个版本就做）

#### 1. 存储后端抽象 `IStorage` + 远端回退
- **grapesjs**：`storage_manager/model/IStorage.ts` 只要求 `{load, store}`；`type: 'local' | 'remote'` 可插拔；`RemoteStorage` 带 `headers / urlStore / urlLoad / credentials / fetchOptions`；`recovery` 在远端失败时回退本地并在重载时弹恢复；`onStore / onLoad` 两个顶层钩子可enrich数据。
- **webpager 现状**：`localStorage` 散落在 `app.ts`（persist）、`fragments/customStore.ts`、`model/themeSwitch.ts`、`core/plugins.ts` 四处，各写各的，且没有"存到别处"的可能。
- **建议形态**：新增 `model/storage.ts`，定义 `StorageAdapter<T> { load(): Promise<T|null>; store(data: T): Promise<void>; clear?(): void }`；内置 `localAdapter` / `memoryAdapter`；`persist()` 改为走当前 adapter，并在失败时写 `recovery` 副本；`onStore/onLoad` 暴露给插件（截图压缩、字段裁剪、版本盖章都在这里做）。
- **改动面**：新增 1 文件 + 收口 4 处调用；不动 UI。**约 1.5–2 人日**。
- **风险**：低。唯一要注意的是多标签页并发写（可加 `updatedAt` 冲突提示，非必须）。

#### 2. 可存储模块协议 `storables`（插件状态真正入库）
- **grapesjs**：`Module` 可声明 `storageKey` + `store()/load(keys)/clear()`；`Editor.storeData()` 把所有 storables 的 `store()` 结果 `{...}` 合并进工程 JSON；`loadData()` 先全部 `clear()` 再全部 `load()`；`projectGet / projectLoad / projectLoaded` 三个事件允许插件注入字段、做迁移。
- **webpager 现状**：`PluginRecord` 只活到 `destroy()`，刷新即丢；插件想存自己状态只能自己玩 `localStorage`（`plugins.ts` 里也只存了"激活历史"）。
- **建议形态**：`EditorPlugin` 增加可选 `storageKey?: string` 与 `store?(): unknown` / `load?(data: unknown): void` / `clear?(): void`；`Project` 增加 `plugins?: Record<string, unknown>`；`persist()` 时按激活顺序收集，`load()` 前先对所有插件 `clear()`；加载完广播 `project:load`，插件可在此迁移旧结构。注意：这是**工程数据段**，与明确不做的 `Report.schemaVersion` 无关。
- **改动面**：`model/types.ts`、`app.ts`、`core/plugins.ts`。**约 1–1.5 人日**。
- **风险**：低。要定"插件卸载后遗留数据怎么办"（建议保留，加 `orphan` 标记即可）。

#### 3. 有状态命令（`run` / `stop` / `isActive`）
- **grapesjs**：命令是对象 `{ run(editor, sender, opts), stop(...) }`，`strict: true` 时重复 run 不重入；`defaultOptions` 可按命令注入默认参数；按钮的 `active` 由命令状态驱动。
- **webpager 现状**：`commands/*` 是无状态函数，跑完即结束；"全屏 / 预览 / 网格"这类开关只能各自维护布尔。
- **建议形态**：命令定义扩展为 `{ run(ctx, args): void|Promise, stop?(ctx): void, isActive?(ctx): boolean }`；`runCommand` 遇到已激活的 toggle 命令先 `stop`；广播 `command:run` / `command:stop`，顶栏与悬浮工具条按钮订阅后自动切 `aria-pressed` / 高亮。
- **改动面**：命令注册处 + 按钮渲染。**约 0.5–1 人日**。
- **风险**：低。需明确"命令 stop 时是否回滚未提交 patch"（建议 stop 前 `flush()`）。

#### 4. 属性控件类型注册表 + 属性定义继承
- **grapesjs**：`StyleManager.addType(id, {create, emit, update, destroy})` 让第三方控件不碰核心 view；`PropertyFactory.add(prop, def, {from})` 支持 `['top', {...}, 'text-shadow-h']` 从既有定义继承；内置 `props` 表按序创建。
- **webpager 现状**：`style/cssProps.ts` 的 `CSS_FIELDS` 是扁平表，`CssFieldType` 只有 `text|number|color|select` 四种；`app.ts` 的 `bindStyleEditor` 写死这四种分支。插件想加"四向间距联动 / 阴影编辑 / 渐变 / 字体栈"必须改核心。
- **建议形态**：新增 `style/controls.ts`：`registerControl(type, { render(field, value), bind(el, field, commit), validate? })`；`CSS_FIELDS` 的 `type` 放开为 `string`；字段定义支持 `from: '<prop>'` 继承。内置控件迁到注册表里注册，插件 `editor.registerStyleControl(...)` 即可加新控件。
- **改动面**：`cssProps.ts` + `bindStyleEditor` 拆分 + 内置控件迁移。**约 2–3 人日**。
- **风险**：中。属性面板是主路径，需逐个控件回归（现有 221 例测试是底）。

#### 5. 解析管线可插拔（`preParser` / `parserCss` / `optionsHtml`）
- **grapesjs**：`parser/config` 提供 `preParser(input, {editor})`（解析前任意变换，官方示例就是 `DOMPurify.sanitize`）、`parserHtml` / `parserCss` 整体替换、`optionsHtml` 开关（`allowScripts / allowUnsafeAttr / allowUnsafeAttrValue / keepEmptyTextNodes / detectDocument`），以及 `textTags / textTypes` 声明"哪些标签算文本节点的一部分"。
- **webpager 现状**：`sanitize/sanitizeHtml.ts` 是唯一入口，白名单写死；粘贴带 `<style>` 时整段被 `DROP_TAGS` 丢掉，CSS 文本完全没被解析；没有任何"解析前钩子"，无法做 Word/公众号 HTML 的预处理。
- **建议形态**：改成链式 `pastePipeline: (html, ctx) => string` 若干阶段：`preParse` 插件钩子 → 内置 sanitize → 结构归一（表格/列表补齐）→ Node 树构建；新增 `parser/cssText.ts` 把 `<style>` 文本解析成 `{selector, media, decls}`，可映射到"主题/共享样式"（是否落地见第 14 项）。`allowScripts` 之类保持永远 false，但"允许内联 `style` 属性"这种粒度可放开。
- **改动面**：`sanitizeHtml.ts` + 新增 pipeline 与 css 解析 + `app.ts` 粘贴入口。**约 1.5–2 人日**。
- **风险**：中。净化是安全边界，任何"可插拔"都必须**默认拒绝**，插件只能收紧不能放宽。

#### 6. 画布 Spot 集合（插件能在画布上画东西）
- **grapesjs**：`CanvasSpot` 是"画在画布之上的一等对象"（`{id, type, boxRect, component, frame}`），内置 `select / hover / spacing / target / resize` 五种；`CanvasSpots` 集合监听 `component:resize / styleable:change / component:update / frame:updated / undo / redo` 后 **debounce 0ms 统一重排**。选中框/间距提示能跟着缩放滚动始终贴合，靠的就是这套。
- **webpager 现状**：选中框与悬浮工具条是 `app.ts` 里 `positionFloatBar()` 手工定位，插件没有任何"往画布上叠加标记"的能力。
- **建议形态**：新增 `canvas/spots.ts`：`Spot { id, type, box(nodeId|rect), render(el), order }`；`spots.add/remove/refresh()`，统一订阅 resize / 滚动 / 缩放 / undo / redo 后 debounce 重排；内置 `select / float-bar / spacing` 三型，把现有定位逻辑搬进来；插件可 `editor.spots.add({type:'badge', nodeId, render})` 画"缺 alt""对比度不足""未本地化外链"这类标记——这正好接上已做的净化/外链能力。
- **改动面**：新增 1 文件 + 迁移 `positionFloatBar` + 画布容器 z 序。**约 1.5–2 人日**。
- **风险**：中。z-index 与 pointer-events 要一次理顺，否则拖拽会被标记层吃掉。

---

### 第二梯队 · 提升产出与操作质感（第一梯队稳定后跟进）

#### 7. 代码生成器注册表 + 局部导出
- **grapesjs**：`CodeManager.addGenerator(id, {build})`，默认 html/css/json/js 四个；`getCode(model, genId)` 任意对象都能换格式输出；`CssGenerator` 支持 `json` 输出、**`onlyMatched`（只输出该组件命中的规则）**、`keepUnusedStyles`、`sortRules`（按 specificity + 媒体长度稳定排序）、at-rule 分组。
- **webpager 现状**：`exportProject.ts` 一个大函数，HTML/CSS 只此一种产出；没有"导出选中节点为片段""导出某页 CSS"的能力。
- **建议形态**：`export/generators.ts` 注册 `site / page / node-fragment / json` 四种 generator，`exportSite()` 改成调 `site` generator；`node-fragment` 复用 `onlyMatched` 思路（只出该子树用到的 utilities 与自建样式），直接喂给"另存片段"。规则排序挪到生成器里统一做。
- **收益**：片段导出干净（不夹带无关 CSS）、体积可预测。**约 1.5–2 人日**，风险低。

#### 8. Block 统一数据源 + Category 模型
- **grapesjs**：`Block` 就是数据 `{id, label, media, category, content(html), activate, select, resetId, onClick, attributes}`；`addBlock` 直接吃 HTML 字符串（走解析器 + 组件类型）；`Category` 是一等模型（含 `open` 状态、可排序）。
- **webpager 现状**：片段库三段（基础组件 / 内置片段 / 自建片段）由 `app.ts` 分别拼 HTML，三套形状；插件只能通过 `rail-group` 插槽自己画卡片，**没法"往已有分组里塞一个条目"**。
- **建议形态**：统一 `LibraryItem { id, group, label, media, html?|node?, tags?, source: 'builtin'|'plugin'|'user' }`；分组是数据（可 `open`、可排序）；内置条目迁到同一形状；插件 `editor.addLibraryItem({group, label, html})` 自动 HTML→Node。`resetId` 用于解决多次拖入 id 冲突。
- **约 1–1.5 人日**，风险低（渲染层复用现有卡片）。

#### 9. 撤销分组与语义合并
- **grapesjs**：`backbone-undo` + `changeUndoType` 自定义 before/after 捕获；`hasSkip(opts)` 认 `avoidStore / noUndo / partial`（预览态改动不进历史）；`skip(clb)` 临时停止追踪；`magicFusionIndex` 合并同批操作，`getStackGroup()` 支撑"历史面板按组跳转"。
- **webpager 现状**：`history/future` 是 patch 栈，一步一 entry；连续改字号、连续拖拽会产生几十条；没有"程序化批量改动不进历史"的开关。
- **建议形态**：`HistoryEntry` 增 `mergeKey?: string` 与 `mergeWindowMs`（同 key 在窗口内合并）；`commit(label, patches, { merge, silent })`；`withSilent(fn)` 包一层跳过历史（导入、迁移、本地化用得上）。
- **约 1 人日**，风险低。

#### 10. Keymap 注册表
- **grapesjs**：`add(id, keys, handler, {force, prevent})`，`keys` 支持 `'⌘+z, ctrl+z'` 多绑定，`handler` **可以是命令 id 字符串**（自动 `runCommand`）；触发前统一检查"是否在输入/富文本里"；广播 `keymap:emit(:id)`。
- **webpager 现状**：快捷键散在 `app.ts` 的 `keydown` 分支里，插件无法注册。
- **建议形态**：`core/keymaps.ts`，`registerKeys(id, keys, target: string | fn)`；输入框聚焦时统一放行。**约 0.5 人日**。

#### 11. 图层的锁 / 显隐 / 改名
- **grapesjs**：`Layers` 的 `setVisible/isVisible` 由 `style.display:none` 反映（不是额外字段，避免两套真相）、`setLocked` 阻止选中与拖拽、`setName` 存自定义显示名；这些字段改动**不进撤销栈**。
- **webpager 现状**：结构树只有选中与折叠，没有锁/隐藏，也没有自定义名称（长文档里节点全靠 `wp-f-*` id 认）。
- **建议形态**：Node 增 `locked?: boolean`、`name?: string`（可见性直接用 `inlineStyle.display`，不新增字段）；结构树加眼睛/锁/双击改名；锁定节点不可选中、不参与拖拽命中；这些字段进 `_undoexc`（第 9 项的白名单）。
- **约 1 人日**。

#### 12. 设备表驱动断点
- **grapesjs**：device 是纯数据 `{id, name, width, height, widthMedia, priority, checkUnit}`；`widthMedia` 缺省回退 `width`；`priority` 决定排序；`mediaCondition: 'max-width' | 'min-width'` 可切；`default` 指定启动档。
- **webpager 现状**：`Breakpoint = 'sm'|'md'|'lg'|'xl'` 与 `BREAKPOINT_MEDIA` 是常量联合类型，加一档 1920 要改类型、改生成、改 UI 三处。
- **建议形态**：`model/devices.ts` 导出一份可配置 device 表（含 `width`、`media`、`label`），断点类型改为 `string`；导出与画布的媒体查询都由表生成；默认四档作为内置数据；插件/用户可加"宽屏/平板竖屏"。
- **约 1–1.5 人日**，风险中（会波及导出 CSS 与几何测量 `measureAllPages`）。

#### 13. Trait 描述统一元素属性
- **grapesjs**：trait 描述 `{id, type, label, name, default, placeholder, category, changeProp}`；`changeProp` 决定写"HTML 属性"还是"组件字段"；`getCategories()` 按 `category` 分组渲染；类型可从 `text` 扩展。
- **webpager 现状**：元素设置页签里 `attrs` 是键值对文本框（`bindAttrEditor` 之类），没有类型、没有分组、没有"这个属性该用下拉选"的元信息。
- **建议形态**：`element/traits.ts`：`TraitDef { id, type, label, category, prop: 'attr'|'field', options?, validate? }`；内置 `img` 的 `alt/loading/decoding/fetchpriority`、`a` 的 `href/target/rel` 作为数据；插件可 `registerTraits(nodeKind, defs)`。
- **约 1–1.5 人日**。

---

### 第三梯队 · 架构级决策，需要你拍板

#### 14. 样式"写规则"还是"写内联"（最重要的一项）
- **grapesjs**：样式默认**不写内联**（`avoidInlineStyle: true`）：`SelectorManager`（class/id/tag + `state` 如 hover）→ `CssComposer` 的 `CssRule`（`selectors[] / state / atRuleType+mediaText / singleAtRule / group / shallow`）→ `StyleManager` 永远往"规则"写；样式面板里还能看到"当前样式被哪些规则压着"（`getParentRules()` 按 selector/tag/id 排序）。好处是复用、媒体查询、主题、导出体积全都自然成立。
- **webpager 现状**：`Node.inlineStyle` 是唯一真相，每个节点自带一份内联；Tailwind 类名 + `.wp-t-*` 主题类走了另一条路，等于**两套样式体系并存**，重复样式无法共享，导出 CSS 里 `site.css` 只能兜底。
- **轻量落点（推荐先做这个）**：保留 inline 作为存储，但加一层 `style/ruleComposer.ts`：① 扫描全站 inline 声明做"重复度统计"；② 一键"提升为共享类"（生成 `.wp-s-N` 规则，替换这些节点的 inline）；③ 检查器增加"写入目标"选择（内联 / 现有类 / 新建类），默认仍内联。这样不动导出主链路，先把"重复内联"这个最大浪费解掉。
- **完整落点（大改）**：`CssRule` 数据模型 + 选择器管理器 + 检查器改写成"编辑规则"，需要迁移既有工程数据。**约 3–5 人日（轻量版）/ 8–12 人日（完整版）**。
- **建议**：先轻量版，观察一轮再决定是否完整。

#### 15. i18n 文案键化
- **grapesjs**：`messages` 按 locale 嵌套，`localeFallback`，`t(key)` 带插值；插件可 `addMessages` 追加而不覆盖。
- **webpager 现状**：中文文案硬编码在 `app.ts` 各处。
- **建议**：值不高但成本低，可与任何一轮顺手做（1–2 人日，需全量替换）。**可延后**。

---

### 第四梯队 · 现在别做（成本远超收益）

#### 16. 组件类型系统（`addType` + `isComponent` + `extend/extendFn`）
- **grapesjs**：类型是"模型 + 视图 + 解析判定 + 顺带注册 block"的复合体，`extend` 继承既有类型、`extendFn` 合并方法、`isComponent(el)` 让同一段 HTML 解析出不同类型。
- **判断**：webpager 刻意选择"万物皆普通节点"，好处是简单、可预测；引入类型系统会同时改写解析、渲染、检查器、导出四条链路。**若未来要做"粘贴 Word 表格 → 可编辑表格控件""video → 播放设置面板"，这才会变成必需品**。现在只建议预留一个 `node.kind?: string` 标签位（零成本），不建体系。**约 4–6 人日，暂不做。**

#### 17. 数据源 / 表达式绑定（`data-variable` / `data-collection` / `data-condition`）
- **grapesjs**：`DataSourceManager` 管 records，组件上挂 `DataVariable / DataCollection / DataCondition` 三种动态类型，配 `ModelResolverWatcher` 做求值与样式动态化。
- **判断**：这是"门户站要接 CMS/接口"才会需要的量级（4–8 人日），且与"静态导出 zip"的产品定位冲突（导出后没有运行时数据源）。**暂不做**，除非明确要"动态页"。

#### 18. shallow editor / headless 模式（静默实例）
- **grapesjs**：第二个 `EditorModel`（`shallow`）关掉 storage/undo，用来"静默构建组件与样式，不污染主模型、不触发事件"；`headless: true` 则完全没有 UI，只用核心生成 HTML/CSS（适合服务端/CI）。
- **判断**：价值在"从 HTML 建片段 / 批量生成 / 快照测试"，webpager 现在靠 `silent` 标志硬扛（第 9 项的 `withSilent` 能覆盖大半需求）。**等第 9 项做完再看是否还需要独立实例**（1–2 人日）。

---

## 三、明确不借鉴

- **Backbone Model/View 基类、`events` 哈希委托**：技术栈锁死原生 DOM，这套引入等于引依赖。
- **`utils/sorter` 全量重写**（`Sorter` + `DropLocationDeterminer` + `PlaceholderClass` + `RateLimiter` 一整套 DnD 框架）：webpager 的拖拽插入已可用，重写收益低。**只偷一个点子**：拖到视口边缘时按 rAF 限流自动滚动。
- **`panels` / `modal_dialog` / `Button` 模型**：自研的顶栏 + 检查器页签 + 抽屉更贴合现有视觉，换来的是又一层抽象。
- **富文本内联编辑（RTE action 注册 + custom RTE 适配器）**：现在文本编辑走属性面板与文本域，内联富文本会牵出选区、快捷键、内容同步一大堆；无明确需求前不做。
- **`ModuleCategoryView` / `ModuleCollection` 这套视图-集合绑定**：属于 Backbone 遗产，随第一条一起否掉。

---

## 四、建议的落地顺序

1. **v2.0「可插拔内核」**：1 → 2 → 3 → 4 → 5 → 6（约 8–11 人日）。做完之后插件能：换存储、存状态、加属性控件、插手粘贴解析、在画布上画标记。
2. **v2.1「产出与质感」**：8 → 9 → 11 → 13 → 7 → 12（约 7–9 人日）。
3. **v2.2「决策项」**：14 轻量版 → 10 / 15 顺手。
4. **观察**：16 / 17 / 18 视产品方向再议。

---

## 五、待确认（回编号即可）

- 第一梯队 6 项是否全做？还是有取舍？
- 第 14 项（样式写规则 vs 写内联）走轻量版还是先不做？
- 第 16/17/18 是否直接划掉（记为"明确不做"）？
