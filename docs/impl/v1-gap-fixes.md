# v1 收尾：净化计数 / 外链图本地化 / 类名 token 编辑器

对应「v1 里还有未完成的任务」清单的前三项。三项都落在既有架构里，没有新增依赖。

## 1. 净化计数真实化

**数据流**：`sanitizeHtml()` 是唯一净化入口（粘贴 HTML 建片段时调用），原来只在 toast 里露一眼就丢了。

- `SanitizeResult` 补 `removedComments`、`skippedLazy`：注释整段丢弃并计数（`TreeWalker` 找 `SHOW_COMMENT`）；`loading="lazy"` 属性本来就会被白名单剥掉，现在顺手计数。
- `Project.sanitize?: SanitizeStats` 存累计值（`scripts / tags / attrs / styles / comments / buttons / lazy`），`createEmptyProject()` 初始化全零；`bumpSanitizeStats()` 只增不减，老工程缺字段按 0。
- 粘贴成功建片段后累加并 `persist()`；`exportProject` 的 `report.json` 直接读 `project.sanitize`，七个字段不再是硬编码 0。

**口径**：只统计进入工程的内容（粘贴建片段）。导入的 `.wp.json` 自带计数，不重算；直接改 JSON 塞脏数据不会计数。

## 2. 外链图导出前本地化

新模块 `src/editor/assets/localizeImages.ts`：

- `collectExternalImages(project)`：逐页深度遍历（含 `slots`），收集 `tag==='img'`、无 `assetId`、`attrs.src` 是 `http(s)://` 的节点，并用 `pathOf()` 生成可直接喂 `replace` patch 的路径。
- `fetchExternalImage(src)`：`fetch(src, {mode:'cors', credentials:'omit'})` + 12s `AbortController` 超时；非 `image/*` 视为失败；SVG 走 `importSvgFile`，位图走 `importBitmapFile`（转 webp，长边 ≤1920）。
- `localizedMeta()`：`origin` 保持 `'url'`、`sourceUrl` 保留、置 `localized: true`。

`renderImage()` 因此有一个明确分叉：`origin==='url' && localized` 时，**编辑模式用远程 URL 预览、导出模式用 `assets/<fileName>`**，`referrerpolicy` 只在用远程时输出。未本地化的 `origin:'url'` 行为不变（导出仍远程 + `W-EXT-SRC`）。

`WebpagerApp.localizeExternalImages()`（`exportSite()` 开头调用）：

1. 按 src 去重，最多 12 张（超出记 `超过单次上限`）；
2. 逐张抓取，成功后 `assetBytes.set(meta.id, await blob.arrayBuffer())`（**必须 await**，否则导出时字节还没落）；
3. 对同 src 的所有节点发 `replace` patch：写入 `assetId`、删 `attrs.src`，一次 `commit('本地化外链图片', patches)` 入撤销栈；
4. 失败写 `project.externalSkips[src] = 原因`，保留原 URL，导出照旧给 `W-EXT-SRC`；
5. `localizing` 标志防连点重复下载。

**限制**：只对允许跨域读取的图片有效；串行抓取，图多时导出变慢。

## 3. 类名 token 编辑器

纯逻辑在 `src/editor/style/classTokens.ts`：

- `splitClassTokens()`：空格 / 逗号 / 分号都当分隔符，一次能贴多个 token。
- `validateClassToken()`：挡空白、引号、`<` `>` `=`、超过 80 字符、以 `:` 开头、`md:` 后面空。
- `mergeClassTokens()`：去重、按输入顺序追加、非法项原样回报。
- `classifyToken()`：`wp-t-*` / `wp-f-*` / `wp-*` → 主题类；`ruleForClass(token,'export') !== null` → Tailwind 可解析；否则未识别。

UI 在元素设置最上面新增「类名 · Tailwind」：chip 列表（可单个移除）+ 一行输入 + 添加按钮。

- 未识别 chip 黄底 + `title` 提示“不会生成样式”；主题类青底；普通类白底。
- 添加时若与已有 token 同组（`groupKey()` = 变体集 + utility 基名），**以后加的为准**，旧的移除并 toast「同组已替换：md:p-8 → md:p-12」——避免 `md:p-6` 与 `md:p-8` 同时存在、胜负由运行时顺序决定。
- 改动走 `updateNode()` → `commit()`，可撤销。
- 页面根容器（`wp-page`）不给入口，只提示“选中内部节点再编辑”——根节点 replace patch 会被 `applyCommand` 拒掉，原来会静默失败。

## 验证

- `npx tsc --noEmit` 通过。
- `npx vitest run`：20 文件 / 221 例全绿（新增 `tests/gap-fixes.test.ts` 12 例：净化计数、计数累加、report 读累计值、外链收集与路径、本地化渲染分叉、assets 打包 + 无 `W-EXT-SRC`、token 拆分/校验/去重/分类）。
- `npx vite build`：CSS 27.20KB（gzip 5.37KB）/ JS 223.08KB（gzip 72.28KB）。
- 浏览器实测（127.0.0.1:4317）：
  - 类名面板在 `<section>` 上添加 `md:p-6` / `hover:bg-teal-600`，运行时 CSS 里出现 `hover\:bg-teal-600:hover` 规则；再加 `md:p-12` 自动替换上一档，toast「同组已替换：md:p-8 → md:p-12」；`nonsense-class` 标黄 `unknown`。
  - 注入一张同源图 `http://127.0.0.1:4317/tmp-test.png` 后点「导出站点」，节点被写入 `assetId`、素材转为 `tmp-test.webp`，说明抓取 → 转码 → patch 链路通；公网 `picsum.photos` 在本机网络下 12s 超时，导出仍完成并提示「外链图片 1 张未能本地化，保留原 URL」。
  - 用注入的 `project.sanitize` 导出 `site(9).zip`，`report.json` 七个计数与注入值一致。
