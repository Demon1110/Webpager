/**
 * 「任意元素」面板插件：插入任意标签的空节点。
 *
 * 从 `ui/rail.ts` 里搬出来的（那块原本是写死的 `activePanel.id === 'elements'` 分支）：
 * 面板内容、点击插入、标签校验全在这里，`app.ts` 不再需要认这个面板的 DOM。
 *
 * 插入走内置命令 `element:insert`（`{ tag, containerId }`），默认属性（`a[href]`、
 * `input[type]`、`textarea[rows]`）与提交记录都还是那一份，插件不另存一套默认值。
 *
 * 空节点在画布上没高度就既看不见也放不进东西——这件事不在这里解决：
 * 渲染层给可接收子节点的元素挂了 `data-wp-drop`，画布 CSS 对 `:empty` 的它们给
 * 最小高度 + 虚线提示，有内容后自动消失（纯编辑期装饰，不进模型、不进导出）。
 */
import type { EditorApp } from '../app';
import { definePlugin } from '../core/plugins';
import { escapeAttr, escapeHtml } from '../util/escape';

export interface ElementsPluginOptions {
  /** 面板名 */
  label?: string;
  /** 图标条位置，缺省排在片段库、素材库之后 */
  order?: number;
  /** 常用标签（点一下插一个） */
  tags?: string[];
}

/** 装不下子节点的标签：选中它们时插入落到页面根，免得插出 `p > div` 这种非法结构 */
const NO_CHILD = new Set([
  'img',
  'br',
  'hr',
  'input',
  'textarea',
  'select',
  'video',
  'iframe',
  'canvas',
  'svg',
  'p',
  'span',
  'a',
  'button',
  'strong',
  'em',
  'small',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6'
]);

const DEFAULT_TAGS = ['div', 'section', 'p', 'h2', 'a', 'img', 'button', 'input', 'ul', 'li', 'span'];

const PANEL_ID = 'elements';

const ICON_GLYPH =
  '<svg viewBox="0 0 24 24"><path d="m12 3 3 6 6 1-4.5 4.2 1 6.3L12 17l-5.5 3.5 1-6.3L3 10l6-1z"/></svg>';

export const elementsPlugin = definePlugin<EditorApp, ElementsPluginOptions>({
  id: 'elements',
  name: '任意元素',
  version: '1.0.0',
  defaults: { label: '任意元素', order: 10 },
  init(editor, options) {
    const tags = options.tags?.length ? options.tags : DEFAULT_TAGS;
    const label = options.label ?? '任意元素';

    const insert = (raw: string): void => {
      const tag = raw.trim().toLowerCase();
      if (!/^[a-z][a-z0-9-]*$/.test(tag)) {
        editor.notify('标签名不合法：只能是字母开头的英文标签名');
        return;
      }
      if (!editor.mode.canWrite()) {
        editor.notify('只读模式下不能插入元素');
        return;
      }
      const selected = editor.Selection.get();
      const node = selected ? editor.Nodes.get(selected) : null;
      const containerId =
        node && node.kind === 'element' && !NO_CHILD.has(node.tag.toLowerCase()) ? node.id : undefined;
      editor.runCommand('element:insert', { tag, containerId });
    };

    // 外壳由 `panelSection` 给（`.wp-rail-sec[data-panel]` + `.wp-panel-custom`），
    // 这里只出内容；复用片段库那套 `.wp-el-grid / .wp-el / .wp-el-add` 样式
    const el = document.createElement('div');
    el.dataset.elementSec = '1';
    el.innerHTML = `
      <div class="wp-rail-group">${escapeHtml(label)} <span class="wp-chip">HTML</span></div>
      <div class="wp-el-grid">${tags
        .map(
          (tag) =>
            `<button class="wp-el" type="button" data-element="${escapeAttr(tag)}" title="插入 &lt;${escapeAttr(tag)}&gt;">&lt;${escapeAttr(tag)}&gt;</button>`
        )
        .join('')}</div>
      <div class="wp-el-add">
        <input class="wp-input" data-element-input placeholder="任意标签，如 figure" aria-label="标签名">
        <button class="wp-btn" type="button" data-element-insert>插入</button>
      </div>
      <p class="wp-frag-empty">插入的是空节点，画布上先给一块虚线占位（够高才放得进东西），有内容后自动消失。</p>`;

    el.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-element-insert]')) {
        const input = el.querySelector<HTMLInputElement>('[data-element-input]');
        if (input) {
          insert(input.value);
          input.value = '';
        }
        return;
      }
      const tagButton = target.closest<HTMLElement>('[data-element]');
      if (tagButton?.dataset.element) insert(tagButton.dataset.element);
    });
    // 输入框里回车 = 点插入，省一次鼠标
    el.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      const input = el.querySelector<HTMLInputElement>('[data-element-input]');
      if (!input || event.target !== input) return;
      event.preventDefault();
      insert(input.value);
      input.value = '';
    });

    editor.addPanel({
      id: PANEL_ID,
      label,
      icon: ICON_GLYPH,
      order: options.order ?? 10,
      render: () => el
    });

    editor.commands.register('elements:insert', {
      label: '插入任意标签的空节点',
      run: (_app, args) => {
        const tag = typeof args === 'string' ? args : (args as { tag?: string } | undefined)?.tag;
        if (!tag) return false;
        insert(tag);
        return true;
      }
    });

    editor.onDestroy(() => {
      editor.removePanel(PANEL_ID);
    });
  }
});

export default elementsPlugin;
