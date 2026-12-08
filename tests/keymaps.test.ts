/**
 * 快捷键注册表烟测：归一化、增删改查、输入框豁免、force、命令 handler、冲突告警。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { comboOf, normalizeCombo } from '../src/editor/core/keymaps';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('快捷键烟测'), {});
  apps.push(app);
  return app;
}

function press(target: EventTarget, key: string, options: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁
    }
  }
});

describe('组合键归一化', () => {
  it('符号 / 别名 / mod 都收敛成同一写法', () => {
    expect(normalizeCombo('⌘+Shift+Z')).toBe('meta+shift+z');
    expect(normalizeCombo('mod+K')).toBe('ctrl+k');
    expect(normalizeCombo('esc')).toBe('escape');
    expect(normalizeCombo('Ctrl + Alt + Delete')).toBe('ctrl+alt+delete');
    expect(comboOf({ key: ' ', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false } as KeyboardEvent)).toBe(
      'ctrl+space'
    );
  });
});

describe('Keymaps API', () => {
  it('内置绑定可在 Keymaps 上查到', () => {
    const app = mount();
    expect(app.Keymaps).toBe(app.keymaps);
    expect(app.Keymaps.has('history:undo')).toBe(true);
    expect(app.Keymaps.get('node:delete')!.combos).toEqual(['delete', 'backspace']);
    expect(app.Keymaps.getAll().length).toBeGreaterThanOrEqual(5);
    expect(app.Keymaps.get('nope')).toBeNull();
  });

  it('add 一个命令 id 作为 handler，按键即触发命令', () => {
    const app = mount();
    const ran = vi.fn();
    app.commands.register('test:ping', { label: '测试命令', run: () => ran() });
    app.Keymaps.add('test:ping-key', 'mod+k', 'test:ping');
    press(document.body, 'k', { ctrlKey: true });
    expect(ran).toHaveBeenCalledTimes(1);
  });

  it('输入框里默认不触发，force 后可以', () => {
    const app = mount();
    const fired = vi.fn();
    app.Keymaps.add('test:input', 'mod+k', () => fired());
    const input = document.createElement('input');
    document.body.appendChild(input);
    press(input, 'k', { ctrlKey: true });
    expect(fired).not.toHaveBeenCalled();

    app.Keymaps.update('test:input', { force: true });
    press(input, 'k', { ctrlKey: true });
    expect(fired).toHaveBeenCalledTimes(1);
    input.remove();
  });

  it('update 换组合键后旧键位失效', () => {
    const app = mount();
    const fired = vi.fn();
    app.Keymaps.add('test:swap', 'mod+1', () => fired());
    expect(app.Keymaps.update('test:swap', { keys: 'mod+2' })).toBe(true);
    expect(app.Keymaps.get('test:swap')!.combos).toEqual(['ctrl+2']);
    press(document.body, '1', { ctrlKey: true });
    expect(fired).not.toHaveBeenCalled();
    press(document.body, '2', { ctrlKey: true });
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it('remove / removeAll / 注销函数 / has', () => {
    const app = mount();
    const dispose = app.Keymaps.add('test:temp', 'mod+t', () => undefined);
    expect(app.Keymaps.has('test:temp')).toBe(true);
    dispose();
    expect(app.Keymaps.has('test:temp')).toBe(false);
    app.Keymaps.add('test:a', 'mod+a', () => undefined);
    app.Keymaps.add('test:b', 'mod+b', () => undefined);
    app.Keymaps.removeAll();
    expect(app.Keymaps.has('test:a')).toBe(false);
    expect(app.Keymaps.has('history:undo')).toBe(false);
  });

  it('组合冲突时后注册者优先，并留控制台告警', () => {
    const app = mount();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    app.Keymaps.add('test:clash', 'ctrl+z', () => undefined);
    expect(warn).toHaveBeenCalled();
    expect(app.Keymaps.has('test:clash')).toBe(true);
    warn.mockRestore();
  });
});
