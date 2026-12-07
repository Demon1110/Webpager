# Step 7 · 批评者评审（round-02）

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-design + egm-structural + egm-style |
| 步骤 | 7 |
| 范围 | FeatureRange：F1 编辑主链路（§4.1、§5.1–5.3、§5.6、§5.12）；F2 样式落地与 Tailwind 静态化（§5.4、§6.2、§6.3）；F3 粘贴净化、片段与导航模型（§5.5、§5.7、§5.8、§5.10、§5.11）；F4 导出校验、资源、动效与存储（§5.9、§6.1、§6.4、§6.5、§6.6）；F5 范围、迁移、测试与跨文档一致性（§2、§9、§10、§11、§13、concepts_brief.md） |
| 对象类型 | technical |
| 只读 | 是 |
| 隔离模式 | fresh-subagent |
| 状态 | complete |

## 覆盖声明

- 已读：review_packet.md、design_draft.md（全文）、concepts_brief.md（全文）
- 未读：清单外文件（无）

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F7-01 | Major | [design] §6.1 校验码表，E-IMG-TOOBIG 行 vs W-ASSET-TOTAL 行 | “素材总量 >200MB”被同时定义为 Blocker 与 Warning：E-IMG-TOOBIG 触发条件含“素材总量 >200MB”且级别 Blocker；W-ASSET-TOTAL 触发条件也是“素材总量 >200MB”，级别 Warning 且“不阻断”。同一条件两套级别，导出前统计时无法判定是否阻断。 | §6.1 E-IMG-TOOBIG：“单文件 >20MB 或素材总量 >200MB｜Blocker｜资产 id”；W-ASSET-TOTAL：“素材总量 >200MB｜Warning（导出前统计，不阻断）”；§3 约束“素材总量 ≤200MB（A5）”。 | 明确总量超限的唯一归属：要么 E-IMG-TOOBIG 只管单文件、总量超限归 W-ASSET-TOTAL 不阻断，要么总量超限也阻断并删除 W-ASSET-TOTAL 的不阻断表述。 |
| F7-02 | Major | [structural] §5.6 落点表 vs §5.7 manifest 表，slots[].allowedGroups 行 | `allowedGroups` 缺省语义两处冲突：§5.6 写“空数组或缺省 = 不限”；§5.7 表写“空数组 = 不限；缺失视为不允许任何拖入”。manifest 字段缺省（undefined）时究竟不限还是拒绝一切拖入，实现口径不一致。 | §5.6：“allowedGroups 为空数组或缺省 = 不限；非空时必须包含该组名才允许落入”；§5.7：“slots[].allowedGroups｜string[]｜否｜空数组 = 不限；缺失视为不允许任何拖入”。 | 统一缺省口径：明确缺失字段与空数组是同一含义（都不限，或都拒绝），并在 §5.6 与 §5.7 使用同一句表述。 |
| F7-03 | Major | [design] §5.11 粘贴与解析规则，规则 1 vs 规则 2 | 多根 HTML 的包裹策略前后不一致：规则 1 规定顶层多根“不做包裹、不丢弃”，各自成为同级 ElementNode；规则 2 又规定“某层原始 HTML 存在多个根”时包一层 `display:contents` 的 `data-wp-wrap`。两条规则的触发层级（顶层粘贴 vs 惰性子树内部）与判定标准未区分，实现时无法判断何时拆成同级节点、何时包裹。 | §5.11 规则 1：“每个顶层元素各自成为一个同级 ElementNode（多根粘贴不做包裹、不丢弃）”；规则 2：“若某层原始 HTML 存在多个根（例如手工构造的片段），解析时包一层 `<div data-wp-wrap="1" style="display:contents"></div>` 使其单根……也不进节点树”。 | 写明规则 2 的适用层级（仅惰性 `rawHtml` 子树内部解析时），并确认顶层多根永不包裹；同时说明包裹层在 `parseChildren()` 之后是否、以及如何映射回节点树。 |
| F7-04 | Major | [design] §5.7 manifest params 表 vs §6.1 E-FRAG-PARAM | 片段参数取值越界没有校验口径：manifest 声明了 `text.maxLength`、`number.min/max` 约束，但 E-FRAG-PARAM 只覆盖“required 参数缺值”和“image 参数 assetId 不存在”；文本超长、number 越界触发哪条校验码、是否阻断导出，全文未定义。 | §5.7 示例：`"title": { ..., "maxLength": 40 }`、`"count": { ..., "min": 1, "max": 6 }`；§6.1 E-FRAG-PARAM：“`required` 参数缺值或 `image` 参数的 assetId 不存在｜Blocker｜节点 id + 参数 key”。 | 补充越界校验：定义文本超长、数字越界的校验码（复用 E-FRAG-PARAM 或新增）、级别与定位字段（节点 id + 参数 key + 越界值）。 |
| F7-05 | Minor | [design] §5.3 规则 6 vs §5.9 Report 结构、§6.2 第 6 步 | 导出一致性规则的覆盖范围未界定：规则 6 要求 export 重复渲染“字节级一致（无随机 id、无时间戳、素材路径稳定）”，但 `report.json` 含 `generatedAt: ISODate`，zip 文件名含 `yyyyMMdd-HHmm` 且“文件时间戳固定为导出时刻”。规则 6 是否覆盖报告时间戳与 zip 元数据未写明，两次导出能否字节一致存在两种理解。 | §5.3 规则 6：“`export` 模式下同一节点重复渲染必须字节级一致（无随机 id、无时间戳、素材路径稳定）”；§5.9 `Report.generatedAt: ISODate`；§6.2 第 6 步：“打包 zip（文件名 `<project>-<yyyyMMdd-HHmm>.zip`，文件时间戳固定为导出时刻）”。 | 界定规则 6 的一致性边界（仅 `renderNode`/`renderDocument` 产物与 CSS，还是整个导出包）；若报告与 zip 元数据允许变化，在规则 6 中显式排除。 |
| F7-06 | Minor | [structural] §5.2 ElementNode 接口 | `props` 与 `slots` 在接口中为必填字段（无 `?`），注释却写明“仅片段实例”；非片段粘贴节点（`fragment: null`）上这两个字段是省略、置空对象还是必填空对象，类型层面未定义，序列化与类型收窄时各写一套。 | §5.2：`props: Record<string, PropValue>; // 仅片段实例`、`slots: Record<string, Node[]>; // 仅片段实例`；同接口 `fragment: FragmentRef | null`。 | 将 `props`、`slots` 标为可选（`?`），或在类型联合中把片段实例单独拆成 `FragmentElementNode`，使非片段节点不携带这两个字段。 |
| F7-07 | Minor | [structural] §5.1 AssetMeta.mime | `mime` 类型联合含 `image/png | image/jpeg | image/webp | image/gif`，注释称“导出后统一为 image/webp”；导入期与导出前该字段保存原始 MIME 还是已覆盖为 webp，语义未对齐，判断素材类型时可能读到过期值。 | §5.1：`mime: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; // 导出后统一为 image/webp`。 | 明确 `mime` 记录的是导入期原始类型还是导出类型；若导出时才转换，字段名或注释应区分原始类型与导出格式。 |
| F7-08 | Minor | [style] §5.8 NavItem 注释 | “children 深度 ≤2”的计数基准不明：根节点算第 0 层还是第 1 层未写，“超过自身这一层即不再允许 children 非空”中“自身这一层”指代不清；第三层（孙节点）能否再含子项，实现者会得到两种不同判定。 | §5.8：“校验：children 深度 ≤2（超过自身这一层即不再允许 children 非空）”。 | 写清层级路径，例如“根 → 子 → 孙共三层，孙节点的 children 必须为空”，并给出合法/非法树各一例。 |
| F7-09 | Minor | [design] §6.1 E-NODE-LIMIT vs §5.11 粘贴流程 | 触发节点上限时的拒绝粒度未定义：E-NODE-LIMIT 在导入、粘贴、导出前阻断，但粘贴是一次性插入多个顶层节点，超限时整批拒绝、部分插入还是插入到上限为止，规则未写；导入侧 §9.1 为整份拒绝，粘贴侧口径缺失。 | §6.1 E-NODE-LIMIT：“任一页节点数 >1000｜Blocker（导入、粘贴、导出前）”；§5.11：“若粘贴目标是某个容器则插入其 `children`，否则插到当前页根末尾”。 | 定义粘贴/拖入超限时的原子行为（整批拒绝并提示，还是按上限截断），与导入侧“整份拒绝、不覆盖当前工程”的口径保持一致或显式区分。 |
| F7-10 | Minor | [design] §5.2 parseStatus vs §5.11 规则 5 | `parseError` 节点的解除路径未定义：节点进入 `parseError` 后保留 `rawHtml`、禁止内部落点、给 E-PARSE 阻断导出，但用户侧如何恢复（重新解析、手动删除、替换节点）没有任何动作路径描述。 | §5.2：`parseStatus?: "ok" | "parseError"`；“`parseError` 时保留 `rawHtml` 且禁止落点”；§5.11 规则 5：“解析失败……节点进入 `parseError` 状态：保留 `rawHtml`，画布显示占位并给 E-PARSE，禁止在其内部落点”。 | 补充 parseError 节点的可执行恢复路径（如面板提供“重试解析 / 删除节点 / 重新粘贴”动作），并说明重试是否再次走 `sanitizeHtml()` 与 `parseChildren()`。 |
| F7-11 | Nit | [structural] §11 风险表 U6 行 | U6 要求“结论写回 `decision_record.md` 的 U6 行”，该文件不在本次评审白名单内，也未出现在 review_packet.md §8 的缺失引用清单中；引用是否已存在、由谁维护，金鱼无法核对。 | §11 U6：“第 2 周取 1 个真实页面做拆解试验，结论写回 `decision_record.md` 的 U6 行（不另建文档）”；review_packet.md §8 缺失引用清单未列 `decision_record.md`。 | 由人确认 `decision_record.md` 的位置与归属；若为评审台账文件，在评审包缺失引用清单中补登。 |
| F7-12 | Minor | [structural] §5.9 Report 接口 | `Report.schemaVersion` 只标注类型 `number`，未固定取值；对照 `Project.schemaVersion: 1`，报告自身版本未来如何演进、当前导出报告应写哪个版本号，无口径。 | §5.9：`interface Report { schemaVersion: number; ... }`；§5.1：`schemaVersion: 1`。 | 为 `Report.schemaVersion` 固定当前取值（如 `1`），与 `Project.schemaVersion` 同样写成字面量并说明不匹配时的处理。 |

## 未覆盖范围

- 未审实现就绪度细节（字段完备性、失败重试编码、迁移步骤可操作性）——属 Step 9 DetailedRange 范畴。
- 未核对仓库代码与路径是否存在——评审包 §2 注明本次“是否核对代码：否”。
