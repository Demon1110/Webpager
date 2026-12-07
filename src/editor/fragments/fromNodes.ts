/**
 * “选中节点树 → 另存为自建片段”（§5.7 模板约定的反向出口）。
 *
 * 与 `createFromHtml()` 的区别：输入不是用户粘贴的陌生 HTML，而是本工程里已经净化过的节点树，
 * 因此不再跑 sanitize，只做三件事：
 *  1. 用 editor 模式渲染（`data-wp-nav` 保留为占位，导航仍是唯一真源）；
 *  2. 把覆盖类里的声明（intent + inlineStyle）回收成元素的 `style` 属性——片段 HTML 里没有
 *     `.wp-page .wp-n-<id>` 这份 CSS，不回收就会丢样式；展开插入时又会重新折回覆盖类；
 *  3. 抹掉 `data-wp-id` 等编辑器私有属性。
 */
import type { Node, Project } from '../model/types';
import { escapeHtml, renderNode, type RenderContext } from '../render/renderNode';

export interface TemplateFromNodeResult {
  html: string;
  /** 被回收进 style 属性的节点数 */
  inlinedStyleNodes: number;
  /** 模板里的元素节点数 */
  elementCount: number;
}

/** 把一棵节点树转成片段模板 HTML（单一根元素） */
export function templateHtmlFromNode(node: Node, project: Project): TemplateFromNodeResult {
  const overrides = new Map<string, string[]>();
  const ctx: RenderContext = {
    mode: 'editor',
    nav: project.nav,
    assets: project.assets,
    overrides,
    keepNavPlaceholder: true
  };
  const raw = renderNode(node, ctx);

  // 纯文本选中：片段必须是元素根，包一层 p
  if (node.kind === 'text') {
    return { html: `<p>${escapeHtml(node.text)}</p>`, inlinedStyleNodes: 0, elementCount: 1 };
  }

  const doc = new DOMParser().parseFromString(`<div id="__wp_root">${raw}</div>`, 'text/html');
  const wrap = doc.getElementById('__wp_root');
  if (!wrap) return { html: raw, inlinedStyleNodes: 0, elementCount: 0 };

  let inlinedStyleNodes = 0;
  let elementCount = 0;
  for (const el of Array.from(wrap.querySelectorAll('*'))) {
    elementCount += 1;
    const id = el.getAttribute('data-wp-id');
    el.removeAttribute('data-wp-id');

    const decls = id ? overrides.get(id) : undefined;
    if (decls && decls.length > 0) {
      const existing = el.getAttribute('style')?.trim() ?? '';
      const merged = `${existing ? `${existing.replace(/;\s*$/, '')}; ` : ''}${decls.join(' ')}`;
      el.setAttribute('style', merged);
      inlinedStyleNodes += 1;
    }

    // 覆盖类名指向原节点 id、片段作用域类指向原片段：模板里都没有对应 CSS，留着只会误导
    const cls = el.getAttribute('class');
    if (cls) {
      const kept = cls.split(/\s+/).filter((token) => token && !/^wp-(n|f)-/.test(token));
      if (kept.length > 0) el.setAttribute('class', kept.join(' '));
      else el.removeAttribute('class');
    }

    for (const attr of el.getAttributeNames()) {
      if (/^data-wp/i.test(attr) && attr !== 'data-wp-nav') el.removeAttribute(attr);
    }
  }

  const roots = Array.from(wrap.children);
  // 理论上只有一个根（选中的是单个元素），多根时补一层 div 保证片段契约
  const html = roots.length === 1 ? roots[0].outerHTML : `<div>${wrap.innerHTML}</div>`;
  return { html: html.trim(), inlinedStyleNodes, elementCount };
}
