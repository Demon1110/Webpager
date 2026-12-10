import { describe, expect, it, vi } from 'vitest';
import { mergeReducer, Store, type Middleware } from '../src/editor/core/store';

interface State {
  selectedId: string | null;
  tab: string;
  count: number;
}

const initial: State = { selectedId: null, tab: 'element', count: 0 };

describe('全局状态 store', () => {
  it('dispatch 后状态更新不可变', () => {
    const s = new Store(initial, mergeReducer);
    const before = s.getState();
    s.dispatch({ type: 'patch', payload: { selectedId: 'n1' } });
    expect(s.getState()).toEqual({ selectedId: 'n1', tab: 'element', count: 0 });
    expect(s.getState()).not.toBe(before);
    expect(before.selectedId).toBeNull();
  });

  it('selector 仅在切片变化时通知', () => {
    const s = new Store(initial, mergeReducer);
    const onTab = vi.fn();
    const onSelected = vi.fn();
    s.subscribe((st) => st.tab, onTab);
    s.subscribe((st) => st.selectedId, onSelected);

    s.dispatch({ type: 'patch', payload: { count: 1 } });
    expect(onTab).not.toHaveBeenCalled();
    expect(onSelected).not.toHaveBeenCalled();

    s.dispatch({ type: 'patch', payload: { tab: 'style' } });
    expect(onTab).toHaveBeenCalledTimes(1);
    expect(onSelected).not.toHaveBeenCalled();

    s.dispatch({ type: 'patch', payload: { tab: 'style' } });
    expect(onTab).toHaveBeenCalledTimes(1);
  });

  it('取消订阅后不再通知', () => {
    const s = new Store(initial, mergeReducer);
    const fn = vi.fn();
    const off = s.subscribe((st) => st.count, fn);
    s.dispatch({ type: 'patch', payload: { count: 1 } });
    off();
    s.dispatch({ type: 'patch', payload: { count: 2 } });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('订阅者抛错不影响其它订阅者', () => {
    const s = new Store(initial, mergeReducer);
    const good = vi.fn();
    s.subscribe((st) => st.count, () => {
      throw new Error('boom');
    });
    s.subscribe((st) => st.count, good);
    expect(() => s.dispatch({ type: 'patch', payload: { count: 1 } })).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('middleware 链按顺序执行并可改写 action', () => {
    const calls: string[] = [];
    const mwA: Middleware<State> = (_api, next) => (action) => {
      calls.push('A-before');
      const r = next({ ...action, payload: { count: 10 } });
      calls.push('A-after');
      return r;
    };
    const mwB: Middleware<State> = (_api, next) => (action) => {
      calls.push('B-before');
      const r = next(action);
      calls.push('B-after');
      return r;
    };
    const s = new Store(initial, mergeReducer, [mwA, mwB]);
    s.dispatch({ type: 'patch' });
    expect(calls).toEqual(['A-before', 'B-before', 'B-after', 'A-after']);
    expect(s.getState().count).toBe(10);
  });

  it('middleware 可做副作用（persist 模拟）', () => {
    const persisted: State[] = [];
    const persist: Middleware<State> =
      (api, next) => (action) => {
        const r = next(action);
        persisted.push(api.getState());
        return r;
      };
    const s = new Store(initial, mergeReducer, [persist]);
    s.dispatch({ type: 'patch', payload: { tab: 'style' } });
    expect(persisted).toHaveLength(1);
    expect(persisted[0].tab).toBe('style');
  });

  it('replace 动作整体替换状态', () => {
    const s = new Store(initial, mergeReducer);
    s.dispatch({ type: 'replace', payload: { selectedId: 'x', tab: 'css', count: 9 } });
    expect(s.getState()).toEqual({ selectedId: 'x', tab: 'css', count: 9 });
  });

  it('多实例 store 互不共享', () => {
    const a = new Store(initial, mergeReducer);
    const b = new Store(initial, mergeReducer);
    a.dispatch({ type: 'patch', payload: { count: 1 } });
    expect(b.getState().count).toBe(0);
  });

  it('listener 内再次 dispatch 不会递归通知（防抖闸）', () => {
    const s = new Store(initial, mergeReducer);
    const fn = vi.fn();
    s.subscribe((st) => st.count, () => {
      fn();
      if (s.getState().count < 3) s.dispatch({ type: 'patch', payload: { count: s.getState().count + 1 } });
    });
    s.dispatch({ type: 'patch', payload: { count: 1 } });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
