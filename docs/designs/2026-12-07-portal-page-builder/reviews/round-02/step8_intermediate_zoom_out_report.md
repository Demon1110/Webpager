# 步骤 8 · Zoom-out（YAGNI 防御性设计剪除）评审报告

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-zoom_out（步骤 8） |
| 步骤 | 8：专盯设计草案中新增的防御性设计，按 YAGNI 原则剪除 |
| 范围 | `design_draft.md` 中相对 `concepts_brief.md` 口径新增、v1 无消费方的防御性机制 / 控件 / 校验 / 报告字段 |
| 对象类型 | technical |
| 只读 | 是（未修改白名单外任何文件） |
| 隔离模式 | 金鱼隔离：仅依据评审包、设计草案、概念简报形成判断，未读其他报告与源码 |
| 状态 | complete |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F8-01 | Minor | `design_draft.md` §5.2 `StyleIntent.background.image`（`overlayOpacity`）；§5.4「背景遮罩」条 | 为背景图叠加暗色遮罩设计了完整机制（`--wp-ov` 变量、`::before` 伪元素、`position:relative`），但 v1 控件清单与简报目标均无"背景遮罩 / 遮罩透明度"意图，属无消费方的防御性扩展。 | §1.2 面板控件集合（文本 / 链接 / 图片 / 类名 / 间距 / 配色 / 圆角 / 对齐 / 显隐 / 动效）未列遮罩；`concepts_brief.md` §2 编辑目标同口径；§5 成功判据无遮罩场景。 | v1 删除 `overlayOpacity` 字段与 `::before` 发射规则；背景图按纯色底或原图输出，遮罩留 v2。 |
| F8-02 | Minor | §6.2 末段（embed 指纹只记录不阻断、`pass` 恒 `true`、`detail` 标 `"embed-baseline"`）；§5.9 `FingerprintEntry` | embed 导出不含 preflight，基线偏差属预期差异，草案仍为其逐节点采集 3 档视口矩形并写入报告；该记录不参与阻断，简报亦未要求 embed 产物做几何比对。 | §6.2「embed 导出不含 preflight，其指纹只记录不参与阻断」；`concepts_brief.md` §5 几何一致性判据针对可部署导出包，未要求 embed 比对。 | embed 模式跳过指纹采集，报告中只记 baseline 说明，不为 embed 生成 `FingerprintEntry`。 |
| F8-03 | Minor | §6.3 三条边界之二（受限模式仍产出空 `css/utilities.css`） | 受限模式下仍写出空的 `utilities.css`，理由是"保证产物结构与正常模式一致，避免下游按文件存在与否分支"。v1 产物下游即本工具自身打包与本地预览，无外部消费者按文件存在性分支，空文件是为假想下游保形。 | §6.3 原文；`concepts_brief.md` §4 / §6 无产物结构兼容承诺；§2.1 可后置项无此结构一致性要求。 | 受限模式不生成 `utilities.css`（或报告中记空），删除"产物结构必须一致"约束。 |
| F8-04 | Minor | §5.1 `PageMeta`（`description` ≤160、`lang`）；§5.3 渲染契约写入 `<meta name="description">` / `<html lang>` | 为每页设计了 description 文案与 lang 字段，但面板控件清单不含 SEO meta 文案编辑，草案也未给对应录入入口；字段只有结构没有 v1 使用路径。 | §1.2 控件集合无"页面描述 / lang"；`concepts_brief.md` §2 编辑目标无 meta 文案；§3 非目标含"不做多语言语料"。 | v1 删除 `description` 字段（`lang` 保留为固定 `zh-CN` 常量即可），不提供 meta 描述编辑。 |
| F8-05 | Minor | §5.6「键盘移动」条（Alt+↑/↓ 同级移动、Alt+←/→ 提层，入撤销栈） | 设计了两条键盘树移动命令并纳入撤销栈；简报的编排交互只要求拖拽落点与插入线，无键盘树编辑诉求。 | `concepts_brief.md` §2「画布内把节点拖到指定容器的指定下标」仅述拖拽；§5 判据无键盘移动；draft §1.2 控件清单未列键盘移动。 | v1 砍掉键盘树移动命令，保留拖拽与 Esc 取消；键盘操作留 v2。 |
| F8-06 | Major | §6.1 `W-ASSET-TOTAL`（总量 >200MB Warning 不阻断）与 `E-IMG-TOOBIG`（单文件 >20MB 或素材总量 >200MB Blocker） | 同一"素材总量 >200MB"条件同时落在 Warning（不阻断）与 Blocker（阻断）两条校验上，级别互相冲突；总量阻断线是相对 W-ASSET-TOTAL 的重复防御，且 §6.4 又声明"外链占比不设阻断线"，口径三处不一。 | §6.1 表内两行触发条件并列；§6.4「外链占比不设阻断线（门户历史素材大量为外链，阻断等于不可用）」；`concepts_brief.md` §4 A5 仅以 200MB 作为规模假设，未要求总量阻断。 | `E-IMG-TOOBIG` 只保留"单文件 >20MB"阻断；总量 >200MB 统一走 `W-ASSET-TOTAL` Warning，删除重复的总量阻断口径。 |
| F8-07 | Nit | §5.9 `Report`（`assets` 清单含 bytes/origin、`cssBytes`、`jsBytes`、`projectUpdatedAt`） | 简报自检报告口径为"重复 id、缺 alt、断链、超大图、被剥离脚本清单"；草案另加资产明细清单、CSS/JS 字节数、工程更新时间戳等字段，v1 无消费方读取。 | `concepts_brief.md` §6 可观测性行；draft §7 可观测性亦仅承诺自检报告与几何指纹。 | v1 报告保留 `validations`、`geometryFingerprint`、`strippedScripts`、`runtimeMode`；`assets` / `cssBytes` / `jsBytes` / `projectUpdatedAt` 在有消费方前删除。 |
| F8-08 | Minor | §10 测试计划「无障碍与链接」行（axe-core 0 critical） | 把 axe-core 0 critical 作为导出包发布断言；简报成功判据与控件清单均未提无障碍审计，属新增质量门槛与集成依赖。 | `concepts_brief.md` §5 六条成功判据无无障碍项；§2 编辑目标无 a11y 承诺。 | v1 删除 axe-core 集成与 0 critical 断言；内部链接断链检查可保留。 |
| F8-09 | Nit | §6.5 第二条（`prefers-reduced-motion: reduce` 适配） | 主动遵守系统减少动效偏好并做不位移 / 直接终态处理；简报动效目标只要求 5 个预设入场与参数调节，未要求该系统级适配。 | `concepts_brief.md` §2 动效条目；§5 动效判据（禁用 JS 可见即可，未提 reduced-motion）。 | v1 去掉 reduced-motion 媒体查询分支；动效初值可见兜底（§6.5 第一条）保留。 |
| F8-10 | Minor | §5.2 `StyleIntent.maxWidth`；§5.4 背景 / maxWidth 落覆盖类列 | 面板提供 maxWidth（px）调节意图，但 §1.2 控件集合与简报编辑目标均无"最大宽度"控件，属清单外新增意图。 | §1.2 控件集合无 maxWidth；`concepts_brief.md` §2 编辑目标清单无 maxWidth；draft §2.1 节点编辑行同口径。 | v1 不提供面板 maxWidth 意图；需要时走类名 token 编辑器（§2.3 逃生舱）。 |
| F8-11 | Nit | §9.2（minor/patch 差异面板提示"片段已升级到 x.y.z"） | 草案自己声明 v1 片段与工具同仓同版本、不存在分发错配，此场景下 minor/patch 版本差不会在 v1 出现；升级提示是为不存在的错配路径留的防御 UI。 | §9.2「v1 片段与工具同仓同版本，不存在分发错配场景」；§5.7 version 仅 major 参与阻断。 | v1 删除 minor/patch 升级提示；同仓版本一致时无需面板文案。 |
| F8-12 | Nit | §6.4「导出」行（超时 8s、失败重试 1 次）；§10「外链素材失败」用例 | 外链本地化在浏览器端受 CORS 限制，重试一次对同类失败无恢复价值；重试计数与打桩用例是为不稳定网络加的防御，简报未要求外链自动本地化成功。 | §6.4「仍失败保留外链并写 referrerPolicy」；`concepts_brief.md` §2 图片条目未承诺外链转本地；draft U4「第三方图片 CORS 无法本地化…W-EXT-SRC 提示，导出保留外链」。 | v1 删除重试（首次失败即留外链 + W-EXT-SRC），对应打桩用例去掉重试断言。 |
| F8-13 | Nit | §5.12「自动存档：500ms 防抖、5s 兜底轮询」 | 500ms 防抖已覆盖连续编辑后的落盘；5s 兜底轮询是为"防抖定时器被异常打断"留的防御路径，草案未给出该异常在 v1 的触发场景。 | §5.12 存档条目；`concepts_brief.md` §6「单份自动存档」无周期轮询要求；§6.6 存档恢复口径同简报。 | v1 保留防抖落盘与失焦 / 切页触发，删除 5s 兜底轮询。 |
| F8-14 | Minor | §5.11「静态降级规则」表（轮播只显第一个 slide、抽屉常驻列表 +「改用内置片段」入口） | 为粘贴进来的轮播、抽屉两种结构各写了专属降级形态与跳转内置片段入口；简报口径是脚本剥离、交互区块一律用内置片段，粘贴路径不承担"退化后仍形似交互组件"的配套。 | `concepts_brief.md` §3「需要交互的区块（轮播、移动端抽屉）由内置交互片段提供」；draft §5.11 末行「标签页、下拉菜单等其余结构不写专属降级规则」——轮播 / 抽屉专属规则与该通用口径不对称。 | v1 粘贴交互块按通用净化处理（脚本剥离、结构保留可见、报告计数），不做专属降级形态与"改用内置片段"入口。 |

## 备注

- 评审包 §8 列出的缺失引用（`classGroups.ts`、`fragment.json`、`report.json` 等）均为待新建路径，未阻断本次文档自身完整性评审。
- 本步骤未核对代码（评审包 §2：对象 technical，是否核对代码＝否）。
