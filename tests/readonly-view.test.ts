/**
 * 只读视图：类型层 + 运行时双重约束。
 *
 * 类型层用 `@ts-expect-error` 断言——它同时是一句「这行应该编译失败」的声明，
 * 如果哪天 `ReadonlyNodesApi` 漏掉了某个写方法，`tsc` 会反过来报「未使用 expect-error」。
 * 运行时那一层测的是 JS 调用方（没走 TS 的插件、控制台里手敲的代码）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('只读视图'), {});
  apps.push(app);
  return app;
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁
    }
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('editor.view(read)', () => {
  it('写方法在类型上不存在', () => {
    const app = mount();
    const node = app.Nodes.add('div');
    expect(node).not.toBeNull();
    const read = app.view('read');

    // @ts-expect-error 只读视图不能删节点
    read.Nodes.remove(node!.id);
    // @ts-expect-error 只读视图不能改主题
    read.Theme.set('colors.primary', '#ffffff');
    // @ts-expect-error 只读视图不能撤销
    read.Undo.undo();

    // 上面三行在运行时会被 Proxy 挡下，节点仍在
    expect(app.Nodes.get(node!.id)).not.toBeNull();
  });

  it('运行时也挡得住绕过类型的调用，并给出一次警告', () => {
    const app = mount();
    const node = app.Nodes.add('div');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const read = app.view('read');

    const remove = (read.Nodes as unknown as { remove(id: string): boolean }).remove;
    expect(remove.call(read.Nodes, node!.id)).toBeUndefined();
    expect(app.Nodes.get(node!.id)).not.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Nodes.remove'));
  });

  it('查询类方法照常可用', () => {
    const app = mount();
    app.Nodes.add('div');
    app.Nodes.add('section');
    const read = app.view('read');

    expect(read.Nodes.getAll().length).toBeGreaterThanOrEqual(3);
    expect(read.Nodes.getElements().map((node) => node.tag).slice(-2)).toEqual(['div', 'section']);
    expect(read.Undo.getState().canUndo).toBe(true);
    expect(read.Project.getData().pages).toHaveLength(1);
  });

  it('Modal 只留 isOpen：能查不能开', () => {
    const app = mount();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const read = app.view('read');
    expect(read.Modal.isOpen()).toBe(false);

    // @ts-expect-error 只读视图不能开弹窗
    read.Modal.open({ title: '不该出现' });

    expect(read.Modal.isOpen()).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Modal.open'));
  });

  it('不改动主 API：同一个实例上写操作仍然生效', () => {
    const app = mount();
    const read = app.view('read');
    const node = app.Nodes.add('div');
    expect(read.Nodes.get(node!.id)).not.toBeNull();
    expect(app.Nodes.remove(node!.id)).toBe(true);
  });

  it('每次调用返回新的投影，多个视图互不影响', () => {
    const app = mount();
    expect(app.view('read')).not.toBe(app.view('read'));
  });

  it('未知模式直接抛错', () => {
    const app = mount();
    expect(() => app.view('write' as never)).toThrow(TypeError);
  });
});
