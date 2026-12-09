/**
 * 无障碍：本轮只覆盖「能被脚本断言」的部分（键盘路径 + ARIA 状态），
 * 读屏实际朗读与对比度仍需人工/axe 复核，理由见 `docs/arch/2026-12-08-a11y.md`。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount(name = 'a11y') {
  const host = document.createElement('div');
  document.body.append(host);
  const app = new EditorApp(host, createEmptyProject(name));
  apps.push(app);
  return { app, host };
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁
    }
  }
  document.body.innerHTML = '';
});

function tabButtons(host: HTMLElement): HTMLButtonElement[] {
  return Array.from(host.querySelectorAll<HTMLButtonElement>('#wp-rail-tabs [data-panel-tab]'));
}

function press(el: HTMLElement, key: string): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

describe('左侧图标条（tablist）', () => {
  it('页签是 role=tab，选中项带 aria-selected，且只有它进 Tab 序列', () => {
    const { host } = mount();
    const tabs = tabButtons(host);
    expect(tabs.length).toBeGreaterThan(1);
    for (const tab of tabs) expect(tab.getAttribute('role')).toBe('tab');
    const selected = tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true');
    expect(selected).toHaveLength(1);
    expect(selected[0].getAttribute('tabindex')).toBe('0');
    expect(tabs.filter((tab) => tab.getAttribute('tabindex') === '-1')).toHaveLength(tabs.length - 1);
  });

  it('↓ 切到下一个面板并把焦点带过去', () => {
    const { app, host } = mount();
    const tabs = tabButtons(host);
    const first = tabs[0];
    first.focus();
    press(first, 'ArrowDown');

    // 重绘后按钮是新节点，按面板 id 找回来
    const nextId = tabs[1].dataset.panelTab!;
    expect(app.getActivePanel()?.id).toBe(nextId);
    const next = host.querySelector<HTMLElement>(`[data-panel-tab="${nextId}"]`)!;
    expect(document.activeElement).toBe(next);
    expect(next.getAttribute('aria-selected')).toBe('true');
  });

  it('End / Home 跳到末位与首位', () => {
    const { app, host } = mount();
    const tabs = tabButtons(host);
    press(tabs[0], 'End');
    expect(app.getActivePanel()?.id).toBe(tabs.at(-1)!.dataset.panelTab);
    press(host.querySelector<HTMLElement>(`[data-panel-tab="${tabs.at(-1)!.dataset.panelTab}"]`)!, 'Home');
    expect(app.getActivePanel()?.id).toBe(tabs[0].dataset.panelTab);
  });

  it('其它键不拦截（不 preventDefault，交给页面滚动）', () => {
    const { host } = mount();
    const tabs = tabButtons(host);
    const event = new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true });
    tabs[0].dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('浮层语义', () => {
  it('只读时用 status 活区说明不可编辑（不再挂 aria-readonly 这种非法属性）', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const app = new EditorApp(host, createEmptyProject('a11y-ro'), { mode: 'readonly' });
    apps.push(app);
    expect(host.querySelector('.wp-css-announcer')?.textContent).toContain('只能查看');
  });
});