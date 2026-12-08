/**
 * `editor.batch(fn)`：合并渲染，不合并历史。
 *
 * 断言口径是「画布重建了几次」（`renderCanvas` 是画布唯一写入口），
 * 因为这就是用户能感知到的那件事：插件连插 10 个块，画面应该只重建一次，而不是闪 10 次。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('批处理测试'), {});
  apps.push(app);
  return { app, host };
}

/** 数画布重建次数 */
function countCanvasRenders(app: EditorApp) {
  const spy = vi.spyOn(app as never as { renderCanvas: () => void }, 'renderCanvas');
  return () => spy.mock.calls.length;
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
});

describe('editor.batch', () => {
  it('三次插入只重绘一次，但仍是三步可撤销', () => {
    const { app } = mount();
    const renders = countCanvasRenders(app);
    const before = app.Undo.getState().undo;

    app.batch(() => {
      app.runCommand('element:insert', 'div');
      app.runCommand('element:insert', 'section');
      app.runCommand('element:insert', 'p');
    });

    expect(renders()).toBe(1);
    expect(app.currentProject().pages[0].root.children).toHaveLength(3);
    expect(app.Undo.getState().undo).toBe(before + 3);
  });

  it('不 batch 时每次都重绘（对照）', () => {
    const { app } = mount();
    const renders = countCanvasRenders(app);
    app.runCommand('element:insert', 'div');
    const afterFirst = renders();
    app.runCommand('element:insert', 'section');
    expect(afterFirst).toBeGreaterThanOrEqual(1);
    expect(renders()).toBeGreaterThan(afterFirst);
  });

  it('返回值原样透出，嵌套 batch 只在最外层收口', () => {
    const { app } = mount();
    const renders = countCanvasRenders(app);

    const result = app.batch(() => {
      app.runCommand('element:insert', 'div');
      const inner = app.batch(() => {
        app.runCommand('element:insert', 'section');
        return 'inner';
      });
      return `${inner}-outer`;
    });

    expect(result).toBe('inner-outer');
    expect(renders()).toBe(1);
  });

  it('回调抛错也补一次重绘，并把异常继续抛出', () => {
    const { app } = mount();
    const renders = countCanvasRenders(app);

    expect(() =>
      app.batch(() => {
        app.runCommand('element:insert', 'div');
        throw new Error('插件写崩了');
      })
    ).toThrow('插件写崩了');

    expect(renders()).toBe(1);
    expect(app.currentProject().pages[0].root.children).toHaveLength(1);
    // 出错后深度必须归零，否则后续改动就再也不重绘了
    const beforeExtra = renders();
    app.runCommand('element:insert', 'span');
    expect(renders()).toBeGreaterThan(beforeExtra);
  });

  it('批量内的撤销操作也按一次收口', () => {
    const { app } = mount();
    app.runCommand('element:insert', 'div');
    app.runCommand('element:insert', 'section');
    const renders = countCanvasRenders(app);

    app.batch(() => {
      app.Undo.undo();
      app.Undo.undo();
    });

    expect(renders()).toBe(1);
    expect(app.currentProject().pages[0].root.children).toHaveLength(0);
  });
});