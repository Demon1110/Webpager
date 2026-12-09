/**
 * 粘贴净化（§5.5）。
 * 两套白名单：正文粘贴（块级 + 行内语义）、片段参数（`sanitizeRichText`）。
 */

export interface SanitizeWarning {
  code: 'W-INLINE-DROP' | 'W-BTN-HREF-DROP';
  /** 人读细节：`<tag> { prop: value }` 或原始 href */
  detail: string;
}

export interface SanitizeResult {
  html: string;
  removedTags: number;
  removedAttrs: number;
  removedScripts: number;
  removedStyles: number;
  removedComments: number;
  convertedButtons: number;
  /** 被丢掉的 `loading="lazy"` 数量（懒加载在静态导出里没有意义） */
  skippedLazy: number;
  /** 粘贴期的告警（§6.1 的 W-INLINE-DROP / W-BTN-HREF-DROP），导出并进 report.json */
  warnings: SanitizeWarning[];
}


const BLOCK_TAGS = new Set([
  'div',
  'span',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'nav',
  'aside',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'a',
  'img',
  'picture',
  'source',
  'ul',
  'ol',
  'li',
  'figure',
  'figcaption',
  'blockquote',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'button',
  'svg'
]);

/** 行内语义标签：正文通道保留，落成 ElementNode */
const INLINE_SEMANTIC = new Set(['strong', 'b', 'em', 'i', 'u', 's', 'mark', 'code', 'br']);

const RICH_TAGS = new Set(['strong', 'em', 'b', 'i', 'a', 'br', 'ul', 'ol', 'li']);

const DROP_TAGS = new Set(['script', 'iframe', 'object', 'embed', 'form', 'input', 'link', 'meta', 'style', 'template']);

const ATTR_WHITELIST = new Set(['class', 'id', 'href', 'src', 'alt', 'title', 'target', 'rel', 'width', 'height', 'role']);

/**
 * SVG 子树（`<svg>` 里面）单独一套白名单。
 *
 * 为什么需要：正文标签白名单管的是 HTML 语义，`<path>` / `<circle>` 这类图形标签不在里面，
 * 而 `d` / `viewBox` / `stroke-width` 这些属性也不在通用属性表里。没有这一套的话，
 * 粘贴一个 `<svg>` 只能剩个空壳，图标导入回来就消失了。
 *
 * 名字一律小写：HTML 解析器进来时已经小写化（`viewBox` → `viewbox`，导出时浏览器会再纠回去）。
 */
const SVG_TAGS = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'defs',
  'use',
  'symbol',
  'title',
  'desc',
  'clippath',
  'mask',
  'lineargradient',
  'radialgradient',
  'stop',
  'pattern',
  'text',
  'tspan'
]);

const SVG_ATTRS = new Set([
  'viewbox',
  'xmlns',
  'version',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'transform',
  'fill',
  'fill-rule',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'clip-rule',
  'clip-path',
  'color',
  'preserveaspectratio',
  'focusable',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientunits',
  'gradienttransform',
  'patternunits'
]);

const STYLE_PROPS = new Set([
  'background',
  'background-color',
  'background-image',
  'color',
  'border',
  'border-radius',
  'box-shadow',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'display',
  'flex',
  'grid',
  'gap',
  'width',
  'max-width',
  'height',
  'object-fit',
  'opacity',
  'text-align',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing'
]);

const DATA_URI = /^data:image\/(png|jpeg|webp|gif|avif|svg\+xml);base64,/i;

export function isSafeUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') return false;
  if (DATA_URI.test(trimmed)) return true;
  if (/^(https?:|mailto:|tel:)/i.test(trimmed)) return true;
  if (/^(\/|\.\/|\.\.\/|#)/.test(trimmed)) return true;
  return false;
}

function sanitizeStyleValue(value: string): string | null {
  if (/url\(\s*['"]?\s*javascript:/i.test(value)) return null;
  if (/expression\s*\(/i.test(value)) return null;
  if (/-moz-binding/i.test(value)) return null;
  return value.trim();
}

/** 颜色声明必须能通过 `CSS.supports("color", v)`；环境没有 CSS.supports 时不做判定（不误杀） */
function isColorValueAcceptable(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') return false;
  const css = (globalThis as { CSS?: { supports?: (property: string, value: string) => boolean } }).CSS;
  if (typeof css?.supports !== 'function') return true;
  try {
    return css.supports('color', trimmed);
  } catch {
    return true;
  }
}

export function sanitizeInlineStyle(
  style: string,
  context: { tag: string; warnings?: SanitizeWarning[] } = { tag: 'element' }
): { css: string; removed: number } {
  let removed = 0;
  const kept: string[] = [];
  for (const chunk of style.split(';')) {
    const index = chunk.indexOf(':');
    if (index === -1) continue;
    const prop = chunk.slice(0, index).trim().toLowerCase();
    const value = sanitizeStyleValue(chunk.slice(index + 1));
    if (!STYLE_PROPS.has(prop) || value === null) {
      removed += 1;
      continue;
    }
    // 颜色声明非法 → 丢弃该条声明并记 W-INLINE-DROP（不阻断粘贴）
    if ((prop === 'color' || prop === 'background-color') && !value.startsWith('var(') && !isColorValueAcceptable(value)) {
      removed += 1;
      context.warnings?.push({
        code: 'W-INLINE-DROP',
        detail: `<${context.tag}> { ${prop}: ${value} }`
      });
      continue;
    }
    kept.push(`${prop}: ${value};`);
  }
  return { css: kept.join(' '), removed };
}

function cleanAttributes(
  el: Element,
  allowData: boolean,
  warnings?: SanitizeWarning[],
  svgScope = false
): { removedAttrs: number; converted: 'a' | null; node: Element } {
  let removedAttrs = 0;
  let converted: 'a' | null = null;
  let current = el;

  for (const attr of [...el.attributes]) {
    const name = attr.name.toLowerCase();
    // SVG 子树用图形属性表；它自己的 href（`<use>`）仍不放行，避免 xlink 注入
    const keep = svgScope
      ? SVG_ATTRS.has(name) || name.startsWith('aria-') || (allowData && name.startsWith('data-'))
      : ATTR_WHITELIST.has(name) || (allowData && name.startsWith('data-')) || name.startsWith('aria-');
    if (!keep) {
      el.removeAttribute(attr.name);
      removedAttrs += 1;
      continue;
    }
    if ((name === 'href' || name === 'src') && !isSafeUrl(attr.value)) {
      el.removeAttribute(attr.name);
      removedAttrs += 1;
    }
    if (name === 'target' && !['_self', '_blank'].includes(attr.value)) {
      el.removeAttribute('target');
      removedAttrs += 1;
    }
    if (name === 'target' && attr.value === '_blank') {
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }

  if (el.tagName.toLowerCase() === 'button') {
    const dataHref = el.getAttribute('data-href');
    const href = el.getAttribute('href');
    const target = dataHref ?? href;
    if (target) {
      if (isSafeUrl(target)) {
        const anchor = el.ownerDocument.createElement('a');
        anchor.setAttribute('href', target);
        for (const attr of [...el.attributes]) {
          if (attr.name.toLowerCase() !== 'data-href' && attr.name.toLowerCase() !== 'href') {
            anchor.setAttribute(attr.name, attr.value);
          }
        }
        anchor.innerHTML = el.innerHTML;
        el.replaceWith(anchor);
        el = anchor;
        converted = 'a';
      } else {
        warnings?.push({ code: 'W-BTN-HREF-DROP', detail: `${target}` });
        el.removeAttribute('data-href');
        el.removeAttribute('href');
      }
    } else {
      // 保留 button 语义：只把没有行为的按钮降级成 span 会破坏导入片段的还原度，
      // 也会让 title-font / rounded 这些按钮样式失去语义载体。强制 type=button 防止误触发表单提交。
    }
    if (el.tagName.toLowerCase() === 'button' && !el.hasAttribute('type')) el.setAttribute('type', 'button');
  }

  return { removedAttrs, converted, node: current };
}

function sanitizeElement(el: Element, allowed: Set<string>, result: SanitizeResult, insideSvg = false): void {
  const tag = el.tagName.toLowerCase();
  const svgScope = insideSvg || tag === 'svg';
  const inWhitelist = insideSvg ? SVG_TAGS.has(tag) : allowed.has(tag);

  if (DROP_TAGS.has(tag)) {
    if (tag === 'script' || tag === 'iframe' || tag === 'object' || tag === 'embed') result.removedScripts += 1;
    el.remove();
    result.removedTags += 1;
    return;
  }

  if (!inWhitelist) {
    // 表外标签整体剥离，文本子节点上提；上提后的元素要继续净化，不能跳过
    const parent = el.parentNode!;
    const promoted = [...el.children];
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    el.remove();
    result.removedTags += 1;
    for (const child of promoted) sanitizeElement(child, allowed, result, insideSvg);
    return;
  }

  const styleAttr = el.getAttribute('style');
  if (styleAttr !== null) {
    const { css, removed } = sanitizeInlineStyle(styleAttr, { tag, warnings: result.warnings });
    result.removedStyles += removed;
    if (css) el.setAttribute('style', css);
    else el.removeAttribute('style');
  }

  if (el.getAttribute('loading')?.toLowerCase() === 'lazy') result.skippedLazy += 1;

  const { removedAttrs, converted, node } = cleanAttributes(el, true, result.warnings, svgScope);
  result.removedAttrs += removedAttrs;
  if (converted) result.convertedButtons += 1;

  // button 可能被换成 a/span：改用替换后的元素继续向下净化
  for (const child of [...node.children]) sanitizeElement(child, allowed, result, svgScope);
}

/** 注释整段丢掉（构建期样板注释没有保留价值），并计入剥离统计 */
function stripComments(root: Element, result: SanitizeResult): void {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 128 /* NodeFilter.SHOW_COMMENT */);
  const found: Node[] = [];
  while (walker.nextNode()) found.push(walker.currentNode);
  for (const node of found) {
    result.removedComments += 1;
    node.parentNode?.removeChild(node);
  }
}

/** 正文粘贴允许的标签集合（解析管线也复用它） */
export const DEFAULT_ALLOWED_TAGS: Set<string> = new Set<string>([...BLOCK_TAGS, ...INLINE_SEMANTIC]);

/** 空统计对象（管线与测试共用） */
export function emptySanitizeResult(): SanitizeResult {
  return {
    html: '',
    removedTags: 0,
    removedAttrs: 0,
    removedScripts: 0,
    removedStyles: 0,
    removedComments: 0,
    convertedButtons: 0,
    skippedLazy: 0,
    warnings: []
  };
}

/** 就地净化一棵子树：解析管线把净化当成一个 stage 时用 */
export function sanitizeElementInPlace(root: Element, allowed: Set<string>, result: SanitizeResult): void {
  for (const child of [...root.children]) sanitizeElement(child, allowed, result);
  stripComments(root, result);
  result.html = root.innerHTML;
}

/** 正文粘贴：块级白名单 + 行内语义标签 */
export function sanitizeHtml(html: string): SanitizeResult {
  const doc = new DOMParser().parseFromString(`<div id="__wp_root">${html}</div>`, 'text/html');
  const root = doc.getElementById('__wp_root')!;
  const result = emptySanitizeResult();
  const allowed = DEFAULT_ALLOWED_TAGS;
  for (const child of [...root.children]) sanitizeElement(child, allowed, result);
  stripComments(root, result);
  result.html = root.innerHTML;
  return result;
}

/** 片段参数（richText）：只放行 strong em b i a br ul ol li */
export function sanitizeRichText(html: string): { html: string; removedTags: number; removedAttrs: number } {
  const doc = new DOMParser().parseFromString(`<div id="__wp_rich">${html}</div>`, 'text/html');
  const root = doc.getElementById('__wp_rich')!;
  const scratch: SanitizeResult = {
    html: '',
    removedTags: 0,
    removedAttrs: 0,
    removedScripts: 0,
    removedStyles: 0,
    removedComments: 0,
    convertedButtons: 0,
    skippedLazy: 0,
    warnings: []
  };
  for (const child of [...root.children]) sanitizeElement(child, RICH_TAGS, scratch);
  stripComments(root, scratch);
  return { html: root.innerHTML, removedTags: scratch.removedTags, removedAttrs: scratch.removedAttrs };
}
