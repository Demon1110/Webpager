/**
 * 渲染：节点树 → HTML 字符串（§6.2）。
 * 画布与导出调用同一个 `renderNode()`，只有 mode 一个开关。
 */
import { getFragment } from '../fragments/registry';
import { applyScopeClass, renderFragment } from '../fragments/template';
import type { AssetMeta, ElementNode, Node, Page, Project } from '../model/types';
import { animAttrs, withAnim } from '../motion/motion';
import { styleDeclsOf } from './inlineStyle';
import { applyIntent, overrideClassOf } from './intent';
import { injectNav, navHtml } from './nav';

export type RenderMode = 'editor' | 'export';

export interface RenderContext {
  mode: RenderMode;
  nav: Project['nav'];
  assets: Record<string, AssetMeta>;
  /** 收集覆盖类声明：nodeId → decls */
  overrides: Map<string, string[]>;
  /**
   * 保留 `data-wp-nav` 占位、且不填充导航项。
   * 仅“节点树另存为片段”时开启：模板里要留占位，不能把当时的导航项固化进去。
   */
  keepNavPlaceholder?: boolean;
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

function renderImage(node: ElementNode, ctx: RenderContext, classAttr: string, idAttr: string): string {
  const asset = node.assetId ? ctx.assets[node.assetId] : undefined;
  const src = asset ? (asset.origin === 'url' && asset.sourceUrl ? asset.sourceUrl : `assets/${asset.fileName}`) : node.attrs.src ?? '';
  const alt = asset ? asset.alt : node.attrs.alt ?? '';
  const sizeAttrs =
    asset && asset.width > 0 && asset.height > 0
      ? ` width="${asset.width}" height="${asset.height}"`
      : '';
  const referrer = asset?.origin === 'url' ? ' referrerpolicy="no-referrer"' : '';
  return `<img${classAttr}${idAttr} src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${sizeAttrs}${referrer}${attrsToHtml(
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
    // 动效只在导出时落属性：画布保持静态终态，指纹才有稳定基准
    const withMotion = ctx.mode === 'export' && node.anim ? withAnim(withNav, node.anim) : withNav;
    // 编辑模式给片段根元素挂 id，保证可点选、可测量；导出不加
    return ctx.mode === 'editor' ? withNodeId(withMotion, node.id) : withMotion;
  }

  const { classList, decls } = node.intent ? applyIntent(node, node.intent) : { classList: node.classList, decls: [] };
  // 内联样式（面板写的 CSS 原生属性）并入同一个覆盖类，后写者覆盖先写者
  const allDecls = [...decls, ...styleDeclsOf(node.inlineStyle)];
  if (allDecls.length > 0) ctx.overrides.set(node.id, allDecls);

  const classes = [...classList];
  if (allDecls.length > 0) classes.push(overrideClassOf(node.id));

  const tag = node.tag;
  const classAttr = classes.length > 0 ? ` class="${escapeHtml(classes.join(' '))}"` : '';
  const idAttr = ctx.mode === 'editor' ? ` data-wp-id="${escapeHtml(node.id)}"` : '';

  if (node.tag === 'img') return renderImage(node, ctx, classAttr, idAttr);

  const motionAttr = ctx.mode === 'export' && node.anim ? animAttrs(node.anim) : '';
  const navVariant = node.attrs['data-wp-nav'];
  const keepNav = Boolean(navVariant) && ctx.keepNavPlaceholder === true;
  const attrs = attrsToHtml(
    navVariant && !keepNav
      ? Object.fromEntries(Object.entries(node.attrs).filter(([key]) => key !== 'data-wp-nav'))
      : node.attrs
  );

  if (VOID_TAGS.has(tag)) return `<${tag}${classAttr}${idAttr}${motionAttr}${attrs}>`;

  // 惰性子树：rawHtml 原样输出（未编辑过）
  const inner = node.children === null ? (node.rawHtml ?? '') : node.children.map((child) => renderNode(child, ctx)).join('');
  const slotHtml =
    node.slots && Object.keys(node.slots).length > 0
      ? Object.values(node.slots)
          .flat()
          .map((child) => renderNode(child, ctx))
          .join('')
      : '';
  // data-wp-nav 占位：导航是唯一真源，每次渲染按当前导航项填充；另存为片段时保留空占位
  const innerNav = navVariant && !keepNav ? navHtml(navVariant, ctx.nav) : '';

  return `<${tag}${classAttr}${idAttr}${motionAttr}${attrs}>${innerNav}${inner}${slotHtml}</${tag}>`;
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
