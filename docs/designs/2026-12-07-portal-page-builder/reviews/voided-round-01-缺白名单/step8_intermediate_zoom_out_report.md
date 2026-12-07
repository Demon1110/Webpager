# Step 8 · Zoom-out（YAGNI 防御性设计）评审报告

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-zoom_out |
| 步骤 | 8（intermediate zoom-out） |
| 范围 | 全文件 `design_draft.md`（§1–§12） |
| 对象类型 | technical |
| 只读 | 是；仅读取评审包白名单内的 `design_draft.md`，未读取清单外文件 |
| 隔离模式 | 金鱼隔离：无前置对话上下文，结论仅依据草案文本 |
| 状态 | complete |

## 评审口径

- 只盯草案里新长出来的防御性设计：多余抽象层、为未来预留的开关、暂不需要的兼容分支、提前抽取的公共模块。
- 每条按"现在不做会怎样"追问，给出砍掉 / 保留 / 不确定的明确 YAGNI 结论。
- 不复评 Step 5 已覆盖的"值不值得做"问题；不写实现代码；不派子代理。
- 仓库为空仓、代码核对关闭，草案中反引号路径均为待新建，不作为缺陷依据。

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F8-01 | Major | §9.3；§5.7 `src/import/tw-mapping.ts` | 为 Tailwind 未来升 v4 预留了类名映射表与导入改写链路，属暂不需要的兼容分支。现在不做：v1 明确以 v3.4 语义为准（A7），导入只按 v3.4 解析，不存在 v4 类名需要改写；映射表在 3 周周期内没有任何消费方。 | §3 版本约束"Tailwind 以 v3.4 语义为准（A7）"；§9.3 所列 `shadow-sm→shadow-xs` 等映射均为 v4 升级场景；§2 非目标未含版本升级。 | 砍掉 §9.3 的 v4 映射表设计与 `tw-mapping.ts`；真要升级 v4 时再建单一映射来源。 |
| F8-02 | Minor | §9.1；§5.7 `src/model/migrations.ts` | 工程 schema 迁移注册表框架（`{ 1: (p) => p }`）为未来版本预留。现在不做：v1 工程由本工具生成、`schemaVersion` 恒为 1，没有任何旧版本工程需要逐级升级；恒等迁移链不提供实际保护，只提前抽了一层框架。 | §5.1 `schemaVersion: 1`；§9.1 迁移注册表当前只含恒等函数；仓库为空、无历史工程数据。 | 砍掉 v1 的迁移注册表与 `migrations.ts` 框架；保留 `Project.schemaVersion` 字段用于 §9.4"工程版本高于当前工具"的版本比对，真实出现 v2 工程时再补迁移表。 |
| F8-03 | Major | §5.10 `ExportOptions.cssStrategy`；§6.1 E-TW-TIMEOUT；§6.3 受限模式强制 source；§5.10 产物 `build.md`；§9.4 | `cssStrategy: "source"` 是为"运行时不可用 / CSS 膨胀"预留的第二条导出交付链路（输出源码 + 外部 CI 构建脚本）。现在不做：v1 走 snapshot 单路即可；U2 已安排第 1 周技术验证，若运行时不可控按 §4.4 降级 GrapesJS，超时或膨胀场景阻断导出并提示即可，不必在 v1 交付一整套 source 产物。该分支还连带 `build.md`、受限模式下的 CI 命令提示等多处配套逻辑。 | §5.10 `cssStrategy: "snapshot" \| "source"` 与 `build.md` 产物；§6.1 E-TW-TIMEOUT"建议改 `cssStrategy: source`"；§6.3 受限模式"强制 `cssStrategy: source`"；§2 导出范围为"静态 zip + 自检报告"，未列源码构建产物。 | 砍掉 v1 的 `cssStrategy: "source"` 选项、`build.md` 产物及配套 CI 提示；保留 snapshot 单路，抽取失败时阻断导出并给出提示。 |
| F8-04 | Minor | §11 U1 `onExportArchive(blob)` 回调 | 为未来嵌入 Java 后台预留的导出钩子抽象层。现在不做：v1 按 A9 先做独立 SPA，嵌入形态是未决项（+3 人日未排期）；独立 SPA 由导出函数产出 Blob 直接触发浏览器下载即可，该回调当前无调用方。 | §11 U1"接口留 `onExportArchive(blob)` 回调"；§2 协作范围为"单机 + 工程 JSON 交换"；§11 表内嵌入所需鉴权与发布接口未排期。 | 砍掉该回调接口预留；导出直接返回 Blob 并触发下载，真要嵌入时再加适配层。 |
| F8-05 | Minor | §5.1 `Theme.tailwind.extend`；§11 U5 工程级 extend 编辑器 + W-TW-UNDEFINED | 自定义主题色 / 间距 / 圆角的工程级数据建模与编辑器，属提前抽取的公共能力。现在不做：v1 素材是纯 utility class 的 Tailblocks 片段，§2 范围未列主题定制；未定义类给 Warning 提示已够定位，不必在 v1 建 extend 结构与对应面板。 | §5.1 `tailwind.extend.{colors,spacing,borderRadius}`；§11 U5"工程级 `theme.tailwind.extend` 编辑器"；§2 样式编辑范围为间距 / 配色 / 圆角 / 对齐 / 显隐，未含工程级主题 token 管理。 | 砍掉 v1 的 `theme.tailwind.extend` 建模与编辑器；未定义类保留 Warning（W-TW-UNDEFINED）提示即可。 |
| F8-06 | Minor | §7 版本历史面板（最近 20 个快照、含时间与备注、可恢复） | 工程级快照历史是命令撤销栈之外的第二层回滚公共模块。现在不做：§5.9 已有 100 条命令撤销 / 重做覆盖编辑回退，§6.6 深拷贝快照用于一致性解释；"版本历史"面板的快照留存、备注、恢复 UI 在单机 + JSON 交换场景下无明确消费方。 | §7"工程快照（最近 20 个，含时间与备注）可在'版本历史'面板恢复"；§5.9 撤销栈上限 100 条；§2 协作范围为单机，无多人 / 跨会话回滚诉求。 | 砍掉 v1 的版本历史面板与 20 快照留存策略；保留撤销 / 重做与单次深拷贝快照，出现跨会话回滚需求再做。 |
| F8-07 | Minor | §5.2 `FragmentRef.version`；§9.2 语义化版本协商 + major 不匹配 rawHtml / 占位兜底 | 片段跨版本兼容分支。现在不做：v1 片段只从本地 `fragments/` 目录随工具一起加载（§8 A6），工程与片段同仓同版本，不存在把工程 JSON 外发、片段版本错配的分发场景；major 不一致时按片段缺失提示即可，无需语义化版本规则与 rawHtml 兜底路径。 | §5.2 `version: "1.0.0"`；§9.2"`1.x` 内 props 键不可删…major 不一致渲染 `Node.rawHtml` 兜底"；§8"受控片段只从本地 `fragments/` 目录加载，不从网络拉取（A6）"。 | 砍掉语义化版本兼容规则与 major 不匹配兜底路径；`version` 字段简化为存在性 / 一致性校验，错配走 E-FRAG-MISSING。 |
| F8-08 | Nit | §5.10 `imageWidths: [800, 1600]`；§6.4 双档 webp + srcset | 响应式双档出图链路。现在不做：v1 素材以本地 / 外链单图为主，单档长边压缩 webp 即可满足导出；双档压缩增加导出耗时与素材条目。不确定：§5.2 已有断点显隐、内置移动端抽屉片段，若真实页面确需多分辨率配图，双档有保留依据——需确认 v1 目标页面是否存在移动端多分辨率配图要求。 | §6.4"按 `imageWidths` 生成 `-800.webp`、`-1600.webp` 两档并写 `srcset`"；§5.10 `imageWidths` 默认两档；§2 资源范围未列响应式多档配图。 | v1 先砍为单档出图；srcset 双档待确认存在移动端多分辨率素材后再加。 |
| F8-09 | Nit | §5.10 `includeReport: boolean` | 自检报告开关。现在不做：§2 已把"静态 zip + 自检报告"列为 v1 明确范围，报告固定生成即可，该布尔开关当前没有关闭场景。 | §5.10 `includeReport: boolean // 默认 true`；§2 导出行"静态 zip（独立页 / 嵌入页两种模式）+ 自检报告"。 | 砍掉该开关，报告固定产出。 |
| F8-10 | Nit | §11 U4"批量本地化"按钮 | 外链图片批量本地化交互入口。现在不做：§6.4 导出时逐个尝试 fetch 转 blob、失败保留外链并给 W-EXT-SRC 已覆盖；批量按钮是额外的图片管理 UI，v1 无批量图片面板。 | §11 U4"提供'批量本地化'按钮"；§6.4"导出时尝试 `fetch` 转 blob，失败则保留外链"；§2 资源范围未含图片批量管理。 | 砍掉批量本地化按钮，保留导出期逐个尝试与外链 Warning。 |
| F8-11 | Nit | §5.3 `RenderContext.selectedNodeId` | 渲染上下文中预留的选中节点 id 字段。现在不做：§5.3 规则 2 与 §4.1 已明确选中态 / 拖拽态由独立 overlay 层绘制、不写进 renderNode 输出；该字段在渲染函数内无消费方，属预留字段。 | §5.3 `selectedNodeId?: NodeId // 仅 editor 使用`；§5.3 规则 2"选中态、拖拽态、插入线全部由 overlay 层与独立 CSS 绘制，不写进 renderNode 输出"；§4.1 交互层"选中覆盖层（独立 overlay）"。 | 从 `RenderContext` 移除 `selectedNodeId`，选中态只走 overlay。 |
| F8-12 | 不确定 | §5.1 `Theme.fontStack`、`Theme.containerMaxWidth` | 工程级主题基础字段，草案未给出编辑入口或消费路径。现在不做：§5.4 意图层只有节点级 `maxWidth`，未见工程级字体栈 / 容器宽度面板；若 v1 无主题设置 UI，这两个字段是无消费方的预留字段。不确定：需要确认 v1 是否存在工程级主题设置面板；若有则保留。 | §5.1 `fontStack: string`、`containerMaxWidth: number`；§5.4 `StyleIntent.maxWidth` 为节点级；草案其余章节未出现对这两个工程级字段的读取或编辑描述。 | 在确认面板范围前，先不建模这两个字段；确认存在工程级主题设置后再补。 |

## 汇总

- 砍掉（明确 YAGNI）：F8-01、F8-02、F8-03、F8-04、F8-05、F8-06、F8-07、F8-09、F8-10、F8-11。
- 降级 / 待确认：F8-08（先单档）、F8-12（不确定，需确认主题面板范围）。
- 未发现需要在本轮升级为 Blocker 的防御性设计；Major 两项（F8-01、F8-03）均为 v1 周期内无消费方、却连带多处配套分支的预留链路。
