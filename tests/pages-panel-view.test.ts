/** 左栏「页面」面板 View：模板生成与意图翻译（图层树已迁到 plugins/layers，这里只管页面） */
import { describe, expect, it } from 'vitest';
import { PagesPanelView, type PagesPanelActions, type PagesPanelHost } from '../src/editor/ui/pagesPanel';
import type { ElementNode, Page } from '../src/editor/model/types';

function makeNode(over: Partial<ElementNode> = {}): ElementNode {
  return { kind: 'element', id: 'n1', tag: 'div', children: [], ...over } as ElementNode;
}

function makeHost(over: Partial<PagesPanelHost> = {}) {
  const pages: Page[] = [
    { id: 'p1', title: '首页', path: '/', root: makeNode({ id: 'root1' }), styles: [], meta: {} } as Page,
    { id: 'p2', title: '关于', path: '/about', root: makeNode({ id: 'root2' }), styles: [], meta: {} } as Page
  ];
  const host: PagesPanelHost = {
    t: (p: string) => p,
    pages: () => pages,
    currentPage: () => pages[0],
    ...over
  };
  return { host, pages };
}

function makeActions(): PagesPanelActions & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    openSettings: (id: string) => log.push(`settings:${id}`),
    selectPage: (id: string) => log.push(`page:${id}`),
    renamePage: (id: string) => log.push(`rename:${id}`),
    duplicatePage: (id: string) => log.push(`dup:${id}`),
    removePage: (id: string) => log.push(`del:${id}`),
    addPage: () => log.push('add')
  };
}

describe('PagesPanelView', () => {
  it('渲染页面列表，且不再包含图层树', () => {
    const { host, pages } = makeHost();
    const html = new PagesPanelView(host).panelHtml(pages, pages[0]);
    expect(html).toContain('data-page-select="p1"');
    expect(html).toContain('data-page-select="p2"');
    expect(html).not.toContain('data-layer-tree');
  });

  it('多页面时删除可用；单页面时删除禁用', () => {
    const { host, pages } = makeHost();
    const multi = new PagesPanelView(host).panelHtml(pages, pages[0]);
    expect(multi).toContain('data-page-action="delete" data-page-id="p1"');
    expect(multi).not.toMatch(/data-page-action="delete" data-page-id="p1" disabled/);
    const single = new PagesPanelView(host).panelHtml([pages[0]], pages[0]);
    expect(single).toMatch(/data-page-action="delete" data-page-id="p1" disabled/);
  });

  it('点齿轮 / 页面 / 菜单项分别报出不同意图', () => {
    const { host, pages } = makeHost();
    const view = new PagesPanelView(host);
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

  it('重复 bind 不累积监听', () => {
    const { host, pages } = makeHost();
    const view = new PagesPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.panelHtml(pages, pages[0]);
    view.bind(root, makeActions());
    const first = view.teardownCount;
    view.bind(root, makeActions());
    expect(view.teardownCount).toBe(first);
    expect(first).toBeGreaterThan(0);
  });
});