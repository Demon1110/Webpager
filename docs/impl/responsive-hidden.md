# 响应式隐藏（`hidden?: Breakpoint[]`）

> 设计依据：`docs/designs/2026-12-07-portal-page-builder/design_draft.md` §5.2（`NodeBase.hidden`、`Breakpoint` 定义、两套隐藏机制的优先级）、§9（决策记录 F6-04 / F6-12）。

## 1. 数据口径

```ts
type Breakpoint = 'sm' | 'md' | 'lg' | 'xl';

interface ElementNode {
  // …
  hidden?: Breakpoint[];   // 空 / 缺省 = 不隐藏
}
```

- 只挂在 `ElementNode`（`PageNode extends ElementNode`，页根也能设，虽然罕见）。
- 数组按 `BREAKPOINTS`（`sm → md → lg → xl`）排序落盘，保证工程 JSON 字节稳定。
- `hidden: []` 视同未设置：写回时会 `delete node.hidden`，不留空数组。

## 2. 档位与区间

四档对齐预览宽度 375 / 768 / 1024 / 1280，区间边界取 Tailwind 默认断点：

| 档 | 预览宽度 | 导出媒体查询 | 面板文案 |
|---|---|---|---|
| `sm` | 375 | `@media (max-width: 639px)` | 手机 375 · `<640` |
| `md` | 768 | `@media (min-width: 640px) and (max-width: 1023px)` | 平板 768 · `640–1023` |
| `lg` | 1024 | `@media (min-width: 1024px) and (max-width: 1279px)` | 笔记本 1024 · `1024–1279` |
| `xl` | 1280 | `@media (min-width: 1280px)` | 桌面 1280 · `≥1280` |

四档预览宽度都落在自己的区间里（768 在 640–1023、1024 在 1024–1279、1280 在 ≥1280、375 在 <640），所以“切到哪档就看到哪档”与导出后的真实浏览器表现一致。

## 3. 导出：媒体查询落在 `css/site.css`

`renderNode` 在 `export` 模式下把 `node.hidden` 收进 `ctx.hiddens`，同时给节点加覆盖类 `.wp-n-<id>` 作为选择器锚点（即使该节点没有任何样式声明）。`buildOverrideCss(overrides, hiddens)` 末尾按档输出：

```css
@media (min-width: 640px) and (max-width: 1023px) {
.wp-page .wp-n-n_abc12345 { display: none; }
.wp-page .wp-n-n_def67890 { display: none; }
}
```

- 每个出现过的档一条 `@media`，同档节点合并成一条选择器列表，按 nodeId 排序；没有出现过的档不输出（字节稳定）。
- 不加 `!important`：`site.css` 在 `<link>` 顺序里排在 `utilities.css` 之后，且 `.wp-page .wp-n-<id>`（2 个类）比 `.hidden` / `md:flex`（1 个类）特异性高，两层保险都压得住。
- 只有 `hidden`、没有样式声明的节点不会产出 `.wp-page .wp-n-x { }` 空规则（`buildOverrideCss` 跳过空 decls）。

## 4. 画布：不能用媒体查询

编辑器的画布宽度由 `#wp-canvas-frame` 的 `maxWidth` 控制，**不是浏览器视口**；媒体查询跟视口走，直接复用会“选了 375 档却按 1200 的窗口判定”。所以编辑模式：

1. `renderNode` 给节点加 `data-wp-hidden="md xl"`；
2. 预览按钮切换时把档位写到画布：`#wp-canvas[data-wp-bp="md"]`；
3. `editor.css` 用 `[data-wp-bp='md'] [data-wp-hidden~='md'] { display: none !important }` 生效；
4. “自适应”档（`data-wp-bp` 不存在）不隐藏任何节点——设计态要能看到全部内容。

选中的隐藏节点用 `display: revert !important` + 虚线轮廓露出来，否则用户勾完隐藏就再也点不到它。

## 5. 与类名机制的关系

`hidden` 与 classList 里的 `sm:hidden` 是两套机制（设计原文）：
- 面板写 `hidden`，token 编辑器写 `sm:hidden`；
- 两者同时存在时由层序决定，实测 `site.css` 在 `utilities.css` 之后，所以**面板设置通常生效**；
- 面板检测到 `node.classList` 含 `<档>:hidden` 时显示橙色提示，列出冲突的档位。

## 6. 片段实例

`fragment != null` 的节点不在检查器里出现这个面板：片段根元素是模板渲出来的，没有 `.wp-n-<id>` 锚点，媒体查询无处落脚。要么展开成普通节点再设，要么在片段模板内部自己写 `md:hidden`。

“另存为片段”时 `data-wp-hidden` 会被 `templateHtmlFromNode` 的属性过滤（`/^data-wp/` 一律剥掉，只留 `data-wp-nav`），不会污染片段模板。

## 7. 撤销

`hidden` 的读写都走 `updateNode()` → `commit()`。此前 `commit()` 只把调用方给的 `after` 塞进 patch，`invertPatch('replace')` 拿 `patch.before` 当逆操作的 `after`，而 `before` 没人填，于是**样式面板、标签属性、断点隐藏这类“只给 after”的改动全都撤不回去**（插入、删除、移动不受影响，因为它们的逆 patch 靠 id/位置重建）。

本轮修复：`commit()` 在写入前按 `path` 从当前工程解析节点快照补 `before`。浏览器实测：勾选 `md` → 撤销 → `data-wp-hidden` 消失且勾选框回到未选中。

## 8. 验证

- `npx tsc --noEmit` 0 错；`npx vitest run` 166 例 / 15 文件全绿（新增 2 例：导出落媒体查询且只出勾选过的档、只有 hidden 时也生成覆盖类锚点但不产空规则）。
- `npx vite build`：CSS 23.40KB / gzip 4.77KB，JS 165.64KB / gzip 54.35KB。
- 浏览器实测（`http://127.0.0.1:4317/`）：勾选「平板 768」→ 切 768 档，节点 `display: none`（选中时以 `display: revert` + 虚线露出）；切 1280 档恢复；取消勾选后 `data-wp-hidden` 属性消失；撤销可回到未隐藏。375 档面板四个勾选框与区间说明正常显示。

## 9. 已知限制

- 预览档只有“档”，没有“相邻档对比”：375 与 768 之间 640–767 的行为只能靠导出后验证（面板给的是区间文案）。
- 自适应档不模拟任何断点，隐藏节点一律显示（这是设计态取舍，不是 bug）。
- `hidden` 只影响 `display`，不做动画过渡；从隐藏切到显示是瞬时的。
