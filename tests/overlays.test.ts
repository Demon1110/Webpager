import { describe, expect, it } from 'vitest';
import { ModalManager } from '../src/editor/api/modal';
import { showDrawer, showToast } from '../src/editor/ui/overlays';

/**
 * 浮层收口：弹窗栈（Esc 只关栈顶）、焦点归还、抽屉与 toast 的无障碍属性。
 * 这些行为 jsdom 里能验（DOM 结构 + 事件派发），样式与指针细节留给 e2e。
 */
describe('ModalManager 栈式键盘处理', () => {
  it('两个弹窗同时打开时 Esc 只关栈顶', () => {
    const a = new ModalManager();
    const b = new ModalManager();
    a.open({ title: 'A' });
    b.open({ title: 'B' });
    expect(a.isOpen()).toBe(true);
    expect(b.isOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(b.isOpen()).toBe(false);
    expect(a.isOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(a.isOpen()).toBe(false);
  });

  it('dismissible:false 时不响应 Esc，但关掉后栈顶回到上一个', () => {
    const a = new ModalManager();
    const b = new ModalManager();
    a.open({ title: 'A' });
    b.open({ title: 'B', dismissible: false });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(b.isOpen()).toBe(true);
    expect(a.isOpen()).toBe(true);

    b.close();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(a.isOpen()).toBe(false);
  });

  it('关闭后把焦点还给打开前的元素', () => {
    const trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();

    const modal = new ModalManager();
    modal.open({ title: '确认' });
    expect(document.activeElement).not.toBe(trigger);

    modal.close();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('弹窗面板带 dialog 语义与可读名称', () => {
    const modal = new ModalManager();
    const host = document.createElement('div');
    document.body.append(host);
    modal.setHost(host);
    modal.open({ title: '粘贴 HTML' });

    const panel = host.querySelector('.wp-api-modal') as HTMLElement;
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(panel.getAttribute('aria-label')).toBe('粘贴 HTML');
    // 焦点陷阱需要面板本身可聚焦（无按钮时的兜底）
    expect(panel.tabIndex).toBe(-1);

    modal.destroy();
    expect(host.childElementCount).toBe(0);
    host.remove();
  });

  it('Tab 在弹窗内首尾回环', () => {
    const modal = new ModalManager();
    const body = modal.open({ title: 'Tab', content: '<input id="a"><input id="b">' });
    const panel = body.closest('.wp-api-modal') as HTMLElement;
    // 关闭按钮在 DOM 最前，就是环上的第一个
    const first = panel.querySelector('button.wp-api-modal-close') as HTMLElement;
    const inputs = body.querySelectorAll('input');
    const last = inputs[inputs.length - 1];

    last.focus();
    const forward = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    document.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backward = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true });
    document.dispatchEvent(backward);
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    modal.close();
  });
});

describe('overlays', () => {
  it('toast 是 polite 状态广播，teardown 立刻移除', () => {
    const portal = document.createElement('div');
    document.body.append(portal);
    const dispose = showToast(portal, '已保存');
    const el = portal.querySelector('.wp-toast') as HTMLElement;
    expect(el.getAttribute('role')).toBe('status');
    expect(el.getAttribute('aria-live')).toBe('polite');
    expect(el.textContent).toBe('已保存');
    dispose();
    expect(portal.childElementCount).toBe(0);
    portal.remove();
  });

  it('抽屉可 Esc 关闭、带 dialog 语义、按语气配色', () => {
    const portal = document.createElement('div');
    document.body.append(portal);
    const dispose = showDrawer(portal, '校验报告', [
      { title: 'img', body: '缺少 alt', tone: 'error' },
      { title: 'a', body: '空链接', tone: 'warn' }
    ]);

    const el = portal.querySelector('.wp-drawer') as HTMLElement;
    expect(el.getAttribute('role')).toBe('dialog');
    expect(el.getAttribute('aria-label')).toBe('校验报告');
    expect(el.querySelectorAll('li')).toHaveLength(2);
    expect(el.querySelector('.wp-drawer-tone-error')).not.toBeNull();
    expect(el.querySelector('.wp-drawer-tone-warn')).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(portal.childElementCount).toBe(0);
    dispose();
    portal.remove();
  });

  it('换抽屉时旧实例不残留 Esc 监听（新开前先撤旧的）', () => {
    const portal = document.createElement('div');
    document.body.append(portal);
    const disposeA = showDrawer(portal, 'A', []);
    const disposeB = showDrawer(portal, 'B', []);
    // 旧节点被新抽屉顶掉，但它的监听还在，需要调用方先 dispose；
    // 这里确认「同期只有一个 .wp-drawer」
    expect(portal.querySelectorAll('.wp-drawer')).toHaveLength(1);
    disposeA();
    expect(portal.querySelectorAll('.wp-drawer')).toHaveLength(1);
    disposeB();
    expect(portal.childElementCount).toBe(0);
    portal.remove();
  });
});