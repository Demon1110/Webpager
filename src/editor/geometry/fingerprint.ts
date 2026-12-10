/**
 * 几何指纹（§6.2）：把产物 HTML 内联成可测量的文档，按 375/768/1024/1280 四档
 * 在隐藏 iframe 里测量，与画布侧矩形对比，按 ≤1px / 1–4px / >4px 三档给状态。
 * 坐标统一以页面根元素左上角为原点，避免画布与 iframe 的容器偏移影响结果。
 */
import type { AssetMeta, Breakpoint, Page, Project } from '../model/types';
import { genericRulesCss, nodeRuleDeclMap, rulesToCss } from '../model/styleSheet';
import { buildOverrideCss, renderDocument, type RenderContext } from '../render/renderNode';

export type GeometryStatus = 'match' | 'near' | 'drift';

export interface FingerprintEntry {
  nodeId: string;
  /** 测量时的视口宽度（缺省为 375/768/1024/1280，宿主可换成设备表的档宽） */
  viewport: number;
  canvasRect: { x: number; y: number; w: number; h: number };
  exportRect: { x: number; y: number; w: number; h: number };
  deltaPx: number;
  status: GeometryStatus;
  /** 量这一档时画布用的断点档 id；null = 没切档（剩下的偏差基本都是假的） */
  breakpoint?: string | null;
  /** 偏差项：导出 CSS 里根本没生成的变体类（不是媒体查询没命中，而是规则缺失） */
  missingRules?: string[];
}

/** 宿主没给视口时用的兜底档宽；正式测量以设备表的档宽为准（见 viewports） */
const DEFAULT_VIEWPORTS = [375, 768, 1024, 1280] as const;

export function statusOf(deltaPx: number): GeometryStatus {
  if (deltaPx <= 1) return 'match';
  if (deltaPx <= 4) return 'near';
  return 'drift';
}

/** 漂移项 → 抽屉行：带上「画布 w×h / 导出 w×h」与实际切到的档位 */
export function driftRows(entries: FingerprintEntry[], limit = 6): { title: string; body: string; tone: 'error' }[] {
  return entries.slice(0, limit).map((entry) => ({
    title: `${entry.nodeId} @${entry.viewport}`,
    body:
      `偏差 ${entry.deltaPx.toFixed(1)}px · 画布 ${Math.round(entry.canvasRect.w)}×${Math.round(entry.canvasRect.h)}` +
      ` / 导出 ${Math.round(entry.exportRect.w)}×${Math.round(entry.exportRect.h)}` +
      // 档位是排查第一现场：`md:grid-cols-*` 这类规则只在该档生效，档位没切就必然「差一整列」
      (entry.breakpoint === undefined ? '' : ` · 档 ${entry.breakpoint ?? '未切'}`) +
      (entry.missingRules?.length ? ` · 导出缺规则 ${entry.missingRules.join(' ')}` : ''),
    tone: 'error' as const
  }));
}

/**
 * 把 iframe 的**布局视口**校准到目标宽度。
 *
 * 媒体查询按视口算，而视口可能被滚动条吃掉十几 px：这时 `md:` 在 768 上不生效，
 * 画布（属性选择器）却是按 md 排的，量出来就是「差一整列」。CSS 的 overflow 在部分
 * 环境压不住系统滚动条，所以这里以 `clientWidth` 为准做一次补偿：差多少就把 iframe 补宽多少。
 */
async function fitViewport(doc: Document, iframe: HTMLIFrameElement, viewport: number): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const clientWidth = doc.documentElement.clientWidth;
    const delta = viewport - clientWidth;
    if (Math.abs(delta) <= 0.5) return;
    const width = Math.round(Number.parseFloat(iframe.style.width) || viewport) + Math.round(delta);
    iframe.style.width = `${width}px`;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/**
 * 排查开关：控制台 `__fpDebug = true` 后点「几何指纹」，每档打印一行。
 *
 * 只看「画布宽度对不对」不够——媒体查询是按 iframe 里的**视口**算的，滚动条、
 * 缩放、`@media` 阈值差 1px 都能让同一份 CSS 在 iframe 里换一套排版，
 * 而画布侧用的是属性选择器，完全看不出来。这行把三样东西对齐摆出来。
 */
function debugReport(viewport: number, breakpoint: string | null, doc: Document, iframe: HTMLIFrameElement, utilitiesCss: string): void {
  if (!(globalThis as { __fpDebug?: boolean }).__fpDebug) return;
  const win = iframe.contentWindow;
  if (!win) return;
  const media = win.matchMedia('(min-width: 768px)').matches;
  const grid = doc.querySelector<HTMLElement>('[class*="grid-cols"]');
  const cols = grid ? win.getComputedStyle(grid).gridTemplateColumns : '';
  console.debug(
    '[fp]',
    JSON.stringify({
      viewport,
      breakpoint,
      innerWidth: win.innerWidth,
      clientWidth: doc.documentElement.clientWidth,
      md768: media,
      hasMdRule: utilitiesCss.includes('min-width: 768px'),
      cols
    })
  );
}

/** 导出 CSS 里没生成规则的变体类（`md:grid-cols-3` 这类），空数组 = 规则都在 */
function missingVariantsOf(canvas: HTMLElement, nodeId: string, utilitiesCss: string, fragmentsCss: string): string[] {
  const el = canvas.querySelector<HTMLElement>(`[data-wp-id="${nodeId}"]`);
  if (!el) return [];
  const css = `${utilitiesCss}\n${fragmentsCss}`;
  return Array.from(el.classList)
    .filter((name) => name.includes(':'))
    .filter((name) => !css.includes(`.${name.replace(/[:/]/g, '\\$&')}`))
    .slice(0, 3);
}

/** 画布范围内所有带 data-wp-id 的元素，坐标相对给定原点 */
function rectsOf(scope: Document | HTMLElement, origin: DOMRect): Map<string, DOMRect> {
  const map = new Map<string, DOMRect>();
  for (const el of scope.querySelectorAll<HTMLElement>('[data-wp-id]')) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    map.set(el.dataset.wpId!, new DOMRect(rect.x - origin.x, rect.y - origin.y, rect.width, rect.height));
  }
  return map;
}

/**
 * 等图与字体就位再量。
 *
 * 不等的话量到的是「图还没解码」的中间态：`img` 的 `height:auto` 依赖内在尺寸，
 * 字节没回来就是 0 高，一页图多的文档会整片漂移（实测能差几百 px），
 * 而这种偏差在导出站点里根本不存在——纯属测量时机造成的假阳性。
 */
async function settleMedia(scope: Document | HTMLElement, timeoutMs: number): Promise<void> {
  const images = Array.from(scope.querySelectorAll('img'));
  const fonts = (scope as Document).fonts;
  const waits: Promise<unknown>[] = images.map((img) =>
    img.complete
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        })
  );
  if (fonts) waits.push(fonts.ready);
  await Promise.race([Promise.all(waits), new Promise((resolve) => window.setTimeout(resolve, timeoutMs))]);
  // 两帧：让解码后的内在尺寸参与一次真正的布局
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

export interface FingerprintOptions {
  project: Project;
  canvas: HTMLElement;
  baseCss: string;
  utilitiesCss: string;
  fragmentsCss: string;
  /** 要测量的页面；缺省测第一页。画布必须当前渲染的就是这一页 */
  pageId?: string;
  timeoutMs?: number;
  /**
   * 资产 → 可加载的地址（编辑器传 `assetSrcById`，本地上传的图给 object URL）。
   *
   * **必须传**，否则测量文档里是 `assets/<文件名>`，而 iframe 是 srcdoc、
   * 根本取不到那些字节：图全变破图，`height:auto` 塌成 0，父级跟着缩，
   * 量出来的偏差是假的（图越多越惨）。
   */
  resolveAssetSrc?: (asset: AssetMeta) => string;
  /**
   * 视口宽度 → 画布断点档（设备 id）。
   *
   * **必须传**，否则只有宽度变了、断点档没变：画布的工具类是
   * `.wp-canvas[data-wp-bp="md"]` 这种属性选择器，不是媒体查询。
   * 只把宽度压到 375px 而档位还停在 `xl`，`md:grid-cols-3` 仍是三列，
   * 而导出的 375px iframe 是真媒体查询、已经叠成一列——偏差会直接等于列宽（约 375px）。
   */
  breakpointOf?: (width: number) => string | null;
  /**
   * 要测的视口宽度；缺省用 375/768/1024/1280。
   *
   * 导出 CSS 的媒体阈值来自设备表的档位宽度（`@media (min-width: <档宽>px)`），
   * 所以宿主把档宽改过之后（或老工程存着旧表），写死的 768 就不再落在 `md` 区间里：
   * 画布按 `md` 排三列，导出在 768 的 iframe 里仍是单列，偏差正好是列宽。
   * 编辑器要传设备表里各档的宽度，量到的宽度才和媒体阈值同一个口径。
   */
  viewports?: number[];
}

export interface FingerprintResult {
  entries: FingerprintEntry[];
  skipped: string | null;
}

/**
 * 测量文档的渲染上下文：与 `exportProject()` 同一套口径，只把 `mode` 留成 `editor`。
 *
 * `mode` 必须是 `editor`——测量靠 `data-wp-id` 把导出侧矩形对回画布节点；
 * 其余（覆盖类、断点隐藏、页面样式集规则）都按导出算，否则量的是另一套排版。
 */
function pageRenderContext(
  page: Page,
  options: FingerprintOptions,
  overrides: Map<string, string[]>,
  hiddens: Map<string, Breakpoint[]>
): RenderContext {
  return {
    mode: 'editor',
    nav: options.project.nav,
    assets: options.project.assets,
    overrides,
    hiddens,
    theme: options.project.theme,
    site: options.project.site,
    resolveAssetSrc: options.resolveAssetSrc,
    ruleDecls: nodeRuleDeclMap(page.styles, options.project.globalStyles)
  };
}

/** 页面级 CSS：覆盖类 + 断点隐藏媒体查询 + 全局 / 页面样式集里的通用规则（等价于导出时的 css/site.css） */
function siteCssOf(page: Page, overrides: Map<string, string[]>, hiddens: Map<string, Breakpoint[]>, project: Project): string {
  return [
    buildOverrideCss(overrides, hiddens),
    rulesToCss(project.globalStyles),
    genericRulesCss(page.styles)
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * 采集指纹。每次测量临时把画布宽度对齐到目标视口，测完还原。
 * iframe 不可用（如 file:// 打开）或超时则返回空列表并给出跳过原因。
 */
export async function collectFingerprint(options: FingerprintOptions): Promise<FingerprintResult> {
  const { project, canvas, baseCss, utilitiesCss, fragmentsCss, timeoutMs = 4000 } = options;
  const entries: FingerprintEntry[] = [];
  const noBreakpoint: number[] = [];
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { entries, skipped: '环境不支持 DOM 测量' };
  }

  const page = (options.pageId ? project.pages.find((item) => item.id === options.pageId) : project.pages[0]) ?? project.pages[0];
  if (!page) return { entries, skipped: '没有页面' };

  const previousWidth = canvas.style.width;
  const previousMaxWidth = canvas.style.maxWidth;
  const previousBreakpoint = canvas.dataset.wpBp;
  // 覆盖类声明 / 断点隐藏：渲染测量文档时一并收集，再拼成页面级 CSS 注进去。
  // 少了这一层，「样式」面板写进 `inlineStyle` 的规则（position / padding / width …）
  // 在测量文档里整条不存在——画布按 fixed 排版、导出按 static 排版，一条 fixed 就能
  // 把后面整页的测量点全顶偏（实测单节点差 1212px，一次报出上百处偏差）。
  const overrides = new Map<string, string[]>();
  const hiddens = new Map<string, Breakpoint[]>();
  const viewports = (options.viewports?.length ? options.viewports : [...DEFAULT_VIEWPORTS])
    .filter((width) => Number.isFinite(width) && width > 0)
    .sort((a, b) => a - b)
    .filter((width, index, list) => index === 0 || list[index - 1] !== width);

  // 画布侧的图也得先解码，否则基准就是 0 高
  await settleMedia(canvas, timeoutMs);

  try {
    for (const viewport of viewports) {
      canvas.style.width = `${viewport}px`;
      canvas.style.maxWidth = 'none';
      // 宽度和断点档必须一起切：只切宽度等于「用桌面排版量移动端」，
      // 量出来的偏差全是假的（见 FingerprintOptions.breakpointOf 的说明）
      const breakpoint = options.breakpointOf?.(viewport) ?? null;
      if (!breakpoint) {
        // 没档位就不量：宽度切了档位没切，量到的是「桌面排版 vs 移动端媒体查询」，
        // 偏差必然等于列宽（768 下 384px 这种），报出来只会误导人
        noBreakpoint.push(viewport);
        continue;
      }
      canvas.dataset.wpBp = breakpoint;
      // 切档后图片可能因为容器变窄重新布局，等它稳定再读矩形
      await settleMedia(canvas, timeoutMs);
      const canvasOrigin = canvas.getBoundingClientRect();
      const canvasRects = rectsOf(canvas, canvasOrigin);
      if (!canvasRects.size) continue;

      const html = renderDocument(page, pageRenderContext(page, options, overrides, hiddens)).replace(
        '</head>',
        `<style>${baseCss}\n${fragmentsCss}\n${utilitiesCss}\n${siteCssOf(page, overrides, hiddens, project)}</style>\n<style>.wp-page{width:${viewport}px;max-width:none}html{overflow:hidden;scrollbar-width:none}html::-webkit-scrollbar{display:none}</style></head>`
      );

      // 高度对齐窗口：`100vh` 在画布里就是窗口高，iframe 给同一把尺子；
      // `overflow:hidden` 顺手把滚动条排除掉——滚动条会吃掉十几 px 视口宽，
      // 让 `md:` 这类 min-width 媒体查询在 768 上不生效，排版直接换一套。
      const viewportHeight = Math.max(480, window.innerHeight);
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      // `scrolling="no"` 是给「系统强制显示滚动条」的机器兜底：只靠 CSS 的
      // overflow 在部分环境（旧版 Edge、开了永远显示滚动条的设置）压不住，
      // 而这里一旦少了 15px，768 就不满足 min-width: 768，导出直接换一套排版
      iframe.setAttribute('scrolling', 'no');
      // 测量文档里不执行任何脚本：一次测量要按视口各开一个 iframe，每个都塞一份完整导出文档，
      // 用户写的 `<script>alert(1)</script>` 就会连着弹好几次；脚本还可能改写 DOM，让测量点错位。
      // 只留 `allow-same-origin`：父窗口照旧能读 `contentDocument`，但脚本一律不跑。
      iframe.setAttribute('sandbox', 'allow-same-origin');
      iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${viewport}px;height:${viewportHeight}px;border:0;visibility:hidden;`;
      document.body.append(iframe);

      try {
        const doc = await new Promise<Document | null>((resolve) => {
          const timer = window.setTimeout(() => resolve(null), timeoutMs);
          iframe.addEventListener('load', () => {
            window.clearTimeout(timer);
            resolve(iframe.contentDocument);
          });
          iframe.srcdoc = html;
        });
        if (!doc) {
          return { entries, skipped: '预览超时' };
        }
        const root = doc.querySelector<HTMLElement>('.wp-page');
        if (!root) {
          return { entries, skipped: '导出文档未渲染页面根节点' };
        }
        // 图没加载完就量 = 量到塌陷的图（这正是以前几百 px 假偏差的来源）
        await settleMedia(doc, timeoutMs);
        // 真测一遍视口：再怎么兜底，也得以「媒体查询实际算的宽度」为准
        await fitViewport(doc, iframe, viewport);
        debugReport(viewport, breakpoint, doc, iframe, utilitiesCss);
        const exportRects = rectsOf(doc, root.getBoundingClientRect());
        for (const [nodeId, canvasRect] of canvasRects) {
          const exportRect = exportRects.get(nodeId);
          if (!exportRect) continue;
          const deltaPx = Math.max(
            Math.abs(canvasRect.x - exportRect.x),
            Math.abs(canvasRect.y - exportRect.y),
            Math.abs(canvasRect.width - exportRect.width),
            Math.abs(canvasRect.height - exportRect.height)
          );
          entries.push({
            nodeId,
            viewport,
            canvasRect: { x: canvasRect.x, y: canvasRect.y, w: canvasRect.width, h: canvasRect.height },
            exportRect: { x: exportRect.x, y: exportRect.y, w: exportRect.width, h: exportRect.height },
            deltaPx,
            status: statusOf(deltaPx),
            breakpoint,
            // 只对偏差项查原因：变体类在导出 CSS 里到底有没有规则。没有 = 导出根本不是
            // 「媒体查询没命中」，而是这条规则压根没生成，两种修法完全不同
            missingRules: deltaPx > 1 ? missingVariantsOf(canvas, nodeId, utilitiesCss, fragmentsCss) : undefined
          });
        }
      } finally {
        iframe.remove();
      }
    }
  } finally {
    canvas.style.width = previousWidth;
    canvas.style.maxWidth = previousMaxWidth;
    if (previousBreakpoint === undefined) delete canvas.dataset.wpBp;
    else canvas.dataset.wpBp = previousBreakpoint;
  }

  return {
    entries,
    skipped: entries.length
      ? null
      : noBreakpoint.length
        ? `这些视口没有对应断点档，量了也是假的：${noBreakpoint.join(' / ')}`
        : '未采集到测量点（画布为空或元素未渲染）'
  };
}
