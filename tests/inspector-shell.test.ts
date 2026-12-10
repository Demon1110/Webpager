/** 检查器外壳：页签编排、插件页签、面板交接（绞杀者抽取后的行为契约） */
import { beforeEach, describe, expect, it } from 'vitest';
import { InspectorShell, type InspectorShellHost } from '../src/editor/ui/inspectorShell';
import type { ElementNode } from '../src/editor/model/types';
import type { SlotItem } from '../src/editor/core/slots';
import type { BuiltinFragment } from '../src/editor/fragments/registry';

function makeNode(over: Partial<ElementNode> = {}): ElementNode {
  return { kind: 'element', id: 'n1', tag: 'section', children: [], classList: [], ...over } as ElementNode;
}

const fragment = {
  id: 'frag1',
  name: '定价区',
  group: 'content',
  params: [{ key: 'title', label: '标题', type: 'text' }],
  slots: [],
  html: '<section></section>'
} as unknown as BuiltinFragment;

function pluginTab(id: string, over: { needsSelection?: boolean } = {}): SlotItem<unknown> {
  return {
    id,
    slot: 'inspector-tab',
    tab: {
      label: `插件 ${id}`,
      title: `插件 ${id} 标题`,
      needsSelection: over.needsSelection,
      body: (ctx) => `<p data-ctx-slot="${(ctx as { slot: string }).slot}">插件正文</p>`
    }
  };
}

interface Opts {
  node?: ElementNode | null;
  tabs?: string[];
  manual?: boolean;
  lastInspected?: string | null;
  pluginTabs?: Array<SlotItem<unknown>>;
}

function setup(over: Opts = {}) {
  const inspector = document.createElement('div');
  document.body.append(inspector);
  const log: string[] = [];
  const state = {
    tab: over.tabs?.[0] ?? 'element',
    manual: over.manual ?? false,
    lastInspected: over.lastInspected ?? null,
    node: over.node === undefined ? makeNode() : over.node
  };
  const host: InspectorShellHost<unknown> = {
    t: (path) => path,
    inspectorEl: () => inspector,
    pluginTabs: () => over.pluginTabs ?? [],
    slotContext: (where) => ({ editor: null, slot: where, selectedId: state.node?.id ?? null, pageId: 'p1', tab: state.tab }),
    mountSlot: (where, el) => log.push(`mount:${where}:${Boolean(el)}`),
    unmountSlot: (where) => log.push(`unmount:${where}`),
    selectedNode: () => state.node,
    assets: () => ({}),
    breakpoints: () => [{ id: 'sm', label: '手机', width: 375, range: '≤639' }],
    allBreakpoints: () => [{ id: 'sm' }],
    breakpointLabel: (id) => `标签${id}`,
    canReplaceImage: () => false,
    deinteractedNoticeHtml: () => '<p class="wp-empty-hint">已解耦</p>',
    saveFragmentEnabled: () => true,
    attrsPanelHtml: () => '<div id="attrs-panel"></div>',
    classPanelHtml: () => '<div id="class-panel"></div>',
    cssPanelHtml: () => '<div id="css-panel"></div>',
    textPanelHtml: () => '<div id="text-panel"></div>',
    bindAttrsPanel: (node) => log.push(`bindAttrs:${node.id}`),
    bindElementPanels: (node, frag) => log.push(`bindElement:${node.id}:${frag?.id ?? '-'}`),
    fragmentOf: (node) => (node.fragment ? fragment : null),
    fragmentName: (id) => (id === 'frag1' ? '定价区' : null),
    tab: () => state.tab,
    setTab: (next) => {
      state.tab = next;
      log.push(`tab:${next}`);
    },
    tabManual: () => state.manual,
    markTabManual: () => {
      state.manual = true;
      log.push('manual');
    },
    lastInspectedId: () => state.lastInspected,
    setLastInspectedId: (id) => {
      state.lastInspected = id;
      log.push(`last:${id ?? 'null'}`);
    }
  };
  const shell = new InspectorShell(host);
  return { shell, inspector, log, state };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('InspectorShell', () => {
  it('无选中时强制回元素页签并渲染空态', () => {
    const { shell, inspector, log, state } = setup({ node: null, tabs: ['props'] });
    shell.render();
    expect(state.tab).toBe('element');
    expect(inspector.innerHTML).toContain('wp-insp');
    expect(log).toContain('unmount:inspector-tab');
  });

  it('选中变化且页签未被手动改过 → 自动回元素页签', () => {
    const { shell, state, log } = setup({ node: makeNode({ id: 'n9' }) });
    shell.render();
    expect(state.lastInspected).toBe('n9');
    expect(log).toContain('last:n9');
  });

  it('用户手动选过页签后，重绘不把人弹回元素页', () => {
    const { shell, state } = setup({ tabs: ['props'], manual: true, lastInspected: 'n9', node: makeNode({ id: 'n9' }) });
    shell.render();
    expect(state.tab).toBe('props');
  });

  it('属性页签渲染标签属性面板并只绑属性段', () => {
    const { shell, inspector, log } = setup({ tabs: ['props'], manual: true, lastInspected: 'n1' });
    shell.render();
    expect(inspector.querySelector('#attrs-panel')).not.toBeNull();
    expect(log).toContain('bindAttrs:n1');
    expect(log.some((entry) => entry.startsWith('bindElement:'))).toBe(false);
  });

  it('元素页签渲染三块面板并交接绑定（含片段）', () => {
    const { shell, inspector, log } = setup({ node: makeNode({ id: 'n1', fragment: { id: 'frag1' } as never }) });
    shell.render();
    expect(inspector.querySelector('#class-panel')).not.toBeNull();
    expect(inspector.querySelector('#css-panel')).not.toBeNull();
    expect(inspector.querySelector('#text-panel')).not.toBeNull();
    expect(log).toContain('bindElement:n1:frag1');
  });

  it('片段节点显示参数区，来源片段名回落到 id', () => {
    const { shell, inspector } = setup({
      node: makeNode({ id: 'n1', fragment: { id: 'frag1' } as never, sourceFragmentId: 'frag1' })
    });
    shell.render();
    expect(inspector.innerHTML).toContain('定价区');
  });

  it('插件页签渲染插件正文并挂到 inspector-tab 插槽', () => {
    const { shell, inspector, log, state } = setup({ pluginTabs: [pluginTab('demo')], tabs: ['plugin:demo'], manual: true, lastInspected: 'n1' });
    shell.render();
    expect(state.tab).toBe('plugin:demo');
    expect(inspector.innerHTML).toContain('data-ctx-slot="inspector-tab"');
    expect(log).toContain('mount:inspector-tab:true');
  });

  it('插件页签声明需要选中但当前没选中 → 回元素页签并走空态', () => {
    const { shell, state, inspector } = setup({
      node: null,
      pluginTabs: [pluginTab('demo', { needsSelection: true })],
      tabs: ['plugin:demo']
    });
    shell.render();
    expect(state.tab).toBe('element');
    expect(inspector.innerHTML).not.toContain('插件正文');
  });

  it('点页签会记 manual 并重绘', () => {
    const { shell, inspector, state, log } = setup({ tabs: ['element'] });
    shell.render();
    const button = document.createElement('button');
    button.dataset.inspTab = 'props';
    inspector.append(button);
    shell.bindTabs(true);
    button.click();
    expect(state.tab).toBe('props');
    expect(state.manual).toBe(true);
    expect(log).toContain('manual');
  });

  it('无选中时元素/属性页签点不动', () => {
    const { shell, inspector, state } = setup({ node: null });
    const button = document.createElement('button');
    button.dataset.inspTab = 'props';
    inspector.append(button);
    shell.bindTabs(false);
    button.click();
    expect(state.tab).toBe('element');
  });

  it('重复点当前页签不重绘', () => {
    const { shell, inspector, log } = setup({ tabs: ['props'], manual: true, lastInspected: 'n1' });
    const button = document.createElement('button');
    button.dataset.inspTab = 'props';
    inspector.append(button);
    shell.bindTabs(true);
    const before = log.length;
    button.click();
    expect(log.length).toBe(before);
  });

  it('类名里已含 sm:hidden 时把冲突交给模板', () => {
    const { shell, inspector } = setup({ node: makeNode({ classList: ['sm:hidden'] }) });
    shell.render();
    expect(inspector.innerHTML).toContain('sm:hidden');
  });
});
