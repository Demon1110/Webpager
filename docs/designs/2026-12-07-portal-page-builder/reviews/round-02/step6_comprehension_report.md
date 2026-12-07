# 步骤 6 · 理解性评审报告（egm-comprehension）

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-comprehension |
| 步骤 | 6（comprehension） |
| 范围 | design_draft.md 与 concepts_brief.md 的可理解性、内部一致性、跨文档口径一致性；不核对代码 |
| 对象类型 | technical |
| 只读 | 是（未修改白名单外任何文件） |
| 隔离模式 | 隔离：未参考前置对话、其他评审报告或仓库源码 |
| 状态 | complete（三份允许文件均可读取） |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F6-01 | Major | design_draft.md §5.6 落点表"片段实例"行；§5.7 manifest 表 `slots[].allowedGroups` 行 | 同一字段"缺失"时两种相反判定：§5.6 写"`allowedGroups` 为空数组或缺省 = 不限"；§5.7 写"空数组 = 不限；缺失视为不允许任何拖入"。缺失该字段的 slot 到底允许拖入还是禁止拖入，第三人无法复现。 | §5.6 原文："`allowedGroups` 为空数组或缺省 = 不限；非空时必须包含该组名才允许落入"；§5.7 原文："`slots[].allowedGroups` 空数组 = 不限；缺失视为不允许任何拖入"。 | 统一缺失语义（缺失 = 不限，或缺失 = 禁止），两处文字对齐，并在 manifest 示例中给出对应缺省样例。 |
| F6-02 | Major | design_draft.md §6.1 校验器表 `W-ASSET-TOTAL` 行；`E-IMG-TOOBIG` 行 | "素材总量 >200MB"同时被定为 Warning（不阻断）与 Blocker（阻断），导出是否阻断无法判定。 | W-ASSET-TOTAL：触发条件"素材总量 >200MB"，级别 Warning（导出前统计，不阻断）；E-IMG-TOOBIG：触发条件"单文件 >20MB 或素材总量 >200MB"，级别 Blocker。总量超限命中两条码且级别冲突。 | 拆分单文件阈值与总量阈值：单文件 >20MB 走 Blocker；总量 >200MB 只保留一条码并明确其唯一级别。 |
| F6-03 | Major | design_draft.md §5.8 `NavItem` 注释；§6.1 校验器表 `E-NAV-LINK` 行 | `E-NAV-LINK` 既是 Warning 又是 Blocker，且触发条件未区分：§5.8 把空 label 记为"E-NAV-LINK 级 Warning"，§6.1 把 E-NAV-LINK 定为 Blocker、触发条件为 href 未命中页 path/anchor。 | §5.8 原文："label 去空白后非空（否则 E-NAV-LINK 级 Warning 并阻断该次添加）"；§6.1 原文："E-NAV-LINK｜带 href 的 a 或 NavItem 归一化后未命中任何页 path 或目标页 anchor｜Blocker"。 | 将"空 label"与"断链"拆为两个独立码（或明确 E-NAV-LINK 的唯一级别与唯一触发条件），两处对齐。 |
| F6-04 | Minor | design_draft.md §5.2 `AnimSpec.once` 注释 | `once` 仅说明 `trigger="scroll"` 时生效；`trigger` 枚举含 `load`/`scroll`/`hover`，hover 与 load 下 `once` 是否生效、动画是否重复播放未定义。 | §5.2 原文："`once: boolean; // trigger="scroll" 时生效`"；`trigger: "load" \| "scroll" \| "hover"`。 | 补充 load、hover 触发时 `once` 的取值约束与播放行为（如 hover 不重复、load 恒播放一次）。 |
| F6-05 | Minor | design_draft.md §5.1 `AssetMeta.mime` 注释；§6.4 外链 URL 行 | "导出后统一为 image/webp"与外链保留场景冲突：外链本地化失败时保留原 URL、未转 webp，此时 `mime` 记何值未说明。 | §5.1 原文："`mime: "image/png" \| "image/jpeg" \| "image/webp" \| "image/gif"; // 导出后统一为 image/webp`"；§6.4 原文："仍失败保留外链并写 referrerpolicy=\"no-referrer\"，给 W-EXT-SRC"。 | 明确外链未本地化资产的 `mime` 取值（如保留原格式或记 `image/webp` 之外的回退口径）。 |
| F6-06 | Minor | design_draft.md §11 风险表 U6 行 | U6 要求把拆解试验结论写回 `decision_record.md`，但该文件不在本次白名单内，也未列入评审包 §8 缺失引用清单，读者无法核对其归属与创建时机。 | §11 U6 原文："第 2 周取 1 个真实页面做拆解试验，结论写回 `decision_record.md` 的 U6 行（不另建文档）"；review_packet.md §8 缺失引用列表未包含 `decision_record.md`。 | 在草案中注明该文件归属（仓内路径/创建时机），或由评审包将其补入缺失引用清单。 |
| F6-07 | Nit | concepts_brief.md §5 成功判据第 4 条；design_draft.md §13 判据 4 | CSS 体积验收的规模前提不一致：简报带"10 个区块规模"前提，草案 §13 判据未带规模，而 §6.1 又给 60–80KB 的 Warning 区间，复现验收时基准规模不清。 | 简报原文："导出 CSS ≤ 60KB（10 个区块规模）"；草案 §13 判据 4 原文："导出包 npx serve 后：几何指纹最大偏差 ≤1px；……CSS ≤60KB"；§6.1："≤60KB 达标；60–80KB 记 W-CSS-BYTES"。 | 草案判据补回区块规模前提，或注明 60KB 对应的页面/片段规模口径。 |
| F6-08 | Minor | design_draft.md §5.11 规则 1；规则 2 | 多根 HTML 的处理边界不清：规则 1 说顶层多根"不做包裹、不丢弃"，规则 2 说"某层原始 HTML 存在多个根"时包一层 `<div data-wp-wrap>`。同为多根，何时不包裹、何时包裹，判定起算层级未定义。 | 规则 1 原文："每个顶层元素各自成为一个同级 ElementNode（多根粘贴不做包裹、不丢弃）"；规则 2 原文："若某层原始 HTML 存在多个根（例如手工构造的片段），解析时包一层 `<div data-wp-wrap=\"1\" style=\"display:contents\"></div>` 使其单根"。 | 明确包裹仅作用于惰性节点 `rawHtml` 的内部子树，粘贴顶层一律不包裹；或反之，统一两处口径。 |
