/**
 * 画布 Spot（对应 GrapesJS `canvas/model/CanvasSpot.ts` + `CanvasSpots`）。
 *
 * 画布上那些"跟着元素跑"的东西——选中工具条、更多菜单锚点、将来的间距手柄、拖放指示线——
 * 以前是 `render()` / `resize` / `scroll` 里各写一遍。抽成 Spot 之后统一成：
 *
 * - 每块叠加层是一个 `CanvasSpot`，自己决定可见性与位置；
 * - 任何可能影响几何的事件只调一次 `refresh(reason)`；
 * - 注册表按帧合并（debounce 0ms），一次事件里多次 refresh 只重排一次。
 *
 * 和 GrapesJS 一致的取舍：Spot 不监听事件，由宿主把来源写成 reason 传进来，
 * 于是"为什么重排"在调用点就能看清，也不会漏掉新加的场景。
 */

export type SpotReason =
  /** 选中变了 */
  | 'select'
  /** 窗口尺寸变了 */
  | 'resize'
  /** 画布滚动 */
  | 'scroll'
  /** 元素样式被改（宽度/内边距会移位置） */
  | 'style'
  /** 用户正在输入（预览态） */
  | 'input'
  /** 结构变更 */
  | 'update'
  /** 页面切换 / 画布重绘 */
  | 'frame'
  /** 撤销重做后 */
  | 'history';

/**
 * 把坐标夹进一个矩形（`min` 与 `max` 顺序混乱、或容器比浮层还窄时不会反跳）。
 * 叠加层用它保证自己不越过画布边界。
 */
export function clampInto(value: number, min: number, max: number): number {
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  return Math.min(Math.max(value, low), high);
}

export interface SpotContext<E> {
  editor: E;
  reason: SpotReason;
}

export interface CanvasSpot<E> {
  id: string;
  /** 该叠加层此刻是否该出现（返回 false 时宿主应隐藏它） */
  visible(editor: E): boolean;
  /** 显示并定位；`visible()` 为 true 时调用 */
  update(ctx: SpotContext<E>): void;
  /** 隐藏（选中为空、元素滚出视口…） */
  hide?(): void;
  destroy?(): void;
}

export class CanvasSpotRegistry<E> {
  private spots = new Map<string, CanvasSpot<E>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty: SpotReason | null = null;

  register(id: string, spot: CanvasSpot<E>): () => void {
    this.spots.delete(id);
    this.spots.set(id, { ...spot, id });
    return () => this.unregister(id);
  }

  unregister(id: string): void {
    const spot = this.spots.get(id);
    spot?.destroy?.();
    this.spots.delete(id);
  }

  has(id: string): boolean {
    return this.spots.has(id);
  }

  list(): string[] {
    return [...this.spots.keys()];
  }

  /** 合并刷新：同一帧内多次调用只真正执行一次，reason 取最后一次 */
  refresh(editor: E, reason: SpotReason): void {
    this.dirty = reason;
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const pending = this.dirty ?? reason;
      this.dirty = null;
      this.flush(editor, pending);
    }, 0);
  }

  /** 立即刷新（测试与需要同步定位的场景用） */
  flush(editor: E, reason: SpotReason = 'update'): void {
    for (const spot of this.spots.values()) {
      try {
        if (spot.visible(editor)) spot.update({ editor, reason });
        else spot.hide?.();
      } catch (error) {
        console.warn(`[webpager] Spot ${spot.id} 刷新失败`, error);
      }
    }
  }

  destroy(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.dirty = null;
    for (const spot of this.spots.values()) spot.destroy?.();
    this.spots.clear();
  }
}
