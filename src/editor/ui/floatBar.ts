/**
 * 悬浮工具条与「更多操作」菜单（视图层）。
 *
 * 从 app.ts 抽出的一整块：工具条元素的创建、按钮 / 菜单模板、委托事件、
 * 定位到画布可视区内、以及「点外面收菜单」的文档级监听。
 *
 * 关键约束（原实现就有的）：
 * - 元素只建一次，之后只换 innerHTML（插件插槽会加按钮，插槽挂载点跟着换）；
 * - 定位必须夹在 `.wp-stage-scroll` 可视区内，元素贴边时整体推进而不是溢出；
 * - 菜单的打开 / 关闭互斥，重绘插槽后按锚点按钮原位重开。
 *
 * 分工：本 View 只碰 DOM 与几何，真正的节点操作（上移 / 复制 / 删除…）由宿主执行。
 */
import { clampInto } from '../canvas/spots';
import { cssEscape, escapeAttr } from '../util/escape';
import { ICON } from './icons';
import { View } from './View';

export interface FloatBarHost {
  t(path: string, params?: Record<string, string | number>): string;
  /** 工具条与菜单的挂载点（编辑器 portal，避免被画布的 overflow 裁掉） */
  portal(): HTMLElement;
  canvas(): HTMLElement;
  selectedId(): string | null;
  /** 组件能力表：该节点是否可拖动 */
  canDrag(nodeId: string): boolean;
  runAction(action: string, nodeId: string): void;
  startDrag(event: PointerEvent, nodeId: string): void;
  openImageReplaceDialog(nodeId: string): void;
  openSaveFragmentDialog(nodeId: string): void;
  /** 该节点可作为「更换图片」目标时返回目标 id（`img` 或其祖先） */
  imageTarget(nodeId: string): string | null;
  canSaveFragment(): boolean;
  toast(message: string): void;
  /** 插件插槽 HTML 与挂载 / 卸载（插槽按钮在重绘后要重新 mount） */
  slotHtml(where: 'float-bar' | 'float-menu'): string;
  mountSlot(where: 'float-bar' | 'float-menu', el: HTMLElement): void;
  unmountSlot(where: 'float-bar' | 'float-menu'): void;
}

export class FloatBarView extends View<void, FloatBarHost> {
  private bar: HTMLElement | null = null;
  private menu: HTMLElement | null = null;

  get element(): HTMLElement | null {
    return this.bar;
  }

  get hasMenu(): boolean {
    return Boolean(this.menu);
  }

  /** 懒建工具条：只建一次；文档级「点外面收菜单」也只挂一次 */
  ensure(): HTMLElement {
    if (this.bar) return this.bar;
    const host = this.host;
    const bar = document.createElement('div');
    bar.className = 'wp-float-bar';
    bar.hidden = true;
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '节点操作');
    bar.innerHTML = this.barHtml();

    bar.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-float-action]');
      const nodeId = host.selectedId();
      if (!btn || !nodeId) return;
      const action = btn.dataset.floatAction!;
      if (action === 'more') {
        this.toggleMenu(btn);
        return;
      }
      host.runAction(action, nodeId);
    });

    // 拖动按钮：从工具条直接启动画布内移动（和直接在画布上拖一样），拖动期间工具条让出命中。
    // 用委托而不是逐个绑定，插槽重绘后依然有效。
    bar.addEventListener('pointerdown', (event) => {
      const move = (event.target as HTMLElement).closest<HTMLElement>('[data-float-action="move"]');
      const nodeId = host.selectedId();
      if (!move || !nodeId) return;
      if (!host.canDrag(nodeId)) {
        host.toast('这个组件类型不允许拖动');
        return;
      }
      event.preventDefault();
      host.startDrag(event, nodeId);
    });

    host.portal().append(bar);
    this.bar = bar;
    this.mount(bar);
    host.mountSlot('float-bar', bar);

    // 点工具条与菜单以外的任何地方收掉菜单
    const onDocumentPointerDown = (event: Event): void => {
      if (!this.menu) return;
      const target = event.target as HTMLElement;
      if (this.menu.contains(target) || target.closest('[data-float-action="more"]')) return;
      this.hideMenu();
    };
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
    this.listen(() => document.removeEventListener('pointerdown', onDocumentPointerDown, true));

    return bar;
  }

  /** 工具条 HTML：内置五个动作 + 插件插槽按钮 */
  private barHtml(): string {
    const t = this.host.t;
    return `
      <button type="button" data-float-action="up" title="${escapeAttr(t('上移一层'))}">${ICON.arrowUp}</button>
      <button type="button" data-float-action="down" title="${escapeAttr(t('下移一层'))}">${ICON.arrowDown}</button>
      <button type="button" data-float-action="move" title="${escapeAttr(t('拖动调整位置'))}">${ICON.move}</button>
      <button type="button" data-float-action="duplicate" title="${escapeAttr(t('复制节点'))}">${ICON.duplicate}</button>
      <button type="button" data-float-action="select-parent" title="${escapeAttr(t('选中父级'))}">${ICON.parent}</button>
      <button type="button" data-float-action="delete" title="${escapeAttr(t('删除节点'))}" class="wp-float-danger">${ICON.close}</button>
      <button type="button" data-float-action="more" title="${escapeAttr(t('更多操作'))}">${ICON.more}</button>
      ${this.host.slotHtml('float-bar')}
    `;
  }

  /** 菜单 HTML：内置动作 + 插件插槽项；图片相关只对 `<img>` 节点开放 */
  private menuHtml(): string {
    const host = this.host;
    const selected = host.selectedId();
    const imageTarget = selected ? host.imageTarget(selected) : null;
    return `
      ${imageTarget ? `<button type="button" data-menu-action="replace-image">${host.t('更换图片')}</button>` : ''}
      ${host.canSaveFragment() ? `<button type="button" data-menu-action="save-fragment">${host.t('另存为片段')}</button>` : ''}
      <button type="button" data-menu-action="delete" class="wp-float-danger">${host.t('删除节点')}</button>
      ${host.slotHtml('float-menu')}
    `;
  }

  /** 插槽变了：重建按钮区并重新挂载插槽 */
  rebuildBar(): void {
    if (!this.bar) return;
    this.host.unmountSlot('float-bar');
    this.bar.innerHTML = this.barHtml();
    this.host.mountSlot('float-bar', this.bar);
  }

  /** 插槽变了且菜单开着：在同一个锚点按钮下重开，避免菜单内容过期 */
  rebuildMenu(): void {
    if (!this.menu) return;
    const anchor = this.bar?.querySelector<HTMLElement>('[data-float-action="more"]');
    this.hideMenu();
    if (anchor) this.toggleMenu(anchor);
  }

  toggleMenu(anchor: HTMLElement): void {
    if (this.menu) {
      this.hideMenu();
      return;
    }
    const host = this.host;
    const menu = document.createElement('div');
    menu.className = 'wp-float-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = this.menuHtml();
    menu.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-menu-action]');
      if (!btn) {
        // 插件菜单项：由插件自己的 mount 处理，这里只负责收起菜单
        this.hideMenu();
        return;
      }
      const nodeId = host.selectedId();
      if (!nodeId) return;
      const action = btn.dataset.menuAction!;
      this.hideMenu();
      if (action === 'replace-image') {
        host.openImageReplaceDialog(nodeId);
        return;
      }
      if (action === 'save-fragment') {
        host.openSaveFragmentDialog(nodeId);
        return;
      }
      host.runAction(action, nodeId);
    });
    host.portal().append(menu);
    const box = anchor.getBoundingClientRect();
    menu.style.top = `${box.bottom + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(box.right - 140, window.innerWidth - 150))}px`;
    this.menu = menu;
    host.mountSlot('float-menu', menu);
  }

  hideMenu(): void {
    if (!this.menu) return;
    this.host.unmountSlot('float-menu');
    this.menu.remove();
    this.menu = null;
  }

  /**
   * 定位：位置必须落在画布可视区（`.wp-stage-scroll`）之内。
   * 元素贴边、窗口变窄、面板被拖宽时，工具条整体推进可视区而不是溢到画布外。
   */
  position(): void {
    const host = this.host;
    const bar = this.ensure();
    const selected = host.selectedId();
    if (!selected) this.hideMenu();
    const el = selected ? host.canvas().querySelector<HTMLElement>(`[data-wp-id="${cssEscape(selected)}"]`) : null;
    if (!el) {
      bar.hidden = true;
      return;
    }
    const box = el.getBoundingClientRect();
    const scroller = el.closest<HTMLElement>('.wp-stage-scroll');
    const view = scroller?.getBoundingClientRect();
    const visible = !view || (box.bottom > view.top + 8 && box.top < view.bottom - 8);
    if (!visible || box.width === 0) {
      bar.hidden = true;
      this.hideMenu();
      return;
    }
    // 先显示再量尺寸：宽度由按钮数量决定（插件插槽可能加按钮）
    bar.hidden = false;
    const { offsetWidth: width, offsetHeight: height } = bar;
    const v = view ?? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const gap = 6;
    const above = box.top - height - gap;
    // 顶部放不下就翻到元素下方：绝不能退回「压在元素身上」——
    // 小的空按钮（48×26）被工具条盖住就再也双击不到，等于这个节点点不动。
    // 量到的还是 0（刚从 hidden 切过来、样式没算完）时先按临时高度占位，下一帧再定一次。
    if (height === 0) {
      bar.style.top = `${Math.max(v.top + 4, above)}px`;
      bar.style.left = `${clampInto(box.right - width, v.left + 8, v.right - width - 8)}px`;
      requestAnimationFrame(() => this.position());
      return;
    }
    const below = box.bottom + gap;
    const top =
      above >= v.top + 4
        ? above
        : below + height <= v.bottom - 4
          ? below
          : clampInto(above, v.top + 4, v.bottom - height - 4);
    const left = clampInto(box.right - width, v.left + 8, v.right - width - 8);
    bar.style.top = `${top}px`;
    bar.style.left = `${left}px`;
  }

  /** 只读模式等场景：收掉工具条，之后仍可再 ensure 出来 */
  removeBar(): void {
    this.hideMenu();
    if (!this.bar) return;
    this.host.unmountSlot('float-bar');
    this.bar.remove();
    this.bar = null;
  }

  /** 编辑器销毁：移除工具条与文档级监听 */
  destroy(): void {
    this.removeBar();
    this.dispose();
  }

  protected override onRender(): void {
    /* 工具条由 position()/rebuildBar() 驱动 */
  }
}
