# 设备管理器（DeviceManager）

参考 GrapesJS 的 `DeviceManager`（`addDevice({ id, name, width, height, widthMedia })`），把原来散在顶栏、画布、检查器里的设备定义收成一张表。

## 之前的问题

- 顶栏尺寸分段控件写死 `375/768/1024/1280`；
- `applyViewportBreakpoint()` 里写死 `{375:'sm', 768:'md', 1024:'lg', 1280:'xl'}`；
- 设备表只有 `width`，没有 `height`，加自定义尺寸要改源码三处。

## 现在

`src/editor/model/devices.ts` 导出：

```ts
interface DeviceBreakpoint {
  id: string;      // 同时是 Tailwind 变体前缀（sm:hidden）与画布 data-wp-bp
  label?: string;  // 顶栏 / 面板显示名；只用图标时可省略
  icon?: string;   // 原始 SVG；有图标时顶栏只画图标，label 继续用于 aria / title
  width: number;   // 预览宽度，0 = 自适应
  height?: number; // 预览高度，0/缺省 = 跟随内容
  media: string;   // 导出媒体查询条件，空串 = 纯预览档（不是断点）
  range: string;   // 面板区间文案
  builtin?: boolean;
}

class DeviceManager {
  getAll(): DeviceBreakpoint[];
  get(id): DeviceBreakpoint | null;
  add(device): () => void;        // 同 id 覆盖内置档会被拒绝并告警
  update(id, patch): boolean;     // 只改自定义档（宽/高/标签/媒体条件）
  remove(id): boolean;            // 内置档删不掉
  byWidth(width): DeviceBreakpoint | null;
  breakpoints(): DeviceBreakpoint[]; // 只返回 media 非空的档
  onChange(listener): () => void;
}
```

- 单例 `deviceManager` 是唯一真源；旧的函数式 API（`devices()` / `deviceOf()` / `mediaOf()` / `registerDevice()` …）保留并代理到单例，渲染层与校验层不用改。
- 每个设备必须至少提供 `icon` 或 `label`，两者可同时配置，但不能同时为空：`add` 直接抛错，`update` 会把两者都清空的补丁拒绝并返回 `false`。
- 内置种子档 `sm/md/lg/xl` 标记 `builtin: true`，不可覆盖、不可删除、不可改宽高 —— 保证旧工程的 `sm:hidden` 与导出字节稳定。

## 界面与配置

- **顶栏尺寸分段控件**：`viewports = [自适应] + deviceManager.getAll()`，标签、图标与宽高都来自设备表；有 icon 的档只显示图标，没有 icon 才显示 label，标题提示统一为「标签 · 尺寸」。
- **画布尺寸**：`selectViewport(id)` 落 `max-width` / `min-height`；`data-wp-bp` 只给 `media` 非空的设备。
- **检查器不再提供设备配置面板**：页面设置里只保留页面字段、样式集与站点导航；自定义设备一律走 API，避免在检查器里维护第二套表单。
- **随工程走**：通过 API 增删改会写进 `Project.customDevices`，刷新 / 换 `.wp.json` 之后仍在（`restore()` 与导入都会重新注册）；内置档不写。
- **宿主 / 插件 API**：`EditorConfig.devices` 启动即注册；`editor.Devices.add / update / remove / setSelected / getAll / onChange` 是主入口；`editor.registerDevice(device)` / `editor.getDevices()` 保留兼容。变更会广播刷新顶栏与检查器（`destroy()` 时注销订阅）。

## 边界

- 设备是**全局单例**，同一进程里多个编辑器实例共享；宿主注册的设备需要自己负责生命周期。
- `deviceManager.remove()` 只删自定义档；内置四档删不掉。
- 媒体条件为空的自定义档只能当预览尺寸，不会出现在「按档隐藏」勾选里，也不生成导出媒体查询。
- 纯预览档不会触发 `data-wp-bp`，画布上不该有的 `sm:hidden` 之类也不会误命中。

## 验证

- `npx tsc --noEmit` 通过；`npx vitest run` 26 文件 / 273 例全绿（新增 `tests/device-manager.test.ts` 6 例）。
- 浏览器实测（`http://127.0.0.1:4317/`）：
  - 页面设置只剩页面字段、样式集与站点导航，没有设备管理器表单（`docs/impl/device-api-page-settings.png`）。
  - `editor.Devices.add` 加 `fold: 717×512`（无媒体条件）→ 顶栏多一档，切过去 `max-width:717px`、`min-height:512px`、`data-wp-bp` 为空（`docs/impl/device-api-topbar.png`，图中档名为「折叠屏」）；
  - 加 `ui2xl: 1536×900 + (min-width:1536px)` → 切过去 `data-wp-bp=ui2xl`、`max-width:1536px`；
  - 刷新后自定义档仍在（来自 `Project.customDevices`）。
