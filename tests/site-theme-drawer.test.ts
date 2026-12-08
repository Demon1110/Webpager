import { describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject(), { locale: 'zh-CN' });
  return { host, app };
}

describe('站点主题迁移到站点设置 + 右侧宽抽屉', () => {
  it('右检查器不再有主题页签，站点设置提供主题摘要入口', () => {
    const { host, app } = mount();
    expect(host.querySelector('[data-insp-tab="theme"]')).toBeNull();
    app.setActivePanel('site');
    expect(host.querySelector('[data-open-site-theme]')).not.toBeNull();
    expect(host.querySelector('[data-site-theme] .wp-preset-dots')).not.toBeNull();
    app.destroy();
  });

  it('点开主题抽屉后套用配色仍保持抽屉，关闭后回到左栏', () => {
    const { host, app } = mount();
    app.setActivePanel('site');
    host.querySelector<HTMLElement>('[data-open-site-theme]')!.click();
    const layer = host.querySelector<HTMLElement>('.wp-site-theme-layer');
    expect(layer).not.toBeNull();
    expect(layer!.querySelector('.wp-site-theme-drawer')).not.toBeNull();
    const preset = layer!.querySelector<HTMLElement>('[data-theme-preset]')!;
    preset.click();
    expect(host.querySelector('.wp-site-theme-layer')).not.toBeNull();
    layer!.querySelector<HTMLElement>('[data-theme-drawer-close]')!.click();
    expect(host.querySelector('.wp-site-theme-layer')).toBeNull();
    expect(host.querySelector('[data-open-site-theme]')).not.toBeNull();
    app.destroy();
  });

  it('未选中元素时右检查器渲染空态而不是站点主题', () => {
    const { host, app } = mount();
    expect(host.querySelector('.wp-insp-empty')).not.toBeNull();
    expect(host.querySelector('.wp-insp-theme')).toBeNull();
    app.destroy();
  });
});
