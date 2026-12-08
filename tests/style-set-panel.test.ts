/**
 * 样式集面板烟测：真实挂 EditorApp（vitest jsdom 环境），走一遍"新增规则 → 画布注入 → 删除规则"。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  host.id = 'app';
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('样式集烟测'), {});
  apps.push(app);
  return { app, host };
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已随上一个用例销毁，忽略
    }
  }
});

describe('样式集面板', () => {
  it('页面设置抽屉里有样式集分区与新增表单', () => {
    const { app, host } = mount();
    app.setActivePanel('pages');
    host.querySelector<HTMLElement>('[data-page-settings]')!.click();

    const drawer = document.querySelector('.wp-page-drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.textContent).toContain('本页样式集');
    expect(document.getElementById('wp-rule-add')).not.toBeNull();
    expect(document.querySelectorAll('.wp-rule-add').length).toBe(1);
  });

  it('抽屉里新增页面规则，写入当前页并可在抽屉内删除', () => {
    const { app, host } = mount();
    app.setActivePanel('pages');
    host.querySelector<HTMLElement>('[data-page-settings]')!.click();
    const setValue = (id: string, value: string) => {
      const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setValue('wp-rule-selector', '.hero');
    setValue('wp-rule-decls', 'padding: 96px 24px;');

    (document.getElementById('wp-rule-add') as HTMLButtonElement).click();

    const data = JSON.parse(app.Project.toJSON()) as { pages: Array<{ styles: Array<{ selector: string; decls: unknown }> }> };
    expect(data.pages[0].styles.some((rule) => rule.selector === '.hero')).toBe(true);
    const drawer = document.querySelector('.wp-page-drawer');
    const selector = drawer?.querySelector<HTMLInputElement>('[data-rule-selector]');
    expect(selector?.value).toBe('.hero');

    const del = drawer?.querySelector<HTMLButtonElement>('[data-rule-del]');
    expect(del).not.toBeNull();
    del?.click();
    const after = JSON.parse(app.Project.toJSON()) as { pages: Array<{ styles?: Array<{ selector: string }> }> };
    expect((after.pages[0].styles ?? []).some((rule) => rule.selector === '.hero')).toBe(false);
    expect(document.querySelector('.wp-page-drawer [data-rule-selector]')).toBeNull();
  });

  it('站点设置独立承载站点信息、导航与全局样式集', () => {
    const { app, host } = mount();
    app.setActivePanel('site');
    expect(host.innerHTML).toContain('站点信息');
    expect(document.getElementById('wp-nav-list')).not.toBeNull();
    expect(document.getElementById('wp-rule-scope')).toBeNull();

    const setValue = (id: string, value: string) => {
      const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement;
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setValue('wp-rule-selector', 'body');
    setValue('wp-rule-decls', 'letter-spacing: 0.01em;');
    (document.getElementById('wp-rule-add') as HTMLButtonElement).click();

    const data = JSON.parse(app.Project.toJSON()) as {
      name: string;
      site?: { lang?: string; description?: string };
      globalStyles?: Array<{ selector: string }>;
    };
    expect(data.globalStyles?.some((rule) => rule.selector === 'body')).toBe(true);
    expect(data.site?.lang).toBe('zh-CN');
  });

  it('站点信息修改写进工程', () => {
    const { app, host } = mount();
    app.setActivePanel('site');
    const name = host.querySelector<HTMLInputElement>('[data-site-field="name"]')!;
    name.value = '品牌官网';
    name.dispatchEvent(new Event('change', { bubbles: true }));
    const lang = host.querySelector<HTMLSelectElement>('[data-site-field="lang"]')!;
    lang.value = 'en';
    lang.dispatchEvent(new Event('change', { bubbles: true }));

    const data = JSON.parse(app.Project.toJSON()) as { name: string; site?: { lang?: string } };
    expect(data.name).toBe('品牌官网');
    expect(data.site?.lang).toBe('en');
    expect(host.querySelector<HTMLInputElement>('#wp-project-name')?.value).toBe('品牌官网');
  });
});
