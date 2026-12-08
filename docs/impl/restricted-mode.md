# v1 收尾三项：受限模式 / 粘贴交互提示 / 粘贴告警码

对应设计草案 `docs/designs/2026-12-07-portal-page-builder/design_draft.md` 的 §6.3（受限模式）、§5.11（粘贴后交互失效提示）、§6.1（校验器告警码）。

## 1. Tailwind 运行时受限模式（§6.3）

**为什么要探测**：编辑器的画布样式靠「运行时按需生成 utility CSS 并注入 `<style>`」。沙箱、CSP、宿主样式隔离都可能让这一步静默失效，此时导出站点会大面积掉样式，而且用户看不到任何报错。

**探针**（`src/editor/runtime/probe.ts`）

- 往画布放一个 `<div class="p-4">`（绝对定位、不可见），轮询 `getComputedStyle().paddingTop` 是否为 `16px`；
- **必须先 `prepare()` 让运行时把 `.p-4` 生成出来**：运行时是按「画布现有类名」增量产 CSS 的，空工程 / 不含 `p-4` 的工程里这条规则本来就不存在，直接测会稳定读到 `0px` 并误判受限（首版就踩了这个坑，一进编辑器就黄条）；
- 默认 1200ms 超时、50ms 间隔；环境没有 `getComputedStyle` 直接判失败；
- 测完 `app.detectRuntime()` 会立刻 `renderCanvas()` 重算一次，把探测用的 `p-4` 从 `<style data-tw>` 里清掉，不留痕迹；
- 返回 `boolean`，由 `EditorApp.applyRuntimeMode()` 换成 `RuntimeMode = 'normal' | 'restricted'`。

**配置**：`EditorConfig.runtimeProbe: 'auto' | 'off'`，默认 `off`（`main.ts` 显式开 `'auto'`）。默认关掉是为了 jsdom 测试与「已知环境正常」的宿主不被误降级；要自动探测的宿主自己打开。

**降级后的行为**

| 面 | 受限时 |
| --- | --- |
| 意图落地 | `applyIntent(node, intent, true)`：Tailwind 节点也写覆盖类，utility 类保持原样不动 |
| 画布 | `RenderContext.restricted` 透传，`runtime.replace([])` 不再生成 utility；`collectClassNames` 也不把新意图类算进去 |
| 顶栏 | 常驻 `#wp-runtime-banner` 提示条（固定头部下方，说明降级原因与后果） |
| 粘贴 | `#wp-paste` / `#wp-rail-paste` 置灰，`openPasteDialog()` 直接 toast 拒绝 |
| 类名 token 面板 | 输入框与「添加」禁用，改为提示「用 CSS 属性面板落覆盖类」 |
| 导入 | 工程内任一节点带非空类名 → 拒绝导入并弹出原因 |
| 导出 | 确认弹窗（可取消）；`runtimeMode: 'restricted'` 传给 `exportProject`：不产出 `css/utilities.css`（连空文件都不写），`renderDocument` 也不再 `<link>` 它；`report.json` 记 `runtimeMode: 'restricted'` |
| 事件 | 广播 `editor:runtime-mode`，宿主可据此提示或禁用入口 |

探针失败不会阻断编辑：样式仍然能通过覆盖类 `.wp-page .wp-n-<id>` 落地，只是不能再「改 utility 类」。

## 2. 粘贴「原有交互已失效」提示（§5.11）

**链路**：净化剥离脚本 / 把按钮改成 `span` → `createFragmentFromHtml` 用 `lostInteractionOf(sanitize)` 产出 `{ scripts, buttons }` → 同时写进 `CustomFragmentRecord.lostInteraction`（localStorage 里也带着，刷新后仍在）与 `BuiltinFragment.lostInteraction` → `insertFragment()` 展开后给根节点打 `ElementNode.deinteracted`。

**界面**：选中带标记的节点时，检查器头部下方出现黄色提示块：

- 文案：`原有交互已失效` + 「粘贴时剥离了 N 个脚本，M 个按钮的交互被去掉」；
- 两个一键入口：`插入轮播`（`carousel`）、`插入移动端抽屉`（`mobile-drawer`），插到当前节点内部；
- `知道了` 清掉标记（走 `updateNode`，可撤销）。

标记只服务编辑器，不进导出产物。

## 3. 三条粘贴告警码 + W-SCRIPT（§6.1）

**记录载体**：`SanitizeResult.warnings: { code, detail }[]`（净化期产出）→ 粘贴建片段时由 `EditorApp.recordPasteWarnings()` 去重并入 `Project.pasteWarnings: PasteWarning[]`（`{ code, detail, assetId?, at }`）。

- `W-INLINE-DROP`：`sanitizeInlineStyle()` 里 `color` / `background-color` 过不了 `CSS.supports('color', v)` → 丢这条声明并记 `<tag> { prop: value }`；环境无 `CSS.supports` 时不判定，避免误杀。
- `W-BTN-HREF-DROP`：`button` 的 `data-href` / `href` 过不了 `isSafeUrl` → 去掉链接换 `span` 并记原始值（与「按钮本来就没有链接 → 转 span」区分开，后者不报）。
- `W-ALT-CONFLICT`：外链图本地化时，粘贴节点自带 `alt` 与新建资产 `alt` 不一致 → 记资产 id + 两个 alt（资产 alt 是真源，`renderImage` 一直用资产的 alt）。
- `W-SCRIPT`：`project.sanitize.scripts > 0 || buttons > 0` 时进校验报告，级别 `Info`（不进 Blocker），detail 带两个计数。

**出口**：`validate()` 把它们一起并进记录列表 → 导出抽屉分组展示（Blocker 阻断、其余 Warn）→ 同源写进 `report.json` 的 `validations`。

## 验证

- `npx tsc --noEmit`：通过
- `npx vitest run`：25 文件 / 267 例全绿（新增 `tests/restricted-mode.test.ts` 12 例：探针、意图落点、`renderDocument` 不链 utilities、导出无 utilities 且报告记 runtimeMode、三条告警码、`lostInteraction` 计数、校验记录合并）
- `npx vite build`：`index.css 28.68 kB (gzip 5.67)`、`index.js 292.09 kB (gzip 100.69)`

## 边界

- 探针只认 `padding-top === 16px`：宿主把 `p-4` 改成非 1rem 语义（自定义缩放）会误判为受限，此时把它改回或直接 `runtimeProbe: 'off'`。
- 受限模式是**全局**降级，不区分页面；恢复需要重载（运行时重新可用后重进编辑器即可）。
- 自建片段在受限模式下仍可插入（`lostInteraction` 提示照常工作），只是新类名不再生成 utility。
