import { describe, expect, it, vi } from 'vitest';
import { Container, ContainerError, createToken } from '../src/editor/core/container';

describe('DI 容器', () => {
  it('singleton 只创建一次，transient 每次新建', () => {
    const c = new Container();
    const single = createToken<{ n: number }>('single');
    const trans = createToken<{ n: number }>('trans');
    let sCount = 0;
    let tCount = 0;
    c.register(single, () => ({ n: ++sCount }), 'singleton');
    c.register(trans, () => ({ n: ++tCount }), 'transient');

    expect(c.resolve(single)).toBe(c.resolve(single));
    expect(c.resolve(single).n).toBe(1);
    expect(c.resolve(trans)).not.toBe(c.resolve(trans));
    expect(c.resolve(trans).n).toBe(3);
  });

  it('工厂能解析其它令牌（依赖链）', () => {
    const c = new Container();
    const a = createToken<{ v: string }>('a');
    const b = createToken<{ v: string }>('b');
    c.register(a, () => ({ v: 'A' }));
    c.register(b, (ct) => ({ v: ct.resolve(a).v + 'B' }));
    expect(c.resolve(b).v).toBe('AB');
  });

  it('循环依赖抛错且给出链路', () => {
    const c = new Container();
    const a = createToken<unknown>('a');
    const b = createToken<unknown>('b');
    c.register(a, (ct) => ct.resolve(b));
    c.register(b, (ct) => ct.resolve(a));
    try {
      c.resolve(a);
      throw new Error('应当抛错');
    } catch (error) {
      expect(error).toBeInstanceOf(ContainerError);
      expect((error as ContainerError).code).toBe('CYCLE');
      expect((error as Error).message).toContain('a → b → a');
    }
  });

  it('未注册令牌抛 UNREGISTERED', () => {
    const c = new Container();
    try {
      c.resolve(createToken('missing'));
      throw new Error('应当抛错');
    } catch (error) {
      expect((error as ContainerError).code).toBe('UNREGISTERED');
    }
  });

  it('override 可注入 fake（供单测）', () => {
    const c = new Container();
    const dep = createToken<{ go(): string }>('dep');
    c.register(dep, () => ({ go: () => 'real' }));
    expect(c.resolve(dep).go()).toBe('real');
    c.override(dep, () => ({ go: () => 'fake' }));
    expect(c.resolve(dep).go()).toBe('fake');
  });

  it('scope 内 singleton 独立，且不影响父容器', () => {
    const c = new Container();
    const dep = createToken<{ n: number }>('dep');
    let n = 0;
    c.register(dep, () => ({ n: ++n }), 'singleton');
    const parent = c.resolve(dep);
    const scope = c.createScope();
    const scoped = scope.resolve(dep);
    expect(scoped).not.toBe(parent);
    expect(scope.resolve(dep)).toBe(scoped);
    expect(c.resolve(dep)).toBe(parent);
  });

  it('dispose 逆序执行清理，且之后不可再解析', () => {
    const c = new Container();
    const order: string[] = [];
    c.onDispose(() => order.push('first'));
    c.onDispose(() => order.push('second'));
    c.dispose();
    expect(order).toEqual(['second', 'first']);
    expect(() => c.resolve(createToken('x'))).toThrow();
  });

  it('多实例容器互不共享状态', () => {
    const t = createToken<{ n: number }>('shared-id');
    const c1 = new Container();
    const c2 = new Container();
    let n = 0;
    for (const c of [c1, c2]) c.register(t, () => ({ n: ++n }));
    const a = c1.resolve(t);
    const b = c2.resolve(t);
    expect(a).not.toBe(b);
    expect(a.n).toBe(1);
    expect(b.n).toBe(2);
  });

  it('重复注册抛错', () => {
    const c = new Container();
    const t = createToken('dup');
    c.register(t, () => 1);
    expect(() => c.register(t, () => 2)).toThrow();
  });

  it('清理回调抛错不影响其它回调', () => {
    const c = new Container();
    const fn = vi.fn();
    c.onDispose(() => {
      throw new Error('boom');
    });
    c.onDispose(fn);
    expect(() => c.dispose()).not.toThrow();
    expect(fn).toHaveBeenCalled();
  });
});
