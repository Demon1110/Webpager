/**
 * 组件类型（Components.addType）烟测：识别 / 默认属性 / 序列化 / 能力开关 / 生命周期。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { expandFragment, htmlToNodes } from '../src/editor/fragments/expand';
import { componentTypes } from '../src/editor/model/components';
import { createElementNode, createEmptyProject } from '../src/editor/model/project';
import type { ElementNode } from '../src/editor/model/types';
import { renderNode } from '../src/editor/render/renderNode';

const apps: EditorApp[] = [];
const registered: string[] = [];

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('组件类型烟测'), {});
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
  for (const id of registered.splice(0)) componentTypes.unregister(id);
});

const findTyped = (node: ElementNode, type: string): ElementNode | null => {
  if (node.componentType === type) return node;
  for (const child of node.children ?? []) {
    if (child.kind !== 'element') continue;
    const hit = findTyped(child, type);
    if (hit) return hit;
  }
  for (const list of Object.values(node.slots ?? {})) {
    for (const child of list) {
      if (child.kind !== 'element') continue;
      const hit = findTyped(child, type);
      if (hit) return hit;
    }
  }
  return null;
};

describe('组件类型注册表', () => {
  it('内置类型按属性标记识别，补默认可重复调用', () => {
    const node = createElementNode('div', { attrs: { 'data-wp-carousel': '' }, children: [] });
    expect(componentTypes.resolve(node)?.id).toBe('carousel');
    expect(componentTypes.recognize(node)).toBe(1);
    expect(componentTypes.recognize(node)).toBe(1);
    expect(node.componentType).toBe('carousel');
    expect(componentTypes.resolve(node)?.label).toBe('轮播');
  });

  it('插件类型可注册：isComponent 识别、serialize 写回、能力开关生效', () => {
    expect(
      componentTypes.register({
        id: 'test-badge',
        label: '徽标',
        isComponent: (node) => node.attrs['data-badge'] === 'yes',
        defaults: { attrs: { 'data-badge': 'yes' } },
        capabilities: { copyable: false, removable: false },
        serialize: () => ({ 'data-badge': 'yes' })
      })
    ).toBe(true);
    registered.push('test-badge');
    const node = createElementNode('span', { attrs: { 'data-badge': 'yes' }, children: [] });
    componentTypes.recognize(node);
    expect(node.componentType).toBe('test-badge');
    expect(node.attrs['data-badge']).toBe('yes');
    expect(componentTypes.can(node, 'copyable')).toBe(false);
    expect(componentTypes.can(node, 'removable')).toBe(false);
    expect(componentTypes.can(node, 'draggable')).toBe(true);
    // 序列化：属性被清掉后导出仍写回标记
    node.attrs = {};
    const ctx = { mode: 'export' as const, nav: [], assets: {}, overrides: new Map() };
    expect(renderNode(node, ctx)).toContain('data-badge="yes"');
  });

  it('标记属性不会被展开解析剥掉（粘贴 / 片段展开后可认回类型）', () => {
    const root = expandFragment({
      id: 'tmp-carousel',
      templateHtml: '<section><div data-wp-carousel class="relative">第一屏</div></section>'
    });
    expect(root).not.toBeNull();
    const typed = findTyped(root!, 'carousel');
    expect(typed).not.toBeNull();
    expect(typed!.attrs['data-wp-carousel']).toBe('');
  });

  it('生命周期钩子异常被隔离，其余节点照常处理', () => {
    const boom = vi.fn(() => {
      throw new Error('hook boom');
    });
    componentTypes.register({ id: 'tmp-hook', marker: { attr: 'data-tmp-hook' }, onInsert: boom });
    registered.push('tmp-hook');
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const node = createElementNode('div', { attrs: { 'data-tmp-hook': '' }, children: [] });
    expect(() => componentTypes.runHook(node, 'insert', {})).not.toThrow();
    expect(boom).toHaveBeenCalled();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('编辑器集成', () => {
  it('插入轮播片段后识别类型并广播 node-inserted', () => {
    const app = mount();
    const inserted = vi.fn();
    app.on('editor:node-inserted', inserted);
    expect(app.runCommand('fragment:insert', 'carousel').ok).toBe(true);
    const page = app.currentProject().pages[0];
    expect(findTyped(page.root, 'carousel')).not.toBeNull();
    const typedArgs = inserted.mock.calls
      .map((call) => call[0] as { componentType: string | null })
      .filter((payload) => payload.componentType === 'carousel');
    expect(typedArgs.length).toBeGreaterThan(0);
  });

  it('未注册节点不能拖拽、不能被拖入；注册块两者都可', () => {
    const unknown = createElementNode('custom-widget', { children: [] });
    expect(componentTypes.resolve(unknown)).toBeNull();
    expect(componentTypes.can(unknown, 'draggable')).toBe(false);
    expect(componentTypes.can(unknown, 'droppable')).toBe(false);

    const block = createElementNode('section', { children: [] });
    block.componentType = 'basic-section';
    expect(componentTypes.can(block, 'draggable')).toBe(true);
    expect(componentTypes.can(block, 'droppable')).toBe(true);

    const heading = createElementNode('h2', { children: [] });
    heading.componentType = 'basic-heading';
    expect(componentTypes.can(heading, 'draggable')).toBe(true);
    expect(componentTypes.can(heading, 'droppable')).toBe(false);
  });

  it('component:insert 命令把默认块展开成普通节点树', () => {
    const app = mount();
    expect(app.runCommand('component:insert', 'basic-2-columns').ok).toBe(true);
    const page = app.currentProject().pages[0];
    const typed = findTyped(page.root, 'basic-2-columns');
    expect(typed).not.toBeNull();
    expect(typed!.fragment).toBeNull();
    expect(typed!.componentType).toBe('basic-2-columns');
    // 栅格 + 两个栏容器都打上了通用组件类型
    expect(findTyped(typed!, 'container')).not.toBeNull();
  });

  it('顶栏清空按钮删掉当前页全部内容，并可撤销恢复', () => {
    const app = mount();
    app.runCommand('component:insert', 'basic-2-columns');
    const page = app.currentProject().pages[0];
    expect(page.root.children?.length).toBeGreaterThan(0);
    const button = document.querySelector<HTMLButtonElement>('#wp-clear-page');
    expect(button).not.toBeNull();
    button!.click();
    // 危险操作先出确认浮层，点「清空」才真正执行
    expect(app.currentProject().pages[0].root.children?.length).toBeGreaterThan(0);
    document.querySelector<HTMLButtonElement>('#wp-clear-ok')!.click();
    expect(app.currentProject().pages[0].root.children).toEqual([]);
    expect(app.Undo.undo()).toBe(true);
    expect(app.currentProject().pages[0].root.children?.length).toBeGreaterThan(0);
  });

  it('悬浮工具条：上移/下移在外层，父级图标与上下移不重复', () => {
    const app = mount();
    (app as unknown as { floatBarView(): { ensure(): HTMLElement } }).floatBarView().ensure();
    const first = app.Nodes.add('section')!;
    const second = app.Nodes.add('section')!;
    app.Selection.set(first.id);

    const actions = [...document.querySelectorAll<HTMLElement>('.wp-float-bar [data-float-action]')].map(
      (button) => button.dataset.floatAction
    );
    expect(actions.slice(0, 2)).toEqual(['up', 'down']);
    expect(actions).toContain('select-parent');
    expect(actions).toContain('duplicate');
    expect(actions).toContain('delete');
    // 父级按钮用树形图标，不再和上移箭头撞脸
    const parentBtn = document.querySelector<HTMLElement>('[data-float-action="select-parent"]')!;
    expect(parentBtn.querySelectorAll('svg')).toHaveLength(1);
    expect(parentBtn.textContent?.trim()).toBe('');

    const ids = () => app.currentProject().pages[0].root.children?.map((node) => node.id);
    document.querySelector<HTMLButtonElement>('[data-float-action="down"]')!.click();
    expect(ids()).toEqual([second.id, first.id]);
    document.querySelector<HTMLButtonElement>('[data-float-action="up"]')!.click();
    expect(ids()).toEqual([first.id, second.id]);

    // 菜单里不再重复出现上下移 / 选中父级
    document.querySelector<HTMLElement>('[data-float-action="more"]')!.click();
    expect(document.querySelector('[data-menu-action="up"]')).toBeNull();
    expect(document.querySelector('[data-menu-action="down"]')).toBeNull();
    expect(document.querySelector('[data-menu-action="select-parent"]')).toBeNull();
  });

  it('组件能力关闭后，删除与复制被拦下', () => {
    const app = mount();
    componentTypes.register(
      { id: 'tmp-locked', marker: { attr: 'data-tmp-locked' }, capabilities: { removable: false, copyable: false } },
      { override: true }
    );
    registered.push('tmp-locked');
    // 用当前页（私有方法在测试里可取）插入一个元素，再把它挂到锁定类型上
    app.runCommand('element:insert', 'div');
    const page = (app as unknown as { page(): { root: ElementNode } }).page();
    const node = (page.root.children ?? []).at(-1) as ElementNode | undefined;
    expect(node).toBeDefined();
    node!.attrs['data-tmp-locked'] = '';
    node!.componentType = 'tmp-locked';
    const id = node!.id;
    expect(app.runCommand('node:delete', id).ok).toBe(true);
    expect((page.root.children ?? []).some((child) => child.id === id)).toBe(true);
    expect(app.runCommand('node:duplicate', id).ok).toBe(true);
    expect((page.root.children ?? []).filter((child) => child.id === id)).toHaveLength(1);
    app.runCommand('element:insert', 'div');
  });

  it('导出 HTML 保留组件标记，回读后能继续识别', () => {
    const app = mount();
    app.runCommand('fragment:insert', 'carousel');
    const page = app.currentProject().pages[0];
    const typed = findTyped(page.root, 'carousel');
    expect(typed).not.toBeNull();
    const html = renderNode(page.root, { mode: 'export', nav: [], assets: {}, overrides: new Map() });
    expect(html).toContain('data-wp-carousel');
    const nodes = htmlToNodes(html);
    expect(nodes.length).toBeGreaterThan(0);
    for (const node of nodes) if (node.kind === 'element') componentTypes.recognize(node);
    const back = nodes.find((node) => node.kind === 'element') as ElementNode;
    expect(findTyped(back, 'carousel')).not.toBeNull();
  });
});
