/**
 * 设备表（对应 GrapesJS `device_manager`：`addDevice({id, name, width, widthMedia})`）。
 *
 * 断点不再写死在渲染与面板里，而是查这张表：
 * - `id` 同时是 Tailwind 变体前缀（`sm:hidden`）与预览档标记（`data-wp-bp`）；
 * - `media` 是导出时媒体查询的条件，`label/range` 给面板显示；
 * - 插件 `registerDevice()` 可加新档，导出与面板自动带上，工程里的旧档位不受影响。
 */

export interface DeviceBreakpoint {
  id: string;
  label: string;
  /** 导出用的媒体查询条件（空串表示"不生成媒体查询"，例如自适应档） */
  media: string;
  /** 面板提示用的区间文案 */
  range: string;
  /** 预览宽度（画布切换档位时用） */
  width: number;
}

const BUILTIN_DEVICES: DeviceBreakpoint[] = [
  { id: 'sm', label: '小屏', media: '(max-width: 639px)', range: '≤639', width: 375 },
  { id: 'md', label: '平板', media: '(min-width: 640px) and (max-width: 1023px)', range: '640–1023', width: 768 },
  { id: 'lg', label: '桌面', media: '(min-width: 1024px) and (max-width: 1279px)', range: '1024–1279', width: 1024 },
  { id: 'xl', label: '大屏', media: '(min-width: 1280px)', range: '≥1280', width: 1280 }
];

const extraDevices = new Map<string, DeviceBreakpoint>();

export function devices(): DeviceBreakpoint[] {
  return [...BUILTIN_DEVICES, ...[...extraDevices.values()].filter((device) => !isBuiltin(device.id))];
}

/** 内置四档（顺序固定，导出字节稳定） */
export function builtinDevices(): DeviceBreakpoint[] {
  return BUILTIN_DEVICES;
}

export function isBuiltin(id: string): boolean {
  return BUILTIN_DEVICES.some((device) => device.id === id);
}

export function deviceOf(id: string): DeviceBreakpoint | null {
  return devices().find((device) => device.id === id) ?? null;
}

/** 面板标签：未知档退化显示 id 本身 */
export function deviceLabel(id: string): string {
  return deviceOf(id)?.label ?? id;
}

/** 导出媒体查询条件：未知档返回空串（不生成规则，而不是猜一个区间） */
export function mediaOf(id: string): string {
  return deviceOf(id)?.media ?? '';
}

export function deviceWidth(id: string): number | null {
  return deviceOf(id)?.width ?? null;
}

/** 注册新断点档；同 id 覆盖内置档会被拒绝（内置四档不允许改，避免旧工程错乱） */
export function registerDevice(device: DeviceBreakpoint): () => void {
  if (isBuiltin(device.id)) {
    console.warn(`[webpager] 断点 ${device.id} 是内置档，不能覆盖`);
    return () => undefined;
  }
  extraDevices.set(device.id, device);
  return () => {
    if (extraDevices.get(device.id) === device) extraDevices.delete(device.id);
  };
}
