# 架构评审：从「大外壳」到「内核 + 视图」

> 评审对象：`D:\java\git\webpager`（Vite 5 + TS 5 + 原生 DOM 的可视化页面搭建器）
> 基线：`npx tsc --noEmit` 通过；`npx vitest run` 36 文件 / 345 例全绿（含本次新增的架构守门测试）。
> 结论按下手成本排序，前半段是「现在就该修」，后半段是「值得拆，但别一次拆完」。

## 一、结论

1. **可扩展性不缺，缺的是「扩展点之外的地方」。** 13 个注册表（命令 / 快捷键 / 控件 / 片段 / 设备 / 定位点 / 生成器 / 槽位…）已经是成熟的可插拔骨架，这部分不用动。
2. **真正的债集中在一个文件：**`src/editor/app.ts` 5423 行、191 个方法、176 个私有字段、60 条运行时依赖。它是编排层 + 视图层 + 事件绑定层三合一。
3. **反向依赖只有一处是真的**（`model → render`），已在本次修掉；其余两个「环」是纯类型导入，`import type` 编译期就没了，不构成问题。
4. **性能与状态一致性的根因是「全量重绘」而不是「字符串模板」**：`render()` 27 个调用点，每次都 `canvas.innerHTML = ...` 重建整棵画布 DOM。
5. **最划算的一次重构**：把 `commit()` 里硬编码的 8 段副作用拆成「历史栈 + 副作用管线」，再把 5 个视图从 app 里搬出去。公开 API 一个都不用动，345 个测试就是安全网。

## 二、现状测量

| 指标 | 实测 | 参照 |
| --- | --- | --- |
| 最大文件 | `app.ts` 5423 行 | 次大 1189 行 |
| `EditorApp` 方法 / 字段 | 191 / 176 | 单类合理上限 ~30 方法 |
| `app.ts` 运行时依赖 | 60 条（跨 20 个层） | 其余文件均 ≤ 9 |
| 渲染方法 | 20 个 `*Html()` + 10 个 `bind*()` | — |
| 全量重绘点 | `canvas.innerHTML`（`app.ts:2435`）、`inspector.innerHTML`（`app.ts:4157/4175/4188`、`app.ts:4230+`） | — |
| DOM 查询 | 136 处 `querySelector`、30 处 `this.must<T>()` | 字符串契约，改名不报错 |
| 事件绑定 | 106 处 `addEventListener` | 分散在 10 个 `bind*` |
| 运行时导入环 | 0（值导入）；3 个（含 `import type`） | 类型环无害 |
| 进程级单例 | 4 个（`components.ts:210`、`devices.ts:121`、`library.ts:145`、`panels.ts:215`） | 单页只能有一个编辑器 |
| 测试 | 36 文件 / 345 例 / 11s | 重构安全网已经够用 |

层次依赖矩阵（只算运行时导入，修复后）：

```
main → APP(1)
APP  → api / model / core / fragments / style / tailwind / storage / export / render / ui / dnd / canvas …
model → model, style, util          ✅ 纯净，可脱离编辑器单测
render → model, motion, fragments, tailwind, render
api → model, style, fragments
```

## 三、六个问题

### P1 上帝类：`EditorApp` 同时是编排者、渲染器、事件绑定者

`app.ts` 里的 18 个分区标题已经把病灶标出来了：外壳、持久化、提交、操作、渲染、受限模式、悬浮工具条、片段库、页面与导航、站点主题、导出、文案、提示——**一个类承载了 13 个关注点**。

直接后果：

- 改「站点主题面板」要打开一个 5000 行的文件，`themePanelHtml()` 在 3511 行、`bindThemePanel()` 在 3668 行，中间隔着 150 行别的东西；
- 176 个私有字段里，`history/future/silentDepth/emittedSelection/revealedId/lastInspectedId/localizing/...` 是**状态机碎片**，没有任何地方能描述「编辑器现在处于什么状态」；
- 视图依赖 `this.xxx` 私有字段，插件拿不到，只能走公开 API 绕行。

**修法**：见第五节。拆成 `EditorKernel`（状态与副作用）+ 5 个 `View`，`EditorApp` 退化成 Facade。

### P2 全量重绘：每次提交重建整块画布

`commit()`（`app.ts:1710`）→ `persist()` + `render()`；`render()`（`app.ts:2183`）→ `renderCanvas()` + `renderInspector()`；`renderCanvas()` 第 2435 行 `this.canvas.innerHTML = renderedHtml`。

于是**每敲一个字的 CSS 值**都会：重建整棵画布 DOM → 重新注入 `<style>` → 重新 `querySelector` 找选中节点 → 重新滚动到可视区。代码里为此长出了两个补丁式字段：

- `keepInspector`：12 个 `commit()` 调用点手工传 `true` 才能保住输入框焦点（`app.ts:1747` 注释原文「避免每改一项就丢焦点」）；
- `revealedId` / `lastInspectedId`：用来抑制重绘带来的副作用。

**修法**：把「重绘」变成有粒度的订阅。`commit` 产出的补丁本身带 `path`，足够区分「结构变了 / 只改了属性 / 只改了样式」，据此让视图按需更新：

| 改动类型 | 需要更新 |
| --- | --- |
| 只改 CSS 值 / 类名 | `<style>` 文本 + 目标节点的 `class`（不动子树） |
| 改文本 / 属性 | 目标节点属性（不动父级） |
| 插入 / 删除 / 移动 | 父容器子树 |
| 换页 / 撤销 | 整块画布 |

这一步不要求上虚拟 DOM。`[data-wp-id]` 已经是稳态锚点，按 patch 定位到节点做属性级更新即可，代码量比现在的「全量重建 + 事后补焦点」更少。

### P3 反向依赖：`model → render`（已修）

`model/styleSheet.ts:15` 为了复用 `overrideClassOf()`（`.wp-n-<id>` 命名）从 `render/intent.ts` 取值导入，等于**领域模型依赖了渲染层**——模型层从此没法脱离渲染单测，`renderNode` 一改，模型层的测试也跟着抖。

已改为：`overrideClassOf` 归位到 `model/styleSheet.ts`（它本来就该和 `nodeSelectorOf` 在一起），`render/intent.ts` 反向依赖模型，旧路径保留再导出，调用方零改动。

顺带校准了两条不该记在账上的「环」：`fragments/registry ↔ basicComponents`、`registry ↔ createFromHtml` 都是 `import type`，编译期擦除。**别为了消灭它们去写运行时注册**——那是拿真实复杂度换指标好看。

### P4 进程级单例：4 个模块级 `new`

`componentTypes` / `deviceManager` / `blockManager` / `panelManager` 都是模块级单例，`fragments/registry` 还有模块级可变状态（`setCustomFragments`）。

代价：同一页面挂两个编辑器会**共享设备表、面板折叠态、自建片段**；测试之间也会互相污染（现有测试里能看到为隔离而做的 `beforeEach` 复位）。

**修法**：注册表改为实例，挂在 `EditorKernel` 上，模块级导出保留为「默认实例」的兼容壳（`docs/impl/v2-architecture.md` 里的 13 个注册表接口不变）。优先级最低——单实例部署下没有实际收益，等真要多实例再做。

### P5 字符串 + 选择器契约：136 处 `querySelector`

HTML 由模板字符串拼，绑定靠 `this.must<HTMLInputElement>('#wp-project-name')` 回查。`id`/`class` 改名编译器不管，运行时 `must` 抛错。`app.ts:1261` 的 `must()` 是当前唯一的兜底。

不必上框架。两个字面收益：

1. **把选择器收成常量表**（`ui/ids.ts`），模板与绑定共用同一份 key，改一处即改两处；
2. **面板类自己持有 refs**：`class ThemePanel { mount(root) { this.refs = collect(root) } }`，比在 5 个 `bind*` 里反复 `querySelector` 稳。

### P6 文件体积失衡

| 文件 | 行数 | 建议 |
| --- | --- | --- |
| `styles/editor.css` | 2572 | 按区域拆 `layout / rail / inspector / canvas / floatbar`，`@import` 汇总 |
| `tailwind/runtime.ts` | 1189 | 拆 `rules / arbitrary / variants / mount`（现在一个文件同时做解析、生成、注入、探针） |
| `i18n/en-ui.ts` | 864 | 按命名空间拆，或直接由 `messages.ts` 的键结构生成 |
| `model/theme.ts` | 709 | 预设数据（`THEME_PRESETS`）外置成 JSON，逻辑留 TS |

这些是「无脑可拆」的部分，但**不解决结构问题**，属于顺手活，放在 P1/P2 之后。

**结果（已完成）**：`en-ui.ts` 与 `tailwind/runtime.ts` 已拆，见 `docs/impl/p6-file-splits.md`。`editor.css` 与 `theme.ts` 判断为不值得拆——前者拆开要改注入方式与加载顺序，后者大半是只读预设数据，导航成本本来就低。

## 四、目标架构

```
┌──────────────────────────────────────────────────────────────┐
│ Facade  EditorApp —— 只做组装与转发，保留全部公开 API           │
│   · mountEditor() / editor.Nodes / editor.Commands / …        │
├──────────────────────────────────────────────────────────────┤
│ Kernel  状态 + 变更管线（无 DOM）                              │
│   ProjectState → Command → Patch[] → HistoryStack             │
│                              └→ EffectPipeline（持久化/广播/重绘）│
├──────────────────────────────────────────────────────────────┤
│ Views   5 个，只依赖 EditorPort（读状态 + 发意图），不 import app│
│   HeaderView · RailView · PagesView · CanvasView · InspectorView│
├──────────────────────────────────────────────────────────────┤
│ Domain  model / render / fragments / style / tailwind（纯函数） │
│ Ports   StorageAdapter · CodeGenerator · StyleControl · Spot …  │
│ Adapters localStorage / 远端 / zip / 探针                       │
└──────────────────────────────────────────────────────────────┘
```

依赖规则（`tests/architecture-rules.test.ts` 已固化为断言）：

| 层 | 允许依赖 | 禁止依赖 |
| --- | --- | --- |
| `model` | model、style、util | render、fragments、ui、api、storage、export、plugins |
| `render` | model、motion、render、fragments(模板)、tailwind | APP、ui、api、storage |
| `api` | model、style、fragments | APP、render、ui |
| `core` | core、model、storage | APP、ui、render |
| `ui` / 视图 | 端口接口 | `editor/app.ts` |
| `APP` | 全部 | — |

数据流（单向）：

```
用户操作 → View 发意图 → Command（可撤销单元）
        → Patch（结构化差异）→ apply → 新 Project
        → HistoryStack.push(inverse)
        → EffectPipeline：persist / change 广播 / undo 状态 / 视图按粒度更新
```

## 五、最小内核：三个类，不引框架

目标是把 `commit()`（`app.ts:1710`）这一坨拆开。它现在做的事：填逆补丁 → 建 command → apply → 广播生命周期 → 合并历史 → 落盘 → 重绘 → 广播 change → 通知 undo，**9 步硬编码在一个方法里**，任何一步想换（比如批量导入不重绘、插件改动只想广播）都得加参数。

```ts
/** 1. 历史栈：只管「哪一步、能不能合、倒着怎么走」 */
export class HistoryStack {
  push(command: Command, inverse: Command, mergeKey?: string, at?: number): void;
  mergeInto(match: { mergeKey: string; pageId: string; withinMs: number }): boolean;
  undo(): HistoryEntry | null;
  redo(): HistoryEntry | null;
  get canUndo(): boolean;
  get canRedo(): boolean;
}

/** 2. 副作用管线：注册即生效，顺序显式 */
export interface Effect<E> {
  id: string;
  order?: number;
  run(ctx: CommitContext<E>): void;
}
export class EffectPipeline<E> {
  use(effect: Effect<E>): () => void;
  run(ctx: CommitContext<E>): void;   // 单个 effect 抛错不中断其它
}

/** 3. 提交编排：15 行，只负责顺序 */
apply(label: string, patches: Patch[], opts: CommitOptions): ApplyResult;
```

内置 4 个 effect：`persist`（写盘 + 状态栏）、`broadcast`（`editor:change`）、`undo-state`（按钮禁用态）、`render`（按 granularity 通知视图）。插件想挂「提交后自动跑校验」只需 `kernel.effects.use(...)`，不用改核心。

**验收**：新增 `tests/kernel.test.ts`（14 例：合并顺序 / 逆序 / 新分支清空重做栈 / effect 顺序 / effect 抛错不中断 / 条目应用），全量 360 例全绿；`commit` 段从 ~45 行降到 ~30 行，撤销逻辑从 5 处收敛到 1 处；`LINE_BUDGET` 下调到 5416。

> 实测：`app.ts` 净减 7 行。行数不是这一步的目标——把 9 步副作用和 5 处撤销逻辑收成可脱离 DOM 单测的两个模块，才是。视图搬走之后（P2/P3）行数才会实质下降。

## 六、视图拆分

`View` 接口保持最小：

```ts
export interface View {
  mount(host: HTMLElement, ctx: ViewContext): void;
  update(reason: RenderReason): void;   // 'structure' | 'style' | 'selection' | 'page' | 'theme'
  dispose(): void;
}
```

对应现有代码的搬迁批次（每批独立可验证）：

| 批次 | 搬走 | 迁出后 app 行数 |
| --- | --- | --- |
| 1 | `HeaderView`（shell 顶栏 + 撤销重做 + 导出按钮 + 状态栏，`app.ts:1269-1330`、`940-1000`） | ~-400 |
| 2 | `PagesView`（页面 tab + 导航树，`3226-3365`） | ~-350 |
| 3 | `RailView`（片段库 / 素材 / 任意元素，`2696-3230`，约 530 行） | ~-500 |
| 4 | `InspectorView`（6 个面板 + 页签 + 全部 `bind*`，`3366-5000`，约 1600 行） | ~-1600 |
| 5 | `CanvasView`（画布渲染 / 视口档 / 悬浮工具条 / spots，`2183-2690`） | ~-500 |

拆完 `app.ts` ≈ 1200 行，只剩「组装 + Facade」，与公开 API 文档 `docs/impl/editor-api.md` 一一对应。

**关键约束**：视图只能通过 `EditorPort` 访问内核——

```ts
export interface EditorPort {
  readonly state: Readonly<EditorState>;
  read<T>(selector: (s: EditorState) => T): T;
  dispatch(intent: NodeIntent | StyleIntent | PageIntent | ThemeIntent): void;
  t(key: string, params?: Record<string, string | number>): string;
  on(event: keyof EditorEventMap, fn: (...args: any[]) => void): () => void;
}
```

这样 `api/*.ts` 与视图共用同一层端口，插件开发者看到的抽象和内部实现一致。

## 七、设计模式：只用真用得上的

已经用得对的（别改）：Registry（13 处）、Command（`core/commands.ts`）、Strategy（`StorageAdapter` / `CodeGenerator` / `StyleControl`）、Ports & Adapters（`NodeHost` / `StyleRuleHost` 等 12 个 `*Host`）、Facade（`api/*.ts`）、Observer（`EventBus`）、Composite（节点树 + `renderNode` 递归）。

建议补的（每一条都对应上面的具体问题）：

| 模式 | 用在哪 | 解决 |
| --- | --- | --- |
| Chain of Responsibility / Pipeline | `EffectPipeline` | `commit()` 9 步硬编码 |
| Memento | `HistoryStack` + 现有 patch/快照 | 历史逻辑散在 `commit` / `commitSnapshot` / `commitTheme` 三处 |
| Mediator | `EditorPort` | 视图与内核直接互指 |
| Template Method | `View` 基类（mount → collect refs → bind → update） | 10 个 `bind*` 各写各的 |
| Null Object | `NoopEffect` / `NoopAdapter` | `if (this.store.state.error)` 之类的空分支 |

**明确不建议**：引入 Backbone 式 Model/View 基类、引入响应式框架（Vue/React）、上虚拟 DOM。前三者会把「节点树是唯一真源 + patch 栈撤销」这个已经跑通的设计推翻，收益远小于迁移成本。

## 八、路线图

| 期 | 内容 | 验收 |
| --- | --- | --- |
| **P0（已完成）** | `overrideClassOf` 归位，消灭 `model → render`；新增 `tests/architecture-rules.test.ts`（8 例：层次方向、禁止环、体积预算、扫描器自检） | `tsc` + 345 例全绿 |
| **P1（已完成）** | `HistoryStack` + `EffectPipeline` + `applyHistoryEntry`，`commit()` 瘦身；`docs/impl/commit-pipeline.md` | 新增 `tests/kernel.test.ts` 14 例，共 360 例全绿；预算下调至 5416 |
| **P2（已完成）** | 批 1–2 视图搬出：`ui/icons.ts`（图标常量）、`ui/header.ts`（`HeaderView` + `HeaderHost`）、`ui/pages.ts`（`PagesView` + `PagesHost` + `countNav`）；`app.ts` 只留组装与一行委托 | 新增 `tests/view-header.test.ts` 11 例，共 373 例全绿；`tsc` 与 `vite build` 干净；见 `docs/impl/view-split.md` |
| **P3（已完成）** | 批 1：`ui/rail.ts`；批 2：`ui/canvas.ts`；批 3：`ui/inspector.ts`（外壳 + 页签 + 元素面板模板）；批 3b：`ui/inspector-sections/`（类名 / 属性 / 文字三段连同绑定）。CSS 属性面板留给 P5，因为它依赖吃 `EditorApp` 的样式控件注册表 | `app.ts` 5335 → 4840（含 P4 加的 50 行）；`view-rail` 9 + `view-canvas` 12 + `view-inspector` 12 + `inspector-sections` 14 例，共 429 例全绿 |
| **P4（已完成）** | `editor.batch(fn)` 合并渲染（不合并历史）；画布「结构没变就不重写 DOM」——选中态/统计变化不再重建子树。原计划的节点级 diff **刻意不做**，理由见下 | 新增 `tests/batch.test.ts` 5 例 + `view-canvas` 四例；`app.ts` 4929 → 4980（batch 基础设施约 50 行，预算随实测上调一次，3b 后降回 4840） |
| **P5（已完成）** | 批 1：设备表 / 面板表改成编辑器实例，`RenderContext` 可注入设备表，新增 `tests/multi-instance.test.ts`；批 2a：`componentTypes` 实例化（`createComponentRegistry` + `registerDefaultComponents`，`RenderContext.components` 与 `expandFragment / htmlToNodes / createComponentInstance / BlockManagerApi` 全部接受注册表）；批 2b：`blockManager` 补成"分类 + 条目"完整实例（`pluginItems` 内聚，组件块从本实例组件表投影），`Blocks` 门面注入两张表；批 3：CSS 属性面板下沉到 `ui/inspector-sections/css.ts`（`controlBody` / `controlBind` 窄端口，控件注册表签名未改）；剩下 i18n / tailwind runtime 两处纯体积拆分 | 批 1 + 2a + 2b + 3：同页两编辑器互不干扰（11 例），共 455 例全绿，`tsc` / `vite build` 通过；`app.ts` 4779 行，预算从 5416 降到 4780 |
| **P6（已完成）** | `i18n/en-ui.ts` 867 → 35 行（8 次追加式 `Object.assign` 换成 `i18n/en/` 七个主题文件 + 一份显式合并列表）；`tailwind/runtime.ts` 1188 → 547 行（刻度表 `scales.ts`、整类规则 `exact.ts`、变体表 `variants.ts` 分出去）。`editor.css` 与 `theme.ts` 判断为不值得拆，理由写在文档里 | 数据搬家逐键比对（767 条文案、698 条工具类条目零差异）；见 `docs/impl/p6-file-splits.md` |

P4 的 `editor.batch()` 是顺手的高性价比项：现在插件循环插入 10 个节点会触发 10 次全量 `render()`，合并成一次即可，接口只需 `editor.batch(() => {...})`。

原计划里的「画布按 patch 做节点级定向更新」降级成了「结构签名相同就跳过重写」。
原因是收益/风险比不对：真做节点 diff 要维护一棵影子 DOM 树、处理 `contenteditable`
就地编辑与 dnd 临时类的冲突，而实测下来高频路径（选中、改类名、改样式）本来就不改结构，
跳过重写已经把闪烁与滚动丢失解决掉了。

## 九、刻意不做的事

- 不为了「消灭环」把类型导入改成运行时注册——类型环零成本，改造反而引入初始化顺序风险。
- 不做通用 UI 组件框架（`h()` / diff / 组件生命周期）。画布是「节点树的投影」，字符串渲染是刻意的：快、可读、易测。P4 只做到「结构签名没变就不重写」，不养影子树。
- 不重写撤销机制。patch 栈 + 逆补丁已经跑通且有测试，改成 immer 式快照只会变大。
- 不在 P1 之前动 CSS / i18n 的拆分——那是行数优化，不是结构优化，先解决 P1/P2 的耦合。

## 十、易用性（DX）补两条

现有公开 API 的收敛程度已经不错（`editor.Nodes / Commands / Theme / Styles / Traits` 五件套 + `getState()` 快照），补充两点即可：

1. `editor.batch(fn)`：见上。
2. `editor.on('editor:change', ...)` 的回调里带上 `changedNodeIds`：现在只有 `patches` 条数，插件想「只对被改的节点做二次处理」还得自己遍历补丁。