# 样式写规则 + 页面自定义样式集（借鉴清单 ⑭）

对应 GrapesJS `css_composer` 的 CssRule / CssComposer。v1 的样式唯一真源是**每个节点一段内联声明**
（`node.inlineStyle`），落进覆盖类 `.wp-n-<id>` 输出。本轮把它升级成真正的 CSS 规则，并允许规则
挂在「本页」或「全局」两个样式集上。

## 数据模型

```ts
interface StyleRule {
  id: string;                          // r_<选择器哈希>，同选择器只留一条
  selector: string;                    // .wp-n-n_abc / .hero / section > h1
  decls: Record<string, string>;       // { color: '#111' }
}
```

- `Page.styles?: StyleRule[]` —— **页面自定义样式集**，只对本页生效，导出成 `css/pages/<pageId>.css`，只在该页 `<head>` 挂载。
- `Project.globalStyles?: StyleRule[]` —— **全局样式集**，跨页共享，并入 `css/site.css`。
- 同属性冲突时 **本页规则优先**，全局规则打底。

规则的选择器自己决定影响谁：

| 选择器形态 | 落点 | 出口 |
| --- | --- | --- |
| `.wp-n-<nodeId>` | 单个节点 | 折进覆盖类，进 `css/site.css`（`.wp-page .wp-n-…`） |
| `.hero` / `section > h1` / `[data-x="1"]` | 通用规则 | 本页 → `css/pages/<id>.css`；全局 → `css/site.css` |

## 选择器与声明校验

- `isValidSelector`：长度 ≤200；禁 `{` `}` `;` `<` 和控制字符；禁 `@` 开头；字符白名单（字母数字 `_ . # : [ ] = " ' * > + ~ ( ) -` 与空白）。`>` 子选择器合法，`,` 不开放（多选择器请拆两条）。
- `parseDecls(text)`：按 `;` / 换行切分，属性必须过 `isKnownCssProp` 白名单，值必须过 `isValidCssValue`，失败抛中文错误由面板 toast。
- 工程导入时 `isValidRuleList` 再校验一次（`E-STYLES`），挡住手改 JSON 的 CSS 注入。

## 读写路径

- 写：`setDecl(rules, selector, prop, value|null)` 不可变返回新数组；写空自动删规则。
- 读：`ruleValueOf(page.styles, project.globalStyles, nodeId, prop)` → 规则值，没有才退回 `inlineStyle`。
- 合并：`nodeRuleDeclMap` 生成 `nodeId → decls[]`，渲染（`renderNode.ruleDecls`）与导出共用。
- 通用规则文本：`genericRulesCss(page.styles)`，画布注入 `<style id="wp-page-styles">`，导出写 `css/pages/<id>.css`。

声明合并顺序：意图（`intent`）→ 样式规则 → 内联（老工程兼容）。

## 撤销

新增 patch 操作 `op: 'styles'`，带 `stylesBefore / stylesAfter` 两个快照（`{page?, global?}`）。
样式面板每改一个属性 = 一条命令，`mergeKey: css:<nodeId>:<prop>` + 1200ms 窗口合并连续输入，
撤销时整条换回快照；空数组会 `delete page.styles`，导出/序列化不残留空字段。

## 面板

页面设置页签新增「样式集 · 本页 N / 全局 M」：

- 每条规则：可编辑选择器、可编辑声明文本（`color: #111;` 一行一条）、删除。
- 底部新增表单：选择器 + 作用域（本页 / 全局）+ 声明文本 + 「添加规则」，同选择器覆盖。
- 元素面板「样式 · CSS」读的是「规则 + 内联」合并值，写入默认进本页样式集；删属性时同步清老工程的内联声明。

## 关联属性显隐

`CSS_FIELDS` 的字段可带 `when` / `tags`，面板按当前元素动态显示相关属性，已写入的值在行隐藏时保留：

- `display`：`flex / inline-flex` 出 flex 方向、换行、主轴/交叉轴对齐、gap；`grid / inline-grid` 出 grid 模板列/行、流向、单元对齐、place-items；flex 只有换行后才出多行对齐。
- 子项属性看父级 `display`：父级 flex 出 flex-grow/shrink/basis，父级 flex/grid 出 align-self、order、grid-column/row；父级是 flex/grid 时隐藏 float/clear。
- `position` 非 static 才出 top/right/bottom/left/inset。
- `background-image` 有实际图片（计算值不是 `none`）才出背景尺寸/位置/重复。
- `object-fit` 只在 `img/video/iframe/object` 上出现，`object-position` 还要 object-fit 非 fill。
- `list-style-type` 只在 `ul/ol/li` 上出现。

改 `display` / `flex-wrap` / `position` / `background-image` 等控制属性时，面板原地同步显隐，不整块重绘，输入焦点与滚动位置保持不变。


## 已知边界

- 不支持 `@media` / `@supports` / 嵌套规则；需要响应式请继续用断点隐藏与 Tailwind 前缀。
- 不做选择器语义校验（拼错的选择器不报错，只是不命中）。
- 通用规则不参与几何测量（`measureAllPages` 只看挂载后的实际 DOM，报错照旧）。

## 验证

`npx tsc --noEmit` 通过；`npx vitest run` 23 文件 / 247 例全绿（新增 `tests/style-rules.test.ts` 10 例 + `tests/style-set-panel.test.ts` 2 例面板烟测）；
`npx vite build` 通过（CSS 27.97KB gzip 5.52 / JS 250.51KB gzip 81.80）。
