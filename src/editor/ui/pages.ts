/**
 * 页面视图：舞台顶部的页面页签 + 检查器里的导航编辑器。
 *
 * 两件事放一起，是因为它们是同一份数据（`project.pages` / `project.nav`）的两个视图，
 * 改动都走同一个快照撤销入口（`commitNav` / `host.selectPage`）。
 *
 * 依赖窄端口 `PagesHost`，不引用 `EditorApp`。
 */
import { newNavItemId } from '../model/project';
import type { NavItem, Page } from '../model/types';
import { escapeAttr, escapeHtml } from '../util/escape';

export interface PagesHost {
  t(path: string, params?: Record<string, string | number>): string;
  pages(): Page[];
  currentPageId(): string;
  /** 切页：走 PageManager（与公开 API 同一条路径） */
  selectPage(id: string): void;
  addPage(): void;
  /** 导航数据（活引用：调用方在 `commitNav` 里直接改它） */
  nav(): NavItem[];
  /** 导航改动的快照撤销入口；检查器不重绘，避免输入框失焦 */
  commitNav(mutate: () => void): void;
  toast(text: string): void;
}

export function countNav(items: NavItem[]): number {
  return items.reduce((sum, item) => sum + 1 + countNav(item.children), 0);
}

export class PagesView {
  constructor(private readonly host: PagesHost) {}

  /** 舞台顶部的页面页签（`#wp-pages`） */
  renderTabs(root: HTMLElement): void {
    const host = root.querySelector<HTMLElement>('#wp-pages');
    if (!host) return;
    const current = this.host.currentPageId();
    const tabs = this.host
      .pages()
      .map(
        (page) =>
          `<button class="wp-page-tab" type="button" role="tab" aria-selected="${
            page.id === current
          }" data-page="${page.id}">${escapeHtml(page.title || '未命名页面')}<span class="wp-page-path">${escapeHtml(
            page.path
          )}</span></button>`
      )
      .join('');
    host.innerHTML =
      tabs +
      `<button class="wp-page-add" type="button" id="wp-add-page" title="${escapeAttr(this.host.t('新增页面'))}">＋</button>`;

    for (const button of host.querySelectorAll<HTMLElement>('[data-page]')) {
      button.addEventListener('click', () => this.host.selectPage(button.dataset.page!));
    }
    host.querySelector('#wp-add-page')?.addEventListener('click', () => this.host.addPage());
  }

  /** 检查器「导航」段：`<details>` 折叠 + 树形编辑 */
  navEditorHtml(): string {
    const { t } = this.host;
    const nav = this.host.nav();
    const rows = nav.map((item) => this.navRow(item, 0)).join('');
    return `<details class="wp-section" ${nav.length ? '' : 'open'}><summary>${t('section.nav')} <span class="wp-chip">${t(
      '导航项数',
      { count: countNav(nav) }
    )}</span></summary><div class="wp-section-body">
      <div id="wp-nav-list" class="wp-nav-list">${rows || `<span class="wp-empty-hint">${t('还没有导航项，加一条试试。')}</span>`}</div>
      <button class="wp-btn" type="button" id="wp-nav-add">${t('＋ 新增导航项')}</button>
      <span class="wp-empty-hint">${t('导航是唯一真源：顶部导航、页脚、移动抽屉同时读它。')}</span>
    </div></details>`;
  }

  private navRow(item: NavItem, depth: number): string {
    const { t } = this.host;
    const isGroup = item.href.trim() === '';
    return `<div class="wp-nav-row" data-nav="${item.id}">
      <div class="wp-nav-fields">
        <input class="wp-input" data-nav-label placeholder="${escapeAttr(t('标签'))}" value="${escapeAttr(item.label)}">
        <input class="wp-input" data-nav-href placeholder="${escapeAttr(
          t(depth === 0 ? '/ 或 https://…（留空=分组）' : '/page.html')
        )}" value="${escapeAttr(item.href)}">
        <button class="wp-icon-btn" type="button" data-nav-del aria-label="${escapeAttr(t('删除导航项'))}">×</button>
      </div>
      <div class="wp-nav-actions">
        ${depth === 0 ? `<button class="wp-btn wp-btn--ghost" type="button" data-nav-add-child>${t('＋ 子项')}</button>` : ''}
        ${isGroup ? `<span class="wp-chip">${t('分组')}</span>` : ''}
      </div>
      ${item.children.length ? `<div class="wp-nav-children">${item.children.map((child) => this.navRow(child, depth + 1)).join('')}</div>` : ''}
    </div>`;
  }

  /** 绑定导航编辑器：标签 / 链接 / 删除 / 加子项 / 新增一条 */
  bindNav(inspector: HTMLElement): void {
    const list = inspector.querySelector('#wp-nav-list');
    if (!list) return;

    const findNav = (id: string): NavItem | null => {
      const visit = (items: NavItem[]): NavItem | null => {
        for (const item of items) {
          if (item.id === id) return item;
          const hit = visit(item.children);
          if (hit) return hit;
        }
        return null;
      };
      return visit(this.host.nav());
    };

    for (const row of list.querySelectorAll<HTMLElement>('[data-nav]')) {
      const id = row.dataset.nav!;
      const label = row.querySelector<HTMLInputElement>('[data-nav-label]');
      const href = row.querySelector<HTMLInputElement>('[data-nav-href]');

      label?.addEventListener('change', () => {
        if (!label.value.trim()) {
          this.host.toast('导航标签不能为空');
          label.value = findNav(id)?.label ?? '';
          return;
        }
        this.host.commitNav(() => {
          const item = findNav(id);
          if (item) item.label = label.value.trim();
        });
      });

      href?.addEventListener('change', () => {
        this.host.commitNav(() => {
          const item = findNav(id);
          if (item) item.href = href.value.trim();
        });
      });

      row.querySelector('[data-nav-del]')?.addEventListener('click', () => {
        this.host.commitNav(() => {
          const remove = (items: NavItem[]): NavItem[] =>
            items
              .filter((item) => item.id !== id)
              .map((item) => ({ ...item, children: remove(item.children) }));
          const nav = this.host.nav();
          // 原地替换（不是重新赋值）：host 拿到的是同一份数组引用，撤销快照在 commitNav 外层拍
          nav.splice(0, nav.length, ...remove(nav));
        });
      });

      row.querySelector('[data-nav-add-child]')?.addEventListener('click', () => {
        this.host.commitNav(() => {
          const item = findNav(id);
          if (!item) return;
          if (item.children.length >= 5) {
            this.host.toast('每组最多 5 个子项');
            return;
          }
          item.children.push({ id: newNavItemId(), label: '新子项', href: '/', children: [] });
        });
      });
    }

    inspector.querySelector('#wp-nav-add')?.addEventListener('click', () => {
      this.host.commitNav(() => {
        const nav = this.host.nav();
        if (nav.length >= 8) {
          this.host.toast('导航项最多 8 条');
          return;
        }
        nav.push({ id: newNavItemId(), label: '新导航', href: '/', children: [] });
      });
    });
  }
}