# 画布的定位包含块（`position: fixed` 为什么留在画布里）

问题的表现形式很直观：给元素设 `position: fixed; top:100px; right:20px`，它不会停在画布右上角，
而是飞出画布、贴到**整个编辑器窗口**的右上角，甚至盖住顶栏与右栏。

## 原因

`position: fixed` 的包含块默认是**视口**，除非某个祖先满足下列任意一条：
`transform` / `perspective` / `filter` / `backdrop-filter` 不为 `none`、
`will-change` 指定了上述属性、`contain` 含 `layout` / `paint` / `strict` / `content`、
或 `container-type` 不为 `normal`。

编辑器此前一条都没有，所以画布上的 fixed 元素相对窗口定位。产物 HTML 里本来就是「相对视口」，
这也是它在导出后看起来"正常"的原因——只是编辑页与产物不一致。

## 做法

`.wp-canvas` 上加一行零位移的 `transform: translateZ(0)`：

```css
.wp-canvas {
  transform: translateZ(0);
}
```

- fixed（以及原本悬空的 absolute）从此相对这页纸定位，编辑页与产物的视觉关系一致；
- 顺带得到一个层叠上下文：页面里 `z-index: 9999` 的元素也盖不住编辑器自己的 UI；
- 不加 `overflow` / `contain: paint`，不裁剪内容，页面里溢出画布的装饰元素行为和以前一样。

浮层（抽屉、toast、浮动工具条、模态）都挂在 `.wp-portal` 上，不在 `#wp-canvas` 里，
自己的 `position: fixed` 不受影响。

## 已知差别

产物 HTML 里没有这一层 `.wp-canvas`，fixed 仍然相对浏览器视口——这是「一页纸预览」与
「真实可滚动站点」的固有差别，不做统一：真站点里 fixed 跟随滚动是**用户想要的**行为，
编辑器里把它拉回画布只是为了让编辑页的视觉位置可预期。

几何指纹（`geometry/fingerprint.ts`）在测量文档里同样没有这层 transform，
fixed 元素在测量文档与产物里相对同一套坐标定位，因此不会引入新的偏差。

## 验证

`tests/e2e/editor.spec.ts` → 「画布的定位包含块」：用右侧「样式」面板的自定义属性入口
写入 `position: fixed / top: 100px / right: 20px`，断言量到的盒子贴在
`画布右边缘 - 20px` 与 `画布顶边 + 100px`，而不是窗口右上角。