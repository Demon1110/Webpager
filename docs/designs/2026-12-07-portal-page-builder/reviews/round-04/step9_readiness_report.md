# 步骤 9 评审报告 · readiness + codebase_details + style

| 项 | 值 |
| --- | --- |
| 评审者 | egm-readiness + egm-codebase_details + egm-style |
| 步骤 | 9 |
| 范围 | 全文件（design_draft.md、concepts_brief.md） |
| 对象类型 | technical |
| 只读 | 是 |
| 隔离模式 | 白名单隔离（仅 review_packet.md / design_draft.md / concepts_brief.md） |
| 状态 | completed |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F9-01 | Major | design_draft.md §4.2 表「产物同构性」行（粘贴路径列）；对照 §5.4 落地表与「颜色不进类族」段 | 粘贴路径一栏写「间距/圆角/对齐/配色改写 utility 类；背景落覆盖类」，即文本色走 utility 类改写；但 §5.4 规定 Tailwind 节点与非 Tailwind 节点的文本色、背景色一律落覆盖类，不改写 `bg-*`、`text-<color>`，且「配色」在 §1.2 口径 1 中定义为背景色 + 文本色。两条口径对「文本色落在哪」给出相反结论。 | §4.2 表第 94 行；§5.4 落地表第 319–323 行、类族正则表段第 355 行；§1.2 口径 1 第 24 行。 | 统一为 §5.4 口径：粘贴路径的文本色与背景色均落覆盖类，§4.2 表该行改写为「间距/圆角/对齐改写 utility 类；背景色与文本色落覆盖类」。 |
| F9-02 | Major | design_draft.md §5.7 manifest 表 version 行；§9.2；§12 决策记录「片段版本只比 major」行 | 三处片段版本口径互相矛盾：§5.7 写「工程加载时只比较 major（§9.2）」，§12 写「片段版本只比 major」，而 §9.2 写「只校验存在性……不做版本比对（没有跨工程分发场景）」。到底加载时是否比对 major 无法确定。 | §5.7 第 419 行；§9.2 第 714 行；§12 第 775 行。 | 选定一种口径并三处对齐：若不比对版本，删除 §5.7「只比较 major」与 §12「只比 major」表述；若需比 major，在 §9.2 写明比较规则与不匹配处置（拒绝/警告/裁剪）。 |
| F9-03 | Minor | design_draft.md §6.1 校验码表，E-FRAG-MISSING 两行 | 同一校验码 `E-FRAG-MISSING` 在表中连续出现两次：一行定位「节点 id」，另一行定位「节点 id + 片段 id」，触发条件文字相同，属于重复登记且定位口径不一致。 | §6.1 第 589–590 行。 | 合并为一行，定位列统一写「节点 id + 片段 id」，删除重复行。 |
| F9-04 | Major | design_draft.md §6.1 CSS 体积口径段；§6.1 校验码表 | 体积口径规定「>80KB 直接阻断导出」，但校验码表只登记了 Warning 级的 `W-CSS-BYTES`（60–80KB），没有为 >80KB 阻断档登记对应的 `E-*` 校验码；`Report.validation` 的阻断项无法在报告中复现。 | §6.1 第 613 行；校验码表第 606 行仅有 `W-CSS-BYTES`；§5.9 `ValidationRecord.code` 取值 E-*/F-*/W-*。 | 在 §6.1 表中补一行 >80KB 阻断档的 `E-*` 码（如 `E-CSS-BYTES`），级别 Blocker，定位列为字节数，并在 §5.9 报告字段口径中保留该码。 |
| F9-05 | Minor | design_draft.md §5.1 PageMeta 注释（第 163、165 行） | 同节内矛盾：第 163 行规定 v1 语言固定 `zh-CN`、「页面设置面板不提供语言项」；第 165 行录入入口注释却写面板含「标题、描述、语言三项」，且 `PageMeta` 接口只有 `description` 字段，无语言字段。 | §5.1 第 163 行；第 165 行；`PageMeta` 接口第 160–162 行。 | 删除第 165 行注释中的「语言」，改为「标题、描述两项」，与固定语言决策和接口字段对齐。 |
| F9-06 | Minor | design_draft.md §5.7 标题；§5.10 片段目录段；§5.10 scopeClass 段 | 片段清单文件名口径不一致：§5.7 标题与 §5.10 目录清单均写 `fragment.json`，而 §5.10 scopeClass 段写「写死在 `manifest.json` 的 `scopeClass` 字段里」。 | §5.7 第 392 行；§5.10 第 520 行；§5.10 第 535 行。 | 统一文件名（建议 `fragment.json`），把第 535 行的 `manifest.json` 改为同一名称。 |
| F9-07 | Minor | design_draft.md §5.12 `Patch` 接口 | `before` / `after` 字段类型标注为 `unknown`，未定义可逆快照的数据结构（是整节点快照、子树快照还是属性集）；`applyCommand` 正向套 `after`、撤销套 `before`，但契约层面无法核对 do/undo 携带的内容是否可还原。 | §5.12 `Patch` 接口第 554–561 行；`applyCommand` 说明第 572 行。 | 为 `before`/`after` 定义具体快照类型（如 `NodeSnapshot`：节点浅拷贝 + 子节点 id 序列 + slot 归属），或明确二者复用既有 `Node`/`Patch` 结构。 |
| F9-08 | Minor | design_draft.md §5.5 属性白名单；§8 外链补 rel 段 | 外链锚点是否写入 `target="_blank"` 未定义：白名单允许 `target`、`rel`，§8 只规定外链自动补 `rel="noopener noreferrer"`，未规定何时补 `target="_blank"`、相对链接与锚点是否保持当前页打开。 | §5.5 属性白名单第 365 行；§8 第 697 行。 | 在 §5.5 或 §8 明确：绝对 URL 外链是否固定写 `target="_blank"`，站内路径与 `#anchor` 是否不写 target。 |
| F9-09 | Nit | design_draft.md §2.1、§5.9、§13 A9；concepts_brief.md §2、§4 | 交付形态术语混用：多处称「独立 SPA」，但 §3 技术栈明确「无路由库」，产物为静态 HTML/CSS/JS 站点；SPA 通常隐含前端路由，与 v1 单页/多页静态打包口径需澄清。 | §2.1 第 40 行；§5.9 `ExportOptions` 注释第 452–453 行；§3 技术栈第 69 行；concepts_brief.md §2 第 22 行、§4 第 37 行。 | 统一称谓为「独立静态站点（静态 zip 交付）」；若保留 SPA 说法，在 §2.1 注明此处 SPA 仅指浏览器端单文档应用、不含客户端路由。 |
| F9-10 | Minor | design_draft.md §5.8 E-NAV-LINK anchor 集合段；§6.1 E-NAV-LINK 行 | 跨页锚点校验口径衔接不清：§5.8 prose 写「对该页节点树做一次 `renderDocument` 后取所有带 id 元素」，未明确 `/about.html#pricing` 这类跨页链接应取目标页的 id 集合；§6.1 行写的是「目标页 anchor」。 | §5.8 第 444 行；§6.1 第 588 行。 | 在 §5.8 写明：站内路径链接对照 `pages[].path`，带 `#` 的链接先归一化出目标页，anchor 集合取该目标页渲染后的 id 列表。 |
