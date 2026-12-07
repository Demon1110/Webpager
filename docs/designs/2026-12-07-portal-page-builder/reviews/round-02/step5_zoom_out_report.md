# 步骤 5 评审报告 · zoom_out + inventive_catalyst

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-zoom_out + inventive_catalyst |
| 步骤 | 5 |
| 范围 | 设计草案全文件（design_draft.md），对照 concepts_brief.md 与 review_packet.md |
| 对象类型 | technical |
| 只读 | 是（未修改白名单外任何文件） |
| 隔离模式 | 金鱼隔离，未读取白名单外源码与对话记录 |
| 状态 | complete（三份必需文件均可读） |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F5-01 | Major | design_draft.md §6.1 校验器表，W-ASSET-TOTAL 行与 E-IMG-TOOBIG 行 | 素材总量 >200MB 被同时定义为两个互斥级别：W-ASSET-TOTAL 为 Warning、不阻断；E-IMG-TOOBIG 触发条件含"素材总量 >200MB"且为 Blocker。同一条件下导出到底阻断还是放行，不可复现。 | §6.1：W-ASSET-TOTAL"素材总量 >200MB \| Warning（导出前统计，不阻断）"；E-IMG-TOOBIG"单文件 >20MB 或素材总量 >200MB \| Blocker"；§3 现状约束行亦写"素材总量 ≤200MB"。 | 将 E-IMG-TOOBIG 触发条件收窄为"单文件 >20MB"，总量超限只走 W-ASSET-TOTAL；或反过来明确总量超 200MB 为 Blocker，并删除 W-ASSET-TOTAL 的不阻断表述，使两码条件不重叠。 |
| F5-02 | Major | design_draft.md §5.9 导出接口；§6.2 第 7 步；§13 成功判据 4 | 几何指纹采集要求在"导出包预览"页（由 `npx serve` 或内置预览服务承载）上取矩形与画布配对比较，但导出契约 `exportProject(p, opts): Promise<Blob>` 直接触发下载，草案未定义预览页从 Blob/zip 到可服务目录的产出过程（是否解压、由谁解压、预览服务挂在何处）。成功判据"最大偏差 ≤1px"在现有契约下缺少可执行的采集路径。 | §5.9：`function exportProject(p: Project, opts: ExportOptions): Promise<Blob>; // 直接触发下载`；§6.2 第 7 步："同一节点在画布与'导出包预览'页（由 `npx serve` 打开的本地静态服务或内置预览服务承载）上……取 getBoundingClientRect()"；§6.2 步骤 1–7 未包含解压/落盘预览环节。 | 在导出契约或 §6.2 中补一条预览产物路径：例如导出前先在内存文件表上渲染并由内置预览服务直接承载该文件表（不落 zip），或明确指纹比较使用临时解压目录；写清预览页与最终 zip 的 CSS/HTML 是否同一份渲染结果。 |
| F5-03 | Minor | design_draft.md §5.7 manifest number 参数；§6.1 校验器表 | 片段 `number` 参数声明了 `min`/`max`（示例 `count`：min 1、max 6），但校验器清单只在 required 缺值或 image 参数 assetId 不存在时触发 E-FRAG-PARAM，未规定数值越界（如 count=7 或 0）的校验码、级别与处置。 | §5.7 示例：`{ "key": "count", "type": "number", "default": 3, "min": 1, "max": 6 }`；§6.1 E-FRAG-PARAM："`required` 参数缺值或 `image` 参数的 assetId 不存在 \| Blocker"，无 number 越界条目。 | 在 §6.1 增加一条 number 越界校验（或并入 E-FRAG-PARAM 的触发条件），写明越界时按 Blocker 还是 Warning 处理、面板/报告如何定位参数 key。 |
| F5-04 | Minor | design_draft.md §5.8 导航模型；§6.1 E-NAV-LINK 行 | 同一校验码 E-NAV-LINK 被赋予两个互斥级别：§5.8 规定 label 去空白后为空时按"E-NAV-LINK 级 Warning"处理；§6.1 表中 E-NAV-LINK 级别为 Blocker。码与级别绑定关系不唯一。 | §5.8："label 去空白后非空（否则 E-NAV-LINK 级 Warning 并阻断该次添加）"；§6.1："E-NAV-LINK \| 带 href 的 a 或 NavItem 归一化后未命中任何页 path 或目标页 anchor \| Blocker"。 | 拆分两个码（如 label 为空用单独 Warning 码），或在 §6.1 表中注明 E-NAV-LINK 按触发条件分两级，使码—level—触发条件一一对应。 |
| F5-05 | Minor | design_draft.md §5.8 NavItem 类型与校验注释 | 导航嵌套深度规则表述含糊：注释写"children 深度 ≤2（超过自身这一层即不再允许 children 非空）"，未说清第 2 层节点是否还能再挂 children；而 `NavItem.children: NavItem[]` 是递归类型，类型定义与深度限制未对齐。 | §5.8：`interface NavItem { id: string; label: string; href: string; children: NavItem[]; }`；注释："children 深度 ≤2（超过自身这一层即不再允许 children 非空）"。 | 明确层级口径（例如根 + 一级子项共两层，二级子项禁止），并在类型或校验注释中写清哪一层的 children 必须为空；落地校验码补充对应定位。 |
| F5-06 | Minor | design_draft.md §5.9 ExportOptions 与 zip 目录 base.css 说明 | embed 模式只注入"常量与 token"，但全文未定义这里的 "token" 指什么（颜色 token、间距 token 还是 Tailwind design token）、取值来源与落盘内容；受限模式下导出 CSS 组成亦引用同一口径，无法验收 embed 产物缺了什么。 | §5.9：`mode: "standalone" | "embed"; // standalone 注入 preflight；embed 只注入 token 与组件样式`；目录注释："base.css # standalone: 内置 preflight + 常量；embed: 只有常量与 token"。 | 在 §5.1 常量或 §5.4 样式落地处定义 token 集合（具体属性/变量名），并说明 embed 模式 base.css 中实际写入哪些 token、从哪份数据生成。 |
| F5-07 | Minor | design_draft.md §5.2 StyleIntent（textColor、background.color）；§5.5 净化；§6.1 校验器 | 文本色与背景色为自由 CSS 颜色值，但草案未规定非法颜色值（截断的 hex、空串、未闭合函数、非法命名色）在面板录入与粘贴并入覆盖类时如何处置：拒绝录入、保留原样还是丢弃该声明。校验器清单也无对应条目。 | §5.2：`textColor?: string; // CSS 颜色值`；`{ type: "color"; value: string } // CSS 颜色值，必填`；§5.5 内联样式白名单只列属性名，未给颜色值格式规则；§6.1 无颜色合法性校验码。 | 定义颜色值的接受格式（如 hex/rgb/rgba/hsl/命名色白名单之一），写明非法值在面板侧与粘贴侧的处置（拒绝 + 报错，或丢弃声明并记 W-*）。 |
| F5-08 | Minor | design_draft.md §5.11 第 2 条（data-wp-wrap）；§5.3 规则 5；§10 golden 用例 | 多根粘贴时临时包裹的 `<div data-wp-wrap="1" style="display:contents">` 声明"不进节点树"，但未约定导出 HTML 中该包裹是否一并移除：按树渲染时应移除，而惰性 `rawHtml` 原样输出路径（§5.3 规则 5）可能保留包裹元素；往返保真用例也未覆盖带 wrap 的多根片段，两种路径产物是否含该元素不可判定。 | §5.11："解析时包一层 `<div data-wp-wrap="1" style="display:contents"></div>` 使其单根，该包裹元素不产生盒模型影响，也不进节点树"；§5.3 规则 5："children === null 且 rawHtml 非空时，原样输出 rawHtml"；§10 往返丢真用例未列 wrap 形态。 | 明确 wrap 仅为解析期临时元素：解析完成后其内部节点进树、wrap 不进入 rawHtml 与导出产物；若保留惰性 rawHtml，则规定导出前剥离 `data-wp-wrap` 包裹，并在 golden 用例中补一条多根粘贴往返断言。 |
| F5-09 | Nit | concepts_brief.md §6 创造性催化剂行；design_draft.md §4.3 备选方案对比表 | 简报"创造性催化剂"提出过第三种定位——不做组件体系，工具定位为"HTML 片段的排版外壳"，Tailwind 存量片段直接当素材库。草案 §4.3 备选表只列 GrapesJS 二次开发与 Astro 模板两个对照项，未把这一第三种做法纳入评估；草案仍保留 8 个自建受控片段与完整 manifest/props/slots 体系，缺少"哪些区块必须内置、哪些可由粘贴路径替代"的边界对照。 | concepts_brief.md §6："有：干脆不做'组件体系'，把工具定位成'HTML 片段的排版外壳'……比自建组件库更快见效"；design_draft.md §4.3 表三行为主方案 / 备选 A / 备选 B，无第三条路线；§5.10 列 8 个内置片段。 | 在 §4.3 补一行对照"纯排版外壳（无自建片段体系）"：说明它与主方案在片段库投入、往返保真、交互片段供给上的取舍，以及 v1 保留内置片段体系的明确理由。 |
| F5-10 | Nit | design_draft.md §5.9 FingerprintEntry.viewport；§2.2 断点口径；§6.2 几何指纹 | 指纹视口取 375 / 768 / 1280，其中 768 恰为 Tailwind md 断点、1280 恰为 xl 断点（默认语义）。草案未规定视口宽度是否计入滚动条、临界宽度上媒体查询归属哪一档；边界档两侧可能因滚动条宽度差异命中不同断点，指纹偏差被误判。 | §5.9：`viewport: 375 | 768 | 1280`；§2.2："断点固定为 Tailwind 的 sm/md/lg/xl"；§6.2 未定义视口测量口径（innerWidth / 排除滚动条）。 | 明确指纹采采用的视口宽度口径（如固定布局视口 innerWidth 并隐藏滚动条），或将临界视口内移到断点安全区间（如 767、1279），避免边界档归属不确定。 |
