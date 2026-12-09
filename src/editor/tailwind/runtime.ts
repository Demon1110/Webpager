/**
 * 画布内 Tailwind 运行时（§4 / §6.2）。
 *
 * 项目不引入 Tailwind 编译链：画布与导出都要离线、结果确定，而且类名是运行期
 * 由用户粘贴/编辑出来的，构建期扫描不到。所以这里是一个按需编译的模拟器——
 * 只覆盖常用工具类，但按 Tailwind v3 的真实取值表实现，避免“粘贴过来的类名不生效”。
 *
 * 生成的规则写进 `<style data-tw>`，导出时原样快照成 css/utilities.css。
 */
import { EXACT, GRADIENT_DIR, GRADIENT_IMAGE, SIZE_PROPS, SPACE_PROPS } from './exact';
import { colorHex } from './paletteHex';
import { parseUtilityClass, type UtilityToken } from './parseUtilityClass';
import { FONT_FAMILY, FONT_SIZE, FONT_WEIGHT, FRACTION, LEADING, RADIUS, SIDES, SPACE, TRACKING } from './scales';
import { DARK_VARIANT, GROUP_VARIANTS, PSEUDO_CHILD, RESPONSIVE, STATE_VARIANTS } from './variants';

/* -------------------------------------------------------------- 解析与生成 */

/* ---------------------------------------------------------------- 工具函数 */

/** 间距 / 比例 / 关键字 → CSS 长度；识别不了返回 null（不产无效声明） */
function lengthOf(value: string, arbitrary: boolean, allowFraction = true): string | null {
  if (arbitrary) {
    if (value === '') return null;
    // 纯数字的任意值补 px（`p-[13]` 是常见手误）
    return /^-?\d+(\.\d+)?$/.test(value) ? `${value}px` : value;
  }
  if (allowFraction && FRACTION[value]) return FRACTION[value];
  const space = SPACE[value];
  if (space) return space;
  return null;
}

function negative(decls: string, isNegative: boolean | undefined): string {
  if (!isNegative) return decls;
  return decls.replace(/(-?\d*\.?\d+)(px|%|rem|em|vh|vw|ch)?/g, (match, num: string, unit: string | undefined) => {
    if (num === '0') return match;
    return `-${num}${unit ?? ''}`;
  });
}

function restOf(token: UtilityToken): string {
  if (token.arbitrary) return `${token.utility}-[${token.value}]`;
  return token.value ? `${token.utility}-${token.value}` : token.utility;
}

function joinSides(props: string[], value: string): string {
  return props.map((prop) => `${prop}: ${value};`).join(' ');
}

/* ---------------------------------------------------------------- 解析 */

interface Resolved {
  decls: string;
  /** 选择器后缀（space-y 这类要打到子元素上） */
  suffix?: string;
}

function resolveToken(token: UtilityToken): Resolved | null {
  const rest = restOf(token);
  const value = token.value;

  if (!token.arbitrary) {
    const exact = EXACT[rest];
    if (exact) return { decls: exact };
  }

  const sides = SIDES[token.utility];

  /* 内边距 / 外边距 / inset / gap */
  if (sides && SPACE_PROPS.has(token.utility)) {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    return { decls: negative(joinSides(sides, len), token.negative) };
  }
  if (sides && token.utility === 'inset') {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    return { decls: negative(joinSides(sides, len), token.negative) };
  }
  if (sides && /^inset-(x|y)$|^(top|right|bottom|left)$/.test(token.utility)) {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    return { decls: negative(joinSides(sides, len), token.negative) };
  }
  if (token.utility === 'gap' || token.utility === 'gap-x' || token.utility === 'gap-y') {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    return { decls: joinSides(sides ?? ['gap'], len) };
  }

  /* 尺寸 */
  const sizeProp = SIZE_PROPS[token.utility];
  if (sizeProp && !token.arbitrary) {
    const len = lengthOf(value, false);
    if (!len) return null;
    if (token.utility === 'size') {
      return { decls: `width: ${len}; height: ${len};` };
    }
    return { decls: `${sizeProp}: ${len};` };
  }
  if (sizeProp && token.arbitrary) {
    const len = lengthOf(value, true, false);
    if (!len) return null;
    if (token.utility === 'size') return { decls: `width: ${len}; height: ${len};` };
    return { decls: `${sizeProp}: ${len};` };
  }

  /* 圆角 */
  if (token.utility.startsWith('rounded')) {
    const radius = token.arbitrary ? value : RADIUS[value] ?? null;
    if (radius === null) return null;
    const map: Record<string, string[]> = {
      rounded: ['border-radius'],
      'rounded-t': ['border-top-left-radius', 'border-top-right-radius'],
      'rounded-b': ['border-bottom-left-radius', 'border-bottom-right-radius'],
      'rounded-l': ['border-top-left-radius', 'border-bottom-left-radius'],
      'rounded-r': ['border-top-right-radius', 'border-bottom-right-radius'],
      'rounded-s': ['border-start-start-radius', 'border-end-start-radius'],
      'rounded-e': ['border-start-end-radius', 'border-end-end-radius'],
      'rounded-tl': ['border-top-left-radius'],
      'rounded-tr': ['border-top-right-radius'],
      'rounded-br': ['border-bottom-right-radius'],
      'rounded-bl': ['border-bottom-left-radius']
    };
    const props = map[token.utility];
    if (!props) return null;
    return { decls: joinSides(props, radius) };
  }

  /* 边框宽度 / 颜色 / 样式 */
  if (token.utility === 'border' || /^border-(x|y|t|r|b|l|s|e)$/.test(token.utility)) {
    const hex = colorHex(value);
    if (hex) {
      const props = token.utility === 'border'
        ? ['border-color']
        : (SIDES[token.utility] ?? []).map((prop) => prop.replace('-width', '-color'));
      return props.length ? { decls: joinSides(props, hex) } : null;
    }
    const width = value === '' ? '1px' : /^\d+$/.test(value) ? `${value}px` : null;
    if (width) {
      const props = token.utility === 'border' ? ['border-width'] : SIDES[token.utility] ?? [];
      return props.length ? { decls: joinSides(props, width) } : null;
    }
    return null;
  }

  /* 文本：字号 / 颜色 / 任意值 */
  if (token.utility === 'text') {
    if (token.arbitrary) {
      const hex = colorHex(value);
      if (hex) return { decls: `color: ${hex};` };
      return { decls: `font-size: ${value};` };
    }
    const size = FONT_SIZE[value];
    if (size) return { decls: `font-size: ${size[0]}; line-height: ${size[1]};` };
    const hex = colorHex(value);
    if (hex) return { decls: `color: ${hex};` };
    return null;
  }

  /* 字体族 / 字重 */
  if (token.utility === 'font') {
    const family = FONT_FAMILY[value];
    if (family) return { decls: `font-family: ${family};` };
    const weight = FONT_WEIGHT[value];
    if (weight) return { decls: `font-weight: ${weight};` };
    return null;
  }

  /* 行高 / 字距 */
  if (token.utility === 'leading') {
    if (token.arbitrary) return { decls: `line-height: ${value};` };
    const leading = LEADING[value];
    if (leading) return { decls: `line-height: ${leading};` };
    const space = SPACE[value];
    return space ? { decls: `line-height: ${space};` } : null;
  }
  if (token.utility === 'tracking') {
    if (token.arbitrary) return { decls: `letter-spacing: ${value};` };
    const tracking = TRACKING[value];
    return tracking ? { decls: `letter-spacing: ${tracking};` } : null;
  }

  /* 背景：颜色 / 渐变 / 图片 */
  if (token.utility === 'bg') {
    const hex = colorHex(value);
    if (hex) return { decls: `background-color: ${hex};` };
    if (token.arbitrary) return { decls: `background-color: ${value};` };
    return null;
  }
  if (token.utility === 'bg-gradient-to') {
    const dir = GRADIENT_DIR[value];
    if (!dir) return null;
    return { decls: `--wp-grad-dir: ${dir}; background-image: ${GRADIENT_IMAGE};` };
  }
  if (token.utility === 'from' || token.utility === 'via' || token.utility === 'to') {
    const hex = colorHex(value);
    if (!hex) return null;
    const prop = token.utility === 'from' ? '--wp-grad-from' : token.utility === 'via' ? '--wp-grad-via' : '--wp-grad-to';
    return { decls: `${prop}: ${hex};` };
  }

  /* 栅格 */
  if (token.utility === 'grid-cols') {
    const cols = /^\d+$/.test(value) ? `repeat(${value}, minmax(0, 1fr))` : value;
    return { decls: `grid-template-columns: ${cols};` };
  }
  if (token.utility === 'grid-rows') {
    const rows = /^\d+$/.test(value) ? `repeat(${value}, minmax(0, 1fr))` : value;
    return { decls: `grid-template-rows: ${rows};` };
  }
  if (token.utility === 'col-span') {
    if (value === 'full') return { decls: 'grid-column: 1 / -1;' };
    return /^\d+$/.test(value) ? { decls: `grid-column: span ${value} / span ${value};` } : null;
  }
  if (token.utility === 'row-span') {
    if (value === 'full') return { decls: 'grid-row: 1 / -1;' };
    return /^\d+$/.test(value) ? { decls: `grid-row: span ${value} / span ${value};` } : null;
  }
  if (token.utility === 'col-start') return { decls: `grid-column-start: ${value};` };
  if (token.utility === 'col-end') return { decls: `grid-column-end: ${value};` };
  if (token.utility === 'row-start') return { decls: `grid-row-start: ${value};` };
  if (token.utility === 'row-end') return { decls: `grid-row-end: ${value};` };

  /* 子元素间距（Tailwind 的 space-x/y / divide-x/y 都走子选择器） */
  if (token.utility === 'space-x' || token.utility === 'space-y') {
    if (!token.arbitrary && value === 'reverse') {
      return { decls: 'margin-right: 0;', suffix: ' > :not([hidden]) ~ :not([hidden])' };
    }
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    const prop = token.utility === 'space-x' ? 'margin-left' : 'margin-top';
    return {
      decls: negative(`${prop}: ${len};`, token.negative),
      suffix: ' > :not([hidden]) ~ :not([hidden])'
    };
  }
  if (token.utility === 'divide-x' || token.utility === 'divide-y') {
    const width = value === '' ? '1px' : /^\d+$/.test(value) ? `${value}px` : null;
    if (!width) return null;
    const prop = token.utility === 'divide-x' ? 'border-left-width' : 'border-top-width';
    return { decls: `${prop}: ${width};`, suffix: ' > :not([hidden]) ~ :not([hidden])' };
  }
  if (token.utility === 'divide') {
    const hex = colorHex(value);
    if (!hex) return null;
    return { decls: `border-color: ${hex};`, suffix: ' > :not([hidden]) ~ :not([hidden])' };
  }

  /* 环（按钮/卡片常用） */
  if (token.utility === 'ring') {
    const hex = colorHex(value);
    if (hex) return { decls: `--wp-ring-color: ${hex};` };
    if (value === '') return { decls: 'box-shadow: 0 0 0 3px var(--wp-ring-color, rgb(59 130 246 / 0.5));' };
    const width = token.arbitrary ? value : /^\d+$/.test(value) ? `${value}px` : null;
    if (!width) return null;
    return { decls: `box-shadow: 0 0 0 ${width} var(--wp-ring-color, rgb(59 130 246 / 0.5));` };
  }

  /* 过渡时长 / 延迟 */
  if (token.utility === 'duration') {
    const raw = token.arbitrary ? value : /^\d+$/.test(value) ? `${value}ms` : null;
    return raw ? { decls: `transition-duration: ${raw};` } : null;
  }
  if (token.utility === 'delay') {
    const raw = token.arbitrary ? value : /^\d+$/.test(value) ? `${value}ms` : null;
    return raw ? { decls: `transition-delay: ${raw};` } : null;
  }

  /* 位移 / 缩放 / 旋转 */
  if (token.utility === 'translate-x' || token.utility === 'translate-y') {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    const applied = negative(len, token.negative);
    const prop = token.utility === 'translate-x' ? '--wp-tx' : '--wp-ty';
    return { decls: `${prop}: ${applied}; transform: ${EXACT.transform.replace('transform: ', '')}` };
  }
  if (token.utility === 'scale') {
    const ratio = token.arbitrary ? value : `${Number(value) / 100}`;
    return { decls: `--wp-scale: ${ratio}; transform: ${EXACT.transform.replace('transform: ', '')}` };
  }
  if (token.utility === 'rotate') {
    return { decls: `--wp-rotate: ${token.negative ? '-' : ''}${value}deg; transform: ${EXACT.transform.replace('transform: ', '')}` };
  }

  /* z-index / opacity / order / line-clamp */
  if (token.utility === 'z') {
    const z = token.arbitrary ? value : /^\d+$/.test(value) ? value : null;
    return z ? { decls: `z-index: ${z};` } : null;
  }
  if (token.utility === 'opacity') {
    const ratio = token.arbitrary ? value : /^\d+$/.test(value) ? String(Number(value) / 100) : null;
    return ratio ? { decls: `opacity: ${ratio};` } : null;
  }
  if (token.utility === 'order') {
    const order = value === 'first' ? '-9999' : value === 'last' ? '9999' : value === 'none' ? '0' : /^\d+$/.test(value) ? value : null;
    return order ? { decls: `order: ${order};` } : null;
  }
  if (token.utility === 'line-clamp') {
    return /^\d+$/.test(value)
      ? { decls: `display: -webkit-box; -webkit-line-clamp: ${value}; -webkit-box-orient: vertical; overflow: hidden;` }
      : null;
  }

  /* 文本装饰颜色 */
  if (token.utility === 'decoration') {
    const hex = colorHex(value);
    return hex ? { decls: `text-decoration-color: ${hex};` } : null;
  }
  if (token.utility === 'outline') {
    if (value === 'none') return { decls: 'outline: 2px solid transparent; outline-offset: 2px;' };
    if (value === '') return { decls: 'outline-style: solid;' };
    const hex = colorHex(value);
    if (hex) return { decls: `outline-color: ${hex};` };
    const width = /^\d+$/.test(value) ? `${value}px` : null;
    return width ? { decls: `outline-width: ${width};` } : null;
  }
  if (token.utility === 'outline-offset') {
    const len = lengthOf(value, token.arbitrary);
    return len ? { decls: `outline-offset: ${len};` } : null;
  }

  return null;
}

function escapeClass(raw: string): string {
  return raw.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
}

function selectorFor(token: UtilityToken): string | null {
  let selector = `.${escapeClass(token.raw)}`;

  for (const variant of token.variants) {
    const state = STATE_VARIANTS[variant];
    if (state) {
      selector += state;
      continue;
    }
    const pseudo = PSEUDO_CHILD[variant];
    if (pseudo) {
      selector += pseudo;
      continue;
    }
    const group = GROUP_VARIANTS[variant];
    if (group) {
      selector = `${group} ${selector}`;
      continue;
    }
    if (variant === 'dark') {
      selector += DARK_VARIANT;
      continue;
    }
    if (RESPONSIVE[variant]) continue;
    return null;
  }
  return selector;
}

/** 单条 class → 一条 CSS 规则（含 variants 包裹）；无法生成返回 null
 *
 * mode:
 * - `export`：落真媒体查询，给导出的 utilities.css / 指纹 iframe 用
 * - `canvas`（默认）：媒体查询改成画布断档属性选择器。画布宽度由 frame 的 maxWidth
 *   决定，`@media (min-width:…)` 跟浏览器窗口走，档位预览会失真。
 */
export function ruleForClass(raw: string, mode: 'canvas' | 'export' = 'export'): string | null {
  const token = parseUtilityClass(raw);
  if (!token) return null;

  /* container 是唯一需要多段媒体查询的类 */
  if (raw.replace(/^.*:/, '') === 'container') {
    const base = `.container { width: 100%; margin-left: auto; margin-right: auto; }`;
    const steps: Array<[number, number]> = [
      [640, 640],
      [768, 768],
      [1024, 1024],
      [1280, 1280],
      [1536, 1536]
    ];
    if (mode === 'export') {
      return [base, ...steps.map(([bp, width]) => `@media (min-width: ${bp}px) { .container { max-width: ${width}px; } }`)].join('\n');
    }
    // 画布：按预览档直接锁宽，宽度取该档窗口的上界
    const gated = BP_ORDER.map((bp) => `.wp-canvas[data-wp-bp="${bp}"] .container { max-width: ${PREVIEW_MAX[bp]}px; }`);
    return [base, ...gated, `.wp-canvas:not([data-wp-bp]) .container { max-width: ${PREVIEW_MAX.xl}px; }`].join('\n');
  }

  const resolved = resolveToken(token);
  if (!resolved) return null;

  const selector = selectorFor(token);
  if (!selector) return null;

  let decls = resolved.decls;
  // Tailwind 的边框能看见，靠的是 preflight 里 `border-style: solid`。
  // 这里没有 preflight，所以在设宽度的规则上补一条，否则 `border-t-2` 全是 0 宽。
  if (/border(-(top|right|bottom|left|inline-start|inline-end))?-width\s*:/.test(decls) && !decls.includes('border-style')) {
    decls += ' border-style: solid;';
  }
  if (token.important) {
    decls = decls.replace(/([^;]+);/g, (match) => `${match.trim().replace(/;$/, '')} !important;`);
  }

  const target = `${selector}${resolved.suffix ?? ''} { ${decls} }`;
  const queries = token.variants.map((v) => RESPONSIVE[v]).filter((q): q is string => Boolean(q));
  if (queries.length === 0) return target;

  const envQueries = token.variants.map((v) => ENV_QUERIES[v]).filter((q): q is string => Boolean(q));
  const widthVariants = token.variants.filter((v) => MIN_WIDTH[v] !== undefined || MAX_WIDTH[v] !== undefined);

  if (mode === 'export') {
    let css = target;
    for (const query of queries) css = `@media ${query} { ${css} }`;
    return css;
  }

  // 画布：宽度档翻成“当前预览档”的属性门槛，环境类查询（dark/print/motion）保持媒体查询
  const windows = widthVariants.length > 0 ? canvasWindows(widthVariants) : [...BP_ORDER, null];
  const rules = windows.map((bp) => `${bp ? `.wp-canvas[data-wp-bp="${bp}"] ` : '.wp-canvas:not([data-wp-bp]) '}${target}`);
  let out = rules.join('\n');
  for (const query of envQueries) out = `@media ${query} { ${out} }`;
  return out;
}

/** 预览档映射：自适应按桌面处理 */
const PREVIEW_MAX: Record<string, number> = { sm: 639, md: 1023, lg: 1279, xl: 99999 };
const BP_ORDER = ['sm', 'md', 'lg', 'xl'] as const;

/** 哪些预览档应当应用这条规则；null 表示“自适应”（无档 = 桌面） */
function canvasWindows(variants: string[]): Array<string | null> {
  let minApplies: Array<string | null> = [...BP_ORDER, null];
  let maxApplies: Array<string | null> = [...BP_ORDER, null];

  for (const variant of variants) {
    const min = MIN_WIDTH[variant];
    if (min !== undefined) {
      const allowed = (['sm', 'md', 'lg', 'xl'] as const).filter((bp) => PREVIEW_MAX[bp] >= min);
      minApplies = minApplies.filter((bp) => (bp === null ? true : allowed.includes(bp as (typeof allowed)[number])));
      continue;
    }
    const max = MAX_WIDTH[variant];
    if (max !== undefined) {
      const allowed = (['sm', 'md', 'lg', 'xl'] as const).filter((bp) => PREVIEW_MAX[bp] <= max);
      maxApplies = maxApplies.filter((bp) => (bp === null ? false : allowed.includes(bp as (typeof allowed)[number])));
    }
  }

  const merged = new Set<string | null>(minApplies.filter((bp) => maxApplies.includes(bp)));
  return [...merged];
}

const MIN_WIDTH: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 };
const MAX_WIDTH: Record<string, number> = { 'max-sm': 639, 'max-md': 767, 'max-lg': 1023, 'max-xl': 1279, 'max-2xl': 1535 };
const ENV_QUERIES: Record<string, string> = {
  print: 'print',
  'motion-safe': '(prefers-reduced-motion: no-preference)',
  'motion-reduce': '(prefers-reduced-motion: reduce)'
};

/**
 * 批量生成 utility CSS。
 *
 * 排序不是纯字母序：**带变体的规则必须排在基础规则后面**，否则
 * `sm:text-4xl text-3xl` 这类同时写基础值与断点值的类会打不平——两者特异性相同，
 * 谁后写谁赢。以前按类名排序，`sm:…` 恰好排在 `text-3xl` 前面，导出的字号就停在了
 * 30px（画布因为多了 `[data-wp-bp]` 前缀特异性更高，看不出问题）。
 * 现在的顺序：基础 → 断点（sm→2xl）→ 其它变体，同层内仍按类名，保证两次生成字节一致。
 */
const VARIANT_ORDER = [
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  'max-sm',
  'max-md',
  'max-lg',
  'max-xl',
  'max-2xl',
  'dark',
  'print',
  'motion-safe',
  'motion-reduce'
];

function orderKey(raw: string): [number, string] {
  const token = parseUtilityClass(raw);
  if (!token || token.variants.length === 0) return [0, raw];
  const weight = token.variants.reduce((sum, variant) => {
    const at = VARIANT_ORDER.indexOf(variant);
    return sum + (at === -1 ? VARIANT_ORDER.length : at) + 1;
  }, 0);
  return [token.variants.length * 100 + weight, raw];
}

export function generateUtilityCss(classNames: Iterable<string>, mode: 'canvas' | 'export' = 'export'): string {
  const unique = [...new Set(classNames)].sort((a, b) => {
    const [ka, na] = orderKey(a);
    const [kb, nb] = orderKey(b);
    return ka === kb ? (na < nb ? -1 : na > nb ? 1 : 0) : ka - kb;
  });
  const rules: string[] = [];
  for (const raw of unique) {
    const rule = ruleForClass(raw, mode);
    if (rule) rules.push(rule);
  }
  return rules.join('\n');
}

export interface TailwindRuntimeHandle {
  /** 当前已生成的类名数量 */
  readonly size: number;
  /** 已识别出规则的类名数量 */
  readonly resolved: number;
  /** 见到但没有对应规则（拼错 / 未支持的类名） */
  unresolved(): string[];
  ensure(classes: Iterable<string>): void;
  /** 用当前页面的类名整体替换（删节点后画布与统计要跟着收敛） */
  replace(classes: Iterable<string>): void;
  snapshot(): string;
  dispose(): void;
}

/**
 * 在给定 document 上挂一个 `<style data-tw>`，按需增量生成工具类。
 * 画布用 canvas 模式（媒体查询按预览档翻译），导出与指纹用 export 模式（真媒体查询）。
 */
export function mountTailwindRuntime(doc: Document, mode: 'canvas' | 'export' = 'canvas'): TailwindRuntimeHandle {
  const style = doc.createElement('style');
  style.setAttribute('data-tw', '');
  doc.head.append(style);
  const seen = new Set<string>();
  // 编辑器自身的命名空间（wp-page / wp-n-* / wp-f-*）不是工具类，统计里不计
  const twSeen = (): string[] => [...seen].filter((raw) => !raw.startsWith('wp-'));

  const countResolved = (): number => {
    let n = 0;
    for (const raw of twSeen()) if (ruleForClass(raw, mode)) n += 1;
    return n;
  };

  return {
    get size() {
      return twSeen().length;
    },
    get resolved() {
      return countResolved();
    },
    unresolved() {
      return twSeen().filter((raw) => !ruleForClass(raw, mode)).sort();
    },
    ensure(classes: Iterable<string>) {
      let added = false;
      for (const raw of classes) {
        if (seen.has(raw)) continue;
        seen.add(raw);
        added = true;
      }
      if (added) style.textContent = generateUtilityCss(seen, mode);
    },
    replace(classes: Iterable<string>) {
      const next = new Set<string>();
      for (const raw of classes) if (raw) next.add(raw);
      if (next.size === seen.size) {
        let same = true;
        for (const raw of next) {
          if (!seen.has(raw)) {
            same = false;
            break;
          }
        }
        if (same) return;
      }
      seen.clear();
      for (const raw of next) seen.add(raw);
      style.textContent = generateUtilityCss(seen, mode);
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
