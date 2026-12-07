/**
 * 导航装配（§5.8）：`Project.nav` 是唯一真源，导航片段不在 props 里收数据。
 * 模板里写 `<nav data-wp-nav="inline"></nav>` 这类占位元素，渲染时按变体填充。
 */
import type { NavItem } from '../model/types';

export type NavVariant = 'inline' | 'stack' | 'drawer';

export function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function linkClass(variant: NavVariant): string {
  switch (variant) {
    case 'inline':
      return 'text-sm font-medium text-slate-600 transition-colors hover:text-teal-700';
    case 'stack':
      return 'block py-1 text-sm text-teal-200 transition-colors hover:text-white';
    case 'drawer':
      return 'block px-6 py-3 text-sm font-medium text-teal-900 transition-colors hover:bg-teal-50';
  }
}

function renderItems(items: NavItem[], variant: NavVariant, depth = 0): string {
  const link = linkClass(variant);
  return items
    .map((item) => {
      const label = escapeAttr(item.label || '未命名');
      const href = escapeAttr(item.href || '#');
      const children = item.children?.length
        ? `<div class="${variant === 'inline' ? 'mt-1 flex flex-col gap-1 pl-3' : 'pl-4'}">${renderItems(
            item.children,
            variant,
            depth + 1
          )}</div>`
        : '';
      const aria = href === '#' ? ' aria-disabled="true"' : '';
      return `<div class="${variant === 'inline' ? 'inline-flex flex-col' : ''}"><a href="${href}"${aria} class="${link}">${label}</a>${children}</div>`;
    })
    .join('');
}

/** 按变体渲染导航列表 HTML（展开后的普通节点也用它填内容） */
export function navHtml(variant: string, nav: NavItem[]): string {
  const resolved: NavVariant = variant === 'stack' ? 'stack' : variant === 'drawer' ? 'drawer' : 'inline';
  return renderItems(nav, resolved);
}

/** 把模板里的 `data-wp-nav` 占位元素替换成导航列表 */
export function injectNav(html: string, nav: NavItem[]): string {
  return html.replace(
    /<([a-zA-Z][\w-]*)([^>]*\bdata-wp-nav="([a-z]+)"[^>]*)><\/\1>/g,
    (_match, tag: string, attrs: string, variant: NavVariant) => {
      const inner = renderItems(nav, variant === 'stack' ? 'stack' : variant === 'drawer' ? 'drawer' : 'inline');
      const cleanAttrs = attrs.replace(/\s*data-wp-nav="[a-z]+"/, '');
      return `<${tag}${cleanAttrs}>${inner}</${tag}>`;
    }
  );
}
