# webpager · 门户页面拖拽组装工具

独立 SPA 编辑器：把 HTML 片段拖进画布拼成门户页面，导出静态站点 zip。原生支持直接粘贴 Tailwind HTML（Tailblocks 一类站点）。

设计依据：[`docs/designs/2026-12-07-portal-page-builder/design_draft.md`](docs/designs/2026-12-07-portal-page-builder/design_draft.md)（v5，已批准）。实现可写范围见同目录 `handoff_boundary.md`。

## 技术栈

- Vite 5 + TypeScript 5（ES2022），无框架 / 无组件库 / 无路由库
- 单文档架构：节点树是唯一真源，画布 `#wp-canvas` 是它的投影；编辑器外壳为普通 DOM + 一套设计 token
- 自研 Tailwind 运行时（`src/editor/tailwind/runtime.ts`）：按需生成工具类写进 `<style data-tw>`，导出时原样快照为 `css/utilities.css`，不依赖外网 CDN
- 视觉：Flat Design + Teal 主色（`#0D9488`）+ Plus Jakarta Sans，窄屏 ≤1023px 单列堆叠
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
  model/        数据模型（Project / Page / Node / AssetMeta，§5.1）；id 规则与路径解析
  tailwind/     类名解析 + 运行时 CSS 生成（classGroups / palette / parseUtilityClass / runtime）
  render/       renderNode / renderDocument / 意图落地 / 覆盖类 CSS（§6.2）
  commands/     Patch 与统一应用器（撤销，§5.12）
  sanitize/     粘贴净化两套白名单（§5.5）
  validate/     校验码表（§6.1）
  export/       产物组装 + 最小 zip 写入（§5.9）
  fragments/    内置片段清单与模板引擎（§5.10）
  dnd/          Pointer Events 拖拽与落点 / slot 规则（§5.6）
  storage/      IndexedDB 存档与工程 JSON 导入导出（§6.6）
  geometry/     几何指纹四档采集（§6.2）
  assets/       图片导入与 webp 转码（§6.4）
  styles/       base.css 常量、preflight、编辑器外壳样式
tests/          单测（含 12 组 XSS payload、slot 路径、JSON 往返）
```

## 当前进度

已实现：

- 数据模型与 id 规则；`Project`/`Page`/`ElementNode`/`TextNode` 契约
- 类名 token 解析：variants / utility / value / arbitrary，`rounded-t` 等方位族按最长匹配
- 意图落地分工：Tailwind 节点改写间距/gap/对齐/圆角类，颜色与背景落 `.wp-n-<id>` 覆盖类
- 渲染：同一 `renderNode()` 服务画布与导出；编辑模式带 `data-wp-id`（片段实例挂在模板根元素上），导出不带
- 命令与撤销：`Patch` + `PatchSnapshot`，支持 children 与 slot 两种容器；`undo(do(p))` 深比较相等
- 粘贴净化：12 组 XSS payload 全剥离；button → span/a 转换并计数；`target="_blank"` 补 rel
- 校验：E-ALT / E-DUPID / E-DUP-PATH / E-NAV-LINK（含锚点）/ E-FRAG-MISSING / E-FRAG-PARAM / W-FRAG-PARAM / E-PARSE / E-RENDER / E-SNAPSHOT / E-GEOMETRY / E-NODE-LIMIT / E-PROJECT-SIZE / E-CSS-BYTES / W-CSS-BYTES / W-EXT-SRC / W-NAV-LABEL / W-SLOT-EMPTY / W-TW-UNDEFINED / W-ASSET-TOTAL / W-IMG-NOSIZE
- 导出：`site.zip`（html + css/{base,fragments,utilities,site} + js/ + assets/ + report.json），固定时间戳保证两次导出字节一致；导出前自动跑一次几何指纹，>4px 直接阻断
- 导航：`Project.nav` 是唯一真源，`<nav data-wp-nav="inline|stack|drawer">` 占位由 `injectNav()` 填充；检查器可增删改两级导航项，顶部导航 / 页脚 / 移动抽屉一次改动三处同步
- 多页：画布上方页面标签，最多 3 页，可改标题与站内路径；`/` → `index.html`，其余按路径平铺导出
- 撤销栈覆盖三类改动：节点 patch、导航快照、页面快照
- Tailwind 运行时：22 族色板、间距/圆角/字号/字重/显示/弹性/网格/尺寸/边框/阴影/过渡/sr-only + sm|md|lg|xl|hover|focus 变体，按类名排序生成
- 片段模板引擎：`{{param.x}}` 与 `<slot name>`，根元素自动补 `wp-f-<id>-<hash8>` 作用域类
- 8 个内置片段：顶部导航、主视觉、特性卡片、图文区块、文本块、轮播、移动端抽屉、页脚（含 2 个 ≤2KB 脚本）
- 16 个基础组件：布局（容器 / 两栏 / 分隔线）、文字（标题 / 段落 / 小字说明）、按钮（主 / 次）、链接、图片、视频、表单（输入框 / 多行文本 / 下拉选择 / 复选框 / 单选组）；片段库按“基础组件（分类网格）/ 内置片段 / 自建片段”三段组织，搜索会连带收起空分类
- 拖拽：片段库 → 画布、Alt + 拖动排序、落到片段实例自动进 slot（组名 + maxItems 校验），落点有指示线
- 存档与导入导出：IndexedDB 防抖存档（失败降级内存模式并标状态）、`.wp.json` 导入前全量校验（版本/路径/节点数/大小）
- 图片：位图统一转 webp（长边 1920、不放大、q0.85）、SVG 原样、`alt` 待确认状态
- 几何指纹：375/768/1024/1280 四档 iframe 实测，坐标以页面根为原点，输出 ≤1px / 1–4px / >4px 三档
- 编辑器外壳：三栏工作台 + 设计系统 token，含响应式、可见 focus、`prefers-reduced-motion`
- 自建片段：粘贴任意 Tailblocks 风格 HTML → 净化（脚本/style/iframe 剥离并计数）→ 单根校验 → `{{param.x}}` 自动登记为文本参数 → 存进 localStorage；片段库分“内置 / 自建”两组，被引用的片段禁止删除；参数输入实时预览画布
- 导出白名单按“内置 + 自建”全集判定，自建片段随站点一起导出

尚未实现 / 已知限制：

- 图片如为外链（`origin: 'url'`）不落 assets 字节，导出只留 URL 与 `W-EXT-SRC` 提醒
- 自建片段不支持带 `<slot>`（粘贴进来的 slot 标签会被净化剥离），只能靠 `{{param.x}}` 参数
- 自建片段存在浏览器 localStorage，换机器不随 `.wp.json` 工程迁移；工程里引用了本机没有的自建片段会报 `E-FRAG-MISSING`
- 导出前几何指纹只测当前页；切换页面后需再测一次以覆盖其它页
