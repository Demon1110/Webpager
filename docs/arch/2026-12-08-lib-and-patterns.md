# 架构评审（二）：设计模式补齐 + 对外 lib 分发

> 评审对象：`D:\java\git\webpager`（Vite 5 + TS 5 + 原生 DOM）
> 本轮目标：按「工厂 / 单例 / 适配器 / 装饰器 / 代理 / 策略 / 观察者 / 迭代器 / 状态」九种模式重审代码，
> 并把项目改造成**任何前端项目都能引入的 Web 编辑器 lib**。
> 基线：`tsc --noEmit` 通过；`vitest` 49 文件 / **514 例全绿**（新增 `tests/lib.test.ts` 22 例）；
> `vite build`（应用）与 `npm run build:lib`（分发）均通过。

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
> 想省体积的宿主用 `import 'webpager/style.css'` + 不注入（`injectStyles: false`），再配按需拆包（见第七节）。

### 三个入口的分工

```ts
// 1. 分发层（推荐）
import { createEditor } from 'webpager';
const instance = createEditor('#editor', { project, injectStyles: true });

// 2. 裸构造（等价于原来 main.ts 的用法，保留兼容）
import { mountEditor } from 'webpager';
const app = mountEditor(host, createEmptyProject());

// 3. 只要能力，不要外壳（宿主自己搭 UI）
import { walkElements, sanitizeElementInPlace, renderNode } from 'webpager';
```

`createEditor` 返回 `EditorInstance`：`{ app, editor, mode, ready, setMode, on, dispose }`。
`app` 是原始对象，`editor` 是代理（销毁后调用降级为告警）。

### 样式策略（三选一）

| 方式 | 写法 | 适用 |
| --- | --- | --- |
| 注入 | `createEditor(el, { injectStyles: true })` | UMD / 微前端 / 不想碰构建配置 |
| 显式引入 | `import 'webpager/style.css'` | Vite / webpack / 需要控制加载时机 |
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

## 七、还缺什么（按发版节奏分级）

### A. 发版前必补（不改就无法「给别人用」）

1. **`LICENSE` 文件**：`package.json` 的 `files` 已经引用了它，但文件不存在。开源协议（MIT/Apache-2.0）要先定。
2. **公开 API 快照测试**：`lib/index.ts` 的 46 个导出应固化成快照，否则一次重构就可能无意扩大或收窄 API 面。
3. **语义化版本与 CHANGELOG**：现在 `0.1.0` 且 `private: true`。对外发布前要定「哪些是稳定 API、怎么算 breaking」。
4. **i18n 分包**：中英两套文案（约 30 KB）全打进主包。应支持 `webpager/locales/en` 按语言加载，
   否则英文宿主白拿一份中文包、中文宿主白拿一份英文包。
5. **字体**：`Plus Jakarta Sans` 走 Google Fonts `<link>`（见 `index.html`），内网/离线环境会静默退化。
   要么内置 woff2 子集，要么把默认字体栈换成纯系统字体。
6. **能力探测**：`createEditor()` 在无 DOM 环境（SSR 预渲染）会抛错。应提供 `isSupported()`，
   便于 Next/Nuxt 里 `typeof window === 'undefined'` 分支。

### B. 下一版（可排期）

7. **框架适配层**：`@webpager/react`（`useEffect` 挂载 + ref 暴露）、`@webpager/vue`、
   以及 `webpager-element`（Custom Element，`<webpager-editor>`）—— 三者各 20–40 行，是本轮工厂化最直接的收益。
8. **多实例残留**：`ModalManager` 的 `Esc` 监听仍挂 `document`，两个实例同时开弹窗会一起响应；
   拖拽 ghost / insertion line 仍挂 `document.body`。应统一走实例 portal。
9. **按需样式**：65 KB CSS 一次注入。可按 `core / rail / inspector / canvas` 拆成多份，
   宿主只引需要的面板；`--wp-*` 令牌表也要单独文档化，否则「换主色」只能读源码。
10. **只读模式的 UI 反馈**：现在只拦写入口，画布仍可拖、指针仍是 `move`。需要配合 `readonly` 的 cursor 与提示。
11. **测试层级**：514 例全是 jsdom。布局（三栏拖拽、滚动保持）、Pointer 事件、真实点击穿透都需要
    Playwright 级别的 e2e，`createEditor` 的 `dispose` 泄漏也要靠它验证。
12. **插件隔离**：插件与宿主同上下文，第三方插件可读宿主全局变量。真要做得上 iframe / worker 方案。

### C. 长期（结构性）

13. **协作编辑**：当前 patch 栈是单机模型，多人同时编辑需要 CRDT/OT（并改 `HistoryStack` 语义）。
14. **schema 迁移器**：`schemaVersion` 固定为 `1`，没有「读旧写新」的迁移链，工程一旦变结构就只能报错。
15. **大文档性能**：`render()` 仍是全量重绘（P2 刻意没做节点级 diff），千级节点会有明显卡顿。
16. **无障碍审计**：面板、拖拽、弹窗的键盘可达性与 `aria-*` 只做了零散覆盖，未整体评审。

## 八、集成示例

### 打包器（Vite / webpack / Rspack）

```ts
import { createEditor } from 'webpager';
import 'webpager/style.css';

const editor = createEditor('#editor', {
  project: await fetch('/api/page.json').then((r) => r.text()),
  locale: 'zh-CN',
  layout: { rail: { width: 320 } },
  change: { coalesceMs: 80 }
});

await editor.ready;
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

### React 包装（本轮未提供，写法示意）

```tsx
export function PageEditor({ value, onChange }: { value: string; onChange: (json: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<EditorInstance | null>(null);
  useEffect(() => {
    instance.current = createEditor(host.current!, { project: value, injectStyles: true });
    const off = instance.current.on('editor:change', () => onChange(instance.current!.app.Project.toJSON()));
    return () => { off(); instance.current!.dispose(); };
  }, []);
  return <div ref={host} style={{ height: '100%' }} />;
}
```

## 九、路线图

| 期 | 内容 | 验收 |
| --- | --- | --- |
| **P7（本轮，已完成）** | 五个模式模块 + lib 分发层 + 样式作用域 + 4 个集成 bug | `tsc` 通过；514 例全绿；`build:lib` 产出四件套；`demo.html` 可直出 |
| P8 | LICENSE / API 快照 / CHANGELOG / i18n 分包 / 字体本地化 / `isSupported()` | `npm pack` 后在一个空项目里 `import` 可用 |
| P9 | React/Vue/Custom Element 适配 + portal 收口 + 按需样式 + Playwright | 三种宿主各一个可运行示例 |
| P10 | schema 迁移器 / 节点级增量渲染 / 协作（按需） | 1000 节点首屏 < 200ms；旧工程自动升级 |