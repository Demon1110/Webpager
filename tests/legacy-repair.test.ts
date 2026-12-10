/**
 * 旧存档的加载期修复（`storage/legacyRepair.ts`）。
 *
 * 从前这两段长在 `app.ts` 里，只能通过「造一个 EditorApp + 塞 localStorage」间接验。
 * 现在输入工程、输出修复条数，直接断言即可。关注点是**幂等**：每次加载都会跑，
 * 跑第二遍必须什么都不改。
 */
import { describe, expect, it } from 'vitest';
import { createComponentRegistry, registerBuiltinComponentTypes } from '../src/editor/model/components';
import { createEmptyProject } from '../src/editor/model/project';
import type { ElementNode, Project } from '../src/editor/model/types';
import { expandLegacyInstances, repairNavPlaceholders } from '../src/editor/storage/legacyRepair';

function el(over: Partial<ElementNode> & { tag: string }): ElementNode {
  return { kind: 'element', id: `n-${Math.random().toString(36).slice(2, 8)}`, attrs: {}, classList: [], ...over } as ElementNode;
}

function projectWith(children: ElementNode[]): Project {
  const project = createEmptyProject('legacy');
  project.pages[0].root.children = children;
  return project;
}

/** 取第 index 个子元素（节点树里 text / element 混排，测试只关心元素） */
function kid(node: { children?: unknown[] } | ElementNode, index: number): ElementNode {
  return ((node as ElementNode).children ?? [])[index] as ElementNode;
}

function registry() {
  const table = createComponentRegistry();
  registerBuiltinComponentTypes(table);
  return table;
}

describe('repairNavPlaceholders', () => {
  it('空 nav 按来源片段补回 data-wp-nav', () => {
    const project = projectWith([
      el({ tag: 'header', sourceFragmentId: 'site-header', children: [el({ tag: 'nav' })] })
    ]);
    expect(repairNavPlaceholders(project)).toBe(1);
    const nav = kid(kid(project.pages[0].root, 0), 0);
    expect(nav.attrs['data-wp-nav']).toBe('inline');
  });

  it('幂等：第二遍不再改动', () => {
    const project = projectWith([
      el({ tag: 'header', sourceFragmentId: 'site-header', children: [el({ tag: 'nav' })] })
    ]);
    expect(repairNavPlaceholders(project)).toBe(1);
    expect(repairNavPlaceholders(project)).toBe(0);
  });

  it('变体沿子树继承：嵌套层级里的空 nav 也能补', () => {
    const project = projectWith([
      el({
        tag: 'header',
        sourceFragmentId: 'site-header',
        children: [el({ tag: 'div', children: [el({ tag: 'nav' })] })]
      })
    ]);
    expect(repairNavPlaceholders(project)).toBe(1);
    const deep = kid(kid(kid(project.pages[0].root, 0), 0), 0);
    expect(deep.attrs['data-wp-nav']).toBe('inline');
  });

  it('有子节点的 nav 是作者写的真导航，不动', () => {
    const project = projectWith([
      el({
        tag: 'header',
        sourceFragmentId: 'site-header',
        children: [el({ tag: 'nav', children: [el({ tag: 'a', attrs: { href: '/x' } })] })]
      })
    ]);
    expect(repairNavPlaceholders(project)).toBe(0);
  });

  it('已有 data-wp-nav 的不覆盖', () => {
    const project = projectWith([
      el({
        tag: 'header',
        sourceFragmentId: 'site-header',
        children: [el({ tag: 'nav', attrs: { 'data-wp-nav': 'drawer' } })]
      })
    ]);
    expect(repairNavPlaceholders(project)).toBe(0);
    expect(kid(kid(project.pages[0].root, 0), 0).attrs['data-wp-nav']).toBe('drawer');
  });

  it('来源片段查不到：整棵子树都不动', () => {
    const project = projectWith([el({ tag: 'div', sourceFragmentId: 'nope', children: [el({ tag: 'nav' })] })]);
    expect(repairNavPlaceholders(project)).toBe(0);
  });
});

describe('expandLegacyInstances', () => {
  it('片段实例展开成普通节点，且不再带 fragment', () => {
    const project = projectWith([
      el({ tag: 'div', fragment: { id: 'site-header' }, props: { title: '我的站', cta: '去' } })
    ]);
    expect(expandLegacyInstances(project, { componentTable: registry(), devices: [] })).toBe(1);
    const expanded = kid(project.pages[0].root, 0);
    expect(expanded.fragment ?? null).toBeNull();
    expect(expanded.tag).toBe('header');
    // 展开结果里导航占位仍保留（导航项来自工程 nav，不落节点树）
    expect(JSON.stringify(expanded)).toContain('data-wp-nav');
  });

  it('展开后 anim 保留在展开根上', () => {
    const anim = { preset: 'fade-in', trigger: 'load', easing: 'ease-out', once: false, delayMs: 0, durationMs: 300 } as const;
    const project = projectWith([el({ tag: 'div', fragment: { id: 'site-header' }, anim: { ...anim } })]);
    expandLegacyInstances(project, { componentTable: registry(), devices: [] });
    expect(kid(project.pages[0].root, 0).anim?.preset).toBe('fade-in');
  });

  it('未知片段：原样保留，不计数', () => {
    const node = el({ tag: 'div', fragment: { id: 'missing' } });
    const project = projectWith([node]);
    expect(expandLegacyInstances(project, { componentTable: registry(), devices: [] })).toBe(0);
    expect(kid(project.pages[0].root, 0).fragment?.id).toBe('missing');
  });

  it('幂等：展开过的树第二遍不再变化', () => {
    const project = projectWith([el({ tag: 'div', fragment: { id: 'site-header' } })]);
    const ctx = { componentTable: registry(), devices: [] };
    expect(expandLegacyInstances(project, ctx)).toBe(1);
    const snapshot = JSON.stringify(project.pages[0].root);
    expect(expandLegacyInstances(project, ctx)).toBe(0);
    expect(JSON.stringify(project.pages[0].root)).toBe(snapshot);
  });

  it('实例的孩子随外层一起被替换，不再单独计入展开数', () => {
    // 以前先递归孩子再展开外层：内层实例被算了两次（展开后又随父节点被丢掉），
    // 于是提示会报出一个并不存在的展开数量。
    const project = projectWith([
      el({ tag: 'div', fragment: { id: 'site-header' }, children: [el({ tag: 'div', fragment: { id: 'site-footer' } })] })
    ]);
    expect(expandLegacyInstances(project, { componentTable: registry(), devices: [] })).toBe(1);
    expect(kid(project.pages[0].root, 0).tag).toBe('header');
  });

  it('slot 里的嵌套实例仍会展开（slot 内容会插进模板）', () => {
    // site-header 没有 slot，这里用带 slot 的片段验：slot 内容必须递归展开
    const project = projectWith([
      el({
        tag: 'div',
        fragment: { id: 'feature-cards' },
        slots: { items: [el({ tag: 'div', fragment: { id: 'site-footer' } })] }
      })
    ]);
    expect(expandLegacyInstances(project, { componentTable: registry(), devices: [] })).toBe(2);
    // 展开后的节点带 `fragment: null` 是正常形状，这里断言的是「没有残留的非空实例」
    expect(JSON.stringify(project.pages[0].root)).not.toMatch(/"fragment":\{/);
  });
});
