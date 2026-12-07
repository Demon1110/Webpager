# Tailwind 运行时（自研，不引 Tailwind 编译链）

## 1. 为什么不是真 Tailwind

- 类名是**运行期**产生的：用户从 tailblocks 一类站点整段粘贴 HTML，构建期扫描不到这些类，`@tailwindcss/browser` 又要额外几百 KB 且每次改动重编译。
- 项目约束是离线、结果确定、导出字节稳定、CSS ≤60KB。自研生成器只产出“用到的类”，几百个类大约 20–40KB。

所以 `src/editor/tailwind/runtime.ts` 是一个**按需编译的模拟器**：按 Tailwind v3 的真实取值表生成规则，写进 `<style data-tw>`，导出时快照成 `css/utilities.css`。

## 2. 覆盖范围

| 组 | 覆盖 |
|---|---|
| 间距 | `p/px/py/pt/pr/pb/pl`、`m` 系列、`space-x/y`（子选择器）、`gap/gap-x/gap-y`、`inset` 全族；完整刻度 `0,0.5,1,…,96` + `px/auto`，支持负值 |
| 尺寸 | `w/h/min-w/min-h/max-w/max-h/size`、比例 `1/2 1/3 2/3 … 11/12 full`、关键字 `auto/screen/min/max/fit`、`.container` |
| 布局 | `block/inline-block/inline/flex/inline-flex/grid/inline-grid/table/hidden/contents`、`static/fixed/absolute/relative/sticky`、`z` |
| 弹性/网格 | `flex-1/auto/initial/none`、`grow/shrink/basis`、`grid-cols/rows` 1–12、`col-span/col-start/col-end`、`row-span`、`grid-flow`、`items/justify/place/content/self`、`order` |
| 排版 | `text-*`（字号 12 档 + 颜色 + 对齐）、`font-*`（字重 / 字族 / 斜体）、`leading`、`tracking`、`uppercase`、`truncate`、`line-clamp`、`whitespace`、`break-*`、`list-*`、`decoration` |
| 边框 | `border` 宽度/方向/颜色/样式、`rounded` 全族（含四角）、`focus:outline`、`ring-*` |
| 背景 | 颜色（含 `/50` 透明度修饰）、`bg-gradient-to-*` + `from/via/to-*`、size/position/repeat/attachment |
| 效果 | `shadow` 全族、`opacity` 全刻度、`transition-*`、`duration-*`、`delay-*`、`ease-*`、`transform`、`translate/scale/rotate` |
| 其他 | `object-*`、`aspect-*`、`cursor-*`、`select-*`、`pointer-events-*`、`resize-*`、`sr-only` |

语法层面支持：任意值 `w-[37%] / text-[13px] / bg-[#0d9488]`、负值 `-mt-4 / -translate-x-1/2`、`!important`（`!mt-0` 与 `mt-0!` 两种写法）、变体叠加 `md:hover:…`。变体集合：`sm md lg xl 2xl`、`max-sm…max-2xl`、`hover focus focus-visible focus-within active disabled checked visited`、`group-hover group-focus peer-hover peer-checked`、`first last only odd even`、`dark motion-safe motion-reduce print`。

## 3. 没有 preflight 的补偿

Tailwind 的 `border` 能看见，靠 preflight 的 `border-style: solid`。这里不装 preflight（会把标题字号、列表缩进等全重置，破坏编辑器现有版式），改为：**任何生成 `border-*-width` 的规则自动补一条 `border-style: solid`**；`border-dashed` 等类名排序在其后，仍可覆盖。副作用是个别靠继承拿到奇怪 `border-style` 的元素会被顺带纠正，可以接受。

## 4. 两种编译模式

| 模式 | 用于 | 响应式断点的落地方式 |
|---|---|---|
| `export` | 导出 `css/utilities.css`、几何指纹的 iframe | 真 `@media (min-width: …)` |
| `canvas` | 画布 `<style data-tw>` | `.wp-canvas[data-wp-bp="md"] .md\:grid-cols-3 { … }` |

原因：画布宽度是 `#wp-canvas-frame` 的 `maxWidth`，媒体查询跟**浏览器窗口**走；不翻译的话，选了 375 预览但 `md:` 类仍按 1200px 窗口判定，预览失真。翻译规则：

- `min-width 640` → 预览档 `md/lg/xl` 生效（`sm` 不生效）
- `max-width 767` → 只有 `sm` 生效
- 无档（自适应）按桌面处理：`min-width` 规则一律生效，`max-width` 一律不生效
- `dark / print / motion-*` 不是宽度档，仍保留真媒体查询，只是外面套一层画布档选择器

同一份类名清单在导出时会重新用 `export` 模式生成，所以 `utilities.css` 里没有画布专用的门槛选择器。

## 5. 多页与收敛

- 画布只渲染当前页，所以 `renderCanvas()` 用 `runtime.replace(类名)` 整体替换，删节点后统计立刻收敛（`<style data-tw>` 也跟着变小）。
- 导出**不能**用画布快照：`buildExport()` 遍历 `project.pages` 全部页面重新收集类名，否则第 2、3 页的工具类会漏。

## 6. 可见性

画布顶栏显示「N 类名 · M 生效」，悬停 `title` 列出**没有生成规则**的类名（已排除编辑器自身 `wp-` 命名空间）。粘贴内容看着“没生效”时，先看这里：拼错（`bg-slate-90`）、未支持（`prose`、`animate-*`、`space-y-reverse` 等）会直接列出来。

## 7. 已知限制

- 无 `tailwind.config`：不能自定义色板、间距刻度、字体、断点，也没有 `theme.extend`。
- 无插件生态：`prose`、`forms`、`typography`、`container-queries`、`animate-*`（关键帧）、`gradient-conic` 未实现。
- 无 preflight：`h1–h6` 的默认字号、`ul` 缩进、`blockquote` 边距仍是浏览器默认值；`border` 颜色默认取 `currentColor` 而非灰。
- 组合 transform（同时 `translate` + `rotate` + `scale`）靠 CSS 变量相加，只支持本运行时认识的三个轴；`transform-style`、`perspective` 未支持。
- 任意值不做类型校验（`p-[abc]` 会原样输出，浏览器忽略）。
- `!` 优先级作用于整条声明，包括自动补的 `border-style`。

## 8. 扩展方式

取值表都在 `runtime.ts` 顶部（`SPACE / FRACTION / RADIUS / FONT_SIZE / LEADING / TRACKING / SHADOW / SIDES / EXACT`），族级逻辑在 `resolveToken()` 的 `switch`。新增一个族通常两步：`EXACT` 加整类名映射，或 `resolveToken` 里加一个 `if (token.utility === 'xxx')` 分支。新变体要同时加到 `parseUtilityClass` 的 `VARIANTS`、`runtime.ts` 的 `STATE_VARIANTS / PSEUDO_CHILD / RESPONSIVE`（或 `MIN_WIDTH / MAX_WIDTH`）。

测试：`tests/tailwind-runtime.test.ts` 里 `MUST_RESOLVE` 是一张“粘贴必过”清单，新族先加类名再补断言。

## 9. 验证

- `npx tsc --noEmit` 0 错；`npx vitest run` 16 文件 / 177 例全绿；`npx vite build` 通过（CSS 23.40KB / gzip 4.77，JS 187.16KB / gzip 60.21）。
- 粘贴实测（tailblocks 风格整段）：渐变背景、`container`、`grid-cols-3` + `col-span-2`、`space-y-4`、`divide-y`（第二行拿到 1px 分隔线）、`shadow-lg`、`ring-2`、`text-3xl/leading-snug/tracking-tight`、按钮圆角与内边距全部落到画布。
- 断点实测：`grid md:grid-cols-3` 在自适应/768/1280 是三列，375 变单列；`hidden md:block` 在 375 档 `display: none`，768 档 `block`。
