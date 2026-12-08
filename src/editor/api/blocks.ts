/**
 * 片段库查询 API（对应 GrapesJS `Blocks`）。
 *
 * 只读查询 + 分类维护：注册仍由宿主（`registerLibraryItem` / `addBlockCategory`）负责，
 * 这层让插件能列出「有哪些分类、每个分类下有哪些片段」并监听折叠状态。
 */
import type { BlockCategory, LibraryItem } from '../fragments/library';
import { blockManager, libraryItemsByCategory } from '../fragments/library';

export class BlockManagerApi {
  getCategories(): BlockCategory[] {
    return blockManager.getCategories();
  }

  getCategory(id: string): BlockCategory | null {
    return blockManager.getCategory(id);
  }

  /** 全部片段（按分类展开后的平铺列表） */
  getAll(): LibraryItem[] {
    return this.getCategories().flatMap((category) => libraryItemsByCategory(category.id));
  }

  get(id: string): LibraryItem | null {
    return this.getAll().find((item) => item.id === id) ?? null;
  }

  byCategory(categoryId: string): LibraryItem[] {
    return libraryItemsByCategory(categoryId);
  }

  setCategoryOpen(id: string, open: boolean): void {
    blockManager.setCategoryOpen(id, open);
  }

  onChange(listener: (categories: BlockCategory[]) => void): () => void {
    return blockManager.onChange(listener);
  }
}
