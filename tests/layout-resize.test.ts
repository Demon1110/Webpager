/**
 * 左右栏拖动分隔条：验证 editor 配置开关、宽度写入 CSS 变量与键盘微调。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount(config: ConstructorParameters<typeof EditorApp>[2] = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('拖动分隔条'), config);
  apps.push(app);
  return { app, host };
}

function pointer(type: string, clientX: number): MouseEvent {
  return new MouseEvent(type, { bubbles: true, clientX, button: 0 });
}

afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
  document.body.innerHTML = '';
});

describe('左右栏拖动', () => {
  it('默认生成两条分隔条，配置关闭后不生成', () => {
    const { host } = mount();
    expect(host.querySelector('#wp-split-rail')).not.toBeNull();
    expect(host.querySelector('#wp-split-inspector')).not.toBeNull();

    const off = mount({ layout: { resizable: false } });
    expect(off.host.querySelector('#wp-split-rail')).toBeNull();
    expect(off.host.querySelector('#wp-split-inspector')).toBeNull();
  });

  it('拖左侧分隔条写入 --wp-rail-w，拖右侧写入 --wp-inspector-w', () => {
    const { host } = mount();
    const root = host;
    const rail = host.querySelector<HTMLElement>('#wp-split-rail')!;
    rail.dispatchEvent(pointer('pointerdown', 200));
    window.dispatchEvent(pointer('pointermove', 240));
    window.dispatchEvent(pointer('pointerup', 240));
    expect(root.style.getPropertyValue('--wp-rail-w')).toBe('420px');

    const inspector = host.querySelector<HTMLElement>('#wp-split-inspector')!;
    inspector.dispatchEvent(pointer('pointerdown', 300));
    window.dispatchEvent(pointer('pointermove', 280));
    window.dispatchEvent(pointer('pointerup', 280));
    expect(root.style.getPropertyValue('--wp-inspector-w')).toBe('340px');
  });

  it('拖动宽度受上下限约束', () => {
    const { host } = mount({ layout: { rail: { min: 200, max: 320 } } });
    const rail = host.querySelector<HTMLElement>('#wp-split-rail')!;
    rail.dispatchEvent(pointer('pointerdown', 200));
    window.dispatchEvent(pointer('pointermove', -1000));
    expect(host.style.getPropertyValue('--wp-rail-w')).toBe('200px');
    window.dispatchEvent(pointer('pointermove', 1000));
    expect(host.style.getPropertyValue('--wp-rail-w')).toBe('320px');
    window.dispatchEvent(pointer('pointerup', 1000));
  });

  it('方向键微调，Shift 加速', () => {
    const { host } = mount();
    const rail = host.querySelector<HTMLElement>('#wp-split-rail')!;
    rail.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(host.style.getPropertyValue('--wp-rail-w')).toBe('390px');
    rail.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
    expect(host.style.getPropertyValue('--wp-rail-w')).toBe('430px');
  });

  it('左栏收起时不能再拖', () => {
    const { host } = mount();
    host.querySelector<HTMLElement>('[data-panel-tab="library"]')!.click();
    const rail = host.querySelector<HTMLElement>('#wp-split-rail')!;
    rail.dispatchEvent(pointer('pointerdown', 200));
    window.dispatchEvent(pointer('pointermove', 260));
    window.dispatchEvent(pointer('pointerup', 260));
    expect(host.style.getPropertyValue('--wp-rail-w')).toBe('380px');
  });

  it('配置的初始宽度写进根节点 CSS 变量', () => {
    const { host } = mount({ layout: { rail: { width: 288 }, inspector: { width: 360 } } });
    expect(host.style.getPropertyValue('--wp-rail-w')).toBe('288px');
    expect(host.style.getPropertyValue('--wp-inspector-w')).toBe('360px');
  });
});
