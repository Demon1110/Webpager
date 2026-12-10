/**
 * 「任意元素」插件：真挂 EditorApp，验证面板内容、插入走 `element:insert`、
 * 标签校验、只读拦截，以及选中容器时的落点判定。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';
import { panelManager } from '../src/editor/ui/panels';
import { elementsPlugin } from '../src/editor/plugins/elements';

const apps: EditorApp[] = [];

if (typeof URL.createObjectURL !== 'function') {
  URL.createObjectURL = (() => 'blob:test') as unknown as typeof URL.createObjectURL;
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁，忽略
    }
  }
  document.body.innerHTML = '';
  for (const id of panelManager
    .getPanels()
    .filter((panel) => !panel.builtin)
    .map((panel) => panel.id)) {
    panelManager.removePanel(id);
  }
});

async function mount(options: Record<string, unknown> = {}, mode?: 'edit' | 'readonly') {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('任意元素插件测试'), mode ? { mode } : {});
  apps.push(app);
  await app.plugins.activate([elementsPlugin], { elements: options });
  return { app, host };
}

/** 打开面板并取到插件渲染出来的内容区 */
function paneOf(app: EditorApp, host: HTMLElement): HTMLElement {
  app.setActivePanel('elements');
  const pane = host.querySelector<HTMLElement>('[data-panel-custom="elements"]');
  expect(pane).not.toBeNull();
  return pane!;
}

/** 元素节点取标签名，文字节点记 #text */
function tagOf(node: { kind: string; tag?: string }): string {
  return node.kind === 'element' ? (node.tag as string) : '#text';
}

/** 页面根下所有节点的标签名（按顺序） */
function rootTags(app: EditorApp): string[] {
  return app.Nodes.children(app.Nodes.root().id).map(tagOf);
}

describe('任意元素插件', () => {
  it('注册面板与命令，面板里有常用标签和自定义输入', async () => {
    const { app, host } = await mount();
    expect(app.getPanel('elements')).not.toBeNull();
    expect(app.commands.has('elements:insert')).toBe(true);

    const pane = paneOf(app, host);
    const tags = [...pane.querySelectorAll('[data-element]')].map((el) => el.getAttribute('data-element'));
    expect(tags).toContain('div');
    expect(tags).toContain('section');
    expect(pane.querySelector('[data-element-input]')).not.toBeNull();
    expect(pane.querySelector('[data-element-insert]')).not.toBeNull();
  });

  it('点标签按钮插入空节点，并选中它', async () => {
    const { app, host } = await mount();
    const pane = paneOf(app, host);
    pane.querySelector<HTMLElement>('[data-element="section"]')!.click();

    expect(rootTags(app)).toContain('section');
    const inserted = app.Nodes.children(app.Nodes.root().id).find((node) => tagOf(node) === 'section')!;
    expect(app.Selection.get()).toBe(inserted.id);
  });

  it('输入框回车插入并清空；非法标签被拦下', async () => {
    const { app, host } = await mount();
    const pane = paneOf(app, host);
    const input = pane.querySelector<HTMLInputElement>('[data-element-input]')!;

    input.value = 'figure';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(input.value).toBe('');
    expect(rootTags(app)).toContain('figure');

    input.value = '2bad tag';
    pane.querySelector<HTMLElement>('[data-element-insert]')!.click();
    expect(rootTags(app)).toHaveLength(1);
  });

  it('选中容器时插进去；选中装不下子节点的标签时落到根', async () => {
    const { app, host } = await mount();
    const pane = paneOf(app, host);

    pane.querySelector<HTMLElement>('[data-element="div"]')!.click();
    const box = app.Nodes.children(app.Nodes.root().id)[0]!;
    expect(tagOf(box)).toBe('div');

    app.Selection.set(box.id);
    pane.querySelector<HTMLElement>('[data-element="p"]')!.click();
    const inside = app.Nodes.children(box.id).map(tagOf);
    expect(inside).toEqual(['p']);

    // 选中 p（文字标签）再插 div：不能变成 p > div，落到根
    const p = app.Nodes.children(box.id)[0]!;
    app.Selection.set(p.id);
    pane.querySelector<HTMLElement>('[data-element="div"]')!.click();
    expect(app.Nodes.children(p.id)).toHaveLength(0);
    expect(rootTags(app)).toEqual(['div', 'div']);
  });

  it('只读模式下不插入', async () => {
    const { app, host } = await mount({}, 'readonly');
    const pane = paneOf(app, host);
    pane.querySelector<HTMLElement>('[data-element="div"]')!.click();
    expect(rootTags(app)).toHaveLength(0);
  });

  it('命令 elements:insert 走同一条插入路径', async () => {
    const { app } = await mount();
    const outcome = await app.runCommand('elements:insert', { tag: 'ul' });
    expect(outcome.ok).toBe(true);
    expect(rootTags(app)).toContain('ul');
  });
});


