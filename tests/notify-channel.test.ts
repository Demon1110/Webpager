/**
 * 通知通道归一：门面的 `onChange` 与编辑器事件是**同一批监听器**。
 *
 * 以前 `Selection` / `Undo` 各自维护 listener 集合，同一件事从两条路广播：
 * 消费者要记两套 API，两者时序也不保证一致。现在 `onChange` 只是
 * `ChangeChannel` 的订阅端，编辑器实例把它接到事件总线上。
 *
 * 这里断言的不是实现细节，而是**可观察等价**：两条路的回调次数与顺序必须完全一致。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('通道测试'), {});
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
});

describe('通知通道归一', () => {
  it('Selection.onChange 与 editor:select 收到同样的通知', () => {
    const app = mount();
    const viaApi: Array<string | null> = [];
    const viaEvent: Array<string | null> = [];

    app.Selection.onChange((id) => viaApi.push(id));
    app.on('editor:select', ({ id }) => viaEvent.push(id));

    const node = app.Nodes.add('div');
    expect(node).not.toBeNull();
    app.Selection.set(node!.id);

    expect(viaApi).toEqual(viaEvent);
    expect(viaApi).toEqual([node!.id]);
  });

  it('选中不变化时不重复广播（两条路都安静）', () => {
    const app = mount();
    const viaApi: Array<string | null> = [];
    const viaEvent: Array<string | null> = [];
    app.Selection.onChange((id) => viaApi.push(id));
    app.on('editor:select', ({ id }) => viaEvent.push(id));

    const node = app.Nodes.add('div');
    app.Selection.set(node!.id);
    app.Selection.set(node!.id);

    expect(viaApi).toHaveLength(1);
    expect(viaEvent).toHaveLength(1);
  });

  it('Undo.onChange 与 history:changed 收到同样的栈深', () => {
    const app = mount();
    const viaApi: number[] = [];
    const viaEvent: number[] = [];

    app.Undo.onChange((state) => viaApi.push(state.undo));
    app.on('history:changed', (state) => viaEvent.push(state.undo));

    app.runCommand('element:insert', 'div');
    app.runCommand('element:insert', 'section');

    expect(viaApi).toEqual(viaEvent);
    expect(viaEvent.length).toBeGreaterThan(0);
    expect(viaEvent.at(-1)).toBe(2);
  });

  it('退订只摘掉自己那一个，另一条路的订阅还在', () => {
    const app = mount();
    const viaApi: Array<string | null> = [];
    const viaEvent: Array<string | null> = [];

    const off = app.Selection.onChange((id) => viaApi.push(id));
    app.on('editor:select', ({ id }) => viaEvent.push(id));

    const first = app.Nodes.add('div');
    app.Selection.set(first!.id);
    off();

    const second = app.Nodes.add('section');
    app.Selection.set(second!.id);

    // 门面回调停了，事件订阅照常
    expect(viaApi).toHaveLength(1);
    expect(viaEvent).toHaveLength(2);
  });
});
