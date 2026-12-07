# Step 8 · egm-zoom_out 评审报告（防御性设计与 YAGNI）

| 字段 | 值 |
| --- | --- |
| 角色 | egm-zoom_out（侧重防御性设计与 YAGNI） |
| 步骤 | 8 |
| 评审范围 | 全文件（whole-file） |
| 对象类型 | technical |
| 只读 | 是（未修改任何源文件） |
| 隔离模式 | fresh-subagent-query-leak |
| 状态 | complete |
| 评审包 | `docs/designs/2026-12-07-portal-page-builder/review_packet.md` |
| 依据文件 | `design_draft.md`、`concepts_brief.md`（manifest.json read_list） |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F8-01 | Minor | `design_draft.md` §5.1 `AssetMeta.origin` 取值 `"local" \| "url" \| "inline"`；§5.1 注释“inline = 来自 data:image/*；落盘后产物形态与 local 相同”；§6.4 “`data:image/*` 导入期解码落盘为本地资产” | 资产三态枚举里的 `inline` 是为“data URI 是否需要保留来源身份”这一尚未发生的需求预留的机制。当前流程在导入期即解码落盘，产物形态与 `local` 一致；枚举同时携带 `sourceUrl`、`origin` 与消费口径区分，是为“将来可能需要追溯 data URI 来源”兜底。评审包内无任何功能点要求区分 data URI 与本地文件，也无证据表明体积统计、面板展示或导出需要该身份。 | §5.1 `AssetMeta` 字段注释；§6.4 数据 URI 落盘规则；§5.9 `Report.assets.origin` 仅按落地文件统计。 | v1 把解码后的 data URI 归入 `local`，删除 `origin: "inline"` 分支；若将来确有来源追溯需求再补枚举。 |
| F8-02 | Minor | `design_draft.md` §5.7 `ParamSpec.min?: number`、`max?: number`；§6.1 `W-FRAG-PARAM` “number 越 min/max（导入与工程加载时按边界裁剪并记此码）”；§10 容量与导入用例未列 number 越界 | number 参数在 v1 片段清单中仅 `count` 一例（§5.7 示例，min 1 / max 6），面板输入层已直接约束。设计仍为“导入外部工程 JSON 时 number 越界”预留边界裁剪、Warning 记录与校验码链路；但 v1 是单机 + 工程 JSON 交换，没有证据表明会有他人产出越界 number 的工程文件流入，工程 JSON 本应由本工具写出。这套裁剪 + Warning 是为假想的外部脏数据做的防御。 | §5.7 参数类型表；§6.1 W-FRAG-PARAM 行；§2.1 协作口径“单机 + 工程 JSON 交换”。 | v1 导入时对 number 参数越界按结构校验失败拒绝（与其他必填/类型错误同口径），不做自动裁剪 + Warning 分支；待确有外部工程文件流转场景再补。 |
| F8-03 | Nit | `design_draft.md` §5.7 manifest 字段表 `version: string`，约束 `X.Y.Z`；§5.7 表注“仅供人读与变更追溯，v1 不做版本比对”；§9.2 “片段与工具同仓同版本，只校验存在性，不做版本比对” | manifest 强制一个语义化版本号字段（必填、格式约束），但运行时与校验器都不读取它，也不存在跨工程、跨仓库分发场景。该字段是为“将来片段外发时做版本比对”预留的扩展位；当前同仓同版本条件下，填写与校验版本号不产生任何运行价值。 | §5.7 `version` 行；§9.2 片段版本；§4.2 “自建片段由开发者在 fragments 目录下写 fragment.json”。 | v1 manifest 去掉必填 `version`，需要变更追溯时由目录/git 提交记录承担；待片段确有外发场景再引入版本字段。 |
| F8-04 | Minor | `design_draft.md` §5.9 `ExportOptions.includeReport: boolean`（默认 true，false 时不写 report.json）；§5.9 产物清单固定含 `report.json`；§7 可观测性把自检报告列为 v1 能力 | 导出接口提供“不产出自检报告”的开关，但 v1 内没有任何调用方或成功判据要求精简产物包、剔除报告。报告本身是 §1.2 口径与 §6.1 校验结果的载体，默认产出；`includeReport=false` 是为假想的“只要纯净静态站、不要自检清单”的消费方预留的配置项，评审包内无证据支持该需求。 | §5.9 `ExportOptions`；§2.1 导出行“静态站点 zip + 自检报告”；concepts_brief §5 自检报告要求。 | v1 导出固定产出 report.json，去掉 `includeReport` 开关；若后续确有纯净包分发需求再拆选项。 |
| F8-05 | Minor | `design_draft.md` §6.6 “IndexedDB 写入失败（配额、隐私模式）：切内存模式，顶部常驻红条‘未保存’，提供‘立即导出工程 JSON’，每 30s 重试一次写入”；§10 存储失败用例打桩 `QuotaExceededError` 断言 30s 后重试被调用 | IndexedDB 失败后的“每 30s 重试一次写入”是为“失败可能瞬时恢复（如临时配额释放、隐私模式退出）”预留的自愈机制。但 v1 是单机编辑会话，隐私模式/配额耗尽这类状态在单次会话内通常不会自行解除；设计包内无证据表明用户会在会话中途切换浏览器模式或释放配额。周期性重试构成常驻后台定时任务与对应测试断言，当前缺少该风险会自行恢复的依据。 | §6.6 存储与一致性；§10 存储失败用例；§3 约束“无服务端存储，工程数据存 IndexedDB 并可导出 JSON”。 | v1 检测到 IDB 失败后进入内存模式并常驻提示，不做周期重试；用户导出 JSON 或刷新后重新初始化存档即可；待有证据表明失败可在会话内恢复再补退避重试。 |
| F8-06 | Nit | `design_draft.md` §5.3 `FragmentRegistry`：`groupOf(id)` 缺失返回 `""`、`scopeClassOf(id)` 缺失返回 `""`、`paramsOf(id)` 缺失返回 `[]`、`slotsOf(id)` 缺失返回 `[]`；§5.6 片段实例“按 fragment.id 查，缺失时按 ''” | 注册表对四类查询都约定了缺失兜底返回值，但 §6.1 已有 `E-FRAG-MISSING`（fragment.id 在注册表中不存在即 Blocker，阻断导出）。运行期能渲染到落点/面板阶段的片段实例，其 id 理应已通过存在性校验；这些空串/空数组兜底是为“注册表查询失败但未被 E-FRAG-MISSING 拦截”的不一致状态预留的防御分支，包内未给出该状态可发生的路径证据。 | §5.3 `FragmentRegistry`；§6.1 E-FRAG-MISSING 行；§5.6 片段实例组归属规则。 | 注册表查询在存在性校验未通过时直接抛错/走 E-FRAG-MISSING，不返回空兜底值；若评审后确有历史工程引用缺失片段的导入路径，再补兜底。 |
| F8-07 | Minor | `design_draft.md` §5.1 `AssetMeta` mime 含 `"application/octet-stream"`；§5.1 注释“外链本地化失败、保留原 URL 时记 application/octet-stream（此时不写 width/height，并给 W-IMG-NOSIZE）”；§5.1 消费点①按 mime 决定导出扩展名（.webp/.svg/.bin） | 为“外链图片本地化失败”这一已被降级为保留外链的场景，仍定义了一种二进制资产 mime 与 `.bin` 扩展名导出分支。但 §6.4 明确外链失败时“放弃本地化，保留外链 + no-referrer”，产物里该资产是 URL 引用而非落盘文件；`.bin` 落盘分支在该路径上不会产生本地文件。该 mime 取值与扩展名映射是为“将来可能把失败外链也落盘为通用二进制”预留的扩展位，当前需求内无对应落盘动作。 | §5.1 `AssetMeta.mime`；§6.4 外链行“放弃本地化，保留外链”；§5.9 产物 `assets/` 目录仅放本地图片。 | 外链失败资产不写入本地 `mime`/扩展名分支，仅记 `sourceUrl` 与 `origin:"url"`；待确有通用二进制落盘需求再补 octet-stream 类型。 |
