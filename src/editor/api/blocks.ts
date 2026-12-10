/**
 * 片段库查询 API（对应 GrapesJS `Blocks`）。
 *
 * 只读查询 + 分类维护：组件块由 `registerComponentType({ block })` 自动登记，
 * 片段仍由宿主 `registerLibraryItem` 登记；分类用 `addBlockCategory` 增删。
 *
 * 两个依赖都可注入：组件表决定"基础组件"有哪些，块表持有分类与插件条目。
 * 缺省回落默认实例，只为兼容直接 `new BlockFacade()` 的老代码。
 */
import type { BlockCategory, LibraryItem } from '../fragments/library';
import { blockManager, type BlockManager } from '../fragments/library';
import { componentTypes, type ComponentTypeDefinition, type ComponentTypeRegistry } from '../model/components';
import { componentBlocks } from '../model/defaultComponents';
import type { BlocksApi } from './contracts';

export class BlockFacade implements BlocksApi {
  constructor(
    private readonly components: ComponentTypeRegistry = componentTypes,
    private readonly blocks: BlockManager = blockManager
  ) {}

  getCategories(): BlockCategory[] {
    return this.blocks.getCategories();
  }

  getCategory(id: string): BlockCategory | null {
    return this.blocks.getCategory(id);
  }

  /** 全部片段（按分类展开后的平铺列表） */
  getAll(): LibraryItem[] {
    return this.getCategories().flatMap((category) => this.blocks.itemsByCategory(category.id));
  }

  get(id: string): LibraryItem | null {
    return this.blocks.item(id);
  }

  byCategory(categoryId: string): LibraryItem[] {
    return this.blocks.itemsByCategory(categoryId);
  }

  /** 已注册且带 block 元数据的组件块（Blocks 面板实际使用的来源） */
  getComponents(): ComponentTypeDefinition[] {
    return componentBlocks(this.components);
  }

  setCategoryOpen(id: string, open: boolean): void {
    this.blocks.setCategoryOpen(id, open);
  }

  onChange(listener: (categories: BlockCategory[]) => void): () => void {
    return this.blocks.onChange(listener);
  }
}