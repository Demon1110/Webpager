# 步骤 7 金鱼评审报告

| 项 | 值 |
| --- | --- |
| 评审者 | egm-design / egm-structural / egm-style |
| 步骤 | 7 |
| 范围 | F1 入口与粘贴链路（§2、§4.2、§5.5、§5.11）；F2 渲染与样式（§4.1、§5.3、§5.4、§6.2、§6.3）；F3 拖拽与面板（§5.6、§5.12、§10）；F4 导出与校验（§5.9、§6.1、§9）；F5 数据模型与片段契约（§5.1、§5.2、§5.7、§5.10） |
| 对象类型 | technical |
| 只读 | design_draft.md；concepts_brief.md（review_packet.md 白名单内） |
| 隔离模式 | fresh-subagent-query-leak |
| 状态 | complete |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F7-01 | Major | [structural] design_draft §5.11 规则 1；§5.5 | 粘贴产物为多个顶层兄弟节点时的归并规则未定义。规则 1 只说“顶层粘贴元素整体成为一个 ElementNode”（单数），§5.5 净化表也未规定多根节点是否包裹统一容器；剪贴板 `text/html` 常含多个同级顶层元素，解析到树后是生成多个同级 ElementNode 还是包一层容器，文档无口径。 | §5.11 第 1 条：“顶层粘贴元素整体成为一个 ElementNode”；§5.5 标签白名单与剥离规则均未处理多根结构。 | 在 §5.11 明确多根粘贴的确定形态：逐一生成同级 ElementNode，或指定一个包裹容器及其 tag，并写明与落点 `children` 插入下标的对应关系。 |
| F7-02 | Minor | [design] design_draft §2.1；§5.11；§9.1 | 入口表列出“工程 JSON 导入”，但粘贴/导入链路（§5.11）只覆盖 `text/html`；§9.1 仅描述打开工程时的 schema 校验，未说明 JSON 导入入口与“打开已有工程”是否同一流程、失败产物如何回退。 | §2.1 入口行：“片段库拖入、Tailwind HTML 粘贴、工程 JSON 导入”；§5.11 流程起点为“读 `text/html`”；§9.1 仅讲字段缺失/版本拒绝。 | 在 §5 契约中指明工程 JSON 导入复用 §9.1 打开流程，或单列导入入口的解析、校验与失败提示口径。 |
| F7-03 | Major | [structural] design_draft §5.3 RenderContext；§6.4 | `RenderContext.assets` 签名为 `(id: AssetId) => string`，只返回单一字符串，未区分本地资产、外链资产与落盘失败回退；§6.4 规定外链 `fetch` 失败时保留 `sourceUrl` 并加 `referrerpolicy="no-referrer"`，但渲染器按当前契约无法从返回值判断该写本地路径还是保留外链 URL。 | §5.3：`assets: (id: AssetId) => string; // editor: blob URL；export: "assets/xxx.webp"`；§6.4：“导出：逐个尝试 `fetch` 转 blob 落盘；失败保留外链并写 `referrerpolicy="no-referrer"`”。 | 把 assets 解析结果改为携带 origin 与回退 URL 的结构（或在 ctx 中暴露 `AssetMeta` 查询函数），使渲染器能按 local/url/inline 分别输出 `src`。 |
| F7-04 | Major | [style] design_draft §4.1 第 3 条；§5.9 base.css；§6.2 规则 7 | 画布文档内 Tailwind preflight 被关闭，而 standalone 导出的 base.css 内置 preflight；两侧基础重置（外边距、字号、列表样式等）基准不同，§6.2 又要求画布与导出在三档视口几何指纹偏差 ≤1px，文档未说明 preflight 差异如何被吸收或补偿。 | §4.1：“Tailwind v3.4 运行时在画布所在文档内运行（preflight 关闭）”；§5.9：“base.css # standalone: 内置 preflight + 常量”；§6.2 规则 7：阈值 ≤1px 通过，1–4px 记差异，>4px 阻断导出。 | 明确画布是否注入与 standalone 等价的最小重置以对齐基准；若不注入，需在指纹口径中列出 preflight 允许造成的差异类别与补偿措施。 |
| F7-05 | Minor | [structural] design_draft §5.2 StyleIntent；§5.4 间距映射表 | `paddingY`/`paddingX` 是两个独立 token，但 §5.4 映射表只给出 `p-2` 这类简写族，未规定 Y/X 分别取值时发射 `py-*`/`px-*` 还是 `p-*`；同族整组替换规则（§5.4 改写规则 1–3）也未覆盖双轴 token 与现有 `py-*`/`px-*` token 的合并判定。 | §5.2：`paddingY?: SpacingToken; paddingX?: SpacingToken;`；§5.4 表：`xs → p-2 / m-2 / gap-2`；族集合：“`p` 与 `py`/`px` 视为一族”。 | 在 §5.4 补一条双轴发射规则：何时输出 `py-*`/`px-*`、何时回退 `p-*`，以及改写时如何处理轴向上不一致的既有 token。 |
| F7-06 | Minor | [style] design_draft §5.2 background；§5.4 落地表 | 背景图意图含 `overlayOpacity ∈ [0,1]`，但落地表只写“落覆盖类”，未规定遮罩层由什么元素/伪元素承载、透明度与背景图的层叠顺序如何写成 CSS；覆盖类 `.wp-n-<id>` 内无法表达“图片底 + 半透明遮罩”两层结构。 | §5.2：`{ type: "image"; assetId: AssetId; value?: never; overlayOpacity?: number }`；§5.4 背景列：“落覆盖类（`url()` 与 px 值无法用类名表达）”。 | 明确 overlay 的实现载体（如 `::before`/`::after` 伪元素或内层元素）及其 CSS 生成规则，并写进覆盖类产出契约。 |
| F7-07 | Minor | [design] design_draft §1.2 口径 1；§5.2 StyleIntent；§5.4 类族表 | 面板控件清单含“配色”，但 `StyleIntent` 只有 `background`，无文本颜色字段；类族正则表也只列 `bg-*` 用于配色意图，`text-*` 颜色族缺失。文档未明确“配色”是否仅指背景色，文本颜色编辑是否在 v1 范围内。 | §1.2：“属性控件集合必须相同（文本、链接、图片、类名、间距、配色、圆角、对齐、显隐、动效）”；§5.4：“`bg-*`（颜色族，用于配色意图）”；§5.2 StyleIntent 无 color 字段。 | 在 §1.2 或 §5.2 明确 v1“配色”覆盖背景色还是同时含文本色；若不含文本色，需从控件清单口径中剔除或标注为可后置。 |
| F7-08 | Minor | [structural] design_draft §5.2 散文与 NodeBase 接口 | `hidden` 字段只在接口代码块之后的散文中声明（`NodeBase.hidden?: Breakpoint[]`），`NodeBase` 接口代码块内未列出该字段；数据模型以代码块为契约来源时，该字段是否属于节点结构存在歧义。 | §5.2 代码块 `interface NodeBase { id; style; anim }`；紧随其后：“`hidden` 用断点数组表达：`NodeBase.hidden?: Breakpoint[]`”。 | 把 `hidden?: Breakpoint[]` 补入 `NodeBase` 接口定义，使散文描述与代码契约一致。 |
| F7-09 | Major | [structural] design_draft §5.7 params；§5.2 props | manifest 参数类型含 `link`，但 `ElementNode.props` 类型为 `Record<string, string | number | boolean>`，无法承载链接所需的 `href` + 文案（或结构化对象）；`link` 参数在节点模型中如何存储、渲染时如何取值未定义。 | §5.7：`params[].type` enum 含 `link`；§5.2：`props: Record<string, string | number | boolean>; // 仅片段实例`。 | 为 `link` 类型定义结构化值形态（如 `{ href, label }`）并放宽 props 值类型，或在 §5.7 注明 link 参数拆成两个扁平 prop 的命名规则。 |
| F7-10 | Major | [structural] design_draft §5.6 片段实例行；§5.7 group/allowedGroups | 拖入受限 slot 时，被拖入节点的组取自注册表 `manifest.group`；但粘贴节点与普通元素 `fragment` 为 `null`，其 `group` 取值未定义。这类节点能否落入声明了 `allowedGroups` 的 slot、按什么组名匹配，文档无规则。 | §5.6：“被拖入节点的组 = 注册表 `manifest.group`（按 `fragment.id` 查），需在 `allowedGroups` 内；片段缺失时组按 `""` 处理”；§5.7：`group` 供 slot 的 `allowedGroups` 匹配。 | 明确非片段节点的默认组（如 `""` 或独立 `inline` 组）及其与 `allowedGroups` 的匹配结果，并写清空数组/空串两种边界。 |
| F7-11 | Minor | [design] design_draft §10 拖拽语义行；§5.6；§12 决策记录 | 测试用例包含“键盘移动”“边缘自动滚动”，但 §5.6 落点契约只描述 Pointer Events 下的 rect 命中与插入下标；键盘移动的按键映射、落点切换规则，以及自动滚动的触发阈值与滚动区间，均无设计口径。 | §10：“跨栏移动、拒绝非法 slot、Esc 取消、边缘自动滚动、键盘移动……”；§5.6 仅讲 bounding rect 与主轴间隙；§12：“拖拽用 Pointer Events 自研”。 | 在 §5.6 补键盘移动的按键与落点规则、边缘自动滚动的触发边距/速度口径；若 v1 不做键盘拖拽，应从 §10 用例中移除。 |
| F7-12 | Major | [structural] design_draft §5.3 规则 5 | 惰性节点 `children === null` 且 `rawHtml` 非空时原样输出 `rawHtml`；规则同时称“在其外层加一个 `data-wp-node` 占位元素不改变布局：占位即该节点本身”。当 `rawHtml` 含多个根元素时，包裹占位元素本身就会改变布局；不包裹又无法把 `data-wp-node` 挂到多根集合上，两种说法互相矛盾。 | §5.3 规则 5：“原样输出 `rawHtml`（编辑模式下在其外层加一个 `data-wp-node` 占位元素不改变布局：占位即该节点本身，仅在前后追加 `data-wp-lazy="1"` 标记属性）”。 | 明确惰性多根 rawHtml 的挂载方式：要么允许渲染期包裹一个不产生盒模型影响的标记元素并说明其布局中立性，要么规定多根 rawHtml 必须先归并为单根再进入惰性态。 |
| F7-13 | Major | [design] concepts_brief §5；design_draft §13 判据 1 | 粘贴片段数量的验收口径两份文件不一致：概念简报要求“至少两个区块来自粘贴的 Tailwind 片段”，设计草案成功判据 1 为“至少一个粘贴片段”。同一成功判据存在两个可验收标准。 | concepts_brief §5：“其中至少两个区块来自粘贴的 Tailwind 片段”；design_draft §13 判据 1：“含真实图片、至少一个粘贴片段、一条入场动效”。 | 统一两份文件中的粘贴片段下限（一个或两个），并在 §13 判据与简报 §5 同步改写。 |
| F7-14 | Major | [design] concepts_brief §6 可观测性行；design_draft §5.12；§6.6 | 回滚/存档口径冲突：简报称“回滚靠工程快照（保留最近 20 个）”，草案为撤销栈 100 步 + IndexedDB 单份覆盖存档，不做多版本历史。是否保留多份工程快照，两份文件结论相反。 | concepts_brief §6：“回滚靠工程快照（保留最近 20 个）”；design_draft §5.12：“栈上限 100 条”；§6.6：“单份存档……不做多版本历史（v2 迭代再看）”。 | 以草案“单份存档 + 撤销栈”为准修订简报，或在草案中补回多份快照的存储与淘汰规则；二者只能保留一种口径。 |
| F7-15 | Minor | [design] concepts_brief §2 资源行；design_draft §6.4 | 图片处理口径不一致：简报要求“按栏位裁切”，草案 §6.4 只做长边缩放与 webp 转码，无裁切步骤；栏位宽高比如何作用于导出图片未在草案中体现。 | concepts_brief §2：“图片资源：本地拖入或填 URL，自动读取尺寸、按栏位裁切，导出时生成合适宽度”；design_draft §6.4 表：缩放至长边 1920、转 webp，未提裁切。 | 在 §6.4 明确 v1 是否按栏位裁切；若不裁切，修订简报措辞为“等比缩放”，并说明图片在窄栏位中的适配方式（`object-fit` 等）。 |
| F7-16 | Minor | [style] design_draft §5.4 覆盖类；§5.10 embed 选择器；§5.3 | 覆盖类与片段作用域选择器均以 `.wp-page` 为前缀（`.wp-page .wp-n-<id>`、`:where(.wp-page) .wp-f-…`），但渲染契约未规定 `.wp-page` 挂在文档树的哪个节点（`<body>`？根容器？），编辑器画布与导出页是否同一挂载点也未写明。 | §5.4：“覆盖类形如 `.wp-page .wp-n-<id>{…}`”；§5.10：“embed 模式统一输出 `:where(.wp-page) .wp-f-…`”；§5.3 渲染规则未提及该根类名。 | 在 §5.3 `renderDocument` 规则中写明 `.wp-page` 的挂载节点（标签/层级），并确认 editor 与 export 两侧挂载点一致。 |
| F7-17 | Minor | [structural] design_draft §5.2 inlineStyle；§5.3；§5.4 | 节点保留 `inlineStyle: Record<string,string>`，但渲染与落地契约未说明它最终写成元素 `style` 属性，还是并入 `.wp-n-<id>` 覆盖类；§5.4 三种节点形态表也未给内联样式的归属规则。 | §5.2：`inlineStyle: Record<string, string>; // 白名单属性制（§5.5）`；§5.3 渲染规则未提 inlineStyle 发射；§5.4 落地表只覆盖意图字段。 | 在 §5.3 或 §5.4 明确 inlineStyle 的输出形态（style 属性 / 覆盖类声明），以及它与 StyleIntent、classList 的层叠优先级。 |
| F7-18 | Nit | [structural] design_draft §5.6 普通元素行 | 落点表“普通元素”一行写“接受任意节点，除 `TextNode` 互为兄弟时按同级文本插入”，条件与处理结果表述不清：是禁止元素落入文本兄弟之间，还是把被拖元素转为同级文本节点，无法按字面复现。 | §5.6 表：“普通元素 | 接受任意节点，除 `TextNode` 互为兄弟时按同级文本插入”。 | 改写为两条可判定规则：元素节点与 TextNode 互为兄弟时的落点位置，以及被拖入节点在该位置的节点类型处理。 |

## 本次未覆盖的范围

- F4 范围内 §9.3 Tailwind v3→v4 映射、§9.4 产物级回滚字段的独立逐条核验（本次仅核对与导出/校验直接相关的版本与存档口径）。
- 代码级核对：按评审包要求，仓库为空仓，未核对任何源码实现；§8 列出的缺失引用（`classGroups.ts`、`fragment.json`、各 html/js/report.json 路径）按规则不当作缺陷。
- 非 F1–F5 章节：§7 可观测性、§8 安全权限细节、§11 风险未决项、§12 决策记录的逐条复核，不在本轮步骤 7 范围内。
