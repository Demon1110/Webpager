# Step 5 评审报告：zoom_out / inventive_catalyst

| 项 | 值 |
| --- | --- |
| 评审者 | egm-zoom_out、egm-inventive_catalyst |
| 步骤 | 5 |
| 范围 | 全文件（review_packet.md + 白名单 2 文件） |
| 对象类型 | technical |
| 只读 | 是（未修改任何文件） |
| 隔离模式 | fresh-subagent-query-leak |
| 状态 | complete |

## 评审依据

- `docs/designs/2026-12-07-portal-page-builder/review_packet.md`
- `docs/designs/2026-12-07-portal-page-builder/design_draft.md`
- `docs/designs/2026-12-07-portal-page-builder/concepts_brief.md`

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F5-01 | Major | [zoom_out] concepts_brief.md §6「可观测性与 SRE」；design_draft.md §5.12「自动存档」、§6.6「存档恢复」 | 回滚存档保留份数两份文档直接矛盾：简报称工程快照保留最近 20 个，草案定为单份覆盖写且不做多版本历史。 | concepts_brief.md §6：「回滚靠工程快照（保留最近 20 个）」；design_draft.md §5.12：「自动存档：IndexedDB 单份覆盖写」，§6.6：「不做多版本历史（v2 迭代再看）」。 | 二选一写成单一口径：若 v1 只做单份，需在简报侧同步废弃「20 个快照」说法；若确需多份，草案需补多版本存档的数据结构与配额口径。 |
| F5-02 | Major | [zoom_out] concepts_brief.md §5 成功判据第 1 条；design_draft.md §13 成功判据第 1 条 | 首版演示路径中粘贴片段数量要求不一致：简报要求至少两个区块来自粘贴 Tailwind 片段，草案成功判据只要求至少一个粘贴片段。 | concepts_brief.md §5：「至少两个区块来自粘贴的 Tailwind 片段」；design_draft.md §13 判据 1：「至少一个粘贴片段」。 | 统一为同一数量门槛（两个或一个），并让 §13 判据与简报 §5 逐条对齐。 |
| F5-03 | Minor | [zoom_out] concepts_brief.md §8 A2；design_draft.md §5.10「v1 内置片段」表 | 受控片段首版数量口径未对齐：简报给的是 12–20 个（人力不足砍到 6 个），草案内置清单实列 8 个，且草案未说明 8 个对应哪一档口径。 | concepts_brief.md §8 A2：「片段库首版 12–20 个受控片段……砍到 6 个（header / banner / 卡片组 / 图文 / 导航 / footer）」；design_draft.md §5.10 表列 site-header、mobile-drawer、site-footer、hero-banner、feature-cards、image-text、carousel、text-block 共 8 个。 | 在草案 §5.10 或 §2.1 明确 v1 片段目标数量与 A2 砍档规则的对应关系，说明 8 个是否为最终清单或中间档。 |
| F5-04 | Minor | [zoom_out] concepts_brief.md §2「图片资源」、§5 成功判据；design_draft.md §6.4「图片处理」表 | 图片「按栏位裁切、导出合适宽度」在草案中无对应规则，草案只做长边缩放与格式转换，未承接裁切要求。 | concepts_brief.md §2：「自动读取尺寸、按栏位裁切，导出时生成合适宽度」；design_draft.md §6.4：「缩放至长边 1920，转 webp（0.85）」「单图不放大，原图小于 800px 时按原尺寸输出，不升档」，全表无裁切/栏位宽度映射规则。 | 明确 v1 是否保留按栏位裁切：保留则补栏位宽度档位与裁切落点；不保留则在简报侧把「按栏位裁切」从目标中移除。 |
| F5-05 | Minor | [zoom_out] concepts_brief.md §2「给节点挂入场动效与交互」；design_draft.md §5.2 `AnimSpec.trigger` | 动效触发类型口径不一致：简报列出 hover / click / 滚动三种触发，草案枚举只有 load / scroll / hover，click 触发无落点。 | concepts_brief.md §2：「hover / click / 滚动触发」；design_draft.md §5.2：`trigger: "load" \| "scroll" \| "hover"`。 | 明确 click 是否作为节点动效触发：若否，简报改为 hover/scroll；若是，在 `AnimSpec` 枚举与面板控件中补 click 及其参数（如作用元素）。 |
| F5-06 | Minor | [zoom_out] concepts_brief.md §5 成功判据第 3 条；design_draft.md §7「性能」 | 简报中的长任务阈值（≤50ms）未落到草案可观测指标，草案只定义了单帧脚本与样式延迟两个阈值。 | concepts_brief.md §5：「长任务 ≤50ms，单帧脚本 ≤8ms」；design_draft.md §7：「拖拽期间单帧脚本 >16ms 记 FRAME-BUDGET；样式生效延迟超过 100ms 记 STYLE-LATENCY」，无长任务（Long Task）阈值与计数口径。 | 在 §7 补长任务判定阈值与事件名（如 LONG-TASK），或在简报侧删除 50ms 长任务口径。 |
| F5-07 | Minor | [zoom_out] concepts_brief.md §4「技术栈 / 平台」；design_draft.md §3「现状与约束」、§4「方案与备选」 | 简报明确技术栈为 Vite + TypeScript，草案作为 technical 设计未承接构建工具与语言约束，实施时缺少环境基线。 | concepts_brief.md §4：「浏览器端单页应用，Vite + TypeScript；编辑画布使用原生 DOM」；design_draft.md §3 现状表与 §4 方案均未提及 Vite、TypeScript 或构建产物形态。 | 在草案 §3 约束表补技术栈基线（Vite 版本区间、TypeScript、原生 DOM 渲染），与简报 §4 对齐。 |
| F5-08 | Minor | [zoom_out] design_draft.md §2.1 范围表「交互片段」行；§5.11 静态降级规则表「标签页」行；§5.10 内置片段清单 | 标签页在范围表中列为可后置（v1 不做），但降级表的人工改进入口指向「carousel/tabs 类片段」，而 tabs 片段不在 v1 内置清单内，v1 用户无该入口可点。 | design_draft.md §2.1：「交互片段：轮播、移动端抽屉（标签页后置）」；§5.11：「标签页……同上，指向 carousel/tabs 类片段」；§5.10 内置清单无 tabs 类片段。 | 降级提示改为只指向 v1 存在的片段（如 carousel），或在 §5.10 清单中补 tabs 占位并标注后置状态。 |
| F5-09 | Minor | [zoom_out] design_draft.md §4.4「降级判定」第 2 条；§6.2 第 7 条；§10「几何一致性」用例 | 几何指纹存在两套阈值表述：第 3 天降级切片用 ≤4px，正式验收用 ≤1px；草案未说明 4px 仅为切片期阈值、不放宽最终导出阻断线，第三人复计时可能误用。 | design_draft.md §4.4：「画布与导出的几何指纹偏差 ≤4px」；§6.2：「≤1px 通过；1–4px 记差异并列出前 10 个节点；>4px 阻断导出」；§10：「断言最大偏差 ≤1px」。 | 在 §4.4 注明 4px 为第 3 天降级切片的临时口径，最终导出阻断与 golden 断言仍以 §6.2 / §10 的 1px 为准。 |
| F5-10 | Major | [inventive_catalyst] design_draft.md §5.2 `ElementNode.props`；§5.7 `params[].type` 枚举 | 片段参数类型与节点 `props` 存储类型不匹配：manifest 参数含 image / link / richText 三类，但 `props` 值类型只允许 string / number / boolean，image 参数的 assetId、link 参数的结构、richText 的 HTML 无类型落点。 | design_draft.md §5.2：`props: Record<string, string | number | boolean>`；§5.7：`params[].type` 枚举为 `text / richText / image / link / number / boolean`，其中 image 参数（§5.7 示例 `image: 背景图`）按 §5.6/§6.4 应挂 assetId，link 与 richText 也非标量。 | 扩展 props 值联合类型（如 `string \| number \| boolean \| { assetId: AssetId } \| { href, label } \| { html: string }`），或在节点结构上为 image/link/richText 参数单独定义字段，并在 §5.3 渲染插值处注明取值方式。 |
| F5-11 | Minor | [zoom_out] design_draft.md §5.11「DOM 到树的分界」步骤 1–2 | 剪贴板内容含多个并列顶层元素时的处理未定义：步骤 1 称「顶层粘贴元素整体成为一个 ElementNode」，但未说明多根 DOM 是包一层容器、拆成多个兄弟节点，还是只取首根。 | design_draft.md §5.11 步骤 1：「顶层粘贴元素整体成为一个 ElementNode」；步骤 2：「其子树默认不展开」；§5.6 落点规则只描述插入到某容器 children，未定义多根粘贴的归一化形态。 | 补一条多根粘贴规则：明确包裹容器标签、是否允许拆为多节点插入，以及对应 §5.5 白名单标签约束。 |
| F5-12 | Minor | [inventive_catalyst] design_draft.md §6.3「运行时不可用（受限模式）」表；§5.4 意图落地规则 | 受限模式下，粘贴进来的 Tailwind utility 类在画布无样式回显，草案只禁用类名编辑器并显示常驻提示条，未给用户识别/修正这些无样式类的处置路径。不确定：受限模式是否仍对 classList 做未定义类提示（W-TW-UNDEFINED），文档未说明该告警在受限模式下是否继续。 | design_draft.md §6.3：「类名 token 编辑器 禁用，提示『运行时未就绪』」「所有节点落覆盖类（有样式、可导出）」；§6.1 W-TW-UNDEFINED 未标注受限模式下是否产出。 | 明确受限模式下 classList 的可见性策略：是否在面板只读列出原始 token、是否继续报 W-TW-UNDEFINED，以及用户回到正常模式前如何处置无样式的 utility 类。 |
| F5-13 | Nit | [inventive_catalyst] design_draft.md §4.2「双路径如何统一」；concepts_brief.md §6「创造性催化剂」 | 两条入口在草案中仅单向汇合：粘贴节点无法固化为本地受控片段再进片段库复用；简报的创造性判断强调存量片段应直接变成素材库，草案缺少一条「粘贴片段 → 另存为片段」的回流回路。 | design_draft.md §4.2 表只区分受控片段路径与粘贴路径的元数据差异，全章无把粘贴节点导出/登记到 `fragments/<id>/` 的接口；concepts_brief.md §6：「把工具定位成『HTML 片段的排版外壳』……存量片段直接变成素材库」。 | 若 v1 不做回流，在 §2.1 非目标或 §11 风险中显式记录「粘贴片段不可另存复用」；若作为后置项，补一条片段固化的输入输出（节点树 → template.html + fragment.json）概要。 |
