# 步骤 8 · 中间态 Zoom-out 评审报告（防御性设计 / 无消费方字段 · YAGNI 剪枝）

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-zoom_out |
| 步骤 | 第 8 步（intermediate zoom-out） |
| 范围 | 专盯新增的防御性设计与无消费方字段，按 YAGNI 剪枝；只评设计，不评作者 |
| 对象类型 | technical |
| 只读 | 是（未修改除本报告外的任何文件） |
| 隔离模式 | 白名单三文件：review_packet.md、design_draft.md、concepts_brief.md；未读清单外任何文件 |
| 状态 | complete |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F8-01 | Minor | design_draft.md §5.9 `interface Report`（`schemaVersion` 字段） | 报告格式版本号在 v1 固定写 1，工程侧不建迁移表、不做 schema 降级，也无读取方按该值分支；属为后续演进预留的防御位，v1 无消费方。 | §5.9 注释“报告格式版本，与 Project.schemaVersion 独立演进，v1 固定写 1”；§9.1“v1 不建迁移表”；§9.4“不做 schema 降级”。 | v1 删除 `Report.schemaVersion`；格式确需演进时再加。 |
| F8-02 | Minor | design_draft.md §5.9 `interface Report`（`projectUpdatedAt` 字段） | 该时间戳仅作溯源回显；§9.4 明确 report.json 不提供按产物回滚入口、产物归档由使用方负责，v1 界面与逻辑均未读取该时间做判断。 | §9.4“report.json 只作溯源……不提供‘按产物回滚到某个工程版本’的入口，产物归档由使用方负责”；§7 可观测性清单未列该字段的消费面板。 | 导出报告不写该字段，或在 §7/§9.4 指明读取方。 |
| F8-03 | Minor | design_draft.md §5.1 `interface AssetMeta`（`mime` 联合类型） | 本地素材落盘必为 webp（svg 保持 svg）；外链保留原 URL，渲染解析只取 `AssetResolution.src`，全文未见按 mime 选择解码、转码或标签分支。png/jpeg/gif/avif/octet-stream 除报告回显外无消费点。 | §5.1 注释“本地素材落盘后 mime 必为 image/webp（svg 保持 image/svg+xml，不转码）”；§6.4 外链“失败保留外链”；§5.3 `AssetResolution` 无 mime 字段。 | v1 将 mime 收敛为 webp/svg 两态；若保留多档，需补出按 mime 分支的消费点。 |
| F8-04 | Minor | design_draft.md §5.1 `interface AssetMeta`（`origin` 联合类型中的 `"inline"`） | 注释称 inline 落盘后按 local 处理但不改写 origin；全文渲染、校验、容量统计均未区分 inline 与 local，`Report.assets.origin` 仅回显该值，状态位无消费方。 | §5.1 注释“inline = 来自 data:image/*，落盘后按 local 处理但不改写 origin”；§5.5“data:image/* 落盘为 origin:'inline' 资产”；§6.4“导入期解码落盘为本地资产”。 | 落盘后将 origin 归一为 local，去掉 inline 态；或指明区分 inline/local 的消费逻辑。 |
| F8-05 | Minor | design_draft.md §5.4 `interface UtilityToken`（`arbitrary` 字段） | `parseUtilityClass()` 返回该标志，但同族整组替换规则 1–4 与面板只读徽标逻辑均未读取 arbitrary；任意值 token 的处理路径在 v1 设计中未使用该标志。 | §5.4 改写规则 1–4；规则 4“未命中任何已知族的 token 不参与改写，在面板显示为只读徽标”，未引用 arbitrary。 | v1 解析器不返回 arbitrary；待任意值有专门处理（校验/提示）时再加。 |
| F8-06 | Minor | design_draft.md §6.2 几何指纹“断点临界”条目 | 对 767/769、1279/1281 做探索性记录“只写不做判定”，但 `FingerprintEntry.viewport` 类型仅 375/768/1280 三档，报告接口也无临界档字段；采集结果在 v1 无任何读取或展示方。 | §6.2“另对 767/769、1279/1281 做探索性记录（只写不做判定），用于定位‘跨档错位’这类偏差”；§5.9 `FingerprintEntry.viewport: 375 \| 768 \| 1280`。 | v1 不采临界档；确需定位跨档错位时再补采集与报告字段。 |
| F8-07 | Nit | design_draft.md §5.9 `interface ValidationRecord`（`detail?: unknown` 字段） | 无类型约束的通用袋，注释列举重复值列表、版本号、topDiff 等；§7 错误面板只按五类展示，detail 的具体结构无契约化消费方，各校验码可随意塞值。 | §5.9 `detail?: unknown // 重复值列表、两个版本号、topDiff 等`；§7 错误面板口径未要求解析 detail 结构。 | 限定 detail 为已声明的若干具体结构，或 v1 删除该可选字段。 |
| F8-08 | Minor | design_draft.md §5.1 `interface PageMeta` 及其下录入入口注释 | 注释称面板可编辑“标题、描述、语言三项”，但 v1 站点语言固定中文，多语言列入可后置；lang 未给取值约束，也无切换语言/多语料的消费链路，属为后置能力预留的编辑位。 | §5.1 注释“页面下拉菜单 →「页面设置」面板（标题、描述、语言三项）”；§2.1 可后置“站点级路由 / 多语言”；§5.1 `lang: string // "zh-CN"` 无枚举或校验。 | v1 lang 固定写 zh-CN，不进面板编辑；多语言立项时再开放。 |
| F8-09 | Major | design_draft.md §5.9 `interface Report`；对照 §6.2 与 §5.9 正文 | §6.2 两处要求报告记 `previewSkipped: true`、`skippedEmbed: true` 的页数，§5.9 正文要求以 `skippedLazy` 计数说明；但 Report 接口均未声明这三个字段，导出报告的实际结构与写入口径不一致。 | §6.2“报告记 `previewSkipped: true`”；§6.2“报告里只记 `skippedEmbed: true` 的页数”；§5.9“在报告中以 `skippedLazy` 计数说明”；§5.9 Report 接口字段清单无此三项。 | 在 Report 接口补齐三字段（含类型与计数口径），或删去对应的报告记录口径。 |

## 备注

- 本步仅就防御性冗余与无消费方字段提出剪枝意见；已被渲染、校验、撤销、报告展示等明确消费的字段（如 `hidden`、`anim`、`mergeKey`、`altStatus`、`runtimeMode`、`sourceUrl` 等）未列入。
- 未引用清单外文件；F8-03、F8-04、F8-05 中标注“未见消费方”的判断，均基于白名单三份文档内可追溯的接口与规则，不排除文档未写明的实现细节。
