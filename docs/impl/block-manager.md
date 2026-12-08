# 片段库分类（BlockManager）

参考 GrapesJS 的 `BlockManager` / `Block` / `Category`（https://grapesjs.com/docs/api/block.html），把最左侧片段库从"三段写死的 section"改成"分类集合 + 可折叠"，并开放给插件与宿主 API。

## 与 GrapesJS 的对照

| GrapesJS | 这里 |
| --- | --- |
| `Block`（id / label / category / content / ...） | `LibraryItem`（`id / label / category / group / kind / componentType / fragment`） |
| `Category`（`id / label / open`） | `BlockCategory`（`id / label / open / builtin / order`） |
| `BlockManager.add(id, props)` | `blockManager.addCategory({ id, label, open, order })`、`editor.addBlockCategory(...)` |
| `blockManager.getCategories()` | `blockManager.getCategories()`、`editor.getBlockCategories()` |
| `category.get('open')` 控制默认展开 | `setCategoryOpen(id, open)`，状态写进 `Project.libraryOpen` |
| 插件 `editor.Blocks.add(...)` | `editor.registerLibraryItem({ category, fragment, ... })` |

## 分类种子

`basic` 基础组件（默认展开）、`content` 内容片段（展开）、`nav` 导航片段（收起）、`custom` 自建片段（收起，空态给粘贴建片段提示）、`plugin` 插件提供（没有插件条目时整段隐藏）。

- 内置分类 `builtin: true`，不能删除；`addCategory` 对内置 id 只合并 `label / open`。
- 内置片段按 `group` 分流：`nav` 进导航分类，其余进内容分类；基础组件由已注册 Component 的 `block` 元数据生成，全部进 `basic`，用两列大图标网格铺开。
- 组件块条目的 `kind: component`、`componentType` 指向注册表；片段条目仍带 `fragment`，两者共用分类 / 搜索 / 折叠。
- 空分类渲染时自动跳过（除 `custom`），插件注册条目后整段自动出现。

## 插件与 API

```ts
// 分类 id（自动建分类，默认展开）
editor.registerLibraryItem({ id, label, category: 'marketing', fragment });
// 或直接带分类描述，和 GrapesJS Block 的 category 一样
editor.registerLibraryItem({ id, label, category: { id: 'marketing', label: '营销区块', open: true }, fragment });

editor.addBlockCategory({ id: 'my-cat', label: '我的分类', open: false });
editor.removeBlockCategory('my-cat');       // 内置分类返回 false
editor.getBlockCategories();                // [{ id, label, open, builtin, order }]
editor.setBlockCategoryOpen('nav', true);   // 等同用户点三角，写回工程
```

组件块不需要走 `registerLibraryItem`：注册类型时带上 `block` 就会自动出现在面板里，分类也能自定义：

```ts
editor.registerComponentType({
  id: 'promo-card',
  label: '促销卡',
  block: { label: 'PromoCard', category: { id: 'marketing', label: '营销', open: true } },
  templateHtml: '<section class="…">…</section>',
  capabilities: { droppable: true }
});
```

`registerLibraryItem` 返回的 dispose 只移除条目；分类留着（下一轮还可能注册，避免分类区忽隐忽现），需要时用 `removeBlockCategory` 显式删。

## 折叠交互

- 分类标题是可点击按钮：`.wp-rail-tri` 三角在 `aria-expanded=false` 时 `rotate(-90deg)`，`.wp-rail-body` 用 `hidden` 收起。
- 展开状态跟着工程走：点击写入 `Project.libraryOpen`，刷新 / 导入后恢复（`restore()` 与导入 handler 里静默灌入再重绘分类区）。
- 搜索时临时强制展开命中分类、隐藏零命中分类；清空搜索后回到各分类自己的展开状态。

## 验证

- `npx tsc --noEmit` 通过；`npx vitest run` 27 文件 / 278 例全绿（新增 `tests/block-manager.test.ts` 5 例）。
- 浏览器实测（`http://127.0.0.1:4317/`）：
  - 默认分类 `basic:17 / content:5 / nav:3 / custom:0`，`nav` 收起、其余按种子；
  - 点 `nav` 三角 → 展开，`Project.libraryOpen.nav=true`，刷新后仍展开（修复过一次：静默恢复后需补一次 `renderRail()`，否则分类状态已变但列表还是旧 DOM）；
  - `registerLibraryItem` 带 `category: { id:'my-cat', label:'我的分类', open:true }` → 列表末尾出现 1 条目的新分类，`dispose()` + `removeBlockCategory` 后消失；
  - 搜索“轮播” → 只剩内容片段，且自动展开、其余分类隐藏。
