import { describe, expect, it } from 'vitest';
import { BASIC_COMPONENTS } from '../src/editor/fragments/basicComponents';
import { expandFragment, htmlToNodes } from '../src/editor/fragments/expand';
import { BUILTIN_FRAGMENTS } from '../src/editor/fragments/registry';
import type { ElementNode, Node } from '../src/editor/model/types';

function flatten(node: Node, out: ElementNode[] = []): ElementNode[] {
  if (node.kind === 'element') out.push(node);
  if (node.kind === 'element') {
    for (const child of node.children ?? []) flatten(child, out);
  }
  return out;
}

function collectIds(node: Node, out: string[] = []): string[] {
  out.push(node.id);
  if (node.kind === 'element') for (const child of node.children ?? []) collectIds(child, out);
  return out;
}

function textOf(node: Node): string {
  if (node.kind === 'text') return node.text;
  return (node.children ?? []).map(textOf).join('');
}

describe('expandFragment', () => {
  it('内置片段展开成普通节点树，不再带 fragment 引用', () => {
    const fragment = BUILTIN_FRAGMENTS.find((item) => item.id === 'site-header')!;
    const root = expandFragment({ ...fragment, params: fragment.params })!;
    expect(root.fragment).toBeNull();
    expect(root.sourceFragmentId).toBe('site-header');
    expect(root.tag).toBe('header');
    expect(root.children!.length).toBeGreaterThanOrEqual(1);
    expect(flatten(root).length).toBeGreaterThan(2);
    const ids = collectIds(root);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('参数取默认值渲染成文本，且片段样式作用域类挂在根上', () => {
    const fragment = BUILTIN_FRAGMENTS.find((item) => item.id === 'site-header')!;
    const root = expandFragment({ ...fragment, params: fragment.params })!;
    expect(root.classList).toContain(fragment.scopeClass);
    expect(textOf(root)).toContain('我的站点');
  });

  it('空插槽不留 <slot> 标签，但结构容器仍可继续拖入', () => {
    const component = BASIC_COMPONENTS.find((item) => item.id === 'basic-columns')!;
    const root = expandFragment({ ...component, params: component.params })!;
    const html = JSON.stringify(root);
    expect(html).not.toContain('slot');
    // 两栏组件展开后至少 3 个元素（section + 两个栏容器）
    expect(flatten(root).length).toBeGreaterThanOrEqual(3);
  });

  it('每个基础组件都能展开出至少一个元素节点', () => {
    for (const component of BASIC_COMPONENTS) {
      const root = expandFragment({ ...component, params: component.params });
      expect(root, component.id).not.toBeNull();
      expect(flatten(root!).length, component.id).toBeGreaterThan(0);
    }
  });

  it('展开两个实例节点 id 不重复', () => {
    const fragment = BUILTIN_FRAGMENTS[0];
    const a = expandFragment({ ...fragment, params: fragment.params })!;
    const b = expandFragment({ ...fragment, params: fragment.params })!;
    const overlap = collectIds(a).filter((id) => collectIds(b).includes(id));
    expect(overlap).toEqual([]);
  });
});

describe('htmlToNodes', () => {
  it('class / style / 普通属性分别落到 classList / inlineStyle / attrs', () => {
    const [node] = htmlToNodes('<p class="text-lg  font-bold" style="color: #111; margin-top: 8px" title="hi">文本</p>');
    expect(node.kind).toBe('element');
    const el = node as ElementNode;
    expect(el.tag).toBe('p');
    expect(el.classList).toEqual(['text-lg', 'font-bold']);
    expect(el.inlineStyle).toEqual({ color: '#111', 'margin-top': '8px' });
    expect(el.attrs).toEqual({ title: 'hi' });
  });

  it('危险属性与脚本 URL 被剔除，事件处理器不留存', () => {
    const [node] = htmlToNodes('<a href="javascript:alert(1)" onclick="alert(1)" data-wp-id="x">x</a>');
    const el = node as ElementNode;
    expect(el.attrs.href).toBeUndefined();
    expect(el.attrs.onclick).toBeUndefined();
    expect(el.attrs['data-wp-id']).toBeUndefined();
  });

  it('内联 SVG 占位图这种 data:image 保留', () => {
    const src = "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E";
    const [node] = htmlToNodes(`<img src="${src}" alt="">`);
    expect((node as ElementNode).attrs.src).toBe(src);
  });

  it('void 标签不带子节点', () => {
    const [node] = htmlToNodes('<img src="assets/a.webp" alt="a">');
    expect((node as ElementNode).children).toEqual([]);
  });
});
