/**
 * 注入型 SVG 图标的归一化。
 *
 * 为什么要它：插件/宿主传进来的图标是一段裸 `<svg>` 字符串，而编辑器里图标的尺寸
 * 全靠 `.wp-icon` 这个类（`width/height: 16px` 写在 base.css）。没有类的 `<svg>`
 * 在 flex / grid 按钮里没有固有尺寸，会被压成 0×0——「传了图标但什么都不显示」。
 *
 * 归一化做三件事，都是幂等的：
 * 1. 给根 `<svg>` 补 `wp-icon` 类（已有 class 的合并不覆盖）；
 * 2. 没有 `width`/`height` 属性时补 `1em`——即使宿主没加载编辑器 CSS 也不会塌成 0；
 * 3. 纯填色图标（只写 `fill` 不写 `stroke`）打上 `data-wp-fill`：`.wp-icon` 默认
 *    `fill: none; stroke: currentColor`，是给线性图标用的，填色图标会被它清空。
 */

const SVG_OPEN = /<svg\b([^>]*)>/i;

/** 把一段裸 SVG 变成「在编辑器里一定看得见」的图标；不是 SVG 就原样返回 */
export function ensureIconSvg(raw: string, className = 'wp-icon'): string {
  const source = raw.trim();
  if (!source) return '';
  const match = SVG_OPEN.exec(source);
  if (!match) return source;

  let attrs = match[1];

  // 1. 类名：有就并进去，没有就补
  const classMatch = /\bclass\s*=\s*"([^"]*)"/i.exec(attrs);
  if (classMatch) {
    const list = classMatch[1].split(/\s+/).filter(Boolean);
    if (!list.includes(className)) {
      attrs = attrs.replace(classMatch[0], `class="${[...list, className].join(' ')}"`);
    }
  } else {
    attrs = ` class="${className}"${attrs}`;
  }

  // 2. 固有尺寸：只有 viewBox 的 svg 在 flex/grid 里会塌成 0
  if (!/\bwidth\s*=/i.test(attrs)) attrs = ` width="1em"${attrs}`;
  if (!/\bheight\s*=/i.test(attrs)) attrs = ` height="1em"${attrs}`;

  // 3. 填色图标：`.wp-icon` 会把 fill 清成 none，这类图标得单独放行
  const hasStroke = /\bstroke\s*=/i.test(source);
  const hasFill = /\bfill\s*=\s*"(?!none)/i.test(source);
  if (hasFill && !hasStroke && !/\bdata-wp-fill\b/i.test(attrs)) attrs = ` data-wp-fill="1"${attrs}`;

  return source.replace(match[0], `<svg${attrs}>`);
}