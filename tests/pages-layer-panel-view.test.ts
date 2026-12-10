/** 页面与图层面板 View：模板生成与意图翻译（绞杀者抽取后的行为契约） */
import { describe, expect, it } from 'vitest';
import { PagesLayerPanelView, type PagesLayerActions, type PagesLayerHost } from '../src/editor/ui/pagesLayerPanel';
import type { ElementNode, Page } from '../src/editor/model/types';

function makeNode(over: Partial<ElementNode> = {}): ElementNode {
  return { kind: 'element', id: 'n1', tag: 'div', children: [], ...over } as ElementNode;
}

function makeHost(over: Partial<PagesLayerHost> = {}) {
  const pages: Page[] = [
    { id: 'p1', title: '首页', path: '/', root: makeNode({ id: 'root1' }), styles: [], meta: {} } as Page,
    { id: 'p2', title: '关于', path: '/about', root: makeNode({ id: 'root2' }), styles: [], meta: {} } as Page
  ];
  const host: PagesLayerHost = {
    t: (p) => p,
    pages: () => pages,
    currentPage: () => pages[0],
    selectedId: () => null,
    isCollapsed: () => false,
    ...over
  };
  return { host, pages };
}

function makeActions(): PagesLayerActions & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    openSettings: (id) => log.push(`settings:${id}`),
    selectPage: (id) => log.push(`page:${id}`),
    renamePage: (id) => log.push(`rename:${id}`),
    duplicatePage: (id) => log.push(`dup:${id}`),
    removePage: (id) => log.push(`del:${id}`),
    addPage: () => log.push('add'),
    toggleLayer: (id) => log.push(`toggle:${id}`),
    selectNode: (id) => log.push(`node:${id}`),
    clearSelection: () => log.push('clear'),
    nudgeLayer: (id, delta) => log.push(`nudge:${id}:${delta}`),
    canDropLayer: (dragged, target, zone) => {
      log.push(`can:${dragged}:${target}:${zone}`);
      return true;
    },
    dropLayer: (dragged, target, zone) => log.push(`drop:${dragged}:${target}:${zone}`)
  };
}

describe('PagesLayerPanelView', () => {
  it('渲染页面列表、图层树与层级计数', () => {
    const { host, pages } = makeHost();
    const html = new PagesLayerPanelView(host).panelHtml(pages, pages[0]);
    expect(html).toContain('data-page-select="p1"');
    expect(html).toContain('data-page-select="p2"');
    expect(html).toContain('data-layer-tree');
    expect(html).toContain('wp-chip">1<'); // 根节点自身计 1
  });

  it('多页面时删除可用；单页面时删除禁用', () => {
    const { host, pages } = makeHost();
    const multi = new PagesLayerPanelView(host).panelHtml(pages, pages[0]);
    expect(multi).toContain('data-page-action="delete" data-page-id="p1"');
    expect(multi).not.toMatch(/data-page-action="delete" data-page-id="p1" disabled/);
    const single = new PagesLayerPanelView(host).panelHtml([pages[0]], pages[0]);
    expect(single).toMatch(/data-page-action="delete" data-page-id="p1" disabled/);
  });

  it('折叠状态下根节点显示 ▸ 且不渲染子树', () => {
    const { host, pages } = makeHost({ isCollapsed: () => true });
    const html = new PagesLayerPanelView(host).panelHtml(pages, pages[0]);
    expect(html).toContain('▸');
    expect(html).not.toContain('wp-layer-children" role="group"');
  });

  it('点齿轮 / 页面 / 菜单项分别报出不同意图', () => {
    const { host, pages } = makeHost();
    const view = new PagesLayerPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.panelHtml(pages, pages[0]);
    const actions = makeActions();
    view.bind(root, actions);

    root.querySelector<HTMLElement>('[data-page-settings="p2"]')!.click();
    root.querySelector<HTMLElement>('[data-page-select="p2"]')!.click();
    root.querySelector<HTMLElement>('[data-page-action="rename"]')!.click();
    root.querySelector<HTMLElement>('[data-page-add]')!.click();

    expect(actions.log).toEqual(['settings:p2', 'page:p2', 'rename:p1', 'add']);
  });

  it('图层：折叠、点选、点根节点取消选中', () => {
    const { host, pages } = makeHost();
    const page: Page = {
      ...pages[0],
      // 测试夹具只关心图层树结构，页面根的 `tag: 'div'` 字面量类型在这里放宽
      root: makeNode({
        id: 'root1',
        children: [makeNode({ id: 'child1', tag: 'h1' })] as ElementNode[]
      }) as unknown as Page['root']
    };
    const view = new PagesLayerPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.panelHtml(pages, page);
    const actions = makeActions();
    view.bind(root, actions);

    root.querySelector<HTMLElement>('[data-layer-select="child1"]')!.click();
    root.querySelector<HTMLElement>('[data-layer-root]')!.click();

    expect(actions.log).toContain('node:child1');
    expect(actions.log).toContain('clear');
  });

  it('重复 bind 不累积监听', () => {
    const { host, pages } = makeHost();
    const view = new PagesLayerPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.panelHtml(pages, pages[0]);
    view.bind(root, makeActions());
    const first = view.teardownCount;
    view.bind(root, makeActions());
    expect(view.teardownCount).toBe(first);
    expect(first).toBeGreaterThan(0);
  });
});
