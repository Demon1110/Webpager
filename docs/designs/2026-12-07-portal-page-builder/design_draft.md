# 门户页面拖拽组装工具 · 设计草案

| 项 | 内容 |
| --- | --- |
| 设计标识 | 2026-12-07-portal-page-builder |
| 对象类型 | technical |
| 版本 | v2（2026-12-07，据 voided-round-01 的 94 条 finding 重写） |
| 状态 | draft |
| 依据 | 本文自包含；口径来源见 `concepts_brief.md`（概念简报，与本文件同目录，已纳入评审白名单） |

> 仓库 `D:\java\git\webpager` 当前为空仓（仅 `.git`，无提交）。下文的源码路径均为待新建，不存在"复用现有实现"的前提。
> 每个判断要么有依据（章节、数据、规范），要么标为显式假设 A1–A9（§13）。本文不出现"适当/合理/尽快/视情况"这类无法执行的词。

## 1. 背景与目标

### 1.1 问题

门户站点运营和前端同学每改一次首页版式（换 banner、调栏位顺序、加一个活动入口），都要在前端工程里改模板、提 PR、走构建发布，单个版式调整从提出到上线按天计；运营无法自己在半小时内试出三种版式，前端不断被版式类需求打断。团队手里已有的素材是从 Tailblocks 一类站点复制的 Tailwind HTML 片段，散落在文档与聊天记录里，不能直接变成页面。

**目标用户界定（避免设想的操作者与能力错配）**：v1 的操盘手是"懂 Tailwind 基本概念、能辨认 `md:` 与 `p-4` 的前端或半技术运营"，不是完全不懂 CSS 的纯内容运营。类名 token 编辑器、断点独立覆盖、片段参数这些能力都以此为前提；成功判据 1 的计时主体同样是这类人。纯内容运营的路径是"用现成片段 + 只改文本与图片"，面板对这类节点默认收起类名区。

### 1.2 三条判定口径

1. **面板控件同构**：受控片段与粘贴 HTML 两条入口，选中节点后可见的属性控件集合必须相同（文本、链接、图片、类名、间距、配色〔背景色 + 文本色〕、圆角、对齐、显隐、动效）。落地方式允许不同：Tailwind 节点改写 utility 类，非 Tailwind 节点与片段节点写覆盖类。控件缺一项才算设计缺陷。
2. **编辑与导出同源**：画布与导出包调用同一个 `renderNode()`，只有 `mode: 'editor' | 'export'` 一个开关；样式落地按 §5.4 的分工表——间距/gap/对齐/圆角在 Tailwind 节点上改写 utility 类，其余（含全部颜色、背景、片段节点、非 Tailwind 元素）落 `.wp-page .wp-n-<id>` 覆盖类，两侧用同一份 CSS 文本。几何一致性按 §6.2 的指纹口径验收。
3. **成品无 Tailwind 运行时**：导出页面不加载任何 Tailwind 脚本或 CDN；CSS 在导出时静态化（§6.2）。动效运行时 ≤3KB，交互脚本按片段拆包（§5.9）。

## 2. 范围与非目标

### 2.1 范围（必须有 / 可后置）

| 域 | 必须有 | 可后置（超期时先砍） |
| --- | --- | --- |
| 页面 | 1–3 页；每页一个根容器 | 站点级路由 / 多语言 |
| 入口 | 片段库拖入、Tailwind HTML 粘贴、工程 JSON 导入 | URL 抓取、设计稿导入 |
| 节点编辑 | 文本、链接、图片、类名 token、间距、配色、圆角、对齐、显隐、复制、删除、拖动 | 富文本加粗斜体、表格合并、SVG 路径编辑 |
| 动效 | 5 个入场预设 × 3 种触发 × 延迟/时长/缓动 | 时间轴、滚动进度绑定 |
| 交互片段 | 轮播、移动端抽屉 | 标签页、下拉菜单 |
| 资源 | 本地图片、URL 图片、导出单档 webp | 多档 srcset、视频、字体子集化 |
| 导出 | 静态站点 zip（1–3 页）+ 自检报告；单页形态即"一个 HTML 的静态站点"，产物本身不含前端路由（编辑器是 SPA，产物不是） | 直连发布、CDN 上传、嵌入既有站点（v2） |
| 协作 | 单机 + 工程 JSON 交换 | 多人协同、评论、审批 |

可后置项全部砍掉后，工具仍能完成"粘贴片段 → 排版 → 加一张图 → 导出可部署页面"的主链路。

### 2.2 非目标

- 不做 CMS：不做内容审核、定时发布、多语言语料、站点地图 XML。
- 不做多人实时协同与账号权限体系：v1 是单机编辑会话。
- 不做"输入 URL 自动抓取整页"：只处理复制粘贴的片段与本地文件。
- 不执行粘贴内容里的脚本：`<script>`、`<iframe>`、`<object>`、`<embed>`、`<form>`、`<input>` 一律剥离并报告；需要交互的区块用内置交互片段。
- 不做通用设计工具：不做 Figma 级矢量编辑，不做多断点自由布局设计器，断点固定为 Tailwind 的 sm/md/lg/xl。
- 不做任意框架组件的在线编译（无 React/Vue 单文件组件运行时）。

### 2.3 一条硬边界与其逃生舱

不做"整段 HTML 源码编辑器"（否则出现源码与节点树两份真源）。逃生舱是**类名 token 编辑器**：面板里逐 token 增删 class、即时重渲染、按 `parseUtilityClass()` 规则校验、自动清理空 token。它只编辑 `classList`，不接受标签、属性与嵌套，因此不构成源码编辑器，也不会把 Tailwind 表达力封顶在预设类族上。

## 3. 现状与约束

| 项 | 内容 | 依据 |
| --- | --- | --- |
| 代码 | 空仓，无框架、无构建配置、无设计系统 | `git log` 无提交 |
| 素材 | 从 Tailblocks 一类站点复制的 Tailwind HTML：单一根元素、纯 utility class、常见 `sm:/md:/lg:` 前缀与任意值 `w-[42rem]`、图片多为外链、少数带脚本 | 用户 2026-12-07 说明 |
| 浏览器 | Chromium 最近两个大版本 + Safari 17+ | A1 |
| 节点规模 | 单页 ≤1000 节点；工程 ≤5MB；素材总量 ≤200MB | A5 |
| 性能 | 拖拽：逐帧 ≤16ms 且单帧脚本 P95 ≤8ms；编辑样式生效：1000 节点、单次改动到 computed style 变化 ≤100ms，连续 20 次改动 P95 ≤100ms | §10 基准脚本 |
| 人力 | 3 周，1 名前端 + 0.5 名设计 | A2 |
| Tailwind 版本 | 以 v3.4 类名与语义为准；运行时为本地打包的 v3.4 浏览器构建，不使用 CDN | A7；运行时可用性见 A8 |
| 技术栈 | Vite 5 + TypeScript 5（ES2022），无 UI 框架、无组件库、无路由库；状态用自建 reducer + patch 栈 | A2、§5.12 |

## 4. 方案与备选

### 4.1 主方案：单文档编辑器 + 节点树真源 + 导出快照

自下而上四层：

1. **数据层**：`Project` → `Page` → `Node` 树，树是唯一真源。所有编辑产生 `Command`（节点级 patch，§5.12），DOM 只是树的投影。
2. **渲染层**：`renderNode(node, mode)` 产出 HTML 字符串，`renderDocument(page, mode)` 组装整页（head + body）。画布只替换受影响子树。
3. **样式层**：Tailwind v3.4 运行时在**画布所在文档**内运行（**启用 preflight**，与导出产物同一份，保证几何可比），监听画布 DOM 变化并注入 `<style data-tw>`；节点级意图按 §5.4 分工落地——Tailwind 节点改写 utility 类，颜色等无对应类的字段写成 `.wp-page .wp-n-<id>` 覆盖类，注入 `<style id="wp-overrides">`，与导出时写入 `css/site.css` 的内容是同一份规则文本。编辑器自己的 UI（面板、工具条、菜单）全部挂在 `#wp-ui` 的 Shadow DOM 内，与 Tailwind 扫描范围物理隔离，保证导出 CSS 里不会混入编辑器样式（验收见 §10）。
4. **导出层**：校验最终 HTML → 快照 `<style data-tw>` 的规则 → 合并 base/tokens/fragments/overrides → 压缩 → 打包 zip + 自检报告。

为什么不用隐藏 iframe 做"干净渲染"（v1 的做法）：iframe 要么禁脚本导致运行时无法执行，要么放开脚本后与画布形成两套渲染环境，多一次编译就多一次偏差来源。单文档方案下，画布 DOM 里不含编辑器 UI（Shadow DOM 隔离），快照出来的 CSS 天然只含页面用到的类。

### 4.2 双路径如何统一

两条入口产出同一结构，区别只在是否带片段元数据：

| 维度 | 受控片段路径 | 粘贴路径 |
| --- | --- | --- |
| 来源 | `fragments/<id>/` 目录（§5.7） | 剪贴板 `text/html`（§5.11） |
| 节点字段 | `fragment: {id}` + `props` + `slots` | `fragment: null`，属性与子节点从 DOM 反推 |
| 样式来源 | 片段自带样式，作用域 class（§5.10） | Tailwind utility class + 内联样式（内联声明并入覆盖类，不写元素 `style`）；意图落地按 §5.4 分工，颜色与背景一律落覆盖类 |
| 面板控件 | manifest `params` 生成 | 元素类型反推 |
| 产物同构性 | 意图落成覆盖类 | 间距/圆角/对齐改写 utility 类；背景色与文本色落覆盖类 |

"产物同构性"一行说明两条路径在同一意图上产物不同，这是允许的（§1.2 只要求控件集合相同）；§10 的 golden 用例只对同一路径内的产物做字节级比较，跨路径只比较渲染后的 computed style。

内置片段与粘贴路径的分工（防止内置库无限膨胀）：内置只做两类——① 需要 JS 交互、粘贴进来必然失效的（轮播、移动端抽屉）；② 全站复用且需要跨页一致改动的骨架（site-header、site-footer）。其余视觉区块（hero、卡片组、图文、文本块）内置版只是"零成本起点"，用户完全可以用粘贴片段替代；因此内置清单固定 8 个，不随后续需求增补，新需求优先走粘贴路径或自建片段。

"自建片段"的产出方式：v1 没有界面化的"把选区存成片段"功能，自建片段由开发者在 `fragments/<id>/` 目录下写 `fragment.json` + 模板 + 样式，构建期打包进片段库（脚手架 `npm run frag:new -- <id>` 生成目录骨架）。工具内只有"拖入片段库里的片段"这一种消费方式；冻结这一条是为了避免"半成品片段"进库，见 §4.5。

### 4.3 备选方案对比

| 维度 | 主方案（自建） | 备选 A：GrapesJS 二次开发 | 备选 B：Astro 模板 + 区块选择器 |
| --- | --- | --- | --- |
| 3 周内交付 | 紧但可控 | 快，3–5 人日出原型 | 最快，3 人日 |
| 位置微调 | 任意容器任意下标 | 任意，落点语义受平台模型约束 | 只能整段上下移动 |
| 导出可控性 | 完全可控，产物无运行时 | 快照机制能解决 CSS，但 GrapesJS 的组件树无法直接导出"与平台无关的节点树 + 原始 class/属性"，仍需自建序列化层 | 完全可控（构建期完成） |
| 片段生态复用 | 高：粘贴即用 | 中：需转成平台组件 | 低：需人工搬进模板 |
| 长期维护 | 自有代码约 6–8k 行 | 跟随上游大版本 | 极低 |
| 结论 | 采用 | 切备选 A 的先决条件是第 2 天先花 1 天做"数据模型可导出性"验证（能否拿到原始 class 与嵌套），第 3 天最小切片失败即切 | 保留为轻量出口 |

备选 C（最小可行退路，记录但不采用）：**块级拼装**——以片段为最小移动与编辑单位，只做块间排序、块级间距/配色/背景与块级图片替换，块内部不展开编辑。它能砍掉 §5.6 的节点级落点、`TextNode` 与混合编辑、类名 token 编辑器，代价是成功判据 5 要放宽成块级口径、往返保真面缩小到块级。若第 1 周节点级交互做不到 500 节点流畅，就退到 C（这条退路比换 GrapesJS 改动小）。

### 4.4 降级判定（第 3 天，最小切片）

第 3 天收工时用"1 页 + 500 节点 + 3 个真实 tailblocks 片段 + 一次完整导出"跑通最小切片，任一条不满足则当天切备选 A，留 2 天余量：

1. 拖拽在 500 节点下满足 §3 的性能口径；
2. 导出产物不含 Tailwind 运行时，CSS ≤60KB，画布与导出的几何指纹偏差 ≤4px（§6.2 的三档里取中档作为第 3 天的临时口径，正式阻断线同为 4px）；
3. 受控片段与粘贴节点共用同一套属性面板（面板代码只有一份）。

### 4.5 按成功判据反推的裁剪顺序

死线压到 2 周时的功能裁剪顺序（自上而下砍，砍到哪一行就交付到哪一行为止）：

1. 先砍：内置片段从 8 个减到 6 个（删 `image-text`、`text-block`，用途由粘贴路径覆盖）；导航三处联动之外的高级项（多页 >2 页）、动效参数化的 5 预设 × 3 触发（留 2 预设 × load/scroll）；
2. 再砍：工程 JSON 导入（只保留自动存档恢复）；
3. 再砍：多页站点（只留单页）、图片外链本地化（一律保留外链 + `no-referrer`）；
4. 仍不够则退备选 C（块级拼装，§4.3）。

对应判据变化：砍到第 1 行时判据 1 的"导航由菜单树生成"仍成立（导航数据保留）；砍到第 3 行时判据 1 只对单页成立，需在交付说明里改写。

## 5. 契约：接口与数据

### 5.1 工程、页面、素材

```ts
type ISODate = string;            // "2026-12-07T10:00:00+08:00"
type NodeId = string;             // "n_" + 8 位 base36
type AssetId = string;            // "a_" + 8 位 base36
type Breakpoint = "sm" | "md" | "lg" | "xl";

interface Project {
  schemaVersion: 1;
  id: string;                     // "p_" + 10 位 base36
  name: string;                   // 1–40 字
  updatedAt: ISODate;
  pages: Page[];                  // 1–3 个
  nav: NavItem[];                 // §5.8
  assets: AssetMeta[];
}

interface Page {
  id: string;
  title: string;                  // 1–60 字，写入 <title>
  path: string;                   // 站根相对规范路径："/" 或 "/about.html"；唯一（E-DUP-PATH）
  meta: PageMeta;
  root: PageNode;
}

interface PageMeta {
  description: string;            // ≤160 字，留空则导出不写 <meta name="description">
}
// <html lang> 固定写 "zh-CN"：v1 站点语言固定中文，多语言属后置能力，页面设置面板不提供语言项。

// 录入入口：页面下拉菜单 →「页面设置」面板（标题、描述两项）；描述留空时导出不写 <meta name="description">。
interface AssetMeta {
  id: AssetId;
  fileName: string;               // 导出文件名，"hero.webp"
  mime: "image/webp" | "image/svg+xml" | "application/octet-stream";
  // 记的是**产物** mime：本地图片（png/jpeg/gif/avif）落盘统一转 webp；svg 原样保留；
  // 外链本地化失败时该资产**不落盘**（只在产物里留 URL），此时 mime 记 application/octet-stream 表示"无产物文件"，
  // 不写 width/height（给 W-IMG-NOSIZE），导出也不生成 .bin 文件、不参与 assets/ 体积统计。
  // 消费点有三处：① 决定落盘文件的扩展名（.webp/.svg；octet-stream 不落盘）；② 决定是否走 §5.5 的 SVG 剥离链路（image/svg+xml 才走）；
  // ③ 属性面板按 mime 决定是否展示"尺寸/裁剪"控件（.bin 时不展示）。
  width: number;                  // 仅 origin="url" 量取失败时为 0（W-IMG-NOSIZE），其余必填 >0
  height: number;
  bytes: number;                  // 落盘（或量取）完成后写入，写入时必 >0
  origin: "local" | "url" | "inline"; // inline = 来自 data:image/*；落盘后产物形态与 local 相同，origin 仅记录来源（体积统计与导出按落地文件计）
  sourceUrl?: string;             // origin="url" 时必填；local/inline 时为空
  alt: string;                    // ≤120 字
  altStatus: "confirmed" | "pending" | "decorative"; // decorative 豁免 E-ALT
}
```

固定常量（不进工程数据，构建期写入产物 `css/base.css`）：容器最大宽度 1200px，字体栈 `-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`，正文基准字号 16px。

### 5.2 节点

```ts
type Node = PageNode | ElementNode | TextNode;

interface NodeBase {
  id: NodeId;
  style: StyleIntent;
  anim: AnimSpec | null;          // null = 无动效
  hidden?: Breakpoint[];          // 空/缺省 = 不隐藏
}

interface PageNode extends NodeBase {
  kind: "page";
  children: Node[];
}

interface ElementNode extends NodeBase {
  kind: "element";
  tag: string;                    // §5.5 白名单标签
  attrs: Record<string, string>;  // 净化后属性；不含 class / style
  classList: string[];            // class token 顺序即渲染顺序
  inlineStyle: Record<string, string>; // 白名单属性制（§5.5），落地方式见 §5.4
  assetId?: AssetId;              // img / source 使用
  fragment: FragmentRef | null;   // 非空即"片段实例"
  props?: Record<string, PropValue>;     // 仅片段实例，按 manifest 参数类型取值（§5.7）；非片段节点省略
  slots?: Record<string, Node[]>;         // 仅片段实例，键为 manifest 声明名；非片段节点省略
  children?: Node[] | null;       // null = 惰性未解析（§5.11）
  rawHtml?: string | null;        // 惰性态对应的原始 HTML，保证单根
  parseStatus?: "ok" | "parseError"; // 缺省视为 "ok"；parseError 时保留 rawHtml 且禁止落点
}

type PropValue =
  | string                                     // text
  | number                                     // number
  | boolean                                    // boolean
  | { assetId: AssetId }                       // image
  | { html: string };                          // richText（已净化）

interface TextNode extends NodeBase {
  kind: "text";
  value: string;                  // 纯文本，渲染时转义
}

interface FragmentRef { id: string; }  // v1 只记 id：片段与工具同仓同版本，不做跨工程版本比对

type SpacingToken = "none" | "xs" | "sm" | "md" | "lg" | "xl";

interface StyleIntent {
  paddingY?: SpacingToken;
  paddingX?: SpacingToken;
  marginY?: SpacingToken;
  gap?: SpacingToken;
  textAlign?: "left" | "center" | "right";
  textColor?: string;             // CSS 颜色值；"配色"= 背景色 + 文本色
  radius?: "none" | "sm" | "md" | "lg" | "full";
  // 按 type 分列约束：
  background?:
    | { type: "none" }
    | { type: "color"; value: string }                       // CSS 颜色值，必填
    | { type: "image"; assetId: AssetId; value?: never }; // assetId 必填；遮罩列为 v2 能力，v1 不做
}

interface AnimSpec {
  preset: "fade-up" | "fade-in" | "scale-in" | "slide-left" | "slide-right";
  trigger: "load" | "scroll" | "hover";
  delayMs: number;                // 0–2000，步长 50
  durationMs: number;             // 200–1200，步长 50
  easing: "ease-out" | "ease-in-out" | "linear";
  once: boolean;                  // scroll/hover 触发时生效（触发一次后不再重放）；trigger="load" 恒只播一次，面板在 load 下禁用并隐藏该开关
}
```

`hidden` 与 classList 里的 `sm:hidden` 是两套机制：面板编辑 `hidden`，类名 token 编辑器编辑后者；两者同时存在时 classList 导出的类优先级由层序决定（§6.2），面板会提示"该档设置了类名隐藏"。

### 5.3 渲染契约

```ts
type RenderMode = "editor" | "export";
function renderNode(node: Node, ctx: RenderContext): string;
function renderDocument(page: Page, ctx: RenderContext): string;

interface RenderContext {
  mode: RenderMode;
  fragments: FragmentRegistry;
  assets: (id: AssetId) => AssetResolution;
  nav: NavItem[];                 // 站点导航单一真源；导航类片段在渲染时直接读它（§5.8）
}

interface FragmentRegistry {
  get(id: string): FragmentManifest | null;        // 不存在返回 null
  groupOf(id: string): string;                     // 只对已通过存在性校验的 id 调用；id 不存在直接抛错（由 E-FRAG-MISSING 拦截，不返回空兜底）
  scopeClassOf(id: string): string;                // 同上
  paramsOf(id: string): ParamSpec[];               // 同上；无参数返回 []
  slotsOf(id: string): SlotSpec[];                 // 同上；无 slot 返回 []
}

// 片段参数与插槽的声明（以 fragment.json 为准，构建期生成，运行期只读）
interface ParamSpec {
  key: string;                                  // 模板内以 {{param.<key>}} 引用
  label: string;                                // 面板显示名 ≤8 字
  type: "text" | "number" | "image" | "richText" | "boolean"; // 与 §5.7 字段表同一集合
  required: boolean;
  default?: string | number | boolean;          // 取值类型随 type 约束；缺省时面板显示空
  maxLength?: number;                           // type="text" 时必填
  min?: number;                                 // type="number" 时必填
  max?: number;
}

interface SlotSpec {
  name: string;                                 // 模板内以 <slot name="..."> 声明
  label: string;                                // 拖拽落点提示文案 ≤8 字
  allowedGroups: string[];                      // 空数组 = 允许任意片段（与 §5.1 缺省口径一致）；"inline" 是保留组名，指非片段节点
  maxItems: number;                             // ≥1
  required?: boolean;                           // 缺省 false；为 true 且无子节点时触发 W-SLOT-EMPTY
}

// NodePath：从页面根到目标节点的 id 链（含叶子），数组顺序即层级；片段实例的 slot 子节点
// 通过父节点 id + slotName 定位，因此 path 里只出现 NodeId，不出现下标与 slotName。
// 例：["n_page1", "n_a1", "n_b2"]；插入/删除时父节点 path 的末位 + 目标下标由 patch 的 op 携带。
type NodePath = NodeId[];

interface AssetResolution {
  src: string;                    // editor: blob URL；export: "assets/x.webp" 或外链 URL（回退）
  referrerPolicy?: "no-referrer"; // 外链回退时写入
  width?: number;                 // 0 或缺省则不写尺寸属性
  height?: number;
}
```

规则：

1. `renderDocument` 输出 `<html lang>` + `<body class="wp-page">`；`editor` 与 `export` 的挂载点完全相同（画布容器内挂一个 `body` 等价物：`<div class="wp-page" data-wp-canvas>`）。`editor` 模式下每个节点根元素附加 `data-wp-node="<id>"`；`export` 模式不附加任何 `data-wp-*` 属性。
2. 选中态、拖拽幽灵、插入线只由 overlay 层绘制，不进入 `renderNode` 输出。`RenderContext` 不含选中信息。
3. `TextNode` 渲染时 `escapeHtml(value)`；`ElementNode` 的属性值同样转义；`fragment.props` 中 `type:"richText"` 的参数经 `sanitizeRichText()`。
4. 片段实例渲染：`template.html` 用 `{{param}}`（转义）与 `{{{param}}}`（仅 `richText` 允许）插值，`<slot name="x">` 替换为 `slots.x` 渲染结果；模板必须只有一个根元素，否则 `F-MULTIROOT`。
5. `children === null` 且 `rawHtml` 非空时，原样输出 `rawHtml`，并把 `data-wp-node` 与 `data-wp-lazy="1"` 挂到该 HTML 的**唯一根元素**上（`rawHtml` 单根是解析器保证的不变量，见 §5.11）；不额外插入包裹元素，因此不改变布局。
6. `export` 模式下同一工程的页面 HTML、CSS、JS、assets 必须字节级一致（无随机 id、无时间戳、素材路径稳定）。`report.json` 的 `generatedAt` 与 zip 内的文件时间戳必然随导出时刻变化，**不在**字节一致断言范围内；`editor` 模式允许 `assets()` 返回的 blob URL 变化。
7. `attr` 中不保留 `class`、`style`、`data-wp-slot`：`class` 进 `classList`，`style` 解析进 `inlineStyle`，`data-wp-slot` 在导入时转成 `slots` 结构（见 §5.11）。

### 5.4 样式意图的落地

`SpacingToken` 映射（同时用于类名与 px）：

| token | Tailwind 类 | px |
| --- | --- | --- |
| none | `p-0` / `m-0` / `gap-0` | 0 |
| xs | `p-2` / `m-2` / `gap-2` | 8 |
| sm | `p-3` / `m-3` / `gap-3` | 12 |
| md | `p-4` / `m-4` / `gap-4` | 16 |
| lg | `p-6` / `m-6` / `gap-6` | 24 |
| xl | `p-10` / `m-10` / `gap-10` | 40 |

意图落地分三种节点，互斥判定：

| 节点形态 | 判定 | 间距 / gap / 对齐 / 圆角 | 颜色（背景色 / 文本色） |
| --- | --- | --- | --- |
| Tailwind 节点 | classList 中任 token 去变体后命中类族正则表 | 整组改写 utility 类 | 一律落覆盖类（`background-color` / `color`），不改写 `bg-*`、`text-<color>` |
| 非 Tailwind 元素 | 无 token 命中 | 落覆盖类 | 落覆盖类 |
| 片段实例 | `fragment != null` | 落覆盖类（片段内部样式由片段 CSS 决定） | 落覆盖类 |

覆盖类形如 `.wp-page .wp-n-<id>{padding-top:8px;...}`，写入 `css/site.css`（导出）与 `#wp-overrides`（画布），两侧同一份文本，位于 utilities 之后（层序见 §6.2）。

类名改写按 token 级进行。`utility` 字段取"最长可识别族名"，因此 `rounded-t` 整体进 `utility`、`value` 为空（方位后缀不是值）；`p-4` 则是 `utility: "p"` + `value: "4"`：

```ts
interface UtilityToken {
  raw: string;                    // "md:hover:p-4"
  variants: string[];             // ["md","hover"]
  utility: string;                // "p"
  value: string;                  // "4"
  arbitrary: boolean;             // "[42rem]" 之类；面板据此显示"任意值"徽标，且该类不参与间距族改写
}
function parseUtilityClass(token: string): UtilityToken | null;
```

改写规则（同族整组替换，解决"改基准档后 `md:p-8` 仍生效"）：

1. 目标族 = 面板意图对应的族集合（`p` 与 `py`/`px` 视为一族，`m`/`my`/`mx` 同理）；
2. 扫描 classList，收集所有命中该族且 `variants` 集合相同的 token；
3. 用同一 `variants` 前缀 + 新 token 替换；同族不同 variants 的 token（如 `md:p-8` 与 `lg:p-10`）保持不动，面板明确显示"md/lg 档存在独立覆盖"；
4. 未命中任何已知族的 token 不参与改写，在面板显示为只读徽标，改由类名 token 编辑器处理。

三条补充规则：

- **双轴发射**：`paddingY` 与 `paddingX` 同时有值时，Tailwind 节点发射 `py-*` + `px-*` 两个 token；只有一侧有值时，另一侧保留原有 token 不动；若节点已有 `p-*`，先把 `p-*` 拆成 `py-*`/`px-*`（取同值）再改，避免 `p-*` 与 `py-*` 同时存在导致覆盖关系不明。
- **稀疏意图**：意图字段缺省即"不改"，不生成任何声明；只有显式设置过的字段才进覆盖类，保证覆盖类最小化。
- **颜色值必须合法**：`textColor` 与 `background.color` 在面板录入时用 `CSS.supports("color", v)` 校验，不合法即拒绝录入并保留原值；粘贴的 `inlineStyle` 里颜色声明走同一校验，不合法则丢弃该条声明并记 W-INLINE-DROP（Warning，不阻断）。
- **背景遮罩不做**：`background.type="image"` 只写 `background-image`，不加 `::before`、不加透明度变量；需要压暗图片的区块用带遮罩层的粘贴片段或自建片段（v1 无该控件）。
- **`inlineStyle` 与意图同路**：`inlineStyle` 的声明与意图落地结果合并进同一个覆盖类，不写元素 `style` 属性。合并顺序：意图字段先生成声明，`inlineStyle` 后写（同名属性以 `inlineStyle` 为准，因为它是粘贴原样样式）。因此覆盖类、`classList`、`inlineStyle` 三者的优先级恒为"覆盖类 > utilities > 片段样式"，由层序与选择器权重共同保证（§6.2）。

类族正则表（`src/editor/tailwind/classGroups.ts` 的单一来源，该文件随工程脚手架新建，非现有代码）：`p|px|py|pt|pr|pb|pl`、`m|mx|my|mt|mr|mb|ml`、`gap|gap-x|gap-y`、`rounded|rounded-{t,r,b,l,tl,tr,br,bl}`、`text-left|text-center|text-right`。**颜色不进类族**：`bg-*`、`text-<color>` 一律不改写，面板改色统一落覆盖类（见 §5.4 首行），避免同一意图两条产物路径。`shadow-*` 同样不做意图改写，仅作为粘贴素材的只读 token 由类名 token 编辑器处理。

### 5.5 净化规则

粘贴内容（body 上下文）过 `sanitizeHtml(html): { html, removedTags, removedAttrs, removedScripts, convertedButtons }`：

| 类别 | 规则 |
| --- | --- |
| 标签 | 白名单：`div span section article header footer main nav aside h1–h6 p a img picture source ul ol li figure figcaption blockquote table thead tbody tr td th button svg`（SVG 子树见下）。表外标签整体剥离，文本子节点上提，记入报告 |
| 脚本类 | `<script> <iframe> <object> <embed> <form> <input> <link> <meta> <style> <template>` 删除并计数 |
| 属性 | 白名单：`class id href src alt title target rel width height role aria-* data-*`；`style` 单独处理；`on*` 一律剥离。`target` 只允许 `_self`（默认）与 `_blank`，`_blank` 强制补 `rel="noopener noreferrer"`，其余值丢弃 |
| `id` | 保留但前缀化为 `wp-i-<4位hash>-<原id>`，页内 `#原id` 锚点同步改写（E-DUPID 校验在最终 HTML 上做） |
| URL scheme | `http https mailto tel / ./ ../ #` 与 `data:image/(png\|jpeg\|webp\|gif\|avif\|svg\+xml);base64`；其余（含 `javascript:`、`vbscript:`、`data:text/html`）删除该属性 |
| 内联样式 | 白名单属性制：只保留 `background* color border* border-radius box-shadow padding* margin* display flex* grid* gap width max-width height object-fit opacity text-align font* line-height letter-spacing`；值中含 `url(javascript:`、`expression(`、`-moz-binding` 即整条丢弃 |
| 图片 | `data:image/*` 落盘为 `origin:"inline"` 资产并从 attrs 移除 src；外链保留 `origin:"url"` 并登记 `sourceUrl` |
| 富文本 | 粘贴期间 `strong b em i u s mark code` 落成对应 `ElementNode`（其 `TextNode` 子节点保留）；**进入面板编辑后**，选中文字加粗/斜体只包一层对应标签节点，不解析嵌套语义；`u/s/mark` 只能由粘贴带入，面板不提供入口（避免与 Tailwind 的 `underline`/`line-through` 双轨） |
| `button` | 无 `href`、无 `onclick` 的 `button` 转为 `span`（保留 class 与文本）；带 `data-href` 的转为 `a`，`data-href` 的值必须与 `href` 过同一套 scheme 白名单（`http/https/mailto/tel`/站内路径/锚点），不通过则整条丢弃并记 `W-BTN-HREF-DROP`；其余 `button` 只在报告里标记"已去交互"（计入 `convertedButtons`） |
| SVG 子树 | 黑名单规则，且**只承诺结构级保真**：放行 `svg defs symbol use g path circle rect line polyline polygon ellipse text tspan linearGradient stop clipPath mask` 与 `viewBox d fill stroke stroke-width points cx cy r x1 y1 x2 y2 preserveAspectRatio xmlns fill-rule clip-rule opacity transform`；剥 `on*`、`<script>`、`foreignObject`、`javascript:` 与跨源 `use href`。往返保真的断言粒度是"标签与属性集合一致"，不承诺注释、空白与属性顺序（这些在解析时丢失，记入 `report.json` 的 `strippedComments`）；图标类 SVG 若带 `<style>` 内部样式，按 `<style>` 处理规则剥离并提示改用 `fill`/`stroke` 属性 |

富文本参数用独立函数：`sanitizeRichText(html): { html, removedTags, removedAttrs }`，允许标签 `strong em b i a br ul ol li`，`a` 的 `href` 再过一次 scheme 白名单，其余一律剥离；返回的 HTML 由渲染器原样插入（不再二次转义）。

两套白名单的分工（避免"正文粘贴"与"富文本参数"混用一套）：上表"标签"行是**正文粘贴**（`sanitizeHtml`）的块级白名单，行内语义标签另有一条通道——`strong b em i u s mark code` 在正文粘贴中同样保留并落成 `ElementNode`，只是不改变块结构，因此不列在块级白名单里；`sanitizeRichText` 是**片段参数**（`type="richText"`）的独立白名单，只放行 `strong em b i a br ul ol li`，`u/s/mark/code` 在参数里一律剥离并计入 `removedTags`。

### 5.6 落点与插入下标

可作落点的节点：`PageNode`；或 `tag` 属于 `div section article main aside header footer nav figure` 的 `ElementNode`；或片段实例中 manifest 声明过的 slot。

| 条件 | 处理 |
| --- | --- |
| 目标节点 `children === null`（惰性） | 首次作为落点前调用 `parseChildren()`；解析失败则禁止拖入并提示（E-PARSE），不退化为首尾插入 |
| 片段实例 | 只接受 manifest 声明过的 slot 名；被拖入节点的组：片段节点取注册表 `manifest.group`（按 `fragment.id` 查，缺失时按 `""`），非片段节点（粘贴元素、文本、页面根）一律取 `"inline"`。`allowedGroups` 为空数组或缺省 = 不限；非空时必须包含该组名才允许落入。非片段节点的组名恒为 `"inline"`，因此 slot 若不把 `"inline"` 列进 `allowedGroups`，就等于声明"只收片段、不收粘贴节点与文本"——这是刻意允许的配置，不是漏洞。 |
| 普通元素 | 接受任意节点。`TextNode` 只能落在 `p`/`h1–h6`/`span`/`a`/`li`/`td`/`th`/`figcaption`/`blockquote` 的子列表中，落点下标按同级文本与元素的混合序列计算；把元素拖到两个相邻文本节点之间时，不合并、不改写任何文本，只按当前下标插入 |

插入下标：取落点直接子节点（`children` 或 `slots[slotName]`）的 bounding rect，按容器主轴取最近间隙；主轴判定只读 `getComputedStyle` 的 `display` / `flex-direction` / `grid-template-columns`。拖拽开始时缓存全部落点 rect，滚动或窗口尺寸变化时在下一帧失效重建。

两条指针以外的规则：

- **指针以外的移动**：拖拽落点为唯一移动方式；v1 不做键盘树移动（`Alt+方向` 列为后置，面板提供"上移一位/下移一位"两个按钮，产出同一条 `move` 命令、可撤销）。
- **边缘自动滚动**：指针进入滚动容器上下边缘 12px 内时，以每帧 12px 的速度滚动，方向随边缘；离开或拖拽结束即停止，不为该滚动单独入栈。

### 5.7 片段 manifest（`fragment.json`）

```json
{
  "id": "hero-banner",
  "name": "首屏横幅",
  "version": "1.0.0",
  "group": "banner",
  "scopeClass": "wp-f-hero-banner-3f9a1c02",
  "thumbnail": "thumb.webp",   // 仅编辑器片段库缩略图，**不进导出包**，不参与外链本地化与体积统计
  "params": [
    { "key": "title", "type": "text", "label": "主标题", "default": "标题", "required": true, "maxLength": 40 },
    { "key": "image", "type": "image", "label": "背景图", "required": true },
    { "key": "body", "type": "richText", "label": "正文", "default": "" },
    { "key": "compact", "type": "boolean", "label": "紧凑模式", "default": false },
    { "key": "count", "type": "number", "label": "卡片数", "default": 3, "min": 1, "max": 6 }
  ],
  "slots": [
    { "name": "main", "label": "主体内容", "allowedGroups": ["card", "text"], "required": true }
  ]
}
```

| 字段 | 类型 | 必填 | 约束 |
| --- | --- | --- | --- |
| id | string | 是 | `^[a-z][a-z0-9-]{2,30}$`，目录名必须一致 |
| name | string | 是 | ≤12 字 |
| version | string | 否 | `X.Y.Z`，仅供人读与变更追溯，v1 不做版本比对（§9.2）；变更追溯以 git 提交为准 |
| group | string | 是 | 供 slot 的 `allowedGroups` 匹配，允许空串表示不分组 |
| scopeClass | string | 是 | `wp-f-<id>-<hash8>`，由构建脚本按目录内容生成，手填不算 |
| params[].type | enum | 是 | `text`（string）/ `richText`（`{html}`，经 `sanitizeRichText`）/ `image`（`{assetId}`）/ `number` / `boolean`；v1 不提供 `link` 类型，链接编辑走元素 `href` |
| params[].required | boolean | 否 | 默认 false；required 参数缺值触发 E-FRAG-PARAM |
| slots[].allowedGroups | string[] | 否 | 空数组或缺失 = 不限（与 §5.6 同口径） |
| slots[].required | boolean | 否 | 默认 false；required slot 为空时画布显示占位提示，不阻断导出 |

### 5.8 导航模型与路径归一化

```ts
interface NavItem { id: string; label: string; href: string; children: NavItem[]; } // id = "v_" + 8 位 base36
// 校验：根级为第 1 层，最多到第 2 层；第 2 层节点的 children 必须为空数组（第 3 层一律不接受）。
// label 去空白后非空，否则 W-NAV-LABEL 并阻断该次添加；href 允许空串（= 分组项，仅第 1 层可用）；
// 同一父项下 id 唯一（E-DUPID）。
```

`href` 四型：站内路径（`/`、`/about.html`）、页内锚点（`#pricing`）、**组合型**（`/about.html#pricing`，先按 `#` 拆成路径与锚点，路径归一化后校验、锚点在拆分出的目标页上取）、绝对 URL（`https://…`）。

路径口径（三条硬约定）：

1. `Page.path` 存储形态固定：首页写 `/`，其余页面写 `/about.html` 这种"以 `/` 开头、带 `.html`"的形式（不写 `index.html`）；
2. `normalizePath(p, currentPagePath)`：把 `/`、`/index.html`、`index.html`、`./about.html`、`about.html`、`/about.html` 归一为同一种站根相对形式，其中 `/` 与 `/index.html` 归一为同一值 `/`，所以 E-DUP-PATH 按归一化值判重（两页分别写 `/` 与 `/index.html` 视为重复）；
3. 导出文件名映射：`/` → `index.html`，其余去掉前导 `/` 后原样落地（`/about.html` → `about.html`），根目录平铺，不做子目录。

E-NAV-LINK 只校验带 `href` 的 `a` 元素与 `NavItem`，触发条件是归一化后既不在 `pages[].path` 中、也不在**目标页** anchor 集合中。anchor 集合来源：对目标页（页内锚点取当前页，组合型取路径指向的页）的节点树各做一次 `renderDocument`，取所有带 `id` 属性元素的 id 值（含片段渲染结果），去首尾空白后成集合，缓存到导出结束。

导航装配：`Project.nav` 是唯一真源，导航类片段**不从 props 收数据**，渲染时直接读 `RenderContext.nav`（§5.3）——site-header 与 site-footer 各渲染同一份 nav 的不同形态；mobile-drawer 是独立片段实例，同样读同一份 nav，不是 header 的 slot 子节点。导航改动一次即三处同时生效，这是"导航由菜单树生成"的实现方式。

### 5.9 导出接口与产物

```ts
interface ExportOptions {
  // v1 只有一种产物形态：独立静态站点（自带 preflight）。嵌入既有门户页面的 embed 模式不做，
  // 理由见 §2.1 与 §9 的取舍说明；需要嵌入时属 v2，届时以"是否注入 preflight"为唯一开关重开。
  includeReport: false;           // 仅测试与内部分发用；v1 不是对外开关，正常导出恒产出 report.json
}
function exportProject(p: Project, opts: ExportOptions): Promise<Blob>;  // 直接触发下载
function buildPreview(p: Project): Promise<PreviewHandle>;               // 见 §6.2，几何采集用

interface PreviewHandle {
  url: string;                              // 预览入口，形如 "/__wp-preview/<page>.html"（首页 page 即 index）
  files: { path: string; blob: Blob }[];    // 解压后的内存文件表（path 与 zip 内路径一致）
  dispose(): Promise<void>;                 // 注销 Service Worker 路由、释放所有 blob、移除 iframe
}
```

```
site.zip
├─ index.html
├─ about.html
├─ assets/            # 图片，单档 webp（长边 ≤1920；原图小于 800px 不放大，详见 §6.4）
├─ css/
│  ├─ base.css        # 设计常量（CSS 变量）+ preflight + .wp-page 基础排版
│  ├─ fragments.css   # 受控片段样式（作用域 class）
│  ├─ utilities.css   # 从画布运行时快照出的 Tailwind 规则
│  └─ site.css        # 节点覆盖类 .wp-page .wp-n-<id>
├─ js/
│  ├─ motion.js       # 动效运行时 ≤3KB
│  └─ <fragmentId>.js # 交互片段脚本，文件名即片段 id（id 唯一，不存在重名），单片段 ≤2KB；**所有片段脚本合计 ≤6KB，不含 motion.js**
└─ report.json        # 自检报告，默认产出
```

常量与 preflight 都写在 `base.css` 里，不另设 `tokens.css`：两者在产物中永远同进同出，拆文件只增加一次引用与一次体积统计口径。`utilities.css` 在正常模式下恒产出（内容为画布 `<style data-tw>` 的快照）；只有受限模式不产出，见 §6.3。

`report.json` 字段与子结构：

```ts
interface Report {
  projectUpdatedAt: ISODate;
  generatedAt: ISODate;
  runtimeMode: "tailwind-v3.4" | "restricted";
  validations: ValidationRecord[];
  geometryFingerprint: FingerprintEntry[];
  assets: { id: AssetId; fileName: string; bytes: number; origin: AssetMeta["origin"] }[];
  cssBytes: number;
  jsBytes: number;
  strippedScripts: number;
  strippedTags: number;      // 表外标签整体剥离的次数（§5.5 标签白名单）
  strippedAttrs: number;     // 属性白名单外的属性被丢弃的次数（含 on* 与非法 target）
  strippedStyles: number;    // 内联样式整条丢弃的条数（含值命中 url(javascript:)/expression）
  convertedButtons: number;  // button 转 span/a 的个数（§5.5 "button" 行），与 W-SCRIPT 同源计数
  strippedComments: number;     // 往返解析时丢弃的注释数（SVG 子树保真口径见 §5.5）
  skippedLazy: number;          // 惰性节点数：不参与指纹（画布与导出两侧都没有可比矩形）
  previewSkipped: boolean;      // Service Worker 不可用导致预览与指纹整体跳过（§6.2）
}

interface ValidationRecord {
  code: string;                 // E-* / F-* / W-*
  level: "Blocker" | "Warning" | "Info";
  message: string;
  pageId?: string;
  nodeId?: NodeId;
  assetId?: AssetId;
  detail?: Record<string, string | number | string[]>; // 重复值列表、偏差最大的节点名单等，键名由校验码约定
}

interface FingerprintEntry {
  nodeId: NodeId;
  viewport: 375 | 768 | 1024 | 1280;          // 四档对齐 sm/md/lg/xl 断点，保证"相邻档"在 lg 上成立
  canvasRect: { x: number; y: number; w: number; h: number };
  exportRect: { x: number; y: number; w: number; h: number };
  deltaPx: number;              // max(|Δx|,|Δy|,|Δw|,|Δh|)
  status: "pass" | "warn" | "block"; // δpx≤1 pass；1<δpx≤4 warn；>4 block
}
```

惰性节点不参与指纹，计数写入 `Report.skippedLazy`（§5.9）。

### 5.10 片段与样式

片段目录：`fragments/<id>/` 内含 `fragment.json`、`template.html`、`style.css`（可选）、`script.js`（可选，仅交互片段）、`thumb.webp`。构建期把 `script.js` 复制为产物的 `js/<fragmentId>.js`（文件名即目录 id），非交互片段不产出 js 文件。

v1 内置片段规划基线 8 个；死线压缩时唯一允许的最低档是 6 个（削减顺序见 §4.5 第 1 条：先删 image-text 与 text-block，其用途由粘贴路径覆盖），砍减后不回补。以下为 8 个的基准清单：

| id | 职责 | 交互 | 被谁消费 |
| --- | --- | --- | --- |
| site-header | 顶部导航（桌面横向 + 移动端入口） | 否 | 页面顶部；导航数据 |
| mobile-drawer | 移动端抽屉菜单 | 是（`mobile-drawer.js`） | site-header 的移动端按钮 |
| site-footer | 页脚站点地图 | 否 | 页面底部；导航数据 |
| hero-banner | 首屏横幅 | 否 | 手动拖入 |
| feature-cards | 三栏卡片组 | 否 | 手动拖入 |
| image-text | 图文两栏 | 否 | 手动拖入 |
| carousel | 轮播 | 是（`carousel.js`） | 手动拖入 |
| text-block | 富文本块 | 否 | 手动拖入 |

样式作用域：`scopeClass` 是构建期由脚本按片段目录内容哈希生成的**常量**，写死在片段清单 `fragment.json` 的 `scopeClass` 字段里（运行时不计算、不重新哈希）；加载片段 CSS 时逐条选择器加前缀（含 `@media` 内层），片段 CSS 中出现 `@apply`、`@tailwind`、`!important` 即报 `F-FRAG-CSS` 并拒载。

### 5.11 粘贴与解析规则

粘贴流程：读 `text/html` → `sanitizeHtml()` → 解析为节点树 → 若粘贴目标是某个容器则插入其 `children`，否则插到当前页根末尾。

DOM 到树的分界（避免"解析—再渲染"改坏结构）：

1. 粘贴内容先按 HTML 解析，取其 body 的直接子元素：**每个顶层元素各自成为一个同级 `ElementNode`**（多根粘贴不做包裹、不丢弃），文本按 `TextNode` 保留，纯空白文本丢弃；
2. 每个顶层元素的子树默认不展开：`children = null`、`rawHtml = 该元素 outerHTML`（顶层元素天然单根）。**不使用任何包裹元素**：若触及某节点的惰性子树时发现其内部是多根（例如手工构造的片段），`parseChildren()` 直接把多个根展开为同级子节点（`children` 为多元素数组、`rawHtml` 置 null），因此全流程不存在 `data-wp-wrap` 这类包裹节点，导出产物也不会出现它；
3. 只有当拖拽、属性面板或文本编辑触达某个节点时，才对它调用 `parseChildren()`：读 `rawHtml`，按 §5.5 规则生成子节点，清空 `rawHtml`；
4. 文本与元素混排时生成 `TextNode`（`<p>标题 <span>高亮</span></p>` → `[TextNode("标题 "), ElementNode(span)]`），相邻纯空白文本节点丢弃，`pre`/`code` 内不丢弃；
5. 解析失败（自闭合错位、非法嵌套无法恢复）时节点进入 `parseError` 状态：保留 `rawHtml`，画布显示占位并给 E-PARSE，禁止在其内部落点；面板提供"重新解析"与"删除该节点"两个动作，前者清 `parseStatus` 重跑解析，后者按普通删除入栈。

脚本被剥离后的处理（不做按结构定制的降级形态）：脚本元素删除并计数（W-SCRIPT），其容器按净化规则原样保留可见；带交互的原结构在画布上仅表现为"看起来像但点了没反应"，选中时面板提示"该区块原有交互已失效，建议改用内置交互片段（轮播 / 移动端抽屉）"，并给出对应片段入口。是否为轮播、抽屉不做自动识别（v1 不猜结构）。

### 5.12 命令、撤销与存档

```ts
interface Patch {
  op: "replace" | "insert" | "remove" | "move";
  path: NodePath;                 // 目标节点路径（见 §5.3）
  slot?: string;                  // 仅片段实例的子节点：父节点 path 之外再给 slot 名
  index?: number;                 // insert / move 的目标下标
  before?: PatchSnapshot;
  after?: PatchSnapshot;
}

// 快照按 op 约定：replace 与 insert 带 after（被写入节点的完整副本），remove 带 before（被删节点的完整副本），
// move 的 before/after 都是 { parentId, index } 位置对。正向套 after、撤销套 before；已是完整副本，不需要逆 patch。
type PatchSnapshot = Node | { parentId: NodeId; index: number };

interface Command {
  id: string;
  label: string;                  // "移动卡片到第二栏"，用于撤销提示
  patches: Patch[];
  mergeKey?: string;              // 如 "text:n_ab12"
}
function applyCommand(p: Project, c: Command, dir: "do" | "undo"): Project;
```

- `applyCommand` 是唯一写入口：正向套 `after`，撤销套 `before`，不存在两套互逆实现（消除双写漂移）。开发模式下随机抽查 20 步执行 `undo(do(p))` 后与原件深比较，不一致即抛错。
- 栈上限 100 条；文本输入的 `mergeKey` 在 600ms 窗口内合并，切页、失焦、选中其他节点或执行非文本命令任一条发生即关闭窗口。
- 自动存档：IndexedDB 单份覆盖写，500ms 防抖；存档不参与撤销，恢复存档会清空撤销栈并提示"已回到 N 分钟前的存档"。
- 拖拽过程中不改树，`pointerup` 只产出一条 `move` 命令；Esc 取消不入栈。

## 6. 失败与一致性

### 6.1 校验器（对象是最终 HTML）

校验在 `renderDocument()` 输出之后进行：把产物 HTML 交给 `DOMParser` 解析，在解析结果上检查。这样惰性 `rawHtml` 子树、片段模板生成的节点、编辑器生成的 id 都在同一集合里（解决 v1 校验器与惰性结构的冲突）。

| 码 | 触发条件 | 级别 | 定位 |
| --- | --- | --- | --- |
| E-ALT | 存在 `altStatus != "confirmed"` 的图片（非 decorative） | Blocker | 资产 id + 所在节点 |
| E-DUPID | 最终 HTML 中存在重复 `id` | Blocker | 重复值列表 |
| E-DUP-PATH | 两个 `Page.path` 归一化后相同 | Blocker | 两个 page id |
| E-NAV-LINK | 带 `href` 的 `a` 或 `NavItem` 归一化后未命中任何页 path 或目标页 anchor | Blocker | 节点 id / 导航项 id |
| E-FRAG-MISSING | `fragment.id` 在注册表中不存在 | Blocker | 节点 id + 片段 id |
| E-FRAG-PARAM | 片段参数越界：`required` 缺值、`image` 的 assetId 不存在 | Blocker | 节点 id + 参数 key |
| W-FRAG-PARAM | `text` 超 `maxLength`（导入时按边界裁剪并记此码；`number` 越 `min/max` 属于结构校验失败，直接拒绝导入） | Warning | 节点 id + 参数 key + 原值 |
| E-PARSE | 存在 `parseError` 状态的节点 | Blocker | 节点 id |
| E-RENDER | `renderNode` 抛错 | Blocker | 节点路径 + 堆栈 |
| E-SNAPSHOT | 运行时已判定可用，但快照时 `cssRules` 为空或读取失败 | Blocker | 运行时状态 |
| E-GEOMETRY | 几何指纹存在 `deltaPx > 4` 的节点 | Blocker | 前 10 个偏差节点 + 偏差值 |
| E-PROJECT-SIZE | 工程 JSON 序列化后 >5MB | Blocker（导入与存档期） | 字节数 |
| E-NODE-LIMIT | 任一页节点数 >1000 | Blocker（导入：整份拒绝；粘贴：整批拒绝并提示当前节点数与上限；导出前：阻断） | page id + 节点数 |
| W-ASSET-TOTAL | 素材总量 >200MB | Warning（导出前统计，不阻断） | 总字节数 + 体积前 5 的素材 |
| E-IMG-TOOBIG | 单个文件 >20MB | Blocker | 资产 id |
| F-MULTIROOT | 片段 `template.html` 非单一根元素 | Blocker（片段加载期） | 片段 id |
| F-FRAG-CSS | 片段 CSS 含 `@apply`/`@tailwind`/`!important` | Blocker（片段加载期） | 片段 id |
| W-TW-UNDEFINED | classList 中的颜色类使用了默认调色板以外的色名（如 `bg-brand-500`）。判定：`parseUtilityClass` 解析出的颜色 token 在 `src/editor/tailwind/palette.ts`（随工程新建）的色名表中查不到即触发；表内容 = Tailwind v3.4 默认调色板 22 族（slate…rose）各 11 档 + `transparent`/`current`/`black`/`white` | Warning | 节点 id + 类名 |
| W-IMG-NOSIZE | 图片 `width`/`height` 为 0，导出不写尺寸属性 | Warning | 资产 id |
| W-EXT-SRC | 外链图片未能本地化 | Warning | 资产 id + URL |
| W-CSS-BYTES | 导出 CSS 体积落在 60–80KB | Warning | 字节数 |
| E-CSS-BYTES | 导出 CSS 体积 >80KB | Blocker | 字节数 + 体积前 5 的规则来源 |
| W-SCRIPT | 粘贴时剥离过脚本或去掉了按钮交互 | Info | 次数 |
| W-INLINE-DROP | 粘贴 `inlineStyle` 中的颜色声明未通过 `CSS.supports("color")` | Warning | 节点 id + 被丢弃的声明 |
| W-BTN-HREF-DROP | `data-href` 转 `a` 时未通过 scheme 白名单，该 `button` 按无链接处理 | Warning | 节点 id + 原值 |
| W-NAV-LABEL | 导航项 label 去空白后为空（面板层同时拒绝该次添加、不产生命令；本码只报已存在工程中的空值，不阻断导出） | Warning | 导航项 id |
| W-ALT-CONFLICT | 粘贴元素自带 `alt` 与已有资产的 `alt` 不一致 | Warning | 资产 id + 节点 id |
| W-SLOT-EMPTY | 片段实例的必填 slot 无子节点（画布正常显示空占位） | Warning | 节点 id + slot 名 |

CSS 体积口径（基准规模：10 个区块、约 200 节点、3 张图片，与简报判据同口径）：≤60KB 达标；60–80KB 记 W-CSS-BYTES 并提示精简（移除未用片段、减少动效）；>80KB 直接阻断导出，提示精简片段。规模翻倍时按同比例放宽不成立，需重测并修订本节阈值。

另有两个标识只进日志与错误面板，不进校验器、不阻断导出：`SCRIPT-FAIL`（交互片段脚本加载或执行失败，界面归"片段加载失败"类）、`RENDER-DRIFT`（树与 DOM 节点数不一致，界面归"渲染异常"类）。

### 6.2 导出静态化与几何一致性

1. 校验通过后逐页 `renderDocument(page, {mode:"export"})`，得到最终 HTML 字符串；
2. 读取画布中 `<style data-tw>` 的 `cssRules`，序列化为 `utilities.css`（画布 DOM 只含页面节点，编辑器 UI 在 Shadow DOM，天然不混入）；
3. 生成覆盖类 CSS：editor 的 `#wp-overrides` 与导出的 `css/site.css` 由同一函数 `buildOverrideCss(project)` 产出，字节一致；
4. 合并顺序固定为 `base.css → fragments.css → utilities.css → site.css`，覆盖类选择器统一 `.wp-page .wp-n-<id>`（双类，权重高于单类 utility）；
5. 用 `lightningcss-wasm` 压缩 CSS，JS 用 esbuild 的浏览器构建压缩；
6. 打包 zip（文件名 `<project>-<yyyyMMdd-HHmm>.zip`，文件时间戳固定为导出时刻）；
7. 几何指纹：**先产出可服务的预览副本，再两侧采集并配对**。导出流程分两步——`buildPreview()` 把内存中的导出文件表挂到 Service Worker 的 `/__wp-preview/` 作用域（HTML、assets、css、js 逐路径返回对应 blob），在同一页面的隐藏 iframe 里加载 `/__wp-preview/<page>.html`；`exportProject()` 只负责把这些文件表打成 zip 下载，预览不落盘、不依赖 `npx serve`。
   - 采集：画布侧与预览 iframe 侧，各把视口宽度固定为 375 / 768 / 1024 / 1280（iframe 宽即视口宽，不含外层滚动条），对每个已解析节点取 `getBoundingClientRect()`，按 `nodeId + viewport` 配对写 `FingerprintEntry.status`；
   - Service Worker 不可用（例如以 `file://` 打开工具）时，预览与指纹都跳过，界面提示"以本地 http 服务打开后可做几何校验"，导出照常进行，报告记 `previewSkipped: true`；
   - 断点临界：只采上述四档，不记录 767/769 这类临界值；跨档错位的定位靠该节点在相邻两档的 `deltaPx` 对比（四档与 sm/md/lg/xl 一一对应，"相邻"在 lg 上成立）；
   - 判定：`deltaPx ≤1` → `pass`；`1< deltaPx ≤4` → `warn`（报告列出偏差最大的前 10 个节点，导出继续）；`deltaPx >4` → `block` 并给 E-GEOMETRY。

preflight 基准：画布与导出都注入同一份 preflight（构建期从 Tailwind v3.4 产出并固化），因此两侧的布局基准一致，指纹比较才成立。v1 只有这一种产物形态，不存在"哪种模式不含 preflight"的分支。

运行时就绪判定：`renderDocument` 后轮询 `document.querySelector('style[data-tw]')` 且其 `cssRules.length > 0`，上限 2s；超时按 E-SNAPSHOT 处理，提示"刷新页面重试"，不静默产出无样式产物。

### 6.3 运行时不可用（受限模式）

启动探测：向画布写入一个 `p-4` 的探针元素，轮询 `getComputedStyle(probe).paddingTop === "16px"`，上限 2s。

| 能力 | 正常模式 | 受限模式 |
| --- | --- | --- |
| 意图编辑（间距/圆角/对齐/背景/文本色） | Tailwind 节点改写类，其余落覆盖类 | 所有节点落覆盖类（有样式、可导出） |
| 类名 token 编辑器 | 可用 | 禁用，提示"运行时未就绪" |
| 导出 | 快照 CSS | 允许，但 CSS 只含覆盖类与片段样式，`report.json` 记 `runtimeMode:"restricted"`，导出前给一次性确认弹窗 |
| 导入工程 JSON | 允许，但若工程中存在 Tailwind 类（`classList` 非空）则拒绝导入并提示"运行时未就绪，该工程的 utility 类无法渲染"；纯覆盖类工程可导入 |
| 粘贴 HTML 片段 | 可用 | 禁用：粘贴面板置灰并提示"运行时未就绪，粘贴的 Tailwind 类无法生成样式"（避免画布无样式但导出有样式的静默不一致） |
| 顶部提示条 | 不显示 | 常驻，与存储失败提示同一套 UI 语言 |

受限模式不是静默降级：用户始终能看到当前模式，产物里也有记录。三条边界：

- 导出前的确认弹窗可取消，取消后停留在编辑器，不改变任何状态；
- 受限模式导出**不产出** `css/utilities.css`（不写空文件），`report.json.cssBytes` 只统计实际产出的文件，体积阈值按实际字节判定；下游按 `runtimeMode` 判断该文件是否存在。
- 两处判定的分工：启动探针 2s 内未通过 → 进受限模式；探针通过但快照时 `cssRules` 为空或读取失败 → E-SNAPSHOT 阻断（不静默导出无样式包）。

### 6.4 图片处理

| 输入情况 | 处理 |
| --- | --- |
| 本地导入，≤2MB 且长边 ≤1920 | 转 webp（质量 0.85），保留原尺寸 |
| 本地导入，>2MB 或长边 >1920 | 缩放至长边 1920，转 webp（0.85） |
| 本地导入，>20MB | 拒绝，E-IMG-TOOBIG |
| 外链拉取后 >20MB | 放弃本地化，保留外链 + `no-referrer`，记 W-EXT-SRC（不阻断：用户无法控制第三方图体积） |
| 本地导入 SVG | 不做 webp 转换、不做长边缩放（矢量无意义），原样落盘 `mime: "image/svg+xml"`；仍需脱敏处理：剥 `on*`、`<script>`、外部引用，见 §5.5 |
| 单图不放大 | 原图小于 800px 时按原尺寸输出，不升档 |
| 外链 URL | 编辑期直接用原 URL，同时 `new Image()` 量取尺寸写回 `AssetMeta`；量取失败记 0 并给 W-IMG-NOSIZE |
| 导出 | 逐个 `fetch` 转 blob 落盘，超时 8s，不重试（CORS 类失败重试无恢复价值）；失败保留外链并写 `referrerpolicy="no-referrer"`，给 W-EXT-SRC。外链占比不设阻断线（门户历史素材大量为外链，阻断等于不可用） |
| 裁切 | v1 不裁切：按等比缩放输出，窄栏位由 `object-fit: cover` + 容器高度决定显示区域；裁切作为 v2 能力 |
| `data:image/*`（粘贴内联图） | 导入期解码落盘为本地资产，从 attrs 移除 src；其中 `data:image/svg+xml` 与本地导入 SVG 同一条链路（不转 webp、不缩放、过 §5.5 SVG 剥离） |

alt 单一真源：`AssetMeta.alt` 是唯一来源，`ElementNode.attrs` 不留 `alt`。导入/粘贴时若元素自带 `alt`，把它并入对应资产的 `alt`（资产已存在且 alt 不同则保留资产原值并记 W-ALT-CONFLICT），渲染时由 `AssetMeta.alt` 统一写出 `alt` 属性——同一资产被多个节点引用时 alt 天然共享。

alt 流程：粘贴/导入时按"文件名去扩展名 → 空"生成 `alt` 草案并置 `altStatus:"pending"`；`origin="inline"` 的资产没有文件名，草案直接取空串（即必然需要人工确认或标装饰）；导出前属性面板出现集中清单，可逐条确认或批量确认；装饰图选"纯装饰"即置 `decorative` 并输出 `alt="" role="presentation"`。E-ALT 只拦未确认项。

### 6.5 动效与脚本失败

- `motion.js` 同步在 `<html>` 上加 `wp-motion` 类，所有入场初值（`opacity:0`、`translateY`）都写在 `html.wp-motion` 之下；脚本未加载或被 CSP 阻断时元素默认可见，页面不会空白。
- 动效统一遵守 `prefers-reduced-motion: reduce`：命中时不做位移与淡入，直接显示终态。
- 交互片段脚本失败时，片段结构保持可用（轮播显示第一张、抽屉变为无按钮的常驻列表），控制台与日志面板记 `SCRIPT-FAIL`。

### 6.6 存储与一致性

- IndexedDB 写入失败（配额、隐私模式）：切内存模式，顶部常驻红条"未保存"，提供"立即导出工程 JSON"；不做周期重试，用户导出 JSON、刷新或关闭隐私模式后重新进入编辑器即重新初始化存档。
- 一致性检测：只比较"已解析子树"的节点数与 `data-wp-node` 数量（惰性节点以 1 个占位元素计 1）；不一致触发整页重渲染并记 `RENDER-DRIFT`。
- 存档恢复：单份存档，恢复后清空撤销栈并提示时间点；不做多版本历史（v2 迭代再看）。

## 7. 可观测性

- 日志：环形缓冲 500 条，字段 `{ts, level, event, nodeId?, detail}`，可 `window.__wp.dumpLog()` 导出。
- 错误面板：渲染异常、粘贴净化结果、片段加载失败、存储失败、运行时降级五类均在界面可见。
- 性能：性能口径只在开发期由基准脚本断言（§10），工具运行期不常驻采集帧率、不上报性能事件（v1 无消费方）。
- 导出报告 `report.json`：字段见 §5.9，含 `geometryFingerprint` 与 `runtimeMode`。
- 回滚：撤销栈 + 单份自动存档 + 用户自行导出的工程 JSON；工具不承担产物归档。

## 8. 安全与权限

- 粘贴净化按 §5.5 执行；白名单外标签剥离、`on*` 剥离、危险 scheme 剥离。
- 富文本参数 `sanitizeRichText()` 只允许行内标签，`a[href]` 再过 scheme 白名单。
- 片段仅从本地 `fragments/` 目录加载 manifest，不从网络拉取（A6）；模板插值是字符串替换，不使用 `eval` / `new Function`。
- 画布与编辑器同文档，因此编辑器 UI 必须位于 Shadow DOM，避免画布脚本或粘贴内容通过选择器影响 UI；粘贴内容不执行任何脚本。
- 导出页外链自动补 `rel="noopener noreferrer"`；不注入内联事件；素材不出本机。

## 9. 迁移、回滚与兼容

### 9.1 工程版本

工程 JSON 就是 `Project` 的序列化（同一结构、同一字段名），文件后缀 `.wp.json`。导入（含 §2.1 的"工程 JSON 导入"入口与打开已有工程）走同一流程：

1. 读文件 → JSON 解析；解析失败即拒绝并保留原文件不动；
2. `schemaVersion` 缺失按 1 处理；与当前值不一致即拒绝并提示"工程版本不匹配"，不尝试迁移（v1 不建迁移表）；
3. 容量校验：文件 >5MB → E-PROJECT-SIZE；
4. 结构校验：必填字段存在、类型正确、`pages.length ∈ [1,3]`、`path` 唯一、每页节点数 ≤1000（E-NODE-LIMIT）；
5. 任一步失败都拒绝打开，回写错误码到界面，且不覆盖当前已打开的工程；
6. 导入不重新生成 `NodeId`/`AssetId`（保证同一工程多次导入导出的 id 稳定，便于 diff）。

### 9.2 片段版本

片段与工具同仓同版本，因此只校验存在性：`fragment.id` 在注册表中不存在 → E-FRAG-MISSING 阻断导出。不做版本比对（没有跨工程分发场景），不做 `fallbackHtml` 兜底，不迁移 `props`/`slots`。

### 9.3 Tailwind 版本

v1 锁定 v3.4 语义，不做 v3→v4 映射。升级 v4 时以 `parseUtilityClass()` 的输出为映射入口，重建一份映射表，不在字符串层面替换类名。

### 9.4 回滚

- 工程级：撤销栈（100 步）+ 单份自动存档；`report.json` 只作溯源（记录 `projectUpdatedAt`、`runtimeMode`），不提供"按产物回滚到某个工程版本"的入口，产物归档由使用方负责。
- 版本级：不做 schema 降级。

## 10. 测试计划

| 风险 | 用例 | 工具 / 断言 |
| --- | --- | --- |
| XSS 与脚本注入 | 12 组 payload：①`<script>alert(1)</script>` ②`<img onerror=alert(1)>` ③外链 `javascript:` 协议跳转 ④SVG 内 `<script>` ⑤`<iframe srcdoc=...>` ⑥跨域 SVG `<use>` 引用 ⑦`<div style="behavior:url(x.htc)">` ⑧`<div style="background:url(javascript:...)">` ⑨`<form action>`+`<input>` ⑩`<button onclick>` ⑪`<meta http-equiv=refresh>` ⑫`<img src="data:text/html;base64,...">` | 单元测试；断言全部剥离/转换并在报告里计数 |
| 往返丢真 | 5 个真实 tailblocks 片段 + 1 个内联 SVG 图标片段 | golden；比较维度：标签路径、属性集合（忽略顺序与注释/空白）、class token 顺序、文本内容；SVG 按"标签 + 属性集合"比较，不比较注释与空白 |
| 拖拽语义 | 跨栏移动、拒绝非法 slot、Esc 取消、边缘自动滚动、刷新后位置保持、拖入惰性容器触发 parseChildren | Playwright 6 例 |
| 文本编辑 | 双击文本 → 输入 20 字 → 断言树与画布一致；撤销一次回到原文；切页后合并窗口关闭 | Playwright |
| 导出 CSS | 3 个页面快照 | golden；断言无 `cdn.tailwindcss.com`、无 `wp-ui` 选择器、无 `data-wp-*`；两次导出比较范围按 §5.3 规则 6（排除 `report.json` 的 `generatedAt` 与 zip 内时间戳） |
| 几何一致性 | 3 档视口 × 全节点矩形，画布与预览 iframe 各采一次 | `FingerprintEntry` 配对；断言三档 `status` 分布；另造 2px 与 6px 两档打桩，断言分别为 `warn`（可导出）与 `block`（E-GEOMETRY 阻断）；打桩禁用 Service Worker 时断言 `previewSkipped: true` 且导出不被阻断 |
| 容量与导入 | 5.1MB 工程 JSON、单页 1001 节点、`schemaVersion:2`、结构缺字段四组 | 断言分别命中 E-PROJECT-SIZE、E-NODE-LIMIT、版本不匹配、结构校验失败，且当前工程不被覆盖 |
| 撤销栈 | 连续 120 次改间距 + 600ms 内连续输入 | 断言栈上限 100、连续输入合并为 1 条、撤销 100 次后不再回退 |
| 外链素材失败 | 打桩 `fetch` 超时与 403 | 断言保留外链、写 `referrerPolicy`、W-EXT-SRC 出现、导出不被阻断 |
| 粘贴路径降级 | Safari 风格 `text/html`（含多根注释、`<html>` 包裹） | 断言多根拆成同级节点、注释丢弃、纯空白文本丢弃、`parseStatus` 正确 |
| 性能 | 1000 节点页面拖拽 10s + 连续 20 次改间距 | 基准脚本；断言逐帧 ≤16ms、单帧脚本 P95 ≤8ms、样式生效 P95 ≤100ms |
| 运行时失效 | 打桩让探针 `paddingTop` 恒为 0 | 断言进入受限模式、意图编辑仍产生覆盖类、导出报告 `runtimeMode:"restricted"` |
| 存储失败 | 打桩 IDB 抛 `QuotaExceededError` | 断言红条出现、可导出 JSON、内存模式下次写入不再抛错且不重试 |
| preflight 一致性 | 导出一页 | 断言产物含 preflight（`h1` 被 reset）、画布内同样生效（画布探针 `h1` 的 margin 与产物一致）；不引入第二套 base |
| 动效降级 | 禁用 JS 打开导出页 | 断言全部内容可见、无 `opacity:0` 残留、无布局跳动 |
| 无障碍与链接 | 导出包 | 内部链接检查 0 断链；`/`、`/index.html`、`index.html`、`about.html`、`#pricing` 五种写法各一正例；图片 alt 与重复 id 由 E-ALT / E-DUPID 覆盖（不引入 axe-core 这类外部审计依赖） |

## 11. 风险与未决项

| # | 风险 | 影响 | 处置 |
| --- | --- | --- | --- |
| U1 | 交付形态已确认独立 SPA（用户 2026-12-07 答复），若后续要嵌入 Java 后台 | 需补鉴权、路由挂载、发布接口，约 +3 人日 | v1 不做嵌入预留改造；导出器写成纯函数（`Project` → 内存文件表），换壳时只替换 UI 层与打包出口 |
| U2 | 浏览器端 Tailwind 运行时（A8）对 `@apply` 类写法、插件类名的覆盖度 | 画布缺样式 | 第 1 周验证 20 个真实片段，缺失类记 W-TW-UNDEFINED 并在面板提示 |
| U3 | 导出 CSS 体积随片段数增长 | 可能超过 80KB 阻断线 | 压缩 + 未用类剔除；超限提示精简片段与动效 |
| U4 | 第三方图片 CORS 无法本地化 | 产物依赖外链 | W-EXT-SRC 提示，导出保留外链；不提供批量本地化入口。复查时机：若线上出现外链失效导致的破图投诉，再评估"服务端代理下载" |
| U5 | 片段含自定义主题色（如 `bg-brand-500`） | 画布与导出无色 | v1 不支持主题扩展，只给 W-TW-UNDEFINED 与"改用内置调色板"提示 |
| U6 | A3 不成立：存量页面无法按片段拆解 | 工具只能用于新建页面 | 第 2 周取 1 个真实页面做拆解试验，结论写回本文件 §11 的 U6 行（不另建文档） |
| U7 | Safari 17 粘贴的 `text/html` 结构差异 | 粘贴路径在 Safari 退化 | 集成测试覆盖；差异时降级为纯文本并提示 |
| U8 | 单文档架构下，画布 DOM 与编辑器共享同一个 document | 选择器污染、全局样式互串 | UI 全部在 Shadow DOM；导出前断言 CSS 无 `wp-ui` 选择器 |

## 12. 决策记录

| 决策 | 理由 | 代价 | 依据 / 假设 |
| --- | --- | --- | --- |
| 节点树 JSON 为唯一真源，DOM 是投影 | 面板直接写 DOM 会让导出、撤销、校验失去依据 | 每次编辑重渲染子树，需处理焦点保持 | 七镜头"长期技术债" |
| 支持粘贴任意 Tailwind HTML | 团队主素材来自 tailblocks 一类站点 | 净化与往返保真成本上升 | 用户说明；A7 |
| 未编辑子树保留 `rawHtml` 惰性解析 | 往返解析会改坏 SVG/注释/空白；大粘贴只解析被碰到的分支 | 树与 DOM 短暂不一致，需清晰的 `parseChildren` 边界 | §5.11；性能口径 |
| 单文档架构（画布 + Tailwind 运行时 + Shadow DOM 隔离 UI），不用隐藏 iframe | iframe 禁脚本则运行时不可执行，放脚本则形成两套渲染环境 | 需自证 UI 样式不混入导出（§10 断言） | iframe 方案的两条死路见 §4.3 备选 B；隔离口径见 §5.9 |
| 导出快照画布运行时的 CSS，而非离线编译 | 浏览器内无可用离线编译器；快照能保证画布与产物类覆盖一致 | 导出依赖画布运行时状态（E-SNAPSHOT 兜底） | A8 |
| 意图统一落覆盖类，Tailwind 节点另行改写 utility | 三条样式来源必须有确定优先级 | 两类节点产物不同，跨路径不做字节等价 | 分工表见 §5.4；同源断言见 §6.2 |
| 校验对象是最终 HTML 而非节点树 | 惰性子树不在树里，只有产物才是全集 | 校验前必须先渲染（多一次渲染开销） | 惰性 `rawHtml` 见 §5.11；校验流程见 §6.1 |
| 引入 `TextNode` | `<p>标题 <span>高亮</span></p>` 无法用叶子 `text` 表达 | 遍历与插入逻辑多一种节点类型 | 落点规则见 §5.6；节点类型见 §5.2 |
| 命令用节点级 patch，revert 由统一应用器生成 | `apply`/`revert` 双写必然漂移 | patch 路径需稳定寻址 | 快照与套用约定见 §5.12 |
| 动效只做 5 个预设 + 参数 | 时间轴约多 1/4 工作量 | 复杂动效后续扩展 | A2 |
| 拖拽用 Pointer Events 自研 | HTML5 DnD 无法控制拖拽图像与逐帧命中测试 | 自动滚动、阈值、取消逻辑自己写 | 工程判断 |
| 砍掉 `cssStrategy:"source"`、主题扩展、历史快照、批量本地化 | v1 无消费方，且各连带多处配套逻辑 | 受限模式下的出口变少（只剩阻断 + 提示） | 主题色只给 W-TW-UNDEFINED（§6.1）；受限模式出口见 §6.3 |
| 片段只校验存在性，不做版本比对 | v1 片段与工具同仓同版本，没有跨工程分发的错配场景 | 将来片段外发时需补版本校验 | 加载规则见 §9.2；`FragmentRef` 只存 id（§5.2） |

## 13. 附录：假设与成功判据（自包含）

| # | 假设 | 若不成立的影响 |
| --- | --- | --- |
| A1 | Chromium 最近两版本 + Safari 17+，不需兼容 IE/旧 Edge | 兼容旧浏览器需替换 Pointer Events 与容器查询，工作量 +30% |
| A2 | 3 周、1 名前端 + 0.5 名设计 | 不足则按 §2.1"可后置"栏逐项砍 |
| A3 | 门户现有页面可按片段拆解，不需重写整站 CSS | 需先做存量 CSS 治理，工期顺延 |
| A4 | 产物是静态 HTML/CSS/JS，不需服务端渲染或接口取数 | 动态区块需引入占位 + 构建期注入，契约复杂度上升 |
| A5 | 单页 ≤1000 节点、工程 ≤5MB、素材 ≤200MB | 超出需虚拟滚动与分片存储 |
| A6 | 片段与粘贴内容来源可控；片段只从本地目录加载 | 允许远程片段需沙箱与 CSP，安全范围翻倍 |
| A7 | 目标片段以 Tailwind v3.x 类名为准 | 若素材大量为 v4 写法，需升级编译器并建映射 |
| A8 | 浏览器端可运行 Tailwind v3.4 构建并对画布 DOM 生效 | 不可用则进受限模式（§6.3），画布无 utility 样式 |
| A9 | 交付形态为独立 SPA，宿主只取 zip | 若需嵌入后台，需补鉴权、路由、发布接口 |

成功判据（与概念简报一致）：

1. 从空工程到"header + 首屏 banner + 三栏卡片 + footer"，含真实图片、**其中两个区块来自粘贴片段**、一条入场动效，用时 ≤15 分钟（第三人按脚本复现计时）。
2. 粘贴 tailblocks 任取 5 个片段：可见元素数量与原站一致，主色与间距肉眼无差异，单片段粘贴到可交互 ≤1s。
3. 500 节点拖拽满足 §3 性能口径。
4. 导出包 `npx serve` 后：几何指纹最大偏差 ≤1px（**目标值**；§6.2 的阻断线是 4px，1–4px 只记 `warn`）；HTML 无 `data-wp-*` 与 `contenteditable`；不加载 Tailwind 运行时；CSS ≤60KB。
5. 选中任意节点后到达"改图片"或"改间距"控件 ≤3 次点击。
6. 粘贴含脚本的片段时脚本被剥离并给出可读报告。

