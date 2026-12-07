/**
 * 插件机制（核心层，无 DOM 依赖）。
 *
 * 与 GrapesJS 的对照：
 * - GrapesJS 插件就是 `(editor, opts) => void` 的函数，靠 `plugins` + `pluginsOpts` 配置驱动；
 * - 这里保留函数式入口的直觉，同时补上声明式元信息（id / name / version / requires / defaults）
 *   与生命周期钩子，做到「插件可以只是一段 init，也可以带完整阶段逻辑」。
 *
 * 四类条目都接受：
 * 1. 插件对象（直接 import 进来的）
 * 2. 字符串 id（先 `registerPlugin()` 注册过）
 * 3. loader 函数（`() => import('./xxx')`，懒加载；返回插件对象或 `{ default }`）
 * 4. 以上混用（依赖排序会跨来源生效）
 *
 * 四道防错：
 * 1. 找不到插件 id / loader 失败 → 记 skipped + 警告，不抛错（配置写错不该白屏）；
 * 2. `requires` 未满足 → 记 skipped，依赖它的插件一起跳过；`optionalRequires` 未满足只标记不跳过；
 * 3. `init` / 钩子抛错 → 记 failed，其余插件继续跑，异常交给 `onError`；
 * 4. 激活结果写入 `localStorage`，刷新后仍可回看上次哪些插件失败（`readPluginHistory()`）。
 */
import { EventBus, type EventMap } from './events';

export type LifecycleHookName = 'beforeLoad' | 'load' | 'ready' | 'destroy';

export interface PluginHooks<E> {
  beforeLoad?(editor: E): void | Promise<void>;
  load?(editor: E): void | Promise<void>;
  ready?(editor: E): void | Promise<void>;
  destroy?(editor: E): void;
}

export interface PluginInitContext {
  id: string;
  origin: PluginOrigin;
  /** `requires` 都满足了（正常情况为空；留着给插件自己诊断） */
  missing: { required: string[]; optional: string[] };
}

export interface EditorPlugin<E, O extends object = Record<string, unknown>> {
  /** 唯一 id，`plugins` 里用字符串引用时按它查找 */
  id: string;
  name?: string;
  version?: string;
  /** 必须存在的其它插件 id，需先被激活；缺失则本插件跳过 */
  requires?: string[];
  /** 可选依赖：存在则排在它后面，缺失只标记，不跳过 */
  optionalRequires?: string[];
  /** 插件默认选项，与 `pluginsOpts[id]` 深合并 */
  defaults?: Partial<O>;
  init?(editor: E, options: O, context: PluginInitContext): void | Promise<void>;
  hooks?: PluginHooks<E>;
  /**
   * 工程级存档：给了 `store()` 的插件，状态会被写进工程 JSON 的 `plugins[storageKey]`，
   * 刷新/换机器打开同一工程时原样还回来。与 `storageKey` 缺省用插件 id。
   */
  storageKey?: string;
  store?(): unknown;
  load?(data: unknown): void;
  clear?(): void;
}

export type PluginModule<E> = EditorPlugin<E, Record<string, unknown>>;

/**
 * loader 返回值：插件本体、`{ default }` / `{ plugin }` 包装，或模块命名空间
 * （`() => import('./x')` 的原样结果，取其中一个带 `id` 的导出）。
 */
export type PluginLoaderResult<E> = PluginModule<E> | Record<string, unknown> | undefined;

/** 懒加载入口：`() => import('./plugins/x')`，可同步也可异步 */
export type PluginLoader<E> = () => PluginLoaderResult<E> | Promise<PluginLoaderResult<E>>;

export type PluginEntry<E> = string | PluginModule<E> | PluginLoader<E>;

export type PluginOrigin = 'direct' | 'registry' | 'loader';

export type PluginStatus = 'ready' | 'failed' | 'skipped';

export interface PluginRecord {
  id: string;
  name?: string;
  status: PluginStatus;
  /** 来源：直接传入 / 全局注册表 / 懒加载 */
  origin?: PluginOrigin;
  /** 激活时刻（时间戳） */
  at?: number;
  /** init 耗时（ms） */
  durationMs?: number;
  error?: Error;
  /** 跳过/降级原因 */
  reason?: string;
  /** 依赖状态：required 为空表示都满足，optional 列出没就绪的可选依赖 */
  missing?: { required: string[]; optional: string[] };
}

/** 序列化后的记录（写入 localStorage，`Error` 转文案） */
export interface PluginRecordSnapshot {
  id: string;
  name?: string;
  status: PluginStatus;
  origin?: PluginOrigin;
  at?: number;
  durationMs?: number;
  reason?: string;
  errorMessage?: string;
  missing?: { required: string[]; optional: string[] };
}

export interface PluginHistoryRun {
  at: number;
  records: PluginRecordSnapshot[];
}

export interface PluginHistory {
  version: 1;
  runs: PluginHistoryRun[];
}

export interface PluginPersistenceOptions {
  /** 存储键；默认 `webpager.plugins.history` */
  key?: string;
  /** 存储介质，默认 localStorage */
  storage?: 'local' | 'session';
  /** 保留最近几次启动记录，默认 3 */
  maxRuns?: number;
}

export const DEFAULT_PLUGIN_HISTORY_KEY = 'webpager.plugins.history';

/** 从 loader 结果里挑出插件：`default` / `plugin` 优先，其次第一个带 id 的导出 */
function pickPlugin<E>(result: unknown): PluginModule<E> | null {
  if (!result || typeof result !== 'object') return null;
  const bag = result as Record<string, unknown>;
  const candidates: unknown[] = [bag.default, bag.plugin, ...Object.values(bag)];
  for (const candidate of candidates) {
    if (candidate && typeof candidate === 'object' && typeof (candidate as { id?: unknown }).id === 'string') {
      return candidate as PluginModule<E>;
    }
  }
  return null;
}

/** 全局插件注册表：第三方脚本可以先 register，再在配置里用 id 引用 */
const globalRegistry = new Map<string, PluginModule<unknown>>();

export function registerPlugin<E, O extends object = Record<string, unknown>>(plugin: EditorPlugin<E, O>): EditorPlugin<E, O> {
  if (!plugin.id?.trim()) throw new Error('插件必须有 id');
  const key = plugin.id.trim();
  const existing = globalRegistry.get(key);
  if (existing) return existing as EditorPlugin<E, O>;
  globalRegistry.set(key, plugin as unknown as PluginModule<unknown>);
  return plugin;
}

export function getRegisteredPlugin(id: string): PluginModule<unknown> | undefined {
  return globalRegistry.get(id.trim());
}

export function listRegisteredPlugins(): string[] {
  return [...globalRegistry.keys()];
}

/** 类型推导辅助：definePlugin({ id: 'x', init(editor) {} }) 里 editor 自动推断 */
export function definePlugin<E = unknown, O extends object = Record<string, unknown>>(
  plugin: EditorPlugin<E, O>
): EditorPlugin<E, O> {
  return plugin;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 只深合并普通对象，数组与函数整体替换 */
export function mergeOptions<T extends Record<string, unknown>>(base: T, patch: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    out[key] = isPlainObject(current) && isPlainObject(value) ? mergeOptions(current, value) : value;
  }
  return out as T;
}

export interface PluginManagerOptions {
  events?: EventBus<EventMap>;
  onError?: (error: Error, context: string) => void;
  /** 持久化激活结果；`false` 关闭 */
  persistence?: PluginPersistenceOptions | false;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function storageOf(kind: 'local' | 'session' | undefined): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export function readPluginHistory(options: PluginPersistenceOptions = {}): PluginHistory {
  const empty: PluginHistory = { version: 1, runs: [] };
  const storage = storageOf(options.storage);
  if (!storage) return empty;
  try {
    const raw = storage.getItem(options.key ?? DEFAULT_PLUGIN_HISTORY_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as PluginHistory;
    if (!parsed || !Array.isArray(parsed.runs)) return empty;
    return { version: 1, runs: parsed.runs };
  } catch {
    return empty;
  }
}

function writePluginHistory(history: PluginHistory, options: PluginPersistenceOptions): void {
  const storage = storageOf(options.storage);
  if (!storage) return;
  try {
    storage.setItem(options.key ?? DEFAULT_PLUGIN_HISTORY_KEY, JSON.stringify(history));
  } catch {
    // 隐私模式 / 配额满：持久化是诊断辅助，失败不影响编辑器
  }
}

export function snapshotRecord(record: PluginRecord): PluginRecordSnapshot {
  return {
    id: record.id,
    name: record.name,
    status: record.status,
    origin: record.origin,
    at: record.at,
    durationMs: record.durationMs,
    reason: record.reason,
    errorMessage: record.error?.message,
    missing: record.missing
  };
}

export class PluginManager<E> {
  private readonly records = new Map<string, PluginRecord>();
  private readonly active: PluginModule<E>[] = [];
  private readonly persistence: PluginPersistenceOptions | null;

  constructor(private readonly editor: E, private readonly options: PluginManagerOptions = {}) {
    this.persistence = options.persistence === false ? null : { ...(options.persistence ?? {}) };
  }

  /**
   * 按配置激活插件：解析（含懒加载）→ 依赖排序 → init。
   * @returns 本次激活的全部记录（含 skipped / failed）
   */
  async activate(
    entries: PluginEntry<E>[],
    optionsById: Record<string, Record<string, unknown>> = {}
  ): Promise<PluginRecord[]> {
    const resolved: Array<{ plugin: PluginModule<E>; origin: PluginOrigin }> = [];
    for (const entry of entries) {
      const outcome = await this.resolve(entry);
      if (!outcome.plugin) {
        this.record({
          id: outcome.id ?? String(entry),
          status: 'skipped',
          origin: outcome.origin,
          reason: outcome.reason ?? 'unknown',
          at: Date.now()
        });
        this.emitError(new Error(`插件无法加载：${outcome.id ?? String(entry)}（${outcome.reason}）`), 'plugin:not-found');
        continue;
      }
      resolved.push({ plugin: outcome.plugin, origin: outcome.origin ?? 'direct' });
    }

    for (const { plugin, origin } of this.sortByRequires(resolved)) {
      if (this.records.get(plugin.id)?.status === 'skipped') continue;
      const required = plugin.requires ?? [];
      const optional = plugin.optionalRequires ?? [];
      const missingRequired = required.filter((dep) => this.records.get(dep)?.status !== 'ready');
      if (missingRequired.length > 0) {
        this.record({
          id: plugin.id,
          name: plugin.name,
          status: 'skipped',
          origin,
          reason: `缺少依赖：${missingRequired.join(', ')}`,
          at: Date.now(),
          missing: { required: missingRequired, optional: [] }
        });
        continue;
      }
      const missingOptional = optional.filter((dep) => this.records.get(dep)?.status !== 'ready');

      const base = (plugin.defaults ?? {}) as Record<string, unknown>;
      const options = mergeOptions(base, optionsById[plugin.id] ?? {});
      const context: PluginInitContext = { id: plugin.id, origin, missing: { required: [], optional: missingOptional } };
      const startedAt = now();
      try {
        await plugin.init?.(this.editor, options as never, context);
        this.active.push(plugin);
        this.record({
          id: plugin.id,
          name: plugin.name,
          status: 'ready',
          origin,
          at: Date.now(),
          durationMs: Math.round(now() - startedAt),
          missing: { required: [], optional: missingOptional }
        });
      } catch (error) {
        const normalized = error instanceof Error ? error : new Error(String(error));
        this.record({
          id: plugin.id,
          name: plugin.name,
          status: 'failed',
          origin,
          at: Date.now(),
          durationMs: Math.round(now() - startedAt),
          error: normalized,
          missing: { required: [], optional: missingOptional }
        });
        this.emitError(normalized, `plugin:${plugin.id}`);
      }
    }
    this.persistRun();
    return this.list();
  }

  /** 按顺序执行某个生命周期钩子；单个插件失败不影响其它插件 */
  async runHook(name: LifecycleHookName): Promise<void> {
    for (const plugin of this.active) {
      const hook = plugin.hooks?.[name];
      if (!hook) continue;
      try {
        await hook(this.editor);
      } catch (error) {
        this.emitError(error instanceof Error ? error : new Error(String(error)), `plugin:${plugin.id}:${name}`);
      }
    }
  }

  list(): PluginRecord[] {
    return [...this.records.values()];
  }

  /**
   * 收集各插件要进工程存档的状态（键为 `storageKey ?? id`）。
   * 只有一个插件 `store()` 抛错，就把这次收集标成失败并跳过它，不连累其它插件。
   */
  collectState(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const plugin of this.active) {
      if (!plugin.store) continue;
      const key = plugin.storageKey ?? plugin.id;
      try {
        const value = plugin.store();
        if (value !== undefined) out[key] = value;
      } catch (error) {
        this.emitError(error instanceof Error ? error : new Error(String(error)), `plugin:${plugin.id}:store`);
      }
    }
    return out;
  }

  /**
   * 从工程存档恢复插件状态。顺序与 GrapesJS 的 storable 模块一致：
   * 先让所有插件 `clear()`（丢掉上一次会话的残留），再按 `load()` 灌入。
   */
  applyState(state: Record<string, unknown> = {}): void {
    for (const plugin of this.active) {
      try {
        plugin.clear?.();
      } catch (error) {
        this.emitError(error instanceof Error ? error : new Error(String(error)), `plugin:${plugin.id}:clear`);
      }
    }
    for (const plugin of this.active) {
      if (!plugin.load) continue;
      const key = plugin.storageKey ?? plugin.id;
      if (!(key in state)) continue;
      try {
        plugin.load(state[key]);
      } catch (error) {
        this.emitError(error instanceof Error ? error : new Error(String(error)), `plugin:${plugin.id}:load`);
      }
    }
  }

  get(id: string): PluginRecord | undefined {
    return this.records.get(id);
  }

  isActive(id: string): boolean {
    return this.records.get(id)?.status === 'ready';
  }

  /** 上一次（及更早）启动的激活快照，用来诊断“上次为什么没生效” */
  history(): PluginHistory {
    if (!this.persistence) return { version: 1, runs: [] };
    return readPluginHistory(this.persistence);
  }

  clear(): void {
    this.records.clear();
    this.active.length = 0;
  }

  /** 解析条目；失败时返回原因而不是抛错 */
  private async resolve(
    entry: PluginEntry<E>
  ): Promise<{ plugin?: PluginModule<E>; id?: string; origin?: PluginOrigin; reason?: string }> {
    if (typeof entry === 'string') {
      const plugin = getRegisteredPlugin(entry);
      if (!plugin) return { id: entry, origin: 'registry', reason: 'global-registry-miss' };
      return { plugin: plugin as PluginModule<E>, origin: 'registry' };
    }
    if (typeof entry === 'function') {
      try {
        const result = await entry();
        const plugin = pickPlugin<E>(result);
        if (!plugin) return { origin: 'loader', reason: 'loader-returned-nothing' };
        return { plugin, origin: 'loader' };
      } catch (error) {
        this.emitError(error instanceof Error ? error : new Error(String(error)), 'plugin:loader');
        return { origin: 'loader', reason: 'loader-failed' };
      }
    }
    return { plugin: entry, origin: 'direct' };
  }

  /**
   * 依赖优先的稳定拓扑排序：`requires` 与 `optionalRequires` 都会把依赖提前。
   * 环依赖按声明顺序兜底，不抛错。
   */
  private sortByRequires(list: Array<{ plugin: PluginModule<E>; origin: PluginOrigin }>): Array<{ plugin: PluginModule<E>; origin: PluginOrigin }> {
    const byId = new Map(list.map((item) => [item.plugin.id, item]));
    const out: Array<{ plugin: PluginModule<E>; origin: PluginOrigin }> = [];
    const visiting = new Set<string>();
    const visit = (item: { plugin: PluginModule<E>; origin: PluginOrigin }) => {
      if (out.includes(item) || visiting.has(item.plugin.id)) return;
      visiting.add(item.plugin.id);
      for (const dep of [...(item.plugin.requires ?? []), ...(item.plugin.optionalRequires ?? [])]) {
        const target = byId.get(dep);
        if (target) visit(target);
      }
      visiting.delete(item.plugin.id);
      out.push(item);
    };
    for (const item of list) visit(item);
    return out;
  }

  private record(record: PluginRecord): void {
    this.records.set(record.id, record);
  }

  private persistRun(): void {
    if (!this.persistence) return;
    const previous = readPluginHistory(this.persistence);
    const run: PluginHistoryRun = { at: Date.now(), records: this.list().map(snapshotRecord) };
    const runs = [run, ...previous.runs].slice(0, Math.max(1, this.persistence.maxRuns ?? 3));
    writePluginHistory({ version: 1, runs }, this.persistence);
  }

  private emitError(error: Error, context: string): void {
    (this.options.onError ?? ((err: Error) => console.error('[webpager]', err)))(error, context);
    this.options.events?.emit('editor:plugin-error', { context, error });
  }
}
