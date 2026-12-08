# 提交管线：历史栈 + 副作用管线

> 对应 `src/editor/core/history.ts`、`src/editor/core/effects.ts`，测试 `tests/kernel.test.ts`（14 例）。
> 起因见 `docs/arch/2026-12-08-architecture-review.md` 的 P1。

## 之前是什么样

一次改动要顺序做 9 件事，硬编码在 `EditorApp.commit()` 里：

```
补逆补丁 → 建 command → applyCommand → 广播节点生命周期
        → 合并/入历史栈 → 落盘 → 重绘 → 广播 change → 通知撤销按钮
```

`commitSnapshot()`（导航 / 页面）和 `commitTheme()`（站点主题）各自抄了一遍，
顺序还不一样（主题那条不重绘、按钮态是写死的 `disabled = false`）。
想加一件事——比如「提交后跑一遍校验」——得改三个方法签名。

## 现在

```
commit()          ┐
commitSnapshot()  ├→ 应用补丁 + HistoryStack.record*() → EffectPipeline.run(ctx)
commitTheme()     ┘
undo() / redo()   ┘
```

`commit()` 只剩「补全逆补丁 → 应用 → 入栈 → 交给 effects」四步。

### HistoryStack（`core/history.ts`）

| 成员 | 语义 |
| --- | --- |
| `record(entry)` | 记一步并**清空重做栈**（产生新分支，原来的「未来」作废） |
| `recordNodeCommand(input)` | 节点命令入栈；命中 `mergeKey` + 同页 + 窗口内时合并成一步 |
| `undo()` / `redo()` | 取出条目并挪到另一个栈；条目怎么应用由调用方决定 |
| `canUndo` / `undoDepth` / `last` / `clear()` | 查询与清空 |

合并规则（与 v1 完全一致）：正向 append patches、**逆向前插**，撤销时先还原后一次改动。

`applyHistoryEntry(project, entry, direction)` 是纯函数：`undo` 走逆补丁 / `before`，`redo` 走补丁 / `after`。
页面条目撤销后「选中页已不存在」的回退仍在 `EditorApp.applyHistory()` 里——那是编辑器的状态，不是历史栈的职责。

### EffectPipeline（`core/effects.ts`）

| id | order | 做什么 |
| --- | --- | --- |
| `persist` | 10 | 落盘 + 状态栏（`persist()` 内部仍然是 600ms 防抖） |
| `render` | 20 | 按 `granularity` 重绘：`full` → `render()`；`canvas` → `renderCanvas()`；`none` → 不重绘 |
| `broadcast` | 30 | `editor:change`（经 `ChangeCoalescer` 合并窗口） |
| `undo-state` | 40 | 撤销/重做按钮禁用态 + `Undo.notify()` |

- 按 `order` 升序执行，同序按注册先后。
- 单个 effect 抛错只 `console.warn` 并走 `onError`，不影响其它 effect（与 `export/generators` 一致）。
- `granularity` 取代了原来手工传的 `keepInspector` 语义：`keepInspector` 仍然是对外参数，内部只翻成 `'canvas'`。

### 插件怎么用

```ts
// 每次提交后跑一遍无障碍检查（示例）
editor.effects.use({
  id: 'a11y-check',
  order: 25, // 在重绘之后、广播之前
  run: (app, ctx) => {
    if (ctx.silent) return; // 迁移 / 导入的静默提交不打扰用户
    checkContrast(app.page());
  }
});
```

`use()` 返回注销函数；同 id 再注册即替换。

## 行为差异（刻意的一处）

`commitTheme()` 以前在静默提交（`withSilent`）时也把撤销按钮置为可用，
现在统一走 `undo-state` effect——历史栈为空时按钮保持禁用。这是修正，不是回归：
原来那个状态下点撤销什么也不会发生。

## 顶栏「清空页面内容」

`#wp-clear-page`（垃圾桶图标）位于撤销 / 重做右侧，调用 `HeaderHost.clearPage()`。

- 点击只打开垃圾桶下方的确认浮层（`#wp-clear-confirm`），点「清空」才执行；点「取消」、
  点浮层外部或按 Esc 都算放弃。打开时焦点落在「取消」上，避免误回车。
- 只删除当前页根节点的全部子节点，页面本身、页面标题、站点导航与主题都不动。
- 一次 `commit('清空页面内容', patches)` 发出 N 条 `remove`，每条都带 `before` 节点与
  `index`；逆命令因此能还原原顺序，**整次清空是一条历史记录，可一次撤销**。
- 清空后 `selectedId = null` 并重绘，检查器不会指向已删除节点；页面为空时按钮置灰。
- 验收截图：`docs/impl/clear-confirm.png`（确认浮层）、`docs/impl/clear-page.png`（清空后空态）。

## 批量提交：`editor.batch(fn)`

插件常见写法是「插十个块、改十处样式」，每一步都走 `commit`，于是每一步都重绘一次。
`batch` 只合并**渲染**，不合并历史：

```ts
editor.batch(() => {
  for (const block of blocks) editor.Component.add(block);
});
// 画布重建 1 次，历史栈多 10 步，撤销依旧是 10 次
```

- `batchDepth` 计数：嵌套调用只在最外层收口，内层不刷。
- 期间 `render()` / `renderCanvas()` 不落 DOM，只把粒度记进 `batchPending`
  （`full` 盖过 `canvas`），归零时 `flushBatch()` 按最高粒度补一次。
- 队列挂在**页面的两个绘制入口**上，而不是挂在 `render` effect 里——`app.ts` 里还有
  二十多处在命令内部直接调 `this.render()`，只堵 effect 会漏。这是唯一一处收口。
- 回调抛错也照样补一次重绘，并把异常原样抛出：不刷新就等于界面卡在旧状态，
  而吞掉异常会让插件作者的 bug 变成"静默不生效"。
- 落盘、广播、撤销按钮态照常每步执行，所以 `batch` 不影响持久化与事件语义。

## 画布：结构没变就不重写 DOM

`commit(..., keepInspector = true)` 只重绘到画布层，但以前画的仍是 `canvas.innerHTML = html`：
选中态一变就重建整棵子树，滚动位置、正在编辑的 `contenteditable`、CSS 过渡全部重置。

`CanvasView.render()` 现在记住上一次写进画布的 HTML：

- 结构不同 → 照旧整块重写；
- 结构相同（只换了选中 / 统计 / 覆盖样式）→ 不碰 `innerHTML`，摘掉旧的 `.wp-selected`
  再挂新的，样式标签按内容比对更新。

选中态本来就不是拼进 HTML 的（`restoreSelection()` 渲染后补类），所以这个跳过是安全的。
测试在 `tests/view-canvas.test.ts` 的「结构没变就不重写 DOM」四例。

## 验证

```
npx tsc --noEmit      # 通过
npx vitest run        # 42 文件 / 415 例全绿
npx vite build        # 353.51 kB / gzip 121.00 kB
```

`app.ts` 净减 7 行，但 `commit` 段从 ~45 行降到 ~30 行，
撤销逻辑从 5 处收敛到 1 处，历史与副作用都变成可以脱离 DOM 单测的模块。