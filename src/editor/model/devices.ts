/**
 * 设备管理器（对应 GrapesJS `DeviceManager`：`addDevice({ id, name, width, height, widthMedia })`）。
 *
 * 断点与预览档不再写死在渲染、顶栏和面板里，而是统一查这张表：
 * - `id` 同时是 Tailwind 变体前缀（`sm:hidden`）与预览档标记（`data-wp-bp`）；
 * - `width/height` 是画布预览框的尺寸（`0` = 自适应 / 跟随内容）；
 * - `media` 是导出时媒体查询的条件（空串 = 不是断点，不生成规则）；
 * - 宿主 / 插件都能加自定义设备，顶栏分段控件、检查器隐藏档列表、导出媒体查询自动跟上。
 */

export interface DeviceBreakpoint {
  id: string;
  label: string;
  /** 导出用的媒体查询条件（空串表示"不生成媒体查询"，例如自适应档） */
  media: string;
  /** 面板提示用的区间文案 */
  range: string;
  /** 预览宽度（画布切换档位时用）；`0` = 自适应（100%） */
  width: number;
  /** 预览高度；缺省 / `0` = 跟随内容 */
  height?: number;
  /** 内置种子档：只读语义（不允许被同 id 覆盖），自定义档可随意增删改 */
  builtin?: boolean;
}

/** 只有这些设备是内置种子；其余都是运行时注册的 */
const SEED_DEVICES: DeviceBreakpoint[] = [
  { id: 'sm', label: '小屏', media: '(max-width: 639px)', range: '≤639', width: 375 },
  { id: 'md', label: '平板', media: '(min-width: 640px) and (max-width: 1023px)', range: '640–1023', width: 768 },
  { id: 'lg', label: '桌面', media: '(min-width: 1024px) and (max-width: 1279px)', range: '1024–1279', width: 1024 },
  { id: 'xl', label: '大屏', media: '(min-width: 1280px)', range: '≥1280', width: 1280 }
];

export type DeviceListener = (devices: DeviceBreakpoint[]) => void;

/**
 * 设备管理器：一份有序清单 + 变更订阅。
 * 顺序即顶栏分段控件与隐藏档列表的顺序，导出媒体查询也按它输出（字节稳定）。
 */
export class DeviceManager {
  private list: DeviceBreakpoint[];
  private listeners = new Set<DeviceListener>();

  constructor(seeds: DeviceBreakpoint[] = SEED_DEVICES.map((device) => ({ ...device, builtin: true }))) {
    this.list = seeds.map((device) => ({ ...device }));
  }

  /** 全部设备（含内置种子档），返回副本，外部改不动内部状态 */
  getAll(): DeviceBreakpoint[] {
    return this.list.map((device) => ({ ...device }));
  }

  get(id: string): DeviceBreakpoint | null {
    const found = this.list.find((device) => device.id === id);
    return found ? { ...found } : null;
  }

  /** 同 id 覆盖内置档会被拒绝；自定义档可以覆盖自己 */
  add(device: DeviceBreakpoint): () => void {
    const existing = this.list.find((item) => item.id === device.id);
    if (existing?.builtin) {
      console.warn(`[webpager] 断点 ${device.id} 是内置档，不能覆盖`);
      return () => undefined;
    }
    const entry: DeviceBreakpoint = { ...device, builtin: false };
    if (existing) this.list = this.list.map((item) => (item.id === entry.id ? entry : item));
    else this.list = [...this.list, entry];
    this.emit();
    return () => {
      if (this.list.find((item) => item.id === entry.id) === entry) this.remove(entry.id);
    };
  }

  /** 改自定义档的宽 / 高 / 标签 / 媒体条件；内置档不能改（避免旧工程错乱） */
  update(id: string, patch: Partial<Omit<DeviceBreakpoint, 'id' | 'builtin'>>): boolean {
    const index = this.list.findIndex((device) => device.id === id);
    if (index === -1) return false;
    if (this.list[index].builtin) {
      console.warn(`[webpager] 断点 ${id} 是内置档，不能修改`);
      return false;
    }
    this.list = this.list.map((device, at) => (at === index ? { ...device, ...patch, id, builtin: false } : device));
    this.emit();
    return true;
  }

  /** 只删自定义档；内置档删不掉 */
  remove(id: string): boolean {
    const device = this.list.find((item) => item.id === id);
    if (!device || device.builtin) return false;
    this.list = this.list.filter((item) => item.id !== id);
    this.emit();
    return true;
  }

  /** 按预览宽度反查档位（顶栏与画布共用，替代写死的 375→sm 映射） */
  byWidth(width: number): DeviceBreakpoint | null {
    if (width <= 0) return null;
    return this.getAll().find((device) => device.width === width) ?? null;
  }

  /** 只有带媒体条件的设备才是"断点"，能出现在隐藏档列表与导出媒体查询里 */
  breakpoints(): DeviceBreakpoint[] {
    return this.getAll().filter((device) => device.media.trim() !== '');
  }

  onChange(listener: DeviceListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getAll();
    for (const listener of this.listeners) listener(snapshot);
  }
}

/** 全局单例：编辑器、导出、检查器都读它 */
export const deviceManager = new DeviceManager();

// ---------- 兼容旧调用点（保留函数式 API，内部走单例） ----------

export function devices(): DeviceBreakpoint[] {
  return deviceManager.getAll();
}

/** 内置种子档（顺序固定，导出字节稳定） */
export function builtinDevices(): DeviceBreakpoint[] {
  return SEED_DEVICES.map((device) => ({ ...device, builtin: true }));
}

export function isBuiltin(id: string): boolean {
  return deviceManager.get(id)?.builtin === true;
}

export function deviceOf(id: string): DeviceBreakpoint | null {
  return deviceManager.get(id);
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

export function deviceHeight(id: string): number | null {
  const height = deviceOf(id)?.height;
  return height && height > 0 ? height : null;
}

/** 注册新设备；返回注销函数（会触发一次变更广播） */
export function registerDevice(device: DeviceBreakpoint): () => void {
  return deviceManager.add(device);
}
