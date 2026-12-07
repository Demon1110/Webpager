/**
 * 站点主题（Global Styles）：把色调、正文、标题、按钮、链接、边框抽成一处配置，
 * 并提供浅色 / 深色 / 跟随系统三种色彩模式与一组内置配色方案。
 *
 * 口径：
 * - 只在“元素级默认值”上生效，节点自身的类名 / 覆盖类仍然优先，所以主题是起点不是枷锁。
 * - 所有取值都落成 `--wp-*` CSS 变量；深色模式不是另一套规则，只是同一批变量换值。
 * - 值要过滤：主题来自面板输入，也可能来自导入的工程 JSON，不能把 `}` / `<` 带进 CSS。
 */

export type ThemeHeadingKey = 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';

export interface ThemeHeading {
  color?: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: string;
}

export type LinkDecoration = 'none' | 'underline';

/**
 * 色彩模式：
 * - `light` 站点固定浅色
 * - `dark` 站点固定深色
 * - `auto` 跟随系统（导出后由 `prefers-color-scheme` 决定）
 * - `switch` 页面上放一个切换按钮，访问者自己点（默认跟随系统，选过一次就记住）
 *
 * 深浅两套值落在同一批 `--wp-*` 变量上：浅色走 `.light` / 无类，
 * 深色走 `.dark`（挂在 `<html>` 上，就是 Tailwind 的 class 策略），
 * 所以 `dark:` 工具类与主题变量永远同步切换。
 */
export type ThemeScheme = 'light' | 'dark' | 'auto' | 'switch';

/** 深色模式只需要换底色、文字色与边框色；语义色（主色 / 强调）沿用同一套 */
export interface ThemeDarkPalette {
  background: string;
  color: string;
  border: string;
}

export interface SiteTheme {
  scheme: ThemeScheme;
  colors: {
    primary: string;
    secondary: string;
    accent: string;
    success: string;
    warning: string;
    error: string;
  };
  body: {
    background: string;
    color: string;
    fontSize: string;
    lineHeight: string;
    fontFamily: string;
  };
  dark: ThemeDarkPalette;
  headings: Record<ThemeHeadingKey, ThemeHeading>;
  button: {
    background: string;
    color: string;
    radius: string;
    fontWeight: string;
  };
  link: {
    color: string;
    decoration: LinkDecoration;
  };
  border: {
    color: string;
    radius: string;
  };
}

export const HEADING_KEYS: ThemeHeadingKey[] = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
export const SCHEMES: ThemeScheme[] = ['light', 'dark', 'auto', 'switch'];

const SYSTEM_FONT = 'system-ui, -apple-system, "Segoe UI", "Noto Sans SC", sans-serif';

export const DEFAULT_THEME: SiteTheme = {
  scheme: 'light',
  colors: {
    primary: '#0d9488',
    secondary: '#14b8a6',
    accent: '#ea580c',
    success: '#16a34a',
    warning: '#f59e0b',
    error: '#dc2626'
  },
  body: {
    background: '#ffffff',
    color: '#111827',
    fontSize: '16px',
    lineHeight: '1.6',
    fontFamily: SYSTEM_FONT
  },
  dark: {
    background: '#0b1220',
    color: '#e6edf3',
    border: '#243044'
  },
  headings: {
    h1: { fontSize: '40px', lineHeight: '1.15', fontWeight: '700' },
    h2: { fontSize: '32px', lineHeight: '1.2', fontWeight: '700' },
    h3: { fontSize: '24px', lineHeight: '1.3', fontWeight: '600' },
    h4: { fontSize: '20px', lineHeight: '1.4', fontWeight: '600' },
    h5: { fontSize: '18px', lineHeight: '1.4', fontWeight: '600' },
    h6: { fontSize: '16px', lineHeight: '1.5', fontWeight: '600' }
  },
  button: {
    background: 'var(--wp-color-primary)',
    color: '#ffffff',
    radius: '8px',
    fontWeight: '600'
  },
  link: {
    color: 'var(--wp-color-primary)',
    decoration: 'none'
  },
  border: {
    color: '#e5e7eb',
    radius: '8px'
  }
};

/** 深拷贝，避免面板改默认值把常量带跑 */
export function cloneTheme(theme: SiteTheme): SiteTheme {
  return structuredClone(theme);
}

/**
 * 导入工程 / 老存档兼容：缺字段逐个回落到默认值。
 * 只补结构，不猜语义——用户没设过的项就是默认值，导出字节才有可预期性。
 */
export function normalizeTheme(input: unknown): SiteTheme {
  const theme = cloneTheme(DEFAULT_THEME);
  if (!input || typeof input !== 'object') return theme;
  const raw = input as Partial<SiteTheme>;

  const assign = <T extends object>(target: T, source: unknown): void => {
    if (!source || typeof source !== 'object') return;
    for (const [key, value] of Object.entries(source)) {
      if (key in target && typeof value === 'string' && value.trim() !== '') {
        (target as Record<string, unknown>)[key] = value;
      }
    }
  };

  assign(theme.colors, raw.colors);
  assign(theme.body, raw.body);
  assign(theme.button, raw.button);
  assign(theme.border, raw.border);
  assign(theme.dark, raw.dark);

  if (SCHEMES.includes(raw.scheme as ThemeScheme)) {
    theme.scheme = raw.scheme as ThemeScheme;
  }

  if (raw.link && typeof raw.link === 'object') {
    assign(theme.link, raw.link);
    if (theme.link.decoration !== 'none' && theme.link.decoration !== 'underline') {
      theme.link.decoration = DEFAULT_THEME.link.decoration;
    }
  }

  if (raw.headings && typeof raw.headings === 'object') {
    for (const key of HEADING_KEYS) {
      const heading = (raw.headings as Record<string, unknown>)[key];
      if (!heading || typeof heading !== 'object') continue;
      const source = heading as Partial<ThemeHeading>;
      const target = theme.headings[key];
      if (typeof source.fontSize === 'string' && source.fontSize.trim()) target.fontSize = source.fontSize;
      if (typeof source.lineHeight === 'string' && source.lineHeight.trim()) target.lineHeight = source.lineHeight;
      if (typeof source.fontWeight === 'string' && source.fontWeight.trim()) target.fontWeight = source.fontWeight;
      if (typeof source.color === 'string' && source.color.trim()) target.color = source.color;
    }
  }

  return theme;
}

/* ------------------------------------------------------------ 取值过滤 */

/** 会破坏 CSS 结构或引入外部请求的片段一律拒绝 */
const UNSAFE = /[<>{};\\]|url\s*\(|expression|@import|javascript:/i;

function clean(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (!trimmed || UNSAFE.test(trimmed)) return fallback;
  return trimmed;
}

/** 颜色：hex / rgb() / hsl() / CSS 命名色 / var() */
export function safeColor(value: string, fallback = 'transparent'): string {
  const text = clean(value, fallback);
  if (/^#[0-9a-f]{3,8}$/i.test(text)) return text;
  if (/^(rgb|rgba|hsl|hsla)\([0-9.,%\s/+-]+\)$/i.test(text)) return text;
  if (/^var\(--[\w-]+(,\s*[^()]+)?\)$/.test(text)) return text;
  // 命名色（red / tomato / transparent …）与关键字：只放行纯字母，`url(` / `expression` 已被 UNSAFE 拦掉
  if (/^[a-z]{3,20}$/i.test(text)) return text;
  return fallback;
}

/** 长度：数字带单位，或纯 0；也允许 var() */
export function safeLength(value: string, fallback = '0px'): string {
  const text = clean(value, fallback);
  if (/^-?\d*\.?\d+(px|rem|em|%|vh|vw|vmin|vmax|ch|ex|pt)$/i.test(text)) return text;
  if (text === '0') return '0';
  if (/^var\(--[\w-]+(,\s*[^()]+)?\)$/.test(text)) return text;
  return fallback;
}

/** 字重：100–900 或关键字 */
export function safeWeight(value: string, fallback = '400'): string {
  const text = clean(value, fallback);
  if (/^[1-9]00$/.test(text)) return text;
  if (/^(normal|bold|bolder|lighter)$/i.test(text)) return text;
  return fallback;
}

/** 字体族：允许逗号与引号，拒绝分号与括号（url/var 除外已由 UNSAFE 拦掉） */
export function safeFontFamily(value: string, fallback = SYSTEM_FONT): string {
  const text = clean(value, fallback);
  if (!/^[\w\s,"'\u4e00-\u9fa5-]+$/.test(text)) return fallback;
  return text;
}

/* ------------------------------------------------------------ 变量与 CSS */

/** 主题变量的完整清单（顺序固定 → 导出字节稳定）。`mode` 只影响底色 / 文字 / 边框三项 */
export function themeVariables(theme: SiteTheme, mode: 'light' | 'dark' = 'light'): Array<[string, string]> {
  const safe = normalizeTheme(theme);
  const dark = mode === 'dark';
  const rows: Array<[string, string]> = [
    ['--wp-color-primary', safeColor(safe.colors.primary, DEFAULT_THEME.colors.primary)],
    ['--wp-color-secondary', safeColor(safe.colors.secondary, DEFAULT_THEME.colors.secondary)],
    ['--wp-color-accent', safeColor(safe.colors.accent, DEFAULT_THEME.colors.accent)],
    ['--wp-color-success', safeColor(safe.colors.success, DEFAULT_THEME.colors.success)],
    ['--wp-color-warning', safeColor(safe.colors.warning, DEFAULT_THEME.colors.warning)],
    ['--wp-color-error', safeColor(safe.colors.error, DEFAULT_THEME.colors.error)],
    [
      '--wp-color-bg',
      dark
        ? safeColor(safe.dark.background, DEFAULT_THEME.dark.background)
        : safeColor(safe.body.background, DEFAULT_THEME.body.background)
    ],
    [
      '--wp-color-text',
      dark ? safeColor(safe.dark.color, DEFAULT_THEME.dark.color) : safeColor(safe.body.color, DEFAULT_THEME.body.color)
    ],
    ['--wp-font-body', safeFontFamily(safe.body.fontFamily)],
    ['--wp-body-size', safeLength(safe.body.fontSize, DEFAULT_THEME.body.fontSize)],
    ['--wp-body-leading', clean(safe.body.lineHeight, DEFAULT_THEME.body.lineHeight)],
    // 语义表面色：片段不再写死 `bg-teal-50` / `text-slate-600`，改引这几层，
    // 深浅两套各算一遍（由 `--wp-color-bg` / `--wp-color-text` / `--wp-color-primary` 混出来），
    // 所以换主题、换深浅都不需要改片段模板
    ['--wp-surface', dark ? 'color-mix(in srgb, #ffffff 8%, var(--wp-color-bg))' : 'color-mix(in srgb, #ffffff 92%, var(--wp-color-bg))'],
    ['--wp-surface-soft', dark ? 'color-mix(in srgb, var(--wp-color-primary) 15%, var(--wp-color-bg))' : 'color-mix(in srgb, var(--wp-color-primary) 7%, var(--wp-color-bg))'],
    ['--wp-surface-strong', dark ? 'color-mix(in srgb, var(--wp-color-primary) 24%, var(--wp-color-bg))' : 'color-mix(in srgb, var(--wp-color-primary) 58%, #0b1220)'],
    ['--wp-ink-muted', dark ? 'color-mix(in srgb, var(--wp-color-text) 58%, var(--wp-color-bg))' : 'color-mix(in srgb, var(--wp-color-text) 62%, var(--wp-color-bg))'],
    ['--wp-tint', dark ? 'color-mix(in srgb, var(--wp-color-primary) 20%, var(--wp-color-bg))' : 'color-mix(in srgb, var(--wp-color-primary) 13%, var(--wp-surface))'],
    ['--wp-tint-ink', dark ? 'color-mix(in srgb, var(--wp-color-primary) 40%, var(--wp-color-text))' : 'color-mix(in srgb, var(--wp-color-primary) 72%, var(--wp-color-text))'],
    ['--wp-on-accent', dark ? 'color-mix(in srgb, var(--wp-color-bg) 88%, #000000)' : '#ffffff'],
    ['--wp-on-strong', dark ? 'var(--wp-color-text)' : '#ffffff'],
    ['--wp-btn-bg', safeColor(safe.button.background, DEFAULT_THEME.button.background)],
    ['--wp-btn-color', safeColor(safe.button.color, DEFAULT_THEME.button.color)],
    ['--wp-btn-radius', safeLength(safe.button.radius, DEFAULT_THEME.button.radius)],
    ['--wp-btn-weight', safeWeight(safe.button.fontWeight, DEFAULT_THEME.button.fontWeight)],
    ['--wp-link-color', safeColor(safe.link.color, DEFAULT_THEME.link.color)],
    ['--wp-link-decoration', safe.link.decoration === 'underline' ? 'underline' : 'none'],
    [
      '--wp-border-color',
      dark ? safeColor(safe.dark.border, DEFAULT_THEME.dark.border) : safeColor(safe.border.color, DEFAULT_THEME.border.color)
    ],
    ['--wp-border-radius', safeLength(safe.border.radius, DEFAULT_THEME.border.radius)]
  ];

  for (const key of HEADING_KEYS) {
    const heading = safe.headings[key];
    rows.push([`--wp-${key}-size`, safeLength(heading.fontSize, DEFAULT_THEME.headings[key].fontSize)]);
    rows.push([`--wp-${key}-leading`, clean(heading.lineHeight, DEFAULT_THEME.headings[key].lineHeight)]);
    rows.push([`--wp-${key}-weight`, safeWeight(heading.fontWeight, DEFAULT_THEME.headings[key].fontWeight)]);
    if (heading.color) rows.push([`--wp-${key}-color`, safeColor(heading.color, 'inherit')]);
  }

  return rows;
}

function declarations(rows: Array<[string, string]>, indent = '  '): string {
  return rows.map(([name, value]) => `${indent}${name}: ${value};`).join('\n');
}

/**
 * 主题 CSS：变量块（浅色 / 深色）+ 元素级默认值。
 *
 * 三条约束：
 * 1. 元素级规则一律 `:where()`，把特异性压到 0——主题是**默认值**，任何工具类 / 覆盖类都必须能压过它；
 * 2. 全部作用域在 `.wp-page` 之下（变量块除外），否则导出站点没事，编辑器自己的按钮会被一起染上主题色；
 * 3. 变量块顺序 `:root` → `@media`（仅 auto）→ `.light` → `.dark`。
 *    类选择器与 `:root` 同为 0-1-0，靠先后顺序取胜；**不能用 `:where()`**——
 *    特异性归零后就永远压不过 `:root`，画布切深浅会静默失败（踩过一次）。
 *    `.dark` / `.light` 挂在根元素上就是 Tailwind 的 class 策略，`dark:` 工具类与变量永远同步。
 */
export function themeToCss(theme: SiteTheme): string {
  const safe = normalizeTheme(theme);
  const light = declarations(themeVariables(safe, 'light'));
  const darkDecls = declarations(themeVariables(safe, 'dark'));
  const base = safe.scheme === 'dark' ? darkDecls : light;

  const schemeBlocks = [`:root {\n${base}\n}`];
  if (safe.scheme === 'auto') {
    schemeBlocks.push(`@media (prefers-color-scheme: dark) {\n  :root:not(.light) {\n${declarations(themeVariables(safe, 'dark'), '    ')}\n  }\n}`);
  }
  // Tailwind 的 class 策略：`.dark` 挂在 <html> 上，变量跟着类走，`dark:` 工具类也认这个类
  schemeBlocks.push(`.light {\n${light}\n}`);
  schemeBlocks.push(`.dark {\n${darkDecls}\n}`);

  const headings = HEADING_KEYS.map((key) => {
    const heading = safe.headings[key];
    const color = heading.color ? ` color: var(--wp-${key}-color);` : '';
    return `:where(.wp-page) ${key} {${color} font-size: var(--wp-${key}-size); line-height: var(--wp-${key}-leading); font-weight: var(--wp-${key}-weight); }`;
  }).join('\n');

  return `${schemeBlocks.join('\n')}
:where(.wp-page) {
  background: var(--wp-color-bg);
  color: var(--wp-color-text);
  font-family: var(--wp-font-body);
  font-size: var(--wp-body-size);
  line-height: var(--wp-body-leading);
}
${headings}
:where(.wp-page) a { color: var(--wp-link-color); text-decoration: var(--wp-link-decoration); }
:where(.wp-page) .wp-t-btn {
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--wp-btn-bg); color: var(--wp-btn-color);
  border-radius: var(--wp-btn-radius); font-weight: var(--wp-btn-weight);
  transition: filter .15s ease;
}
:where(.wp-page) .wp-t-btn:hover { filter: brightness(.93); }
:where(.wp-page) .wp-t-btn--ghost {
  background: transparent; color: var(--wp-btn-bg);
  box-shadow: inset 0 0 0 1px var(--wp-btn-bg);
}
:where(.wp-page) .wp-t-btn--ghost:hover {
  background: color-mix(in srgb, var(--wp-btn-bg) 8%, transparent);
  filter: none;
}
:where(.wp-page) .wp-t-link {
  color: var(--wp-link-color);
  text-decoration: var(--wp-link-decoration);
  font-weight: 600;
}
:where(.wp-page) .wp-t-link:hover { text-decoration: underline; }
:where(.wp-page) .wp-t-field {
  border: 1px solid var(--wp-border-color);
  border-radius: var(--wp-border-radius);
  background: var(--wp-color-bg);
  color: var(--wp-color-text);
  font-family: inherit;
  font-size: var(--wp-body-size);
}
:where(.wp-page) .wp-t-field:focus {
  outline: 2px solid var(--wp-color-primary);
  outline-offset: 1px;
  border-color: var(--wp-color-primary);
}
:where(.wp-page) .wp-t-card {
  background: var(--wp-surface);
  border: 1px solid var(--wp-border-color);
  border-radius: var(--wp-border-radius);
  transition: border-color .15s ease;
}
:where(.wp-page) .wp-t-card:hover { border-color: color-mix(in srgb, var(--wp-color-primary) 45%, var(--wp-border-color)); }
:where(.wp-page) .wp-t-surface { background: var(--wp-surface); }
:where(.wp-page) .wp-t-surface-soft { background: var(--wp-surface-soft); }
:where(.wp-page) .wp-t-surface-strong { background: var(--wp-surface-strong); color: var(--wp-on-strong); }
:where(.wp-page) .wp-t-ink { color: var(--wp-color-text); }
:where(.wp-page) .wp-t-ink-muted { color: var(--wp-ink-muted); }
:where(.wp-page) .wp-t-line { border-color: var(--wp-border-color); }
:where(.wp-page) .wp-t-tint { background: var(--wp-tint); color: var(--wp-tint-ink); }
:where(.wp-page) .wp-t-accent {
  background: var(--wp-color-primary);
  color: var(--wp-on-accent);
  transition: filter .15s ease;
}
:where(.wp-page) .wp-t-accent:hover { filter: brightness(.93); }
:where(.wp-page) .wp-t-dim { color: color-mix(in srgb, currentColor 68%, transparent); }
`;
}

/* ------------------------------------------------------------ 内置配色方案 */

export type ThemePatch = {
  [K in keyof SiteTheme]?: SiteTheme[K] extends object ? Partial<SiteTheme[K]> : SiteTheme[K];
};

export interface ThemePreset {
  id: string;
  name: string;
  /** 一句话气质说明，面板上显示 */
  note: string;
  scheme: ThemeScheme;
  patch: ThemePatch;
}

/**
 * 内置方案只改“色”，不改排版：字号、行高、字体、圆角、标题排版都保留用户当前设置。
 * 想连排版一起换，套用方案后手动调。
 */
export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'teal',
    name: '青瓷',
    note: '清爽绿松石，通用性最好',
    scheme: 'light',
    patch: {
      colors: { primary: '#0d9488', secondary: '#14b8a6', accent: '#ea580c', success: '#16a34a', warning: '#f59e0b', error: '#dc2626' },
      body: { background: '#ffffff', color: '#111827' },
      border: { color: '#e5e7eb' },
      dark: { background: '#0b1220', color: '#e6edf3', border: '#243044' }
    }
  },
  {
    id: 'ocean',
    name: '深海',
    note: '沉稳蓝调，适合企业门户',
    scheme: 'light',
    patch: {
      colors: { primary: '#2563eb', secondary: '#38bdf8', accent: '#f59e0b', success: '#059669', warning: '#d97706', error: '#dc2626' },
      body: { background: '#f8fafc', color: '#0f172a' },
      border: { color: '#d9e2ec' },
      dark: { background: '#0a1220', color: '#e2e8f0', border: '#1f2c40' }
    }
  },
  {
    id: 'indigo',
    name: '靛蓝',
    note: '数字感强，偏产品官网',
    scheme: 'light',
    patch: {
      colors: { primary: '#4f46e5', secondary: '#818cf8', accent: '#22d3ee', success: '#10b981', warning: '#f59e0b', error: '#f43f5e' },
      body: { background: '#ffffff', color: '#1e1b4b' },
      border: { color: '#e0e1f5' },
      dark: { background: '#0d0b1e', color: '#e6e4fb', border: '#241f45' }
    }
  },
  {
    id: 'forest',
    name: '森林',
    note: '自然绿，适合环保 / 农业 / 健康',
    scheme: 'light',
    patch: {
      colors: { primary: '#15803d', secondary: '#4ade80', accent: '#ca8a04', success: '#15803d', warning: '#ca8a04', error: '#b91c1c' },
      body: { background: '#f7fbf7', color: '#14261a' },
      border: { color: '#dbe7dd' },
      dark: { background: '#08150d', color: '#d9f2e0', border: '#17301f' }
    }
  },
  {
    id: 'sunset',
    name: '落日',
    note: '暖橙配紫，适合活动 / 品牌页',
    scheme: 'light',
    patch: {
      colors: { primary: '#ea580c', secondary: '#fb923c', accent: '#7c3aed', success: '#16a34a', warning: '#eab308', error: '#dc2626' },
      body: { background: '#fffaf5', color: '#2b1a0f' },
      border: { color: '#f2e0d2' },
      dark: { background: '#1a0f07', color: '#fbe8d9', border: '#36241a' }
    }
  },
  {
    id: 'rose',
    name: '玫瑰',
    note: '品牌红，适合消费 / 内容站',
    scheme: 'light',
    patch: {
      colors: { primary: '#e11d48', secondary: '#fb7185', accent: '#0ea5e9', success: '#059669', warning: '#f59e0b', error: '#be123c' },
      body: { background: '#fff8fa', color: '#2a1017' },
      border: { color: '#f4dde3' },
      dark: { background: '#180a10', color: '#fbe3ea', border: '#33161f' }
    }
  },
  {
    id: 'coffee',
    name: '咖啡',
    note: '暖棕调，适合餐饮 / 手作',
    scheme: 'light',
    patch: {
      colors: { primary: '#92400e', secondary: '#b45309', accent: '#0d9488', success: '#15803d', warning: '#d97706', error: '#b91c1c' },
      body: { background: '#fdfaf5', color: '#2b2016' },
      border: { color: '#ebdfcd' },
      dark: { background: '#160f0a', color: '#f0e5d8', border: '#32261b' }
    }
  },
  {
    id: 'mono',
    name: '极简黑白',
    note: '零装饰，适合作品集 / 文档站',
    scheme: 'light',
    patch: {
      colors: { primary: '#111827', secondary: '#6b7280', accent: '#2563eb', success: '#16a34a', warning: '#d97706', error: '#dc2626' },
      body: { background: '#ffffff', color: '#111827' },
      border: { color: '#e5e7eb' },
      dark: { background: '#0c0d10', color: '#e8eaed', border: '#26282e' }
    }
  },
  {
    id: 'sand',
    name: '暖砂',
    note: '低饱和配色，长文阅读舒服',
    scheme: 'light',
    patch: {
      colors: { primary: '#b07d3a', secondary: '#d9a86c', accent: '#2f6f6a', success: '#4d7c4a', warning: '#c28a1c', error: '#a83c3c' },
      body: { background: '#fbf6ec', color: '#2e2519' },
      border: { color: '#e7dcc8' },
      dark: { background: '#14110b', color: '#eee4d3', border: '#2f2a20' }
    }
  },
  {
    id: 'nord',
    name: '北欧灰',
    note: '冷灰蓝，安静克制',
    scheme: 'light',
    patch: {
      colors: { primary: '#4c566a', secondary: '#81a1c1', accent: '#88c0d0', success: '#87a581', warning: '#d0a04e', error: '#bf616a' },
      body: { background: '#f6f8fb', color: '#2e3440' },
      border: { color: '#dbe1ea' },
      dark: { background: '#0f1319', color: '#e5e9f0', border: '#242b36' }
    }
  },
  {
    id: 'violet',
    name: '紫罗兰',
    note: '高级紫，适合创意 / 科技',
    scheme: 'light',
    patch: {
      colors: { primary: '#7c3aed', secondary: '#a78bfa', accent: '#f59e0b', success: '#10b981', warning: '#f59e0b', error: '#ef4444' },
      body: { background: '#fbf9ff', color: '#241a3d' },
      border: { color: '#e9e2f8' },
      dark: { background: '#110c1e', color: '#ebe5f9', border: '#2a2145' }
    }
  },
  {
    id: 'graphite',
    name: '石墨黑',
    note: '深色底 + 青色点缀，默认深色',
    scheme: 'dark',
    patch: {
      colors: { primary: '#22d3ee', secondary: '#38bdf8', accent: '#a78bfa', success: '#34d399', warning: '#fbbf24', error: '#f87171' },
      body: { background: '#0b0f16', color: '#e6edf3' },
      border: { color: '#1f2937' },
      dark: { background: '#0b0f16', color: '#e6edf3', border: '#2a3644' }
    }
  },
  {
    id: 'midnight',
    name: '午夜紫',
    note: '深紫夜空，适合作品展示',
    scheme: 'dark',
    patch: {
      colors: { primary: '#a78bfa', secondary: '#c4b5fd', accent: '#34d399', success: '#4ade80', warning: '#fbbf24', error: '#fb7185' },
      body: { background: '#120e1f', color: '#e8e3f7' },
      border: { color: '#2a2240' },
      dark: { background: '#120e1f', color: '#e8e3f7', border: '#332a4d' }
    }
  },
  {
    id: 'cyber',
    name: '科技青',
    note: '深底青色霓虹，适合工具站',
    scheme: 'dark',
    patch: {
      colors: { primary: '#06b6d4', secondary: '#22d3ee', accent: '#f472b6', success: '#4ade80', warning: '#facc15', error: '#fb7185' },
      body: { background: '#071319', color: '#d7f3f7' },
      border: { color: '#133341' },
      dark: { background: '#071319', color: '#d7f3f7', border: '#164252' }
    }
  },
  {
    id: 'emerald',
    name: '翡翠深色',
    note: '墨绿底，适合金融 / 数据',
    scheme: 'dark',
    patch: {
      colors: { primary: '#34d399', secondary: '#6ee7b7', accent: '#60a5fa', success: '#34d399', warning: '#fbbf24', error: '#f87171' },
      body: { background: '#08130f', color: '#d6f5e6' },
      border: { color: '#16312a' },
      dark: { background: '#08130f', color: '#d6f5e6', border: '#1d3f36' }
    }
  },
  {
    id: 'daynight',
    name: '昼夜双色',
    note: '浅深两套同源，跟随系统切换',
    scheme: 'auto',
    patch: {
      colors: { primary: '#0f766e', secondary: '#14b8a6', accent: '#f97316', success: '#15803d', warning: '#f59e0b', error: '#dc2626' },
      body: { background: '#ffffff', color: '#0f172a' },
      border: { color: '#e2e8f0' },
      dark: { background: '#0a0f16', color: '#e2e8f0', border: '#22303f' }
    }
  }
];

/** 方案只覆盖给出的字段；没给的（字号、行高、字体、圆角、标题排版）保留当前值 */
export function applyThemePatch(base: SiteTheme, patch: ThemePatch): SiteTheme {
  const next = cloneTheme(normalizeTheme(base));
  for (const [key, value] of Object.entries(patch)) {
    if (!value || typeof value !== 'object') continue;
    const target = (next as unknown as Record<string, unknown>)[key];
    if (!target || typeof target !== 'object') continue;
    for (const [field, fieldValue] of Object.entries(value as Record<string, unknown>)) {
      if (typeof fieldValue !== 'string' || fieldValue.trim() === '') continue;
      if (!(field in (target as Record<string, unknown>))) continue;
      (target as Record<string, unknown>)[field] = fieldValue;
    }
  }
  if (patch.scheme === 'light' || patch.scheme === 'dark' || patch.scheme === 'auto') {
    next.scheme = patch.scheme;
  }
  return next;
}

export function getPreset(id: string): ThemePreset | null {
  return THEME_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** 套用整套方案：配色 + 色彩模式一起换（`patch` 里不含 scheme，它挂在 preset 上） */
export function applyPreset(base: SiteTheme, preset: ThemePreset): SiteTheme {
  const next = applyThemePatch(base, preset.patch);
  next.scheme = preset.scheme;
  return next;
}

/** 当前主题是否与某个内置方案的“配色”完全一致（用来点亮方案卡片） */
export function matchPreset(theme: SiteTheme): ThemePreset | null {
  const safe = normalizeTheme(theme);
  for (const preset of THEME_PRESETS) {
    if (preset.scheme !== safe.scheme) continue;
    const colorsOk =
      !preset.patch.colors ||
      Object.entries(preset.patch.colors).every(
        ([key, value]) => (safe.colors as unknown as Record<string, string>)[key] === value
      );
    const bodyOk = !preset.patch.body || (safe.body.background === preset.patch.body.background && safe.body.color === preset.patch.body.color);
    const darkOk =
      !preset.patch.dark ||
      (safe.dark.background === preset.patch.dark.background &&
        safe.dark.color === preset.patch.dark.color &&
        safe.dark.border === preset.patch.dark.border);
    const borderOk = !preset.patch.border || safe.border.color === preset.patch.border.color;
    if (colorsOk && bodyOk && darkOk && borderOk) return preset;
  }
  return null;
}

/* ------------------------------------------------------------ 面板读写 */

export type ThemeFieldKind = 'color' | 'length' | 'weight' | 'font' | 'raw' | 'decoration' | 'scheme';

/** `colors.primary` / `headings.h2.fontSize` 这类扁平路径 */
export function getThemeValue(theme: SiteTheme, path: string): string {
  const segments = path.split('.');
  let cursor: unknown = theme;
  for (const segment of segments) {
    if (!cursor || typeof cursor !== 'object') return '';
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return typeof cursor === 'string' ? cursor : '';
}

/** 不可变写回：面板每次改动都产生新对象，撤销栈才拿得到干净快照 */
export function setThemeValue(theme: SiteTheme, path: string, value: string): SiteTheme {
  const segments = path.split('.');
  const next = cloneTheme(theme);
  let cursor: Record<string, unknown> = next as unknown as Record<string, unknown>;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const child = cursor[segments[index]];
    if (!child || typeof child !== 'object') return theme;
    cursor = child as Record<string, unknown>;
  }
  const last = segments[segments.length - 1];
  if (!(last in cursor)) return theme;
  cursor[last] = value;
  return next;
}

export function sanitizeThemeField(kind: ThemeFieldKind, value: string, fallback: string): string {
  switch (kind) {
    case 'color':
      return safeColor(value, fallback);
    case 'length':
      return safeLength(value, fallback);
    case 'weight':
      return safeWeight(value, fallback);
    case 'font':
      return safeFontFamily(value, fallback);
    case 'decoration':
      return value === 'underline' ? 'underline' : 'none';
    case 'scheme':
      return value === 'dark' || value === 'auto' || value === 'switch' ? value : 'light';
    default:
      return clean(value, fallback);
  }
}
