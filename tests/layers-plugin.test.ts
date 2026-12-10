/**
 * 图层插件：检查器「图层」页签（图层树从内置左栏面板搬成插件后的行为契约）。
 *
 * 覆盖：只在这里出现、点选走 Selection、上移下移写模型、折叠是插件自己的状态、
 * 以及它依赖的两个公开口 `moveNodeTo` / `canContain` 的语义。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';
import { layersPlugin, type LayersPluginOptions } from '../src/editor/plugins/layers';

const apps: EditorApp[] = [];

function mount(options: LayersPluginOptions = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('图层插件测试'), {});
  apps.push(app);
  // 插件激活是同步注册插槽，测试里直接 await 一次即可
  return app.plugins.activate([layersPlugin], { layers: { ...options } }).then(() => ({ app, host }));
}

function tagOf(node: { kind: string; tag?: string }): string {
  return node.kind === 'element' ? (node.tag as string) : '#text';
}

function rootTags(app: EditorApp): string[] {
  return app.Nodes.children(app.Nodes.root().id).map(tagOf);
}

/** 点页签（等价于用户点，顺便把 tab 标成手动，避免选中变化被弹回「元素设置」） */
async function openTab(host: HTMLElement): Promise<HTMLElement> {
  const button = host.querySelector<HTMLElement>('[data-insp-tab="plugin:layers"]')!;
  expect(button).not.toBeNull();
  button.click();
  const body = host.querySelector<HTMLElement>('#wp-insp-plugin-body');
  expect(body).not.toBeNull();
  return body!;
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

describe('图层插件', () => {
  it('只注册在检查器页签，且空选中也能打开', async () => {
    const { app, host } = await mount();
    expect(app.Selection.get()).toBeNull();
    const body = await openTab(host);
    expect(body.querySelector('[data-layer-tree]')).not.toBeNull();
    // 左栏页面面板不再有图层树
    app.setActivePanel('pages');
    expect(host.querySelectorAll('[data-layer-tree]')).toHaveLength(1);
  });

  it('点一行选中画布节点，点根行取消选中', async () => {
    const { app, host } = await mount();
    const section = app.Nodes.add('section')!;
    const heading = app.Nodes.add('h2', section.id)!;
    const body = await openTab(host);

    body.querySelector<HTMLElement>(`[data-layer-select="${heading.id}"]`)!.click();
    expect(app.Selection.get()).toBe(heading.id);
    expect(host.querySelector(`[data-layer-row="${heading.id}"].is-selected`)).not.toBeNull();

    host.querySelector<HTMLElement>('[data-layer-root]')!.click();
    expect(app.Selection.get()).toBeNull();
  });

  it('上移 / 下移只出现在选中行，点一次换位、到尾不动', async () => {
    const { app, host } = await mount();
    const a = app.Nodes.add('section')!;
    const b = app.Nodes.add('section')!;
    const c = app.Nodes.add('section')!;
    await openTab(host);

    app.Selection.set(a.id);
    expect(host.querySelectorAll('[data-layer-grip]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-layer-nudge]')).toHaveLength(2);

    host.querySelector<HTMLElement>('[data-layer-nudge][data-nudge-dir="down"]')!.click();
    expect(app.Nodes.children(app.Nodes.root().id).map((node) => node.id)).toEqual([b.id, a.id, c.id]);
    host.querySelector<HTMLElement>('[data-layer-nudge][data-nudge-dir="down"]')!.click();
    expect(app.Nodes.children(app.Nodes.root().id).map((node) => node.id)).toEqual([b.id, c.id, a.id]);
    // 已经到末位：再点不动，也不产生空提交
    const depth = app.Undo.getState().undo;
    host.querySelector<HTMLElement>('[data-layer-nudge][data-nudge-dir="down"]')!.click();
    expect(app.Undo.getState().undo).toBe(depth);
  });

  it('折叠状态归插件自己：折叠后不渲染子树，展开回来还在', async () => {
    const { app, host } = await mount();
    const section = app.Nodes.add('section')!;
    const heading = app.Nodes.add('h2', section.id)!;
    await openTab(host);
    expect(host.querySelector(`[data-layer-select="${heading.id}"]`)).not.toBeNull();

    host.querySelector<HTMLElement>(`[data-layer-toggle="${section.id}"]`)!.click();
    expect(host.querySelector(`[data-layer-select="${heading.id}"]`)).toBeNull();
    host.querySelector<HTMLElement>(`[data-layer-toggle="${section.id}"]`)!.click();
    expect(host.querySelector(`[data-layer-select="${heading.id}"]`)).not.toBeNull();
  });

  it('空画布给提示，插入内容后换成图层行', async () => {
    const { app, host } = await mount();
    const body = await openTab(host);
    expect(body.querySelector('.wp-layer-empty')).not.toBeNull();
    app.Nodes.add('section');
    expect(host.querySelector('.wp-layer-empty')).toBeNull();
    expect(rootTags(app)).toEqual(['section']);
  });

  it('公开口：canContain 看组件类型，moveNodeTo 与画布拖拽同一套下标', async () => {
    const { app } = await mount();
    const section = app.Nodes.add('section')!;
    const p = app.Nodes.add('p')!;
    expect(app.canContain(app.Nodes.root().id)).toBe(true);
    expect(app.canContain(section.id)).toBe(true);
    expect(app.canContain(p.id)).toBe(false);

    const rootPath = [app.Nodes.root().id];
    app.moveNodeTo(p.id, { parentPath: rootPath, index: 0 });
    expect(app.Nodes.children(app.Nodes.root().id).map((node) => node.id)).toEqual([p.id, section.id]);

    // 落回原位（原位之前 / 原位之后）不算改动，撤销栈不动
    const depth = app.Undo.getState().undo;
    app.moveNodeTo(p.id, { parentPath: rootPath, index: 1 });
    expect(app.Undo.getState().undo).toBe(depth);
  });
});