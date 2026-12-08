/**
 * 视图层单测：顶栏与页面栏只依赖各自窄端口，因此可以用假 host 直接测，
 * 不需要起整个 EditorApp。这里同时把 DOM `id` 契约钉住——插件和 i18n 都按它找元素。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { NavItem } from '../src/editor/model/types';
import { HeaderView, type HeaderHost } from '../src/editor/ui/header';
import { countNav, PagesView, type PagesHost } from '../src/editor/ui/pages';

function headerHost(overrides: Partial<HeaderHost> = {}): HeaderHost & { calls: string[] } {
  const calls: string[] = [];
  const base: HeaderHost = {
    t: (path) => path,
    projectName: () => '我的站点',
    renameProject: (name) => calls.push(`rename:${name}`),
    canUndo: () => true,
    canRedo: () => false,
    undo: () => calls.push('undo'),
    redo: () => calls.push('redo'),
    canClearPage: () => true,
    clearPage: () => calls.push('clear-page'),
    openPaste: () => calls.push('paste'),
    importJson: () => calls.push('import'),
    exportJson: () => calls.push('export-json'),
    exportSite: () => calls.push('export-site'),
    fingerprint: () => calls.push('fingerprint')
  };
  return { ...base, ...overrides, calls };
}

function mountHeader(host: HeaderHost): { view: HeaderView; root: HTMLElement } {
  const root = document.createElement('div');
  const view = new HeaderView(host);
  root.innerHTML = view.html() + view.actionsHtml();
  document.body.append(root);
  view.mount(root);
  return { view, root };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('HeaderView', () => {
  it('骨架保留全部 DOM 契约 id，并带上工程名', () => {
    const { root } = mountHeader(headerHost());
    for (const id of [
      'wp-project-name',
      'wp-status',
      'wp-undo',
      'wp-redo',
      'wp-clear-page',
      'wp-paste',
      'wp-import',
      'wp-save-json',
      'wp-fingerprint',
      'wp-export',
      'wp-header-slot'
    ]) {
      expect(root.querySelector(`#${id}`), id).not.toBeNull();
    }
    expect((root.querySelector('#wp-project-name') as HTMLInputElement).value).toBe('我的站点');
  });

  it('图标按钮的 title / aria-label 取自文案，不是空串', () => {
    const { root } = mountHeader(headerHost());
    for (const [id, key] of [
      ['wp-paste', 'header.pasteFragment'],
      ['wp-import', 'header.importProject'],
      ['wp-save-json', 'header.exportProject'],
      ['wp-export', 'header.exportSite']
    ] as const) {
      const button = root.querySelector<HTMLButtonElement>(`#${id}`)!;
      expect(button.title, id).toBe(key);
      expect(button.getAttribute('aria-label'), id).toBe(key);
    }
  });

  it('mount 后按 host 的撤销状态置灰，之后可再刷新', () => {
    let canUndo = false;
    const { view, root } = mountHeader(headerHost({ canUndo: () => canUndo }));
    const undo = root.querySelector('#wp-undo') as HTMLButtonElement;
    const redo = root.querySelector('#wp-redo') as HTMLButtonElement;
    expect(undo.disabled).toBe(true);
    expect(redo.disabled).toBe(true);

    canUndo = true;
    view.updateHistory();
    expect(undo.disabled).toBe(false);
    expect(redo.disabled).toBe(true);
  });

  it('点击与改名都只通过端口回调，不碰宿主内部', () => {
    const host = headerHost();
    const { root } = mountHeader(host);
    const clear = root.querySelector('#wp-clear-page') as HTMLButtonElement;
    const dialog = root.querySelector('#wp-clear-confirm') as HTMLElement;
    (root.querySelector('#wp-undo') as HTMLButtonElement).click();
    // 第一次点垃圾桶只开确认浮层，不直接清空
    clear.click();
    expect(host.calls).toEqual(['undo']);
    expect(dialog.hidden).toBe(false);

    (root.querySelector('#wp-clear-cancel') as HTMLButtonElement).click();
    expect(dialog.hidden).toBe(true);
    expect(host.calls).toEqual(['undo']);

    clear.click();
    (root.querySelector('#wp-clear-ok') as HTMLButtonElement).click();
    expect(host.calls).toEqual(['undo', 'clear-page']);
    expect(dialog.hidden).toBe(true);

    (root.querySelector('#wp-export') as HTMLButtonElement).click();
    (root.querySelector('#wp-paste') as HTMLButtonElement).click();
    expect(host.calls).toEqual(['undo', 'clear-page', 'export-site', 'paste']);

    const name = root.querySelector('#wp-project-name') as HTMLInputElement;
    name.value = '  新名字  ';
    name.dispatchEvent(new Event('change'));
    expect(host.calls.at(-1)).toBe('rename:新名字');
  });

  it('清空确认浮层：Esc 与点外部取消，页面变空后自动收起', () => {
    let canClear = true;
    const host = headerHost({ canClearPage: () => canClear });
    const { view, root } = mountHeader(host);
    const clear = root.querySelector('#wp-clear-page') as HTMLButtonElement;
    const dialog = root.querySelector('#wp-clear-confirm') as HTMLElement;

    clear.click();
    expect(dialog.hidden).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(dialog.hidden).toBe(true);
    expect(host.calls).toEqual([]);

    clear.click();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(dialog.hidden).toBe(true);
    expect(host.calls).toEqual([]);

    clear.click();
    canClear = false;
    view.updateHistory();
    expect(dialog.hidden).toBe(true);
    expect(clear.disabled).toBe(true);
  });

  it('setStatus 写文案与 tone，无 tone 时不留脏属性', () => {
    const { view, root } = mountHeader(headerHost());
    const status = root.querySelector('#wp-status') as HTMLElement;
    view.setStatus('已保存');
    expect(status.textContent).toBe('已保存');
    expect(status.dataset.tone).toBeUndefined();
    view.setStatus('未保存', 'dirty');
    expect(status.dataset.tone).toBe('dirty');
  });

  it('内建动作可以按 API 隐藏 / 恢复，且清空浮层会先收起', () => {
    const { view, root } = mountHeader(headerHost());
    const clear = root.querySelector('#wp-clear-page') as HTMLButtonElement;
    clear.click();
    expect(view.setActionVisible('clearPage', false)).toBe(true);
    expect(clear.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('#wp-clear-confirm')?.hidden).toBe(true);

    expect(view.setActionVisible('paste', false)).toBe(true);
    expect(root.querySelector<HTMLElement>('#wp-paste')?.hidden).toBe(true);
    expect(view.setActionVisible('paste', true)).toBe(true);
    expect(root.querySelector<HTMLElement>('#wp-paste')?.hidden).toBe(false);
  });

  it('relabel 按当前语言重写按钮文案与提示，不动工程名', () => {
    let lang = 'zh';
    const { view, root } = mountHeader(
      headerHost({ t: (path) => (lang === 'zh' ? path : `en:${path}`) })
    );
    const name = root.querySelector('#wp-project-name') as HTMLInputElement;
    name.value = '改过的名字';

    lang = 'en';
    view.relabel();

    expect(root.querySelector('#wp-export')?.getAttribute('title')).toBe('en:header.exportSite');
    expect(root.querySelector('#wp-export')?.getAttribute('aria-label')).toBe('en:header.exportSite');
    // 按钮只放图标，relabel 不能把文字塞回 innerHTML
    expect(root.querySelector('#wp-export')?.textContent?.trim()).toBe('');
    expect(root.querySelector('#wp-undo')?.getAttribute('aria-label')).toBe('en:header.undo');
    expect(name.value).toBe('改过的名字');
    // relabel 不应重建骨架：同一个 input 节点还在，事件绑定也没丢
    expect(root.querySelector('#wp-project-name')).toBe(name);
  });

  it('骨架缺元素时 mount 立即报错，而不是留到运行时静默失败', () => {
    const view = new HeaderView(headerHost());
    const root = document.createElement('div');
    root.innerHTML = '<div class="wp-header"></div>';
    expect(() => view.mount(root)).toThrow(/顶栏缺少元素/);
  });
});

function pagesHost(overrides: Partial<PagesHost> = {}): PagesHost & { calls: string[]; navList: NavItem[] } {
  const calls: string[] = [];
  const navList: NavItem[] = [{ id: 'n1', label: '首页', href: '/', children: [{ id: 'n2', label: '子项', href: '/a.html', children: [] }] }];
  const base: PagesHost = {
    t: (path) => path,
    currentPageId: () => 'p1',
    selectPage: (id) => calls.push(`select:${id}`),
    nav: () => navList,
    commitNav: (mutate) => mutate(),
    toast: (text) => calls.push(`toast:${text}`)
  };
  return { ...base, ...overrides, calls, navList };
}

describe('PagesView', () => {
  it('countNav 递归统计子项', () => {
    expect(countNav([])).toBe(0);
    expect(countNav([{ id: 'a', label: 'A', href: '/', children: [{ id: 'b', label: 'B', href: '/b', children: [] }] }])).toBe(2);
  });

  it('导航编辑器输出导航项数，删除时原地改数组（宿主拿到的是同一引用）', () => {
    const host = pagesHost();
    const view = new PagesView(host);
    const html = view.navEditorHtml();
    expect(html).toContain('导航项数');
    expect(html).toContain('data-nav="n1"');
    expect(html).toContain('data-nav="n2"');

    const inspector = document.createElement('div');
    inspector.innerHTML = html;
    view.bindNav(inspector);

    const before = host.nav();
    inspector.querySelector<HTMLElement>('[data-nav="n2"] [data-nav-del]')!.click();
    expect(host.nav()).toBe(before);
    expect(before[0].children).toEqual([]);
  });

  it('新增导航项超过上限时只提示，不再写入', () => {
    const full: NavItem[] = Array.from({ length: 8 }, (_, index) => ({
      id: `n${index}`,
      label: `项${index}`,
      href: '/',
      children: []
    }));
    const host = pagesHost({ nav: () => full });
    const view = new PagesView(host);
    const inspector = document.createElement('div');
    inspector.innerHTML = view.navEditorHtml();
    view.bindNav(inspector);

    inspector.querySelector<HTMLElement>('#wp-nav-add')!.click();
    expect(full).toHaveLength(8);
    expect(host.calls).toContain('toast:导航项最多 8 条');
  });

  it('导航段没有导航项时给出空态提示而不是空列表', () => {
    const view = new PagesView(pagesHost({ nav: () => [] }));
    expect(view.navEditorHtml()).toContain('还没有导航项');
  });
});