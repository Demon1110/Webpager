/**
 * 渲染：节点树 → HTML 字符串（§6.2）。
 * 画布与导出调用同一个 `renderNode()`，只有 mode 一个开关。
 */
import { getFragment } from '../fragments/registry';
import { applyScopeClass, renderFragment } from '../fragments/template';
import { componentTypes, type ComponentTypeRegistry } from '../model/components';
import { devices, type DeviceBreakpoint } from '../model/devices';
import type { SiteTheme } from '../model/theme';
import { themeBootScript } from '../model/themeSwitch';
import type { AssetMeta, Breakpoint, ElementNode, Node, Page, Project, SiteMeta } from '../model/types';
import { animAttrs, withAnim } from '../motion/motion';
import { styleDeclsOf } from './inlineStyle';
import { applyIntent, overrideClassOf } from './intent';
import { injectNav, navHtml } from './nav';

export type RenderMode = 'editor' | 'export';

export interface RenderContext {
  mode: RenderMode;
  nav: Project['nav'];
  assets: Record<string, AssetMeta>;
  /** 编辑态把资产换成可预览地址（内存字节 → object URL）；导出不传，保持 `assets/<file>` */
  resolveAssetSrc?: (asset: AssetMeta) => string;
  /** 收集覆盖类声明：nodeId → decls */
  overrides: Map<string, string[]>;
  /**
   * 收集断点隐藏：nodeId → Breakpoint[]。
   * 只有导出时需要落成媒体查询；编辑模式改用 `data-wp-hidden` + 画布档位规则。
   */
  hiddens?: Map<string, Breakpoint[]>;
  /**
   * 保留 `data-wp-nav` 占位、且不填充导航项。
   * 仅“节点树另存为片段”时开启：模板里要留占位，不能把当时的导航项固化进去。
   */
  keepNavPlaceholder?: boolean;
  /** 站点主题：决定 `<html class="dark">` 与首屏防闪脚本；不传就是纯浅色文档 */
  theme?: SiteTheme;
  /** 站点级元信息：默认语言与页面缺省描述 */
  site?: SiteMeta;
  /**
   * 受限模式（§6.3）：Tailwind 运行时不可用 → 意图全落覆盖类，导出不产出 / 不链接 utilities.css
   */
  restricted?: boolean;
  /** 需要额外 `defer` 加载的脚本（相对产物根），如 `js/theme.js` */
  scripts?: string[];
  /** 额外的样式表（相对产物根），如页面自定义样式集 `css/pages/<page>.css` */
  extraCss?: string[];
  /**
   * 规则化样式：nodeId → 声明文本列表，来自 `Page.styles` / `Project.globalStyles`
   * 里选择器为 `.wp-n-<id>` 的规则。与意图 / 内联声明同一层，排在两者中间。
   */
  ruleDecls?: Map<string, string[]>;
  /**
   * 设备表：断点隐藏要按它的顺序与媒体条件生成。
   * 编辑器会显式传入自己的实例；纯函数调用方（片段快照 / 单测）不传就用内置四档。
   */
  devices?: DeviceBreakpoint[];
  /**
   * 组件类型表：决定标记属性怎么序列化回 HTML。
   * 编辑器传自己的实例；纯函数调用方不传就用默认表。
   */
  components?: ComponentTypeRegistry;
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
  // 外链图：画布用远程 URL 预览，导出改成本地文件（已抓过字节的 localized 才这样分叉）
  const remoteSrc = asset && asset.origin === 'url' && asset.sourceUrl ? asset.sourceUrl : '';
  const useRemote = remoteSrc !== '' && !(asset?.localized && ctx.mode === 'export');
  // 编辑态允许把内存字节换成 object URL（本地上传的图在画布里才能看见）
  const resolved = asset && ctx.mode !== 'export' ? ctx.resolveAssetSrc?.(asset) : undefined;
  const src = asset ? resolved || (useRemote ? remoteSrc : `assets/${asset.fileName}`) : node.attrs.src ?? '';
  const alt = asset ? asset.alt : node.attrs.alt ?? '';
  const sizeAttrs =
    asset && asset.width > 0 && asset.height > 0
      ? ` width="${asset.width}" height="${asset.height}"`
      : '';
  const referrer = useRemote ? ' referrerpolicy="no-referrer"' : '';
  // 还没选图（src 为空）：编辑态给个方块占位，否则 0×0 完全点不到。
  // 只针对空 src——有图的 img 本来就 `:empty`，不能一律撑尺寸。
  const emptyAttr = ctx.mode === 'editor' && !src ? ' data-wp-empty="1"' : '';
  return `<img${classAttr}${idAttr}${emptyAttr} src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${sizeAttrs}${referrer}${attrsToHtml(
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

  const { classList, decls } = node.intent ? applyIntent(node, node.intent, ctx.restricted === true) : { classList: node.classList, decls: [] };
  // 规则化样式的节点声明排在意图之后、内联面板之前（内联仍是最后一道逃生舱）
  const ruleDecls = ctx.ruleDecls?.get(node.id) ?? [];
  const allDecls = [...decls, ...ruleDecls, ...styleDeclsOf(node.inlineStyle)];
  if (allDecls.length > 0) ctx.overrides.set(node.id, allDecls);
  // 断点隐藏：导出走媒体查询（也需要覆盖类做选择器锚点），编辑走 data 属性
  const hidden = node.hidden ?? [];
  if (hidden.length > 0) {
    ctx.hiddens ??= new Map<string, Breakpoint[]>();
    ctx.hiddens.set(node.id, hidden);
  }

  const classes = [...classList];
  if (allDecls.length > 0 || hidden.length > 0) classes.push(overrideClassOf(node.id));

  const tag = node.tag;
  const classAttr = classes.length > 0 ? ` class="${escapeHtml(classes.join(' '))}"` : '';
  const hiddenAttr = ctx.mode === 'editor' && hidden.length > 0 ? ` data-wp-hidden="${escapeHtml(hidden.join(' '))}"` : '';
  // 图层标记：锁定只在画布上生效（禁止误点）；不可见在导出时落成 hidden 属性，
  // 画布改挂 data-wp-invisible，保留占位以便再选中解锁
  const layerAttr =
    ctx.mode === 'editor'
      ? `${node.locked ? ' data-wp-locked="1"' : ''}${node.visible === false ? ' data-wp-invisible="1"' : ''}`
      : '';
  // 导出侧：不可见图层写成原生 hidden，静态站里真正不占位
  const layerExportAttr = ctx.mode === 'export' && node.visible === false ? ' hidden' : '';
  const idAttr = ctx.mode === 'editor' ? ` data-wp-id="${escapeHtml(node.id)}"${hiddenAttr}${layerAttr}` : '';

  if (node.tag === 'img') return renderImage(node, ctx, classAttr, idAttr);

  const motionAttr = ctx.mode === 'export' && node.anim ? animAttrs(node.anim) : '';
  const navVariant = node.attrs['data-wp-nav'];
  const keepNav = Boolean(navVariant) && ctx.keepNavPlaceholder === true;
  // 组件类型：导出 / 画布都写回标记属性，保证 HTML 再导入时还能认回同一个类型
  const registry = ctx.components ?? componentTypes;
  const attrsSource = { ...node.attrs, ...registry.serializeAttrs(node) };
  const attrs = attrsToHtml(
    navVariant && !keepNav
      ? Object.fromEntries(Object.entries(attrsSource).filter(([key]) => key !== 'data-wp-nav'))
      : attrsSource
  );

  if (VOID_TAGS.has(tag)) {
    const voidAttr = ctx.mode === 'editor' && needsEmptyBox(tag) ? ' data-wp-empty="1"' : '';
    return `<${tag}${classAttr}${idAttr}${voidAttr}${layerExportAttr}${motionAttr}${attrs}>`;
  }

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

  // 空节点占位（只在编辑态，纯装饰：不进模型、不进导出）。空节点零高度既看不见也点不到，
  // 分两档挂标记，具体表现交给 canvas.css：
  // - `data-wp-drop`：能接收子节点的容器 → 最小高度 + 虚线 + 「拖内容到这里」
  // - `data-wp-empty`：其余元素（p / h1 / a / span / img …）→ 只撑出可点的一小块，
  //   否则插个空 <p>、空 <a> 在画布上完全找不到，更别说拖或双击
  // 有子节点（inner/innerNav/slotHtml 任一非空）时 `:empty` 自然失效，不用额外判断。
  const droppable = registry.can(node, 'droppable');
  const emptyAttr =
    ctx.mode === 'editor' ? (droppable ? ' data-wp-drop="1"' : needsEmptyBox(tag) ? ' data-wp-empty="1"' : '') : '';

  return `<${tag}${classAttr}${idAttr}${emptyAttr}${layerExportAttr}${motionAttr}${attrs}>${innerNav}${inner}${slotHtml}</${tag}>`;
}

/**
 * 这些标签自己有固有尺寸或本来就是交互控件，撑高度反而会改外观：
 * 表单控件（input / textarea / select）、媒体（video / audio / iframe / canvas）、
 * 分隔线与换行。其余空元素（含空 button）都值得给一块可点的占位。
 */
const SIZED_TAGS = new Set([
  'input',
  'textarea',
  'select',
  'option',
  'br',
  'hr',
  'video',
  'audio',
  'iframe',
  'canvas',
  'source',
  'track',
  'template',
  'script',
  'style'
]);

function needsEmptyBox(tag: string): boolean {
  return !SIZED_TAGS.has(tag.toLowerCase());
}

/** 收集树中所有类名（供画布 Tailwind 运行时按需生成） */
export function collectClassNames(node: Node, restricted = false): string[] {
  if (node.kind === 'text') return [];
  const out = [...node.classList];
  if (node.intent) out.push(...applyIntent(node, node.intent, restricted).classList);
  if (node.fragment) {
    const fragment = getFragment(node.fragment.id);
    if (fragment) out.push(...classesInHtml(fragment.templateHtml));
  }
  if (node.children) for (const child of node.children) out.push(...collectClassNames(child, restricted));
  if (node.slots) {
    for (const list of Object.values(node.slots)) for (const child of list) out.push(...collectClassNames(child, restricted));
  }
  return out;
}

function classesInHtml(html: string): string[] {
  const out: string[] = [];
  for (const match of html.matchAll(/class="([^"]*)"/g)) out.push(...match[1].split(/\s+/).filter(Boolean));
  return out;
}

/** 断点档 → 媒体查询区间（查设备表，插件新增的档位自动带上；无配额不加规则） */
export function buildOverrideCss(
  overrides: Map<string, string[]>,
  hiddens?: Map<string, Breakpoint[]>,
  table: DeviceBreakpoint[] = devices()
): string {
  const blocks: string[] = [];
  for (const id of [...overrides.keys()].sort()) {
    const decls = overrides.get(id)!;
    if (decls.length === 0) continue;
    blocks.push(`.wp-page .${overrideClassOf(id)} { ${decls.join(' ')} }`);
  }
  for (const device of table) {
    const media = device.media;
    if (!media) continue;
    const ids = [...(hiddens?.entries() ?? [])]
      .filter(([, list]) => list.includes(device.id))
      .map(([id]) => id)
      .sort();
    if (ids.length === 0) continue;
    const selectors = ids.map((id) => `.wp-page .${overrideClassOf(id)}`).join(',\n');
    blocks.push(`@media ${media} {\n${selectors} { display: none; }\n}`);
  }
  return blocks.join('\n');
}

export function renderDocument(page: Page, ctx: RenderContext): string {
  const body = renderNode(page.root, ctx);
  const meta = page.meta ?? {};
  const pageTitle = meta.title?.trim() || page.title;
  const assetUrl = (id: string | undefined): string => {
    const asset = id ? ctx.assets[id] : undefined;
    return asset ? `assets/${asset.fileName}` : '';
  };
  const descriptionText = meta.description || ctx.site?.description || '';
  const description = descriptionText
    ? `\n  <meta name="description" content="${escapeHtml(descriptionText)}">`
    : '';
  const keywords = meta.keywords ? `\n  <meta name="keywords" content="${escapeHtml(meta.keywords)}">` : '';
  const favicon = assetUrl(meta.faviconAssetId);
  const faviconTag = favicon ? `\n  <link rel="icon" href="${escapeHtml(favicon)}">` : '';
  const socialTitle = meta.socialTitle?.trim() || pageTitle;
  const socialDescription = meta.socialDescription?.trim() || descriptionText;
  const socialImage = assetUrl(meta.socialImageAssetId);
  const social = [
    `\n  <meta property="og:title" content="${escapeHtml(socialTitle)}">`,
    socialDescription ? `\n  <meta property="og:description" content="${escapeHtml(socialDescription)}">` : '',
    socialImage ? `\n  <meta property="og:image" content="${escapeHtml(socialImage)}">` : '',
    `\n  <meta name="twitter:card" content="${socialImage ? 'summary_large_image' : 'summary'}">`
  ].join('');
  const customHead = meta.customHead?.trim() ? `\n${meta.customHead}` : '';
  const customBody = meta.customBody?.trim() ? `\n${meta.customBody}` : '';
  const theme = ctx.theme;
  const lang = ctx.site?.lang?.trim() || 'zh-CN';
  // 固定深色：直接把类写进 HTML，连脚本都不用跑；其余模式交给首屏脚本决定
  const rootClass = theme && theme.scheme === 'dark' ? ' class="dark"' : '';
  const boot = theme ? `\n  <script>${themeBootScript(theme)}</script>` : '';
  const scripts = (ctx.scripts ?? [])
    .map((src) => `\n  <script defer src="${escapeHtml(src)}"></script>`)
    .join('');
  const extraCss = (ctx.extraCss ?? [])
    .map((href) => `\n  <link rel="stylesheet" href="${escapeHtml(href)}">`)
    .join('');
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}"${rootClass}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>${description}${keywords}${faviconTag}${social}
  <link rel="stylesheet" href="css/base.css">
  <link rel="stylesheet" href="css/fragments.css">
${ctx.restricted ? '' : '  <link rel="stylesheet" href="css/utilities.css">\n'}  <link rel="stylesheet" href="css/site.css">${extraCss}${boot}${scripts}${customHead}
</head>
<body>
${body}${customBody}
</body>
</html>
`;
}
