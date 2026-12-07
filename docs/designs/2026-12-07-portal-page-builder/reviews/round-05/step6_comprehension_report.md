# Step 6 · Comprehension 评审报告

| 字段 | 值 |
| --- | --- |
| 角色 | egm-comprehension |
| 步骤 | 6 |
| 评审范围（ComprehensionRange） | 只评文档自身完整性；是否核对代码：否。仅依据白名单内 `docs/designs/2026-12-07-portal-page-builder/design_draft.md` 与 `docs/designs/2026-12-07-portal-page-builder/concepts_brief.md` 形成判断；清单外文件、父对话、项目其他文档一律不读。 |
| 对象类型 | technical |
| 只读 | 是，未修改任何文件 |
| 隔离模式 | fresh-subagent-query-leak（零上下文，不引用任何历史轮次结论或历史报告） |
| 状态 | complete |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F6-01 | Minor | `design_draft.md` §5.12，`type PatchSnapshot = Node \| { parentId: NodeId; index: number };` 之后一行 | TypeScript 代码块末尾多出一个独立的 `}`（line 599），前面没有与之配对的接口或代码块；读者无法判断这是排版笔误，还是漏写了某个被截断的 interface。 | §5.12 代码块：`type PatchSnapshot = Node \| { parentId: NodeId; index: number };` 紧随一行孤立 `}`，其后才是 `interface Command`。 | 读者需要知道该 `}` 是多余符号还是被省略的类型声明的收尾；若为笔误应去掉，若有遗漏类型应补出。 |
| F6-02 | Minor | `design_draft.md` §5.7 manifest 字段表，`version` 行 | `version` 一行被拆成两段：第一行单元格为 `X.Y.Z；仅供人读与变更追溯，v1 不做版本比对（片段与工具同仓同版本）`，下一行以 `；仅供人读，v1 不做版本比对（§9.2） |` 开头形成孤立续行。读者无法确定该字段的完整约束与两处文字是否重复、以哪处为准。 | §5.7 字段表 `version` 行（line 442–443）出现两个以中文分号开头的续接单元格。 | 读者需要一份未被折行拆断的单行字段约束，明确 `version` 是否参与校验、引用的是 §5.7 自身还是 §9.2。 |
| F6-03 | Major | `design_draft.md` §5.5，标签白名单行 与 富文本行 | 标签白名单列出的标签中不包含 `strong b em i u s mark code`，但同节"富文本"行又写明粘贴期间 `strong b em i u s mark code` 落成对应 `ElementNode`。读者无法判断粘贴正文时这 7 个标签到底是被白名单剥离，还是走另一条允许通道；`code` 也未出现在 `sanitizeRichText` 的允许标签里。 | §5.5 标签白名单（line 385）：`div span section article header footer main nav aside h1–h6 p a img picture source ul ol li figure figcaption blockquote table thead tbody tr td th button svg`；富文本行（line 392）：`strong b em i u s mark code` 落成对应 `ElementNode`；`sanitizeRichText`（line 396）允许标签仅 `strong em b i a br ul ol li`。 | 读者需要明确：正文粘贴路径中 `strong/b/em/i/u/s/mark/code` 各自是否在标签白名单内；若正文与富文本参数走两套白名单，应分别写出两套允许标签集合。 |
| F6-04 | Minor | `design_draft.md` §5.10 片段目录 与 §5.9 产物目录树 | 片段目录内可选脚本文件名为 `script.js`，而产物 `js/` 目录下的脚本命名为 `<fragmentId>.js`；两处之间的对应关系未说明。读者无法知道片段目录里的哪个文件被打包、重命名为产物中的 `<fragmentId>.js`，也无法判断非交互片段是否产出空 js 文件。 | §5.10（line 553）：`fragments/<id>/` 内含 `…/script.js`（可选，仅交互片段）；§5.9（line 502）：`js/<fragmentId>.js # 交互片段脚本，文件名即片段 id`。 | 读者需要一条映射说明：目录内 `script.js` 如何成为产物 `<fragmentId>.js`，以及不附带脚本的片段在导出包中是否产生 js 文件。 |
| F6-05 | Nit | `design_draft.md` §6.4，图片处理表末行 | `data:image/*` 一行以表格管道符书写，但它前面一行是普通段落文字（内联 SVG 说明），该行与上方表格的归属关系不清；读者无法判断它是图片处理规则表的一行，还是被误排成表格的补充段落。 | §6.4 表格自 line 694 表头起；line 706 为段落"内联 SVG 的 `data:image/svg+xml` 同样在 scheme 白名单内…"；line 707 又出现 `| \`data:image/*\` | 导入期解码落盘为本地资产… |` 的表格行。 | 读者需要知道该行属于 §6.4 规则表还是独立段落；若属于表格，应与其他行纳入同一表体。 |
| F6-06 | Minor | `design_draft.md` §5.10 "v1 内置片段共 8 个"段 | 段中称"A2 提到的'砍到 6 个'是死线压缩时的唯一允许削减档，削减顺序与判定见 §4.5"，但本文件 §13 的 A2 行只写人力与工期（3 周、1 前端 + 0.5 设计），未含"8 个 / 砍到 6 个"的片段数量；§4.5 的裁剪顺序各行也未出现片段数量削减这一项。读者按这两处回查都找不到"6 个"的出处与判定条件。 | §5.10（line 555）：`A2 提到的"砍到 6 个"…削减顺序与判定见 §4.5`；§13 A2（line 824）无片段数量；§4.5（line 125–130）裁剪顺序未列片段数量档。 | 读者需要："基准 8 / 最低 6"这两个数字在本文件内的出处，以及砍到 6 个时具体削减哪几个片段、判定条件落在哪一节。 |
