import { describe, expect, it } from 'vitest';
import { exportProject } from '../src/editor/export/exportProject';
import { createElementNode, createEmptyProject } from '../src/editor/model/project';
import { cloneTheme, DEFAULT_THEME, type SiteTheme } from '../src/editor/model/theme';
import { themeBootScript, themeNeedsRuntime, themeRuntimeScript } from '../src/editor/model/themeSwitch';
import { buildBaseCss } from '../src/editor/styles/base';

const withScheme = (scheme: SiteTheme['scheme']): SiteTheme => ({ ...cloneTheme(DEFAULT_THEME), scheme });

const outputOf = (project: ReturnType<typeof createEmptyProject>, path: string): string => {
  const exported = exportProject(project, new Set(), { includeReport: false });
  const file = exported.files.find((entry) => entry.path === path);
  return file ? new TextDecoder().decode(file.data) : '';
};

describe('明暗切换（Tailwind class 策略）', () => {
  it('按钮样式写进 base.css，图标靠 .dark 互斥', () => {
    const css = buildBaseCss(withScheme('switch'));
    expect(css).toContain('.wp-theme-toggle');
    expect(css).toContain('.wp-theme-toggle-sun');
    expect(css).toContain(':where(.dark) .wp-theme-toggle .wp-theme-toggle-moon');
    // 变量块也在：深色只换底色 / 文字 / 边框
    expect(css).toContain(':where(.dark) {');
  });

  it('首屏脚本按模式决定 .dark，不依赖 CSS 媒体查询', () => {
    for (const scheme of ['light', 'dark', 'auto', 'switch'] as const) {
      const boot = themeBootScript(withScheme(scheme));
      expect(boot).toContain(`s='${scheme}'`);
      expect(boot).toContain("classList.add('dark')");
      expect(boot).toContain('prefers-color-scheme: dark');
    }
  });

  it('运行时脚本绑定 .wp-theme-toggle 并记住选择', () => {
    const js = themeRuntimeScript();
    expect(js).toContain('.wp-theme-toggle');
    expect(js).toContain('localStorage');
    expect(js).toContain('aria-pressed');
    expect(js).toContain('preventDefault');
  });

  it('是否需要注入脚本：有按钮或页内切换模式', () => {
    expect(themeNeedsRuntime('switch', false)).toBe(true);
    expect(themeNeedsRuntime('light', true)).toBe(true);
    expect(themeNeedsRuntime('light', false)).toBe(false);
  });

  it('导出：固定深色直接写 html class，页内切换挂 js/theme.js', () => {
    const project = createEmptyProject('切换站');
    project.theme = withScheme('dark');
    expect(outputOf(project, 'index.html')).toContain('<html lang="zh-CN" class="dark">');

    project.theme = withScheme('light');
    const lightHtml = outputOf(project, 'index.html');
    expect(lightHtml).not.toContain('class="dark"');
    expect(lightHtml).not.toContain('js/theme.js');

    project.theme = withScheme('switch');
    const switchHtml = outputOf(project, 'index.html');
    expect(switchHtml).toContain('<script defer src="js/theme.js"></script>');
    expect(outputOf(project, 'js/theme.js')).toContain('.wp-theme-toggle');
  });

  it('页面上有切换按钮时，即使主题固定也要带脚本', () => {
    const project = createEmptyProject('按钮站');
    project.theme = withScheme('light');
    const toggle = createElementNode('button', { classList: ['wp-theme-toggle'], children: [] });
    const page = project.pages[0];
    page.root.children = [...(page.root.children ?? []), toggle];

    expect(outputOf(project, 'index.html')).toContain('js/theme.js');
  });
});
