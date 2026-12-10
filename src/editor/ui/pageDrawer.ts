/**
 * 页面设置抽屉 View（视图层）。
 *
 * 从 app.ts 抽出的抽屉模板：页面基础字段、SEO / 社交元信息、自定义 head/body、内嵌样式集。
 * 采用 Presenter 分工——View 只出 HTML 并把 DOM 事件翻译成意图回调，
 * open / close / save / 选图等控制器逻辑仍留在 app.ts。宿主能力收在 PageDrawerHost 里。
 */
import { View } from './View';
import type { Page } from '../model/types';
import { escapeAttr, escapeHtml } from '../util/escape';

export interface PageDrawerHost {
  t(path: string, params?: Record<string, string | number>): string;
  assetSrcById(assetId: string): string;
  /** 内嵌的本页样式集面板 HTML */
  styleSetHtml(): string;
  /** 绑定内嵌样式集；afterCommit 在规则变更后回调（用于保持抽屉滚动位置） */
  bindStyleSet(container: HTMLElement, afterCommit: () => void): void;
}

/** View 向控制器发出的意图 */
export interface PageDrawerActions {
  close(): void;
  /** 抽屉内切页 */
  select(pageId: string): void;
  save(layer: HTMLElement): void;
  pickImage(field: 'faviconAssetId' | 'socialImageAssetId'): void;
  /** 内嵌样式集改动后：重建抽屉并恢复滚动位置 */
  reload(layer: HTMLElement): void;
}

/** 页面设置抽屉：模板与 DOM 事件都在这里，控制器留 app.ts */
export class PageDrawerView extends View<void, PageDrawerHost> {
  constructor(host: PageDrawerHost) {
    super(host);
  }

  /** 生成抽屉 HTML */
  html(page: Page, pages: Page[]): string {
    return this.drawerHtml(page, pages);
  }

  /** 绑定抽屉内的事件，把 DOM 操作翻译成 actions */
  bind(layer: HTMLElement, actions: PageDrawerActions): void {
    this.clearListeners();
    for (const button of layer.querySelectorAll<HTMLElement>('[data-page-drawer-close]')) {
      this.on(button, 'click', () => actions.close());
    }
    const select = layer.querySelector<HTMLSelectElement>('[data-page-drawer-select]');
    if (select) this.on(select, 'change', () => actions.select(select.value));
    const save = layer.querySelector('[data-page-drawer-save]');
    if (save) this.on(save, 'click', () => actions.save(layer));
    for (const button of layer.querySelectorAll<HTMLElement>('[data-page-pick]')) {
      this.on(button, 'click', () => actions.pickImage(button.dataset.pagePick as 'faviconAssetId' | 'socialImageAssetId'));
    }
    for (const button of layer.querySelectorAll<HTMLElement>('[data-page-clear]')) {
      this.on(button, 'click', () => {
        const field = button.dataset.pageClear ?? '';
        const input = layer.querySelector<HTMLInputElement>(`[data-page-field="${field}"]`);
        if (input) input.value = '';
        const preview = layer.querySelector<HTMLElement>(`[data-page-preview="${field}"]`);
        if (preview) preview.innerHTML = '<span aria-hidden="true">▧</span>';
      });
    }
    this.host.bindStyleSet(layer, () => actions.reload(layer));
  }

  protected override onRender(): void {
    // 抽屉由 controller 挂载，实际渲染走 html()/bind()
  }

  private pageImagePreviewHtml(assetId: string | undefined, field: string): string {
    const src = assetId ? this.host.assetSrcById(assetId) : '';
    return `<span class="wp-page-drawer-thumb" data-page-preview="${escapeAttr(field)}">${
      src ? `<img src="${escapeAttr(src)}" alt="">` : '<span aria-hidden="true">▧</span>'
    }</span>`;
  }

  private pageImageFieldHtml(opts: {
    label: string;
    hint: string;
    field: 'faviconAssetId' | 'socialImageAssetId';
    assetId?: string;
  }): string {
    return `<div class="wp-page-drawer-field">
      <span class="wp-page-drawer-label">${escapeHtml(opts.label)}</span>
      <p class="wp-page-drawer-hint">${escapeHtml(opts.hint)}</p>
      <input type="hidden" data-page-field="${opts.field}" value="${escapeAttr(opts.assetId ?? '')}">
      <div class="wp-page-drawer-image">
        ${this.pageImagePreviewHtml(opts.assetId, opts.field)}
        <button class="wp-btn wp-btn--sm" type="button" data-page-pick="${opts.field}">${this.host.t('选择图片')}</button>
        <button class="wp-btn wp-btn--ghost wp-btn--sm wp-page-drawer-clear" type="button" data-page-clear="${opts.field}">${this.host.t('清除')}</button>
      </div>
    </div>`;
  }

  private drawerHtml(page: Page, pages: Page[]): string {
    const meta = page.meta ?? {};
    const isHome = pages[0]?.id === page.id;
    return `<button class="wp-page-drawer-scrim" type="button" data-page-drawer-close aria-label="${escapeAttr(
      this.host.t('关闭')
    )}" tabindex="-1"></button>
    <aside class="wp-page-drawer" role="dialog" aria-modal="true" aria-label="${escapeAttr(this.host.t('页面设置'))}" data-page-id="${escapeAttr(
      page.id
    )}">
      <header class="wp-page-drawer-head">
        <h2>${this.host.t('页面设置')}</h2>
        <button class="wp-icon-btn" type="button" data-page-drawer-close aria-label="${escapeAttr(this.host.t('关闭'))}" title="${escapeAttr(
          this.host.t('关闭')
        )}">×</button>
      </header>
      <div class="wp-page-drawer-body">
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('页面')}</span>
          <select class="wp-select" data-page-drawer-select>
            ${pages
              .map(
                (item) =>
                  `<option value="${escapeAttr(item.id)}"${item.id === page.id ? ' selected' : ''}>${escapeHtml(
                    item.title
                  )}</option>`
              )
              .join('')}
          </select>
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('名称')}</span>
          <p class="wp-page-drawer-hint">${this.host.t('显示在页面标签与页面列表里的名字。')}</p>
          <input class="wp-input" data-page-field="name" maxlength="80" value="${escapeAttr(page.title)}">
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('页面路径')}</span>
          <p class="wp-page-drawer-hint">${this.host.t(isHome ? '首页路径固定为 /。' : '以 / 开头的站内路径，例如 /about。')}</p>
          <input class="wp-input" data-page-field="path" value="${escapeAttr(page.path || '/')}"${
            isHome ? ' disabled' : ''
          } placeholder="/about">
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('标题')}</span>
          <p class="wp-page-drawer-hint">${this.host.t('浏览器标签页上显示的标题。')}</p>
          <input class="wp-input" data-page-field="title" placeholder="${escapeAttr(page.title)}" value="${escapeAttr(meta.title ?? '')}">
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('描述')}</span>
          <p class="wp-page-drawer-hint">${this.host.t('页面内容的一句话摘要。')}</p>
          <textarea class="wp-textarea" data-page-field="description" rows="3">${escapeHtml(
            meta.description ?? ''
          )}</textarea>
        </label>
        ${this.pageImageFieldHtml({
          label: this.host.t('网站图标'),
          hint: this.host.t('显示在浏览器标签页上的小图标。'),
          field: 'faviconAssetId',
          assetId: meta.faviconAssetId
        })}
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('关键词')}</span>
          <p class="wp-page-drawer-hint">${this.host.t('用逗号分隔，概括页面内容的词或短语。')}</p>
          <input class="wp-input" data-page-field="keywords" value="${escapeAttr(meta.keywords ?? '')}">
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('社交标题')}</span>
          <p class="wp-page-drawer-hint">${this.host.t('分享到社交网络时显示的标题。')}</p>
          <input class="wp-input" data-page-field="socialTitle" value="${escapeAttr(meta.socialTitle ?? '')}">
        </label>
        ${this.pageImageFieldHtml({
          label: this.host.t('社交图片'),
          hint: this.host.t('分享到社交网络时显示的图片。'),
          field: 'socialImageAssetId',
          assetId: meta.socialImageAssetId
        })}
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('社交描述')}</span>
          <p class="wp-page-drawer-hint">${this.host.t('分享到社交网络时显示的摘要。')}</p>
          <textarea class="wp-textarea" data-page-field="socialDescription" rows="3">${escapeHtml(
            meta.socialDescription ?? ''
          )}</textarea>
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('自定义 HTML Head')}</span>
          <p class="wp-page-drawer-hint">${this.host.t('插入导出页 head 末尾，例如 meta、样式表或脚本。')}</p>
          <textarea class="wp-textarea wp-page-drawer-code" data-page-field="customHead" rows="7" spellcheck="false">${escapeHtml(
            meta.customHead ?? ''
          )}</textarea>
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.host.t('自定义 HTML Body')}</span>
          <p class="wp-page-drawer-hint">${escapeHtml(this.host.t('插入导出页 </body> 之前，例如统计脚本或埋点代码。'))}</p>
          <textarea class="wp-textarea wp-page-drawer-code" data-page-field="customBody" rows="7" spellcheck="false">${escapeHtml(
            meta.customBody ?? ''
          )}</textarea>
        </label>
        <div class="wp-page-drawer-styles">${this.host.styleSetHtml()}</div>
      </div>
      <footer class="wp-page-drawer-foot">
        <button class="wp-btn wp-page-drawer-save" type="button" data-page-drawer-save>${this.host.t('更新')}</button>
      </footer>
    </aside>`;
  }

}
