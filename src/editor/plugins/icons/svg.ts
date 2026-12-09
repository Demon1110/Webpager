/**
 * Iconify 的图形主体（`<path fill="currentColor" …/>` 这段）→ 可直接塞进节点的内联标记。
 *
 * 取舍：**`<svg>` 是最小节点单位**，不把图形拆成一堆子节点。
 *
 * - 拆成子节点看起来更「模型化」，但实践里没人会去单独选中图标里某一段 `path` 改样式，
 *   反而每插一个图标就多出几十个节点：图层树爆炸、命中检测变慢、协作同步按节点走也会放大；
 * - 图标本来就是一个整体控件，缩放、换色、对齐都是整颗的事，拆开只会让「控制」更难；
 * - 所以这里只做两件事：**净化**（挡住脚本 / 事件属性 / 外链）和**去掉自带尺寸**，
 *   结果直接写进 `<svg>` 节点的 `rawHtml`，`children` 保持 `null`（惰性子树）。
 *
 * 净化走 `sanitizeHtml` 的 SVG 白名单：body 自己是 `<path>` 这种图形标签，单独过正文白名单会被整段剥掉，
 * 所以先包一层 `<svg>` 再取回 innerHTML。
 */
import { sanitizeHtml } from '../../sanitize/sanitizeHtml';

/** 这些属性由我们统一写在外层 `<svg>`，body 里重复出现只会互相打架 */
const DROP_ATTRS = new Set(['xmlns', 'width', 'height']);

export function toSvgBody(body: string): string {
  const markup = body.trim();
  if (!markup) return '';
  const wrapper = document.createElement('div');
  // 先清洗：脚本、事件属性、`href` 一律不留（图标来自网络，不能当可信标记直接用）
  wrapper.innerHTML = sanitizeHtml(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`).html;
  const svg = wrapper.querySelector('svg');
  if (!svg) return '';
  for (const child of [...svg.children]) stripOuterSize(child);
  return svg.innerHTML;
}

/** 图形自己带的 `width/height/xmlns` 交给外层 `<svg>` 决定，避免内外尺寸打架 */
function stripOuterSize(el: Element): void {
  for (const attr of [...el.attributes]) {
    if (DROP_ATTRS.has(attr.name) || attr.name.startsWith('xlink:')) el.removeAttribute(attr.name);
  }
  for (const child of [...el.children]) stripOuterSize(child);
}