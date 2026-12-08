/**
 * 统一片段库（对应 GrapesJS `block_manager` 的 BlockManager / Block / Category）。
 *
 * 与 GrapesJS 的对照：
 * - `Block` ↔ `LibraryItem`：一个可插入画布的东西（片段或基础组件），字段 `id/label/category/kind/...`；
 * - `Category` ↔ `BlockCategory`：折叠分组，带默认展开状态 `open`；
 * - `BlockManager.getCategories() / getCategory()` 在这里是 `blockManager.getCategories() / getCategory()`；
 * - GrapesJS 的 `category` 是分类 id（可以是字符串，也可以直接给 `{ id, label, open }`），这里同样支持：
 *   插件 `registerLibraryItem({ category: 'my-cat' })`，或 `{ category: { id, label, open } }` 自动建分类。
 *
 * v1 里片段库有三条来源各自成段：基础组件、内置片段、自建片段，字段名也各不相同
 * （`name/group/params/slots` vs `name/category`）。这里收敛成一个 `LibraryItem`：
 *
 * - 一个条目 = 可插入画布的一个东西（片段或基础组件），都有 id / 名称 / 分类 / 检索文本；
 * - `origin` 记录它从哪来（内置组件 / 内置片段 / 自建 / 插件注册），删除按钮只看这一项；
 * - `fragment` 保留原始清单，插入逻辑不必改；
 * - 插件可以 `registerLibraryItem()` 往库里塞自己的条目，`renderRail` 自动多出一个分类；
 * - 分类的折叠状态由 `blockManager` 持有，UI 切换后写回工程，刷新保持。
 */
import type { ComponentTypeDefinition } from '../model/components';
import { componentBlocks } from '../model/defaultComponents';
import { BUILTIN_FRAGMENTS, getCustomFragments, type BuiltinFragment } from './registry';

export type LibraryOrigin = 'basic' | 'builtin' | 'custom' | 'plugin';

export interface BlockCategory {
  id: string;
  label: string;
  /** 默认 / 当前是否展开；GrapesJS 的 `open` 语义一致 */
  open: boolean;
  /** 内置分类不允许删除 */
  builtin?: boolean;
  /** 排序权重，越小越靠前 */
  order?: number;
}

export interface LibraryItem {
  id: string;
  label: string;
  /** 分类 id（基础组件的类目 / 片段 group / 插件自定义） */
  group: string;
  /** 条目归属的折叠分类 id */
  category: string;
  origin: LibraryOrigin;
  /** `component` 用格子渲染，`fragment` 用卡片渲染 */
  kind: 'component' | 'fragment';
  searchText: string;
  removable: boolean;
  /** 片段条目才有；组件块从这里拿不到模板，插入走 `componentType` */
  fragment?: BuiltinFragment;
  /** 组件条目的类型 id（`data-component`） */
  componentType?: string;
  /** 面板图标（组件块自带；片段用分类图标兜底） */
  icon?: string;
}

export interface LibraryItemInput {
  id: string;
  label: string;
  /** 分类 id，或直接给分类描述（与 GrapesJS Block 的 category 一致） */
  category?: string | { id: string; label?: string; open?: boolean };
  /** 旧字段，等同 category */
  group?: string;
  kind?: 'component' | 'fragment';
  searchText?: string;
  fragment: BuiltinFragment;
}

/** 内置分类：基础组件、内容片段、导航片段、自建片段 */
const SEED_CATEGORIES: BlockCategory[] = [
  { id: 'basic', label: '基础组件', open: true, builtin: true, order: 0 },
  { id: 'content', label: '内容片段', open: true, builtin: true, order: 1 },
  { id: 'nav', label: '导航片段', open: false, builtin: true, order: 2 },
  { id: 'custom', label: '自建片段', open: false, builtin: true, order: 3 },
  { id: 'plugin', label: '插件提供', open: true, builtin: true, order: 4 }
];

type CategoryListener = (categories: BlockCategory[]) => void;

/** 条目来源：组件类型表与自建片段都由宿主注入，库本身不 import 具体来源 */
export interface BlockManagerOptions {
  /** 组件类型表里的块（基础组件分类） */
  components?: () => ComponentTypeDefinition[];
  /** 自建片段（当前来自工程态，见 `customFragments` 的说明） */
  fragments?: () => BuiltinFragment[];
}

/**
 * 分类 + 条目一把抓（GrapesJS 的 BlockManager 也是这个粒度）。
 *
 * 分两半装的原因：分类是纯 UI 状态（折叠、排序），条目是"从哪儿来"的投影。
 * 条目列表每次现算，不缓存——组件表 / 自建片段随时会变，缓存只会带来失效问题。
 */
export class BlockManager {
  private categories = new Map<string, BlockCategory>();
  private listeners = new Set<CategoryListener>();
  private seq = 0;
  private readonly pluginItems = new Map<string, LibraryItem>();
  private readonly options: BlockManagerOptions;

  constructor(seeds: BlockCategory[] = SEED_CATEGORIES, options: BlockManagerOptions = {}) {
    this.options = options;
    for (const seed of seeds) this.categories.set(seed.id, { ...seed });
  }

  getCategories(): BlockCategory[] {
    return [...this.categories.values()].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  }

  getCategory(id: string): BlockCategory | null {
    return this.categories.get(id) ?? null;
  }

  /** 新增 / 覆盖一个分类（同 id 且内置时只允许改 label / open） */
  addCategory(input: { id: string; label?: string; open?: boolean; order?: number }): BlockCategory {
    const existing = this.categories.get(input.id);
    if (existing?.builtin) {
      const merged: BlockCategory = {
        ...existing,
        label: input.label ?? existing.label,
        open: input.open ?? existing.open
      };
      this.categories.set(input.id, merged);
      this.emit();
      return merged;
    }
    const category: BlockCategory = {
      id: input.id,
      label: input.label ?? existing?.label ?? input.id,
      open: input.open ?? existing?.open ?? true,
      builtin: existing?.builtin,
      order: input.order ?? existing?.order ?? 100 + this.seq++
    };
    this.categories.set(input.id, category);
    this.emit();
    return category;
  }

  removeCategory(id: string): boolean {
    const category = this.categories.get(id);
    if (!category || category.builtin) return false;
    this.categories.delete(id);
    this.emit();
    return true;
  }

  /** 设置折叠状态；`silent` 用于从工程恢复时避免触发重绘 */
  setCategoryOpen(id: string, open: boolean, options: { silent?: boolean } = {}): boolean {
    const category = this.categories.get(id);
    if (!category) return false;
    if (category.open === open) return true;
    category.open = open;
    if (!options.silent) this.emit();
    return true;
  }

  onChange(listener: CategoryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 全部条目：组件块 + 内置片段 + 自建片段 + 插件注册 */
  items(): LibraryItem[] {
    const components = this.options.components?.() ?? [];
    const custom = this.options.fragments?.() ?? [];
    return [
      ...components.map((type) => toComponentLibraryItem(type)),
      ...BUILTIN_FRAGMENTS.map((fragment) =>
        toLibraryItem(fragment, 'builtin', { category: fragment.group === 'nav' ? 'nav' : 'content' })
      ),
      ...custom.map((fragment) => toLibraryItem(fragment, 'custom', { category: 'custom', removable: true })),
      ...this.pluginItems.values()
    ];
  }

  itemsByOrigin(origin: LibraryOrigin): LibraryItem[] {
    return this.items().filter((item) => item.origin === origin);
  }

  itemsByCategory(category: string): LibraryItem[] {
    return this.items().filter((item) => item.category === category);
  }

  item(id: string): LibraryItem | null {
    return this.items().find((entry) => entry.id === id) ?? null;
  }

  /** 插件注册一个库条目（同 id 覆盖）；分类不存在时自动创建 */
  registerItem(input: LibraryItemInput): () => void {
    let categoryId = 'plugin';
    if (input.category) {
      if (typeof input.category === 'string') categoryId = input.category;
      else {
        categoryId = input.category.id;
        this.addCategory({ id: categoryId, label: input.category.label, open: input.category.open });
      }
    }
    if (categoryId !== 'plugin' && !this.getCategory(categoryId)) {
      this.addCategory({ id: categoryId, label: categoryId, open: true });
    }
    // item.id 用片段 id：库卡片把它写进 data-fragment，插入时按这个 id 找片段
    const item = toLibraryItem(input.fragment, 'plugin', {
      kind: input.kind,
      group: input.group ?? categoryId,
      category: categoryId,
      searchText: input.searchText
    });
    this.pluginItems.set(input.id, item);
    return () => {
      if (this.pluginItems.get(input.id) === item) this.pluginItems.delete(input.id);
    };
  }

  private emit(): void {
    const list = this.getCategories();
    for (const listener of this.listeners) listener(list);
  }
}
/** 默认实例：只服务未注入实例的老调用点（插件、测试）。编辑器一律用自己的 `BlockManager` */
export const blockManager = new BlockManager(SEED_CATEGORIES, {
  components: () => componentBlocks(),
  fragments: () => getCustomFragments()
});

export function toLibraryItem(
  fragment: BuiltinFragment,
  origin: LibraryOrigin,
  options: { kind?: 'component' | 'fragment'; group?: string; category?: string; searchText?: string; removable?: boolean } = {}
): LibraryItem {
  const group = options.group ?? fragment.group;
  const kind = options.kind ?? 'fragment';
  const searchText =
    options.searchText ??
    [fragment.name, group, fragment.id, fragment.params.map((param) => param.label).join(' ')].join(' ');
  return {
    id: fragment.id,
    label: fragment.name,
    group,
    category: options.category ?? group,
    origin,
    kind,
    searchText: searchText.toLowerCase(),
    removable: options.removable ?? origin === 'custom',
    fragment
  };
}

/** 组件类型 → 库条目（GrapesJS 的 Block 由 Component 类型自带 block 元数据生成） */
export function toComponentLibraryItem(type: ComponentTypeDefinition): LibraryItem {
  const block = type.block!;
  const category = block.category;
  const categoryId = typeof category === 'string' ? category : category?.id ?? 'basic';
  return {
    id: type.id,
    label: block.label ?? type.label ?? type.id,
    group: block.group ?? categoryId,
    category: categoryId,
    origin: 'basic',
    kind: 'component',
    searchText: [type.id, type.label, block.label, block.group, categoryId].filter(Boolean).join(' ').toLowerCase(),
    removable: false,
    componentType: type.id,
    icon: block.icon
  };
}

// ── 兼容导出：语义是"默认实例上的同名操作"，新代码请用实例方法 ─────────────
export function registerLibraryItem(input: LibraryItemInput): () => void {
  return blockManager.registerItem(input);
}

export function libraryItems(): LibraryItem[] {
  return blockManager.items();
}

export function libraryItemsByOrigin(origin: LibraryOrigin): LibraryItem[] {
  return blockManager.itemsByOrigin(origin);
}

export function libraryItemsByCategory(category: string): LibraryItem[] {
  return blockManager.itemsByCategory(category);
}

export function libraryItem(id: string): LibraryItem | null {
  return blockManager.item(id);
}
