/**
 * 左侧面板（Panels）烟测：真实挂 EditorApp（jsdom），验证插件面板、按钮与命令联动。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';
import { PanelManager, panelManager } from '../src/editor/ui/panels';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('面板烟测'), {});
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
    for (const id of panelManager
      .getPanels()
      .filter((panel) => !panel.builtin)
      .map((panel) => panel.id)) {
      panelManager.removePanel(id);
    }
  }
});

describe('PanelManager', () => {
  it('内置面板齐备，内置面板不可删除', () => {
    const mgr = new PanelManager();
    expect(mgr.getPanels().map((panel) => panel.id)).toEqual(['pages', 'site', 'library', 'assets', 'elements']);
    expect(mgr.removePanel('library')).toBe(false);
    expect(mgr.removePanel('site')).toBe(false);
    expect(mgr.removePanel('elements')).toBe(false);
    expect(mgr.removePanel('pages')).toBe(false);
  });

  it('新增面板、按钮与激活态，变更会通知监听者', () => {
    const mgr = new PanelManager();
    const listener = vi.fn();
    const off = mgr.onChange(listener);
    const panel = mgr.addPanel({ id: 'p1', label: '插件面板', visible: true, buttons: [] });
    expect(panel.builtin).toBe(false);
    mgr.addButton('p1', { id: 'b1', label: '按钮' });
    expect(mgr.getButton('p1', 'b1')?.label).toBe('按钮');
    mgr.setButtonActive('p1', 'b1', true);
    expect(mgr.getButton('p1', 'b1')?.active).toBe(true);
    mgr.setPanelVisible('p1', false);
    expect(mgr.getPanel('p1')?.visible).toBe(false);
    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(4);
    off();
    mgr.removeButton('p1', 'b1');
    expect(mgr.getButton('p1', 'b1')).toBeNull();
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('激活面板可切换；隐藏当前面板回落到第一块可见面板', () => {
    const mgr = new PanelManager();
    expect(mgr.getActivePanel()?.id).toBe('library');
    expect(mgr.setActivePanel('assets')).toBe(true);
    expect(mgr.getActivePanel()?.id).toBe('assets');
    expect(mgr.setActivePanel('nope')).toBe(false);
    mgr.setPanelVisible('assets', false);
    // 第一块可见面板现在是 pages（order -10）
    expect(mgr.getActivePanel()?.id).toBe('pages');
    const listener = vi.fn();
    mgr.onChange(listener);
    mgr.setActivePanel('elements');
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('左栏面板渲染', () => {
  it('左侧图标条列出内置面板，默认只渲染 library', () => {
    const { host } = mount();
    const tabs = [...host.querySelectorAll<HTMLElement>('[data-panel-tab]')].map((el) => el.dataset.panelTab);
    expect(tabs).toEqual(['pages', 'site', 'library', 'assets', 'elements']);
    expect(host.querySelector('[data-panel="library"]')).not.toBeNull();
    expect(host.querySelector('[data-panel="assets"]')).toBeNull();
    expect(host.querySelector('[data-panel="elements"]')).toBeNull();
  });

  it('点图标切换面板：素材库与任意元素各自独立渲染，不再混排', () => {
    const { app, host } = mount();
    expect(app.getActivePanel()?.id).toBe('library');
    host.querySelector<HTMLElement>('[data-panel-tab="assets"]')!.click();
    expect(app.getActivePanel()?.id).toBe('assets');
    expect(host.querySelector('[data-panel="assets"]')).not.toBeNull();
    expect(host.querySelector('[data-panel="library"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('#wp-search')!.hidden).toBe(true);
    expect(host.querySelector<HTMLElement>('#wp-rail-paste')!.hidden).toBe(true);
    host.querySelector<HTMLElement>('[data-panel-tab="elements"]')!.click();
    expect(host.querySelector('[data-panel="elements"]')).not.toBeNull();
    host.querySelector<HTMLElement>('[data-panel-tab="library"]')!.click();
    expect(host.querySelector('[data-panel="library"]')).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('#wp-search')!.hidden).toBe(false);
  });

  it('再次点击当前图标收起左栏内容区，点任一图标重新展开', () => {
    const { app, host } = mount();
    const main = host.querySelector<HTMLElement>('.wp-rail-main')!;
    const tab = (id: string) => host.querySelector<HTMLElement>(`[data-panel-tab="${id}"]`)!;

    expect(main.hidden).toBe(false);
    tab('library').click();
    expect(main.hidden).toBe(true);
    expect(host.classList.contains('is-rail-collapsed')).toBe(true);
    expect(app.getActivePanel()?.id).toBe('library');

    // 再点当前图标：展开，不切换面板
    tab('library').click();
    expect(main.hidden).toBe(false);
    expect(host.classList.contains('is-rail-collapsed')).toBe(false);
    expect(app.getActivePanel()?.id).toBe('library');

    // 展开后点别的图标：切换面板；再点该图标才收起
    tab('assets').click();
    expect(main.hidden).toBe(false);
    expect(app.getActivePanel()?.id).toBe('assets');
    tab('assets').click();
    expect(main.hidden).toBe(true);

    // 收起后点别的图标：直接展开并切过去
    tab('elements').click();
    expect(main.hidden).toBe(false);
    expect(app.getActivePanel()?.id).toBe('elements');
    expect(host.querySelector('[data-panel="elements"]')).not.toBeNull();
  });

  it('API 激活面板会展开已收起的左栏', () => {
    const { app, host } = mount();
    const main = host.querySelector<HTMLElement>('.wp-rail-main')!;
    host.querySelector<HTMLElement>('[data-panel-tab="library"]')!.click();
    expect(main.hidden).toBe(true);

    expect(app.setActivePanel('assets')).toBe(true);
    expect(main.hidden).toBe(false);
    expect(app.getActivePanel()?.id).toBe('assets');
    expect(host.querySelector('[data-panel="assets"]')).not.toBeNull();
  });

  it('addPanelCategory 新增分类：只多一个图标 tab，切过去才渲染', () => {
    const { app, host } = mount();
    const panel = app.addPanelCategory({
      id: 'cat-marketing',
      label: '营销工具',
      icon: '<svg viewBox="0 0 24 24"><path d="M4 12h16"/></svg>',
      render: () => '<p data-cat-body="1">营销分类</p>'
    });
    expect(panel.builtin).toBe(false);
    const tab = host.querySelector<HTMLElement>('[data-panel-tab="cat-marketing"]');
    expect(tab).not.toBeNull();
    expect(tab!.getAttribute('title')).toBe('营销工具');
    expect(tab!.querySelector('.wp-rail-tab-tip')?.textContent).toBe('营销工具');
    expect(host.querySelector('[data-panel="cat-marketing"]')).toBeNull();
    app.setActivePanel('cat-marketing');
    expect(host.querySelector('[data-panel="cat-marketing"] [data-cat-body="1"]')).not.toBeNull();
  });

  it('插件 addPanel 后出现 tab，切到该面板才渲染按钮与自定义内容', () => {
    const { app, host } = mount();
    app.addPanel({
      id: 'plug-panel',
      label: '插件面板',
      buttons: [{ id: 'hello', label: '问候' }],
      render: () => '<p data-plug-custom="1">自定义内容</p>'
    });
    expect(host.querySelector('[data-panel-tab="plug-panel"]')).not.toBeNull();
    expect(host.querySelector('[data-panel="plug-panel"]')).toBeNull();
    expect(app.setActivePanel('plug-panel')).toBe(true);
    const section = host.querySelector<HTMLElement>('#wp-frag-list [data-panel="plug-panel"]');
    expect(section).not.toBeNull();
    expect(section!.querySelector('[data-panel-btn="plug-panel::hello"]')).not.toBeNull();
    expect(section!.querySelector('[data-plug-custom="1"]')).not.toBeNull();
  });

  it('按钮点击走命令注册表，并把激活态渲染成 aria-pressed', () => {
    const { app, host } = mount();
    let runs = 0;
    let active = false;
    app.commands.register('test:toggle', {
      label: '测试开关',
      run() {
        runs += 1;
        active = true;
      },
      isActive: () => active,
      stop() {
        active = false;
      }
    });
    app.addPanel({ id: 'cmd-panel', label: '命令面板', buttons: [{ id: 'run', label: '执行', command: 'test:toggle' }] });
    app.setActivePanel('cmd-panel');
    const button = () =>
      host.querySelector<HTMLElement>('[data-panel-btn="cmd-panel::run"]');
    button()!.click();
    expect(runs).toBe(1);
    expect(button()!.getAttribute('aria-pressed')).toBe('true');
    button()!.click();
    expect(active).toBe(false);
    expect(button()!.getAttribute('aria-pressed')).toBe('false');
  });

  it('按钮 onClick 回调可用，面板可见性可切换、可移除', () => {
    const { app, host } = mount();
    const hits: string[] = [];
    app.addPanel({ id: 'cb-panel', label: '回调面板', buttons: [{ id: 'cb', label: '点我', onClick: () => hits.push('ok') }] });
    app.setActivePanel('cb-panel');
    host.querySelector<HTMLElement>('[data-panel-btn="cb-panel::cb"]')!.click();
    expect(hits).toEqual(['ok']);
    app.setPanelVisible('cb-panel', false);
    // 当前激活面板被隐藏 → 回落到第一块可见面板 pages
    expect(app.getActivePanel()?.id).toBe('pages');
    expect(host.querySelector('[data-panel="cb-panel"]')).toBeNull();
    app.setPanelVisible('cb-panel', true);
    expect(host.querySelector('[data-panel-tab="cb-panel"]')).not.toBeNull();
    expect(host.querySelector('[data-panel="cb-panel"]')).toBeNull();
    /**
     * 重新可见不等于重新激活；切换后才渲染
     */
    app.setActivePanel('cb-panel');
    expect(host.querySelector('[data-panel="cb-panel"]')).not.toBeNull();
    expect(app.removePanel('library')).toBe(false);
    expect(app.removePanel('cb-panel')).toBe(true);
    expect(host.querySelector('[data-panel="cb-panel"]')).toBeNull();
  });

  it('面板按钮可增删，激活态可由 API 设置', () => {
    const { app, host } = mount();
    app.addPanel({ id: 'btn-panel', label: '按钮面板' });
    app.setActivePanel('btn-panel');
    expect(app.addPanelButton('btn-panel', { id: 'b1', label: '一' })).not.toBeNull();
    expect(app.getPanelButton('btn-panel', 'b1')?.label).toBe('一');
    app.setPanelButtonActive('btn-panel', 'b1', true);
    expect(host.querySelector('[data-panel-btn="btn-panel::b1"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(app.removePanelButton('btn-panel', 'b1')).toBe(true);
    expect(host.querySelector('[data-panel-btn="btn-panel::b1"]')).toBeNull();
  });
});
