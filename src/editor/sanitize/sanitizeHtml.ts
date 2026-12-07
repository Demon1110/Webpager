/**
 * 粘贴净化（§5.5）。
 * 两套白名单：正文粘贴（块级 + 行内语义）、片段参数（`sanitizeRichText`）。
 */
import { isPaletteColor } from '../tailwind/palette';

export interface SanitizeResult {
  html: string;
  removedTags: number;
  removedAttrs: number;
  removedScripts: number;
  removedStyles: number;
  convertedButtons: number;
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

export function sanitizeInlineStyle(style: string): { css: string; removed: number } {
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
    if ((prop === 'color' || prop === 'background-color') && !isPaletteColor(value) && !value.startsWith('#')) {
      // 非默认调色板也能落覆盖类（面板改色统一走覆盖类），这里只做丢弃判定：值本身不安全才丢
    }
    kept.push(`${prop}: ${value};`);
  }
  return { css: kept.join(' '), removed };
}

function cleanAttributes(el: Element, allowData: boolean): { removedAttrs: number; converted: 'span' | 'a' | null; node: Element } {
  let removedAttrs = 0;
  let converted: 'span' | 'a' | null = null;
  let current = el;

  for (const attr of [...el.attributes]) {
    const name = attr.name.toLowerCase();
    const keep = ATTR_WHITELIST.has(name) || (allowData && name.startsWith('data-')) || name.startsWith('aria-');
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
        el.removeAttribute('data-href');
        el.removeAttribute('href');
        converted = 'span';
      }
    } else {
      const span = el.ownerDocument.createElement('span');
      for (const attr of [...el.attributes]) span.setAttribute(attr.name, attr.value);
      span.innerHTML = el.innerHTML;
      el.replaceWith(span);
      el = span;
      converted = 'span';
    }
  }

  return { removedAttrs, converted, node: current };
}

function sanitizeElement(el: Element, allowed: Set<string>, result: SanitizeResult): void {
  const tag = el.tagName.toLowerCase();

  if (DROP_TAGS.has(tag)) {
    if (tag === 'script' || tag === 'iframe' || tag === 'object' || tag === 'embed') result.removedScripts += 1;
    el.remove();
    result.removedTags += 1;
    return;
  }

  if (!allowed.has(tag)) {
    // 表外标签整体剥离，文本子节点上提；上提后的元素要继续净化，不能跳过
    const parent = el.parentNode!;
    const promoted = [...el.children];
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    el.remove();
    result.removedTags += 1;
    for (const child of promoted) sanitizeElement(child, allowed, result);
    return;
  }

  const styleAttr = el.getAttribute('style');
  if (styleAttr !== null) {
    const { css, removed } = sanitizeInlineStyle(styleAttr);
    result.removedStyles += removed;
    if (css) el.setAttribute('style', css);
    else el.removeAttribute('style');
  }

  const { removedAttrs, converted, node } = cleanAttributes(el, true);
  result.removedAttrs += removedAttrs;
  if (converted) result.convertedButtons += 1;

  // button 可能被换成 a/span：改用替换后的元素继续向下净化
  for (const child of [...node.children]) sanitizeElement(child, allowed, result);
}

/** 正文粘贴：块级白名单 + 行内语义标签 */
export function sanitizeHtml(html: string): SanitizeResult {
  const doc = new DOMParser().parseFromString(`<div id="__wp_root">${html}</div>`, 'text/html');
  const root = doc.getElementById('__wp_root')!;
  const result: SanitizeResult = {
    html: '',
    removedTags: 0,
    removedAttrs: 0,
    removedScripts: 0,
    removedStyles: 0,
    convertedButtons: 0
  };
  const allowed = new Set<string>([...BLOCK_TAGS, ...INLINE_SEMANTIC]);
  for (const child of [...root.children]) sanitizeElement(child, allowed, result);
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
    convertedButtons: 0
  };
  for (const child of [...root.children]) sanitizeElement(child, RICH_TAGS, scratch);
  return { html: root.innerHTML, removedTags: scratch.removedTags, removedAttrs: scratch.removedAttrs };
}
