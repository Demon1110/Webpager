/**
 * 几何指纹（§6.2）：把产物 HTML 内联成可测量的文档，按 375/768/1024/1280 四档
 * 在隐藏 iframe 里测量，与画布侧矩形对比，按 ≤1px / 1–4px / >4px 三档给状态。
 */
import type { Node, Project } from '../model/types';
import { renderDocument } from '../render/renderNode';
import { buildOverrideCss } from '../render/renderNode';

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

function collectNodeIds(node: Node, out: string[] = []): string[] {
  if (node.kind === 'text') return out;
  out.push(node.id);
  if (node.children) for (const child of node.children) collectNodeIds(child, out);
  return out;
}

function rectsOf(doc: Document): Map<string, DOMRect> {
  const map = new Map<string, DOMRect>();
  for (const el of doc.querySelectorAll<HTMLElement>('[data-wp-id]')) {
    map.set(el.dataset.wpId!, el.getBoundingClientRect());
  }
  return map;
}

/** 画布侧测量：当前画布 DOM 里带 data-wp-id 的元素 */
export function measureCanvas(canvas: HTMLElement): Map<string, DOMRect> {
  return rectsOf(canvas.ownerDocument);
}

export interface FingerprintOptions {
  project: Project;
  canvas: HTMLElement;
  baseCss: string;
  utilitiesCss: string;
  fragmentsCss: string;
  timeoutMs?: number;
  onSkip?: (reason: string) => void;
}

/**
 * 采集指纹。iframe 不可用（如 file:// 打开）或超时则返回空数组并回调原因。
 */
export async function collectFingerprint(options: FingerprintOptions): Promise<FingerprintEntry[]> {
  const { project, canvas, baseCss, utilitiesCss, fragmentsCss, timeoutMs = 4000 } = options;
  if (typeof document === 'undefined' || typeof window === 'undefined') return [];

  const page = project.pages[0];
  if (!page) return [];

  const entries: FingerprintEntry[] = [];
  const canvasRects = measureCanvas(canvas);

  for (const viewport of VIEWPORTS) {
    const html = renderDocument(page, {
      mode: 'export',
      nav: project.nav,
      assets: project.assets,
      overrides: new Map()
    }).replace(
      '</head>',
      `<style>${baseCss}\n${fragmentsCss}\n${utilitiesCss}</style>\n<style>.wp-page{width:${viewport}px}</style></head>`
    );

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${viewport}px;height:1200px;border:0;visibility:hidden;`;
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
        options.onSkip?.('预览超时');
        continue;
      }
      const exportRects = rectsOf(doc);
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

  return entries;
}

export { buildOverrideCss, collectNodeIds };
