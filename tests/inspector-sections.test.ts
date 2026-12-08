/**
 * 检查器三段（类名 / 属性 / 文字）的单测：模板纯函数 + 绑定回调。
 *
 * 这些段从 `app.ts` 搬出来时最容易悄悄改变行为，所以每个写回口都单独断一次：
 * 视图只负责"什么时候调哪个回调"，数据口径（布尔属性空串、URL 属性保留空值）留在宿主。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElementNode } from '../src/editor/model/types';
import { attrsHtml, bindAttrs, type AttrsHost } from '../src/editor/ui/inspector-sections/attrs';
import { bindClasses, classesHtml, type ClassesHost } from '../src/editor/ui/inspector-sections/classes';
import { bindText, soleTextChild, textHtml, type TextHost } from '../src/editor/ui/inspector-sections/text';

const t = (path: string, params?: Record<string, string | number>) =>
  params?.count !== undefined ? `${path}:${params.count}` : path;

function node(overrides: Partial<ElementNode> = {}): ElementNode {
  return {
    id: 'n1',
    kind: 'element',
    tag: 'section',
    attrs: {},
    classList: [],
    ...overrides
  } as ElementNode;
}

function classesHost(target: ElementNode, overrides: Partial<ClassesHost> = {}): ClassesHost {
  return {
    t,
    node: target,
    restricted: false,
    isPageRoot: false,
    applyClasses: vi.fn(),
    toast: vi.fn(),
    ...overrides
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('类名段', () => {
  it('列出 token，未识别的标 unknown 并给提示', () => {
    const html = classesHtml(classesHost(node({ classList: ['flex', 'zzz-not-a-class'] })));
    expect(html).toContain('data-token="flex"');
    expect(html).toContain('data-kind="unknown"');
    expect(html).toContain('运行时未识别');
  });

  it('页面根节点不给输入框', () => {
    const html = classesHtml(classesHost(node(), { isPageRoot: true }));
    expect(html).not.toContain('wp-class-input');
    expect(html).toContain('wp-page');
  });

  it('受限模式禁用输入与按钮', () => {
    const html = classesHtml(classesHost(node(), { restricted: true }));
    expect(html.match(/disabled/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('受限模式');
  });

  it('回车添加类名：合并后一次写回', () => {
    const target = node({ classList: ['flex'] });
    const host = classesHost(target);
    document.body.innerHTML = classesHtml(host);
    bindClasses(document.body, host);

    const input = document.querySelector<HTMLInputElement>('#wp-class-input')!;
    input.value = 'md:p-4 hover:bg-teal-600';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(host.applyClasses).toHaveBeenCalledTimes(1);
    expect(host.applyClasses).toHaveBeenCalledWith('n1', ['flex', 'md:p-4', 'hover:bg-teal-600']);
  });

  it('同组冲突以后加的为准，并提示替换', () => {
    const target = node({ classList: ['p-2'] });
    const host = classesHost(target);
    document.body.innerHTML = classesHtml(host);
    bindClasses(document.body, host);

    const input = document.querySelector<HTMLInputElement>('#wp-class-input')!;
    input.value = 'p-6';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    const tokens = (host.applyClasses as ReturnType<typeof vi.fn>).mock.calls[0][1] as string[];
    expect(tokens).toContain('p-6');
    expect(tokens).not.toContain('p-2');
    expect(host.toast).toHaveBeenCalledWith(expect.stringContaining('同组已替换'));
  });

  it('点 ✕ 移除某个 token', () => {
    const target = node({ classList: ['flex', 'gap-2'] });
    const host = classesHost(target);
    document.body.innerHTML = classesHtml(host);
    bindClasses(document.body, host);

    document.querySelector<HTMLElement>('[data-token-remove="flex"]')!.click();
    expect(host.applyClasses).toHaveBeenCalledWith('n1', ['gap-2']);
  });

  it('重复添加只提示、不写回', () => {
    const target = node({ classList: ['flex'] });
    const host = classesHost(target);
    document.body.innerHTML = classesHtml(host);
    bindClasses(document.body, host);

    const input = document.querySelector<HTMLInputElement>('#wp-class-input')!;
    input.value = 'flex';
    document.querySelector<HTMLElement>('#wp-class-add')!.click();

    expect(host.applyClasses).not.toHaveBeenCalled();
    expect(host.toast).toHaveBeenCalledWith('这些类名已经有了');
  });
});

describe('属性段', () => {
  function attrsHost(target: ElementNode, overrides: Partial<AttrsHost> = {}): AttrsHost {
    return {
      t,
      node: target,
      setAttr: vi.fn(),
      setField: vi.fn(),
      addAttr: vi.fn(),
      ...overrides
    };
  }

  it('已知 trait 按类目分组，未登记属性进「其他属性」', () => {
    const html = attrsHtml(attrsHost(node({ attrs: { id: 'hero', 'data-custom': 'x' } })));
    expect(html).toContain('wp-attr-group');
    expect(html).toContain('data-attr="data-custom"');
    expect(html).toContain('data-attr-reset="data-custom"');
  });

  it('布尔 trait 渲染成 checkbox', () => {
    const html = attrsHtml(attrsHost(node({ tag: 'input', attrs: { type: 'checkbox' } })));
    expect(html).toContain('type="checkbox"');
  });

  it('改属性走 setAttr，且保留检查器', () => {
    const target = node({ attrs: { id: 'hero' } });
    const host = attrsHost(target);
    document.body.innerHTML = attrsHtml(host);
    bindAttrs(document.body, host);

    const input = document.querySelector<HTMLInputElement>('[data-attr="id"]')!;
    input.value = 'main';
    input.dispatchEvent(new Event('change'));
    expect(host.setAttr).toHaveBeenCalledWith('id', 'main', true);
  });

  it('重置按钮用 null 表示删除', () => {
    const target = node({ attrs: { id: 'hero', 'data-custom': 'x' } });
    const host = attrsHost(target);
    document.body.innerHTML = attrsHtml(host);
    bindAttrs(document.body, host);

    document.querySelector<HTMLElement>('[data-attr-reset="data-custom"]')!.click();
    expect(host.setAttr).toHaveBeenCalledWith('data-custom', null, true);
  });

  it('新增属性：属性名转小写后交给宿主校验', () => {
    const host = attrsHost(node());
    document.body.innerHTML = attrsHtml(host);
    bindAttrs(document.body, host);

    document.querySelector<HTMLInputElement>('#wp-attr-key')!.value = '  Data-Foo ';
    document.querySelector<HTMLInputElement>('#wp-attr-value')!.value = ' bar ';
    document.querySelector<HTMLElement>('#wp-attr-add')!.click();
    expect(host.addAttr).toHaveBeenCalledWith('data-foo', 'bar');
  });
});

describe('文字段', () => {
  function textHost(target: ElementNode): TextHost {
    return { t, node: target, previewText: vi.fn(), commitText: vi.fn() };
  }

  it('恰好一个文本子节点才出这一段', () => {
    const one = node({ children: [{ id: 't1', kind: 'text', text: '你好' }] });
    expect(soleTextChild(one)).toEqual({ id: 't1', text: '你好' });
    expect(textHtml(textHost(one))).toContain('data-text-node="t1"');

    const two = node({
      children: [
        { id: 't1', kind: 'text', text: 'a' },
        { id: 't2', kind: 'text', text: 'b' }
      ]
    });
    expect(soleTextChild(two)).toBeNull();
    expect(textHtml(textHost(two))).toBe('');
  });

  it('输入只预览，change 才入撤销栈', () => {
    const target = node({ children: [{ id: 't1', kind: 'text', text: '旧' }] });
    const host = textHost(target);
    document.body.innerHTML = textHtml(host);
    bindText(document.body, host);

    const area = document.querySelector<HTMLTextAreaElement>('[data-text-node="t1"]')!;
    area.value = '新';
    area.dispatchEvent(new Event('input'));
    expect(host.previewText).toHaveBeenCalledWith('n1', 't1', '新');
    expect(host.commitText).not.toHaveBeenCalled();

    area.dispatchEvent(new Event('change'));
    expect(host.commitText).toHaveBeenCalledWith('n1', 't1', '新');
  });
});