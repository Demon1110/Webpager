# webpager · 门户页面拖拽组装工具

独立 SPA 编辑器：把 HTML 片段拖进画布拼成门户页面，导出静态站点 zip。原生支持直接粘贴 Tailwind HTML（Tailblocks 一类站点）。

设计依据：[`docs/designs/2026-12-07-portal-page-builder/design_draft.md`](docs/designs/2026-12-07-portal-page-builder/design_draft.md)（v5，已批准）。实现可写范围见同目录 `handoff_boundary.md`。

## 技术栈

- Vite 5 + TypeScript 5（ES2022），无框架 / 无组件库 / 无路由库
- 单文档架构：画布在 `#wp-canvas`，编辑器 UI 挂 `#wp-ui` 的 Shadow DOM
- Tailwind v3.4 在画布文档内运行，导出快照其 `cssRules`
- 测试：Vitest（jsdom）

## 命令

```bash
npm install
npm run dev        # 本地开发
npm run build      # 构建
npm run typecheck  # 类型检查
npm test           # 单测
npm run frag:new -- <id>   # 生成片段目录骨架
```

## 目录

```
src/editor/
  model/        数据模型（Project / Page / Node / AssetMeta，§5.1）
  tailwind/     类名解析（classGroups / palette / parseUtilityClass，§5.4）
  render/       renderNode / renderDocument / 意图落地 / 覆盖类 CSS（§6.2）
  commands/     Patch 与统一应用器（撤销，§5.12）
  sanitize/     粘贴净化两套白名单（§5.5）
  validate/     校验码表（§6.1）
  export/       产物组装 + 最小 zip 写入（§5.9）
  fragments/    内置片段清单（§5.10）
  styles/       base.css 常量与 preflight
tests/          单测（含 12 组 XSS payload）
```

## 当前进度（Phase A）

已完成：

- 数据模型与 id 规则；`Project`/`Page`/`ElementNode`/`TextNode` 契约
- 类名 token 解析：variants / utility / value / arbitrary，`rounded-t` 等方位族按最长匹配
- 意图落地分工：Tailwind 节点改写间距/gap/对齐/圆角类，颜色与背景落 `.wp-n-<id>` 覆盖类
- 渲染：`renderDocument` 产出完整 HTML，编辑模式带 `data-wp-id`，导出模式不带
- 命令与撤销：`Patch` + `PatchSnapshot`，`undo(do(p))` 深比较相等
- 粘贴净化：12 组 XSS payload 全剥离；button → span/a 转换并计数；`target="_blank"` 补 rel
- 校验：E-ALT / E-DUPID / E-DUP-PATH / E-NAV-LINK / E-FRAG-MISSING / E-NODE-LIMIT / E-PROJECT-SIZE / E-CSS-BYTES / W-CSS-BYTES / W-EXT-SRC / W-NAV-LABEL
- 导出：`site.zip`（html + css/{base,fragments,utilities,site} + js/ + assets/ + report.json），固定时间戳保证两次导出字节一致
- 编辑器外壳：片段库拖入、画布点选、文本/颜色/圆角编辑、撤销、导出下载

未完成（下一阶段）：

- 画布内 Tailwind 运行时接入与 `utilities.css` 快照（现在导出 `utilities.css` 为空）
- 拖拽（Pointer Events）与落点规则、slot 校验
- 片段模板引擎（`{{param.x}}` / `<slot>`）与内置片段从 3 个扩到 8 个
- IndexedDB 自动存档、工程 JSON 导入导出
- 几何指纹采集（`buildPreview()` + Service Worker + 四种视口）
- 图片导入与 webp 转码、`AssetMeta` 落盘
