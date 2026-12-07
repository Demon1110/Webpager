# Step 5 · zoom-out / inventive_catalyst 评审报告

| 字段 | 值 |
| --- | --- |
| 角色 | egm-zoom_out / inventive_catalyst |
| 步骤 | 5 |
| 评审范围 | 全文件（whole-file） |
| 对象类型 | technical |
| 只读 | 是（未修改任何文件） |
| 隔离模式 | fresh-subagent-query-leak（零上下文，未引用历史轮次结论与历史报告） |
| 状态 | complete |

> 评审依据：review_packet.md 及其 read_list 列出的 design_draft.md、concepts_brief.md。下列 finding 均可按“位置 + 依据”由第三人复现。

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F5-01 | Major | design_draft.md §5.7 manifest 字段表，`version` 行（约 442–443 行） | `version` 一行被拆成两段，第二行以孤立的 `；仅供人读，v1 不做版本比对（§9.2） | 开头且不带前导 `\|`，Markdown 表格解析后该行断列，字段约束无法对齐到“字段/类型/必填/约束”四列。 | 依据：同表其余行均为四列完整 `\| ... \|`；§9.2 也只声明“不做版本比对”。 | 将孤立片段并回 `version` 行的约束列，删除残留换行；确认表内每行四列闭合。 |
| F5-02 | Major | design_draft.md §5.12 `Patch` / `PatchSnapshot` 代码片段（约 587–599 行） | 类型别名 `type PatchSnapshot = ...` 之后多出一个孤立的 `}`，片段括号不配对。 | 依据：`interface Patch { ... }` 在 595 行已闭合；598 行声明 `PatchSnapshot`，599 行又出现一个 `}`，TypeScript 解析为多余右花括号，契约片段无法通过编译/类型检查。 | 删除 599 行多余的 `}`；用 `tsc` 对该片段做一次括号与类型闭合校验。 |
| F5-03 | Major | design_draft.md §5.3 `ParamSpec.type`（约 289 行）对照 §5.7 `params[].type`（约 446 行） | 参数类型枚举两处不一致：一是拼写 `richtext` vs `richText`；二是 §5.3 枚举缺少 `boolean`，而 §5.7 与 §5.2 `PropValue` 都包含布尔参数。 | 依据：§5.3 写 `type: "text" \| "number" \| "image" \| "richtext"`；§5.7 写 `text / richText / image / number / boolean`；§5.2 `PropValue` 含 `boolean`。同一契约两个取值集合，运行期按哪一拼写/哪一集合校验无法从文档判定。 | 统一枚举字面量拼写（建议 `richText`，与 §5.2 `{ html: string }` 路径对齐），并在 §5.3 枚举补回 `boolean`；两处集合逐项对齐。 |
| F5-04 | Major | design_draft.md §4.2 双路径分工表“产物同构性”行（约 94 行）对照 §5.4 意图落地表（约 343 行）及 §4.2 同表“样式来源”行（约 92 行） | 粘贴路径的“配色”落地口径自相矛盾：一处称配色改写 utility 类，另一处与 §5.4 称颜色一律落覆盖类、不改写 `text-<color>`/`bg-*`。 | 依据：94 行“间距/圆角/对齐/配色改写 utility 类；背景落覆盖类”；92 行“颜色与背景一律落覆盖类”；§5.4 表“颜色（背景色/文本色）一律落覆盖类，不改写 `bg-*`、`text-<color>`”。同一意图两条产物路径，验收 golden 与面板行为无法对齐。 | 以 §5.4 分工表为准，修正 94 行：颜色（文本色/背景色）落覆盖类，utility 改写仅覆盖间距/gap/对齐/圆角；删除“配色改写 utility 类”表述。 |
| F5-05 | Major | design_draft.md §5.5 URL scheme 白名单（约 389 行）对照 §6.4 内联 SVG 行（约 706 行）与 §5.1 `AssetMeta.mime`（约 172 行） | 数据 URI scheme 白名单枚举的图片类型与后文允许落盘的类型不一致：白名单只列 png/jpeg/webp/gif，未含 `svg+xml` 与 avif，但后文明确放行 SVG data URI、并把 avif 列为本地输入类型。 | 依据：389 行 `data:image/(png\|jpeg\|webp\|gif);base64`；706 行“内联 SVG 的 `data:image/svg+xml` 同样在 scheme 白名单内”；172 行本地图片 `png/jpeg/gif/avif` 落盘转 webp。按 389 行执行，svg+xml 与 avif data URI 会被删属性，与 706 行、172 行冲突。 | 在 §5.5 scheme 白名单补齐 `svg+xml`、`avif`（及实际支持的其他 data 图片类型），或在 §6.4/§5.1 明确 avif 仅接受本地文件、不接受 data URI；三处类型集合对齐。 |
| F5-06 | Minor | design_draft.md §5.5 `button` 行（约 393 行）对照 §6.1 `W-INLINE-DROP`（约 646 行） | 警告码 `W-INLINE-DROP` 被复用于按钮 `data-href` 校验失败，但 §6.1 对该码的定义只覆盖“内联样式颜色声明未通过 `CSS.supports("color")`”。 | 依据：393 行 `data-href` 不通过 scheme 白名单“整条丢弃并记 W-INLINE-DROP”；646 行定义为“粘贴 `inlineStyle` 中的颜色声明未通过 `CSS.supports("color")`”。同一码承载两类不同失败，报告按码聚合时无法区分是样式丢弃还是链接丢弃。 | 为按钮 `data-href` 失败单设一个 Warning 码（如 `W-BTN-HREF-DROP`），或在 §6.1 扩展 `W-INLINE-DROP` 定义并在 `detail` 中区分丢弃类别。 |
| F5-07 | Minor | design_draft.md §6.4 图片处理表末尾（约 706–707 行） | 706 行为一段散文说明，707 行 `| data:image/* | 导入期解码落盘为本地资产，从 attrs 移除 src |` 是一条两列表格行，却脱离了上方 694–705 行的表格，成为孤立行。 | 依据：694–705 行均为“输入情况/处理”两列；706 行以散文句式开头；707 行无表头承接，渲染后不并入表内。 | 将 707 行并回图片处理表作为正式一行，或把 706 行散文并入处理列；保证该表行连续闭合。 |
| F5-08 | Minor | design_draft.md §5.9 `FingerprintEntry.viewport`（约 541 行）对照 §6.2 采集口径（约 664 行）与 §2.1/§5.1 断点定义（sm/md/lg/xl） | 几何指纹只采 375 / 768 / 1280 三档，未覆盖 lg（1024）断点；文档未说明为何四档断点只取三档视口，也未说明 lg 专属类（如 `lg:flex`）如何在相邻两档之间被识别。 | 依据：视口枚举 `375 \| 768 \| 1280`；断点固定 sm/md/lg/xl；§6.2 称跨档错位靠相邻两档 `deltaPx` 对比，但 768 与 1280 之间跳过了 1024 档。是否“相邻”在 lg 断点上不成立，属不确定项：需确认 Tailwind v3.4 断点值（lg=1024）与三档采样的取舍依据。 | 补一档 1024 视口，或在 §6.2 明确说明 lg 专属样式由 768/1280 两档差异间接覆盖、并把该口径写入性能/指纹验收断言。 |
| F5-09 | Nit | design_draft.md §5.9 `PreviewHandle.url`（约 484 行）对照 §6.2 预览路由（约 663 行） | 示例 URL 写 `/__wp-preview/index.html`，但预览路由形态为 `/__wp-preview/<page>.html`；`index.html` 仅对应首页，示例对非首页不成立。 | 依据：484 行注释“`/__wp-preview/index.html` 这类预览入口”；487 行与 663 行路由为 `/__wp-preview/<page>.html`。 | 将示例改为 `/__wp-preview/<page>.html`，或注明 `index.html` 仅首页映射。 |
| F5-10 | Minor | design_draft.md §12 决策记录“依据/假设”列（约 808、810、811、812、813、816、817 行）及文首版本行（约 7 行） | 多处决策依据引用前序轮次的 finding 编号（`voided-round-01 F5-01/...`、`round-03 F5-02`、“94 条 finding”），这些编号与原始结论不在本白名单内，新读者无法据文档本身复核该决策的理由。 | 依据：评审包 §1 要求把读不懂的地方当成文档问题；白名单仅含 design_draft.md 与 concepts_brief.md，不含历史 finding 与 decision_record.md。决策理由以外部编号为指针，文档自包含性不足。 | 在 §12 对应行补一句自包含的理由摘要（不依赖 finding 编号即可读懂取舍），或把被引用 finding 的结论要点内联到“理由/依据”列。 |
