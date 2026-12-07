# webpager · 门户页面拖拽组装工具

独立 SPA 编辑器：把 HTML 片段拖进画布拼成门户页面，导出静态站点 zip。原生支持直接粘贴 Tailwind HTML（Tailblocks 一类站点）。

设计依据：[`docs/designs/2026-12-07-portal-page-builder/design_draft.md`](docs/designs/2026-12-07-portal-page-builder/design_draft.md)（v5，已批准）。实现可写范围见同目录 `handoff_boundary.md`。

## 技术栈

- Vite 5 + TypeScript 5（ES2022），无框架 / 无组件库 / 无路由库
- 单文档架构：节点树是唯一真源，画布 `#wp-canvas` 是它的投影；编辑器外壳为普通 DOM + 一套设计 token
- 自研 Tailwind 运行时（`src/editor/tailwind/runtime.ts`）：按需生成工具类写进 `<style data-tw>`，导出时原样快照为 `css/utilities.css`，不依赖外网 CDN
- 视觉：Flat Design + Teal 主色（`#0D9488`）+ Plus Jakarta Sans，窄屏 ≤1023px 单列堆叠
- 测试：Vitest（jsdom）

## 命令

```bash
npm install
npm run dev        # 本地开发
npm run build      # 构建
npm run typecheck  # 类型检查
npm test           # 单测
npm run frag:new -- <id>   # 生成片段目录骨架
```

## 目录

```
src/editor/
  model/        数据模型（Project / Page / Node / AssetMeta，§5.1）；id 规则与路径解析
  tailwind/     类名解析 + 运行时 CSS 生成（classGroups / palette / parseUtilityClass / runtime）
  render/       renderNode / renderDocument / 意图落地 / 覆盖类 CSS（§6.2）
  commands/     Patch 与统一应用器（撤销，§5.12）
  sanitize/     粘贴净化两套白名单（§5.5）
  validate/     校验码表（§6.1）
  export/       产物组装 + 最小 zip 写入（§5.9）
  fragments/    内置片段清单与模板引擎；`expand.ts` 把组件展开成普通节点树（§5.10）
  style/        CSS 原生属性 schema（`cssProps.ts`）与标签专有属性 schema（`attrsSchema.ts`），面板唯一来源
  motion/       入场动效：预设/触发/时长常量与导出用 MOTION_CSS / MOTION_JS（§5.2 / §6.5）
  dnd/          Pointer Events 拖拽与落点 / slot 规则（§5.6）
  storage/      IndexedDB 存档与工程 JSON 导入导出（§6.6）
  geometry/     几何指纹四档采集（§6.2）
  assets/       图片导入与 webp 转码（§6.4）
  styles/       base.css 常量、preflight、编辑器外壳样式
tests/          单测（含 12 组 XSS payload、slot 路径、JSON 往返）
```

## 当前进度

已实现：

- 数据模型与 id 规则；`Project`/`Page`/`ElementNode`/`TextNode` 契约
- 类名 token 解析：variants / utility / value / arbitrary，`rounded-t` 等方位族按最长匹配
- 意图落地分工：Tailwind 节点改写间距/gap/对齐/圆角类，颜色与背景落 `.wp-n-<id>` 覆盖类
- 渲染：同一 `renderNode()` 服务画布与导出；编辑模式带 `data-wp-id`（片段实例挂在模板根元素上），导出不带
- 命令与撤销：`Patch` + `PatchSnapshot`，支持 children 与 slot 两种容器；`undo(do(p))` 深比较相等
- 粘贴净化：12 组 XSS payload 全剥离；button → span/a 转换并计数；`target="_blank"` 补 rel
- 校验：E-ALT / E-DUPID / E-DUP-PATH / E-NAV-LINK（含锚点）/ E-FRAG-MISSING / E-FRAG-PARAM / W-FRAG-PARAM / E-PARSE / E-RENDER / E-SNAPSHOT / E-GEOMETRY / E-NODE-LIMIT / E-PROJECT-SIZE / E-CSS-BYTES / W-CSS-BYTES / W-EXT-SRC / W-NAV-LABEL / W-SLOT-EMPTY / W-TW-UNDEFINED / W-ASSET-TOTAL / W-IMG-NOSIZE
- 导出：`site.zip`（html + css/{base,fragments,utilities,site} + js/ + assets/ + report.json），固定时间戳保证两次导出字节一致；导出前自动跑一次几何指纹，>4px 直接阻断
- 导航：`Project.nav` 是唯一真源，`<nav data-wp-nav="inline|stack|drawer">` 占位由 `injectNav()` 填充；检查器可增删改两级导航项，顶部导航 / 页脚 / 移动抽屉一次改动三处同步
- 多页：画布上方页面标签，最多 3 页，可改标题与站内路径；`/` → `index.html`，其余按路径平铺导出
- 撤销栈覆盖三类改动：节点 patch、导航快照、页面快照
- Tailwind 运行时：22 族色板、间距/圆角/字号/字重/显示/弹性/网格/尺寸/边框/阴影/过渡/sr-only + sm|md|lg|xl|hover|focus 变体，按类名排序生成
- 片段模板引擎：`{{param.x}}` 与 `<slot name>`，根元素自动补 `wp-f-<id>-<hash8>` 作用域类
- 8 个内置片段：顶部导航、主视觉、特性卡片、图文区块、文本块、轮播、移动端抽屉、页脚（含 2 个 ≤2KB 脚本）
- 16 个基础组件：布局（容器 / 两栏 / 分隔线）、文字（标题 / 段落 / 小字说明）、按钮（主 / 次）、链接、图片、视频、表单（输入框 / 多行文本 / 下拉选择 / 复选框 / 单选组）；片段库按“基础组件（分类网格）/ 内置片段 / 自建片段”三段组织，搜索会连带收起空分类
- 拖拽：片段库 → 画布、Alt + 拖动排序、落到片段实例自动进 slot（组名 + maxItems 校验），落点有指示线
- 存档与导入导出：IndexedDB 防抖存档（失败降级内存模式并标状态）、`.wp.json` 导入前全量校验（版本/路径/节点数/大小）
- 图片：位图统一转 webp（长边 1920、不放大、q0.85）、SVG 原样、`alt` 待确认状态
- 几何指纹：375/768/1024/1280 四档 iframe 实测，坐标以页面根为原点，输出 ≤1px / 1–4px / >4px 三档
- 编辑器外壳：顶栏固定，左中右三栏各自独立滚动（`min-height:0` + `overscroll-behavior: contain`），页面本身不滚动；≤1023px 退回单列并交回页面滚动
- 节点操作：选中后画布右上角浮出 GrapesJS 式工具条 `↑ ✥ ⧉ ✕ ⋯`（选中父级 / 拖动排序 / 复制 / 删除 / 更多菜单）；工具条 fixed 定位、随滚动跟随并在顶部滚出时吸附到可视区顶边，“⋯” 菜单含上移、下移、选中父级、插入图片、删除；`Delete` / `Backspace` 同样删除选中节点（输入框、下拉、可编辑区内不触发）；插入或选中后画布只滚动自身把节点带进视野
- 拖拽落点：命中容器时按子元素中点算下标，可精确插到任意两个区块之间；命中段落/图片/按钮等叶子时按上半区/下半区插到其前/后；落点指示线画在真实插入位置
- 画布内链接与提交按钮只用于选中：点击 `<a>`、`<button>`、`input[type=submit]`、`label[for]` 会 `preventDefault`，不会真的跳转或提交（否则编辑状态会丢）
- 检查器：右侧分「页面设置 / 元素设置」两个页签——页面页签放页面标题、路径、删除本页与站点导航；元素页签放样式 / 标签属性 / 文本 / 快捷样式 / 动效 / 更多。选中对象变化时才自动切页签，手动切到页面设置后重绘不会被弹回；未选中节点时元素页签置灰。点画布空白（页根）视为未选中，直接回到页面设置
- 选中节点时标题旁仍是常驻「上移 / 下移 / 复制 / 删除」小图标（工具条滚出视口时的稳定入口）
- 编辑器外壳：三栏工作台 + 设计系统 token，含响应式、可见 focus、`prefers-reduced-motion`
- 自建片段：粘贴任意 Tailblocks 风格 HTML → 净化（脚本/style/iframe 剥离并计数）→ 单根校验 → `{{param.x}}` 自动登记为文本参数 → 存进 localStorage；片段库分“内置 / 自建”两组，被引用的片段禁止删除；参数输入实时预览画布
- **另存为片段（反向出口）**：选中任意节点 → 检查器“更多”或悬浮工具条 `⋯` 里的“另存为片段”，把当前节点连同整棵子树收进自建片段库。落地细节：覆盖类里的声明（意图 + 面板样式）回收成元素 `style` 属性，保证片段 HTML 自带样式；`wp-n-*` 覆盖类名与 `wp-f-*` 作用域类名会被剔除（它们在片段里没有对应 CSS）；`data-wp-nav` 保留成空占位，插入后仍由站点导航填充；`data-wp-id` 等编辑器私有属性全部抹掉；弹窗里可改名称与分组，并预览模板 HTML 与“元素数 / 带内联样式数”，支持“仅存入”与“存入并插入画布”
- 导出白名单按“内置 + 自建”全集判定，自建片段随站点一起导出
- 几何指纹覆盖全部页面：逐页把画布切到目标页测量后还原，导出前自动跑，任一页 >4px 都阻断
- 入场动效：5 预设（上浮淡入 / 淡入 / 轻微放大 / 从右滑入 / 从左滑入）× 3 触发（载入 / 滚动进入 / 悬停）+ 延迟 0–2000ms、时长 200–1200ms（均 50ms 步长）+ 3 种缓动 + “只播一次”；检查器面板写入 `ElementNode.anim`，只在导出时落 `data-wp-*` 属性，画布保持静态终态（指纹不受影响）
- 导出动效：页面里有动效节点才产出 `js/motion.js`（约 1.7KB，≤3KB），并在 `<head>` 同步注入脚本；脚本先给 `<html>` 加 `wp-motion`，初值只写在它之下——脚本缺失、被拦或 `prefers-reduced-motion: reduce` 时元素直接显示终态，没有“白屏等动画”风险
- 节点复制：检查器“结构”里一键复制子树（含片段参数、插槽内容、动效），副本重新分配全部 id 并紧跟原节点插入，可撤销
- **万物皆节点**：组件与片段插入时不再建“实例节点”，而是把模板（已填参数）渲染成 HTML 再解析成普通节点树——插入后每个元素都能单独选中、拖拽、改样式和属性；根节点只留 `sourceFragmentId` 作溯源，导出时据此收集片段脚本与样式
- **任意元素**：片段库底部“任意元素”段提供 `div/section/p/h2/a/img/button/input/ul/li/span` 快捷键与“任意标签名”输入框，插入的是空节点，不走任何预设
- **样式面板按 CSS 原生设计**：8 组约 75 个常用属性（布局 / 尺寸 / 间距 / 排版 / 背景 / 边框 / 效果 / 定位），属性名与取值就是 CSS 写法；`select` 只用于取值集合封闭的属性（`display`、`position` 等）；取值统一过 `CSS.supports` 校验，非法值标红且不写入；不在 schema 里的属性可手动添加（限 schema 内属性与 `--自定义属性`）
- **样式落地**：`inlineStyle` 与意图声明合并进 `.wp-page .wp-n-<id>` 覆盖类，不写元素 `style` 属性，从而恒定保持“覆盖类 > utilities > 片段样式”；画布由 `#wp-overrides` 注入同一份文本，与导出的 `css/site.css` 字节一致
- **继承**：按纯 CSS 继承实现——本级不设值就不产生声明，子级自然继承；面板对可继承属性（字号、字重、行高、字距、颜色、对齐等）在未设值时显示“继承 &lt;计算值&gt;”，行尾 `↺` 一键清空回到继承
- **标签属性面板**：按标签给 HTML 原生属性（a 的 href/target/rel、img 的 alt/loading、video 的 controls/poster、input/textarea/select/button/form 等），布尔属性用勾选框；未列出的属性（`aria-*`、`data-*`）可在“其他属性”里改或删，也可自由添加（拒绝 `on*`、`style`、`class`）
- **文本内容**：元素只有一个文本子节点时，检查器直接给文本框改字（文本节点不占画布 DOM，无法直接点选）
- 图片节点现在也带 `data-wp-id`，可直接点选改尺寸、圆角、`object-fit` 等，不必绕到父容器
- **旧数据迁移**：加载工程或导入 `.wp.json` 时，历史“片段实例”会被原地展开成普通节点（含已放入 slot 的子节点），视觉不变但从此可编辑；同时修复早期实现丢掉的 `data-wp-nav` 占位，导航仍由 `Project.nav` 单一驱动
- 检查器结构：`样式 · CSS`（分组折叠，有设置的组带圆点）/ `标签属性` / `文本内容` / `快捷样式`（间距、圆角、配色 token，折叠保留）/ 图片 / 动效 / 更多
- 校验去重：`W-TW-UNDEFINED` 同一类名只报一次，导出抽屉不再被同一告警刷屏

尚未实现 / 已知限制：

- 响应式显隐（设计 §5.2 的 `hidden?: Breakpoint[]` 与检查器面板）尚未实现；类名 token 编辑器（§2.3 逃生舱）尚未提供
- 样式面板只能表达“无修饰符”的声明：`hover:`、`md:`、`focus-visible:` 这类变体仍只能写在类名里（面板不提供伪类/媒体查询入口）；需要时可在“其他属性”之外用类名 token 编辑器补，或直接改工程 JSON
- 已展开的节点是普通节点，不再与片段模板联动——片段升级不会回写到已插入的内容；反向的“选中节点树另存为自建片段”已可用，但存下来的是**快照**：不抽参数（文本是死的）、不带插槽，原片段若将来有 `styleCss` 也不会随快照带过去
- 另存片段里的图片引用保留为 `assets/<file>`；同一工程内导出正常（导出会全量打包 `assets/`），跨工程导入该片段则图片可能缺失
- `report.json` 里的 `strippedScripts` 等净化计数仍是占位 0，未接真实统计
- 图片如为外链（`origin: 'url'`）不落 assets 字节，导出只留 URL 与 `W-EXT-SRC` 提醒，也不会在导出时把外链图 fetch 下来
- 自建片段不支持带 `<slot>`（粘贴进来的 slot 标签会被净化剥离），只能靠 `{{param.x}}` 参数
- 自建片段存在浏览器 localStorage，换机器不随 `.wp.json` 工程迁移；工程里引用了本机没有的自建片段会报 `E-FRAG-MISSING`
