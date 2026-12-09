/**
 * 左栏视图：图标条（面板 tab）+ 当前面板内容 + 片段库分类 + 元素栅格 + 搜索。
 *
 * 依赖窄端口 `RailHost`：数据由宿主供给（已解析好的片段 / 素材 / 分类），
 * 视图只负责排版与筛选。因此可以脱开 `EditorApp` 单测（见 `tests/view-rail.test.ts`）。
 *
 * DOM 契约：`#wp-rail-tabs` `#wp-frag-list` `#wp-panel-title` `#wp-frag-count`
 * `#wp-search` `#wp-rail-paste` `#wp-asset-upload` `#wp-el-tag` `#wp-el-insert`，以及
 * `[data-fragment]` `[data-component]` `[data-panel-tab]` `[data-cat-toggle]` `[data-element]`。
 */
import type { AssetMeta } from '../model/types';
import { escapeAttr, escapeHtml } from '../util/escape';
import type { RailPanel } from './panels';

/** 结构上等价于 `fragments/library` 的 `LibraryItem`，只取视图用到的字段 */
export interface RailItem {
  id: string;
  kind: 'fragment' | 'component';
  label: string;
  group: string;
  icon?: string;
  removable?: boolean;
  componentType?: string;
  fragment?: { params: unknown[]; slots: unknown[] };
  searchText?: string;
}

export interface RailCategory {
  id: string;
  label: string;
  open: boolean;
}

export interface RailPendingNode {
  panelId: string;
  node: HTMLElement;
}

export interface RailHost {
  t(path: string, params?: Record<string, string | number>): string;
  /** 视图所有查询的作用域根（编辑器根元素），避免全局 document 查询 */
  root(): HTMLElement;
  categories(): RailCategory[];
  itemsOf(categoryId: string): RailItem[];
  fragmentCount(): number;
  panels(): RailPanel[];
  activePanel(): RailPanel | null;
  /** 插件自定义面板的内容（含按钮列）；`render` 返回 DOM 时压进 pending */
  customPaneHtml(panel: RailPanel, pending: RailPendingNode[]): string;
  /** `rail-group` 插槽内容与挂载（插件往片段库塞分组） */
  slotHtml(): string;
  mountSlots(container: HTMLElement): void;
  itemById(id: string): RailItem | null;
  categoryOpen(id: string): boolean;
  assets(): AssetMeta[];
  assetSrc(id: string): string;
  assetUsageCount(id: string): number;
}

const ELEMENT_TAGS = ['div', 'section', 'p', 'h2', 'a', 'img', 'button', 'input', 'ul', 'li', 'span'];

/** 片段分组图标（内联 SVG，避免额外请求） */
export function iconOf(group: string): string {
  const paths: Record<string, string> = {
    nav: '<path d="M4 6h16M4 12h10M4 18h7"/>',
    content: '<rect x="4" y="4" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="9" height="6" rx="1.5"/>',
    media: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m7 15 3-3 3 3 2-2 2 2"/>',
    布局: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18M12 12v8"/>',
    文字: '<path d="M4 6h16M9 6v12M15 12h5M15 18h5"/>',
    按钮: '<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M9 12h6"/>',
    链接: '<path d="M9 15l6-6"/><path d="M8 12 6 14a3 3 0 0 0 4 4l2-2"/><path d="M16 12l2-2a3 3 0 0 0-4-4l-2 2"/>',
    图片: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m5 17 4-4 3 3 2-2 4 4"/>',
    视频: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
    表单: '<rect x="3" y="6" width="18" height="5" rx="1.5"/><rect x="3" y="14" width="18" height="5" rx="1.5"/>'
  };
  return `<svg class="wp-icon" viewBox="0 0 24 24">${paths[group] ?? paths.content}</svg>`;
}

export class RailView {
  constructor(private readonly host: RailHost) {}

  /**
   * 图标条的方向键导航（WAI-ARIA tablist 模式）。
   *
   * `role="tablist"` + `aria-selected` 只解决了「读屏能念出是第几个页签」，
   * 键盘用户还得能用 ↑↓ / Home / End 在页签之间走。这里按 ARIA「自动激活」变体：
   * 焦点移过去就切面板，省一次回车。
   *
   * 绑定挂在容器上（容器不随重绘更换），所以只绑一次。
   */
  bindTabKeys(activate: (panelId: string) => void): void {
    const tabs = this.must(this.host.root(), '#wp-rail-tabs');
    if (tabs.dataset.wpKeys === 'on') return;
    tabs.dataset.wpKeys = 'on';
    tabs.addEventListener('keydown', (event) => {
      const buttons = Array.from(tabs.querySelectorAll<HTMLElement>('[data-panel-tab]'));
      if (!buttons.length) return;
      const current = buttons.indexOf((event.target as HTMLElement).closest<HTMLElement>('[data-panel-tab]')!);
      if (current < 0) return;
      let next: number | null = null;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (current + 1) % buttons.length;
      else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (current - 1 + buttons.length) % buttons.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = buttons.length - 1;
      if (next === null) return;
      event.preventDefault();
      const id = buttons[next].dataset.panelTab!;
      // 重绘后旧按钮会消失，所以先切面板、再按 id 找回新按钮聚焦
      activate(id);
      this.host.root().querySelector<HTMLElement>(`[data-panel-tab="${id}"]`)?.focus();
    });
  }

  /** 整栏重绘：图标条 + 当前面板 + 插槽 */
  render(): void {
    const host = this.host;
    const root = host.root();
    const list = this.must(root, '#wp-frag-list');

    const activePanel = host.activePanel();
    const visiblePanels = host.panels().filter((panel) => panel.visible);
    const pending: RailPendingNode[] = [];

    let paneHtml = '';
    if (activePanel?.id === 'library') paneHtml = this.categoriesHtml();
    else if (activePanel?.id === 'assets') paneHtml = this.assetsHtml();
    else if (activePanel?.id === 'elements') paneHtml = this.elementsHtml();
    else if (activePanel) paneHtml = host.customPaneHtml(activePanel, pending);

    this.must(root, '#wp-rail-tabs').innerHTML = visiblePanels
      .map((panel) => {
        const active = panel.id === activePanel?.id;
        const label = host.t(panel.label);
        return `<button class="wp-rail-tab${active ? ' is-active' : ''}" type="button" role="tab" data-panel-tab="${escapeAttr(
          panel.id
        )}" aria-selected="${active}" aria-controls="wp-frag-list" tabindex="${active ? '0' : '-1'}" aria-label="${escapeAttr(label)}" title="${escapeAttr(label)}">
          <span class="wp-rail-tab-ico" aria-hidden="true">${
            panel.icon ? panel.icon : `<span class="wp-rail-tab-dot">${escapeHtml(label.slice(0, 1))}</span>`
          }</span>
          <span class="wp-rail-tab-tip" role="tooltip">${escapeHtml(label)}</span>
        </button>`;
      })
      .join('');

    const title = root.querySelector<HTMLElement>('#wp-panel-title');
    if (title) title.textContent = activePanel ? host.t(activePanel.label) : host.t('rail.title');

    const count = root.querySelector<HTMLElement>('#wp-frag-count');
    if (count) {
      count.textContent =
        activePanel?.id === 'library'
          ? host.t('片段数', { count: host.fragmentCount() })
          : activePanel?.id === 'assets'
            ? `${host.assets().length}`
            : activePanel?.id === 'elements'
              ? 'HTML'
              : '';
    }

    const libraryActive = activePanel?.id === 'library';
    const search = root.querySelector<HTMLInputElement>('#wp-search');
    if (search) search.hidden = !libraryActive;
    const paste = root.querySelector<HTMLElement>('#wp-rail-paste');
    if (paste) paste.hidden = !libraryActive;

    list.innerHTML = `
      ${activePanel ? `<section class="wp-rail-sec wp-rail-pane" data-panel="${escapeAttr(activePanel.id)}">${paneHtml}</section>` : ''}
      ${libraryActive ? host.slotHtml() : ''}`;

    for (const { panelId, node } of pending) {
      list.querySelector<HTMLElement>(`[data-panel-custom="${CSS.escape(panelId)}"]`)?.append(node);
    }
    if (libraryActive) host.mountSlots(list);
    if (libraryActive && search?.value) this.filter(search.value);
  }

  /** 分类段 + 卡片：片段的详细卡、组件与基础块的磁贴 */
  private categoriesHtml(): string {
    const host = this.host;
    const card = (item: RailItem): string =>
      item.kind === 'component'
        ? this.tile(item)
        : `
      <div class="wp-frag" data-fragment="${item.id}" role="button" tabindex="0" title="${escapeAttr(host.t('拖到画布或点击插入'))}">
        <span class="wp-frag-thumb">${item.icon ?? iconOf(item.group)}</span>
        <span class="wp-frag-body">
          <span class="wp-frag-name">${escapeHtml(host.t(item.label))}</span>
          <span class="wp-frag-meta">${escapeHtml(host.t(item.group))} · ${host.t('片段参数数', {
            count: item.fragment?.params.length ?? 0
          })}${
            item.fragment?.slots.length ? ` · ${host.t('片段插槽数', { count: item.fragment.slots.length })}` : ''
          }</span>
        </span>
        ${
          item.removable
            ? `<button class="wp-frag-del" type="button" data-frag-del="${item.id}" aria-label="${escapeAttr(host.t('删除片段'))} ${escapeAttr(
                item.label
              )}">×</button>`
            : ''
        }
      </div>`;

    return host
      .categories()
      .map((category) => {
        const items = host.itemsOf(category.id);
        // 「插件提供」只在真有插件条目时出现；「自建片段」始终出现（空态给导入提示）
        if (!items.length && category.id !== 'custom') return '';
        const body =
          category.id === 'basic'
            ? `<div class="wp-comp-grid">${items.map((item) => this.tile(item)).join('')}</div>`
            : items.length
              ? items.map(card).join('')
              : `<p class="wp-frag-empty">${host.t('把 Tailblocks 的 HTML 粘进来，就能存成自己的片段。')}</p>`;
        return `
      <section class="wp-rail-sec" data-filterable="1" data-cat-section="${escapeAttr(category.id)}">
        <button class="wp-rail-group wp-rail-toggle" type="button" data-cat-toggle="${escapeAttr(
          category.id
        )}" aria-expanded="${category.open}" aria-controls="wp-cat-${escapeAttr(category.id)}" title="${escapeAttr(
          host.t('展开或收起分类')
        )}">
          <span class="wp-rail-tri" aria-hidden="true">▾</span>
          <span class="wp-rail-label">${escapeHtml(host.t(category.label))}</span>
          <span class="wp-chip">${items.length}</span>
        </button>
        <div class="wp-rail-body" id="wp-cat-${escapeAttr(category.id)}"${category.open ? '' : ' hidden'}>
          ${body}
        </div>
      </section>`;
      })
      .join('');
  }

  private tile(item: RailItem): string {
    const isComponent = item.kind === 'component';
    return `
      <div class="${isComponent ? 'wp-comp' : 'wp-frag'} ${isComponent ? 'wp-comp--block' : ''}"
        ${isComponent ? `data-component="${item.componentType}"` : `data-fragment="${item.id}"`}
        data-cat="${escapeAttr(item.group)}" role="button" tabindex="0"
        aria-label="${escapeAttr(this.host.t(item.label))}" title="${escapeAttr(this.host.t('点击插入或拖到画布'))}">
        <span class="${isComponent ? 'wp-comp-ico' : 'wp-frag-thumb'}">${item.icon ?? iconOf(item.group)}</span>
        <span class="${isComponent ? 'wp-comp-name' : 'wp-frag-name'}">${escapeHtml(this.host.t(item.label))}</span>
      </div>`;
  }

  /** 「任意元素」段：常用标签按钮 + 自定义标签输入 */
  private elementsHtml(): string {
    const { t } = this.host;
    return `<section class="wp-rail-sec" data-element-sec="1">
        <div class="wp-rail-group">${t('任意元素')} <span class="wp-chip">HTML</span></div>
        <div class="wp-el-grid">
          ${ELEMENT_TAGS.map(
            (tag) => `<button class="wp-el" type="button" data-element="${tag}" title="${escapeAttr(t('插入 &lt;${tag}&gt;'))}">&lt;${tag}&gt;</button>`
          ).join('')}
        </div>
        <div class="wp-el-add">
          <input class="wp-input" id="wp-el-tag" placeholder="${escapeAttr(t('任意标签，如 figure'))}" aria-label="${escapeAttr(t('标签名'))}">
          <button class="wp-btn" type="button" id="wp-el-insert">${t('插入')}</button>
        </div>
        <p class="wp-frag-empty">${t('插入的是空节点，样式与属性都在右侧面板里配——任何元素都是可拖拽的节点。')}</p>
      </section>`;
  }

  /** 素材库面板：上传 + 缩略图列表，点缩略图插图片，× 删除（被引用时拒删） */
  private assetsHtml(): string {
    const { t } = this.host;
    const assets = this.host.assets();
    const tiles = assets
      .map((asset) => {
        const src = this.host.assetSrc(asset.id);
        const usage = this.host.assetUsageCount(asset.id);
        const size = asset.bytes ? `${Math.max(1, Math.round(asset.bytes / 1024))} KB` : asset.sourceUrl ? t('外链') : '';
        const dims = asset.width && asset.height ? `${asset.width}×${asset.height}` : 'SVG';
        return `<div class="wp-asset" data-asset="${escapeAttr(asset.id)}" role="button" tabindex="0" title="${escapeAttr(
          t('点击插入图片')
        )}">
          <span class="wp-asset-thumb">${
            src ? `<img src="${escapeAttr(src)}" alt="${escapeAttr(asset.alt)}" loading="lazy">` : `<span class="wp-asset-ph" aria-hidden="true">▧</span>`
          }</span>
          <span class="wp-asset-info">
            <span class="wp-asset-name">${escapeHtml(asset.fileName)}</span>
            <span class="wp-asset-meta">${dims}${size ? ` · ${size}` : ''}${usage ? ` · ${t('引用数', { count: usage })}` : ''}</span>
          </span>
          <button class="wp-frag-del" type="button" data-asset-del="${escapeAttr(asset.id)}" aria-label="${escapeAttr(
            t('删除素材')
          )}" title="${escapeAttr(t('删除素材'))}">×</button>
        </div>`;
      })
      .join('');

    return `
      <div class="wp-rail-group">${t('素材库')} <span class="wp-chip">${assets.length}</span></div>
      <div class="wp-asset-add">
        <button class="wp-btn wp-btn--ghost wp-rail-add" type="button" id="wp-asset-upload">＋ ${t('上传图片')}</button>
        <div class="wp-asset-url">
          <input class="wp-input" id="wp-asset-url" type="text" spellcheck="false" inputmode="url"
            placeholder="${escapeAttr(t('粘贴图片链接 https://…'))}" aria-label="${escapeAttr(t('图片链接'))}">
          <button class="wp-btn wp-btn--ghost wp-btn--sm" type="button" id="wp-asset-url-add">${t('加入')}</button>
        </div>
        <span class="wp-empty-hint" id="wp-asset-url-hint">${t('上传按内容去重；链接素材只存地址，导出直接引用。')}</span>
      </div>
      ${
        assets.length
          ? `<div class="wp-asset-grid">${tiles}</div>`
          : `<p class="wp-frag-empty">${t('还没有素材。上传一张图片，点缩略图即可插入画布。')}</p>`
      }`;
  }

  /**
   * 片段库搜索：按卡片文本与分类名过滤，命中时强制展开分类，
   * 全部不命中的段整段隐藏，避免留下空壳。
   */
  filter(raw: string): void {
    const root = this.host.root();
    const keyword = raw.trim().toLowerCase();
    for (const card of root.querySelectorAll<HTMLElement>('[data-fragment], [data-component]')) {
      const id = card.dataset.fragment ?? card.dataset.component!;
      const item = this.host.itemById(id);
      const haystack = `${item?.searchText ?? ''} ${card.dataset.cat ?? ''}`.toLowerCase();
      card.style.display = !keyword || haystack.includes(keyword) ? '' : 'none';
    }
    for (const label of root.querySelectorAll<HTMLElement>('[data-cat-label]')) {
      const category = label.dataset.catLabel!;
      const visible = [...root.querySelectorAll<HTMLElement>(`[data-cat="${category}"]`)].some(
        (tile) => tile.style.display !== 'none'
      );
      label.style.display = visible ? '' : 'none';
    }
    for (const section of root.querySelectorAll<HTMLElement>('.wp-rail-sec[data-filterable="1"]')) {
      const visible = [...section.querySelectorAll<HTMLElement>('[data-fragment], [data-component]')].some(
        (card) => card.style.display !== 'none'
      );
      const toggle = section.querySelector<HTMLElement>('[data-cat-toggle]');
      const body = section.querySelector<HTMLElement>('.wp-rail-body');
      const category = toggle?.dataset.catToggle;
      const open = keyword ? visible : !!category && this.host.categoryOpen(category);
      section.hidden = keyword ? !visible : false;
      if (body) body.hidden = !open;
      if (toggle) toggle.setAttribute('aria-expanded', String(open && visible));
    }
  }

  private must(root: HTMLElement, selector: string): HTMLElement {
    const el = root.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`左栏缺少元素 ${selector}`);
    return el;
  }
}