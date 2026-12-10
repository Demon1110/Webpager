/**
 * 左栏「页面与图层」面板 View（视图层）。
 *
 * 从 app.ts 抽出：上半是页面列表（选择 / 设置 / 重命名 / 复制 / 删除 / 新增），
 * 下半是画布结构树（展开折叠 / 点选 / 取消选中）。
 * View 只生成模板并把 DOM 事件翻译成意图，页面增删等业务仍由 app.ts 执行。
 */
import { View } from './View';
import { bindLayerDrag, type LayerDropZone } from './layerDrag';
import type { Page } from '../model/types';
import type { ElementNode } from '../model/types';
import { escapeAttr, escapeHtml } from '../util/escape';

export interface PagesLayerHost {
  t(path: string, params?: Record<string, string | number>): string;
  pages(): Page[];
  currentPage(): Page;
  selectedId(): string | null;
  /** 图层树某节点的折叠状态 */
  isCollapsed(id: string): boolean;
}

/** View 向控制器发出的意图 */
export interface PagesLayerActions {
  openSettings(pageId: string): void;
  selectPage(pageId: string): void;
  renamePage(pageId: string): void;
  duplicatePage(pageId: string): void;
  removePage(pageId: string): void;
  addPage(): void;
  toggleLayer(nodeId: string): void;
  selectNode(nodeId: string): void;
  clearSelection(): void;
  /** 同级上移 / 下移一档（`delta` 为 -1 / +1） */
  nudgeLayer(nodeId: string, delta: number): void;
  /** 拖拽落点能不能收（只用来画高亮，不写模型） */
  canDropLayer(draggedId: string, targetId: string, zone: LayerDropZone): boolean;
  /** 真的落一次：可以跨父级、跨层级 */
  dropLayer(draggedId: string, targetId: string, zone: LayerDropZone): void;
}

/** 页面与图层面板：模板与 DOM 事件都在这里 */
export class PagesLayerPanelView extends View<void, PagesLayerHost> {
  constructor(host: PagesLayerHost) {
    super(host);
  }

  /** 绑定页面列表与图层树的点击事件（整块委托，重绘后重新绑定即可） */
  bind(root: HTMLElement, actions: PagesLayerActions): void {
    this.clearListeners();
    const list = root.querySelector<HTMLElement>('[data-page-list]');
    if (list) {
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
    }
    const add = root.querySelector('[data-page-add]');
    if (add) this.on(add, 'click', () => actions.addPage());

    const tree = root.querySelector<HTMLElement>('[data-layer-tree]');
    if (tree) {
      this.on(tree, 'click', (event) => {
        const target = event.target as HTMLElement | null;
        if (!target) return;
        const nudge = target.closest<HTMLElement>('[data-layer-nudge]');
        if (nudge?.dataset.layerNudge) {
          actions.nudgeLayer(nudge.dataset.layerNudge, nudge.dataset.nudgeDir === 'up' ? -1 : 1);
          return;
        }
        const toggle = target.closest<HTMLElement>('[data-layer-toggle]');
        if (toggle?.dataset.layerToggle) {
          actions.toggleLayer(toggle.dataset.layerToggle);
          return;
        }
        const row = target.closest<HTMLElement>('[data-layer-select]');
        if (row?.dataset.layerSelect) {
          actions.selectNode(row.dataset.layerSelect);
          return;
        }
        if (target.closest('[data-layer-root]')) actions.clearSelection();
      });
      // 拖拽把手：按住起拖，落到任意一行（上 30% 前 / 下 30% 后 / 中间放进它里面）
      this.listen(
        bindLayerDrag(tree, {
          canDrop: (draggedId, targetId, zone) => actions.canDropLayer(draggedId, targetId, zone),
          drop: (draggedId, targetId, zone) => actions.dropLayer(draggedId, targetId, zone)
        })
      );
    }
  }

  protected override onRender(): void {
    // 面板由左栏容器承载，实际渲染走 panelHtml()/bind()
  }

  /** 生成左栏「页面与图层」面板 HTML */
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

    const root = current.root;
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
      <section class="wp-layers-block" data-layers-block>
        <div class="wp-pages-head">
          <span class="wp-pages-title">${this.host.t('section.layers')}</span>
          <span class="wp-chip">${this.countLayerNodes(root as ElementNode)}</span>
        </div>
        <div class="wp-layer-tree" data-layer-tree role="tree">
          <div class="wp-layer-row wp-layer-root" data-layer-row="${escapeAttr(root.id)}" style="--depth:0">
            <button class="wp-layer-arrow" type="button" data-layer-toggle="${escapeAttr(root.id)}" aria-expanded="${
              this.host.isCollapsed(root.id) ? 'false' : 'true'
            }" aria-label="${escapeAttr(this.host.t('展开 / 折叠'))}">${
              this.host.isCollapsed(root.id) ? '▸' : '▾'
            }</button>
            <button class="wp-layer-main" type="button" data-layer-root title="${escapeAttr(current.title)}">
              <span class="wp-layer-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/></svg></span>
              <span class="wp-layer-name">Body</span>
            </button>
          </div>
          <div class="wp-layer-children">${
            this.host.isCollapsed(root.id)
              ? ''
              : (root as ElementNode).children?.some((child) => child.kind === 'element') ||
                  Object.keys((root as ElementNode).slots ?? {}).length
                ? this.layerChildrenHtml(root as ElementNode, 1)
                : `<div class="wp-layer-empty">${this.host.t('画布里还没有内容')}</div>`
          }</div>
        </div>
      </section>
    </div>`;
  }

  private countLayerNodes(node: ElementNode): number {
    let count = 1;
    for (const child of node.children ?? []) if (child.kind === 'element') count += this.countLayerNodes(child);
    for (const list of Object.values(node.slots ?? {})) {
      for (const child of list) if (child.kind === 'element') count += this.countLayerNodes(child);
    }
    return count;
  }

  private layerChildrenHtml(node: ElementNode, depth: number): string {
    const rows: string[] = [];
    for (const child of node.children ?? []) {
      if (child.kind === 'element') rows.push(this.layerNodeHtml(child, depth));
    }
    // 插槽内容不是 children，单独标出来，仍然可以被点选
    for (const [slot, list] of Object.entries(node.slots ?? {})) {
      for (const child of list) {
        if (child.kind !== 'element') continue;
        rows.push(this.layerNodeHtml(child, depth, slot));
      }
    }
    return rows.join('');
  }

  /** 选中行尾的排序工具：上移 / 下移 / 拖拽把手 */
  private layerToolsHtml(nodeId: string): string {
    const id = escapeAttr(nodeId);
    const label = (key: string) => escapeAttr(this.host.t(key));
    const btn = (dir: 'up' | 'down', path: string) =>
      `<button class="wp-layer-tool" type="button" data-layer-nudge="${id}" data-nudge-dir="${dir}" title="${label(
        dir === 'up' ? '上移一层' : '下移一层'
      )}" aria-label="${label(dir === 'up' ? '上移一层' : '下移一层')}"><svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg></button>`;
    return `<span class="wp-layer-tools">
        ${btn('up', '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>')}
        ${btn('down', '<path d="M12 5v14"/><path d="m5 12 7 7 7-7"/>')}
        <button class="wp-layer-tool wp-layer-grip" type="button" data-layer-grip="${id}" title="${label(
          '拖动到任意节点'
        )}" aria-label="${label('拖动到任意节点')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01"/></svg></button>
      </span>`;
  }

  private layerNodeHtml(node: ElementNode, depth: number, slot?: string): string {
    const hasChildren = (node.children ?? []).some((child) => child.kind === 'element') || Boolean(
      node.slots && Object.values(node.slots).some((list) => list.some((child) => child.kind === 'element'))
    );
    const collapsed = this.host.isCollapsed(node.id);
    const name = node.name?.trim();
    const selected = this.host.selectedId() === node.id;
    return `<div class="wp-layer-node" data-layer-node="${escapeAttr(node.id)}">
      <div class="wp-layer-row${selected ? ' is-selected' : ''}" data-layer-row="${escapeAttr(node.id)}" style="--depth:${depth}" role="treeitem" aria-level="${depth + 1}" aria-expanded="${
        hasChildren ? (!collapsed).toString() : ''
      }">
        ${
          hasChildren
            ? `<button class="wp-layer-arrow" type="button" data-layer-toggle="${escapeAttr(node.id)}" aria-label="${escapeAttr(
                this.host.t('展开 / 折叠')
              )}">${collapsed ? '▸' : '▾'}</button>`
            : `<span class="wp-layer-arrow" aria-hidden="true"></span>`
        }
        <button class="wp-layer-main" type="button" data-layer-select="${escapeAttr(node.id)}" title="${escapeAttr(
          `<${node.tag}>${name ? ` ${name}` : ''}`
        )}">
          <span class="wp-layer-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m8 5-4 7 4 7"/><path d="m16 5 4 7-4 7"/></svg></span>
          <span class="wp-layer-name">${escapeHtml(name || node.tag)}</span>
          ${name ? `<span class="wp-layer-tag">${escapeHtml(node.tag)}</span>` : ''}
          ${slot ? `<span class="wp-layer-slot">${escapeHtml(slot)}</span>` : ''}
        </button>
        ${selected ? this.layerToolsHtml(node.id) : ''}
      </div>
      ${
        hasChildren && !collapsed
          ? `<div class="wp-layer-children" role="group">${this.layerChildrenHtml(node, depth + 1)}</div>`
          : ''
      }
    </div>`;
  }
}
