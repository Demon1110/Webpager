/**
 * 选中管理器（对应 GrapesJS `editor.select / getSelected / selectReset`）。
 *
 * 选中状态原本是 `EditorApp` 的私有字段；这层把读取、设置、清空和变更通知公开，
 * 插件不必再靠点击画布或 `editor:render` 事件去猜当前选了什么。
 */
export type SelectionListener = (nodeId: string | null) => void;

export interface SelectionHost {
  get(): string | null;
  set(nodeId: string | null): boolean;
}

export class SelectionManager {
  private readonly listeners = new Set<SelectionListener>();
  private last: string | null = null;

  constructor(private readonly host: SelectionHost) {
    this.last = host.get();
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
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 画布点击、图层面板等直接改私有字段后由宿主调用，补一次通知 */
  notifyIfChanged(): void {
    const now = this.get();
    if (now === this.last) return;
    this.last = now;
    for (const listener of this.listeners) listener(now);
  }
}
