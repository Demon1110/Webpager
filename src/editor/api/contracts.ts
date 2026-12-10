/**
 * API 契约层：**对外承诺面**，与实现分开写。
 *
 * 为什么单独一层：`EditorApp.Nodes` 的类型如果直接标成 `NodeManager`，
 * 那这个 class 上每个 public 方法都自动成为公开 API——加一个方法、改一个参数，
 * 对宿主都是 semver 意义上的变更。项目还在演进，这种「默认承诺」迟早把自己锁死。
 *
 * 这里的接口只写**愿意长期稳定**的方法。实现类（`editor/api/*.ts`）可以有更多方法，
 * 那是能力，不是承诺；只有真想给宿主用，才提升到接口里。
 *
 * 新增方法时按三条判据过一遍，任何一条不满足就留在实现类：
 * 1. 正常集成（不是调试、不是内部 UI）会不会需要它？
 * 2. 参数与返回类型是否只依赖 `model/*` 的稳定数据形状，而不碰内部类型？
 * 3. 换掉内部实现（节点树换结构、历史栈换算法）之后它还成立吗？
 *
 * 这一层是 type-only：编译后不产生任何代码，运行时零开销。
 */
import type { CommandDefinition, CommandEvent, CommandRunResult } from '../core/commands';
import type { BlockCategory, LibraryItem } from '../fragments/library';
import type { ComponentTypeDefinition } from '../model/components';
import type { DeviceBreakpoint } from '../model/devices';
import type { ElementSpec, NodeSpec } from '../model/nodeFactory';
import type { StyleRule } from '../model/styleSheet';
import type { SiteTheme, ThemePreset } from '../model/theme';
import type { TreeEntry, WalkOptions } from '../model/treeIterator';
import type { ElementNode, Node, NodeId, Project } from '../model/types';
import type { ImportResult } from '../storage/projectIO';
import type { AttrField } from '../style/attrsSchema';

// ---------- 数据形状 ----------

/** 画布当前尺寸（量的是 `#wp-canvas` 的边框盒） */
export interface CanvasSize {
  width: number;
  height: number;
}

/** 样式规则的作用域：当前页 / 全站 */
export type RuleScope = 'page' | 'global';

/** 写一条样式规则的输入；选择器、属性、值都会按工程导入的同一套口径校验 */
export interface StyleRuleInput {
  selector: string;
  decls: Record<string, string>;
}

/** 撤销栈状态快照 */
export interface UndoState {
  canUndo: boolean;
  canRedo: boolean;
  undo: number;
  redo: number;
}

export type UndoListener = (state: UndoState) => void;
export type SelectionListener = (nodeId: string | null) => void;

/** 弹窗按钮；`onClick` 返回 `false` 可阻止自动关闭 */
export interface ModalAction {
  label: string;
  tone?: 'primary' | 'danger' | 'ghost';
  onClick?: (ctx: ModalContext) => boolean | void;
}

export interface ModalOptions {
  title?: string;
  /** 字符串按 HTML 处理（插件自家内容）；DOM `Node` 原样挂载 */
  content?: string | globalThis.Node;
  actions?: ModalAction[];
  /** 点背景 / Esc 是否关闭，默认 `true` */
  dismissible?: boolean;
  onClose?: () => void;
}

export interface ModalContext {
  modal: ModalApi;
  close(): void;
  setContent(content: string | globalThis.Node): void;
  setTitle(title: string): void;
}

/** `Nodes.add` 的第四段参数：与 `NodeFactory.createElement` 的规格同形 */
export type NodesAddInit = Partial<Omit<ElementSpec, 'kind' | 'tag'>>;

// ---------- 各域契约 ----------

/** 节点树读写（对应 GrapesJS `Components`） */
export interface NodesApi {
  root(): Node;
  /** 当前页所有节点（先序，含根、含插槽） */
  getAll(): Node[];
  getElements(): ElementNode[];
  /** 按需遍历，不摊平数组 */
  walk(options?: WalkOptions): Iterable<TreeEntry>;
  get(id: NodeId): Node | null;
  children(id: NodeId, slot?: string): Node[];
  parent(id: NodeId): Node | null;
  /** 插入子树（整体换新 id）；`parentId` 缺省为当前页根 */
  insert(node: Node, parentId?: NodeId, slot?: string, index?: number): Node | null;
  /** 新建元素并插入 */
  add(tag: string, parentId?: NodeId, slot?: string, index?: number, init?: NodesAddInit): Node | null;
  /** 通用建节点入口（不插入） */
  create(spec: NodeSpec): Node;
  remove(id: NodeId): boolean;
  update(id: NodeId, patch: Partial<ElementNode>): boolean;
  move(id: NodeId, parentId: NodeId, slot?: string, index?: number): boolean;
  clone(id: NodeId): Node | null;
  path(id: NodeId): string[] | null;
}

/** 片段库查询（对应 GrapesJS `Blocks`） */
export interface BlocksApi {
  getCategories(): BlockCategory[];
  getCategory(id: string): BlockCategory | null;
  getAll(): LibraryItem[];
  get(id: string): LibraryItem | null;
  byCategory(categoryId: string): LibraryItem[];
  getComponents(): ComponentTypeDefinition[];
  setCategoryOpen(id: string, open: boolean): void;
  onChange(listener: (categories: BlockCategory[]) => void): () => void;
}

/** 选中管理器（对应 GrapesJS `select / getSelected / selectReset`） */
export interface SelectionApi {
  get(): string | null;
  /** 选中一个节点；id 不存在或为 root 时返回 false */
  set(nodeId: string | null): boolean;
  clear(): boolean;
  onChange(listener: SelectionListener): () => void;
}

/** 撤销管理器（对应 GrapesJS `UndoManager`） */
export interface UndoApi {
  getState(): UndoState;
  undo(): boolean;
  redo(): boolean;
  clear(): void;
  onChange(listener: UndoListener): () => void;
}

/** 画布 / 视口（对应 GrapesJS `Canvas`） */
export interface CanvasApi {
  getFrame(): HTMLElement | null;
  /** 画布当前 HTML（编辑态，含选中框等编辑器节点） */
  getHTML(): string;
  getDevice(): string;
  setDevice(id: string): boolean;
  refresh(): void;
  getSize(): CanvasSize;
}

/** 通用弹窗（对应 GrapesJS `Modal`） */
export interface ModalApi {
  open(options: ModalOptions): HTMLElement;
  close(): void;
  isOpen(): boolean;
  /** 当前内容容器（HTML 文本形式），没开时返回 null */
  getContent(): string | globalThis.Node | null;
  setContent(content: string | globalThis.Node): void;
  setTitle(title: string): void;
}

/** 站点主题（Global Styles）：按路径读写 + 预设 */
export interface ThemeApi {
  get(): SiteTheme;
  getValue(path: string): string;
  set(path: string, value: string): boolean;
  setMany(patch: Record<string, string>): boolean;
  setScheme(scheme: SiteTheme['scheme']): boolean;
  reset(): void;
  presets(): ThemePreset[];
  applyPreset(id: string): boolean;
  currentPreset(): ThemePreset | null;
}

/** 页面 / 全局样式集（对应 GrapesJS `CssComposer` 的一部分） */
export interface StylesApi {
  list(scope?: RuleScope): StyleRule[];
  get(selector: string, scope?: RuleScope): StyleRule | null;
  /** 新增或覆盖一条规则；选择器 / 属性 / 值不合法返回 false */
  set(input: StyleRuleInput, scope?: RuleScope): boolean;
  remove(selector: string, scope?: RuleScope): boolean;
  clear(scope?: RuleScope): void;
}

/** Trait 字段注册表 + 节点属性读写 */
export interface TraitsApi {
  fields(tag: string): AttrField[];
  register(tag: string, fields: AttrField[], options?: { override?: boolean }): void;
  unregister(tag: string, key: string): boolean;
  get(nodeId: string, key: string): string | null;
  set(nodeId: string, key: string, value: string | boolean): boolean;
  remove(nodeId: string, key: string): boolean;
}

/** 设备 / 预览档（对应 GrapesJS `Devices`） */
export interface DevicesApi {
  getAll(): DeviceBreakpoint[];
  get(id: string): DeviceBreakpoint | null;
  add(device: DeviceBreakpoint): () => void;
  update(id: string, patch: Partial<Omit<DeviceBreakpoint, 'id' | 'builtin'>>): boolean;
  remove(id: string): boolean;
  breakpoints(): DeviceBreakpoint[];
  getSelected(): DeviceBreakpoint | null;
  setSelected(id: string): boolean;
  size(): { width: number; height: number };
  onChange(listener: (devices: DeviceBreakpoint[]) => void): () => void;
}

/** 工程数据无头导入导出（对应 GrapesJS `getProjectData / loadProjectData`） */
export interface ProjectApi {
  getData(): Project;
  toJSON(pretty?: boolean): string;
  fromJSON(raw: string): ImportResult;
  load(input: string | Project): ImportResult;
  exportFile(): { blob: Blob; fileName: string };
  download(): void;
}

/** 命令门面（对应 GrapesJS `Commands`）。`E` 是命令拿到的编辑器类型，宿主侧填自身 */
export interface CommandsApi<E = unknown> {
  has(id: string): boolean;
  get(id: string): CommandDefinition<E> | undefined;
  getAll(): { id: string; label?: string }[];
  add(id: string, definition: CommandDefinition<E>, options?: { override?: boolean }): boolean;
  remove(id: string): boolean;
  run(id: string, args?: unknown): CommandRunResult;
  stop(id: string): boolean;
  isActive(id: string): boolean;
  states(): Record<string, boolean>;
  setDefaultOptions(id: string, options: unknown): void;
  onEvent(listener: (event: CommandEvent) => void): () => void;
}
