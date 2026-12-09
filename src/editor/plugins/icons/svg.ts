/**
 * Iconify 的图形主体（`<path fill="currentColor" …/>` 这段）→ 节点规格。
 *
 * 为什么不直接塞 innerHTML 字符串：本项目的画布与导出一律由模型渲染（`renderNode`），
 * 节点树才是真源（撤销、协作、导出、样式面板都只看它）。所以图标必须以**真正的节点**
 * 落进模型：`<svg>` 一个节点 + 里面每个图形一个子节点，用户在样式面板里还能单独调某一段。
 *
 * 解析用 `image/svg+xml` 而不是 `text/html`：前者保留属性大小写（`viewBox` / `gradientUnits`），
 * 后者会先小写化再靠浏览器的 SVG 纠正表还原，绕一圈没必要。解析失败（脏 body）返回空数组，
 * 由调用方决定是插个空 svg 还是直接报错。
 */
export interface SvgSpec {
  tag: string;
  attrs: Record<string, string>;
  children: SvgSpec[];
}

/** 这些属性由我们统一写在外层 `<svg>`，子节点上重复出现只会互相打架 */
const DROP_ATTRS = new Set(['xmlns', 'width', 'height']);

export function parseSvgBody(body: string): SvgSpec[] {
  const markup = body.trim();
  if (!markup) return [];
  let root: Element | null = null;
  try {
    const doc = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`,
      'image/svg+xml'
    );
    // 解析失败时浏览器会塞一个 <parsererror>
    if (!doc.querySelector('parsererror')) root = doc.documentElement;
  } catch {
    root = null;
  }
  if (!root) {
    // XML 解析失败时退一步：按 HTML 片段解析（属性大小写会低一档，但图形不会整块丢）
    try {
      const doc = new DOMParser().parseFromString(`<svg>${markup}</svg>`, 'text/html');
      root = doc.querySelector('svg');
    } catch {
      root = null;
    }
  }
  if (!root) return [];
  return [...root.children].map(toSpec);
}

function toSpec(el: Element): SvgSpec {
  const attrs: Record<string, string> = {};
  for (const attr of [...el.attributes]) {
    const name = attr.name;
    if (DROP_ATTRS.has(name) || name.startsWith('xlink:')) continue;
    attrs[name] = attr.value;
  }
  return {
    tag: el.localName,
    attrs,
    children: [...el.children].map(toSpec)
  };
}