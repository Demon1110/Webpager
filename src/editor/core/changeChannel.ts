/**
 * 变化广播通道：API 门面的 `onChange` 与宿主事件总线之间的唯一接线点。
 *
 * 背景：`Selection` / `Undo` 以前各自维护一份 `listener` 集合，同一件事同时从
 * 「门面回调」和「`editor.on(...)` 事件」两条路广播出去。消费者要记两套，顺序也没保证。
 *
 * 现在门面不再自己攒监听器，而是把 `subscribe` 委托给总线；没有总线时（单测里直接
 * `new SelectionManager(host)`）退回本地集合，行为不变。
 */
export class ChangeChannel<T> {
  private readonly local = new Set<(value: T) => void>();

  /**
   * @param bus 总线适配器。两个都可选：只做订阅的域（如 Selection，变化由 `render()` 广播）
   *            不必给 `emit`；只做广播的域不必给 `subscribe`。
   */
  constructor(
    private readonly bus?: {
      emit?(value: T): void;
      subscribe?(listener: (value: T) => void): () => void;
    }
  ) {}

  /** 广播一次变化。总线在场时走总线，否则通知本地集合 */
  emit(value: T): void {
    this.bus?.emit?.(value);
    for (const listener of this.local) listener(value);
  }

  /** 订阅变化；总线在场时由总线负责（这样 `onChange` 与 `on('…')` 是同一批监听器） */
  subscribe(listener: (value: T) => void): () => void {
    if (this.bus?.subscribe) return this.bus.subscribe(listener);
    this.local.add(listener);
    return () => {
      this.local.delete(listener);
    };
  }
}
