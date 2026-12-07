# Step 9 Readiness / Style 评审报告

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-readiness, egm-style（金鱼，未参加前置讨论） |
| 步骤 | 9（DetailedRange） |
| 范围 | D1 接口字段与错误码（§5.1–§5.4）；D2 导出静态化与失败路径（§6.1–§6.6）；D3 测试用例与风险对应（§10、§11）；D4 迁移与回滚（§9） |
| 对象类型 | technical |
| 只读 | 是（仅读取 review_packet.md 与白名单 design_draft.md；代码核对关闭，空仓不作为缺陷） |
| 隔离模式 | 金鱼隔离：不依据父对话、不读清单外文件 |
| 状态 | complete（无需额外文件即可形成判断；下文 finding 均基于 design_draft.md 可复现） |

评审口径：只判断"没参加讨论的工程师能否照此实现"，缺项指到具体字段/步骤；不写实现代码，不评价作者。

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F9-01 | Blocker | §5.2 `props`/`slots`、§5.3 规则4、§5.6 落点规则3、§9.2；D1 | 受控片段的 manifest（`fragment.json`）契约全文未定义：字段名、类型、必填项、`params` 取值类型（含 `richText`）、`slots`、`group`、`allowedGroups`、`fallbackHtml`、`scopeClass`、`version` 均被引用但无接口可照写。 | §4.2 称"props 由 manifest 声明"、"slots 由 manifest 声明"；§5.3 规则4 依赖 `richText` 类型参数；§5.6 规则3 依赖 `fragment.group` 与 `allowedGroups`；全文无 manifest schema 段落。 | 在 §5 补 manifest 接口定义（字段、类型、必填/可选、参数类型枚举、slot 名约束、版本字段）。 |
| F9-02 | Blocker | §5.2 `NodeBase.hidden: Breakpoint[]`；D1 | `Breakpoint` 类型未声明，合法断点枚举缺失。 | 示例仅给 `["sm","md"]`，未列出是否含 `base`/`lg`/`xl`，也未说明与 §5.4 断点变体（`hover:`/`md:` 等）的对应关系；实现者无法写白名单与校验。 | 补 `Breakpoint` 联合类型（如 `"sm"\|"md"\|"lg"\|"xl"`）及断点顺序表。 |
| F9-03 | Major | §5.2 `StyleIntent`、§5.4 落地规则；D1 | `SpacingToken`（`none\|xs\|sm\|md\|lg\|xl`）到具体 Tailwind 类名与 px 数值的映射表缺失。 | §5.4 称"映射到 Tailwind 类或 px"，但未给 `xs=?px`、`sm=?px` 等数值及对应类（如 `p-4`）；非 Tailwind 分支要写 `inlineStyle.paddingTop`，无数值无法落地。 | 补 token → { Tailwind 类, px } 对照表，覆盖 paddingY/paddingX/marginY/gap。 |
| F9-04 | Major | §5.2 `StyleIntent.background`；D1 | 背景字段分工未定义：`type=image` 时 `value` 存 URL 还是 `assetId`、`type=color` 时 `assetId` 是否必须为空，均未说明；`overlayOpacity` 取值范围也未给。 | 类型为 `{ type: "none"\|"color"\|"image"; value: string; assetId?: AssetId; overlayOpacity?: number }`，未按 `type` 分列必填/可选约束。 | 按 `type` 补字段约束：color→value 为颜色值；image→assetId 必填、value 取值语义；overlayOpacity 给范围（如 0–1）。 |
| F9-05 | Major | §5.2 `type Node = PageNode \| ElementNode`；§5.4 表格"FragmentNode"行；D1 | 术语与类型联合不一致：模型层只有 `PageNode`/`ElementNode`，片段实例是 `ElementNode` 带 `fragment` 非空（§4.2），但 §5.4 落地表把 `FragmentNode` 当成第三种节点类型分支。 | §4.2："两条入口产出同一种 `ElementNode` 结构，区别只在是否带片段元数据"；§5.2 联合类型无 `FragmentNode`；§5.4 第三行标题为 `FragmentNode`。实现者无法判断是否需要第三种节点类型。 | 统一术语：明确片段实例即 `ElementNode`（`fragment != null`），§5.4 行标签改为"片段实例（ElementNode + fragment）"。 |
| F9-06 | Major | §5.1 `Page.path`；§6.1 校验码表；D1 | `Page.path` "必须唯一"未配校验码、处理级别与定位方式。 | §5.1 要求 path 唯一，§6.1 九行码表无 path 重复对应条目；重复时是否阻断、定位到哪一页、返回哪个码均未给。 | 在 §6.1 补对应 E 码（如 E-DUP-PATH），写明级别（Blocker/Warning）与定位字段。 |
| F9-07 | Major | §6.1 码表；§5.2、§5.3 规则4、§6.4、§11 U5；D1/D2 | 正文已声明的不变量未进校验码表：① `text` 非空时 `children` 必须为空（§5.2）；② 本地图片 >20MB 直接拒绝（§6.4）；③ 片段模板多根 `F-MULTIROOT`（§5.3 规则4）；④ 未定义主题色 `W-TW-UNDEFINED`（§11 U5）。 | §6.1 表仅列 E-ALT/E-DUPID/E-NAV-LINK/E-FRAG-MISSING/E-RENDER/E-TW-TIMEOUT/W-BIG-IMG/W-EXT-SRC/W-SCRIPT；上述四项规则在正文出现但无统一码名、级别与处理方式。 | 把四项补入 §6.1 表，注明码名、级别（Blocker/Warning/Info）、处理与定位字段。 |
| F9-08 | Major | §6.2 步骤1、步骤2；§6.3；D2 | 导出静态化的执行位置自相矛盾：iframe 标注"不执行脚本"，步骤2 又要"等运行时完成一次编译"。 | §6.2 步骤1：隐藏 iframe `sandbox="allow-same-origin"`，不执行脚本；步骤2：等 Tailwind 运行时完成编译（rAF×2 + 轮询 `<style data-tw>`）。sandbox 未开 `allow-scripts` 时 iframe 内脚本不能运行，运行时究竟在父页面还是 iframe 内编译未说明。 | 明确 Tailwind 运行时的执行位置；若在 iframe 内编译，修正 sandbox 标记；若在父页面编译，说明 iframe 内 HTML 如何拿到编译结果。 |
| F9-09 | Major | §6.3 运行时不可用；D2 | 运行时启动探测的成功判定阈值未定义。 | 仅述"向探测元素写入 `p-4` 后读 computed `padding`"，未规定期望值（如 `paddingTop === 1rem`）、误差容忍、等待时序与超时；受限模式切换条件不可验收。 | 补探测断言（期望 padding 值/误差）、等待轮次或超时，以及判定失败后进入受限模式的触发点。 |
| F9-10 | Major | §6.4 图片处理；D2 | 图片压缩分支未覆盖中间档与小图升档：5–20MB 且边长 ≤4096 的本地图是否转 webp 未说明；`imageWidths` 档位大于原图尺寸时是否放大未说明。 | 现文：">5MB 或边长 >4096 时缩放至长边 2560、质量 0.85 转 webp；>20MB 直接拒绝"。落在中间区间（≤5MB、≤4096）是否压缩、是否转 webp 未给；srcset 档位与原图大小关系未约束。 | 补分支表：各文件大小/边长区间的处理动作；小图是否按原尺寸输出、不放大。 |
| F9-11 | Major | §6.6 树与画布一致性；§5.2 `rawHtml`；D2 | `RENDER-DRIFT` 计数未处理 `rawHtml` 惰性子树：未触达的子树在画布上没有对应 DOM 节点。 | §6.6："检测到 `data-wp-node` 数量与树节点数不一致，触发整页重渲染"；§5.2：未编辑子树保留 `rawHtml`、`children` 为惰性值。直接按全树节点数对比 DOM 数量，惰性分支必然误报漂移。 | 明确计数范围（仅已解析子树计入对比），或规定惰性节点在画布上的占位标记方式，避免假阳性。 |
| F9-12 | Major | §10 测试计划表；§6.3、§6.5、§9.1、§9.2、§11 U4、§12 决策记录；D3 | 测试行未与已声明的失败路径/风险一一对应，缺：① 运行时失败进入受限模式（§6.3）；② IDB 失败后 30s 重试持久化（§6.5，现用例只断言红条与导出 JSON）；③ 迁移失败拒绝打开并下载原始 JSON（§9.1）；④ 片段 major 不匹配兜底（§9.2）；⑤ 第三方图 CORS 失败与"批量本地化"按钮（U4）；⑥ standalone/embed 两套 base.css 分别测试。 | §10 表 8 行覆盖 XSS/往返/拖拽/段落编辑/CSS 静态化/性能/无障碍/存储打桩；§12 决策记录明确"两套基础 CSS 需分别测试"，但 CSS golden 仅一行；上述路径无对应用例行。 | 按缺项补测试行，写明工具、前置打桩方式与断言口径。 |
| F9-13 | Major | §10 第一行"粘贴内容带脚本/XSS"；D3 | "12 组 payload"仅列举 5 组，剩余 7 组未给出。 | 括号内列举 `<script>`、`onerror=`、`javascript:` href、SVG `<script>`、`<iframe srcdoc>` 共 5 例；12 组清单未列，实现与评审均无法核对覆盖度。 | 列出全部 12 组 payload，或改为"覆盖以下类别"并枚举类别清单。 |
| F9-14 | Minor | §10 第二行"渲染往返丢真"；D3 | "归一化空白后结构等价"的比较维度未定义。 | 未说明断言是否覆盖：标签路径、属性集合、class 顺序、文本节点、注释、`<svg>`/`<picture>` 子树；不同维度结论可能不同。 | 明确等价断言维度（标签树 + 属性集合 + class 顺序是否参与比较、注释/SVG 是否保留）。 |
| F9-15 | Minor | §3 性能约束；§10 性能行；D3 | 性能断言口径不一致：正文为"单帧脚本 ≤8ms"，测试行为"P95 帧脚本 ≤8ms"。 | §3："拖拽期间单帧脚本 ≤8ms"；§10："断言 P95 帧脚本 ≤8ms"。逐帧硬阈值与 P95 统计口径不同，基准脚本按哪个断言未明确。 | 统一口径：明确是逐帧硬上限还是 P95 统计阈值，并与 §3/§4.4 降级触发条件对齐。 |
| F9-16 | Major | §9.4 回滚；§7 `report.json` schema；D4 | §9.4 称导出物记录工程 `updatedAt` 与 `schemaVersion`，但 §7 的 report.json 字段清单无此二字段。 | §7：`report.json` 为 `{ generatedAt, pages, validations, assets, cssBytes, jsBytes, strippedScripts }`；§9.4："记录工程 `updatedAt` 与 schemaVersion，便于回溯"。产物结构与回溯要求不闭环。 | 在 report.json schema 补 `schemaVersion` 与 `projectUpdatedAt`（或等价字段），并在 §5.10 产物结构中注明。 |
| F9-17 | Major | §9.1 工程 schema 迁移；§9.2 片段版本；D4 | 迁移与版本比较规则有缺口：① 旧 JSON 缺 `schemaVersion` 时按哪个版本起迁未说明；② 迁移后是否做 schema 校验未说明；③ 片段版本只规定 major 不一致行为，1.x 内 minor/patch 差异是否静默放行未给规则。 | §9.1："从 `project.schemaVersion` 逐级升到当前版本"，无缺失默认值；§9.2："加载工程时若片段 major 不一致……"，未提 minor/patch。 | 补：缺省 schemaVersion 的处理、迁移后校验步骤；片段 semver 比较规则（major 阻断、minor/patch 兼容策略）。 |
| F9-18 | Minor | §7 回滚（最近 20 个快照）；§6.6 快照深拷贝；D4 | 快照超出 20 条时的驱逐规则缺失。 | §7："工程快照（最近 20 个，含时间与备注）"；§6.6："快照存整份 Project JSON 的深拷贝"。满 20 后是淘汰最旧、拒绝新快照还是覆盖当前，未说明。 | 补容量规则（如 LRU 淘汰最旧）与快照写入失败时的行为。 |
| F9-19 | Minor | §9.3 Tailwind 版本升级；D4 | v4 类名映射仅给 4 条例子，完整映射集与映射触发入口未界定。 | 列举 `shadow-sm→shadow-xs`、`shadow→shadow-sm`、`bg-opacity-*/text-opacity-*`→斜杠透明度、`flex-shrink-*→shrink-*`；"导入时按映射改写 classList"未说明覆盖工程 JSON 导入、粘贴 HTML 还是两者都走。 | 补完整映射类族清单；明确映射触发入口（工程加载/粘贴/导出前）与 `tw-mapping.ts` 调用点。 |
| F9-20 | Minor | §5.1 `Theme`/`Project`/`Page`/`AssetMeta`；D1 | 若干字段约束与默认值未定义：`Theme.tokens` 合法键集合；`fontStack` 默认系统字体栈的实际字符串；`Project.name`/`Page.title` 长度与字符约束；`origin="url"` 时 `sourceUrl` 是否必填、`origin="local"` 时可否留空。 | §5.1：`tokens: Record<string,string>` 键形如 `color.primary` 但无键名清单；`fontStack` 仅注"默认系统字体栈"；`AssetMeta.sourceUrl?` 未按 `origin` 约束必填性。 | 补默认主题常量（token 键集、默认字体栈、默认 maxWidth）与各字段长度/必填约束。 |
| F9-21 | Minor | §5.4 落地表第一行；D1 | "classList 中检测到 Tailwind 类"的检测规则未定义。 | 分支判定依赖"是否含 Tailwind 类"，但未说明按正则前缀、类名清单还是运行时样式判断；同一节点在 Tailwind/非 Tailwind 分支间选择不可复现。 | 补检测判定规则（匹配的类族前缀/正则范围，与 §5.4 类族映射表对齐）。 |
| F9-22 | Nit | §6.1 E-NAV-LINK、W-BIG-IMG；D1/D2 | 两处口径歧义：① E-NAV-LINK 触发对象写"站内导航/按钮 `href`"，按钮一般无 `href`，适用元素范围不清；② W-BIG-IMG 的 300KB 按哪一档宽度产物（-800/-1600）统计未注明。 | §6.1 表 E-NAV-LINK 条件："站内导航/按钮 `href` 指向不存在的 path 或 anchor"；W-BIG-IMG："单图导出后 >300KB"。 | 明确 E-NAV-LINK 适用标签（`a`/带 `href` 的元素）；注明 W-BIG-IMG 按最大档产物或两档分别判定。 |
| F9-23 | Nit | §5.2 `AnimSpec.preset`、`NodeBase.anim`；D1 | `preset: "none"` 与 `anim: AnimSpec \| null` 语义重叠，选用条件未说明。 | `anim` 可为 `null`，`AnimSpec.preset` 又含 `"none"`；两种"无动效"表示何时用哪一种、导出时是否等价，未给规则。 | 明确二选一分工（如无动效用 `anim=null`，`preset="none"` 仅用于片段参数占位），并注明导出等价性。 |
