/**
 * 画布点击的意图优先级。
 *
 * 这段逻辑原来是 `bindChrome` 里 25 行嵌套 `if`，容易「改一个分支挤掉另一个」。
 * 这里按优先级逐条钉住：就地改字 > 明暗按钮 > 锁定图层 > 空白/根 > 选中。
 */
import { describe, expect, it } from 'vitest';
import { resolveCanvasClick } from '../src/editor/ui/canvasClick';
import type { ElementNode, Node } from '../src/editor/model/types';

const ROOT = 'root-1';

function element(over: Partial<ElementNode> = {}): ElementNode {
  return {
    kind: 'element',
    id: 'n1',
    tag: 'div',
    attrs: {},
    classList: [],
    ...over
  } as ElementNode;
}

/** 把一段 HTML 塞进画布容器，返回其中的目标元素 */
function mount(html: string, selector = ''): HTMLElement {
  const box = document.createElement('div');
  box.innerHTML = html;
  document.body.append(box);
  return selector ? box.querySelector<HTMLElement>(selector)! : box;
}

function plan(
  target: HTMLElement,
  over: { rootId?: string; nodes?: Record<string, Node> } = {}
) {
  return resolveCanvasClick({
    target,
    rootId: over.rootId ?? ROOT,
    nodeOf: (nodeId) => over.nodes?.[nodeId] ?? null
  });
}

describe('resolveCanvasClick', () => {
  it('就地改字里的点击一律忽略，且不拦默认行为', () => {
    const host = mount('<div data-wp-id="n1"><div contenteditable="true"><span id="t">字</span></div></div>');
    const result = plan(host.querySelector('#t')!, { nodes: { n1: element() } });
    expect(result.intent.kind).toBe('ignore');
    expect(result.preventDefault).toBe(false);
  });

  it('就地改字优先于锁定图层：改字时点进去只是挪光标', () => {
    const host = mount(
      '<div data-wp-id="n1"><div contenteditable="true"><span id="t">字</span></div></div>'
    );
    const locked = element({ locked: true });
    expect(plan(host.querySelector('#t')!, { nodes: { n1: locked } }).intent.kind).toBe('ignore');
  });

  it('明暗切换按钮只切预览，且始终拦默认行为', () => {
    const host = mount('<button class="wp-theme-toggle"><span id="ico"></span></button>');
    const result = plan(host.querySelector('#ico')!);
    expect(result.intent).toEqual({ kind: 'toggle-scheme' });
    expect(result.preventDefault).toBe(true);
  });

  it('锁定图层：提示解锁，不改选中', () => {
    const host = mount('<div data-wp-id="n1"><span id="t">x</span></div>');
    const result = plan(host.querySelector('#t')!, { nodes: { n1: element({ locked: true }) } });
    expect(result.intent).toEqual({ kind: 'locked' });
    expect(result.preventDefault).toBe(false);
  });

  it('锁定图层里点链接：仍然拦默认行为（不能导航走）', () => {
    const host = mount('<div data-wp-id="n1"><a href="#x" id="link">x</a></div>');
    const result = plan(host.querySelector('#link')!, { nodes: { n1: element({ locked: true }) } });
    expect(result.intent).toEqual({ kind: 'locked' });
    expect(result.preventDefault).toBe(true);
  });

  it('点画布空白 = 回到页面设置', () => {
    const host = mount('<div class="wp-canvas"><span id="blank"></span></div>');
    expect(plan(host.querySelector('#blank')!).intent).toEqual({ kind: 'clear' });
  });

  it('点页面根也等于空白：根不是可编辑元素', () => {
    const host = mount('<div data-wp-id="root-1"><span id="t">x</span></div>');
    const result = plan(host.querySelector('#t')!, { nodes: { 'root-1': element({ id: 'root-1' }) } });
    expect(result.intent).toEqual({ kind: 'clear' });
  });

  it('普通节点：选中它', () => {
    const host = mount('<div data-wp-id="n1"><span id="t">x</span></div>');
    const result = plan(host.querySelector('#t')!, { nodes: { n1: element() } });
    expect(result.intent).toEqual({ kind: 'select', nodeId: 'n1' });
    expect(result.preventDefault).toBe(false);
  });

  it('链接 / 提交按钮 / label 上的点击要拦默认行为，但仍按节点选中', () => {
    const host = mount(
      '<div data-wp-id="n1"><a href="#a" id="a">a</a><button id="b">b</button>' +
        '<label for="x" id="l">l</label><input type="checkbox" id="x"></div>'
    );
    for (const selector of ['#a', '#b', '#l']) {
      const result = plan(host.querySelector(selector)!, { nodes: { n1: element() } });
      expect(result.intent, selector).toEqual({ kind: 'select', nodeId: 'n1' });
      expect(result.preventDefault, selector).toBe(true);
    }
  });

  // 行为收紧：以前会把这个 id 照选进状态树，等于让 selectedId 指向不存在的节点
  it('节点查不到（悬挂 id）：当成空白处理，不抛错', () => {
    const host = mount('<div data-wp-id="ghost"><span id="t">x</span></div>');
    expect(plan(host.querySelector('#t')!).intent).toEqual({ kind: 'clear' });
  });

  it('target 不是元素（文本节点 / null）：忽略', () => {
    expect(resolveCanvasClick({ target: null, rootId: ROOT, nodeOf: () => null }).intent.kind).toBe('ignore');
    const text = document.createTextNode('hi');
    expect(resolveCanvasClick({ target: text, rootId: ROOT, nodeOf: () => null }).intent.kind).toBe('ignore');
  });
});
