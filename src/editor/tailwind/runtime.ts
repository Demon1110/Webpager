/**
 * 画布内 Tailwind 运行时（§4 / §6.2）。
 * 目标：不依赖外网、结果确定，能覆盖 Tailblocks 一类片段用到的常见工具类；
 * 生成结果写进 `<style data-tw>`，导出时原样快照为 utilities.css。
 */
import { parseUtilityClass, type UtilityToken } from './parseUtilityClass';
import { colorHex } from './paletteHex';

const SPACE: Record<string, string> = {
  '0': '0px',
  '0.5': '2px',
  '1': '4px',
  '1.5': '6px',
  '2': '8px',
  '2.5': '10px',
  '3': '12px',
  '3.5': '14px',
  '4': '16px',
  '5': '20px',
  '6': '24px',
  '7': '28px',
  '8': '32px',
  '9': '36px',
  '10': '40px',
  '11': '44px',
  '12': '48px',
  '14': '56px',
  '16': '64px',
  '20': '80px',
  '24': '96px',
  '28': '112px',
  '32': '128px',
  '36': '144px',
  '40': '160px',
  '48': '192px',
  '56': '224px',
  '64': '256px',
  '72': '288px',
  '80': '320px',
  '96': '384px',
  auto: 'auto'
};

const RADIUS: Record<string, string> = {
  none: '0px',
  sm: '2px',
  '': '4px',
  md: '6px',
  lg: '8px',
  xl: '12px',
  '2xl': '16px',
  '3xl': '24px',
  full: '9999px'
};

const FONT_SIZE: Record<string, [string, string]> = {
  xs: ['12px', '16px'],
  sm: ['14px', '20px'],
  base: ['16px', '24px'],
  lg: ['18px', '28px'],
  xl: ['20px', '28px'],
  '2xl': ['24px', '32px'],
  '3xl': ['30px', '36px'],
  '4xl': ['36px', '40px'],
  '5xl': ['48px', '1'],
  '6xl': ['60px', '1'],
  '7xl': ['72px', '1']
};

const FONT_WEIGHT: Record<string, string> = {
  thin: '100',
  extralight: '200',
  light: '300',
  normal: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
  black: '900'
};

const SPACING_SIDES: Record<string, string[]> = {
  p: ['padding'],
  px: ['padding-left', 'padding-right'],
  py: ['padding-top', 'padding-bottom'],
  pt: ['padding-top'],
  pr: ['padding-right'],
  pb: ['padding-bottom'],
  pl: ['padding-left'],
  m: ['margin'],
  mx: ['margin-left', 'margin-right'],
  my: ['margin-top', 'margin-bottom'],
  mt: ['margin-top'],
  mr: ['margin-right'],
  mb: ['margin-bottom'],
  ml: ['margin-left']
};

const FLEX_ALIGN: Record<string, string> = {
  'items-start': 'align-items: flex-start;',
  'items-center': 'align-items: center;',
  'items-end': 'align-items: flex-end;',
  'items-stretch': 'align-items: stretch;',
  'items-baseline': 'align-items: baseline;',
  'justify-start': 'justify-content: flex-start;',
  'justify-center': 'justify-content: center;',
  'justify-end': 'justify-content: flex-end;',
  'justify-between': 'justify-content: space-between;',
  'justify-around': 'justify-content: space-around;',
  'justify-evenly': 'justify-content: space-evenly;',
  'flex-row': 'flex-direction: row;',
  'flex-row-reverse': 'flex-direction: row-reverse;',
  'flex-col': 'flex-direction: column;',
  'flex-col-reverse': 'flex-direction: column-reverse;',
  'flex-wrap': 'flex-wrap: wrap;',
  'flex-wrap-reverse': 'flex-wrap: wrap-reverse;',
  'flex-nowrap': 'flex-wrap: nowrap;',
  'flex-1': 'flex: 1 1 0%;',
  'flex-auto': 'flex: 1 1 auto;',
  'flex-none': 'flex: none;',
  'flex-grow': 'flex-grow: 1;',
  'flex-shrink-0': 'flex-shrink: 0;'
};

const SIMPLE: Record<string, string> = {
  block: 'display: block;',
  'inline-block': 'display: inline-block;',
  inline: 'display: inline;',
  flex: 'display: flex;',
  'inline-flex': 'display: inline-flex;',
  grid: 'display: grid;',
  hidden: 'display: none;',
  relative: 'position: relative;',
  absolute: 'position: absolute;',
  fixed: 'position: fixed;',
  sticky: 'position: sticky;',
  'mx-auto': 'margin-left: auto; margin-right: auto;',
  'text-left': 'text-align: left;',
  'text-center': 'text-align: center;',
  'text-right': 'text-align: right;',
  'text-justify': 'text-align: justify;',
  uppercase: 'text-transform: uppercase;',
  lowercase: 'text-transform: lowercase;',
  capitalize: 'text-transform: capitalize;',
  truncate: 'overflow: hidden; text-overflow: ellipsis; white-space: nowrap;',
  'overflow-hidden': 'overflow: hidden;',
  'overflow-auto': 'overflow: auto;',
  'w-full': 'width: 100%;',
  'h-full': 'height: 100%;',
  'min-h-screen': 'min-height: 100vh;',
  'w-screen': 'width: 100vw;',
  'max-w-full': 'max-width: 100%;',
  'max-w-screen-sm': 'max-width: 640px;',
  'max-w-screen-md': 'max-width: 768px;',
  'max-w-screen-lg': 'max-width: 1024px;',
  'max-w-screen-xl': 'max-width: 1280px;',
  'max-w-3xl': 'max-width: 48rem;',
  'max-w-4xl': 'max-width: 56rem;',
  'max-w-5xl': 'max-width: 64rem;',
  'max-w-6xl': 'max-width: 72rem;',
  'max-w-7xl': 'max-width: 80rem;',
  'object-cover': 'object-fit: cover;',
  'object-contain': 'object-fit: contain;',
  'object-center': 'object-position: center;',
  'text-white': 'color: #ffffff;',
  'text-black': 'color: #000000;',
  'bg-white': 'background-color: #ffffff;',
  'bg-black': 'background-color: #000000;',
  'bg-transparent': 'background-color: transparent;',
  'bg-cover': 'background-size: cover;',
  'bg-center': 'background-position: center;',
  'bg-no-repeat': 'background-repeat: no-repeat;',
  'border': 'border-width: 1px;',
  'border-0': 'border-width: 0px;',
  'border-2': 'border-width: 2px;',
  'border-4': 'border-width: 4px;',
  'border-t': 'border-top-width: 1px;',
  'border-b': 'border-bottom-width: 1px;',
  'border-solid': 'border-style: solid;',
  'border-none': 'border-style: none;',
  'opacity-0': 'opacity: 0;',
  'opacity-50': 'opacity: 0.5;',
  'opacity-75': 'opacity: 0.75;',
  'opacity-100': 'opacity: 1;',
  'cursor-pointer': 'cursor: pointer;',
  'select-none': 'user-select: none;',
  'pointer-events-none': 'pointer-events: none;',
  'transition': 'transition-property: color, background-color, border-color, opacity, transform; transition-duration: 150ms; transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);',
  'transition-colors': 'transition-property: color, background-color, border-color; transition-duration: 150ms;',
  'transition-transform': 'transition-property: transform; transition-duration: 150ms;',
  'duration-200': 'transition-duration: 200ms;',
  'duration-300': 'transition-duration: 300ms;',
  'shadow': 'box-shadow: 0 1px 3px rgb(0 0 0 / 0.1);',
  'shadow-sm': 'box-shadow: 0 1px 2px rgb(0 0 0 / 0.05);',
  'shadow-md': 'box-shadow: 0 4px 6px rgb(0 0 0 / 0.1);',
  'shadow-lg': 'box-shadow: 0 10px 15px rgb(0 0 0 / 0.1);',
  'shadow-none': 'box-shadow: none;',
  'sr-only': 'position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border-width: 0;'
};

const VARIANTS: Record<string, (css: string) => string> = {
  sm: (css) => `@media (min-width: 640px) { ${css} }`,
  md: (css) => `@media (min-width: 768px) { ${css} }`,
  lg: (css) => `@media (min-width: 1024px) { ${css} }`,
  xl: (css) => `@media (min-width: 1280px) { ${css} }`,
  '2xl': (css) => `@media (min-width: 1536px) { ${css} }`,
  hover: (css) => css.replace('{', ':hover {'),
  focus: (css) => css.replace('{', ':focus {')
};

function value(token: UtilityToken): string {
  if (token.arbitrary) return token.value;
  return SPACE[token.value] ?? `${token.value}px`;
}

function declarationsFor(token: UtilityToken): string | null {
  const { utility, value: v } = token;

  if (SIMPLE[token.raw.replace(/^.*:/, '')]) return SIMPLE[token.raw.replace(/^.*:/, '')];
  if (FLEX_ALIGN[token.raw.replace(/^.*:/, '')]) return FLEX_ALIGN[token.raw.replace(/^.*:/, '')];

  const sides = SPACING_SIDES[utility];
  if (sides) {
    const px = value(token);
    return sides.map((prop) => `${prop}: ${px};`).join(' ');
  }

  switch (utility) {
    case 'gap':
    case 'gap-x':
    case 'gap-y': {
      const prop = utility === 'gap' ? 'gap' : utility === 'gap-x' ? 'column-gap' : 'row-gap';
      return `${prop}: ${value(token)};`;
    }
    case 'rounded':
      return `border-radius: ${token.arbitrary ? v : RADIUS[v] ?? '4px'};`;
    case 'rounded-t':
      return `border-top-left-radius: ${RADIUS[v] ?? '4px'}; border-top-right-radius: ${RADIUS[v] ?? '4px'};`;
    case 'rounded-b':
      return `border-bottom-left-radius: ${RADIUS[v] ?? '4px'}; border-bottom-right-radius: ${RADIUS[v] ?? '4px'};`;
    case 'rounded-l':
      return `border-top-left-radius: ${RADIUS[v] ?? '4px'}; border-bottom-left-radius: ${RADIUS[v] ?? '4px'};`;
    case 'rounded-r':
      return `border-top-right-radius: ${RADIUS[v] ?? '4px'}; border-bottom-right-radius: ${RADIUS[v] ?? '4px'};`;
    case 'rounded-tl':
    case 'rounded-tr':
    case 'rounded-br':
    case 'rounded-bl': {
      const map = {
        'rounded-tl': 'border-top-left-radius',
        'rounded-tr': 'border-top-right-radius',
        'rounded-br': 'border-bottom-right-radius',
        'rounded-bl': 'border-bottom-left-radius'
      } as const;
      return `${map[utility]}: ${RADIUS[v] ?? '4px'};`;
    }
    case 'text': {
      if (FONT_SIZE[v]) return `font-size: ${FONT_SIZE[v][0]}; line-height: ${FONT_SIZE[v][1]};`;
      const hex = colorHex(v);
      return hex ? `color: ${hex};` : null;
    }
    case 'bg': {
      const hex = colorHex(v);
      return hex ? `background-color: ${hex};` : null;
    }
    case 'border': {
      const hex = colorHex(v);
      return hex ? `border-color: ${hex};` : null;
    }
    case 'font': {
      const weight = FONT_WEIGHT[v];
      return weight ? `font-weight: ${weight};` : null;
    }
    case 'leading':
      return `line-height: ${SPACE[v] ?? v};`;
    case 'tracking':
      return `letter-spacing: ${v};`;
    case 'grid-cols':
      return `grid-template-columns: repeat(${v}, minmax(0, 1fr));`;
    case 'col-span':
      return `grid-column: span ${v} / span ${v};`;
    case 'h':
      return `height: ${value(token)};`;
    case 'w':
      return `width: ${value(token)};`;
    case 'mt-auto':
      return 'margin-top: auto;';
    default:
      return null;
  }
}

function escapeClass(raw: string): string {
  return raw.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
}

/** 单条 class → 一条 CSS 规则（含 variants 包裹）；无法生成返回 null */
export function ruleForClass(raw: string): string | null {
  const token = parseUtilityClass(raw);
  if (!token) return null;
  const decls = declarationsFor(token);
  if (!decls) return null;

  let css = `.${escapeClass(token.raw)} { ${decls} }`;
  for (const variant of [...token.variants].reverse()) {
    const wrap = VARIANTS[variant];
    if (!wrap) return null;
    css = wrap(css);
  }
  return css;
}

/** 批量生成 utility CSS：按类名排序，保证两次生成字节一致 */
export function generateUtilityCss(classNames: Iterable<string>): string {
  const unique = [...new Set(classNames)].sort();
  const rules: string[] = [];
  for (const raw of unique) {
    const rule = ruleForClass(raw);
    if (rule) rules.push(rule);
  }
  return rules.join('\n');
}

export interface TailwindRuntimeHandle {
  /** 当前已生成的类名数量 */
  readonly size: number;
  ensure(classes: Iterable<string>): void;
  snapshot(): string;
  dispose(): void;
}

/**
 * 在给定 document 上挂一个 `<style data-tw>`，按需增量生成工具类。
 * 画布与导出共用同一份生成器，保证类覆盖一致。
 */
export function mountTailwindRuntime(doc: Document): TailwindRuntimeHandle {
  const style = doc.createElement('style');
  style.setAttribute('data-tw', '');
  doc.head.append(style);
  const seen = new Set<string>();

  return {
    get size() {
      return seen.size;
    },
    ensure(classes: Iterable<string>) {
      let added = false;
      for (const raw of classes) {
        if (seen.has(raw)) continue;
        seen.add(raw);
        added = true;
      }
      if (added) style.textContent = generateUtilityCss(seen);
    },
    snapshot() {
      return style.textContent ?? '';
    },
    dispose() {
      style.remove();
      seen.clear();
    }
  };
}
