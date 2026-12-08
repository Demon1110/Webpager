/**
 * 左栏「页面与图层」：页面列表、页面设置、HTML 结构树与画布选中联动。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('页面与图层烟测'), {});
  apps.push(app);
  app.setActivePanel('pages');
  return { app, host };
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁
    }
  }
});

describe('页面与图层左栏', () => {
  it('页面列表显示全部页面，点击 + 新增页面', () => {
    const { app, host } = mount();
    expect(host.querySelectorAll('[data-page-item]').length).toBe(1);
    host.querySelector<HTMLElement>('[data-page-add]')!.click();
    expect(app.Pages.length).toBe(2);
    expect(host.querySelectorAll('[data-page-item]').length).toBe(2);
    expect(host.querySelector('[data-page-item].is-active')).not.toBeNull();
  });

  it('页面菜单支持重命名（打开设置抽屉）与复制页面', () => {
    const { app, host } = mount();
    const second = app.Pages.add({ title: '关于', path: '/about.html' })!;
    const rename = host.querySelector<HTMLElement>(
      `[data-page-action="rename"][data-page-id="${second.id}"]`
    )!;
    rename.click();
    expect(app.Pages.getSelected()?.id).toBe(second.id);
    expect(host.querySelector<HTMLInputElement>('[data-page-field="name"]')!.value).toBe('关于');
    host.querySelector<HTMLElement>('[data-page-drawer-close]')!.click();

    host
      .querySelector<HTMLElement>(`[data-page-action="duplicate"][data-page-id="${second.id}"]`)!
      .click();
    expect(app.Pages.length).toBe(3);
    expect(app.Pages.getSelected()?.title).toBe('关于 副本');
  });

  it('悬停齿轮打开页面设置抽屉，按设计图字段保存；删除页面按钮在菜单里', () => {
    const { app, host } = mount();
    const current = app.Pages.getSelected()!;
    host.querySelector<HTMLElement>(`[data-page-settings="${current.id}"]`)!.click();
    expect(host.querySelector('.wp-page-drawer')).not.toBeNull();
    expect(host.querySelector('[data-page-drawer-select]')).not.toBeNull();
    expect(host.querySelector('[data-page-field="faviconAssetId"]')).not.toBeNull();
    expect(host.querySelector('[data-page-field="customHead"]')).not.toBeNull();

    const setValue = (field: string, value: string) => {
      const el = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-page-field="${field}"]`)!;
      el.value = value;
    };
    setValue('name', '首页改');
    setValue('title', '首页浏览器标题');
    setValue('description', '这是描述');
    setValue('keywords', 'one,two');
    setValue('customHead', '<meta name="x" content="y">');
    host.querySelector<HTMLElement>('[data-page-drawer-save]')!.click();

    const page = app.Pages.getSelected()!;
    expect(page.title).toBe('首页改');
    expect(page.toJSON().meta.title).toBe('首页浏览器标题');
    expect(page.toJSON().meta.description).toBe('这是描述');
    expect(page.toJSON().meta.customHead).toBe('<meta name="x" content="y">');
    expect(host.querySelector('.wp-page-drawer')).toBeNull();

    app.Pages.add({ title: '第二页', path: '/second.html' });
    const id = app.Pages.getSelected()!.id;
    host.querySelector<HTMLElement>(`[data-page-action="delete"][data-page-id="${id}"]`)!.click();
    expect(app.Pages.length).toBe(1);
  });

  it('页面路径在名称下方可改，首页路径锁定为 /', () => {
    const { app, host } = mount();
    const home = app.Pages.getSelected()!;
    host.querySelector<HTMLElement>(`[data-page-settings="${home.id}"]`)!.click();
    const homePath = host.querySelector<HTMLInputElement>('[data-page-field="path"]')!;
    expect(homePath.value).toBe('/');
    expect(homePath.disabled).toBe(true);
    host.querySelector<HTMLElement>('[data-page-drawer-close]')!.click();

    const second = app.Pages.add({ title: '关于', path: '/about.html' })!;
    host.querySelector<HTMLElement>(`[data-page-settings="${second.id}"]`)!.click();
    const pathInput = host.querySelector<HTMLInputElement>('[data-page-field="path"]')!;
    expect(pathInput.disabled).toBe(false);
    pathInput.value = 'about-us';
    host.querySelector<HTMLElement>('[data-page-drawer-save]')!.click();
    expect(app.Pages.get(second.id)?.path).toBe('/about-us');
  });

  it('HTML 层级树可展开折叠，点击节点选中画布元素', () => {
    const { app, host } = mount();
    const section = app.Nodes.add('section')!;
    const heading = app.Nodes.add('h2', section.id)!;
    expect(host.querySelector(`[data-layer-select="${section.id}"]`)).not.toBeNull();
    expect(host.querySelector(`[data-layer-select="${heading.id}"]`)).not.toBeNull();

    host.querySelector<HTMLElement>(`[data-layer-select="${heading.id}"]`)!.click();
    expect(app.Selection.get()).toBe(heading.id);
    expect(
      host.querySelector<HTMLElement>(`[data-layer-node="${heading.id}"] .wp-layer-row`)!.classList.contains('is-selected')
    ).toBe(true);

    host.querySelector<HTMLElement>(`[data-layer-toggle="${section.id}"]`)!.click();
    expect(host.querySelector(`[data-layer-select="${heading.id}"]`)).toBeNull();
    host.querySelector<HTMLElement>(`[data-layer-toggle="${section.id}"]`)!.click();
    expect(host.querySelector(`[data-layer-select="${heading.id}"]`)).not.toBeNull();
  });
});
