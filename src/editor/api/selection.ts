/**
 * 选中管理器（对应 GrapesJS `editor.select / getSelected / selectReset`）。
 *
 * 选中状态原本是 `EditorApp` 的私有字段；这层把读取、设置、清空和变更通知公开，
 * 插件不必再靠点击画布或 `editor:render` 事件去猜当前选了什么。
 *
 * 变化通知**不再自建通道**：`onChange` 转发给 `ChangeChannel`，编辑器实例给它接的是
 * `editor:select` 事件，于是 `editor.Selection.onChange(fn)` 与
 * `editor.on('editor:select', fn)` 背后是同一批监听器、同一个时序。
 */
import { ChangeChannel } from '../core/changeChannel';
import type { SelectionApi, SelectionListener } from './contracts';

export interface SelectionHost {
  get(): string | null;
  set(nodeId: string | null): boolean;
}

export class SelectionManager implements SelectionApi {
  private readonly channel: ChangeChannel<string | null>;

  constructor(private readonly host: SelectionHost, channel?: ChangeChannel<string | null>) {
    this.channel = channel ?? new ChangeChannel<string | null>();
  }

  get(): string | null {
    return this.host.get();
  }

  /** 选中一个节点；id 不存在或为 root 时返回 false */
  set(nodeId: string | null): boolean {
    if (nodeId === null) {
      const changed = this.get() !== null;
      const ok = this.host.set(null);
      if (ok) this.notifyIfChanged();
      return ok || changed;
    }
    const ok = this.host.set(nodeId);
    if (ok) this.notifyIfChanged();
    return ok;
  }

  clear(): boolean {
    if (this.get() === null) return true;
    const ok = this.host.set(null);
    this.notifyIfChanged();
    return ok;
  }

  onChange(listener: SelectionListener): () => void {
    return this.channel.subscribe(listener);
  }

  /**
   * 广播当前选中值。宿主在 `render()` 里调用一次即可——重复调用是安全的，
   * 真正的去重与事件组装在宿主的广播回调里（它才知道 `previous` 和 `tag`）。
   */
  notifyIfChanged(): void {
    this.channel.emit(this.get());
  }
}
