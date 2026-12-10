/**
 * 画布 / 视口 API（对应 GrapesJS `Canvas`）。
 *
 * 本项目没有缩放、没有独立 iframe，画布就是 `#wp-canvas` 这一层 DOM。
 * 这层暴露：取画布节点、重绘、当前预览设备、切设备、量当前画布尺寸。
 */
import type { CanvasApi, CanvasSize } from './contracts';

export interface CanvasHost {
  frame(): HTMLElement | null;
  device(): string;
  setDevice(id: string): boolean;
  refresh(): void;
  size(): CanvasSize;
}

export class CanvasManager implements CanvasApi {
  constructor(private readonly host: CanvasHost) {}

  getFrame(): HTMLElement | null {
    return this.host.frame();
  }

  /** 画布当前 HTML（编辑态，含选中框等编辑器节点） */
  getHTML(): string {
    return this.host.frame()?.innerHTML ?? '';
  }

  getDevice(): string {
    return this.host.device();
  }

  setDevice(id: string): boolean {
    return this.host.setDevice(id);
  }

  /** 重新渲染画布与覆盖类 */
  refresh(): void {
    this.host.refresh();
  }

  getSize(): CanvasSize {
    return this.host.size();
  }
}
