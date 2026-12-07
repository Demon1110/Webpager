/**
 * 渲染：节点树 → HTML 字符串（§6.2）。
 * 画布与导出调用同一个 `renderNode()`，只有 mode 一个开关。
 */
import { getFragment } from '../fragments/registry';
import { applyScopeClass, renderFragment } from '../fragments/template';
import type { AssetMeta, ElementNode, Node, Page, Project } from '../model/types';
import { applyIntent, overrideClassOf } from './intent';
import { injectNav } from './nav';

export type RenderMode = 'editor' | 'export';

export interface RenderContext {
  mode: RenderMode;
  nav: Project['nav'];
  assets: Record<string, AssetMeta>;
  /** 收集覆盖类声明：nodeId → decls */
  overrides: Map<string, string[]>;
}

const VOID_TAGS = new Set(['img', 'br', 'hr', 'input', 'source', 'meta', 'link']);

/** 给 HTML 片段的第一个起始标签插入属性（用于编辑模式标记片段实例） */
export function withNodeId(html: string, nodeId: string): string {
  return html.replace(/^(\s*<[a-zA-Z][\w-]*)/, `$1 data-wp-id="${escapeHtml(nodeId)}"`);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function attrsToHtml(attrs: Record<string, string>): string {
  return Object.entries(attrs)
    .map(([key, value]) => ` ${key}="${escapeHtml(value)}"`)
    .join('');
}

function renderImage(node: ElementNode, ctx: RenderContext): string {
  const asset = node.assetId ? ctx.assets[node.assetId] : undefined;
  const src = asset ? (asset.origin === 'url' && asset.sourceUrl ? asset.sourceUrl : `assets/${asset.fileName}`) : node.attrs.src ?? '';
  const alt = asset ? asset.alt : node.attrs.alt ?? '';
  const sizeAttrs =
    asset && asset.width > 0 && asset.height > 0
      ? ` width="${asset.width}" height="${asset.height}"`
      : '';
  const referrer = asset?.origin === 'url' ? ' referrerpolicy="no-referrer"' : '';
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${sizeAttrs}${referrer}${attrsToHtml(
    Object.fromEntries(Object.entries(node.attrs).filter(([k]) => !['src', 'alt', 'width', 'height'].includes(k)))
  )}>`;
}

export function renderNode(node: Node, ctx: RenderContext): string {
  if (node.kind === 'text') return escapeHtml(node.text);

  // 片段实例：按模板渲染，子节点只从 slot 进入
  if (node.fragment) {
    const fragment = getFragment(node.fragment.id);
    if (!fragment) {
      return `<div class="wp-frag-missing" data-fragment="${escapeHtml(node.fragment.id)}"></div>`;
    }
    const slots: Record<string, string> = {};
    for (const [name, list] of Object.entries(node.slots ?? {})) {
      slots[name] = list.map((child) => renderNode(child, ctx)).join('');
    }
    const html = renderFragment({
      manifest: fragment,
      template: fragment.templateHtml,
      props: node.props,
      slots
    });
    const scoped = applyScopeClass(html, fragment.scopeClass);
    const withNav = injectNav(scoped, ctx.nav);
    // 编辑模式给片段根元素挂 id，保证可点选、可测量；导出不加
    return ctx.mode === 'editor' ? withNodeId(withNav, node.id) : withNav;
  }

  const { classList, decls } = node.intent ? applyIntent(node, node.intent) : { classList: node.classList, decls: [] };
  if (decls.length > 0) ctx.overrides.set(node.id, decls);

  const classes = [...classList];
  if (decls.length > 0) classes.push(overrideClassOf(node.id));

  if (node.tag === 'img') return renderImage(node, ctx);

  const tag = node.tag;
  const classAttr = classes.length > 0 ? ` class="${escapeHtml(classes.join(' '))}"` : '';
  const idAttr = ctx.mode === 'editor' ? ` data-wp-id="${escapeHtml(node.id)}"` : '';
  const attrs = attrsToHtml(node.attrs);

  if (VOID_TAGS.has(tag)) return `<${tag}${classAttr}${idAttr}${attrs}>`;

  // 惰性子树：rawHtml 原样输出（未编辑过）
  const inner = node.children === null ? (node.rawHtml ?? '') : node.children.map((child) => renderNode(child, ctx)).join('');
  const slotHtml =
    node.slots && Object.keys(node.slots).length > 0
      ? Object.values(node.slots)
          .flat()
          .map((child) => renderNode(child, ctx))
          .join('')
      : '';

  return `<${tag}${classAttr}${idAttr}${attrs}>${inner}${slotHtml}</${tag}>`;
}

/** 收集树中所有类名（供画布 Tailwind 运行时按需生成） */
export function collectClassNames(node: Node): string[] {
  if (node.kind === 'text') return [];
  const out = [...node.classList];
  if (node.intent) out.push(...applyIntent(node, node.intent).classList);
  if (node.fragment) {
    const fragment = getFragment(node.fragment.id);
    if (fragment) out.push(...classesInHtml(fragment.templateHtml));
  }
  if (node.children) for (const child of node.children) out.push(...collectClassNames(child));
  if (node.slots) {
    for (const list of Object.values(node.slots)) for (const child of list) out.push(...collectClassNames(child));
  }
  return out;
}

function classesInHtml(html: string): string[] {
  const out: string[] = [];
  for (const match of html.matchAll(/class="([^"]*)"/g)) out.push(...match[1].split(/\s+/).filter(Boolean));
  return out;
}

/** 覆盖类 CSS：`.wp-page .wp-n-<id> { ... }`，按 nodeId 排序保证字节稳定 */
export function buildOverrideCss(overrides: Map<string, string[]>): string {
  const ids = [...overrides.keys()].sort();
  return ids
    .map((id) => `.wp-page .${overrideClassOf(id)} { ${overrides.get(id)!.join(' ')} }`)
    .join('\n');
}

export function renderDocument(page: Page, ctx: RenderContext): string {
  const body = renderNode(page.root, ctx);
  const description = page.meta.description
    ? `\n  <meta name="description" content="${escapeHtml(page.meta.description)}">`
    : '';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(page.title)}</title>${description}
  <link rel="stylesheet" href="css/base.css">
  <link rel="stylesheet" href="css/fragments.css">
  <link rel="stylesheet" href="css/utilities.css">
  <link rel="stylesheet" href="css/site.css">
</head>
<body>
${body}
</body>
</html>
`;
}
