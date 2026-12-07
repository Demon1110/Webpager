# 步骤 9 评审报告：readiness / codebase_details / style

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-readiness + egm-codebase_details + egm-style |
| 步骤 | 9 |
| 范围 | 仅评审白名单内三份文档自身的完整性、一致性与表述风格；不核对代码（评审包 §2：是否核对代码 = 否） |
| 对象类型 | technical |
| 只读 | 是（未修改白名单外任何文件） |
| 隔离模式 | 金鱼隔离：未阅读父对话、其他报告或仓库源码 |
| 状态 | complete（三份必需文件均可读取） |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F9-01 | Major | design_draft.md §5.6「片段实例」行 vs §5.7 表 `slots[].allowedGroups` 行 | 两处对 `allowedGroups` 缺省语义直接矛盾：§5.6 写「`allowedGroups` 为空数组或缺省 = 不限」；§5.7 写「空数组 = 不限；缺失视为不允许任何拖入」。实现者无法判定一个未声明 `allowedGroups` 的 slot 是否接受拖入节点。 | 同文档两节对同一字段缺省值给出相反规则；可逐字对照 §5.6 第 348 行与 §5.7 第 390 行。 | 统一为单一语义（推荐：缺失与空数组均视为不限，或均视为不允许），并在两处写同一句口径。 |
| F9-02 | Minor | design_draft.md §5.8 NavItem 校验注释 | 导航层级限制「children 深度 ≤2（超过自身这一层即不再允许 children 非空）」表述不可复现：「自身这一层」未指明是第几层，无法判断第三层子项是否被允许。 | §5.8 第 397–398 行；枚举判定边界未量化为层数。 | 改为可计数口径，如「根项 → 一级子项 → 二级子项，二级子项不得再有 children」。 |
| F9-03 | Minor | design_draft.md §13 成功判据 4 vs §6.2 第 7 条、§10 几何一致性行 | 几何偏差验收口径未对齐：成功判据要求「几何指纹最大偏差 ≤1px」，而 §6.2 与 §10 允许 1<δ≤4 记 Warning 后继续导出，仅 δ>4 阻断。未说明 ≤1px 是目标值还是阻断线。 | §13 第 733 行写 ≤1px；§6.2 第 569 行三档（≤1 通过、1–4 Warning、>4 阻断）；§10 第 671 行打桩 2px 断言 Warning。 | 在成功判据中标注「≤1px 为目标，1–4px 为可接受 Warning 档」，或把判据改为与阻断线一致。 |
| F9-04 | Minor | design_draft.md §5.9 `FingerprintEntry.pass` 注释 | Warning 档（1<δPx≤4）下 `pass` 字段取值未定义：接口注释只写 `pass: boolean; // deltaPx <= 1`，未说明落在 1–4px 档时 `pass` 为 true 还是 false，报告消费者无法据该字段区分「通过 / 警告 / 阻断」。 | §5.9 第 457–464 行；§6.2 第 569 行三档判定未回填到字段语义。 | 补充三档枚举（如 `pass / warn / fail`）或在 `pass` 注释中明确 Warning 档取值并由 `detail` 标记档位。 |
| F9-05 | Nit | concepts_brief.md §4 技术栈行 | 假设引用错配：「以 Tailwind v3.4 类名语义为准（A7），v4 独有写法不保证（A8）」，但 v4 写法兼容性对应的是 A7，A8 描述的是浏览器端 Tailwind 运行时可用性。 | concepts §4 第 38 行 vs §8 假设表 A7（类名版本）、A8（运行时可用）。 | 将末尾「（A8）」改为「（A7）」。 |
| F9-06 | Minor | design_draft.md §4.1 第 3 条「样式层」 vs §5.4 意图落地表 | §4.1 概述称「节点级意图统一落成 `.wp-n-<id>` 覆盖类」，§5.4 分工表则规定 Tailwind 节点的间距 / gap / 对齐 / 圆角 / 文本色改写 utility 类，仅背景 / maxWidth 落覆盖类。概述与契约节口径不一致，易误导实现者把 utility 改写路径误做成覆盖类。 | §4.1 第 77 行「节点级意图统一落成覆盖类」；§5.4 第 286–290 行三节点形态分工表。 | 在 §4.1 概述中注明「Tailwind 节点的可类名表达意图改写 utility，其余意图落覆盖类」，与 §5.4 对齐。 |
| F9-07 | Minor | design_draft.md §6.3 受限模式第 2 条边界 vs §5.9 `cssBytes` / §6.1 W-CSS-BYTES | 受限模式导出仍产出空的 `css/utilities.css`，但未说明该空文件是否计入 `report.json.cssBytes` 与 60KB / 80KB CSS 体积判定口径，受限模式下体积阈值如何统计存在歧义。 | §6.3 第 590 行；§5.9 第 442 行 `cssBytes`；§6.1 第 554、557 行 W-CSS-BYTES 与阻断线。 | 明确空 utilities.css 是否计入 cssBytes，并在受限模式下说明体积统计范围。 |
| F9-08 | Minor | concepts_brief.md §5 第 4 条 vs design_draft.md §6.1 CSS 体积口径 | 概念简报的 ≤60KB CSS 判据绑定「10 个区块规模」前提，设计草案 §6.1 / §4.4 的 60KB 达标线与 80KB 阻断线未回填对应区块 / 素材规模，体积阈值缺乏可复现的规模基准。 | concepts §5 第 46 行「导出 CSS ≤60KB（10 个区块规模）」；design §6.1 第 554、557 行只给字节数区间，未绑定规模。 | 在 design §6.1 补注 60KB / 80KB 对应的区块数或节点数基准。 |
