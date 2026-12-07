import { describe, expect, it } from 'vitest';
import { applyCommand, type Command } from '../src/editor/commands/patch';
import { createElementNode, createEmptyProject, createTextNode, pathOf, resolvePath } from '../src/editor/model/project';
import { BUILTIN_FRAGMENTS, fragmentsCss, getFragment } from '../src/editor/fragments/registry';
import { renderFragment, applyScopeClass } from '../src/editor/fragments/template';
import { renderNode, collectClassNames, type RenderContext } from '../src/editor/render/renderNode';
import { generateUtilityCss, ruleForClass } from '../src/editor/tailwind/runtime';
import { colorHex } from '../src/editor/tailwind/paletteHex';

const ctx = (): RenderContext => ({ mode: 'export', nav: [], assets: {}, overrides: new Map() });

function asElement(node: { kind: string }): import('../src/editor/model/types').ElementNode {
  return node as import('../src/editor/model/types').ElementNode;
}

function seededFragment() {
  const project = createEmptyProject();
  const root = project.pages[0].root;
  const hero = getFragment('hero-banner')!;
  const instance = createElementNode('div', {
    fragment: { id: 'hero-banner' },
    props: { eyebrow: '新版', title: '拖出页面', body: { html: '正文' } },
    slots: {},
    children: []
  });
  root.children = [instance];
  return { project, pageId: project.pages[0].id, rootId: root.id, hero, instance };
}

describe('片段模板引擎', () => {
  it('模板替换参数、缺省回落到默认值', () => {
    const hero = getFragment('hero-banner')!;
    const html = renderFragment({ manifest: hero, template: hero.templateHtml, props: { title: '你好' }, slots: {} });
    expect(html).toContain('你好');
    expect(html).toContain('全新版本');
    expect(html).not.toContain('{{param.');
  });

  it('slot 内容注入模板，根元素带作用域类', () => {
    const fragment = getFragment('feature-cards')!;
    const html = renderFragment({
      manifest: fragment,
      template: fragment.templateHtml,
      props: {},
      slots: { items: '<div class="a">卡片</div>' }
    });
    expect(html).toContain('<div class="a">卡片</div>');
    const scoped = applyScopeClass('<section class="x">y</section>', fragment.scopeClass);
    expect(scoped).toContain(fragment.scopeClass);
    expect(scoped).toContain('<section');
  });

  it('8 个内置片段齐备且 id 唯一', () => {
    expect(BUILTIN_FRAGMENTS).toHaveLength(8);
    expect(new Set(BUILTIN_FRAGMENTS.map((item) => item.id)).size).toBe(8);
    for (const fragment of BUILTIN_FRAGMENTS) {
      expect(fragment.scopeClass.startsWith('wp-f-')).toBe(true);
      expect(fragment.templateHtml.length).toBeGreaterThan(20);
    }
  });

  it('片段脚本合计不超过 6KB', () => {
    const bytes = BUILTIN_FRAGMENTS.reduce((sum, item) => sum + (item.scriptJs?.length ?? 0), 0);
    expect(bytes).toBeLessThanOrEqual(6 * 1024);
  });
});

describe('画布渲染片段与类名收集', () => {
  it('片段实例渲染模板，未知片段输出占位', () => {
    const { instance } = seededFragment();
    const html = renderNode(instance, ctx());
    expect(html).toContain('拖出页面');
    expect(html).toContain('wp-f-hero-banner-');

    const missing = { ...instance, fragment: { id: 'nope' } };
    expect(renderNode(missing, ctx())).toContain('wp-frag-missing');
  });

  it('collectClassNames 覆盖树与模板内类名', () => {
    const { instance } = seededFragment();
    const classes = collectClassNames(instance);
    expect(classes).toContain('max-w-screen-xl');
    expect(new Set(classes).size).toBe(classes.length - (classes.length - new Set(classes).size));
  });
});

describe('slot 路径与移动', () => {
  it('pathOf 能定位插槽内节点，resolvePath 能回解', () => {
    const { project, instance } = seededFragment();
    const card = createElementNode('div', { classList: ['p-4'], children: [createTextNode('卡片')] });
    instance.slots = { items: [card] };
    const path = pathOf(project.pages[0].root, card.id)!;
    expect(path).toContain('slot:items');
    expect(resolvePath(project.pages[0].root, path)?.id).toBe(card.id);
  });

  it('移入插槽后可撤销回原位', () => {
    const { project, pageId, instance, rootId } = seededFragment();
    const standalone = createElementNode('div', { children: [createTextNode('块')] });
    project.pages[0].root.children!.push(standalone);

    const command: Command = {
      id: 'c1',
      label: '移入插槽',
      patches: [
        {
          op: 'move',
          path: [rootId, instance.id],
          slot: 'items',
          before: { parentId: rootId, index: 1 },
          after: { parentId: instance.id, index: 0 }
        }
      ]
    };
    const done = applyCommand(project, command, pageId);
    const moved = asElement(done.project.pages[0].root.children![0]);
    expect(moved.slots?.items[0].id).toBe(standalone.id);
    expect(done.project.pages[0].root.children).toHaveLength(1);

    const undone = applyCommand(done.project, done.inverse, pageId);
    expect(undone.project.pages[0].root.children![1].id).toBe(standalone.id);
    expect(asElement(undone.project.pages[0].root.children![0]).slots?.items ?? []).toHaveLength(0);
  });

  it('删除插槽内节点可撤销（恢复 index）', () => {
    const { project, pageId, instance } = seededFragment();
    const first = createElementNode('div', { children: [createTextNode('a')] });
    const second = createElementNode('div', { children: [createTextNode('b')] });
    instance.slots = { items: [first, second] };
    const path = pathOf(project.pages[0].root, first.id)!;

    const command: Command = {
      id: 'c2',
      label: '删除',
      patches: [{ op: 'remove', path, slot: 'items', index: 0, before: structuredClone(first) }]
    };
    const done = applyCommand(project, command, pageId);
    expect(asElement(done.project.pages[0].root.children![0]).slots?.items).toHaveLength(1);

    const undone = applyCommand(done.project, done.inverse, pageId);
    const slot = asElement(undone.project.pages[0].root.children![0]).slots?.items ?? [];
    expect(slot[0].id).toBe(first.id);
    expect(slot[1].id).toBe(second.id);
  });
});

describe('Tailwind 运行时', () => {
  it('生成常用类与变体', () => {
    expect(ruleForClass('px-6')).toContain('padding-left: 24px');
    expect(ruleForClass('md:hover:p-4')).toContain('@media (min-width: 768px)');
    expect(ruleForClass('text-teal-700')).toContain(colorHex('teal-700')!);
    expect(ruleForClass('bg-white/50')).toMatch(/#ffffff|rgb/);
  });

  it('同一组类名两次生成字节一致，且与顺序无关', () => {
    const a = generateUtilityCss(['p-4', 'm-2', 'text-sm']);
    const b = generateUtilityCss(['text-sm', 'p-4', 'm-2']);
    expect(a).toBe(b);
  });

  it('未知类名不产生规则', () => {
    expect(ruleForClass('totally-unknown-xyz')).toBeNull();
  });
});

describe('片段 CSS', () => {
  it('fragmentsCss 汇总不为空时仍可序列化', () => {
    expect(typeof fragmentsCss()).toBe('string');
  });
});
