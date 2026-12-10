import { describe, expect, it } from 'vitest';
import { canStartText, soleTextChild } from '../src/editor/ui/inspector-sections/text';
import type { ElementNode } from '../src/editor/model/types';

/** 造一个元素节点：只关心 tag 与 children，其余字段按默认值补 */
function el(tag: string, children: ElementNode['children'] = []): ElementNode {
  return { kind: 'element', id: `n_${tag}`, tag, attrs: {}, classList: [], children, fragment: null };
}

describe('空节点能不能就地起字', () => {
  it('空 p / h1 / span / button 都算', () => {
    for (const tag of ['p', 'h1', 'h3', 'span', 'button', 'a', 'li']) {
      expect(canStartText(el(tag)), tag).toBe(true);
    }
  });

  it('容器类不给起字：空 div / section / ul 继续当容器用', () => {
    for (const tag of ['div', 'section', 'ul', 'table', 'nav']) {
      expect(canStartText(el(tag)), tag).toBe(false);
    }
  });

  it('已经有子节点的不是「空节点」', () => {
    expect(canStartText(el('p', [{ kind: 'text', id: 'n_t', text: '已有文字' }]))).toBe(false);
  });

  it('只有图标 / 图片这类内联原子的，仍算起字起点', () => {
    expect(canStartText(el('h1', [el('svg')]))).toBe(true);
    expect(canStartText(el('p', [el('svg'), el('img')]))).toBe(true);
    // 夹了真正的结构子节点就不行，文字从哪里插都是猜
    expect(canStartText(el('p', [el('span', [{ kind: 'text', id: 'n_t2', text: 'x' }])]))).toBe(false);
  });

  it('标签名大小写不影响判断', () => {
    expect(canStartText(el('P'))).toBe(true);
  });

  it('有文本子节点时 soleTextChild 才给 id，空节点返回 null', () => {
    expect(soleTextChild(el('p'))).toBeNull();
    expect(soleTextChild(el('p', [{ kind: 'text', id: 'n_t', text: '文案' }]))).toEqual({ id: 'n_t', text: '文案' });
  });
});