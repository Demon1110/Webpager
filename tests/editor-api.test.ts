/**
 * 公开 API 冒烟：A（Project / Undo / Nodes）+ B（Selection / Canvas / Modal / Theme / Styles / Traits）
 * + C（Commands / Blocks / Devices / getState / 组件能力运行时改）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createElementNode, createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const project = createEmptyProject('API 烟测');
  const app = new EditorApp(host, project, {});
  apps.push(app);
  return { app, host, project };
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 忽略
    }
  }
});

describe('A. 工程 / 撤销 / 节点', () => {
  it('Project：读数据、序列化、非法 JSON 拒绝、合法数据整体加载', () => {
    const { app } = mount();
    const data = app.Project.getData();
    expect(data.name).toBe('API 烟测');
    expect(JSON.parse(app.Project.toJSON()).name).toBe('API 烟测');

    const bad = app.Project.load('{oops');
    expect(bad.ok).toBe(false);

    const next = app.Project.getData();
    next.name = '换过的工程';
    const ok = app.Project.load(next);
    expect(ok.ok).toBe(true);
    expect(app.currentProject().name).toBe('换过的工程');
  });

  it('Undo：新提交后可撤销/重做，状态通知触发', () => {
    const { app } = mount();
    const listener = vi.fn();
    const off = app.Undo.onChange(listener);
    expect(app.Undo.getState().canUndo).toBe(false);

    const node = app.Nodes.add('section');
    expect(node).not.toBeNull();
    expect(app.Undo.getState().canUndo).toBe(true);
    expect(listener).toHaveBeenCalled();

    expect(app.Undo.undo()).toBe(true);
    expect(app.Nodes.getAll().some((item) => item.id === node!.id)).toBe(false);
    expect(app.Undo.redo()).toBe(true);
    expect(app.Nodes.getAll().some((item) => item.id === node!.id)).toBe(true);

    app.Undo.clear();
    expect(app.Undo.getState().canUndo).toBe(false);
    off();
  });

  it('Nodes：增删改查、父子关系、移动与克隆', () => {
    const { app } = mount();
    const section = app.Nodes.add('section')!;
    const child = app.Nodes.add('p', section.id)!;
    expect(app.Nodes.parent(child.id)?.id).toBe(section.id);
    expect(app.Nodes.children(section.id).map((item) => item.id)).toEqual([child.id]);

    expect(app.Nodes.update(child.id, { attrs: { class: 'lead' }, tag: 'h2' })).toBe(true);
    const updated = app.Nodes.get(child.id);
    expect(updated?.kind === 'element' ? updated.tag : '').toBe('h2');

    const moved = app.Nodes.insert(app.Nodes.clone(child.id)!, app.Nodes.root().id);
    expect(moved).not.toBeNull();
    expect(app.Nodes.children(app.Nodes.root().id).length).toBeGreaterThanOrEqual(2);

    expect(app.Nodes.remove(child.id)).toBe(true);
    expect(app.Nodes.get(child.id)).toBeNull();
  });
});

describe('B. 选中 / 画布 / 弹窗 / 主题 / 样式集 / Trait', () => {
  it('Selection：设置、清空、变更通知，root 不能选', () => {
    const { app } = mount();
    const node = createElementNode('div', { children: [] });
    app.currentProject().pages[0].root.children = [node];
    app.Canvas.refresh();

    const listener = vi.fn();
    const off = app.Selection.onChange(listener);
    expect(app.Selection.set(node.id)).toBe(true);
    expect(app.Selection.get()).toBe(node.id);
    expect(listener).toHaveBeenCalledWith(node.id);
    expect(app.Selection.set(app.Nodes.root().id)).toBe(false);
    expect(app.Selection.clear()).toBe(true);
    expect(app.Selection.get()).toBeNull();
    off();
  });

  it('Canvas：取画布、切设备、重绘', () => {
    const { app } = mount();
    expect(app.Canvas.getFrame()).not.toBeNull();
    expect(app.Canvas.getDevice()).toBe('auto');
    expect(app.Canvas.setDevice('md')).toBe(true);
    expect(app.Canvas.getDevice()).toBe('md');
    expect(app.Canvas.setDevice('nope')).toBe(false);
    app.Canvas.refresh();
    expect(app.Canvas.getSize().width).toBeGreaterThanOrEqual(0);
  });

  it('Modal：打开、替换内容、关闭', () => {
    const { app } = mount();
    expect(app.Modal.isOpen()).toBe(false);
    const body = app.Modal.open({ title: '测试', content: '<p>hi</p>' });
    expect(app.Modal.isOpen()).toBe(true);
    expect(body.innerHTML).toContain('hi');
    app.Modal.setContent('<p>changed</p>');
    expect(body.innerHTML).toContain('changed');
    app.Modal.close();
    expect(app.Modal.isOpen()).toBe(false);
    expect(document.querySelector('.wp-api-modal-overlay')).toBeNull();
  });

  it('Theme：按路径读写、切方案、套预设、重置', () => {
    const { app } = mount();
    const primary = app.Theme.getValue('colors.primary');
    expect(primary).toMatch(/#/);
    expect(app.Theme.set('scheme', 'dark')).toBe(true);
    expect(app.Theme.get().scheme).toBe('dark');
    expect(app.Theme.setMany({ 'body.fontSize': '18px', 'border.radius': '12px' })).toBe(true);
    expect(app.Theme.getValue('body.fontSize')).toBe('18px');
    expect(app.Theme.presets().length).toBeGreaterThan(3);
    const presetId = app.Theme.presets()[0].id;
    expect(app.Theme.applyPreset(presetId)).toBe(true);
    expect(app.Theme.currentPreset()?.id).toBe(presetId);
    app.Theme.reset();
    expect(app.Theme.getValue('scheme')).toBe('light');
  });

  it('Styles：页面 / 全局规则的新增、校验、删除', () => {
    const { app } = mount();
    expect(app.Styles.set({ selector: '.hero', decls: { color: '#0f766e' } })).toBe(true);
    expect(app.Styles.get('.hero')?.decls.color).toBe('#0f766e');
    expect(app.Styles.set({ selector: '}body', decls: { color: 'red' } })).toBe(false);
    expect(app.Styles.set({ selector: '.hero', decls: { nope: '1' } })).toBe(false);
    expect(app.Styles.set({ selector: '.site', decls: { 'font-size': '16px' } }, 'global')).toBe(true);
    expect(app.Styles.list('global').length).toBe(1);
    expect(app.Styles.remove('.hero')).toBe(true);
    expect(app.Styles.remove('.hero')).toBe(false);
  });

  it('Traits：注册字段、读写节点属性', () => {
    const { app } = mount();
    app.Traits.register('img', [{ key: 'data-test', label: '测试', type: 'text' }]);
    expect(app.Traits.fields('img').some((field) => field.key === 'data-test')).toBe(true);

    const image = createElementNode('img', { attrs: {} });
    app.currentProject().pages[0].root.children = [image];
    expect(app.Traits.set(image.id, 'data-test', 'yes')).toBe(true);
    expect(app.Traits.get(image.id, 'data-test')).toBe('yes');
    expect(app.Traits.remove(image.id, 'data-test')).toBe(true);
    expect(app.Traits.get(image.id, 'data-test')).toBeNull();

    expect(app.Traits.unregister('img', 'data-test')).toBe(true);
    expect(app.Traits.fields('img').some((field) => field.key === 'data-test')).toBe(false);
  });
});

describe('C. 命令 / 片段 / 设备 / 状态 / 组件能力', () => {
  it('Commands：注册、运行、查询、注销', () => {
    const { app } = mount();
    const run = vi.fn(() => 42);
    expect(app.Commands.add('api:test', { label: '测试命令', run })).toBe(true);
    expect(app.Commands.has('api:test')).toBe(true);
    const result = app.Commands.run('api:test', { a: 1 });
    expect(result.ok).toBe(true);
    expect(result.result).toBe(42);
    expect(run).toHaveBeenCalled();
    expect(app.Commands.getAll().some((item) => item.id === 'api:test')).toBe(true);
    expect(app.Commands.run('api:missing').missing).toBe(true);
    expect(app.Commands.remove('api:test')).toBe(true);
  });

  it('Blocks：分类与片段查询', () => {
    const { app } = mount();
    const categories = app.Blocks.getCategories();
    expect(categories.length).toBeGreaterThan(0);
    expect(app.Blocks.getAll().length).toBeGreaterThan(0);
    expect(app.Blocks.byCategory(categories[0].id).length).toBeGreaterThan(0);
    expect(app.Blocks.get('nope')).toBeNull();
  });

  it('Devices：自定义设备增删改 + 切换预览档', () => {
    const { app, project } = mount();
    const dispose = app.Devices.add({ id: 'api-x', label: '自定义', media: '', range: '', width: 900 });
    expect(app.Devices.get('api-x')?.width).toBe(900);
    expect(project.customDevices?.some((device) => device.id === 'api-x')).toBe(true);
    expect(app.Devices.update('api-x', { width: 960, label: '自定义2' })).toBe(true);
    expect(app.Devices.get('api-x')?.width).toBe(960);
    expect(app.Devices.setSelected('api-x')).toBe(true);
    expect(app.Devices.getSelected()?.id).toBe('api-x');
    expect(app.Devices.size().width).toBe(960);
    expect(app.Devices.remove('api-x')).toBe(true);
    expect(app.Devices.get('api-x')).toBeNull();
    expect(project.customDevices ?? []).toEqual([]);
    expect(app.Devices.remove('sm')).toBe(false);
    dispose();
  });

  it('页面设置不再渲染设备配置表单（设备只走 API）', () => {
    const { host } = mount();
    expect(host.querySelector('#wp-device-add')).toBeNull();
    expect(host.querySelector('.wp-device-row')).toBeNull();
  });

  it('顶栏动作组在舞台栏；自定义按钮支持 icon / order / danger / 显隐', () => {
    const { app, host } = mount();
    expect(host.querySelector('.wp-header .wp-actions')).toBeNull();
    expect(host.querySelector('.wp-stage-bar .wp-actions')).not.toBeNull();
    expect(host.querySelector('#wp-undo')?.closest('.wp-stage-bar')).not.toBeNull();

    const offLabel = app.addHeaderButton({ id: 'label-only', label: '标签', order: 10, onClick: () => undefined });
    const offIcon = app.addHeaderButton({
      id: 'icon-only',
      label: '图标按钮',
      icon: '<svg data-test-icon="1"></svg>',
      order: 1,
      danger: true,
      onClick: () => undefined
    });
    const slot = host.querySelector<HTMLElement>('#wp-header-slot')!;
    const buttons = [...slot.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons).toHaveLength(2);
    expect(buttons[0].querySelector('[data-test-icon="1"]')).not.toBeNull();
    expect(buttons[0].textContent?.trim()).toBe('');
    expect(buttons[0].getAttribute('title')).toBe('图标按钮');
    expect(buttons[0].dataset.slotDanger).toBe('1');
    expect(buttons[1].textContent?.trim()).toBe('标签');

    expect(app.setHeaderButtonVisible('icon-only', false)).toBe(true);
    expect(slot.querySelectorAll('button')).toHaveLength(1);
    expect(app.setHeaderButtonVisible('icon-only', true)).toBe(true);
    expect(slot.querySelectorAll('button')).toHaveLength(2);
    expect(app.setHeaderButtonVisible('paste', false)).toBe(true);
    expect(host.querySelector<HTMLElement>('#wp-paste')?.hidden).toBe(true);
    expect(app.setHeaderButtonVisible('paste', true)).toBe(true);
    expect(host.querySelector<HTMLElement>('#wp-paste')?.hidden).toBe(false);
    expect(app.setHeaderButtonVisible('nope', true)).toBe(false);

    offLabel();
    offIcon();
  });

  it('addHeaderButton 拒绝空内容与内建 id', () => {
    const { app } = mount();
    expect(() => app.addHeaderButton({ id: 'empty', onClick: () => undefined })).toThrow(/icon 或 label/);
    expect(() => app.addHeaderButton({ id: 'undo', label: '撤销', onClick: () => undefined })).toThrow(/冲突/);
  });

  it('顶栏图标按钮启动后仍带提示文案（不被受限闸门清空）', () => {
    const { host } = mount();
    const paste = host.querySelector<HTMLButtonElement>('#wp-paste')!;
    expect(paste.disabled).toBe(false);
    expect(paste.title).not.toBe('');
    expect(paste.title).toBe(paste.getAttribute('aria-label'));
  });

  it('getState 与组件能力运行时改', () => {
    const { app } = mount();
    app.Nodes.add('div');
    const state = app.getState();
    expect(state.pageCount).toBe(1);
    expect(state.nodeCount).toBeGreaterThanOrEqual(2);
    expect(state.device).toBe('auto');
    expect(state.canUndo).toBe(true);
    expect(state.modalOpen).toBe(false);

    expect(app.setComponentCapabilities('carousel', { copyable: false })).toBe(true);
    expect(app.componentTypeOf(app.Nodes.root().id)?.id).toBe('container');
    expect(app.setComponentCapabilities('carousel', { copyable: true })).toBe(true);
    expect(app.setComponentCapabilities('missing-type', { copyable: false })).toBe(false);
  });
});
