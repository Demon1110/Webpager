# 左侧面板（Panels）

参考 GrapesJS 的 `Panels` 模块（https://grapesjs.com/docs/api/panels.html）：最左栏不是「所有卡片上下堆叠」，而是**一条只显示图标的窄 dock + 一块内容区**，点图标切换布局；片段、素材、元素各不相同，互不混排。图标不显示文字，悬停 / 聚焦时在右侧弹出名称气泡（同时保留原生 `title`）。

## 与 GrapesJS 的对照

| GrapesJS | 这里 |
| --- | --- |
| 左侧 icon dock，点图标切面板 | `#wp-rail-tabs` 竖排 tab，`editor.setActivePanel(id)` 切换 |
| `editor.Panels.addPanel({ id, buttons, visible })` | `editor.addPanel({ id, label, icon, visible, order, buttons, render })`；`addPanelCategory` 同义（新增一个左侧分类 = 新增一个图标 tab） |
| `editor.Panels.getPanels()` / `getPanel(id)` | `editor.getPanels()` / `editor.getPanel(id)` |
| 当前激活项 | `editor.getActivePanel()`（不可见 / 被删时自动回落第一块可见面板） |
| `editor.Panels.removePanel(id)` | `editor.removePanel(id)`（内置五块返回 `false`） |
| `panel.get('buttons').add({ id, label, command, active, togglable })` | `editor.addPanelButton(panelId, { id, label, command, active, onClick, icon, title, attributes })` |
| 按钮 `active` 高亮 | `aria-pressed`，渲染时优先取命令 `isActive()`，否则用按钮自身 `active` |

## 结构

- `src/editor/ui/panels.ts`：`PanelManager` + 单例 `panelManager`，方法：`addPanel / removePanel / setPanelVisible / setActivePanel / getActivePanel / getActiveId / addButton / removeButton / setButtonActive / getButton / onChange`。
- 内置五块面板（`builtin: true`，不可删除，带内置 SVG 图标）：
  - `pages` 页面与图层：页面列表（新增 / 重命名 / 复制 / 删除）、页面设置抽屉（页面路径、名称、浏览器标题、描述、网站图标、关键词、社交卡片、自定义 HTML、本页样式集）、当前画布的 HTML 层级树（可展开折叠，点节点选中画布元素）。页面行悬停时出现齿轮，点开从左侧滑出的抽屉；画布顶栏不再放页面页签。
  - `site` 站点设置：站点名称、站点描述、站点语言、站点主题摘要（配色名 / 色彩模式 / 色板 / 打开入口）、站点导航与全局样式集；完整主题编辑在右侧 620px 主题抽屉里，右侧检查器只保留元素上下文。页面列表和单页规则仍留在 `pages`。
  - `library` 片段库：搜索、粘贴建片段、分类折叠与片段卡片；
  - `assets` 素材库：上传、缩略图、点击插图、删除保护；
  - `elements` 任意元素：标签网格 + 自定义标签插入。
- 内容区同一时刻只渲染当前激活面板；`#wp-frag-list` 容器稳定存在，拖拽 / 点击委托不会因切换而失效。
- 图标条支持收起：再次点击当前激活图标 → `.wp-rail-main` 加 `hidden`，左栏网格列收到 40px，画布自动变宽；点任一图标（当前或其它）重新展开。收起是纯 UI 状态（`app.ts` 的 `railCollapsed`），不写工程、不入撤销栈；通过 `editor.setActivePanel(id)` 激活面板时总会展开。
- 左栏与画布之间有可拖动分隔条，宽度和左右范围由 `EditorConfig.layout` 控制，详见 `docs/impl/layout-resize.md`。收起时左分隔条隐藏，展开后恢复用户拖出来的宽度。
- 分类 API：`addPanelCategory / removePanelCategory / getPanelCategories` 与 `addPanel / removePanel / getPanels` 同一套注册表；`icon` 为 SVG 或字符，缺省用标签首字作圆点。
- 搜索框与「＋ 粘贴 HTML 建片段」只在 `library` 面板显示，其他面板隐藏。
- 插件面板：`order` 控制 tab 顺序（内置 `pages=-10`、`site=-5`、`library=0`、`assets=5`、`elements=10`，插件缺省从 100 起）。给 `render` 就自带内容，只给 `buttons` 就渲染按钮列。
- 面板属于运行时注册，和插件方块一样不写进工程文件（工程里只存分类折叠状态）。

## 用法

```ts
// 新增分类（= 新增一个左侧图标 tab）；addPanel 与 addPanelCategory 等价
editor.addPanelCategory({
  id: 'marketing',
  label: '营销工具',
  icon: '<svg viewBox="0 0 24 24"><path d="M4 12h16"/></svg>',
  order: 20,
  buttons: [{ id: 'grid', label: '栅格检查', command: 'view:grid' }]
});

// 新增 tab 后切过去显示（注册时只加图标，不抢当前面板）
editor.setActivePanel('marketing');
editor.removePanelCategory('marketing');
```

- 按钮点击顺序：有 `command` → `editor.runCommand(command)`（失败 toast 提示命令未注册 / 执行失败）；否则调用 `onClick(editor)`，异常被隔离并打印控制台。
- 每次点击后面板重绘一次（命令按钮的高亮随之更新）；命令状态变化（`command:state` 事件）也会在存在命令按钮时重绘。
- 隐藏当前激活面板会回落到第一块可见面板；重新设为可见不会自动切回，需再 `setActivePanel`。
- `panelManager.onChange` 同时覆盖「加面板 / 切面板 / 按钮状态」，`destroy()` 时注销。

## 验证

- `npx tsc --noEmit` 通过；`npx vitest run` 全量通过（46 文件 / 467 例）。
- 覆盖：内置面板、默认只渲染 library、图标点击切换（assets 隐藏搜索 / 粘贴）、再次点当前图标收起与重新展开、API 激活自动展开、插件面板切过去才渲染、命令按钮 `run/stop` 与 `aria-pressed`、`onClick`、隐藏回落与移除、激活 API 与变更通知；`site` 面板的站点信息、导航、全局样式集在 `tests/style-set-panel.test.ts` 中单独覆盖。
- 浏览器实测（`127.0.0.1:4317`）：`library` 展开时检查器宽 264px、画布 1305px；再次点击后 `wp-rail-main.hidden=true`、左栏 40px、画布 1529px，截图为 `docs/impl/rail-collapsed.png`；再点图标恢复，点 `assets` 切过去且展开，再点 `assets` 收起，点 `library` 展开并切回。
