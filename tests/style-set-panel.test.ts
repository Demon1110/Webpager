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
  it('页面设置里有样式集分区与新增表单', () => {
    const { app, host } = mount();
    app.setActivePanel('pages');
    expect(host.innerHTML).toContain('样式集');
    expect(document.getElementById('wp-rule-add')).not.toBeNull();
    expect(document.getElementById('wp-page-styles')).not.toBeNull();
  });

  it('新增通用规则写进 wp-page-styles，删掉后清空', () => {
    const { app, host } = mount();
    app.setActivePanel('pages');
    const setValue = (id: string, value: string) => {
      const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setValue('wp-rule-selector', '.hero');
    setValue('wp-rule-decls', 'padding: 96px 24px;');

    (document.getElementById('wp-rule-add') as HTMLButtonElement).click();

    expect(host.innerHTML).toContain('.hero');
    expect(document.getElementById('wp-page-styles')?.textContent).toContain('.hero');
    expect(document.getElementById('wp-page-styles')?.textContent).toContain('padding: 96px 24px;');

    const del = host.querySelector<HTMLButtonElement>('[data-rule-del]');
    expect(del).not.toBeNull();
    del?.click();
    expect(document.getElementById('wp-page-styles')?.textContent ?? '').not.toContain('.hero');
  });
});
