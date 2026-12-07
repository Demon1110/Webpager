# 第 9 步评审报告 · readiness / codebase_details / style

| 项 | 值 |
| --- | --- |
| 角色 | egm-readiness + egm-codebase_details + egm-style |
| 步骤 | 9 |
| 评审范围（DetailedRange） | review_packet.md §3 允许阅读清单（白名单，共 2 个文件）：`docs/designs/2026-12-07-portal-page-builder/design_draft.md`、`docs/designs/2026-12-07-portal-page-builder/concepts_brief.md` |
| 对象类型 | technical |
| 只读 | 是（未修改任何文件） |
| 隔离模式 | fresh-subagent-query-leak |
| 状态 | complete |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F9-01 [readiness] | Major | design_draft.md §5.12「命令、撤销与存档」Patch / PatchSnapshot 代码块（interface Patch 结束括号后至 type PatchSnapshot 一行下方） | `interface Patch` 闭合后，`type PatchSnapshot = ...` 类型别名之下仍残留一个孤立的右花括号，该 TypeScript 契约片段无法直接通过语法解析；执行者若照此实现快照结构，需先手工判断哪个括号多余。 | 代码块内 `interface Patch {...}` 已有结束 `}`；类型别名行下方另有一行不以任何声明开头的 `}`；§5.12 规定 `applyCommand` 为唯一写入口，快照类型是命令实现的直接依据。 | 删除类型别名后多余的右花括号，使代码块内只保留 `Patch` 接口与 `PatchSnapshot` 类型别名两条顶层声明。 |
| F9-02 [readiness] | Major | design_draft.md §5.3 `SlotSpec` 接口 对照 §5.7 字段表「slots[].required」行、§5.7 manifest 示例、§6.1 W-SLOT-EMPTY | `SlotSpec` 类型只声明 name / label / allowedGroups / maxItems，未声明 `required` 标志；但 manifest 示例中 slot 带 `"required": true`，字段表规定 required 默认 false，校验器 W-SLOT-EMPTY 又以"必填 slot 为空"为触发条件。注册表读取方在类型层拿不到该标志，必填 slot 的占位提示与校验无法按契约落地。 | §5.3 SlotSpec 接口无 required 字段；§5.7 表「slots[].required：boolean，否，默认 false」；示例 JSON `"required": true`；§6.1 W-SLOT-EMPTY 行触发条件为"片段实例的必填 slot 无子节点"。 | 在 `SlotSpec` 增加 `required?: boolean`（缺省 false），与 manifest 字段表及校验口径对齐。 |
| F9-03 [readiness] | Minor | design_draft.md §5.3 `ParamSpec` 接口 对照 §5.7 manifest 参数示例 | 参数默认值在示例中出现（text / boolean / number 均有 `default`），但 `ParamSpec` 类型与 §5.7 字段表均未列出 `default` 字段及其取值类型；片段实例化时面板取默认值的契约未定义。 | 示例 `"default": "标题"`、`"default": false`、`"default": 3`；`ParamSpec` 字段为 key / label / type / required / maxLength / min / max，无 default；§5.7 字段表也无 default 行。 | 在 `ParamSpec` 补 `default?: PropValue`（取值类型随 type 约束），并在 §5.7 字段表补对应行。 |
| F9-04 [readiness] | Minor | design_draft.md §5.5 `sanitizeHtml` 返回值 `convertedButtons` 对照 §5.9 `Report` 接口、§6.1 W-SCRIPT | 按钮被转换为 span / a 的计数或清单在 Report 顶层字段中无对应落点；文档仅由 W-SCRIPT 说明"去掉了按钮交互"，未规定 convertedButtons 聚合到哪个字段或哪条 ValidationRecord.detail 键名，自检报告口径不完整。 | §5.5 签名返回解构含 `convertedButtons`；Report 计数字段为 strippedScripts / strippedTags / strippedAttrs / strippedStyles / strippedComments，无按钮转换项；§6.1 W-SCRIPT 定位列为"次数"。 | 明确 convertedButtons 的报告落点（Report 新增字段，或规定写入 W-SCRIPT 的 detail 键名），与其他剥离计数同口径。 |
| F9-05 [style] | Minor | design_draft.md §5.7 字段表 version 行（表格行下方的孤立续行） | version 单元格语义重复：表格行已含"仅供人读与变更追溯，v1 不做版本比对（片段与工具同仓同版本）"，其后又残留一行以"；"开头的片段"；仅供人读，v1 不做版本比对（§9.2）"，且该行不构成合法表格行结构。 | 表格行单元格文本与残留片段语义重复；残留行不以 `|` 开头、仅结尾带 `|`，markdown 解析下脱离表格。 | 删除残留续行，把版本口径合并进 version 单元格。 |
| F9-06 [style] | Minor | design_draft.md §6.4 图片处理表（"裁切"行之后、`data:image/*` 行） | 表格在"裁切"行后被一段散文（内联 SVG `data:image/svg+xml` 口径）打断，随后的 `| data:image/* | ... |` 行成为脱离原表的残行；markdown 解析下会形成两张表，内联 SVG 说明与 data:image 行的归属需读者自行合并。 | "裁切"行后出现空行与非表格段落，之后才再次出现表格行；§5.5 图片行与 §6.4 该行均讲 data:image 落盘口径，本应同表。 | 将内联 SVG 口径并入表格对应行，或把 `data:image/*` 行移回散文之前，保持单表结构。 |
| F9-07 [style] | Minor | design_draft.md §5.5「URL scheme」行 对照 §6.4 末段（内联 SVG 一行） | scheme 白名单枚举为 `data:image/(png|jpeg|webp|gif);base64`，未含 `svg+xml`；§6.4 又称"内联 SVG 的 `data:image/svg+xml` 同样在 scheme 白名单内"。两处清单未对齐，实现者无法判断 svg+xml 是否过 §5.5 scheme 白名单。 | §5.5 scheme 行枚举值不含 svg+xml；§6.4 明确 svg+xml 在白名单内并走本地 svg 资产链路；§5.5 图片行只笼统写 `data:image/*`。 | 在 §5.5 scheme 行补入 `data:image/svg+xml`，或注明 svg+xml 按 §6.4 专门链路处理，消除两处枚举差。 |
| F9-08 [codebase_details] | Minor | design_draft.md §5.4 类族正则表行、§6.1 W-TW-UNDEFINED 行 对照 §3 现状表与评审包缺失清单 | 文档以"单一来源 / 色名表"口吻引用 `src/editor/tailwind/classGroups.ts`、`src/editor/tailwind/palette.ts`，但 §3 声明仓库为空仓、无现有源码，这两个路径在评审包缺失清单内；契约处未标注它们属待新建脚手架文件，存在被误读为复用现有实现的歧义。 | §3 现状表："代码：空仓，无框架、无构建配置、无设计系统"；文首引文称下文源码路径均为待新建；manifest missing 列出 classGroups.ts、palette.ts。 | 在两处引用处注明文件随工程脚手架新建，或在 §3 待新建路径清单中显式列出这两个模块。 |
| F9-09 [style] | Nit | concepts_brief.md §2 控件枚举 对照 design_draft.md §1.2 面板控件集合 | 简报"选中任意节点后可改"枚举为文本 / 链接 / 图片 / Tailwind 类名 / 间距 / 配色 / 圆角 / 对齐 / 显隐，未含"动效"；设计 §1.2 同构控件集合含"动效"。简报动效另列于后续独立条目，两处枚举口径不一致，易被核对为控件缺项。 | 简报 §2 控件枚举无动效；设计 §1.2 括号内枚举含动效；简报 §2 另有"给节点挂入场动效与交互"独立条目。 | 在简报控件枚举中补"动效"，或注明动效见后续条目，使两处集合表述一致。 |
