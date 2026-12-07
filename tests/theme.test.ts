import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../src/editor/model/project';
import {
    DEFAULT_THEME,
    cloneTheme,
    getThemeValue,
    normalizeTheme,
    sanitizeThemeField,
    setThemeValue,
    themeToCss
} from '../src/editor/model/theme';
import { importProject, serializeProject } from '../src/editor/storage/projectIO';
import { buildBaseCss } from '../src/editor/styles/base';

describe('站点主题', () => {
  it('默认主题落成完整的 --wp-* 变量，并在 :root 里声明', () => {
    const css = themeToCss(DEFAULT_THEME);
    for (const name of [
      '--wp-color-primary',
      '--wp-color-secondary',
      '--wp-color-accent',
      '--wp-color-success',
      '--wp-color-warning',
      '--wp-color-error',
      '--wp-color-bg',
      '--wp-color-text',
      '--wp-font-body',
      '--wp-body-size',
      '--wp-h1-size',
      '--wp-h6-weight',
      '--wp-btn-bg',
      '--wp-link-color',
      '--wp-border-color'
    ]) {
      expect(css).toContain(`${name}:`);
    }
    expect(css.startsWith(':root {')).toBe(true);
  });

  it('元素级规则一律 :where()，特异性为 0 —— 工具类与覆盖类永远压得住主题', () => {
    const css = themeToCss(DEFAULT_THEME);
    expect(css).toContain(':where(.wp-page) h1 {');
    expect(css).toContain(':where(.wp-page) a {');
    expect(css).not.toMatch(/(^|\n)\.wp-page h1 \{/);
  });

  it('主题必须写在 preflight 之后，否则 h1–h6 的 font-size: inherit 会吃掉标题字号', () => {
    const css = buildBaseCss(DEFAULT_THEME);
    expect(css.indexOf('h1, h2, h3, h4, h5, h6 { font-size: inherit')).toBeLessThan(css.indexOf('--wp-h1-size'));
  });

  it('改主色会改到变量与依赖它的按钮 / 链接', () => {
    const theme = setThemeValue(cloneTheme(DEFAULT_THEME), 'colors.primary', '#2563eb');
    const css = themeToCss(theme);
    expect(css).toContain('--wp-color-primary: #2563eb;');
    // 按钮与链接默认引用主色，改主色即整站换肤
    expect(theme.button.background).toBe('var(--wp-color-primary)');
    expect(theme.link.color).toBe('var(--wp-color-primary)');
  });

  it('非法值回落到默认，不会把 } / < 带进 CSS', () => {
    const theme = normalizeTheme({
      colors: { primary: 'red; } body { display:none' },
      body: { fontSize: '</style><script>alert(1)</script>' },
      link: { decoration: 'blink' },
      button: { fontWeight: '9999' }
    });
    const css = themeToCss(theme);
    expect(css).toContain(`--wp-color-primary: ${DEFAULT_THEME.colors.primary};`);
    expect(css).toContain(`--wp-body-size: ${DEFAULT_THEME.body.fontSize};`);
    expect(css).toContain('--wp-btn-weight: 600;');
    expect(css).not.toContain('<script>');
    expect(css).not.toContain('body { display:none');
  });

  it('sanitizeThemeField 按类型分派', () => {
    expect(sanitizeThemeField('color', '#abc', '#000000')).toBe('#abc');
    expect(sanitizeThemeField('color', 'red', '#000000')).toBe('red');
    expect(sanitizeThemeField('color', 'not-a-color', '#000000')).toBe('#000000');
    expect(sanitizeThemeField('length', '18px', '16px')).toBe('18px');
    expect(sanitizeThemeField('length', '18', '16px')).toBe('16px');
    expect(sanitizeThemeField('weight', '200', '400')).toBe('200');
    expect(sanitizeThemeField('weight', '1000', '400')).toBe('400');
    expect(sanitizeThemeField('decoration', 'underline', 'none')).toBe('underline');
    expect(sanitizeThemeField('decoration', 'dotted', 'none')).toBe('none');
  });

  it('老工程没有 theme 字段时补默认值，不抛错', () => {
    const theme = normalizeTheme(undefined);
    expect(theme.colors.primary).toBe(DEFAULT_THEME.colors.primary);
    expect(theme.headings.h3.fontSize).toBe(DEFAULT_THEME.headings.h3.fontSize);
    // 缺字段只补默认，不丢已配置的部分
    const partial = normalizeTheme({ colors: { primary: '#123456' } });
    expect(partial.colors.primary).toBe('#123456');
    expect(partial.body.color).toBe(DEFAULT_THEME.body.color);
  });

  it('setThemeValue 是不可变的，getThemeValue 能读嵌套路径', () => {
    const before = cloneTheme(DEFAULT_THEME);
    const after = setThemeValue(before, 'headings.h2.fontSize', '36px');
    expect(after).not.toBe(before);
    expect(getThemeValue(before, 'headings.h2.fontSize')).toBe(DEFAULT_THEME.headings.h2.fontSize);
    expect(getThemeValue(after, 'headings.h2.fontSize')).toBe('36px');
    expect(getThemeValue(after, 'colors.primary')).toBe(DEFAULT_THEME.colors.primary);
    expect(getThemeValue(after, 'nope.nope')).toBe('');
  });

  it('新建工程自带默认主题，序列化后能原样读回来', () => {
    const project = createEmptyProject('主题站');
    expect(project.theme?.colors.primary).toBe(DEFAULT_THEME.colors.primary);

    project.theme = setThemeValue(cloneTheme(DEFAULT_THEME), 'colors.accent', '#7c3aed');
    const roundTrip = importProject(serializeProject(project));
    expect(roundTrip.ok).toBe(true);
    if (roundTrip.ok) expect(roundTrip.project.theme?.colors.accent).toBe('#7c3aed');
  });

  it('base.css 跟着主题走：导出的 CSS 里就是当前主色', () => {
    const theme = setThemeValue(cloneTheme(DEFAULT_THEME), 'colors.primary', '#f97316');
    const css = buildBaseCss(theme);
    expect(css).toContain('--wp-color-primary: #f97316;');
    expect(css).toContain('*, ::before, ::after { box-sizing: border-box');
    expect(buildBaseCss()).toContain(`--wp-color-primary: ${DEFAULT_THEME.colors.primary};`);
  });
});
