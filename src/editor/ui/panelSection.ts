/**
 * 左栏「插件 / 宿主自定义面板」的模板生成（纯函数，无 DOM 副作用）。
 *
 * 从 app.ts 的 `customPanelHtml` 抽出。面板内容有三条来源：
 *   1. 宿主内置页（`pages` / `site`）→ 由调用方提供 HTML；
 *   2. 插件 `render()` 返回字符串；
 *   3. 插件 `render()` 返回 DOM 节点 → 只登记到 `pending`，由调用方渲染后 appendChild。
 *
 * 做成纯函数的好处：按钮的 `aria-pressed` 计算、属性透传、内容区是否渲染这类
 * 容易写错的细节可以脱离编辑器实例单测。
 */
import { escapeAttr, escapeHtml } from '../util/escape';
import { ensureIconSvg } from '../util/iconSvg';
import type { PanelRenderContext, RailPanel } from './panels';

export interface PanelSectionInput {
  panel: RailPanel;
  /** 插件返回 DOM 节点时的待挂载队列（函数只登记，不 append） */
  pending: Array<{ panelId: string; node: HTMLElement }>;
  t(path: string, params?: Record<string, string | number>): string;
  /** 命令是否处于激活态（面板按钮的 `aria-pressed`） */
  isCommandActive(command: string): boolean;
  /** 宿主内置面板的 HTML（`pages` / `site`）；没有对应面板时返回空串 */
  hostPanelHtml(panelId: string): string;
  /** 传给插件 `render()` 的上下文（需要真实编辑器实例） */
  renderContext: PanelRenderContext;
}

export function panelSectionHtml(input: PanelSectionInput): string {
  const { panel, pending, t } = input;

  const buttons = panel.buttons
    .map((button) => {
      const active = button.active ?? (button.command ? input.isCommandActive(button.command) : false);
      const attrs = Object.entries(button.attributes ?? {})
        .map(([key, value]) => `${escapeAttr(key)}="${escapeAttr(value)}"`)
        .join(' ');
      return `<button class="wp-btn wp-btn--ghost wp-panel-btn" type="button" data-panel-btn="${escapeAttr(
        panel.id
      )}::${escapeAttr(button.id)}" aria-pressed="${active}" title="${escapeAttr(button.title ?? button.label)}"${
        attrs ? ` ${attrs}` : ''
      }>${button.icon ? `<span aria-hidden="true">${ensureIconSvg(button.icon)}</span>` : ''}${escapeHtml(
        t(button.label)
      )}</button>`;
    })
    .join('');

  let custom = input.hostPanelHtml(panel.id);
  if (!custom && panel.render) {
    const out = panel.render(input.renderContext);
    if (typeof out === 'string') custom = out;
    else pending.push({ panelId: panel.id, node: out });
  }

  return `<section class="wp-rail-sec" data-panel="${escapeAttr(panel.id)}">
        ${buttons ? `<div class="wp-panel-btns">${buttons}</div>` : ''}
        ${custom || panel.render ? `<div class="wp-panel-custom" data-panel-custom="${escapeAttr(panel.id)}">${custom}</div>` : ''}
      </section>`;
}
