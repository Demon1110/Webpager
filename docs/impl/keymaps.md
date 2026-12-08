# 快捷键（Keymaps）

> 参考 GrapesJS `Keymaps`（`keymaps.add(id, keys, handler)`），做了两处适配：`mod` 按平台展开、handler 可以直接写命令 id。

## 已有设计

`src/editor/core/keymaps.ts` 的 `KeymapRegistry<E>` 从一开始就是独立注册表（v2 第 ⑩ 项），内核心无 DOM 依赖，只吃 `KeyboardEvent` 的字段：

- 一个绑定 = `{ id, combos, handler, force, prevent, label }`；
- `keys` 支持 `'⌘+z, ctrl+z'` 多绑定，按逗号拆、逐个归一化；
- 同样的组合归一后字符串必须一致：修饰键固定排在主键前（`ctrl → meta → alt → shift`），所以 `⌘+Shift+Z` 与 `Meta+Shift+Z` 是同一个键位；
- 别名表：`⌘ / cmd / command → meta`、`⌃ → ctrl`、`⌥ → alt`、`⇧ → shift`、`esc → escape`、`del → delete`、`space`；
- `mod` 在 Mac 上展开成 `meta`，其它平台展开成 `ctrl`；
- handler 是 `string` 时当命令 id 交给 `runCommand`，是函数时直接调用 `(editor, event)`。

事件入口只有一处：`window.addEventListener('keydown')` → `keymaps.handle(...)`，命中即 `preventDefault()` + `stopPropagation()`，界面不再二次处理。

## API

```ts
// GrapesJS 风格入口，与 editor.keymaps 同一实例
editor.Keymaps.add('plugin:save', 'mod+s', () => editor.exportSite());
editor.Keymaps.add('plugin:layer', 'mod+l', 'node:duplicate');   // 命令 id 作 handler
editor.Keymaps.get('node:delete');       // KeyBinding | null
editor.Keymaps.getAll();                 // KeyBinding[]
editor.Keymaps.has('history:undo');
editor.Keymaps.update('plugin:save', { keys: 'mod+shift+s', force: true });
editor.Keymaps.remove('plugin:save');
editor.Keymaps.removeAll();
```

| GrapesJS | 这里 |
| --- | --- |
| `editor.Keymaps.add(id, keys, handler)` | `add(...)` / `register(...)`，返回注销函数 |
| `Keymaps.get(id)` / `getAll()` | 同名 |
| `Keymaps.remove(id)` / `removeAll()` | 同名 |
| `handler` 只接受函数 | 额外支持命令 id 字符串 |
| 输入框内不触发是各插件自己判断 | 注册表统一判断（`force: true` 可突破） |

### 注册与替换

- 同 id 再注册 = 替换旧绑定（插件热重载不会叠出两份）；
- 不同 id 抢同一组合键 = 两边都保留，**后注册者优先**，并在控制台打一条 `[webpager] 快捷键冲突：A 覆盖 B 的 ctrl+z`；
- `register` 参数校验：id 为空、keys 为空、组合解析为空都直接抛错，避免出现"注册成功但永远不触发"的哑绑定；
- `update(id, patch)` 不存在时若给了 `keys` + `handler` 就走新增，否则返回 `false`。

### 输入框豁免

命中判定里 `isEditableTarget(event.target)` 覆盖 `input / textarea / select / [contenteditable]`，默认跳过。这也是快捷键不会抢走用户打字的原因。需要抢键（比如自定义输入框里的 `mod+s` 保存）就 `{ force: true }`。

## 内置绑定

| id | 组合 | 说明 |
| --- | --- | --- |
| `history:undo` | `⌘+z` / `ctrl+z` | 撤销 |
| `history:redo` | `⌘+shift+z` / `ctrl+shift+z` / `ctrl+y` | 重做 |
| `node:delete` | `delete` / `backspace` | 删除选中节点 |
| `node:duplicate` | `⌘+d` / `ctrl+d` | 复制选中节点 |
| `selection:clear` | `escape` | 清空选中；弹层 / 抽屉打开时让位 |

全部经 `keymaps.register` 注册，插件可以用同名 id 覆盖，也可以新增。`Esc` 在 `handle` 未命中时还有一层兜底（收起浮动菜单），保证没有注册绑定时行为不变。

## 已知边界

- 只有单键 + 修饰键，不支持组合序列（`ctrl+k ctrl+s` 这种多段键）与长按重复抑制；
- `comboOf` 用 `event.key` 计算，字符键受键盘布局影响（AZERTY 上 `z` 的位置不同），但 `mod+z` 仍能匹配同一物理意图；
- `preventDefault` 默认开，若某绑定想放行浏览器默认行为（例如 `mod+f` 交给浏览器搜索），注册时传 `{ prevent: false }`；
- 没有快捷键帮助面板 / 冲突报告 UI，`getAll()` 的 `label` 字段留给将来的帮助面板用。

## 测试

`tests/keymaps.test.ts` 7 例：组合键归一化与 `comboOf`、内置绑定可查、命令 id handler 触发、输入框豁免与 `force`、`update` 换键位、`remove / removeAll / 注销函数`、冲突告警。

全量：31 个测试文件 / 308 例通过；`vite build` JS 312.57 kB（gzip 107.41）。
