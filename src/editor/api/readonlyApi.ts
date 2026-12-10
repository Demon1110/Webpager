/**
 * 只读视图：把 API 面收窄成「只能查，不能改」。
 *
 * 两层保障，缺一不可：
 * 1. **类型层**——`ReadonlyApi` 里的每个域都是 `Omit<XxxApi, 写方法>`，写方法在类型上
 *    直接不存在，`editor.view('read').Nodes.remove(id)` 编译期就红；
 * 2. **运行时**——JS 调用方（没走 TS 的插件、控制台里手敲的代码）绕过类型，
 *    所以每个门面再包一层 Proxy，写方法调用变成一次警告 + `undefined`。
 *
 * 写方法名单在这里是**唯一数据源**：类型由它 `Omit` 出来，运行时由它拦。
 * 以前这类名单散在 `readonlyView` 和文档里，加一个写方法很容易漏掉一边。
 */
import type {
  BlocksApi, CanvasApi, CommandsApi, DevicesApi, ModalApi, NodesApi,
  ProjectApi, SelectionApi, StylesApi, ThemeApi, TraitsApi, UndoApi
} from './contracts';

/** 各域的写方法：类型层被 `Omit` 掉，运行时被 Proxy 挡住 */
export const WRITE_METHODS = {
  Nodes: ['insert', 'add', 'create', 'remove', 'update', 'move'],
  Blocks: ['setCategoryOpen'],
  Styles: ['set', 'remove', 'clear'],
  Theme: ['set', 'setMany', 'setScheme', 'reset', 'applyPreset'],
  Traits: ['register', 'unregister', 'set', 'remove'],
  Devices: ['add', 'update', 'remove', 'setSelected'],
  Canvas: ['setDevice', 'refresh'],
  Commands: ['add', 'remove', 'run', 'stop', 'setDefaultOptions'],
  // Modal / Project / Selection / Undo 的只读面用 `Pick` 表达（留下的比去掉的少）
  Modal: ['open', 'close', 'setContent', 'setTitle'],
  Project: ['load', 'download'],
  Selection: ['set', 'clear'],
  Undo: ['undo', 'redo', 'clear']
} as const;

type Without<T, K extends readonly string[]> = Omit<T, K[number]>;

export type ReadonlyNodesApi = Without<NodesApi, typeof WRITE_METHODS.Nodes>;
export type ReadonlyBlocksApi = Without<BlocksApi, typeof WRITE_METHODS.Blocks>;
export type ReadonlyStylesApi = Without<StylesApi, typeof WRITE_METHODS.Styles>;
export type ReadonlyThemeApi = Without<ThemeApi, typeof WRITE_METHODS.Theme>;
export type ReadonlyTraitsApi = Without<TraitsApi, typeof WRITE_METHODS.Traits>;
export type ReadonlyDevicesApi = Without<DevicesApi, typeof WRITE_METHODS.Devices>;
export type ReadonlyCanvasApi = Without<CanvasApi, typeof WRITE_METHODS.Canvas>;
export type ReadonlyCommandsApi<E = unknown> = Without<CommandsApi<E>, typeof WRITE_METHODS.Commands>;

/**
 * 只读投影。`Selection` / `Undo` 只留查询与订阅——「看当前选中」「看能不能撤销」是只读的，
 * 但 `set` / `undo` 不是。`Modal` 只留 `isOpen`：能查有没有弹窗，不能开也不能关。
 */
export interface ReadonlyApi<E = unknown> {
  readonly Nodes: ReadonlyNodesApi;
  readonly Blocks: ReadonlyBlocksApi;
  readonly Selection: Without<SelectionApi, typeof WRITE_METHODS.Selection>;
  readonly Undo: Without<UndoApi, typeof WRITE_METHODS.Undo>;
  readonly Canvas: ReadonlyCanvasApi;
  readonly Modal: Pick<ModalApi, 'isOpen'>;
  readonly Theme: ReadonlyThemeApi;
  readonly Styles: ReadonlyStylesApi;
  readonly Traits: ReadonlyTraitsApi;
  readonly Devices: ReadonlyDevicesApi;
  readonly Project: Pick<ProjectApi, 'getData' | 'toJSON' | 'fromJSON' | 'exportFile'>;
  readonly Commands: ReadonlyCommandsApi<E>;
}

export type ViewMode = 'read';

export type ReadonlyApiSource<E> = {
  readonly Nodes: NodesApi;
  readonly Blocks: BlocksApi;
  readonly Selection: SelectionApi;
  readonly Undo: UndoApi;
  readonly Canvas: CanvasApi;
  readonly Modal: ModalApi;
  readonly Theme: ThemeApi;
  readonly Styles: StylesApi;
  readonly Traits: TraitsApi;
  readonly Devices: DevicesApi;
  readonly Project: ProjectApi;
  readonly Commands: CommandsApi<E>;
};

/**
 * 包一个门面：写方法返回「警告一次 + undefined」，其余原样透出。
 *
 * 不抛异常是刻意的——只读视图是**兜底**而不是契约执行者。插件在只读态被挡住时
 * 应该降级跑下去（按钮点了没反应），而不是让整个渲染循环抛错。
 */
function guard<T extends object>(domain: string, target: T, warn: (message: string) => void): T {
  const blocked = new Set((WRITE_METHODS as Record<string, readonly string[]>)[domain] ?? []);
  return new Proxy(target, {
    get(source, key, receiver) {
      const value = Reflect.get(source, key, receiver);
      if (typeof key === 'string' && blocked.has(key) && typeof value === 'function') {
        return () => {
          warn(`只读视图禁止调用 ${domain}.${key}()`);
          return undefined;
        };
      }
      return value;
    }
  });
}

/**
 * 建只读投影。同页可有多个编辑器，所以不缓存、不共享——每次 `view('read')` 都是
 * 一层新的 Proxy，代价是十几个对象的构造，远低于一次重绘。
 */
export function createReadonlyApi<E>(
  source: ReadonlyApiSource<E>,
  mode: ViewMode,
  warn: (message: string) => void
): ReadonlyApi<E> {
  if (mode !== 'read') throw new TypeError(`editor.view: 未知模式 ${String(mode)}`);
  return {
    Nodes: guard('Nodes', source.Nodes, warn),
    Blocks: guard('Blocks', source.Blocks, warn),
    Selection: guard('Selection', source.Selection, warn),
    Undo: guard('Undo', source.Undo, warn),
    Canvas: guard('Canvas', source.Canvas, warn),
    Modal: guard('Modal', source.Modal, warn),
    Theme: guard('Theme', source.Theme, warn),
    Styles: guard('Styles', source.Styles, warn),
    Traits: guard('Traits', source.Traits, warn),
    Devices: guard('Devices', source.Devices, warn),
    Project: guard('Project', source.Project, warn),
    Commands: guard('Commands', source.Commands, warn)
  };
}
