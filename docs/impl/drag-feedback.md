# 拖拽视觉反馈（Drag Feedback）

片段库 / 画布节点拖动时，光标、跟随卡片、落点容器高亮、插入线和轨迹点同步出现，对应 GrapesJS 拖动时的 ghost + drop indicator 体验。

## 交互

- **4px 阈值**：指针按下后移动不足 4px 视为点击，不进入拖拽态，避免点击片段时闪一下 ghost；超过后开始拖动。
- **光标**：拖动期间给 `body` 加 `wp-is-dragging`，全局光标变为 `grabbing`，松手恢复。
- **跟随卡片**：`wp-drag-ghost` 固定浮层跟着指针（右下偏移 14/12px），显示片段缩略图与名称；节点拖动回退到标签名。
- **轨迹点**：每 45ms 在指针位置落一个 `wp-drag-trail` 圆点，500ms 内淡出缩小，快速移动时形成尾迹。
- **落点容器高亮**：`wp-drop-highlight` 按目标容器矩形描边（主色 1.5px + 6% 底色），左上角挂标签徽标（`SECTION` / `DIV`，落 slot 时显示 `div · slotName`）。
- **插入线**：`wp-drop-line` 画在真实插入位置（两个兄弟之间 / 空容器顶部 / 末尾），两端各一个白描边圆点。
- **hover 虚线让位**：拖动期间隐藏逐层 `:hover` 虚线，只留统一落点高亮，避免两套边框打架。

## 实现

- `src/editor/dnd/dragController.ts`：`DragPayload` 新增 `label` / `icon`；`arm()` 创建 ghost、`paintTrail()` 画尾迹、`paintIndicator()` 同时维护高亮与插入线；`cleanup()` 统一清理浮层、事件和 `wp-is-dragging`。
- `parentElement()` 跳过 `slot:` 路径段，取最近的真实节点元素作为高亮框；空容器贴顶部画线。
- `src/editor/app.ts`：片段卡 `pointerdown` 时把卡片名称与缩略图 SVG 作为 ghost 内容传入。
- `src/editor/styles/editor.css`：`.wp-is-dragging`、`.wp-drag-ghost`、`.wp-drag-trail`、`.wp-drop-highlight`、`.wp-drop-tag`、`.wp-drop-line`、`.wp-drop-dot`。
- 浮层都在 `document.body` 上 fixed 定位，`pointer-events: none`，不干扰命中测试；z-index：trail 9996 < highlight 9997 < line 9999 < ghost 10000。

## 拖拽落点规则

- **只有注册过的 Component 能拖 / 能被拖入**：`DragController` 通过 `canDragNode` / `canDropInto` 查询组件注册表；未注册节点既拿不起来，也不能作为落点容器。页面根固定允许接收。
- **命中叶子自动退到容器**：指针落在标题 / 文本 / 图片等 `droppable=false` 的节点上时，向上找最近的已注册且可接收的容器，按指针纵向位置算插入下标，不会把块塞进 `<h2>` / `<img>` 里。
- **页面最后一段的下沿**：指针进入最后一个根节点底部 20%（最多 36px）时，落点直接是页面根末尾，追加成新的整段；不会钻进最后一段内部再套一层。
- **根级节点拖动**：被拖节点属于页面根的直接子节点时，落点只按根的兄弟顺序重排；拖到另一段上方/下方即前移/后移，不改变层级。
- **上下边缘**：落在容器上下边缘 20%（最多 36px）按兄弟插到前/后；落在中间才进容器内部，符合 GrapesJS 的 drop 习惯。
- **自身子树**：拖节点时指针还在自己的子树内不产生落点，避免把节点移进自身造成非法移动。

## 回归修复（闭合标签 / 拖不到最后 / 拖不动元素）

- `renderNode()` 的闭合标签曾写成 `</</${tag}>`；浏览器把每一层末尾解析成注释，后续 section 被层层嵌进第一个 section，表现为：
  - 点击片段库看起来“没插到页面尾部”；
  - 拖到画布最后没有落点；
  - 画布里的元素拖动后层级错乱、看起来没动。
- 现在闭合输出恢复为 `</${tag}>`，`<div class="wp-page">` 下的 section 是平铺兄弟；新增回归用例断言不出现 `</</` 与 `<!--`。
- `DragController` 的 `rootInfo()` 提供页面根 id 与根子节点数量，配合最后一段下沿规则覆盖“最后元素下方空白”的落点。
- 真实鼠标验证：片段拖到页面底部后根节点数 +1 且新节点在末尾；点击片段追加到末尾；Alt 拖动相邻两段交换顺序。截图见 `docs/impl/drag-regression-fix.png`。

## 验证

- `tests/drag-visual.test.ts`（2 例）：移动超过阈值才出现 ghost / 轨迹 / 高亮 / 插入线；小幅移动按点击处理不 drop；松开清理全部浮层并只触发一次 `onDrop`。
- `tests/render-export.test.ts`：嵌套节点闭合标签合法，不出现 `</</` 或注释。
- Chrome CDP 模拟真实拖动截图见 `docs/impl/drag-feedback.png`。

