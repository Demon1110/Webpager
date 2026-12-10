/**
 * UI 插槽注册表（核心层，无 DOM 依赖 —— 只拼 HTML 字符串、记回调，由外壳负责挂载）。
 *
 * 内置五个插槽：
 * - `header`：顶栏右侧（按钮）
 * - `inspector-tab`：右侧检查器的页签（app 负责画按钮，插件只给 label 与内容）
 * - `rail-group`：左侧片段库里的一整段（插件自己产出卡片）
 * - `float-bar`：画布选中节点右上角的悬浮工具条（按钮）
 * - `float-menu`：悬浮工具条 “⋯” 展开的菜单项
 *
 * 组件本身不写死任何插槽内容，插件注册什么就渲染什么；`slot` 是开放字符串，
 * 以后新增插槽不需要改这里。
 */

import { ensureIconSvg } from '../util/iconSvg';

export type SlotName = 'header' | 'inspector-tab' | 'rail-group' | 'float-bar' | 'float-menu' | (string & {});

export interface SlotContext<E> {
  editor: E;
  /** 当前插槽名 */
  slot: string;
  selectedId: string | null;
  pageId: string;
  /** 当前检查器页签（`page` / `element` / 插件页签 id） */
  tab: string;
}

/**
 * 一个插槽贡献项。三种用法按需组合：
 * - 只给 `render`：完全自定义 HTML（rail-group / float-menu 常用）
 * - 给 `tab`：检查器页签，app 自动生成按钮，点中时渲染 `tab.body`
 * - 给 `button`：工具条/顶栏按钮，app 自动生成 `<button>` 并绑定点击
 */
export interface SlotItem<E> {
  /** 插槽内唯一 id（也是检查器页签的 id，前缀 `plugin:`） */
  id: string;
  slot: SlotName;
  /** 排序，小的在前；同值按注册顺序 */
  order?: number;
  /** 是否渲染；运行时用 `setVisible` 改，缺省显示 */
  visible?: boolean;
  render?(ctx: SlotContext<E>): string;
  tab?: {
    label: string;
    title?: string;
    /** 无选中节点时是否置灰 */
    needsSelection?: boolean;
    body(ctx: SlotContext<E>): string;
  };
  button?: {
    /** 文字；与 `icon` 至少给一个。两个都有时视觉只显示 icon，label 进 aria / title */
    label?: string;
    /** 原始 SVG 图标 HTML；与 `label` 至少给一个 */
    icon?: string;
    title?: string;
    danger?: boolean;
    /** 按钮额外 class（顶栏用 `wp-btn`，悬浮工具条留空用默认样式） */
    buttonClass?: string;
    onClick(editor: E, ctx: SlotContext<E>): void;
  };
  /** 渲染进 DOM 后调用；返回清理函数（解绑监听、移除自建元素） */
  mount?(element: HTMLElement, ctx: SlotContext<E>): void | (() => void);
  /**
   * 已渲染元素上的就地刷新（`editor.refreshSlot(slot)` 会先重绘再调用）。
   * 适合改文本、改 class、改 aria，不必重建结构；返回的字符串会被忽略。
   */
  update?(element: HTMLElement, ctx: SlotContext<E>): void;
}

const escapeSelectorValue = (value: string): string => value.replace(/["\\]/g, '\\$&');

export class SlotRegistry<E> {
  private entries: Array<{ key: string; seq: number; item: SlotItem<E> }> = [];
  private seq = 0;

  /** 注册一个插槽项，返回移除函数（只移除自己这一版，不会误删后来覆盖的同 id 项） */
  register(item: SlotItem<E>): () => void {
    const id = item.id?.trim();
    if (!id) throw new Error('插槽项必须有 id');
    if (!item.slot) throw new Error(`插槽项 ${id} 必须声明 slot`);
    const key = `${item.slot}:${id}`;
    if (this.entries.some((entry) => entry.key === key)) {
      console.warn(`[webpager] 插槽项 ${key} 已存在，后注册者覆盖先注册者`);
    }
    this.entries = this.entries.filter((entry) => entry.key !== key);
    const entry = { key, seq: this.seq++, item: { ...item, id } };
    this.entries.push(entry);
    return () => {
      this.entries = this.entries.filter((candidate) => candidate !== entry);
    };
  }

  clear(): void {
    this.entries = [];
  }

  list(slot: SlotName): SlotItem<E>[] {
    return this.entries
      .filter((entry) => entry.item.slot === slot)
      .sort((left, right) => (left.item.order ?? 0) - (right.item.order ?? 0) || left.seq - right.seq)
      .map((entry) => entry.item);
  }

  /** 运行时显示 / 隐藏某插槽项，返回是否找到；调用方负责重绘宿主 */
  setVisible(slot: SlotName, id: string, visible: boolean): boolean {
    const entry = this.entries.find((candidate) => candidate.key === `${slot}:${id}`);
    if (!entry) return false;
    entry.item = { ...entry.item, visible };
    return true;
  }

  has(slot: SlotName): boolean {
    return this.entries.some((entry) => entry.item.slot === slot);
  }

  /** 带 `tab` 的插槽项（检查器页签） */
  tabItems(): SlotItem<E>[] {
    return this.list('inspector-tab').filter((item) => Boolean(item.tab));
  }

  /** 拼出某插槽的 HTML；每项包在 `display:contents` 的定位壳里，不影响父级布局 */
  html(slot: SlotName, ctx: SlotContext<E>): string {
    return this.list(slot)
      .filter((item) => item.visible !== false)
      .map((item) => {
        let inner = '';
        if (item.button) {
          const label = item.button.label?.trim() ?? '';
          // 插件给的是裸 `<svg>`，补 `wp-icon` 类与固有尺寸，否则按钮里会被压成 0×0
          const icon = ensureIconSvg(item.button.icon?.trim() ?? '');
          if (!label && !icon) return '';
          // 只有「纯图标」按钮才需要 aria-label：有可见文字时让内容自己当名称，
          // 这样插件改写 textContent（如统计按钮的「统计 3·2改」）才不会和 aria-label 打架
          const iconOnly = !label && !!icon;
          const aria = iconOnly ? ` aria-label="${escapeAttr(item.button.title || '按钮')}"` : '';
          const dangerClass = item.button.danger ? ' wp-btn--danger' : '';
          inner = `<button type="button"${item.button.buttonClass ? ` class="${escapeAttr(
            item.button.buttonClass
          )}"` : ''}${dangerClass}${item.button.danger ? ' data-slot-danger="1"' : ''}${aria} title="${escapeAttr(
            item.button.title ?? label
          )}">${icon || escapeHtml(label)}</button>`;
        } else {
          inner = item.render?.(ctx) ?? '';
        }
        if (!inner) return '';
        return `<span class="wp-slot-item" data-slot-item="${escapeAttr(item.id)}" style="display:contents">${inner}</span>`;
      })
      .join('');
  }

  /**
   * 在容器里挂载某插槽：给每项绑上 button 点击与自定义 mount。
   * @returns 清理函数（卸载全部监听）
   */
  mount(slot: SlotName, container: HTMLElement | null, ctx: SlotContext<E>): () => void {
    if (!container) return () => undefined;
    const disposers: Array<() => void> = [];
    for (const item of this.list(slot)) {
      const host = container.querySelector<HTMLElement>(`[data-slot-item="${escapeSelectorValue(item.id)}"]`);
      if (!host) continue;
      if (item.button) {
        const button = host.querySelector<HTMLButtonElement>('button');
        if (button) {
          const handler = () => item.button?.onClick(ctx.editor, ctx);
          button.addEventListener('click', handler);
          disposers.push(() => button.removeEventListener('click', handler));
        }
      }
      if (item.mount) {
        try {
          // 传定位壳而不是内部元素：插件可能渲染多个兄弟元素
          const result = item.mount(host, ctx);
          if (typeof result === 'function') disposers.push(result);
        } catch (error) {
          console.error(`[webpager] 插槽 ${slot}:${item.id} 挂载失败`, error);
        }
      }
    }
    return () => {
      for (const dispose of disposers) {
        try {
          dispose();
        } catch (error) {
          console.error('[webpager] 插槽卸载失败', error);
        }
      }
    };
  }

  /**
   * 就地刷新：对已挂载的插槽项调用 `update`，不重建 DOM。
   * `paintSlot()` 重绘后会自动调一次，插件也可以直接用它做轻量更新。
   */
  update(slot: SlotName, container: HTMLElement | null, ctx: SlotContext<E>): void {
    if (!container) return;
    for (const item of this.list(slot)) {
      if (!item.update) continue;
      const host = container.querySelector<HTMLElement>(`[data-slot-item="${escapeSelectorValue(item.id)}"]`);
      if (!host) continue;
      try {
        item.update(host, ctx);
      } catch (error) {
        console.error(`[webpager] 插槽 ${slot}:${item.id} 刷新失败`, error);
      }
    }
  }
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

const escapeAttr = escapeHtml;

