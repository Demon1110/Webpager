/**
 * 编辑器状态容器（核心层，零 DOM / 零第三方依赖）。
 *
 * 为什么自研：
 * - 零运行时依赖承诺 + 多实例隔离（Redux/Zustand 的模块级 store 会串实例）；
 * - 编辑器需要的是「细粒度订阅 + 中间件链」，不需要时间旅行调试器；
 * - app.ts 里散落的 UI 状态字段（selectedId / inspectorTab / viewportId…）需要一个单一归宿。
 *
 * 约定：
 * - 状态树是不可变的：每次 dispatch 产生新对象，selector 靠引用比较决定是否通知。
 * - selector 订阅只在「选中切片引用变化」时触发，避免全量重绘。
 * - middleware 在 reducer 之后、通知之前执行，可做 persist / broadcast / effects / coalesce。
 */

export interface Action<T = string> {
  type: T;
  payload?: unknown;
}

export type Reducer<S> = (state: S, action: Action) => S;
export type Selector<S, R> = (state: S) => R;
export type Listener = () => void;
export type Middleware<S> = (api: StoreApi<S>, next: (action: Action) => S) => (action: Action) => S;

export interface StoreApi<S> {
  getState(): S;
  dispatch(action: Action): S;
}

interface Subscription<S> {
  selector: Selector<S, unknown>;
  listener: Listener;
  last: unknown;
  equals: (a: unknown, b: unknown) => boolean;
}

export class Store<S> {
  private state: S;
  private readonly reducer: Reducer<S>;
  private readonly subscriptions = new Set<Subscription<S>>();
  private readonly middlewareChain: (action: Action) => S;
  private notifying = false;

  constructor(initial: S, reducer: Reducer<S>, middlewares: Middleware<S>[] = []) {
    this.state = initial;
    this.reducer = reducer;
    const base = (action: Action): S => {
      const next = this.reducer(this.state, action);
      this.state = next;
      return next;
    };
    this.middlewareChain = middlewares.reduceRight(
      (next, mw) => mw({ getState: () => this.state, dispatch: (a) => this.dispatch(a) }, next),
      base
    );
  }

  getState(): S {
    return this.state;
  }

  dispatch(action: Action): S {
    this.state = this.middlewareChain(action);
    this.notify();
    return this.state;
  }

  /** 订阅切片；仅在 selector 结果引用变化时回调。返回取消订阅函数 */
  subscribe<R>(selector: Selector<S, R>, listener: Listener, equals: (a: R, b: R) => boolean = Object.is): () => void {
    const sub: Subscription<S> = {
      selector: selector as Selector<S, unknown>,
      listener,
      last: selector(this.state),
      equals: equals as (a: unknown, b: unknown) => boolean
    };
    this.subscriptions.add(sub);
    return () => {
      this.subscriptions.delete(sub);
    };
  }

  /** 订阅整个状态树（引用变化即回调） */
  subscribeAll(listener: Listener): () => void {
    return this.subscribe((s) => s, listener);
  }

  private notify(): void {
    if (this.notifying) return;
    this.notifying = true;
    try {
      // 快照遍历：listener 里取消订阅不影响本轮
      for (const sub of [...this.subscriptions]) {
        const next = sub.selector(this.state);
        if (sub.equals(next, sub.last)) continue;
        sub.last = next;
        try {
          sub.listener();
        } catch {
          // 单个订阅者抛错不影响其它订阅者
        }
      }
    } finally {
      this.notifying = false;
    }
  }

  get listenerCount(): number {
    return this.subscriptions.size;
  }
}

/** 常用的浅合并 reducer：action.payload 是 Partial<S> */
export function mergeReducer<S extends object>(state: S, action: Action): S {
  if (action.type === 'replace') return action.payload as S;
  if (!action.payload || typeof action.payload !== 'object') return state;
  return { ...state, ...(action.payload as Partial<S>) };
}
