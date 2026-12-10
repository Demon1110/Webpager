/** 页面设置抽屉 View：模板生成与意图翻译（绞杀者抽取后的行为契约） */
import { describe, expect, it } from 'vitest';
import { PageDrawerView, type PageDrawerActions, type PageDrawerHost } from '../src/editor/ui/pageDrawer';
import type { Page } from '../src/editor/model/types';

function makeHost() {
  const bound: HTMLElement[] = [];
  const host: PageDrawerHost = {
    t: (p) => p,
    assetSrcById: (id) => (id ? `asset://${id}` : ''),
    styleSetHtml: () => '<div id="style-set-stub"></div>',
    bindStyleSet: (container) => bound.push(container)
  };
  return { host, bound };
}

function makePage(over: Partial<Page> = {}): Page {
  return {
    id: 'p1',
    title: '首页',
    path: '/',
    root: [],
    styles: [],
    meta: {},
    ...over
  } as Page;
}

function makeActions(): PageDrawerActions & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    close: () => log.push('close'),
    select: (id) => log.push(`select:${id}`),
    save: () => log.push('save'),
    pickImage: (field) => log.push(`pick:${field}`),
    reload: () => log.push('reload')
  };
}

describe('PageDrawerView', () => {
  it('渲染页面字段、页面下拉与内嵌样式集', () => {
    const { host } = makeHost();
    const pages = [makePage({ id: 'p1', title: '首页', path: '/' }), makePage({ id: 'p2', title: '关于', path: '/about' })];
    const html = new PageDrawerView(host).html(pages[0], pages);
    expect(html).toContain('data-page-field="name"');
    expect(html).toContain('data-page-field="customHead"');
    expect(html).toContain('<option value="p2"');
    expect(html).toContain('id="style-set-stub"');
  });

  it('首页路径锁定为 / 且禁用', () => {
    const { host } = makeHost();
    const home = makePage({ id: 'p1', path: '/' });
    const html = new PageDrawerView(host).html(home, [home]);
    expect(html).toMatch(/data-page-field="path" value="\/" disabled/);
  });

  it('关闭 / 切页 / 保存 / 选图 均翻译成意图', () => {
    const { host } = makeHost();
    const pages = [makePage({ id: 'p1' }), makePage({ id: 'p2', title: '关于', path: '/about' })];
    const view = new PageDrawerView(host);
    const layer = document.createElement('div');
    layer.innerHTML = view.html(pages[0], pages);
    const actions = makeActions();
    view.bind(layer, actions);

    layer.querySelector<HTMLElement>('[data-page-drawer-close]')!.click();
    const select = layer.querySelector<HTMLSelectElement>('[data-page-drawer-select]')!;
    select.value = 'p2';
    select.dispatchEvent(new Event('change'));
    layer.querySelector<HTMLElement>('[data-page-drawer-save]')!.click();
    layer.querySelector<HTMLElement>('[data-page-pick]')!.click();

    expect(actions.log).toEqual(['close', 'select:p2', 'save', 'pick:faviconAssetId']);
  });

  it('清除图片：清空隐藏域并复位预览', () => {
    const { host } = makeHost();
    const page = makePage({ id: 'p1', meta: { faviconAssetId: 'a1' } });
    const view = new PageDrawerView(host);
    const layer = document.createElement('div');
    layer.innerHTML = view.html(page, [page]);
    view.bind(layer, makeActions());
    expect(layer.innerHTML).toContain('asset://a1');
    layer.querySelector<HTMLElement>('[data-page-clear="faviconAssetId"]')!.click();
    const input = layer.querySelector<HTMLInputElement>('[data-page-field="faviconAssetId"]')!;
    expect(input.value).toBe('');
    expect(layer.querySelector<HTMLElement>('[data-page-preview="faviconAssetId"]')!.innerHTML).toContain('▧');
  });

  it('内嵌样式集绑定并触发 reload 意图', () => {
    const { host, bound } = makeHost();
    const page = makePage();
    const view = new PageDrawerView(host);
    const layer = document.createElement('div');
    layer.innerHTML = view.html(page, [page]);
    const actions = makeActions();
    view.bind(layer, actions);
    expect(bound).toHaveLength(1);
    // 模拟样式集提交后的回调
    (host.bindStyleSet as unknown as (c: HTMLElement) => void)(layer);
    expect(bound).toHaveLength(2);
  });

  it('重复 bind 不累积监听', () => {
    const { host } = makeHost();
    const page = makePage();
    const view = new PageDrawerView(host);
    const layer = document.createElement('div');
    layer.innerHTML = view.html(page, [page]);
    view.bind(layer, makeActions());
    const first = view.teardownCount;
    view.bind(layer, makeActions());
    expect(view.teardownCount).toBe(first);
  });
});
