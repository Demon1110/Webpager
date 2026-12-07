import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../src/editor/model/project';
import {
    DEFAULT_THEME,
    THEME_PRESETS,
    applyPreset,
    cloneTheme,
    getPreset,
    getThemeValue,
    matchPreset,
    normalizeTheme,
    sanitizeThemeField,
    setThemeValue,
    themeToCss,
    themeVariables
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

  it('深色模式只换底色 / 文字 / 边框，语义色沿用同一套', () => {
    const light = new Map(themeVariables(DEFAULT_THEME, 'light'));
    const dark = new Map(themeVariables(DEFAULT_THEME, 'dark'));
    expect(dark.get('--wp-color-bg')).toBe(DEFAULT_THEME.dark.background);
    expect(dark.get('--wp-color-text')).toBe(DEFAULT_THEME.dark.color);
    expect(dark.get('--wp-border-color')).toBe(DEFAULT_THEME.dark.border);
    // 主色 / 强调 / 标题排版两种模式必须完全一致，否则“换模式”会顺带改字号
    for (const name of ['--wp-color-primary', '--wp-color-accent', '--wp-h1-size', '--wp-body-size', '--wp-btn-radius']) {
      expect(dark.get(name)).toBe(light.get(name));
    }
  });

  it('四种色彩模式各自生成对应的变量块，深色走 .dark 类', () => {
    const lightCss = themeToCss({ ...cloneTheme(DEFAULT_THEME), scheme: 'light' });
    expect(lightCss.startsWith(`:root {\n  --wp-color-primary`)).toBe(true);
    expect(lightCss).not.toContain('@media (prefers-color-scheme');
    expect(lightCss).toContain(':where(.light) {');
    expect(lightCss).toContain(':where(.dark) {');

    const darkCss = themeToCss({ ...cloneTheme(DEFAULT_THEME), scheme: 'dark' });
    expect(darkCss).toContain(`--wp-color-bg: ${DEFAULT_THEME.dark.background};`);

    const autoCss = themeToCss({ ...cloneTheme(DEFAULT_THEME), scheme: 'auto' });
    expect(autoCss).toContain('@media (prefers-color-scheme: dark) {');
    // 显式类块必须排在媒体查询之后，否则系统深色会盖掉手动切换
    expect(autoCss.indexOf('@media (prefers-color-scheme')).toBeLessThan(autoCss.indexOf(':where(.light)'));

    // 页内切换：不落媒体查询（明暗由按钮的 .dark 类决定）
    const switchCss = themeToCss({ ...cloneTheme(DEFAULT_THEME), scheme: 'switch' });
    expect(switchCss).not.toContain('@media (prefers-color-scheme');
    expect(switchCss).toContain(':where(.dark) {');
  });

  it('非法色彩模式回落到浅色，不会写进 CSS', () => {
    expect(normalizeTheme({ scheme: 'sepia' }).scheme).toBe('light');
    expect(sanitizeThemeField('scheme', 'dark', 'light')).toBe('dark');
    expect(sanitizeThemeField('scheme', 'auto', 'light')).toBe('auto');
    expect(sanitizeThemeField('scheme', 'sepia', 'light')).toBe('light');
  });

  it('内置方案至少 12 套，id 唯一、字段合法、能原样还原', () => {
    expect(THEME_PRESETS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(THEME_PRESETS.map((preset) => preset.id)).size).toBe(THEME_PRESETS.length);
    for (const preset of THEME_PRESETS) {
      expect(['light', 'dark', 'auto']).toContain(preset.scheme);
      expect(preset.name.length).toBeGreaterThan(0);
      const applied = applyPreset(DEFAULT_THEME, preset);
      // 套用后每个字段都必须是合法值：再归一化一次不应该改变任何东西
      expect(normalizeTheme(applied)).toEqual(applied);
      expect(applied.scheme).toBe(preset.scheme);
      // 生成的 CSS 里深色块始终在
      const css = themeToCss(applied);
      expect(css).toContain(':where(.dark) {');
      expect(getPreset(preset.id)?.name).toBe(preset.name);
    }
  });

  it('套用方案只换配色，不动字号 / 行高 / 字体 / 圆角 / 标题排版', () => {
    const tuned = setThemeValue(setThemeValue(cloneTheme(DEFAULT_THEME), 'body.fontSize', '18px'), 'headings.h2.fontSize', '36px');
    const applied = applyPreset(tuned, getPreset('ocean')!);
    expect(applied.body.fontSize).toBe('18px');
    expect(applied.headings.h2.fontSize).toBe('36px');
    expect(applied.body.fontFamily).toBe(tuned.body.fontFamily);
    expect(applied.border.radius).toBe(tuned.border.radius);
    // 但颜色确实换了
    expect(applied.colors.primary).toBe('#2563eb');
    expect(applied.body.background).toBe('#f8fafc');
  });

  it('matchPreset 能认出当前用的是哪套方案，改色后变回未匹配', () => {
    const applied = applyPreset(DEFAULT_THEME, getPreset('midnight')!);
    expect(matchPreset(applied)?.id).toBe('midnight');
    const tweaked = setThemeValue(applied, 'colors.primary', '#ff0000');
    expect(matchPreset(tweaked)).toBeNull();
    // 默认主题正好就是「青瓷」
    expect(matchPreset(cloneTheme(DEFAULT_THEME))?.id).toBe('teal');
  });

  it('深色方案套用后画布 CSS 直接给深底', () => {
    const applied = applyPreset(DEFAULT_THEME, getPreset('graphite')!);
    const css = buildBaseCss(applied);
    expect(css).toContain(`--wp-color-bg: #0b0f16;`);
    expect(css).toContain(`--wp-color-text: #e6edf3;`);
  });
});
