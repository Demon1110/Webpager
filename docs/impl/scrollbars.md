# 滚动条

浏览器默认那条滚动条（Windows 上约 17px、带灰槽和箭头）跟这套 Flat + Teal 不是一个年代的东西：
一出现就在卡片右侧压出一道 17px 的灰边，右栏和画布的分界也跟着乱。

统一改成 **10px 槽 / 6px 圆角滑块 / 轨道透明**，悬停加深、按下更深。

## 为什么单独一个 CSS 文件

`*::-webkit-scrollbar` 这一组选择器体积不小，而且和布局毫无关系。
放进 `editor.css` 会把它顶过 3300 行的体积预算（那份预算是只降不升的守卫），
所以独立成 `styles/scrollbars.css`，由 `main.ts` 在 `editor.css` 之后引入：

```ts
import './editor/styles/editor.css';
import './editor/styles/scrollbars.css';
```

顺序有讲究：两份特异性相同，后引入的赢。

## 取值

| token | 值 | 说明 |
| --- | --- | --- |
| `--wp-scroll-size` | `10px` | 槽宽；滑块靠 2px 透明边收到 6px |
| `--wp-scroll-thumb` | `rgba(100,116,139,.4)` | 半透明深灰，白卡片和薄荷底色上都不显脏 |
| `--wp-scroll-thumb-hover` | `rgba(71,85,105,.65)` | 悬停 |
| `--wp-scroll-thumb-active` | `rgba(51,65,85,.8)` | 按住 |

半透明而不是固定色，是因为滑块会同时落在 `#fff`（检查器）和 `#f0fdfa`（左栏/画布）上；
固定色在其中一边总偏。Firefox 走 `scrollbar-width: thin` + `scrollbar-color`，颜色取同一个 token。

## 作用域

`*`，即整个编辑器文档。弹层、右键菜单、悬浮工具条都 `document.body.append(...)`，不在 `.wp-app` 里，
只挂在 `.wp-app` 上会漏掉它们。这份样式只由 `main.ts` 引入，**导出站点不含它**，不会污染用户页面。

## 顺带修掉的抖动

切页签 / 换左栏面板时内容高度会变，滚动条随之出现又消失，内容横向抖 10px。
`.wp-inspector` 与 `.wp-rail-main` 加 `scrollbar-gutter: stable`：槽常驻，滑块出现时只变深不变宽。

![概览](scrollbar-overview.png)

![检查器局部](scrollbar-inspector.png)

## 验证

`npx vite build` 通过（CSS 47.04 kB / gzip 9.01）；`editor.css` 3283 / 3300 行预算，`tests/architecture-rules.test.ts` 通过。
Playwright 实测：`getComputedStyle(document.body).scrollbarWidth === 'thin'`，检查器 `offsetWidth - clientWidth === 11`（10px 槽 + 1px 左边框）。