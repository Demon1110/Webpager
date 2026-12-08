/**
 * 页面管理器（参考 GrapesJS `Pages` / `Page` API）。
 *
 * 与 GrapesJS 的映射：
 * | GrapesJS | 这里 |
 * | `editor.Pages.add({ name })` | `editor.Pages.add({ title, path })` |
 * | `editor.Pages.get(id)` / `getAll()` / `has(id)` | 同名方法，返回 `PageHandle` |
 * | `editor.Pages.select(id)` / `getSelected()` | 同名，选中即切画布 |
 * | `editor.Pages.remove(id)` | 同名，最后一页不可删 |
 * | `page.get('name')` / `page.set('name', v)` | `page.get('title')` / `page.set({ title })` |
 * | `page.remove()` / `page.select()` | 同名 |
 *
 * 页面本身仍是 `Project.pages` 里的普通对象：句柄只是"按 id 每次回查"的轻包装，
 * 不做第二套状态，撤销 / 持久化 / 重绘全部走宿主注入的 `commit`。
 */
import { cloneSubtree, createPageNode, newPageId } from './project';
import type { StyleRule } from './styleSheet';
import type { Node, Page, PageId } from './types';

export interface PageAddOptions {
  title?: string;
  /** 站内路径，省略时自动取 `/page-N.html` */
  path?: string;
  id?: PageId;
  description?: string;
}

export interface PagePatch {
  title?: string;
  path?: string;
  description?: string;
}

/** 页面句柄：字段都是 getter，每次读取都回查当前工程，不会拿到过期快照 */
export interface PageHandle {
  readonly id: PageId;
  readonly title: string;
  readonly path: string;
  readonly description: string;
  readonly root: Node;
  readonly styles: StyleRule[];
  readonly isSelected: boolean;
  /** 按字段名取值（对应 GrapesJS `page.get(prop)`） */
  get(key: keyof PagePatch): string;
  /** 批量改字段（对应 `page.set({...})`），成功返回 true */
  set(patch: PagePatch): boolean;
  select(): boolean;
  remove(): boolean;
  /** 当前工程的页面快照（只读用途，改它不会写回） */
  toJSON(): Page;
}

export interface PageManagerHost {
  getPages(): Page[];
  getSelectedId(): PageId;
  /** 已经包好撤销 / 持久化 / 重绘的整表提交 */
  commit(mutate: (pages: Page[]) => void): void;
  selectPage(id: PageId): void;
  emit(type: 'editor:page-added' | 'editor:page-removed' | 'editor:page-updated', payload: { page: Page; pageId: PageId }): void;
}

const MAX_TITLE = 80;

function normalizePath(input: string, current: string): string {
  const trimmed = input.trim();
  if (trimmed === '') return current;
  const value = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  // 只接受站内相对路径：拒绝协议、空格与查询串
  if (/^\/[^\s?#]*$/.test(value) && !value.includes('//')) return value;
  return current;
}

export class PageManager {
  private readonly host: PageManagerHost;

  constructor(host: PageManagerHost) {
    this.host = host;
  }

  get length(): number {
    return this.host.getPages().length;
  }

  /** 新增页面（对应 `Pages.add`）：标题 / 路径可省，路径冲突会自动加后缀 */
  add(options: PageAddOptions = {}): PageHandle | null {
    const pages = this.host.getPages();
    const title = (options.title ?? '').trim().slice(0, MAX_TITLE) || `页面 ${pages.length + 1}`;
    const path = options.path ? normalizePath(options.path, '') : this.nextPath(pages);
    if (!path) return null;
    let id = options.id ?? newPageId();
    if (pages.some((page) => page.id === id)) id = newPageId();
    const page: Page = {
      id,
      title,
      path,
      meta: options.description ? { description: options.description } : {},
      root: createPageNode([])
    };
    this.host.commit((list) => {
      list.push(page);
    });
    this.host.selectPage(page.id);
    this.host.emit('editor:page-added', { page: this.host.getPages().find((item) => item.id === page.id) ?? page, pageId: page.id });
    return this.get(page.id);
  }

  /** 复制页面（不是 GrapesJS 原生 API，但页面级别最常要的一步） */
  duplicate(id: PageId): PageHandle | null {
    const source = this.find(id);
    if (!source) return null;
    const copy: Page = structuredClone(source);
    copy.id = newPageId();
    // 整棵节点树换新 id，否则两个页面的 data-wp-id / 覆盖类会撞车
    copy.root = cloneSubtree(source.root) as Page['root'];
    copy.title = `${source.title} 副本`.slice(0, MAX_TITLE);
    copy.path = this.nextPath(this.host.getPages(), source.path);
    this.host.commit((list) => {
      const at = list.findIndex((page) => page.id === id);
      list.splice(at < 0 ? list.length : at + 1, 0, copy);
    });
    this.host.selectPage(copy.id);
    this.host.emit('editor:page-added', { page: copy, pageId: copy.id });
    return this.get(copy.id);
  }

  remove(id: PageId): boolean {
    const pages = this.host.getPages();
    if (pages.length <= 1 || !pages.some((page) => page.id === id)) return false;
    const removed = pages.find((page) => page.id === id)!;
    this.host.commit((list) => {
      const at = list.findIndex((page) => page.id === id);
      list.splice(at, 1);
    });
    // commit 内部已把选中页回落到第一页；这里显式再选一次，保证事件与渲染一致
    const next = this.host.getPages().find((page) => page.id === this.host.getSelectedId()) ?? this.host.getPages()[0];
    if (next) this.host.selectPage(next.id);
    this.host.emit('editor:page-removed', { page: removed, pageId: id });
    return true;
  }

  update(id: PageId, patch: PagePatch): boolean {
    const page = this.find(id);
    if (!page) return false;
    const next: Partial<Page> = {};
    if (patch.title !== undefined) next.title = patch.title.trim().slice(0, MAX_TITLE) || page.title;
    if (patch.path !== undefined) {
      const normalized = normalizePath(patch.path, page.path);
      if (normalized !== page.path && this.host.getPages().some((item) => item.id !== id && item.path === normalized)) return false;
      next.path = normalized;
    }
    if (patch.description !== undefined) next.meta = { ...page.meta, description: patch.description };
    if (!Object.keys(next).length) return false;
    this.host.commit((list) => {
      const target = list.find((item) => item.id === id);
      if (!target) return;
      Object.assign(target, next);
    });
    const updated = this.find(id);
    if (updated) this.host.emit('editor:page-updated', { page: updated, pageId: id });
    return true;
  }

  select(id: PageId): boolean {
    if (!this.find(id)) return false;
    this.host.selectPage(id);
    return true;
  }

  get(id: PageId): PageHandle | null {
    const page = this.find(id);
    return page ? this.handle(page) : null;
  }

  getAll(): PageHandle[] {
    return this.host.getPages().map((page) => this.handle(page));
  }

  getSelected(): PageHandle | null {
    return this.get(this.host.getSelectedId());
  }

  /** 首页（站内路径固定 `/`，GrapesJS 里没有对应概念，留个显式入口免得插件自己找） */
  getMain(): PageHandle | null {
    const pages = this.host.getPages();
    return pages.length ? this.handle(pages[0]) : null;
  }

  has(id: PageId): boolean {
    return Boolean(this.find(id));
  }

  toArray(): Page[] {
    return this.host.getPages();
  }

  private find(id: PageId): Page | undefined {
    return this.host.getPages().find((page) => page.id === id);
  }

  private nextPath(pages: Page[], from?: string): string {
    const used = new Set(pages.map((page) => page.path));
    if (from && from !== '/') {
      const base = from.replace(/\.html$/, '');
      let candidate = `${base}-copy.html`;
      let n = 2;
      while (used.has(candidate)) candidate = `${base}-copy-${n++}.html`;
      return candidate;
    }
    let n = pages.length + 1;
    while (used.has(`/page-${n}.html`)) n += 1;
    return `/page-${n}.html`;
  }

  private handle(page: Page): PageHandle {
    const manager = this;
    const lookup = (): Page | undefined => manager.find(page.id);
    return {
      get id() {
        return page.id;
      },
      get title() {
        return lookup()?.title ?? page.title;
      },
      get path() {
        return lookup()?.path ?? page.path;
      },
      get description() {
        return lookup()?.meta.description ?? '';
      },
      get root() {
        return lookup()?.root ?? page.root;
      },
      get styles() {
        return lookup()?.styles ?? [];
      },
      get isSelected() {
        return manager.host.getSelectedId() === page.id;
      },
      get: (key) => {
        const current = lookup();
        if (!current) return '';
        if (key === 'title') return current.title;
        if (key === 'path') return current.path;
        return current.meta.description ?? '';
      },
      set: (patch) => manager.update(page.id, patch),
      select: () => manager.select(page.id),
      remove: () => manager.remove(page.id),
      toJSON: () => structuredClone(lookup() ?? page)
    };
  }
}
