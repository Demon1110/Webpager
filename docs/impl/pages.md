# 页面 API（Pages）

> 参考 GrapesJS `Pages` / `Page`（<https://grapesjs.com/docs/api/page.html>），只覆盖页面这一层的生命周期；节点结构仍由 `Project.pages[].root` 决定，不引入页面级视图。

## 为什么不是一套独立的页面集合

GrapesJS 的 `Pages` 是 `Page` 模型的集合，每个 `Page` 自己持有 components 与样式。本项目已有「万物皆节点」：页面只是 `Project.pages` 里的一项，根节点就是普通 `PageNode`。

因此这里做的是**门面 + 规则**，不是新结构：

- 页面数据仍是 `Project.pages`，没有任何第二份拷贝；
- `PageHandle` 每次读字段都回查当前工程，撤销 / 重载后不会拿到过期快照；
- 增删改统一走 `commitSnapshot('pages')`，整表前后快照进撤销栈，`persist()` 与重绘照旧；
- 顶栏页签、检查器「页面设置」、插件 API 共用同一入口，不再各写一套路径生成。

## 管理器 API

```ts
const page = editor.Pages.add({ title: '关于我们', path: 'about.html' });
editor.Pages.get(page!.id);          // PageHandle | null
editor.Pages.getAll();               // PageHandle[]
editor.Pages.getSelected();
editor.Pages.getMain();              // 首页
editor.Pages.has(id);
editor.Pages.length;
editor.Pages.select(id);
editor.Pages.update(id, { title: '联系我们', path: '/contact.html' });
editor.Pages.duplicate(id);
editor.Pages.remove(id);
editor.Pages.toArray();              // 只读的 Page[] 快照
```

| GrapesJS | 这里 |
| --- | --- |
| `editor.Pages.add({ name })` | `add({ title, path, description })` |
| `editor.Pages.get(id)` / `getAll()` / `has(id)` | 同名 |
| `editor.Pages.select(id)` / `getSelected()` | 同名（切页会清空选中节点） |
| `editor.Pages.remove(id)` | 同名，最后一页不可删 |
| `page.get('name')` / `page.set('name', v)` | `page.get('title')` / `page.set({ title })` |
| `page.remove()` / `page.select()` | 同名 |
| `page.toHTML()` | 未提供：单页导出要整份渲染上下文（资产 / 主题 / 片段脚本），走 `exportSite()` |

`PageHandle` 字段：`id / title / path / description / root / styles / isSelected`，方法 `get(field) / set(patch) / select() / remove() / toJSON()`。

## 落地规则

**新增**

- 标题缺省 `页面 N`，截断到 80 字；
- 路径缺省按现有页数取第一个未占用的 `/page-N.html`；
- 显式路径统一补前导 `/`，只接受 `^\/[^\s?#]*$` 且不含 `//`；非法直接返回 `null`；
- 新页根节点 = `createPageNode([])`（`div.wp-page`，空子节点）；
- 新增后自动选中新页并重绘。

**复制**

- 标题加「副本」，路径排到 `/xxx-copy.html`（再撞加 `-copy-2`）；
- 新页插在原页后面；
- 整棵节点树走 `cloneSubtree` 全部换新 id——否则两个页面的 `data-wp-id` 与 `.wp-n-*` 覆盖类会撞车。

**删除**

- 只剩一页时返回 `false`（首页不可删）；
- 删除成功后选中页回落到第一页。

**更新**

- `title` 空值不生效（保留原名）；`description` 写进 `page.meta`；
- 路径改到与别页重复时返回 `false`，原值不变；
- 无字段变化时返回 `false`，不产生撤销记录。

## 事件

| 事件 | 载荷 | 时机 |
| --- | --- | --- |
| `editor:page-added` | `{ page, pageId }` | `add()` / `duplicate()` 提交之后 |
| `editor:page-removed` | `{ page, pageId }` | 删除提交之后 |
| `editor:page-updated` | `{ page, pageId }` | 标题 / 路径 / 描述改动提交之后 |
| `editor:page-selected` | `{ pageId, previous }` | 页面真的换了才发；同页重复 `select` 不重复广播 |

`undo()` / `redo()` 恢复页面表后也会回落选中页，但不重发 `page-selected`（避免插件把撤销当成用户切页）。

## 与界面的关系

- 顶栏页签点击 → `Pages.select(id)`；
- 「＋」按钮 → `Pages.add()`，原来「最多 3 个」的限制去掉，按钮常驻；
- 检查器页面设置的标题 / 路径输入 → `Pages.update(id, patch)`；
- 检查器「删除本页」→ `Pages.remove(id)`；
- 三个私有方法 `addPage / removePage / updatePage` 现在只是转调，UI 行为不变但不再各自实现规则。

## 测试

`tests/pages.test.ts` 9 例：自动标题路径与自动选中、自定义路径规范化与非法拒绝、复制换 id / 排位置、改名字路径冲突拒绝、最后一页不可删、查询族方法、切页广播、新增可撤销、新页根节点结构。

全量：30 个测试文件 / 301 例通过；`vite build` JS 311.78 kB（gzip 107.15）。
