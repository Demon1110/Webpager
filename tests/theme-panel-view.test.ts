/** 主题面板 View：模板生成与事件绑定（绞杀者抽取后的行为契约） */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemePanelView, type ThemePanelHost } from '../src/editor/ui/themePanel';
import { DEFAULT_THEME } from '../src/editor/model/theme';
import type { SiteTheme } from '../src/editor/model/theme';

function makeHost(): ThemePanelHost & { commits: Array<(t: SiteTheme) => SiteTheme>; toasts: string[] } {
  const commits: Array<(t: SiteTheme) => SiteTheme> = [];
  const toasts: string[] = [];
  return {
    commits,
    toasts,
    t: (p) => p,
    theme: () => structuredClone(DEFAULT_THEME),
    commitTheme: (fn) => commits.push(fn),
    toast: (s) => toasts.push(s),
    previewDark: false,
    themeToggleIds: () => [],
    placeThemeToggle: () => undefined
  };
}

describe('ThemePanelView', () => {
  let host: ReturnType<typeof makeHost>;
  let view: ThemePanelView;
  beforeEach(() => {
    host = makeHost();
    view = new ThemePanelView(host);
  });

  it('生成完整主题面板（配色/色彩模式/正文/标题/按钮/链接/边框）', () => {
    const html = view.html();
    for (const section of ['配色方案', '色彩模式', '正文', '深色模式', '标题', '按钮', '链接', '边框']) {
      expect(html).toContain(section);
    }
    expect(html).toContain('data-theme="colors.primary"');
    expect(html).toContain('data-theme-preset=');
    expect(html).toContain('data-theme-scheme=');
  });

  it('绑定后点击恢复默认会提交默认主题并提示', () => {
    const root = document.createElement('div');
    root.innerHTML = view.html();
    const rerender = vi.fn();
    document.body.appendChild(root);
    view.bind(root, rerender);
    root.querySelector<HTMLElement>('#wp-theme-reset-all')?.click();
    expect(host.commits).toHaveLength(1);
    expect(rerender).toHaveBeenCalled();
    expect(host.toasts).toContain('已恢复默认主题');
    view.dispose();
    root.remove();
  });

  it('改色值会提交并局部同步（不重绘整块）', () => {
    const root = document.createElement('div');
    root.innerHTML = view.html();
    document.body.appendChild(root);
    view.bind(root, rerenderNoop);
    const input = root.querySelector<HTMLInputElement>('[data-theme="body.background"]');
    expect(input).not.toBeNull();
    input!.value = '#123456';
    input!.dispatchEvent(new Event('change'));
    expect(host.commits).toHaveLength(1);
    expect(input!.value).toBe('#123456');
    view.dispose();
    root.remove();
  });

  it('重复 bind 不累积监听（clearListeners 生效）', () => {
    const root = document.createElement('div');
    root.innerHTML = view.html();
    document.body.appendChild(root);
    view.bind(root, rerenderNoop);
    const first = view.teardownCount;
    expect(first).toBeGreaterThan(0);
    view.bind(root, rerenderNoop);
    expect(view.teardownCount).toBe(first);
    view.dispose();
    root.remove();
  });

  it('dispose 后 teardown 清空', () => {
    const root = document.createElement('div');
    root.innerHTML = view.html();
    view.bind(root, rerenderNoop);
    view.dispose();
    expect(view.teardownCount).toBe(0);
  });
});

function rerenderNoop(): void {}
