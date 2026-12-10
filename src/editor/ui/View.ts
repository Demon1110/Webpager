/**
 * 视图基类（视图层，可含 DOM）。
 *
 * 统一生命周期与事件清理，供 app.ts 里搬出的各面板 View 继承：
 *   mount(root) → onMount → render(payload) → onAfterRender → … → dispose → onDispose
 *
 * 设计取舍：
 * - 不强制子类实现 render——纯绑定型视图（如只挂监听的 rail）可以只实现 onMount；
 * - 内建事件委托与 teardown 栈：子类通过 listen() 注册监听，dispose 时自动全部解绑，
 *   杜绝「挂载销毁 N 次后 listener 泄漏」（app.ts 里 71 处 addEventListener 的根因）；
 * - 与现有 CanvasView/HeaderView 等非继承式 View 并存，不强制它们改写；
 *   新搬出的面板 View 才继承本基类。
 */

export type Unlisten = () => void;

export abstract class View<TPayload = void, THost = unknown> {
  private readonly teardowns: Unlisten[] = [];
  private mounted = false;
  private disposed = false;

  constructor(protected readonly host: THost) {}

  /** 挂载到容器；调用 onMount 钩子 */
  mount(root: HTMLElement): this {
    if (this.mounted) return this;
    this.root = root;
    this.mounted = true;
    this.onMount(root);
    return this;
  }

  protected root: HTMLElement | null = null;

  /** 渲染；未挂载时先挂载。payload 缺省时允许子类忽略 */
  render(payload: TPayload): this {
    if (!this.mounted || this.disposed) return this;
    this.onBeforeRender(payload);
    this.onRender(payload);
    this.onAfterRender(payload);
    return this;
  }

  /** 注册监听或任意清理回调，dispose 时逆序执行 */
  protected listen(teardown: Unlisten): Unlisten {
    this.teardowns.push(teardown);
    return teardown;
  }

  /** 清掉本批监听但不销毁视图（重复 bind 前调用，避免旧容器闭包累积） */
  protected clearListeners(): void {
    for (const teardown of [...this.teardowns].reverse()) {
      try {
        teardown();
      } catch {
        // 单个清理失败不阻断
      }
    }
    this.teardowns.length = 0;
  }

  /** 在任意事件目标上挂监听并登记 teardown（比裸 addEventListener 多了自动清理） */
  protected on<K extends keyof HTMLElementEventMap>(
    target: EventTarget,
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void
  ): void {
    const listener = handler as EventListener;
    target.addEventListener(type, listener);
    this.listen(() => target.removeEventListener(type, listener));
  }

  /**
   * 事件委托：在 root 上按选择器捕获，返回解绑函数并登记到 teardown 栈。
   */
  protected delegate<K extends keyof HTMLElementEventMap>(
    type: K,
    selector: string,
    handler: (event: HTMLElementEventMap[K], target: HTMLElement) => void,
    scope: HTMLElement | null = this.root
  ): Unlisten {
    if (!scope) return () => undefined;
    const listener = (event: Event): void => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(selector);
      if (target) handler(event as HTMLElementEventMap[K], target);
    };
    scope.addEventListener(type, listener);
    return this.listen(() => scope.removeEventListener(type, listener));
  }

  /** 销毁：逆序清理所有监听，调用 onDispose；可重复调用 */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.onDispose();
    for (const teardown of [...this.teardowns].reverse()) {
      try {
        teardown();
      } catch {
        // 单个清理失败不阻断其它
      }
    }
    this.teardowns.length = 0;
    this.mounted = false;
    this.root = null;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get teardownCount(): number {
    return this.teardowns.length;
  }

  // ---- 可选 / 必须钩子 ----

  protected onMount(_root: HTMLElement): void {}
  protected abstract onRender(payload: TPayload): void;
  protected onBeforeRender(_payload: TPayload): void {}
  protected onAfterRender(_payload: TPayload): void {}
  protected onDispose(): void {}
}
