# Step 7 · 批评者评审（round-01）

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-design、egm-structural、egm-style |
| 步骤 | 7 |
| 范围 | F1 入口与粘贴链路（§2、§4.2、§5.2、§5.5、§6.4）；F2 渲染与样式（§4.1、§5.3、§5.4、§6.2、§6.3）；F3 拖拽与属性面板（§5.6、§5.9、§10）；F4 导出与校验（§5.10、§6.1、§9）；F5 数据模型与迁移（§5.1、§5.2、§9.1–9.3） |
| 对象类型 | technical |
| 只读 | 是 |
| 隔离模式 | fresh-subagent |
| 状态 | complete |

## 覆盖声明

- 已读：`docs/designs/2026-12-07-portal-page-builder/design_draft.md`（全文）
- 已读：`review_packet.md`（评审包第 5、6 节）
- 未读：清单外文件（无）

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F7-01 | Major | [design] §5.2（F1/F5） | `rawHtml` 惰性态下 `children` 在类型上仍是必填 `Node[]`，"惰性值"没有可编码的类型表达；且 `parseChildren()` 抛错时工程停在什么状态、走哪条错误路径未定义。 | §5.2 `ElementNode.children: Node[]`（非可选）；同节末段"若用户尚未在其内部编辑，则该节点保留原始 HTML 字符串，`children` 为惰性值"；`parseChildren()` 触发后未说明解析失败的回退状态。§6.1 错误码表仅覆盖 `renderNode` 抛错（E-RENDER），无粘贴/导入解析失败码。 | 在类型上明确惰性态表达（如 `children?: Node[] \| null` 并注明惰性约定），并补一条解析失败时的节点状态与校验码/提示路径。 |
| F7-02 | Minor | [structural] §5.4（F2） | 文档出现 `FragmentNode` 这一节点类型，但 §5.2 类型联合中不存在该类型，受控片段实际是 `ElementNode` 带 `fragment` 非空。 | §5.4 样式落地表第三行写 `FragmentNode`；§5.2 `type Node = PageNode \| ElementNode`，受控片段由 `ElementNode.fragment: FragmentRef \| null` 标识。同一对象两个叫法。 | 统一称谓为"带 FragmentRef 的 ElementNode"，或在 §5.2 补出 `FragmentNode` 类型定义。 |
| F7-03 | Major | [design] §5.3（F2） | `RenderContext.selectedNodeId` 字段与规则 2 自相矛盾：规则 2 规定选中态由 overlay 绘制、不写进 `renderNode` 输出，则该字段在渲染契约中没有消费方，实现者无法判断它是否应参与输出。 | §5.3 规则 2："选中态、拖拽态、插入线全部由 overlay 层与独立 CSS 绘制，**不写进 renderNode 输出**"；同节 `RenderContext` 又保留 `selectedNodeId?: NodeId`，注释"仅 editor 使用"。 | 要么删除 `selectedNodeId`，要么写明它在 renderNode 输出中的具体用途（若仅作 overlay 查询用，应移出 RenderContext）。 |
| F7-04 | Blocker | [design] §6.2（F2） | 导出静态化 iframe 被声明为"不执行脚本"，但同一步骤又要求在其中写入 Tailwind 运行时并等待其完成一次编译；脚本被禁则运行时无从执行，CSS 编译路径不闭合。 | §6.2 步骤 1：隐藏 iframe `sandbox="allow-same-origin"`，"不执行脚本"；步骤 2："等运行时完成一次编译（`requestAnimationFrame` × 2 + 轮询目标 `<style data-tw>` 出现）"。文档未说明禁脚本条件下 Tailwind 以何种非脚本方式产出 CSS。 | 明确 iframe 内 Tailwind 的工作方式（允许编译期脚本并收窄 sandbox，或改为预编译/纯 CSS 抽取），使"禁脚本"与"运行时编译"两者之一与另一条一致。 |
| F7-05 | Major | [design] §6.3（F2） | 受限模式强制 `cssStrategy: "source"`，但 source 策略的产物形态在浏览器端如何落地未定义，与"产物是 zip"的契约对不上。 | §6.3：运行时探测失败时"导出强制 `cssStrategy: 'source'`"，报告写明需在 CI 执行 `npm run build:css`；§5.10 定义 `source=输出源码 + 构建脚本`；§5.10 `exportProject` 返回 zip。受限模式下工程源码从哪来、构建脚本在何处执行均未说明。 | 定义 source 策略在本工具内的实际产物（导出源码目录/工程 JSON），或说明受限模式下导出的替代静态化路径。 |
| F7-06 | Minor | [structural] §6.1（F4） | 校验码表未收录 `W-TW-UNDEFINED`，但风险章节把它作为正式校验码使用。 | §11 U5："缺失时校验给 W-TW-UNDEFINED（列为 Warning，不阻断）"；§6.1 校验码表仅列 E-ALT、E-DUPID、E-NAV-LINK、E-FRAG-MISSING、E-RENDER、E-TW-TIMEOUT、W-BIG-IMG、W-EXT-SRC、W-SCRIPT，无该码。 | 把 `W-TW-UNDEFINED` 的触发条件、级别、处理补入 §6.1 表，或改 U5 引用表内已有 Warning 码。 |
| F7-07 | Major | [structural] §5.5 / §6.1（F1/F4） | 属性白名单不含 `id`，粘贴路径的 `id` 会被剥离；但 E-DUPID 校验"导出 HTML 中出现重复 `id`"，其校验对象来源未定义。 | §5.5 属性白名单：`class style href src srcset alt title target rel width height role aria-* data-wp-slot`，无 `id`；表外属性剥离。§6.1 `E-DUPID` 条件为"导出 HTML 中出现重复 `id`，阻断，列出重复值"。受控片段模板或编辑器生成节点是否产生 `id`、产生规则如何，文档未说明。 | 明确 `id` 是否保留及其来源（模板 id / 编辑器生成规则），或在白名单中放行 `id` 并补充唯一性约束。 |
| F7-08 | Major | [design] §5.6（F3） | 落点规则 3 比对"被拖入节点的 `fragment.group`"，但节点模型与 FragmentRef 中均无 `group` 字段，比对取值来源缺失。 | §5.6 规则 3："被拖入节点的 `fragment.group` 在 `allowedGroups` 内"；§5.2 `FragmentRef` 仅 `{ id, version }`，`ElementNode` 无 `group` 字段；`allowedGroups` 标注来自 manifest，但 group 的查询键与查询时机未写。 | 明确 group 取自 manifest 注册表（按 `fragment.id` 查 `group`），并在 §5.2/§5.6 写清查询路径与缺省值。 |
| F7-09 | Major | [design] §9.2 / §6.1（F4/F5） | 片段 major 版本不兼容场景按 E-FRAG-MISSING 阻断，但该校验码条件定义为"FragmentRef 在注册表中不存在"，与"注册表存在、仅版本不匹配"不是同一条件。 | §9.2："加载工程时若片段 `major` 不一致……导出按 E-FRAG-MISSING 阻断"；§6.1 `E-FRAG-MISSING` 条件："`FragmentRef` 在注册表中不存在"。两条口径覆盖的场景不同。 | 拆分出"版本 major 不兼容"专用校验码（或扩写 E-FRAG-MISSING 条件，明确覆盖注册表存在但 major 不匹配）。 |
| F7-10 | Major | [design] §5.1 / §6.4（F5/F1） | `origin: "url"` 的图片未定义 `width`/`height` 取值时机，但导出要求写 `width`/`height` 防 CLS；URL 图片这两个字段可能为空或为占位值。 | §6.4：本地导入"读 `naturalWidth/Height`"；URL 图片"编辑期直接用原 URL（不代理）"；导出"同时写 `width`/`height` 防 CLS"。§5.1 `AssetMeta.width/height` 为必填 number，未给 URL 来源的取值规则。 | 定义 URL 图片尺寸的获取时机（编辑期加载量取 / 导出前量取），以及量取失败时的处理与对应校验提示。 |
| F7-11 | Major | [structural] §2 / §5.8（F1） | v1 内置交互片段清单与导航消费引用的片段目录对不上，全文没有一份完整枚举 v1 内置片段 id 的清单。 | §2 交互行："内置交互片段 3 个：轮播、移动端抽屉、标签页"；§5.8 三处消费为 `fragments/site-header/`、`fragments/mobile-drawer/`、`fragments/site-footer/`。两组名称仅 mobile-drawer 交集，轮播、标签页、site-header、site-footer 各自归属未对账，§5.7 目录约定也未列全量片段清单。 | 在片段目录约定处补一份 v1 内置片段枚举（id / 职责 / 是否交互片段），使 §2 与 §5.8 引用可对账。 |
| F7-12 | Minor | [structural] §4.2（F1） | 粘贴路径"子节点落点"引用 §5.6，但 §5.6 是拖拽落点规则（指针位置 + bounding rect 算下标），不描述粘贴导入时 DOM 容器如何推断进节点树。 | §4.2 表格粘贴行："子节点落点：DOM 结构推断的容器（见 §5.6）"；§5.6 标题"落点规则（粘贴节点与拖拽节点共用）"，正文全部是拖拽命中与插入下标计算；粘贴后子树构建（哪些 DOM 节点进 `children`、哪些进 `rawHtml`）无对应章节。 | 修正引用章节，或补一节粘贴树构建规则，说明 DOM 节点到 `children`/`rawHtml` 的分界。 |
| F7-13 | Minor | [style] §5.10（F4） | `mode`（standalone/embed）与 `cssStrategy`（snapshot/source）是两个独立开关，但允许的组合未定义；source 模式下是否注入 preflight、embed 与 source 是否可组合，存在两种实现解释。 | §5.10 `ExportOptions`：`mode: "standalone" \| "embed"`（standalone 注入 preflight）、`cssStrategy: "snapshot" \| "source"`，二者无组合约束说明。 | 给出 mode × cssStrategy 的允许组合矩阵，或标注不允许的组合及其报错方式。 |
| F7-14 | Minor | [design] §5.3（F2） | 规则 5"同一节点重复渲染必须字节级一致"未限定模式；editor 模式 `assetResolver` 返回 blob URL，blob URL 跨渲染不稳定，该一致性在 editor 下不成立。 | §5.3 规则 5："同一节点重复渲染必须字节级一致（无随机 id、无时间戳）"；同节 `assetResolver`：editor 为 blob URL，export 为 `assets/xxx.webp`。 | 将规则 5 限定为 export 模式，或列明 editor 模式下允许变动的字段（blob URL 等）。 |
| F7-15 | Minor | [structural] §5.2（F5） | `Breakpoint` 类型未声明定义，断点集合未与 Tailwind 前缀对齐。 | §5.2 `NodeBase.hidden: Breakpoint[]`，注释示例 `["sm","md"]`；全文无 `type Breakpoint = ...`；§3 素材现状提到常见 `sm:/md:/lg:` 前缀，但 hidden 可取哪些断点未写全。 | 补 `Breakpoint` 字面联合定义，并注明与 Tailwind 断点档位（sm/md/lg/xl 等）的对应关系。 |
| F7-16 | Minor | [design] §5.5（F1） | URL scheme 白名单未覆盖 `data:`，粘贴进来的 `data:image/*` 图片会被剥离属性，但文档未声明这是预期行为，也未与本地素材流程衔接。 | §5.5 scheme 白名单：`http https mailto tel / ./ ../ #`；img `src` 可用 `data:image/...`；§5.1 `AssetMeta.origin` 仅 `"local" \| "url"`，无 data: 来源口径。 | 明确 `data:image/*` 是否放行；若剥离，在粘贴报告计数与提示中覆盖该情形。 |
| F7-17 | Minor | [design] §5.9（F3） | 文本命令按 `mergeKey` 在 600ms 窗口内合并，但窗口内切换页面、改选节点后旧窗口命令是否继续合并，作用域未定义。 | §5.9："文本输入按 `mergeKey` 在 600ms 窗口内合并为一条"；`mergeKey` 示例含节点 id `text:n_ab12:title`，但未说明跨页面/跨节点失焦后窗口是否关闭。 | 定义合并窗口的失效条件（切页、失焦、选中其他节点即关闭当前合并窗口）。 |
| F7-18 | Minor | [design] §5.5（F1） | 内联样式剥离规则未覆盖引号包裹的 `javascript:` URL 与 `-moz-binding` 等其他样式注入向量。 | §5.5 内联样式行："剥离 `behavior`、`expression(`、`url(javascript:`；其余原样保留"。未提 `url("javascript:...")` 引号变体、`-moz-binding` 等可被利用的 CSS 属性/函数。 | 把内联样式改为白名单属性制，或补全剥离模式清单（含引号变体与 XBL 绑定）。 |

## 未覆盖范围

- §5.7 目录约定（不在 F1–F5 分块内）
- §5.8 导航模型正文（仅作为 §2 片段清单对账的交叉依据引用）
- §6.5 存储失败、§7 可观测性、§10 测试用例逐条覆盖度、§11 风险与未决项、§12 决策记录（不在本轮 FeatureRange 内）
- 代码核对：评审包 `code_check=否`，未对任何源码路径做存在性核对。
