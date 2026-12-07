/**
 * 编辑器事件总线（核心层，无 DOM 依赖）。
 *
 * 设计参照 GrapesJS 的 `EditorModel` 事件模型，但只保留必要能力：
 * - `on` 返回取消订阅函数，插件可以不记 handler 引用就完成清理
 * - `once` / `off` / `onAny`（给日志、调试面板、遥测用）
 * - handler 抛错一律隔离：交给 `onError`，绝不让一个插件把整个编辑器带崩
 */
export type EventMap = Record<string, unknown[]>;

export type EventHandler<P extends unknown[]> = (...args: P) => void;

export interface EventErrorInfo {
  event: string;
  error: Error;
}

type AnyHandler = (...args: unknown[]) => void;

export class EventBus<M extends EventMap = EventMap> {
  private readonly handlers = new Map<string, Set<AnyHandler>>();
  private readonly anyHandlers = new Set<(event: string, args: unknown[]) => void>();
  private readonly errorHandlers = new Set<(info: EventErrorInfo) => void>();

  /** 订阅事件，返回取消订阅函数 */
  on<K extends keyof M & string>(event: K, handler: EventHandler<M[K]>): () => void {
    const set = this.handlers.get(event) ?? new Set<AnyHandler>();
    set.add(handler as AnyHandler);
    this.handlers.set(event, set);
    return () => this.off(event, handler);
  }

  once<K extends keyof M & string>(event: K, handler: EventHandler<M[K]>): () => void {
    let dispose: () => void = () => undefined;
    const wrapped: EventHandler<M[K]> = (...args) => {
      dispose();
      handler(...args);
    };
    dispose = this.on(event, wrapped);
    return dispose;
  }

  off<K extends keyof M & string>(event: K, handler: EventHandler<M[K]>): void {
    const set = this.handlers.get(event);
    if (!set) return;
    set.delete(handler as AnyHandler);
    if (set.size === 0) this.handlers.delete(event);
  }

  /** 监听所有事件（日志 / 调试 / 遥测），返回取消订阅函数 */
  onAny(handler: (event: string, args: unknown[]) => void): () => void {
    this.anyHandlers.add(handler);
    return () => {
      this.anyHandlers.delete(handler);
    };
  }

  /** 监听隔离后的 handler 异常，返回取消订阅函数 */
  onError(handler: (info: EventErrorInfo) => void): () => void {
    this.errorHandlers.add(handler);
    return () => {
      this.errorHandlers.delete(handler);
    };
  }

  emit<K extends keyof M & string>(event: K, ...args: M[K]): void {
    const set = this.handlers.get(event);
    if (set) {
      for (const handler of [...set]) {
        try {
          handler(...args);
        } catch (error) {
          this.reportError(event, error);
        }
      }
    }
    for (const handler of [...this.anyHandlers]) {
      try {
        handler(event, args);
      } catch (error) {
        this.reportError(event, error);
      }
    }
  }

  /** 已注册的监听数量（测试与调试用） */
  count(event?: keyof M & string): number {
    if (event === undefined) {
      let total = this.anyHandlers.size;
      for (const set of this.handlers.values()) total += set.size;
      return total;
    }
    return this.handlers.get(event)?.size ?? 0;
  }

  clear(): void {
    this.handlers.clear();
    this.anyHandlers.clear();
    this.errorHandlers.clear();
  }

  private reportError(event: string, error: unknown): void {
    const info: EventErrorInfo = { event, error: error instanceof Error ? error : new Error(String(error)) };
    if (this.errorHandlers.size === 0) {
      console.error(`[webpager] 事件 ${event} 的处理器抛错：`, info.error);
      return;
    }
    for (const handler of [...this.errorHandlers]) {
      try {
        handler(info);
      } catch (nested) {
        console.error('[webpager] 错误处理器自身抛错：', nested);
      }
    }
  }
}
