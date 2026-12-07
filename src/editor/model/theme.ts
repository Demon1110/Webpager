/**
 * 站点主题（Global Styles）：把色调、正文、标题、按钮、链接、边框抽成一处配置。
 *
 * 口径：
 * - 只在“元素级默认值”上生效，节点自身的类名 / 覆盖类仍然优先，所以主题是起点不是枷锁。
 * - 所有取值都落成 `--wp-*` CSS 变量，片段与覆盖类可以直接引用，导出后同一份。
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

export interface SiteTheme {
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

const SYSTEM_FONT = 'system-ui, -apple-system, "Segoe UI", "Noto Sans SC", sans-serif';

export const DEFAULT_THEME: SiteTheme = {
  colors: {
    primary: '#0d9488',
    secondary: '#14b8a6',
    accent: '#6366f1',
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

/** 主题变量的完整清单（顺序固定 → 导出字节稳定） */
export function themeVariables(theme: SiteTheme): Array<[string, string]> {
  const safe = normalizeTheme(theme);
  const rows: Array<[string, string]> = [
    ['--wp-color-primary', safeColor(safe.colors.primary, DEFAULT_THEME.colors.primary)],
    ['--wp-color-secondary', safeColor(safe.colors.secondary, DEFAULT_THEME.colors.secondary)],
    ['--wp-color-accent', safeColor(safe.colors.accent, DEFAULT_THEME.colors.accent)],
    ['--wp-color-success', safeColor(safe.colors.success, DEFAULT_THEME.colors.success)],
    ['--wp-color-warning', safeColor(safe.colors.warning, DEFAULT_THEME.colors.warning)],
    ['--wp-color-error', safeColor(safe.colors.error, DEFAULT_THEME.colors.error)],
    ['--wp-color-bg', safeColor(safe.body.background, DEFAULT_THEME.body.background)],
    ['--wp-color-text', safeColor(safe.body.color, DEFAULT_THEME.body.color)],
    ['--wp-font-body', safeFontFamily(safe.body.fontFamily)],
    ['--wp-body-size', safeLength(safe.body.fontSize, DEFAULT_THEME.body.fontSize)],
    ['--wp-body-leading', clean(safe.body.lineHeight, DEFAULT_THEME.body.lineHeight)],
    ['--wp-btn-bg', safeColor(safe.button.background, DEFAULT_THEME.button.background)],
    ['--wp-btn-color', safeColor(safe.button.color, DEFAULT_THEME.button.color)],
    ['--wp-btn-radius', safeLength(safe.button.radius, DEFAULT_THEME.button.radius)],
    ['--wp-btn-weight', safeWeight(safe.button.fontWeight, DEFAULT_THEME.button.fontWeight)],
    ['--wp-link-color', safeColor(safe.link.color, DEFAULT_THEME.link.color)],
    ['--wp-link-decoration', safe.link.decoration === 'underline' ? 'underline' : 'none'],
    ['--wp-border-color', safeColor(safe.border.color, DEFAULT_THEME.border.color)],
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

/**
 * 主题 CSS：`:root` 变量 + 元素级默认值。
 *
 * 两个约束：
 * 1. 全部作用域在 `.wp-page` 之下（`:root` 除外），否则导出站点没事，编辑器自己的按钮会被一起染上主题色；
 * 2. 选择器一律包 `:where()`，把特异性压到 0——主题是**默认值**，任何工具类 / 覆盖类都必须能压过它。
 */
export function themeToCss(theme: SiteTheme): string {
  const safe = normalizeTheme(theme);
  const vars = themeVariables(safe)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join('\n');

  const headings = HEADING_KEYS.map((key) => {
    const heading = safe.headings[key];
    const color = heading.color ? ` color: var(--wp-${key}-color);` : '';
    return `:where(.wp-page) ${key} {${color} font-size: var(--wp-${key}-size); line-height: var(--wp-${key}-leading); font-weight: var(--wp-${key}-weight); }`;
  }).join('\n');

  return `:root {
${vars}
}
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
  border: 1px solid var(--wp-border-color);
  border-radius: var(--wp-border-radius);
}
`;
}

/* ------------------------------------------------------------ 面板读写 */

export type ThemeFieldKind = 'color' | 'length' | 'weight' | 'font' | 'raw' | 'decoration';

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
    default:
      return clean(value, fallback);
  }
}
