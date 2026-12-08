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
    a.setActivePanel('elements');
    expect(a.getActivePanel()?.id).toBe('elements');
    expect(b.getActivePanel()?.id).not.toBe('elements');

    // B 删面板不影响 A 的注册表
    b.removePanel('elements');
    expect(a.getPanel('elements')).not.toBeNull();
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
});