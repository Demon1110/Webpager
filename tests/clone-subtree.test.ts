import { describe, expect, it } from 'vitest';
import { cloneSubtree, createElementNode, createTextNode } from '../src/editor/model/project';
import type { AnimSpec } from '../src/editor/model/types';

describe('cloneSubtree', () => {
  const anim: AnimSpec = { preset: 'fade-in', trigger: 'hover', delayMs: 100, durationMs: 300, easing: 'linear', once: false };

  it('整棵子树换新 id，结构与内容保留', () => {
    const inner = createTextNode('文字');
    const child = createElementNode('p', { classList: ['text-sm'], children: [inner] });
    const root = createElementNode('section', { classList: ['p-6'], children: [child], anim });

    const copy = cloneSubtree(root);
    expect(copy.id).not.toEqual(root.id);
    if (copy.kind !== 'element' || root.kind !== 'element') throw new Error('expected element');
    expect(copy.children).toHaveLength(1);
    expect(copy.children![0].id).not.toEqual(child.id);
    expect(copy.classList).toEqual(['p-6']);
    expect(copy.anim).toEqual(anim);
    expect(copy.anim).not.toBe(root.anim);
  });

  it('片段实例的参数与插槽也复制', () => {
    const slotChild = createElementNode('span', { children: [createTextNode('slot')] });
    const instance = createElementNode('div', {
      fragment: { id: 'hero-banner' },
      props: { title: '标题' },
      slots: { body: [slotChild] },
      children: []
    });
    const copy = cloneSubtree(instance);
    if (copy.kind !== 'element') throw new Error('expected element');
    expect(copy.props).toEqual({ title: '标题' });
    expect(copy.slots?.body[0].id).not.toEqual(slotChild.id);
    expect(copy.id).not.toEqual(instance.id);
  });
});
