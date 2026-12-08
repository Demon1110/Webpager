# v2 架构：从 grapesjs 借来的 13 个可插拔点

> 只借思想，不引依赖：技术栈仍是 Vite 5 + TS 5 + 原生 DOM，没有 Backbone / underscore / GrapesJS。
> 每一项都落成"小注册表 + 默认实现"，内置行为与 v1 等价，插件可在不碰核心的前提下替换。
> 验证：`npx tsc --noEmit` 通过，`npx vitest run` 21 文件 / 235 例全绿（新增 `tests/v2-architecture.test.ts` 14 例），`npx vite build` 通过。

## 1. 存储后端抽象（`storage/adapters.ts` + `storage/projectStore.ts`）

对应 GrapesJS `IStorage { load, store }`。

- `StorageAdapter<T>`：`id` / `load` / `store` / `clear?`。
- 内置 `memoryAdapter`（隐私模式兜底）、`localAdapter(key)`、`remoteAdapter({urlStore, urlLoad, headers, credentials, timeoutMs=8000, onStore, onLoad})`（AbortController 超时）。
- `withFallback(primary, backup)`：写失败自动落兜底并置 `degraded`，主后端恢复写入时清掉兜底；读先主后兜底。
- `ProjectStore<T>` 是编排层：`schedule`（默认 600ms 防抖）/ `flush` / `write` / `load` / `clear`，`state{mode,lastSavedAt,error,degraded}`。
- 配置：`storage: { autoRestore, adapter?, remote?, debounceMs?, onStore?, onLoad? }`。状态栏据此显示"已保存 / 降级副本 / 仅内存"。

## 2. 插件状态入库（`core/plugins.ts` + `Project.plugins`）

对应 GrapesJS 插件的 `storable`：插件状态跟工程走，不跟浏览器走。

- 插件可声明 `storageKey` / `store()` / `load(data)` / `clear()`。
- `PluginManager.collectState()` 收集为 `{ [storageKey ?? id]: unknown }`，`applyState()` 先全部 `clear()` 再全部 `load()`（与 GrapesJS 顺序一致）。
- 存入 `project.plugins`（空则删字段），随 `.wp.json` 迁移；全局偏好（例如折叠状态）仍归 localStorage。

## 3. 有状态命令（`core/commands.ts`）

- `CommandDefinition` 增 `isActive(editor)` / `stop(editor)` / `toggle?: boolean`（缺省 true=再点即关，false=拒绝重入）。
- `onEvent(listener)` 广播 `{type:'run'|'stop'|'state', id, active}`，界面据此给按钮高亮。
- `setDefaultOptions(id, opts)` 与本次参数浅合并；`states(editor)` 一次拿全部激活态。
- 示例：`canvas:dark-toggle` 用 `isActive` 读 `canvas.dataset.wpScheme`，run/stop 都走 `toggleCanvasScheme()`。

## 4. 属性控件类型注册表（`style/controls.ts`）

对应 GrapesJS `PropertyFactory.addType`。

- `StyleControlContext`：`editor / field / nodeId / value / set / placeholder / commit(value, {mergeKey, silent}) / preview(value) / rerender()`。
- `StyleControl`：`render(ctx)` 出 HTML；可选 `bind(row, ctx)` 完全接管这一行（自定义控件不暴露内部结构）。
- `StyleControlRegistry.register / unregister / forField`；字段 `type` 没注册时退化为 `text`。
- 内置四个控件与 v1 面板像素等价：text / number / select / color（color 带取色器）。
- 业务 API：`editor.registerStyleControl(id, control, {override})`、`editor.registerCssFields(fields, {override, refresh})`、`editor.registerCssGroup({id,label})`。

## 5. 解析管线可插拔（`parse/pipeline.ts`）

对应 GrapesJS `parser/config.ts` 的 `preParser / parserHtml` 与 textTags 思路。

- `ParsePipeline` 三段：`addPre`（字符串改写）、`addDoc`（拿到 DOM 后按元素改）、`addPost`（字符串收尾），按 `priority` 排序，`run(html, {skip})` 返回 `{html, stats, warnings, meta}`。
- 默认管线：`office-cleanup`（剥 `<o:p>`/条件注释/零宽字符）→ `sanitize`（v1 白名单净化就地执行）。
- 净化不再是黑盒：`sanitizeElementInPlace(root, allowed, stats)` 可被替换/关闭，插件还能往 `ctx.stats` 累加自己的计数。
- `createFragmentFromHtml({..., pipeline})` 接受管线；`editor.parse` 是全局默认管线的引用。

## 6. 画布 Spot 集合（`canvas/spots.ts`）

对应 GrapesJS `CanvasSpot` + `CanvasSpots`（debounce 0ms 合并刷新）。

- `CanvasSpot<E>`：`visible(editor)` / `update({editor, reason})` / `hide?()` / `destroy?()`。
- `CanvasSpotRegistry.refresh(editor, reason)` 同帧只跑一次，reason 取最后一次：`select / resize / scroll / style / input / update / frame / history`。
- 内置 `float-bar` spot 接走了原 `positionFloatBar()`；`render()` 末尾、窗口 resize、画布 scroll、样式提交分别只发一次 refresh。
- 插件可用 `editor.spots.register('spacing-handles', {...})` 挂自己的叠加层。

## 7. 代码生成器注册表（`export/generators.ts`）

对应 GrapesJS `code_manager` 的 generator 注册。

- `CodeGenerator`：`{id, label, kind:'html'|'css'|'js'|'json'|'asset', priority?, generate(ctx)}`，`ctx` 只读：`project / htmlByPage / options`。
- `exportProject({..., generators})` 在内置产物之后追加文件；CSS/JS 体积按**最终文件表**的 `.css` / `.js` 扩展名统计，体积红线（`W-CSS-BYTES` / `E-CSS-BYTES`）自然覆盖插件产物。
- 单个生成器抛错只 `console.warn`，不中断导出。

## 8. 统一片段库（`fragments/library.ts`）

对应 GrapesJS `block_manager` 的 `Block`。

- `LibraryItem{id,label,group,origin,kind,searchText,removable,fragment}`，把"基础组件 / 内置片段 / 自建片段"三套字段（`name+category` vs `name+group+params+slots`）收敛成一套。
- `libraryItems()`、`libraryItemsByOrigin()`、`libraryItem(id)`；搜索走 `searchText`（名称 + 分组 + id + 参数名），不再临时拼字符串。
- 插件 `registerLibraryItem({id,label,group,kind,fragment})` 往库里塞条目，片段库渲染自动多出"插件提供"一段；`editor.registerLibraryItem()` 包一层并重绘。

## 9. 撤销分组与合并（`core/history.ts` + `app.ts` `commit()`）

> 栈与「怎么应用」已抽到 `core/history.ts`，提交后的副作用在 `core/effects.ts`，详见 `docs/impl/commit-pipeline.md`。

- `commit(label, patches, keepInspector, {mergeKey, mergeWindowMs=1200, silent})`：同 `mergeKey` + 同页 + 窗口内的改动，正向 append patches、逆向前插 inverse，撤销顺序与逐步撤销一致。
- 所有 CSS 输入默认 `mergeKey = css:<nodeId>:<prop>`，连续敲字只占一步撤销。
- `silent` / `withSilent(fn)` 不记历史：外链图本地化这类导出副作用不再占用撤销位。
- `previewCssValue()` 只改内存 + 重绘 + 持久化，不记撤销（输入过程中的预览）。

## 10. Keymap 注册表（`core/keymaps.ts`）

对应 GrapesJS `Keymaps`。

- `normalizeCombo` 支持 `mod`（mac=meta，其它=ctrl）、`⌘/⇧/⌥/⌃`、`esc/del/space` 别名，修饰键顺序归一。
- `register(id, keys|keys[], handler|命令id, {force, prevent, label})`，同 id 替换；`match` 后注册优先；默认跳过输入框/文本域（`force` 可覆盖）。
- 内置：撤销 `⌘/ctrl+z`、重做 `⌘/ctrl+shift+z`、`ctrl+y`、删除、复制 `⌘/ctrl+d`、`esc` 清选中（弹层存在时让位）。
- `editor.keymaps` 公开，插件可直接加绑定，`destroy()` 自动清空。

## 11. 图层锁 / 显隐 / 改名（`ElementNode` + 左右面板）

对应 GrapesJS navigator 的 `locked / visible / name`。

- 数据：`ElementNode.name?`（图层名）、`locked?`、`visible?: false`。
- 画布：`locked` 节点带 `data-wp-locked="1"`，点选与 Alt 拖动都会被拦下并提示；`visible=false` 带 `data-wp-invisible="1"`，`editor.css` 用 35% 透明度 + 虚线占位，仍可点选解锁。
- 导出：`visible=false` 落成原生 `hidden` 属性（静态站真正不占位）；`locked` 不影响产物。
- 面板：元素设置顶部新增「图层」段（名称 / 锁定 / 可见），改名走 `commit` 并合并连续输入。

## 12. 设备表驱动断点（`model/devices.ts`）

对应 GrapesJS `device_manager.addDevice`。

- `DeviceBreakpoint{id,label,media,range,width}`；内置四档 `sm/md/lg/xl`（375/768/1024/1280）。
- 导出媒体查询、面板勾选项、类名冲突提示（`sm:hidden`）全部查表；`Breakpoint` 类型放开为 `string & {}`，旧工程 `sm|md|lg|xl` 照常读写。
- `editor.registerDevice({id:'2xl', ...})` 插件可加档，导出自动多一条 `@media`；内置四档拒绝覆盖（避免旧工程错乱），未知档 `media` 为空则不生成规则。

## 13. Trait 描述表（`style/attrsSchema.ts`）

对应 GrapesJS `TraitManager`。

- `AttrField` 增 `category`（内容 / 无障碍 / 媒体 / 交互 / 其他，可自定义）、`prop:'attr'|'field'`（写 HTML 属性或节点字段）、`default?`、`validate?`。
- 新增 `registerTraits(tag|'*', fields, {override})`、`groupTraits(fields)`；面板按类目分组渲染，不再一长条平铺。
- 图片补 `fetchpriority`，通用补 `aria-label / aria-hidden`；`prop:'field'` 的行绑 `data-field`，写节点字段（图层名等将来可复用）。

## 与 grapesjs 的差异（刻意不做）

- 不建 Backbone 式 Model/View 基类：节点仍是纯对象 + 纯函数渲染，撤销仍是 patch 栈。
- 样式规则化（`css_composer`，⑭）已补：`Page.styles` / `Project.globalStyles` 两条规则集，见 `docs/impl/style-rules.md`。仍未做 `@media` 规则与嵌套。
- i18n（⑮）已补齐到「全文案键化」：`core/i18n.ts` 内核 + 命名空间键与「中文原文即键」两套键，界面一律走 `t()`，见 `docs/impl/i18n.md`。工程数据（用户写的内容）不翻译。
- 不做 `panels/modal` 通用 UI 框架：弹层仍由 `app.ts` 的 `drawer/toast/dialog` 直接管。

## 已知边界

- `CodeGeneratorRegistry` 只追加文件，不能替换内置 `index.html` 生成；要换渲染策略得走 `render/`，不在本轮范围。
- 插件注册的断点没有"画布预览档"按钮：预览档仍是顶栏 375/768/1024/1280 四档（`VIEWPORT_PRESETS`），新档只在导出媒体查询与隐藏勾选里生效。
- 图层能力目前落在元素设置面板，没有独立图层树（navigator 全量树未做，见分析文档第三梯队）。
- Spot 的 `refresh` 是 `setTimeout(0)` 合并，同步测量场景（几何指纹）仍需直接调 `flush`。
