# 架构评审（二）：设计模式补齐 + 对外 lib 分发

> 评审对象：`D:\java\git\webpager`（Vite 5 + TS 5 + 原生 DOM）
> 本轮目标：按「工厂 / 单例 / 适配器 / 装饰器 / 代理 / 策略 / 观察者 / 迭代器 / 状态」九种模式重审代码，
> 并把项目改造成**任何前端项目都能引入的 Web 编辑器 lib**。
> 基线：`tsc --noEmit` 通过；`vitest` 49 文件 / **514 例全绿**（新增 `tests/lib.test.ts` 22 例）；
> `vite build`（应用）与 `npm run build:lib`（分发）均通过。
>
> **第二轮（P9 + P10）已续完**：框架适配层、浮层归实例、令牌层、只读 UI、Playwright e2e、
> schema 迁移器、节点级增量渲染、协作接缝、无障碍键盘路径。新增 ADR-006 ~ ADR-011（见第七节），
> 当前基线：**57 文件 / 568 例单测 + 7 例真浏览器 e2e 全绿**。

## 一、结论

1. **模式不是缺，而是分布不均。** 策略（`StorageAdapter` / `CodeGenerator` / `StyleControl` / 意图落地）、
   观察者（`EventBus` + 各注册表 `onChange`）、注册表（13 处）已经用得对；
   真正的空白只有五个：**工厂、装饰器、代理、迭代器、运行状态**。单例则是「用多了」。
2. **阻碍对外发 lib 的不是模式，是边界。** 五处硬边界问题直接决定「能不能被别人集成」：
   样式有全局选择器（`*` / `body` / `html` / `:focus-visible`）、容器类名 `.wp-app` 靠宿主「记得加」、
   浮层用 `document.querySelector` 全局查找（同页两个编辑器会互删弹窗）、拖拽拾取用文档级查询、
   没有入口 / 产物 / 类型声明 / `exports`。
3. **本轮把「能集成」打通了**：`createEditor()` 一行可用，`build:lib` 产出 ES + UMD + `.d.ts` + 独立 CSS，
   并顺手修掉 4 个只在「嵌入他人页面」或「同页多实例」时才暴露的 bug。

## 二、九种模式盘点

| 模式 | 改前 | 落点 | 本轮动作 |
| --- | --- | --- | --- |
| **单例** | 4 个模块级 `new`（设备表 / 块表 / 面板表 / 插件注册表）+ `blocks` 默认实例 | `model/*`、`core/plugins.ts` | 只保留 2 个**显式**单例并写进文档：`nodeFactory`（默认工厂）、`globalRegistry`（插件 id 注册）；新增 `NodeFactory` 可注入，落在「实例化」路线上 |
| **工厂** | 有 `createElementNode`，但 `api/Nodes.add()` 手搓 `tmp-${Date.now()}`，形状缺字段 | `model/nodeFactory.ts`、`api/nodes.ts`、`lib/createEditor.ts` | 新增 `NodeFactory`（按 tag 注册 creator + `'*'` 兜底 + `createBase()` 防递归）；`Nodes.add/create` 改走工厂；`createEditor()` 作为分发层工厂 |
| **适配器** | 已有 `StorageAdapter`/`withFallback`、`CodeGenerator`、`StyleControl`、12 个 `*Host` 端口 | — | 未新增，仅把相关类型从 `lib/index.ts` 正式导出，成为「承诺的扩展面」 |
| **装饰器** | 无（只读、计时、审计都无处可插） | `core/decorators.ts` | 新增 `decorate` / `decorateAll` / `composeDecorators` / `guarded` / `timed` / `once`：实例级方法包裹 + 可还原，不动原型 |
| **代理** | 无（插件拿到裸 `editor`，销毁后调用直接抛 `Cannot read properties of null`） | `core/editorProxy.ts` | 新增 `guardEditor`（存活守卫，**递归包裹二级 API**）/ `readonlyView`；`createEditor` 默认返回代理实例 |
| **策略** | 已有 | — | 未改。这类「一个接口 + 多实现 + 注册表选择」是全项目最健康的部分 |
| **观察者** | 已有 `EventBus`（`on` 返回取消函数、handler 抛错隔离） | — | `EditorInstance.on()` 收口，宿主不必知道 `app.events` |
| **迭代器** | 约 20 处手写递归，插槽（`node.slots`）覆盖不一致 | `model/treeIterator.ts` | 新增生成器式遍历（先序/后序、深度限制、含不含插槽、祖先链）；`Nodes.walk()/getElements()` 暴露给插件 |
| **状态** | 只有 `Lifecycle`（created→ready→destroyed，单向）；「只读 / 预览」没有状态，只有散落的布尔 | `core/mode.ts` + 内核 3 处守卫 | 新增 `ModeMachine`（edit ⇄ readonly ⇄ preview，destroyed 终态）；`commit()` / `undo()` / `redo()` 统一问 `mode.canWrite()` |

沿用但未改的：门面（`api/*.ts`）、组合（节点树 + `renderNode` 递归）、模板方法（`Effect` / `View` 生命周期）、
责任链（`EffectPipeline`）、备忘录（`HistoryStack` + patch 逆向）、端口适配器（`*Host` 接口）。

## 三、本轮改动清单

| 文件 | 性质 | 说明 |
| --- | --- | --- |
| `src/editor/model/treeIterator.ts` | 新增 | 迭代器：`walkEntries` / `walkNodes` / `walkElements` / `collectNodes` / `ancestorsOf` / `countNodes` |
| `src/editor/model/nodeFactory.ts` | 新增 | 工厂：`NodeFactory` + 默认 `nodeFactory`；`createElement/createText/createPage/create/createBase` |
| `src/editor/core/decorators.ts` | 新增 | 装饰器工具箱（6 个） |
| `src/editor/core/editorProxy.ts` | 新增 | 代理：`guardEditor` / `readonlyView` |
| `src/editor/core/mode.ts` | 新增 | 状态机：`ModeMachine` + `EditorReadonlyError` |
| `src/lib/index.ts` | 新增 | 唯一对外入口，46 个导出，按入口/扩展/建模/类型/工具箱分组 |
| `src/lib/createEditor.ts` | 新增 | 分发层工厂 + 门面：选择器 / JSON / 模式 / 样式注入 / 代理 / `dispose` |
| `src/lib/styles.ts` | 新增 | `injectEditorStyles`（`?inline`，引用计数）/ `removeEditorStyles` / `editorStyleText` |
| `vite.lib.config.ts`、`tsconfig.lib.json`、`scripts/build-lib.mjs` | 新增 | ES + UMD + `.d.ts` + `webpager.css` 四件产物；附带 `demo.html` 自查页 |
| `src/editor/styles/editor.css` | 改写头部 | 全局规则全部收敛到 `.wp-app` / `.wp-portal`；新增 `--wp-app-height` |
| `src/editor/styles/host.css` | 新增 | **demo 专用**的 body 复位（不进 lib） |
| `src/editor/api/nodes.ts` | 重构 | 工厂 + 迭代器接入，新增 `walk/getElements/create` |
| `src/editor/api/modal.ts` | 增强 | `setHost()` / `destroy()`；挂载点可注入 |
| `src/editor/fragments/componentInstance.ts` | 修 bug | 递归漏插槽 → 插槽内的嵌套组件拿不到能力（draggable/removable） |
| `src/editor/dnd/dragController.ts` | 修 bug | 节点拾取限定在本实例 canvas 内 |
| `src/editor/app.ts` | 内核 | `portal` 浮层容器、`.wp-app` 类、`mode` 字段与 3 处写守卫；净增 9 行（预算已登记） |
| `src/editor/core/config.ts` | 扩展 | 新增 `mode` 配置项 |
| `tests/lib.test.ts` | 新增 | 22 例：工厂/迭代器/装饰器/代理/状态机/lib 全链路 |
| `tests/architecture-rules.test.ts` | 调整 | `editor/app.ts` 允许被 `lib/` 引用；预算 5157 → 5159（写明理由） |

### 顺带修掉的 5 个「只在集成时才暴露」的问题

1. **同页两个编辑器互删弹窗**：浮层原先 `document.body.append` + `document.querySelector('.wp-modal-overlay')?.remove()`，
   第二个实例会删掉第一个的弹窗。现在每个实例有独立 `portal`，查询与插入都限定在自身容器内。
2. **拖拽拾取串实例**：`document.querySelector('[data-wp-id=…]')` 会命中另一个画布里的同 id 节点；改成先查本实例 `canvas`。
3. **样式污染宿主**：`*` / `body` / `html` / `:focus-visible` 全局规则会把宿主的页面布局改掉（`body{overflow:hidden}` 尤其致命）。
4. **`.wp-app` 类名靠宿主猜**：样式网格全挂在这个类上，但 `mountEditor()` 之前不负责加它。现在构造时自动 `classList.add('wp-app')`。
5. **`Nodes.add()` 造非法节点**：`id: 'tmp-…'`、无 `fragment`/`anim`，靠下游 `insert()` clone 兜底；改走工厂后形状统一。

## 四、分发层设计

### 产物

```
npm run build:lib   →
dist-lib/
  webpager.js            576 KB（gzip 174 KB）  ES module
  webpager.umd.cjs       450 KB（gzip 142 KB）  UMD，全局名 Webpager
  webpager.css            65 KB                 独立样式（<link> / 打包器显式 import）
  types/lib/index.d.ts                          类型声明（tsc --emitDeclarationOnly）
  demo.html                                     集成自查页（UMD 直出）
```

`package.json` 已补 `main / module / types / exports / files / sideEffects`；
运行时**零依赖**（没有 `dependencies`，也没进 `peerDependencies`），所以 UMD 可以单文件直出。

> 体积说明：JS 里含 CSS 字符串（`?inline`），因此比应用构建的 387 KB 大；换来的是「引一个 JS 就有样式」。
> 想省体积的宿主用 `import '@demon1110/webpager/style.css'` + 不注入（`injectStyles: false`），再配按需拆包（见第七节）。

### 三个入口的分工

```ts
// 1. 分发层（推荐）
import { createEditor } from '@demon1110/webpager';
const instance = createEditor('#editor', { project, injectStyles: true });

// 2. 裸构造（等价于原来 main.ts 的用法，保留兼容）
import { mountEditor } from '@demon1110/webpager';
const app = mountEditor(host, createEmptyProject());

// 3. 只要能力，不要外壳（宿主自己搭 UI）
import { walkElements, sanitizeElementInPlace, renderNode } from '@demon1110/webpager';
```

`createEditor` 返回 `EditorInstance`：`{ app, editor, mode, ready, setMode, on, dispose }`。
`app` 是原始对象，`editor` 是代理（销毁后调用降级为告警）。

### 样式策略（三选一）

| 方式 | 写法 | 适用 |
| --- | --- | --- |
| 注入 | `createEditor(el, { injectStyles: true })` | UMD / 微前端 / 不想碰构建配置 |
| 显式引入 | `import '@demon1110/webpager/style.css'` | Vite / webpack / 需要控制加载时机 |
| 自取文本 | `editorStyleText()` → 自己写 `<style>` | SSR 首屏内联、Shadow DOM |

引用计数：多个实例共享一份 `<style id="webpager-styles">`，最后一个 `dispose()` 才移除。

## 五、目标架构

```
┌───────────────────────────────────────────────────────────────┐
│ 分发层  lib/                                                   │
│   createEditor()（工厂+门面）· injectEditorStyles · 导出白名单   │
├───────────────────────────────────────────────────────────────┤
│ 门面    app.ts  EditorApp（保留全部公开 API + portal + mode）    │
├───────────────────────────────────────────────────────────────┤
│ 内核    core/                                                 │
│   ModeMachine（状态）· Lifecycle · HistoryStack · EffectPipeline│
│   EventBus（观察者）· PluginManager · decorators · editorProxy  │
├───────────────────────────────────────────────────────────────┤
│ 视图    ui/*（Header / Pages / Rail / Canvas / Inspector）       │
├───────────────────────────────────────────────────────────────┤
│ 领域    model/（NodeFactory · treeIterator · project · theme）  │
│         render/ · fragments/ · style/ · tailwind/               │
├───────────────────────────────────────────────────────────────┤
│ 端口    StorageAdapter · CodeGenerator · StyleControl · *Host   │
└───────────────────────────────────────────────────────────────┘
```

数据流不变（单向），只是写入口多了一道模式闸门：

```
用户操作 → View 发意图 → commit()
                        ├─ mode.canWrite()? 否 → 丢弃（界面与撤销栈都不动）
                        └─ 是 → Patch.apply → HistoryStack → EffectPipeline
```

依赖规则新增一条（已写进 `tests/architecture-rules.test.ts`）：

| 层 | 允许依赖 | 说明 |
| --- | --- | --- |
| `lib/` | `app.ts` + `core/` + `model/` | 只有入口能依赖编排层；`lib/` 是第二个合法入口 |

## 六、ADR

### ADR-001：对外入口用工厂 + 门面，不给 `EditorApp` 加集成参数

**背景**：宿主的集成需求（只读、样式注入、代理、销毁）是分发层的关注点。
**决定**：`createEditor()` 包一层；`mountEditor()` 保持不变。
**代价**：多一个概念（`EditorInstance` vs `EditorApp`）；收益是内核不必知道「有人在嵌入我」。
**备选**：给 `EditorApp` 加 `readonly / injectStyles` 参数 —— 会让内核承担分发职责，否决。

### ADR-002：样式作用域收敛到 `.wp-app` / `.wp-portal`，body 复位归宿主

**背景**：`body{overflow:hidden}` + `*{box-sizing}` 被嵌进别人页面会毁掉宿主布局。
**决定**：`editor.css` 顶层只允许 `.wp-app` / `.wp-portal` 与变量定义；demo 另引 `host.css`。
**代价**：宿主容器必须给高度（`--wp-app-height` 或自身 CSS）。
**未做**：Shadow DOM 隔离 —— CSS 已经全作用域化，后续迁移成本已降到「把 `:root` 变量搬进 shadow」。

### ADR-003：运行模式用状态机，写守卫放在 `commit()` 一层

**背景**：只读需求无法用 CSS 满足（API 照样能改数据）；`restricted` 只是布尔散字段。
**决定**：`ModeMachine` + 内核三处守卫（commit / undo / redo）。
**代价**：`app.ts` +9 行（预算已登记并注明理由）。
**未做**：菜单/按钮的禁用态 —— 属于 UI 层，留给宿主的模式切换回调自行处理。

### ADR-004：代理只包「方法集合」对象，不做深只读

**背景**：`editor.Nodes.add()` 销毁后仍能打进空 DOM。
**决定**：`isApiSurface()` 判定（有自有方法 / 原型有方法）后递归包裹；纯数据对象与 DOM 元素不包。
**坑（已踩过）**：判定时不能用 `proto[key]`，会触发 getter（`get factory()` 直接抛错），必须读属性描述符。

### ADR-005：只保留两个显式单例

**决定**：`nodeFactory`（默认工厂）与插件 `globalRegistry`（按 id 注册）。
其余注册表走实例（P5 已完成），lib 用户需要隔离时注入自己的工厂。
**理由**：单例是「默认值」而不是「唯一实现」，对外分发时它必须是可替换的。

## 七、P9 / P10 补的一批 ADR

下面六条都是第二轮（P9 + P10）动到了结构性判断的地方。

### ADR-006：设计令牌抽成 `tokens.css`；组件规则**当时不拆**，由 ADR-012 接走

**背景**：65 KB CSS 一次性注入，宿主「只换主色」得读源码。
**决定（当时）**：
- 变量声明搬进 `src/editor/styles/tokens.css`，`editor.css` 首行 `@import` 它；
- 组件规则**不拆**成 `rail.css` / `inspector.css` / `canvas.css`；
- 另出 `lib/theme.ts`（31 项令牌元数据 + `applyTheme / resetTheme / readTheme / tokensToCss`）给宿主用 JS 覆盖。
**理由**：级联顺序在这份样式表里是交错的（同特异性靠先后决定归属），拆文件就得以 import 顺序复刻，
等于把「一个真源」换成「一串必须记住的顺序」。按需加载的收益远小于这个维护成本。
**代价**：宿主拿到的是整份 CSS。真要按需，得先做 CSS 分层（layers）重构，是另一件事。
**守卫**：`scripts/check-tokens.mjs` 构建期校验 `tokens.css` ↔ `theme.ts` 名称与默认值一致，
并检查各分片里只允许在 `@media` 内出现令牌覆盖。（vitest 里 `?raw` 读 CSS 拿到空串，所以只能放构建期。）

> **后续**：ADR-012 已经做掉了这个「另一件事」。ADR-006 里「不拆」的理由（顺序靠记忆）恰好被 `@layer` 消掉，
> 所以「物理不拆」这一条作废，其余（令牌单一真源、check-tokens 守卫）继续有效。

### ADR-007：schema 用迁移链，不用「版本相等才放行」

**背景**：`schemaVersion` 恒为 1，工程一旦变结构就只能报错。
**决定**：`storage/migrations.ts` 提供 `Migration{from,to,migrate}` 列表 + `migrateProject()`；
导入时逐级推进，缺版本补 1，**高版本直接拒绝**（`E-SCHEMA-NEWER`，不猜未来格式），跳号报 `E-SCHEMA-GAP`。
**代价**：`Project.schemaVersion` 从字面量 `1` 放宽成 `number`，类型层面不再能「保证是 1」；
换来的是一旦有 2，旧代码能明确地说「我不认识」，而不是静默写坏。
**现状**：`MIGRATIONS` 目前是空数组 —— 机制先立起来，第一次改结构时才有地方写。

### ADR-008：协作只给「同步接缝」，**不做 CRDT**

**背景**：用户要求结构化地解决多人编辑。
**决定**：`core/sync.ts` 提供 `SyncBridge`（seq + vector + 回声丢弃 + 跳号检测 + 防乒乓）与
`SyncTransport` 接口，`app.attachSync()` 接进去；`commit()` 里区分本地/远端（`remote` 不重放、不入撤销栈）。
**为什么不是 CRDT**：patch 的 `path` 是**位置**不是身份（`['children', 2]`），并发插删会整体错位；
真协作要把节点寻址换成稳定 id 路径，这会改 `commands/patch.ts` 的语义 —— 属于结构改造，不是加个库能糊过去的。
**结论写在哪**：`docs/arch/2026-12-08-collaboration.md`（含「什么时候可以认为能上真协作」的检查表）。

### ADR-009：画布增量更新按 `data-wp-id` 对账，结构对不上就退回整块替换

**背景**：`render()` 全量重绘，千级节点卡顿。
**决定**：`ui/canvasPatch.ts` 把新 HTML 解析进 `<template>`，按 `data-wp-id` 建索引后原地改属性/文本、
按游标 `insertBefore` 处理插入与重排；顶层节点数或 nodeType 对不上、或出现重复 id，直接 `replaceChildren` 兜底。
**收益**：改一个属性不再重建整棵树 —— 画布里用户正在输入的 `input` 不会丢值、滚动位置不跳。
**代价**：`canvas.ts` 多维护一份 `lastHtml` / `lastPatch`；出错时的降级路径必须保住（宁可整块重画也不能错位）。

### ADR-010：框架适配层单独打包，`react` / `vue` 走 peerDependencies

**背景**：宿主是 React/Vue 项目时，手写 mounting 样板容易漏掉 `dispose` 和模式同步。
**决定**：`src/lib/adapters/{react,vue,customElement}.ts` 各自 20–40 行，**只用 `createElement` / `h`，不写 JSX/TSX**
（否则要为一个薄适配层给构建链加两份编译配置）。三个入口 ES only，`external: ['react','vue']`。
**坑（已踩过）**：Rollup 的 `output.paths` 对相对 id 不生效 —— 适配层里 `import '../createEditor'` 必须用
`renderChunk` 字符串改写成 `'../webpager.js'`，否则产物里会留一条指向不存在文件的 import。
**代价**：`peerDependenciesMeta` 都标 optional，宿主没装 react 时 `@demon1110/webpager` 主入口不受影响。

### ADR-011：Esc 与拖拽浮层归实例，不归 `document`

**背景**：两个编辑器同页时，一个弹窗按 Esc 两个都关；拖拽 ghost 挂在 `document.body` 上会漏到宿主层。
**决定**：`ModalManager` 用模块级 `modalStack`，只有栈顶响应 Esc/Tab；`DragController` 增加 `layer` 选项，
四种浮层（ghost / 尾迹 / 高亮 / 插入线）统一 `this.layer().append`，实例传自己的 `.wp-portal`。
**代价**：`modalStack` 是模块级状态 —— 跨实例但同文档，符合「同页只有一个键盘焦点」的物理事实。

### ADR-012：`editor.css` 按功能区切成 12 个 `@layer` 分片，层顺序 = 拆分前的文档顺序

**背景**：ADR-006 否掉了「物理拆 CSS」，理由是顺序只能靠 `@import` 先后复刻、等于把真源换成一串必须记住的顺序。
这条理由成立的前提是「顺序只能靠引入顺序表达」。`@layer` 正好取消这个前提：层顺序写在样式表里，引入顺序无所谓。
按需加载因此才可能（ADR-006 标的「另一件事」）。

**决定**：
- 按原文档顺序**连续切块**，一块一层，层名 = `wp.<文件名>`（约束由守卫强制，防手滑写成 `wp.style`）；
  CANON = `wp.preflight → wp.tokens → wp.base → wp.rail → wp.modal → wp.canvas → wp.inspector → wp.drawer → wp.floatbar → wp.style-panel → wp.feedback → wp.pages → wp.mode`；
- `editor.css` 退化成索引：头注释 + 一条层顺序语句 + 12 条 `@import`，**不含任何规则**；
- 源码分片**不带**层顺序语句（12 份重复约 2KB），只有索引声明一次；单独分发时由 `build-lib` 给每个
  `dist-lib/style/<part>.css` 补一行；
- `scrollbars.css` 刻意**不进层**：它是文档级 `*` 选择器，作用域和编辑器不是一回事。

**为什么是「零改动」**：切块是连续区间、层顺序 = 原文档顺序，且拆分后做了等价比对
（各分片层体去缩进拼接 vs `editor.css.bak`，2869 行逐行 identical），所以视觉效果理论上不变。

**代价（必须写进文档的那一半）**：`@layer` 里的规则，优先级**低于**宿主未分层的规则。这不是 bug，是规范。
于是：宿主若有 `button { background: none }` 这类未进层的 reset（Tailwind Preflight 就是），它会压过
`.wp-btn--primary`。README 给了两条解法（把自己的 reset 放进 `@layer reset`，或用 `@layer wp.mode` 反压）。

**已经踩到的坑**：编辑器自己注入的 preflight（`styles/base.ts` 生成的 `button{background:transparent}`）也是
无层规则，分层后立刻反压自己的按钮 —— e2e 的 axe 用例报 `color-contrast 1.01`（白字落在近白底）。
修法是只在注入路径把它包进 `wp.preflight`（最小改动，`buildBaseCss()` 的输出不能加层：它还要写进导出产物的
`css/base.css`，加了层会被用户自己的无层样式反压）。

**守卫**：
- `scripts/check-layers.mjs`（已挂进 `build:lib`）：分片体只能有一个 `@layer` 块、层名与文件名一致、
  不许有游离在层外的规则（等于偷偷提权）、不许嵌套 layer、索引里不许有规则、`@import` 列表与 CANON 一一对应；
- `tests/css-layers.test.ts`：CANON ↔ 索引语句一致、语句在 `@import` 之前、分片不重复声明语句、
  `preflightLayer()` 确实包了层。

### ADR-013：自研 CRDT（顺序键 + 字段 LWW + 墓碑），不引 Yjs

**背景**：`Patch` 带的是本机 `path` + 快照，两端同时改必然覆盖（ADR 里早就写明了）。协作是这个项目剩下的
最大结构性欠账，而 ADR-008 当时给的方向是「大概率接 Yjs」。

**决定**：自研一个只覆盖本场景的 CRDT 内核（`src/editor/collab/`），三件套：

1. **顺序键**（`order.ts`）：兄弟按 `(ord, id)` 排。`ord` 是纯函数算出的 fractional index，
   插入只是「在相邻两键之间取一个键」，所以并发插同一缝隙不会错位；同键由 id 决胜。
2. **字段级 LWW**（`doc.ts`）：每个字段（`attrs.x` / `props.x` / `inlineStyle.x` 各自独立）是一个带
   `(clock, replica)` 戳的寄存器，合并只做「取更大的那个」，这是个全序，与到达顺序无关。
3. **墓碑**：删除写 `alive=false`，可复活（按戳决胜）。

**为什么不引 Yjs**：Yjs 的 `Y.Array` / `Y.Map` 要求把节点树整个搬进它的数据结构，等于把 `Node` / `Project`
改成 Y 类型的投影，`Patch` 栈、撤销栈、导出链全要重写；而我们要的只是「同一份 Project 的两端能合并」。
自研版约 600 行、零依赖、`Project` 形状不变（`projectFromDoc` 还原成普通对象），可以按需只在协作开启时付代价。

**代价（写清楚才敢用）**：
- `text` 是整体寄存器：两人同时改同一段文字后到者胜（不是字符级合并）；
- 墓碑不回收：删除的节点永久留在内核表里；
- `projectFromDoc` 是整档重建：每次合并都 O(节点数)，大文档需要改成按子树投影；
- 撤销仍在本机（A 撤销不会撤 B 的改动）；
- 丢消息无法自愈，只能靠 `requestState()` 全量对账；
- **主包曾 +17.5KB**（549.4 → 566.9 KB / gzip +6KB）：CRDT 内核从主入口导出，不用也照样下载。
  已拆成 `@demon1110/webpager/collab` 子入口（ADR-015），主包回到 550.6 KB。

**验证**：
- `tests/collab-crdt.test.ts`：顺序键随机插入 300 次仍严格递增；3 副本 × 60 次随机写 × 四种投递顺序
  （正序 / 倒序 / 洗牌 / 洗牌后重复）收敛一致；墓碑复活按戳决胜；`Project` 往返不丢字段。
- `tests/collab-patch-ops.test.ts`：用**真实 `applyCommand`** 产出的 patch 验翻译层；两端同时在不同位置插入
  后互换操作，两条都在且顺序一致。
- `tests/collab-two-editors.test.ts`：两个真实 `EditorApp` + 广播总线，A 插段落 / B 改标题并发后两端
  `currentProject()` 逐字节一致。

## 七点五、P14 补的三个 ADR

### ADR-014：首屏 CSS 只做「分片按需」，不做运行时懒加载

**Status**：Accepted（2026-12-09）

**Context**：分层之后「还能砍多少」一直是估的。要做决定，先得有两份真数：每片多少字节（静态），
以及每片里有多少规则**首屏真的命中**（浏览器里量）。实测发现光看 raw 会三倍高估——CSS 的 gzip 压缩率在 4.5:1 左右。

**Decision**：给出实测基线，但**不在运行时做懒加载**（不按需 `import()` CSS 分片）。

**数据**（`npm run measure:css`，产物见 `docs/metrics/first-screen-css.json`）：

| 分片 | gzip | 空工程命中率 | 编辑态命中率 |
| --- | --- | --- | --- |
| `base` | 3.2 KB | 79.9% | 80.8% |
| `rail` | 3.1 KB | 68.6% | 68.6% |
| `pages` | 2.7 KB | **0%** | **0%** |
| `inspector` | 2.7 KB | 36.3% | 70.3% |
| `style-panel` | 2.5 KB | 5.4% | 34.3% |
| `feedback` | 2.0 KB | **0%** | **0%** |
| `canvas` | 1.8 KB | 78.6% | 78.9% |
| `tokens` | 1.5 KB | 100% | 100% |
| `mode` | 1.5 KB | 11.7% | 28.0% |
| `modal` | 1.3 KB | **0%** | **0%** |
| `floatbar` | 1.0 KB | 0% | 60.0% |
| `drawer` | 0.9 KB | **0%** | **0%** |

- 全量 70.1 KB / gzip **15.5 KB** / brotli 12.9 KB；
- 每片单独 gzip 相加约 24 KB（各带一次层顺序语句、且各片字典不共享），所以「按需引 N 片」的省法要看**实测组合**而不是简单相加；
- 只读场景 `tokens+base+canvas+mode` gzip **8.0 KB**（-48.6%）；
- 结构最小集 `tokens+base+canvas` gzip **6.5 KB**（-58.3%）——但缺了 rail/inspector 编辑器外壳会散。

**零命中的四片**（`pages` / `feedback` / `modal` / `drawer`，raw 17.8 KB / gzip 约 6.9 KB）是唯一的"真能省"的地方，
它们都是「点一下才出现」的界面。

**Alternatives Considered**：
- **运行时按需 `import()` 这四片**：省 ~5–6 KB gzip，代价是第一次开页面面板/弹窗时有一次**可见的样式闪动**
  （元素先以无样式出现再落位），并且要多维护一套"哪个组件依赖哪片"的映射。收益 6 KB、惩罚是首屏体验，不划算。
- **只按场景分发**（只读宿主只引 4 片）：已经是现状（分片本来就对外分发），不需要新增机制。
- **继续切分**：`base` 里 80% 命中、`rail` 69%，剩下的规则是伪类/状态变体（`:hover`/`.is-dragging`），
  命中率低不代表可省——删了就是功能缺失。

**Consequences**：
- 宿主有了可对账的数字，选片时不用猜；
- 测量是两段脚本：`scripts/measure-css.mjs`（静态，raw/gzip/brotli）+ `tests/e2e/css-budget.spec.ts`
  （浏览器，按 `@layer` 逐规则 `querySelector` 判命中），后者不加断言（样式改了数字会变，那不是回归）；
- 想让"零命中片"再省，正确做法是**宿主侧**按需引（README 已写），内核不做运行时魔法。

### ADR-015：`@demon1110/webpager/collab` 独立入口

**Status**：Accepted（2026-12-09）

**Context**：ADR-013 把 CRDT 内核放进了主入口，所有宿主无条件多付 17.5 KB。协作是低频需求，
不该和「打开编辑器」这一基本动作绑在一起。

**Decision**：新增 ES-only 子入口 `@demon1110/webpager/collab`（`src/lib/collab.ts` + `vite.collab.config.ts`），
主入口只保留 `attachCrdt()` / `applyRemoteProject()` 两个方法（类型通过 `import type` 引用，运行时零成本）。

**Alternatives Considered**：
- **并进 `vite.lib.config.ts` 做多入口**：那里是 `es + umd` 双格式，UMD 要求单一入口，直接报错。故独立一份配置。
- **external 内核、改写 import 指向 `./webpager.js`**（适配层的做法）：协作 chunk 只用到 `model/project`
  的纯函数，打进来才几百字节；external 反而多一条宿主必须同时引两个文件的约束。
- **不拆**：省了宿主一次 import，但每个只读宿主白付 6 KB gzip。

**Consequences**：
- 主包 566.9 → **550.6 KB**（gzip -6.2 KB）；`collab.js` 16.7 KB / gzip 6.2 KB，自包含；
- 破坏性变更：`CrdtSync` / `CollabDoc` / `projectFromDoc` 等不再从 `@demon1110/webpager` 导出，改从 `@demon1110/webpager/collab`；
- `tests/api-surface.test.ts` 加了两条锁：协作符号**必须**在子入口、**必须不在**主包；
- `build:lib` 从四步变五步（新增 `3/5 打包协作子入口`），产物日志多一行。

### ADR-016：增量投影（`ProjectProjector`）+ 子节点索引

**Status**：Accepted（2026-12-09）

**Context**：ADR-013 遗留的两个 O(N) 问题，在几十万节点的工程上会顶到主线程：
`projectFromDoc` 每次合并都整档重建；`childrenOf` 每次按父找子都遍历全表（于是重建整棵树是 O(N²)）。

**Decision**：两层分开解决，因为它们的约束不一样。

1. **索引**（`doc.ts`）：`parent → slot → Set<childId>` 反向索引，`place` 变化时增量维护。
   `childrenOf` 仍用 `place` 复核（索引只加速、不定义正确性），重建整棵树从 O(N²) 降到 O(N·k̄)。
2. **增量投影**（`ProjectProjector`）：订阅 `CollabDoc` 的变更（新增 `subscribe()`，
   变更里带 `ids` 与 `formerParents`——移动/删除时旧父的数组也要重建），沿 `place` 链把祖先标脏，
   只重建脏路径，其余子树**复用对象引用**。

**为什么不把编辑器接上投影器**：结构共享意味着同一个节点对象同时存在于上一版和这一版 `Project` 里，
而编辑器会**就地改节点**（`child.attrs[...] = ...`、折叠状态等）。共享会污染历史快照与撤销栈。
所以：编辑器内部继续走全量 `projectFromDoc`（现在有索引，不再 O(N²)）；
需要"十万级工程频繁合并"的宿主（存盘、比对、只读渲染、diff 同步）用投影器，它是**只读视图**，
要可变副本就 `{ share: false }`（退回全量重建）。

一个例外已经切过去了：`patchOps.opsFromCommand` 里「每条 patch 之后重建一份 project 当下一条的定位依据」
是**纯读**，现在用临时投影器（用完 `dispose()`），一条 20 patch 的拖动不再做 20 次整档重建。

**Alternatives Considered**：
- **投影器默认深拷贝复用部分**：等于回到 O(N)，省不到。
- **整档改用不可变数据结构（immutable.js / immer）**：能安全共享，但要把 `Project` 的读法全改一遍，
  且与"宿主拿到的就是普通 JSON"这个分发承诺冲突。
- **协作侧只传 dirty 子树给编辑器**：编辑器渲染是 `patchCanvas` 按 id 对账，本来就增量；
  真正的瓶颈在"每次合并都要重建一份完整 Project 对象"，与渲染无关，所以修投影比修渲染收益大。

**Consequences**：
- `doc.subscribe()` 是新的公开面（在 `@demon1110/webpager/collab`），订阅者必须自己 `dispose()`；
  临时投影器（`opsFromCommand`、`patchOps.ts` 里每条 patch 后的游标重建）用完必须 `dispose()`，
  `CollabDoc.subscriberCount` 就是给测试断「没泄漏」用的；
- 投影器的等价性有单测硬锁：40 步随机 op（插入/改字段/移动/删除）后，增量结果与全量重建 `toEqual`；
- 「真的省」也有计数断言：800+ 节点的工程改一个深层文本，`stats.rebuilt ≤ 6`、`stats.reused > 390`，
  且未动的兄弟子树与上一版是**同一个对象引用**（不是"看起来相等"）；
- 索引不改变任何语义（`childrenOf` 的排序与墓碑过滤不变），风险集中在"索引与 `place` 失配"，
  已用 `place` 复核兜底。

## 八、还缺什么（按发版节奏分级，P11 后已刷新）

### A. 发版前必补（不改就无法「给别人用」）—— 已全部完成

| # | 项 | 结论 |
| --- | --- | --- |
| 1 | `LICENSE` | ✅ Apache-2.0 全文（版权行仍是 `[yyyy] [name of copyright owner]` 占位，发布前填主体） |
| 2 | 公开 API 快照 | ✅ `tests/api-surface.test.ts`：导出键快照 + 15 个关键导出存在性 + 不泄露内部管理器 + `VERSION` 非空 |
| 3 | 版本与 CHANGELOG | ✅ `0.3.0`、去掉 `private`、`CHANGELOG.md` 写明「0.x 下 minor 即破坏点」与 7 个稳定入口 |
| 4 | i18n 分包 | ✅ `@demon1110/webpager/locales/en` 独立 chunk（`dist-lib/locales/en.js` 44.7 KB），主包英文串已清零（`webpager.js` 591.5 → 549.0 KB） |
| 5 | 字体 | ✅ 纯系统栈（`--wp-font` 一处令牌），`index.html` 的 Google Fonts 三行 `<link>` 已删 |
| 6 | 能力探测 | ✅ `isSupported()` / `getSupportReport()` / `assertSupported()`，`createEditor()` 首行断言；探测项 `document` / `PointerEvent` / `CSS.escape` / `structuredClone` |

P11 顺带补的一项（原本列在 B 里没做的）：**axe 无障碍扫描**已接进 e2e（`tests/e2e/a11y.spec.ts`，编辑态 / 只读态 / 弹窗三态），第一次跑出 4 类真实问题并全修：

- `aria-readonly` 挂在 `.wp-app`（`div`）上是非法属性 → 改 `role=status` 活区播报模式切换；
- 有可见文字的插槽按钮又写 `aria-label`（统计按钮显示「统计 3·2改」）→ 纯图标按钮才写 `aria-label`；
- 样式面板的 `<select>` 没有可访问名 → 补 `aria-label`（取字段 label）；
- 只读态用 `opacity: 0.65` 压暗控件 → 文字对比度掉到 2.7–3.2:1，改「去饱和 + 灰底」的哑光处理；
- `--wp-primary` 白字对比 3.74:1 → 主色降到 `#0F766E`（5.9:1），`--wp-primary-strong` 同步到 `#115E59`。

### B. 下一版（框架层已可用，剩下是工程化）

| 项 | 状态 |
| --- | --- |
| 框架适配层（React / Vue / Custom Element） | ✅ `@demon1110/webpager/react`、`/vue`、`/element`，见 ADR-010 |
| Esc 监听收口 + 浮层归实例 | ✅ `modalStack` + `DragController.layer`，见 ADR-011 |
| 按需样式 + `--wp-*` 令牌文档 | ✅ 令牌层（ADR-006）+ `@layer` 分片按需引入（ADR-012）：`dist-lib/style/*.css` 12 份 |
| 只读模式 UI 反馈 | ✅ `data-wp-mode` + `cursor` + 角标 + 片段卡 `pointer-events:none` + 活区播报 |
| Playwright 级 e2e | ✅ 10 例（布局 / 分栏拖动 / 落点 / 只读拦截 / 增量更新 / dispose / axe 三态） |

仍然缺：

7. **插件隔离**：插件与宿主同上下文，第三方插件可读宿主全局变量。真要做得上 iframe / worker。
8. ~~**CSS 分层**~~：已做（ADR-012），12 分片 + 层顺序守卫 + 按需引入文档。首屏「还能砍多少」也已实测
   （ADR-014）：零命中的 `pages`/`feedback`/`modal`/`drawer` 合计 gzip 约 6.9 KB，但运行时懒加载会带来可见闪动，
   结论是交给宿主按场景引片，内核不做运行时魔法。
9. ~~**发布流水线**~~：已做。`npm run check:pack`（`scripts/check-pack.mjs`）把 `exports` 的每个路径对一遍
   `npm pack --dry-run` 的文件清单——`npm publish` 只看 `files`、不看 `exports` 指向是否存在，这一环漏了就是
   「本地全绿、装进去 404」。已进 `verify`，另有 `.github/workflows/ci.yml`：Node 22/24 跑 `verify`，
   外加一个 job 把 tarball 装进空项目逐个 `import` 冒烟；e2e 拆到手动触发的 `.github/workflows/e2e.yml`。
   **发版**走 `.github/workflows/release.yml`（手动触发）：bump → checks（verify + Chromium e2e）→
   `npm publish` → 提交/打 tag/建 Release，顺序保证「任一步失败都不留半成品提交」。
   发布身份用 **npm Trusted Publisher**（GitHub OIDC，仓库不存任何长期 token），provenance 自动生成；
   2FA 账号因此不需要「绕过 2FA」的 granular token（仍保留 `use_token` 作为逃生门）。

### C. 长期（结构性，P10 只推进了一部分）

| 项 | 状态 |
| --- | --- |
| schema 迁移器 | ✅ 机制已立（ADR-007），迁移表当前为空 |
| 大文档节点级更新 | ✅ `patchCanvas()`（ADR-009），首次渲染后按 id 对账 |
| 协作编辑 | ✅ CRDT 内核 + 通道（ADR-013）：顺序键 + 字段 LWW + 墓碑；字符级合并 / 墓碑回收 / 离线三方合并仍未做 |
| 无障碍审计 | ⚠️ axe 四档规则已零违规；模态 `inert` 与选中播报已补（P16）；**画布节点对读屏仍不可达**（键盘路径已通），见 `docs/arch/2026-12-08-a11y.md` |

9. **真协作**：需要把 patch 的位置路径换成 id 路径，`HistoryStack` 语义也要跟着改（撤销在协作下要区分「我的」和「别人的」）。

## 九、集成示例

### 打包器（Vite / webpack / Rspack）

```ts
import { createEditor, applyTheme } from '@demon1110/webpager';
import '@demon1110/webpager/style.css';

const editor = createEditor('#editor', {
  project: await fetch('/api/page.json').then((r) => r.text()),
  locale: 'zh-CN',
  layout: { rail: { width: 320 } },
  change: { coalesceMs: 80 }
});

await editor.ready;
applyTheme(document.documentElement, { '--wp-accent': '#0ea5e9' });
editor.on('editor:change', ({ patches }) => autosave(patches));
window.addEventListener('beforeunload', () => editor.dispose());
```

### `<script>` 直出（UMD）

```html
<div id="editor" style="height: 720px"></div>
<script src="/webpager.umd.cjs"></script>
<script>
  const saved = localStorage.getItem('page');
  const editor = Webpager.createEditor('#editor', { project: saved || undefined, injectStyles: true });
  editor.on('editor:change', () => localStorage.setItem('page', editor.app.Project.toJSON()));
</script>
```

### React（`@demon1110/webpager/react`）

```tsx
import { WebpagerEditor, useWebpager } from '@demon1110/webpager/react';
import '@demon1110/webpager/style.css';

// 受控模式：mode 由外部状态决定，组件只负责同步，不自己改
<WebpagerEditor
  options={{ injectStyles: false, locale: 'zh-CN' }}
  mode={readonly ? 'readonly' : 'edit'}
  height={720}
  onReady={(instance) => console.log('ready', instance.app.nodeCount())}
  onModeChange={({ mode }) => setReadonly(mode === 'readonly')}
/>;
```

需要拿到实例时用 hook：`const { ref, instance, ready } = useWebpager({ project })`，`instance` 在 `attach` 之后才非空。

### Vue（`@demon1110/webpager/vue`）

```vue
<script setup lang="ts">
import { WebpagerEditor, useWebpager } from '@demon1110/webpager/vue';
const readonly = ref(false);
</script>

<template>
  <WebpagerEditor :options="{ locale: 'zh-CN' }" :mode="readonly ? 'readonly' : 'edit'" :height="720"
    @ready="onReady" @mode-change="(e) => (readonly = e.mode === 'readonly')" />
</template>
```

### Custom Element（`@demon1110/webpager/element`）

```html
<script type="module">
  import { defineWebpagerElement } from '@demon1110/webpager/element';
  defineWebpagerElement();   // 幂等，注册 <wp-editor>
</script>

<wp-editor mode="readonly" height="720" locale="zh-CN"></wp-editor>
<script>
  const el = document.querySelector('wp-editor');
  el.options = { project: savedJson };           // 工程对象直接赋值
  el.addEventListener('wp-ready', (e) => console.log(e.detail.instance));
  el.addEventListener('wp-mode-change', (e) => console.log(e.detail.mode));
</script>
```

`src` 属性可以让元素自己去 fetch 工程 JSON；事件 `wp-ready` / `wp-mode-change` / `wp-change` / `wp-error` 全部 `bubbles + composed`。

## 十、路线图

| 期 | 内容 | 验收 |
| --- | --- | --- |
| **P7（已完成）** | 五个模式模块 + lib 分发层 + 样式作用域 + 4 个集成 bug | `tsc` 通过；514 例全绿；`build:lib` 产出四件套；`demo.html` 可直出 |
| **P9（已完成）** | React/Vue/Custom Element 适配 + 浮层归实例 + 令牌层 + 只读 UI + Playwright | 三种宿主各一个可运行用法（见上）；7 例真浏览器用例全绿 |
| **P10（本轮已完成主要项）** | schema 迁移器 + 节点级增量渲染 + 协作接缝 + 无障碍键盘路径 | 旧工程自动升级；只改一个属性不换节点对象；Esc 只关栈顶 |
| P11（未开） | LICENSE / API 快照 / CHANGELOG / i18n 分包 / 字体本地化 / `isSupported()` / axe 扫描 | `npm pack` 后空项目 `import` 可用 |
| P12（已做） | CSS 分层按需加载（ADR-012） | ✅ 12 分片 + 按需引入 |  | 
| P13（已做） | 真协作：CRDT 内核（ADR-013） | ✅ 两端并发编辑收敛一致（3 副本矩阵 + 双编辑器实测） |  | 
| P14（已做） | 首屏 CSS 实测（ADR-014）+ 拆 `@demon1110/webpager/collab`（ADR-015）+ 增量投影与子节点索引（ADR-016） | ✅ 主包 566.9 → 550.6 KB；改一个深层字段只重建 ≤6 个节点 |  | 
| P15（已做） | 发版收口：`0.3.0` + `check:pack` + CI + 空项目安装冒烟 | ✅ `npm run verify` 含包内容校验；CI 双 Node 版本 + tarball 真装真 import |  | 