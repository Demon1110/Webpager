# 拖拽：落点、视觉与退出（Drag & Drop v2）

画布拖拽在 2026-12-09 做过一次整体重做。旧版能不崩，但**落点算不准、视觉会闪、没法中途退出**——
这一版把「算落点」拆成纯函数、把「画」拆成独立浮层、把「退出」变成一定会发生的事。

## 交互规则（只有四条）

- **拖哪一段**：在画布上按下拖动，动的是**按下点所在的那一整段**（页面根的直接子块）——不管按在它多深的文字上。
  要挪更里面的节点（比如网格里的一张卡），先选中它，再用悬浮工具条的 `✥` 把手。
  输入控件、`contenteditable` 区域、`data-no-drag` 装饰件不参与拖动。
- **插到旁边**：指针贴着某个元素的外沿（30% 夹在 12px 与 45% 之间）就是「插到它前面 / 后面」，
  由**外向内**判断——先看最外层的段，再看里层的内容块。这一条是关键：内容块（`py-16` 的包裹层）
  通常铺满整段，由内向外看会永远停在里面，永远插不到「整段的后面」。
- **放进里面**：指针在容器中间，按**缝隙距离**取下标（不是「过中线」）。横排 `flex` / `grid-cols-3`
  按 X 比、纵向堆叠按 Y 比，主轴由子元素矩形自动判断；垂直方向按 0.6 加权，避免离得远的整行抢落点。
- **追加到末尾**：落在画布空白、最后一个元素下方、或者组件表不认识的地方，一律追加到页面根末尾。

## 视觉

- **ghost**：跟着指针的卡片（片段带缩略图 + 名称），下面一行小字 `Esc 取消`；没有合法落点时整张卡片转红。
- **落点框**：虚线主色描边 + 5% 底色，左上角标签显示容器路径（`section › div`），空容器标「（空）」。
- **插入线**：画在缝隙正中（线宽 3px，所以位置取 `pos - 1.5`）；横向容器里画成**竖线**，两端各一个圆点。
- **源节点淡出**：被拖的节点 `opacity: 0.4`，一眼能看出「拖的是它」。
- 三件浮层在一次拖拽里**只建一次**，之后只改 `style`。旧版每次 `pointermove` 都 `remove()` + `createElement()`，
  过渡动画挂不住、快速拖动肉眼可见地闪。

## 一定会结束

松手、`pointercancel`、`Esc`、窗口 `blur` 都会收场并清理浮层、`body.wp-is-dragging`、源节点标记；
松在画布外按 `outside` 取消并 toast 一次。位置计算用 `requestAnimationFrame` 节流，
指针停在画布上下边缘 56px 内会按距离自动滚动 `.wp-stage-scroll`（每帧最多 24px）。

## 代码位置

| 文件 | 职责 |
| --- | --- |
| `src/editor/dnd/dropGeometry.ts` | 纯几何：`detectAxis` / `nearestGap` / `edgeBand` / `afterCenter` / `containsPoint`，jsdom 可测 |
| `src/editor/dnd/dragController.ts` | 状态机（idle → pending → dragging）、命中链、落点判定、自动滚动、取消 |
| `src/editor/dnd/dropOverlay.ts` | 三件浮层的创建与更新（只改样式，不重建） |
| `src/editor/dnd/dragSource.ts` | 画布上的拖动起点：「拖整段」的攀爬规则 + 让开输入控件 |
| `src/editor/styles/feedback.css` | `.wp-drag-ghost*` / `.wp-drop-halo` / `.wp-drop-tag` / `.wp-drop-line[data-axis]` / `.is-drag-source` |

## 顺手修掉的索引 bug

`move` 补丁里 `before.index` / `after.index` 记的是**元素就位后的真实下标**。旧代码把
「插到第 N 个兄弟之前」（摘掉元素之前的坐标系）直接当 after.index，同父下移少减 1：
`[A,B,C]` 把 A 拖到 B、C 之间会落成 `[B,C,A]`。现在由 `app.drop()` 换算（`target.index - 1`），
原位放置（`index` 或 `index + 1`）直接 no-op，不产生空提交。

## 验证

- `tests/drop-geometry.test.ts`（14 例）：主轴判断、横向 / 纵向缝隙、横向布局里改 Y 不动下标、边缘带按比例取整、中线与矩形命中。
- `tests/drag-visual.test.ts`（6 例）：4px 阈值、浮层复用同一节点、松手清理、`Esc` / `blur` / 画布外三种取消都不补 drop。
- `tests/e2e/drag.spec.ts`（5 例，真浏览器）：同父下移 `[B,A,C]`、横向网格插到第二张卡前、`Esc` 取消且模型不动、拖回左栏不新增节点、只读模式按下去不起拖。
- `tests/patch.test.ts` 增加 move 的真实下标回归用例（含撤销对称）。