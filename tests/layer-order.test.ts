/**
 * 共享排序端口（`ui/layerOrder.ts`）：app 的快捷键 / 悬浮菜单与图层插件都走这一份。
 *
 * 这里直接对着 EditorApp 的公开面验：位置解析（children / slot）、同级数量、
 * 能不能收子节点、上移下移的边界与「同父下移 −1」口径。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';
import type { ElementNode } from '../src/editor/model/types';
import { createLayerOrderPort, locationOf } from '../src/editor/ui/layerOrder';
import { nudgeLayer } from '../src/editor/ui/layerDrag';

const apps: EditorApp[] = [];

function mount(): EditorApp {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('排序端口测试'), {});
  apps.push(app);
  return app;
}

const idsOf = (app: EditorApp, parentId: string): string[] =>
  app.Nodes.children(parentId).map((node) => node.id);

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

describe('createLayerOrderPort', () => {
  it('位置解析：根返回 null，children 与插槽都能定位', () => {
    const app = mount();
    const box = app.Nodes.add('div')!;
    const title = app.Nodes.add('h2', box.id)!;
    // 插槽内容不在 children 里：自己造一个，确认端口会去 slots 里找
    const span = app.Nodes.create({ kind: 'element', tag: 'span' }) as ElementNode;
    app.Nodes.update(box.id, { slots: { content: [span] } });

    expect(locationOf(app, app.Nodes.root().id)).toBeNull();
    expect(locationOf(app, title.id)).toEqual({ parentId: box.id, index: 0 });
    expect(locationOf(app, span.id)).toEqual({ parentId: box.id, slot: 'content', index: 0 });
  });

  it('siblingCount 按所在列表算，isDroppable 看组件类型（根恒真）', () => {
    const app = mount();
    const a = app.Nodes.add('div')!;
    const b = app.Nodes.add('div')!;
    const p = app.Nodes.add('p')!;
    const port = createLayerOrderPort(app);

    expect(port.siblingCount(a.id)).toBe(3);
    expect(port.isDroppable(app.Nodes.root().id)).toBe(true);
    expect(port.isDroppable(a.id)).toBe(true);
    expect(port.isDroppable(p.id)).toBe(false);
    expect(idsOf(app, app.Nodes.root().id)).toEqual([a.id, b.id, p.id]);
  });

  it('上移下移：换位正确，到头不动也不产生空提交', () => {
    const app = mount();
    const a = app.Nodes.add('section')!;
    const b = app.Nodes.add('section')!;
    const port = createLayerOrderPort(app);

    nudgeLayer(port, a.id, 1);
    expect(idsOf(app, app.Nodes.root().id)).toEqual([b.id, a.id]);

    // 已经在末位：撤销栈不动
    const depth = app.Undo.getState().undo;
    nudgeLayer(port, a.id, 1);
    expect(app.Undo.getState().undo).toBe(depth);

    nudgeLayer(port, a.id, -1);
    expect(idsOf(app, app.Nodes.root().id)).toEqual([a.id, b.id]);
  });

  it('插槽里的节点也能上移下移（列表换成 slot）', () => {
    const app = mount();
    const box = app.Nodes.add('div')!;
    const one = app.Nodes.create({ kind: 'element', tag: 'span' }) as ElementNode;
    const two = app.Nodes.create({ kind: 'element', tag: 'span' }) as ElementNode;
    app.Nodes.update(box.id, { slots: { content: [one, two] } });

    nudgeLayer(createLayerOrderPort(app), one.id, 1);
    const slots = (app.Nodes.get(box.id) as ElementNode).slots?.content ?? [];
    expect(slots.map((node) => node.id)).toEqual([two.id, one.id]);
  });
});