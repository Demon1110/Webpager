/** 样式集面板 View：模板生成与交互（绞杀者抽取后的行为契约） */
import { describe, expect, it } from 'vitest';
import { StyleSetPanelView, type StyleScope, type StyleSetPanelHost } from '../src/editor/ui/styleSetPanel';
import { ruleIdOf, type StyleRule } from '../src/editor/model/styleSheet';

function makeHost(initial: Record<StyleScope, StyleRule[]> = { page: [], global: [] }) {
  const rules: Record<StyleScope, StyleRule[]> = {
    page: [...initial.page],
    global: [...initial.global]
  };
  const writes: Array<{ label: string; next: { page?: StyleRule[]; global?: StyleRule[] } }> = [];
  const toasts: string[] = [];
  const host: StyleSetPanelHost = {
    t: (p) => p,
    stylesOf: (scope) => [...rules[scope]],
    commitStyles: (label, next) => {
      writes.push({ label, next });
      if (next.page) rules.page = [...next.page];
      if (next.global) rules.global = [...next.global];
    },
    toast: (s) => toasts.push(s)
  };
  return { host, rules, writes, toasts };
}

describe('StyleSetPanelView', () => {
  it('渲染规则列表与数量角标', () => {
    const { host } = makeHost({ page: [{ id: '.hero', selector: '.hero', decls: { color: '#fff' } }], global: [] });
    const html = new StyleSetPanelView(host).html('page', true);
    expect(html).toContain('data-rule-id=".hero"');
    expect(html).toContain('wp-chip">1</span>');
    expect(html).toContain('<details class="wp-section" open>');
  });

  it('空列表给出提示', () => {
    const { host } = makeHost();
    expect(new StyleSetPanelView(host).html('global')).toContain('还没有规则');
  });

  it('改选择器：合法则写回并改成新 id', () => {
    const { host, writes } = makeHost({ page: [{ id: '.a', selector: '.a', decls: { color: 'red' } }], global: [] });
    const view = new StyleSetPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.html('page');
    view.bind(root, 'page');
    const input = root.querySelector<HTMLInputElement>('[data-rule-selector]')!;
    input.value = '.b';
    input.dispatchEvent(new Event('change'));
    expect(writes).toHaveLength(1);
    expect(writes[0].next.page?.[0]).toMatchObject({ id: ruleIdOf('.b'), selector: '.b' });
  });

  it('非法选择器：toast 并回滚输入值', () => {
    const { host, writes, toasts } = makeHost({ page: [{ id: '.a', selector: '.a', decls: {} }], global: [] });
    const view = new StyleSetPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.html('page');
    view.bind(root, 'page');
    const input = root.querySelector<HTMLInputElement>('[data-rule-selector]')!;
    input.value = '.bad{';
    input.dispatchEvent(new Event('change'));
    expect(writes).toHaveLength(0);
    expect(toasts[0]).toContain('选择器不合法');
    expect(input.value).toBe('.a');
  });

  it('改声明：写回解析后的键值', () => {
    const { host, writes } = makeHost({ page: [{ id: '.a', selector: '.a', decls: { color: 'red' } }], global: [] });
    const view = new StyleSetPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.html('page');
    view.bind(root, 'page');
    const area = root.querySelector<HTMLTextAreaElement>('[data-rule-decls]')!;
    area.value = 'color: blue;\nfont-size: 2rem;';
    area.dispatchEvent(new Event('change'));
    expect(writes[0].next.page?.[0].decls).toEqual({ color: 'blue', 'font-size': '2rem' });
  });

  it('删除规则', () => {
    const { host, writes } = makeHost({ page: [{ id: '.a', selector: '.a', decls: {} }], global: [] });
    const view = new StyleSetPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.html('page');
    view.bind(root, 'page');
    root.querySelector<HTMLElement>('[data-rule-del]')!.click();
    expect(writes[0].next.page).toEqual([]);
  });

  it('新增规则：写回并提示作用域', () => {
    const { host, writes, toasts } = makeHost();
    const view = new StyleSetPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.html('global');
    view.bind(root, 'global');
    root.querySelector<HTMLInputElement>('#wp-rule-selector')!.value = '.new';
    root.querySelector<HTMLTextAreaElement>('#wp-rule-decls')!.value = 'color: teal;';
    root.querySelector<HTMLElement>('#wp-rule-add')!.click();
    expect(writes[0].next.global).toHaveLength(1);
    expect(toasts.join()).toContain('已添加到');
  });

  it('绑定登记 teardown，重复 bind 不累积', () => {
    const { host } = makeHost({ page: [{ id: '.a', selector: '.a', decls: {} }], global: [] });
    const view = new StyleSetPanelView(host);
    const root = document.createElement('div');
    root.innerHTML = view.html('page');
    view.bind(root, 'page');
    const first = view.teardownCount;
    expect(first).toBeGreaterThan(0);
    view.bind(root, 'page');
    expect(view.teardownCount).toBe(first);
  });
});
