/**
 * 几何指纹（§6.2）：把产物 HTML 内联成可测量的文档，按 375/768/1024/1280 四档
 * 在隐藏 iframe 里测量，与画布侧矩形对比，按 ≤1px / 1–4px / >4px 三档给状态。
 * 坐标统一以页面根元素左上角为原点，避免画布与 iframe 的容器偏移影响结果。
 */
import type { Node, Project } from '../model/types';
import { renderDocument, type RenderContext } from '../render/renderNode';

export type GeometryStatus = 'match' | 'near' | 'drift';

export interface FingerprintEntry {
  nodeId: string;
  viewport: 375 | 768 | 1024 | 1280;
  canvasRect: { x: number; y: number; w: number; h: number };
  exportRect: { x: number; y: number; w: number; h: number };
  deltaPx: number;
  status: GeometryStatus;
}

export const VIEWPORTS = [375, 768, 1024, 1280] as const;

export function statusOf(deltaPx: number): GeometryStatus {
  if (deltaPx <= 1) return 'match';
  if (deltaPx <= 4) return 'near';
  return 'drift';
}

export function collectNodeIds(node: Node, out: string[] = []): string[] {
  if (node.kind === 'text') return out;
  out.push(node.id);
  for (const child of node.children ?? []) collectNodeIds(child, out);
  for (const list of Object.values(node.slots ?? {})) for (const child of list) collectNodeIds(child, out);
  return out;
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
   * 视口宽度 → 画布断点档（设备 id）。
   *
   * **必须传**，否则只有宽度变了、断点档没变：画布的工具类是
   * `.wp-canvas[data-wp-bp="md"]` 这种属性选择器，不是媒体查询。
   * 只把宽度压到 375px 而档位还停在 `xl`，`md:grid-cols-3` 仍是三列，
   * 而导出的 375px iframe 是真媒体查询、已经叠成一列——偏差会直接等于列宽（约 375px）。
   */
  breakpointOf?: (width: number) => string | null;
  onSkip?: (reason: string) => void;
}

export interface FingerprintResult {
  entries: FingerprintEntry[];
  skipped: string | null;
}

/**
 * 采集指纹。每次测量临时把画布宽度对齐到目标视口，测完还原。
 * iframe 不可用（如 file:// 打开）或超时则返回空列表并给出跳过原因。
 */
export async function collectFingerprint(options: FingerprintOptions): Promise<FingerprintResult> {
  const { project, canvas, baseCss, utilitiesCss, fragmentsCss, timeoutMs = 4000 } = options;
  const entries: FingerprintEntry[] = [];
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { entries, skipped: '环境不支持 DOM 测量' };
  }

  const page = (options.pageId ? project.pages.find((item) => item.id === options.pageId) : project.pages[0]) ?? project.pages[0];
  if (!page) return { entries, skipped: '没有页面' };

  const previousWidth = canvas.style.width;
  const previousMaxWidth = canvas.style.maxWidth;
  const previousBreakpoint = canvas.dataset.wpBp;

  try {
    for (const viewport of VIEWPORTS) {
      canvas.style.width = `${viewport}px`;
      canvas.style.maxWidth = 'none';
      // 宽度和断点档必须一起切：只切宽度等于「用桌面排版量移动端」，
      // 量出来的偏差全是假的（见 FingerprintOptions.breakpointOf 的说明）
      const breakpoint = options.breakpointOf?.(viewport) ?? null;
      if (breakpoint) canvas.dataset.wpBp = breakpoint;
      else delete canvas.dataset.wpBp;
      const canvasOrigin = canvas.getBoundingClientRect();
      const canvasRects = rectsOf(canvas, canvasOrigin);
      if (!canvasRects.size) continue;

      const html = renderDocument(page, {
        mode: 'editor',
        nav: project.nav,
        assets: project.assets,
        overrides: new Map()
      } as RenderContext).replace(
        '</head>',
        `<style>${baseCss}\n${fragmentsCss}\n${utilitiesCss}</style>\n<style>.wp-page{width:${viewport}px;max-width:none}</style></head>`
      );

      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${viewport}px;height:1600px;border:0;visibility:hidden;`;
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
            status: statusOf(deltaPx)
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

  return { entries, skipped: entries.length ? null : '未采集到测量点（画布为空或元素未渲染）' };
}
