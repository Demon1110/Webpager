/**
 * 方法装饰器（装饰器模式，无 DOM 依赖）。
 *
 * 场景：宿主要给编辑器加「只读保护 / 调用计时 / 审计日志 / 首次调用才初始化」，
 * 这些都不该改业务代码。经典装饰器把 `f` 包成 `g`，这里给出两个不依赖
 * TS 实验性语法（`@decorator` 在 ES 标准里还没落地，Vite 走 esbuild 也不支持）的等价物：
 *
 * 1. `decorate(target, name, decorator)` —— 就地替换**实例**上的一个方法（原型不动），
 *    返回还原函数。适合拿到对象之后再套一层。
 * 2. `composeDecorators(dec1, dec2, …)` —— 把多个装饰器收成一个，顺序 = 书写顺序（外到内）。
 *
 * 示例：
 *
 * ```ts
 * const restore = decorate(editor.Nodes, 'insert', (next, name) => (...args) => {
 *   console.log(name, args);           // 审计
 *   return next(...args);
 * });
 * ```
 */
export type MethodDecorator = (next: (...args: any[]) => any, name: string) => (...args: any[]) => any;

/** 把实例上的方法就地包一层；再包装同一方法会叠加（与 JS 属性遮蔽语义一致） */
export function decorate<T extends object>(target: T, name: keyof T & string, decorator: MethodDecorator): () => void {
  const original = (target as Record<string, unknown>)[name];
  if (typeof original !== 'function') throw new Error(`decorate: ${name} 不是方法`);

  const wrapped = decorator((original as (...args: any[]) => any).bind(target), name);
  (target as Record<string, unknown>)[name] = wrapped;

  return () => {
    // 还原前确认没人又套了一层，避免把别人的装饰器一起摘掉
    if ((target as Record<string, unknown>)[name] === wrapped) {
      (target as Record<string, unknown>)[name] = original;
    }
  };
}

/** 批量装饰；返回一次性还原函数（按逆序还原） */
export function decorateAll<T extends object>(
  target: T,
  names: Array<keyof T & string>,
  decorator: MethodDecorator
): () => void {
  const restores = names.map((name) => decorate(target, name, decorator));
  return () => {
    for (let i = restores.length - 1; i >= 0; i -= 1) restores[i]();
  };
}

/** 组合多个装饰器：`compose(a, b)` 等价于先 `a` 后 `b`（a 在外层） */
export function composeDecorators(...decorators: MethodDecorator[]): MethodDecorator {
  return (next, name) => decorators.reduceRight((acc, decorator) => decorator(acc, name), next);
}

/** 只让第一次调用生效，之后直接返回首次结果（幂等化 `init` / `destroy`） */
export function once<F extends (...args: any[]) => any>(fn: F): F {
  let called = false;
  let result: ReturnType<F>;
  return ((...args: Parameters<F>) => {
    if (!called) {
      called = true;
      result = fn(...args);
    }
    return result;
  }) as F;
}

/** 守卫：`allow()` 为假时走 `onBlocked` 并返回 `undefined`（不抛错，避免一个按钮炸整页） */
export function guarded(
  allow: () => boolean,
  onBlocked?: (name: string, args: unknown[]) => void
): MethodDecorator {
  return (next, name) =>
    (...args: unknown[]) => {
      if (!allow()) {
        onBlocked?.(name, args);
        return undefined;
      }
      return next(...args);
    };
}

/** 计时：把每次调用耗时交给 `sink`（慢调用排查 / 宿主性能面板） */
export function timed(sink: (name: string, ms: number, ok: boolean) => void): MethodDecorator {
  return (next, name) =>
    (...args: unknown[]) => {
      const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        const result = next(...args);
        sink(name, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started, true);
        return result;
      } catch (error) {
        sink(name, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started, false);
        throw error;
      }
    };
}