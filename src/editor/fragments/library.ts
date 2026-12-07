/**
 * 统一片段库（对应 GrapesJS `block_manager` 的 Block 模型）。
 *
 * v1 里片段库有三条来源各自成段：基础组件、内置片段、自建片段，字段名也各不相同
 * （`name/group/params/slots` vs `name/category`）。这里收敛成一个 `LibraryItem`：
 *
 * - 一个条目 = 可插入画布的一个东西（片段或基础组件），都有 id / 名称 / 分组 / 检索文本；
 * - `origin` 记录它从哪来（内置组件 / 内置片段 / 自建 / 插件注册），删除按钮只看这一项；
 * - `fragment` 保留原始清单，插入逻辑不必改；
 * - 插件可以 `registerLibraryItem()` 往库里塞自己的条目，`renderRail` 自动多出一段。
 */
import { BASIC_COMPONENTS } from './basicComponents';
import { BUILTIN_FRAGMENTS, getCustomFragments, type BuiltinFragment } from './registry';

export type LibraryOrigin = 'basic' | 'builtin' | 'custom' | 'plugin';

export interface LibraryItem {
  id: string;
  label: string;
  /** 分组名（组件类目 / 片段 group / 插件自定义） */
  group: string;
  origin: LibraryOrigin;
  /** `component` 用格子渲染，`fragment` 用卡片渲染 */
  kind: 'component' | 'fragment';
  searchText: string;
  removable: boolean;
  fragment: BuiltinFragment;
}

export interface LibraryItemInput {
  id: string;
  label: string;
  group?: string;
  kind?: 'component' | 'fragment';
  searchText?: string;
  fragment: BuiltinFragment;
}

const pluginItems = new Map<string, LibraryItem>();

export function toLibraryItem(
  fragment: BuiltinFragment,
  origin: LibraryOrigin,
  options: { kind?: 'component' | 'fragment'; group?: string; searchText?: string; removable?: boolean } = {}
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
    origin,
    kind,
    searchText: searchText.toLowerCase(),
    removable: options.removable ?? origin === 'custom',
    fragment
  };
}

/** 插件注册一个库条目（同 id 覆盖） */
export function registerLibraryItem(input: LibraryItemInput): () => void {
  // item.id 用片段 id：库卡片把它写进 data-fragment，插入时按这个 id 找片段
  const item = toLibraryItem(input.fragment, 'plugin', {
    kind: input.kind,
    group: input.group ?? '插件',
    searchText: input.searchText
  });
  pluginItems.set(input.id, item);
  return () => {
    if (pluginItems.get(input.id) === item) pluginItems.delete(input.id);
  };
}

export function libraryItems(): LibraryItem[] {
  return [
    ...BASIC_COMPONENTS.map((component) =>
      toLibraryItem(component, 'basic', {
        kind: 'component',
        group: component.category,
        searchText: `${component.name} ${component.category} ${component.id}`
      })
    ),
    ...BUILTIN_FRAGMENTS.map((fragment) => toLibraryItem(fragment, 'builtin')),
    ...getCustomFragments().map((fragment) => toLibraryItem(fragment, 'custom', { removable: true })),
    ...pluginItems.values()
  ];
}

export function libraryItemsByOrigin(origin: LibraryOrigin): LibraryItem[] {
  return libraryItems().filter((item) => item.origin === origin);
}

export function libraryItem(id: string): LibraryItem | null {
  return libraryItems().find((item) => item.id === id) ?? null;
}
