# EGM 评审报告 · 第 7 步（design + structural + style）

| 项 | 内容 |
| --- | --- |
| 评审者 | EGM 金鱼（egm-design + egm-structural + egm-style） |
| 步骤 | 第 7 步 |
| 范围 | `design_draft.md`、`concepts_brief.md`（依据 `review_packet.md` §3 白名单） |
| 对象类型 | technical |
| 只读 | 是（未修改清单外任何文件） |
| 隔离模式 | 金鱼隔离：未读前置对话、历史轮次及同目录其他文档 |
| 状态 | complete |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F7-01 | Major | design_draft.md §5.12 `Command` 接口 | `patches: Patch[]` 中 `path: NodePath` 的 `NodePath` 类型全文未定义：寻址格式（节点 id 链、下标路径或其他）、patch 如何定位到树中节点均未给出，而撤销栈、命令合并、深比较抽查都依赖该寻址稳定。 | §5.12 接口块写 `{ path: NodePath; before: unknown; after: unknown }`；全文检索无 `NodePath` 类型定义；§12 决策记录称"patch 路径需稳定寻址"。 | 定义 `NodePath` 的具体结构（如根到节点的 id/下标数组），并说明 patch 寻址在节点复制、删除、跨页移动后的稳定规则。 |
| F7-02 | Major | design_draft.md §5.1 `Project.nav`、§5.10 片段表、§5.7 manifest、§5.2 片段实例字段 | 导航数据到三处片段（site-header、mobile-drawer、site-footer）的装配契约未定义：`Project.nav` 是独立的 `NavItem[]` 树，而片段实例只能通过 `props`/`slots` 接收数据（§5.2、§5.7 的 params 类型无 nav 类型）；nav 以何种形式传入 header、drawer 与 footer 是否与 header 共享同一数据实例、drawer 与 header 之间是 slot 嵌套还是两个独立片段实例，均未说明。 | §5.1 `nav: NavItem[]`；§5.10 表中 site-header/mobile-drawer/site-footer 的"被谁消费"列为"导航数据"；§5.7 params 枚举为 text/richText/image/number/boolean，无导航树类型；§5.2 `props`/`slots` 仅按 manifest 取值。 | 明确导航数据的注入方式（如片段 props 增加 nav 类型，或由渲染层按 `Project.nav` 填充三处片段），并说明 header 与 drawer 的实例关系与数据一致性来源。 |
| F7-03 | Major | design_draft.md §5.1 `Page.path`、§5.8 `normalizePath`、§6.1 E-DUP-PATH | 首页 path 的存储值与归一化口径不清：`Page.path` 注释示例仅为 `/` 或 `/about.html`，而 §5.8 `normalizePath` 把 `/`、`/index.html`、`index.html`、`./about.html`、`about.html` 归一；未明确首页 path 究竟存 `/` 还是 `/index.html`，也未明确 `/` 与 `/index.html` 在 E-DUP-PATH 判定中是否视为同一路径。导出目录树同时产出 `index.html` 与 `about.html`（§5.9），path 与文件名的映射规则未给出。 | §5.1 `path: string` 注释：`"/" 或 "/about.html"；唯一（E-DUP-PATH）`；§5.8 `normalizePath(p, currentPagePath)` 归一列举含 `/index.html`、`index.html`；§6.1 E-DUP-PATH 触发条件为"两个 Page.path 归一化后相同"；§5.9 产物树含 `index.html`、`about.html`。 | 明确首页 path 的规范存储值，给出 path 到导出文件名的映射规则，并在 E-DUP-PATH 口径中写明 `/` 与 `/index.html` 是否互斥。 |
| F7-04 | Major | design_draft.md §5.9 `Report`/`FingerprintEntry`、§6.2 受限模式与 embed 说明 | 报告接口缺字段：§6.2 要求报告记 `previewSkipped: true`（Service Worker 不可用）与 `skippedEmbed`（embed 模式不采指纹的页数），但 §5.9 `Report` 接口字段列表中没有这两个字段，指纹结构 `FingerprintEntry` 也未容纳预览跳过与模式跳过的计数。 | §5.9 `Report` 接口字段：schemaVersion、projectUpdatedAt、generatedAt、exportMode、runtimeMode、validations、geometryFingerprint、assets、cssBytes、jsBytes、strippedScripts；§6.2"报告记 `previewSkipped: true`"、"报告里只记 `skippedEmbed: true` 的页数"。 | 在 `Report` 接口中补 `previewSkipped?: boolean` 与 `skippedEmbed?: { pages: number }`（或等价计数结构），与 §6.2 口径对齐。 |
| F7-05 | Minor | design_draft.md §5.9 `ExportOptions`、§5.9 产物树 `utilities.css`、§6.2 步骤 2 | embed 模式是否产出 `utilities.css` 未明确：§5.9 称 embed"只注入 token 文件与组件样式"，但产物树中 `utilities.css` 仍列为快照 Tailwind 规则的文件；§6.3 只说明受限模式不产出 utilities.css，未说明正常模式下 embed 包是否包含快照的 utilities。 | §5.9 `ExportOptions.mode` 注释："standalone 注入 preflight；embed 只注入 token 文件与组件样式"；§5.9 目录树 `utilities.css 从画布运行时快照出的 Tailwind 规则`；§6.3 受限模式"不产出 css/utilities.css"；§6.2 步骤 2 快照 `<style data-tw>`。 | 明确 embed 包是否含 utilities.css：若不含，说明粘贴/内置片段中的 utility 类在 embed 页如何获得样式；若含，修正 §5.9 embed 注入范围的表述。 |
| F7-06 | Minor | design_draft.md §6.1 W-TW-UNDEFINED、§5.4 类族正则表、§11 U5 | 未定义调色板类名（如 `bg-brand-500`）同时被 §5.4 类族正则 `bg-<color>`/`text-<color>` 命中为 Tailwind 节点，又被 §6.1 W-TW-UNDEFINED 告警；意图改写在这类未定义色名上是否发射 utility token、发射后画布与导出是否无色、覆盖类是否兜底，处理路径未闭环。 | §5.4 类族正则表含 `bg-<color>`（背景色意图）、`text-<color>`（文本色意图）；§6.1 W-TW-UNDEFINED 触发条件"classList 中出现非默认调色板的颜色名"；§11 U5"片段含自定义主题色……v1 不支持主题扩展，只给 W-TW-UNDEFINED 与提示"。 | 明确未定义色名节点在意图改写与快照时的行为：是否跳过改写、是否生成兜底覆盖类、W-TW-UNDEFINED 与意图控件的交互顺序。 |
| F7-07 | Minor | design_draft.md §5.5 属性白名单、§5.2 `attrs`、§6.4 alt 流程、§6.1 E-ALT | 图片 alt 存在双来源风险：§5.5 属性白名单保留 `alt`，§5.2 `ElementNode.attrs` 可含 alt；而 alt 草案生成、确认流程与 E-ALT 判定全部基于 `AssetMeta.alt`/`altStatus`。节点 `attrs.alt` 与资产 alt 不一致时以谁为准、二者是否同步、同一资产被多个节点引用时 alt 是否共享，未定义。 | §5.5 属性白名单含 `alt`；§5.2 `attrs: Record<string, string>`；§6.4"粘贴/导入时按文件名……生成 alt 草案并置 pending……装饰图选纯装饰"；§6.1 E-ALT 以 `altStatus` 判定；§5.1 `AssetMeta.alt`/`altStatus`。 | 明确 alt 的唯一真源（建议归资产），规定节点 `attrs.alt` 在导入/渲染时是否保留、与资产 alt 的同步规则，以及多节点共用资产时的 alt 一致性。 |
| F7-08 | Minor | design_draft.md §5.9 `FingerprintEntry.viewport`、§6.2 断点临界 | 探索性断点记录无数据落点：§6.2 要求对 767/769、1279/1281 做"只写不做判定"的探索性记录，但 `FingerprintEntry.viewport` 类型为 `375 | 768 | 1280`，这四档探索性数值无法写入该结构，Report 接口也无单独字段承载。 | §5.9 `viewport: 375 | 768 | 1280`；§6.2"另对 767/769、1279/1281 做探索性记录（只写不做判定）"。 | 扩展 viewport 类型或在 Report 中增加探索性记录数组，明确探索性条目的 status 取值与不落判定的规则。 |
| F7-09 | Nit | design_draft.md §5.2 `AnimSpec.once` | `once` 字段在 `trigger="load"` 时被忽略，但面板录入层是否禁用/隐藏该控件、是否拦截录入，未说明；仅在数据契约注释里标注"忽略该字段"。 | §5.2 `once: boolean` 注释："scroll/hover 触发时生效……trigger='load' 恒只播一次，忽略该字段"。 | 补充面板交互规则：load 触发时 once 控件禁用并置灰，或在录入层直接忽略该字段写入。 |
| F7-10 | Nit | design_draft.md §5.1 `PageMeta.lang`、§5.1 录入入口注释 | `lang` 由页面设置面板可编辑，但取值枚举与校验规则未定义：是否限定 `zh-CN`/`en` 等 BCP-47 标签、非法值在导入/面板录入时如何处理，均未说明。 | §5.1 `lang: string` 注释：`"zh-CN"，写入 <html lang>`；§5.1 录入入口注释："标题、描述、语言三项"。 | 给出 lang 的取值范围与校验（白名单标签或 BCP-47 格式校验），并说明非法值的拒绝/回退行为。 |
| F7-11 | Nit | design_draft.md §5.1 `AssetMeta.mime`/`width`/`height` | mime 可为 `application/octet-stream`（类型未知），而 width/height 除 `origin="url"` 量取失败外必填 >0；未知类型的本地或 inline 资产如何量取宽高、量取失败时是否允许 0，未说明。 | §5.1 `mime` 枚举含 `application/octet-stream`；`width: number` 注释"仅 origin='url' 量取失败时为 0（W-IMG-NOSIZE），其余必填 >0"；`origin` 含 `local`/`url`/`inline`。 | 明确 local/inline 资产在解码失败或类型未知时的宽高处理（允许 0 并记 Warning，或拒绝录入），与 width/height 必填规则对齐。 |

## 备注

- `review_packet.md` §8 列出的缺失引用（`report.json`、`classGroups.ts`、`fragment.json`、各样例路径、`script.js`、`mobile-drawer.js`、`carousel.js`、`/__wp-preview/`、`motion.js`、`.wp.json`）均为待新建源码路径或导出产物，本次按文档自包含口径评审，未因文件不存在而标记 incomplete。
- 本轮未核对代码（与 `review_packet.md` §2"是否核对代码：否"一致）。
