# 编辑器生命周期与插件机制

> 参考 `D:\java\git\grapesjs`（`packages/core/src/index.ts` 的 `init()`、`editor/model/Editor.ts` 的 `initModules/loadOnStart/_checkReady`、`plugin_manager/index.ts`）的架构，**只借思想，不引依赖**。
> 实现落在 `src/editor/core/`（无 DOM 依赖的纯逻辑）+ `src/editor/plugins/`（示例插件），`EditorApp` 只做接线。

## 1. 为什么不用 GrapesJS 本体

项目技术栈锁死 Vite 5 + TS 5 + 原生 DOM，无框架、无组件库。GrapesJS 带自己的模型层（Backbone + 组件树 + CSS 规则引擎），与本项目的「节点树 + `.wp-n-<id>` 覆盖类 + Tailwind 类名字符串」是两套数据模型，混用等于两套真源。因此只移植三样东西：**显式阶段机**、**插件契约**、**配置驱动开关**，再补上它没有的**插槽体系**与**激活快照**。

## 2. 阶段机

```
created → init → beforeLoad → load → ready → destroyed
```

| 阶段 | 此刻已经完成的 | 此刻还允许做 |
|---|---|---|
| `created` | 配置合并（`resolveEditorConfig`） | 读配置；DOM 还没有 |
| `init` | 外壳 DOM、Tailwind 运行时、拖拽、事件绑定、片段库渲染、首屏 render | 插件已激活完毕（`boot()` 里 `await activate()` 之后才推进） |
| `beforeLoad` | —— | 注册导入迁移、改写默认工程 |
| `load` | 工程数据已就位（本地存档 / 传入工程 / 空工程） | 读 `currentProject()` |
| `ready` | 首屏稳定 | 安全执行命令、读写工程、注册后续监听 |
| `destroyed` | hook、销毁回调、插槽监听、事件/命令/插件表已清理、`root.innerHTML = ''` | 无（再推进直接抛错） |

规则（`core/lifecycle.ts`）：

- 只允许**单向前进**；后退抛 `生命周期只能前进：load → init`。
- 重复进入同一阶段返回 `false`，并重放该阶段的 `on` 监听（便于 HMR 场景）。
- `destroyed` 之后再推进抛 `编辑器已销毁，不能再推进生命周期`。
- `lifecycle.on(stage, cb)`：若该阶段已到达，**立即执行一次**，插件不必关心自己是不是“来晚了”。
- `atLeast(stage)` 是插件判断“现在能不能干活”的首选写法。

与 GrapesJS 的对应关系：

| GrapesJS | 本项目 | 差异 |
|---|---|---|
| `new Editor(config)` | `new EditorApp(root, project, config)` | 同：构造即 `created` |
| `initModules()` | 构造里的外壳/运行时/拖拽/绑定 | 本项目没有模块容器，`deps` 数组那套省略 |
| `config.plugins.forEach(plugin(editor, opts))` | `await plugins.activate(config.plugins, config.pluginsOpts)` | 同：找不到插件只告警不抛；加了依赖排序、懒加载、可选依赖 |
| `loadOnStart()` | `boot()` 里的 `autoRestore → restore()` | 只保留存档恢复，没有多模块 `onLoad` 链 |
| `postLoad` + `_checkReady()`（canvas & load 双条件） | `advance('ready')` 单条件 | 本项目无异步画布，ready 不需要双条件 |
| `editor.destroy()` → `destroyAll()` | `plugins.runHook('destroy')` → 销毁回调（倒序）→ 插槽卸载 → `advance('destroyed')` | 清理顺序更显式 |

## 3. 插件契约

```ts
interface EditorPlugin<E, O> {
  id: string;                 // 唯一；也是 pluginsOpts 的 key
  name?: string;
  version?: string;
  requires?: string[];        // 硬依赖：缺了就跳过本插件
  optionalRequires?: string[];// 软依赖：只是排到它后面，缺了照常激活并标记
  defaults?: Partial<O>;      // 与 pluginsOpts[id] 深合并后传给 init
  init?(editor: E, options: O, context: PluginInitContext): void | Promise<void>;
  hooks?: { beforeLoad?; load?; ready?; destroy? };
}
```

三种条目都接受（`PluginEntry<E>`）：

```ts
mountEditor(host, project, {
  plugins: [
    statsPlugin,                                  // 1. 直接传对象
    'stats',                                      //    或传已 registerPlugin 的 id
    () => import('./editor/plugins/notes'),       // 2. 懒加载：返回模块命名空间
    () => Promise.resolve({ default: myPlugin })  //    或 { default } / { plugin }
  ],
  pluginsOpts: { stats: { label: '统计' } }
});
```

`pickPlugin()` 的解包顺序：`default` → `plugin` → 模块里第一个带 `id` 的导出，都取不到就记 `skipped / loader-returned-nothing`。

激活语义（`core/plugins.ts`）：

1. **解析**：字符串 → 全局注册表；函数 → 视为 loader 并 `await` 调用；对象 → 直接用。来源记在 `record.origin`（`registry` / `loader` / `direct`）。
2. **排序**：`requires` 与 `optionalRequires` 一起做稳定拓扑排序。环依赖按声明顺序兜底，**不抛错**。
3. **硬依赖缺失** → 记 `skipped`，reason 列出缺谁；依赖它的插件也一起跳过。
4. **软依赖缺失** → 不跳过，`record.missing.optional` 与 `init` 第三参 `context.missing.optional` 都会列出。
5. **`await init()`**：抛错记 `failed`（含 `durationMs`），异常进 `onError`，后续插件照常激活。
6. 每条记录有 `{ id, name, status, origin, at, durationMs, missing, error?, reason? }`，`editor.getPluginRecords()` 可查。

`mergeOptions`：只对**普通对象**递归深合并，数组与函数整体替换。

`PluginInitContext`（第三个参数，向后兼容，旧插件只用前两个参数）：

```ts
{ id, origin: 'registry' | 'loader' | 'direct', missing: { required: string[]; optional: string[] } }
```

## 4. 扩展点

### 4.1 插槽（`core/slots.ts`）

插件往界面塞东西不再只有顶栏。五个内置插槽名，`slot` 是开放字符串，将来加插槽不用改核心：

| 插槽 | 宿主 | 常见用法 |
|---|---|---|
| `header` | 舞台栏 `wp-stage-bar` 的动作组 `#wp-header-slot` | 插件按钮（`addHeaderButton` 是它的糖） |
| `inspector-tab` | 右侧检查器页签行 | 插件页签，app 画按钮，插件只给内容 |
| `rail-group` | 左侧片段库（“任意元素”之前） | 自定义一段卡片/快捷按钮 |
| `float-bar` | 画布选中节点的悬浮工具条 | 追加一个动作按钮 |
| `float-menu` | 悬浮工具条 `⋯` 菜单 | 追加菜单项 |

一个插槽项三种写法，按需组合：

```ts
editor.addSlot({
  id: 'outline', slot: 'inspector-tab', order: 20,
  tab: { label: '结构', title: '节点路径', needsSelection: true, body: (ctx) => '<p>…</p>' }
});

editor.addSlot({
  id: 'wrap', slot: 'float-bar', order: 6,
  button: { label: '⊞', title: '插入容器',
            onClick: (app, ctx) => app.runCommand('element:insert', { tag: 'div', containerId: ctx.selectedId }) }
});

editor.addSlot({
  id: 'quick-blocks', slot: 'rail-group',
  render: () => '<section class="wp-rail-sec">…</section>',   // 完全自定义 HTML
  mount: (host, ctx) => { /* 绑自己的事件 */ return () => { /* 清理 */ }; }
});
```

- `html()` 给每项套一层 `display:contents` 的定位壳（`[data-slot-item="<id>"]`），**不参与父级布局**，所以页签与工具条排版不受影响。
- `mount()` 负责绑 `button` 点击与自定义 `mount`，返回的组合清理函数由 app 保存。
- 同 id 后注册者覆盖前者；返回的移除函数只删自己那一版，不会误伤覆盖后的新项。
- `mount` 抛错只 `console.error`，不影响其它插槽项。
- `SlotContext` 的 `selectedId / pageId / tab` 是 **getter**：挂载只快照一次，插件在点击回调里读到的仍是最新值（否则 `float-bar` 按钮永远拿到挂载时的 `null`）。
- 检查器页签行用 `grid-template-columns: repeat(auto-fit, minmax(0, 1fr))`，页签数量变化时自动等分，第三个页签不会掉到下一行。

**就地刷新（`update` + `refreshSlot`）**：插槽项还可以声明 `update(host, ctx)`，它在每次重绘挂载后由 `mountSlot()` 自动调用一次。`editor.refreshSlot(slot)` 重绘某个插槽（会重建 DOM 并重新 mount + update），插件在数据变化后同步自己的按钮文案/计数时用它，不必自己去 `querySelector`。

```ts
let suffix = '';
editor.addSlot({
  id: 'stats', slot: 'header',
  button: { label: '统计', onClick: (app) => app.notify(`节点 ${app.nodeCount()}`) },
  mount: (host) => paint(host),   // 首帧
  update: (host) => paint(host)   // 每次重绘后
});
editor.on('editor:change', (change) => {
  suffix = change.count > 1 ? `·${change.count}改` : '';
  editor.refreshSlot('header');
});
```

> 顶栏插槽在 `load` 阶段之后会被重绘一次：插件 `init` 时读到的是空工程，不重绘的话按钮上的数字会一直停在初始值。

### 4.2 命令（`core/commands.ts` + 内置命令集）

`editor.commands.register(id, { label, run, stop }, { override? })`，`editor.runCommand(id, args)` 返回 `{ ok, result, error, missing }`，**不抛错**。

内置命令（插件不必碰私有方法）：

| 命令 | 参数 | 作用 |
|---|---|---|
| `element:insert` | `{ tag, containerId?, index? }` 或 `tag` 字符串 | 插入空元素，默认插到页面根末尾 |
| `fragment:insert` | `{ fragmentId }` 或 id 字符串 | 插入片段 |
| `node:select` | `{ id }` 或 id | 选中节点并滚动到视野 |
| `node:delete` / `node:duplicate` | 无（用当前选中） | 删除 / 复制选中节点 |
| `inspector:tab` | `{ tab }` 或 tab id | 切检查器页签（含插件页签 `plugin:<id>`） |
| `project:flush` | 无 | 立刻广播挂起的 `editor:change` |

### 4.3 事件

```
editor:init | editor:beforeLoad | editor:load | editor:ready | editor:render
editor:select {id, previous, tag}
editor:change {label, labels[], pageId, patches, count}
editor:destroy | editor:error {context, error} | editor:plugin-error {context, error}
```

`editor:change` 由 `core/changes.ts` 的 `ChangeCoalescer` 合并：拖拽、连续调样式、连续 nudge 会逐次 `commit()`，但只广播一次。

- `label` 是窗口内**最后一次**的标签，`labels` 是全部标签，`patches` 累加，`count` 是真实改动次数（拖拽时通常远大于 1）。
- trailing debounce（默认 `coalesceMs: 60`）+ 最大等待（`maxWaitMs: 400`）：连续改动一直不断时到点先发一次，避免“拖了 10 秒一条事件都没有”。
- `coalesceMs: 0` 退化成每次立即广播，行为与合并前一致。
- 导出站点前 `exportSite()` 主动 `flush()`，保证外部统计与导出内容一致；`destroy()` 用 `cancel()` 丢弃挂起改动。
- **撤销 / 重做也广播** `editor:change`（`label` 分别为 `撤销` / `重做`，`patches: 0`），插件不必额外监听 `editor:render` 才能跟上节点数。

配置：

```ts
mountEditor(host, project, { change: { coalesceMs: 60, maxWaitMs: 400 } });
```

### 4.4 其它

| 扩展点 | 用法 |
|---|---|
| `editor.on / once / off / emit` | 类型化事件订阅，返回取消函数 |
| `editor.addStyles(id, css)` | 注入插件自带样式（`<style data-wp-plugin-style="<id>">`），同 id 覆盖，`destroy()` 自动移除 |
| `editor.refreshSlot(slot)` | 重绘某个插槽并触发 `update`；销毁后调用无副作用 |
| `editor.addHeaderButton({id,label?,icon?,title?,order?,danger?,visible?,onClick})` | 追加顶栏按钮；`icon` 传原始 SVG，`label` 是缺图标时的文字，两者不能都为空 |
| `editor.setHeaderButtonVisible(id, visible)` | 动态显隐内建或自定义顶栏按钮；内建 id：`undo/redo/clearPage/paste/import/exportProject/fingerprint/exportSite` |
| `editor.onDestroy(cb)` | 倒序执行，异常被捕获 |
| `editor.notify(text)` | 唯一的推荐反馈入口 |
| `editor.getPluginHistory()` | 读持久化的激活快照 |
| `config.features` | 关掉某项功能，入口自动 `hidden` |
| `editor.getSelectionId()` / `nodeCount()` / `currentProject()` / `getConfig()` | 只读查询 |

## 5. 配置示例

```ts
import { mountEditor } from './editor/app';

const editor = mountEditor(document.getElementById('wp-app')!, undefined, {
  plugins: import.meta.env.DEV
    ? [() => import('./editor/plugins/notes'), () => import('./editor/plugins/stats')]
    : [],
  pluginsOpts: { stats: { label: '统计' }, notes: { tabLabel: '结构' } },
  pluginPersistence: { key: 'webpager.plugins.history', maxRuns: 3 }, // 或 false 关闭
  features: { fingerprint: false, exportSite: false },
  storage: { autoRestore: false },          // 每次从空工程开始
  change: { coalesceMs: 60, maxWaitMs: 400 },
  onError: (error, context) => report(error, context)
});
```

功能开关与入口的对应：`pasteFragment` → 顶栏“粘贴建片段” + 片段库“粘贴 HTML 建片段”；`saveFragment` → 检查器“更多”与悬浮 `⋯` 菜单的“另存为片段”；`importProject` / `exportProject` / `fingerprint` / `exportSite` → 顶栏对应按钮。

> 开关用 `hidden` 属性实现，因此 `editor.css` 里有一条 `.wp-app [hidden] { display: none !important; }` —— `.wp-btn` 是 `inline-flex`，不加这条会盖掉 `hidden`。

## 6. 激活快照（持久化）

```ts
localStorage['webpager.plugins.history'] = {
  version: 1,
  runs: [
    { at: 1796645299003, records: [{ id, name, status, origin, at, durationMs, reason?, errorMessage?, missing? }] },
    … // 最多 maxRuns 次（默认 3）
  ]
}
```

- 每次 `activate()` 结束追加一条 run，存在前面。
- `editor.getPluginHistory()` 取回；`runs[0]` 是本次，`runs[1]` 是上次 —— 用来回答“上次为什么没生效”。
- `Error` 只存 `errorMessage` 文案，不存堆栈（避免撑爆配额，也避免持久化隐私细节）。
- 隐私模式 / 配额满 / `window` 不存在时静默跳过，不影响编辑器。
- `pluginPersistence: false` 完全关闭（此时 `history()` 返回空，不会读默认 key）。

## 7. 示例插件

`src/editor/plugins/notes.ts`（插槽样板）：

- 检查器「结构」页签：选中节点从页面根到自身的路径（`<section> › <div> › <h1>`）、深度、子树节点数、插槽内节点数、兄弟位置
- 片段库「快捷结构」分组：区块 / 标题 / 段落三个按钮，走内置命令 `element:insert`
- 悬浮工具条 `⊞`：在当前选中节点**内部**插入一个容器
- `⋯` 菜单「统计本页结构」：吐一句本页节点数与顶层块数

`src/editor/plugins/stats.ts`（命令 + 顶栏 + 事件 + 软依赖 + 自带样式 + 就地刷新样板）：

- 用 `addSlot({slot:'header', button, mount, update})` 出顶栏按钮，点击报“节点 N · 插件 M 就绪 · 上次 K 个异常”
- `addStyles('stats', …)` 注入一条 `tabular-nums`，随插件启停
- 注册命令 `stats:report`
- 订阅 `editor:change`，用 `change.count` 记 `·N改` 后缀，再 `refreshSlot('header')` 让按钮就地刷新
- 声明 `optionalRequires: ['notes']`：有 notes 就排在它后面，没有也照常工作

`src/editor/plugins/elements.ts`（左栏面板 + 命令样板，原本写死在 `ui/rail.ts`）：

- `addPanel({ id: 'elements', label, icon, order, render })` 出「任意元素」面板：常用标签瓦片 + 自定义标签输入
- 插入统一走内置命令 `element:insert`（`{ tag, containerId }`），默认属性（`a[href]`、`input[type]`…）与撤销记录不另存一套
- 落点判定在插件里：选中的是容器就插进去，选中的是 `p` / `h1` / `a` / `img` 这类装不下子节点的标签就落到页面根
- 标签名 `/^[a-z][a-z0-9-]*$/` 校验、`mode.canWrite()` 只读拦截，失败用 `editor.notify` 提示
- 另注册 `elements:insert` 命令，`editor.runCommand('elements:insert', 'figure')` 等价于点按钮
- `onDestroy` 里 `removePanel('elements')`，面板随插件启停

插进去的是空节点（零高度既看不见也放不进东西）。这件事不在插件里补高度，而是渲染层统一处理：
编辑态的 `renderNode` 分两档打标记——能接收子节点的元素挂 `data-wp-drop="1"`，其余空元素挂
`data-wp-empty="1"`（`SIZED_TAGS` 白名单里的 `input` / `textarea` / `select` / `video` / `hr` 等本来
就有固有尺寸，不打标记）。`styles/canvas.css` 对 `[data-wp-drop]:empty` 给最小高度 + 虚线 +
`::before` 提示，对 `[data-wp-empty]:empty` 给一块 1.6em 的可点区域；行内元素临时变 `inline-block`，
空 `img` 给 96×64 灰底方块，空 `button` 给最小宽度。有内容后 `:empty` 失效，占位自动消失。
两档都只是编辑期装饰：不写进模型、不进导出——导出走 `mode: 'export'`，压根不加这些属性。

`src/editor/plugins/notes.ts` 的 `init` 里也用 `addStyles('notes', …)` 给「结构」页签与片段库分组各加一条自己的样式，说明插件可以自带外观而不必改核心 CSS。

`main.ts` 在 dev 下懒加载四个插件；生产构建只装 `elements`（它承载的是基础插入能力，不再是示例）。

**统一出口**：所有插件在 `src/editor/plugins/index.ts` 登记一次（具名导出 + `plugins` 表，键即插件 id），
再由 `src/lib/plugins.ts` 转发成子入口 `@demon1110/webpager/plugins`（`vite.plugins.config.ts`，产物
`dist-lib/plugins.js`，不进主包）。宿主不必记内部路径：

```ts
import { plugins } from '@demon1110/webpager/plugins';
mountEditor(host, project, { plugins: [flags.icons && plugins.icons].filter(Boolean) });
```

`tsconfig.lib.json` 因此不再排除 `src/editor/plugins`，插件类型声明随产物一起生成。

## 8. 错误策略

统一口径：**配置与插件错误不炸编辑器，用户操作错误要有反馈**。

- 事件处理器抛错 → `EventBus` 隔离，其它处理器照跑，转 `onError`。
- 命令抛错 → `run()` 捕获，返回 `{ok:false, error}`，调用方决定怎么提示。
- 插件加载失败（缺 id / loader 抛错 / loader 没返回插件）→ `skipped`，其它插件照常。
- 插件 `init` 抛错 → 该插件 `failed`，其它插件照常。
- 生命周期钩子抛错 → 记 `plugin:<id>:<hook>`，后续插件照常。
- 插槽 `mount` 抛错 → `console.error`，该插槽项失效，其它照常。
- 销毁回调抛错 → `reportError(..., 'destroy-callback')`，其余照跑。

## 9. 验证

- `npx tsc --noEmit` 0 错。
- `npx vitest run`：164 例 / 15 文件全绿。`tests/editor-core.test.ts` 37 例覆盖：事件隔离与取消、命令冲突/缺失/抛错（含冲突告警次数）、阶段机前进/后退/销毁/晚注册、依赖排序、硬依赖跳过、`init` 抛错隔离、选项深合并、钩子顺序、配置默认值；并覆盖 **loader 解包（`{default}` 与命名空间）、loader 失败/空返回、`optionalRequires` 标记与排序、持久化快照与关闭、SlotRegistry 排序/覆盖/告警/空项/mount 清理/mount 抛错隔离/update 就地刷新与抛错隔离、ChangeCoalescer 合并/立即/flush/cancel/maxWait**。
- `npx vite build` 通过：CSS 22.40KB / gzip 4.62KB，JS 163.31KB / gzip 53.39KB（生产不含示例插件）。
- 浏览器实测（`http://127.0.0.1:4317/`，dev）：
  - 检查器出现第三个页签「结构」，未选中节点时置灰；选中 `<h1>` 后显示路径 `‹section› › ‹div› › ‹h1›` 与深度/节点数/兄弟位置
  - 三页签等分同排（`gridTemplateColumns` 三段等宽 `261px 261px 261px`）
  - 悬浮工具条多出 `⊞`，点击后 47 → 48 节点且选中新 `<div>`
  - 片段库「快捷结构」点「标题」→ 48 → 49 节点，选中新 `<h2>`
  - `⋯` 菜单末尾出现「统计本页结构」，点击吐 `本页 49 个节点 · 9 个顶层块` 并自动收起菜单
  - `document.querySelectorAll('style[data-wp-plugin-style]')` 返回 `notes`、`stats` 两个标签，按钮 `font-variant-numeric` 生效为 `tabular-nums`（插件样式确实随插件注入）
  - 顶栏「统计」按钮首屏就是 `统计 49`（与画布 `49 节点` 一致，`load` 后重绘过）；插入一个容器后变 `统计 50`，点撤销后回到 `统计 49`（撤销广播生效）
  - 按钮点击吐 `节点 49 · 插件 2 就绪 · 上次 0 个异常`
  - `localStorage['webpager.plugins.history']` 有 3 条 run，两个插件 `origin: "loader"`、`status: "ready"`

## 10. 后续路线（未做，按需）

- **`refreshSlot` 是整体重绘**：判断槽位内容是否该换的频率过高时（如拖拽每 60ms 一次），顶栏只有一两个按钮尚可；如插件在顶栏放复杂控件，应自己用 `update` + 手动监听，避免重建导致焦点丢失。
- **插件清单外置**：`plugins` 仍是代码里的数组，没有 `webpager.plugins.json` 这类外部清单。
- **插槽依赖声明**：插件不声明“我需要 inspector-tab”，因此没有「该插槽项因宿主缺失而没渲染」的记录（只 console.error）。
