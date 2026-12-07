# Step 8 · zoom_out 中间评审报告（契约缺口与无消费方字段 / YAGNI）

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-zoom_out |
| 步骤 | 8（契约缺口、无消费方字段、YAGNI 裁剪） |
| 范围 | 全文件（design_draft.md、concepts_brief.md） |
| 对象类型 | technical |
| 只读 | 是（未修改清单以外任何文件） |
| 隔离模式 | 金鱼隔离，仅依据评审包白名单文件 |
| 状态 | complete |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F8-01 | Major | design_draft.md §5.9（line 457）；§6.2（line 625） | `buildPreview(p: Project): Promise<PreviewHandle>` 引用了 `PreviewHandle` 类型，但全文未定义该接口的形状与成员（文件表结构、解绑/销毁方法等均无契约），实现方无法落地预览句柄。 | §5.9 导出接口签名；§6.2 仅以文字描述预览副本挂到 Service Worker、供几何采集，无类型定义。 | 补定义 `PreviewHandle` 接口（内存文件表路径映射、生命周期方法），或将返回类型改为已定义的具体结构。 |
| F8-02 | Major | design_draft.md §5.9 Report 接口（lines 481–494）；§9.4（line 722） | `Report` 接口未声明 `schemaVersion` 字段，但 §9.4 明确 report.json 需记录 `projectUpdatedAt`、`schemaVersion`、`runtimeMode`；报告产物契约与溯源说明不一致，导出报告无法按 §9.4 承诺写出该字段。 | §5.9 Report 字段清单无 `schemaVersion`；§9.4 工程级回滚条目把 `schemaVersion` 列为报告记录项。 | 在 `Report` 中补 `schemaVersion` 字段，或从 §9.4 删除该记录项并统一口径。 |
| F8-03 | Major | design_draft.md §5.12（lines 554–560、572） | `Patch.before?: unknown`、`Patch.after?: unknown`，而 `applyCommand` 正向套 after、撤销套 before，开发模式还要对 undo(do(p)) 结果做深比较；`unknown` 类型下应用器无法按字段读写快照，撤销/重做契约不可类型化落地。 | §5.12 Patch 定义；§5.12 "正向套 after，撤销套 before，不存在两套互逆实现"。 | 定义前后快照结构（如改动前后的节点子树/属性快照类型）替换 `unknown`，使 `applyCommand` 可类型化读写。 |
| F8-04 | Minor | design_draft.md §5.1（line 169）；§5.3 AssetResolution（lines 286–291）；§5.9 Report.assets（line 487） | `AssetMeta.mime` 在全文无消费方：`AssetResolution` 不携带 mime，导出文件名由 `fileName` 决定，`Report.assets` 也不回显 mime；渲染、落盘与本地化分支均未按 mime 选择元素类型或扩展名。属疑似 YAGNI 字段。 | §5.1 mime 取值表；§5.3 渲染解析结果无 mime；§5.9 报告资产条目仅含 id/fileName/bytes/origin。 | 确认是否存在未写出的读取点；若无消费方按 YAGNI 删除该字段，或注明其唯一读取点与用途。 |
| F8-05 | Minor | design_draft.md §5.7（line 419）；§9.2（line 714）；§5.2 FragmentRef（line 228） | 片段 `version` 字段无消费方且口径自相矛盾：§5.7 表称"工程加载时只比较 major（§9.2）"，§9.2 却明确"只校验存在性……不做版本比对"；`FragmentRef` 也只记 id，工程数据中不存片段版本。 | §5.7 version 约束行；§9.2 "不做版本比对（没有跨工程分发场景）"；§5.2 `FragmentRef { id: string }`。 | v1 删除 manifest.version 及 major 比对表述；若确需版本校验，则补齐比对逻辑与 Ref 字段。 |
| F8-06 | Minor | design_draft.md §4.2（line 91）；§5.2（line 228） | §4.2 双路径表写节点字段 `fragment: {id, version}`，但 §5.2 `FragmentRef` 仅 `{ id: string }`，版本字段在数据模型中不存在，两处契约不一致。 | §4.2 产物同构表"节点字段"行；§5.2 FragmentRef 定义。 | 按 §9.2 口径统一为 `{id}`，删除 §4.2 中的 version 表述。 |
| F8-07 | Minor | design_draft.md §5.5（lines 359、373）；§5.9 Report（lines 481–494）；§6.1 校验码表（lines 583–611） | `sanitizeHtml` 返回 `removedTags`、`removedAttrs`、`convertedButtons`，`sanitizeRichText` 返回 `removedTags`、`removedAttrs`，但 `Report` 接口只统计 `strippedScripts`、`strippedComments`，无字段承接标签剥离、属性剥离与按钮转换结果；§6.1 校验码表也未声明这些计数落到哪条记录。 | §5.5 两个净化函数签名；§5.9 Report 计数字段；§6.1 W-SCRIPT 仅计"剥离过脚本或去掉了按钮交互"次数。 | 在 Report/ValidationRecord 中明确这些返回值的承接结构（计数或明细记录），或注明其仅进日志、不进报告并删除未消费的返回字段。 |
| F8-08 | Minor | design_draft.md §5.3 FragmentRegistry（lines 277–278）；§5.7（lines 415–425） | `FragmentRegistry.paramsOf(id): ParamSpec[]`、`slotsOf(id): SlotSpec[]` 引用了 `ParamSpec`、`SlotSpec` 两个类型，但全文未定义其接口；§5.7 表格只以自然语言描述参数/slot 字段，未给类型契约。 | §5.3 注册表方法签名；§5.7 字段约束表（key/type/label/default/required/maxLength/min/max、name/label/allowedGroups/required）。 | 补定义 `ParamSpec`、`SlotSpec` 接口，或在注册表签名处内联字段类型。 |
| F8-09 | Nit | design_draft.md §5.7（line 392）；§5.10（lines 520、535） | 清单文件命名不一致：§5.7 标题与 §5.10 目录约定文件名是 `fragment.json`，§5.10 样式作用域条目却称 scopeClass 写死在 `manifest.json` 字段里；两个名称指向同一份清单。 | §5.7 标题"片段 manifest（`fragment.json`）"；§5.10 目录清单 `fragment.json`；§5.10 "写死在 `manifest.json` 的 `scopeClass` 字段里"。 | 统一为单一文件名表述（`fragment.json`）。 |
| F8-10 | Nit | design_draft.md §5.9（line 503）；§9.2（line 714） | `ValidationRecord.detail` 注释示例含"两个版本号"，但 v1 不做片段版本比对（§9.2），该示例已无对应校验码，属陈旧示例。 | §5.9 detail 注释；§9.2 不做版本比对。 | 替换为当前校验码实际使用的键名示例（如重复值列表、topDiff）。 |
| F8-11 | Minor | design_draft.md §5.1（line 175）；§5.9（line 487）；§6.4（line 665） | `AssetMeta.origin: "inline"` 在导入落盘后"按 local 处理但不改写 origin"，但全文后续分支（渲染、报告、本地化）未见对 `"inline"` 的单独判断；`Report.assets` 仅回显 origin。不确定是否存在未写出的消费点。 | §5.1 origin 注释；§6.4 data:image 落盘条目；§5.9 报告资产回显。 | 确认 inline 分支的读取点；若落盘后确按 local 处理，则落盘后把 origin 改写为 `"local"`，避免保留一个无消费方的取值。 |
