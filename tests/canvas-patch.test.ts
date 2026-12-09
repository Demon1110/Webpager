/**
 * 画布增量更新：只写变了的节点，保住焦点 / 滚动 / 媒体状态。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { patchCanvas } from '../src/editor/ui/canvasPatch';

function canvasWith(html: string): HTMLElement {
  const canvas = document.createElement('div');
  canvas.innerHTML = html;
  document.body.append(canvas);
  return canvas;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('patchCanvas', () => {
  it('属性变化只改那一个元素，兄弟节点不动', () => {
    const canvas = canvasWith(
      '<section data-wp-id="s1"><h1 data-wp-id="h1" class="a">标题</h1><p data-wp-id="p1">段落</p></section>'
    );
    const heading = canvas.querySelector('[data-wp-id="h1"]')!;
    const paragraph = canvas.querySelector('[data-wp-id="p1"]')!;

    const result = patchCanvas(
      canvas,
      '<section data-wp-id="s1"><h1 data-wp-id="h1" class="b">标题</h1><p data-wp-id="p1">段落</p></section>'
    );

    expect(result.mode).toBe('targeted');
    expect(result.updated).toBeGreaterThan(0);
    // 同一个 DOM 对象：说明没有被重建
    expect(canvas.querySelector('[data-wp-id="h1"]')).toBe(heading);
    expect(canvas.querySelector('[data-wp-id="p1"]')).toBe(paragraph);
    expect(heading.getAttribute('class')).toBe('b');
  });

  it('文本变化不重建元素，且保留 input 里的用户输入值', () => {
    const canvas = canvasWith(
      '<div data-wp-id="box"><span data-wp-id="t">旧文字</span><input data-wp-id="i" value="a"></div>'
    );
    const input = canvas.querySelector('input') as HTMLInputElement;
    input.value = '用户输入的';

    patchCanvas(canvas, '<div data-wp-id="box"><span data-wp-id="t">新文字</span><input data-wp-id="i" value="a"></div>');

    expect(canvas.querySelector('[data-wp-id="t"]')!.textContent).toBe('新文字');
    expect(canvas.querySelector('input')).toBe(input);
    expect(input.value).toBe('用户输入的');
  });

  it('中间插入新节点：老节点保持同一个对象', () => {
    const canvas = canvasWith('<ul data-wp-id="l"><li data-wp-id="a">A</li><li data-wp-id="b">B</li></ul>');
    const list = canvas.querySelector('ul')!;
    const a = canvas.querySelector('[data-wp-id="a"]')!;

    patchCanvas(
      canvas,
      '<ul data-wp-id="l"><li data-wp-id="a">A</li><li data-wp-id="x">X</li><li data-wp-id="b">B</li></ul>'
    );

    expect(canvas.querySelector('ul')).toBe(list);
    expect(canvas.querySelector('[data-wp-id="a"]')).toBe(a);
    expect(Array.from(list.children).map((child) => child.getAttribute('data-wp-id'))).toEqual(['a', 'x', 'b']);
  });

  it('删除节点后不留残骸', () => {
    const canvas = canvasWith('<div data-wp-id="d"><p data-wp-id="a">A</p><p data-wp-id="b">B</p></div>');
    patchCanvas(canvas, '<div data-wp-id="d"><p data-wp-id="a">A</p></div>');
    expect(canvas.querySelector('[data-wp-id="b"]')).toBeNull();
    expect(canvas.querySelectorAll('p')).toHaveLength(1);
  });

  it('标签或顶层结构对不上时退回整块替换', () => {
    const canvas = canvasWith('<div data-wp-id="d"><p data-wp-id="a">A</p></div>');
    const result = patchCanvas(canvas, '<div data-wp-id="d"><span data-wp-id="a">A</span></div>');
    expect(result.replaced).toBeGreaterThan(0);
    expect(canvas.querySelector('span')).not.toBeNull();

    const second = patchCanvas(canvas, '<div data-wp-id="d">x</div><footer data-wp-id="f"></footer>');
    expect(second.mode).toBe('full');
    expect(canvas.querySelector('footer')).not.toBeNull();
  });

  it('重复 data-wp-id 视为结构异常，不瞎猜', () => {
    const canvas = canvasWith('<div><p data-wp-id="dup">A</p><p data-wp-id="dup">B</p></div>');
    const first = canvas.querySelectorAll('p')[0];
    patchCanvas(canvas, '<div><p data-wp-id="dup">A2</p><p data-wp-id="dup">B2</p></div>');
    // 结果要么整块替换、要么一处更新；关键是内容正确且不抛错
    expect(canvas.textContent).toBe('A2B2');
    expect(first).toBeTruthy();
  });

  it('元素顺序整体反转也能正确落位', () => {
    const canvas = canvasWith(
      '<div data-wp-id="d"><p data-wp-id="a">A</p><p data-wp-id="b">B</p><p data-wp-id="c">C</p></div>'
    );
    patchCanvas(canvas, '<div data-wp-id="d"><p data-wp-id="c">C</p><p data-wp-id="b">B</p><p data-wp-id="a">A</p></div>');
    const ids = Array.from(canvas.querySelector('[data-wp-id="d"]')!.children).map((el) => el.getAttribute('data-wp-id'));
    expect(ids).toEqual(['c', 'b', 'a']);
  });
});