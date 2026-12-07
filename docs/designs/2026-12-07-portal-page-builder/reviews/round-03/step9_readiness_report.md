# 第 9 步评审报告 · readiness / codebase_details / style

| 项 | 内容 |
| --- | --- |
| 评审者 | EGM 金鱼（egm-readiness + egm-codebase_details + egm-style） |
| 步骤 | 9 |
| 范围 | `design_draft.md`、`concepts_brief.md` 文档自身完整性；按 `review_packet.md` 第 5、6 节执行；不核对代码（packet §2：是否核对代码＝否） |
| 对象类型 | technical |
| 只读 | 是（除本报告外未修改任何文件） |
| 隔离模式 | 仅读白名单三文件：`review_packet.md`、`design_draft.md`、`concepts_brief.md`；未读同目录其他文档、历史轮次与本轮其他步骤报告 |
| 状态 | complete（三文件均可读，无必需文件缺失） |

> 说明：packet §2 标注"是否核对代码：否"，本报告只评文档自身的完整性、内部一致性与可实施性，不与仓内源码交叉核对；packet §8 所列待新建路径在空仓前提下视为待建，不计为缺失 finding。

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F9-01 | Major | `design_draft.md` §5.9 `interface Report` | 报告接口缺少三个被正文要求写入的运行态字段：惰性节点计数、预览跳过、embed 跳过指纹。 | §5.9 末段："惰性节点不参与指纹……在报告中以 `skippedLazy` 计数说明"；§6.2："报告记 `previewSkipped: true`"；§6.2："报告里只记 `skippedEmbed: true` 的页数"。而 §5.9 `Report` 字段清单仅含 `schemaVersion / projectUpdatedAt / generatedAt / exportMode / runtimeMode / validations / geometryFingerprint / assets / cssBytes / jsBytes / strippedScripts`，无上述三项，类型与取值口径均未定义。 | 在 `Report` 接口补齐 `skippedLazy`、`previewSkipped`、`skippedEmbed`（或对应页数计数）字段名、类型与缺省值，使导出报告结构可被 §10 测试断言。 |
| F9-02 | Major | `design_draft.md` §4.1 第 3 层（样式层）；§6.2 preflight 基准段 | preflight 在画布中是否启用，两处口径冲突，无法判断画布 DOM 是否被 reset。 | §4.1："Tailwind v3.4 运行时在**画布所在文档**内运行（preflight 关闭）"；§6.2："画布与 standalone 导出注入同一份 preflight（构建期从 Tailwind v3.4 产出并固化）"。前者说关闭，后者说注入同一份，正文未区分"运行时自带 preflight"与"静态固化 preflight"两条来源。 | 明确区分：运行时自带 preflight 是否关闭、静态固化 preflight 是否注入画布 DOM，并统一两处表述；否则 §10"两套 base.css / 几何指纹"用例无法确定画布基准。 |
| F9-03 | Major | `design_draft.md` §5.9 `ExportOptions` 注释；§5.9 `site.zip` 目录树；§5.1 固定常量段 | token/常量是独立 `tokens.css` 文件还是并入 `base.css`，注释与产物目录树不一致。 | §5.9 注释："token 文件指 `css/tokens.css`：由 `src/export/tokens.css` 静态固化"；但紧随的 `site.zip` 目录树 `css/` 下仅列 `base.css / fragments.css / utilities.css / site.css`，无 `tokens.css`；目录树 `base.css` 行又写"embed: 只有常量与 token"。§5.1 另写固定常量"写进 `assets/../css/base.css`"。 | 二选一并对齐三处：若 token 并入 `base.css`，删除 `tokens.css` 独立文件与 `src/export/tokens.css` 路径；若独立成文件，在目录树中补 `css/tokens.css` 并写明 standalone/embed 各自注入哪些文件。 |
| F9-04 | Minor | `design_draft.md` §5.1 `PageMeta`；§5.1 录入入口注释；§6.1 校验码表 | `lang` 字段是否允许非 `zh-CN` 未定义，且无对应校验码。 | §5.1 接口注释：`lang: string; // "zh-CN"，写入 <html lang>`；同段录入入口注释写明面板含"标题、描述、语言三项"可编辑。全文未给出 `lang` 取值枚举、格式约束（BCP 47 之类）或自由文本规则，§6.1 校验码表也无 lang 相关 E/W 码。 | 明确 `lang` 为固定值、枚举集还是自由文本；若可编辑，补格式校验规则与对应校验码（或声明不校验）。 |
| F9-05 | Minor | `design_draft.md` §5.1 `AssetMeta.mime`；§6.4 图片处理表 | `image/avif` 与 `image/gif` 的导入、转码与导出 mime 路径未定义。 | `mime` 枚举含 `image/avif`、`image/gif`；§6.4 本地导入两行只写"转 webp（质量 0.85）/ 缩放至长边 1920"，未说明 avif 解码是否受支持、gif 动画是否保留或转静帧；外链本地化失败回退与落盘后 mime 取值（§5.1 注释）也未覆盖这两类。 | 补 avif/gif 的导入解码策略、动画保留与否、导出格式与 mime 落取值；不支持的类型应明确走 `application/octet-stream` 或拒绝路径。 |
| F9-06 | Minor | `design_draft.md` §5.8 末段（E-NAV-LINK 口径）；§5.1 / §5.2 数据模型 | E-NAV-LINK 所比对的"目标页 anchor 集合"来源未定义。 | §5.8："E-NAV-LINK 只校验带 `href` 的 `a` 元素与 `NavItem`，触发条件是归一化后既不在 `pages[].path` 中、也不在目标页的 anchor 集合中"；但 `Project / Page / ElementNode` 模型未定义 anchor（页内 `id`）如何收集，惰性 `rawHtml` 子树中的 `id` 是否计入也未说明；§6.1 `E-NAV-LINK` 沿用同一口径。 | 明确 anchor 集合的收集时点与来源（建议：最终 HTML 中保留下来的、经 §5.5 前缀化后的 `id`），并说明惰性未解析节点是否参与断链校验。 |
| F9-07 | Minor | `design_draft.md` §5.7 `scopeClass` 字段；§5.10 样式作用域段；§13 A9 | `scopeClass` 由"构建脚本按目录内容哈希生成"，但交付形态为浏览器端独立 SPA，生成时机与运行时取值方式未说明。 | §5.7："`scopeClass`……由构建脚本按目录内容生成，手填不算"；§5.10："加载片段 CSS 时逐条选择器加前缀"；§13 A9：交付形态为独立 SPA，宿主只取 zip。全文未说明 8 位 hash 是在 Vite 构建期固化进清单，还是浏览器运行时扫描片段目录计算；运行时加载本地 `fragments/` 时如何取得并校验该 hash 也未交代。 | 明确 scopeClass 哈希的生成阶段（构建产物内固化 or 运行时计算）、输入内容范围（template/style/script？）以及加载期校验规则。 |
| F9-08 | Nit | `design_draft.md` §5.9 目录树 `js/<fragment>.js`；§5.10 片段目录 `script.js` | 交互片段脚本的导出文件名规则与重名处理未定义。 | 目录树写作 `js/<fragment>.js`，未说明文件名取 `fragment.id`、`scopeClass` 还是 manifest 其他字段；片段目录内固定名为 `script.js`；多个片段 id 分段（如含大小写/连字符）时落盘冲突如何处理未写。 | 明确导出 JS 命名规则（建议 `<fragment-id>.js`）、非法文件名字段的转换方式与同名冲突处理。 |
| F9-09 | Nit | `design_draft.md` §11 风险表 U6 | U6 要求结论写回 `decision_record.md`，该文件不在白名单与 packet §8 缺失清单内，现状与格式未说明。 | §11 U6："第 2 周取 1 个真实页面做拆解试验，结论写回 `decision_record.md` 的 U6 行（不另建文档）"；白名单三文件不含该文档，packet §8 缺失引用清单也未列出，无法确认仓内是否已有该文件及其表结构。 | 不确定：需额外文件 `decision_record.md` 才能确认现状。若为待新建，写明其仓内位置、表列格式与 U6 行写法；若已存在，应纳入对应轮次的可读清单。 |

## 评审口径备注

- 本报告未评价文档作者，仅评价设计本身；每条 finding 均给出章节位置与原文依据，可由第三人复现。
- packet §6 硬约束：未写"建议补充文档/加强测试"类无法验收的意见；F9-09 已标注不确定及确定所需的额外文件。
- 仓内源码、历史评审与同轮其他步骤报告按禁令未读；codebase_details 维度在"空仓、不核对代码"前提下无可交叉核对项，未产出代码级 finding。
