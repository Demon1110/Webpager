# 步骤 8 · 中间层拉远（Zoom-out / YAGNI）评审报告

## 元信息

| 项 | 值 |
| --- | --- |
| 评审者 | egm-zoom_out |
| 步骤 | 8 |
| 范围 | 全文件 |
| 对象类型 | technical |
| 只读 | 是（仅白名单：design_draft.md、concepts_brief.md；另读 review_packet.md 取输出契约与硬约束） |
| 隔离模式 | fresh-subagent-query-leak |
| 状态 | complete |

评审口径：只盯草案里的防御性设计——多余抽象层、为未来预留的开关、暂不需要的兼容分支、提前抽取的公共模块；逐条问"现在不做会怎样"，按 YAGNI 给出"砍掉"或"保留"结论。不复审"值不值得做"，不评价文档作者。清单外引用（review_packet.md §8）不当作缺陷。

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F8-01 | Minor | design_draft.md §5.1 `PageMeta`（`ogTitle?`、`ogDescription?`、`ogImageAssetId?`、`canonical?`、`robots?`） | 为社交分享与 SEO 收录预留了一组可选元数据字段；v1 主链路与成功判据均不消费这些字段。现在不做会怎样：导出 `<head>` 只写 `title`/`description`/`lang`，不影响"粘贴片段 → 排版 → 加图 → 导出可部署页面"主链路；需要 OG/规范链接/收录开关时再补字段与导出映射即可。 | §2.1 范围表与 §13 成功判据（1–6）均未提及 OG、canonical、robots；§2.2 非目标只排除站点地图 XML，但未把 SEO 元数据列为必须项；这五个字段在 §5.9 `report.json` 与 §6.1 校验码中也无对应消费方。 | 砍掉：v1 `PageMeta` 仅保留 `title`、`description`、`lang`；`og*`、`canonical`、`robots` 待有明确收录/分享需求时再加。 |
| F8-02 | Minor | design_draft.md §5.2 `StyleIntent.shadow`；§5.4 意图落地表"阴影"列 | 阴影（shadow）作为一套独立意图 token（`none/sm/md/lg`）进了节点编辑契约与落地规则，但控件清单里没有它。现在不做会怎样：面板不提供阴影意图，粘贴素材自带的 `shadow-*` 类原样留在 `classList` 由类名 token 编辑器处理，主链路不受影响；砍掉后可省掉一组族识别、token 映射与覆盖类生成逻辑。 | §1.2 判定口径 1 的控件集合为"文本、链接、图片、类名、间距、配色、圆角、对齐、显隐、动效"，无阴影；§2.1 节点编辑"必须有"栏同样无阴影；§5.4 类族正则表（§5.4 末段）也未列 `shadow` 族之外的面板改写规则。 | 砍掉：移除 `StyleIntent.shadow` 及 §5.4 表中阴影列；阴影类名仅作为粘贴素材的只读 token 保留。 |
| F8-03 | Nit | design_draft.md §5.12 `Command.timestamp: number` | 命令对象上预留了时间戳字段，但 v1 撤销/合并/存档流程均未读取它。现在不做会怎样：撤销栈顺序由数组下标表达，文本合并由 `mergeKey` + 600ms 窗口判定，存档时间取自工程 `updatedAt`；去掉该字段不影响任何现有行为。 | §5.12 命令字段说明：`label` 用于撤销提示、`mergeKey` 用于文本合并；正文与 §6.6 存档流程中没有任何按 `timestamp` 排序、去重或展示命令时间的规则。 | 砍掉：`Command` 去掉 `timestamp`；后续若需命令级追溯再补。 |
| F8-04 | Minor | design_draft.md §5.1 `Project.schemaVersion: 1`；§9.1 工程版本"版本号大于当前工具支持值则拒绝打开并提供原始 JSON 下载" | 为未来工程格式升级预留了版本拒绝分支与原始 JSON 下载出口；v1 只产出 schemaVersion 1，当前不存在高版本工程文件这一消费场景。现在不做会怎样：导入工程只做必填字段与结构校验，拒绝非法文件即可；高版本兼容分支等出现 v2 工程时再写（§9.1 自身也已声明"v1 不建迁移注册表"）。 | §9.1 明确"v1 不建迁移注册表，出现 v2 工程时再补迁移函数"；§2.1 协作域为"单机 + 工程 JSON 交换"，无跨版本分发承诺；白名单简报 §8 A4 亦未要求向后兼容旧工程。 | 砍掉：移除"版本号大于当前支持值拒绝打开 + 原始 JSON 下载"分支；`schemaVersion` 常量可保留写入，结构校验保留。 |
| F8-05 | Minor | design_draft.md §11 U1；§5.9 `exportProject(p, opts): Promise<Blob>` | 为"未来嵌入 Java 后台"预留了打包逻辑与 UI 解耦、导出函数返回 Blob 的扩展缝；该场景已被需求确认排除。现在不做会怎样：导出流程可直接在 UI 回调内打包并触发下载，zip 产物形态不变；嵌入后台时再抽离打包层，返工面限于导出入口一处。 | §13 A9 与简报 §9 Q2 均确认：交付形态为独立 SPA，宿主只取 zip，不嵌 Java 后台、不做直连发布；§2.2 非目标亦不含后台集成。U1 风险表自身把嵌入列为"若后续要嵌入"的条件性场景。 | 砍掉：取消"打包逻辑与 UI 解耦、嵌入时只换壳"的 v1 约束；`exportProject` 返回值形态按 v1 下载实现决定，不为嵌入预留 Blob 出口。 |
| F8-06 | Minor | design_draft.md §7 可观测性"性能"段（`PerformanceObserver`、`FRAME-BUDGET`、`STYLE-LATENCY`） | 在工具运行期常驻采集长任务与帧间隔、超阈值记性能告警事件，属于面向上线后 SRE 的预留埋点；v1 是单机离线工具，性能验收已由开发期基准脚本承担。现在不做会怎样：拖拽 16ms / 样式生效 100ms 口径仍由 §10 基准脚本在开发期断言，产物与日常使用中不存在需要运行期性能告警的消费方；去掉后可省掉 `PerformanceObserver` 接入与事件上报链路。 | §10 性能用例已用基准脚本断言"逐帧 ≤16ms、单帧脚本 P95 ≤8ms、样式生效 P95 ≤100ms"；§7 错误面板五类可见项为"渲染异常、粘贴净化结果、片段加载失败、存储失败、运行时降级"，不含性能告警；简报 §6 SRE 镜头只承诺错误边界 + 环形日志 + 自检报告，未承诺运行期性能监控。 | 砍掉：移除运行时 `PerformanceObserver` 常驻采集与 `FRAME-BUDGET`/`STYLE-LATENCY` 事件；性能口径保留在开发期基准脚本中。 |
| F8-07 | Nit | design_draft.md §5.7 `params[].type` 枚举含 `link` | 参数类型枚举预留了 `link`，但 v1 内置片段与示例 manifest 均未使用该类型。现在不做会怎样：参数类型只开放 v1 实际用到的 `text`/`richText`/`image`/`number`/`boolean`；需要链接型参数时再扩枚举与对应控件。 | §5.7 示例 manifest 的 params 仅出现 text、image、richText、boolean、number；§5.10 v1 内置 8 个片段（site-header、mobile-drawer、site-footer、hero-banner、feature-cards、image-text、carousel、text-block）无链接型参数；§2.1 节点编辑范围中链接编辑作用于元素 `href`，未要求片段参数承载链接。 | 砍掉：枚举先去掉 `link`；其余五种类型保留。 |
| F8-08 | Minor | design_draft.md §5.11 静态降级表：标签页行、下拉菜单行 | 为粘贴内容中的标签页、下拉菜单两种结构各写了一条专属降级形态与提示入口；标签页在 v1 属可后置项，下拉菜单没有对应内置片段承接。现在不做会怎样：这两类结构在脚本剥离后按通用规则处理（脚本相关容器隐藏/置灰）并在净化报告中计数即可，不必为其各写一套专属降级 DOM 形态与定向提示；需要时随对应内置片段一起补。 | §2.1 交互片段"必须有"为轮播、移动端抽屉，标签页列在"可后置"；§5.10 v1 片段清单无 dropdown/标签页片段；§5.11 标签页行提示指向"carousel/tabs 类片段"，tabs 片段尚不存在。 | 砍掉：标签页、下拉菜单两行专属降级逻辑；轮播、移动抽屉两行保留（对应 v1 内置交互片段）。 |
| F8-09 | Nit | design_draft.md §6.3 运行时不可用（受限模式）整段分支 | 评估结论：保留。受限模式不是为假想未来需求预留的开关，而是对已识别真实风险的兜底：Tailwind 浏览器运行时在目标浏览器上可能不可用（A8、U2），草案为其准备了"全部落覆盖类、禁用 token 编辑器、可导出并记 `runtimeMode:"restricted"`、顶部常驻提示"的完整出口，且 §10 有对应打桩用例。现在不做会怎样：运行时失效时画布无 utility 样式且无导出出口，工具直接不可用；该兜底与风险一一对应，不属于多余抽象。 | §13 A8"浏览器端可运行 Tailwind v3.4 构建并对画布 DOM 生效，不可用则进受限模式"；§11 U2 列运行时覆盖度风险；§10"运行时失效"用例打桩断言受限模式行为；简报 §8 A8 同样把运行时不可用列为需退化的场景。 | 保留：受限模式分支维持现状；其提示条、报告字段与测试用例均有对应消费方，不砍。 |
| F8-10 | Nit | design_draft.md §5.9 `ExportOptions.mode: "standalone" \| "embed"`；§5.10 embed 模式 `:where(.wp-page)` 特异性降级 | 评估结论：保留。双导出模式看似两条兼容分支，但 embed 模式是已确认的产物消费方式：导出物要能被现有门户全局 CSS 吃掉，因此嵌入页不注入 preflight/reset，并需压低片段样式特异性。现在不做会怎样：嵌入既有门户的页面会被 preflight 与高特异性片段样式污染，违背简报迁移镜头的明确要求。 | 简报 §6"迁移与向后兼容"镜头："导出物要能被现有门户全局 CSS 吃掉，因此导出提供独立页/嵌入页两种模式，嵌入模式不注入 preflight 与 reset"；§10"两套 base.css"用例分别断言 standalone 有 preflight、embed 无；§2.1 导出"必须有"栏明确含 standalone / embed 双档。 | 保留：standalone/embed 双模式及 `:where()` 特异性处理维持现状。 |
| F8-11 | Nit | design_draft.md §5.2 `FragmentRef.version`；§9.2 片段 major 版本比对（E-FRAG-VERSION） | 评估结论：保留。片段版本 pin 与 major 比对是简报迁移镜头明确要求的兼容契约，用于工程 JSON 跨会话交换时识别片段错配；v1 虽片段与工具同仓同版本，但工程 JSON 导出/再导入是 §2.1 已确认的协作方式，版本字段是该交换链路的必要校验位。现在不做会怎样：交换回的工程引用了错配片段时只能在渲染期暴露，缺少可定位的阻断校验。 | 简报 §6"迁移与向后兼容"镜头："工程 JSON 带 schemaVersion，片段节点 pin 版本"；§2.1 协作域为"单机 + 工程 JSON 交换"；§6.1 E-FRAG-VERSION、E-FRAG-MISSING 为导出前阻断校验，§10 往返保真用例覆盖工程往返。 | 保留：major 版本比对与 `FragmentRef.version` 保留；§9.2 已明确不做 `fallbackHtml` 兜底，该裁剪维持现状。 |

## 备注

- 本次评审未读取清单外文件；review_packet.md §8 列出的缺失引用（`classGroups.ts`、`fragment.json`、各 html/js 等）按规则不当作缺陷。
- 未发现需要清单外文件才能判定的事项，状态记 complete。
