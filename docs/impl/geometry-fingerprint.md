# 几何指纹的测量口径

> 代码：`src/editor/geometry/fingerprint.ts`　调用点：`EditorApp.measureAllPages()`
> 用途：导出前确认「画布里的排版」和「导出 zip 里的排版」一致，不一致就是 `E-GEOMETRY`。

## 一句话

**测量文档必须和画布拿到同一份素材、同一个视口高度、同一套媒体查询条件**；差任何一样，
量出来的都是测量方式的偏差，不是产物的偏差。

## 三个必须对齐的量

| 量 | 画布侧 | 测量 iframe 侧 | 不对齐会怎样 |
| --- | --- | --- | --- |
| 宽度 / 断点档 | `canvas.style.width` + `data-wp-bp` | iframe 宽度 = 视口宽 | 只切宽度不切档位 → `md:grid-cols-3` 在 375 下仍三列，偏差等于列宽（2026-12-09 修过） |
| 图片 | `resolveAssetSrc` 给的 object URL | 同一个 `resolveAssetSrc` | 不给 → 文档里是 `assets/<文件名>`，srcdoc 取不到 → 破图、`height:auto` 塌 0，父级整片缩小，实测假偏差 770px |
| 高度（`vh`） | 浏览器窗口高 | iframe 高度 = `window.innerHeight` | `100vh` / `min-h-screen` 段落量出来差一整屏 |
| 页面级 CSS | 画布 `<style>` 里的覆盖类 / 样式集规则 | 同源的 `buildOverrideCss` + `rulesToCss` + `genericRulesCss` | 缺一层 → 「样式」面板写的 `position / padding / width` 在测量文档里整条不存在；单条 `fixed` 就能让画布脱离文档流、导出仍按 static 排，后面每个节点都偏（实测 1212px、一次上百处，2026-12-10 修过） |

## 两个坑

- **滚动条会吃掉视口宽**。Windows 上的 Edge / Chrome 在 iframe 里给经典滚动条留位，
  768px 的 iframe 实际 `clientWidth` 只有 753，`@media (min-width: 768px)` 直接不生效，
  版面换一套、偏差几百 px。测量文档里注入 `html{overflow:hidden}` 彻底关掉滚动条：
  我们只读矩形，裁掉可视区不影响 `getBoundingClientRect()`。
- **图片要等解码**。`img.complete` 为真之前量到的是塌陷状态；`settleMedia()` 等 `load` / `error`、
  等 `document.fonts.ready`，再走两帧 rAF 让最终尺寸参与一次真正的布局。
- **测量文档里不能跑脚本**。一次测量按视口各开一个 iframe（默认 375 / 768 / 1024 / 1280 四档），
  每个都塞一份完整导出文档，而导出文档里带着页面的「自定义 HTML Head / Body」。
  用户写了 `<script>alert(1)</script>`，点一次导出就会连弹四次。脚本还可能改写 DOM，
  把测量点搬到别处，量出来的偏差完全是假的。所以测量 iframe 带 `sandbox="allow-same-origin"`：
  父窗口照旧能读 `contentDocument`，但脚本一律不执行。用户脚本只在**产物**里生效。

## 阈值

`≤1px` 匹配、`1–4px` 轻微、`>4px` 漂移。漂移项进 `E-GEOMETRY`（Blocker）。
抽屉里每条带「画布 w×h / 导出 w×h」，看一眼就能判断是宽度差（换列）还是高度差（图 / 文本折行）。