/**
 * 运行模式的 UI 反馈：`data-wp-mode` / status 活区播报 / `editor:mode` 事件 / 只读下收起浮动工具条。
 *
 * 之所以单列一个文件：API 层拦写（`mode.assertWritable`）已经有测试，
 * 这里测的是「用户看不看得出来」——纯 DOM 状态，jsdom 就能覆盖。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount(mode: 'edit' | 'readonly' = 'edit', name = 'mode') {
  const host = document.createElement('div');
  document.body.append(host);
  const app = new EditorApp(host, createEmptyProject(name), { mode });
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

describe('模式落到 DOM', () => {
  it('edit 模式不标只读', () => {
    const { app, host } = mount('edit');
    expect(host.dataset.wpMode).toBe('edit');
    expect(host.querySelector('.wp-css-announcer')?.getAttribute('aria-live')).toBe('polite');
    expect(app.mode.canWrite()).toBe(true);
  });

  it('只读启动时容器带 data-wp-mode，并用 status 活区播报', () => {
    const { app, host } = mount('readonly');
    expect(host.dataset.wpMode).toBe('readonly');
    expect(host.querySelector('.wp-css-announcer')?.textContent).toContain('只能查看');
    expect(app.mode.canWrite()).toBe(false);
  });

  it('切模式会更新 DOM 并广播 editor:mode', () => {
    const { app, host } = mount('edit');
    const seen: string[] = [];
    app.events.on('editor:mode', ({ mode, writable }) => seen.push(`${mode}:${writable}`));

    app.mode.set('readonly', 'test');
    expect(host.dataset.wpMode).toBe('readonly');
    expect(host.querySelector('.wp-css-announcer')?.textContent).toContain('只读');
    // 角标文案交给 CSS 的 attr() 读，这里只确认属性挂对了元素
    expect(host.querySelector<HTMLElement>('.wp-stage')?.dataset.wpModeLabel).toBe('只读');

    app.mode.set('edit', 'test');
    expect(host.dataset.wpMode).toBe('edit');
    expect(host.querySelector('.wp-css-announcer')?.textContent).toContain('编辑');
    expect(seen).toEqual(['readonly:false', 'edit:true']);
  });

  it('预览模式的角标是「预览」', () => {
    const { app, host } = mount('edit');
    app.mode.set('preview', 'test');
    expect(host.querySelector<HTMLElement>('.wp-stage')?.dataset.wpModeLabel).toBe('预览');
  });

  it('只读下写操作被拦（UI 之下的最后一道闸）', () => {
    const { app } = mount('readonly');
    expect(() => app.mode.assertWritable('insert')).toThrow(/只读|readonly/);
  });
});