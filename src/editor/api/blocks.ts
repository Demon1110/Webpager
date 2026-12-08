/**
 * 片段库查询 API（对应 GrapesJS `Blocks`）。
 *
 * 只读查询 + 分类维护：组件块由 `registerComponentType({ block })` 自动登记，
 * 片段仍由宿主 `registerLibraryItem` 登记；分类用 `addBlockCategory` 增删。
 */
import type { BlockCategory, LibraryItem } from '../fragments/library';
import { blockManager, libraryItemsByCategory } from '../fragments/library';
import { componentTypes, type ComponentTypeDefinition, type ComponentTypeRegistry } from '../model/components';
import { componentBlocks } from '../model/defaultComponents';

export class BlockManagerApi {
  constructor(private readonly components: ComponentTypeRegistry = componentTypes) {}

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

  /** 已注册且带 block 元数据的组件块（Blocks 面板实际使用的来源） */
  getComponents(): ComponentTypeDefinition[] {
    return componentBlocks(this.components);
  }

  setCategoryOpen(id: string, open: boolean): void {
    blockManager.setCategoryOpen(id, open);
  }

  onChange(listener: (categories: BlockCategory[]) => void): () => void {
    return blockManager.onChange(listener);
  }
}
