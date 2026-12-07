# 步骤 7 金鱼评审报告

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-design + egm-structural + egm-style |
| 步骤 | 步骤 7（step7） |
| 范围 | 全文件 |
| 对象类型 | technical |
| 只读 | 是（未修改除本报告外的任何文件） |
| 隔离模式 | 按 review_packet.md §3 白名单隔离，仅读取 design_draft.md、concepts_brief.md（及评审规则所在的 review_packet.md） |
| 状态 | complete（必需文件均可读） |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F7-01 | Major | design_draft.md §5.1，163 行注释 vs 165 行注释 | 页面设置面板是否提供语言项两处互斥：一处称 `<html lang>` 固定 `zh-CN`、面板不提供语言项；另一处称面板含"标题、描述、语言三项"。`PageMeta` 结构中也没有 language 字段。 | 163 行"页面设置面板不提供语言项"；165 行"面板（标题、描述、语言三项）"；160–162 行 `PageMeta` 仅含 `description`。 | 以 163 行为准，删除 165 行中的"语言"；若确实需要语言项，则在 `PageMeta` 补字段并写明取值与导出落点。 |
| F7-02 | Major | §5.7 manifest 表 version 行（419 行）；§9.2（714 行）；§5.2 `FragmentRef`（228 行） | 片段版本是否比对口径矛盾：§5.7 称工程加载时只比较 major，§9.2 称只校验存在性、不做版本比对；且 `FragmentRef` 只记 `id`、未存版本号，major 比较缺少数据来源。 | 419 行"工程加载时只比较 major（§9.2）"；714 行"只校验存在性……不做版本比对"；228 行 `interface FragmentRef { id: string; }`。 | 统一为只校验存在性，删除 419 行的 major 比较表述；若保留版本比对，则在 `FragmentRef`、导入流程与 manifest 加载中补版本号字段及比较规则。 |
| F7-03 | Major | §4.2 表"产物同构性"行（94 行）；§5.4 表"非 Tailwind 元素"行（322 行）；§5.4 颜色段（355 行） | 粘贴路径的意图落地方式与 §5.4 节点分类口径不一致：§4.2 称粘贴路径间距/圆角/对齐/配色改写 utility 类、背景落覆盖类；§5.4 规定无 token 命中的非 Tailwind 元素间距/对齐/圆角/颜色一律落覆盖类，且 `bg-*`、`text-<color>` 不参与改写。粘贴进来的非 Tailwind 元素按两处规则产物不同。 | 94 行粘贴列"间距/圆角/对齐/配色改写 utility 类；背景落覆盖类"；322 行"非 Tailwind 元素……落覆盖类"；355 行"颜色不进类族……一律不改写"。 | §4.2 改为按节点形态（Tailwind 命中 / 非 Tailwind / 片段实例）表述落地规则，或明确粘贴路径下被判为非 Tailwind 元素时统一落覆盖类，使两处一致。 |
| F7-04 | Major | §5.12 `Patch` 接口（554–561 行）；`applyCommand`（569 行） | `before`/`after` 标注为 `unknown`，未按 `op`（replace/insert/remove/move）说明存的是子树快照、逆 patch 还是节点引用；正向套 `after`、撤销套 `before` 的应用规则缺少可复现的数据结构，无法据此实现 do/undo。 | 559–560 行 `before?: unknown; after?: unknown;`；569 行 `applyCommand(p: Project, c: Command, dir: "do" | "undo"): Project;` 依赖二者做正向与撤销。 | 为 `before`/`after` 定义按 op 区分的联合类型（如 remove/replace 存被删子树快照，insert/move 存路径与下标），或明确其为与 `patches` 同构的逆 patch 列表。 |
| F7-05 | Minor | §5.7 标题（392 行）；§5.10 片段目录行（520 行）；§5.10 scopeClass 段（535 行） | 片段 manifest 文件名引用不一致：两处为 `fragment.json`，一处写 `manifest.json`。 | 392 行"片段 manifest（`fragment.json`）"；520 行"内含 `fragment.json`"；535 行"写死在 `manifest.json` 的 `scopeClass` 字段里"。 | 统一文件名引用为 `fragment.json`。 |
| F7-06 | Minor | §6.1 校验码表（589–590 行） | `E-FRAG-MISSING` 重复两行，码与级别相同，仅"定位"列文字不同。 | 589 行定位"节点 id"；590 行定位"节点 id + 片段 id"，触发条件与级别完全相同。 | 合并为一行，定位列写"节点 id + 片段 id"。 |
| F7-07 | Minor | §5.5 URL scheme 行（367 行）；§5.1 `AssetMeta.mime`（169 行）；§6.4 `data:image/*` 行（665 行） | 内联 SVG data URI 不在 scheme 白名单，但资产 mime 保留 `image/svg+xml`，§6.4 又称 `data:image/*` 导入期解码落盘；粘贴 `data:image/svg+xml` 内联 SVG 时属性会被删除，与 SVG 资产支持口径不符。 | 367 行仅放行 `data:image/(png\|jpeg\|webp\|gif);base64`；169 行 mime 含 `image/svg+xml`；665 行"`data:image/*` 导入期解码落盘为本地资产"。 | 明确内联 SVG data URI 是否 v1 支持：支持则把 `data:image/svg+xml` 加入 scheme 白名单；不支持则在 mime 与 §6.4 中注明排除。 |
| F7-08 | Minor | §2.1 节点编辑行（36 行）；§5.5 `sanitizeRichText`（373 行） | 加粗斜体的范围边界不清：§2.1 将"富文本加粗斜体"列入可后置，但 `sanitizeRichText` 放行 `strong/em/b/i`。粘贴或片段带入的加粗斜体是否在 v1 保留、面板是否提供编辑入口，两处口径未区分。 | 36 行可后置"富文本加粗斜体"；373 行"允许标签 `strong em b i a br ul ol li`"。 | 区分"粘贴/片段带入的行内标签原样保留"与"面板提供加粗斜体编辑入口"，在 §2.1 或 §5.5 注明两者口径。 |
| F7-09 | Minor | §5.5 `button` 行（370 行）；URL scheme 行（367 行） | 带 `data-href` 的 `button` 转为 `a` 时，未说明该 `data-href` 是否再过 scheme 白名单；非法 scheme（如 `javascript:`）转换后是否残留不确定。 | 370 行"带 `data-href` 的转为 `a`"；367 行 scheme 白名单仅写在通用属性规则行，未覆盖按钮转换路径。 | 明确转换得到的 `a[href]` 必须再过一次 scheme 白名单；不合规则删除 href，按无链接 button 处理。 |
| F7-10 | Nit | §2.1 动效行（36 行） | 错别字："5 个入场所设"应为"预设"。 | 36 行"5 个入场所设 × 3 种触发"；对照 §5.2 `AnimSpec.preset`（248 行）与 §12 决策记录"动效只做 5 个预设"。 | 改为"5 个入场预设"。 |
| F7-11 | Nit | §4.5 第 2 行（126 行） | 保留了对已删除内容的遗留引用："临界档探索记录（已在 §6.2 删）"，当前 §6.2 无对应条目，读者无法定位。 | 126 行原文；§6.2（617–633 行）无"临界档探索记录"相关内容。 | 删除该括号说明。 |
| F7-12 | Nit | §5.1 末行（182 行）；§5.9 产物树（466 行） | 常量落盘路径写法绕层：`assets/../css/base.css` 与产物树中的 `css/base.css` 表述不一致。 | 182 行"写进 `assets/../css/base.css`"；466 行产物树 `├─ css/ ├─ base.css`。 | 路径直接写 `css/base.css`。 |
