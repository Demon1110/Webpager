# 步骤 6 · 理解力评审报告（egm-comprehension）

| 项 | 内容 |
| --- | --- |
| 评审者 | egm-comprehension |
| 步骤 | 6（全文件理解力评审） |
| 范围 | 全文件：`design_draft.md`、`concepts_brief.md` |
| 对象类型 | technical |
| 只读 | 是（未修改清单外任何文件） |
| 隔离模式 | 无前置对话上下文，仅依据评审包与白名单文件 |
| 状态 | complete（两份必需文件均可读取） |

## Findings

| Finding | 严重度 | 位置 | 问题 | 依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| F6-01 | Major | `design_draft.md` §5.1，`PageMeta` 上方两处注释（约 163 行、165 行） | 页面设置面板是否包含“语言”项，两处注释直接冲突，读者无法判断录入入口到底有几项。 | 163 行注释：“`<html lang>` 固定写 `"zh-CN"`……页面设置面板不提供语言项”；165 行注释：“录入入口：页面下拉菜单 →「页面设置」面板（标题、描述、语言三项）”。 | 统一口径：要么删掉 165 行括号中的“语言”，要么说明语言项仅展示固定值 `zh-CN` 而不可编辑。 |
| F6-02 | Major | `design_draft.md` §5.7 表 `version` 行；§9.2 片段版本 | 片段版本是否做 major 比对，两处口径冲突。 | §5.7 表：`version` “工程加载时只比较 major（§9.2）”；§9.2：“只校验存在性……不做版本比对（没有跨工程分发场景），不做 `fallbackHtml` 兜底”。 | 明确二选一：要么加载时按 major 校验并在 §9.2 写出该规则，要么删除 §5.7 的“只比较 major”表述。 |
| F6-03 | Major | `design_draft.md` §5.10 第二段（约 535 行）；对照 §5.7 标题、§5.10 目录清单（约 520 行） | 片段清单文件名出现两个名字：`manifest.json` 与 `fragment.json`，读者无法确定片段目录内到底是哪个文件、`scopeClass` 写在哪个文件里。 | §5.10 第二段：“`scopeClass`……写死在 `manifest.json` 的 `scopeClass` 字段里”；§5.7 标题为“片段 manifest（`fragment.json`）”；§5.10 目录清单列出 `fragment.json`、`template.html`、`style.css`、`script.js`、`thumb.webp`，无 `manifest.json`。 | 将 535 行的 `manifest.json` 改为 `fragment.json`，或在目录清单中补上 `manifest.json` 并说明二者关系。 |
| F6-04 | Minor | `design_draft.md` §6.1 校验器表，`E-FRAG-MISSING` 两行（约 589、590 行） | 同一校验码重复两行，未说明是同一码的两种定位写法还是两个独立校验码；按表结构读，第二行像是另一码却沿用了相同 code。 | 两行 code 均为 `E-FRAG-MISSING`、级别均为 Blocker；定位列一行是“节点 id”，另一行是“节点 id + 片段 id”。 | 合并为一行，定位列写“节点 id + 片段 id”；若确为两个独立码，应分别命名。 |
| F6-05 | Major | `design_draft.md` §5.12 `Patch` 接口 | `before` / `after` 字段类型为 `unknown`，未定义负载形态；而撤销机制又依赖“正向套 after，撤销套 before”，第三人无法据此判断补丁的反向数据契约。 | `Patch`：`before?: unknown; after?: unknown;`；同节：“`applyCommand` 是唯一写入口：正向套 `after`，撤销套 `before`”。接口未说明 `before`/`after` 是节点快照、反向 patch 还是其他结构，也未按 op 分别约束。 | 给出 `before`/`after` 的具体类型（如按 op 区分的被替换节点快照 / 子树快照），与 `replace`/`insert`/`remove`/`move` 一一对应。 |
| F6-06 | Minor | `design_draft.md` §4.2 末段（约 98 行）；§5.10 首段（约 522 行） | 内置片段数量究竟是“固定 8 个”还是“可砍到 6 个”，基准数与硬上限未分层说明。 | §4.2：“内置清单固定 8 个，不随后续需求增补”；§5.10：“v1 内置片段共 8 个……若人力不足按 A2 砍到 6 个，先删 image-text 与 text-block”。 | 区分“规划基线 8 个”与“人力兜底最少 6 个”，并说明砍减后清单是否不再回补。 |
| F6-07 | Minor | `design_draft.md` §5.1 `AssetMeta.origin` 注释；§6.4 `data:image/*` 行 | `inline` 资产落盘后的归类口径两处表述不对称：一处说“按 local 处理但不改写 origin”，另一处只说“解码落盘为本地资产”，未点明 origin 保持 `inline`；读者无法确定导出归类、体积统计按 `origin` 还是按落地形态走。 | §5.1：`origin: "local" | "url" | "inline"; // inline = 来自 data:image/*，落盘后按 local 处理但不改写 origin`；§6.4：“`data:image/*`：导入期解码落盘为本地资产，从 attrs 移除 src”。 | 在 §6.4 补一句“落盘后 `origin` 仍记 `inline`，产物按本地资产路径输出”，与 §5.1 对齐。 |
| F6-08 | Nit | `design_draft.md` §5.4 末段类族正则表 | 圆角族写成 `rounded-`{t,r,b,l,tl,tr,br,bl}`` 的花括号枚举，但 `UtilityToken` 的 `utility`/`value` 切分规则未覆盖这类带方位后缀的 utility；读者无法确定 `rounded-t` 是整个进 `utility` 还是拆成 utility `rounded` + value `t`。（不确定：需要 `parseUtilityClass()` 的圆角族解析示例才能确定。） | §5.4 `UtilityToken` 仅以 `p`/`4`、`md:hover:p-4` 举例；正则表圆角族为 `rounded|rounded-{t,r,b,l,tl,tr,br,bl}`，未定义方位后缀落在哪个字段。 | 在 `UtilityToken` 或类族表中补一个 `rounded-tl` 的解析示例，明确 utility/value 切分。 |

## 备注

- 评审包 §8 列出的 `report.json`、`classGroups.ts`、`fragment.json` 等路径属待新建源码/产物，本次按“只评文档自身完整性”处理，未据此判缺文件。
- 未发现两份白名单文件之间的目标、判据、假设口径存在需要额外文件才能裁定的冲突；上述 finding 均可在本包内复现。
