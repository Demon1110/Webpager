/**
 * 左栏 / 画布 / 右栏之间的拖动分隔条。
 *
 * 只改根节点上的两个 CSS 变量（`--wp-rail-w` / `--wp-inspector-w`），
 * 网格列宽随之变化，画布自动占用剩余空间；宽度属于编辑器运行时 UI 状态，
 * 不写工程 JSON、不进撤销栈。
 */
import type { ResolvedEditorLayout } from '../core/config';
import { escapeAttr } from '../util/escape';

export type LayoutSide = 'rail' | 'inspector';

export interface LayoutResizerOptions {
  root: HTMLElement;
  handle: HTMLElement;
  side: LayoutSide;
  min: number;
  max: number;
  /** 左栏收起时返回 true，此时禁止拖动 */
  disabled?: () => boolean;
}

const FALLBACK_WIDTH: Record<LayoutSide, number> = { rail: 264, inspector: 320 };
const CANVAS_MIN = 320;

/** 外壳里的两条分隔条；关闭拖动时返回空串 */
export function layoutSplittersHtml(
  resizable: boolean,
  t: (key: string) => string
): string {
  if (!resizable) return '';
  const split = (side: LayoutSide, label: string, hint: string): string =>
    `<div class="wp-split wp-split--${side}" id="wp-split-${side}" role="separator" aria-orientation="vertical"
      aria-label="${escapeAttr(label)}" title="${escapeAttr(hint)}" tabindex="0"></div>`;
  return [
    split('rail', t('layout.resizeRail'), t('layout.resizeRailHint')),
    split('inspector', t('layout.resizeInspector'), t('layout.resizeInspectorHint'))
  ].join('');
}

/** 配置里的初始栏宽；不传就沿用样式表默认，窄屏媒体查询仍能生效 */
export function initLayout(root: HTMLElement, layout: ResolvedEditorLayout): void {
  const clamp = (width: number, side: { min: number; max: number }): number =>
    Math.round(Math.max(side.min, Math.min(side.max, width)));
  if (layout.rail.width) root.style.setProperty('--wp-rail-w', `${clamp(layout.rail.width, layout.rail)}px`);
  if (layout.inspector.width) {
    root.style.setProperty('--wp-inspector-w', `${clamp(layout.inspector.width, layout.inspector)}px`);
  }
}

/** 同时挂左右两条分隔条；左栏收起时由 `isRailCollapsed` 拒绝拖动 */
export function mountLayoutResizers(
  root: HTMLElement,
  layout: ResolvedEditorLayout,
  isRailCollapsed: () => boolean
): void {
  if (!layout.resizable) return;
  for (const side of ['rail', 'inspector'] as const) {
    const handle = root.querySelector<HTMLElement>(`#wp-split-${side}`);
    if (!handle) continue;
    bindLayoutResizer({
      root,
      handle,
      side,
      min: layout[side].min,
      max: layout[side].max,
      disabled: side === 'rail' ? isRailCollapsed : undefined
    });
  }
}

export function bindLayoutResizer(opts: LayoutResizerOptions): () => void {
  const { root, handle, side, min, max } = opts;
  const varName = side === 'rail' ? '--wp-rail-w' : '--wp-inspector-w';
  const paneSelector = side === 'rail' ? '.wp-rail' : '.wp-inspector';
  let dragging: (() => void) | null = null;

  const currentWidth = (): number => {
    const fromStyle = parseFloat(root.style.getPropertyValue(varName)) || 0;
    const fromCss = parseFloat(getComputedStyle(root).getPropertyValue(varName)) || 0;
    const fromRect = root.querySelector<HTMLElement>(paneSelector)?.getBoundingClientRect().width ?? 0;
    return fromStyle || fromCss || fromRect || FALLBACK_WIDTH[side];
  };

  const maxForViewport = (): number => {
    const rootWidth = root.getBoundingClientRect().width;
    if (!rootWidth) return max;
    const otherWidth =
      root
        .querySelector<HTMLElement>(side === 'rail' ? '.wp-inspector' : '.wp-rail')
        ?.getBoundingClientRect().width ?? 0;
    return Math.max(min, Math.min(max, Math.round(rootWidth - otherWidth - CANVAS_MIN)));
  };

  const apply = (width: number): number => {
    const clamped = Math.round(Math.min(maxForViewport(), Math.max(min, width)));
    root.style.setProperty(varName, `${clamped}px`);
    handle.setAttribute('aria-valuenow', String(clamped));
    return clamped;
  };

  handle.setAttribute('aria-valuemin', String(min));
  handle.setAttribute('aria-valuemax', String(max));
  handle.setAttribute('aria-valuenow', String(Math.round(currentWidth())));

  const stop = (): void => {
    if (!dragging) return;
    dragging();
    dragging = null;
    root.classList.remove('is-resizing');
  };

  handle.addEventListener('pointerdown', (event: PointerEvent) => {
    if (event.button !== 0 || (opts.disabled?.() ?? false)) return;
    event.preventDefault();
    event.stopPropagation();
    if (dragging) stop();

    const startX = event.clientX;
    const startWidth = currentWidth();
    root.classList.add('is-resizing');
    handle.setAttribute('aria-valuenow', String(Math.round(startWidth)));
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      // 老浏览器 / jsdom 没有 pointer capture，退化为 window 监听
    }

    const onMove = (moveEvent: PointerEvent): void => {
      const dx = moveEvent.clientX - startX;
      apply(side === 'rail' ? startWidth + dx : startWidth - dx);
    };
    const onEnd = (): void => stop();

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    dragging = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // 同上
      }
    };
  });

  // 键盘等价操作：方向键 10px，Shift + 方向键 40px
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (opts.disabled?.() ?? false) return;
    event.preventDefault();
    const step = event.shiftKey ? 40 : 10;
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const delta = side === 'rail' ? direction * step : -direction * step;
    apply(currentWidth() + delta);
  };
  handle.addEventListener('keydown', onKey);

  return () => {
    stop();
    handle.removeEventListener('keydown', onKey);
  };
}
