/**
 * 运行模式的 DOM 表现（P9）。
 *
 * API 层已经用 `mode.assertWritable()` 拦写，这一层只负责「用户看得出来」：
 * 根节点上的 `data-wp-mode` / `aria-readonly`、画布上的模式标记、
 * 以及画布区右上角的只读角标文案（CSS 侧 `attr(data-wp-mode-label)` 读取）。
 *
 * 抽成独立模块而不是留在 `EditorApp` 里：纯 DOM 投影，没有状态、没有编辑器依赖，
 * 也方便以后换 UI 皮肤（不同宿主可能需要不同的标记约定）。
 */
import type { EditorMode } from '../core/mode';

export interface ModeChromeTargets {
  /** 编辑器根元素（`.wp-app`） */
  root: HTMLElement;
  /** 画布元素（`#wp-canvas`） */
  canvas: HTMLElement;
}

/** 角标文案：只读 / 预览；编辑态不显示 */
function labelOf(mode: EditorMode): string {
  if (mode === 'preview') return '预览';
  return '只读';
}

/** 给读屏播一句模式变化：`aria-readonly` 挂在 div 上是非法属性（axe: aria-allowed-attr），
 *  改用 status 活区广播，视觉用户看角标、读屏用户听播报，两边都不落空。 */
function announce(root: HTMLElement, mode: EditorMode): void {
  let live = root.querySelector<HTMLElement>(':scope > .wp-css-announcer');
  if (!live) {
    live = document.createElement('p');
    live.className = 'wp-css-announcer';
    root.append(live);
  }
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.textContent = mode === 'edit' ? '已切换到编辑模式' : `已切换到${labelOf(mode)}模式：只能查看，不能修改`;
}

export function applyModeChrome({ root, canvas }: ModeChromeTargets, mode: EditorMode): void {
  root.dataset.wpMode = mode;
  announce(root, mode);

  canvas.dataset.wpMode = mode;
  // 角标挂在 `.wp-stage` 上：它才有定位上下文（画布区右上角）
  const stage = root.querySelector<HTMLElement>('.wp-stage');
  if (stage) stage.dataset.wpModeLabel = labelOf(mode);
}

/** 销毁时抹掉标记：宿主容器要恢复原样，读屏也不该以为这块还是只读编辑器 */
export function clearModeChrome(root: HTMLElement): void {
  delete root.dataset.wpMode;
  root.querySelector(':scope > .wp-css-announcer')?.remove();
  const stage = root.querySelector<HTMLElement>('.wp-stage');
  if (stage) delete stage.dataset.wpModeLabel;
}