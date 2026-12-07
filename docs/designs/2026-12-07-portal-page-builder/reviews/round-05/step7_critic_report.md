# Step 7 评审报告（egm-design + egm-structural + egm-style）

| 项 | 内容 |
| --- | --- |
| 角色 | egm-design + egm-structural + egm-style |
| 步骤 | 7 |
| 评审范围（FeatureRange） | 对象类型 technical；code_check=否（只评文档自身完整性，不核对仓库代码）；白名单文件：`docs/designs/2026-12-07-portal-page-builder/design_draft.md`、`docs/designs/2026-12-07-portal-page-builder/concepts_brief.md` |
| 隔离模式 | fresh-subagent-query-leak |
| 对象类型 | technical |
| 只读 | 是（未修改任何文件） |
| 状态 | complete |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F7-01 [design, structural] | Major | design_draft.md §4.2 双路径统一表，"产物同构性"行粘贴路径列（约第 94 行） | 该列写"间距/圆角/对齐/配色改写 utility 类；背景落覆盖类"，把"配色"列入 utility 改写；但 §1.2 判定口径 2 与 §5.4 落地表规定颜色（背景色/文本色）一律落覆盖类，不改写 `bg-*`、`text-<color>`。同一意图在两处给出两条互斥产物路径。 | §4.2 表"产物同构性"行；§1.2 第 2 条；§5.4 "颜色（背景色 / 文本色）"列与"颜色不进类族"段 | 把 §4.2 粘贴路径列的"配色"移到覆盖类一侧，与 §5.4 分工表对齐，仅保留间距/圆角/对齐改写 utility 类。 |
| F7-02 [structural] | Major | design_draft.md §5.12 命令、撤销与存档，`type PatchSnapshot` 定义之后（约第 598–599 行） | TypeScript 代码块中 `type PatchSnapshot = Node \| { parentId: NodeId; index: number };` 下一行存在一条孤立的 `}`，接口 `Patch` 已在上方闭合，该括号为多余残留，代码块语法不完整。 | §5.12 代码块：`interface Patch { ... }` 闭合后紧接注释与 `type PatchSnapshot`，随后单独一行 `}` | 删除该孤立 `}`，使代码块可被 TypeScript 语法解析。 |
| F7-03 [structural, style] | Minor | design_draft.md §5.7 片段 manifest 表，`version` 行约束列（约第 443 行） | 约束列文字重复残留："X.Y.Z；仅供人读与变更追溯，v1 不做版本比对（片段与工具同仓同版本）；仅供人读，v1 不做版本比对（§9.2）"，两句同义表述叠在同一格内。 | §5.7 表 version 行；§9.2 已单独说明不做版本比对 | 合并为一句，删除重复分句，保留一处 §9.2 交叉引用。 |
| F7-04 [structural] | Minor | design_draft.md §6.4 图片处理表末尾（约第 706 行） | `data:image/*` 一行表格（"导入期解码落盘为本地资产，从 attrs 移除 src"）悬挂在 §6.4 主表之后、未挂在任何表头之下，脱离了表体；同章 §5.5"图片"行另有一条内联 data URI 规则，两处边界未对齐。 | §6.4 表格行末；§5.5 表"图片"行 | 将该行并入 §6.4 主表对应行，或明确标注它是 §5.5 规则的补充说明，避免悬空表格行。 |
| F7-05 [structural] | Minor | design_draft.md §12 决策记录，"依据 / 假设"列（约第 808、810、811、812、813、816、817 行） | 多处依据写作 `voided-round-01 F5-01/F7-04/F9-08`、`F5-04/F5-06`、`F5-02`、`F5-03`、`F5-25`、`F8-01–F8-10`、`round-03 F5-02` 等历史 finding 编号；这些编号对应的评审报告不在本包白名单内，第三人无法按"位置 + 依据"复核所引裁决。 | §12 表各行"依据 / 假设"列；评审包 §3 白名单仅含 draft 与 brief | 决策依据改引本文自包含章节（如 §5.4、§5.11、§5.12、§6.2），历史 finding 编号不作为可复核依据出现在交付文档中。 |
| F7-06 [design] | Minor | design_draft.md §5.8 导航模型注释（约第 456 行）对照 §6.1 校验表 W-NAV-LABEL 行（约第 647 行） | §5.8 写"label 去空白后非空，否则 W-NAV-LABEL 并阻断该次添加"，§6.1 把 W-NAV-LABEL 级别定为 Warning（不阻断导出）；"阻断该次添加"是面板层拒绝写入动作，还是校验层阻断产物，两层语义未区分，易被理解为 Warning 也阻断导出。 | §5.8 NavItem 校验注释；§6.1 W-NAV-LABEL 行级别列 | 明确划分：面板层空 label 拒绝入栈（不产生命令）与导出期 Warning 是两个环节，并在 §6.1 注明该 Warning 不阻断导出。 |
| F7-07 [design] | Minor | design_draft.md §5.1 AssetMeta 注释（约第 174–175 行）对照 §6.4 外链回退行 | 注释称 mime 之一用途为"决定导出文件扩展名（.webp/.svg/.bin）"，但 `origin="url"` 本地化失败时资产保留外链、不落盘，此时并不生成扩展名文件；`.bin` 扩展名映射仅适用于落盘资产，注释未排除外链回退情形，导出文件表如何登记该资产未说明。 | §5.1 AssetMeta.mime 注释①；§6.4 "外链拉取后 >20MB"与"导出"回退行 | 在扩展名用途注释中注明外链回退资产不生成落盘文件、不映射扩展名，仅登记 URL 与 referrerPolicy。 |
| F7-08 [design] | Minor | design_draft.md §5.6 落点规则末段 对照 §5.7 SlotSpec.allowedGroups 示例 | 非片段节点（粘贴元素、文本、页面根）组名恒为 `"inline"`；§5.7 示例 slot `allowedGroups: ["card", "text"]` 未含 `"inline"`，文档未说明这类 slot 是否永远拒绝普通粘贴节点与文本节点落入，组名白名单与非片段 `"inline"` 组之间的匹配关系存在未澄清的缺口。 | §5.6 "片段实例"行组名规则；§5.7 manifest 示例 slots[0].allowedGroups | 明确 `allowedGroups` 不含 `"inline"` 时非片段节点是否禁止落入；若允许，需在示例或规则中补 `"inline"` 为保留组名。 |
