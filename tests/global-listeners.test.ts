/**
 * 全局监听的生命周期：window / 文档级监听必须在 destroy 时摘掉。
 *
 * 回归背景：`window.resize` 以前用匿名闭包直接绑，销毁后仍指向旧实例，
 * 宿主反复挂载 / 卸载编辑器时会把整个实例（含工程数据）钉在内存里。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount(name: string): EditorApp {
  const host = document.createElement('div');
  document.body.append(host);
  const app = new EditorApp(host, createEmptyProject(name), {});
  apps.push(app);
  return app;
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 已销毁
    }
  }
  document.body.innerHTML = '';
});

describe('全局监听', () => {
  it('销毁后 window.resize 不再回调旧实例', () => {
    const app = mount('resize');
    const spy = vi.fn();
    (app as unknown as { spots: { refresh: unknown } }).spots.refresh = spy;
    window.dispatchEvent(new Event('resize'));
    expect(spy).toHaveBeenCalledTimes(1);

    app.destroy();
    window.dispatchEvent(new Event('resize'));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('销毁后键盘事件不再进快捷键注册表', () => {
    const app = mount('keys');
    const spy = vi.fn(() => true);
    app.keymaps.register('probe:key', ['ctrl+shift+k'], spy);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true }));
    expect(spy).toHaveBeenCalledTimes(1);

    app.destroy();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true }));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('销毁后画布滚动不再触发描点刷新', () => {
    const app = mount('scroll');
    const spy = vi.fn();
    (app as unknown as { spots: { refresh: unknown } }).spots.refresh = spy;
    const scroller = (app as unknown as { root: HTMLElement }).root.querySelector<HTMLElement>('.wp-stage-scroll')!;
    scroller.dispatchEvent(new Event('scroll'));
    expect(spy).toHaveBeenCalledTimes(1);

    app.destroy();
    // 节点已随 root.innerHTML 清空，但监听也不该再挂在旧节点上
    scroller.dispatchEvent(new Event('scroll'));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('销毁后重复 resize 不会因容器已释放而抛错', () => {
    const app = mount('after-dispose');
    app.destroy();
    expect(() => {
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }).not.toThrow();
  });
});
