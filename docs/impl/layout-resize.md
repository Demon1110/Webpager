# 左栏 / 画布 / 右栏拖动联动

左侧面板与右侧检查器之间的两条分隔条：拖动只改根节点 CSS 变量，网格列宽随之变化，中间画布自动占用剩余空间。宽度是编辑器运行时 UI 状态，不写工程 JSON、不进撤销栈。

## 配置

`EditorConfig.layout`：

```ts
new EditorApp(host, project, {
  layout: {
    resizable: true,              // 总开关，默认 true；false 时不渲染分隔条
    rail: { width: 300, min: 200, max: 460 },
    inspector: { width: 360, min: 260, max: 560 }
  }
});
```

- `width` 是打开时的初始宽度。默认左栏 380px、右栏沿用样式表 320px；未给 `width` 时才落到 CSS 的 264 / 320。
- `min` / `max` 只是拖动下限和上限，不会决定初始宽度。默认左 260–480，右 240–560。
- 初始宽度写进根节点 `--wp-rail-w` / `--wp-inspector-w`，会覆盖窄屏媒体查询的默认值（这是宿主显式指定宽度时的预期）。

## 结构

- 外壳在 `.wp-stage` 内渲染 `#wp-split-rail` / `#wp-split-inspector`，绝对定位在画布左右边缘，各 12px 命中区。
- `src/editor/ui/layoutResizer.ts`：`bindLayoutResizer({ root, handle, side, min, max, disabled })`。
  - 拖动：`pointerdown` 记录起点与当前宽度，`pointermove` 写 CSS 变量并夹紧上下限；`pointerup` / `pointercancel` 清理。
  - 视口保护：宽度上限还会受「根宽度 − 另一侧栏宽 − 320px 画布最小宽」约束。
  - 键盘：方向键 10px，`Shift + 方向键` 40px；左栏「右方向键变宽」，右栏「左方向键变宽」。
- `.wp-app.is-rail-collapsed` 时左分隔条隐藏，拖动处理器也会因 `disabled` 拒绝；展开后恢复用户拖出来的宽度。
- ≤1023px 单列堆叠时两条分隔条隐藏，没有水平拖动语义。

## 验证

- `tests/layout-resize.test.ts` 6 例：默认两条分隔条 / 配置关闭不生成、左右拖动写变量、上下限夹紧、方向键微调、左栏收起禁拖、初始宽度写入。
- `tests/editor-core.test.ts`：`layout` 默认值与自定义深合并。
- 浏览器实测（`127.0.0.1:4317`，1589px 视口）：左栏 264 → 360，画布 1305 → 1209；右栏 320 → 400，画布 1209 → 1129；拖动结束 `is-resizing` 清除。截图 `docs/impl/rail-layout.png`。
