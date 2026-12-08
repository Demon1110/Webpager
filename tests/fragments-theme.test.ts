import { describe, expect, it } from 'vitest';
import { BUILTIN_FRAGMENTS } from '../src/editor/fragments/registry';
import { componentBlocks } from '../src/editor/model/defaultComponents';
import { DEFAULT_THEME, applyPreset, cloneTheme, getPreset, themeToCss, themeVariables } from '../src/editor/model/theme';
import { buildBaseCss } from '../src/editor/styles/base';

const templates = [
  ...BUILTIN_FRAGMENTS.map((fragment) => ({ id: fragment.id, html: fragment.templateHtml })),
  ...componentBlocks().map((type) => ({ id: type.id, html: type.templateHtml ?? '' }))
];

/** 片段里不应再出现写死的调色板类：这些是“深色下半截”的根因 */
const HARDCODED_PALETTE =
  /(?:^|["'\s])(?:bg|text|border|from|to|via|ring|divide|hover:bg|hover:text|hover:border)-(?:teal|slate|gray|zinc|neutral|stone|indigo|violet|rose|emerald|cyan|sky)\b/;
/** 媒体占位底色（图片底色 / 视频播放器黑底）不算“外观配色”，是内容底板 */
const MEDIA_BACKDROP = new Set(['basic-image-block', 'basic-image-box', 'basic-video', 'basic-map']);

/** 纯布局积木本身不上色，外观全交给放进去的节点 */
const LAYOUT_ONLY = new Set(['basic-1-column', 'basic-2-columns', 'basic-3-columns', 'basic-2-columns-3-7', 'basic-section', 'basic-divider']);
/** 自带一套 CSS（`.wp-theme-toggle`），不靠语义类 */
const SELF_STYLED = new Set(['theme-toggle']);

describe('片段跟随主题', () => {
  it('所有片段模板里都没有写死的调色板类', () => {
    const offenders = templates
      .filter((item) => !MEDIA_BACKDROP.has(item.id))
      .filter((item) => HARDCODED_PALETTE.test(item.html))
      .map((item) => item.id);
    expect(offenders).toEqual([]);
  });

  it('有外观的片段都引用语义类，主题才能接管', () => {
    for (const item of templates) {
      if (LAYOUT_ONLY.has(item.id) || SELF_STYLED.has(item.id) || MEDIA_BACKDROP.has(item.id)) continue;
      expect(item.html, item.id).toMatch(
        /wp-t-(surface|surface-soft|surface-strong|ink|ink-muted|card|tint|accent|btn|link|field|line|dim|theme-toggle)/
      );
    }
  });

  it('base.css 带上全部语义类规则', () => {
    const css = buildBaseCss(DEFAULT_THEME);
    for (const selector of [
      '.wp-t-surface',
      '.wp-t-surface-soft',
      '.wp-t-surface-strong',
      '.wp-t-ink-muted',
      '.wp-t-card',
      '.wp-t-tint',
      '.wp-t-accent',
      '.wp-t-line',
      '.wp-t-dim'
    ]) {
      expect(css).toContain(`:where(.wp-page) ${selector}`);
    }
  });

  it('表面色由主题变量混出，深浅两套自动分开', () => {
    const light = new Map(themeVariables(DEFAULT_THEME, 'light'));
    const dark = new Map(themeVariables(DEFAULT_THEME, 'dark'));
    const mixed = ['--wp-surface', '--wp-surface-soft', '--wp-surface-strong', '--wp-ink-muted', '--wp-tint', '--wp-tint-ink'];
    for (const name of mixed) {
      expect(light.get(name), name).toContain('color-mix');
      expect(dark.get(name), name).not.toBe(light.get(name));
    }
    expect(light.get('--wp-on-accent')).toBe('#ffffff');
    expect(dark.get('--wp-on-accent')).not.toBe('#ffffff');
  });

  it('深色块里也声明语义色，切到 .dark 不会掉回浅色', () => {
    const css = themeToCss(DEFAULT_THEME);
    const darkBlock = css.slice(css.indexOf('.dark {'));
    expect(darkBlock).toContain('--wp-surface-soft');
    expect(darkBlock).toContain('--wp-on-strong');
  });

  it('深浅变量块用类选择器而不是 :where()，否则压不过 :root', () => {
    const css = themeToCss(DEFAULT_THEME);
    expect(css).not.toContain(':where(.light)');
    expect(css).not.toContain(':where(.dark)');
    expect(css.indexOf('.light {')).toBeGreaterThan(css.indexOf(':root'));
    expect(css.indexOf('.dark {')).toBeGreaterThan(css.indexOf('.light {'));
  });

  it('换成深色方案后模板不用改，语义类仍是同一批引用', () => {
    const themed = applyPreset(cloneTheme(DEFAULT_THEME), getPreset('graphite')!);
    const css = buildBaseCss(themed);
    expect(css).toContain('background: var(--wp-surface-strong)');
    expect(css).toContain('color: var(--wp-on-strong)');
    expect(css).toContain('background: var(--wp-color-primary)');
  });
});
