# 公开 API 层（A → B → C）

把 `EditorApp` 里原本私有的能力收成一层公开 API。三组按依赖顺序推进：A 是数据底座（工程 / 撤销 / 节点），B 是编辑体验（选中 / 画布 / 弹窗 / 主题 / 样式集 / Trait），C 是运行与诊断（命令 / 片段 / 设备 / 状态 / 组件能力）。

口径：所有写操作都走原有 `commit()` / `commitTheme()` / `commitStyles()`，因此**照旧可撤销、照旧触发 `editor:change` 与 `editor:node-inserted / removed`**；API 不另开一条写入路径。

## A 组

### `editor.Project` — 工程数据（GrapesJS `getProjectData / loadProjectData`）

| 方法 | 说明 |
| --- | --- |
| `getData()` | 当前工程的深拷贝 |
| `toJSON(pretty = true)` | 工程 JSON 文本 |
| `fromJSON(raw)` | 只校验：`{ ok, project }` 或 `{ ok: false, code, message }` |
| `load(raw \| project)` | 校验 + 整体加载（设备、组件类型、片段库折叠、旧实例展开、撤销栈清空） |
| `exportFile()` / `download()` | Blob + 文件名 / 浏览器直接下载 |

校验与 UI 导入同一套：schema 版本、页面数 1–3、节点上限、样式集白名单；受限模式下额外拒绝含 Tailwind 类的工程（`E-RESTRICTED`）。失败不覆盖当前工程。

### `editor.Undo` — 撤销（GrapesJS `UndoManager`）

`getState()` → `{ canUndo, canRedo, undo, redo }`；`undo() / redo()` 返回是否真的动了；`clear()`；`onChange(state)`。历史条目沿用原来的三类（节点 patch / 主题 / 页面快照），栈深就是条目数。

### `editor.Nodes` — 节点读写（GrapesJS `Components` 树操作）

| 方法 | 说明 |
| --- | --- |
| `getAll() / get(id) / root()` | 前序遍历 / 单节点 / 当前页根 |
| `children(id, slot?) / parent(id) / path(id)` | 层级查询 |
| `insert(node, parentId?, slot?, index?)` | 整体换新 id 后插入，返回新节点 |
| `add(tag, parentId?, slot?, index?)` | 建空元素并插入 |
| `update(id, patch)` | 局部改（`tag / attrs / classList / inlineStyle / name …`） |
| `remove(id) / move(id, parentId, slot?, index?)` | 删除 / 移动（禁止移进自己的子树） |
| `clone(id)` | 深拷贝并换新 id（不插入） |

## B 组

### `editor.Selection` — 选中

`get() / set(id) / clear()`；`set(root)` 返回 `false`（根不可选）；`onChange(nodeId)`。画布点击、图层面板等直接改私有字段的路径，由 `render()` 末尾补一次通知，插件不用监听 `editor:render` 去比对。

### `editor.Assets` — 素材库

见 `docs/impl/assets.md`。

### `editor.Canvas` — 画布 / 视口

`getFrame()`（`#wp-canvas`）、`getHTML()`、`getDevice()`、`setDevice(id)`（`'auto'` 或已注册设备）、`refresh()`、`getSize()`（当前渲染框的像素宽高）。

### `editor.Modal` — 通用弹窗

`open({ title, content, actions, dismissible, onClose })` 返回内容容器；`setTitle / setContent / close / isOpen`。`actions[].onClick(ctx)` 返回 `false` 可阻止自动关闭；Esc 与背景点击默认关闭。插件内容按 HTML 处理，传 Node 则原样挂载。

### `editor.Theme` — 站点主题（Global Styles）

`get()`（深拷贝）、`getValue(path)`、`set(path, value)`、`setMany(patch)`、`setScheme(scheme)`、`reset()`、`presets()`、`applyPreset(id)`、`currentPreset()`。路径写法与检查器一致，如 `colors.primary` / `headings.h2.fontSize` / `scheme`。写入走 `commitTheme`：换 `--wp-*` 变量、进撤销栈、画布不重建。

### `editor.Styles` — 页面 / 全局样式集（GrapesJS `CssComposer` 的一部分）

`list(scope) / get(selector, scope) / set({ selector, decls }, scope) / remove(selector, scope) / clear(scope)`，`scope` 为 `'page' | 'global'`。选择器必须过 `isValidSelector`，属性必须在 CSS 白名单且取值合法（与工程导入一致），防止插件把任意 CSS 注入导出产物。

### `editor.Traits` — Trait 字段与节点属性

字段侧：`fields(tag)`、`register(tag, fields, { override })`（`tag` 传 `'*'` 表示全标签）、`unregister(tag, key)`。节点侧：`get(nodeId, key)`、`set(nodeId, key, value)`（布尔按 `BOOLEAN_ATTRS` 写空串 / `'true'`，`false` 等于删除）、`remove(nodeId, key)`。

## C 组

### `editor.Commands` — 命令门面

`has / get / getAll / add / remove / run(id, args) / stop / isActive / states / setDefaultOptions / onEvent`。核心 `CommandRegistry` 不变，只是把 `editor` 绑进去，插件 `editor.Commands.run('node:delete')` 即可。

### `editor.Blocks` — 片段库查询

`getCategories / getCategory / getAll / get(id) / byCategory / setCategoryOpen / onChange`。注册仍走宿主 `registerLibraryItem / addBlockCategory`。

### `editor.Devices` — 设备 / 预览档

`getAll / get / add / update / remove / breakpoints / getSelected / setSelected / size / onChange`。内置档只读、自定义档可增删改；增删改会写回 `Project.customDevices`。`setSelected` 同时切换顶栏档位与画布宽度。

### `editor.getState()` — 状态快照

返回 `{ projectName, runtimeMode, pageId, pagePath, selectedId, selectedTag, device, nodeCount, pageCount, canUndo, canRedo, undoDepth, redoDepth, modalOpen }`。只读，供插件做条件判断 / 调试输出。

### `editor.setComponentCapabilities(typeId, patch)` — 组件能力运行时改

`draggable / copyable / removable / styleable / layerable` 可运行时覆盖（`ComponentTypeRegistry.updateCapabilities`）。内置 `carousel / drawer` 也允许改；能力生效点是画布拖动、复制、删除。

## 测试

`tests/editor-api.test.ts`（13 例）按 A/B/C 分组覆盖：工程序列化与非法输入、撤销/重做与状态通知、节点增删改移、选中、画布切档、弹窗、主题路径与预设、样式集校验、Trait 注册与属性读写、命令注册运行、片段查询、设备自定义、`getState`、组件能力覆盖。
