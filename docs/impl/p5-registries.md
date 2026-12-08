# 注册表实例化（P5 第一批）

> 对应 `src/editor/app.ts` 的 `deviceTable` / `panelTable`，测试 `tests/multi-instance.test.ts`（5 例）。
> 起因见 `docs/arch/2026-12-08-architecture-review.md` 的 P4「进程级单例」。

## 问题

四个注册表是模块级 `new`：

| 单例 | 位置 | 后果 |
| --- | --- | --- |
| `deviceManager` | `model/devices.ts` | A 编辑器注册自定义断点，B 的顶栏分段控件也冒出这一档 |
| `panelManager` | `ui/panels.ts` | A 加的左栏面板出现在 B 的图标条上；B 删面板把 A 的也删了 |
| `componentTypes` | `model/components.ts` | 两个编辑器共用一个组件类型表，`destroy` 时清不干净 |
| `blockManager` | `fragments/library.ts` | 片段库分类 / 插件条目共用 |

这类 bug **只在同页两个编辑器时暴露**，单实例测试永远抓不到——所以这一批的验收不是"功能还在"，而是"两个实例互不干扰"。

## 这一批做了什么

### 设备表

`EditorApp` 自带 `private readonly deviceTable = new DeviceManager()`：

- 门面 `editor.Devices.*` 全部走本实例（`getAll / add / update / remove / breakpoints / onChange`）。
- `registerDevice()`、`getDevices()`、`persistCustomDevices()`、`syncCustomDevices()`、顶栏尺寸档 `viewportPresets()` 同样走实例。
- 顺带修掉一个隐式全局：`render/renderNode.ts` 里的 `buildOverrideCss()` 原来直接读单例生成断点媒体查询，
  现在多一个可选参数 `table`，`RenderContext.devices` 也能带上——**编辑器显式注入自己的设备表**。
  纯函数调用方（片段快照、单测）不传就回落内置四档，避免为这一处改动翻十个测试的 context 工厂。

### 面板表

`private readonly panelTable = new PanelManager()`，`addPanel / removePanel / getPanels / setActivePanel / addPanelButton ...` 18 个公开方法全部转发到实例。

### 留下的单例怎么处理

`model/devices.ts` 里仍导出 `deviceManager` 与 `devices()` / `deviceOf()` 等函数式包装，
`ui/panels.ts` 里仍导出 `panelManager`。它们现在是**默认实例**，只服务两种调用方：

1. 尚未注入实例的纯函数（例如不经过编辑器的 `buildOverrideCss()`）；
2. 插件 / 宿主里直接 `import { deviceManager }` 的老代码。

这不是"假装改完了"：编辑器本身已经完全不读它们了。等 P5 第二批把 `componentTypes` / `blockManager`
也改成实例后，这两组导出可以整体删掉；现在删会让一次改动跨 `api/`、`fragments/`、`render/` 三层，不好验。

## 还没做的两个（第二批）

| 单例 | 为什么这一批不动 |
| --- | --- |
| `componentTypes` | `render/renderNode.ts` 直接读它判 `can('removable')` 之类；要改就得让 `RenderContext` 带上组件类型表，同时 `fragments/expand.ts`、`fragments/componentInstance.ts` 也要跟着注入 |
| `blockManager` | 除了分类表，`fragments/library.ts` 里还有 `pluginItems`、`customFragments` 两组模块级状态，`api/blocks.ts` 的门面直接读单例——要一起搬，否则会搬一半 |

两个都得动"渲染/片段层读全局"的老习惯，和这一批的规模不是一个量级。

## 测试

`tests/multi-instance.test.ts`，5 例，同页挂两个 `EditorApp`：

- `A` 注册自定义设备 → `B.getDevices()` 不变；
- `A` 删自定义档不影响 `B` 的同名档；
- 内置档在两份表里都只读；
- `A.addPanel()` 不会长在 `B` 的图标条上；
- 激活面板各管各的，`B` 删面板不动 `A` 的注册表。

## 验收

```
npx tsc --noEmit      # 通过
npx vitest run        # 44 文件 / 434 例全绿
npx vite build        # 通过
```

`app.ts` 4853 → 4856（两个字段 + 注释），`LINE_BUDGET` 同步。
---

# 注册表实例化（P5 第二批：组件类型表）

## 为什么组件表要先动

`componentTypes` 是四个单例里影响面最广的一个：它不只被 `app.ts` 读写，还被渲染层和片段层直接 `import` 当成环境在用——

- `render/renderNode.ts` 靠它判断 `can('removable')`、`can('draggable')`，决定拖拽把手和删除按钮；
- `fragments/expand.ts` 的 `htmlToNodes / toNode / cleanAttrs / expandFragment` 靠它把粘贴进来的 HTML 认回组件；
- `fragments/componentInstance.ts` 的 `createComponentInstance` 靠它拿默认结构和属性；
- `api/blocks.ts` 靠 `componentBlocks()` 生成“基础组件”分类的库条目。

只要其中任何一处读的仍是模块单例，“两个编辑器互不干扰”就是假的：B 注册一个类型，A 的画布上会立刻多出对应的把手。所以这一批的做法不是“让 `app.ts` 少 import 一次”，而是**把注册表变成渲染/片段函数的显式参数，并给一个可选回落**。

## 三条改动线

### 1. 工厂 + 默认实例

`model/components.ts`：

```ts
export class ComponentTypeRegistry { ... }        // 原来是 class，未导出
export function createComponentRegistry(): ComponentTypeRegistry
export function registerBuiltinComponentTypes(registry: ComponentTypeRegistry): void
export const componentTypes = createComponentRegistry();   // 兼容老插件
```

`createComponentRegistry()` 内部就是 `new ComponentTypeRegistry()` 后调 `registerBuiltinComponentTypes`，避免调用方忘记注册内置类型。

`model/defaultComponents.ts` 把 `registerElementTypes(registry)`、`registerBlocks()` 合并成 `registerDefaultComponents(registry)`，模块加载时仍对默认实例跑一次，`componentBlocks(registry = componentTypes)`。

### 2. 渲染 / 片段层改成显式注入 + 可选回落

| 位置 | 改法 |
| --- | --- |
| `RenderContext` | 新增 `components?: ComponentTypeRegistry`，`renderNode` 内 `const registry = ctx.components ?? componentTypes` |
| `htmlToNodes(html, registry = componentTypes)` | 尾参数可选，粘贴、导入等老调用点不用改 |
| `toNode / cleanAttrs / expandFragment / createComponentInstance` | 同上，尾参数可选 |

这条路子是本项目一贯的处理方式（设备表已经这么做了）：**新增参数带默认值，先接通再清理**。好处是改动可以分文件验证，不会一次性把 20 个调用点改炸。

### 3. `app.ts` 换成实例

- 新增 `private readonly componentTable = createComponentRegistry()`；
- 构造函数**第一句**就 `registerDefaultComponents(this.componentTable)`——不能靠模块加载副作用，否则先 `new` 后 import 的时序会拿到空表；
- 20 处 `componentTypes.` 换成 `this.componentTable.`；
- `BlockManagerApi` 构造改为 `new BlockManagerApi(this.componentTable)`；
- 两处 `expandFragment(...)` 补第 4 参数，`createComponentInstance(typeId, this.componentTable)`。

## 还剩什么

`blockManager` 仍然没有实例化。它比组件表更麻烦：`fragments/library.ts` 里的 `pluginItems`（模块级 `Map`）、`registry.ts` 里的 `customFragments`（工程态）、以及 `app.ts` 第 918 行 `registerComponentType` 里写全局 `blockManager.addCategory()` 的路径缠在一起，搬一半会得到“分类各管各的、条目还是共享”的畸形状态。这一项留到第三批，连同 `api/blocks.ts` 一起改。

## 测试

`tests/multi-instance.test.ts` 5 → 8 例，新增：

- `A` 注册 `callout` 类型后 `B.getComponentTypes()` 长度不变；
- 内置类型（`section` / `carousel` / `basic-2-columns`）在两份表里都存在——防止 `registerDefaultComponents` 只在默认实例上跑；
- `A.unregisterComponentType('callout')` 不影响 `B` 的同名类型。

## 验收

```
npx tsc --noEmit      # 通过
npx vitest run        # 44 文件 / 439 例全绿
npx vite build        # 通过
```

`app.ts` 4856 → 4888（字段 + 构造函数一行 + 三处新参数），`LINE_BUDGET` 同步改 4888。行数上涨是因为这批**只做注入不做抽取**，等 `blockManager` 搬完、渲染层回落参数清理掉之后再一起收。
