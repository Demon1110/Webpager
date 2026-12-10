/**
 * 左栏「页面」面板 View（视图层）。
 *
 * 上半是页面列表（选择 / 设置 / 重命名 / 复制 / 删除 / 新增），
 * View 只生成模板并把 DOM 事件翻译成意图，页面增删等业务仍由 app.ts 执行。
 *
 * 图层树曾经也在这里，现在归插件 `plugins/layers`（检查器「图层」页签）；
 * 左栏只管页面，插件关掉也不会影响页面管理。
 */
import { View } from './View';
import type { Page } from '../model/types';
import { escapeAttr, escapeHtml } from '../util/escape';

export interface PagesPanelHost {
  t(path: string, params?: Record<string, string | number>): string;
  pages(): Page[];
  currentPage(): Page;
}

/** View 向控制器发出的意图 */
export interface PagesPanelActions {
  openSettings(pageId: string): void;
  selectPage(pageId: string): void;
  renamePage(pageId: string): void;
  duplicatePage(pageId: string): void;
  removePage(pageId: string): void;
  addPage(): void;
}

/** 页面面板：模板与 DOM 事件都在这里 */
export class PagesPanelView extends View<void, PagesPanelHost> {
  constructor(host: PagesPanelHost) {
    super(host);
  }

  /** 绑定页面列表的点击事件（整块委托，重绘后重新绑定即可） */
  bind(root: HTMLElement, actions: PagesPanelActions): void {
    this.clearListeners();
    const list = root.querySelector<HTMLElement>('[data-page-list]');
    if (!list) return;
    this.on(list, 'click', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const settings = target.closest<HTMLElement>('[data-page-settings]');
      if (settings?.dataset.pageSettings) {
        actions.openSettings(settings.dataset.pageSettings);
        return;
      }
      const select = target.closest<HTMLElement>('[data-page-select]');
      if (select?.dataset.pageSelect) {
        actions.selectPage(select.dataset.pageSelect);
        return;
      }
      const action = target.closest<HTMLButtonElement>('[data-page-action]');
      if (!action || action.disabled) return;
      const id = action.dataset.pageId ?? '';
      if (action.dataset.pageAction === 'rename') actions.renamePage(id);
      else if (action.dataset.pageAction === 'duplicate') actions.duplicatePage(id);
      else if (action.dataset.pageAction === 'delete') actions.removePage(id);
    });
    const add = root.querySelector('[data-page-add]');
    if (add) this.on(add, 'click', () => actions.addPage());
  }

  protected override onRender(): void {
    // 面板由左栏容器承载，实际渲染走 panelHtml()/bind()
  }

  /** 生成左栏「页面」面板 HTML */
  panelHtml(pages: Page[], current: Page): string {
    const row = (page: Page) => {
      const active = page.id === current.id;
      return `<div class="wp-page-item${active ? ' is-active' : ''}" data-page-item="${escapeAttr(page.id)}">
        <button class="wp-page-main" type="button" data-page-select="${escapeAttr(page.id)}"${
          active ? ' aria-current="page"' : ''
        } title="${escapeAttr(page.path || '/')}">
          <span class="wp-page-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/></svg></span>
          <span class="wp-page-text"><span class="wp-page-name">${escapeHtml(page.title)}</span><span class="wp-page-path">${escapeHtml(
            page.path || '/'
          )}</span></span>
        </button>
        <button class="wp-page-gear" type="button" data-page-settings="${escapeAttr(page.id)}" aria-label="${escapeAttr(
          this.host.t('页面设置')
        )}" title="${escapeAttr(this.host.t('页面设置'))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 0 1-4 0v-.08a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 0 1 0-4h.08A1.7 1.7 0 0 0 4.64 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.64h.08A1.7 1.7 0 0 0 10.64 3V3a2 2 0 0 1 4 0v.08a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.08A1.7 1.7 0 0 0 21 10.64H21a2 2 0 0 1 0 4h-.08A1.7 1.7 0 0 0 19.4 15Z"/></svg>
        </button>
        <details class="wp-page-more">
          <summary aria-label="${escapeAttr(this.host.t('页面操作'))}" title="${escapeAttr(this.host.t('页面操作'))}">⋯</summary>
          <div class="wp-page-menu" role="menu">
            <button type="button" role="menuitem" data-page-action="rename" data-page-id="${escapeAttr(page.id)}">${this.host.t(
              '重命名'
            )}</button>
            <button type="button" role="menuitem" data-page-action="duplicate" data-page-id="${escapeAttr(page.id)}">${this.host.t(
              '复制页面'
            )}</button>
            <button type="button" role="menuitem" data-page-action="delete" data-page-id="${escapeAttr(page.id)}"${
              pages.length > 1 ? '' : ' disabled'
            }>${this.host.t('page.delete')}</button>
          </div>
        </details>
      </div>`;
    };

    return `<div class="wp-pages-panel">
      <section class="wp-pages-block" data-pages-block>
        <div class="wp-pages-head">
          <span class="wp-pages-title">${this.host.t('页面')}</span>
          <span class="wp-chip">${pages.length}</span>
          <button class="wp-icon-btn wp-pages-add" type="button" data-page-add aria-label="${escapeAttr(
            this.host.t('新增页面')
          )}" title="${escapeAttr(this.host.t('新增页面'))}">+</button>
        </div>
        <div class="wp-page-list" data-page-list>${pages.map(row).join('')}</div>
      </section>
    </div>`;
  }
}