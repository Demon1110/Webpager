/**
 * 撤销管理器（对应 GrapesJS `UndoManager`）。
 *
 * 只做一层薄封装：历史栈仍由 `EditorApp` 维护（节点 patch / 主题 / 页面快照三种条目），
 * 这层把「能不能撤销、栈有多深、撤销/重做后通知谁」变成公开 API，插件不必摸私有字段。
 *
 * 通知走 `ChangeChannel`：编辑器实例把它接到 `history:changed` 事件上，于是
 * `editor.Undo.onChange(fn)` 与 `editor.on('history:changed', fn)` 是同一批监听器。
 */
import { ChangeChannel } from '../core/changeChannel';
import type { UndoApi, UndoListener, UndoState } from './contracts';

export interface UndoHost {
  canUndo(): boolean;
  canRedo(): boolean;
  depth(): { undo: number; redo: number };
  undo(): void;
  redo(): void;
  clear(): void;
}

export class UndoManager implements UndoApi {
  private readonly channel: ChangeChannel<UndoState>;

  constructor(private readonly host: UndoHost, channel?: ChangeChannel<UndoState>) {
    this.channel = channel ?? new ChangeChannel<UndoState>();
  }

  getState(): UndoState {
    const depth = this.host.depth();
    return { canUndo: this.host.canUndo(), canRedo: this.host.canRedo(), undo: depth.undo, redo: depth.redo };
  }

  undo(): boolean {
    if (!this.host.canUndo()) return false;
    this.host.undo();
    this.notify();
    return true;
  }

  redo(): boolean {
    if (!this.host.canRedo()) return false;
    this.host.redo();
    this.notify();
    return true;
  }

  clear(): void {
    this.host.clear();
    this.notify();
  }

  onChange(listener: UndoListener): () => void {
    return this.channel.subscribe(listener);
  }

  /** 宿主在每次历史栈变化后调用（撤销 / 重做 / 新提交 / 清空） */
  notify(): void {
    this.channel.emit(this.getState());
  }
}
