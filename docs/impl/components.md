# 组件类型（Components）

> 参考 GrapesJS `Components.addType`，但只借「模型层」这一半：节点树仍是唯一结构，类型只是贴在节点上的一层标记。

![Basic blocks 面板](blocks-panel.png)

![拖动 Basic block 时的 ghost / 落点高亮](blocks-drag.png)

## 为什么不是第二套结构

编辑器的核心约定是「万物皆节点」：片段插入时把模板展开成普通节点，之后每个元素都能独立选中、拖拽、改样式。

GrapesJS 的 Component 是「模型 + 视图」两层：`Component` 持有 `toHTML` / `getStyle` / `components()`，`ComponentView` 负责增量渲染与事件绑定。第二层才是与本项目冲突的地方——它要求每个组件有独立视图实例，替换掉「整树重绘」这条管线。

因此这里只取模型层的四件事：

| GrapesJS | webpager |
| --- | --- |
| `Components.addType(id, { model, view, isComponent })` | `componentTypes.register({ id, marker / isComponent, defaults, parse, serialize })` |
| `isComponent(el)` 解析识别 | `componentTypes.recognize(root)` 遍历节点树打标 |
| `component.toHTML()` | `renderNode()` 调 `serializeAttrs(node)` 写回标记属性 |
| `draggable / droppable / copyable / removable / styleable / layerable` | `capabilities`（未注册节点默认不可拖、不可被拖入） |
| `init / onRender / onRemove` | `onInsert / onRemove`，由 `commit()` 的 insert / remove 补丁触发 |

结构仍然只有一个：

- 节点仍是 `ElementNode`，只多一个可选字段 `componentType?: string`；
- 类型不做容器、不接管 children，`node.children` / `node.slots` 照旧；
- 渲染管线不变，`renderNode` 仅多问一句「这个节点要不要补写标记属性」；
- 不引入 ComponentView，整树重绘与撤销栈维持原样。

## 注册表 API

`src/editor/model/components.ts` 导出单例 `componentTypes`（`ComponentTypeRegistry`）：

```ts
componentTypes.register({
  id: 'product-card',
  label: '商品卡',
  marker: { attr: 'data-wp-product', value: 'card' }, // 值省略 = 属性存在即命中
  defaults: { attrs: { 'data-wp-product': 'card' }, classList: ['wp-t-card'] },
  capabilities: { copyable: false },
  onInsert: ({ editor, node }) => { /* 插入后做点什么 */ }
});
```

- `register(def, { override })`：同 id 重复注册默认保留先注册者并告警，替换要显式 `{ override: true }`；返回是否写入。
- `unregister(id)` / `has(id)` / `get(id)` / `list()`。
- `isMarkerAttr(attr)`：某属性名是否是已注册类型的标记（给 `expand.ts` 的 `cleanAttrs` 用）。
- `resolve(node)`：显式 `componentType` 优先（且类型仍在注册表里），其次按 `marker` / `isComponent` 匹配；两者是「或」关系。
- `recognize(root)`：深度遍历 `children` 与所有 `slots`，逐个打标 + 补默认属性，返回识别数，幂等。
- `apply(node)`：只处理单个节点。
- `serializeAttrs(node)`：导出前要写回的属性；有 `serialize` 用它的返回值，否则补 `defaults.attrs` 里缺的键。
- `capabilitiesOf(node)` / `can(node, cap)`：能力开关。未注册节点 `draggable=false`、`droppable=false`，删除 / 复制等编辑能力仍可用；页面根固定可接收落点。
- `runHook(node, 'insert' | 'remove', editor)`：钩子异常被 `console.error` 隔离，不影响编辑主流程。

## Block（Blocks 面板）

组件类型可以带 `block` 元数据；只有带 `block` 且注册成功的类型才会出现在 Blocks 面板，并允许点击 / 拖拽插入。

```ts
editor.registerComponentType({
  id: 'promo-card',
  label: '促销卡',
  block: { label: 'PromoCard', category: { id: 'marketing', label: '营销' }, group: '卡片', icon: '<svg…>' },
  templateHtml: '<section class="wp-t-card">…</svg></section>',
  capabilities: { droppable: true }
});
```

- `category` 可给 id 或 `{ id, label, open }`，不存在时自动建分类；分类本身也可用 `editor.addBlockCategory()` / `removeBlockCategory()` 管理。
- 内置 15 个基础块（`model/defaultComponents.ts`）：1 Column、2 Columns、3 Columns、2 Columns 3/7、Section、Divider、Heading、Text、Link、Link Box、Image、Image Box、Video、Map、Icon。它们不再是片段，插入时直接把 `templateHtml` 展开成普通节点。
- 布局块的列容器带 `wp-col`。画布内 `.wp-canvas .wp-col:empty` 有 96px 最小高度 + 虚线框 + “拖入组件”提示，避免空 Columns 插进来后 0 高、看不见；该提示样式只在编辑器里生效，不影响导出站点。
- 通用元素类型（`container/section/heading/text/link/image/video/...`）也在注册表里，保证粘贴来的普通 HTML 节点仍有拖拽 / 删除 / 复制能力；未注册的自定义标签则不能拖。
- 命令：`editor.runCommand('component:insert', 'basic-2-columns')`，也接受 `{ type, containerId, index }`。


编辑器门面（`app.ts`）：

```ts
editor.registerComponentType(def, { override }); // 注册后对全部页面重识别并重绘
editor.unregisterComponentType(id);
editor.getComponentTypes();
editor.componentTypeOf(nodeId); // 节点当前识别到的类型，没有则 null
```

## 识别链路

1. **片段展开**：`expandFragment()` 末尾调 `componentTypes.recognize(root)`。`cleanAttrs` 会保留所有 `isMarkerAttr` 命中的属性（此前 `data-wp-*` 除 `data-wp-nav` 一律被剥掉，导致展开后认不回类型）。
2. **工程加载 / 导入**：`restore()` 与导入 handler 对每个 page root 调 `recognize()`，保证旧存档里的节点也能补上类型。
3. **插件注册新类型**：`registerComponentType()` 立刻对现有全部页面重识别，已有节点只要带标记就立即获得新类型。
4. **导出**：`renderNode` 在渲染属性前合并 `serializeAttrs(node)`（`{ ...node.attrs, ...serialized }`），导出的 HTML 因此带标记；再导入或粘贴回来能被重新识别。`serialize` 返回值优先，可用来把状态压缩成别的属性名。

## 能力开关接了三处

| 能力 | 拦截点 | 提示 |
| --- | --- | --- |
| `draggable` | 画布 Alt+拖动 pointerdown、浮动工具条拖动按钮 | 这个组件类型不允许拖动 |
| `copyable` | `duplicateNode` | 这个组件类型不允许复制 |
| `removable` | `removeNode` | 这个组件类型不允许删除 |

`styleable` / `layerable` 已在注册表里留位，尚未接入面板（样式面板与图层面板目前不做组件级禁用）。

## 生命周期

`commit()` 在 `applyCommand` 之后调 `notifyNodeLifecycle(pageId, patches)`：

- 只认 `op === 'insert' | 'remove'`，`after` / `before` 是位置快照（`move`）时跳过；
- 对补丁里的子树递归（`children` + `slots`），逐节点广播 `editor:node-inserted` / `editor:node-removed`，payload 为 `{ node, componentType, pageId }`；
- 同时跑对应类型的 `onInsert` / `onRemove`。

因此撤销、重做同样会触发（它们也走 `commit()`），插件可以据此维护自己的状态。

## 内置类型

- **基础块**：`basic-1-column` … `basic-icon` 共 15 个，带 `block` 元数据与 `templateHtml`，是 Blocks 面板的主体。
- **通用元素**：`container`（div）、`section`（section/header/footer/…）、`heading`、`text`、`link`、`image`、`video`、`map`、`divider` 等，只负责识别与能力，不进 Blocks。
- **行为标记**：`carousel` ← `data-wp-carousel`、`drawer` ← `data-wp-drawer`，给插件 `componentTypeOf` 认出来。

## 边界与已知限制

- 类型不带来「组件实例」：已插入的节点与模板不再联动，改类型的能力只影响识别、默认属性、导出与钩子。
- 没有 ComponentView：`onInsert` / `onRemove` 是数据层钩子，不能用来挂画布 DOM 事件；要做交互请走 Spot 或 `editor.on('editor:node-inserted')`。
- `styleable` / `layerable` 未接线；`parse` 只在补默认属性时调用一次，不做反复规范化。
- 默认属性只在「识别成功」后补：`isComponent` 依赖某属性的类型，必须让源节点自带该属性（或先有显式 `componentType`），否则识别不到。

## 测试

`tests/components.test.ts` 9 例：内置标记识别与幂等、插件类型注册 / `isComponent` / 序列化写回 / 能力开关、标记属性不被剥、钩子异常隔离、插入轮播后识别与事件广播、未注册节点不可拖 / 不可被拖入、`component:insert` 命令、能力关闭后删除与复制被拦、导出 HTML 回读识别。

`tests/basic-components.test.ts` 5 例：15 个基础块 id / 注册 / 展开 / droppable / 模板类名。

全量：38 个测试文件 / 373 例通过。
