/**
 * 站点主题面板的静态选项表 + 主题变量解析。
 *
 * 这些是「数据 + 纯函数」，和编辑器的状态无关，所以从 `app.ts`（门面类）
 * 里搬出来：门面只负责渲染时读表，表本身改起来也更好改（加一个色卡 / 加一档字重
 * 不用动 5000 行的类）。
 */
import type { SiteTheme } from '../model/theme';

export const HEADING_LABELS: Array<[string, string]> = [
  ['h1', 'H1'],
  ['h2', 'H2'],
  ['h3', 'H3'],
  ['h4', 'H4'],
  ['h5', 'H5'],
  ['h6', 'H6']
];

export const WEIGHT_OPTIONS: Array<[string, string]> = [
  ['400', '400 常规'],
  ['500', '500 中等'],
  ['600', '600 半粗'],
  ['700', '700 加粗'],
  ['800', '800 特粗']
];

export const SCHEME_OPTIONS: Array<[string, string, string]> = [
  ['light', '浅色', '站点固定浅色'],
  ['dark', '深色', '站点固定深色'],
  ['auto', '跟随系统', '按浏览器 prefers-color-scheme 切换'],
  ['switch', '页内切换', '页面上放按钮，访问者自己点']
];

export const SCHEME_LABEL: Record<string, string> = {
  light: '浅色',
  dark: '深色',
  auto: '跟随系统',
  switch: '页内切换'
};

/** 变量 → 主题里的实际色值：取色器只认 #rrggbb，遇到 `var(--wp-…)` 要先解开 */
const THEME_COLOR_VARS: Record<string, (theme: SiteTheme) => string> = {
  '--wp-color-primary': (theme) => theme.colors.primary,
  '--wp-color-secondary': (theme) => theme.colors.secondary,
  '--wp-color-accent': (theme) => theme.colors.accent,
  '--wp-color-success': (theme) => theme.colors.success,
  '--wp-color-warning': (theme) => theme.colors.warning,
  '--wp-color-error': (theme) => theme.colors.error,
  '--wp-color-bg': (theme) => theme.body.background,
  '--wp-color-text': (theme) => theme.body.color,
  '--wp-btn-bg': (theme) => theme.button.background,
  '--wp-btn-color': (theme) => theme.button.color,
  '--wp-link-color': (theme) => theme.link.color
};

export function resolveColorPreview(theme: SiteTheme, value: string, depth = 0): string {
  const text = value.trim();
  const match = /^var\((--[\w-]+)\)$/.exec(text);
  if (!match || depth > 2) return text;
  const lookup = THEME_COLOR_VARS[match[1]];
  if (!lookup) return text;
  return resolveColorPreview(theme, lookup(theme), depth + 1);
}