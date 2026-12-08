/**
 * 「属性」页签烟测：真实挂 EditorApp，走一遍 插入节点 → 切页签 → 新增属性。
 *
 * 视图模板的断言在 `view-inspector.test.ts`，这里只验证接线：
 * `props` 页签真的只绑属性表、元素设置页不再出现属性表、写回落到 `node.attrs`。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';
import type { ElementNode } from '../src/editor/model/types';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  host.id = 'app';
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('属性页签烟测'), {});
  apps.push(app);
  return { app, host };
}

/** 插一个节点并选中它，返回节点 id */
function insertAndSelect(app: EditorApp, tag: string): string {
  app.Commands.run('element:insert', { tag });
  const root = app.Pages.getSelected()!.root;
  const children = root.kind === 'element' ? root.children ?? [] : [];
  const child = children.find((item): item is ElementNode => item.kind === 'element');
  expect(child, '插入后页面根下应有元素节点').toBeTruthy();
  app.Commands.run('node:select', { id: child!.id });
  return child!.id;
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁，忽略
    }
  }
});

describe('属性页签接线', () => {
  it('切到属性页签只剩属性表，切回元素设置又消失', () => {
    const { app, host } = mount();
    insertAndSelect(app, 'a');

    // 默认在元素设置页：有样式面板，没有属性表
    expect(host.querySelector('[data-css-prop]')).not.toBeNull();
    expect(host.querySelector('#wp-attr-key')).toBeNull();

    host.querySelector<HTMLButtonElement>('[data-insp-tab="props"]')!.click();
    expect(host.querySelector('#wp-attr-key')).not.toBeNull();
    expect(host.querySelector('[data-css-prop]')).toBeNull();

    host.querySelector<HTMLButtonElement>('[data-insp-tab="element"]')!.click();
    expect(host.querySelector('#wp-attr-key')).toBeNull();
  });

  it('在属性页签新增属性，写进 node.attrs 并在面板里可见', () => {
    const { app, host } = mount();
    const id = insertAndSelect(app, 'a');
    host.querySelector<HTMLButtonElement>('[data-insp-tab="props"]')!.click();

    host.querySelector<HTMLInputElement>('#wp-attr-key')!.value = 'data-role';
    host.querySelector<HTMLInputElement>('#wp-attr-value')!.value = 'cta';
    host.querySelector<HTMLElement>('#wp-attr-add')!.click();

    const node = app.Nodes.get(id) as ElementNode;
    expect(node.attrs).toMatchObject({ 'data-role': 'cta' });
    // 重新渲染后属性仍在面板里可编辑
    expect(host.querySelector('[data-attr="data-role"]')).not.toBeNull();
  });

  it('未选中节点时属性页签禁用，选中后可用', () => {
    const { app, host } = mount();
    const tab = () => host.querySelector<HTMLButtonElement>('[data-insp-tab="props"]')!;
    expect(tab().disabled).toBe(true);

    insertAndSelect(app, 'div');
    expect(tab().disabled).toBe(false);
  });
});
