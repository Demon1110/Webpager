/**
 * 左栏视图单测：用假 host 供给数据，验证排版与筛选，不启动 EditorApp。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { AssetMeta } from '../src/editor/model/types';
import type { RailPanel } from '../src/editor/ui/panels';
import { iconOf, RailView, type RailCategory, type RailHost, type RailItem } from '../src/editor/ui/rail';

function panel(id: string, label: string, extra: Partial<RailPanel> = {}): RailPanel {
  return { id, label, visible: true, order: 0, builtin: true, buttons: [], ...extra };
}

interface Options {
  categories?: RailCategory[];
  items?: Record<string, RailItem[]>;
  panels?: RailPanel[];
  active?: RailPanel | null;
  assets?: AssetMeta[];
  slotHtml?: string;
}

function harness(options: Options = {}) {
  const categories = options.categories ?? [
    { id: 'basic', label: '基础块', open: true },
    { id: 'custom', label: '自建片段', open: false },
    { id: 'plugin', label: '插件提供', open: true }
  ];
  const items = options.items ?? {
    basic: [
      { id: 'hero', kind: 'component', label: '英雄区', group: '布局', componentType: 'hero' }
    ] as RailItem[],
    custom: [
      {
        id: 'f1',
        kind: 'fragment',
        label: '我的卡片',
        group: '内容',
        removable: true,
        fragment: { params: [1, 2], slots: [1] },
        searchText: 'card 卡片'
      }
    ] as RailItem[],
    plugin: []
  };
  const panels = options.panels ?? [panel('library', '片段库'), panel('assets', '素材'), panel('elements', '元素')];
  const active = options.active === undefined ? panels[0] : options.active;
  const assets = options.assets ?? [];
  const mounted: HTMLElement[] = [];

  const host: RailHost = {
    t: (path, params) => (params?.count !== undefined ? `${path}:${params.count}` : path),
    root: () => root,
    categories: () => categories,
    itemsOf: (id) => items[id] ?? [],
    fragmentCount: () => 3,
    panels: () => panels,
    activePanel: () => active,
    customPaneHtml: (target, pending) => {
      const node = document.createElement('div');
      node.className = 'custom-body';
      pending.push({ panelId: target.id, node });
      return `<div class="wp-panel-custom" data-panel-custom="${target.id}"></div>`;
    },
    slotHtml: () => options.slotHtml ?? '',
    mountSlots: (container) => mounted.push(container),
    itemById: (id) => Object.values(items).flat().find((item) => item.id === id) ?? null,
    categoryOpen: (id) => categories.find((category) => category.id === id)?.open ?? true,
    assets: () => assets,
    assetSrc: () => 'blob:x',
    assetUsageCount: () => 0
  };

  const root = document.createElement('div');
  root.innerHTML = `
    <aside>
      <nav id="wp-rail-tabs"></nav>
      <div class="wp-rail-main">
        <h2><span id="wp-panel-title"></span> <span id="wp-frag-count"></span></h2>
        <input id="wp-search" type="search">
        <button id="wp-rail-paste"></button>
        <div id="wp-frag-list"></div>
      </div>
    </aside>`;
  document.body.append(root);
  return { view: new RailView(host), root, mounted };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('RailView', () => {
  it('片段库面板：分类段、磁贴、片段卡与删除按钮', () => {
    const { view, root, mounted } = harness();
    view.render();

    expect(root.querySelector('#wp-panel-title')?.textContent).toBe('片段库');
    expect(root.querySelector('#wp-frag-count')?.textContent).toBe('片段数:3');
    // basic 走磁贴，custom 走详细卡
    expect(root.querySelector('[data-component="hero"]')).not.toBeNull();
    const frag = root.querySelector('[data-fragment="f1"]');
    expect(frag).not.toBeNull();
    expect(frag?.querySelector('[data-frag-del="f1"]')).not.toBeNull();
    // 空分类（plugin）整段不输出
    expect(root.querySelector('[data-cat-section="plugin"]')).toBeNull();
    // 自建片段空态会给出导入提示（这里 custom 有条目，故改判收起态）
    expect(root.querySelector('#wp-cat-custom')?.hasAttribute('hidden')).toBe(true);
    expect(mounted).toHaveLength(1);
  });

  it('非片段库面板隐藏搜索框与粘贴按钮', () => {
    const { view, root } = harness({ active: panel('elements', '元素') });
    view.render();
    expect((root.querySelector('#wp-search') as HTMLElement).hidden).toBe(true);
    expect((root.querySelector('#wp-rail-paste') as HTMLElement).hidden).toBe(true);
    expect(root.querySelector('#wp-frag-count')?.textContent).toBe('HTML');
  });

  it('元素面板渲染常用标签与自定义标签输入', () => {
    const { view, root } = harness({ active: panel('elements', '元素') });
    view.render();
    const tags = [...root.querySelectorAll('[data-element]')].map((el) => el.getAttribute('data-element'));
    expect(tags).toContain('div');
    expect(tags).toContain('section');
    expect(root.querySelector('#wp-el-tag')).not.toBeNull();
    expect(root.querySelector('#wp-el-insert')).not.toBeNull();
  });

  it('素材面板：空态提示，有条目时渲染缩略图与尺寸信息', () => {
    const empty = harness({ active: panel('assets', '素材') });
    empty.view.render();
    expect(empty.root.querySelector('.wp-asset-grid')).toBeNull();
    expect(empty.root.querySelector('.wp-frag-empty')?.textContent).toContain('还没有素材');

    const asset = {
      id: 'a1',
      fileName: 'hero.png',
      alt: '主图',
      mime: 'image/png',
      bytes: 2048,
      width: 800,
      height: 600,
      origin: 'upload',
      altStatus: 'ok'
    } as unknown as AssetMeta;
    const filled = harness({ active: panel('assets', '素材'), assets: [asset] });
    filled.view.render();
    expect(filled.root.querySelector('[data-asset="a1"] img')?.getAttribute('src')).toBe('blob:x');
    expect(filled.root.querySelector('.wp-asset-meta')?.textContent).toContain('800×600');
    expect(filled.root.querySelector('.wp-asset-meta')?.textContent).toContain('2 KB');
  });

  it('插件面板：内容节点按 panelId 挂进占位，图标条只保留可见面板', () => {
    const custom = panel('mine', '我的面板', { icon: '<svg id="mine-icon"></svg>' });
    const hidden = panel('ghost', '隐藏面板', { visible: false });
    const { view, root } = harness({
      panels: [panel('library', '片段库'), custom, hidden],
      active: custom
    });
    view.render();

    const tabs = [...root.querySelectorAll('[data-panel-tab]')].map((el) => el.getAttribute('data-panel-tab'));
    expect(tabs).toEqual(['library', 'mine']);
    expect(root.querySelector('#mine-icon')).not.toBeNull();
    expect(root.querySelector('[data-panel-custom="mine"] .custom-body')).not.toBeNull();
  });

  it('没有激活面板时只留插槽，不渲染空面板壳', () => {
    const { view, root } = harness({ active: null, slotHtml: '<div class="slot">插件分组</div>' });
    view.render();
    expect(root.querySelector('#wp-panel-title')?.textContent).toBe('rail.title');
    expect(root.querySelector('.wp-rail-pane')).toBeNull();
    expect(root.querySelector('.slot')).toBeNull(); // 非片段库面板不挂 rail-group 插槽
  });

  it('搜索按文本过滤卡片，并按命中情况收起分类与整段', () => {
    const { view, root } = harness();
    view.render();

    view.filter('卡片');
    const hit = root.querySelector<HTMLElement>('[data-fragment="f1"]')!;
    expect(hit.style.display).toBe('');
    const basic = root.querySelector<HTMLElement>('[data-cat-section="basic"]')!;
    expect(basic.hidden).toBe(true); // 基础块无命中，整段隐藏
    const custom = root.querySelector<HTMLElement>('[data-cat-section="custom"]')!;
    expect(custom.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('#wp-cat-custom')?.hidden).toBe(false);

    view.filter('这个词不存在');
    expect(root.querySelector<HTMLElement>('[data-fragment="f1"]')!.style.display).toBe('none');

    view.filter('');
    expect(root.querySelector<HTMLElement>('[data-fragment="f1"]')!.style.display).toBe('');
    expect(root.querySelector<HTMLElement>('#wp-cat-custom')?.hidden).toBe(true); // 恢复工程里的收起态
  });

  it('骨架缺少列表容器时立即报错', () => {
    const { view, root } = harness();
    root.querySelector('#wp-frag-list')!.remove();
    expect(() => view.render()).toThrow(/左栏缺少元素/);
  });

  it('iconOf 未知分组回退到 content 图标', () => {
    expect(iconOf('nav')).toContain('<svg');
    expect(iconOf('不存在的分组')).toBe(iconOf('content'));
  });
});