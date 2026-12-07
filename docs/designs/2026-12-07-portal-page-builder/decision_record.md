# 门户页面拖拽组装工具 · 裁决台账

| 项 | 内容 |
| --- | --- |
| 设计标识 | 2026-12-07-portal-page-builder |
| 状态 | reviewing |
| 当前轮次 | round-04（v5 草案） |

## 裁决口径

- PROPOSE FIX：接受，按建议改。
- CONTEST：驳回，必须引用评审者能读到的证据（文档章节、代码行、清单内文件）。
- ESCALATE：转给人决定，写清需要哪个层级的判断。
- DECLINE：本轮不改，写明接受的风险与复查时机。

## 轮次说明

| 轮次 | 处理 | 原因 |
| --- | --- | --- |
| voided-round-01（原 round-01） | 作废，不计入收敛 | 评审包白名单只含 `design_draft.md`，而草案把 A1–A9 与成功判据外置在概念简报里，导致 step5、step6 只能标 `incomplete`（输入缺口，非方案缺陷）。按技能"作废本轮、重新 packet、重新派发"处理：目录改名 `reviews/voided-round-01-缺白名单`，v1 草案留存为 `design_draft.v1.md`；该轮 94 条 finding 全部进入下方台账并已裁决，v2 草案据此重写；round-01 重新以 v2 开轮，白名单显式纳入概念简报。 |
| round-01（v2） | 正式第 1 轮 | v2 草案 + 概念简报同时入白名单，五步重跑 |

## 裁决台账

| Finding | 轮次 | 裁决 | 理由 / 证据 | 处置 | 状态 |
| --- | --- | --- | --- | --- | --- |
| F5-01 | voided-round-01 | PROPOSE FIX | 确认冲突：§6.2 步骤 1 写"不执行脚本"，步骤 2 却等运行时编译，导出主路径不可达 | 改为单文档架构：画布与编辑器同页，Tailwind 运行时在画布文档内运行，导出直接快照其 `<style>` 的 `cssRules`；删除隐藏 iframe、E-TW-TIMEOUT 与沙箱矛盾。见 v2 §6.2 | settled |
| F5-02 | voided-round-01 | PROPOSE FIX | 判据方向反了：惰性 `rawHtml` 子树不进校验集合 | 校验对象改为 `renderDocument()` 产出的最终 HTML 字符串（DOMParser 解析后检查 alt/id/链接），与 lazy 结构解耦。见 v2 §6.1 | settled |
| F5-03 | voided-round-01 | PROPOSE FIX | `text` 叶子串无法表达混合内容，`<p>标题 <span>高亮</span></p>` 无处安放 | 引入 `TextNode`（`kind:"text"`，仅 `value`），`Node` 联合三类；`ElementNode.text` 删除。见 v2 §5.2 | settled |
| F5-04 | voided-round-01 | PROPOSE FIX | 三个样式来源无优先级契约，`site.css` 与 utilities 层序未定义 | 固定层序 preflight → token → fragments → utilities → `site.css`；覆盖类输出 `.wp-page .wp-n-<id>`；editor 与 export 走同一覆盖类路径，不再用内联样式承载意图。见 v2 §5.4、§6.2 | settled |
| F5-05 | voided-round-01 | PROPOSE FIX | 断点变体被排除在改写之外，改基准档后宽屏无变化，属可见行为错误 | classList 改为 token 解析（`{variants, utility, value, arbitrary}`），按"同 utility + 同 variants 组"整组替换；未识别 token 在面板显示为只读徽标。见 v2 §5.4 | settled |
| F5-06 | voided-round-01 | PROPOSE FIX | §1.1"能力只在一条路径可用即缺陷"与 §4.2/§5.4 的落地分叉自相矛盾 | 改写判据为"两条入口的面板控件集合必须相同；落地方式允许不同（utility 改写 vs 覆盖类）"，并在 §4.2 增"产物同构性"列。见 v2 §1、§4.2 | settled |
| F5-07 | voided-round-01 | PROPOSE FIX | SVG 结构标签与几何属性被白名单剥离，图标破相 | `svg` 子树改黑名单规则：放行全部 SVG 结构标签与几何/表现属性，仅剥 `on*`、`script`、`foreignObject`、`javascript:` 与外部 `use href`；不做"保留文本子节点"式剥离。见 v2 §5.5 | settled |
| F5-08 | voided-round-01 | PROPOSE FIX | 只约束拖拽帧耗时，未约束"改类到样式生效"的延迟，且运行时来源未指定 | 增加编辑样式生效阈值（1000 节点、单次改动 ≤100ms、连续 20 次 P95 ≤100ms）；运行时固定为本地打包的 Tailwind v3.4 浏览器构建，禁用 CDN。见 v2 §3、§4.4、§11 | settled |
| F5-09 | voided-round-01 | PROPOSE FIX | 导出 head 只有 title，且 `meta`/`link` 被整体剥离 | `Page` 增 `meta`（description/og*/canonical/lang/robots）；`renderDocument()` 独立组装 head，`meta`/`link` 仅在 body 上下文剥离。见 v2 §5.1、§5.9 | settled |
| F5-10 | voided-round-01 | PROPOSE FIX | 范围总量与 3 周人力对不上，降级触发只盯技术风险且时点太晚 | 范围表拆"必须有 / 可后置"两栏；降级判定前移到第 3 天，用"500 节点 + 1 页 + 3 个真实片段 + 一次完整导出"最小切片判定。见 v2 §2.2、§4.4 | settled |
| F5-11 | voided-round-01 | PROPOSE FIX | "不做源码编辑器"与"支持任意 Tailwind 类"冲突，12 个类族封顶表达力 | 增节点级"类名 token 编辑器"（逐 token 增删、按 class 规则过滤），明确它不接受标签/属性/嵌套，硬边界仍成立。见 v2 §2.3、§5.4 | settled |
| F5-12 | voided-round-01 | PROPOSE FIX | 片段作用域只有"按 scopeClass 去重"一句，缺生成算法、`@apply` 处理与 embed 冲突规则 | scopeClass 定为 `wp-f-<id>-<hash8>`，片段选择器加载时强制加前缀（含 `@media` 内）；检测到 `@apply`/`@tailwind` 报片段错误并拒载；embed 模式统一 `:where(.wp-page)` 降权。见 v2 §5.10 | settled |
| F5-13 | voided-round-01 | PROPOSE FIX | 剥脚本后的静态形态未定义，粘贴轮播/抽屉结果不可预期 | 增静态降级规则表（轮播只显示第一张并标 `data-wp-degraded="carousel"`、标签页全部展开、抽屉渲染为常驻列表），画布在这些节点给"改用内置交互片段"入口。见 v2 §5.11 | settled |
| F5-14 | voided-round-01 | PROPOSE FIX | `rawHtml` 容器无子节点 rect，插入下标只能算出一处 | 落点前置条件加"首次作为落点前必须 `parseChildren`"，解析失败则禁止拖入并提示。见 v2 §5.6 | settled |
| F5-15 | voided-round-01 | PROPOSE FIX | E-ALT 按"存在空 alt"阻断，粘贴素材会退化为逐图补 alt | 粘贴时生成 alt 草案并标 `pending`；导出前提供集中"缺失 alt 清单"批量确认；装饰图可用 `role="presentation"` + 空 alt 显式豁免；E-ALT 条件改为"存在未确认项"。见 v2 §6.1、§6.4 | settled |
| F5-16 | voided-round-01 | PROPOSE FIX | path/href 目录语义未归一化，`/` 与 `about.html` 都会误判断链 | 定义 `normalizePath()`（`/`、`/index.html`、`index.html` 等价）与导出的站内链接改写策略；四种写法各有正例用例。见 v2 §5.8、§10 | settled |
| F5-17 | voided-round-01 | PROPOSE FIX | 受限模式只禁类名编辑，意图编辑仍改类却不生效，属静默降级 | 给受限模式可用/禁用矩阵：意图编辑改走覆盖类（有样式、可导出），类名编辑禁用，统一提示并把模式写进 `report.json`。见 v2 §6.3 | settled |
| F5-18 | voided-round-01 | PROPOSE FIX | `style` 双写、`data-wp-slot` 是否剥离未定，"导出无 data-wp-*"不可断言 | `style` 解析后只进 `inlineStyle`、attrs 不留；导入时 `data-wp-slot` 立即转 `slots` 结构并删除属性。见 v2 §5.3 | settled |
| F5-19 | voided-round-01 | DECLINE | 自研 token→原子 CSS 需覆盖 Tailwind 全部 utility（约 200 族 + 变体 + 任意值/calc/渐变），3 周内不可行；由官方编译器产出 CSS 才能保证类覆盖等价。接受"导出依赖一次运行时快照"这一剩余风险 | 保留运行时生成 + 快照；若导出 CSS 体积或快照稳定性成为主要问题再评估 | settled |
| F5-20 | voided-round-01 | DECLINE | A/B/C 可编辑度等级是有效的产品能力，但 v1 无消费方数据支撑判据设计，且增加导入与 UI 工作量 | 上线后按真实粘贴返工率复查（记录"改不动"工单） | settled |
| F5-21 | voided-round-01 | DECLINE | 粘贴→受控片段晋升属生态沉淀能力，与 3 周周期冲突（要生成 manifest 草案、推断 params/slots、缩略图） | v2 迭代评估；触发条件：受控片段库超过 30 个或同一粘贴片段被复用 5 次以上 | settled |
| F5-22 | voided-round-01 | PROPOSE FIX | "bounding box 偏差 ≤1px"无采样口径，不可验收也进不了 CI | 定义 `geometryFingerprint`（3 档视口 × 每节点矩形）写入 `report.json`，阈值分级 ≤1px 通过 / 1–4px 记差异 / >4px 阻断。见 v2 §6.2、§10 | settled |
| F5-23 | voided-round-01 | DECLINE | "扫描即建桩"会引入主题系统（v1 已按 F8-05 砍掉 extend），与 YAGNI 结论冲突 | 保留 W-TW-UNDEFINED 提示与"改用内置调色板"建议；若真实片段自定义色占比 >20% 再建主题系统 | settled |
| F5-24 | voided-round-01 | PROPOSE FIX | 入场动效的 `opacity:0` 初值在脚本失败时会导致整屏空白 | 隐藏初值挂在 `motion.js` 同步打上的 `html.wp-motion` 之下，类未加则内容默认可见；统一遵守 `prefers-reduced-motion`；增"禁用 JS 打开导出页内容全可见"用例。见 v2 §6.5、§10 | settled |
| F5-25 | voided-round-01 | PROPOSE FIX | `apply`/`revert` 双写必然漂移，现有漂移检测只比节点数量 | 命令改为节点级 patch（`{path, before, after}`），revert 由统一 patch 应用器生成；开发态加 `revert(apply(p))` 深比较断言。见 v2 §5.12 | settled |
| F6-01 | voided-round-01 | PROPOSE FIX | 确实：草案把 A1–A9 与成功判据外置，白名单内无处核对 | v2 把 A1–A9 摘要与成功判据全文收进草案 §13；并显式引用 `concepts_brief.md` 进白名单 | settled |
| F6-02 | voided-round-01 | PROPOSE FIX | `FragmentNode` 与联合类型不符，同一物两个叫法 | 全文统一为"片段实例 = `fragment != null` 的 `ElementNode`"，删除 `FragmentNode` 术语 | settled |
| F6-03 | voided-round-01 | PROPOSE FIX | 预设数量 5 与枚举 4 个实值对不上 | 枚举补足 5 个（fade-up / fade-in / scale-in / slide-left / slide-right），删除 `"none"`（无动效统一用 `anim: null`）。见 v2 §5.2 | settled |
| F6-04 | voided-round-01 | PROPOSE FIX | `Breakpoint` 类型未声明 | 补 `type Breakpoint = "sm" \| "md" \| "lg" \| "xl"`，并说明与 classList 中 `sm:`/`md:` 前缀的对应。见 v2 §5.2 | settled |
| F6-05 | voided-round-01 | PROPOSE FIX | 文本是节点还是字段口径不一 | 采用 `TextNode`，§5.6 落点条件改为"无 `TextNode` 子节点"。见 v2 §5.2、§5.6 | settled |
| F6-06 | voided-round-01 | PROPOSE FIX | `cssStrategy: "source"` 的产物与目录无落点 | 按 F8-03 砍掉 source 策略与 `build.css` 相关产物，该缺口随之关闭。见 v2 §5.9 | settled |
| F6-07 | voided-round-01 | PROPOSE FIX | `W-TW-UNDEFINED` 未登记进 §6.1 表 | 补入码表并同时补齐 E-DUP-PATH、E-PARSE、E-FRAG-VERSION、F-MULTIROOT、W-IMG-NOSIZE、E-IMG-TOOBIG。见 v2 §6.1 | settled |
| F6-08 | voided-round-01 | PROPOSE FIX | 60KB 与 80KB 两个数字层级不明 | 定为：≤60KB 达标基线；60–80KB 记 Warning 并提示精简；>80KB 阻断导出并提示关闭动效/精简片段。见 v2 §6.1 | settled |
| F6-09 | voided-round-01 | PROPOSE FIX | 片段节点 `rawHtml` 来源与占位块未定义 | 按 F8-07 砍掉版本兜底路径，删除 `fallbackHtml`；片段错配直接 E-FRAG-VERSION 阻断。见 v2 §9.2 | settled |
| F6-10 | voided-round-01 | PROPOSE FIX | 三处清单对不上，标签页片段目录名缺失 | 补 v1 内置片段全表（id / 职责 / 是否交互）。见 v2 §5.10 | settled |
| F6-11 | voided-round-01 | PROPOSE FIX | `sanitizeRichText` 无签名，与 `sanitizeHtml` 边界不清 | 补签名 `sanitizeRichText(html): {html, removedTags, removedAttrs}` 与 manifest 参数类型枚举。见 v2 §5.10、§8 | settled |
| F6-12 | voided-round-01 | PROPOSE FIX | 快照与撤销栈两套机制的衔接未写 | 按 F8-06 砍掉历史快照面板，只保留"自动存档 1 份 + 撤销栈"，并写明存档不参与撤销。见 v2 §5.12、§6.6 | settled |
| F6-13 | voided-round-01 | PROPOSE FIX | editor 与 export 的样式落地方式未同源 | editor 同样写 `.wp-n-<id>` 覆盖类（注入画布样式表），仅 `data-wp-node` 与 overlay 不同。见 v2 §5.4、§6.2 | settled |
| F6-14 | voided-round-01 | PROPOSE FIX | 粘贴图片的资产登记路径未定义 | `ElementNode` 增 `assetId?: AssetId`（`img`/`source` 用）；粘贴即登记 `origin:"url"`，导出前量取尺寸。见 v2 §5.2、§6.4 | settled |
| F6-15 | voided-round-01 | PROPOSE FIX | `button` 放行但无行为定义 | 导入时：带 `onclick`/无 `href` 的 `button` 转 `span` 并保留样式类，带 `data-href` 的转 `a`；转换写进粘贴报告。见 v2 §5.5 | settled |
| F6-16 | voided-round-01 | PROPOSE FIX | `interactions.js` 无体积上限与拆包口径 | 按片段拆包，单片段脚本 ≤2KB，已用片段脚本合计 ≤6KB；不受"动效运行时 ≤3KB"预算约束但计入导出体积报告。见 v2 §5.9 | settled |
| F7-01 | voided-round-01 | PROPOSE FIX | 惰性态在类型上无法表达，解析失败无错误路径 | `children?: Node[] \| null`（`null` = 惰性未解析），补 `parseChildren()` 失败状态与 E-PARSE 码。见 v2 §5.2、§6.1 | settled |
| F7-02 | voided-round-01 | PROPOSE FIX | 同 F6-02 | 统一术语，见 F6-02 处置 | settled |
| F7-03 | voided-round-01 | PROPOSE FIX | `selectedNodeId` 在渲染契约里无消费方 | 从 `RenderContext` 删除；选中态只走 overlay。见 v2 §5.3 | settled |
| F7-04 | voided-round-01 | PROPOSE FIX | 同 F5-01 | 单文档架构，删除 iframe 与"不执行脚本"冲突表述。见 v2 §6.2 | settled |
| F7-05 | voided-round-01 | PROPOSE FIX | source 策略在浏览器端无落地形态 | 砍掉 source 策略（同 F8-03）。见 v2 §5.9 | settled |
| F7-06 | voided-round-01 | PROPOSE FIX | 同 F6-07 | 补码表 | settled |
| F7-07 | voided-round-01 | PROPOSE FIX | `id` 被剥离但 E-DUPID 校验 id，来源不明 | `id` 放行但导入期前缀化为 `wp-i-<4位hash>-<原id>`，页内锚点同步改写；校验在最终 HTML 上做。见 v2 §5.5、§6.1 | settled |
| F7-08 | voided-round-01 | PROPOSE FIX | `fragment.group` 取值来源缺失 | 明确 group 一律取自注册表 `manifest.group`（按 `fragment.id` 查），片段缺失时按 `""` 处理并禁止落入受限 slot。见 v2 §5.6 | settled |
| F7-09 | voided-round-01 | PROPOSE FIX | 版本不匹配与"注册表不存在"混用同一码 | 拆分 E-FRAG-VERSION（注册表存在但 major 不符）与 E-FRAG-MISSING。见 v2 §6.1、§9.2 | settled |
| F7-10 | voided-round-01 | PROPOSE FIX | URL 图片尺寸取值时机未定 | 编辑期 `new Image()` 量取并写回 `AssetMeta`；失败记 0，导出不写 `width/height` 并给 W-IMG-NOSIZE。见 v2 §6.4 | settled |
| F7-11 | voided-round-01 | PROPOSE FIX | 内置片段清单与 §5.8 对不上 | 补 v1 内置片段全表，§5.8 三处消费与 §2 三处交互对账。见 v2 §5.10 | settled |
| F7-12 | voided-round-01 | PROPOSE FIX | §4.2 引用 §5.6 描述粘贴树构建，章节错位 | 新增 §5.11"粘贴与解析规则"，§4.2 改引用。见 v2 §5.11 | settled |
| F7-13 | voided-round-01 | PROPOSE FIX | `mode` × `cssStrategy` 组合未定义 | 砍掉 `cssStrategy`，仅保留 `mode: standalone \| embed`。见 v2 §5.9 | settled |
| F7-14 | voided-round-01 | PROPOSE FIX | 规则 5 字节一致在 editor 下不成立（blob URL） | 规则 5 限定 export 模式；editor 允许 `assetResolver` 返回值变化。见 v2 §5.3 | settled |
| F7-15 | voided-round-01 | PROPOSE FIX | 同 F6-04 | 补 `Breakpoint` 定义 | settled |
| F7-16 | voided-round-01 | PROPOSE FIX | `data:image/*` 未定义放行策略 | 放行 `data:image/(png\|jpeg\|webp\|gif);base64`，导入时转存为本地资产并从 attrs 移除；其余 `data:` 剥离。见 v2 §5.5、§6.4 | settled |
| F7-17 | voided-round-01 | PROPOSE FIX | `mergeKey` 合并窗口的失效条件未定 | 切页、失焦、选中其他节点、执行非文本命令任一发生即关闭窗口。见 v2 §5.12 | settled |
| F7-18 | voided-round-01 | PROPOSE FIX | 内联样式剥离是黑名单，漏引号变体与 XBL | 改为属性白名单制：只保留 `background*|color|border*|border-radius|box-shadow|padding*|margin*|display|flex*|grid*|gap|width|max-width|height|object-fit|opacity|text-align|font-*|line-height|letter-spacing`，值里出现 `url(javascript:`/`expression(` 即整条丢弃。见 v2 §5.5 | settled |
| F8-01 | voided-round-01 | PROPOSE FIX | v4 映射表在 v1 无消费方 | 删除 §9.3 与 `src/import/tw-mapping.ts`；v4 升级时再建。见 v2 §9 | settled |
| F8-02 | voided-round-01 | PROPOSE FIX | 恒等迁移链是空框架 | 删除迁移注册表；保留 `schemaVersion` 字段用于版本比对，缺失按 1 处理。见 v2 §9.1 | settled |
| F8-03 | voided-round-01 | PROPOSE FIX | source 导出链路 3 周内无必要 | 砍掉 `cssStrategy`、`build.md` 与 CI 提示；快照失败直接阻断导出并给出可操作提示。见 v2 §5.9、§6.2 | settled |
| F8-04 | voided-round-01 | PROPOSE FIX | 嵌入钩子无调用方 | 删除 `onExportArchive`；导出直接返回 Blob 触发下载。见 v2 §5.9 | settled |
| F8-05 | voided-round-01 | PROPOSE FIX | 工程级主题扩展与 v1 范围无关 | 删除 `Theme.tailwind.extend` 与主题编辑器；保留 `W-TW-UNDEFINED` 提示。见 v2 §5.1 | settled |
| F8-06 | voided-round-01 | PROPOSE FIX | 版本历史面板无消费方 | 删除历史面板与 20 快照策略，保留自动存档 1 份 + 撤销栈。见 v2 §6.6 | settled |
| F8-07 | voided-round-01 | PROPOSE FIX | 片段跨版本兼容分支无分发场景 | 删除语义化版本兼容规则与 `fallbackHtml`；只校验版本一致，错配 E-FRAG-VERSION 阻断。见 v2 §9.2 | settled |
| F8-08 | voided-round-01 | PROPOSE FIX | 双档 srcset 增加导出耗时与素材条目，v1 无多分辨率素材要求 | 改为单档 webp（长边 ≤1920），保留 `width`/`height` 防 CLS。见 v2 §6.4 | settled |
| F8-09 | voided-round-01 | PROPOSE FIX | 报告开关无关闭场景 | 删除 `includeReport`，报告固定产出。见 v2 §5.9 | settled |
| F8-10 | voided-round-01 | PROPOSE FIX | 批量本地化按钮无对应面板 | 删除该入口，保留导出期逐个尝试 + W-EXT-SRC。见 v2 §11 | settled |
| F8-11 | voided-round-01 | PROPOSE FIX | 同 F7-03 | 删除 `selectedNodeId` | settled |
| F8-12 | voided-round-01 | PROPOSE FIX | 两个主题字段无编辑入口 | 砍 `fontStack`；`containerMaxWidth` 降为常量 1200px 写入 `base.css`，不进 `Theme`。见 v2 §5.1 | settled |
| F9-01 | voided-round-01 | PROPOSE FIX | manifest 契约全文缺失，实现者无接口可照写 | 补完整 `fragment.json` schema（字段、类型、必填、参数类型枚举、slot 约束）。见 v2 §5.7 | settled |
| F9-02 | voided-round-01 | PROPOSE FIX | 同 F6-04 | 补 `Breakpoint` 定义 | settled |
| F9-03 | voided-round-01 | PROPOSE FIX | `SpacingToken` 到类名/px 的映射表缺失 | 补 token→{类名, px} 对照表（none 0 / xs 8 / sm 12 / md 16 / lg 24 / xl 40）。见 v2 §5.4 | settled |
| F9-04 | voided-round-01 | PROPOSE FIX | `background` 三型字段约束未分列 | 按 `type` 给必填/可选约束，`overlayOpacity` 限定 0–1。见 v2 §5.2 | settled |
| F9-05 | voided-round-01 | PROPOSE FIX | 同 F6-02 | 统一术语 | settled |
| F9-06 | voided-round-01 | PROPOSE FIX | `Page.path` 唯一性无校验码 | 新增 E-DUP-PATH（Blocker，定位到两个 page id）。见 v2 §6.1 | settled |
| F9-07 | voided-round-01 | PROPOSE FIX | 四条已声明不变量未入码表 | 补 E-PARSE、E-IMG-TOOBIG、F-MULTIROOT、W-TW-UNDEFINED。见 v2 §6.1 | settled |
| F9-08 | voided-round-01 | PROPOSE FIX | 同 F5-01 | 单文档架构消除该矛盾 | settled |
| F9-09 | voided-round-01 | PROPOSE FIX | 运行时探测无断言值与超时 | 探测断言 `getComputedStyle(probe).paddingTop === "16px"`，轮询上限 2s，超时进受限模式。见 v2 §6.3 | settled |
| F9-10 | voided-round-01 | PROPOSE FIX | 图片压缩区间与升档规则缺口 | 补分支表：≤1920 且 ≤2MB 原样转 webp；超尺寸缩至长边 1920；>20MB 拒绝；不放大。见 v2 §6.4 | settled |
| F9-11 | voided-round-01 | PROPOSE FIX | `RENDER-DRIFT` 计数会被惰性子树误报 | 只比较"已解析子树"的节点数与 `data-wp-node` 数；惰性节点以单一占位元素计 1。见 v2 §6.6 | settled |
| F9-12 | voided-round-01 | PROPOSE FIX | 测试行未覆盖已声明的失败路径 | 补 4 行：运行时失效进受限模式、IDB 写失败 30s 重试、standalone/embed 两套 base.css、禁用 JS 内容可见。见 v2 §10 | settled |
| F9-13 | voided-round-01 | PROPOSE FIX | "12 组 payload"只列 5 组 | 列全 12 组。见 v2 §10 | settled |
| F9-14 | voided-round-01 | PROPOSE FIX | 等价断言维度未定义 | 定义比较维度：标签路径 + 属性集合（不含顺序）+ class token 顺序 + 文本；注释丢弃、SVG 子树整体比较。见 v2 §10 | settled |
| F9-15 | voided-round-01 | PROPOSE FIX | 性能口径逐帧 8ms 与 P95 8ms 不一致 | 统一为"逐帧 ≤16ms 且 P95 脚本 ≤8ms"，与 §3 一致。见 v2 §3、§10 | settled |
| F9-16 | voided-round-01 | PROPOSE FIX | `report.json` 缺回溯字段 | 补 `schemaVersion`、`projectUpdatedAt`、`geometryFingerprint`、`runtimeMode`。见 v2 §5.9、§7 | settled |
| F9-17 | voided-round-01 | PROPOSE FIX | 迁移与版本比较缺口 | 迁移框架已删；补 `schemaVersion` 缺失按 1 处理、打开后做 schema 校验；片段版本只校验 major。见 v2 §9 | settled |
| F9-18 | voided-round-01 | PROPOSE FIX | 快照驱逐规则缺失 | 快照策略已删，改为"单份自动存档覆盖写"，不涉及驱逐。见 v2 §6.6 | settled |
| F9-19 | voided-round-01 | PROPOSE FIX | v4 映射入口未界定 | 映射随 F8-01 一并删除。见 v2 §9 | settled |
| F9-20 | voided-round-01 | PROPOSE FIX | 若干字段默认值与约束缺失 | 补默认常量表（token 键集、containerMaxWidth 1200、标题 ≤60 字、alt ≤120 字）与按 `origin` 的字段必填规则。见 v2 §5.1 | settled |
| F9-21 | voided-round-01 | PROPOSE FIX | "含 Tailwind 类"的判定规则未定义 | 定义为 token 首段（去变体后）命中类族正则表即视为 Tailwind 节点。见 v2 §5.4 | settled |
| F9-22 | voided-round-01 | PROPOSE FIX | E-NAV-LINK 适用元素与 W-BIG-IMG 统计档位含糊 | E-NAV-LINK 只校验带 `href` 的 `a`；W-BIG-IMG 按单档产物（唯一档）判定。见 v2 §6.1 | settled |
| F9-23 | voided-round-01 | PROPOSE FIX | `preset:"none"` 与 `anim:null` 语义重叠 | 删除 `"none"`，无动效统一 `anim: null`。见 v2 §5.2 | settled |

## 裁决台账（round-01 · v2，74 条）

同一根因的重复 finding 合并一行，`Finding` 列列全 id。裁决全部落在 v3 草案与 v3 概念简报。

| Finding | 裁决 | 理由 | 处置 | 状态 |
| --- | --- | --- | --- | --- |
| F5-01 F5-02 F5-03 F5-04 F5-05 F5-06 F6-01 F6-02 F6-07 F6-08 F6-10 F7-13 F7-14 F7-15 | PROPOSE FIX | 简报与草案对同一口径给了两套数字：快照 20 份 vs 单份、粘贴片段"至少两个"vs"一个"、片段数 12–20 vs 8、裁切 vs 只缩放、click 触发 vs 只列 hover/scroll、长任务 50ms vs 16ms/P95 8ms。读者无法判断哪份有效 | 统一以草案为技术口径，改写简报：单份自动存档 + 撤销栈 100 步；两个区块来自粘贴片段；内置片段 8 个（砍档到 6）；等比缩放 + `object-fit`，v1 不裁切；动效只 hover/scroll；性能统一"逐帧 ≤16ms、单帧脚本 P95 ≤8ms" | settled |
| F5-07 F6-05 | PROPOSE FIX | 简报写了 Vite + TypeScript，草案 §3 没有技术栈行 | 草案 §3 增技术栈行（Vite 5 + TS 5，ES2022，无框架/组件库/路由库） | settled |
| F5-08 F6-09 | PROPOSE FIX | 标签页降级提示指向不存在的 `tabs` 片段 | v1 只保留轮播、移动抽屉两条专属降级规则，其余结构走通用净化；提示只指向存在的片段 | settled |
| F5-09 F9-03 F9-04 F6-13 | PROPOSE FIX | 几何阈值三套说法（≤1px / ≤4px / 未定义采集时点与记录结构），验收无法断言 | §6.2 定"两侧各采一次、按 nodeId+viewport 配对"；三档 ≤1px 通过 / 1–4px Warning / >4px E-GEOMETRY；§4.4 注明 4px 为第 3 天临时口径；§5.9 补 `FingerprintEntry` 结构 | settled |
| F5-10 F7-09 F9-08 F8-07 | PROPOSE FIX | `props` 只允许 string/number/boolean，承载不了图片与富文本；`link` 参数无映射规则也无 built-in 使用方 | 增 `PropValue = string | number | boolean | {assetId} | {html}`；manifest `params.type` 砍 `link`，链接编辑走元素 `href` | settled |
| F5-11 F7-01 F6-04 F7-12 F7-18 | PROPOSE FIX | 多根粘贴、惰性 `rawHtml` 挂点、`TextNode` 兄弟落点三处表述互相矛盾（"整块成为一个节点"vs"占位即本身"） | §5.11 明确"每个顶层元素各成一个同级节点、子树惰性单根、异常多根用 `display:contents` 包裹且不进树"；§5.3 规则 5 改为把标记挂到唯一根元素；§5.6 补 TextNode 允许的父元素与混合下标规则 | settled |
| F5-12 | PROPOSE FIX | 受限模式下粘贴的 utility 类在画布无样式，导出却可能带样式，属静默不一致 | §6.3 矩阵增一行：受限模式禁用粘贴入口并给出原因提示 | settled |
| F5-13 | DECLINE | 把粘贴节点"固化"为本地受控片段需要反推 params/slots 契约，3 周内无消费方且易产生半成品片段库 | v1 不做；复查时机：用户提出"把经常复用的粘贴区块存成我的片段"需求时 | settled |
| F6-03 F7-16 | PROPOSE FIX | `.wp-page` 前缀的挂载元素全文未定义，覆盖类与片段作用域选择器都依赖它 | §5.3 规则 1：`export` 输出 `<body class="wp-page">`，`editor` 在画布容器内挂 `<div class="wp-page" data-wp-canvas>` | settled |
| F6-06 | PROPOSE FIX | `origin:"inline"` 落盘后语义未定 | §5.1 `AssetMeta` 注释：落盘后按 local 处理但保留 `origin` 原值，`sourceUrl` 为空 | settled |
| F6-11 | PROPOSE FIX | 草案正文引用评审 finding 编号（F8-05 等），读者无法核验 | 删除草案内的 finding 编号引用，改为直接写结论 | settled |
| F6-12 F7-08 F9-02 | PROPOSE FIX | `hidden`、`parseStatus` 只在散文里出现，接口体没有 | `NodeBase.hidden?: Breakpoint[]`、`ElementNode.parseStatus?: "ok" | "parseError"` 进接口，散文段改为解释两套隐藏机制的优先级 | settled |
| F6-14 F7-17 | PROPOSE FIX | 双路径表写"内联样式"为样式来源，但契约规定意图不写 `style` 属性 | §5.4 增"`inlineStyle` 与意图同路"：声明合并进覆盖类，意图先生成、`inlineStyle` 后写；§4.2 表同步 | settled |
| F7-02 F9-13 | PROPOSE FIX | 入口表有"工程 JSON 导入"，但没有导入流程与失败边界 | §9.1 补六步流程（JSON 解析 → schemaVersion → 容量 → 结构 → 失败不覆盖当前工程 → 不重生 id） | settled |
| F7-03 | PROPOSE FIX | `assets(id) => string` 无法表达外链回退所需的 `referrerPolicy` 与尺寸 | 改为返回 `AssetResolution{src, referrerPolicy?, width?, height?}` | settled |
| F7-04 | PROPOSE FIX | 画布关 preflight 而 standalone 开 preflight，1px 比较基准不同 | 两者注入同一份构建期固化的 preflight；embed 不含 preflight，其指纹只记录、`pass` 恒 true 并标 `embed-baseline` | settled |
| F7-05 | PROPOSE FIX | `paddingY`/`paddingX` 双轴发射 `py/px` 还是 `p` 未定 | §5.4 增双轴发射规则（`py-*`+`px-*`，已有 `p-*` 先拆轴） | settled |
| F7-06 | PROPOSE FIX | `overlayOpacity` 无承载元素 | §5.4 增规则：`::before` + `--wp-ov`，不改 DOM 结构 | settled |
| F7-07 | PROPOSE FIX | 控件清单有"配色"，`StyleIntent` 只有一个背景色 | `StyleIntent` 增 `textColor`，并在 §1.2 与控件清单标注"配色 = 背景色 + 文本色" | settled |
| F7-10 | PROPOSE FIX | 非片段节点拖入受限 slot 时组名取不到 | 非片段节点组一律取 `"inline"`；`allowedGroups` 空/缺省 = 不限 | settled |
| F7-11 | PROPOSE FIX | 测试里有"键盘移动""边缘自动滚动"，契约只写指针 | §5.6 补键盘移动（Alt+方向，可撤销）与边缘自动滚动（12px/帧，不入栈） | settled |
| F8-01 F8-02 F8-03 F8-04 F8-05 F8-06 F8-08 | PROPOSE FIX | 七处为假想未来预留：社交元数据、`shadow` 意图、`Command.timestamp`、高版本拒绝分支、嵌入解耦/Blob、运行期性能埋点、标签页与下拉菜单专属降级 | 全部删除：`PageMeta` 只留 description/lang；`StyleIntent` 删 `shadow`；`Command` 删 `timestamp`；版本不一致直接拒绝不保留下载出口；U1 改为"导出器纯函数、v1 不做嵌入改造"；性能只在开发期基准脚本断言；标签页/下拉菜单降级行删除 | settled |
| F8-09 F8-10 F8-11 | NO-CHANGE | 三条结论本就是"保留"：受限模式、standalone/embed 双模式、片段 major 比对 | 保留，不作改动 | settled |
| F9-01 F9-15 | PROPOSE FIX | `validations[]` 无子结构，报告字段无消费说明 | §5.9 补 `Report` 与 `ValidationRecord` 结构；§9.4 明确 `report.json` 只作溯源、不承担回滚 | settled |
| F9-05 | PROPOSE FIX | 单页 1000 节点、工程 5MB 无错误码；素材 200MB 无口径 | 增 E-PROJECT-SIZE、E-NODE-LIMIT（含拦截阶段）与 W-ASSET-TOTAL（Warning 不阻断） | settled |
| F9-06 | PROPOSE FIX | `SCRIPT-FAIL`、`RENDER-DRIFT` 是否算校验码不明 | 明确为日志/错误面板事件，不进校验器、不阻断导出 | settled |
| F9-07 F9-16 | PROPOSE FIX | `mime`/`width`/`height`/`bytes` 约束与 `W-IMG-NOSIZE` 触发条件没闭合 | `AssetMeta` 补 mime 枚举、`width/height=0` 仅 `origin="url"` 量取失败、`bytes` 落盘后写入；E-ALT 措辞与 `altStatus` 对齐 | settled |
| F9-09 | PROPOSE FIX | 受限模式弹窗取消行为、`utilities.css` 是否空文件、E-SNAPSHOT 与受限边界未定 | §6.3 三条边界：可取消且不改状态；`utilities.css` 恒存在（空文件）；探针失败进受限、快照失败 E-SNAPSHOT 阻断 | settled |
| F9-10 | PROPOSE FIX | 外链图片失败无重试、无阻断线、alt 兜底不明 | §6.4：超时 8s、重试 1 次、失败保留外链 + `no-referrer` + W-EXT-SRC；不设外链占比阻断线 | settled |
| F9-11 F9-12 | PROPOSE FIX | U4/U7、撤销栈 100 条、600ms 合并窗口、几何三档在 §10 无用例 | §10 增 5 行用例（几何三档含 2px/6px 打桩、容量与导入四组、撤销栈、外链失败、Safari 粘贴形态） | settled |
| F9-14 | PROPOSE FIX | minor/patch 兼容但无提示与回写规则 | §9.2：面板提示已升级、不自动迁移 props/slots、不自动回写版本（用户编辑保存时才回写） | settled |
| F9-17 | PROPOSE FIX | 目录树 `assets/` 注释与 §6.4 不一致 | 补"原图小于 800px 不放大，详见 §6.4" | settled |
| F9-18 | PROPOSE FIX | `NavItem.id` 无格式，2 层校验、空 label/href 未定 | 定 `v_` + 8 位 base36；深度 ≤2、空 label 阻断该次添加、空 href 表示分组项、同父 id 唯一 | settled |



## 裁决台账（round-02 · v3，52 条）

| Finding | 裁决 | 理由 | 处置 | 状态 |
| --- | --- | --- | --- | --- |
| F5-01 F6-02 F7-01 F8-06 | PROPOSE FIX | "素材总量 >200MB"被同时写成 Warning 与 Blocker，导出是否阻断不可复现 | E-IMG-TOOBIG 只保留"单文件 >20MB"；总量只留 W-ASSET-TOTAL（不阻断） | settled |
| F5-02 | PROPOSE FIX | 指纹要求在"导出预览页"采集，但契约只有 `exportProject() → Blob`，没有从 zip 到可服务目录的路径 | §6.2 拆两步：`buildPreview()` 用 Service Worker 把内存文件表挂到 `/__wp-preview/`，隐藏 iframe 加载采集；`exportProject()` 只打包下载；SW 不可用时跳过并记 `previewSkipped` | settled |
| F6-01 F7-02 F9-01 | PROPOSE FIX | `allowedGroups` 缺省语义 §5.6 与 §5.7 相反 | 统一为"空数组或缺省 = 不限" | settled |
| F6-03 F5-04 | PROPOSE FIX | E-NAV-LINK 同时是 Warning 与 Blocker | 空 label 改用新码 W-NAV-LABEL（Warning）；E-NAV-LINK 保持 Blocker | settled |
| F5-03 F7-04 | PROPOSE FIX | `text.maxLength`、`number.min/max` 越界无校验口径 | 面板输入层直接约束；导入/工程加载越界按边界裁剪并记 W-FRAG-PARAM（Warning）；E-FRAG-PARAM 仍只管缺值与 assetId 不存在 | settled |
| F5-05 F7-08 F9-02 | PROPOSE FIX | "children 深度 ≤2"计数基准不明 | 明确根级为第 1 层、第 2 层 children 必须为空数组、第 3 层一律不接受 | settled |
| F5-06 | PROPOSE FIX | embed "只注入 token"未定义 token 是什么 | `RenderContext` 注释定义 token 文件 = `css/tokens.css`（颜色/间距/圆角/字号/行高变量 + `.wp-page` 基础排版），不含 preflight 与 utility | settled |
| F5-07 | PROPOSE FIX | 非法颜色值无处置 | 录入用 `CSS.supports("color")` 校验、非法拒绝；粘贴声明走同一校验，丢弃并记 W-INLINE-DROP | settled |
| F5-08 F6-08 F7-03 | PROPOSE FIX | 顶层多根"不包裹"与子树多根"包 wrap"冲突，产物是否残留 wrap 不可判定 | 取消 wrap 机制：惰性子树多根时 `parseChildren()` 直接展开为同级子节点（`rawHtml` 置 null） | settled |
| F5-09 | PROPOSE FIX | 未评估"只做排版外壳、不建组件体系"的第三种定位 | §4.2 补分工边界：内置只做需 JS 交互的（轮播/抽屉）与全站骨架（header/footer），其余视觉区块由粘贴路径承担，内置清单固定 8 个不再增补 | settled |
| F5-10 | PROPOSE FIX | 768/1280 恰为断点，滚动条宽度会改变命中档位 | 采集容器改为固定宽度 iframe（宽度即视口），另对 767/769、1279/1281 做探索性记录但不参与判定 | settled |
| F6-04 | PROPOSE FIX | `once` 在 hover/load 下行为未定义 | scroll/hover 生效，load 恒只播一次并忽略该字段 | settled |
| F6-05 F7-07 | PROPOSE FIX | 外链未本地化时 `mime` 记何值、联合类型缺 svg/avif | `mime` 增 `image/svg+xml`、`image/avif`、`application/octet-stream`；外链取响应 Content-Type，取不到按扩展名推断 | settled |
| F6-06 F7-11 | PROPOSE FIX | U6 让结论写回 `decision_record.md`，但该文件不在白名单 | U6 处置改为"结论写回草案 §11 的 U6 行" | settled |
| F6-07 F9-08 | PROPOSE FIX | CSS 体积判据缺规模基准 | §6.1 补"基准规模：10 个区块、约 200 节点、3 张图片"，并注明规模变了要重测 | settled |
| F7-05 | PROPOSE FIX | 字节一致断言是否覆盖 `generatedAt` 与 zip 时间戳未定 | 断言范围限定页面 HTML/CSS/JS/assets；时间戳明确排除 | settled |
| F7-06 | PROPOSE FIX | `props`/`slots` 必填但注释写"仅片段实例" | 改为可选字段，非片段节点省略 | settled |
| F7-09 | PROPOSE FIX | 粘贴触发 E-NODE-LIMIT 的拒绝粒度未定义 | 整批拒绝并提示当前节点数与上限 | settled |
| F7-10 | PROPOSE FIX | `parseError` 节点无恢复路径 | 面板提供"重新解析"与"删除该节点"两个动作 | settled |
| F7-12 | PROPOSE FIX | `Report.schemaVersion` 未固定值 | 固定为 1，与 `Project.schemaVersion` 独立演进 | settled |
| F8-01 | PROPOSE FIX | 背景遮罩机制无消费方 | 删除 `overlayOpacity` 与 `::before` 规则；遮罩列为 v2 | settled |
| F8-02 | PROPOSE FIX | embed 无 preflight 仍采指纹，结果又被忽略 | embed 不采指纹，报告只记 `skippedEmbed` 页数 | settled |
| F8-03 F9-07 | PROPOSE FIX | 受限模式写空 `utilities.css` 是为假想下游保形 | 受限模式不产出该文件；`cssBytes` 只统计实际文件 | settled |
| F8-04 | PROPOSE FIX | `PageMeta` 的 description/lang 无录入入口 | 补「页面设置」面板（标题/描述/语言），描述留空则不写 meta | settled |
| F8-05 | PROPOSE FIX | 键盘树移动超出简报交互范围 | 删除 `Alt+方向` 键位，改为面板"上移一位/下移一位"按钮，同步删测试项 | settled |
| F8-07 | DECLINE | 报告里的资产清单、CSS/JS 字节数、工程更新时间戳是导出排障的最小信息集 | 保留；复查时机：报告要对外交付时再精简 | settled |
| F8-08 | PROPOSE FIX | axe-core 审计是清单外新增质量门槛与集成依赖 | 删除 axe-core 断言，无障碍只保留 alt/链接校验 | settled |
| F8-09 | DECLINE | `prefers-reduced-motion` 只是一条媒体查询，成本近零且避免眩晕用户被迫看位移动画 | 保留 | settled |
| F8-10 | PROPOSE FIX | `maxWidth` 意图不在控件清单内 | 删除 `StyleIntent.maxWidth` 与相关落地表述 | settled |
| F8-11 | PROPOSE FIX | minor/patch 升级提示为不存在的错配路径留 UI | 删除提示，只保留 major 阻断 | settled |
| F8-12 | PROPOSE FIX | CORS 类失败重试一次无恢复价值 | 删除重试，失败即保留外链 | settled |
| F8-13 | PROPOSE FIX | 5s 兜底轮询针对未定义的异常场景 | 删除兜底轮询，只留 500ms 防抖 | settled |
| F8-14 | PROPOSE FIX | 粘贴路径不承担"退化后仍形似交互组件"的配套 | 删除轮播/抽屉专属降级表，改为统一规则：脚本剥离、容器保留、提示改用内置片段 | settled |
| F9-03 F9-04 | PROPOSE FIX | "≤1px"是目标还是阻断线不清；1–4px 档 `pass` 取值未定义 | 判据标为目标值；`pass` 改为 `status: "pass"|"warn"|"block"` | settled |
| F9-05 | PROPOSE FIX | A7/A8 引用错配 | §3 依据改为"A7；运行时可用性见 A8" | settled |
| F9-06 | PROPOSE FIX | §4.1 概述与 §5.4 分工表冲突 | §4.1 改为按 §5.4 分工表述 | settled |

## 裁决台账（round-03 · v4，49 条）

| Finding | 裁决 | 理由 | 处置 | 状态 |
| --- | --- | --- | --- | --- |
| F5-01 | PROPOSE FIX | embed 整套分支在 A9（独立 SPA + zip）下没有登记使用场景，却带来双模式 preflight、`:where` 降权、不采指纹、两套 base 测试 | **砍掉 embed，v1 只有独立静态站点一种产物**；`ExportOptions` 去掉 `mode`；`Report` 去掉 `exportMode`；简报迁移镜头同步改为"embed 属 v2" | settled |
| F6-01 F6-03 | PROPOSE FIX | 文本色/背景色两处归属冲突（`bg-<color>` 族 vs 覆盖类） | 定为单一真相：颜色意图一律落覆盖类，类族表删 `bg-<color>`/`text-<color>`，落地表把"颜色"独立成列 | settled |
| F6-02 F7-04 F8-09 F9-01 | PROPOSE FIX | §6.2 要求写 `previewSkipped`、`skippedEmbed`、`skippedLazy`，但 `Report` 没有这些字段 | `Report` 补 `skippedLazy: number`、`previewSkipped: boolean`；`skippedEmbed` 随 embed 一并删除 | settled |
| F7-01 F6-05 | PROPOSE FIX | `NodePath` 类型未定义，撤销栈与 patch 无法定位 | 定义 `NodePath = NodeId[]`（从页面根到目标的 id 链），`Patch` 补 `op/slot/index`；片段 slot 子节点用父 id + `slot` 字段寻址 | settled |
| F7-02 | PROPOSE FIX | 导航数据如何进三处片段未定义，props 也没有 nav 类型 | `RenderContext` 增 `nav: NavItem[]`；导航类片段渲染时直接读它，drawer 是独立实例而非 header 的 slot；三处共享同一份 nav | settled |
| F7-03 F9-06 | PROPOSE FIX | 首页 path 存 `/` 还是 `/index.html`、path 与导出文件名映射、anchor 集合来源未定 | §5.8 增三条硬约定：首页存 `/`；`/`≡`/index.html` 归一且 E-DUP-PATH 按归一值判重；导出映射 `/`→`index.html`；anchor 集合取 `renderDocument` 后带 `id` 元素的 id | settled |
| F9-02 | PROPOSE FIX | 画布 preflight 一处说关闭、一处说与产物同一份 | 定为**启用 preflight**（与产物一致，几何才可比），§4.1 与 §6.2 同步 | settled |
| F9-03 F6-06 | PROPOSE FIX | `tokens.css` 与 `base.css` 分界不清、文件树里也没有 tokens.css | 取消 `tokens.css`：常量与 preflight 都写进 `base.css`；文件树与注释同步 | settled |
| F5-02 | PROPOSE FIX | 片段 major 版本阻断在 v1 无触发路径 | 删除 `FragmentRef.version` 与 E-FRAG-VERSION；只保留 E-FRAG-MISSING | settled |
| F5-03 | PROPOSE FIX | 痛点是运营，方案能力面向懂前端的人，人群缺口未登记 | §1.1 补"目标用户界定"：操盘手为懂 Tailwind 基本概念的前端/半技术运营；纯内容运营只走文本与图片路径 | settled |
| F5-04 F5-06 F5-08 | PROPOSE FIX | 备选对比未评估"快照机制外挂 GrapesJS"与块级拼装退路；也缺按判据反推的裁剪顺序 | §4.3 补 GrapesJS 否决理由的真实短板（数据模型不可直接导出）与**备选 C 块级拼装**；新增 §4.5 按判据反推的裁剪顺序（4 级） | settled |
| F5-05 | PROPOSE FIX | SVG 整支保真承诺超过已登记素材形态 | 收窄为"结构级保真"：标签 + 属性集合一致，不承诺注释/空白/属性顺序；`strippedComments` 计数；用例同步改 | settled |
| F5-07 | DECLINE | 工程 JSON 落服务端与 A2（3 周 1 前端）、"素材不出本机"直接冲突，换来的版本历史与协同都是非目标 | 不做；复查时机：出现多人协同需求时单独立项 | settled |
| F6-07 F7-11 | PROPOSE FIX | `application/octet-stream` 资产的渲染与尺寸规则未定义 | 定义：仍写 `<img src>`（外链 + `no-referrer`），不写 width/height，给 W-IMG-NOSIZE | settled |
| F6-08 F7-06 | PROPOSE FIX | "默认调色板"判定集合未界定 | 定义判定源 `palette.ts` = v3.4 默认 22 族 × 11 档 + transparent/current/black/white；命中不了即 W-TW-UNDEFINED，且不做覆盖类兜底 | settled |
| F6-09 | PROPOSE FIX | 简报把 v4 写法口径挂到 A8 | 简报改为"同属 A7，运行时可用性是 A8" | settled |
| F6-10 | PROPOSE FIX | 片段缩略图去向不明 | 明确仅编辑器片段库展示，不进导出包、不参与本地化与体积统计 | settled |
| F6-11 | PROPOSE FIX | 外链落盘超 20MB 无规则 | 放弃本地化、保留外链 + `no-referrer` + W-EXT-SRC，不阻断 | settled |
| F6-12 | PROPOSE FIX | 必填 slot 为空只在画布提示，报告无记录 | 新增 W-SLOT-EMPTY（Warning），进 `validations` | settled |
| F7-07 | PROPOSE FIX | `attrs.alt` 与 `AssetMeta.alt` 双来源 | 定为单一真源 `AssetMeta.alt`；导入时吸收元素 alt，冲突记 W-ALT-CONFLICT，渲染统一由资产写出 | settled |
| F7-08 F8-06 | PROPOSE FIX | 探索性临界视口记录无数据落点，也无消费方 | 删除探索性记录，只采 375/768/1280；跨档错位改用相邻档 `deltaPx` 对比定位 | settled |
| F7-09 | PROPOSE FIX | `once` 在 load 下只在注释里说忽略，面板未禁用 | 面板在 `trigger="load"` 时禁用并隐藏该开关 | settled |
| F7-10 F9-04 | PROPOSE FIX | `lang` 取值无枚举也无校验 | 删除 `PageMeta.lang`，`<html lang>` 固定 `zh-CN`；页面设置面板只留描述 | settled |
| F8-01 | PROPOSE FIX | `Report.schemaVersion` 固定 1 但无读取方 | 删除该字段，报告不版本化 | settled |
| F8-02 | DECLINE | `projectUpdatedAt` 是排查"这个包是哪个工程状态产的"唯一线索，删除后无法溯源 | 保留 | settled |
| F8-03 F9-05 | PROPOSE FIX | `mime` 六值里多数无消费点，gif/avif 转码路径未定义 | `mime` 只记产物值：`image/webp` / `image/svg+xml` / `application/octet-stream`；png/jpeg/gif/avif 均转 webp | settled |
| F8-04 | DECLINE | `origin: "inline"` 是 data URI 导入分支的判定位，删除会让该分支无标记 | 保留 | settled |
| F8-05 | PROPOSE FIX | `arbitrary` 标志无人读 | 补用途：面板显示"任意值"徽标，且该类不参与间距族改写 | settled |
| F8-07 | PROPOSE FIX | `detail` 是无类型袋 | 收窄为 `Record<string, string | number | string[]>` | settled |
| F8-08 | PROPOSE FIX | `lang` 编辑位为后置能力预留 | 随 F7-10 一并删除 | settled |
| F9-07 | PROPOSE FIX | `scopeClass` 说是运行时按目录哈希，与浏览器端 SPA 形态冲突 | 改为构建期生成并写死进 `manifest.json`，运行时不计算 | settled |
| F9-08 | PROPOSE FIX | 交互脚本文件名与重名处理未定义 | 定 `js/<fragmentId>.js`，id 唯一即不重名；合计 ≤6KB | settled |
| F9-09 | PROPOSE FIX | U6 仍指向白名单外的 `decision_record.md` | 改为"写回本文件 §11 的 U6 行" | settled |

## round-04 台账（v5，54 条：16 Major / 30 Minor / 8 Nit）

| Finding | 裁决 | 问题 | 处置（落入 v5 后的表述） | 状态 |
| --- | --- | --- | --- | --- |
| F5-01 F6-03 F7-05 F8-09 F9-06 | PROPOSE FIX | 片段清单文件名 `manifest.json` / `fragment.json` 混用 | 全文统一 `fragment.json`，§5.10 样式作用域段同步改 | settled |
| F5-02 F6-02 F7-02 F8-05 F9-02 | PROPOSE FIX | 片段版本是否比 major 三处矛盾 | 定为"只校验存在性、不做版本比对"；§5.7 version 行改"仅供人读"，§12 决策行同步改写 | settled |
| F8-06 | PROPOSE FIX | §4.2 节点字段写 `fragment: {id, version}` | 改 `{id}`，与 §5.2 `FragmentRef` 一致 | settled |
| F5-03 | PROPOSE FIX | §1.2 口径 2 全称声称"都落覆盖类"，与 §5.4 分工冲突 | 口径 2 改为"同一 `renderNode()` + 同一份 CSS，落地分工见 §5.4" | settled |
| F8-02 | PROPOSE FIX | `Report` 无 `schemaVersion`，§9.4 却要求记录 | 以 `Report` 为准：§9.4 只记 `projectUpdatedAt` 与 `runtimeMode`；`schemaVersion` 仅属工程 JSON（§9.1） | settled |
| F5-04 F6-04 F7-06 F9-03 | PROPOSE FIX | `E-FRAG-MISSING` 重复两行、定位列不一致 | 合并为一行，定位"节点 id + 片段 id" | settled |
| F5-05 | PROPOSE FIX | §4.3 要求降级前先做 1 天验证，§4.4 要求第 3 天当天切 | 明确 1 天验证是第 2 天的前置步骤，第 3 天最小切片失败即切 | settled |
| F5-06 | PROPOSE FIX | §6.4 无本地 SVG 分支 | 补"本地导入 SVG"行：不转 webp、不缩放、走 §5.5 剥离 | settled |
| F5-07 | PROPOSE FIX | 6KB 是否含 `motion.js` 未定 | 明确 6KB 是片段脚本合计，不含 motion.js | settled |
| F5-08 | PROPOSE FIX | "自建片段"无产出方式 | 明确 v1 仅开发者侧 `fragments/` 目录 + `npm run frag:new`，无界面"另存为片段" | settled |
| F5-09 | PROPOSE FIX | 受限模式下工程 JSON 导入无规则 | §6.3 补行：含 Tailwind 类的工程拒绝导入，纯覆盖类工程可导入 | settled |
| F5-10 | PROPOSE FIX | "两次导出字节一致"未排除易变项 | 断言范围对齐 §5.3 规则 6，排除 `report.json.generatedAt` 与 zip 时间戳 | settled |
| F5-11 | PROPOSE FIX | inline 资产无文件名，alt 草案规则不适用 | 补：inline 草案取空串，必走人工确认或标装饰 | settled |
| F5-12 | PROPOSE FIX | U4 无重新评估触发条件 | 补"线上出现外链破图投诉即重评服务端代理下载" | settled |
| F5-13 F9-10 | PROPOSE FIX | 组合型 `href` 未定义 | 补第四型"路径 + 锚点"，先按 `#` 拆分再分别校验；anchor 集合取目标页渲染结果并缓存 | settled |
| F6-01 F7-01 F9-05 | PROPOSE FIX | 页面设置面板是否含"语言"两项矛盾 | 统一"标题 + 描述两项"，语言固定 `zh-CN` | settled |
| F6-05 F7-04 F8-03 F9-07 | PROPOSE FIX | `Patch.before/after` 为 `unknown`，do/undo 不可类型化 | 增 `PatchSnapshot = Node \| { parentId, index }`，并按 op 约定携带内容 | settled |
| F6-06 | PROPOSE FIX | "固定 8 个"与"可砍到 6 个"未分层 | 明确"基准 8 / 死线最低 6"，削减顺序见 §4.5，非两套清单 | settled |
| F6-07 | PROPOSE FIX | inline 资产归类口径不对称 | §5.1 注释补消费口径：产物按落地文件计体积与导出，`origin` 只记来源 | settled |
| F8-11 | DECLINE | 建议把 `origin` 落盘后改写为 `local` | 保留 `inline`：它是 data URI 导入分支的唯一标记，落盘后无行为差异已在 §5.1 写明 | settled |
| F6-08 | PROPOSE FIX | `rounded-t` 的 utility/value 切分未定义 | 补解析示例：方位后缀整体进 `utility`，`value` 为空 | settled |
| F7-03 F9-01 | PROPOSE FIX | §4.2 粘贴列"配色改写 utility"与 §5.4 冲突 | §4.2 该列改为"间距/圆角/对齐改写 utility；颜色与背景落覆盖类" | settled |
| F7-07 | PROPOSE FIX | `data:image/svg+xml` 是否支持口径不一 | 明确支持：入 scheme 白名单，解码为本地 svg 资产并过 SVG 剥离 | settled |
| F7-08 | PROPOSE FIX | 富文本加粗斜体的保留范围与编辑入口未区分 | §5.5 补：粘贴带入的原样保留；面板只提供加粗/斜体，`u/s/mark` 仅粘贴带入 | settled |
| F7-09 | PROPOSE FIX | `data-href` 转 `a` 未过 scheme 白名单 | 补：与 `href` 同一套白名单，不通过则整条丢弃并记 W-INLINE-DROP | settled |
| F7-10 | PROPOSE FIX | 错别字"入场所设" | 改"入场预设" | settled |
| F7-11 | PROPOSE FIX | §4.5 残留"临界档探索记录（已在 §6.2 删）"引用 | 删除该括号说明 | settled |
| F7-12 | PROPOSE FIX | 常量路径写成 `assets/../css/base.css` | 改 `css/base.css` | settled |
| F8-01 | PROPOSE FIX | `PreviewHandle` 未定义 | 补接口：`url` + `files`（path/blob 内存文件表）+ `dispose()` | settled |
| F8-04 | PROPOSE FIX | `mime` 无消费方 | 补三个消费点：导出扩展名、SVG 剥离分支、属性面板尺寸控件显示 | settled |
| F8-07 | PROPOSE FIX | sanitize 返回的剥离计数无字段承接 | `Report` 增 `strippedTags` / `strippedAttrs` / `strippedStyles` | settled |
| F8-08 | PROPOSE FIX | `ParamSpec` / `SlotSpec` 未定义 | 补两个接口定义（含 `allowedGroups` 空数组=不限） | settled |
| F8-10 | PROPOSE FIX | `detail` 注释含已废弃的"两个版本号"示例 | 换成"重复值列表、偏差最大节点名单" | settled |
| F9-04 | PROPOSE FIX | >80KB 阻断无对应校验码 | 补 `E-CSS-BYTES`（Blocker），与 `W-CSS-BYTES` 分档 | settled |
| F9-08 | PROPOSE FIX | `target` 取值与 `_blank` 补 `rel` 规则未定 | §5.5 属性行补：只允许 `_self`/`_blank`，`_blank` 强制 `rel="noopener noreferrer"` | settled |
| F9-09 | PROPOSE FIX | "独立 SPA"与"无路由静态站点"术语混用 | §2.1 改为"一个 HTML 的静态站点"，注明编辑器是 SPA、产物不是 | settled |

## round-05 台账（v5 修复后，40 条：10 Major / 25 Minor / 5 Nit）

| Finding | 裁决 | 问题 | 处置（落入 v5 增补） | 状态 |
| --- | --- | --- | --- | --- |
| F5-01 F6-02 F7-03 F9-05 | PROPOSE FIX | §5.7 `version` 行被上一轮补丁拆断，残留孤立续行 | 合并为单行、必填改"否"，版本口径一句写清 | settled |
| F5-02 F6-01 F7-02 F9-01 | PROPOSE FIX | §5.12 `PatchSnapshot` 后多一个孤立 `}` | 删除多余右花括号，代码块仅两条顶层声明 | settled |
| F5-03 | PROPOSE FIX | `ParamSpec.type` 与 §5.7 枚举不一致（`richtext` vs `richText`，缺 `boolean`） | §5.3 改为 `"text"｜"number"｜"image"｜"richText"｜"boolean"`，与 §5.7、`PropValue` 对齐 | settled |
| F5-04 F7-01 | PROPOSE FIX | §4.2"产物同构性"行仍写"配色改写 utility" | 改为"间距/圆角/对齐改写 utility；背景色与文本色落覆盖类" | settled |
| F5-05 F9-07 | PROPOSE FIX | scheme 白名单缺 `svg+xml`、`avif` | 白名单补 `avif` 与 `svg+xml`；§6.4 内联 SVG 行并入表体 | settled |
| F5-06 | PROPOSE FIX | `W-INLINE-DROP` 被复用于按钮链接丢弃 | 新增 `W-BTN-HREF-DROP`（Warning），§5.5 button 行改引该码 | settled |
| F5-07 F6-05 F7-04 F9-06 | PROPOSE FIX | §6.4 被散文中断，`data:image/*` 成孤立表行 | 散文删除并为表内两行（SVG 与 data URI），表体闭合 | settled |
| F5-08 | PROPOSE FIX | 几何指纹三档跳过 lg 断点 | 视口补 1024，四档与 sm/md/lg/xl 一一对应；§6.2 采集与断点说明同步 | settled |
| F5-09 | PROPOSE FIX | `PreviewHandle.url` 示例写成 `index.html` | 改为 `/__wp-preview/<page>.html` | settled |
| F5-10 F7-05 | PROPOSE FIX | §12 依据列引用白名单外的历史 finding 编号，文档不自包含 | 四条依据改写为本文内章节引用（§4.3/§5.4/§5.6/§5.11/§5.12/§6.1/§6.2/§6.3/§9.2） | settled |
| F6-03 | PROPOSE FIX | 正文粘贴与富文本参数的标签集合边界不清 | §5.5 补"两套白名单分工"段：行内语义标签走正文通道，`u/s/mark/code` 参数里剥离 | settled |
| F6-04 | PROPOSE FIX | 片段目录 `script.js` 与产物 `js/<fragmentId>.js` 无映射说明 | §5.10 补：构建期复制并改名，非交互片段不产出 js | settled |
| F6-06 | PROPOSE FIX | "基准 8 / 最低 6"在本文件内无出处 | §5.10 改写为"基线 8、死线最低 6"；§4.5 第 1 条补"删 image-text 与 text-block" | settled |
| F7-06 | PROPOSE FIX | "阻断该次添加"与 Warning 不阻断出口混淆 | §6.1 `W-NAV-LABEL` 注明面板层拒绝入栈、该码只报已存在工程、不阻断导出 | settled |
| F7-07 | PROPOSE FIX | `mime` 扩展名用途未排除外链回退 | §5.1 注释补：外链失败不落盘、不生成 `.bin`、不计入 assets 体积 | settled |
| F7-08 | PROPOSE FIX | `allowedGroups` 与保留组名 `"inline"` 的关系未写 | §5.6 补：不含 `"inline"` 即声明"只收片段"，是刻意配置 | settled |
| F8-01 | DECLINE | 建议删 `origin:"inline"` 归入 local | 保留：它是 data URI 导入分支的唯一标记，产物行为无差异已写明；复查时机：若出现"需追溯图片来源"的需求再删 | settled |
| F8-02 | PROPOSE FIX | number 参数越界保留裁剪+Warning 链路，属对外部脏数据的防御 | 收窄：`W-FRAG-PARAM` 只留 text 超长裁剪；number 越界按结构校验失败拒绝导入 | settled |
| F8-03 | PROPOSE FIX | manifest `version` 必填但无人读 | 改为"否"（选填），变更追溯交给 git | settled |
| F8-04 | PROPOSE FIX | `includeReport` 开关无 v1 消费方 | 标注为"仅测试与内部分发用"，正常导出恒产出 `report.json` | settled |
| F8-05 | PROPOSE FIX | IDB 失败后 30s 周期重试，属自愈防御 | 删除周期重试：进内存模式常驻提示，导出或重开即重初始化；§10 用例同步改 | settled |
| F8-06 | PROPOSE FIX | 注册表缺失返回空串/空数组，与 `E-FRAG-MISSING` 重复兜底 | 改为缺失即抛错，由 E-FRAG-MISSING 拦截；空数组仅表示"无参数/无 slot" | settled |
| F8-07 | PROPOSE FIX | `application/octet-stream` 与 `.bin` 落盘分支无实际产物 | 保留 mime 取值但明确"不落盘、不生成 .bin、不计体积"，只表示"无产物文件" | settled |
| F9-02 | PROPOSE FIX | `SlotSpec` 缺 `required`，与字段表、`W-SLOT-EMPTY` 冲突 | `SlotSpec` 补 `required?: boolean`（缺省 false） | settled |
| F9-03 | PROPOSE FIX | `ParamSpec` 无 `default`，示例却在用 | 补 `default?: string \| number \| boolean`，取值类型随 `type` 约束 | settled |
| F9-04 | PROPOSE FIX | `convertedButtons` 无报告落点 | `Report` 增 `convertedButtons: number`，与 `W-SCRIPT` 同源计数 | settled |
| F9-08 | PROPOSE FIX | `classGroups.ts`/`palette.ts` 被写成"现有源码" | 两处都注明"随工程脚手架新建，非现有代码" | settled |
| F9-09 | PROPOSE FIX | 简报控件枚举缺"动效"，与草案 §1.2 不一致 | 简报补"动效参数" | settled |

## 收敛记录

| 轮次 | Blocker | Major | Minor | Nit | 本轮 clean | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| voided-round-01 | 6 | 24 | 14 | 5 | 否（作废） | 输入缺口：白名单缺概念简报，step5/6 标 incomplete；94 条已全部裁决并落入 v2 |
| round-01（v2） | 0 | 22 | 42 | 10 | 否 | 74 条全部裁决并落入 v3 |
| round-02（v3） | 0 | 11 | 31 | 10 | 否 | 52 条全部裁决并落入 v4 |
| round-03（v4） | 0 | 12 | 29 | 8 | 否 | 49 条全部裁决并落入 v5；Major 从"同码两级"转向"契约缺类型/缺字段"，已按 embed 砍除与字段补齐处理 |
| round-04（v5） | 0 | 16 | 30 | 8 | 否 | 54 条全部裁决并落入 v5；Major 全为上一轮补丁的残留矛盾（命名/版本/口径/缺类型），已逐条消解；五轮额度用尽 |
| round-05（v5 增补） | 0 | 10 | 25 | 5 | 否 | 用户批准追加的第 6 轮；40 条全部裁决并落盘。**10 条 Major 全是我上一轮补丁的机械缺陷**（表格拆断、多余花括号、枚举拼写、孤立表行、引用白名单外编号），无一条是新的设计分歧 |

## 未决问题（等用户拍板）

| # | 问题 | 需要谁决定 | 状态 |
| --- | --- | --- | --- |
| Q1 | 片段来源与形态 | 用户 | 已答：自建片段库 + 直接粘贴 Tailwind HTML |
| Q2 | 交付形态 | 用户 | 已答：独立 SPA + 导出 zip |
| Q3 | 动效与交互片段是否列入 v1 必须有项（可后置清单的第一步就是砍它们） | 用户 | 待答：当前按"动效保留、三个交互片段只做轮播与抽屉"处理 |
