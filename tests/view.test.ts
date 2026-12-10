import { describe, expect, it, vi } from 'vitest';
import { View } from '../src/editor/ui/View';

interface Payload {
  label: string;
}

class TestView extends View<Payload, { prefix: string }> {
  readonly marks: string[] = [];
  constructor(host: { prefix: string }) {
    super(host);
  }
  protected override onMount(): void {
    this.marks.push('mount');
  }
  protected override onBeforeRender(): void {
    this.marks.push('before');
  }
  protected override onRender(payload: Payload): void {
    this.marks.push('render:' + this.host.prefix + payload.label);
    this.delegate('click', '[data-go]', () => this.marks.push('click'));
  }
  protected override onAfterRender(): void {
    this.marks.push('after');
  }
  protected override onDispose(): void {
    this.marks.push('dispose');
  }
  /** 暴露受保护方法给测试 */
  bind(root: HTMLElement): void {
    this.mount(root);
  }
  click(scope: HTMLElement): void {
    scope.querySelector<HTMLElement>('[data-go]')?.click();
  }
}

describe('View 抽象基类', () => {
  it('生命周期顺序正确', () => {
    const host = document.createElement('div');
    const view = new TestView({ prefix: 'P-' });
    view.bind(host);
    view.render({ label: 'A' });
    expect(view.marks).toEqual(['mount', 'before', 'render:P-A', 'after']);
  });

  it('未挂载时 render 不生效', () => {
    const view = new TestView({ prefix: 'P-' });
    view.render({ label: 'A' });
    expect(view.marks).toEqual([]);
  });

  it('事件委托命中子元素并自动清理', () => {
    const host = document.createElement('div');
    host.innerHTML = '<button data-go>Go</button>';
    const view = new TestView({ prefix: '' });
    view.bind(host);
    view.render({ label: 'A' });
    const before = view.teardownCount;
    expect(before).toBeGreaterThan(0);
    view.click(host);
    expect(view.marks).toContain('click');
    view.dispose();
    view.click(host);
    expect(view.marks.filter((m) => m === 'click')).toHaveLength(1);
    expect(view.teardownCount).toBe(0);
  });

  it('dispose 幂等且调用 onDispose', () => {
    const host = document.createElement('div');
    const view = new TestView({ prefix: '' });
    view.bind(host);
    view.render({ label: 'A' });
    view.dispose();
    view.dispose();
    expect(view.marks.filter((m) => m === 'dispose')).toHaveLength(1);
    expect(view.isDisposed).toBe(true);
  });

  it('dispose 后 render 不生效', () => {
    const host = document.createElement('div');
    const view = new TestView({ prefix: '' });
    view.bind(host);
    view.dispose();
    view.render({ label: 'B' });
    expect(view.marks).not.toContain('render:B');
  });

  it('listen 登记的清理回调逆序执行', () => {
    const order: string[] = [];
    class V extends View<void> {
      protected override onRender(): void {}
      add(): void {
        this.listen(() => order.push('first'));
        this.listen(() => order.push('second'));
      }
    }
    const v = new V(undefined);
    v.add();
    v.dispose();
    expect(order).toEqual(['second', 'first']);
  });

  it('单个清理回调抛错不影响其它', () => {
    const fn = vi.fn();
    class V extends View<void> {
      protected override onRender(): void {}
      add(): void {
        this.listen(() => {
          throw new Error('boom');
        });
        this.listen(fn);
      }
    }
    const v = new V(undefined);
    v.add();
    expect(() => v.dispose()).not.toThrow();
    expect(fn).toHaveBeenCalled();
  });

  it('多实例 View 互不共享 teardown', () => {
    const host = document.createElement('div');
    const a = new TestView({ prefix: 'A' });
    const b = new TestView({ prefix: 'B' });
    a.bind(host);
    b.bind(host);
    a.render({ label: '1' });
    b.render({ label: '2' });
    expect(a.teardownCount).toBe(1);
    expect(b.teardownCount).toBe(1);
  });
});
