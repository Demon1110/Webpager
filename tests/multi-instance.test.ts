/**
 * 多实例隔离：同页两个编辑器不能共享注册状态。
 *
 * P5 之前设备表是模块级单例——A 注册一个自定义断点，B 的顶栏也会冒出来。
 * 这类 bug 只在"同页两个编辑器"时才暴露，单实例测试永远抓不到。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount(name: string) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject(name), {});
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

describe('同页两个编辑器', () => {
  it('设备表各自独立：A 注册的自定义档不会出现在 B 里', () => {
    const a = mount('A');
    const b = mount('B');
    const builtinCount = b.getDevices().length;

    a.Devices.add({ id: 'watch', label: '手表', media: '(max-width: 320px)', range: '≤320', width: 320 });

    expect(a.getDevices().some((device) => device.id === 'watch')).toBe(true);
    expect(b.getDevices().some((device) => device.id === 'watch')).toBe(false);
    expect(b.getDevices()).toHaveLength(builtinCount);
  });

  it('A 删除自定义档不影响 B', () => {
    const a = mount('A');
    const b = mount('B');
    a.Devices.add({ id: 'watch', label: '手表', media: '', range: '', width: 320 });
    b.Devices.add({ id: 'watch', label: '手表', media: '', range: '', width: 320 });

    expect(a.Devices.remove('watch')).toBe(true);
    expect(a.Devices.get('watch')).toBeNull();
    expect(b.Devices.get('watch')?.width).toBe(320);
  });

  it('内置档在两份表里都只读，删不掉也改不动', () => {
    const a = mount('A');
    const b = mount('B');
    expect(a.Devices.remove('sm')).toBe(false);
    expect(b.Devices.update('sm', { width: 100 })).toBe(false);
    expect(a.Devices.get('sm')?.width).toBe(375);
  });

  it('左栏面板各自独立：A 加的面板不会长在 B 的图标条上', () => {
    const a = mount('A');
    const b = mount('B');
    const baseline = b.getPanels().length;

    a.addPanel({ id: 'seo', label: 'SEO', visible: true });

    expect(a.getPanels().some((panel) => panel.id === 'seo')).toBe(true);
    expect(b.getPanels().some((panel) => panel.id === 'seo')).toBe(false);
    expect(b.getPanels()).toHaveLength(baseline);
  });

  it('激活面板也是各管各的', () => {
    const a = mount('A');
    const b = mount('B');
    // 用内置面板（插件面板要等激活后才在注册表里，这里只验实例隔离）
    a.setActivePanel('site');
    expect(a.getActivePanel()?.id).toBe('site');
    expect(b.getActivePanel()?.id).not.toBe('site');

    // B 删面板不影响 A 的注册表：先给 A 加一个自定义面板
    a.addPanel({ id: 'room', label: '临时', visible: true, buttons: [] });
    b.removePanel('room');
    expect(a.getPanel('room')).not.toBeNull();
  });

  it('组件类型表各自独立：A 注册的类型不会出现在 B', () => {
    const a = mount('A');
    const b = mount('B');
    const baseline = b.getComponentTypes().length;

    a.registerComponentType({
      id: 'callout',
      label: '提示块',
      marker: { attr: 'data-callout' },
      defaults: { attrs: { 'data-callout': '' } }
    });

    expect(a.getComponentTypes().some((type) => type.id === 'callout')).toBe(true);
    expect(b.getComponentTypes().some((type) => type.id === 'callout')).toBe(false);
    expect(b.getComponentTypes()).toHaveLength(baseline);
  });

  it('内置类型两份表都有：拖动 / 删除能力不因实例化而丢失', () => {
    const a = mount('A');
    const b = mount('B');
    for (const app of [a, b]) {
      const ids = app.getComponentTypes().map((type) => type.id);
      expect(ids).toContain('section');
      expect(ids).toContain('carousel');
      expect(ids).toContain('basic-2-columns');
    }
  });

  it('A 注销类型不影响 B 的同名类型', () => {
    const a = mount('A');
    const b = mount('B');
    const def = { id: 'callout', label: '提示块', marker: { attr: 'data-callout' } };
    a.registerComponentType(def);
    b.registerComponentType(def);

    expect(a.unregisterComponentType('callout')).toBe(true);
    expect(a.getComponentTypes().some((type) => type.id === 'callout')).toBe(false);
    expect(b.getComponentTypes().some((type) => type.id === 'callout')).toBe(true);
  });

  it('片段库分类各管各的：A 新建的分类不出现在 B', () => {
    const a = mount('A');
    const b = mount('B');
    a.addBlockCategory({ id: 'promo', label: '促销' });

    expect(a.getBlockCategories().some((category) => category.id === 'promo')).toBe(true);
    expect(b.getBlockCategories().some((category) => category.id === 'promo')).toBe(false);
    expect(a.removeBlockCategory('promo')).toBe(true);
    expect(b.removeBlockCategory('basic')).toBe(false);
  });

  it('插件注册的库条目不会串到另一个编辑器的 Blocks 里', () => {
    const a = mount('A');
    const b = mount('B');
    // 自造一个不和内置片段撞 id 的条目：库按 id 查找，撞了会先命中原有条目
    const fragment = {
      id: 'plugin-a-only',
      name: 'A 的片段',
      group: 'plugin',
      scopeClass: 'wp-f-plugin-a-only',
      version: '1.0.0',
      params: [],
      slots: [],
      templateHtml: '<div>A only</div>',
      styleCss: ''
    };
    a.registerLibraryItem({ id: fragment.id, label: 'A 的片段', category: 'plugin', fragment });

    expect(a.Blocks.get(fragment.id)?.origin).toBe('plugin');
    expect(b.Blocks.get(fragment.id)).toBeNull();
    // 内置片段两份库都有，插件条目只属于 A
    expect(b.Blocks.get('hero-banner')).not.toBeNull();
  });

  it('带 block 元数据的组件类型只进自己的片段库', () => {
    const a = mount('A');
    const b = mount('B');
    a.registerComponentType({
      id: 'promo-strip',
      label: '促销条',
      marker: { attr: 'data-promo' },
      block: { label: '促销条', category: 'basic' }
    });

    const idsOfA = a.Blocks.getAll().map((item) => item.id);
    const idsOfB = b.Blocks.getAll().map((item) => item.id);
    expect(idsOfA).toContain('promo-strip');
    expect(idsOfB).not.toContain('promo-strip');
  });
});