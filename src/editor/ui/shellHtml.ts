/**
 * 编辑器外壳的骨架模板：纯字符串拼装，不读任何状态、不碰 DOM。
 *
 * 这里只回答一个问题：外壳长什么样。洞（顶栏、档位分段、分隔条、计数文案）
 * 全部由编排层算好后传进来，所以外壳结构可以在单测里直接断言，
 * 不必拉起一整个 `EditorApp`。
 *
 * 约定：
 * - 传入的片段（`headerHtml` / `splittersHtml` / `headerActionsHtml`）视为已转义好的 HTML；
 * - 传入的文案（标题、placeholder、aria-label）按纯文本处理，这里统一转义；
 * - 结构内部不留行为，`data-*` 与 `id` 是绑定层的契约，改动会打断 `bindChrome`。
 */
import type { DeviceBreakpoint } from '../model/devices';
import { escapeAttr, escapeHtml } from '../util/escape';

/** 画布尺寸档：`auto` 自适应 + 设备管理器里的每一档 */
export interface ViewportPreset {
  id: string;
  label: string;
  icon?: string;
  width: number;
  height?: number;
}

/**
 * 设备表 → 档位列表。
 * 不再写死 375/768/1024/1280 —— 宿主 / 插件注册的设备会自动出现在顶栏。
 */
export function viewportPresets(table: DeviceBreakpoint[]): ViewportPreset[] {
  return [
    { id: 'auto', label: '自适应', width: 0 },
    ...table.map((device) => ({
      id: device.id,
      label: device.label ?? '',
      icon: device.icon,
      width: device.width,
      height: device.height && device.height > 0 ? device.height : undefined
    }))
  ];
}

/** 舞台栏左侧的尺寸分段控件：每档一个按钮，当前档带 `aria-pressed` */
export function viewportSegHtml(presets: ViewportPreset[], activeId: string): string {
  return presets
    .map((preset) => {
      const label = preset.label.trim();
      const icon = preset.icon?.trim() ?? '';
      const size = preset.width > 0 ? (preset.height ? `${preset.width}×${preset.height}` : `${preset.width}px`) : '';
      const hint = [label, size].filter(Boolean).join(' · ') || preset.id;
      const cls = icon ? 'wp-seg-icon' : '';
      const pressed = preset.id === activeId;
      return `<button type="button" data-viewport="${escapeAttr(preset.id)}" class="${cls}" title="${escapeAttr(
        hint
      )}" aria-label="${escapeAttr(hint)}" aria-pressed="${pressed}">${icon || escapeHtml(label || preset.id)}</button>`;
    })
    .join('');
}

/** 外壳的各个洞：文本类按纯文本转义，HTML 类原样插入 */
export interface ShellSlots {
  /** 顶栏整块（`HeaderView.html()`） */
  headerHtml: string;
  /** 左栏面板图标条的 aria-label */
  panelsAriaLabel: string;
  /** 左栏标题 */
  railTitle: string;
  searchPlaceholder: string;
  searchAriaLabel: string;
  /** 「＋ 粘贴 HTML」按钮文案 */
  pasteLabel: string;
  /** 尺寸分段控件（`viewportSegHtml` 的结果） */
  viewportHtml: string;
  /** 列宽拖拽分隔条（`layoutSplittersHtml` 的结果）；不可拖拽时为空串 */
  splittersHtml: string;
  /** 画布宽度分组的 aria-label */
  canvasAriaLabel: string;
  /** 舞台栏两个计数 chip 的文本 */
  nodeCountLabel: string;
  classCountLabel: string;
  /** 舞台栏右侧动作组（`HeaderView.actionsHtml()`） */
  headerActionsHtml: string;
}

/** 外壳骨架：顶栏 / 左栏 / 舞台 / 检查器 / 三个隐藏的 file input */
export function shellHtml(slots: ShellSlots): string {
  return `
    ${slots.headerHtml}

    <aside class="wp-rail">
      <nav class="wp-rail-tabs" id="wp-rail-tabs" role="tablist" aria-orientation="vertical" aria-label="${escapeAttr(
        slots.panelsAriaLabel
      )}"></nav>
      <div class="wp-rail-main">
        <h2 class="wp-rail-title"><span id="wp-panel-title">${escapeHtml(
          slots.railTitle
        )}</span> <span class="wp-rail-hint" id="wp-frag-count"></span></h2>
        <input id="wp-search" class="wp-search" type="search" placeholder="${escapeAttr(
          slots.searchPlaceholder
        )}" aria-label="${escapeAttr(slots.searchAriaLabel)}">
        <button class="wp-btn wp-btn--ghost wp-rail-add" type="button" id="wp-rail-paste">＋ ${escapeHtml(
          slots.pasteLabel
        )}</button>
        <div id="wp-frag-list" class="wp-frag-list"></div>
      </div>
    </aside>

    <main class="wp-stage">
      ${slots.splittersHtml}
      <div class="wp-stage-bar">
        <div class="wp-seg" id="wp-viewport-seg" role="group" aria-label="${escapeAttr(slots.canvasAriaLabel)}">
          ${slots.viewportHtml}
        </div>
        <span class="wp-stage-bar-spacer"></span>
        <span class="wp-chip" id="wp-canvas-meta">${escapeHtml(slots.nodeCountLabel)}</span>
        <span class="wp-chip" id="wp-class-meta">${escapeHtml(slots.classCountLabel)}</span>
        ${slots.headerActionsHtml}
      </div>
      <div class="wp-stage-scroll">
        <div class="wp-canvas-frame" id="wp-canvas-frame">
          <div class="wp-canvas wp-page" id="wp-canvas"></div>
        </div>
      </div>
    </main>

    <aside class="wp-inspector" id="wp-inspector"></aside>
    <input id="wp-file-json" type="file" accept=".json,application/json" hidden>
    <input id="wp-file-image" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden>
    <input id="wp-file-asset" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" multiple hidden>`;
}
