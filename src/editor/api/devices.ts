/**
 * 设备 / 预览档 API（对应 GrapesJS `Devices`）。
 *
 * 设备表由全局 `DeviceManager` 维护；这层补上「当前选中档位」与变更通知，
 * 并把内置档只读、自定义档可增删改的规则原样保留。
 * 每个设备至少配置 `icon` 或 `label`：有 icon 时顶栏只显示图标，label 用于 aria / title。
 */
import type { DeviceBreakpoint } from '../model/devices';
import type { DevicesApi } from './contracts';

export interface DeviceFacadeHost {
  getAll(): DeviceBreakpoint[];
  add(device: DeviceBreakpoint): () => void;
  update(id: string, patch: Partial<Omit<DeviceBreakpoint, 'id' | 'builtin'>>): boolean;
  remove(id: string): boolean;
  breakpoints(): DeviceBreakpoint[];
  onChange(listener: (devices: DeviceBreakpoint[]) => void): () => void;
  getSelected(): string;
  setSelected(id: string): boolean;
}

export class DeviceFacade implements DevicesApi {
  constructor(private readonly host: DeviceFacadeHost) {}

  getAll(): DeviceBreakpoint[] {
    return this.host.getAll();
  }

  get(id: string): DeviceBreakpoint | null {
    return this.host.getAll().find((device) => device.id === id) ?? null;
  }

  add(device: DeviceBreakpoint): () => void {
    return this.host.add(device);
  }

  update(id: string, patch: Partial<Omit<DeviceBreakpoint, 'id' | 'builtin'>>): boolean {
    return this.host.update(id, patch);
  }

  remove(id: string): boolean {
    return this.host.remove(id);
  }

  breakpoints(): DeviceBreakpoint[] {
    return this.host.breakpoints();
  }

  /** 当前画布预览档 */
  getSelected(): DeviceBreakpoint | null {
    return this.get(this.host.getSelected());
  }

  setSelected(id: string): boolean {
    return this.host.setSelected(id);
  }

  /** 画布预览宽高（`width / height` 来自当前档位） */
  size(): { width: number; height: number } {
    const device = this.getSelected();
    return { width: device?.width ?? 0, height: device?.height ?? 0 };
  }

  onChange(listener: (devices: DeviceBreakpoint[]) => void): () => void {
    return this.host.onChange(listener);
  }
}
