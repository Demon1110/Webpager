/**
 * `editor.batch(fn)`：合并渲染，不合并历史。
 *
 * 断言口径是「画布重建了几次」（`renderCanvas` 是画布唯一写入口），
 * 因为这就是用户能感知到的那件事：插件连插 10 个块，画面应该只重建一次，而不是闪 10 次。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { RenderBatch } from '../src/editor/core/renderBatch';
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
/**
 * `editor.batch(label, fn)`：合并渲染 **+ 折叠历史**。
 *
 * 与 `batch(fn)` 的差别只在历史：前者整段是**一步**，后者仍是逐步。
 * 折叠不存整树快照，只把事务里的条目串成一条 `compound`。
 */
describe('editor.batch(label, fn) 历史折叠', () => {
  it('三次插入折叠成一步，一次撤销全回退', () => {
    const { app } = mount();
    const before = app.Undo.getState().undo;

    app.batch('插入三块', () => {
      app.runCommand('element:insert', 'div');
      app.runCommand('element:insert', 'section');
      app.runCommand('element:insert', 'p');
    });

    expect(app.Undo.getState().undo).toBe(before + 1);
    expect(app.currentProject().pages[0].root.children).toHaveLength(3);

    app.Undo.undo();
    expect(app.currentProject().pages[0].root.children).toHaveLength(0);
    expect(app.Undo.getState().undo).toBe(before);
  });

  it('跨类型也折得动：节点改动 + 主题改动一次撤销全回退', () => {
    const { app } = mount();
    const themeBefore = app.Theme.getValue('colors.primary');

    app.batch('套用一套改动', () => {
      app.runCommand('element:insert', 'div');
      app.Theme.set('colors.primary', '#123456');
    });

    expect(app.Undo.getState().undo).toBe(1);
    expect(app.Theme.getValue('colors.primary')).toBe('#123456');

    app.Undo.undo();
    expect(app.Theme.getValue('colors.primary')).toBe(themeBefore);
    expect(app.currentProject().pages[0].root.children).toHaveLength(0);
  });

  it('redo 按原顺序重放整段', () => {
    const { app } = mount();
    app.batch('两次插入', () => {
      app.runCommand('element:insert', 'div');
      app.runCommand('element:insert', 'section');
    });
    app.Undo.undo();
    expect(app.currentProject().pages[0].root.children).toHaveLength(0);

    app.Undo.redo();
    const children = app.currentProject().pages[0].root.children ?? [];
    expect(children).toHaveLength(2);
    expect(children.map((node) => (node.kind === 'element' ? node.tag : ''))).toEqual(['div', 'section']);
  });

  it('空事务不占一步', () => {
    const { app } = mount();
    app.batch('什么都没改', () => undefined);
    expect(app.Undo.getState().undo).toBe(0);
  });

  it('嵌套 batch 只折一层，内层 label 被忽略', () => {
    const { app } = mount();
    app.batch('外层', () => {
      app.runCommand('element:insert', 'div');
      app.batch('内层', () => app.runCommand('element:insert', 'section'));
    });

    expect(app.Undo.getState().undo).toBe(1);
    expect(app.currentProject().pages[0].root.children).toHaveLength(2);
    app.Undo.undo();
    expect(app.currentProject().pages[0].root.children).toHaveLength(0);
  });

  it('回调抛错也收口：已做的改动仍是一步可撤销', () => {
    const { app } = mount();
    expect(() =>
      app.batch('半路失败', () => {
        app.runCommand('element:insert', 'div');
        throw new Error('插件写崩了');
      })
    ).toThrow('插件写崩了');

    expect(app.Undo.getState().undo).toBe(1);
    app.Undo.undo();
    expect(app.currentProject().pages[0].root.children).toHaveLength(0);
  });

  it('带 label 仍是只重绘一次', () => {
    const { app } = mount();
    const renders = countCanvasRenders(app);
    app.batch('批量', () => {
      app.runCommand('element:insert', 'div');
      app.runCommand('element:insert', 'section');
    });
    expect(renders()).toBe(1);
  });
});

/** 重绘合并是纯机制，可以脱离编辑器直接测 */
describe('RenderBatch', () => {
  it('只在退到 0 时补一次，且 full 盖过 canvas', () => {
    const calls: string[] = [];
    const batch = new RenderBatch((g) => calls.push(g));

    expect(batch.enter()).toBe(true);
    batch.queue('canvas');
    expect(batch.enter()).toBe(false);
    batch.queue('full');
    batch.leave();
    expect(calls).toEqual([]);
    batch.leave();

    expect(calls).toEqual(['full']);
    expect(batch.active).toBe(false);
  });

  it('没有排队就不重绘', () => {
    const calls: string[] = [];
    const batch = new RenderBatch((g) => calls.push(g));
    batch.enter();
    batch.leave();
    expect(calls).toEqual([]);
  });

  it('多余的 leave 不会把深度打成负数', () => {
    const calls: string[] = [];
    const batch = new RenderBatch((g) => calls.push(g));
    batch.leave();
    batch.enter();
    batch.queue('canvas');
    batch.leave();
    expect(calls).toEqual(['canvas']);
  });
});
