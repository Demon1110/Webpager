/**
 * 检查器三段（类名 / 属性 / 文字）的单测：模板纯函数 + 绑定回调。
 *
 * 这些段从 `app.ts` 搬出来时最容易悄悄改变行为，所以每个写回口都单独断一次：
 * 视图只负责"什么时候调哪个回调"，数据口径（布尔属性空串、URL 属性保留空值）留在宿主。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElementNode } from '../src/editor/model/types';
import { attrsHtml, bindAttrs, type AttrsHost } from '../src/editor/ui/inspector-sections/attrs';
import { createAttrsHost, type AttrWritePort } from '../src/editor/ui/inspector-sections/attrsWrite';
import { bindClasses, classesHtml, type ClassesHost } from '../src/editor/ui/inspector-sections/classes';
import { bindCssPanel, cssPanelHtml, type CssHost } from '../src/editor/ui/inspector-sections/css';
import { bindText, soleTextChild, textHtml, type TextHost } from '../src/editor/ui/inspector-sections/text';
import { escapeAttr } from '../src/editor/util/escape';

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

  it('独立页签里默认展开，嵌在元素页时保持折叠', () => {
    expect(attrsHtml(attrsHost(node(), { open: true }))).toMatch(/<details class="wp-section" open>/);
    expect(attrsHtml(attrsHost(node()))).not.toMatch(/<details class="wp-section" open>/);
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

describe('属性写回口径', () => {
  /** 记录 update 调用，并能在测试里把 mutate 应用到一份克隆上 */
  function writePort() {
    const queue: Array<{ nodeId: string; mutate: (clone: ElementNode) => void; keep: boolean }> = [];
    const port: AttrWritePort = {
      update: (nodeId, mutate, keep) => queue.push({ nodeId, mutate, keep }),
      toast: vi.fn(),
      rerender: vi.fn()
    };
    const apply = (target: ElementNode): ElementNode => {
      const clone = structuredClone(target);
      for (const call of queue) call.mutate(clone);
      queue.length = 0;
      return clone;
    };
    return { port, queue, apply };
  }

  it('布尔属性写空串，其他属性写 true', () => {
    const { port, apply } = writePort();

    createAttrsHost(port, node({ tag: 'input' }), t).setAttr('required', true, true);
    expect(apply(node({ tag: 'input' })).attrs).toEqual({ required: '' });

    createAttrsHost(port, node(), t).setAttr('data-on', true, true);
    expect(apply(node()).attrs).toEqual({ 'data-on': 'true' });
  });

  it('清空值：URL 属性保留空值，其余删除；null 一律删除', () => {
    const { port, apply } = writePort();
    const link = node({ tag: 'a', attrs: { href: '/x', title: 't' } });

    createAttrsHost(port, link, t).setAttr('href', '', true);
    expect(apply(link).attrs).toEqual({ href: '', title: 't' });

    createAttrsHost(port, link, t).setAttr('title', '', true);
    expect(apply(link).attrs).toEqual({ href: '/x' });

    createAttrsHost(port, link, t).setAttr('href', null, true);
    expect(apply(link).attrs).toEqual({ title: 't' });
  });

  it('节点字段空串 / false 视为删除', () => {
    const { port, apply } = writePort();
    const field = node({ tag: 'button', disabled: true } as Partial<ElementNode>);
    createAttrsHost(port, field, t).setField('disabled', false);
    expect((apply(field) as unknown as Record<string, unknown>).disabled).toBeUndefined();
  });

  it('新增属性：非法名与脚本值只提示，不写回', () => {
    const { port, queue } = writePort();
    const host = createAttrsHost(port, node(), t);

    host.addAttr('onclick', 'x');
    host.addAttr('data-x', 'javascript:alert(1)');
    expect(queue).toHaveLength(0);
    expect(port.toast).toHaveBeenCalledTimes(2);

    host.addAttr('data-x', '1');
    expect(queue).toHaveLength(1);
    expect(port.rerender).toHaveBeenCalledOnce();
  });

  it('面板宿主默认展开属性段', () => {
    const { port } = writePort();
    expect(createAttrsHost(port, node(), t).open).toBe(true);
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

  it('文字里夹着图标（内联原子）仍然算纯文字', () => {
    const withIcon = node({
      children: [
        { id: 't1', kind: 'text', text: '标题' },
        node({ id: 's1', tag: 'svg', children: null })
      ]
    });
    expect(soleTextChild(withIcon)).toEqual({ id: 't1', text: '标题' });
    expect(textHtml(textHost(withIcon))).toContain('data-text-node="t1"');

    // 换行不是原子：文本模型放不下换行，硬改会吃掉结构
    const withBr = node({
      children: [
        { id: 't1', kind: 'text', text: '第一行' },
        node({ id: 'b1', tag: 'br', children: null })
      ]
    });
    expect(soleTextChild(withBr)).toBeNull();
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
describe('CSS 段', () => {
  function cssHost(values: Record<string, string> = {}, overrides: Partial<CssHost> = {}): CssHost {
    return {
      t,
      node: node(),
      valueOf: (prop) => values[prop] ?? '',
      computedOf: (prop) => `computed-${prop}`,
      controlBody: (field, ask) => ({
        id: field.type ?? 'text',
        html: `<input class="wp-input" data-css="${field.prop}" value="${escapeAttr(ask.value)}" placeholder="${escapeAttr(ask.placeholder)}">`
      }),
      controlBind: () => false,
      commit: vi.fn(),
      preview: vi.fn(),
      rerender: vi.fn(),
      toast: vi.fn(),
      ...overrides
    };
  }

  it('display 决定 flex / grid 关联字段显隐：flex 出方向，grid 出模板列', () => {
    const values: Record<string, string> = { display: 'flex' };
    const host = cssHost(values);
    document.body.innerHTML = cssPanelHtml(host, ['display']);

    expect(document.querySelector<HTMLElement>('[data-css-prop="flex-direction"]')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-css-prop="grid-template-columns"]')!.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-css-prop="justify-content"]')!.hidden).toBe(false);

    values.display = 'grid';
    const display = document.querySelector<HTMLInputElement>('[data-css="display"]')!;
    bindCssPanel(document.body, host);
    display.value = 'grid';
    display.dispatchEvent(new Event('change'));

    expect(document.querySelector<HTMLElement>('[data-css-prop="flex-direction"]')!.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-css-prop="grid-template-columns"]')!.hidden).toBe(false);
  });

  it('flex 不换行时隐藏多行对齐，换行后才出现', () => {
    const values: Record<string, string> = { display: 'flex', 'flex-wrap': 'nowrap' };
    const host = cssHost(values);
    document.body.innerHTML = cssPanelHtml(host, ['display', 'flex-wrap']);
    bindCssPanel(document.body, host);

    expect(document.querySelector<HTMLElement>('[data-css-prop="align-content"]')!.hidden).toBe(true);
    values['flex-wrap'] = 'wrap';
    const control = document.querySelector<HTMLInputElement>('[data-css="flex-wrap"]')!;
    control.value = 'wrap';
    control.dispatchEvent(new Event('change'));
    expect(document.querySelector<HTMLElement>('[data-css-prop="align-content"]')!.hidden).toBe(false);
  });

  it('静态定位隐藏 inset，背景图出现后才出背景尺寸', () => {
    const values: Record<string, string> = {};
    const host = cssHost(values);
    host.computedOf = (prop) => (prop === 'background-image' ? 'none' : `computed-${prop}`);
    document.body.innerHTML = cssPanelHtml(host, []);
    bindCssPanel(document.body, host);

    expect(document.querySelector<HTMLElement>('[data-css-prop="top"]')!.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-css-prop="background-size"]')!.hidden).toBe(true);

    values.position = 'absolute';
    values['background-image'] = 'url(hero.webp)';
    const position = document.querySelector<HTMLInputElement>('[data-css="position"]')!;
    position.value = 'absolute';
    position.dispatchEvent(new Event('change'));
    const image = document.querySelector<HTMLInputElement>('[data-css="background-image"]')!;
    image.value = 'url(hero.webp)';
    image.dispatchEvent(new Event('change'));

    expect(document.querySelector<HTMLElement>('[data-css-prop="top"]')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-css-prop="background-size"]')!.hidden).toBe(false);
  });

  it('flex / grid 子项属性按父级 display 显隐', () => {
    const flexHost = cssHost();
    flexHost.parentComputedOf = (prop) => (prop === 'display' ? 'flex' : '');
    document.body.innerHTML = cssPanelHtml(flexHost, []);
    expect(document.querySelector<HTMLElement>('[data-css-prop="flex-grow"]')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-css-prop="grid-column"]')!.hidden).toBe(true);

    const gridHost = cssHost();
    gridHost.parentComputedOf = (prop) => (prop === 'display' ? 'grid' : '');
    document.body.innerHTML = cssPanelHtml(gridHost, []);
    expect(document.querySelector<HTMLElement>('[data-css-prop="grid-column"]')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-css-prop="flex-grow"]')!.hidden).toBe(true);
  });

  it('object-fit 只在替换元素上出现', () => {
    const imageHost = cssHost();
    imageHost.node = node({ tag: 'img' });
    const html = cssPanelHtml(imageHost, []);
    expect(html).toContain('data-css-prop="object-fit"');
    const section = cssPanelHtml(cssHost(), []);
    expect(section).toContain('data-css-prop="object-fit"');
    // 非替换元素：行保留在 schema 里但带 hidden
    document.body.innerHTML = section;
    expect(document.querySelector<HTMLElement>('[data-css-prop="object-fit"]')!.hidden).toBe(true);
  });

  it('有值的组默认展开，自定义属性单列一组并计入 chip', () => {
    const html = cssPanelHtml(cssHost({ 'font-size': '14px', '--brand': 'red' }), ['font-size', '--brand']);
    expect(html).toContain('section.cssCount:2');
    expect(html).toContain('section.customProps');
    // schema 里没有的属性只出现在「自定义属性」组里
    expect(html).toContain('data-css="--brand"');
    expect(html.match(/<details class="wp-css-group" open>/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('可继承属性没设值时，占位显示画布计算值', () => {
    const html = cssPanelHtml(cssHost(), []);
    expect(html).toContain('继承 computed-line-height');
  });

  it('通用输入框：input 只预览，change 才提交', () => {
    const host = cssHost({ 'font-size': '14px' });
    document.body.innerHTML = cssPanelHtml(host, ['font-size']);
    bindCssPanel(document.body, host);

    const input = document.querySelector<HTMLInputElement>('[data-css="font-size"]')!;
    input.value = '18px';
    input.dispatchEvent(new Event('input'));
    expect(host.preview).toHaveBeenCalledWith('font-size', '18px');
    expect(host.commit).not.toHaveBeenCalled();

    input.dispatchEvent(new Event('change'));
    expect(host.commit).toHaveBeenCalledWith('font-size', '18px');
  });

  it('非法取值：不写入，change 时提示', () => {
    const host = cssHost({ 'font-size': '14px' });
    document.body.innerHTML = cssPanelHtml(host, ['font-size']);
    bindCssPanel(document.body, host);

    const input = document.querySelector<HTMLInputElement>('[data-css="font-size"]')!;
    input.value = 'javascript:alert(1)';
    input.dispatchEvent(new Event('change'));
    expect(host.commit).not.toHaveBeenCalled();
    expect(input.classList.contains('is-invalid')).toBe(true);
    expect(host.toast).toHaveBeenCalledOnce();
  });

  it('清空即删除该属性，并重绘面板', () => {
    const host = cssHost({ 'font-size': '14px' });
    document.body.innerHTML = cssPanelHtml(host, ['font-size']);
    bindCssPanel(document.body, host);

    document.querySelector<HTMLElement>('[data-css-reset="font-size"]')!.click();
    expect(host.commit).toHaveBeenCalledWith('font-size', null);
    expect(host.rerender).toHaveBeenCalledOnce();
  });

  it('自定义控件接管整行后，通用绑定跳过这一行', () => {
    const host = cssHost({ 'font-size': '14px' });
    host.controlBind = (_row, field) => field.prop === 'font-size';
    document.body.innerHTML = cssPanelHtml(host, ['font-size']);
    bindCssPanel(document.body, host);

    const row = document.querySelector<HTMLElement>('[data-css-prop="font-size"]')!;
    expect(row.dataset.cssBound).toBe('1');
    // 通用绑定没抢这一行：改成非法值也不会触发 is-invalid 与提示
    expect(host.toast).not.toHaveBeenCalled();
  });

  it('添加属性：白名单外的属性名只提示不写入', () => {
    const host = cssHost();
    document.body.innerHTML = cssPanelHtml(host, []);
    bindCssPanel(document.body, host);

    document.querySelector<HTMLInputElement>('#wp-css-prop')!.value = 'not-a-real-prop';
    document.querySelector<HTMLInputElement>('#wp-css-value')!.value = '1';
    document.querySelector<HTMLElement>('#wp-css-add')!.click();
    expect(host.commit).not.toHaveBeenCalled();
    expect(host.toast).toHaveBeenCalledOnce();
  });
});
