# 门户页面拖拽组装工具 · 设计草案

| 项 | 内容 |
| --- | --- |
| 设计标识 | 2026-12-07-portal-page-builder |
| 对象类型 | technical |
| 版本 | v1（2026-12-07） |
| 状态 | draft |

> 每个判断要么给依据，要么标成显式假设（A1–A9，见概念简报 §8）。
> 本文所有路径均位于仓库 `D:\java\git\webpager` 根下；该仓库当前为空（仅 `.git`），下文的目录与文件均为待新建，不存在"复用现有实现"的前提。

## 1. 背景与目标

问题与目标沿用概念简报 §1、§2。本文额外固定三条判定口径，避免实现时各自解释：

1. **两条入口等权**：受控片段（`FragmentNode`）与粘贴 HTML（`ElementNode`）都能到达同一套编辑能力（选中、移动、改属性、挂动效、导出）。任何能力只在一条路径可用，视为设计缺陷。
2. **编辑与导出同源**：画布与导出包使用同一个渲染函数 `renderNode()`，只有 `mode: 'editor' | 'export'` 一个开关；两种模式产出的可见结构必须一致（成功判据要求 bounding box 偏差 ≤ 1px）。
3. **成品无运行时**：导出的 CSS 是静态文件，页面不加载 Tailwind 运行时；动效运行时 ≤ 3KB。

## 2. 范围与非目标

v1 覆盖：

| 域 | v1 做 | v1 不做 |
| --- | --- | --- |
| 页面 | 1–3 页，每页一个根容器 | 站点级路由生成、多语言、站点地图 XML |
| 入口 | 片段库拖入、Tailwind HTML 粘贴、工程 JSON 导入 | URL 抓取、Figma/Sketch 导入 |
| 节点编辑 | 文本、链接、图片、class 增删、间距/配色/圆角/对齐/显隐、复制、删除、拖动 | 富文本加粗斜体、表格单元格合并、SVG 路径编辑 |
| 动效 | 5 个入场所设 + 3 种触发 + 延迟/时长/缓动 | 时间轴、多段关键帧、滚动进度绑定 |
| 交互 | 内置交互片段 3 个：轮播、移动端抽屉、标签页 | 自定义 JS、表单提交、接口取数 |
| 资源 | 本地图片、URL 图片、导出时压缩与转 webp | 视频、字体子集化、图标库管理 |
| 导出 | 静态 zip（独立页 / 嵌入页两种模式）+ 自检报告 | 直连发布、CDN 上传、服务端渲染 |
| 协作 | 单机 + 工程 JSON 交换 | 多人实时协同、评论、审批流 |

非目标之外的一条硬边界：**不做"源码编辑器"**。粘贴进来的 HTML 只在结构化面板里改，不提供整段源码文本框；否则会出现"源码与节点树"两份真源。

## 3. 现状与约束

- 代码现状：仓库为空，无既有框架、无构建配置、无设计系统（依据：`git status` 无提交）。因此本设计的"与现有代码约定冲突"一项不适用，但需自建目录约定（§5.7）。
- 素材现状：团队存量素材是从 Tailblocks 一类站点复制的 Tailwind HTML 片段（依据：用户本轮说明）。这类片段特征：单一根元素、纯 utility class、常见 `sm:/md:/lg:` 前缀、常见任意值 `w-[42rem]`、图片多为外链、少数带 `<script>` 的导航/轮播逻辑。
- 浏览器约束：Chromium 最近两个版本 + Safari 17+（A1）。不用容器查询做布局核心，避免 Safari 早期版本差异。
- 性能约束：单页 ≤ 1000 节点（A5）；拖拽期间单帧脚本 ≤ 8ms（成功判据）。
- 团队约束：3 周、1 名前端 + 0.5 名设计（A2）。
- 版本约束：Tailwind 以 v3.4 语义为准（A7）。

## 4. 方案与备选

### 4.1 主方案：节点树真源 + 原生 DOM 投影 + 双路径导入

四层，自下而上：

1. **数据层**：`Project`（工程）→ `Page`（页面）→ `Node`（节点树）。节点树是唯一真源，任何编辑（拖拽、面板、粘贴、删除）都产生一条 `Command` 改树，`DOM` 只是树的投影。
2. **渲染层**：`renderNode(node, mode)` 把树渲染成 HTML 字符串；画布按"受影响子树"替换 `innerHTML`，不整页重渲染。Tailwind 类由画布内的 Tailwind 运行时编译成 CSS；受控片段由片段自带 CSS（作用域 class）提供样式。
3. **交互层**：指针拖拽（Pointer Events）、选中覆盖层（独立 overlay，用自绘 CSS，不用 Tailwind 类，避免污染导出快照）、属性面板（意图 → class 改写或内联样式）。
4. **导出层**：校验 → 渲染 → 在隐藏 iframe 中做一次"干净渲染"并抽取 CSS → 素材压缩 → 打包 zip + 自检报告。

为什么不用 DOM 直接当数据源：属性面板一旦直接写 DOM，导出结果就依赖运行时状态，撤销栈、快照、导出校验全部失去依据；这条在概念简报七镜头里已定性为硬约束。

### 4.2 双路径的统一方式

两条入口产出同一种 `ElementNode` 结构，区别只在"是否带片段元数据"：

| | 受控片段路径 | 粘贴路径 |
| --- | --- | --- |
| 来源 | `fragments/<id>/` 目录 | 剪贴板 `text/html` |
| 节点字段 | `fragment: {id, version}`，`props` 由 manifest 声明 | `fragment: null`，属性从 DOM 反推 |
| 样式来源 | 片段自带 `style.css`（作用域 class） | Tailwind utility class + 内联 `style` |
| 属性面板控件 | 由 manifest 的 `params` 生成（强类型） | 由元素类型反推（文本 / 图片 / 链接 / class / 样式） |
| 子节点落点 | manifest 声明的 `slots` | DOM 结构推断的容器（见 §5.6） |
| 缺失兜底 | `fallbackHtml` | 不适用（本身就是 HTML） |

### 4.3 备选方案与对比

| 维度 | 主方案（自建编辑器） | 备选 A：GrapesJS 二次开发 | 备选 B：Astro 模板 + 区块选择器 |
| --- | --- | --- | --- |
| 交付周期（3 周口径） | 紧但可控：拖拽与导出各约 5 人日 | 快：3–5 人日出原型 | 最快：3 人日出可用版 |
| 位置微调 | 任意容器任意下标 | 任意，但落点语义受平台模型约束 | 只能整段上下移动，不能进容器内部 |
| 导出可控性 | 完全可控，可做"无运行时"产物 | 需改平台导出器，Tailwind 静态化要自己补 | 完全可控（构建期完成） |
| 片段生态复用 | 高：粘贴即用 | 中：需转成平台组件 | 低：需人工搬进模板 |
| 长期维护 | 自有代码，约 6–8k 行 | 跟随上游大版本，升级风险外置 | 极低 |
| 结论 | **采用** | 若第 1 周技术验证发现拖拽/导出不可控，降级到备选 A | 保留为"只改顺序不改结构"的轻量出口 |

### 4.4 备选 A 的降级触发条件

第 1 周结束（5 人日）时若满足任一条，则切换到 GrapesJS：① 自研拖拽在 500 节点下无法稳定在 8ms/帧；② Tailwind 静态化在隐藏 iframe 方案下无法产出 ≤ 60KB 且无运行时依赖的 CSS；③ 受控片段与粘贴节点无法共用同一套属性面板（需要写两套，超出 3 周预算）。

## 5. 契约：接口与数据

### 5.1 工程与页面

```ts
type ISODate = string;           // "2026-12-07T10:00:00+08:00"
type NodeId = string;            // "n_" + 8 位 base36
type AssetId = string;           // "a_" + 8 位 base36

interface Project {
  schemaVersion: 1;
  id: string;                    // "p_" + 10 位 base36
  name: string;
  updatedAt: ISODate;
  theme: Theme;
  pages: Page[];                 // 1–3 个
  nav: NavItem[];                // 站点导航树，见 §5.8
  assets: AssetMeta[];
}

interface Theme {
  tokens: Record<string, string>;      // 键形如 "color.primary"，值 "#0f62fe"
  fontStack: string;                   // 默认系统字体栈
  containerMaxWidth: number;           // px，默认 1200
  tailwind: {                          // 片段里出现的自定义主题，等价 tailwind.config
    extend: { colors?: Record<string, string>; spacing?: Record<string, string>; borderRadius?: Record<string, string> };
  };
}

interface Page {
  id: string;
  title: string;                 // 写入 <title>
  path: string;                  // "/index.html"，必须唯一
  root: Node;                    // kind 恒为 "page"
}

interface AssetMeta {
  id: AssetId;
  fileName: string;              // 导出文件名，"hero.webp"
  mime: string;                  // "image/webp"
  width: number;
  height: number;
  bytes: number;
  origin: "local" | "url";       // url 表示尚未本地化，导出时按 §6.4 处理
  sourceUrl?: string;
  alt: string;                   // 导出前必须非空（校验码 E-ALT）
}
```

### 5.2 节点

```ts
type Node = PageNode | ElementNode;

interface NodeBase {
  id: NodeId;
  style: StyleIntent;            // 意图层，见 §5.4
  anim: AnimSpec | null;
  hidden: Breakpoint[];          // 在哪些断点隐藏：["sm","md"]，空数组表示不隐藏
}

interface PageNode extends NodeBase {
  kind: "page";
  children: Node[];
}

interface ElementNode extends NodeBase {
  kind: "element";
  tag: string;                   // 小写白名单标签，见 §5.5
  attrs: Record<string, string>; // 净化后的属性；"class" 单独存放
  classList: string[];           // Tailwind 与自定义类名，顺序即渲染顺序
  inlineStyle: Record<string, string>; // 非 Tailwind 节点的样式覆盖（kebab-case）
  fragment: FragmentRef | null;  // 受控片段实例时非空
  props: Record<string, string | number | boolean>; // 仅受控片段使用
  slots: Record<string, Node[]>; // 仅受控片段使用，键为 manifest 声明的 slot 名
  children: Node[];              // 普通元素使用
  text: string | null;           // 叶子文本节点内容；非空时 children 必须为空
  rawHtml: string | null;        // 未编辑子树的原始 HTML 快照，见 §5.3
}

interface FragmentRef {
  id: string;                    // "hero-banner"
  version: string;               // "1.0.0"，语义化版本
}

interface StyleIntent {
  paddingY?: SpacingToken;       // "none"|"xs"|"sm"|"md"|"lg"|"xl"，映射到 Tailwind 类或 px
  paddingX?: SpacingToken;
  marginY?: SpacingToken;
  gap?: SpacingToken;
  textAlign?: "left" | "center" | "right";
  background?: { type: "none" | "color" | "image"; value: string; assetId?: AssetId; overlayOpacity?: number };
  radius?: "none" | "sm" | "md" | "lg" | "full";
  shadow?: "none" | "sm" | "md" | "lg";
  maxWidth?: number;             // px，0 表示不限制
}

interface AnimSpec {
  preset: "fade-up" | "fade-in" | "scale-in" | "slide-left" | "none";
  trigger: "load" | "scroll" | "hover";
  delayMs: number;               // 0–2000，步长 50
  durationMs: number;            // 200–1200，步长 50
  easing: "ease-out" | "ease-in-out" | "linear";
  once: boolean;                 // scroll 触发时是否只播一次
}
```

`rawHtml` 的语义（关键）：粘贴或导入产生的子树，若用户尚未在其内部编辑，则该节点保留原始 HTML 字符串，`children` 为惰性值；一旦拖拽/属性面板/文本编辑触达该节点，`parseChildren()` 将 `rawHtml` 拆成 `children` 并把 `rawHtml` 置空。目的：避免"解析—再渲染"把原生 HTML 的注释、`<svg>`、`<picture>` 结构改坏；同时让 1000 节点的大粘贴只解析被碰到的分支。

### 5.3 渲染契约

```ts
type RenderMode = "editor" | "export";
function renderNode(node: Node, ctx: RenderContext): string;
interface RenderContext {
  mode: RenderMode;
  fragmentRegistry: FragmentRegistry;
  assetResolver: (assetId: AssetId) => string;   // editor: blob URL；export: "assets/xxx.webp"
  selectedNodeId?: NodeId;                       // 仅 editor 使用
}
```

规则：

1. `mode === "editor"` 时，每个节点根元素附加 `data-wp-node="<id>"`；`export` 时不附加任何 `data-wp-*`。
2. 选中态、拖拽态、插入线全部由 overlay 层与独立 CSS 绘制，**不写进 renderNode 输出**，避免污染导出快照（§4.1、§6.2）。
3. 文本节点渲染前经 `escapeHtml()`；受控片段的 `props` 中 `type: "richText"` 的参数经 `sanitizeRichText()`（§8）。
4. 受控片段渲染：`template.html` 用 `{{param}}` 插值（转义）、`{{{param}}}` 原样插入（仅允许 `richText` 类型）、`<slot name="x">` 替换为 `slots.x` 的渲染结果。模板必须只有一个根元素，否则加载时报告片段错误 `F-MULTIROOT`。
5. 同一节点重复渲染必须字节级一致（无随机 id、无时间戳），以保证导出 golden 测试可对比。

### 5.4 样式意图 → 具体样式

属性面板只暴露 `StyleIntent` 这一层，不直接暴露 CSS 属性。落地规则按节点类型分支：

| 节点类型 | padding / margin / gap | 圆角 / 阴影 / 对齐 | 背景 / 最大宽 |
| --- | --- | --- | --- |
| `ElementNode` 且 `classList` 中检测到 Tailwind 类 | 改写 utility 类（`p-4` → `p-6`），同族旧类被移除 | 同样改写 utility 类 | 背景：Tailwind 节点写 `inlineStyle`（`background-image` 需要 `url()`，类名表达不了资源） |
| `ElementNode` 非 Tailwind | 写 `inlineStyle.paddingTop` 等 | 写 `inlineStyle.borderRadius` 等 | 写 `inlineStyle` |
| `FragmentNode` | 写 `inlineStyle`（片段样式由片段 CSS 决定，不猜类名） | 同左 | 同左 |

Tailwind 类族映射表（`src/editor/tailwind/classGroups.ts`）至少覆盖：`p`/`px`/`py`/`m`/`mx`/`my`/`gap`/`rounded`/`shadow`/`text-{left,center,right}`/`bg-{color}`。每族一条正则，改写时先按族扫描移除旧类再追加新类；无法识别的类（如 `hover:p-4`、`md:p-8`）不参与改写，面板显示"该族存在断点变体，未覆盖"字样。

### 5.5 净化白名单

粘贴内容走 `sanitizeHtml(html)`，规则固定为表，不做可配置：

| 类别 | 允许 | 处理方式 |
| --- | --- | --- |
| 标签 | `div span section article header footer main nav aside h1–h6 p a img picture source ul ol li figure figcaption button blockquote table thead tbody tr td th svg path g circle rect line polyline text` | 表外标签整体剥离（保留其文本子节点），记入报告 |
| 属性 | `class style href src srcset alt title target rel width height role aria-* data-wp-slot` | 表外属性剥离；`on*` 一律剥离并单独计数 |
| URL scheme | `http https mailto tel / ./ ../ #` | 其余（`javascript:` `data:text/html` `vbscript:`）剥离该属性 |
| 脚本类 | `<script> <iframe> <object> <embed> <form> <input> <link> <meta>` | 删除并记入报告 |
| 内联样式 | `style` 属性保留，但剥离 `behavior`、`expression(`、`url(javascript:` | 其余原样保留 |

返回值：`{ html: string, removedTags: string[], removedAttrs: string[], removedScripts: number }`；`removedScripts > 0` 时编辑器的粘贴提示条展示"已剥离 N 处脚本"，并在导出报告里留记录。

### 5.6 落点规则（粘贴节点与拖拽节点共用）

一个节点可作为落点，当且仅当满足：

1. 它是 `PageNode`，或 `ElementNode` 且 `tag` 属于 `div section article main aside header footer nav figure`；
2. 它没有 `text`（即不是叶子文本节点）；
3. 受控片段节点：只接受 manifest 声明过的 slot 名，且被拖入节点的 `fragment.group` 在 `allowedGroups` 内（空数组视为不限）；非受控元素节点：接受任意节点。

插入下标计算：取落点元素的所有直接子节点（`children` 或 `slots[slotName]`）的 bounding rect，按容器主轴（`flex-direction` 为 `column` 或默认块流时用 Y 轴，`row` 时用 X 轴，`grid` 时先按行再按列）取指针位置最近的间隙。主轴判定只读 `getComputedStyle` 的 `display`/`flex-direction`/`grid-template-columns`，不解析任意 CSS。

### 5.7 目录约定

```
src/
  model/            # Project/Node 类型、schemaVersion 迁移、校验器
  render/           # renderNode、片段模板插值、转义
  editor/           # 画布、拖拽、overlay、属性面板、命令与撤销
    tailwind/       # 类族映射、运行时装载、导出 CSS 抽取
  import/           # paste 净化、HTML 解析、片段加载
  export/           # 导出流水线、素材压缩、zip、自检报告
fragments/<id>/     # fragment.json + template.html + style.css + thumb.png
tests/              # 单元、集成（Playwright）、golden
```

### 5.8 导航模型

```ts
interface NavItem {
  id: string;
  label: string;
  href: string;              // 站内用页 path 或 "#anchor"，站外用完整 URL
  children: NavItem[];       // 最多 2 层
}
```

三处消费：`fragments/site-header/`（桌面横向 + 移动端抽屉）、`fragments/mobile-drawer/`（内置交互片段）、`fragments/site-footer/`（站点地图）。渲染时把 `nav` 作为片段的内置参数 `nav` 注入，不要求用户手工填三遍。校验：`href` 以 `/` 开头时，必须命中某个 `Page.path` 或页面内存在的 `id`（校验码 E-NAV-LINK）。

### 5.9 命令与撤销

```ts
interface Command {
  id: string;
  label: string;                 // "移动卡片到第二栏"，用于撤销提示
  apply(p: Project): Project;    // 纯函数，返回新工程（结构共享）
  revert(p: Project): Project;
  mergeKey?: string;             // 如 "text:n_ab12:title"，用于合并连续输入
  timestamp: number;
}
```

- 栈上限 100 条；文本输入按 `mergeKey` 在 600ms 窗口内合并为一条。
- 拖拽只产生一条 `move` 命令（`pointerup` 时入栈），拖动过程中的预览不改树。
- 撤销/重做后重渲染受影响子树，选择态若指向已删除节点则退回其父节点。

### 5.10 导出接口与产物

```ts
interface ExportOptions {
  mode: "standalone" | "embed";   // standalone 注入 Tailwind preflight；embed 不注入 reset
  cssStrategy: "snapshot" | "source"; // snapshot=抽取运行时 CSS；source=输出源码 + 构建脚本
  imageWidths: number[];          // 默认 [800, 1600]
  includeReport: boolean;         // 默认 true
}
function exportProject(p: Project, opts: ExportOptions): Promise<Blob>; // zip
```

产物结构：

```
site.zip
├─ index.html
├─ about.html
├─ assets/                 # 图片，按 §6.4 压缩
├─ css/
│  ├─ base.css             # standalone：preflight + 主题 token；embed：仅 token
│  ├─ fragments.css        # 受控片段样式，按 scopeClass 去重
│  └─ site.css             # 节点级覆盖（内联样式已被提升为类，见 §6.2）
├─ js/
│  ├─ motion.js            # 动效运行时 ≤ 3KB
│  └─ interactions.js      # 轮播/抽屉/标签页，按需引入
├─ report.json             # 自检报告（不参与部署）
└─ build.md                # cssStrategy=source 时附构建命令
```

## 6. 失败与一致性

### 6.1 校验器（导出前阻塞项）

| 码 | 条件 | 级别 | 处理 |
| --- | --- | --- | --- |
| E-ALT | 任一 `img` 的 `alt` 为空字符串 | Blocker | 阻断导出，定位到节点 |
| E-DUPID | 导出 HTML 中出现重复 `id` | Blocker | 阻断，列出重复值 |
| E-NAV-LINK | 站内导航/按钮 `href` 指向不存在的 path 或 anchor | Blocker | 阻断 |
| E-FRAG-MISSING | `FragmentRef` 在注册表中不存在 | Blocker | 阻断，提示重新导入片段或替换节点 |
| E-RENDER | `renderNode` 抛错 | Blocker | 阻断，错误面板给节点路径与堆栈 |
| E-TW-TIMEOUT | 隐藏 iframe 内 CSS 抽取超时（> 3s）或产出为空 | Blocker | 阻断，建议改 `cssStrategy: "source"` |
| W-BIG-IMG | 单图导出后 > 300KB | Warning | 提示，允许导出 |
| W-EXT-SRC | 图片仍为外链（CORS 阻止本地化） | Warning | 提示，导出保留外链并写 `referrerpolicy="no-referrer"` |
| W-SCRIPT | 粘贴时剥离过脚本 | Info | 报告留痕 |

### 6.2 导出 CSS 静态化（关键路径）

1. 在隐藏 iframe（`sandbox="allow-same-origin"`，不执行脚本）中写入导出模式 HTML 与 Tailwind 运行时；
2. 等运行时完成一次编译（`requestAnimationFrame` × 2 + 轮询目标 `<style data-tw>` 出现，上限 3s）；
3. 读取该 `<style>` 的 `cssRules`，序列化为文本；
4. 与 `fragments.css`、`base.css` 合并，用 Lightning CSS（WASM）压缩；
5. 节点级 `inlineStyle` 与 `StyleIntent` 落地结果统一改写为 `.wp-n-<id>` 类，写进 `site.css`，避免导出 HTML 里堆内联样式（代价：类名基于节点 id，节点 id 不复用，文件会略微冗余）。

为什么用"干净 iframe"而不是抓画布当前样式：画布 DOM 带有 overlay、选中描边、拖拽幽灵节点，直接抓取会把编辑器类写进产物；同时画布可能加载了未被最终页面使用的类（例如删除节点后残留）。

### 6.3 Tailwind 运行时不可用

画布启动时探测运行时是否成功产出样式（向探测元素写入 `p-4` 后读 computed `padding`）。失败时进入**受限模式**：画布给无样式区块加灰底提示，属性面板的类名编辑禁用，导出强制 `cssStrategy: "source"` 并在报告里写明"本次未生成静态 CSS，需在 CI 执行 `npm run build:css`"。不静默降级。

### 6.4 图片处理

- 本地导入：读 `naturalWidth/Height`；单文件 > 5MB 或边长 > 4096 时用 `OffscreenCanvas` 缩放至长边 2560、质量 0.85 转 webp；> 20MB 直接拒绝并提示。
- URL 图片：编辑期直接用原 URL（不代理，避免依赖第三方）；导出时尝试 `fetch` 转 blob，失败则保留外链并给 W-EXT-SRC。
- 导出：按 `imageWidths` 生成 `-800.webp`、`-1600.webp` 两档并写 `srcset`，同时写 `width`/`height` 防 CLS。
- alt：`AssetMeta.alt` 为空即 E-ALT，阻断导出；粘贴来的 `<img>` 若无 alt，属性面板该字段标红。

### 6.5 存储失败

IndexedDB 写入异常（配额超限、隐私模式）时：切到内存模式，顶部常驻红条"未保存"，并提供"立即导出工程 JSON"按钮；此后每 30s 重试一次持久化。不静默吞掉失败。

### 6.6 一致性边界

- 树与画布：任一命令执行后，仅重渲染受影响子树；若检测到 `data-wp-node` 数量与树节点数不一致，触发整页重渲染并记一条 `RENDER-DRIFT` 日志。
- 快照与工程：快照存整份 Project JSON 的深拷贝，不做增量，保证可解释。

## 7. 可观测性

- 日志：环形缓冲 500 条，字段 `{ts, level, event, nodeId?, detail}`；导出 JSON 供排查（`window.__wp.dumpLog()`）。
- 错误面板：渲染异常、片段加载失败、粘贴净化结果、存储失败四类，均可在界面查看，不只写 console。
- 性能：拖拽期间用 `PerformanceObserver` 记录每帧脚本耗时，直方图写日志；超过 8ms 的帧计一次 `FRAME-BUDGET` 事件，供调优。
- 导出报告 `report.json`：`{ generatedAt, pages: [...], validations: [...], assets: [...], cssBytes, jsBytes, strippedScripts }`。
- 回滚：工程快照（最近 20 个，含时间与备注）可在"版本历史"面板恢复；导出的 zip 由使用方自行归档，工具不负责。

## 8. 安全与权限

- 粘贴净化按 §5.5 表执行，白名单外标签/属性一律剥离，`javascript:` 类 URL 直接删除属性。
- 富文本参数（受控片段 `richText`）只允许 `strong em b i a br ul ol li`，`a` 的 `href` 再过一次 scheme 白名单。
- 受控片段只从本地 `fragments/` 目录加载 `fragment.json`，不从网络拉取（A6）；片段模板按字符串插值渲染，不使用 `eval`/`new Function`。
- 画布 iframe（仅导出静态化时使用）设 `sandbox="allow-same-origin"`，不启用脚本。
- 导出页面：外链自动补 `rel="noopener noreferrer"`；`target="_blank"` 保留但强制补 `rel`。
- 素材不出本机：不做上传，不做第三方图片代理。

## 9. 迁移、回滚与兼容

### 9.1 工程 schema 迁移

`src/model/migrations.ts` 维护 `{ 1: (p) => p }` 形式的迁移注册表，加载时从 `project.schemaVersion` 逐级升到当前版本；迁移只做字段补齐与重命名，不猜业务语义。迁移失败时拒绝打开并给出可下载的原始 JSON（不覆盖原数据）。

### 9.2 片段版本

节点 `fragment.version` 采用语义化版本；`1.x` 内 props 键不可删、不可改类型，只能新增可选键。加载工程时若片段 `major` 不一致：渲染 `Node.rawHtml` 兜底（若为空则渲染占位块），并提示"片段版本不匹配"，导出按 E-FRAG-MISSING 阻断。

### 9.3 Tailwind 版本升级

`A7` 以 v3.4 为准。若后续升 v4，需提供类名映射表（至少 `shadow-sm→shadow-xs`、`shadow→shadow-sm`、`bg-opacity-*/text-opacity-*` → 斜杠透明度、`flex-shrink-*→shrink-*`），并在导入时按映射改写 `classList`；映射表作为 `src/import/tw-mapping.ts` 单一来源，画布与导出共用。

### 9.4 回滚

- 工程级：快照恢复（§6.6）。
- 导出物级：每次导出 zip 内含 `report.json` 与 `build.md`，记录工程 `updatedAt` 与 schemaVersion，便于回溯是哪个工程版本产出的。
- 版本级：工具自身不做 schema 降级；旧版工具打开新工程时报"工程版本高于当前工具"，提供原始 JSON 下载。

## 10. 测试计划

| 风险 | 测试 | 工具与用例 |
| --- | --- | --- |
| 粘贴内容带脚本/XSS | 单元 | `sanitizeHtml` 对 12 组 payload（`<script>`、`onerror=`、`javascript:` href、SVG `<script>`、`<iframe srcdoc>`）断言剥离结果 |
| 渲染往返丢真 | 单元 + golden | 取 5 个真实 tailblocks 片段，断言 `renderNode(parse(html))` 与原文在归一化空白后结构等价 |
| 拖拽语义 | 集成 | Playwright 6 例：跨栏移动、拒绝非法 slot、Esc 取消、边缘自动滚动、键盘移动、刷新后位置保持 |
| 段落式编辑不丢焦点 | 集成 | 双击文本 → 连续输入 20 字 → 断言树内 `text` 与画布一致、撤销一条回到原文 |
| 导出 CSS 静态化 | golden | 3 个页面快照，断言 `site.css` 体积与无 `cdn.tailwindcss.com` 引用；同输入两次导出字节级一致（时间戳除外） |
| 性能 | 基准脚本 | `tests/perf/` 生成 1000 节点页面，拖拽 10 秒，采集 `FRAME-BUDGET`，断言 P95 帧脚本 ≤ 8ms |
| 无障碍与链接 | 集成 | 导出包跑 axe-core（0 critical）与内部链接检查（0 断链） |
| 存储失败 | 集成 | 用 Playwright 打桩 IDB 抛 `QuotaExceededError`，断言红条出现且可导出 JSON |

## 11. 风险与未决项

| # | 风险 / 未决 | 影响 | 处置 |
| --- | --- | --- | --- |
| U1 | Q2 交付形态未定（独立 SPA 还是嵌入 Java 后台） | 若需嵌入，需补鉴权与发布接口，约 +3 人日 | 按 A9 先做独立 SPA；接口留 `onExportArchive(blob)` 回调 |
| U2 | 浏览器端 Tailwind 运行时（A8）能否稳定产出可抽取 CSS | 决定画布是否所见即所得 | 第 1 周 1 天技术验证，比较"浏览器运行时 + 干净 iframe 抽取"与"twind 类运行时 + 样式提取" |
| U3 | 任意 Tailwind 类导致导出 CSS 膨胀 | 可能超过 60KB 目标 | 导出前统计未使用的类并剔除；超过 80KB 时提示改用 `cssStrategy: "source"` |
| U4 | 第三方图片 CORS 无法本地化 | 产物依赖外链，可能失效 | W-EXT-SRC 提示 + 提供"批量本地化"按钮，失败保留外链 |
| U5 | 粘贴片段含自定义 theme 颜色（如 `bg-brand-500`） | 画布与导出都无色 | 工程级 `theme.tailwind.extend` 编辑器，缺失时校验给 W-TW-UNDEFINED（列为 Warning，不阻断） |
| U6 | A3 不成立：现有页面无法按片段拆解 | 工具只能用于新建页面 | 第 2 周取 1 个真实页面做拆解试验，结论写回简报 |
| U7 | Safari 17 粘贴的 `text/html` 结构差异 | 粘贴路径在 Safari 上退化 | 集成测试覆盖 Safari；差异时以纯文本降级并提示 |

## 12. 决策记录

| 决策 | 理由 | 代价 | 依据 / 假设 |
| --- | --- | --- | --- |
| 节点树 JSON 为唯一真源，DOM 为投影 | 面板直接改 DOM 会让导出、撤销、校验全部失去依据 | 每次编辑要重渲染子树，需处理焦点与滚动保持 | 七镜头"长期技术债" |
| 支持粘贴任意 Tailwind HTML（ElementNode） | 团队主素材来自 tailblocks 一类站点，契约化会挡掉主路径 | 净化与往返保真成本上升，需黄金测试 | 用户本轮说明；A7 |
| 未编辑子树保留 `rawHtml` 惰性解析 | 往返解析会改坏 SVG/注释/空白，且大粘贴只解析被碰到的分支更快 | 树与 DOM 可能短暂不一致，需 `parseChildren` 边界清晰 | 成功判据 60fps；§5.2 |
| 画布内跑 Tailwind 运行时，导出做干净 iframe 抽取 | 只有真运行时才能让任意类名与任意值所见即所得；导出必须无运行时 | 画布首屏多 300–500KB；抽取有 3s 超时风险 | A8；§6.2 |
| 导出提供 standalone / embed 两种模式 | 门户已有全局 CSS，注入 preflight 会改坏现有页面 | 两套基础 CSS 需分别测试 | 七镜头"迁移与兼容"；A3 |
| 样式编辑走"意图层"而非直接编辑 CSS | 面板要 3 次点击内到达，且要同时适配 Tailwind 类与内联样式 | 表达能力受限，复杂样式需逃生舱 | 成功判据点击次数；§5.4 |
| 动效只做预设 + 参数，不做时间轴 | 时间轴编辑器约多 1/4 工作量，且与 3 周周期冲突 | 复杂动效需后续扩展 | A2；七镜头"对立面" |
| 拖拽用 Pointer Events 自研，不用 HTML5 DnD | HTML5 DnD 无法控制拖拽图像与逐帧命中测试，无法做插入线 | 需自己实现自动滚动、阈值、取消逻辑 | §4.1；六条铁律之外无外部依据，属工程判断 |
| 导出把内联样式提升为 `.wp-n-<id>` 类 | 内联样式难压缩、难覆盖，且会让 HTML 体积膨胀 | 节点 id 不复用导致类名冗余 | §6.2 |
| v1 只做 3 页 | 多页站点管理（路由、站点地图、跨页链接）与 3 周周期冲突 | 超过 3 页需分期 | A2 |
| 保留 GrapesJS 作为降级备选 | 若自研拖拽或 CSS 静态化在第 1 周验证失败，3 周内无法交付 | 降级后导出规范受平台约束 | §4.3、§4.4 |
