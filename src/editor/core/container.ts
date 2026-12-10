/**
 * 轻量依赖注入容器（核心层，零 DOM / 零第三方依赖）。
 *
 * 为什么自研而不引 Inversify / tsyringe：
 * - 本库承诺零运行时依赖，且要能被任意前端嵌入、按需 tree-shake；
 * - 编辑器只需要「注册令牌 → 解析实例 → 销毁」三件事，不需要装饰器与反射元数据；
 * - 容器必须 per-editor 实例创建（模块级单例会破坏多实例隔离，见 multi-instance.test.ts）。
 *
 * 生命周期：
 * - `singleton`：容器内解析一次后缓存；这是绝大多数 Manager 的形态。
 * - `transient`：每次 resolve 都新建，适合无状态的小工具。
 * - `scoped`：在 createScope() 得到的子容器内单例，父容器不缓存；适合一次导出 / 一次事务。
 *
 * 循环依赖：解析时维护解析栈，A→B→A 立即抛错并给出完整链路，避免栈溢出后难以定位。
 */

export type Lifecycle = 'singleton' | 'transient' | 'scoped';

/** 令牌：用带类型的空接口做 nominal typing，避免字符串令牌撞名 */
export interface Token<T> {
  readonly id: string;
  /** 仅用于类型推导，运行时不存在 */
  readonly __type?: T;
}

export function createToken<T>(id: string): Token<T> {
  return { id };
}

export type Factory<T> = (container: Container) => T;

interface Registration<T = unknown> {
  token: Token<T>;
  factory: Factory<T>;
  lifecycle: Lifecycle;
  instance?: T;
}

export class ContainerError extends Error {
  constructor(message: string, readonly code: 'UNREGISTERED' | 'CYCLE' | 'DISPOSED' | 'DUPLICATE') {
    super(`[container] ${message}`);
    this.name = 'ContainerError';
  }
}

/**
 * 依赖容器。所有 register / resolve 都作用于本实例，绝不共享模块级状态。
 */
export class Container {
  private readonly registrations = new Map<string, Registration>();
  private readonly resolving: string[] = [];
  private readonly disposers: Array<() => void> = [];
  private disposed = false;

  register<T>(token: Token<T>, factory: Factory<T>, lifecycle: Lifecycle = 'singleton'): this {
    if (this.disposed) throw new ContainerError(`已销毁的容器不能注册 ${token.id}`, 'DISPOSED');
    if (this.registrations.has(token.id)) {
      throw new ContainerError(`令牌 ${token.id} 重复注册`, 'DUPLICATE');
    }
    this.registrations.set(token.id, { token, factory, lifecycle });
    return this;
  }

  /** 覆盖已有注册（供测试注入 fake）；未注册时等同 register */
  override<T>(token: Token<T>, factory: Factory<T>, lifecycle: Lifecycle = 'singleton'): this {
    if (this.disposed) throw new ContainerError(`已销毁的容器不能覆盖 ${token.id}`, 'DISPOSED');
    this.registrations.set(token.id, { token, factory, lifecycle });
    return this;
  }

  has(token: Token<unknown>): boolean {
    return this.registrations.has(token.id);
  }

  resolve<T>(token: Token<T>): T {
    if (this.disposed) throw new ContainerError(`已销毁的容器不能解析 ${token.id}`, 'DISPOSED');
    const reg = this.registrations.get(token.id);
    if (!reg) throw new ContainerError(`令牌 ${token.id} 未注册`, 'UNREGISTERED');

    if (reg.lifecycle === 'singleton' && reg.instance !== undefined) return reg.instance as T;

    if (this.resolving.includes(token.id)) {
      const cycle = [...this.resolving.slice(this.resolving.indexOf(token.id)), token.id].join(' → ');
      throw new ContainerError(`检测到循环依赖：${cycle}`, 'CYCLE');
    }

    this.resolving.push(token.id);
    try {
      const instance = reg.factory(this) as T;
      if (reg.lifecycle === 'singleton') reg.instance = instance;
      return instance;
    } finally {
      this.resolving.pop();
    }
  }

  /**
   * 创建子容器：继承父容器的注册，但 singleton 实例在子容器内独立缓存。
   * 用于「一次导出 / 一次事务」这类需要隔离状态的场景。
   */
  createScope(): Container {
    if (this.disposed) throw new ContainerError('已销毁的容器不能创建 scope', 'DISPOSED');
    const child = new Container();
    for (const reg of this.registrations.values()) {
      child.registrations.set(reg.token.id, { ...reg, instance: undefined });
    }
    return child;
  }

  /** 登记一个清理回调，dispose 时按注册逆序执行 */
  onDispose(fn: () => void): this {
    this.disposers.push(fn);
    return this;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const fn of [...this.disposers].reverse()) {
      try {
        fn();
      } catch {
        // 清理失败不阻断后续清理：逐个隔离
      }
    }
    this.disposers.length = 0;
    this.registrations.clear();
    this.resolving.length = 0;
  }
}
