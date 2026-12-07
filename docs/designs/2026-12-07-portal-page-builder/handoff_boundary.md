# 门户页面拖拽组装工具 · 交接边界

| 项 | 内容 |
| --- | --- |
| 设计标识 | 2026-12-07-portal-page-builder |
| 依据版本 | 设计草案 v5（design_draft.md） |
| 评审轮次 | 共 6 轮（round-01…05，另 1 作废轮），最后连续 clean 0 轮；按"实质收敛"由人批准后进实现 |
| 人已批准 | 是（用户批准于 2026-12-07；批准口径：Blocker=0，round-05 剩余 10 条 Major 均为上一轮补丁的机械缺陷且已全部修复，设计层面无未决分歧） |

## Target Scope & File Boundary（实现 agent 只准在这里写）

| # | 允许修改的路径 | 允许的操作 | 说明 |
| --- | --- | --- | --- |
| 1 | `package.json`、`vite.config.ts`、`tsconfig.json`、`index.html` | 新增 / 修改 | 工程骨架：Vite 5 + TS 5，ES2022 |
| 2 | `src/editor/**` | 新增 / 修改 | 编辑器：画布、片段库、属性面板、命令与撤销、校验器、导出器 |
| 3 | `src/fragments/**` | 新增 / 修改 | 内置 8 个片段的模板、样式、脚本、`fragment.json` |
| 4 | `src/styles/**` | 新增 / 修改 | `base.css`（常量 + preflight）、编辑器 UI 样式 |
| 5 | `scripts/**` | 新增 / 修改 | 构建期脚本：`scopeClass` 生成、片段打包、`frag:new` 脚手架 |
| 6 | `tests/**` | 新增 / 修改 | 单元测试与导出 golden 用例 |
| 7 | `README.md`、`docs/impl/**` | 新增 / 修改 | 使用说明与实现侧补充文档 |

## 禁止触碰

| # | 路径或范围 | 原因 |
| --- | --- | --- |
| 1 | `docs/designs/2026-12-07-portal-page-builder/**` | 设计唯一依据，实现期只读；发现设计缺陷报回，不就地改 |
| 2 | 任何 `manifest.json` 之外的片段版本协商逻辑 | 设计已明确不做版本比对（§9.2） |
| 3 | 服务端、数据库、鉴权、发布接口 | 交付形态是独立静态工具 + zip，非目标 |
| 4 | 前端框架/组件库/路由库 | 技术栈约束（§3） |
| 5 | 粘贴内容的脚本执行通道 | 安全边界：脚本一律剥离（§5.5） |

## 完成判据

- `npm run build` 与 `npm run typecheck` 零错误。
- `npm test` 全绿，且以下用例必须存在并通过：12 组 XSS payload 全被剥离、`E-ALT`/`E-DUPID`/`E-DUP-PATH`/`E-NAV-LINK`/`E-FRAG-MISSING`/`E-CSS-BYTES` 各有一条正例，几何指纹三档（≤1px / 1–4px / >4px）各一条，`undo(do(p))` 深比较相等。
- 用内置 8 片段搭 3 页站点并导出：`site.zip` 内文件树与 §5.9 一致，无 `cdn.tailwindcss.com` 引用、无 `wp-ui` 选择器、无 `data-wp-*` 残留；同一工程连续两次导出，HTML/CSS/JS/assets 字节一致（`report.json.generatedAt` 与 zip 时间戳除外）。
- 粘贴 3 个 Tailblocks 片段进画布：无未定义类告警（`W-TW-UNDEFINED` 为 0），画布与导出快照的几何偏差 ≤1px 比例 ≥95%。

## 越界处理

- 一旦需要改清单外的文件：停下来，把需要和理由报回大象，由人扩清单，不自行扩大范围。
